//! In-process MCP server (Streamable HTTP) exposing the DataWeave engine to AI
//! agents (Claude Desktop, Cursor, Copilot). Hosted inside the Tauri backend via
//! the official Rust SDK (`rmcp`) served over axum — no extra runtime to bundle.
//!
//! Safe mode (the default) is the Phase-0 RCE gate: a generated script that uses
//! Java interop (`import java!…`) is *rejected before it runs* and no classpath
//! is ever passed, so an agent can transform data but can't reach Java or the
//! filesystem. Advanced mode lifts that — only for fully-trusted local agents.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{CallToolResult, Content, ServerCapabilities, ServerInfo};
use rmcp::schemars;
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{tool, tool_handler, tool_router, ServerHandler};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

// ── Tool surface ───────────────────────────────────────────────────────────

#[derive(Deserialize, schemars::JsonSchema)]
struct RunInput {
    /// A DataWeave 2.0 script. A bare body works — `payload map (x) -> x * 2` runs
    /// as `%dw 2.0` with `output application/json`. For any other output format you
    /// MUST supply the full header, e.g.:
    /// `%dw 2.0\noutput application/xml\n---\n{ root: payload }`. `payload` refers
    /// to the input below.
    script: String,
    /// Sample input payload, matching `input_mime_type`: a string, or for JSON the value itself. JSON example:
    /// `[1, 2, 3]`. XML example: `<items><item>1</item></items>`. Pass `{}` if the
    /// script doesn't read the payload.
    #[serde(deserialize_with = "text_or_json")]
    #[schemars(with = "serde_json::Value")]
    payload: String,
    /// MIME type of `payload`: application/json (default), application/xml,
    /// application/csv, application/yaml, etc.
    #[serde(default = "default_mime")]
    input_mime_type: String,
    /// Optional inbound attributes as a JSON object — accessed as `attributes.*`
    /// in the script. Shape: `{"method":"GET","headers":{...},"queryParams":{...},"uriParams":{...}}`.
    #[serde(default, deserialize_with = "opt_text_or_json")]
    #[schemars(with = "Option<serde_json::Value>")]
    attributes: Option<String>,
    /// Optional flow variables as a JSON object `{"name": value}` — accessed as `vars.*`.
    #[serde(default, deserialize_with = "opt_text_or_json")]
    #[schemars(with = "Option<serde_json::Value>")]
    vars: Option<String>,
    /// Optional Config YAML. `${key}` placeholders in the script/payload are
    /// replaced before running, e.g. `db:\n  host: localhost` lets the script use `${db.host}`.
    #[serde(default)]
    config: Option<String>,
    /// Optional Secure Config YAML (plaintext — encrypted ![…] values aren't
    /// decrypted here). Replaces `${secure::key}` (and `${key}`) placeholders.
    #[serde(default)]
    secure_config: Option<String>,
    /// Optional multipart/form-data parts, as a JSON array. Use this instead of
    /// `payload` to build a real multipart body (binary-safe). Each part:
    /// `{"name":"f","filename":"a.pdf","contentType":"application/pdf", <ONE OF> }`
    /// where the content is exactly one of:
    ///   `"value":"text..."` (text part),
    ///   `"contentBase64":"<base64>"` (binary file — works in any mode),
    ///   `"filePath":"C:/abs/path"` (server reads the file off disk — ADVANCED mode only).
    /// In the script read parts via `payload.parts.<name>.content`. When set, the
    /// input is multipart/form-data and the `payload` field is ignored.
    #[serde(default, deserialize_with = "opt_text_or_json")]
    #[schemars(with = "Option<serde_json::Value>")]
    multipart: Option<String>,
    /// Decryption key for encrypted `![...]` values in `config`/`secure_config`
    /// (MuleSoft secure properties). Overrides any key set in the MCP panel. If a
    /// config contains `![...]` and no key is available (here or in the panel), the
    /// run is REJECTED with an error rather than passing ciphertext to the script.
    #[serde(default)]
    secure_key: Option<String>,
    /// Cipher for decryption: AES (default) | Blowfish | DES | DESede | RC2.
    #[serde(default)]
    secure_algorithm: Option<String>,
    /// Cipher mode for decryption: CBC (default) | CFB | ECB | OFB.
    #[serde(default)]
    secure_mode: Option<String>,
    /// Whether the encrypted values used a random IV (MuleSoft `--use-random-iv`). Default false.
    #[serde(default)]
    secure_random_iv: Option<bool>,
    /// Extra named inputs beyond payload/attributes/vars, as a JSON array. Each:
    /// `{"name":"account","mimeType":"application/json", <ONE OF> }` where content is
    /// `"content":"{...}"` (inline data) or `"filePath":"C:/abs/path"` (server reads
    /// it — ADVANCED mode only). Read in the script by name, e.g. `account.id`. The
    /// engine adds `input <name> <mime>` for each automatically.
    #[serde(default, deserialize_with = "opt_text_or_json")]
    #[schemars(with = "Option<serde_json::Value>")]
    named_inputs: Option<String>,
    /// Custom DataWeave module libraries, as a JSON array, so `import x from MyModule`
    /// resolves. Each: `{"name":"MyModule","content":"%dw 2.0\nfun greet(n) = \"hi \" ++ n"}`.
    /// `name` is the module path you import (use `::` for packages, e.g. `"org::Utils"`
    /// → `import f from org::Utils`); `content` is the module's full `.dwl` source.
    /// Module bodies are subject to the same Safe-mode gate as the script (no java!/
    /// readUrl/dw::io unless Advanced mode is on).
    #[serde(default, deserialize_with = "opt_text_or_json")]
    #[schemars(with = "Option<serde_json::Value>")]
    modules: Option<String>,
    /// Trace mode: when true, captures everything the script's `log(...)` calls emit
    /// and returns it below the output. Use this to INSPECT INTERMEDIATE VALUES — wrap
    /// any sub-expression in `log("label", expr)` (it returns `expr` unchanged, so it's
    /// safe to insert anywhere) to see a pipeline stage without restructuring the output.
    #[serde(default)]
    trace: Option<bool>,
    /// Value trace: when true, returns what EVERY expression in the script
    /// evaluated to, as a table of `line:col  expression  =>  value`. Use this when
    /// the script RUNS but the output is wrong: instead of guessing which stage of a
    /// pipeline went wrong, read the actual intermediate values. It needs no `log(...)`
    /// calls and no edits to the script. Repeated expressions (a map body over 500
    /// items) collapse to one row with a count, showing the first value. Costs a
    /// second compile and forces every lazy value, so leave it off for ordinary runs.
    #[serde(default)]
    value_trace: Option<bool>,
}
fn default_mime() -> String {
    "application/json".to_string()
}

/// Agents often send JSON data as an object or array rather than the string the
/// field asks for. Take either, so a natural call doesn't fail on its type.
fn text_or_json<'de, D: serde::Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    Ok(match serde_json::Value::deserialize(d)? {
        serde_json::Value::String(s) => s,
        v => v.to_string(),
    })
}
fn opt_text_or_json<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    Ok(match Option::<serde_json::Value>::deserialize(d)? {
        None | Some(serde_json::Value::Null) => None,
        Some(serde_json::Value::String(s)) => Some(s),
        Some(v) => Some(v.to_string()),
    })
}

/// Input for the `migrate_dw_1_to_2` tool.
#[derive(Deserialize, schemars::JsonSchema)]
struct MigrateInput {
    /// A DataWeave 1.0 script to migrate to 2.0 syntax.
    script: String,
}

/// Input for the `format_dataweave` tool.
#[derive(Deserialize, schemars::JsonSchema)]
struct FormatInput {
    /// A DataWeave script to pretty-print / reformat.
    script: String,
}

/// Input for the `run_dataweave_tests` tool.
#[derive(Deserialize, schemars::JsonSchema)]
struct TestInput {
    /// A `dw::test` suite. Its body must be a single `describedBy` block, e.g.
    /// `%dw 2.0\nimport * from dw::test::Tests\nimport * from dw::test::Asserts\n---\n"my suite" describedBy [\n  "adds up" in do { 1 + 1 must equalTo(2) }\n]`
    suite: String,
    /// Optional sample payload the suite can reference as `payload`, as a string.
    #[serde(default, deserialize_with = "opt_text_or_json")]
    #[schemars(with = "Option<serde_json::Value>")]
    payload: Option<String>,
    /// MIME type of `payload`. Default application/json.
    #[serde(default)]
    payload_mime_type: Option<String>,
}

/// Input for the `lint_dataweave` tool.
#[derive(Deserialize, schemars::JsonSchema)]
struct LintInput {
    /// The DataWeave script to check. A full script with a header is best; a bare
    /// body is accepted and checked as `%dw 2.0` / `output application/json`.
    script: String,
    /// Optional sample payload. Supplying one lets the type checker resolve
    /// `payload.field` references; without it, `payload` is exempted from
    /// unresolved-reference errors rather than flooding the report with them.
    #[serde(default, deserialize_with = "opt_text_or_json")]
    #[schemars(with = "Option<serde_json::Value>")]
    payload: Option<String>,
    /// MIME type of `payload`. Default application/json.
    #[serde(default)]
    payload_mime_type: Option<String>,
}

/// Input for the `dw_scope_at` tool.
#[derive(Deserialize, schemars::JsonSchema)]
struct ScopeInput {
    /// The DataWeave script to inspect.
    script: String,
    /// 1-based line to ask about. Omitted, the question is asked at the end of
    /// the script, which answers "what is in scope at the top level".
    #[serde(default)]
    line: Option<u32>,
    /// 1-based column on that line. Defaults to the end of the line.
    #[serde(default)]
    column: Option<u32>,
    /// Optional sample payload, so `payload` resolves to its real shape rather
    /// than `Any`.
    #[serde(default, deserialize_with = "opt_text_or_json")]
    #[schemars(with = "Option<serde_json::Value>")]
    payload: Option<String>,
    /// MIME type of `payload`. Default application/json.
    #[serde(default)]
    payload_mime_type: Option<String>,
}

/// Input for the `dw_function_reference` tool.
#[derive(Deserialize, schemars::JsonSchema)]
struct FnRefInput {
    /// Exact function name for the full doc (e.g. "map", "++", "groupBy", "filter").
    #[serde(default)]
    name: Option<String>,
    /// Keyword to search names/signatures/descriptions; returns a compact match list.
    #[serde(default)]
    search: Option<String>,
}

/// Input for the `dw_cookbook` tool.
#[derive(Deserialize, schemars::JsonSchema)]
struct CookbookInput {
    /// Recipe id for the full recipe (sample input, script, expected output).
    #[serde(default)]
    id: Option<String>,
    /// Keyword to search recipe name/description/script.
    #[serde(default)]
    search: Option<String>,
    /// Filter by category, e.g. "Array Manipulation", "XML Handling".
    #[serde(default)]
    category: Option<String>,
}

/// Input for the `upgrade_check` tool.
#[derive(Deserialize, schemars::JsonSchema)]
struct UpgradeInput {
    /// A Mule project folder, or a folder holding several projects.
    folder: String,
    /// The version running today: a Mule version ("4.4") or a DataWeave version ("2.4.0").
    from: String,
    /// The version being moved to, in the same form ("4.9" or "2.9.19").
    to: String,
    /// Also check MUnit suites and recorded data under src/test. Default false.
    #[serde(default)]
    include_tests: Option<bool>,
}

/// Upgrade checks waiting for the app window's answer (see mcp_upgrade_reply).
static UPGRADE_REPLIES: std::sync::OnceLock<Mutex<std::collections::HashMap<u64, tokio::sync::oneshot::Sender<(bool, String)>>>> = std::sync::OnceLock::new();

/// The app window's answer to an `upgrade_check` call.
#[tauri::command]
pub fn mcp_upgrade_reply(id: u64, ok: bool, text: String) {
    if let Some(tx) = UPGRADE_REPLIES.get().and_then(|m| m.lock().unwrap().remove(&id)) {
        let _ = tx.send((ok, text));
    }
}

/// Input for the `secure_properties` tool (MuleSoft encrypt/decrypt).
#[derive(Deserialize, schemars::JsonSchema)]
struct SecurePropsInput {
    /// "encrypt" (plaintext → `![base64]`) or "decrypt" (`![...]`/base64 → plaintext).
    operation: String,
    /// The value: plaintext to encrypt, or the ciphertext (inner base64 or full `![...]`) to decrypt.
    /// Omit this when using `values`.
    #[serde(default)]
    value: Option<String>,
    /// A batch, as a JSON array of strings: `["hunter2","s3cret"]`. Results come back
    /// in the same order, one per line. Use this for a whole config file: read the
    /// file yourself, pass the values you decided are secrets, and paste the results
    /// back. Values that are already in the target state (an `![...]` passed to
    /// encrypt, a plaintext passed to decrypt) are returned unchanged rather than
    /// double-processed.
    #[serde(default, deserialize_with = "opt_text_or_json")]
    #[schemars(with = "Option<serde_json::Value>")]
    values: Option<String>,
    /// The MuleSoft secure-properties key (e.g. a 16/24/32-char AES key).
    key: String,
    /// Cipher: AES (default) | Blowfish | DES | DESede | RC2.
    #[serde(default)]
    algorithm: Option<String>,
    /// Mode: CBC (default) | CFB | ECB | OFB.
    #[serde(default)]
    mode: Option<String>,
    /// Whether a random IV was/should be used (MuleSoft `--use-random-iv`). Default false.
    #[serde(default)]
    use_random_iv: Option<bool>,
}

/// One extra named input as supplied by an MCP agent (parsed from `named_inputs`).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct McpNamedInput {
    name: String,
    #[serde(default)]
    content: Option<String>,
    #[serde(default)]
    mime_type: Option<String>,
    #[serde(default)]
    file_path: Option<String>,
}

/// One custom DataWeave module as supplied by an MCP agent (parsed from `modules`).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct McpModule {
    name: String,
    content: String,
}

/// One multipart part as supplied by an MCP agent (parsed from the `multipart` JSON).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct McpPart {
    name: String,
    #[serde(default)]
    value: Option<String>,
    #[serde(default)]
    content_base64: Option<String>,
    #[serde(default)]
    file_path: Option<String>,
    #[serde(default)]
    content_type: Option<String>,
    #[serde(default)]
    filename: Option<String>,
}

/// Flatten a YAML/JSON object into dot-notation keys (mirrors the single-script app).
fn flatten_yaml(value: &serde_json::Value, prefix: &str, out: &mut std::collections::HashMap<String, String>) {
    if let Some(map) = value.as_object() {
        for (k, v) in map {
            let key = if prefix.is_empty() { k.clone() } else { format!("{}.{}", prefix, k) };
            if v.is_object() {
                flatten_yaml(v, &key, out);
            } else if let Some(s) = v.as_str() {
                out.insert(key, s.to_string());
            } else if v.is_null() {
                out.insert(key, String::new());
            } else {
                out.insert(key, v.to_string());
            }
        }
    }
}

/// A MuleSoft secure value looks like `![base64]`. We decrypt those before they
/// reach the script — passing the ciphertext through would silently produce wrong
/// data (no error, just the encrypted blob).
fn is_encrypted_value(v: &str) -> bool {
    let t = v.trim();
    t.len() > 3 && t.starts_with("![") && t.ends_with(']')
}

/// Parse a YAML config into a flat dot-key map (lenient — bad YAML → empty map,
/// matching `substitute_props`).
fn flatten_yaml_to_map(yaml: Option<&str>) -> std::collections::HashMap<String, String> {
    let mut flat = std::collections::HashMap::new();
    if let Some(y) = yaml {
        if !y.trim().is_empty() {
            if let Ok(v) = serde_yaml::from_str::<serde_json::Value>(y) {
                flatten_yaml(&v, "", &mut flat);
            }
        }
    }
    flat
}

/// Substitute `${key}` / `${secure::key}` from a flat map into `text`. `secure`
/// also matches the `${secure::key}` form.
fn apply_map(mut text: String, map: &std::collections::HashMap<String, String>, secure: bool) -> String {
    for (k, val) in map {
        if secure {
            text = text.replace(&format!("${{secure::{}}}", k), val);
        }
        text = text.replace(&format!("${{{}}}", k), val);
    }
    text
}

/// In Safe mode a script must be a PURE transform — no Java interop and no file /
/// network I/O. DataWeave's own `readUrl` reads `file://` (any local file) and
/// reaches the network, and `dw::io::*` modules do I/O — none of these go through
/// `java!`, so they must be blocked too or "no file/network access" is a lie.
/// `read(...)` (which only parses an in-memory string) is fine and NOT matched.
/// Returns the human-readable reason when the script must be rejected.
fn safe_mode_block_reason(script: &str) -> Option<&'static str> {
    if script.contains("java!") {
        Some("Java interop (`import java!…`)")
    } else if script.contains("readUrl") {
        Some("`readUrl` (it reads local files via file:// and reaches the network)")
    } else if script.contains("dw::io") {
        Some("the `dw::io` module (file / network I/O)")
    } else {
        None
    }
}

/// Replace ${key} / ${secure::key} placeholders using the given YAML configs.
/// The original one-pass version, replaced by flatten_yaml_to_map + apply_map;
/// kept only so the tests can check the new path gives the same answer.
/// Mule's `p("key")` / `Mule::p("key")` become `"${key}"` placeholders, which the
/// config substitution then fills, so a script copied from a Mule project runs
/// unchanged. The same rewrite the app does before a run
/// (src/dataweavePropertyConverter.ts): quoted because `p()` returns a String,
/// unless the call already sits inside quotes, and `import p from Mule` dropped.
fn convert_p_calls(script: &str) -> String {
    static CALL: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    static IMPORT: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let call = CALL.get_or_init(|| regex::Regex::new(r#"(?:[Mm]ule::)?p\(\s*["']([^"']+)["']\s*\)"#).unwrap());
    let mut out = String::with_capacity(script.len());
    let mut last = 0;
    for m in call.captures_iter(script) {
        let whole = m.get(0).unwrap();
        let before = script[..whole.start()].chars().last();
        // Not part of a longer name such as `xp("a")`.
        if before.map_or(false, |c| c.is_alphanumeric() || c == '_') {
            continue;
        }
        let after = script[whole.end()..].chars().next();
        let quoted = matches!((before, after), (Some('"'), Some('"')) | (Some('\''), Some('\'')));
        let placeholder = format!("${{{}}}", &m[1]);
        out.push_str(&script[last..whole.start()]);
        out.push_str(&if quoted { placeholder } else { format!("\"{}\"", placeholder) });
        last = whole.end();
    }
    out.push_str(&script[last..]);
    let import = IMPORT.get_or_init(|| regex::Regex::new(r"(?mi)^[ \t]*import[ \t]+p[ \t]+from[ \t]+(?:dw::)?Mule[ \t]*\r?\n?").unwrap());
    import.replace_all(&out, "").into_owned()
}

#[cfg(test)]
fn substitute_props(mut text: String, config_yaml: Option<&str>, secure_yaml: Option<&str>) -> String {
    for (yaml_opt, secure) in [(config_yaml, false), (secure_yaml, true)] {
        let y = match yaml_opt {
            Some(y) if !y.trim().is_empty() => y,
            _ => continue,
        };
        if let Ok(v) = serde_yaml::from_str::<serde_json::Value>(y) {
            let mut flat = std::collections::HashMap::new();
            flatten_yaml(&v, "", &mut flat);
            for (k, val) in &flat {
                if secure {
                    text = text.replace(&format!("${{secure::{}}}", k), val);
                }
                text = text.replace(&format!("${{{}}}", k), val);
            }
        }
    }
    text
}

/// Load a bundled MCP JSON resource (function reference / cookbook).
fn load_mcp_json(app: &AppHandle, file: &str) -> Result<serde_json::Value, String> {
    let path = app
        .path()
        .resolve(format!("resources/mcp/{}", file), tauri::path::BaseDirectory::Resource)
        .map_err(|e| format!("Couldn't resolve {}: {}", file, e))?;
    let text = std::fs::read_to_string(&path).map_err(|e| format!("Couldn't read {}: {}", file, e))?;
    serde_json::from_str(&text).map_err(|e| format!("Couldn't parse {}: {}", file, e))
}

/// Render one function's full reference entry (all overloads + examples).
fn format_fn_doc(name: &str, doc: &serde_json::Value) -> String {
    let mut s = format!("# {}\n", name);
    if let Some(ovs) = doc.get("overloads").and_then(|v| v.as_array()) {
        for ov in ovs {
            let module = ov.get("module").and_then(|v| v.as_str()).unwrap_or("core");
            let sig = ov.get("signature").and_then(|v| v.as_str()).unwrap_or("");
            let desc = ov.get("description").and_then(|v| v.as_str()).unwrap_or("");
            s.push_str(&format!("\n## [{}] {}\n{}\n", module, sig, desc));
            if let Some(exs) = ov.get("examples").and_then(|v| v.as_array()) {
                for ex in exs {
                    let src = ex.get("source").and_then(|v| v.as_str()).unwrap_or("");
                    let out = ex.get("output").and_then(|v| v.as_str()).unwrap_or("");
                    s.push_str(&format!("\nExample:\n{}\n=>\n{}\n", src, out));
                }
            }
        }
    }
    s
}

/// Render one cookbook recipe in full (input + script + expected output).
fn format_recipe(r: &serde_json::Value) -> String {
    let g = |k: &str| r.get(k).and_then(|v| v.as_str()).unwrap_or("");
    format!(
        "# {} ({} · {})\n{}\n\n## Input ({})\n{}\n\n## Script\n{}\n\n## Output ({})\n{}",
        g("name"), g("category"), g("difficulty"), g("description"),
        g("inputMime"), g("input"), g("script"), g("outputMime"), g("output"),
    )
}

/// Render one node of the engine's `dw::test` report, depth-first.
///
/// Only leaves are tests; a `describedBy` block reports its own status as "OK"
/// whether or not the tests inside it passed, so pass/fail is counted from
/// leaves alone (the app's runner learned this the same way).
fn format_test_node(node: &serde_json::Value, depth: usize, out: &mut String, passed: &mut u32, failed: &mut u32) {
    let name = node.get("name").and_then(|v| v.as_str()).unwrap_or("(unnamed)");
    let status = node.get("status").and_then(|v| v.as_str()).unwrap_or("");
    let kids = node.get("tests").and_then(|v| v.as_array());
    let indent = "  ".repeat(depth);

    match kids {
        Some(k) if !k.is_empty() => {
            out.push_str(&format!("{}{}\n", indent, name));
            for child in k {
                format_test_node(child, depth + 1, out, passed, failed);
            }
        }
        _ => {
            let ok = status == "OK";
            if ok { *passed += 1 } else { *failed += 1 }
            out.push_str(&format!("{}{} {}\n", indent, if ok { "PASS" } else { "FAIL" }, name));
            if !ok {
                if let Some(msg) = node.get("errorMessage").and_then(|v| v.as_str()) {
                    out.push_str(&format!("{}     {}\n", indent, msg.replace('\n', &format!("\n{}     ", indent))));
                }
            }
        }
    }
}

/// Panel-set decryption settings for `![...]` secure values. Session-only — held
/// in memory, never persisted to disk and never sent over MCP. The agent can
/// override `key` per call via `secure_key`.
#[derive(Clone)]
pub struct DecryptSettings {
    key: Option<String>,
    algorithm: String,
    mode: String,
    use_random_iv: bool,
}

impl Default for DecryptSettings {
    fn default() -> Self {
        Self {
            key: None,
            algorithm: "AES".to_string(),
            mode: "CBC".to_string(),
            use_random_iv: false,
        }
    }
}

#[derive(Clone)]
pub struct DwTools {
    app: AppHandle,
    /// When false (Safe mode), scripts using Java interop are refused.
    advanced: Arc<AtomicBool>,
    /// Tool calls served — surfaced as the "requests" stat.
    requests: Arc<AtomicU64>,
    /// Panel-set decryption key/cipher for `![...]` secure values (session-only).
    decrypt: Arc<Mutex<DecryptSettings>>,
}

#[tool_router]
impl DwTools {
    pub fn new(
        app: AppHandle,
        advanced: Arc<AtomicBool>,
        requests: Arc<AtomicU64>,
        decrypt: Arc<Mutex<DecryptSettings>>,
    ) -> Self {
        Self {
            app,
            advanced,
            requests,
            decrypt,
        }
    }

    #[tool(
        description = "Run and validate a DataWeave 2.0 script against a sample payload on the local, real DataWeave 2.13 engine; returns the rendered output, or the exact compile/runtime error with line & column. MANDATORY: call this on EVERY DataWeave script you write BEFORE showing it to the user. Never present unverified DataWeave. On error, fix the script using the reported line/column and re-run until it succeeds (don't web-search syntax; this tool's result is the ground truth). A bare body runs as `%dw 2.0` / `output application/json`; include your own `output <mime>` + `---` for any other output format."
    )]
    async fn validate_and_run_dataweave(
        &self,
        Parameters(input): Parameters<RunInput>,
    ) -> Result<CallToolResult, rmcp::ErrorData> {
        // Resolve ${key} / ${secure::key} placeholders. Encrypted `![...]` values
        // are decrypted FIRST — passing ciphertext through would silently corrupt
        // the run. Effective decrypt settings: agent-supplied overrides the panel.
        let panel = self.decrypt.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let eff_key = input
            .secure_key
            .clone()
            .filter(|k| !k.is_empty())
            .or(panel.key.clone());
        let eff_algo = input.secure_algorithm.clone().unwrap_or(panel.algorithm.clone());
        let eff_mode = input.secure_mode.clone().unwrap_or(panel.mode.clone());
        let eff_riv = input.secure_random_iv.unwrap_or(panel.use_random_iv);

        let mut cfg_map = flatten_yaml_to_map(input.config.as_deref());
        let mut sec_map = flatten_yaml_to_map(input.secure_config.as_deref());

        // Decrypt any ![...] values; refuse loudly if encrypted but no key.
        for map in [&mut cfg_map, &mut sec_map] {
            for val in map.values_mut() {
                if !is_encrypted_value(val) {
                    continue;
                }
                let key = match eff_key.as_deref() {
                    Some(k) => k,
                    None => {
                        return Ok(CallToolResult::error(vec![Content::text(
                            "This config contains encrypted secure values (`![…]`) but no decryption key is \
                             available. The server will NOT pass ciphertext to the script. Either set the key in \
                             DataWeave Studio's MCP Server panel, or pass `secure_key` (plus `secure_algorithm` / \
                             `secure_mode` if not the AES/CBC default) with this call."
                                .to_string(),
                        )]));
                    }
                };
                let t = val.trim();
                let inner = t[2..t.len() - 1].to_string();
                match crate::secure_properties::secure_properties_invoke(
                    self.app.clone(),
                    "decrypt".to_string(),
                    eff_algo.clone(),
                    eff_mode.clone(),
                    key.to_string(),
                    None,
                    inner,
                    eff_riv,
                ) {
                    Ok(plain) => *val = plain,
                    Err(e) => {
                        return Ok(CallToolResult::error(vec![Content::text(format!(
                            "Failed to decrypt a secure value (check the key/algorithm/mode): {}",
                            e
                        ))]))
                    }
                }
            }
        }

        let script = apply_map(apply_map(convert_p_calls(&input.script), &cfg_map, false), &sec_map, true);
        let payload = apply_map(apply_map(input.payload, &cfg_map, false), &sec_map, true);

        // Safe-mode gate (Phase 0): refuse Java interop AND file/network I/O unless
        // Advanced is on. Checked on the SUBSTITUTED script so an injected config
        // value can't smuggle a readUrl past the gate.
        if !self.advanced.load(Ordering::Relaxed) {
            if let Some(reason) = safe_mode_block_reason(&script) {
                return Ok(CallToolResult::error(vec![Content::text(format!(
                    "Safe mode rejected this script: {} is not allowed here — this is a pure-transform sandbox \
                     with no file or network access, so it was NOT run. Rewrite it without that, or ask the user \
                     to enable Advanced mode in DataWeave Studio's MCP panel.",
                    reason
                ))]));
            }
        }

        // Build multipart parts (binary-safe) when provided. base64/value parts run
        // in any mode; filePath parts read the user's disk → Advanced mode only.
        let multipart_json = match input.multipart.as_deref() {
            Some(s) if !s.trim().is_empty() => {
                let parts: Vec<McpPart> = match serde_json::from_str(s) {
                    Ok(p) => p,
                    Err(e) => {
                        return Ok(CallToolResult::error(vec![Content::text(format!(
                            "Invalid `multipart` JSON: {}. Expected an array of {{name, contentType, filename, and one of value|contentBase64|filePath}}.",
                            e
                        ))]))
                    }
                };
                let advanced = self.advanced.load(Ordering::Relaxed);
                let mut normalized = Vec::with_capacity(parts.len());
                for p in parts {
                    if p.file_path.is_some() && !advanced {
                        return Ok(CallToolResult::error(vec![Content::text(format!(
                            "Part '{}' uses `filePath`, which reads the user's disk and is only allowed in Advanced mode. \
                             In Safe mode, pass the bytes yourself as `contentBase64` instead.",
                            p.name
                        ))]));
                    }
                    if let Some(ref b64) = p.content_base64 {
                        use base64::Engine;
                        if base64::engine::general_purpose::STANDARD.decode(b64.trim()).is_err() {
                            return Ok(CallToolResult::error(vec![Content::text(format!(
                                "Part '{}' has invalid base64 in `contentBase64`.",
                                p.name
                            ))]));
                        }
                    }
                    let is_file = p.file_path.is_some();
                    let content_type = p.content_type.unwrap_or_else(|| {
                        if p.value.is_some() { "text/plain".to_string() } else { "application/octet-stream".to_string() }
                    });
                    normalized.push(serde_json::json!({
                        "name": p.name,
                        "value": p.value.unwrap_or_default(),
                        "contentType": content_type,
                        "isFile": is_file,
                        "filePath": p.file_path,
                        "filename": p.filename,
                        "contentBase64": p.content_base64,
                    }));
                }
                Some(serde_json::Value::Array(normalized).to_string())
            }
            _ => None,
        };

        // Extra named inputs (e.g. `input account application/json`) — read in the
        // script as `account`, `lookup`, etc. `content` parts run in any mode;
        // `filePath` parts read the user's disk → Advanced mode only.
        let named_inputs_json = match input.named_inputs.as_deref() {
            Some(s) if !s.trim().is_empty() => {
                let inputs: Vec<McpNamedInput> = match serde_json::from_str(s) {
                    Ok(v) => v,
                    Err(e) => {
                        return Ok(CallToolResult::error(vec![Content::text(format!(
                            "Invalid `named_inputs` JSON: {}. Expected an array of {{name, mimeType, and one of content|filePath}}.",
                            e
                        ))]))
                    }
                };
                let advanced = self.advanced.load(Ordering::Relaxed);
                let mut normalized = Vec::with_capacity(inputs.len());
                for ni in inputs {
                    if ni.file_path.is_some() && !advanced {
                        return Ok(CallToolResult::error(vec![Content::text(format!(
                            "Named input '{}' uses `filePath`, which reads the user's disk and is only allowed in \
                             Advanced mode. In Safe mode, pass the data inline as `content` instead.",
                            ni.name
                        ))]));
                    }
                    normalized.push(serde_json::json!({
                        "name": ni.name,
                        "content": ni.content.unwrap_or_default(),
                        "mimeType": ni.mime_type.unwrap_or_else(|| "application/json".to_string()),
                        "filePath": ni.file_path,
                    }));
                }
                serde_json::Value::Array(normalized).to_string()
            }
            _ => "[]".to_string(),
        };

        // Custom `.dwl` modules so `import x from MyModule` resolves. Each module
        // body runs through the SAME safe-mode gate as the script — an agent must
        // not be able to smuggle java!/readUrl/dw::io into an imported module.
        let modules_json = match input.modules.as_deref() {
            Some(s) if !s.trim().is_empty() && s.trim() != "[]" => {
                let mods: Vec<McpModule> = match serde_json::from_str(s) {
                    Ok(v) => v,
                    Err(e) => {
                        return Ok(CallToolResult::error(vec![Content::text(format!(
                            "Invalid `modules` JSON: {}. Expected an array of {{name, content}}.",
                            e
                        ))]))
                    }
                };
                if !self.advanced.load(Ordering::Relaxed) {
                    for m in &mods {
                        if let Some(reason) = safe_mode_block_reason(&m.content) {
                            return Ok(CallToolResult::error(vec![Content::text(format!(
                                "Safe mode rejected module '{}': {} is not allowed here — modules run in the same \
                                 pure-transform sandbox as the script, with no file or network access, so nothing \
                                 was run. Rewrite the module without that, or ask the user to enable Advanced mode.",
                                m.name, reason
                            ))]));
                        }
                    }
                }
                let arr: Vec<serde_json::Value> = mods
                    .into_iter()
                    .map(|m| serde_json::json!({ "name": m.name, "content": m.content }))
                    .collect();
                Some(serde_json::Value::Array(arr).to_string())
            }
            _ => None,
        };

        self.requests.fetch_add(1, Ordering::Relaxed);
        let state = self.app.state::<crate::dw_runner::RunState>();
        let result = crate::dw_runner::run_dataweave(
            self.app.clone(),
            state,
            script,
            payload,
            input.input_mime_type,
            input.attributes.unwrap_or_else(|| "{}".to_string()),
            input.vars.unwrap_or_else(|| "{}".to_string()),
            named_inputs_json, // extra named inputs
            None,              // payload file
            None,              // classpath — never hand an agent a classpath
            None,              // timeout (default)
            multipart_json,    // multipart parts (binary-safe)
            modules_json,      // custom .dwl modules (safe-mode scanned above)
            input.trace,       // trace mode — capture log(...) output
            None,              // target runtime — not exposed over MCP yet
            None,              // debug — agents run, they don't step
            None,
            input.value_trace, // value trace — every expression's real value
            Some(!self.advanced.load(Ordering::Relaxed)), // Safe mode: engine privileges off
            None, // no saved key
        )
        .await
        .map_err(|e| rmcp::ErrorData::internal_error(e, None))?;

        // Trace logs (captured `log(...)` output) appended below the result so an
        // agent can inspect intermediate pipeline values without restructuring it.
        let trace_block = match &result.logs {
            Some(logs) if !logs.is_empty() => {
                format!("\n\n--- trace (log output, {} line{}) ---\n{}", logs.len(), if logs.len() == 1 { "" } else { "s" }, logs.join("\n"))
            }
            _ => String::new(),
        };

        // Value trace: what each expression actually evaluated to. Rendered as a
        // flat table rather than JSON — it is read by a model, and a JSON wrapper
        // would cost tokens without adding meaning.
        let value_trace_block = match &result.trace {
            Some(rows) if !rows.is_empty() => {
                let mut t = format!(
                    "\n\n--- value trace ({} expression{}) ---",
                    rows.len(),
                    if rows.len() == 1 { "" } else { "s" }
                );
                for r in rows {
                    let times = if r.count > 1 { format!(" x{}", r.count) } else { String::new() };
                    // First line of the error only. The full exception, stack trace
                    // and source excerpt are already in the ERROR block above, and
                    // repeating all of it once per failed row buried the actual
                    // values under kilobytes of duplicate text.
                    let val = match &r.error {
                        Some(e) => format!("!! {}", e.lines().next().unwrap_or(e)),
                        None => r.value.clone(),
                    };
                    t.push_str(&format!(
                        "\n{}:{}  {}  =>  ({}){} {}",
                        r.line, r.column, r.expression, r.type_name, times, val
                    ));
                }
                t
            }
            _ => String::new(),
        };

        if let Some(err) = result.error {
            let loc = match result.error_line {
                Some(l) => format!(
                    " (line {}{})",
                    l,
                    result
                        .error_column
                        .map(|c| format!(", col {}", c))
                        .unwrap_or_default()
                ),
                None => String::new(),
            };
            Ok(CallToolResult::error(vec![Content::text(format!(
                "ERROR{}:\n{}{}{}",
                loc, err, trace_block, value_trace_block
            ))]))
        } else {
            Ok(CallToolResult::success(vec![Content::text(format!(
                "{}{}{}",
                result.output, trace_block, value_trace_block
            ))]))
        }
    }

    #[tool(
        description = "Run a `dw::test` suite on the local engine and report which assertions passed. Use this to PROVE a transform is right instead of eyeballing one sample: write a suite whose body is a `describedBy` block containing `in do { ... must ... }` tests, and this returns a pass/fail tree plus the failure message for anything that broke. `dw::test::Tests` and `dw::test::Asserts` are compiled into this engine, so just import them. Prefer this over validate_and_run_dataweave whenever the user asks for tests, or whenever a transform has edge cases worth pinning down."
    )]
    async fn run_dataweave_tests(
        &self,
        Parameters(input): Parameters<TestInput>,
    ) -> Result<CallToolResult, rmcp::ErrorData> {
        let suite = input.suite.trim().to_string();
        if suite.is_empty() {
            return Ok(CallToolResult::error(vec![Content::text(
                "`suite` is empty. Pass a dw::test suite whose body is a `describedBy` block.".to_string(),
            )]));
        }
        // A suite is an ordinary script that happens to return a test report, so it
        // goes through the same runner — and therefore the same Safe-mode gate.
        if !self.advanced.load(Ordering::Relaxed) {
            if let Some(reason) = safe_mode_block_reason(&suite) {
                return Ok(CallToolResult::error(vec![Content::text(format!(
                    "Safe mode rejected this suite: {} is not allowed here. It was NOT run.",
                    reason
                ))]));
            }
        }

        self.requests.fetch_add(1, Ordering::Relaxed);
        let state = self.app.state::<crate::dw_runner::RunState>();
        let result = crate::dw_runner::run_dataweave(
            self.app.clone(),
            state,
            suite,
            input.payload.unwrap_or_else(|| "{}".to_string()),
            input.payload_mime_type.unwrap_or_else(default_mime),
            "{}".to_string(),
            "{}".to_string(),
            "[]".to_string(),
            None, None, None, None, None, None, None, None, None, None,
            Some(!self.advanced.load(Ordering::Relaxed)),
            None, // no saved key
        )
        .await
        .map_err(|e| rmcp::ErrorData::internal_error(e, None))?;

        if let Some(err) = result.error {
            let loc = result
                .error_line
                .map(|l| format!(" (line {})", l))
                .unwrap_or_default();
            return Ok(CallToolResult::error(vec![Content::text(format!(
                "The suite did not compile or run{}:\n{}",
                loc, err
            ))]));
        }

        let report: serde_json::Value = match serde_json::from_str(&result.output) {
            Ok(v) => v,
            Err(_) => {
                return Ok(CallToolResult::error(vec![Content::text(format!(
                    "The suite ran but did not return a test report. Its body must be a `describedBy` block. It returned:\n{}",
                    result.output
                ))]))
            }
        };

        let mut tree = String::new();
        let (mut passed, mut failed) = (0u32, 0u32);
        format_test_node(&report, 0, &mut tree, &mut passed, &mut failed);
        let summary = format!(
            "\n{} passed, {} failed in {}ms",
            passed, failed, result.execution_time_ms
        );
        let text = format!("{}{}", tree, summary);
        if failed > 0 {
            Ok(CallToolResult::error(vec![Content::text(text)]))
        } else {
            Ok(CallToolResult::success(vec![Content::text(text)]))
        }
    }

    #[tool(
        description = "Check a DataWeave script WITHOUT running it, using the engine's own type checker and linter. Reports undefined references, wrong argument counts, syntax errors, type mismatches, insecure hash algorithms (MD5/SHA-1), leftover log() calls and unused imports, each with a line/column and a rule id. Use this when you have no sample payload to run against, when reviewing a script someone else wrote, or as a fast first pass before validate_and_run_dataweave. A clean script returns nothing. This does NOT replace running: it cannot tell you the output is wrong, only that the code is."
    )]
    async fn lint_dataweave(
        &self,
        Parameters(input): Parameters<LintInput>,
    ) -> Result<CallToolResult, rmcp::ErrorData> {
        // Type checking compiles the script, which is enough to load a Java class,
        // so it goes through the same Safe-mode gate as a run.
        if !self.advanced.load(Ordering::Relaxed) {
            if let Some(reason) = safe_mode_block_reason(&input.script) {
                return Ok(CallToolResult::error(vec![Content::text(format!(
                    "Safe mode rejected this script: {} is not allowed here. It was NOT compiled.",
                    reason
                ))]));
            }
        }
        self.requests.fetch_add(1, Ordering::Relaxed);
        let payload = input.payload.unwrap_or_default();
        let res = crate::dw_server::tooling(
            &self.app,
            "typeCheck",
            &input.script,
            0,
            &payload,
            &[],
            "",
            "",
            &input.payload_mime_type.unwrap_or_else(default_mime),
            1,
            "",
            "",
            "",
            "",
        )
        .map_err(|e| rmcp::ErrorData::internal_error(e, None))?;

        let messages = res.get("messages").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        if messages.is_empty() {
            return Ok(CallToolResult::success(vec![Content::text(
                "No problems found.".to_string(),
            )]));
        }
        let mut out = String::new();
        for m in &messages {
            let sev = m.get("severity").and_then(|v| v.as_str()).unwrap_or("error");
            let code = m.get("code").and_then(|v| v.as_str()).unwrap_or("");
            let text = m.get("message").and_then(|v| v.as_str()).unwrap_or("");
            let line = m.get("location").and_then(|l| l.get("startLine")).and_then(|v| v.as_i64());
            let col = m.get("location").and_then(|l| l.get("startColumn")).and_then(|v| v.as_i64());
            let at = match (line, col) {
                (Some(l), Some(c)) => format!("line {}, col {}", l, c),
                (Some(l), None) => format!("line {}", l),
                _ => "somewhere".to_string(),
            };
            out.push_str(&format!("[{}] {}: {} ({})\n", sev, at, text, code));
            let fixes: Vec<String> = m
                .get("quickFixes")
                .and_then(|v| v.as_array())
                .map(|a| {
                    a.iter()
                        .filter_map(|f| f.get("name").and_then(|v| v.as_str()).map(str::to_string))
                        .collect()
                })
                .unwrap_or_default();
            if !fixes.is_empty() {
                out.push_str(&format!("    available fixes: {}\n", fixes.join(", ")));
            }
        }
        out.push_str(&format!("\n{} problem{} found.", messages.len(), if messages.len() == 1 { "" } else { "s" }));
        Ok(CallToolResult::success(vec![Content::text(out)]))
    }

    #[tool(
        description = "Encrypt or decrypt MuleSoft secure-properties values, byte-compatible with the Mule runtime (uses the official secure-properties-tool). `operation:\"encrypt\"` turns a plaintext secret into the `![base64]` form you put in a secure config; `operation:\"decrypt\"` reads one (accepts the inner base64 OR the full `![...]`). Pass `value` for one, or `values` (a JSON array) for a whole config file at once. For a file, read it yourself, pass the values you judge to be secrets, and write the results back in place; already-encrypted values passed to encrypt (and plaintext passed to decrypt) come back untouched, so re-running is safe. Default cipher is AES/CBC. Pure local crypto, so it is allowed in Safe mode."
    )]
    async fn secure_properties(
        &self,
        Parameters(input): Parameters<SecurePropsInput>,
    ) -> Result<CallToolResult, rmcp::ErrorData> {
        let op = input.operation.trim().to_lowercase();
        if op != "encrypt" && op != "decrypt" {
            return Ok(CallToolResult::error(vec![Content::text(
                "`operation` must be \"encrypt\" or \"decrypt\".".to_string(),
            )]));
        }
        // One value or a batch — a config file is the common case and calling this
        // tool twelve times for one file is miserable for everyone.
        let batch = input.values.as_deref().map_or(false, |j| !j.trim().is_empty() && j.trim() != "[]");
        let items: Vec<String> = match input.values.as_deref() {
            Some(j) if !j.trim().is_empty() && j.trim() != "[]" => match serde_json::from_str(j) {
                Ok(v) => v,
                Err(e) => {
                    return Ok(CallToolResult::error(vec![Content::text(format!(
                        "Invalid `values` JSON: {}. Expected an array of strings.",
                        e
                    ))]))
                }
            },
            _ => match input.value.clone() {
                Some(v) => vec![v],
                None => {
                    return Ok(CallToolResult::error(vec![Content::text(
                        "Pass `value` (one string) or `values` (a JSON array of strings).".to_string(),
                    )]))
                }
            },
        };

        let algorithm = input.algorithm.unwrap_or_else(|| "AES".to_string());
        let mode = input.mode.unwrap_or_else(|| "CBC".to_string());
        let use_random_iv = input.use_random_iv.unwrap_or(false);
        self.requests.fetch_add(1, Ordering::Relaxed);

        let total = items.len();
        let mut out_lines = Vec::with_capacity(total);
        for raw in items {
            let t = raw.trim();
            let wrapped = t.len() > 3 && t.starts_with("![") && t.ends_with(']');
            // Already in the target state — hand it back untouched. Double-encrypting
            // is the classic way to make a config file unrecoverable. Only a batch
            // skips unwrapped values on decrypt: a single `value` may legitimately be
            // bare base64, which is what the one-at-a-time form has always accepted.
            if (op == "encrypt" && wrapped) || (op == "decrypt" && batch && !wrapped) {
                out_lines.push(raw);
                continue;
            }
            // Be forgiving: for decrypt, accept the full `![...]` wrapper too.
            let value = if op == "decrypt" && wrapped { t[2..t.len() - 1].to_string() } else { raw.clone() };
            match crate::secure_properties::secure_properties_invoke(
                self.app.clone(),
                op.clone(),
                algorithm.clone(),
                mode.clone(),
                input.key.clone(),
                None,
                value,
                use_random_iv,
            ) {
                // encrypt → wrap in ![...] so it can be pasted straight into a config.
                Ok(o) => out_lines.push(if op == "encrypt" { format!("![{}]", o) } else { o }),
                Err(e) => {
                    return Ok(CallToolResult::error(vec![Content::text(format!(
                        "secure-properties {} failed on value {} of {} (check key / algorithm / mode): {}",
                        op,
                        out_lines.len() + 1,
                        total,
                        e
                    ))]))
                }
            }
        }
        Ok(CallToolResult::success(vec![Content::text(out_lines.join("\n"))]))
    }

    #[tool(
        description = "Ask the engine what is IN SCOPE at one point in a script: every visible variable with its INFERRED type, plus the functions the script itself declares, one line per overload. Inside a `map`/`filter` lambda this is the only way to learn what the lambda parameter actually is (e.g. `item` is `{ price: Number, name: String }`), which is exactly what you need before writing the body. Pass `line` (1-based, as reported by lint/run errors) and optionally `column`; with no position it answers at the end of the script. Supply `payload` so `payload` resolves to its real shape. This lists the SCRIPT's own names only. For standard-library functions, use dw_function_reference."
    )]
    async fn dw_scope_at(
        &self,
        Parameters(input): Parameters<ScopeInput>,
    ) -> Result<CallToolResult, rmcp::ErrorData> {
        // Answering this compiles the script, same as a run, so it takes the
        // same Safe-mode gate.
        if !self.advanced.load(Ordering::Relaxed) {
            if let Some(reason) = safe_mode_block_reason(&input.script) {
                return Ok(CallToolResult::error(vec![Content::text(format!(
                    "Safe mode rejected this script: {} is not allowed here. It was NOT compiled.",
                    reason
                ))]));
            }
        }
        self.requests.fetch_add(1, Ordering::Relaxed);

        // Line/column -> character offset. Lines are 1-based to match what every
        // other tool here reports; a column past the end of the line just lands
        // at the end of it.
        let offset = match input.line {
            None => input.script.chars().count(),
            Some(line) => {
                let mut at = 0usize;
                let mut found = None;
                for (i, text) in input.script.split('\n').enumerate() {
                    let len = text.trim_end_matches('\r').chars().count();
                    if i as u32 + 1 == line {
                        let col = input.column.unwrap_or(u32::MAX).saturating_sub(1) as usize;
                        found = Some(at + col.min(len));
                        break;
                    }
                    at += text.chars().count() + 1;
                }
                found.unwrap_or_else(|| input.script.chars().count())
            }
        };

        let payload = input.payload.unwrap_or_default();
        let mime = input.payload_mime_type.unwrap_or_else(default_mime);
        let vars = crate::dw_server::tooling(
            &self.app, "visibleVariables", &input.script, offset, &payload, &[], "", "", &mime, 1, "", "", "", "",
        )
        .map_err(|e| rmcp::ErrorData::internal_error(e, None))?;
        let funs = crate::dw_server::tooling(
            &self.app, "availableFunctions", &input.script, offset, &payload, &[], "", "", &mime, 1, "", "", "", "",
        )
        .map_err(|e| rmcp::ErrorData::internal_error(e, None))?;

        let mut out = match input.line {
            Some(l) => format!("In scope at line {}:\n", l),
            None => "In scope at the end of the script:\n".to_string(),
        };

        // Inferred types arrive pretty-printed over several lines, which is
        // unreadable in a list — flatten each one to a single line.
        let flatten = |t: &str| t.split_whitespace().collect::<Vec<_>>().join(" ");

        let variables = vars.get("variables").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        if variables.is_empty() {
            out.push_str("\nNo variables visible here.\n");
        } else {
            out.push_str("\nVariables\n");
            for v in &variables {
                let name = v.get("name").and_then(|x| x.as_str()).unwrap_or("?");
                let ty = v.get("type").and_then(|x| x.as_str()).unwrap_or("Any");
                out.push_str(&format!("  {} : {}\n", name, flatten(ty)));
            }
        }

        // The script's own functions also show up in the variable list above, so
        // this looks redundant — until the script overloads a name. There the
        // variable list collapses the overloads into one union signature
        // (`(x: Number | String) -> String`, which is not a thing you can call),
        // and only this list shows the two real signatures.
        let functions = funs.get("functions").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        if !functions.is_empty() {
            out.push_str("\nFunctions declared in this script, one line per overload\n");
            for f in &functions {
                // The engine qualifies these with the document's own module path
                // (`/main::addTax`), which is an artefact of how the script is
                // loaded — the call site just writes `addTax`.
                let name = f
                    .get("name")
                    .and_then(|x| x.as_str())
                    .unwrap_or("?")
                    .rsplit("::")
                    .next()
                    .unwrap_or("?");
                let params: Vec<String> = f
                    .get("params")
                    .and_then(|v| v.as_array())
                    .map(|a| {
                        a.iter()
                            .map(|p| {
                                let pn = p.get("name").and_then(|x| x.as_str()).unwrap_or("_");
                                match p.get("type").and_then(|x| x.as_str()) {
                                    Some(t) => format!("{}: {}", pn, flatten(t)),
                                    None => pn.to_string(),
                                }
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                let returns = f
                    .get("returns")
                    .and_then(|x| x.as_str())
                    .map(|r| format!(" -> {}", flatten(r)))
                    .unwrap_or_default();
                out.push_str(&format!("  {}({}){}\n", name, params.join(", "), returns));
            }
        }

        out.push_str("\nStandard-library functions are not listed here; see dw_function_reference.");
        Ok(CallToolResult::success(vec![Content::text(out)]))
    }

    #[tool(
        description = "Migrate a DataWeave 1.0 script (Mule 3) to 2.0. The language is converted by MuleSoft's own DW 1 -> 2 converter (directives, when/otherwise, :type coercions, operator calls, namespaces, flowVars). Mule 3 runtime leftovers (inboundProperties, outboundProperties, sessionVars, lookup, p()) are then rewritten or flagged with `// ⚠` comments. If the converter cannot parse the script, a line-by-line fallback is used and the result says so. ALWAYS run the result through validate_and_run_dataweave before presenting it."
    )]
    async fn migrate_dw_1_to_2(
        &self,
        Parameters(input): Parameters<MigrateInput>,
    ) -> Result<CallToolResult, rmcp::ErrorData> {
        self.requests.fetch_add(1, Ordering::Relaxed);
        let out = match crate::dw_server::migrate(&self.app, &input.script) {
            Ok(converted) => crate::dw_migrate::migrate_dw1_to_2(&converted),
            Err(e) => format!(
                "// ⚠ MuleSoft's converter could not parse this script ({}). This is a line-by-line fallback; check it carefully.\n{}",
                e.lines().next().unwrap_or(""),
                crate::dw_migrate::migrate_dw1_to_2(&input.script)
            ),
        };
        Ok(CallToolResult::success(vec![Content::text(out)]))
    }

    #[tool(
        description = "Pretty-print / reformat a DataWeave script using the engine's own IDE formatter (canonical indentation & spacing, the same one DataWeave editors use). Returns the formatted script."
    )]
    async fn format_dataweave(
        &self,
        Parameters(input): Parameters<FormatInput>,
    ) -> Result<CallToolResult, rmcp::ErrorData> {
        self.requests.fetch_add(1, Ordering::Relaxed);
        match crate::dw_server::format(&self.app, &input.script) {
            Ok(out) => Ok(CallToolResult::success(vec![Content::text(out)])),
            Err(e) => Ok(CallToolResult::error(vec![Content::text(format!("Format failed: {}", e))])),
        }
    }

    #[tool(
        description = "Before a Mule upgrade, compile every DataWeave script in a project folder on BOTH DataWeave versions and report what breaks. Covers every .dwl file and every inline Transform in the flow XML; each project's own modules and schemas resolve, and ${property} placeholders are filled the way Mule fills them. Versions can be Mule versions (\"4.4\" to \"4.9\") or DataWeave versions (\"2.4.0\"); a Mule version means its latest DataWeave patch. Returns a Markdown report: scripts that compile today but break on the target first, with the engine's error, the line and a fix hint where one is known; then scripts that fail on both and ones the upgrade fixes. Compile only, nothing is run. The first use of a version downloads that engine from MuleSoft's repository (about 30 MB), so it can take a few minutes; later checks are quick. Reads the folder's files, so pass a path the user asked about."
    )]
    async fn upgrade_check(
        &self,
        Parameters(input): Parameters<UpgradeInput>,
    ) -> Result<CallToolResult, rmcp::ErrorData> {
        use tauri::Emitter;
        self.requests.fetch_add(1, Ordering::Relaxed);
        if !std::path::Path::new(&input.folder).is_dir() {
            return Ok(CallToolResult::error(vec![Content::text(format!("Not a folder: {}", input.folder))]));
        }
        // The check lives in the app window (src/upgradeCheck.ts); ask it and wait.
        static NEXT: AtomicU64 = AtomicU64::new(1);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = tokio::sync::oneshot::channel();
        UPGRADE_REPLIES.get_or_init(Default::default).lock().unwrap().insert(id, tx);
        let sent = self.app.emit(
            "mcp-upgrade-check",
            serde_json::json!({ "id": id, "folder": input.folder, "from": input.from, "to": input.to, "includeTests": input.include_tests.unwrap_or(false) }),
        );
        if let Err(e) = sent {
            UPGRADE_REPLIES.get().unwrap().lock().unwrap().remove(&id);
            return Ok(CallToolResult::error(vec![Content::text(format!("Couldn't reach the app window: {}", e))]));
        }
        match tokio::time::timeout(std::time::Duration::from_secs(1800), rx).await {
            Ok(Ok((true, text))) => Ok(CallToolResult::success(vec![Content::text(text)])),
            Ok(Ok((false, text))) => Ok(CallToolResult::error(vec![Content::text(text)])),
            _ => {
                UPGRADE_REPLIES.get().unwrap().lock().unwrap().remove(&id);
                Ok(CallToolResult::error(vec![Content::text("The upgrade check didn't finish within 30 minutes.".to_string())]))
            }
        }
    }

    #[tool(
        description = "OFFLINE DataWeave 2.13 standard-library reference: every function the bundled engine has, with exact signatures, descriptions, and runnable examples. Pass `name` for one function's full doc, `search` for a keyword match list, or no args to list every function name. Use THIS instead of recalling/ web-searching DW syntax; it's the authoritative signature source."
    )]
    async fn dw_function_reference(
        &self,
        Parameters(input): Parameters<FnRefInput>,
    ) -> Result<CallToolResult, rmcp::ErrorData> {
        self.requests.fetch_add(1, Ordering::Relaxed);
        let data = match load_mcp_json(&self.app, "dw_functions.json") {
            Ok(v) => v,
            Err(e) => return Ok(CallToolResult::error(vec![Content::text(e)])),
        };
        let obj = match data.as_object() {
            Some(o) => o,
            None => return Ok(CallToolResult::error(vec![Content::text("Function reference is malformed.".to_string())])),
        };
        if let Some(name) = input.name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(k) = obj.keys().find(|k| k.eq_ignore_ascii_case(name)) {
                return Ok(CallToolResult::success(vec![Content::text(format_fn_doc(k, &obj[k]))]));
            }
            let nl = name.to_lowercase();
            let near: Vec<&str> = obj.keys().filter(|k| k.to_lowercase().contains(&nl)).map(|s| s.as_str()).take(40).collect();
            let msg = if near.is_empty() {
                format!("No DataWeave function named '{}'. Use `search`, or omit args to list all.", name)
            } else {
                format!("No exact match for '{}'. Closest names: {}", name, near.join(", "))
            };
            return Ok(CallToolResult::error(vec![Content::text(msg)]));
        }
        if let Some(q) = input.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let ql = q.to_lowercase();
            let mut lines: Vec<String> = Vec::new();
            for (k, v) in obj {
                if format!("{} {}", k, v).to_lowercase().contains(&ql) {
                    let sig = v.get("overloads").and_then(|o| o.as_array()).and_then(|a| a.first())
                        .and_then(|o| o.get("signature")).and_then(|s| s.as_str()).unwrap_or("");
                    lines.push(format!("{}: {}", k, sig));
                }
            }
            lines.sort();
            let body = if lines.is_empty() {
                format!("No functions match '{}'.", q)
            } else {
                format!("{} match(es) for '{}':\n{}", lines.len(), q, lines.join("\n"))
            };
            return Ok(CallToolResult::success(vec![Content::text(body)]));
        }
        let mut names: Vec<&str> = obj.keys().map(|s| s.as_str()).collect();
        names.sort();
        Ok(CallToolResult::success(vec![Content::text(format!(
            "{} DataWeave functions (pass `name` for full docs, `search` to filter):\n{}",
            names.len(),
            names.join(", ")
        ))]))
    }

    #[tool(
        description = "OFFLINE DataWeave cookbook: validated recipes (each runs cleanly on this engine) for common MuleSoft tasks: array/object/string transforms, XML/CSV, dates, error handling. Pass `id` for a full recipe (input + script + output), `search`/`category` to filter, or no args to list all. Great for grabbing a verified starting pattern before writing a complex transform."
    )]
    async fn dw_cookbook(
        &self,
        Parameters(input): Parameters<CookbookInput>,
    ) -> Result<CallToolResult, rmcp::ErrorData> {
        self.requests.fetch_add(1, Ordering::Relaxed);
        let data = match load_mcp_json(&self.app, "dw_cookbook.json") {
            Ok(v) => v,
            Err(e) => return Ok(CallToolResult::error(vec![Content::text(e)])),
        };
        let arr = match data.as_array() {
            Some(a) => a,
            None => return Ok(CallToolResult::error(vec![Content::text("Cookbook is malformed.".to_string())])),
        };
        let g = |r: &serde_json::Value, k: &str| r.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
        if let Some(id) = input.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(r) = arr.iter().find(|r| g(r, "id").eq_ignore_ascii_case(id)) {
                return Ok(CallToolResult::success(vec![Content::text(format_recipe(r))]));
            }
            return Ok(CallToolResult::error(vec![Content::text(format!(
                "No recipe with id '{}'. Omit `id` to list all.", id
            ))]));
        }
        let search = input.search.as_deref().map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
        let category = input.category.as_deref().map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
        let mut lines: Vec<String> = Vec::new();
        for r in arr {
            if let Some(ref c) = category {
                if !g(r, "category").to_lowercase().contains(c) { continue; }
            }
            if let Some(ref q) = search {
                let hay = format!("{} {} {}", g(r, "name"), g(r, "description"), g(r, "script")).to_lowercase();
                if !hay.contains(q) { continue; }
            }
            lines.push(format!("{}: {} [{} · {}]", g(r, "id"), g(r, "name"), g(r, "category"), g(r, "difficulty")));
        }
        let body = if lines.is_empty() {
            "No recipes match. Omit args to list all.".to_string()
        } else {
            format!("{} recipe(s) (pass `id` for the full recipe):\n{}", lines.len(), lines.join("\n"))
        };
        Ok(CallToolResult::success(vec![Content::text(body)]))
    }
}

#[tool_handler]
impl ServerHandler for DwTools {
    fn get_info(&self) -> ServerInfo {
        // ServerInfo is #[non_exhaustive] — build from default, then set fields.
        // `instructions` is injected into the agent's system prompt by good MCP
        // clients, so this is where we make a cold agent verify-before-presenting
        // and know the exact input shape (no web-search, no trial-and-error).
        // The Java line is DYNAMIC on the live Safe/Advanced flag so the docs
        // never lie about whether `import java!` will be accepted.
        let java_line = if self.advanced.load(Ordering::Relaxed) {
            "- Advanced mode is ON: scripts have FULL local access — `import java!…` works, and `readUrl` / \
             `dw::io` can read local files (file://) and reach the network. Treat results like code you ran \
             locally."
        } else {
            "- Safe mode (the default) is a PURE-TRANSFORM SANDBOX enforced by the engine: Java interop, `readUrl`, \
             `dw::io`, `eval`/`run` and environment variables are refused, so there is no file or network \
             access. A script sees only the payload/inputs you pass. (`dw::core::Java` is not bundled either.)"
        };
        // Built by concatenation (not format!) — the text contains literal
        // ${key} braces that format! would try to parse as placeholders.
        let mut info = ServerInfo::default();
        // CRITICAL: advertise the `tools` capability. We override get_info (for
        // dynamic instructions), which means we DON'T inherit the tools capability
        // the #[tool_handler] macro would normally set — and ServerInfo::default()
        // has empty capabilities. Spec-compliant clients (Claude Code, Claude
        // Desktop, Cursor) read this during initialize; with no `tools` capability
        // they skip tools/list entirely and the agent sees ZERO tools (only the
        // instructions). curl/loose clients that call tools/list blindly still work,
        // which is why this hid for so long.
        info.capabilities = ServerCapabilities::builder().enable_tools().build();
        info.instructions = Some(
            [
                "# DataWeave Studio — local DataWeave 2.0 engine\n\
                 You can run REAL DataWeave 2.0 against a payload on the user's machine via the \
                 `validate_and_run_dataweave` tool. This is the genuine DataWeave 2.13 runtime, so its \
                 output and errors are authoritative.\n\n\
                 ## Rules (always follow)\n\
                 1. VALIDATE BEFORE PRESENTING — never show the user a DataWeave script you have not run \
                 successfully with `validate_and_run_dataweave`. Don't reason about whether it compiles; run it.\n\
                 2. FIX-AND-RETRY — on error, read the line/column + message, correct the script, and call \
                 the tool again. Repeat until `isError` is false. Do NOT web-search DataWeave syntax — the \
                 tool's error is the ground truth, and guessing just burns tokens.\n\
                 3. Present only verified scripts; ideally show the sample input and the output you confirmed.\n\
                 4. RUN ≠ CORRECT — `isError:false` means the script COMPILED and produced output, not that every \
                 input field was captured. DataWeave's plain selectors return only the FIRST match for a repeated \
                 name, so a script can silently drop data with no error. When the input has repeated element/key \
                 names (common in XML/SOAP), compare `payload…*name` (all matches, as an array) against \
                 `payload…name` (first only) and confirm the count is what you expect.\n\
                 5. INSPECT INTERMEDIATE VALUES — when a transform compiles but the output looks wrong, set \
                 `value_trace:true`. Every expression in the script comes back with what it actually evaluated \
                 to, so you read the broken stage instead of guessing at it — no `log()` calls, no edits. \
                 (`trace:true` is the narrower version: it captures only what your own `log(\"label\", expr)` \
                 calls emit. Use it when you want a few labelled checkpoints rather than everything.)\n\
                 6. PROVE IT WITH TESTS — when the user asks for tests, or a transform has edge cases worth \
                 pinning down, write a `dw::test` suite and run it with `run_dataweave_tests`. One sample \
                 output is evidence; a passing suite is proof.\n\
                 7. NO PAYLOAD TO RUN AGAINST? — use `lint_dataweave`. It type-checks and lints without \
                 executing, so you can still catch undefined references, wrong arity, bad hashes and syntax \
                 errors in a script you cannot run.\n\
                 8. PLANNING A MULE UPGRADE? — `upgrade_check` takes a project folder and two versions \
                 (\"4.4\" to \"4.9\") and lists every script that compiles today but breaks on the target.\n\n\
                 ## Writing the `script`\n\
                 - A bare body works: `payload map (x) -> x * 2` runs as `%dw 2.0` with `output application/json`.\n\
                 - For any non-JSON output you MUST write the header yourself: `%dw 2.0` / `output application/xml` / `---` / body.\n\
                 - `payload` refers to the input you pass; its format follows `input_mime_type`.\n\n\
                 ## Optional inputs (pass only when the script uses them)\n\
                 - `attributes` (JSON object): inbound HTTP attributes — `attributes.method`, `attributes.headers.*`, \
                 `attributes.queryParams.*`, `attributes.uriParams.*`.\n\
                 - `vars` (JSON object): flow variables, read as `vars.name`.\n\
                 - `named_inputs` (JSON array): extra inputs beyond payload, e.g. `[{\"name\":\"account\",\
                 \"mimeType\":\"application/json\",\"content\":\"{...}\"}]` — read in the script as `account`. \
                 The engine declares `input <name> <mime>` for each.\n\
                 - `config` / `secure_config` (YAML): values for ${key} / ${secure::key} placeholders, \
                 substituted before the run. Encrypted MuleSoft values (`![...]`) ARE decrypted first if a key \
                 is available (set in the panel, or pass `secure_key` + optional `secure_algorithm`/`secure_mode`); \
                 if a `![...]` value appears with no key, the run is rejected (never run with ciphertext).\n\n\
                 ## Limits\n",
                java_line,
                "\n- `payload` is TEXT: json, xml, csv, yaml, x-www-form-urlencoded all work via `input_mime_type`. \
                 For multipart/form-data use the `multipart` param (read parts as `payload.parts.<name>.content`); \
                 pass binary files as `contentBase64` (any mode) — never as raw text in `payload`, which corrupts bytes.",
            ]
            .concat(),
        );
        info
    }
}

// ── Lifecycle (start / stop / status) ───────────────────────────────────────

struct Running {
    /// The axum server. Stop aborts it: a graceful shutdown could stall and keep
    /// the port bound, so the next Start failed with "Couldn't bind".
    task: tauri::async_runtime::JoinHandle<()>,
    port: u16,
    advanced: Arc<AtomicBool>,
    requests: Arc<AtomicU64>,
    started: Instant,
}

#[derive(Default)]
pub struct McpState {
    running: Mutex<Option<Running>>,
    /// Session-only decryption settings for `![...]` secure values. Lives on the
    /// state (not Running) so it survives start/stop and can be set before start.
    decrypt: Arc<Mutex<DecryptSettings>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpStatus {
    pub running: bool,
    pub port: Option<u16>,
    pub advanced: bool,
    pub uptime_secs: u64,
    pub requests: u64,
    /// Whether a panel decryption key is currently set (never the key itself).
    pub decrypt_key_set: bool,
}

fn stop_inner(state: &McpState) {
    if let Some(r) = state.running.lock().unwrap_or_else(|e| e.into_inner()).take() {
        r.task.abort();
    }
}

/// POST /run is our own route, so it doesn't get rmcp's Host check. Binding to
/// 127.0.0.1 keeps other machines out but not a web page in your own browser:
///
/// - A `Host` that isn't loopback means DNS rebinding (a site whose name now
///   points at 127.0.0.1), so it's refused.
/// - Browsers put `Origin` on every POST a page makes, same-site or not, while
///   curl, Python and MCP clients don't send it. Refusing it keeps pages out
///   even if one gets past the Host check.
/// "127.0.0.1:4675", "localhost", "[::1]:4675" are loopback; anything else isn't.
fn is_loopback_host(host: &str) -> bool {
    let name = if host.starts_with('[') {
        host.split(']').next().map(|h| format!("{}]", h)).unwrap_or_default()
    } else {
        host.split(':').next().unwrap_or("").to_string()
    };
    matches!(name.as_str(), "127.0.0.1" | "localhost" | "[::1]")
}

async fn guard_run(
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let host = req
        .headers()
        .get(axum::http::header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !is_loopback_host(host) {
        return (axum::http::StatusCode::FORBIDDEN, "Refused: the Host header must be localhost or 127.0.0.1.").into_response();
    }
    if req.headers().contains_key(axum::http::header::ORIGIN) {
        return (axum::http::StatusCode::FORBIDDEN, "Refused: requests from a web page are not accepted.").into_response();
    }
    next.run(req).await
}

/// rmcp's Streamable-HTTP transport hard-rejects (HTTP 406) any request whose
/// `Accept` header doesn't list BOTH `application/json` and `text/event-stream`.
/// Compliant MCP clients send that, but several real clients send only
/// `application/json` (or nothing) and would fail to connect for no good reason.
/// This middleware normalizes the header before rmcp sees it, so every client
/// connects regardless of how picky its HTTP layer is.
async fn normalize_accept(
    mut req: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    // /run refuses every Origin; /mcp is stricter than it was but lets a
    // locally served MCP inspector through. A page on any other site is not an
    // MCP client, and in Advanced mode this endpoint can run Java.
    if req.uri().path().starts_with("/mcp") {
        if let Some(origin) = req.headers().get(axum::http::header::ORIGIN).and_then(|v| v.to_str().ok()) {
            if !is_loopback_host(origin.split("://").nth(1).unwrap_or("")) {
                use axum::response::IntoResponse;
                return (axum::http::StatusCode::FORBIDDEN, "Refused: requests from a web page are not accepted.").into_response();
            }
        }
    }
    let ok = req
        .headers()
        .get(axum::http::header::ACCEPT)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.contains("application/json") && s.contains("text/event-stream"))
        .unwrap_or(false);
    if !ok {
        req.headers_mut().insert(
            axum::http::header::ACCEPT,
            axum::http::HeaderValue::from_static("application/json, text/event-stream"),
        );
    }
    next.run(req).await
}

#[tauri::command]
pub async fn mcp_start(
    app: AppHandle,
    state: tauri::State<'_, McpState>,
    port: u16,
    advanced: bool,
) -> Result<(), String> {
    stop_inner(&state); // idempotent — restart on re-start / port change

    let advanced_flag = Arc::new(AtomicBool::new(advanced));
    let requests = Arc::new(AtomicU64::new(0));
    let app_for_factory = app.clone();
    let flag_for_factory = advanced_flag.clone();
    let req_for_factory = requests.clone();
    let decrypt_for_factory = state.decrypt.clone();

    let service = StreamableHttpService::new(
        move || {
            Ok(DwTools::new(
                app_for_factory.clone(),
                flag_for_factory.clone(),
                req_for_factory.clone(),
                decrypt_for_factory.clone(),
            ))
        },
        Arc::new(LocalSessionManager::default()),
        StreamableHttpServerConfig::default(),
    );

    // Plain HTTP alongside /mcp. MCP is JSON-RPC and awkward to drive from a
    // shell script or a Python driver; this is the same engine behind a POST you
    // can curl. It exists so nobody has to stand up a Mule endpoint just to run
    // a transform over a few thousand rows of production-shaped data.
    let batch_app = app.clone();
    let batch_advanced = advanced_flag.clone();
    let router = axum::Router::new()
        .nest_service("/mcp", service)
        .route(
            "/run",
            axum::routing::post(move |axum::Json(req): axum::Json<BatchRunRequest>| {
                let app = batch_app.clone();
                let advanced = batch_advanced.clone();
                async move { axum::Json(run_batch(app, advanced, req).await) }
            })
            .route_layer(axum::middleware::from_fn(guard_run)),
        )
        .layer(axum::middleware::from_fn(normalize_accept));
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    // A server stopped a moment ago may still be releasing the port, so a
    // restart retries for up to a second before reporting it taken.
    let mut tries = 0;
    let listener = loop {
        match tokio::net::TcpListener::bind(addr).await {
            Ok(l) => break l,
            Err(e) if e.kind() == std::io::ErrorKind::AddrInUse && tries < 10 => {
                tries += 1;
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }
            Err(e) => return Err(format!("Couldn't bind 127.0.0.1:{}: {}", port, e)),
        }
    };
    // On Windows a socket handle is inheritable, so any process started after
    // this (the Java engine, javac) got a copy and kept the port bound after Stop
    // until that process exited.
    #[cfg(windows)]
    let _ = socket2::SockRef::from(&listener).set_no_inherit(true);

    let task = tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    *state.running.lock().unwrap_or_else(|e| e.into_inner()) = Some(Running {
        task,
        port,
        advanced: advanced_flag,
        requests,
        started: Instant::now(),
    });
    Ok(())
}

#[tauri::command]
pub fn mcp_stop(state: tauri::State<'_, McpState>) -> Result<(), String> {
    stop_inner(&state);
    Ok(())
}

#[tauri::command]
pub fn mcp_set_advanced(state: tauri::State<'_, McpState>, advanced: bool) -> Result<(), String> {
    // Live-toggle safe/advanced without restarting the server.
    if let Some(r) = state.running.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        r.advanced.store(advanced, Ordering::Relaxed);
    }
    Ok(())
}

/// Set (or clear) the session-only decryption key + cipher for `![...]` secure
/// values. Pass an empty/None key to clear. Never persisted; never sent over MCP.
#[tauri::command]
pub fn mcp_set_decrypt(
    state: tauri::State<'_, McpState>,
    key: Option<String>,
    algorithm: Option<String>,
    mode: Option<String>,
    use_random_iv: Option<bool>,
) -> Result<(), String> {
    let mut d = state.decrypt.lock().unwrap_or_else(|e| e.into_inner());
    d.key = key.filter(|k| !k.is_empty());
    if let Some(a) = algorithm {
        d.algorithm = a;
    }
    if let Some(m) = mode {
        d.mode = m;
    }
    if let Some(r) = use_random_iv {
        d.use_random_iv = r;
    }
    Ok(())
}

#[tauri::command]
pub fn mcp_status(state: tauri::State<'_, McpState>) -> McpStatus {
    let decrypt_key_set = state
        .decrypt
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .key
        .is_some();
    let g = state.running.lock().unwrap_or_else(|e| e.into_inner());
    match &*g {
        Some(r) => McpStatus {
            running: true,
            port: Some(r.port),
            advanced: r.advanced.load(Ordering::Relaxed),
            uptime_secs: r.started.elapsed().as_secs(),
            requests: r.requests.load(Ordering::Relaxed),
            decrypt_key_set,
        },
        None => McpStatus {
            running: false,
            port: None,
            advanced: false,
            uptime_secs: 0,
            requests: 0,
            decrypt_key_set,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::{apply_map, convert_p_calls, flatten_yaml_to_map, is_encrypted_value, safe_mode_block_reason, substitute_props};

    #[test]
    fn p_calls_become_placeholders() {
        let src = "%dw 2.0\nimport p from Mule\n---\n{ host: p('http.host'), key: Mule::p(\"secure::api.key\"), own: xp('a') }";
        assert_eq!(
            convert_p_calls(src),
            "%dw 2.0\n---\n{ host: \"${http.host}\", key: \"${secure::api.key}\", own: xp('a') }"
        );
        // Already inside quotes: the quotes are reused, not doubled.
        assert_eq!(convert_p_calls("\"p('k')\""), "\"${k}\"");
    }

    #[test]
    fn safe_mode_blocks_io_and_java_but_allows_pure_transforms() {
        assert!(safe_mode_block_reason("payload map (x) -> x * 2").is_none());
        assert!(safe_mode_block_reason("read(payload, \"application/json\")").is_none()); // string parse, not I/O
        assert!(safe_mode_block_reason("import java!java::lang::System").is_some());
        assert!(safe_mode_block_reason("readUrl(\"file:///etc/passwd\", \"text/plain\")").is_some());
    }

    #[test]
    fn run_accepts_only_loopback_hosts() {
        for ok in ["127.0.0.1:4675", "localhost:4675", "localhost", "[::1]:4675", "127.0.0.1"] {
            assert!(super::is_loopback_host(ok), "{} should pass", ok);
        }
        for bad in ["evil.com", "evil.com:4675", "127.0.0.1.evil.com:4675", "localhost.evil.com", "", "[::2]:4675"] {
            assert!(!super::is_loopback_host(bad), "{} should be refused", bad);
        }
        assert!(safe_mode_block_reason("import http from dw::io::http::Client").is_some());
    }

    #[test]
    fn substitutes_config_and_secure_placeholders() {
        let script = "{ host: \"${db.host}\", pw: \"${secure::db.pw}\", port: ${db.port} }".to_string();
        let config = "db:\n  host: localhost\n  port: 5432";
        let secure = "db:\n  pw: s3cr3t";
        let out = substitute_props(script, Some(config), Some(secure));
        assert_eq!(out, "{ host: \"localhost\", pw: \"s3cr3t\", port: 5432 }");
    }

    #[test]
    fn no_config_is_a_noop() {
        let s = "payload map (x) -> x".to_string();
        assert_eq!(substitute_props(s.clone(), None, None), s);
        assert_eq!(substitute_props(s.clone(), Some("   "), None), s);
    }

    #[test]
    fn detects_encrypted_values() {
        assert!(is_encrypted_value("![r45dsfYG2T8x9KQ==]"));
        assert!(is_encrypted_value("  ![abc]  "));
        assert!(!is_encrypted_value("plaintext"));
        assert!(!is_encrypted_value("![]")); // empty inner — not a real secure value
        assert!(!is_encrypted_value("prefix ![x] suffix"));
    }

    #[test]
    fn flatten_then_apply_roundtrip_matches_substitute_props() {
        // The decrypting path builds maps then applies them; result must equal the
        // original substitute_props for plaintext configs.
        let cfg = flatten_yaml_to_map(Some("db:\n  host: localhost"));
        let sec = flatten_yaml_to_map(Some("db:\n  pw: s3cr3t"));
        let script = "{ h: \"${db.host}\", p: \"${secure::db.pw}\" }".to_string();
        let out = apply_map(apply_map(script, &cfg, false), &sec, true);
        assert_eq!(out, "{ h: \"localhost\", p: \"s3cr3t\" }");
    }

    #[test]
    fn encrypted_value_survives_flatten_for_decrypt_detection() {
        // Encrypted values land in the map verbatim so the run path can detect &
        // decrypt them (or reject when no key).
        let m = flatten_yaml_to_map(Some("db:\n  pw: \"![r45dsfYG2T8x9KQ==]\""));
        assert!(is_encrypted_value(m.get("db.pw").unwrap()));
    }
}

// ── Plain HTTP batch runner (POST /run) ─────────────────────────────────────
// One script, many inputs, on the same loopback server as /mcp. MCP is JSON-RPC
// and awkward to drive from a shell or a Python script; this is the same engine
// behind a POST you can curl. It exists so nobody has to deploy an API endpoint
// just to run a transform over a few thousand rows of production-shaped data.

#[derive(serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BatchRow {
    /// Input payload. A JSON value is serialised as-is; a JSON *string* passes
    /// through verbatim, so XML and CSV payloads aren't wrapped in quotes.
    #[serde(default)]
    payload: Option<serde_json::Value>,
    /// Flow variables for this row — `vars.*` in the script.
    #[serde(default)]
    vars: Option<serde_json::Value>,
    /// Inbound attributes for this row — `attributes.*`.
    #[serde(default)]
    attributes: Option<serde_json::Value>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchRunRequest {
    script: String,
    #[serde(default = "default_mime")]
    payload_mime: String,
    /// Fields for a single run, when `rows` is absent.
    #[serde(flatten)]
    single: BatchRow,
    /// Batch mode: one result per row, in the order given.
    #[serde(default)]
    rows: Option<Vec<BatchRow>>,
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BatchRunResult {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    output: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    execution_time_ms: u128,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchRunResponse {
    #[serde(skip_serializing_if = "Option::is_none")]
    results: Option<Vec<BatchRunResult>>,
    #[serde(flatten, skip_serializing_if = "Option::is_none")]
    single: Option<BatchRunResult>,
}

fn value_to_payload(v: &Option<serde_json::Value>) -> String {
    match v {
        None => "{}".to_string(),
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(other) => other.to_string(),
    }
}

pub async fn run_batch(
    app: AppHandle,
    advanced: Arc<AtomicBool>,
    req: BatchRunRequest,
) -> BatchRunResponse {
    // Same gate as the MCP tool. Loopback is not a trust boundary, and this
    // endpoint would otherwise be an easier route to `java!` than MCP is.
    if !advanced.load(Ordering::Relaxed) {
        if let Some(reason) = safe_mode_block_reason(&req.script) {
            let denied = BatchRunResult {
                ok: false,
                output: None,
                error: Some(format!(
                    "{} is blocked while the MCP server is in Safe mode. Switch to Advanced mode in the MCP panel if you meant to allow it.",
                    reason
                )),
                execution_time_ms: 0,
            };
            return match req.rows {
                Some(rows) => BatchRunResponse {
                    results: Some(vec![denied; rows.len()]),
                    single: None,
                },
                None => BatchRunResponse { results: None, single: Some(denied) },
            };
        }
    }

    let batch = req.rows.is_some();
    let rows = req.rows.unwrap_or_else(|| vec![req.single]);
    let mut out = Vec::with_capacity(rows.len());

    for row in &rows {
        let started = std::time::Instant::now();
        let state = app.state::<crate::dw_runner::RunState>();
        let result = crate::dw_runner::run_dataweave(
            app.clone(),
            state,
            req.script.clone(),
            value_to_payload(&row.payload),
            req.payload_mime.clone(),
            row.attributes.as_ref().map(|v| v.to_string()).unwrap_or_else(|| "{}".into()),
            row.vars.as_ref().map(|v| v.to_string()).unwrap_or_else(|| "{}".into()),
            "[]".to_string(),
            None, None, None, None, None, None, None, None, None, None,
            Some(!advanced.load(Ordering::Relaxed)),
            None, // no saved key
        )
        .await;
        let execution_time_ms = started.elapsed().as_millis();
        out.push(match result {
            Ok(r) if r.error.is_none() => BatchRunResult {
                ok: true, output: Some(r.output), error: None, execution_time_ms,
            },
            Ok(r) => BatchRunResult {
                ok: false, output: None, error: r.error, execution_time_ms,
            },
            Err(e) => BatchRunResult {
                ok: false, output: None, error: Some(e), execution_time_ms,
            },
        });
    }

    if batch {
        BatchRunResponse { results: Some(out), single: None }
    } else {
        BatchRunResponse { results: None, single: out.into_iter().next() }
    }
}
