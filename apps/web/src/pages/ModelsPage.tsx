import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ModelDownloadJob,
  ModelRecord,
  ModelSelectionRecommendation,
  ModelSelectionRequest,
  ModelTaskType,
  OpenWeightCatalogItem
} from "@genai-sandwich/contracts";
import { Cpu, Download, Play, Plus, Square, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { StatusTag } from "../components/StatusTag";

export function ModelsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"catalog" | "installed" | "custom">("catalog");
  const [search, setSearch] = useState("");
  const [runtimeFilter, setRuntimeFilter] = useState<"all" | "open-weight-local" | "gemini-adapter">("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [launchNote, setLaunchNote] = useState<string | null>(null);

  // Auto-selector form
  const [taskType, setTaskType] = useState<ModelTaskType>("coding");
  const [availableRamGb, setAvailableRamGb] = useState(16);
  const [availableVramGb, setAvailableVramGb] = useState(8);
  const [preferOffline, setPreferOffline] = useState(false);
  const [priority, setPriority] = useState<"balanced" | "speed" | "quality">("balanced");

  // Custom registration form
  const [name, setName] = useState("");
  const [provider, setProvider] = useState("");
  const [license, setLicense] = useState("");
  const [version, setVersion] = useState("");
  const [capabilities, setCapabilities] = useState("");
  const [parameters, setParameters] = useState("");
  const [quantization, setQuantization] = useState("");
  const [ramGb, setRamGb] = useState("");
  const [vramGb, setVramGb] = useState("");
  const [downloadSource, setDownloadSource] = useState("");

  const modelsQuery = useQuery({ queryKey: ["models"], queryFn: () => api<ModelRecord[]>("/api/models") });
  const catalogQuery = useQuery({ queryKey: ["model-catalog"], queryFn: () => api<OpenWeightCatalogItem[]>("/api/models/catalog") });
  const downloadsQuery = useQuery({ queryKey: ["model-downloads"], queryFn: () => api<ModelDownloadJob[]>("/api/models/downloads") });

  const autoSelect = useMutation({
    mutationFn: () =>
      api<{ request: ModelSelectionRequest; recommendations: ModelSelectionRecommendation[] }>("/api/models/auto-select", {
        method: "POST",
        body: JSON.stringify({ taskType, availableRamGb, availableVramGb, preferOffline, priority })
      })
  });

  const downloadModel = useMutation({
    mutationFn: (slug: string) => api<{ model: ModelRecord; job: ModelDownloadJob }>(`/api/models/catalog/${slug}/download`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["models"] });
      queryClient.invalidateQueries({ queryKey: ["model-downloads"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
      if (autoSelect.data) autoSelect.mutate();
    }
  });

  const launchModel = useMutation({
    mutationFn: (id: string) => api<{ model: ModelRecord; runtimeNote: string }>(`/api/models/${id}/launch`, { method: "POST" }),
    onSuccess: (res) => {
      setLaunchNote(res.runtimeNote);
      queryClient.invalidateQueries({ queryKey: ["models"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const stopModel = useMutation({
    mutationFn: (id: string) => api<ModelRecord>(`/api/models/${id}/stop`, { method: "POST" }),
    onSuccess: () => {
      setLaunchNote(null);
      queryClient.invalidateQueries({ queryKey: ["models"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const removeModel = useMutation({
    mutationFn: (id: string) => api(`/api/models/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ["models"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const createCustom = useMutation({
    mutationFn: () =>
      api<ModelRecord>("/api/models", {
        method: "POST",
        body: JSON.stringify({
          name,
          provider,
          license,
          version: version || undefined,
          capabilities: capabilities.split(",").map((s) => s.trim()).filter(Boolean),
          parameters: parameters || undefined,
          quantization: quantization || undefined,
          ramGb: ramGb ? Number(ramGb) : undefined,
          vramGb: vramGb ? Number(vramGb) : undefined,
          downloadSource: downloadSource || undefined,
          status: "UNKNOWN"
        })
      }),
    onSuccess: () => {
      setName(""); setProvider(""); setLicense(""); setVersion(""); setCapabilities("");
      setParameters(""); setQuantization(""); setRamGb(""); setVramGb(""); setDownloadSource("");
      setTab("installed");
      queryClient.invalidateQueries({ queryKey: ["models"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const installedBySlug = new Map<string, ModelRecord>();
  for (const m of modelsQuery.data ?? []) {
    if (m.slug) installedBySlug.set(m.slug, m);
  }

  const filteredCatalog = (catalogQuery.data ?? []).filter((item) => {
    if (runtimeFilter !== "all" && item.runtimeType !== runtimeFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      item.name.toLowerCase().includes(q) ||
      item.family.toLowerCase().includes(q) ||
      item.modalities.some((m) => m.includes(q)) ||
      item.recommendedTasks.some((t) => t.includes(q))
    );
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6c7a93] mb-1">Open-Weight Catalog & Runtime Lifecycle</p>
          <h1 className="text-2xl font-bold tracking-tight text-[#edf2f9] m-0">Model Manager</h1>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#0b101b] border border-[#1e2738] rounded-lg">
          <button
            type="button"
            onClick={() => setTab("catalog")}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer ${tab === "catalog" ? "bg-[#1e293b] text-white" : "bg-transparent text-[#9aa7bd]"}`}
          >
            Open-Weight Catalog ({catalogQuery.data?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab("installed")}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer ${tab === "installed" ? "bg-[#1e293b] text-white" : "bg-transparent text-[#9aa7bd]"}`}
          >
            Local Registry ({modelsQuery.data?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab("custom")}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer ${tab === "custom" ? "bg-[#1e293b] text-white" : "bg-transparent text-[#9aa7bd]"}`}
          >
            Register Custom
          </button>
        </div>
      </div>

      {launchNote && (
        <div className="os-surface border-[#166534] bg-[#0d2217] text-[#bbf7d0] text-xs flex items-center justify-between gap-3">
          <span>{launchNote}</span>
          <button type="button" className="os-btn-secondary text-xs py-1 px-2" onClick={() => setLaunchNote(null)}>Dismiss</button>
        </div>
      )}

      {/* Automatic Model Type Selector */}
      <section className="os-surface flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
              <Cpu size={16} /> Automatic Model Type Selector
            </h2>
            <p className="text-xs text-[#9aa7bd] mt-0.5 mb-0">
              Scores open-weight and Gemini adapter models against task profile, RAM/VRAM budget, and latency vs. quality priority.
            </p>
          </div>
        </div>

        <form
          className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            autoSelect.mutate();
          }}
        >
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1 col-span-2 md:col-span-1">
            Task Type
            <select className="os-select" value={taskType} onChange={(e) => setTaskType(e.target.value as ModelTaskType)}>
              <option value="coding">Coding</option>
              <option value="deep-reasoning">Deep Reasoning</option>
              <option value="agentic-tool-use">Agentic Tool Use</option>
              <option value="multimodal-vision">Multimodal Vision</option>
              <option value="general-chat">General Chat</option>
              <option value="embeddings">Embeddings</option>
              <option value="audio-transcription">Audio Transcription</option>
            </select>
          </label>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
            RAM (GB)
            <input type="number" min="0" step="1" className="os-input font-mono" value={availableRamGb} onChange={(e) => setAvailableRamGb(Number(e.target.value))} />
          </label>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
            VRAM (GB)
            <input type="number" min="0" step="1" className="os-input font-mono" value={availableVramGb} onChange={(e) => setAvailableVramGb(Number(e.target.value))} />
          </label>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
            Priority
            <select className="os-select" value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
              <option value="balanced">Balanced</option>
              <option value="quality">Max Quality</option>
              <option value="speed">Max Speed</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-[#edf2f9] pb-2.5 cursor-pointer">
            <input type="checkbox" className="w-auto" checked={preferOffline} onChange={(e) => setPreferOffline(e.target.checked)} />
            Offline only
          </label>
          <button className="os-btn-primary" disabled={autoSelect.isPending}>
            {autoSelect.isPending ? "Selecting..." : "Auto-Select"}
          </button>
        </form>

        {autoSelect.data && (
          <div className="border-t border-[#1e2738] pt-3 flex flex-col divide-y divide-[#1e2738]">
            {autoSelect.data.recommendations.length === 0 ? (
              <p className="text-xs text-[#9aa7bd] py-2 m-0">No catalog models fit within {availableRamGb} GB RAM / {availableVramGb} GB VRAM with offline-only enabled.</p>
            ) : (
              autoSelect.data.recommendations.slice(0, 4).map((rec, idx) => (
                <div key={rec.slug} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-[#6c7a93]">0{idx + 1}.</span>
                      <span className="text-sm font-semibold text-[#edf2f9]">{rec.name}</span>
                      <StatusTag status={rec.fitStatus} />
                      <span className="font-mono text-xs text-[#9aa7bd]">Score {rec.score}</span>
                    </div>
                    <p className="text-xs text-[#9aa7bd] mt-0.5 mb-0">{rec.reason}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!rec.installedModelId ? (
                      <button
                        type="button"
                        className="os-btn-secondary text-xs py-1.5 px-3"
                        disabled={downloadModel.isPending}
                        onClick={() => downloadModel.mutate(rec.slug)}
                      >
                        <Download size={13} /> Download & Stage
                      </button>
                    ) : rec.installedStatus !== "RUNNING" ? (
                      <button
                        type="button"
                        className="os-btn-primary text-xs py-1.5 px-3"
                        disabled={launchModel.isPending}
                        onClick={() => launchModel.mutate(rec.installedModelId!)}
                      >
                        <Play size={13} /> Launch
                      </button>
                    ) : (
                      <StatusTag status="RUNNING" />
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {tab === "catalog" && (
        <section className="os-surface flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#edf2f9] m-0">Available Open-Weight & Gemini Adapter Models</h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                className="os-input w-56"
                placeholder="Filter by name, family, task..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                aria-label="Filter runtime type"
                className="os-select w-auto"
                value={runtimeFilter}
                onChange={(e) => setRuntimeFilter(e.target.value as typeof runtimeFilter)}
              >
                <option value="all">All runtimes</option>
                <option value="open-weight-local">Open-Weight Local</option>
                <option value="gemini-adapter">Gemini API Adapters</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredCatalog.map((item) => {
              const installed = installedBySlug.get(item.slug);
              return (
                <article key={item.slug} className="border border-[#1e2738] bg-[#0b101b] rounded-lg p-4 flex flex-col justify-between gap-3">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#edf2f9] m-0">{item.name}</h3>
                        <div className="text-xs text-[#9aa7bd] font-mono mt-0.5">
                          {item.provider} · {item.parameters} · {item.quantization} · {item.license}
                        </div>
                      </div>
                      <StatusTag status={installed ? installed.status : item.runtimeType === "gemini-adapter" ? "ADAPTER" : "CATALOG"} />
                    </div>
                    <p className="text-xs text-[#9aa7bd] m-0 leading-relaxed">{item.summary}</p>
                    <div className="text-xs font-mono text-[#6c7a93]">
                      RAM {item.ramGb} GB · VRAM {item.vramGb} GB · Size {item.sizeGb} GB · {item.modalities.join(", ")}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1e2738]">
                    <span className="text-[11px] font-mono text-[#6c7a93] truncate">{item.recommendedTasks.join(" · ")}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      {!installed ? (
                        <button
                          type="button"
                          className="os-btn-primary text-xs py-1.5 px-3"
                          disabled={downloadModel.isPending}
                          onClick={() => downloadModel.mutate(item.slug)}
                        >
                          <Download size={13} /> Download
                        </button>
                      ) : installed.status === "RUNNING" ? (
                        <button
                          type="button"
                          className="os-btn-secondary text-xs py-1.5 px-3"
                          disabled={stopModel.isPending}
                          onClick={() => stopModel.mutate(installed.id)}
                        >
                          <Square size={12} /> Stop
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="os-btn-primary text-xs py-1.5 px-3"
                          disabled={launchModel.isPending}
                          onClick={() => launchModel.mutate(installed.id)}
                        >
                          <Play size={13} /> Launch
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {tab === "installed" && (
        <div className="flex flex-col gap-5">
          <section className="os-surface flex flex-col gap-3">
            <h2 className="text-base font-semibold text-[#edf2f9] m-0">Installed & Registered Models</h2>
            <div className="overflow-x-auto">
              <table className="os-table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Provider & License</th>
                    <th>Specs</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {modelsQuery.data?.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-center py-6 text-[#6c7a93]">
                        No models downloaded or registered yet. Pick one from the Open-Weight Catalog.
                      </td>
                    </tr>
                  )}
                  {modelsQuery.data?.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <div className="font-medium text-[#edf2f9]">{m.name}</div>
                        <div className="text-xs font-mono text-[#6c7a93]">{m.version}</div>
                      </td>
                      <td>
                        <div className="text-xs">{m.provider} · {m.license}</div>
                        <div className="text-[11px] font-mono text-[#6c7a93] truncate max-w-xs">{m.runtimeEndpoint || m.localPath || "Not bound"}</div>
                      </td>
                      <td className="font-mono text-xs">
                        {m.parameters ?? "?"} · {m.quantization ?? "raw"} · RAM {m.ramGb ?? "-"} GB
                      </td>
                      <td><StatusTag status={m.status} /></td>
                      <td className="text-right">
                        <div className="inline-flex items-center gap-2">
                          {m.status === "RUNNING" ? (
                            <button type="button" className="os-btn-secondary text-xs py-1 px-2.5" onClick={() => stopModel.mutate(m.id)}>
                              Stop
                            </button>
                          ) : (
                            <button type="button" className="os-btn-primary text-xs py-1 px-2.5" onClick={() => launchModel.mutate(m.id)}>
                              Launch
                            </button>
                          )}
                          {confirmDeleteId === m.id ? (
                            <>
                              <button type="button" className="os-btn-danger" onClick={() => removeModel.mutate(m.id)}>Confirm</button>
                              <button type="button" className="os-btn-secondary text-xs py-1 px-2" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                            </>
                          ) : (
                            <button type="button" aria-label={`Delete ${m.name}`} className="os-btn-danger" onClick={() => setConfirmDeleteId(m.id)}>
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="os-surface flex flex-col gap-3">
            <h2 className="text-base font-semibold text-[#edf2f9] m-0">Model Download Jobs</h2>
            <div className="overflow-x-auto">
              <table className="os-table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Backend</th>
                    <th>State</th>
                    <th className="text-right">Progress</th>
                    <th>Target Manifest</th>
                  </tr>
                </thead>
                <tbody>
                  {downloadsQuery.data?.length === 0 && (
                    <tr><td colSpan={5} className="text-center py-4 text-[#6c7a93]">No download jobs recorded.</td></tr>
                  )}
                  {downloadsQuery.data?.map((j) => (
                    <tr key={j.id}>
                      <td className="text-[#edf2f9] font-medium">{j.name}</td>
                      <td className="font-mono text-xs">{j.runtimeBackend}</td>
                      <td><StatusTag status={j.state} /></td>
                      <td className="text-right font-mono tabular-nums">{j.progressPct}%</td>
                      <td className="font-mono text-xs truncate max-w-xs">{j.targetPath}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === "custom" && (
        <form
          className="os-surface max-w-2xl flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            createCustom.mutate();
          }}
        >
          <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
            <Plus size={16} /> Register Custom Model Metadata
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Name<input className="os-input" value={name} onChange={(e) => setName(e.target.value)} required /></label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Provider<input className="os-input" value={provider} onChange={(e) => setProvider(e.target.value)} required /></label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">License<input className="os-input" value={license} onChange={(e) => setLicense(e.target.value)} required /></label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Version<input className="os-input" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="unknown if omitted" /></label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Capabilities<input className="os-input" value={capabilities} onChange={(e) => setCapabilities(e.target.value)} placeholder="text, code, vision" /></label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Parameters<input className="os-input" value={parameters} onChange={(e) => setParameters(e.target.value)} placeholder="e.g. 7B" /></label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Quantization<input className="os-input" value={quantization} onChange={(e) => setQuantization(e.target.value)} placeholder="Q4_K_M" /></label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Download Source<input type="url" className="os-input" value={downloadSource} onChange={(e) => setDownloadSource(e.target.value)} /></label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">RAM (GB)<input type="number" min="0" step="any" className="os-input font-mono" value={ramGb} onChange={(e) => setRamGb(e.target.value)} /></label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">VRAM (GB)<input type="number" min="0" step="any" className="os-input font-mono" value={vramGb} onChange={(e) => setVramGb(e.target.value)} /></label>
          </div>
          <button className="os-btn-primary self-start mt-1" disabled={createCustom.isPending}>
            {createCustom.isPending ? "Registering..." : "Register Model"}
          </button>
          {createCustom.isError && <p role="alert" className="text-xs text-[#f87171] m-0">{createCustom.error.message}</p>}
        </form>
      )}
    </div>
  );
}
