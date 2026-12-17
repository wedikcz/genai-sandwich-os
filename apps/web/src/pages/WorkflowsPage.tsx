import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AutonomousLoopRunRecord,
  GatewayRouteRecord,
  ReflectionLogEntry,
  WorkflowDefinitionRecord,
  WorkflowRunRecord
} from "@genai-sandwich/contracts";
import { BrainCircuit, Play, Plus, RefreshCw } from "lucide-react";
import { api, useOsEventStream } from "../lib/api";
import { StatusTag } from "../components/StatusTag";

export function WorkflowsPage() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"autonomous" | "static">("autonomous");
  const { events, connected } = useOsEventStream(40);

  // Autonomous Sub-Agent Loop state
  const [loopObjective, setLoopObjective] = useState(
    "Research latest Model Context Protocol 2025 security best practices via Playwright web search, inspect SQLite contracts, and produce a verified defensive action plan."
  );
  const [maxIterations, setMaxIterations] = useState(4);
  const [enableWebSearch, setEnableWebSearch] = useState(true);
  const [strategy, setStrategy] = useState<GatewayRouteRecord["strategy"]>("auto-capability");
  const [selectedLoopId, setSelectedLoopId] = useState<string | null>(null);

  // 7-Phase Static Pipeline state
  const [name, setName] = useState("");
  const [stepsText, setStepsText] = useState("PLAN, ROUTE, EXECUTE, VERIFY, CRITIQUE, REFINE, FINALIZE");
  const [objective, setObjective] = useState("");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [confirmCancelRunId, setConfirmCancelRunId] = useState<string | null>(null);

  const loopsQuery = useQuery({
    queryKey: ["autonomous-loops"],
    queryFn: () => api<AutonomousLoopRunRecord[]>("/api/orchestrator/loops")
  });
  const workflowsQuery = useQuery({
    queryKey: ["workflows"],
    queryFn: () => api<WorkflowDefinitionRecord[]>("/api/workflows")
  });
  const runsQuery = useQuery({
    queryKey: ["runs"],
    queryFn: () => api<WorkflowRunRecord[]>("/api/runs")
  });

  const runAutonomousLoop = useMutation({
    mutationFn: () =>
      api<AutonomousLoopRunRecord>("/api/orchestrator/autonomous-loop", {
        method: "POST",
        body: JSON.stringify({
          objective: loopObjective.trim(),
          maxIterations,
          enableWebSearch,
          strategy
        })
      }),
    onSuccess: (loop) => {
      setSelectedLoopId(loop.id);
      queryClient.invalidateQueries({ queryKey: ["autonomous-loops"] });
      queryClient.invalidateQueries({ queryKey: ["web-search-history"] });
      queryClient.invalidateQueries({ queryKey: ["audit"] });
    }
  });

  const createWorkflow = useMutation({
    mutationFn: () =>
      api<WorkflowDefinitionRecord>("/api/workflows", {
        method: "POST",
        body: JSON.stringify({
          name,
          steps: stepsText.split(",").map((s) => s.trim()).filter(Boolean)
        })
      }),
    onSuccess: () => {
      setName("");
      queryClient.invalidateQueries({ queryKey: ["workflows"] });
    }
  });

  const startRun = useMutation({
    mutationFn: ({ workflowId, autoExecute }: { workflowId: string; autoExecute: boolean }) =>
      api<WorkflowRunRecord>("/api/runs", {
        method: "POST",
        body: JSON.stringify({
          workflowId,
          objective: objective.trim() || undefined,
          autoExecute
        })
      }),
    onSuccess: (run) => {
      setSelectedRunId(run.id);
      queryClient.invalidateQueries({ queryKey: ["runs"] });
      queryClient.invalidateQueries({ queryKey: ["audit"] });
    }
  });

  const executeRun = useMutation({
    mutationFn: (id: string) =>
      api<WorkflowRunRecord>(`/api/runs/${id}/execute`, {
        method: "POST",
        body: JSON.stringify({ objective: objective.trim() || undefined })
      }),
    onSuccess: (run) => {
      setSelectedRunId(run.id);
      queryClient.invalidateQueries({ queryKey: ["runs"] });
      queryClient.invalidateQueries({ queryKey: ["audit"] });
    }
  });

  const updateRunState = useMutation({
    mutationFn: ({ id, state }: { id: string; state: "PAUSED" | "PREPARING" | "CANCELLED" }) =>
      api<WorkflowRunRecord>(`/api/runs/${id}`, { method: "PATCH", body: JSON.stringify({ state }) }),
    onSuccess: () => {
      setConfirmCancelRunId(null);
      queryClient.invalidateQueries({ queryKey: ["runs"] });
      queryClient.invalidateQueries({ queryKey: ["audit"] });
    }
  });

  const activeLoop = loopsQuery.data?.find((l) => l.id === selectedLoopId) ?? loopsQuery.data?.[0];
  const activeRun = runsQuery.data?.find((r) => r.id === selectedRunId) ?? runsQuery.data?.[0];

  const liveReflectionFeed = useMemo(() => {
    const persisted = activeLoop?.reflectionLogs ?? [];
    const fromSse: ReflectionLogEntry[] = [];
    for (const evt of events) {
      if (evt.eventType === "orchestrator.reflection.logged") {
        const payload = evt.payload as { loopId?: string; log?: ReflectionLogEntry };
        if (payload.log && (!activeLoop || !payload.loopId || payload.loopId === activeLoop.id || runAutonomousLoop.isPending)) {
          fromSse.push(payload.log);
        }
      }
    }
    const mergedMap = new Map<string, ReflectionLogEntry>();
    for (const entry of [...persisted, ...fromSse]) {
      mergedMap.set(entry.id, entry);
    }
    return Array.from(mergedMap.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [activeLoop, events, runAutonomousLoop.isPending]);

  const liveStepEvents = useMemo(
    () =>
      events.filter(
        (evt) =>
          evt.eventType === "orchestrator.loop.started" ||
          evt.eventType === "orchestrator.loop.step" ||
          evt.eventType === "orchestrator.loop.completed"
      ),
    [events]
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6c7a93] mb-1">
            Dynamic Sub-Agent Planning · Real-Time Reflection Logs · 7-Phase Pipelines
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#edf2f9] m-0">Autonomous Orchestrator</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-xs text-[#9aa7bd] tabular-nums">
            {loopsQuery.data?.length ?? 0} autonomous loops · {runsQuery.data?.length ?? 0} pipelines ·{" "}
            {connected ? "SSE Live" : "SSE Reconnecting"}
          </span>
          <div className="flex items-center gap-1 p-1 bg-[#0b101b] border border-[#1e2738] rounded-lg">
            <button
              type="button"
              onClick={() => setMode("autonomous")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer whitespace-nowrap shrink-0 ${
                mode === "autonomous" ? "bg-[#1e293b] text-white" : "bg-transparent text-[#9aa7bd]"
              }`}
            >
              Autonomous Sub-Agent Loop
            </button>
            <button
              type="button"
              onClick={() => setMode("static")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer whitespace-nowrap shrink-0 ${
                mode === "static" ? "bg-[#1e293b] text-white" : "bg-transparent text-[#9aa7bd]"
              }`}
            >
              7-Phase Static Pipelines
            </button>
          </div>
        </div>
      </div>

      {mode === "autonomous" && (
        <div className="flex flex-col gap-5">
          <section className="os-surface flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
                  <BrainCircuit size={16} className="text-[#34d399]" /> Launch Autonomous Sub-Agent Loop
                </h2>
                <p className="text-xs text-[#9aa7bd] mt-0.5 mb-0">
                  Dynamically plans sub-agent steps, invokes Playwright web search / FTS5 / SQLite / Aegis tools, reflects after each iteration, and replans when gaps appear.
                </p>
              </div>
              {runAutonomousLoop.isPending && <StatusTag status="RUNNING" />}
            </div>

            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (loopObjective.trim()) runAutonomousLoop.mutate();
              }}
            >
              <textarea
                className="os-textarea"
                rows={3}
                value={loopObjective}
                onChange={(e) => setLoopObjective(e.target.value)}
                placeholder="Describe an autonomous multi-step objective..."
                required
              />
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-xs text-[#9aa7bd]">
                    Max Iterations
                    <select
                      className="os-select w-auto font-mono text-xs"
                      value={maxIterations}
                      onChange={(e) => setMaxIterations(Number(e.target.value))}
                    >
                      <option value={2}>2 steps</option>
                      <option value={3}>3 steps</option>
                      <option value={4}>4 steps</option>
                      <option value={5}>5 steps</option>
                      <option value={6}>6 steps</option>
                    </select>
                  </label>

                  <label className="flex items-center gap-2 text-xs text-[#9aa7bd]">
                    Routing
                    <select
                      className="os-select w-auto font-mono text-xs"
                      value={strategy}
                      onChange={(e) => setStrategy(e.target.value as GatewayRouteRecord["strategy"])}
                    >
                      <option value="auto-capability">auto-capability</option>
                      <option value="local-first">local-first</option>
                      <option value="lowest-latency">lowest-latency</option>
                      <option value="failover-chain">failover-chain</option>
                    </select>
                  </label>

                  <label className="flex items-center gap-2 text-xs text-[#edf2f9] cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-auto"
                      checked={enableWebSearch}
                      onChange={(e) => setEnableWebSearch(e.target.checked)}
                    />
                    Enable Playwright Web Search Tool
                  </label>
                </div>

                <button className="os-btn-primary" disabled={runAutonomousLoop.isPending || !loopObjective.trim()}>
                  <Play size={14} /> {runAutonomousLoop.isPending ? "Orchestrating Loop..." : "Start Autonomous Loop"}
                </button>
              </div>
            </form>
            {runAutonomousLoop.isError && (
              <p role="alert" className="text-xs text-[#f87171] m-0">
                {runAutonomousLoop.error.message}
              </p>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            {/* History of Autonomous Loops */}
            <section className="os-surface flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[#edf2f9] m-0">Autonomous Runs</h2>
                <button
                  type="button"
                  className="os-btn-secondary text-xs py-1 px-2.5"
                  onClick={() => queryClient.invalidateQueries({ queryKey: ["autonomous-loops"] })}
                >
                  <RefreshCw size={12} /> Refresh
                </button>
              </div>
              <div className="divide-y divide-[#1e2738] max-h-[520px] overflow-y-auto">
                {loopsQuery.data?.length === 0 && (
                  <p className="text-xs text-[#6c7a93] py-4 m-0">No autonomous loops executed yet.</p>
                )}
                {loopsQuery.data?.map((loop) => (
                  <div
                    key={loop.id}
                    onClick={() => setSelectedLoopId(loop.id)}
                    className={`py-3 px-2.5 rounded cursor-pointer flex flex-col gap-1 ${
                      activeLoop?.id === loop.id ? "bg-[#141c2c]" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono text-[#6c7a93] tabular-nums">
                        {loop.id.slice(0, 8)} · {loop.iterationsCompleted}/{loop.maxIterations} steps
                      </span>
                      <StatusTag status={loop.status} />
                    </div>
                    <div className="text-xs font-medium text-[#edf2f9] line-clamp-2">{loop.objective}</div>
                    <div className="text-[11px] font-mono text-[#9aa7bd] tabular-nums">
                      {loop.replanCount} replans · {loop.reflectionLogs.length} reflections · {loop.totalLatencyMs} ms
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Dynamic Step Plan & Execution Output */}
            <section className="os-surface flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[#edf2f9] m-0">Dynamic Step Plan</h2>
                {activeLoop && <StatusTag status={activeLoop.status} />}
              </div>
              {!activeLoop ? (
                <p className="text-xs text-[#6c7a93] m-0">Launch or select an autonomous loop to inspect its dynamic plan.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="text-xs font-mono text-[#9aa7bd] tabular-nums">
                    {activeLoop.plan.length} planned steps · strategy: {activeLoop.strategy} · web search:{" "}
                    {activeLoop.enableWebSearch ? "enabled" : "disabled"}
                  </div>
                  <div className="flex flex-col divide-y divide-[#1e2738]">
                    {activeLoop.plan.map((step) => (
                      <div key={`${step.stepIndex}-${step.title}`} className="py-3 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#edf2f9]">
                            0{step.stepIndex + 1}. {step.title}
                          </span>
                          <StatusTag status={step.status} />
                        </div>
                        <div className="text-[11px] font-mono text-[#9aa7bd] tabular-nums">
                          {step.subAgentName} · tool: {step.toolHint} · {step.durationMs} ms
                        </div>
                        <p className="text-xs text-[#6c7a93] m-0">{step.rationale}</p>
                        {step.output && (
                          <pre className="text-xs font-mono bg-[#080c14] border border-[#1e2738] rounded p-2.5 whitespace-pre-wrap text-[#dfe7f3] max-h-48 overflow-y-auto m-0">
                            {step.output}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                  {activeLoop.finalSynthesis && (
                    <div className="border-t border-[#1e2738] pt-3 flex flex-col gap-1.5">
                      <span className="text-xs font-semibold text-[#34d399]">Final Converged Synthesis</span>
                      <pre className="text-xs font-mono bg-[#080c14] border border-[#1e2738] rounded p-2.5 whitespace-pre-wrap text-[#dfe7f3] max-h-56 overflow-y-auto m-0">
                        {activeLoop.finalSynthesis}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Real-Time Reflection Logs */}
            <section className="os-surface flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[#edf2f9] m-0">Real-Time Reflection Logs</h2>
                <StatusTag status={connected ? "READY" : "PREPARING"} />
              </div>

              {liveStepEvents.length > 0 && (
                <div className="bg-[#080c14] border border-[#1e2738] rounded p-2.5 flex flex-col gap-1 max-h-32 overflow-y-auto">
                  <span className="text-[11px] font-mono text-[#6c7a93]">Live SSE Orchestrator Stream</span>
                  {liveStepEvents.slice(0, 6).map((evt) => (
                    <div key={evt.id} className="text-[11px] font-mono text-[#9aa7bd] truncate tabular-nums">
                      {new Date(evt.timestamp).toLocaleTimeString()} · {evt.eventType} · {JSON.stringify(evt.payload)}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-col divide-y divide-[#1e2738] max-h-[540px] overflow-y-auto">
                {liveReflectionFeed.length === 0 && (
                  <p className="text-xs text-[#6c7a93] py-4 m-0">
                    Reflection logs appear here in real time during planning, step evaluation, replanning, and convergence.
                  </p>
                )}
                {liveReflectionFeed.map((log) => (
                  <div key={log.id} className="py-3 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#edf2f9] tabular-nums">
                        {log.phase} · step {log.stepIndex + 1} · {Math.round(log.confidenceScore * 100)}%
                      </span>
                      <StatusTag status={log.decision} />
                    </div>
                    <div className="text-[11px] font-mono text-[#9aa7bd]">
                      {log.agentName} · {new Date(log.createdAt).toLocaleTimeString()}
                    </div>
                    <p className="text-xs text-[#dfe7f3] m-0">{log.observation}</p>
                    <p className="text-xs text-[#9aa7bd] m-0">{log.critique}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {mode === "static" && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <form
              className="os-surface flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                createWorkflow.mutate();
              }}
            >
              <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
                <Plus size={16} /> Define Workflow
              </h2>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
                Workflow Name
                <input
                  className="os-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Autonomous Repo Audit"
                  required
                />
              </label>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
                Ordered Phases
                <input
                  className="os-input font-mono text-xs"
                  value={stepsText}
                  onChange={(e) => setStepsText(e.target.value)}
                />
              </label>
              <button className="os-btn-primary" disabled={createWorkflow.isPending || !name.trim()}>
                {createWorkflow.isPending ? "Saving..." : "Save Workflow"}
              </button>
              {createWorkflow.isError && (
                <p role="alert" className="text-xs text-[#f87171] m-0">
                  {createWorkflow.error.message}
                </p>
              )}
            </form>

            <section className="lg:col-span-2 os-surface flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-[#edf2f9] m-0">Workflow Definitions & Launch</h2>
              </div>
              <input
                className="os-input"
                placeholder="Run objective (passed to Planner, Researcher, Architect, and Critic agents)..."
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
              />
              <div className="divide-y divide-[#1e2738]">
                {workflowsQuery.data?.length === 0 && (
                  <p className="text-xs text-[#6c7a93] py-4 m-0">No workflows defined yet. Create a 7-phase workflow on the left.</p>
                )}
                {workflowsQuery.data?.map((wf) => (
                  <div key={wf.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#edf2f9]">{wf.name}</div>
                      <div className="text-xs font-mono text-[#6c7a93]">
                        {(JSON.parse(wf.definition) as { steps: string[] }).steps.join(" -> ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="os-btn-secondary text-xs py-1.5 px-3"
                        disabled={startRun.isPending}
                        onClick={() => startRun.mutate({ workflowId: wf.id, autoExecute: false })}
                      >
                        Prepare Only
                      </button>
                      <button
                        type="button"
                        className="os-btn-primary text-xs py-1.5 px-3"
                        disabled={startRun.isPending}
                        onClick={() => startRun.mutate({ workflowId: wf.id, autoExecute: true })}
                      >
                        <Play size={13} /> Execute Pipeline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {startRun.isError && (
                <p role="alert" className="text-xs text-[#f87171] m-0">
                  {startRun.error.message}
                </p>
              )}
            </section>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <section className="os-surface flex flex-col gap-3">
              <h2 className="text-base font-semibold text-[#edf2f9] m-0">Execution Runs</h2>
              <div className="divide-y divide-[#1e2738]">
                {runsQuery.data?.length === 0 && (
                  <p className="text-xs text-[#6c7a93] py-4 m-0">No workflow runs recorded.</p>
                )}
                {runsQuery.data?.map((run) => (
                  <div
                    key={run.id}
                    onClick={() => setSelectedRunId(run.id)}
                    className={`py-3 px-2 rounded cursor-pointer flex flex-wrap items-center justify-between gap-2 ${
                      activeRun?.id === run.id ? "bg-[#141c2c]" : ""
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-[#edf2f9]">{run.workflow_name ?? "Workflow"}</span>
                        <StatusTag status={run.state} />
                      </div>
                      <div className="text-xs font-mono text-[#6c7a93] mt-0.5 tabular-nums">
                        {run.id.slice(0, 8)} · {run.execution_mode ?? "unexecuted"} ·{" "}
                        {new Date(run.created_at).toLocaleTimeString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      {["PREPARING", "PAUSED"].includes(run.state) && (
                        <button
                          type="button"
                          className="os-btn-primary text-xs py-1 px-2.5"
                          disabled={executeRun.isPending}
                          onClick={() => executeRun.mutate(run.id)}
                        >
                          Run
                        </button>
                      )}
                      {run.state === "PREPARING" && (
                        <button
                          type="button"
                          className="os-btn-secondary text-xs py-1 px-2.5"
                          onClick={() => updateRunState.mutate({ id: run.id, state: "PAUSED" })}
                        >
                          Pause
                        </button>
                      )}
                      {["PREPARING", "PAUSED"].includes(run.state) &&
                        (confirmCancelRunId === run.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              className="os-btn-danger text-xs py-1 px-2"
                              onClick={() => updateRunState.mutate({ id: run.id, state: "CANCELLED" })}
                            >
                              Confirm Cancel
                            </button>
                            <button
                              type="button"
                              className="os-btn-secondary text-xs py-1 px-2"
                              onClick={() => setConfirmCancelRunId(null)}
                            >
                              Keep
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="os-btn-danger"
                            onClick={() => setConfirmCancelRunId(run.id)}
                          >
                            Cancel
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="os-surface flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[#edf2f9] m-0">Phase Trace Inspector</h2>
                {activeRun && <StatusTag status={activeRun.state} />}
              </div>
              {!activeRun ? (
                <p className="text-xs text-[#6c7a93] m-0">Select or run a workflow to inspect phase outputs.</p>
              ) : (
                <div className="flex flex-col divide-y divide-[#1e2738]">
                  {(activeRun.steps ?? []).map((step) => (
                    <div key={step.id} className="py-3 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[#edf2f9]">
                          0{step.step_order + 1}. {step.phase}
                        </span>
                        <div className="flex items-center gap-2">
                          {step.model_used && <span className="font-mono text-[11px] text-[#9aa7bd]">{step.model_used}</span>}
                          <StatusTag status={step.state} />
                        </div>
                      </div>
                      {step.output && (
                        <pre className="text-xs font-mono bg-[#080c14] border border-[#1e2738] rounded p-2.5 whitespace-pre-wrap text-[#dfe7f3] m-0">
                          {step.output}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
