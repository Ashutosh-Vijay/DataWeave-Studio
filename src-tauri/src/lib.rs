mod dw_migrate;
mod dw_runner;
mod dw_server;
mod jars;
mod mcp_server;
mod module_lib;
mod platform;
mod secure_properties;
mod workspace;

use dw_runner::{RunState, WarmupState};
use dw_server::DwServerState;
use std::sync::Mutex;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Dev-only: expose the WebView2 (Edge/Chromium) Chrome DevTools Protocol on
    // port 9222 so external tooling — e.g. a Playwright MCP server — can attach
    // to the *running* app and screenshot / inspect / drive the real UI,
    // backend `invoke` round-trips included. Must be set before the webview is
    // created, hence the top of `run()`. Windows/WebView2-only (a harmless
    // no-op on macOS/Linux); never compiled into release builds. An already-set
    // value wins, so a second dev app can use another port.
    #[cfg(debug_assertions)]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--remote-debugging-port=9222");
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(WarmupState {
            ready: Mutex::new(false),
            error: Mutex::new(None),
        })
        .manage(RunState {
            child_pid: Mutex::new(None),
            cancelled: Mutex::new(false),
        })
        .manage(DwServerState::new())
        .manage(mcp_server::McpState::default())
        .setup(|app| {
            if cfg!(debug_assertions) {
                use tauri_plugin_log::{Target, TargetKind};
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .targets([
                            // Stdout = the `npm run tauri dev` terminal. Both
                            // Rust-side log::info! AND forwarded JS console.log
                            // (via the plugin's JS API) appear here.
                            Target::new(TargetKind::Stdout),
                            // Webview target lets us write to the in-app dev
                            // console too if the user opens it.
                            Target::new(TargetKind::Webview),
                        ])
                        .build(),
                )?;
            }

            // Boot the long-lived DW evaluation server in a background thread.
            // Pays JVM + DW runtime cold-start once (~1-3s), hidden behind
            // the splash, so every subsequent Run is ~15-50ms instead of
            // re-spawning a process every time.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                log::info!("Starting DataWeave server...");
                match dw_server::start(&handle) {
                    Ok(_) => log::info!("DW server ready"),
                    Err(e) => {
                        log::warn!("DW server start failed: {}", e);
                        let state = handle.state::<WarmupState>();
                        *state.error.lock().unwrap_or_else(|e| e.into_inner()) = Some(e);
                    }
                }
                let state = handle.state::<WarmupState>();
                *state.ready.lock().unwrap_or_else(|e| e.into_inner()) = true;
            });

            // DWSTUDIO_MCP_AUTOSTART=1 starts the Local Server (Safe mode) at launch,
            // for scripts and cloud runs with nobody to click Start. The panel's
            // "Start when the app opens" does the same from the UI.
            if matches!(std::env::var("DWSTUDIO_MCP_AUTOSTART").as_deref(), Ok("1") | Ok("true")) {
                let port = std::env::var("DWSTUDIO_MCP_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(4675);
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let state = handle.state::<mcp_server::McpState>();
                    match mcp_server::mcp_start(handle.clone(), state, port, false).await {
                        Ok(_) => log::info!("Local Server started on port {} (DWSTUDIO_MCP_AUTOSTART)", port),
                        Err(e) => log::warn!("Local Server autostart failed: {}", e),
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            dw_runner::run_dataweave,
            dw_runner::warm_dataweave_script,
            dw_runner::cancel_dataweave,
            dw_runner::save_output_file,
            dw_runner::save_binary_file,
            dw_runner::read_text_file,
            dw_runner::list_dwl_files,
            dw_runner::is_warmed_up,
            dw_runner::get_warmup_status,
            dw_runner::restart_engine,
            dw_runner::dw_tooling,
            dw_runner::dw_migrate,
            dw_server::dw_engine_check,
            dw_runner::dw_debug,
            dw_runner::dw_format,
            dw_runner::get_log_dir,
            secure_properties::secure_properties_invoke,
            secure_properties::secure_key_names,
            secure_properties::secure_key_save,
            secure_properties::secure_key_delete,
            secure_properties::secure_key_rename,
            workspace::save_workspace,
            workspace::load_workspace,
            workspace::list_workspaces,
            workspace::list_workspaces_meta,
            workspace::delete_workspace,
            workspace::rename_workspace,
            workspace::duplicate_workspace_file,
            workspace::get_workspaces_dir,
            workspace::set_workspaces_dir,
            module_lib::load_modules,
            module_lib::save_modules,
            jars::list_managed_jars,
            jars::get_jars_dir,
            jars::import_jar_file,
            jars::remove_managed_jar,
            jars::download_maven_jar,
            jars::maven_fetch_text,
            jars::compile_java,
            mcp_server::mcp_start,
            mcp_server::mcp_stop,
            mcp_server::mcp_set_advanced,
            mcp_server::mcp_set_decrypt,
            mcp_server::mcp_status,
            mcp_server::mcp_upgrade_reply,
            platform::read_feedback_prompt,
            platform::write_feedback_prompt,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                dw_server::stop(app_handle);
            }
        });
}
