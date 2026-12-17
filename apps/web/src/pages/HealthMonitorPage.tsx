import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { HealthCategory, HealthItemStatus, HealthProbeItem, SystemHealthMatrix } from "@genai-sandwich/contracts";
import { Activity, Download, Play, RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "../lib/api";
import { StatusTag } from "../components/StatusTag";
import { ExportBundleControls } from "../components/ExportBundleControls";

type CategoryFilter = "all" | HealthCategory;

const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: "all", label: "All Systems" },
  { id: "ai-provider", label: "AI & Open-Weight Keys" },
  { id: "open-weight-model", label: "Open-Weight Models" },
  { id: "agent", label: "Omni Agents" },
  { id: "layer", label: "OS Layers" },
  { id: "gateway", label: "BiFrost & FastAPI-Free" },
  { id: "mcp-module", label: "AllMCP Modules" },
  { id: "database", label: "Databases" }
];

const CATEGORY_LABEL: Record<HealthCategory, string> = {
  "ai-provider": "AI & Keys",
  "open-weight-model": "Model Catalog",
  agent: "Omni Agent",
  layer: "OS Layer",
  gateway: "Gateway",
  "mcp-module": "MCP Module",
  database: "Database"
};

export function HealthMonitorPage() {
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "issues" | "downloadable">("all");
  const [search, setSearch] = useState("");
  const [autoWatch, setAutoWatch] = useState(true);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const healthQuery = useQuery({
    queryKey: ["health-matrix"],
    queryFn: () => api<SystemHealthMatrix>("/api/health/matrix"),
    refetchInterval: autoWatch ? 15000 : false
  });

  const deepProbe = useMutation({
    mutationFn: () => api<SystemHealthMatrix>("/api/health/matrix/probe", { method: "POST", body: "{}" }),
    onSuccess: (data) => {
      queryClient.setQueryData(["health-matrix"], data);
      setActionMsg(`Deep probe completed (${data.summary.connectedOrFunctional}/${data.summary.totalChecks} connected/functional).`);
    }
  });

  const downloadModel = useMutation({
    mutationFn: (slug: string) => api(`/api/models/catalog/${slug}/download`, { method: "POST" }),
    onSuccess: (_res, slug) => {
      setActionMsg(`Downloaded and verified open-weight manifest '${slug}'.`);
      queryClient.invalidateQueries({ queryKey: ["health-matrix"] });
      queryClient.invalidateQueries({ queryKey: ["models"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const launchModel = useMutation({
    mutationFn: (id: string) => api<{ runtimeNote: string }>(`/api/models/${id}/launch`, { method: "POST" }),
    onSuccess: (res) => {
      setActionMsg(res.runtimeNote);
      queryClient.invalidateQueries({ queryKey: ["health-matrix"] });
      queryClient.invalidateQueries({ queryKey: ["models"] });
    }
  });

  const resumeAgent = useMutation({
    mutationFn: (id: string) =>
      api(`/api/agents/${id}`, { method: "PATCH", body: JSON.stringify({ status: "READY" }) }),
    onSuccess: () => {
      setActionMsg("Agent resumed and marked READY.");
      queryClient.invalidateQueries({ queryKey: ["health-matrix"] });
      queryClient.invalidateQueries({ queryKey: ["agents"] });
    }
  });

  const probeDatabases = useMutation({
    mutationFn: () => api("/api/databases/probe", { method: "POST", body: "{}" }),
    onSuccess: () => {
      setActionMsg("Database connectors probed.");
      queryClient.invalidateQueries({ queryKey: ["health-matrix"] });
      queryClient.invalidateQueries({ queryKey: ["databases"] });
    }
  });

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (healthQuery.data?.items ?? []).filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (statusFilter === "issues" && !(["DEGRADED", "DISCONNECTED", "KEY_MISSING", "UNCONFIGURED"] as HealthItemStatus[]).includes(item.status)) {
        return false;
      }
      if (statusFilter === "downloadable" && item.status !== "DOWNLOADABLE") {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.detail.toLowerCase().includes(q) ||
        item.endpointOrTarget.toLowerCase().includes(q) ||
        item.status.toLowerCase().includes(q)
      );
    });
  }, [healthQuery.data, category, statusFilter, search]);

  const handleAction = (item: HealthProbeItem) => {
    setActionMsg(null);
    if (item.actionType === "download-model" && item.actionTargetId) {
      downloadModel.mutate(item.actionTargetId);
    } else if (item.actionType === "launch-model" && item.actionTargetId) {
      launchModel.mutate(item.actionTargetId);
    } else if (item.actionType === "resume-agent" && item.actionTargetId) {
      resumeAgent.mutate(item.actionTargetId);
    } else if (item.actionType === "probe-db") {
      probeDatabases.mutate();
    }
  };

  const matrix = healthQuery.data;

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6c7a93] mb-1">
            Multi-Layer Connectivity, Open-Weight Availability & Gateway Watchdog
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#edf2f9] m-0">System Health & Connectivity</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {matrix && <StatusTag status={matrix.overallStatus} />}
          <label className="flex items-center gap-1.5 text-xs text-[#9aa7bd] cursor-pointer px-2">
            <input type="checkbox" checked={autoWatch} onChange={(e) => setAutoWatch(e.target.checked)} />
            Auto-Watch (15s)
          </label>
          <button
            type="button"
            disabled={deepProbe.isPending}
            onClick={() => deepProbe.mutate()}
            className="os-btn-primary text-xs py-1.5 px-3"
          >
            <RefreshCw size={14} className={deepProbe.isPending ? "animate-spin" : ""} />
            {deepProbe.isPending ? "Probing All Layers..." : "Run Deep Probe"}
          </button>
          <ExportBundleControls compact />
        </div>
      </div>

      {/* Summary Strip */}
      <section className="os-surface p-0 overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#1e2738]">
          {[
            { label: "Total Checks", value: matrix?.summary.totalChecks ?? 0 },
            { label: "Connected / Functional", value: matrix?.summary.connectedOrFunctional ?? 0 },
            { label: "Downloadable Models", value: matrix?.summary.downloadable ?? 0 },
            { label: "Key / Env Unconfigured", value: matrix?.summary.keyMissingOrUnconfigured ?? 0 },
            { label: "Degraded / Disconnected", value: matrix?.summary.degradedOrDisconnected ?? 0 }
          ].map((stat) => (
            <div key={stat.label} className="px-4 py-3 flex flex-col gap-1">
              <span className="text-xs text-[#6c7a93]">{stat.label}</span>
              <span className="text-xl font-semibold font-mono tabular-nums text-[#edf2f9]">{stat.value}</span>
            </div>
          ))}
        </div>
        {matrix && (
          <div className="px-4 py-2.5 border-t border-[#1e2738] bg-[#0b101b]/50 text-xs font-mono text-[#9aa7bd] flex flex-wrap items-center gap-3 tabular-nums">
            <span className="flex items-center gap-1.5 text-[#edf2f9]">
              <ShieldCheck size={13} className="text-[#34d399]" /> Environment Keys & Engines:
            </span>
            <span>Gemini Key: {matrix.environment.geminiKeyConfigured ? "CONFIGURED" : "MISSING"}</span>
            <span aria-hidden="true">·</span>
            <span>Ollama: {matrix.environment.ollamaConfigured ? "CONFIGURED" : "UNCONFIGURED"}</span>
            <span aria-hidden="true">·</span>
            <span>Playwright Chromium: {matrix.environment.playwrightBinaryAvailable ? "READY" : "MISSING"}</span>
            <span aria-hidden="true">·</span>
            <span>
              HuggingFace Hub:{" "}
              {matrix.environment.huggingfaceReachable === null
                ? "NOT PROBED"
                : matrix.environment.huggingfaceReachable
                  ? "REACHABLE"
                  : "OFFLINE"}
            </span>
            <span aria-hidden="true">·</span>
            <span>Last check: {new Date(matrix.probedAt).toLocaleTimeString()} ({matrix.probeMode})</span>
          </div>
        )}
      </section>

      {actionMsg && (
        <div className="os-surface p-3 border-[#166534] bg-[#0d2217]/50 text-xs text-[#4ade80] flex items-center gap-2">
          <Activity size={14} /> {actionMsg}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORY_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setCategory(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer border whitespace-nowrap shrink-0 transition-colors ${
                category === t.id
                  ? "bg-[#152232] border-[#2d3950] text-[#edf2f9]"
                  : "bg-transparent border-transparent text-[#9aa7bd] hover:bg-[#141c2c] hover:text-[#edf2f9]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by health status"
            className="os-select w-auto text-xs"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          >
            <option value="all">All Statuses</option>
            <option value="issues">Issues / Unconfigured Only</option>
            <option value="downloadable">Downloadable Only</option>
          </select>
          <input
            className="os-input w-56 text-xs"
            placeholder="Search component, URL, status..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Health Probe Matrix Table */}
      <section className="os-surface p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="os-table">
            <thead>
              <tr>
                <th>Layer / Category</th>
                <th>Component</th>
                <th>Status</th>
                <th>Endpoint / Target</th>
                <th>Diagnostics</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-xs text-[#6c7a93]">
                    No components match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const isBusy =
                    downloadModel.isPending || launchModel.isPending || resumeAgent.isPending || probeDatabases.isPending;
                  return (
                    <tr key={item.id}>
                      <td className="font-mono text-xs whitespace-nowrap text-[#9aa7bd]">
                        {CATEGORY_LABEL[item.category]}
                      </td>
                      <td className="font-medium text-[#edf2f9] whitespace-nowrap">{item.name}</td>
                      <td>
                        <StatusTag status={item.status} />
                      </td>
                      <td className="font-mono text-xs text-[#9aa7bd] max-w-[240px] truncate" title={item.endpointOrTarget}>
                        {item.endpointOrTarget}
                      </td>
                      <td className="text-xs text-[#cbd5e1] max-w-md">
                        {item.detail}
                        {typeof item.latencyMs === "number" && (
                          <span className="ml-2 font-mono text-[11px] text-[#6c7a93] tabular-nums">
                            ({item.latencyMs} ms)
                          </span>
                        )}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        {item.actionType === "download-model" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAction(item)}
                            className="os-btn-secondary py-1 px-2.5 text-xs"
                          >
                            <Download size={12} /> Download
                          </button>
                        )}
                        {item.actionType === "launch-model" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAction(item)}
                            className="os-btn-primary py-1 px-2.5 text-xs"
                          >
                            <Play size={12} /> Launch
                          </button>
                        )}
                        {item.actionType === "resume-agent" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAction(item)}
                            className="os-btn-secondary py-1 px-2.5 text-xs"
                          >
                            Resume
                          </button>
                        )}
                        {item.actionType === "probe-db" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAction(item)}
                            className="os-btn-secondary py-1 px-2.5 text-xs"
                          >
                            Probe
                          </button>
                        )}
                        {item.actionType === "configure-env" && (
                          <span className="text-[11px] font-mono text-[#fbbf24]">Set in Secrets</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
