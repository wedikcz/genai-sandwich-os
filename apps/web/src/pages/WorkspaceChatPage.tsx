import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AgentProfile,
  AutonomousLoopRunRecord,
  BifrostDispatchResponse,
  GatewayRouteRecord,
  MoeExpertRole,
  MoeTeamRunRecord,
  PlaywrightSearchResponse,
  ReflectionLogEntry,
  RlThinkingEpisodeRecord
} from "@genai-sandwich/contracts";
import {
  ArrowUp,
  Bot,
  BrainCircuit,
  ChevronRight,
  ExternalLink,
  Globe,
  Monitor,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  ShieldCheck,
  Sparkles,
  Zap
} from "lucide-react";
import { api, useOsEventStream } from "../lib/api";
import { type ChatExecutionMode, type ChatTurn, useWorkspaceStore } from "../lib/workspaceStore";
import { StatusTag } from "../components/StatusTag";
import { ExportBundleControls } from "../components/ExportBundleControls";
import { ThemeSwitcher } from "../components/ThemeSwitcher";

type ComputerTab = "plan" | "reflection" | "sources" | "stream";

const STARTER_PROMPTS: Array<{ title: string; detail: string; mode: ChatExecutionMode; prompt: string }> = [
  {
    title: "Autonomous Research & Plan",
    detail: "Dynamic sub-agent planning with live Playwright web search and self-reflection",
    mode: "auto-loop",
    prompt: "Research Model Context Protocol 2025 security best practices via web search and produce a verified defensive action plan."
  },
  {
    title: "RL-Thinking Superintelligence",
    detail: "Multi-horizon RL rollout with Frontier Learnability Laser and skill distillation",
    mode: "rl-superthink",
    prompt: "Optimize multi-agent webhook trigger reliability and distill verified safety heuristics into a reusable OS skill."
  },
  {
    title: "BiFrost Grounded Brief",
    detail: "Fast single-pass dispatch grounded in SQLite FTS5 knowledge and memory",
    mode: "fast-dispatch",
    prompt: "Summarize our active Omni agents, database connectors, and BiFrost routing architecture."
  },
  {
    title: "SuperMoE Architecture Audit",
    detail: "Multi-expert team deliberation with self-reflection critique",
    mode: "supermoe",
    prompt: "Audit contract boundaries, SQLite integrity, and defensive SOC protections across the OS."
  }
];

function isSafeHttpsUrl(raw: string): boolean {
  return raw.startsWith("https://");
}

function getHostname(raw: string): string {
  try {
    return new URL(raw).hostname;
  } catch {
    return "external";
  }
}

export function WorkspaceChatPage() {
  const queryClient = useQueryClient();
  const {
    computerOpen,
    toggleComputer,
    sessions,
    activeSessionId,
    inspectedTurnId,
    inspectedLoopOverride,
    inspectTurn,
    appendTurnPair
  } = useWorkspaceStore();

  const [prompt, setPrompt] = useState("");
  const [mode, setMode] = useState<ChatExecutionMode>("auto-loop");
  const [strategy, setStrategy] = useState<GatewayRouteRecord["strategy"]>("auto-capability");
  const [agentId, setAgentId] = useState<string>("");
  const [enableWebSearch, setEnableWebSearch] = useState(true);
  const [computerTab, setComputerTab] = useState<ComputerTab>("plan");

  const { events, connected } = useOsEventStream(40);
  const agentsQuery = useQuery({ queryKey: ["agents"], queryFn: () => api<AgentProfile[]>("/api/agents") });
  const loopsQuery = useQuery({ queryKey: ["autonomous-loops"], queryFn: () => api<AutonomousLoopRunRecord[]>("/api/orchestrator/loops") });

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  const turns = activeSession?.turns ?? [];

  const runMutation = useMutation({
    mutationFn: async (input: { text: string; execMode: ChatExecutionMode }) => {
      if (input.execMode === "auto-loop") {
        const loop = await api<AutonomousLoopRunRecord>("/api/orchestrator/autonomous-loop", {
          method: "POST",
          body: JSON.stringify({
            objective: input.text,
            maxIterations: 4,
            enableWebSearch,
            strategy,
            leadAgentId: agentId || undefined
          })
        });
        return { mode: input.execMode, loop };
      }

      if (input.execMode === "rl-superthink") {
        const rl = await api<RlThinkingEpisodeRecord>("/api/forge/rl-learn/run", {
          method: "POST",
          body: JSON.stringify({
            goal: input.text,
            laserFocus: "policy-generalization",
            horizons: 5,
            superpowers: [
              "rl-thinking",
              "self-reflection-laser",
              "fts5-hybrid-grounding",
              "aegis-guardrails",
              ...(enableWebSearch ? (["playwright-web-research"] as const) : [])
            ],
            distillSkill: true
          })
        });
        return { mode: input.execMode, rl };
      }

      if (input.execMode === "supermoe") {
        const experts: MoeExpertRole[] = ["architect", "code-auditor", "threat-analyst"];
        const moe = await api<MoeTeamRunRecord>("/api/moe/run", {
          method: "POST",
          body: JSON.stringify({
            objective: input.text,
            experts,
            reflectionRounds: 1,
            strategy,
            includeKnowledge: true
          })
        });
        return { mode: input.execMode, moe };
      }

      if (input.execMode === "web-search") {
        const search = await api<PlaywrightSearchResponse>("/api/web-search/playwright", {
          method: "POST",
          body: JSON.stringify({
            query: input.text,
            maxResults: 6,
            deepExtract: false
          })
        });
        return { mode: input.execMode, search };
      }

      const dispatch = await api<BifrostDispatchResponse>("/api/gateway/bifrost/dispatch", {
        method: "POST",
        body: JSON.stringify({
          prompt: input.text,
          strategy,
          agentId: agentId || undefined,
          includeKnowledge: true
        })
      });
      return { mode: input.execMode, dispatch };
    },
    onSuccess: (res, vars) => {
      setPrompt("");
      if (res.mode === "auto-loop" && res.loop) {
        appendTurnPair(vars.text, vars.execMode, {
          mode: vars.execMode,
          text: res.loop.finalSynthesis || "Autonomous execution completed.",
          meta: `Auto Loop · ${res.loop.iterationsCompleted} steps · ${res.loop.reflectionLogs.length} reflections · ${res.loop.totalLatencyMs} ms`,
          loopRun: res.loop
        });
        setComputerTab("plan");
        queryClient.invalidateQueries({ queryKey: ["autonomous-loops"] });
        queryClient.invalidateQueries({ queryKey: ["web-search-history"] });
      } else if (res.mode === "rl-superthink" && res.rl) {
        const stepLines = res.rl.steps
          .map((s) => `${s.stepIndex + 1}. [${s.phase} +${s.rewardDelta}] ${s.action}\n   ${s.evidence}`)
          .join("\n");
        appendTurnPair(vars.text, vars.execMode, {
          mode: vars.execMode,
          text: `${res.rl.policySummary}\n\n${stepLines}`,
          meta: `RL SuperThink · Reward ${res.rl.cumulativeReward} · ${res.rl.horizons} horizons · ${res.rl.totalLatencyMs} ms`,
          rlEpisode: res.rl
        });
        setComputerTab("plan");
        queryClient.invalidateQueries({ queryKey: ["forge-rl-episodes"] });
        queryClient.invalidateQueries({ queryKey: ["forge-skills"] });
      } else if (res.mode === "supermoe" && res.moe) {
        appendTurnPair(vars.text, vars.execMode, {
          mode: vars.execMode,
          text: res.moe.refinedSynthesis,
          meta: `SuperMoE · ${res.moe.experts.length} experts · ${res.moe.reflectionRounds} critique rounds · ${res.moe.totalLatencyMs} ms`,
          moeRun: res.moe
        });
        setComputerTab("reflection");
        queryClient.invalidateQueries({ queryKey: ["moe-runs"] });
      } else if (res.mode === "web-search" && res.search) {
        appendTurnPair(vars.text, vars.execMode, {
          mode: vars.execMode,
          text: res.search.summary || `Found ${res.search.results.length} sources for "${res.search.query}".`,
          meta: `Web Search · ${res.search.engine} · ${res.search.results.length} results · ${res.search.durationMs} ms`,
          webSearch: res.search
        });
        setComputerTab("sources");
        queryClient.invalidateQueries({ queryKey: ["web-search-history"] });
      } else if (res.dispatch) {
        appendTurnPair(vars.text, vars.execMode, {
          mode: vars.execMode,
          text: res.dispatch.output,
          meta: `BiFrost · ${res.dispatch.provider} / ${res.dispatch.model} · ${res.dispatch.knowledgeHits.length} FTS5 hits · ${res.dispatch.latencyMs} ms`,
          dispatchRes: res.dispatch
        });
        setComputerTab(res.dispatch.knowledgeHits.length > 0 ? "sources" : "stream");
      }
      queryClient.invalidateQueries({ queryKey: ["observability"] });
    }
  });

  const inspectedTurn: ChatTurn | undefined = useMemo(() => {
    if (inspectedTurnId) {
      const found = turns.find((t) => t.id === inspectedTurnId);
      if (found) return found;
    }
    return [...turns].reverse().find((t) => t.role === "assistant");
  }, [turns, inspectedTurnId]);

  const activeLoop =
    inspectedLoopOverride ??
    inspectedTurn?.loopRun ??
    (!inspectedTurn ? loopsQuery.data?.[0] : undefined);
  const activeRl = !inspectedLoopOverride ? inspectedTurn?.rlEpisode : undefined;
  const activeMoe = !inspectedLoopOverride ? inspectedTurn?.moeRun : undefined;
  const activeSearch = !inspectedLoopOverride ? inspectedTurn?.webSearch : undefined;
  const activeDispatch = !inspectedLoopOverride ? inspectedTurn?.dispatchRes : undefined;

  const liveReflections = useMemo(() => {
    const base: ReflectionLogEntry[] = activeLoop?.reflectionLogs ?? [];
    if (!runMutation.isPending) return base;
    const live = events
      .filter((e) => e.eventType === "orchestrator.reflection.logged")
      .map((e) => (e.payload as { log?: ReflectionLogEntry }).log)
      .filter((l): l is ReflectionLogEntry => Boolean(l));
    const map = new Map<string, ReflectionLogEntry>();
    for (const item of [...base, ...live]) map.set(item.id, item);
    return Array.from(map.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [activeLoop, events, runMutation.isPending]);

  const liveOrchestratorEvents = useMemo(
    () =>
      events.filter(
        (e) =>
          e.eventType.startsWith("orchestrator.") ||
          e.eventType.startsWith("web.search") ||
          e.eventType.startsWith("gateway.") ||
          e.eventType.startsWith("moe.") ||
          e.eventType.startsWith("forge.")
      ),
    [events]
  );

  const handleSubmit = (textOverride?: string, modeOverride?: ChatExecutionMode) => {
    const finalPrompt = (textOverride ?? prompt).trim();
    if (!finalPrompt || runMutation.isPending) return;
    runMutation.mutate({ text: finalPrompt, execMode: modeOverride ?? mode });
  };

  return (
    <div className="flex flex-col lg:flex-row h-full min-h-[calc(100vh-54px)] bg-[var(--bg-canvas)]">
      {/* Center All-in-One Chat Canvas */}
      <section className="flex-1 min-w-0 flex flex-col h-full">
        {/* Minimal Workspace Subbar */}
        <div className="h-12 px-5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4 shrink-0 bg-[var(--bg-chrome)]">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {inspectedLoopOverride ? inspectedLoopOverride.objective : activeSession?.title || "New Workspace Task"}
            </span>
            <span className="text-xs text-[var(--text-muted)] font-mono tabular-nums whitespace-nowrap shrink-0">
              {turns.length / 2} turns · {connected ? "SSE Connected" : "Connecting"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <ThemeSwitcher compact />
            <ExportBundleControls compact />
            <button
              type="button"
              onClick={() => toggleComputer()}
              aria-expanded={computerOpen}
              className="os-btn-secondary py-1.5 px-3 text-xs"
            >
              {computerOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
              {computerOpen ? "Hide Computer" : "Open Computer"}
            </button>
          </div>
        </div>

        {/* Conversation Viewport */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
          <div className="max-w-3xl mx-auto flex flex-col gap-6">
            {turns.length === 0 && !runMutation.isPending ? (
              <div className="py-10 sm:py-16 flex flex-col gap-8">
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-[var(--accent-primary)] m-0">All-in-One Autonomous Workspace</p>
                  <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)] m-0">
                    What can I orchestrate for you?
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)] max-w-xl m-0 leading-relaxed">
                    Run dynamic sub-agent plans, RL-Thinking Superintelligence rollouts, Playwright web research, or SuperMoE reviews from one unified prompt.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => {
                        setMode(item.mode);
                        setPrompt(item.prompt);
                      }}
                      className="text-left os-surface p-4 hover:border-[var(--accent-primary)] transition-colors cursor-pointer flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--text-primary)]">{item.title}</span>
                        <ChevronRight size={14} className="text-[var(--text-muted)] shrink-0" />
                      </div>
                      <span className="text-xs text-[var(--text-secondary)] leading-relaxed">{item.detail}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turns.map((turn) => {
                if (turn.role === "user") {
                  return (
                    <div key={turn.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] px-4 py-3 text-sm text-[var(--text-primary)] whitespace-pre-wrap">
                        {turn.text}
                      </div>
                    </div>
                  );
                }
                const isInspected = inspectedTurn?.id === turn.id && !inspectedLoopOverride;
                return (
                  <article key={turn.id} className="flex flex-col gap-2.5 pb-5 border-b border-[var(--border-hairline)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs text-[var(--text-secondary)] font-mono tabular-nums flex items-center gap-2">
                        <span className="font-semibold text-[var(--accent-primary)]">Sandwich OS</span>
                        {turn.meta && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{turn.meta}</span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => inspectTurn(turn.id)}
                        className={`text-xs px-2.5 py-1 rounded border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                          isInspected
                            ? "border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-primary)]"
                            : "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Monitor size={12} className="inline mr-1.5 -mt-0.5" />
                        {isInspected ? "Inspecting" : "Open in Computer"}
                      </button>
                    </div>
                    <div className="text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                      {turn.text}
                    </div>
                  </article>
                );
              })
            )}

            {runMutation.isPending && (
              <div className="os-surface p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <BrainCircuit size={16} className="text-[var(--accent-primary)]" />
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Executing {mode === "auto-loop" ? "autonomous planning loop" : mode === "rl-superthink" ? "RL-Thinking Superintelligence rollout" : mode === "supermoe" ? "SuperMoE deliberation" : mode === "web-search" ? "Playwright web search" : "BiFrost dispatch"}...
                    </span>
                    <span className="text-xs text-[var(--text-secondary)]">
                      Watch live step planning and self-reflection logs in the Computer pane.
                    </span>
                  </div>
                </div>
                <StatusTag status="RUNNING" />
              </div>
            )}

            {runMutation.isError && (
              <div role="alert" className="os-surface border-[#7f1d1d] bg-[#260e12] text-sm text-[#fca5a5]">
                Execution failed: {runMutation.error.message}
              </div>
            )}
          </div>
        </div>

        {/* Unified Manus-Style Prompt Composer */}
        <div className="px-4 sm:px-8 pb-5 pt-2 shrink-0 bg-[var(--bg-canvas)]">
          <form
            className="max-w-3xl mx-auto os-surface p-3 flex flex-col gap-3 border-[var(--border-strong)]"
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmit();
            }}
          >
            <textarea
              className="w-full bg-transparent border-0 text-sm text-[var(--text-primary)] resize-none focus:outline-none min-h-[62px] px-1"
              rows={2}
              placeholder="Assign a task, run RL-Thinking Superintelligence, or launch an autonomous sub-agent loop..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
              {/* Mode Switcher */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "auto-loop", label: "Auto Loop", Icon: BrainCircuit },
                  { id: "rl-superthink", label: "RL SuperThink", Icon: Sparkles },
                  { id: "fast-dispatch", label: "Fast Chat", Icon: Zap },
                  { id: "supermoe", label: "SuperMoE", Icon: ShieldCheck },
                  { id: "web-search", label: "Web Search", Icon: Globe }
                ].map(({ id, label, Icon }) => {
                  const active = mode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setMode(id as ChatExecutionMode)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer border whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? "bg-[var(--bg-active)] border-[var(--accent-primary)] text-[var(--text-primary)]"
                          : "bg-transparent border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Icon size={13} />
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Execution Controls + Send */}
              <div className="flex flex-wrap items-center gap-2">
                {(mode === "auto-loop" || mode === "rl-superthink") && (
                  <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer px-1.5">
                    <input
                      type="checkbox"
                      checked={enableWebSearch}
                      onChange={(e) => setEnableWebSearch(e.target.checked)}
                    />
                    Live Web
                  </label>
                )}

                {mode !== "web-search" && mode !== "rl-superthink" && (
                  <select
                    aria-label="Routing strategy"
                    className="os-select w-auto py-1 px-2 text-xs font-mono"
                    value={strategy}
                    onChange={(e) => setStrategy(e.target.value as GatewayRouteRecord["strategy"])}
                  >
                    <option value="auto-capability">Auto Capability</option>
                    <option value="local-first">Local-First</option>
                    <option value="lowest-latency">Lowest Latency</option>
                    <option value="failover-chain">Failover Chain</option>
                  </select>
                )}

                {(mode === "auto-loop" || mode === "fast-dispatch") && (
                  <select
                    aria-label="Target Omni Agent"
                    className="os-select w-auto max-w-[160px] py-1 px-2 text-xs"
                    value={agentId}
                    onChange={(e) => setAgentId(e.target.value)}
                  >
                    <option value="">Auto Select Agent</option>
                    {agentsQuery.data?.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="submit"
                  aria-label="Send prompt"
                  disabled={runMutation.isPending || !prompt.trim()}
                  className="os-btn-primary py-1.5 px-3.5 text-xs"
                >
                  <ArrowUp size={14} />
                  {runMutation.isPending ? "Running" : "Run"}
                </button>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* Collapsible Manus-Style Right "Sandwich Computer" Pane */}
      {computerOpen && (
        <aside
          aria-label="Sandwich Execution Computer"
          className="w-full lg:w-[420px] xl:w-[460px] shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--border-hairline)] bg-[var(--bg-chrome)] flex flex-col h-full overflow-hidden"
        >
          <div className="h-12 px-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Monitor size={15} className="text-[var(--accent-primary)]" />
              <span>Sandwich Computer</span>
            </div>
            <div className="flex items-center gap-2">
              {activeLoop && <StatusTag status={activeLoop.status} />}
              {activeRl && <StatusTag status="COMPLETED" />}
              <button
                type="button"
                aria-label="Collapse computer pane"
                onClick={() => toggleComputer(false)}
                className="p-1.5 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-0 bg-transparent cursor-pointer"
              >
                <PanelRightClose size={15} />
              </button>
            </div>
          </div>

          {/* Computer Inspector Tabs */}
          <div className="px-3 py-2 border-b border-[var(--border-hairline)] flex items-center gap-1 overflow-x-auto shrink-0">
            {[
              { id: "plan", label: "Plan & Steps" },
              { id: "reflection", label: "Reflection" },
              { id: "sources", label: "Browser & Hits" },
              { id: "stream", label: "Live Stream" }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setComputerTab(tab.id as ComputerTab)}
                className={`px-2.5 py-1 rounded text-xs font-medium border-0 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  computerTab === tab.id
                    ? "bg-[var(--bg-active)] text-[var(--text-primary)]"
                    : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Computer Tab Body */}
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
            {computerTab === "plan" && (
              <>
                {activeRl ? (
                  <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
                    <div className="pb-3 flex flex-col gap-1">
                      <span className="text-xs text-[var(--text-muted)]">RL-Thinking Superintelligence</span>
                      <p className="text-xs text-[var(--text-primary)] m-0 leading-relaxed">{activeRl.goal}</p>
                      <span className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
                        Reward {activeRl.cumulativeReward.toFixed(3)} · Laser {activeRl.laserFocus} · {activeRl.horizons} horizons
                      </span>
                      {activeRl.distilledSkillName && (
                        <span className="text-[11px] font-mono text-[var(--accent-primary)]">
                          Distilled Skill: {activeRl.distilledSkillName}
                        </span>
                      )}
                    </div>
                    {activeRl.steps.map((step) => (
                      <div key={step.stepIndex} className="py-3 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold font-mono text-[var(--text-primary)]">
                            0{step.stepIndex + 1}. {step.phase}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-[var(--accent-primary)]">
                            +{step.rewardDelta} (Σ {step.cumulativeReward})
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-primary)] m-0">{step.action}</p>
                        <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">{step.evidence}</p>
                      </div>
                    ))}
                  </div>
                ) : activeLoop ? (
                  <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
                    <div className="pb-3 flex flex-col gap-1">
                      <span className="text-xs text-[var(--text-muted)]">Objective</span>
                      <p className="text-xs text-[var(--text-primary)] m-0 leading-relaxed">{activeLoop.objective}</p>
                      <span className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
                        {activeLoop.iterationsCompleted}/{activeLoop.maxIterations} steps · {activeLoop.replanCount} replans · {activeLoop.totalLatencyMs} ms
                      </span>
                    </div>
                    {activeLoop.plan.map((step) => (
                      <div key={`${step.stepIndex}-${step.title}`} className="py-3 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            0{step.stepIndex + 1}. {step.title}
                          </span>
                          <StatusTag status={step.status} />
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
                          {step.subAgentName} · {step.toolHint} · {step.durationMs} ms
                        </div>
                        {step.output && (
                          <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed whitespace-pre-wrap">
                            {step.output}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : activeMoe ? (
                  <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
                    {activeMoe.contributions.map((c) => (
                      <div key={c.expert} className="py-3 flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">{c.label}</span>
                          <span className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">{c.latencyMs} ms</span>
                        </div>
                        <span className="text-[11px] font-mono text-[var(--text-muted)]">
                          {c.providerUsed} / {c.modelUsed}
                        </span>
                        <p className="text-xs text-[var(--text-secondary)] m-0 whitespace-pre-wrap leading-relaxed">{c.analysis}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-8 text-center flex flex-col items-center gap-2 text-[var(--text-muted)]">
                    <Bot size={20} />
                    <p className="text-xs m-0 max-w-xs">
                      Run an Auto Loop, RL SuperThink, or SuperMoE prompt to inspect execution steps here.
                    </p>
                  </div>
                )}
              </>
            )}

            {computerTab === "reflection" && (
              <>
                {activeRl ? (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">Policy Synthesis & Laser Critique</span>
                    <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">{activeRl.policySummary}</p>
                    {activeRl.steps
                      .filter((s) => s.phase === "CRITIQUE" || s.phase === "DISTILL")
                      .map((s) => (
                        <div key={s.stepIndex} className="pt-2 border-t border-[var(--border-hairline)] flex flex-col gap-1">
                          <span className="text-xs font-mono text-[var(--accent-primary)]">{s.phase} · Confidence {Math.round(s.confidence * 100)}%</span>
                          <p className="text-xs text-[var(--text-secondary)] m-0">{s.evidence}</p>
                        </div>
                      ))}
                  </div>
                ) : liveReflections.length > 0 ? (
                  <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
                    {liveReflections.map((entry) => (
                      <div key={entry.id} className="py-3 flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)] font-mono">
                            {entry.phase} · {entry.agentName}
                          </span>
                          <StatusTag status={entry.decision} />
                        </div>
                        <p className="text-xs text-[var(--text-primary)] m-0 leading-relaxed">{entry.observation}</p>
                        <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">{entry.critique}</p>
                        <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                          Confidence {Math.round(entry.confidenceScore * 100)}% · {new Date(entry.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : activeMoe ? (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">Self-Reflection Critique</span>
                    <p className="text-xs text-[var(--text-secondary)] m-0 whitespace-pre-wrap leading-relaxed">{activeMoe.critique}</p>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)] py-6 text-center m-0">
                    No reflection logs yet. Execute an Auto Loop, RL SuperThink, or SuperMoE task to view self-critique reasoning.
                  </p>
                )}
              </>
            )}

            {computerTab === "sources" && (
              <>
                {activeSearch ? (
                  <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
                    <div className="pb-2 text-xs font-mono text-[var(--text-secondary)] tabular-nums">
                      Engine: {activeSearch.engine} · {activeSearch.results.length} hits · {activeSearch.durationMs} ms
                    </div>
                    {activeSearch.results.map((hit, idx) => (
                      <div key={`${hit.url}-${idx}`} className="py-3 flex flex-col gap-1">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">{hit.title}</span>
                        <span className="text-[11px] font-mono text-[var(--text-muted)]">{getHostname(hit.url)}</span>
                        <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">{hit.snippet}</p>
                        {isSafeHttpsUrl(hit.url) && (
                          <a
                            href={hit.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            referrerPolicy="no-referrer"
                            className="inline-flex items-center gap-1 text-xs text-[var(--accent-primary)] no-underline hover:underline mt-0.5"
                          >
                            Open source <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                ) : activeDispatch && activeDispatch.knowledgeHits.length > 0 ? (
                  <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
                    {activeDispatch.knowledgeHits.map((hit) => (
                      <div key={hit.documentId} className="py-3 flex flex-col gap-1">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">{hit.title}</span>
                        <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">{hit.excerpt}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)] py-6 text-center m-0">
                    Run a Playwright Web Search or BiFrost knowledge-grounded prompt to inspect live sources.
                  </p>
                )}
              </>
            )}

            {computerTab === "stream" && (
              <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
                <div className="pb-2 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1.5">
                    <Radio size={13} className={connected ? "text-[#4ade80]" : "text-[var(--text-secondary)]"} />
                    {connected ? "SSE Stream Live" : "Connecting..."}
                  </span>
                  <span className="font-mono tabular-nums">{liveOrchestratorEvents.length} events</span>
                </div>
                {liveOrchestratorEvents.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-6 text-center m-0">
                    Waiting for live orchestration, Forge RL, gateway, or web search events.
                  </p>
                ) : (
                  liveOrchestratorEvents.map((evt) => (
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
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
