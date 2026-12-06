import { kbd } from './shortcuts';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { invoke, isTauri } from './bridge';
import { logoUrl } from './assets';
import { openPath } from '@tauri-apps/plugin-opener';
import { Group as PanelGroup, Panel, Separator as PanelResizeHandle } from 'react-resizable-panels';
import { ScriptEditor, ScriptEditorHandle } from './components/ScriptEditor';
import { WindowControls } from './components/WindowControls';
import { WorkspaceMenu } from './components/WorkspaceMenu';
import { ToastHost, toast } from './components/Toast';
import {
  shouldNudge,
  activitySummary,
  readActivity,
  readGoal,
  dayKey,
  NUDGED_KEY,
} from './practiceStats';
import { buildAttributesJson, buildVarsJson, withErrorInput, stripInputComments } from './runInput';
import { resolveVarsJson } from './resolveVars';
import { substituteQueryParams } from './queryRender';
// Lazy-loaded — pulls in dataweaveDocs (371KB) plus its own 60KB UI.
const FunctionBrowser = lazy(() =>
  import('./components/FunctionBrowser').then((m) => ({ default: m.FunctionBrowser }))
);
// Lazy-loaded — pulls in the 147KB cookbookRecipes data + its UI. Only when opened.
const RecipeBrowser = lazy(() =>
  import('./components/RecipeBrowser').then((m) => ({ default: m.RecipeBrowser }))
);
// Lazy-loaded — FlowDesigner is ~1800 lines and only rendered when the user
// opens the message flow designer. Don't pay for it on initial load.
const JavaTester = lazy(() =>
  import('./components/JavaTester').then((m) => ({ default: m.JavaTester }))
);
const CryptoTool = lazy(() =>
  import('./components/CryptoTool').then((m) => ({ default: m.CryptoTool }))
);
const MCPServerPanel = lazy(() =>
  import('./components/MCPServerPanel').then((m) => ({ default: m.MCPServerPanel }))
);
const UpgradeCheck = lazy(() =>
  import('./components/UpgradeCheck').then((m) => ({ default: m.UpgradeCheck }))
);
const ModulesPanel = lazy(() =>
  import('./components/ModulesPanel').then((m) => ({ default: m.ModulesPanel }))
);
import type { DwModule } from './components/ModulesPanel';
const FlowDesigner = lazy(() =>
  import('./components/FlowDesigner').then((m) => ({ default: m.FlowDesigner }))
);
import { OpenWorkspaceDialog } from './components/OpenWorkspaceDialog';
import { shareUrl, encodeShare, decodeShare, isShareTooLong, unshareableItems, type ShareRequest } from './shareLink';
import { declaredOutput, setOutput, OUTPUT_FORMATS } from './outputDirective';
import { TestsView } from './components/TestsView';
import { useTestRunner } from './hooks/useTestRunner';
import { FirstWorkspacePrompt } from './components/FirstWorkspacePrompt';
import { TargetRuntimePrompt } from './components/TargetRuntimePrompt';
import { DebugPanel } from './components/DebugPanel';
import { useDebugger } from './hooks/useDebugger';
import { PayloadTabs } from './components/PayloadTabs';
import { OutputPane } from './components/OutputPane';
import { ContextPanel } from './components/ContextPanel';
import { Sidebar, SidebarHandle } from './components/Sidebar';
import { QueryEditor } from './components/QueryEditor';
// Lazy-loaded modals — each is only mounted when the user opens it. Cuts
// ~150-200KB off the initial bundle.
const AboutDialog = lazy(() => import('./components/AboutDialog').then((m) => ({ default: m.AboutDialog })));
import { RatingPrompt } from './components/RatingForm';
const FeedbackDialog = lazy(() => import('./components/FeedbackDialog').then((m) => ({ default: m.FeedbackDialog })));
const SecurePropertiesTool = lazy(() => import('./components/SecurePropertiesTool').then((m) => ({ default: m.SecurePropertiesTool })));
const ConfigCryptoPanel = lazy(() => import('./components/ConfigCryptoPanel').then((m) => ({ default: m.ConfigCryptoPanel })));
const CompareTool = lazy(() => import('./components/CompareTool').then((m) => ({ default: m.CompareTool })));
const MuleLogTool = lazy(() => import('./components/MuleLogTool').then((m) => ({ default: m.MuleLogTool })));
const PracticeScreen = lazy(() => import('./components/PracticeScreen').then((m) => ({ default: m.PracticeScreen })));
const AcademyScreen = lazy(() => import('./components/AcademyScreen').then((m) => ({ default: m.AcademyScreen })));
const WelcomeTour = lazy(() => import('./components/WelcomeTour').then((m) => ({ default: m.WelcomeTour })));
const ShortcutsDialog = lazy(() => import('./components/ShortcutsDialog').then((m) => ({ default: m.ShortcutsDialog })));
const SettingsScreen = lazy(() => import('./components/SettingsScreen').then((m) => ({ default: m.SettingsScreen })));
const WelcomeScreen = lazy(() => import('./components/WelcomeScreen').then((m) => ({ default: m.WelcomeScreen })));
import { WhatsNew, LATEST_VERSION, getRelease } from './components/WhatsNew';
import {
  TARGETS, readAppTarget, writeAppTarget, readPerWorkspace, writePerWorkspace,
  effectiveTarget, labelFor, shouldPromptForTarget, markTargetPrompted,
} from './targetRuntime';
import { FeatureIntroHost } from './components/FeatureIntroHost';
import { RailNotice } from './components/RailNotice';
import { introFeature } from './featureIntros';
import { SplashScreen } from './components/SplashScreen';
import { HolidayStrip, Variant } from './components/HolidayDecor';
import { Season, activeSeason, offerAnswered, recordOfferAnswer, setPinnedSeason } from './seasons';
import { applyAccentVars } from './accents';
import { EngineDownScreen } from './components/EngineDownScreen';
import { CommandPalette, Command } from './components/CommandPalette';
import { CompactLayout } from './components/CompactLayout';

// Inlined helpers — used to be `import { shouldShowFirstRun, markFirstRunSeen }`
// from a component module, but that made the whole bundle eager.
const FIRST_RUN_KEY = 'dw.firstRun.seen';
const FIRST_WORKSPACE_KEY = 'dw.firstWorkspace.seen';
const TOUR_SEEN_KEY = 'dwstudio_tour_seen'; // matches WelcomeTour's own key — existing users keep state
const LAST_VERSION_KEY = 'dw.lastSeenVersion'; // recorded after an update (legacy modal gate)
const RELEASE_SEEN_KEY = 'dw.releaseSeen'; // last release the user was shown the announcement toast for
function shouldShowFirstRun(): boolean { try { return localStorage.getItem(FIRST_RUN_KEY) !== 'true'; } catch { return false; } }
function markFirstRunSeen(): void { try { localStorage.setItem(FIRST_RUN_KEY, 'true'); } catch {} }
function markTourSeen(): void { try { localStorage.setItem(TOUR_SEEN_KEY, 'true'); } catch {} }
function shouldShowFirstWorkspace(): boolean { try { return localStorage.getItem(FIRST_WORKSPACE_KEY) !== 'true'; } catch { return false; } }
function markFirstWorkspaceSeen(): void { try { localStorage.setItem(FIRST_WORKSPACE_KEY, 'true'); } catch {} }
import { EmptyState, readLastWorkspace, writeLastWorkspace } from './components/EmptyState';
import { readDraft, writeDraft, hasDraft, clearDraft } from './draftSession';
import { useWorkspace } from './hooks/useWorkspace';
import { useDWRunner } from './hooks/useDWRunner';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useTheme } from './ThemeContext';
import { KeyValuePair, NODE_LABEL_COLORS, NODE_LABELS, isValidMimeType } from './types';
import { Icons } from './components/Icons';
import { ToolsLauncher, type Tool } from './components/ToolsLauncher';
import { ConfirmDialog } from './components/ConfirmDialog';
import { MuleXmlPicker } from './components/MuleXmlPicker';
import { findInlineScripts, InlineScript } from './muleInline';
import { CurlImporter, CurlImportResult } from './components/CurlImporter';
import { OpenApiReader, OpenApiImportResult } from './components/OpenApiReader';
import { publishCursor, useCursor } from './cursorStore';
import { substituteProperties, substitutePropertiesAsync } from './propertySubstitution';
import { convertAllPropertyCalls } from './dataweavePropertyConverter';

// Version is loaded dynamically from tauri.conf.json at runtime

// substituteQueryParams + the SOQL/SQL quoting helpers now live in
// ./queryRender.ts (shared with the Flow Designer's Salesforce/Database nodes).

function contextCount(pairs: KeyValuePair[]): number {
  return pairs.filter((p) => p.enabled !== false && p.key && p.value !== '').length;
}

// buildAttributesJson + buildVarsJson live in ./runInput.ts (unit-tested there).


function NodeLabelChip({ nodeLabel, onChange }: { nodeLabel: string; onChange: (l: string) => void }) {
  const [open, setOpen] = useState(false);
  const colors = NODE_LABEL_COLORS[nodeLabel] || NODE_LABEL_COLORS.Transform;
  return (
    <div className="relative hidden sm:block">
      <button
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        title="Change node role"
        className={`inline-flex items-center gap-1 h-[22px] px-1.5 rounded text-[10.5px] font-medium border cursor-pointer ${colors.bg} ${colors.text} ${colors.border}`}
      >
        {nodeLabel}
        <Icons.ChevronDown size={10} className="opacity-70" />
      </button>
      {open && (
        <div className="absolute left-0 top-[26px] z-30 min-w-[170px] py-1 rounded-md bg-surface border border-line shadow-lg">
          {NODE_LABELS.map((l) => {
            const c = NODE_LABEL_COLORS[l] || NODE_LABEL_COLORS.Transform;
            const active = l === nodeLabel;
            return (
              <button
                key={l}
                onMouseDown={(e) => { e.preventDefault(); onChange(l); setOpen(false); }}
                className={`w-full flex items-center gap-2 px-2.5 h-7 text-[12px] cursor-pointer ${active ? 'bg-surface-2 text-content' : 'text-content-secondary hover:bg-surface-2'}`}
              >
                <span className={`inline-block w-2 h-2 rounded-sm ${c.bg} ${c.border} border`} />
                {l}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function IconBtn({
  children,
  onClick,
  title,
  active,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  title?: string;
  active?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors cursor-pointer ${
        active
          ? 'bg-surface-3 text-content'
          : 'text-content-muted hover:text-content hover:bg-surface-2'
      }`}
    >
      {children}
    </button>
  );
}

// Tiny self-subscribing component — only this re-renders on cursor change,
// not the entire StatusBar / App tree.
function CursorIndicator() {
  const cursor = useCursor();
  return <span>Ln {cursor.line}, Col {cursor.col}</span>;
}

function StatusBar({
  isReady,
  appVersion,
  dwVersion,
  workspaceFile,
  targetLabel,
  onOpenSettings,
  season,
}: {
  isReady: boolean;
  appVersion: string;
  dwVersion?: string;
  workspaceFile?: string;
  /** The target runtime in force, or undefined when running against the
   *  engine's own version. */
  targetLabel?: string;
  onOpenSettings: () => void;
  season: Season | null;
}) {
  return (
    <div
      className="h-[26px] shrink-0 flex items-center gap-3.5 px-3.5 bg-rail border-t border-line text-[11px] text-content-faint font-mono relative isolate"
    >
      {/* Chrome only: a still row of small stickers in the empty middle of the
          bar. A festival never draws over an editor, or over a line of text. */}
      {season && <HolidayStrip variant={season.id as Variant} from={0.3} to={0.72} />}
      <span
        className="inline-flex items-center gap-1.5"
        style={{ color: isReady ? 'var(--accent)' : 'var(--warn)' }}
      >
        <Icons.Dot size={8} /> {isReady ? 'Ready' : 'Warming up'}
      </span>
      {/* The target picker used to sit in the header, which is a wide control
          for something you set once. Down here it is out of the way but still
          answers "what am I compiling against" at a glance, and clicking it
          goes to where it is changed. */}
      <button
        data-tour="target-runtime"
        onClick={onOpenSettings}
        className="font-mono cursor-pointer hover:underline"
        style={{ color: targetLabel ? 'var(--accent)' : 'var(--content-faint)' }}
        title={targetLabel
          ? `Compiling against ${targetLabel}. Anything newer fails here instead of on the server. Click to change.`
          : 'Compiling against the bundled engine, with no version gating. Click to target a specific Mule runtime.'}
      >
        {targetLabel ?? (dwVersion ? `DW ${dwVersion}` : 'DW')}
      </button>
      {workspaceFile && <span className="truncate max-w-[280px]">{workspaceFile}</span>}
      <span className="flex-1" />
      <CursorIndicator />
      {appVersion && <span className="text-content-ghost">v{appVersion}</span>}
    </div>
  );
}

function App() {
  const workspace = useWorkspace();
  const runner = useDWRunner();
  // The suite runner lives here rather than inside TestsView so the header's
  // Run button can drive it. Pressing the big green Run while looking at the
  // Tests panel used to run the script instead, with no visible effect.
  const tests = useTestRunner();
  const { toggle, isDark, setPref } = useTheme();
  const [outputFormat, setOutputFormat] = useState<'json' | 'xml' | 'raw'>('json');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // Auto-run persists across sessions (Run's caret menu / ⌘⇧R toggle it). On by
  // default: a live preview as you type is what the app is for, and anyone who
  // turned it off already has '0' stored, so their choice survives.
  const [autoRun, setAutoRun] = useState(() => {
    try { return (localStorage.getItem('dw.autoRun') ?? '1') === '1'; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem('dw.autoRun', autoRun ? '1' : '0'); } catch { /* ignore */ }
  }, [autoRun]);
  // Content from a share link or an imported zip was written by someone else.
  // A script can read local files and send them anywhere with readUrl, so it
  // doesn't auto-run: it waits for one press of Run. Cleared by Run and by
  // switching workspace.
  const [untrusted, setUntrusted] = useState(false);
  // Kept with the draft, so closing the app and restoring it doesn't turn an
  // unreviewed import into one that runs by itself.
  // Only written here; Run and a workspace switch remove it (on startup the
  // flag is false, and clearing it then would lose it before a restore).
  useEffect(() => {
    if (!untrusted) return;
    try { localStorage.setItem('dw.untrustedDraft', '1'); } catch { /* ignore */ }
  }, [untrusted]);
  /** Pane switch — 'script' shows the editor splits, 'tests' shows the
   *  per-request Tests panel. Per-workspace state, not per-request, so the
   *  user's view sticks when they switch between requests. */
  /** What the main area shows. Not a mode the user toggles any more — it is
   *  simply what the selected entry IS. Picking a suite in the sidebar shows
   *  the suite; picking a transform shows the transform. */
  const viewMode: 'script' | 'tests' = workspace.request.kind === 'test' ? 'tests' : 'script';
  const [aboutOpen, setAboutOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [secureToolOpen, setSecureToolOpen] = useState(false);
  const [configCryptoOpen, setConfigCryptoOpen] = useState(false);
  const [compareToolOpen, setCompareToolOpen] = useState(false);
  const [muleLogOpen, setMuleLogOpen] = useState(false);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [academyOpen, setAcademyOpen] = useState(false);
  /** Set when the Academy opens Practice at a unit; cleared when Practice closes. */
  const [practiceUnit, setPracticeUnit] = useState<string | null>(null);

  /**
   * The daily nudge, Duolingo-owl duty.
   *
   * Only when a goal has been set, only when the day is short of it, and at
   * most once a day — a reminder that reappears on every window focus is how a
   * helpful nudge becomes the thing people turn off. The off switch is the
   * goal's own "Off", which sits right beside the goal it disables.
   *
   * Delayed a few seconds so it does not land on top of the splash.
   */
  useEffect(() => {
    let last: string | null = null;
    try {
      last = localStorage.getItem(NUDGED_KEY);
    } catch {
      return;
    }
    const events = readActivity();
    const goal = readGoal();
    if (!shouldNudge(events, goal, last)) return;
    const short = goal - activitySummary(events).today;
    const timer = setTimeout(() => {
      toast({
        title: 'Practice',
        message: `${short} more DataWeave ${short === 1 ? 'question' : 'questions'} to hit today's goal.`,
        variant: 'info',
        action: { label: 'Open', onClick: () => setPracticeOpen(true) },
      });
      try {
        localStorage.setItem(NUDGED_KEY, dayKey(Date.now()));
      } catch {
        /* blocked storage — it will simply ask again next launch */
      }
    }, 4000);
    return () => clearTimeout(timer);
  }, []);
  const [showTour, setShowTour] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteFiles, setPaletteFiles] = useState<{ filename: string; projectName: string }[]>([]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [runMenuOpen, setRunMenuOpen] = useState(false);
  /** Which Settings section to open on. Reset to undefined by the normal
   *  Settings button so it doesn't stick after a targeted open. */
  const [settingsSection, setSettingsSection] = useState<'runtime' | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [recipesOpen, setRecipesOpen] = useState(false);
  const [flowDesignerOpen, setFlowDesignerOpen] = useState(false);
  const [curlImportOpen, setCurlImportOpen] = useState(false);
  // Which side of the import dialog opens: the cURL box or the share-link box.
  const [importMode, setImportMode] = useState<'curl' | 'link'>('curl');
  const [openApiOpen, setOpenApiOpen] = useState(false);
  const [javaTesterOpen, setJavaTesterOpen] = useState(false);
  const [cryptoOpen, setCryptoOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [mcpRunning, setMcpRunning] = useState(false);
  const [modulesOpen, setModulesOpen] = useState(false);
  const [upgradeCheckOpen, setUpgradeCheckOpen] = useState(false);
  // Full-screen tools stay mounted after their first open, so going Back to
  // the script and returning keeps what you typed. Each hides itself while
  // closed (`if (!open) return null`) and guards its listeners on `open`.
  const [keptTools, setKeptTools] = useState<string[]>([]);
  const openTools = Object.entries({
    secure: secureToolOpen, configCrypto: configCryptoOpen, compare: compareToolOpen, muleLog: muleLogOpen,
    flow: flowDesignerOpen, java: javaTesterOpen, crypto: cryptoOpen, upgrade: upgradeCheckOpen,
  }).filter(([, o]) => o).map(([k]) => k);
  useEffect(() => {
    if (openTools.some((k) => !keptTools.includes(k))) setKeptTools((prev) => [...new Set([...prev, ...openTools])]);
  }, [openTools.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  // Global custom `.dwl` module library — saved once (app-data), sent on every
  // run so `import x from MyModule` resolves. Loaded on mount, persisted on edit.
  const [modules, setModules] = useState<DwModule[]>([]);
  const [showFirstRun, setShowFirstRun] = useState(() => shouldShowFirstRun());
  // "Which Mule do you deploy to?" waits for the second launch. Straight after
  // the welcome screen it was the third thing between a newcomer and an editor.
  const firstSession = useRef(shouldShowFirstRun()).current;
  // "What's new" after an update — gated on the version having changed since the
  // last launch (see the version-loading effect below).
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  /** One-time prompt for the very first workspace. Surfaced only after the
   *  WelcomeScreen is dismissed (or skipped — for returning
   *  users on a fresh install). */
  const [showFirstWorkspace, setShowFirstWorkspace] = useState(false);
  // Target runtime lives app-wide: "which Mule do I deploy to" is a fact about
  // the user, not about one workspace. The per-workspace override exists for
  // people who genuinely straddle two runtimes, and is off unless asked for.
  const [appTarget, setAppTargetState] = useState(readAppTarget);
  const [perWorkspaceTarget, setPerWorkspaceTargetState] = useState(readPerWorkspace);
  const [showTargetPrompt, setShowTargetPrompt] = useState(false);

  // Debugger. Breakpoints live here rather than in the workspace file: they are
  // a property of what you're currently investigating, not of the transform.
  const dbg = useDebugger();
  const [breakpoints, setBreakpoints] = useState<number[]>([]);
  // Value trace: record what every expression evaluated to on the next Run.
  //
  // On by default. It costs a fresh compile and full materialization, so it is
  // not free — measured on a 200-item map, 11ms becomes 67ms — but at that size
  // it is still imperceptible, and seeing every intermediate value without
  // asking is worth far more than the milliseconds. Persisted like auto-run, so
  // turning it off sticks.
  const [valueTrace, setValueTrace] = useState(() => {
    try { return (localStorage.getItem('dw.valueTrace') ?? '1') === '1'; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem('dw.valueTrace', valueTrace ? '1' : '0'); } catch { /* ignore */ }
  }, [valueTrace]);
  const toggleBreakpoint = useCallback((line: number) => {
    setBreakpoints((prev) => (prev.includes(line) ? prev.filter((l) => l !== line) : [...prev, line].sort((a, b) => a - b)));
  }, []);
  /** Clicking a trace row jumps the script editor to the expression it came from. */
  const revealScriptLine = useCallback((line: number, column: number) => {
    scriptEditorRef.current?.revealLine(line, column);
  }, []);

  /** The target actually in force: the workspace's when the override is on and
   *  it has one, else the app-wide setting. */
  const targetRuntime = effectiveTarget(appTarget, perWorkspaceTarget, workspace.languageLevel);

  /** The picker writes wherever the override says it should. */
  const setTargetRuntime = useCallback((level: string) => {
    if (perWorkspaceTarget) {
      workspace.setWorkspaceTarget(level);
    } else {
      setAppTargetState(level);
      writeAppTarget(level);
    }
  }, [perWorkspaceTarget, workspace.setWorkspaceTarget]);
  const [hasStarted, setHasStarted] = useState(false);
  const [lastWorkspace, setLastWorkspace] = useState<string | null>(() => readLastWorkspace());
  // Whether a recoverable in-progress draft exists in localStorage. Used by
  // the welcome screen's Resume button when no saved workspace file is present.
  const [hasDraftSession, setHasDraftSession] = useState<boolean>(() => hasDraft());
  const beginTransforming = useCallback(() => {
    setHasStarted(true);
  }, []);
  // Cursor position is published to a module-level pub-sub (cursorStore) so
  // only the tiny <CursorIndicator/> re-renders on cursor moves — not the
  // entire 1500-line App tree.
  const [openWsOpen, setOpenWsOpen] = useState(false);
  const scriptEditorRef = useRef<ScriptEditorHandle>(null);
  const sidebarRef = useRef<SidebarHandle>(null);
  const savePendingRef = useRef(false);
  const contextRef = useRef(workspace.context);
  contextRef.current = workspace.context;
  const [layout, setLayout] = useState<'workbench' | 'focus'>(() => {
    try { return (localStorage.getItem('dw.layout') as 'workbench' | 'focus') || 'workbench'; } catch { return 'workbench'; }
  });
  useEffect(() => { try { localStorage.setItem('dw.layout', layout); } catch { /* ignore */ } }, [layout]);
  const isCompact = useMediaQuery('(max-width: 720px)');
  const effectiveLayout: 'workbench' | 'focus' = isCompact ? 'focus' : layout;
  useEffect(() => { if (isCompact) setSidebarCollapsed(true); }, [isCompact]);

  const handleNewScript = useCallback(() => {
    beginTransforming();
    workspace.newWorkspace();
    setTimeout(() => scriptEditorRef.current?.focus(), 50);
  }, [workspace, beginTransforming]);

  // ── Unsaved-changes guard for workspace switch / new ──────────────────
  // Loading another workspace (sidebar row, ⌘O dialog) or starting a new one
  // replaces the whole in-memory state — without this, a single click threw
  // away unsaved work with no warning.
  const [pendingSwitch, setPendingSwitch] = useState<null | { kind: 'load'; filename: string } | { kind: 'new' } | { kind: 'action'; run: () => void }>(null);
  const performSwitch = useCallback(async (action: { kind: 'load'; filename: string } | { kind: 'new' } | { kind: 'action'; run: () => void }) => {
    // An import replaces the workspace too, and marks itself untrusted.
    if (action.kind === 'action') { action.run(); return; }
    setUntrusted(false);
    try { localStorage.removeItem('dw.untrustedDraft'); } catch { /* ignore */ }
    if (action.kind === 'load') {
      beginTransforming();
      await workspace.loadWorkspace(action.filename);
    } else {
      handleNewScript();
    }
  }, [workspace.loadWorkspace, handleNewScript, beginTransforming]);
  const guardedLoad = useCallback(async (filename: string) => {
    if (workspace.isDirty) { setPendingSwitch({ kind: 'load', filename }); return; }
    await performSwitch({ kind: 'load', filename });
  }, [workspace.isDirty, performSwitch]);
  const guardedNew = useCallback(() => {
    if (workspace.isDirty) { setPendingSwitch({ kind: 'new' }); return; }
    handleNewScript();
  }, [workspace.isDirty, handleNewScript]);
  /** Run something that replaces the whole workspace, asking first if there
   *  are unsaved changes. Share links and Playground zips come through here. */
  const guardedReplace = useCallback((run: () => void) => {
    if (workspace.isDirty) { setPendingSwitch({ kind: 'action', run }); return; }
    run();
  }, [workspace.isDirty]);
  const handleOpenImport = useCallback(() => {
    introFeature('curl');
    beginTransforming();
    setImportMode('curl');
    setCurlImportOpen(true);
  }, [beginTransforming]);
  const handleOpenSnippets = useCallback(() => {
    beginTransforming();
    setLayout('workbench');
    setSidebarCollapsed(false);
    setTimeout(() => sidebarRef.current?.openTab('snippets'), 0);
  }, [beginTransforming]);
  // ── Share links ───────────────────────────────────────────────────────
  // Pack the whole runnable setup into one link. The blob rides in the URL
  // fragment, so the payload never reaches a server — see src/shareLink.ts.
  /** One request → the shareable subset of its state. */
  const requestToShare = useCallback((r: typeof workspace.request): ShareRequest => ({
    label: r.name,
    kind: r.kind === 'test' ? 'test' : undefined,
    script: r.script,
    payload: r.payload,
    payloadMime: r.payloadMimeType,
    method: r.context.method,
    vars: r.context.vars,
    headers: r.context.headers,
    queryParams: r.context.queryParams,
    namedInputs: r.namedInputs,
    nodeLabel: r.nodeLabel,
    queryTemplate: r.queryTemplate,
    // File-backed parts hold a local path that means nothing to the recipient;
    // only in-memory parts can travel. unshareableItems() warns about the rest.
    multipartParts: (r.multipartParts || [])
      .filter((p) => !p.isFile)
      .map((p) => ({ name: p.name, value: p.value, contentType: p.contentType })),
  }), []);

  /** `codeOnly` copies the bare `dws1.…` blob instead of a URL. The data is
   *  identical — the URL only ever pointed at a page that renders a preview —
   *  but plenty of corporate networks block personal domains, and the recipient
   *  would just see a blocked page with no idea the payload was in the URL.
   *  Import accepts a bare code, so this always works. */
  const copyShare = useCallback(async (whole: boolean, codeOnly = false) => {
    const active = workspace.request;
    const snapshot = {
      ...requestToShare(active),
      name: workspace.projectName,
      requests: whole ? workspace.requests.map(requestToShare) : undefined,
      languageLevel: targetRuntime || undefined,
    };
    const url = codeOnly ? encodeShare(snapshot) : shareUrl(snapshot);
    if (isShareTooLong(url)) {
      toast({
        title: whole ? 'Workspace is too big for one link' : 'Too big to share as a link',
        message: whole
          ? 'Try sharing just this request, or use Export as Playground zip for the whole workspace.'
          : 'This payload makes a link long enough that chat apps may cut it. Use Export as Playground zip instead.',
        variant: 'warn',
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      // Say plainly what could not be packed, rather than letting the recipient
      // discover a missing file on their own.
      const missing = whole
        ? workspace.requests.flatMap((r) => unshareableItems(r))
        : unshareableItems(active);
      const what = codeOnly ? 'code' : 'link';
      toast({
        title: whole
          ? `${codeOnly ? 'Code' : 'Link'} copied: ${workspace.requests.length} entries`
          : `Share ${what} copied: ${active.kind === 'test' ? 'test suite' : 'script'}`,
        message: missing.length
          ? `Note: ${[...new Set(missing)].join(', ')} can’t travel in a ${what}. Send the file separately.`
          : codeOnly
            ? 'Paste it into Import → From share link. No URL, so it survives networks that block the site.'
            : active.kind === 'test'
              ? 'The suite travels inside the link.'
              : 'Script, payload, vars and headers are all in the link.',
        variant: missing.length ? 'warn' : 'success',
      });
    } catch {
      toast('Couldn’t write to the clipboard', 'error');
    }
  }, [workspace.request, workspace.requests, workspace.projectName, requestToShare, targetRuntime]);

  const handleCopyShareLink = useCallback(() => copyShare(false), [copyShare]);
  const handleCopyWorkspaceShareLink = useCallback(() => copyShare(true), [copyShare]);
  const handleCopyShareCode = useCallback(() => copyShare(false, true), [copyShare]);

  /** Apply a pasted share link (from the Import dialog or the menu action). */
  const applyShareLink = useCallback((text: string) => {
    try {
      const snap = decodeShare(text);
      // A shared suite is a suite. Dropping it into the active transform would
      // overwrite someone's script with test code, so it arrives as its own
      // entry — which is the whole point of them being separate.
      if (snap.kind === 'test' && !(snap.requests && snap.requests.length > 1)) {
        beginTransforming();
        setUntrusted(true);
        workspace.addRequest(snap.label || 'Shared tests', 'test', snap.script);
        toast({
          title: 'Opened a shared test suite',
          message: kbd('Added to Tests in this workspace. Run it with ⌘↵.'),
          variant: 'success',
        });
        return;
      }

      // Everything else replaces what is open, so it asks first when there are
      // unsaved changes, and opens as a workspace of its own rather than being
      // written into whichever saved one happened to be on screen.
      guardedReplace(() => {
      beginTransforming();
      setUntrusted(true);
      if (!(snap.requests && snap.requests.length > 1)) {
        workspace.newWorkspace();
        workspace.setProjectName(snap.name || 'Shared script');
      }
      workspace.setScript(snap.script);
      workspace.setPayload(snap.payload);
      if (isValidMimeType(snap.payloadMime)) workspace.setPayloadMimeType(snap.payloadMime);
      // A share link comes from someone else, so narrow rather than trust:
      // an unknown valueType/MIME would otherwise land straight in the workspace.
      workspace.setContext({
        method: snap.method || 'GET',
        vars: (snap.vars ?? []).map((v) => ({
          key: v.key,
          value: v.value,
          valueType: v.valueType === 'json' || v.valueType === 'expression' ? v.valueType : 'string',
        })),
        headers: (snap.headers ?? []).map((h) => ({ key: h.key, value: h.value })),
        queryParams: (snap.queryParams ?? []).map((q) => ({ key: q.key, value: q.value })),
      });
      // A whole-workspace link carries every request; rebuild them all rather
      // than silently importing only the active one.
      if (snap.requests && snap.requests.length > 1) {
        const mk = (r: typeof snap.requests[number], i: number) => ({
          id: `req-share-${Date.now().toString(16)}-${i}`,
          name: r.label || (r.kind === 'test' ? `Tests ${i + 1}` : `Request ${i + 1}`),
          kind: (r.kind === 'test' ? 'test' : 'script') as 'script' | 'test',
          script: r.script,
          payload: r.payload,
          payloadMimeType: isValidMimeType(r.payloadMime) ? r.payloadMime : 'application/json',
          nodeLabel: r.nodeLabel || 'Transform',
          namedInputs: (r.namedInputs || []).map((n) => ({
            name: n.name, content: n.content,
            mimeType: isValidMimeType(n.mimeType) ? n.mimeType : 'application/json',
          })),
          queryTemplate: r.queryTemplate || '',
          classpath: [],
          multipartParts: (r.multipartParts || []).map((mp) => ({
            name: mp.name, value: mp.value, contentType: mp.contentType, isFile: false,
          })),
          context: {
            method: r.method || 'GET',
            queryParams: (r.queryParams || []).map((q) => ({ key: q.key, value: q.value })),
            headers: (r.headers || []).map((h) => ({ key: h.key, value: h.value })),
            vars: (r.vars || []).map((v) => ({
              key: v.key, value: v.value,
              valueType: (v.valueType === 'json' || v.valueType === 'expression'
                ? v.valueType : 'string') as 'string' | 'json' | 'expression',
            })),
            configYaml: '',
            secureConfigYaml: '',
          },
          tests: [],
        });
        workspace.restoreSnapshot({
          projectName: snap.name || 'Shared workspace',
          requests: snap.requests.map(mk),
          languageLevel: snap.languageLevel,
        });
        const suites = snap.requests.filter((r) => r.kind === 'test').length;
        const scripts = snap.requests.length - suites;
        toast({
          title: `Opened shared workspace`,
          message: `${scripts} script${scripts === 1 ? '' : 's'}`
            + (suites ? ` and ${suites} test suite${suites === 1 ? '' : 's'}` : '')
            + ' restored.'
            + (snap.languageLevel && !perWorkspaceTarget
              ? ` Shared targeting ${labelFor(snap.languageLevel)}. Turn on per-workspace targets in Settings → Runtime to use it.`
              : ''),
          variant: 'success',
        });
        setTimeout(() => scriptEditorRef.current?.focus(), 50);
        return;
      }

      if (snap.namedInputs) {
        workspace.setNamedInputs(snap.namedInputs.map((n) => ({
          name: n.name,
          content: n.content,
          mimeType: isValidMimeType(n.mimeType) ? n.mimeType : 'application/json',
        })));
      }
      toast({ title: 'Opened shared workspace', message: snap.name || 'Script, payload and context restored.', variant: 'success' });
      setTimeout(() => scriptEditorRef.current?.focus(), 50);
      });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [beginTransforming, workspace, perWorkspaceTarget, guardedReplace]);

  /** Everything the All tools panel lists. Rail icons are shortcuts to the same. */
  const allTools: Tool[] = [
    { id: 'academy', group: 'Write and learn', label: 'DataWeave Academy', desc: 'Learn DataWeave from zero: what a payload is, mapping, then the Practice units in order.', icon: (
      <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
        <path d="M22 9 12 4 2 9l10 5 10-5Z" /><path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5" />
      </svg>
    ), run: () => setAcademyOpen(true) },
    { id: 'reference', group: 'Write and learn', label: 'Function reference', desc: 'Every DataWeave function, with signatures and runnable examples.', icon: <Icons.Braces size={16} />, run: () => { introFeature('reference'); setReferenceOpen(true); } },
    { id: 'cookbook', group: 'Write and learn', label: 'DataWeave cookbook', desc: 'Ready-made recipes that open as a workspace you can tweak.', icon: <Icons.Book size={16} />, run: () => { introFeature('cookbook'); setRecipesOpen(true); } },
    { id: 'snippets', group: 'Write and learn', label: 'Snippets', desc: 'Starter scripts for common patterns like map, filter and groupBy.', icon: <Icons.Library size={16} />, run: handleOpenSnippets },
    { id: 'practice', group: 'Write and learn', label: 'Practice', desc: 'DataWeave problems with hidden test cases, from basics to recursion.', icon: (
      <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 4h10a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" /><path d="M9.5 9.5 11 11l-1.5 1.5" /><path d="M13 13h2" />
      </svg>
    ), run: () => setPracticeOpen(true) },
    { id: 'compare', group: 'Write and learn', label: 'Compare', desc: 'Diff two payloads side by side, with an option to ignore IDs.', icon: <Icons.Compare size={16} />, run: () => { introFeature('compare'); setCompareToolOpen(true); } },
    { id: 'curl', group: 'Bring data in', label: 'Import cURL', desc: 'Paste a cURL command and get the payload, headers and a starting script.', icon: <Icons.Import size={16} />, run: handleOpenImport },
    { id: 'sharelink', group: 'Bring data in', label: 'Open a share link', desc: 'Paste a link someone shared to load their script, inputs and context.', icon: <Icons.Share size={16} />, run: () => { beginTransforming(); setImportMode('link'); setCurlImportOpen(true); } },
    { id: 'playgroundzip', group: 'Bring data in', label: 'Import Playground zip', desc: 'Open a project exported from the DataWeave Playground.', icon: <Icons.Package size={16} />, run: () => handleImportPlayground() },
    { id: 'mulelog', group: 'Bring data in', label: 'Mule log → cURL', desc: 'Turn the requests in a Mule debug log back into cURL commands.', icon: <Icons.Terminal size={16} />, run: () => setMuleLogOpen(true) },
    { id: 'openapi', group: 'Bring data in', label: 'OpenAPI / Swagger reader', desc: 'Sample payloads and DataWeave straight from an API spec.', icon: <Icons.ApiSpec size={16} />, run: () => { introFeature('openapi'); setOpenApiOpen(true); } },
    { id: 'secure', group: 'Mule configuration', label: 'Secure Properties tool', desc: 'Encrypt or decrypt a value the way secure-properties-tool.jar does.', icon: <Icons.Secure size={16} />, run: () => { introFeature('secure'); setSecureToolOpen(true); } },
    { id: 'crypto', group: 'Mule configuration', label: 'Encrypt / Decrypt', desc: 'AES, DES, Blowfish, hashes and HMAC on any payload, then get the matching Java.', icon: <Icons.Secure size={16} />, run: () => setCryptoOpen(true) },
    { id: 'configcrypto', group: 'Mule configuration', label: 'Config encryption', desc: 'Encrypt or decrypt every value in a YAML or .properties config at once.', icon: <Icons.Key size={16} />, run: () => setConfigCryptoOpen(true) },
    { id: 'flow', group: 'Build and connect', label: 'Message Flow designer', desc: 'Chain transforms into a flow, with mock HTTP, Salesforce and database steps.', icon: <Icons.Flow size={16} />, run: () => { introFeature('flow'); setFlowDesignerOpen(true); } },
    { id: 'java', group: 'Build and connect', label: 'Java tester', desc: 'Compile Java classes and call them from DataWeave.', icon: <Icons.Coffee size={16} />, run: () => { introFeature('java'); setJavaTesterOpen(true); } },
    { id: 'upgrade', group: 'Mule configuration', label: 'Upgrade check', desc: 'Compile every script in your projects on two Mule versions and see what breaks.', icon: <Icons.Activity size={16} />, run: () => setUpgradeCheckOpen(true) },
    { id: 'modules', group: 'Build and connect', label: 'Module library', desc: 'Save reusable modules and JSON or XML schemas, and import them in any script.', icon: <Icons.Package size={16} />, run: () => { introFeature('modules'); setModulesOpen(true); } },
    { id: 'mcp', group: 'Build and connect', label: 'Local Server', desc: 'Let AI assistants and your own scripts run DataWeave on this machine.', icon: (
      <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2v4" /><path d="M5.5 5.5 8 8" /><path d="M18.5 5.5 16 8" /><rect x="6" y="8" width="12" height="8" rx="3" /><path d="M9 16v3a3 3 0 0 0 6 0v-3" />
      </svg>
    ), run: () => { introFeature('mcp'); setMcpOpen(true); } },
  ];
  // Which tools sit on the rail, in order; everything else is one click away
  // in All tools. Saved per user. Workspaces and Settings are always there.
  const [railPins, setRailPins] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('dw.railPins') || 'null');
      if (Array.isArray(saved)) return saved.filter((x): x is string => typeof x === 'string');
    } catch { /* fall through to the default */ }
    return ['snippets', 'academy', 'flow'];
  });
  const changeRail = useCallback((next: string[]) => {
    setRailPins(next);
    try { localStorage.setItem('dw.railPins', JSON.stringify(next)); } catch { /* ignore */ }
  }, []);
  const railTools = railPins.map((id) => allTools.find((t) => t.id === id)).filter((t): t is Tool => !!t);
  // Shown once, until dismissed: 'upgrade' for people who used the old all-tools
  // rail (saw the tour before pins existed), 'new' for everyone else.
  const [railNotice, setRailNotice] = useState<null | 'upgrade' | 'new'>(() => {
    try {
      if (localStorage.getItem('dw.railNoticeSeen')) return null;
      return localStorage.getItem(TOUR_SEEN_KEY) && !localStorage.getItem('dw.railPins') ? 'upgrade' : 'new';
    } catch { return null; }
  });
  const closeRailNotice = useCallback(() => {
    setRailNotice(null);
    try { localStorage.setItem('dw.railNoticeSeen', 'true'); } catch { /* ignore */ }
  }, []);

  const toolExtras = [
    { label: 'Keyboard shortcuts', run: () => setShortcutsOpen(true) },
    { label: 'What’s new', run: () => setShowWhatsNew(true) },
    { label: 'Send feedback', run: () => setFeedbackOpen(true) },
    { label: 'About DataWeave Studio', run: () => setAboutOpen(true) },
  ];

  // The output format menu: the script's own directive, or, without one, the
  // format Mule's rule picked on the last run. Picking rewrites the directive.
  const declaredFormat = declaredOutput(workspace.script);
  const formatMime = declaredFormat ?? runner.outputMime;
  const handlePickFormat = useCallback(
    (mime: string | null) => workspace.setScript(setOutput(workspace.script, mime)),
    [workspace.setScript, workspace.script],
  );
  // Highlighting follows the format the output was actually written in.
  useEffect(() => {
    const m = runner.outputMime;
    if (m) setOutputFormat(/xml/.test(m) ? 'xml' : /json|java/.test(m) ? 'json' : 'raw');
  }, [runner.outputMime]);

  // Menu entry point: read the clipboard, then hand off to the same apply path.
  const handleOpenShareLink = useCallback(async () => {
    try {
      applyShareLink(await navigator.clipboard.readText());
    } catch {
      toast('Couldn’t read the clipboard. Use Import → From share link and paste it there', 'error');
    }
  }, [applyShareLink]);

  const handleImportPlayground = useCallback(async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const { importPlaygroundZip } = await import('./playgroundImport');
        const result = await importPlaygroundZip(file);
        guardedReplace(() => {
          beginTransforming();
          setUntrusted(true);
          workspace.newWorkspace();
          workspace.setProjectName(result.projectName);
          workspace.setScript(result.script);
          workspace.setPayload(result.payload);
          workspace.setPayloadMimeType(result.payloadMimeType);
          workspace.setContext(result.context);
          workspace.setNamedInputs(result.namedInputs);
          if (result.warnings.length) {
            toast({
              title: `Imported "${result.projectName}", with ${result.warnings.length === 1 ? 'a warning' : `${result.warnings.length} warnings`}`,
              message: result.warnings.slice(0, 3).join(' ') + (result.warnings.length > 3 ? ` And ${result.warnings.length - 3} more.` : ''),
              variant: 'warn',
              persist: true,
            });
          } else {
            toast(`Imported "${result.projectName}" from Playground zip`, 'success');
          }
          setTimeout(() => scriptEditorRef.current?.focus(), 50);
        });
      } catch (e) {
        toast(`Import failed: ${(e as Error).message}`, 'error');
      }
    };
    input.click();
  }, [workspace, beginTransforming, guardedReplace]);
  const handleExportPlayground = useCallback(async () => {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { exportPlaygroundZip } = await import('./playgroundImport');
      const safeName = (workspace.projectName || 'main').replace(/[^a-zA-Z0-9_-]+/g, '_') || 'main';
      const path = await save({
        defaultPath: `${safeName}.zip`,
        filters: [{ name: 'Playground zip', extensions: ['zip'] }],
      });
      if (!path) return; // user cancelled
      const blob = exportPlaygroundZip({
        projectName: workspace.projectName || 'main',
        script: workspace.script,
        payload: workspace.payload,
        payloadMimeType: workspace.payloadMimeType,
        context: workspace.context,
        namedInputs: workspace.namedInputs,
      });
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      await invoke('save_binary_file', { path, contents: bytes });
      toast(`Exported to ${path.split(/[\\/]/).pop()}`, 'success');
    } catch (e) {
      toast(`Export failed: ${(e as Error).message}`, 'error');
    }
  }, [workspace]);
  const [appVersion, setAppVersion] = useState('');
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const updateRef = useRef<Update | null>(null);
  const [encryptionKey, setEncryptionKey] = useState('');

  // === Stable props for memoized children ===
  // Without these, every App re-render passes fresh refs to ScriptEditor /
  // OutputPane / PayloadTabs / ContextPanel, defeating their React.memo.
  // Wrapping setters here lets the editors skip re-render when their actual
  // data didn't change (e.g. when only a modal opened/closed).
  const handleScriptChange = useCallback((val: string | undefined) => workspace.setScript(val || ''), [workspace.setScript]);
  const handlePayloadChange = useCallback((val: string | undefined) => workspace.setPayload(val || ''), [workspace.setPayload]);

  // ── File drag & drop ────────────────────────────────────────────
  // Window-level handler: drop a .dwl, .json, .xml, or .csv file anywhere
  // on the app to load it into the appropriate editor. Without this, the
  // default browser behavior would replace the whole app with the file's
  // contents (the WebView treats it as a navigation).
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      // Block the default to keep the WebView from navigating away.
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const onDrop = async (e: DragEvent) => {
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      e.preventDefault();
      // A drop aimed at an open dialog / full-screen tool must not silently
      // replace the payload behind it (e.g. dropping XML onto the Flow
      // Designer's import dialog). Every overlay root uses `fixed inset-0`.
      if ((e.target as HTMLElement)?.closest?.('.fixed.inset-0, [role="dialog"], [role="alertdialog"]')) return;
      try {
        const text = await file.text();
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        // .dwl scripts go to the script editor; everything else is treated
        // as a payload and the MIME is set to match the file extension.
        if (ext === 'dwl') {
          workspace.setScript(text);
        } else if (ext === 'json') {
          workspace.setPayload(text);
          workspace.setPayloadMimeType('application/json');
        } else if (ext === 'xml') {
          workspace.setPayload(text);
          workspace.setPayloadMimeType('application/xml');
        } else if (ext === 'csv') {
          workspace.setPayload(text);
          workspace.setPayloadMimeType('application/csv');
        } else if (ext === 'yaml' || ext === 'yml') {
          workspace.setPayload(text);
          workspace.setPayloadMimeType('application/yaml');
        } else {
          // Unknown extension — load as plain text so the user can decide.
          workspace.setPayload(text);
          workspace.setPayloadMimeType('text/plain');
        }
        toast(`${file.name} loaded as the ${ext === 'dwl' ? 'script' : 'payload'}`, 'success');
      } catch (err) {
        toast(`Couldn't read ${file.name}: ${(err as Error).message || String(err)}`, 'error');
      }
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [workspace.setScript, workspace.setPayload, workspace.setPayloadMimeType]);
  // What the engine gets: JSON inputs with their // and /* */ notes blanked
  // out. The editors keep showing, saving and sharing the text as typed.
  const enginePayload = useMemo(
    () => stripInputComments(workspace.payload, workspace.payloadMimeType),
    [workspace.payload, workspace.payloadMimeType],
  );
  const engineNamedInputs = useMemo(
    () => workspace.namedInputs.map((ni) => ({ ...ni, content: stripInputComments(ni.content, ni.mimeType) })),
    [workspace.namedInputs],
  );
  // The Module library, plus, for a script linked to a file in a Mule project,
  // that project's src/main/resources (the engine finds it from the path), so
  // its own `modules::X` imports and `jsonschema!` / `xmlschema!` types resolve
  // as they do in Mule. Runs and the editor's diagnostics both use this.
  const runModulesJson = useMemo(() => {
    const all = workspace.request.filePath
      ? [...modules, { name: '', content: '', kind: 'project' as const, path: workspace.request.filePath }]
      : modules;
    return all.length > 0 ? JSON.stringify(all) : undefined;
  }, [modules, workspace.request.filePath]);
  const contextDataMemo = useMemo(() => ({
    modulesJson: runModulesJson,
    // What a run binds, so the editor's hover and completion know their types.
    varsJson: buildVarsJson(workspace.context.vars),
    attributesJson: buildAttributesJson(
      workspace.context.method, workspace.context.queryParams, workspace.context.headers, workspace.context.uriParams ?? [],
    ),
    vars: workspace.context.vars,
    headers: workspace.context.headers,
    queryParams: workspace.context.queryParams,
    namedInputs: engineNamedInputs,
    configYaml: workspace.context.configYaml,
    secureConfigYaml: workspace.context.secureConfigYaml,
    errorJson: workspace.context.errorJson,
  }), [
    workspace.context.vars, workspace.context.headers, workspace.context.queryParams,
    workspace.context.method, workspace.context.uriParams,
    engineNamedInputs, workspace.context.configYaml, workspace.context.secureConfigYaml,
    workspace.context.errorJson, runModulesJson,
  ]);
  const autoRunTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleRunRef = useRef<() => void>(() => {});
  const canRunRef = useRef(false);

  // Auto-dismiss empty state once a workspace gets opened from disk;
  // also remember which workspace was last loaded so the next launch can offer to resume it.
  useEffect(() => {
    if (workspace.currentFile) {
      if (!hasStarted) setHasStarted(true);
      writeLastWorkspace(workspace.currentFile);
      setLastWorkspace(workspace.currentFile);
    }
  }, [workspace.currentFile, hasStarted]);

  // Auto-save the in-progress draft to localStorage so the user can resume
  // even if they never explicitly saved a workspace file. Debounced so we
  // don't hammer storage on every keystroke.
  //
  // Only persist when the workspace is actually dirty — otherwise we'd
  // silently snapshot the default starter script the moment the user
  // enters the workspace (before typing anything), which triggers the
  // Resume button on next launch and "restores" defaults. Useless UX.
  useEffect(() => {
    if (!hasStarted || !workspace.isDirty) return;
    const handle = setTimeout(() => {
      // v2 draft — snapshot the entire collection (all requests + flow)
      // so resume restores the whole shape, not just the active request.
      writeDraft({
        projectName: workspace.projectName,
        requests: workspace.requests,
        activeRequestId: workspace.activeRequestId,
        flow: workspace.flow,
        currentFile: workspace.currentFile,
        savedAt: Date.now(),
      });
      setHasDraftSession(true);
    }, 500);
    return () => clearTimeout(handle);
  }, [
    hasStarted, workspace.isDirty,
    workspace.projectName, workspace.requests, workspace.activeRequestId, workspace.flow, workspace.currentFile,
  ]);

  // (Previously had an onCloseRequested handler to flush the draft on window
  // close. Removed because Tauri 2's onCloseRequested can prevent the window
  // from actually closing in some configurations — registering the listener
  // alone was enough to make X-button clicks no-op. The 300 ms debounce on
  // auto-draft + the on-Run flush below cover the same use-case without the
  // close-blocking risk.)

  // When the workspace transitions to non-dirty (after Save, Load, or New),
  // the draft is no longer the "freshest" state — the persistent storage is.
  // Clear it so Resume on next launch doesn't shadow the just-saved file
  // with stale draft state.
  //
  // NOTE: this also fires on the FIRST entry to the workspace (Blank
  // transform → newWorkspace sets isDirty=false). That's intentional —
  // explicitly clicking "new" should drop any previous draft.
  useEffect(() => {
    if (hasStarted && !workspace.isDirty) {
      clearDraft();
      setHasDraftSession(false);
    }
  }, [hasStarted, workspace.isDirty]);

  // Debounced compile-cache pre-warm: when the user pauses typing for ~200ms,
  // ask the server to compile (and cache) the *merged* current script
  // silently. The cache key is the merged-script text, so we have to pass
  // enough context for the Rust side to produce the same merged form Run
  // would — otherwise Run cache-misses despite the warm having compiled.
  useEffect(() => {
    if (!hasStarted || !runner.isWarmedUp) return;
    const handle = setTimeout(() => {
      const attrJson = buildAttributesJson(
        workspace.context.method,
        workspace.context.queryParams,
        workspace.context.headers,
        workspace.context.uriParams ?? [],
      );
      const varsJson = buildVarsJson(workspace.context.vars);
      const hasAttributes = attrJson.trim() !== '{}' && attrJson.trim() !== '';
      const hasVars = varsJson.trim() !== '{}' && varsJson.trim() !== '';
      invoke('warm_dataweave_script', {
        script: workspace.script,
        payloadMimeType: workspace.payloadMimeType,
        hasAttributes,
        hasVars,
        namedInputsJson: JSON.stringify(withErrorInput(workspace.namedInputs, workspace.context)),
      }).catch(() => {
        // Pre-warm is best-effort.
      });
    }, 200);
    return () => clearTimeout(handle);
  }, [
    hasStarted, runner.isWarmedUp,
    workspace.script, workspace.payloadMimeType,
    workspace.context, workspace.namedInputs,
  ]);

  // Surface the first-workspace prompt as soon as the welcome screen is out of
  // the way. Users who already have saved workspaces skip it — they don't need
  // onboarding for something they already understand.
  //
  // This effect also decides who gets the one-time target-runtime question:
  // new users answer it inside the first-workspace prompt, everyone else gets
  // it on its own. Deciding in one place keeps the two from both firing.
  useEffect(() => {
    // showTour: the prompt would mount UNDER the tour scrim, auto-focus an
    // invisible input, and swallow keystrokes — wait until the tour finishes.
    if (showFirstRun || showTour) return;
    if (!shouldShowFirstWorkspace()) {
      // Onboarded by an earlier version, which had no target question.
      if (shouldPromptForTarget() && !firstSession) setShowTargetPrompt(true);
      return;
    }
    (async () => {
      try {
        const metas = await workspace.listWorkspaces();
        if (metas.length > 0) {
          markFirstWorkspaceSeen();
          if (shouldPromptForTarget() && !firstSession) setShowTargetPrompt(true);
          return;
        }
      } catch { /* if listing fails, fall through to the prompt */ }
      setShowFirstWorkspace(true);
    })();
  }, [showFirstRun, showTour, workspace.listWorkspaces]);

  const handleFirstWorkspaceCreate = useCallback(async (name: string, target: string) => {
    // Asked here for new users, so the standalone prompt never fires for them.
    setAppTargetState(target);
    writeAppTarget(target);
    markTargetPrompted();
    workspace.setProjectName(name);
    try {
      await workspace.saveWorkspace(name);
      toast({ title: 'Workspace created', message: name, variant: 'success' });
    } catch (e) {
      toast({ title: 'Could not save workspace', message: (e as Error).message || String(e), variant: 'error' });
    }
    markFirstWorkspaceSeen();
    setShowFirstWorkspace(false);
    beginTransforming();
  }, [workspace, beginTransforming]);

  // Download + install the pending update, reporting progress to the banner.
  const installUpdate = useCallback(async () => {
    const update = updateRef.current;
    if (!update) return;
    try {
      let total = 0;
      let got = 0;
      setDownloadPct(0);
      await update.downloadAndInstall((e) => {
        if (e.event === 'Started') total = e.data.contentLength ?? 0;
        else if (e.event === 'Progress') {
          got += e.data.chunkLength;
          if (total > 0) setDownloadPct(Math.min(99, Math.round((got / total) * 100)));
        } else if (e.event === 'Finished') setDownloadPct(100);
      });
      await relaunch();
    } catch (e) {
      setDownloadPct(null);
      toast({ title: 'Update failed', message: (e as Error).message || String(e), variant: 'error' });
    }
  }, []);

  // Load app version and check for updates on startup — unless the user opted
  // out (Settings → Advanced → Privacy). Disabling it makes the app fully
  // no-network, which matters for locked-down / compliance environments.
  useEffect(() => {
    getVersion().then((v) => {
      setAppVersion(v);
      // Record the running version (the release announcement itself is handled by
      // the flag-based toast below, which also works in VS Code).
      try { localStorage.setItem(LAST_VERSION_KEY, v); } catch { /* ignore */ }
    }).catch(() => {});
    // Microsoft Store builds are updated by the Store — never self-update.
    if (import.meta.env.VITE_STORE_BUILD === '1') return;
    let updateCheckEnabled = true;
    try { updateCheckEnabled = localStorage.getItem('dw.updateCheck') !== '0'; } catch { /* default on */ }
    if (!updateCheckEnabled) return;
    const timer = setTimeout(async () => {
      try {
        const update = await check();
        if (update?.available) {
          updateRef.current = update;
          setUpdateAvailable(true);
          // Surface the update as an actionable toast — the banner+brand-dot
          // are persistent fallbacks but the toast is what gets noticed.
          toast({
            title: 'Update available',
            message: `DataWeave Studio ${update.version || ''} is ready to install.`.trim() + ' Download progress shows in the banner; it restarts automatically when done.',
            variant: 'warn',
            action: {
              label: 'Install',
              onClick: () => { void installUpdate(); },
            },
          });
        }
      } catch {
        // Network unreachable or endpoint blocked — fail silently. No toast
        // here: a failed background update check is not user-facing news.
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, []);

  // VS Code can't read the Tauri app version (getVersion rejects there) — pull it
  // from the extension host so the footer shows it.
  useEffect(() => {
    if (isTauri) return;
    invoke<string>('get_app_version').then(setAppVersion).catch(() => {});
  }, []);

  // VS Code Side Bar: clicking a saved workspace opens this panel already on it.
  // Two triggers, one handler — take_pending_workspace covers a panel that was
  // just created for the click, the 'open-workspace' push covers one that was
  // already open. Routed through guardedLoad so it can't silently discard
  // unsaved work.
  useEffect(() => {
    if (isTauri) return;
    invoke<string | null>('take_pending_workspace')
      .then((f) => { if (f) void guardedLoad(f); })
      .catch(() => { /* older extension host — no deep link, no problem */ });
    const onMsg = (ev: MessageEvent) => {
      const m = ev.data;
      if (m?.kind === 'open-workspace' && typeof m.filename === 'string') void guardedLoad(m.filename);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [guardedLoad]);

  // What the calendar says the app is wearing. Settings can switch it off or
  // pin one, so it is state rather than a read at render.
  const [season, setSeason] = useState<Season | null>(() => activeSeason());
  useEffect(() => {
    const refresh = () => setSeason(activeSeason());
    window.addEventListener('dw:seasonal-changed', refresh);
    return () => window.removeEventListener('dw:seasonal-changed', refresh);
  }, []);

  // The offer. The splash wears the festival for two seconds without asking;
  // keeping it for the whole app is a question, asked once per festival per
  // year — marked answered as soon as it is asked, so ignoring it is an answer
  // and nobody gets nagged on every launch of Diwali week.
  useEffect(() => {
    if (!season || !runner.isWarmedUp || offerAnswered(season)) return;
    const t = setTimeout(() => {
      recordOfferAnswer(season, 'declined');
      toast({
        title: `${season.name} theme`,
        message: 'The splash is wearing it. Want the app to as well?',
        variant: 'info',
        persist: true,
        action: {
          label: 'Keep it',
          onClick: () => {
            setPinnedSeason(season.id);
            if (season.prefer) setPref(season.prefer);
            applyAccentVars(season.accent, season.prefer ? season.prefer === 'dark' : isDark);
            window.dispatchEvent(new CustomEvent('dw:accent-changed'));
            recordOfferAnswer(season, 'kept');
            toast({ title: `${season.name} it is`, message: 'Turn it off any time in Settings → Appearance.', variant: 'success' });
          },
        },
      });
    }, 1800);
    return () => clearTimeout(t);
  }, [season, runner.isWarmedUp, isDark, setPref]);

  // Replaying the startup screen. It is the one screen you cannot get back to
  // without restarting the app, which is a silly reason never to see your own
  // splash again — Settings asks for it and this runs the whole sequence, 0 to
  // 100 and out, with a click to cut it short.
  const [splashReplay, setSplashReplay] = useState(0);
  const [replayReady, setReplayReady] = useState(false);
  useEffect(() => {
    const onReplay = () => { setReplayReady(false); setSplashReplay((n) => n + 1); };
    window.addEventListener('dw:splash-preview', onReplay);
    return () => window.removeEventListener('dw:splash-preview', onReplay);
  }, []);
  useEffect(() => {
    if (!splashReplay) return;
    const warm = setTimeout(() => setReplayReady(true), 4200);
    const gone = setTimeout(() => setSplashReplay(0), 6200);
    return () => { clearTimeout(warm); clearTimeout(gone); };
  }, [splashReplay]);

  // Ctrl+. on a `fun` declaration → the engine writes a dw::test suite for it,
  // which arrives here as a new Tests entry. Not an edit to the script being
  // written, so it can't travel as a Monaco edit like the other code actions.
  useEffect(() => {
    const onGenerated = (e: Event) => {
      const { suite, funName } = (e as CustomEvent).detail as { suite: string; funName: string };
      if (!suite.trim()) {
        toast({
          title: 'No test to generate',
          message: `The engine wrote nothing for ${funName}. Put the cursor on the function's declaration line.`,
          variant: 'error',
        });
        return;
      }
      workspace.addRequest(`Tests: ${funName}`, 'test', suite);
      toast({ title: 'Test suite generated', message: `${funName}. Edit the cases, then Run.`, variant: 'success' });
    };
    window.addEventListener('dw:unit-test-generated', onGenerated);
    return () => window.removeEventListener('dw:unit-test-generated', onGenerated);
  }, [workspace.addRequest]);

  // One-time release announcement toast. Flag-based (not version-based) so it
  // behaves identically in VS Code; persistent so it isn't missed. Returning
  // users only — a fresh install gets the Welcome screen, so we just mark the
  // current release as seen for them.
  useEffect(() => {
    if (!LATEST_VERSION) return;
    if (shouldShowFirstRun()) {
      try { localStorage.setItem(RELEASE_SEEN_KEY, LATEST_VERSION); } catch { /* ignore */ }
      return;
    }
    let seen = '';
    try { seen = localStorage.getItem(RELEASE_SEEN_KEY) ?? ''; } catch { /* ignore */ }
    if (seen === LATEST_VERSION) return;
    const t = setTimeout(() => {
      // Mark seen only once it actually shows (so StrictMode's mount→cleanup→
      // remount in dev, which clears this timer, doesn't silently consume it).
      try { localStorage.setItem(RELEASE_SEEN_KEY, LATEST_VERSION); } catch { /* ignore */ }
      toast({
        variant: 'info',
        persist: true,
        // No version number here — desktop and the VS Code extension version
        // independently (2.x vs 1.x), so a single number would be wrong in one.
        // Message derives from the WhatsNew data (already runtime-specific),
        // so the toast can never describe a different release than the dialog.
        title: 'DataWeave Studio updated',
        message: `${getRelease(LATEST_VERSION)?.headline ?? 'See what changed'}. Details are in What’s new.`,
        action: { label: 'What’s new', onClick: () => setShowWhatsNew(true) },
      });
    }, 900);
    return () => clearTimeout(t);
  }, []);

  // Load the saved module library once on mount.
  useEffect(() => {
    invoke<string>('load_modules')
      .then((s) => { try { setModules(JSON.parse(s)); } catch { /* keep empty */ } })
      .catch(() => { /* no library yet */ });
  }, []);

  // Persist the library whenever it changes (and keep it in live state for runs).
  const handleModulesChange = useCallback((next: DwModule[]) => {
    setModules(next);
    void invoke('save_modules', { json: JSON.stringify(next) }).catch(() => { /* best-effort */ });
  }, []);

  /**
   * Everything an execution needs, resolved: `p()` rewritten, `${key}` and
   * `${secure::key}` substituted, expression-typed vars evaluated against the
   * real message, multipart and module payloads serialised.
   *
   * Shared by Run and Debug so a debug session executes exactly what a run
   * would — the alternative is two copies of this that drift.
   */
  const resolveRunInputs = useCallback(async () => {
    const { configYaml, secureConfigYaml } = workspace.context;

    const attributesJson = buildAttributesJson(
      workspace.context.method,
      workspace.context.queryParams,
      workspace.context.headers,
      workspace.context.uriParams ?? []
    );
    const namedInputsJson = JSON.stringify(
      withErrorInput(engineNamedInputs.filter((ni) => ni.name), workspace.context)
    );

    // p() / Mule::p() can't compile in the pure-DataWeave engine, so transparently
    // rewrite them to "${key}" (and drop a now-dead `import p from Mule`) before
    // resolving placeholders — a pasted Mule script runs without a manual convert.
    // Substitute ${key} and ${secure::key} in script and payload (with decryption).
    const resolvedScript = await substitutePropertiesAsync(convertAllPropertyCalls(workspace.script).text, configYaml, secureConfigYaml, encryptionKey, workspace.context.encryptionSettings, workspace.context.encryptionKeyName);
    // The payload is not DataWeave, so values are escaped for its own format.
    const resolvedPayload = await substitutePropertiesAsync(enginePayload, configYaml, secureConfigYaml, encryptionKey, workspace.context.encryptionSettings, workspace.context.encryptionKeyName,
      workspace.payloadMimeType.includes('json') ? 'json' : 'raw');

    const multipartPartsJson =
      workspace.payloadMimeType === 'multipart/form-data' && workspace.multipartParts.length > 0
        ? JSON.stringify(workspace.multipartParts)
        : undefined;

    const modulesJson = runModulesJson;

    // As in a Mule set-variable, ${key} (and p('key') in an expression) resolve
    // in a variable's value too.
    const resolvedVars = await Promise.all(workspace.context.vars.map(async (v) => ({
      ...v,
      value: await substitutePropertiesAsync(
        v.valueType === 'expression' ? convertAllPropertyCalls(v.value).text : v.value,
        configYaml, secureConfigYaml, encryptionKey, workspace.context.encryptionSettings, workspace.context.encryptionKeyName,
        v.valueType === 'expression' ? 'dw' : v.valueType === 'json' ? 'json' : 'raw'),
    })));

    // Expression-typed vars (fx) are evaluated through the engine against the
    // resolved message before the run, so `vars.x = payload.name` computes
    // instead of being passed as the literal string "payload.name".
    const varsJson = await resolveVarsJson(
      resolvedVars,
      resolvedPayload,
      workspace.payloadMimeType,
      attributesJson,
      namedInputsJson,
      workspace.payloadFilePath,
      workspace.classpath,
      multipartPartsJson ?? null,
      modulesJson ?? null,
    );

    // Sync the output view to the script's `output` directive — the json/xml/
    // raw toggle only affects syntax highlighting, so without this an XML run
    // shows XML text highlighted as (invalid) JSON until manually switched.
    const outDirective = resolvedScript.match(/^\s*output\s+([\w/+.-]+)/m)?.[1] ?? '';
    if (outDirective) {
      setOutputFormat(outDirective.includes('xml') ? 'xml' : outDirective.includes('json') ? 'json' : 'raw');
    }

    return { resolvedScript, resolvedPayload, attributesJson, varsJson, namedInputsJson, multipartPartsJson, modulesJson };
  }, [workspace.script, enginePayload, workspace.payloadMimeType, workspace.context, engineNamedInputs, workspace.payloadFilePath, workspace.multipartParts, workspace.classpath, runModulesJson, encryptionKey]);

  // The exact inputs behind the visible output, kept by reference: state is
  // immutable, so `!==` on each one says "changed since this run" for free,
  // even with a 25 MB payload. The runner keeps one result for the whole app,
  // so without this an old output looked like the answer for the current setup.
  const [lastRun, setLastRun] = useState<{ requestId: string; requestName: string; inputs: unknown[] } | null>(null);
  const runInputs = [
    workspace.script, workspace.payload, workspace.payloadMimeType, workspace.payloadFilePath,
    workspace.multipartParts, workspace.context, workspace.namedInputs, workspace.classpath, modules, targetRuntime,
  ];
  const outputStale: string | null =
    !lastRun || runner.isRunning || !(runner.output || runner.error) ? null
      : lastRun.requestId !== workspace.activeRequestId ? `From ${lastRun.requestName}`
      : autoRun ? null // a run is already on its way
      : runInputs.some((v, i) => v !== lastRun.inputs[i]) ? 'Inputs changed'
      : null;

  const handleRunScript = useCallback(async () => {
    const snapshot = { requestId: workspace.activeRequestId, requestName: workspace.request.name || 'another request', inputs: runInputs };
    const r = await resolveRunInputs();
    await runner.run(
      r.resolvedScript,
      r.resolvedPayload,
      workspace.payloadMimeType,
      r.attributesJson,
      r.varsJson,
      r.namedInputsJson,
      workspace.payloadFilePath,
      workspace.classpath,
      workspace.timeoutMs,
      r.multipartPartsJson,
      r.modulesJson,
      targetRuntime,
      valueTrace,
    );
    setLastRun(snapshot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolveRunInputs, workspace.payloadMimeType, workspace.payloadFilePath, workspace.classpath, workspace.timeoutMs, targetRuntime, valueTrace, runner, workspace.activeRequestId, workspace.request.name, ...runInputs]);

  /** What Run does depends on what you are looking at: the script in the Script
   *  pane, the suite in the Tests pane. ⌘↵ and the Tests panel's own button both
   *  come through here, so there is one Run, not two that disagree. */
  const handleRun = useCallback(() => {
    setUntrusted(false);
    try { localStorage.removeItem('dw.untrustedDraft'); } catch { /* ignore */ }
    if (viewMode === 'tests') {
      void tests.runSuite(workspace.request, targetRuntime);
    } else {
      void handleRunScript();
    }
  }, [viewMode, tests, workspace.request, targetRuntime, handleRunScript]);

  /** Same inputs as Run, but the engine attaches the debugger and parks on the
   *  first breakpoint instead of running straight through. */
  const handleDebug = useCallback(async () => {
    const r = await resolveRunInputs();
    await dbg.start({
      script: r.resolvedScript,
      payload: r.resolvedPayload,
      payloadMimeType: workspace.payloadMimeType,
      attributesJson: r.attributesJson,
      varsJson: r.varsJson,
      namedInputsJson: r.namedInputsJson,
      payloadFilePath: workspace.payloadFilePath,
      classpath: workspace.classpath,
      modulesJson: r.modulesJson,
      breakpoints,
    });
  }, [resolveRunInputs, workspace.payloadMimeType, workspace.payloadFilePath, workspace.classpath, breakpoints, dbg]);

  // Keep refs in sync for auto-run (avoids stale closures and infinite loops)
  handleRunRef.current = handleRun;
  canRunRef.current = runner.isWarmedUp && !runner.isRunning;

  // User-triggered engine restart with success/error toast. The engine-error
  // banner has its own retry button that uses this; Settings → Restart engine
  // does too.
  const [restartingEngine, setRestartingEngine] = useState(false);
  const handleRestartEngine = useCallback(async () => {
    toast({ title: 'Restarting engine', message: 'Reloading the DataWeave runtime…', variant: 'info' });
    setRestartingEngine(true);
    try {
      await runner.restartEngine();
      toast({ title: 'Engine restarted', message: 'Ready to run scripts.', variant: 'success' });
    } catch (e) {
      toast({ title: 'Engine restart failed', message: (e as Error).message || String(e), variant: 'error' });
    } finally {
      setRestartingEngine(false);
    }
  }, [runner.restartEngine]);

  // Wraps workspace.saveWorkspace with success/error toasts. Used by ⌘S,
  // the workspace menu, and the command palette. The Sidebar save button
  // keeps its own button-flash UI on top of this — it's noisy but matches
  // FlowDesigner's save toast pattern.
  // Returns whether it saved, so the unsaved-changes dialog only moves on after
  // a save that worked. A linked .dwl changed outside the app stops the save
  // and asks which version to keep (see the dialog at the bottom).
  const [diskConflict, setDiskConflict] = useState<string | null>(null);
  const handleSave = useCallback(async (overwriteChanged?: boolean) => {
    try {
      const path = await workspace.saveWorkspace(undefined, overwriteChanged);
      const filename = path.split(/[\\/]/).pop() || 'workspace';
      const dwl = [...new Set(workspace.lastWrittenFiles.current.map((p) => p.split(/[\\/]/).pop()))];
      toast({
        title: dwl.length ? `Saved ${dwl.join(', ')}` : 'Workspace saved',
        message: filename,
        variant: 'success',
      });
      return true;
    } catch (e) {
      const message = (e as Error).message || String(e);
      if (message.includes('changed on disk')) { setDiskConflict(message); return false; }
      toast({
        title: 'Could not save',
        message,
        variant: 'error',
      });
      return false;
    }
  }, [workspace.saveWorkspace]);

  const handleOpenScriptFile = useCallback(async () => {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const picked = await open({ multiple: true, filters: [{ name: 'DataWeave script', extensions: ['dwl'] }] });
      if (!picked) return;
      beginTransforming();
      for (const path of typeof picked === 'string' ? [picked] : picked) await workspace.openScriptFile(path);
      setTimeout(() => scriptEditorRef.current?.focus(), 50);
    } catch (e) {
      toast({ title: 'Could not open the file', message: (e as Error).message || String(e), variant: 'error' });
    }
  }, [workspace.openScriptFile, beginTransforming]);

  // A Mule XML holds many transforms, so opening one first asks which.
  const [mulePicker, setMulePicker] = useState<null | { path: string; scripts: InlineScript[] }>(null);
  const handleOpenMuleXml = useCallback(async (given?: string) => {
    try {
      let path = given;
      if (!path) {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const picked = await open({ filters: [{ name: 'Mule flow XML', extensions: ['xml'] }] });
        if (typeof picked !== 'string') return;
        path = picked;
      }
      const scripts = findInlineScripts(await invoke<string>('read_text_file', { path }));
      if (scripts.length === 0) {
        toast({ title: 'No inline transforms in this file', message: path.split(/[\\/]/).pop() || path, variant: 'error' });
        return;
      }
      setMulePicker({ path, scripts });
    } catch (e) {
      toast({ title: 'Could not open the file', message: (e as Error).message || String(e), variant: 'error' });
    }
  }, []);

  const handleSaveScriptAs = useCallback(async () => {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const path = await save({
        defaultPath: workspace.request.filePath || `${workspace.request.name.replace(/\.dwl$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '-') || 'script'}.dwl`,
        filters: [{ name: 'DataWeave script', extensions: ['dwl'] }],
      });
      if (!path) return;
      await workspace.saveScriptAs(path);
      toast({ title: `Saved ${path.split(/[\\/]/).pop()}`, message: 'Save now writes this script back to that file.', variant: 'success' });
    } catch (e) {
      toast({ title: 'Could not save the file', message: (e as Error).message || String(e), variant: 'error' });
    }
  }, [workspace.saveScriptAs, workspace.request.filePath, workspace.request.name]);

  const handleCurlImport = useCallback((result: CurlImportResult) => {
    workspace.setPayload(result.payload);
    workspace.setPayloadMimeType(result.payloadMimeType);
    workspace.setScript(result.generatedScript);
    if (result.multipartParts) {
      workspace.setMultipartParts(result.multipartParts);
    }
    // Read from ref to avoid stale closure — workspace.context captured at
    // callback creation can be behind if the user edited context mid-session.
    workspace.setContext({
      ...contextRef.current,
      method: result.method,
      headers: result.headers,
      queryParams: result.queryParams,
    });
  }, [workspace]);

  const handleOpenApiImport = useCallback((result: OpenApiImportResult) => {
    workspace.setPayload(result.payload);
    workspace.setPayloadMimeType(result.payloadMimeType);
    workspace.setScript(result.generatedScript);
  }, [workspace]);

  // Ctrl/Cmd + = - 0 zoom the whole window, like a browser or VS Code, and the
  // level is remembered. VS Code's webview gets VS Code's own zoom instead.
  useEffect(() => {
    if (!isTauri) return;
    const STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
    let level = Number(localStorage.getItem('dw.zoom')) || 1;
    const apply = async () => {
      const { getCurrentWebview } = await import('@tauri-apps/api/webview');
      await getCurrentWebview().setZoom(level);
      try { localStorage.setItem('dw.zoom', String(level)); } catch { /* ignore */ }
      // Monaco keeps character widths measured at the old zoom (cursor drift).
      setTimeout(() => import('monaco-editor/esm/vs/editor/editor.api').then((m) => m.editor.remeasureFonts()), 100);
    };
    if (level !== 1) apply();
    const handler = (e: KeyboardEvent) => {
      // F11 full screen, as in a browser. A Mac gets Ctrl+Cmd+F and the green
      // button from its native title bar.
      if (e.key === 'F11' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
          const w = getCurrentWindow();
          await w.setFullscreen(!(await w.isFullscreen()));
        });
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const i = STEPS.indexOf(level) >= 0 ? STEPS.indexOf(level) : STEPS.indexOf(1);
      if (e.key === '=' || e.key === '+') level = STEPS[Math.min(STEPS.length - 1, i + 1)];
      else if (e.key === '-' || e.key === '_') level = STEPS[Math.max(0, i - 1)];
      else if (e.key === '0' && !e.shiftKey) level = 1;
      else return;
      e.preventDefault();
      e.stopPropagation();
      apply();
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, []);

  // Local Server panel → "Start when the app opens": start it with the panel's
  // saved port and mode. Skipped if DWSTUDIO_MCP_AUTOSTART already started it.
  useEffect(() => {
    if (!isTauri) return;
    try { if (localStorage.getItem('dw.mcp.autostart') !== 'true') return; } catch { return; }
    (async () => {
      const st = await invoke<{ running: boolean }>('mcp_status');
      if (st.running) return;
      const port = Number(localStorage.getItem('dw.mcp.port') || 4675);
      await invoke('mcp_start', { port, advanced: localStorage.getItem('dw.mcp.advanced') === 'true' });
    })().catch(() => { /* port taken or similar: the panel shows it stopped, and Start says why */ });
  }, []);

  // The MCP upgrade_check tool (mcp_server.rs) asks this window to run the
  // check, since the check's Maven resolver and XML scanner live here.
  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    import('@tauri-apps/api/event').then(({ listen }) =>
      listen<{ id: number; folder: string; from: string; to: string; includeTests: boolean }>('mcp-upgrade-check', async ({ payload: p }) => {
        let reply = { ok: false, text: '' };
        try {
          const [{ appUpgradeIO }, { mcpUpgradeCheck }] = await Promise.all([import('./components/UpgradeCheck'), import('./upgradeCheck')]);
          reply = await mcpUpgradeCheck(p.folder, p.from, p.to, p.includeTests, appUpgradeIO);
        } catch (e) {
          reply.text = e instanceof Error ? e.message : String(e);
        }
        invoke('mcp_upgrade_reply', { id: p.id, ok: reply.ok, text: reply.text }).catch(() => {});
      }),
    ).then((u) => { if (cancelled) u(); else unlisten = u; });
    return () => { cancelled = true; unlisten?.(); };
  }, []);

  // Global Ctrl+S to save, Ctrl+K to open palette
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Capture phase, because Monaco binds some of these itself and stops the
      // event: with the cursor in the script, ⌘K and ⌘L never arrived here.
      // ⌘/ and ⌘D stay the editor's (comment a line, select next match) while
      // it has focus, which is what anyone typing code expects them to do.
      const inEditor = !!(e.target as HTMLElement | null)?.closest?.('.monaco-editor');
      // A full-screen tool with its own Save / Open (Encrypt / Decrypt) handles these.
      if ((e.ctrlKey || e.metaKey) && /^[soSO]$/.test(e.key) && document.querySelector('[data-own-shortcuts]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        if (!savePendingRef.current) {
          savePendingRef.current = true;
          handleSave().finally(() => { savePendingRef.current = false; });
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        e.stopPropagation();
        setPaletteOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '/' && !inEditor) {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.code === 'Digit1' || e.key === '!')) {
        // ⌘⇧1 — Workbench layout (e.code is keyboard-layout-independent)
        e.preventDefault();
        setLayout('workbench');
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.code === 'Digit2' || e.key === '@')) {
        // ⌘⇧2 — Focus layout
        e.preventDefault();
        setLayout('focus');
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'R' || e.key === 'r')) {
        e.preventDefault();
        setAutoRun((a) => !a);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'T' || e.key === 't')) {
        e.preventDefault();
        toggle();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '.' && runner.isRunning) {
        // Cancel a running script. Only claimed while something IS running —
        // ⌘. is also Monaco's Quick Fix, and swallowing it unconditionally left
        // the editor's code actions reachable only from the lightbulb.
        e.preventDefault();
        runner.cancel();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'o' || e.key === 'O')) {
        e.preventDefault();
        setOpenWsOpen((v) => !v); // toggle — ⌘O closes the manager too
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'd' || e.key === 'D') && !inEditor) {
        e.preventDefault();
        // While the manager is open, ⌘D belongs to it (duplicate selected file).
        if (!openWsOpen) workspace.duplicateWorkspace();
      } else if (e.altKey && e.shiftKey && (e.key === 'F' || e.key === 'f' || e.code === 'KeyF')) {
        e.preventDefault();
        scriptEditorRef.current?.format();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'n' || e.key === 'N')) {
        // ⌘N — New workspace (guarded: confirms if there are unsaved changes)
        e.preventDefault();
        guardedNew();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'b' || e.key === 'B')) {
        // ⌘B — Toggle sidebar
        e.preventDefault();
        setSidebarCollapsed((c) => !c);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'l' || e.key === 'L')) {
        // ⌘L — Snippets (opens sidebar's Snippets tab)
        e.preventDefault();
        e.stopPropagation();
        handleOpenSnippets();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'I' || e.key === 'i')) {
        // ⌘⇧I — Import cURL (focuses sidebar's Import tab)
        e.preventDefault();
        handleOpenImport();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'E' || e.key === 'e')) {
        // ⌘⇧E — Secure properties tool
        e.preventDefault();
        setSecureToolOpen(true);
      }
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [handleSave, workspace.duplicateWorkspace, toggle, runner.isRunning, runner.cancel, guardedNew, handleOpenImport, handleOpenSnippets, openWsOpen]);

  // Saved workspaces for the palette, re-read each time it opens.
  useEffect(() => {
    if (paletteOpen) workspace.listWorkspaces().then(setPaletteFiles).catch(() => { /* palette still has its commands */ });
  }, [paletteOpen, workspace.listWorkspaces]);

  // Poll MCP server status so the rail button shows a live running dot even
  // when the panel is closed. Cheap; the command no-ops on the extension host.
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try { const s = await invoke<{ running: boolean }>('mcp_status'); if (alive) setMcpRunning(s.running); }
      catch { /* command unavailable */ }
    };
    poll();
    const iv = setInterval(poll, 4000);
    return () => { alive = false; clearInterval(iv); };
  }, []);

  // Auto-run with 1.5s debounce — only fires when inputs change.
  //
  // Scripts only. A suite is not a live preview: it compiles and runs every
  // assertion, and firing that a second after each keystroke would turn writing
  // a test into a stutter. Run it when you mean to (⌘↵).
  useEffect(() => {
    if (!autoRun || untrusted || viewMode === 'tests') return;
    if (autoRunTimerRef.current) clearTimeout(autoRunTimerRef.current);
    autoRunTimerRef.current = setTimeout(() => {
      if (canRunRef.current) {
        handleRunRef.current();
      }
    }, 1500);
    return () => {
      if (autoRunTimerRef.current) clearTimeout(autoRunTimerRef.current);
    };
  }, [autoRun, untrusted, viewMode, workspace.script, workspace.payload, workspace.payloadMimeType, workspace.payloadFilePath, workspace.multipartParts, workspace.context, workspace.namedInputs, workspace.classpath, modules, targetRuntime]);

  const inTests = viewMode === 'tests';
  // A test entry keeps its suite in `script`, like every entry keeps its source
  // there. Reading the old `testScript` field here left Run permanently
  // disabled on a suite, which looked like the button doing nothing.
  const hasSuite = !!(workspace.request.script ?? '').trim();
  const busyNow = inTests ? tests.running : runner.isRunning;
  const canRun = runner.isWarmedUp && !busyNow && (!inTests || hasSuite);
  const isQueryMode = workspace.nodeLabel === 'Salesforce Query' || workspace.nodeLabel === 'DB Query';
  const queryLanguage = workspace.nodeLabel === 'Salesforce Query' ? 'SOQL' : 'SQL';

  // Compute substituted query when in query mode and output is available
  const isDbMode = workspace.nodeLabel === 'DB Query';
  const resolvedQueryTemplate = substituteProperties(
    workspace.queryTemplate,
    workspace.context.configYaml,
    workspace.context.secureConfigYaml
  );
  const queryResult = isQueryMode && runner.output && resolvedQueryTemplate
    ? substituteQueryParams(resolvedQueryTemplate, runner.output, isDbMode)
    : null;


  const paletteCommands: Command[] = [
    { id: 'run', label: viewMode === 'tests' ? 'Run test suite' : 'Run script', shortcut: kbd('⌘↵'), group: 'Run', run: () => { if (canRun) handleRun(); } },
    { id: 'trace', label: valueTrace ? 'Turn off value trace' : 'Trace every expression on the next run', group: 'Run', run: () => setValueTrace(!valueTrace) },
    { id: 'auto', label: autoRun ? 'Disable auto-run' : 'Enable auto-run', shortcut: kbd('⌘⇧R'), group: 'Run', run: () => setAutoRun(!autoRun) },
    { id: 'save', label: 'Save workspace', shortcut: kbd('⌘S'), group: 'Workspace', run: () => { beginTransforming(); handleSave(); } },
    { id: 'new', label: 'New workspace', shortcut: kbd('⌘N'), group: 'Workspace', run: guardedNew },
    { id: 'open', label: 'Open workspace…', shortcut: kbd('⌘O'), group: 'Workspace', run: () => setOpenWsOpen(true) },
    { id: 'duplicate', label: 'Duplicate workspace', shortcut: kbd('⌘D'), group: 'Workspace', run: () => { beginTransforming(); workspace.duplicateWorkspace(); } },
    // Creating a share link used to live only in the breadcrumb menu, which is
    // where nobody found it. Sharing is a Share group of its own so ⌘K > "share"
    // surfaces all three actions together.
    { id: 'share-request', label: viewMode === 'tests' ? 'Copy share link: this test suite' : 'Copy share link: this script', hint: viewMode === 'tests' ? 'The suite, in one URL' : 'Script, payload, vars & headers in one URL', group: 'Share', run: handleCopyShareLink },
    { id: 'share-workspace', label: 'Copy share link: whole workspace', hint: 'Every script and suite in this workspace', group: 'Share', run: handleCopyWorkspaceShareLink },
    { id: 'share-code', label: 'Copy share code (no link)', hint: 'For networks that block the site', group: 'Share', run: handleCopyShareCode },
    { id: 'share-open', label: 'Open from share link…', hint: 'Reads the link from the clipboard', group: 'Share', run: handleOpenShareLink },
    { id: 'open-dwl', label: 'Open .dwl file…', hint: 'Edit a script file in place', group: 'Workspace', run: handleOpenScriptFile },
    { id: 'open-mule-xml', label: 'Open transform from Mule XML…', hint: 'Edit an inline transform in place', group: 'Workspace', run: () => handleOpenMuleXml() },
    { id: 'save-dwl', label: 'Save script as .dwl…', hint: workspace.request.filePath ? workspace.request.filePath : 'Link this script to a file', group: 'Workspace', run: handleSaveScriptAs },
    { id: 'import-playground', label: 'Import from Playground zip…', group: 'Workspace', run: handleImportPlayground },
    { id: 'export-playground', label: 'Export as Playground zip…', group: 'Workspace', run: handleExportPlayground },
    { id: 'format', label: 'Format script', shortcut: '⌥⇧F', group: 'Editor', run: () => scriptEditorRef.current?.format() },
    { id: 'sidebar', label: sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar', shortcut: kbd('⌘B'), group: 'View', run: () => setSidebarCollapsed(!sidebarCollapsed) },
    { id: 'layout-workbench', label: 'Switch UI → Workbench', hint: layout === 'workbench' ? 'current' : 'Sidebar · tabs · tests', shortcut: kbd('⌘⇧1'), group: 'View', run: () => setLayout('workbench') },
    { id: 'layout-focus', label: 'Switch UI → Playground', hint: layout === 'focus' ? 'current' : 'Input · script · output', shortcut: kbd('⌘⇧2'), group: 'View', run: () => setLayout('focus') },
    { id: 'theme', label: isDark ? 'Switch to Paper (light)' : 'Switch to Dusk (dark)', shortcut: kbd('⌘⇧T'), group: 'View', run: () => toggle() },
    { id: 'out-auto', label: 'Output format: Auto', hint: declaredFormat ? 'remove the output line' : 'current', group: 'Output', run: () => handlePickFormat(null) },
    ...OUTPUT_FORMATS.map((f) => ({ id: `out-${f.label.toLowerCase()}`, label: `Output format: ${f.label}`, hint: declaredFormat === f.mime ? 'current' : f.mime, group: 'Output', run: () => handlePickFormat(f.mime) })),
    ...NODE_LABELS.map((l) => ({
      id: `node-${l}`,
      label: `Node: ${l}`,
      hint: workspace.nodeLabel === l ? 'current' : '',
      group: 'Node label',
      run: () => workspace.setNodeLabel(l),
    })),
    // Grouped rather than one long "Tools" list: at eighteen entries the single
    // list was longer than the palette's visible area, so the last third only
    // existed if you already knew to search for it. Headings render in the order
    // they first appear here.
    { id: 'reference', label: 'Open DataWeave function reference', group: 'Writing', run: () => setReferenceOpen(true) },
    { id: 'recipes', label: 'Open DataWeave cookbook', group: 'Writing', run: () => setRecipesOpen(true) },
    { id: 'snippets', label: 'Open snippets library', shortcut: kbd('⌘L'), group: 'Writing', run: handleOpenSnippets },
    { id: 'modules', label: 'Open Module library', group: 'Writing', run: () => setModulesOpen(true) },
    { id: 'upgrade-check', label: 'Upgrade check: what breaks on a new Mule version', group: 'Tools', run: () => setUpgradeCheckOpen(true) },
    { id: 'import-curl', label: 'Import cURL', shortcut: kbd('⌘⇧I'), group: 'Bring data in', run: handleOpenImport },
    { id: 'all-tools', label: 'All tools', hint: 'Every tool, with what it’s for', group: 'Tools', run: () => setToolsMenuOpen(true) },
    { id: 'open-share-link', label: 'Open a share link', hint: 'Load a setup someone shared with you', group: 'Bring data in', run: () => { beginTransforming(); setImportMode('link'); setCurlImportOpen(true); } },
    { id: 'mule-log', label: 'Mule log → cURL', hint: 'Replay a request that only exists in a log', group: 'Bring data in', run: () => setMuleLogOpen(true) },
    { id: 'openapi', label: 'Open OpenAPI / Swagger reader', group: 'Bring data in', run: () => { introFeature('openapi'); setOpenApiOpen(true); } },
    { id: 'secure', label: 'Open Secure Properties tool', shortcut: kbd('⌘⇧E'), group: 'Secrets', run: () => setSecureToolOpen(true) },
    { id: 'config-crypto', label: 'Encrypt or decrypt a config file', group: 'Secrets', run: () => setConfigCryptoOpen(true) },
    { id: 'flow', label: 'Open Message Flow designer', group: 'Tools', run: () => setFlowDesignerOpen(true) },
    { id: 'practice', label: 'Open Practice', hint: 'Graded DataWeave problems, offline', group: 'Tools', run: () => setPracticeOpen(true) },
    { id: 'academy', label: 'Open DataWeave Academy', hint: 'Learn DataWeave from zero', group: 'Tools', run: () => setAcademyOpen(true) },
    { id: 'compare', label: 'Open Compare tool', group: 'Tools', run: () => setCompareToolOpen(true) },
    { id: 'java', label: 'Open Java tester', group: 'Tools', run: () => setJavaTesterOpen(true) },
    { id: 'crypto', label: 'Encrypt / Decrypt a payload', hint: 'AES, DES, hashes, HMAC', group: 'Tools', run: () => setCryptoOpen(true) },
    { id: 'mcp', label: 'Open Local Server', hint: 'MCP for AI agents · HTTP for scripts', group: 'Tools', run: () => setMcpOpen(true) },
    { id: 'classpath', label: 'Classpath and timeout…', hint: 'Folders and JARs for Java and readUrl', group: 'Tools', run: () => { setSettingsSection('runtime'); setSettingsOpen(true); } },
    // The search box says it finds workspaces, so it does. Also the only way to
    // switch script in the Playground layout, which has no sidebar.
    ...workspace.requests.filter((r) => r.id !== workspace.activeRequestId).map((r) => ({
      id: `goto-${r.id}`,
      label: `Go to ${r.kind === 'test' ? 'test suite' : 'script'}: ${r.name}`,
      group: 'In this workspace',
      run: () => { beginTransforming(); workspace.selectRequest(r.id); },
    })),
    ...paletteFiles.filter((f) => f.filename !== workspace.currentFile).map((f) => ({
      id: `ws-${f.filename}`,
      label: `Open workspace: ${f.projectName || f.filename.replace(/\.dwstudio$/, '')}`,
      group: 'Saved workspaces',
      run: () => { void guardedLoad(f.filename); },
    })),
    { id: 'shortcuts', label: 'Keyboard shortcuts', shortcut: kbd('⌘/'), group: 'App', run: () => setShortcutsOpen(true) },
    { id: 'settings', label: 'Open Settings', shortcut: kbd('⌘,'), group: 'App', run: () => setSettingsOpen(true) },
    { id: 'about', label: 'About DataWeave Studio', group: 'App', run: () => setAboutOpen(true) },
    { id: 'whats-new', label: 'What’s new', hint: 'Release notes for this version and earlier ones', group: 'App', run: () => setShowWhatsNew(true) },
    { id: 'feedback', label: 'Send feedback / report a bug', group: 'App', run: () => setFeedbackOpen(true) },
    { id: 'tour', label: 'Show guided tour', group: 'App', run: () => {
      beginTransforming();
      setLayout('workbench');
      setSidebarCollapsed(false);
      setTimeout(() => setShowTour(true), 50);
    } },
  ];

  return (
    <div className="h-screen w-screen bg-bg text-content flex flex-col font-sans select-none">
      {/* Top bar — brand, breadcrumb, ⌘K search, run cluster */}
      {/* No decoration in here on purpose: the header is wall-to-wall controls,
          and lamps behind the breadcrumb and the search field were sitting on
          the text. The status bar and the empty gutters have the room. */}
      <header data-tour="header" data-tauri-drag-region className="h-11 flex items-center gap-3 px-3 bg-surface border-b border-line shrink-0">
        {/* Brand mark — also the About entry; subtle dot when an update is available */}
        <div className="flex items-center justify-center w-11 shrink-0">
          <button
            onClick={() => setAboutOpen(true)}
            title={updateAvailable ? 'Update available. Open About to install it' : 'About DataWeave Studio'}
            className="relative w-[22px] h-[22px] flex items-center justify-center cursor-pointer"
          >
            <img src={logoUrl} alt="DataWeave Studio" width="22" height="22" />
            {updateAvailable && (
              <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-accent ring-2 ring-surface" />
            )}
          </button>
        </div>

        {/* Workspace menu — project name doubles as a dropdown trigger */}
        <WorkspaceMenu
          projectName={workspace.projectName}
          activeRequestName={workspace.request.name}
          isDirty={workspace.isDirty}
          onSave={() => { beginTransforming(); handleSave(); }}
          onNew={guardedNew}
          onOpen={() => setOpenWsOpen(true)}
          onDuplicate={() => { beginTransforming(); workspace.duplicateWorkspace(); }}
          onOpenScriptFile={handleOpenScriptFile}
          onOpenMuleXml={() => handleOpenMuleXml()}
          onSaveScriptAs={handleSaveScriptAs}
          scriptFilePath={workspace.request.filePath}
          onImportPlayground={handleImportPlayground}
          onExportPlayground={handleExportPlayground}
          onCopyShareLink={handleCopyShareLink}
          onCopyWorkspaceShareLink={handleCopyWorkspaceShareLink}
          onCopyShareCode={handleCopyShareCode}
          onOpenShareLink={handleOpenShareLink}
        />

        {/* Node label chip — picks the workspace's role (Transform / Salesforce Query / DB Query / …) */}
        <NodeLabelChip nodeLabel={workspace.nodeLabel} onChange={workspace.setNodeLabel} />

        <div className="flex-1" />

        {/* ⌘K command palette trigger */}
        <button
          data-tour="palette"
          onClick={() => setPaletteOpen(true)}
          className="hidden md:flex items-center gap-2 h-7 px-2.5 bg-surface-2 border border-line rounded-md w-[280px] text-content-faint text-[12.5px] cursor-pointer hover:border-line-secondary hover:text-content-secondary transition-colors"
          title="Command palette (Ctrl+K)"
        >
          <Icons.Search size={13} />
          <span className="flex-1 truncate text-left">Search commands, workspaces…</span>
          <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-surface-3 text-content-muted">{kbd('⌘K')}</span>
        </button>

        <div className="flex-1" />

        {/* Right cluster — design spec: theme + Run only beside palette */}
        <div className="flex items-center gap-1">
          {/* Sharing had no visible affordance at all — it lived only in the
              workspace menu, which is where it went unfound. One click copies
              the current request; ⌘K → "share" has the whole-workspace variant. */}
          <span data-tour="share" className="inline-flex">
          <IconBtn
            title={workspace.request.kind === 'test'
              ? kbd('Copy a share link for this test suite (⌘K → “share” for more)')
              : kbd('Copy a share link for this script (⌘K → “share” for more)')}
            onClick={handleCopyShareLink}
          >
            <Icons.Share size={15} />
          </IconBtn>
          </span>
          {/* The rating prompt asks once; after that, this is how feedback
              gets sent. Buried in Tools it would go unfound, like sharing did. */}
          <IconBtn title="Send feedback: rate it or report a bug" onClick={() => setFeedbackOpen(true)}>
            <Icons.Smile size={15} />
          </IconBtn>

          <div className="w-px h-4 bg-line mx-1" />

          {/* Layout switch — Workbench (full IDE) vs Playground (clean 3-pane).
              Hidden on compact viewports, where the layout is forced anyway. */}
          {!isCompact && (
            <div
              className="inline-flex gap-0.5 p-0.5 rounded-md border"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
              title={kbd("Switch layout (⌘⇧1 / ⌘⇧2)")}
            >
              {([['workbench', 'Workbench'], ['focus', 'Playground']] as const).map(([id, name]) => {
                const active = layout === id;
                return (
                  <button
                    key={id}
                    onClick={() => setLayout(id)}
                    className="inline-flex items-center h-5 px-2 rounded text-[11px] cursor-pointer transition-colors"
                    style={{
                      background: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--content)' : 'var(--content-faint)',
                      fontWeight: active ? 600 : 500,
                    }}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          )}

          {/* Tools menu — same actions as the sidebar / ⌘K, surfaced here so the
              Playground (which has no sidebar) can still reach every tool. */}
          <div className="relative">
            <button
              onClick={() => setToolsMenuOpen(true)}
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-[12px] font-medium text-content-faint hover:text-content-secondary hover:bg-surface-2 cursor-pointer transition-colors"
              title="Tools"
            >
              Tools
            </button>
          </div>

          <IconBtn title={kbd("Settings (⌘,)")} onClick={() => { setSettingsSection(undefined); setSettingsOpen(true); }}>
            <Icons.Settings size={15} />
          </IconBtn>

          <div className="w-px h-4 bg-line mx-1" />

          {!runner.isWarmedUp && (
            <div className="flex items-center gap-1.5 text-[11px] text-accent mr-1">
              <div className="w-3 h-3 rounded-full border-2 border-t-transparent border-accent animate-spin" />
              <span>Warming up…</span>
            </div>
          )}

          {/* Debug is a toggle, not a start button with a stop hidden inside the
              panel. Press it to attach, press it again to detach.

              Hidden in the Tests pane: the debugger runs the request's script,
              which is not what you are looking at there, so pressing it did
              something invisible and then stopped. A control that cannot do the
              thing it names should not be on screen. */}
          {!inTests && (
          <button
            data-tour="debug"
            onClick={() => { if (dbg.active) void dbg.stop(); else void handleDebug(); }}
            disabled={!dbg.active && (!runner.isWarmedUp || runner.isRunning)}
            className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[11.5px] font-medium border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              dbg.active
                ? 'bg-accent-dim border-accent-border text-accent'
                : 'bg-transparent border-line text-content-faint hover:border-line-secondary hover:text-content-secondary'
            }`}
            style={!dbg.active && breakpoints.length
              ? { borderColor: 'var(--accent-border)', color: 'var(--accent)' }
              : undefined}
            title={dbg.active
              ? 'Stop debugging'
              : breakpoints.length
                ? `Debug: stops at ${breakpoints.length} breakpoint${breakpoints.length > 1 ? 's' : ''}. Click the gutter to add more.`
                : 'Debug: click the gutter beside a line number to set a breakpoint first'}
          >
            <Icons.Activity size={12} /> Debug
          </button>
          )}

          {/* Run, with its two modifiers behind the caret. They were full-width
              buttons of their own, which is a lot of permanent furniture for
              settings you change once; the dot says when one is on. */}
          <div className="relative inline-flex" data-tour="run-controls">
            <button
              onClick={handleRun}
              disabled={!canRun}
              className="inline-flex items-center gap-1.5 h-7 pl-2.5 pr-3 rounded-l-md text-[12.5px] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
              style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}
              onMouseEnter={(e) => { if (!e.currentTarget.disabled) e.currentTarget.style.background = 'var(--accent-hover)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--accent)'; }}
              title={inTests
                ? (hasSuite ? 'Run this test suite (Ctrl+Enter)' : 'Write a suite first')
                : 'Run (Ctrl+Enter)'}
            >
              <Icons.Play size={11} />
              {busyNow ? 'Running…' : inTests ? 'Run tests' : 'Run'}
              <span
                className="font-mono text-[10px] px-1 py-0.5 rounded ml-0.5"
                style={{
                  background: 'color-mix(in oklch, var(--accent-ink) 20%, transparent)',
                  color: 'color-mix(in oklch, var(--accent-ink) 80%, transparent)',
                }}
              >
                {kbd('⌘↵')}
              </span>
            </button>
            <button
              onClick={() => setRunMenuOpen((o) => !o)}
              className="relative inline-flex items-center justify-center w-6 h-7 rounded-r-md cursor-pointer transition-colors"
              style={{
                background: 'var(--accent)',
                color: 'var(--accent-ink)',
                borderLeft: '1px solid color-mix(in oklch, var(--accent-ink) 22%, transparent)',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--accent-hover)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--accent)'; }}
              title="Run options"
            >
              <Icons.ChevronDown size={11} />
              {(autoRun || valueTrace) && (
                <span
                  className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full"
                  style={{ background: 'var(--accent-ink)' }}
                />
              )}
            </button>
            {runMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setRunMenuOpen(false)} />
                <div className="absolute right-0 top-full mt-2 z-50 w-[268px] py-1 rounded-lg border border-line bg-surface shadow-2xl">
                  {([
                    ['Auto-run after edits', 'Re-runs 1.5s after you stop typing.', autoRun,
                      () => { if (!autoRun) introFeature('autorun'); setAutoRun(!autoRun); }],
                    ['Trace every expression', 'Shows what each expression evaluated to. No log() calls needed.', valueTrace,
                      () => setValueTrace(!valueTrace)],
                  ] as const).map(([label, desc, on, toggleIt]) => (
                    <button
                      key={label}
                      onClick={toggleIt}
                      className="w-full text-left px-3 py-1.5 flex items-start gap-2 hover:bg-surface-2 cursor-pointer transition-colors"
                    >
                      <span
                        className="mt-[3px] w-3 h-3 shrink-0 rounded-[3px] border grid place-items-center"
                        style={{
                          borderColor: on ? 'var(--accent)' : 'var(--line-secondary)',
                          background: on ? 'var(--accent)' : 'transparent',
                        }}
                      >
                        {on && <Icons.Dot size={7} />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[12.5px] text-content-secondary">{label}</span>
                        <span className="block text-[10.5px] text-content-ghost leading-snug">{desc}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
        <WindowControls />
      </header>

      {untrusted && (() => {
        const all = workspace.requests.map((r) => r.script).join('\n');
        const uses = [
          /java!/.test(all) && 'Java',
          /\breadUrl\b/.test(all) && 'readUrl (files and network)',
          /dw::io/.test(all) && 'dw::io (files)',
          /\b(eval|run)\s*\(/.test(all) && /dw::Runtime/.test(all) && 'eval / run (runs other code)',
        ].filter(Boolean) as string[];
        return (
          <div
            className="px-4 py-2 flex items-center gap-3 shrink-0 border-b"
            style={{
              background: `color-mix(in oklch, var(--${uses.length ? 'warn' : 'accent'}) 10%, transparent)`,
              borderColor: `color-mix(in oklch, var(--${uses.length ? 'warn' : 'accent'}) 28%, transparent)`,
            }}
          >
            <span style={{ color: uses.length ? 'var(--warn)' : 'var(--accent)' }} className="shrink-0 inline-flex">
              <Icons.Dot size={10} />
            </span>
            <div className="flex-1 min-w-0 text-[12px]">
              <span className="font-medium text-content">Imported from outside, so it won&rsquo;t run until you press Run.</span>
              <span className="text-content-muted ml-2">
                {uses.length
                  ? `It uses ${uses.join(', ')}. Read the script first: these can reach your files or the network.`
                  : 'Give the script a look first.'}
              </span>
            </div>
            <button
              onClick={() => handleRun()}
              className="shrink-0 h-6 px-2 rounded text-[11px] font-medium text-content-secondary hover:text-content border border-line hover:bg-surface-2 cursor-pointer"
            >
              Run it
            </button>
          </div>
        );
      })()}

      {/* Runtime error banner — only once the engine has worked at least once.
          A cold-start failure gets EngineDownScreen instead, because there is no
          usable app behind this banner to go back to. */}
      {runner.engineError && runner.isWarmedUp && (
        <div
          className="px-4 py-2 flex items-center gap-3 shrink-0 border-b"
          style={{
            background: 'color-mix(in oklch, var(--err) 12%, transparent)',
            borderColor: 'color-mix(in oklch, var(--err) 30%, transparent)',
          }}
        >
          <span style={{ color: 'var(--err)' }} className="shrink-0 inline-flex">
            <Icons.Dot size={10} />
          </span>
          <div className="flex-1 min-w-0">
            <span className="text-[12px] font-medium" style={{ color: 'var(--err)' }}>DataWeave runtime unavailable</span>
            <span className="text-[12px] text-content-muted ml-2">{runner.engineError}</span>
          </div>
          <button
            onClick={() => { handleRestartEngine(); }}
            className="shrink-0 h-6 px-2 rounded text-[11px] font-medium text-content-secondary hover:text-content border border-line hover:bg-surface-2 cursor-pointer"
            title="Restart the DataWeave runtime"
          >
            Restart Engine
          </button>
          <button
            onClick={async () => {
              try {
                const dir = await invoke<string>('get_log_dir');
                await openPath(dir);
              } catch { /* ignore */ }
            }}
            className="shrink-0 h-6 px-2 rounded text-[11px] font-medium text-content-secondary hover:text-content border border-line hover:bg-surface-2 cursor-pointer"
            title="Open the app log directory"
          >
            View logs
          </button>
        </div>
      )}

      {/* Update available banner */}
      {updateAvailable && !updateBannerDismissed && (
        <div className="shrink-0 flex items-center gap-3 px-4 py-1.5 bg-accent-dim border-b border-accent-border text-[12px]">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="var(--accent)" className="shrink-0">
            <path d="M8 16A8 8 0 108 0a8 8 0 000 16zm.93-9.412l-1 4.705c-.07.34.029.533.304.533.194 0 .487-.07.686-.246l-.088.416c-.287.346-.92.598-1.465.598-.703 0-1.002-.422-.808-1.319l.738-3.468c.064-.293.006-.399-.287-.399l-.009-.004.013-.045h2.09l-.174.82zM8 5.5a1 1 0 110-2 1 1 0 010 2z"/>
          </svg>
          <span className="text-accent font-medium">{downloadPct === null ? 'A new version of DataWeave Studio is available.' : `Downloading update… ${downloadPct}%`}</span>
          {downloadPct === null ? (
            <button
              onClick={() => { void installUpdate(); }}
              className="px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-accent text-accent-ink hover:opacity-90 transition-opacity cursor-pointer"
            >
              Update now
            </button>
          ) : (
            <div className="w-40 h-1.5 rounded-full overflow-hidden" style={{ background: 'color-mix(in oklch, var(--accent) 25%, transparent)' }}>
              <div className="h-full transition-all duration-200" style={{ width: `${downloadPct}%`, background: 'var(--accent)' }} />
            </div>
          )}
          <span className="flex-1" />
          <button
            onClick={() => setUpdateBannerDismissed(true)}
            className="text-accent/60 hover:text-accent transition-colors cursor-pointer p-0.5"
            title="Dismiss"
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
              <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/>
            </svg>
          </button>
        </div>
      )}

      {/* Body: Sidebar + Main
          (The old RequestTabs strip was removed — the Sidebar's Workspaces
           tab now shows the active workspace and its requests as a tree.) */}
      <div className="flex-1 flex overflow-hidden">
        {/* Sidebar — hidden in Focus layout / compact viewport / empty state */}
        {effectiveLayout === 'workbench' && hasStarted && <Sidebar
          ref={sidebarRef}
          projectName={workspace.projectName}
          onProjectNameChange={workspace.setProjectName}
          currentFile={workspace.currentFile}
          isDirty={workspace.isDirty}
          onNew={guardedNew}
          onSave={workspace.saveWorkspace}
          onLoad={guardedLoad}
          onDelete={workspace.deleteWorkspace}
          listWorkspaces={workspace.listWorkspaces}
          requests={workspace.requests}
          activeRequestId={workspace.activeRequestId}
          onSelectRequest={workspace.selectRequest}
          onAddRequest={(kind) => workspace.addRequest(undefined, kind)}
          onRenameRequest={workspace.renameRequest}
          onRemoveRequest={workspace.removeRequest}
          onDuplicateRequest={workspace.duplicateRequest}
          onOpenMuleXml={handleOpenMuleXml}
          onOpenScriptFile={(path) => {
            workspace.openScriptFile(path).catch((e) => toast({ title: 'Could not open the file', message: (e as Error).message || String(e), variant: 'error' }));
          }}
          onOpenCurlImport={handleOpenImport}
          onInsertSnippet={(body) => scriptEditorRef.current?.insertSnippet(body)}
          railTools={railTools}
          onRailChange={changeRail}
          onOpenAllTools={() => setToolsMenuOpen(true)}
          mcpRunning={mcpRunning}
          onOpenSettings={() => { setSettingsSection(undefined); setSettingsOpen(true); }}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
        />}

        {/* Main — empty state, then compact pane tabs, then three resizable columns */}
        {!hasStarted ? (
          <EmptyState
            season={season}
            onBlankTransform={handleNewScript}
            onOpenWorkspace={() => setOpenWsOpen(true)}
            railTools={railTools}
            onOpenAllTools={() => setToolsMenuOpen(true)}
            onStartTour={() => {
              // Tour highlights elements (editor, payload, context, output)
              // that only mount inside the workspace. Open it before starting.
              beginTransforming();
              setLayout('workbench');
              setSidebarCollapsed(false);
              // Wait for the workspace to render before the tour measures rects
              setTimeout(() => setShowTour(true), 50);
            }}
            onOpenAcademy={() => setAcademyOpen(true)}
            lastWorkspace={lastWorkspace}
            hasDraftSession={hasDraftSession && !lastWorkspace}
            onResumeLast={async () => {
              // Prefer the draft if it exists — it's strictly newer than any
              // saved file (auto-draft writes on every edit; explicit saves
              // clear the draft so the file becomes source of truth, and any
              // subsequent edits create a new draft on top). This matches
              // user expectation: "Resume" restores the state they had at
              // close, regardless of when they last hit Save.
              const d = readDraft();
              if (d) {
                // v2 draft: restore the whole collection in one shot. The
                // hook seeds per-(request, label) script cache from the
                // restored requests so role-switching keeps working.
                workspace.restoreSnapshot({
                  projectName: d.projectName,
                  requests: d.requests,
                  activeRequestId: d.activeRequestId,
                  flow: d.flow,
                  currentFile: d.currentFile,
                });
                beginTransforming();
                try { if (localStorage.getItem('dw.untrustedDraft') === '1') setUntrusted(true); } catch { /* ignore */ }
                return;
              }
              // No draft — fall back to the saved file if there is one.
              if (lastWorkspace) {
                try {
                  await workspace.loadWorkspace(lastWorkspace);
                  beginTransforming();
                  return;
                } catch (e) {
                  console.warn('Resume: lastWorkspace load failed.', e);
                  writeLastWorkspace(null);
                }
              }
              toast('No previous session found to restore.', 'error');
            }}
          />
        ) : viewMode === 'tests' ? (
          // Tests wins over the compact layout — otherwise the Tests toggle
          // silently does nothing at narrow widths.
          <main className="flex-1 overflow-hidden bg-bg flex">
            <TestsView
              request={workspace.request}
              onSuiteChange={workspace.setScript}
              result={tests.result}
              running={tests.running}
            />
          </main>
        ) : isCompact ? (
          <main className="flex-1 overflow-hidden bg-bg">
            <CompactLayout
              badges={{
                context:
                  contextCount(workspace.context.queryParams) +
                  contextCount(workspace.context.headers) +
                  workspace.context.vars.filter((v) => v.key).length,
                output: runner.error ? '!' : (runner.executionTimeMs ? `${runner.executionTimeMs}ms` : undefined),
              }}
              scriptPane={
                <ScriptEditor
                  ref={scriptEditorRef}
                  modelPath={`req-${workspace.activeRequestId || 'default'}.dwl`}
                  code={workspace.script}
                  onChange={handleScriptChange}
                  onRun={handleRun}
                  errorLine={runner.errorLine}
                  payload={enginePayload}
                  payloadMimeType={workspace.payloadMimeType}
                  headerLabel={workspace.request.filePath?.split(/[\\/]/).pop()}
                  contextData={contextDataMemo}
                  languageLevel={targetRuntime}
                  breakpoints={breakpoints}
                  onToggleBreakpoint={toggleBreakpoint}
                  pausedLine={dbg.state.status === 'paused' ? dbg.state.line ?? null : null}
                  onCursorChange={publishCursor}
                />
              }
              payloadPane={
                <PayloadTabs
                  script={workspace.script}
                  payload={workspace.payload}
                  onPayloadChange={handlePayloadChange}
                  payloadMimeType={workspace.payloadMimeType}
                  onPayloadMimeTypeChange={workspace.setPayloadMimeType}
                  payloadFilePath={workspace.payloadFilePath}
                  onPayloadFilePathChange={workspace.setPayloadFilePath}
                  multipartParts={workspace.multipartParts}
                  onMultipartPartsChange={workspace.setMultipartParts}
                  namedInputs={workspace.namedInputs}
                  onNamedInputsChange={workspace.setNamedInputs}
                />
              }
              contextPane={
                <ContextPanel
                  context={workspace.context}
                  onChange={workspace.setContext}
                  encryptionKey={encryptionKey}
                  onEncryptionKeyChange={setEncryptionKey}
                />
              }
              outputPane={dbg.active ? <DebugPanel dbg={dbg} /> : (
                <OutputPane
                  output={runner.output}
                  error={runner.error}
                  isRunning={runner.isRunning}
                  executionTimeMs={runner.executionTimeMs}
                  stale={outputStale}
                  onRerun={handleRun}
                  errorLine={runner.errorLine}
                  logs={runner.logs}
                  trace={runner.trace}
                  onRevealLine={revealScriptLine}
                  outputFormat={outputFormat}
                  formatMime={formatMime}
                  formatAuto={!declaredFormat}
                  onPickFormat={handlePickFormat}
                  queryResult={queryResult}
                  isQueryMode={isQueryMode}
                  queryLanguage={queryLanguage}
                  scriptSource={workspace.script}
                  onCancel={runner.cancel}
                />
              )}
            />
          </main>
        ) : (
        <main className="flex-1 overflow-hidden bg-bg">
          <PanelGroup orientation="horizontal" className="h-full gap-0">

            {/* Left column: Inputs — Payload (top) + Context (bottom).
                Inputs lead the flow left→right: Input/Context → Transformation
                → Output. Context is inline in BOTH layouts now (no more drawer). */}
            <Panel defaultSize={28} minSize={18}>
              <PanelGroup orientation="vertical" className="h-full">
                <Panel defaultSize={55} minSize={20}>
                  <div className="h-full pb-1" data-tour="payload">
                    <PayloadTabs
                      script={workspace.script}
                      payload={workspace.payload}
                      onPayloadChange={handlePayloadChange}
                      payloadMimeType={workspace.payloadMimeType}
                      onPayloadMimeTypeChange={workspace.setPayloadMimeType}
                      payloadFilePath={workspace.payloadFilePath}
                      onPayloadFilePathChange={workspace.setPayloadFilePath}
                      multipartParts={workspace.multipartParts}
                      onMultipartPartsChange={workspace.setMultipartParts}
                      namedInputs={workspace.namedInputs}
                      onNamedInputsChange={workspace.setNamedInputs}
                    />
                  </div>
                </Panel>
                <PanelResizeHandle className="h-1.5 flex items-center justify-center cursor-row-resize group">
                  <div className="w-8 h-0.5 rounded-full bg-line-secondary group-hover:bg-accent/50 transition-colors" />
                </PanelResizeHandle>
                <Panel defaultSize={45} minSize={15}>
                  <div className="h-full pt-1" data-tour="context-panel">
                    <ContextPanel
                      context={workspace.context}
                      onChange={workspace.setContext}
                      encryptionKey={encryptionKey}
                      onEncryptionKeyChange={setEncryptionKey}
                    />
                  </div>
                </Panel>
              </PanelGroup>
            </Panel>

            <PanelResizeHandle className="w-px bg-line hover:bg-accent/50 transition-colors cursor-col-resize relative group mx-1">
              <div className="absolute top-1/2 -translate-y-1/2 -left-[1px] h-8 w-[3px] rounded bg-line group-hover:bg-accent transition-colors" />
            </PanelResizeHandle>

            {/* Center: Transformation — the DataWeave script. In query mode the
                SOQL/SQL template editor sits on top of the parameters script. */}
            <Panel defaultSize={40} minSize={20} data-tour="script-editor">
              <PanelGroup orientation="vertical" className="h-full">
                {isQueryMode && (
                  <>
                    <Panel defaultSize={35} minSize={10}>
                      <div className="h-full pb-1">
                        <QueryEditor
                          query={workspace.queryTemplate}
                          onChange={(val) => workspace.setQueryTemplate(val || '')}
                          language={queryLanguage}
                        />
                      </div>
                    </Panel>
                    <PanelResizeHandle className="h-1.5 flex items-center justify-center cursor-row-resize group">
                      <div className="w-8 h-0.5 rounded-full bg-line-secondary group-hover:bg-accent/50 transition-colors" />
                    </PanelResizeHandle>
                  </>
                )}
                <Panel defaultSize={isQueryMode ? 65 : 100} minSize={15}>
                  <div className="h-full flex flex-col">
                    <div className="flex-1 min-h-0">
                    <ScriptEditor
                      ref={scriptEditorRef}
                      modelPath={`req-${workspace.activeRequestId || 'default'}.dwl`}
                      code={workspace.script}
                      onChange={handleScriptChange}
                      onRun={handleRun}
                      errorLine={runner.errorLine}
                      payload={enginePayload}
                      payloadMimeType={workspace.payloadMimeType}
                      headerLabel={isQueryMode ? 'Parameters (DataWeave 2.0)' : workspace.request.filePath?.split(/[\\/]/).pop()}
                      contextData={contextDataMemo}
                      languageLevel={targetRuntime}
                      breakpoints={breakpoints}
                      onToggleBreakpoint={toggleBreakpoint}
                      pausedLine={dbg.state.status === 'paused' ? dbg.state.line ?? null : null}
                      onCursorChange={publishCursor}
                    />
                    </div>
                  </div>
                </Panel>
              </PanelGroup>
            </Panel>

            <PanelResizeHandle className="w-px bg-line hover:bg-accent/50 transition-colors cursor-col-resize relative group mx-1">
              <div className="absolute top-1/2 -translate-y-1/2 -left-[1px] h-8 w-[3px] rounded bg-line group-hover:bg-accent transition-colors" />
            </PanelResizeHandle>

            {/* Right: Output */}
            <Panel defaultSize={32} minSize={15} data-tour="output">
              {dbg.active ? <DebugPanel dbg={dbg} /> : (
              <OutputPane
                output={runner.output}
                error={runner.error}
                isRunning={runner.isRunning}
                executionTimeMs={runner.executionTimeMs}
                stale={outputStale}
                onRerun={handleRun}
                errorLine={runner.errorLine}
                logs={runner.logs}
                trace={runner.trace}
                onRevealLine={revealScriptLine}
                outputFormat={outputFormat}
                formatMime={formatMime}
                formatAuto={!declaredFormat}
                onPickFormat={handlePickFormat}
                queryResult={queryResult}
                isQueryMode={isQueryMode}
                queryLanguage={queryLanguage}
                scriptSource={workspace.script}
                onCancel={runner.cancel}
              />
              )}
            </Panel>

          </PanelGroup>
        </main>
        )}
      </div>

      {/* Status bar */}
      <StatusBar
        season={season}
        isReady={runner.isWarmedUp}
        appVersion={appVersion}
        dwVersion={runner.engineVersion}
        workspaceFile={workspace.currentFile || undefined}
        targetLabel={targetRuntime ? TARGETS.find((t) => t.level === targetRuntime)?.label : undefined}
        onOpenSettings={() => { setSettingsSection('runtime'); setSettingsOpen(true); }}
      />

      {/* About dialog */}
      {aboutOpen && (
        <Suspense fallback={null}>
          <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} appVersion={appVersion} dwVersion={runner.engineVersion} updateAvailable={updateAvailable} onUpdateInstalled={() => setUpdateAvailable(false)} onShowWhatsNew={() => { setAboutOpen(false); setShowWhatsNew(true); }} />
        </Suspense>
      )}

      {/* Feedback / bug report — composes a pre-filled GitHub issue (opens in the browser). */}
      {feedbackOpen && (
        <Suspense fallback={null}>
          <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} appVersion={appVersion} />
        </Suspense>
      )}

      {/* Asks for a rating from the 3rd session on, 90s in. Skippable for good. */}
      <RatingPrompt appVersion={appVersion} />

      {/* Secure Properties Tool dialog */}
      {(secureToolOpen || keptTools.includes('secure')) && (
        <Suspense fallback={null}>
          <SecurePropertiesTool open={secureToolOpen} onClose={() => setSecureToolOpen(false)} />
        </Suspense>
      )}

      {/* Config encryption — the same crypto, over a whole config file. */}
      {(configCryptoOpen || keptTools.includes('configCrypto')) && (
        <Suspense fallback={null}>
          <ConfigCryptoPanel open={configCryptoOpen} onClose={() => setConfigCryptoOpen(false)} />
        </Suspense>
      )}

      {/* Compare tool — paste two texts, see the diff. */}
      {(compareToolOpen || keptTools.includes('compare')) && (
        <Suspense fallback={null}>
          <CompareTool open={compareToolOpen} onClose={() => setCompareToolOpen(false)} />
        </Suspense>
      )}

      {/* Mule log → cURL — replay a request that only exists in a log. */}
      {academyOpen && (
        <Suspense fallback={null}>
          <AcademyScreen
            open={academyOpen}
            covered={practiceOpen}
            onClose={() => setAcademyOpen(false)}
            onOpenUnit={(unit) => { setPracticeUnit(unit); setPracticeOpen(true); }}
          />
        </Suspense>
      )}

      {practiceOpen && (
        <Suspense fallback={null}>
          <PracticeScreen open={practiceOpen} startUnit={practiceUnit} onClose={() => { setPracticeOpen(false); setPracticeUnit(null); }} />
        </Suspense>
      )}

      {(muleLogOpen || keptTools.includes('muleLog')) && (
        <Suspense fallback={null}>
          {/* beginTransforming here rather than on open: looking at a log
              shouldn't dismiss the welcome screen, importing one should. */}
          <MuleLogTool
            open={muleLogOpen}
            onClose={() => setMuleLogOpen(false)}
            onImport={(r) => { beginTransforming(); handleCurlImport(r); }}
          />
        </Suspense>
      )}

      {/* First-launch guided tour */}
      {showTour && (
        <Suspense fallback={null}>
          <WelcomeTour onComplete={() => { setShowTour(false); markTourSeen(); }} />
        </Suspense>
      )}


      {/* Command palette */}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={paletteCommands} />

      {/* Shortcuts reference */}
      {shortcutsOpen && (
        <Suspense fallback={null}>
          <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
        </Suspense>
      )}

      {/* Workspace manager (⌘O) — open, rename, duplicate, delete, pin */}
      <OpenWorkspaceDialog
        open={openWsOpen}
        onClose={() => setOpenWsOpen(false)}
        listWorkspaces={workspace.listWorkspaces}
        onOpen={guardedLoad}
        onNew={guardedNew}
        currentFile={workspace.currentFile}
        isDirty={workspace.isDirty}
        onRename={workspace.renameWorkspaceFile}
        onDuplicate={workspace.duplicateWorkspaceFile}
        onDelete={workspace.deleteWorkspace}
      />

      {/* Settings */}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsScreen
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            appVersion={appVersion}
            layout={layout}
            onLayoutChange={setLayout}
            updateAvailable={updateAvailable}
            classpath={workspace.classpath}
            onClasspathChange={workspace.setClasspath}
            timeoutMs={workspace.timeoutMs}
            onTimeoutMsChange={workspace.setTimeoutMs}
            // Settings is now the only picker (the header select is gone), so it
            // has to edit whichever target is actually in force — the
            // workspace's when the override is on, the app-wide one otherwise.
            // Passing appTarget here would have left a per-workspace target
            // with nothing that could change it.
            initialSection={settingsSection}
            targetRuntime={targetRuntime}
            onTargetRuntimeChange={setTargetRuntime}
            perWorkspaceTarget={perWorkspaceTarget}
            onPerWorkspaceTargetChange={(on) => {
              setPerWorkspaceTargetState(on);
              writePerWorkspace(on);
              // Turning it on with nothing stored would read as "no target" for
              // this workspace; seed it from the app default so the visible
              // target doesn't change out from under the user.
              if (on && workspace.languageLevel === undefined) workspace.setWorkspaceTarget(appTarget);
            }}
            onShowTour={() => {
              // Same prep as the palette command: the tour filters steps by
              // which data-tour anchors are mounted, so from the empty state
              // it would show one step (or nothing) without this.
              setSettingsOpen(false);
              beginTransforming();
              setLayout('workbench');
              setSidebarCollapsed(false);
              setTimeout(() => setShowTour(true), 50);
            }}
            onShowAbout={() => { setSettingsOpen(false); setAboutOpen(true); }}
            onRestartEngine={handleRestartEngine}
          />
        </Suspense>
      )}

      {/* First-run welcome — brand hero + live demo + feature bento. */}
      {showFirstRun && (
        <Suspense fallback={null}>
          <WelcomeScreen
            appVersion={appVersion}
            // The button says it opens the playground, so it lands in an editor
            // rather than on a second "where do you want to start" screen.
            onOpenPlayground={() => { markFirstRunSeen(); setShowFirstRun(false); handleNewScript(); }}
            onTakeTour={() => {
              markFirstRunSeen();
              setShowFirstRun(false);
              // Land in a real workbench first so every pane/rail anchor the
              // spotlight points at is actually mounted (else the tour is thin).
              handleNewScript();
              setTimeout(() => setShowTour(true), 400);
            }}
          />
        </Suspense>
      )}

      {toolsMenuOpen && (
        <ToolsLauncher
          tools={allTools}
          extras={toolExtras}
          pinned={railPins}
          onTogglePin={(id) => changeRail(railPins.includes(id) ? railPins.filter((x) => x !== id) : [...railPins, id])}
          onReorder={changeRail}
          onClose={() => setToolsMenuOpen(false)}
        />
      )}

      {/* What's new — once per release, for returning users after an update. */}
      {showWhatsNew && !showFirstRun && (
        <WhatsNew version={appVersion} onClose={() => setShowWhatsNew(false)} onFeedback={() => { setShowWhatsNew(false); setFeedbackOpen(true); }} />
      )}

      {/* cURL import — full-screen modal, opened directly (⌘⇧I, rail icon,
          empty state) rather than via a near-empty sidebar tab. */}
      <CurlImporter
        open={curlImportOpen}
        onClose={() => setCurlImportOpen(false)}
        onImport={handleCurlImport}
        onImportShareLink={applyShareLink}
        initialMode={importMode}
      />

      <OpenApiReader open={openApiOpen} onClose={() => setOpenApiOpen(false)} onImport={handleOpenApiImport} />

      {/* One-time feature coachmarks — fired by introFeature(key) from button
          handlers; renders at most one card at a time. */}
      <FeatureIntroHost />
      {railNotice && !showTour && !showFirstRun && effectiveLayout === 'workbench' && hasStarted && (
        <RailNotice
          upgrade={railNotice === 'upgrade'}
          // The rail as it was before pins, top to bottom.
          onKeepOld={() => changeRail(['secure', 'configcrypto', 'reference', 'cookbook', 'flow', 'java', 'modules', 'mcp', 'compare', 'academy', 'practice', 'openapi', 'curl', 'snippets'])}
          onOpenAllTools={() => setToolsMenuOpen(true)}
          onDone={closeRailNotice}
        />
      )}

      {/* First-workspace prompt — one-time, lands the user inside a real
          workspace so the "what's a workspace? what's a request?" mental
          model is clear from the start. */}
      <FirstWorkspacePrompt
        open={showFirstWorkspace && !academyOpen && !practiceOpen}
        targetRuntime={appTarget}
        onCreate={handleFirstWorkspaceCreate}
      />

      {/* Existing installs never saw the onboarding question, so they get it
          once. Default stays "latest", so ignoring this changes nothing. Not over
          the Academy or Practice: a beginner can't answer "which Mule" yet. */}
      {showTargetPrompt && !academyOpen && !practiceOpen && (
        <TargetRuntimePrompt
          initial={appTarget}
          onDone={(level) => {
            setAppTargetState(level);
            writeAppTarget(level);
            markTargetPrompted();
            setShowTargetPrompt(false);
          }}
        />
      )}

      {/* Unsaved-changes guard for workspace switch / new. */}
      <ConfirmDialog
        open={pendingSwitch !== null}
        title="Unsaved changes"
        description={
          <>
            <span style={{ color: 'var(--content)', fontWeight: 500 }}>{workspace.projectName || 'Untitled'}</span> has
            unsaved changes. Save them before {pendingSwitch?.kind === 'new' ? 'starting a new workspace' : pendingSwitch?.kind === 'action' ? 'opening the import' : 'switching'}?
          </>
        }
        tone="primary"
        icon={<Icons.Save size={14} />}
        confirmLabel="Save & continue"
        secondaryLabel="Discard changes"
        onSecondary={async () => {
          const action = pendingSwitch;
          if (action) await performSwitch(action);
        }}
        onConfirm={async () => {
          const action = pendingSwitch;
          if (!action) return;
          if (!(await handleSave())) return;
          await performSwitch(action);
        }}
        onClose={() => setPendingSwitch(null)}
      />

      {mulePicker && (
        <MuleXmlPicker
          path={mulePicker.path}
          scripts={mulePicker.scripts}
          onClose={() => setMulePicker(null)}
          onPick={(index) => {
            const { path } = mulePicker;
            setMulePicker(null);
            beginTransforming();
            workspace.openInlineScript(path, index)
              .then(() => setTimeout(() => scriptEditorRef.current?.focus(), 50))
              .catch((e) => toast({ title: 'Could not open the transform', message: (e as Error).message || String(e), variant: 'error' }));
          }}
        />
      )}

      {/* A linked .dwl was edited outside the app since it was opened. */}
      <ConfirmDialog
        open={diskConflict !== null}
        title="File changed on disk"
        description={<>{diskConflict} Saving will replace what is in the file now.</>}
        tone="warn"
        confirmLabel="Overwrite the file"
        secondaryLabel="Load the file's version"
        onSecondary={async () => { await workspace.reloadScriptFiles(); }}
        onConfirm={async () => { await handleSave(true); }}
        onClose={() => setDiskConflict(null)}
      />

      {splashReplay > 0 && (
        <SplashScreen
          key={`replay-${splashReplay}`}
          isReady={replayReady}
          hasError={false}
          onDismiss={() => setSplashReplay(0)}
        />
      )}

      {/* Splash screen — covers everything until engine is ready */}
      <SplashScreen isReady={runner.isWarmedUp} hasError={!!runner.engineError} />
      {runner.engineError && !runner.isWarmedUp && (
        <EngineDownScreen
          error={runner.engineError}
          onRetry={handleRestartEngine}
          retrying={restartingEngine}
        />
      )}

      {referenceOpen && (
        <Suspense fallback={null}>
          <FunctionBrowser
            open={referenceOpen}
            onClose={() => setReferenceOpen(false)}
            onInsertAtCursor={(text) => scriptEditorRef.current?.insertAtCursor(text)}
          />
        </Suspense>
      )}

      {recipesOpen && (
        <Suspense fallback={null}>
          <RecipeBrowser
            open={recipesOpen}
            onClose={() => setRecipesOpen(false)}
            onInsertAtCursor={(text) => scriptEditorRef.current?.insertAtCursor(text)}
            onOpenInPlayground={(r) => {
              workspace.setScript(r.script);
              workspace.setPayload(r.input || '');
              workspace.setPayloadMimeType(isValidMimeType(r.inputMime) ? r.inputMime : 'application/json');
              // A recipe that reads `vars.x` fails to compile without them, so
              // seed the Context panel rather than opening a broken script.
              if (r.vars && Object.keys(r.vars).length > 0) {
                workspace.setContext({
                  ...contextRef.current,
                  vars: Object.entries(r.vars).map(([key, value]) => ({
                    key,
                    value: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
                    valueType: typeof value === 'string' ? 'string' : 'json',
                  })),
                });
              }
              setRecipesOpen(false);
              // Let the new script/payload commit, then run + focus.
              setTimeout(() => { handleRunRef.current?.(); scriptEditorRef.current?.focus(); }, 120);
            }}
          />
        </Suspense>
      )}

      {(flowDesignerOpen || keptTools.includes('flow')) && (
        <Suspense fallback={null}>
          <FlowDesigner open={flowDesignerOpen} onClose={() => setFlowDesignerOpen(false)} />
        </Suspense>
      )}

      {(javaTesterOpen || keptTools.includes('java')) && (
        <Suspense fallback={null}>
          <JavaTester open={javaTesterOpen} onClose={() => setJavaTesterOpen(false)} />
        </Suspense>
      )}
      {(cryptoOpen || keptTools.includes('crypto')) && (
        <Suspense fallback={null}>
          <CryptoTool open={cryptoOpen} onClose={() => setCryptoOpen(false)} />
        </Suspense>
      )}

      {mcpOpen && (
        <Suspense fallback={null}>
          <MCPServerPanel open={mcpOpen} onClose={() => setMcpOpen(false)} onRunningChange={setMcpRunning} />
        </Suspense>
      )}

      {(upgradeCheckOpen || keptTools.includes('upgrade')) && (
        <Suspense fallback={null}>
          <UpgradeCheck
            open={upgradeCheckOpen}
            onClose={() => setUpgradeCheckOpen(false)}
            defaultFolder={(() => { try { return localStorage.getItem('dw.scriptFolder') || ''; } catch { return ''; } })()}
            onOpenFile={(path) => { beginTransforming(); workspace.openScriptFile(path).catch((e) => toast({ title: 'Could not open the file', message: (e as Error).message || String(e), variant: 'error' })); }}
            onOpenInline={(path, index) => { beginTransforming(); workspace.openInlineScript(path, index).catch((e) => toast({ title: 'Could not open the transform', message: (e as Error).message || String(e), variant: 'error' })); }}
          />
        </Suspense>
      )}
      {modulesOpen && (
        <Suspense fallback={null}>
          <ModulesPanel open={modulesOpen} onClose={() => setModulesOpen(false)} modules={modules} onChange={handleModulesChange} />
        </Suspense>
      )}

      <ToastHost />
    </div>
  );
}

export default App;
