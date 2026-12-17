import { create } from "zustand";
import type {
  AutonomousLoopRunRecord,
  BifrostDispatchResponse,
  MoeTeamRunRecord,
  PlaywrightSearchResponse,
  RlThinkingEpisodeRecord
} from "@genai-sandwich/contracts";

export type ChatExecutionMode = "auto-loop" | "fast-dispatch" | "supermoe" | "web-search" | "rl-superthink";

export type DeveloperThemeId = "obsidian-emerald" | "oled-amber" | "carbon-cobalt" | "noir-monochrome";

export const DEVELOPER_THEMES: Array<{
  id: DeveloperThemeId;
  label: string;
  shortLabel: string;
  description: string;
  swatch: string;
}> = [
  {
    id: "obsidian-emerald",
    label: "Obsidian Emerald",
    shortLabel: "Obsidian",
    description: "Deep slate-black canvas with high-contrast emerald accents",
    swatch: "#34d399"
  },
  {
    id: "oled-amber",
    label: "OLED Amber",
    shortLabel: "OLED",
    description: "Pure #000000 OLED black with crisp amber gold controls",
    swatch: "#fbbf24"
  },
  {
    id: "carbon-cobalt",
    label: "Carbon Cobalt",
    shortLabel: "Cobalt",
    description: "Carbon void black paired with electric cyan accents",
    swatch: "#38bdf8"
  },
  {
    id: "noir-monochrome",
    label: "Noir Mono",
    shortLabel: "Noir",
    description: "Ultra-clean void black and high-contrast crisp white monochrome",
    swatch: "#f4f4f5"
  }
];

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  mode: ChatExecutionMode;
  text: string;
  createdAt: string;
  meta?: string;
  loopRun?: AutonomousLoopRunRecord;
  dispatchRes?: BifrostDispatchResponse;
  moeRun?: MoeTeamRunRecord;
  webSearch?: PlaywrightSearchResponse;
  rlEpisode?: RlThinkingEpisodeRecord;
  error?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  turns: ChatTurn[];
}

const STORAGE_KEY_SESSIONS = "genai_sandwich_chat_sessions_v1";
const STORAGE_KEY_UI = "genai_sandwich_workspace_ui_v1";
const STORAGE_KEY_THEME = "genai_sandwich_theme_v1";

function applyThemeToDocument(themeId: DeveloperThemeId) {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = themeId;
  }
}

function loadTheme(): DeveloperThemeId {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_THEME);
    if (raw === "obsidian-emerald" || raw === "oled-amber" || raw === "carbon-cobalt" || raw === "noir-monochrome") {
      applyThemeToDocument(raw);
      return raw;
    }
  } catch {
    // Ignore storage read errors
  }
  applyThemeToDocument("obsidian-emerald");
  return "obsidian-emerald";
}

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SESSIONS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatSession[];
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveSessions(sessions: ChatSession[]) {
  try {
    localStorage.setItem(STORAGE_KEY_SESSIONS, JSON.stringify(sessions.slice(0, 20)));
  } catch {
    // Ignore storage quota errors
  }
}

function loadUiPrefs(): { sidebarCollapsed: boolean; computerOpen: boolean } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_UI);
    if (!raw) return { sidebarCollapsed: false, computerOpen: true };
    const parsed = JSON.parse(raw) as Partial<{ sidebarCollapsed: boolean; computerOpen: boolean }>;
    return {
      sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
      computerOpen: parsed.computerOpen !== false
    };
  } catch {
    return { sidebarCollapsed: false, computerOpen: true };
  }
}

function saveUiPrefs(prefs: { sidebarCollapsed: boolean; computerOpen: boolean }) {
  try {
    localStorage.setItem(STORAGE_KEY_UI, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}

function makeFreshSession(title = "New Workspace Task"): ChatSession {
  return {
    id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    createdAt: new Date().toISOString(),
    turns: []
  };
}

interface WorkspaceStoreState {
  developerTheme: DeveloperThemeId;
  sidebarCollapsed: boolean;
  computerOpen: boolean;
  sessions: ChatSession[];
  activeSessionId: string;
  inspectedTurnId: string | null;
  inspectedLoopOverride: AutonomousLoopRunRecord | null;
  setDeveloperTheme: (themeId: DeveloperThemeId) => void;
  toggleSidebar: () => void;
  toggleComputer: (force?: boolean) => void;
  startNewSession: () => void;
  selectSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => void;
  inspectLoopFromHistory: (loop: AutonomousLoopRunRecord) => void;
  inspectTurn: (turnId: string) => void;
  appendTurnPair: (userText: string, mode: ChatExecutionMode, assistantTurn: Omit<ChatTurn, "id" | "role" | "createdAt">) => void;
}

const initialSessions = loadSessions();
const initialFirst = initialSessions[0] ?? makeFreshSession();
const initialPrefs = loadUiPrefs();
const initialTheme = loadTheme();

export const useWorkspaceStore = create<WorkspaceStoreState>((set, get) => ({
  developerTheme: initialTheme,
  sidebarCollapsed: initialPrefs.sidebarCollapsed,
  computerOpen: initialPrefs.computerOpen,
  sessions: initialSessions.length ? initialSessions : [initialFirst],
  activeSessionId: initialFirst.id,
  inspectedTurnId: initialFirst.turns.at(-1)?.id ?? null,
  inspectedLoopOverride: null,

  setDeveloperTheme: (themeId) => {
    applyThemeToDocument(themeId);
    try {
      localStorage.setItem(STORAGE_KEY_THEME, themeId);
    } catch {
      // Ignore storage quota errors
    }
    set({ developerTheme: themeId });
  },

  toggleSidebar: () =>
    set((s) => {
      const next = !s.sidebarCollapsed;
      saveUiPrefs({ sidebarCollapsed: next, computerOpen: s.computerOpen });
      return { sidebarCollapsed: next };
    }),

  toggleComputer: (force) =>
    set((s) => {
      const next = force !== undefined ? force : !s.computerOpen;
      saveUiPrefs({ sidebarCollapsed: s.sidebarCollapsed, computerOpen: next });
      return { computerOpen: next };
    }),

  startNewSession: () => {
    const fresh = makeFreshSession();
    const updated = [fresh, ...get().sessions.filter((s) => s.turns.length > 0)].slice(0, 20);
    saveSessions(updated);
    set({
      sessions: updated,
      activeSessionId: fresh.id,
      inspectedTurnId: null,
      inspectedLoopOverride: null
    });
  },

  selectSession: (sessionId) => {
    const target = get().sessions.find((s) => s.id === sessionId);
    set({
      activeSessionId: sessionId,
      inspectedTurnId: target?.turns.at(-1)?.id ?? null,
      inspectedLoopOverride: null
    });
  },

  deleteSession: (sessionId) => {
    const remaining = get().sessions.filter((s) => s.id !== sessionId);
    const nextSessions = remaining.length ? remaining : [makeFreshSession()];
    saveSessions(nextSessions);
    const nextActive = get().activeSessionId === sessionId ? nextSessions[0].id : get().activeSessionId;
    const activeObj = nextSessions.find((s) => s.id === nextActive);
    set({
      sessions: nextSessions,
      activeSessionId: nextActive,
      inspectedTurnId: activeObj?.turns.at(-1)?.id ?? null
    });
  },

  inspectLoopFromHistory: (loop) => {
    // Open loop directly inside current or new session inspector
    const existingSession = get().sessions.find((s) => s.turns.some((t) => t.loopRun?.id === loop.id));
    if (existingSession) {
      const matchTurn = existingSession.turns.find((t) => t.loopRun?.id === loop.id);
      set({
        activeSessionId: existingSession.id,
        inspectedTurnId: matchTurn?.id ?? null,
        inspectedLoopOverride: null,
        computerOpen: true
      });
      return;
    }
    set({
      inspectedLoopOverride: loop,
      computerOpen: true
    });
  },

  inspectTurn: (turnId) =>
    set({
      inspectedTurnId: turnId,
      inspectedLoopOverride: null,
      computerOpen: true
    }),

  appendTurnPair: (userText, mode, assistantTurn) => {
    const now = new Date().toISOString();
    const userTurn: ChatTurn = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: "user",
      mode,
      text: userText,
      createdAt: now
    };
    const botTurn: ChatTurn = {
      id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: "assistant",
      createdAt: new Date().toISOString(),
      ...assistantTurn
    };

    const sessions = get().sessions.map((sess) => {
      if (sess.id !== get().activeSessionId) return sess;
      const nextTitle =
        sess.turns.length === 0
          ? userText.trim().slice(0, 48) + (userText.trim().length > 48 ? "..." : "")
          : sess.title;
      return {
        ...sess,
        title: nextTitle,
        turns: [...sess.turns, userTurn, botTurn]
      };
    });

    saveSessions(sessions);
    set({
      sessions,
      inspectedTurnId: botTurn.id,
      inspectedLoopOverride: null,
      computerOpen: true
    });
  }
}));
