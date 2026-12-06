/**
 * CompareTool — paste-paste-compare side-by-side diff overlay.
 *
 * A Monaco DiffEditor with two editable panes. Useful for:
 *   - "Why does my output differ from prod?" — paste two payloads.
 *   - Comparing two DataWeave scripts during a refactor.
 *   - Spotting drift between two Mule XML exports.
 *
 * Deliberately scoped to plain paste — no source pickers (Last Run,
 * Workspace, etc.). Those would add too much UI for a feature that's
 * useful in occasional one-off comparisons. If you want to compare
 * against existing data, copy from the source pane and paste here.
 */

import { useEffect, useRef, useState } from 'react';
import { DiffEditor, type DiffOnMount, type BeforeMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import { dwTokensProvider } from '../dataweaveGrammar';
import { defineDataWeaveTheme, DATAWEAVE_THEME_NAME, DATAWEAVE_LIGHT_THEME_NAME } from '../dataweaveTheme';
import { configureEditor } from '../editorInit';
import { useTheme } from '../ThemeContext';
import { useEditorFont } from '../hooks/useEditorFont';
import { WindowControls } from './WindowControls';
import { Icons } from './Icons';

type CompareLang = 'plaintext' | 'dataweave' | 'json' | 'xml' | 'yaml';

const LANG_LABELS: Record<CompareLang, string> = {
  plaintext: 'Plain text',
  dataweave: 'DataWeave',
  json: 'JSON',
  xml: 'XML',
  yaml: 'YAML',
};

// Monaco needs the language id registered before we set it on the diff
// model. Plain / JSON / XML / YAML are bundled by Monaco; DataWeave is
// our own grammar. Registration is idempotent — re-running it is fine.
const handleBeforeMount: BeforeMount = (monaco) => {
  defineDataWeaveTheme(monaco);
  const langs = monaco.languages.getLanguages().map((l) => l.id);
  if (!langs.includes('dataweave')) {
    monaco.languages.register({ id: 'dataweave', aliases: ['DataWeave', 'dw'], extensions: ['.dwl'] });
    monaco.languages.setMonarchTokensProvider('dataweave', dwTokensProvider);
  }
};

/** Any canonical UUID — Mule `doc:id` values, correlation ids, generated keys. */
const UUID_RE = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g;

/**
 * Blank out identifiers that change on every export but mean nothing.
 * Anypoint Studio stamps a fresh `doc:id` on every element it touches, so two
 * functionally identical flows can diff as almost entirely different — the real
 * change gets lost among hundreds of id-only lines. Masking both sides the same
 * way collapses those to "no change" and leaves the edits that matter.
 */
export function maskIds(text: string): string {
  return maskWithMap(text).masked;
}

// doc:id="…" / doc:docId='…' (value only, so the line's shape survives), or any UUID.
const ID_RE = new RegExp(`\\b(doc:id|doc:docId)\\s*=\\s*("[^"]*"|'[^']*')|${UUID_RE.source}`, 'g');

/** The masked text, plus which stretch of the real text each masked stretch
 *  stands for, so an edit made with IDs hidden can be carried back. */
function maskWithMap(text: string) {
  const segs: { m0: number; m1: number; r0: number; r1: number; hidden: boolean }[] = [];
  let masked = '';
  let last = 0;
  for (const m of text.matchAll(ID_RE)) {
    const plain = text.slice(last, m.index);
    segs.push({ m0: masked.length, m1: masked.length + plain.length, r0: last, r1: m.index, hidden: false });
    masked += plain;
    const shown = m[1] ? `${m[1]}="…"` : '…';
    segs.push({ m0: masked.length, m1: masked.length + shown.length, r0: m.index, r1: m.index + m[0].length, hidden: true });
    masked += shown;
    last = m.index + m[0].length;
  }
  segs.push({ m0: masked.length, m1: masked.length + text.length - last, r0: last, r1: text.length, hidden: false });
  masked += text.slice(last);
  return { masked, segs };
}

/** Apply edits made to the masked copy (Monaco changes, in masked offsets) to
 *  the real text. Typing over a hidden `…` replaces the whole ID it stood for. */
export function carryMaskedEdits(real: string, changes: readonly { rangeOffset: number; rangeLength: number; text: string }[]): string {
  const { segs } = maskWithMap(real);
  const toReal = (m: number, end: boolean) => {
    const plain = segs.find((s) => !s.hidden && m >= s.m0 && m <= s.m1);
    if (plain) return plain.r0 + (m - plain.m0);
    const id = segs.find((s) => s.hidden && m > s.m0 && m < s.m1)!;
    return end ? id.r1 : id.r0;
  };
  // Monaco's offsets are all from before the edit: apply the last one first.
  let out = real;
  for (const c of [...changes].sort((a, b) => b.rangeOffset - a.rangeOffset)) {
    out = out.slice(0, toReal(c.rangeOffset, false)) + c.text + out.slice(toReal(c.rangeOffset + c.rangeLength, true));
  }
  return out;
}

interface CompareToolProps {
  open: boolean;
  onClose: () => void;
}

export function CompareTool({ open, onClose }: CompareToolProps) {
  const { isDark } = useTheme();
  const editorFont = useEditorFont();

  // Persist content/prefs to localStorage so closing the tool (which unmounts
  // it — the panel is conditionally rendered) doesn't wipe what you pasted.
  const ls = (k: string, d = '') => { try { return localStorage.getItem('dw.compare.' + k) ?? d; } catch { return d; } };
  const [left, setLeft] = useState(() => ls('left'));
  const [right, setRight] = useState(() => ls('right'));
  const [lang, setLang] = useState<CompareLang>(() => (ls('lang', 'plaintext') as CompareLang));
  const [sideBySide, setSideBySide] = useState(() => ls('sideBySide', '1') !== '0');
  const [wrap, setWrap] = useState(() => ls('wrap') === '1');
  const [ignoreIds, setIgnoreIds] = useState(() => ls('ignoreIds') === '1');
  const diffEditorRef = useRef<Monaco.editor.IStandaloneDiffEditor | null>(null);
  const [stats, setStats] = useState<{ added: number; removed: number; same: boolean } | null>(null);
  /** Mirrors `ignoreIds` for the Monaco listeners, which close over the value
   *  from mount: while it's on, an edit is carried back to the real text. */
  const ignoreIdsRef = useRef(ignoreIds);
  /** True while we setValue() ourselves, so that isn't taken for typing. */
  const settingRef = useRef(false);
  const setPanes = (ed: Monaco.editor.IStandaloneDiffEditor, l: string, r: string) => {
    settingRef.current = true;
    ed.getOriginalEditor().setValue(ignoreIdsRef.current ? maskIds(l) : l);
    ed.getModifiedEditor().setValue(ignoreIdsRef.current ? maskIds(r) : r);
    settingRef.current = false;
  };

  useEffect(() => { try { localStorage.setItem('dw.compare.left', left); } catch { /* ignore */ } }, [left]);
  useEffect(() => { try { localStorage.setItem('dw.compare.right', right); } catch { /* ignore */ } }, [right]);
  useEffect(() => { try { localStorage.setItem('dw.compare.lang', lang); } catch { /* ignore */ } }, [lang]);
  useEffect(() => { try { localStorage.setItem('dw.compare.sideBySide', sideBySide ? '1' : '0'); } catch { /* ignore */ } }, [sideBySide]);
  useEffect(() => { try { localStorage.setItem('dw.compare.wrap', wrap ? '1' : '0'); } catch { /* ignore */ } }, [wrap]);
  useEffect(() => { try { localStorage.setItem('dw.compare.ignoreIds', ignoreIds ? '1' : '0'); } catch { /* ignore */ } }, [ignoreIds]);

  // Apply / lift the ID mask when the toggle flips. React state keeps the real
  // text; the editors show the masked copy while it's on, and edits made there
  // are carried back to the real text (carryMaskedEdits).
  // Depends on `ignoreIds` ONLY — re-running on every keystroke would fight typing.
  useEffect(() => {
    ignoreIdsRef.current = ignoreIds;
    const ed = diffEditorRef.current;
    if (ed) setPanes(ed, left, right);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ignoreIds]);

  // When Monaco shows the diff inline it sets wordWrapOverride2 = 'off' on the
  // hidden left editor, and never clears it on the way back to side by side,
  // so the left pane kept one long line while the right one wrapped. Clear it.
  const applyWrap = (ed: Monaco.editor.IStandaloneDiffEditor) => {
    const wordWrap = wrap || !sideBySide ? 'on' : 'off';
    ed.getOriginalEditor().updateOptions({ wordWrap, ...(sideBySide ? { wordWrapOverride2: 'inherit' as const } : {}) });
    ed.getModifiedEditor().updateOptions({ wordWrap });
  };
  useEffect(() => {
    if (diffEditorRef.current) applyWrap(diffEditorRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wrap, sideBySide]);

  // Esc to close
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      // Skip Escapes Monaco already handled (suggest/find widget dismiss).
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  // Switch theme + push fresh styles when accent changes.
  const editorTheme = isDark ? DATAWEAVE_THEME_NAME : DATAWEAVE_LIGHT_THEME_NAME;

  /** Capture the diff editor's models so we can wire model-content events
   *  for the user's pasted text + compute add/remove line counts.
   *
   *  IMPORTANT: we do NOT drive the editor from React state. The
   *  @monaco-editor/react DiffEditor's `original` and `modified` props,
   *  when controlled, race with the user's keystrokes — every typed
   *  character triggers an onChange → setState → re-render → the lib
   *  detects the prop "changed" and calls setValue on the model,
   *  resetting the cursor to position 0. The right pane gets cursor-
   *  preserving applyEdits internally; the left pane gets a brute-force
   *  setValue. So we treat Monaco as the source of truth: it owns the
   *  buffer, we just mirror its content into React state for the stat
   *  badges and the Normalize/Copy/Swap/Clear buttons. */
  const handleMount: DiffOnMount = (editor) => {
    diffEditorRef.current = editor;
    configureEditor(editor.getOriginalEditor());
    configureEditor(editor.getModifiedEditor());

    const original = editor.getOriginalEditor();
    const modified = editor.getModifiedEditor();

    // Restore persisted content (the panes are uncontrolled — original="" /
    // modified="" — so seed them here from the localStorage-backed state),
    // honouring a mask that was left switched on from a previous session.
    if (left || right) setPanes(editor, left, right);
    applyWrap(editor);

    // Mirror typed-in text into React state. This update is purely
    // read-side — nothing writes it back into the editor. While masked the
    // pane holds the masked copy, so the edit itself is carried to the real text.
    original.onDidChangeModelContent((e) => {
      if (settingRef.current) return;
      if (ignoreIdsRef.current) setLeft((real) => carryMaskedEdits(real, e.changes)); else setLeft(original.getValue());
    });
    modified.onDidChangeModelContent((e) => {
      if (settingRef.current) return;
      if (ignoreIdsRef.current) setRight((real) => carryMaskedEdits(real, e.changes)); else setRight(modified.getValue());
    });

    // Recompute add/remove line counts whenever the diff is recomputed.
    editor.onDidUpdateDiff(() => {
      const changes = editor.getLineChanges() || [];
      let added = 0;
      let removed = 0;
      for (const ch of changes) {
        if (ch.modifiedEndLineNumber >= ch.modifiedStartLineNumber) {
          added += ch.modifiedEndLineNumber - ch.modifiedStartLineNumber + 1;
        }
        if (ch.originalEndLineNumber >= ch.originalStartLineNumber) {
          removed += ch.originalEndLineNumber - ch.originalStartLineNumber + 1;
        }
      }
      const sameContent = original.getValue() === modified.getValue();
      setStats({ added, removed, same: sameContent });
    });
  };

  /** Pretty-print one side. For JSON: sort top-level keys + indent. For XML:
   *  re-serialize through DOMParser (sorts attrs by name, indents). For
   *  everything else: trim trailing whitespace. */
  const normalize = (text: string): string => {
    if (!text.trim()) return text;
    if (lang === 'json') {
      try {
        const parsed = JSON.parse(text);
        return JSON.stringify(sortKeys(parsed), null, 2);
      } catch {
        return text; // leave unchanged on parse error
      }
    }
    if (lang === 'xml') {
      try {
        const doc = new DOMParser().parseFromString(text, 'application/xml');
        if (doc.querySelector('parsererror')) return text;
        return prettyXml(doc.documentElement, 0);
      } catch {
        return text;
      }
    }
    return text.replace(/[ \t]+$/gm, '');
  };

  /** Push text into the panes, re-applying the ID mask if it's on — so Swap /
   *  Clear / Normalize keep working while masked instead of leaking raw IDs
   *  back into the view. */
  const showInPanes = (l: string, r: string) => {
    const ed = diffEditorRef.current;
    if (ed) setPanes(ed, l, r);
  };

  const normalizeLeft = () => {
    const next = normalize(left);
    setLeft(next);
    showInPanes(next, right);
  };
  const normalizeRight = () => {
    const next = normalize(right);
    setRight(next);
    showInPanes(left, next);
  };

  const swap = () => {
    const a = left, b = right;
    setLeft(b);
    setRight(a);
    showInPanes(b, a);
  };

  const clearBoth = () => {
    setLeft('');
    setRight('');
    showInPanes('', '');
  };

  const copyLeft = async () => { try { await navigator.clipboard.writeText(left); } catch { /* ignore */ } };
  const copyRight = async () => { try { await navigator.clipboard.writeText(right); } catch { /* ignore */ } };

  if (!open) return null;

  const canNormalize = lang === 'json' || lang === 'xml';

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-bg">
      {/* ── Header ───────────────────────────────────────────────── */}
      <header data-tauri-drag-region className="h-11 shrink-0 flex items-center gap-3 pl-4 pr-3 bg-surface border-b border-line">
        <button
          onClick={onClose}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[12px] text-content-faint hover:text-content hover:bg-surface-2 cursor-pointer transition-colors"
          title="Close (Esc)"
        >
          <Icons.ChevronRight size={12} className="rotate-180" />
          Back
        </button>
        <div className="w-px h-4 bg-line" />
        <Icons.Compare size={14} className="shrink-0" style={{ color: 'var(--accent)' }} />
        <span className="text-[13px] font-semibold text-content tracking-tight">Compare</span>

        {/* Diff stats badge — shown once the editor has computed a diff. */}
        {stats && (left || right) && (
          stats.same ? (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full" style={{ background: 'color-mix(in oklch, var(--accent) 12%, transparent)', color: 'var(--accent)' }}>
              identical
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 text-[10px] font-mono">
              <span className="px-1.5 py-0.5 rounded" style={{ background: 'color-mix(in oklch, #10b981 14%, transparent)', color: '#10b981' }}>+{stats.added}</span>
              <span className="px-1.5 py-0.5 rounded" style={{ background: 'color-mix(in oklch, #ef4444 14%, transparent)', color: '#ef4444' }}>−{stats.removed}</span>
            </span>
          )
        )}

        <span className="flex-1" />

        {/* Language picker */}
        <div className="inline-flex items-center gap-1.5">
          <span className="text-[10px] text-content-ghost uppercase tracking-wide font-semibold">Lang</span>
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value as CompareLang)}
            className="h-7 px-2 rounded-md bg-surface-2 border border-line text-[11.5px] text-content focus:outline-none focus:border-accent cursor-pointer"
          >
            {(Object.keys(LANG_LABELS) as CompareLang[]).map((k) => (
              <option key={k} value={k}>{LANG_LABELS[k]}</option>
            ))}
          </select>
        </div>

        {/* Side-by-side / inline */}
        <div className="flex items-center p-0.5 rounded-md bg-surface-2 border border-line-secondary">
          {([
            { id: 'side', label: 'Side-by-side', active: sideBySide },
            { id: 'inline', label: 'Inline', active: !sideBySide },
          ] as const).map((m) => (
            <button
              key={m.id}
              onClick={() => setSideBySide(m.id === 'side')}
              className={`px-2 h-6 text-[10.5px] rounded cursor-pointer transition-colors ${
                m.active ? 'bg-surface text-content shadow-sm' : 'text-content-faint hover:text-content'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <button
          onClick={() => setWrap((w) => !w)}
          className={`px-2 h-6 text-[10.5px] rounded-md border cursor-pointer transition-colors ${
            wrap ? 'bg-accent-dim text-accent border-accent-border' : 'text-content-faint hover:text-content border-line-secondary bg-surface-2'
          }`}
          title="Toggle word wrap"
        >
          Wrap
        </button>

        <button
          onClick={() => setIgnoreIds((v) => !v)}
          className={`px-2 h-6 text-[10.5px] rounded-md border cursor-pointer transition-colors ${
            ignoreIds ? 'bg-accent-dim text-accent border-accent-border' : 'text-content-faint hover:text-content border-line-secondary bg-surface-2'
          }`}
          title={
            ignoreIds
              ? 'Showing the comparison with doc:id and UUID values blanked out. You can still edit: changes go into your real text, IDs and all, and Copy copies that.'
              : 'Ignore doc:id and UUID values, so a re-exported flow doesn’t diff as entirely different'
          }
        >
          Ignore IDs
        </button>

        <div className="w-px h-4 bg-line" />
        <button
          onClick={swap}
          disabled={!left && !right}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[11.5px] text-content-faint hover:text-content hover:bg-surface-2 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          title="Swap left ↔ right"
        >
          ⇄ Swap
        </button>
        <button
          onClick={clearBoth}
          disabled={!left && !right}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[11.5px] text-content-faint hover:text-content hover:bg-surface-2 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          title="Clear both panes"
        >
          <Icons.Trash size={11} /> Clear
        </button>
        <WindowControls />
      </header>

      {/* ── Per-pane toolbar — sits above the diff editor and labels each side. */}
      <div className="h-9 shrink-0 flex items-stretch border-b border-line">
        <div className={`flex-1 px-3.5 flex items-center gap-2 ${sideBySide ? 'border-r border-line' : ''}`}>
          <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: '#ef4444' }}>Left · Original</span>
          <span className="text-[10px] text-content-ghost font-mono">{left ? `${left.split('\n').length} lines` : 'paste original here'}</span>
          <span className="flex-1" />
          {canNormalize && (
            <button
              onClick={normalizeLeft}
              disabled={!left}
              className="inline-flex items-center h-6 px-2 rounded text-[10.5px] text-content-faint hover:text-content hover:bg-surface-2 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              title={lang === 'json' ? 'Pretty-print with sorted keys' : 'Pretty-print XML'}
            >
              Normalize
            </button>
          )}
          <button
            onClick={copyLeft}
            disabled={!left}
            className="inline-flex items-center gap-1 h-6 px-2 rounded text-[10.5px] text-content-faint hover:text-content hover:bg-surface-2 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Icons.Copy size={10} /> Copy
          </button>
        </div>
        {sideBySide && (
          <div className="flex-1 px-3.5 flex items-center gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: '#10b981' }}>Right · Modified</span>
            <span className="text-[10px] text-content-ghost font-mono">{right ? `${right.split('\n').length} lines` : 'paste modified here'}</span>
            <span className="flex-1" />
            {canNormalize && (
              <button
                onClick={normalizeRight}
                disabled={!right}
                className="inline-flex items-center h-6 px-2 rounded text-[10.5px] text-content-faint hover:text-content hover:bg-surface-2 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                title={lang === 'json' ? 'Pretty-print with sorted keys' : 'Pretty-print XML'}
              >
                Normalize
              </button>
            )}
            <button
              onClick={copyRight}
              disabled={!right}
              className="inline-flex items-center gap-1 h-6 px-2 rounded text-[10.5px] text-content-faint hover:text-content hover:bg-surface-2 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Icons.Copy size={10} /> Copy
            </button>
          </div>
        )}
      </div>

      {/* ── Diff editor ──────────────────────────────────────────── */}
      <div className="flex-1 min-h-0">
        <DiffEditor
          height="100%"
          language={lang}
          // INTENTIONALLY uncontrolled — see the long comment in handleMount.
          // @monaco-editor/react's DiffEditor calls `model.setValue(original)`
          // on every `original` prop change, which resets the cursor to the
          // top of the buffer on every keystroke. The `modified` pane uses
          // `executeEdits` with forceMoveMarkers:true and doesn't have the
          // bug. We work around it by never updating these props after mount:
          // pass empty string constants so React's dep comparison is stable,
          // and push programmatic updates (Swap / Clear / Normalize) through
          // diffEditorRef directly with setValue.
          original=""
          modified=""
          theme={editorTheme}
          beforeMount={handleBeforeMount}
          onMount={handleMount}
          options={{
            renderSideBySide: sideBySide,
            // The toolbar toggle decides; Monaco's own switch to inline when the
            // window is narrow is what left the left pane unwrapped.
            useInlineViewWhenSpaceIsLimited: false,
            originalEditable: true,   // allow paste into the left pane too
            readOnly: false,           // both panes editable
            ...editorFont,
            minimap: { enabled: false },
            automaticLayout: true,
            scrollBeyondLastLine: false,
            // Wrap is a user toggle. Inline mode also wraps by default (single
            // editor renders consistently); in side-by-side, diffWordWrap wraps
            // both panes together so lines stay aligned.
            wordWrap: wrap || !sideBySide ? 'on' : 'off',
            diffWordWrap: wrap || !sideBySide ? 'on' : 'off',
            renderWhitespace: 'selection',
            // VSCode-style gutter arrow on each change — click to revert that
            // hunk on the modified (right) side back to the original (left).
            // Appears on hover over a changed line; needs an actual diff.
            renderMarginRevertIcon: true,
            renderGutterMenu: true,
          }}
        />
      </div>

      {/* ── Footer hint ──────────────────────────────────────────── */}
      <div className="h-7 shrink-0 px-3.5 flex items-center justify-between border-t border-line text-[10.5px] text-content-ghost">
        <span>Paste original on the left, modified on the right. Esc to close.</span>
        <span className="font-mono">{LANG_LABELS[lang]} · {sideBySide ? 'side-by-side' : 'inline'}</span>
      </div>
    </div>
  );
}

// ── Helpers for the "Normalize" buttons ────────────────────────────────

/** Recursively sort an object's keys. Arrays preserve their order — only
 *  object key order is normalized. Primitives are returned as-is. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = sortKeys((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}

/** Pretty-print an XML element with 2-space indentation and sorted attrs.
 *  Doesn't preserve comments / processing instructions — that's fine for
 *  a normalize-for-compare button (the user can toggle Normalize off if
 *  they need to see them). */
function prettyXml(el: Element, depth: number): string {
  const pad = '  '.repeat(depth);
  const attrs = el.attributes
    ? Array.from(el.attributes)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((a) => ` ${a.name}="${a.value.replace(/"/g, '&quot;')}"`)
        .join('')
    : '';
  const children = Array.from(el.children);
  // Only render text content if the element has no element children.
  const text = (children.length === 0 ? el.textContent?.trim() || '' : '');
  if (children.length === 0 && !text) {
    return `${pad}<${el.tagName}${attrs}/>`;
  }
  if (children.length === 0) {
    return `${pad}<${el.tagName}${attrs}>${text}</${el.tagName}>`;
  }
  const inner = children.map((c) => prettyXml(c, depth + 1)).join('\n');
  return `${pad}<${el.tagName}${attrs}>\n${inner}\n${pad}</${el.tagName}>`;
}
