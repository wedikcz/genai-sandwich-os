import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentAutonomyLevel, AgentModality, AgentProfile, AgentTaskRecord, McpServerRecord, ModelRecord, ModelTaskType } from "@genai-sandwich/contracts";
import { Play, Plus, Settings2, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { StatusTag } from "../components/StatusTag";

const ALL_MODALITIES: AgentModality[] = ["text", "code", "vision", "audio", "tool-use", "web", "memory"];

export function AgentsPage() {
  const queryClient = useQueryClient();
  const [selectedAgentId, setSelectedAgentId] = useState<string>("");
  const [prompt, setPrompt] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create form state
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [description, setDescription] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [preferredTask, setPreferredTask] = useState<ModelTaskType>("coding");
  const [autonomyLevel, setAutonomyLevel] = useState<AgentAutonomyLevel>("semi-autonomous");
  const [modalities, setModalities] = useState<AgentModality[]>(["text", "code", "tool-use"]);
  const [selectedMcpSlugs, setSelectedMcpSlugs] = useState<string[]>(["mcp-knowledge-fts"]);
  const [autoSelectModel, setAutoSelectModel] = useState(true);
  const [assignedModelId, setAssignedModelId] = useState("");

  const agentsQuery = useQuery({ queryKey: ["agents"], queryFn: () => api<AgentProfile[]>("/api/agents") });
  const tasksQuery = useQuery({ queryKey: ["agent-tasks"], queryFn: () => api<AgentTaskRecord[]>("/api/agents/tasks?limit=25") });
  const mcpQuery = useQuery({ queryKey: ["mcp-servers"], queryFn: () => api<McpServerRecord[]>("/api/mcp/servers") });
  const modelsQuery = useQuery({ queryKey: ["models"], queryFn: () => api<ModelRecord[]>("/api/models") });

  const activeAgent = agentsQuery.data?.find((a) => a.id === selectedAgentId) ?? agentsQuery.data?.[0];

  const executeTask = useMutation({
    mutationFn: () =>
      api<AgentTaskRecord>(`/api/agents/${activeAgent!.id}/execute`, {
        method: "POST",
        body: JSON.stringify({ prompt })
      }),
    onSuccess: () => {
      setPrompt("");
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.invalidateQueries({ queryKey: ["agent-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["memory"] });
    }
  });

  const createAgent = useMutation({
    mutationFn: () => {
      const boundModel = modelsQuery.data?.find((m) => m.id === assignedModelId);
      return api<AgentProfile>("/api/agents", {
        method: "POST",
        body: JSON.stringify({
          name,
          role,
          description,
          systemPrompt: systemPrompt || undefined,
          preferredTask,
          autonomyLevel,
          modalities,
          mcpServerIds: selectedMcpSlugs,
          autoSelectModel,
          assignedModelId: autoSelectModel ? null : (boundModel?.id ?? null),
          assignedModelName: autoSelectModel ? null : (boundModel?.name ?? null)
        })
      });
    },
    onSuccess: (created) => {
      setName("");
      setRole("");
      setDescription("");
      setSystemPrompt("");
      setSelectedAgentId(created.id);
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const deleteAgent = useMutation({
    mutationFn: (id: string) => api(`/api/agents/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const updateAgent = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api<AgentProfile>(`/api/agents/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch)
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const toggleModality = (mod: AgentModality) => {
    setModalities((prev) => (prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod]));
  };

  const toggleMcp = (slug: string) => {
    setSelectedMcpSlugs((prev) => (prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]));
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6c7a93] mb-1">Omni Multi-Modular Agent Mesh</p>
          <h1 className="text-2xl font-bold tracking-tight text-[#edf2f9] m-0">Agents & Orchestrator</h1>
        </div>
        <span className="font-mono text-xs text-[#9aa7bd] tabular-nums">
          {agentsQuery.data?.length ?? 0} agents · {tasksQuery.data?.length ?? 0} recent tasks
        </span>
      </div>

      {/* Autonomous Execution Console */}
      <section className="os-surface flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#edf2f9] m-0">Autonomous Agent Task Runner</h2>
            <p className="text-xs text-[#9aa7bd] mt-0.5 mb-0">
              Select an Omni agent, auto-route the best model, run bound MCP tools, and persist episodic memory.
            </p>
          </div>
          {activeAgent && (
            <div className="text-xs text-[#9aa7bd] font-mono">
              {activeAgent.autonomyLevel} · {activeAgent.autoSelectModel ? "auto-select model" : activeAgent.assignedModelName || "manual"}
            </div>
          )}
        </div>

        <form
          className="grid grid-cols-1 md:grid-cols-4 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (activeAgent && prompt.trim()) executeTask.mutate();
          }}
        >
          <select
            aria-label="Target Omni Agent"
            className="os-select"
            value={activeAgent?.id ?? ""}
            onChange={(e) => setSelectedAgentId(e.target.value)}
          >
            {agentsQuery.data?.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name} ({agent.preferredTask})
              </option>
            ))}
          </select>
          <input
            className="os-input md:col-span-2"
            placeholder="Describe objective or technical task for this agent..."
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            required
          />
          <button className="os-btn-primary" disabled={executeTask.isPending || !activeAgent || !prompt.trim()}>
            <Play size={14} /> {executeTask.isPending ? "Executing..." : "Run Agent Task"}
          </button>
        </form>

        {executeTask.isError && <p role="alert" className="text-sm text-[#f87171] m-0">{executeTask.error.message}</p>}

        {executeTask.data && (
          <div className="border-t border-[#1e2738] pt-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#9aa7bd]">
              <span>
                {executeTask.data.agentName} · {executeTask.data.providerUsed} · {executeTask.data.modelUsed}
              </span>
              <span>{executeTask.data.latencyMs} ms · ~{executeTask.data.tokensEstimated} tokens</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {executeTask.data.stepsTrace.map((step, i) => (
                <div key={i} className="bg-[#080c14] border border-[#1e2738] rounded-md p-3">
                  <div className="flex items-center justify-between text-xs font-mono text-[#edf2f9] mb-1">
                    <span>{step.phase}</span>
                    <span className="text-[#6c7a93]">{step.durationMs} ms</span>
                  </div>
                  <p className="text-xs text-[#9aa7bd] m-0">{step.detail}</p>
                </div>
              ))}
            </div>
            <pre className="text-xs font-mono bg-[#080c14] border border-[#1e2738] rounded-md p-3 whitespace-pre-wrap text-[#dfe7f3] m-0">
              {executeTask.data.output}
            </pre>
          </div>
        )}

        {activeAgent && (
          <div className="border-t border-[#1e2738] pt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#9aa7bd]">
              <Settings2 size={14} className="text-[#34d399]" />
              <span className="font-medium text-[#edf2f9]">Runtime Controls for {activeAgent.name}:</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Agent status"
                className="os-select w-auto text-xs py-1"
                value={activeAgent.status}
                onChange={(e) => updateAgent.mutate({ id: activeAgent.id, patch: { status: e.target.value } })}
              >
                <option value="READY">READY</option>
                <option value="PAUSED">PAUSED</option>
                <option value="IDLE">IDLE</option>
              </select>
              <select
                aria-label="Agent autonomy level"
                className="os-select w-auto text-xs py-1"
                value={activeAgent.autonomyLevel}
                onChange={(e) => updateAgent.mutate({ id: activeAgent.id, patch: { autonomyLevel: e.target.value } })}
              >
                <option value="supervised">supervised</option>
                <option value="semi-autonomous">semi-autonomous</option>
                <option value="autonomous">autonomous</option>
              </select>
              <select
                aria-label="Agent model binding"
                className="os-select w-auto text-xs py-1"
                value={activeAgent.autoSelectModel ? "__auto__" : (activeAgent.assignedModelId ?? "")}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "__auto__") {
                    updateAgent.mutate({
                      id: activeAgent.id,
                      patch: { autoSelectModel: true, assignedModelId: null, assignedModelName: null }
                    });
                  } else {
                    const picked = modelsQuery.data?.find((m) => m.id === val);
                    updateAgent.mutate({
                      id: activeAgent.id,
                      patch: {
                        autoSelectModel: false,
                        assignedModelId: picked?.id ?? null,
                        assignedModelName: picked?.name ?? null
                      }
                    });
                  }
                }}
              >
                <option value="__auto__">Auto-select optimal model</option>
                {modelsQuery.data?.map((m) => (
                  <option key={m.id} value={m.id}>
                    Pin: {m.name} ({m.status})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </section>

      {/* Agent Roster + Omni Agent Builder */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        <section className="lg:col-span-2 os-surface flex flex-col gap-3">
          <h2 className="text-base font-semibold text-[#edf2f9] m-0">Registered Omni Agents</h2>
          <div className="divide-y divide-[#1e2738]">
            {agentsQuery.data?.map((agent) => (
              <article key={agent.id} className="py-3.5 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#edf2f9] m-0">{agent.name}</h3>
                    <div className="text-xs text-[#9aa7bd] mt-0.5">
                      {agent.role} · {agent.modalities.join(" / ")} · {agent.tasksCompleted} runs
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusTag status={agent.status} />
                    <button
                      type="button"
                      className="os-btn-secondary text-xs py-1 px-2.5"
                      onClick={() => setSelectedAgentId(agent.id)}
                    >
                      Select
                    </button>
                    {confirmDeleteId === agent.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          className="os-btn-danger"
                          disabled={deleteAgent.isPending}
                          onClick={() => deleteAgent.mutate(agent.id)}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="os-btn-secondary text-xs py-1 px-2"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete ${agent.name}`}
                        className="os-btn-danger"
                        onClick={() => setConfirmDeleteId(agent.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-xs text-[#9aa7bd] m-0">{agent.description}</p>
                <div className="text-xs font-mono text-[#6c7a93]">
                  Task: {agent.preferredTask} · MCP: {agent.mcpServerIds.join(", ") || "none"} · Memory: {agent.memoryDomains.join(", ")}
                </div>
              </article>
            ))}
          </div>
        </section>

        <form
          className="os-surface flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            createAgent.mutate();
          }}
        >
          <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
            <Plus size={16} /> Register Omni Agent
          </h2>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
            Agent Name
            <input className="os-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Security Auditor Agent" required />
          </label>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
            Role
            <input className="os-input" value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. AppSec & Contract Verifier" required />
          </label>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
            Description
            <input className="os-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Scope and responsibilities" />
          </label>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
            System Prompt
            <textarea className="os-textarea" rows={3} value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} placeholder="Optional behavior directive" />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
              Preferred Task
              <select className="os-select" value={preferredTask} onChange={(e) => setPreferredTask(e.target.value as ModelTaskType)}>
                <option value="coding">coding</option>
                <option value="deep-reasoning">deep-reasoning</option>
                <option value="agentic-tool-use">agentic-tool-use</option>
                <option value="multimodal-vision">multimodal-vision</option>
                <option value="general-chat">general-chat</option>
                <option value="embeddings">embeddings</option>
                <option value="audio-transcription">audio-transcription</option>
              </select>
            </label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
              Autonomy Level
              <select className="os-select" value={autonomyLevel} onChange={(e) => setAutonomyLevel(e.target.value as AgentAutonomyLevel)}>
                <option value="supervised">supervised</option>
                <option value="semi-autonomous">semi-autonomous</option>
                <option value="autonomous">autonomous</option>
              </select>
            </label>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-[#9aa7bd]">Modalities</span>
            <div className="flex flex-wrap gap-2">
              {ALL_MODALITIES.map((mod) => (
                <button
                  key={mod}
                  type="button"
                  onClick={() => toggleModality(mod)}
                  className={`text-xs px-2.5 py-1 rounded border cursor-pointer ${
                    modalities.includes(mod)
                      ? "border-[#34d399] bg-[#0d2217] text-[#4ade80]"
                      : "border-[#2d3950] bg-[#080c14] text-[#9aa7bd]"
                  }`}
                >
                  {mod}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-[#9aa7bd]">Bound MCP Servers</span>
            <div className="flex flex-wrap gap-2">
              {mcpQuery.data?.map((srv) => (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => toggleMcp(srv.slug)}
                  className={`text-xs px-2.5 py-1 rounded border cursor-pointer ${
                    selectedMcpSlugs.includes(srv.slug)
                      ? "border-[#34d399] bg-[#0d2217] text-[#4ade80]"
                      : "border-[#2d3950] bg-[#080c14] text-[#9aa7bd]"
                  }`}
                >
                  {srv.name}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#edf2f9] cursor-pointer">
            <input
              type="checkbox"
              className="w-auto"
              checked={autoSelectModel}
              onChange={(e) => setAutoSelectModel(e.target.checked)}
            />
            Auto-select optimal model at runtime
          </label>

          {!autoSelectModel && (
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
              Pinned Installed Model
              <select className="os-select" value={assignedModelId} onChange={(e) => setAssignedModelId(e.target.value)}>
                <option value="">Select model...</option>
                {modelsQuery.data?.map((m) => (
                  <option key={m.id} value={m.id}>{m.name} ({m.status})</option>
                ))}
              </select>
            </label>
          )}

          <button className="os-btn-primary mt-1" disabled={createAgent.isPending}>
            {createAgent.isPending ? "Creating..." : "Save Omni Agent"}
          </button>
          {createAgent.isError && <p role="alert" className="text-xs text-[#f87171] m-0">{createAgent.error.message}</p>}
        </form>
      </div>

      {/* Recent Executions Table */}
      <section className="os-surface flex flex-col gap-3">
        <h2 className="text-base font-semibold text-[#edf2f9] m-0">Agent Execution History</h2>
        <div className="overflow-x-auto">
          <table className="os-table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>Prompt</th>
                <th>Provider / Model</th>
                <th>Status</th>
                <th className="text-right">Latency</th>
                <th className="text-right">Time</th>
              </tr>
            </thead>
            <tbody>
              {tasksQuery.data?.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-6 text-[#6c7a93]">
                    No agent tasks executed yet. Run a task above to record trace logs.
                  </td>
                </tr>
              )}
              {tasksQuery.data?.map((t) => (
                <tr key={t.id}>
                  <td className="font-medium text-[#edf2f9] whitespace-nowrap">{t.agentName}</td>
                  <td className="max-w-xs truncate">{t.prompt}</td>
                  <td className="font-mono text-xs">{t.providerUsed} · {t.modelUsed}</td>
                  <td><StatusTag status={t.status} /></td>
                  <td className="text-right font-mono tabular-nums">{t.latencyMs} ms</td>
                  <td className="text-right font-mono text-xs">{new Date(t.createdAt).toLocaleTimeString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
