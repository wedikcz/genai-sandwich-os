import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type {
  AgentProfile,
  AutonomousLoopRunRecord,
  BifrostDispatchResponse,
  ObservabilitySnapshot,
  StatusCard,
  SystemHealthMatrix
} from "@genai-sandwich/contracts";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Columns2,
  Eye,
  EyeOff,
  GripVertical,
  LayoutGrid,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal
} from "lucide-react";
import { api, useOsEventStream } from "../lib/api";
import { useWorkspaceStore } from "../lib/workspaceStore";
import { StatusTag } from "../components/StatusTag";
import { ExportBundleControls } from "../components/ExportBundleControls";
import { ThemeSwitcher } from "../components/ThemeSwitcher";

type WidgetId = "kpis" | "health-watchdog" | "dispatch" | "readiness" | "events" | "recent-loops" | "active-agents";

interface WidgetConfig {
  id: WidgetId;
  title: string;
  subtitle: string;
  collapsed: boolean;
  hidden: boolean;
  span: 1 | 2;
}

const DEFAULT_WIDGETS: WidgetConfig[] = [
  { id: "kpis", title: "System Metrics", subtitle: "Real-time counts across agents, models, loops, and MCP", collapsed: false, hidden: false, span: 2 },
  { id: "health-watchdog", title: "System Health Watchdog", subtitle: "Agents, AI keys, open-weight downloadable models, layers, BiFrost, and FastAPI-free gateway", collapsed: false, hidden: false, span: 2 },
  { id: "dispatch", title: "BiFrost Quick Dispatch", subtitle: "Route prompts with SQLite FTS5 knowledge and memory grounding", collapsed: false, hidden: false, span: 2 },
  { id: "readiness", title: "Subsystem Readiness", subtitle: "Operational health matrix across local and gateway services", collapsed: false, hidden: false, span: 1 },
  { id: "events", title: "Live Event Stream", subtitle: "Server-sent domain events from orchestrator, MCP, and webhooks", collapsed: false, hidden: false, span: 1 },
  { id: "recent-loops", title: "Recent Autonomous Runs", subtitle: "Inspect recent Manus-style planning loops and step counts", collapsed: false, hidden: false, span: 1 },
  { id: "active-agents", title: "Omni Agent Mesh", subtitle: "Toggle availability or inspect active multi-modular agents", collapsed: false, hidden: false, span: 1 }
];

const LAYOUT_STORAGE_KEY = "genai_sandwich_mc_layout_v1";

function loadLayout(): WidgetConfig[] {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_WIDGETS;
    const parsed = JSON.parse(raw) as WidgetConfig[];
    if (!Array.isArray(parsed)) return DEFAULT_WIDGETS;

    const byId = new Map(DEFAULT_WIDGETS.map((w) => [w.id, w]));
    const restored: WidgetConfig[] = [];
    const seen = new Set<WidgetId>();
    for (const item of parsed) {
      const base = byId.get(item.id);
      if (base && !seen.has(item.id)) {
        seen.add(item.id);
        restored.push({
          ...base,
          collapsed: Boolean(item.collapsed),
          hidden: Boolean(item.hidden),
          span: item.span === 2 ? 2 : 1
        });
      }
    }
    for (const def of DEFAULT_WIDGETS) {
      if (!seen.has(def.id)) restored.push(def);
    }
    return restored;
  } catch {
    return DEFAULT_WIDGETS;
  }
}

export function MissionControl() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { inspectLoopFromHistory } = useWorkspaceStore();

  const [widgets, setWidgets] = useState<WidgetConfig[]>(() => loadLayout());
  const [editMode, setEditMode] = useState(false);
  const [draggedId, setDraggedId] = useState<WidgetId | null>(null);
  const [dragOverId, setDragOverId] = useState<WidgetId | null>(null);

  const [quickPrompt, setQuickPrompt] = useState("");
  const [strategy, setStrategy] = useState<"auto-capability" | "local-first" | "lowest-latency">("auto-capability");
  const { events, connected } = useOsEventStream(12);

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(widgets));
    } catch {
      // Ignore storage quota errors
    }
  }, [widgets]);

  const statusQuery = useQuery({
    queryKey: ["status"],
    queryFn: () => api<Record<string, StatusCard>>("/api/status"),
    refetchInterval: 10000
  });

  const obsQuery = useQuery({
    queryKey: ["observability"],
    queryFn: () => api<ObservabilitySnapshot>("/api/observability"),
    refetchInterval: 10000
  });

  const loopsQuery = useQuery({
    queryKey: ["autonomous-loops"],
    queryFn: () => api<AutonomousLoopRunRecord[]>("/api/orchestrator/loops")
  });

  const agentsQuery = useQuery({
    queryKey: ["agents"],
    queryFn: () => api<AgentProfile[]>("/api/agents")
  });

  const healthQuery = useQuery({
    queryKey: ["health-matrix"],
    queryFn: () => api<SystemHealthMatrix>("/api/health/matrix"),
    refetchInterval: 15000
  });

  const deepProbe = useMutation({
    mutationFn: () => api<SystemHealthMatrix>("/api/health/matrix/probe", { method: "POST", body: "{}" }),
    onSuccess: (data) => {
      queryClient.setQueryData(["health-matrix"], data);
    }
  });

  const dispatch = useMutation({
    mutationFn: () =>
      api<BifrostDispatchResponse>("/api/gateway/bifrost/dispatch", {
        method: "POST",
        body: JSON.stringify({ prompt: quickPrompt, strategy, includeKnowledge: true })
      })
  });

  const toggleAgentStatus = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: "READY" | "PAUSED" }) =>
      api<AgentProfile>(`/api/agents/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus })
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const toggleCollapse = (id: WidgetId) => {
    setWidgets((prev) => prev.map((w) => (w.id === id ? { ...w, collapsed: !w.collapsed } : w)));
  };

  const toggleSpan = (id: WidgetId) => {
    setWidgets((prev) => prev.map((w) => (w.id === id ? { ...w, span: w.span === 2 ? 1 : 2 } : w)));
  };

  const setWidgetHidden = (id: WidgetId, hidden: boolean) => {
    setWidgets((prev) => prev.map((w) => (w.id === id ? { ...w, hidden } : w)));
  };

  const moveWidget = (id: WidgetId, delta: -1 | 1) => {
    setWidgets((prev) => {
      const visibleIndices = prev.map((w, idx) => (!w.hidden ? idx : -1)).filter((i) => i !== -1);
      const currentPosInVisible = visibleIndices.findIndex((idx) => prev[idx].id === id);
      if (currentPosInVisible === -1) return prev;
      const targetPosInVisible = currentPosInVisible + delta;
      if (targetPosInVisible < 0 || targetPosInVisible >= visibleIndices.length) return prev;

      const idxA = visibleIndices[currentPosInVisible];
      const idxB = visibleIndices[targetPosInVisible];
      const copy = [...prev];
      const temp = copy[idxA];
      copy[idxA] = copy[idxB];
      copy[idxB] = temp;
      return copy;
    });
  };

  const reorderByDrop = (sourceId: WidgetId, targetId: WidgetId) => {
    if (sourceId === targetId) return;
    setWidgets((prev) => {
      const sourceIndex = prev.findIndex((w) => w.id === sourceId);
      const targetIndex = prev.findIndex((w) => w.id === targetId);
      if (sourceIndex === -1 || targetIndex === -1) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(sourceIndex, 1);
      copy.splice(targetIndex, 0, moved);
      return copy;
    });
  };

  const setAllCollapsed = (collapsed: boolean) => {
    setWidgets((prev) => prev.map((w) => ({ ...w, collapsed })));
  };

  const resetLayout = () => {
    setWidgets(DEFAULT_WIDGETS);
  };

  const visibleWidgets = widgets.filter((w) => !w.hidden);
  const hiddenWidgets = widgets.filter((w) => w.hidden);
  const counts = obsQuery.data?.counts;

  const renderWidgetBody = (id: WidgetId): ReactNode => {
    if (id === "kpis") {
      const items = [
        { label: "Omni Agents", value: counts?.agents ?? 0, to: "/agents" },
        { label: "Models Active", value: `${counts?.runningModels ?? 0}/${counts?.models ?? 0}`, to: "/models" },
        { label: "Autonomous Loops", value: counts?.autonomousLoops ?? 0, to: "/workflows" },
        { label: "Forge & RL Skills", value: counts?.agentSkills ?? 0, to: "/forge" },
        { label: "Web Searches", value: counts?.webSearches ?? 0, to: "/sandbox" },
        { label: "Knowledge Docs", value: counts?.documents ?? 0, to: "/knowledge" },
        { label: "AllMCP Servers", value: counts?.mcpServers ?? 0, to: "/mcp" },
        { label: "BiFrost Routes", value: counts?.gatewayRoutes ?? 0, to: "/gateway" }
      ];
      return (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)]">
          {items.map((kpi) => (
            <Link
              key={kpi.label}
              to={kpi.to}
              className="no-underline hover:bg-[var(--bg-elevated)] transition-colors flex flex-col gap-1 px-4 py-3"
            >
              <span className="text-xs text-[var(--text-muted)] truncate">{kpi.label}</span>
              <span className="text-xl font-semibold font-mono tabular-nums text-[var(--text-primary)]">{kpi.value}</span>
            </Link>
          ))}
        </div>
      );
    }

    if (id === "health-watchdog") {
      const m = healthQuery.data;
      if (!m) {
        return <p className="text-xs text-[var(--text-secondary)] m-0">Checking AI providers, open-weight models, agents, BiFrost, and layers...</p>;
      }
      const keyItems = m.items.filter(
        (i) => i.category === "ai-provider" || i.category === "gateway" || i.status === "DEGRADED" || i.status === "DISCONNECTED"
      );
      return (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
              <StatusTag status={m.overallStatus} />
              <span>{m.summary.connectedOrFunctional}/{m.summary.totalChecks} Connected/Functional</span>
              <span aria-hidden="true">·</span>
              <span>{m.summary.downloadable} Open-Weight Downloadable</span>
              <span aria-hidden="true">·</span>
              <span>{m.summary.keyMissingOrUnconfigured} Key/Env Unconfigured</span>
              <span aria-hidden="true">·</span>
              <span>{m.summary.degradedOrDisconnected} Degraded</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deepProbe.isPending}
                onClick={() => deepProbe.mutate()}
                className="os-btn-secondary py-1 px-2.5 text-xs"
              >
                <RefreshCw size={12} className={deepProbe.isPending ? "animate-spin" : ""} />
                {deepProbe.isPending ? "Probing..." : "Deep Probe"}
              </button>
              <Link to="/system-health" className="os-btn-primary no-underline py-1 px-2.5 text-xs">
                <ShieldCheck size={12} /> Full Health Monitor
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2">
            {keyItems.slice(0, 6).map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-xs text-[var(--text-primary)] truncate" title={item.detail}>
                  {item.name}
                </span>
                <StatusTag status={item.status} />
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (id === "dispatch") {
      return (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              aria-label="Routing strategy"
              className="os-select w-auto min-w-[180px]"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as typeof strategy)}
            >
              <option value="auto-capability">Auto Capability</option>
              <option value="local-first">Local-First Open-Weight</option>
              <option value="lowest-latency">Lowest Latency</option>
            </select>
            <div className="flex items-center gap-4">
              <Link to="/forge" className="text-xs text-[var(--accent-primary)] no-underline hover:underline whitespace-nowrap shrink-0">
                Prompt & RL Forge →
              </Link>
              <Link to="/" className="text-xs text-[var(--accent-primary)] no-underline hover:underline whitespace-nowrap shrink-0">
                Open Full All-in-One Chat →
              </Link>
            </div>
          </div>

          <form
            className="flex flex-col sm:flex-row gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (quickPrompt.trim()) dispatch.mutate();
            }}
          >
            <input
              className="os-input flex-1"
              placeholder="Ask the OS or dispatch an autonomous synthesis prompt..."
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              required
            />
            <button className="os-btn-primary" disabled={dispatch.isPending || !quickPrompt.trim()}>
              <Play size={14} /> {dispatch.isPending ? "Dispatching..." : "Dispatch"}
            </button>
          </form>

          {dispatch.isError && <p role="alert" className="text-sm text-[#f87171] m-0">{dispatch.error.message}</p>}
          {dispatch.data && (
            <div className="border-t border-[var(--border-hairline)] pt-3 flex flex-col gap-2">
              <div className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-2 font-mono tabular-nums">
                <span>Provider: {dispatch.data.provider}</span>
                <span aria-hidden="true">·</span>
                <span>Model: {dispatch.data.model}</span>
                <span aria-hidden="true">·</span>
                <span>{dispatch.data.latencyMs} ms</span>
                <span aria-hidden="true">·</span>
                <span>{dispatch.data.knowledgeHits.length} FTS5 hits</span>
              </div>
              <pre className="text-xs font-mono bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-md p-3 whitespace-pre-wrap text-[var(--text-primary)] m-0">
                {dispatch.data.output}
              </pre>
            </div>
          )}
        </div>
      );
    }

    if (id === "readiness") {
      if (!statusQuery.data) {
        return <p className="text-sm text-[var(--text-secondary)] m-0">Loading runtime readiness matrix...</p>;
      }
      return (
        <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
          {Object.values(statusQuery.data).map((card) => (
            <div key={card.name} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-sm font-medium text-[var(--text-primary)]">{card.name}</span>
                <span className="text-xs text-[var(--text-secondary)] leading-relaxed">{card.detail}</span>
              </div>
              <StatusTag status={card.status} />
            </div>
          ))}
        </div>
      );
    }

    if (id === "events") {
      return (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pb-2 border-b border-[var(--border-hairline)]">
            <span className="flex items-center gap-1.5">
              <Radio size={13} className={connected ? "text-[#4ade80]" : "text-[var(--text-secondary)]"} />
              {connected ? "SSE Connected" : "Connecting..."}
            </span>
            <span className="font-mono tabular-nums">{events.length} recent</span>
          </div>
          <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
            {events.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-3 m-0">
                Waiting for domain events (agent tasks, model downloads, Forge RL rollouts, webhooks).
              </p>
            ) : (
              events.map((evt) => (
                <div key={evt.id} className="py-2.5 flex flex-col gap-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-[var(--text-primary)]">{evt.eventType}</span>
                    <time className="font-mono text-[11px] text-[var(--text-muted)]">
                      {new Date(evt.timestamp).toLocaleTimeString()}
                    </time>
                  </div>
                  <span className="text-xs text-[var(--text-secondary)] truncate">{JSON.stringify(evt.payload)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      );
    }

    if (id === "recent-loops") {
      const loops = loopsQuery.data ?? [];
      if (loops.length === 0) {
        return (
          <div className="py-4 flex flex-col items-start gap-2">
            <p className="text-xs text-[var(--text-secondary)] m-0">No autonomous planning loops recorded yet.</p>
            <Link to="/" className="os-btn-secondary no-underline text-xs py-1.5 px-3">
              Launch First Task in Chat
            </Link>
          </div>
        );
      }
      return (
        <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
          {loops.slice(0, 5).map((loop) => (
            <div key={loop.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-xs font-medium text-[var(--text-primary)] truncate">{loop.objective}</span>
                <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                  {loop.iterationsCompleted} steps · {loop.reflectionLogs.length} reflections · {loop.totalLatencyMs} ms
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <StatusTag status={loop.status} />
                <button
                  type="button"
                  onClick={() => {
                    inspectLoopFromHistory(loop);
                    navigate({ to: "/" });
                  }}
                  className="os-btn-secondary py-1 px-2 text-xs"
                >
                  Inspect
                </button>
              </div>
            </div>
          ))}
        </div>
      );
    }

    const agents = agentsQuery.data ?? [];
    if (agents.length === 0) {
      return <p className="text-xs text-[var(--text-secondary)] m-0">No Omni agents configured.</p>;
    }
    return (
      <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
        {agents.slice(0, 6).map((agent) => (
          <div key={agent.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-xs font-medium text-[var(--text-primary)] truncate">{agent.name}</span>
              <span className="text-[11px] text-[var(--text-secondary)] truncate">
                {agent.role} · {agent.tasksCompleted} tasks
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <StatusTag status={agent.status} />
              <button
                type="button"
                disabled={toggleAgentStatus.isPending}
                onClick={() =>
                  toggleAgentStatus.mutate({
                    id: agent.id,
                    nextStatus: agent.status === "READY" ? "PAUSED" : "READY"
                  })
                }
                className="os-btn-secondary py-1 px-2 text-xs"
              >
                {agent.status === "READY" ? "Pause" : "Resume"}
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header, Theme Switcher & Layout Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--text-muted)] mb-1">Modular Telemetry & Customizable Control Plane</p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] m-0">Mission Control</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <StatusTag status={statusQuery.error ? "DISCONNECTED" : statusQuery.isLoading ? "PREPARING" : "READY"} />
          <ThemeSwitcher compact />
          <ExportBundleControls compact />
          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            aria-pressed={editMode}
            className={editMode ? "os-btn-primary text-xs py-1.5 px-3" : "os-btn-secondary text-xs py-1.5 px-3"}
          >
            <SlidersHorizontal size={14} />
            {editMode ? "Done Customizing" : "Customize Layout"}
          </button>
          <Link to="/" className="os-btn-secondary no-underline text-xs py-1.5 px-3">
            All-in-One Chat <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      {/* Layout Customization Bar */}
      {editMode && (
        <section aria-label="Dashboard layout controls" className="os-surface p-4 flex flex-wrap items-center justify-between gap-3 border-[var(--accent-primary)]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
            <LayoutGrid size={14} className="text-[var(--accent-primary)]" />
            <span>Drag widget headers to reorder, resize between 1 or 2 columns, collapse, or hide panels. Saved automatically.</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setAllCollapsed(false)} className="os-btn-secondary text-xs py-1 px-2.5">
              Expand All
            </button>
            <button type="button" onClick={() => setAllCollapsed(true)} className="os-btn-secondary text-xs py-1 px-2.5">
              Collapse All
            </button>
            <button type="button" onClick={resetLayout} className="os-btn-secondary text-xs py-1 px-2.5">
              <RotateCcw size={13} /> Reset Layout
            </button>
          </div>
        </section>
      )}

      {/* Restore Hidden Widgets Tray */}
      {hiddenWidgets.length > 0 && (
        <div className="os-surface p-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-[var(--text-secondary)]">Hidden panels:</span>
          {hiddenWidgets.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setWidgetHidden(w.id, false)}
              className="os-btn-secondary text-xs py-1 px-2.5"
            >
              <Eye size={12} /> Show {w.title}
            </button>
          ))}
        </div>
      )}

      {statusQuery.error && (
        <div className="os-surface border-[#7f1d1d] bg-[#260e12] text-[#fca5a5] text-sm">
          API unavailable: {(statusQuery.error as Error).message}
        </div>
      )}

      {/* Rearrangeable 2-Column Widget Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {visibleWidgets.map((widget, visibleIdx) => {
          const isDropTarget = dragOverId === widget.id && draggedId !== widget.id;
          return (
            <section
              key={widget.id}
              draggable
              onDragStart={(e) => {
                setDraggedId(widget.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", widget.id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverId !== widget.id) setDragOverId(widget.id);
              }}
              onDragLeave={() => {
                if (dragOverId === widget.id) setDragOverId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const source = (e.dataTransfer.getData("text/plain") as WidgetId) || draggedId;
                if (source) reorderByDrop(source, widget.id);
                setDraggedId(null);
                setDragOverId(null);
              }}
              onDragEnd={() => {
                setDraggedId(null);
                setDragOverId(null);
              }}
              className={`os-surface p-0 overflow-hidden transition-colors ${
                widget.span === 2 ? "lg:col-span-2" : "lg:col-span-1"
              } ${isDropTarget ? "border-[var(--accent-primary)]" : ""}`}
            >
              {/* Widget Header (Collapse + Drag + Rearrange Controls) */}
              <header className="px-5 py-3.5 border-b border-[var(--border-hairline)] bg-[var(--bg-chrome)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-grab active:cursor-grabbing shrink-0"
                    title="Drag to rearrange widget"
                    aria-hidden="true"
                  >
                    <GripVertical size={15} />
                  </span>
                  <button
                    type="button"
                    aria-expanded={!widget.collapsed}
                    aria-controls={`widget-body-${widget.id}`}
                    onClick={() => toggleCollapse(widget.id)}
                    className="flex items-center gap-2 text-left bg-transparent border-0 p-0 cursor-pointer text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors min-w-0"
                  >
                    {widget.collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                    <span className="text-sm font-semibold truncate">{widget.title}</span>
                  </button>
                  {!widget.collapsed && (
                    <span className="hidden sm:inline text-xs text-[var(--text-muted)] truncate">
                      · {widget.subtitle}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {editMode && (
                    <>
                      <button
                        type="button"
                        aria-label={`Move ${widget.title} up`}
                        disabled={visibleIdx === 0}
                        onClick={() => moveWidget(widget.id, -1)}
                        className="p-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] disabled:opacity-40 cursor-pointer"
                        title="Move earlier"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${widget.title} down`}
                        disabled={visibleIdx === visibleWidgets.length - 1}
                        onClick={() => moveWidget(widget.id, 1)}
                        className="p-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] disabled:opacity-40 cursor-pointer"
                        title="Move later"
                      >
                        <ArrowDown size={12} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Toggle ${widget.title} column width`}
                        onClick={() => toggleSpan(widget.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] text-[11px] font-mono cursor-pointer whitespace-nowrap"
                        title="Toggle 1 or 2 column span"
                      >
                        <Columns2 size={12} /> {widget.span === 2 ? "2 Col" : "1 Col"}
                      </button>
                      <button
                        type="button"
                        aria-label={`Hide ${widget.title}`}
                        onClick={() => setWidgetHidden(widget.id, true)}
                        className="p-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[#fca5a5] cursor-pointer"
                        title="Hide panel"
                      >
                        <EyeOff size={12} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    aria-label={widget.collapsed ? `Expand ${widget.title}` : `Collapse ${widget.title}`}
                    onClick={() => toggleCollapse(widget.id)}
                    className="px-2 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs cursor-pointer whitespace-nowrap"
                  >
                    {widget.collapsed ? "Expand" : "Collapse"}
                  </button>
                </div>
              </header>

              {/* Collapsible Body */}
              {!widget.collapsed && (
                <div id={`widget-body-${widget.id}`} className={widget.id === "kpis" ? "" : "p-5"}>
                  {renderWidgetBody(widget.id)}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
