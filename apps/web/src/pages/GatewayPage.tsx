import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  BifrostDispatchResponse,
  GatewayRouteRecord,
  WebhookDeliveryRecord,
  WebhookSubscriptionRecord
} from "@genai-sandwich/contracts";
import { Link } from "@tanstack/react-router";
import { FlaskConical, Play, Plus, Send, Trash2, Webhook } from "lucide-react";
import { api } from "../lib/api";
import { StatusTag } from "../components/StatusTag";

export function GatewayPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"bifrost" | "webhooks" | "specs">("bifrost");
  const [confirmDeleteRouteId, setConfirmDeleteRouteId] = useState<string | null>(null);
  const [confirmDeleteWebhookId, setConfirmDeleteWebhookId] = useState<string | null>(null);

  // BiFrost tester state
  const [prompt, setPrompt] = useState("");
  const [strategy, setStrategy] = useState<GatewayRouteRecord["strategy"]>("auto-capability");
  const [modelSlug, setModelSlug] = useState("");
  const [includeKnowledge, setIncludeKnowledge] = useState(true);

  // Route creation state
  const [routeName, setRouteName] = useState("");
  const [pathPrefix, setPathPrefix] = useState("/api/gateway/custom");
  const [primaryTarget, setPrimaryTarget] = useState("gemini:gemini-4-hydrogen");
  const [fallbackTarget, setFallbackTarget] = useState("local:deterministic-orchestrator");

  // Webhook creation state
  const [whName, setWhName] = useState("");
  const [whUrl, setWhUrl] = useState("");
  const [whEvents, setWhEvents] = useState("workflow.run.completed, agent.task.finished, model.downloaded");
  const [inboundChannel, setInboundChannel] = useState("github");
  const [inboundPayload, setInboundPayload] = useState('{"event":"push","ref":"refs/heads/main"}');

  const routesQuery = useQuery({ queryKey: ["gateway-routes"], queryFn: () => api<GatewayRouteRecord[]>("/api/gateway/routes") });
  const webhooksQuery = useQuery({
    queryKey: ["webhooks"],
    queryFn: () => api<{ subscriptions: WebhookSubscriptionRecord[]; deliveries: WebhookDeliveryRecord[] }>("/api/webhooks")
  });
  const openApiQuery = useQuery({ queryKey: ["openapi"], queryFn: () => api<{ spec: string }>("/api/openapi.json"), enabled: tab === "specs" });
  const asyncApiQuery = useQuery({ queryKey: ["asyncapi"], queryFn: () => api<{ spec: string }>("/api/asyncapi.json"), enabled: tab === "specs" });

  const dispatch = useMutation({
    mutationFn: () =>
      api<BifrostDispatchResponse>("/api/gateway/bifrost/dispatch", {
        method: "POST",
        body: JSON.stringify({
          prompt,
          strategy,
          modelSlug: modelSlug.trim() || undefined,
          includeKnowledge
        })
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gateway-routes"] });
    }
  });

  const createRoute = useMutation({
    mutationFn: () =>
      api<GatewayRouteRecord>("/api/gateway/routes", {
        method: "POST",
        body: JSON.stringify({ name: routeName, pathPrefix, strategy, primaryTarget, fallbackTarget: fallbackTarget || null })
      }),
    onSuccess: () => {
      setRouteName("");
      queryClient.invalidateQueries({ queryKey: ["gateway-routes"] });
    }
  });

  const deleteRoute = useMutation({
    mutationFn: (id: string) => api(`/api/gateway/routes/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDeleteRouteId(null);
      queryClient.invalidateQueries({ queryKey: ["gateway-routes"] });
    }
  });

  const createWebhook = useMutation({
    mutationFn: () =>
      api<WebhookSubscriptionRecord>("/api/webhooks", {
        method: "POST",
        body: JSON.stringify({
          name: whName,
          targetUrl: whUrl,
          events: whEvents.split(",").map((e) => e.trim()).filter(Boolean)
        })
      }),
    onSuccess: () => {
      setWhName("");
      setWhUrl("");
      queryClient.invalidateQueries({ queryKey: ["webhooks"] });
    }
  });

  const toggleWebhook = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api<WebhookSubscriptionRecord>(`/api/webhooks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled })
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhooks"] })
  });

  const pingWebhook = useMutation({
    mutationFn: (id: string) => api(`/api/webhooks/${id}/test`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhooks"] })
  });

  const deleteWebhook = useMutation({
    mutationFn: (id: string) => api(`/api/webhooks/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDeleteWebhookId(null);
      queryClient.invalidateQueries({ queryKey: ["webhooks"] });
    }
  });

  const triggerInbound = useMutation({
    mutationFn: () =>
      api(`/api/webhooks/inbound/${encodeURIComponent(inboundChannel)}`, {
        method: "POST",
        body: inboundPayload
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhooks"] })
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6c7a93] mb-1">BiFrost Router · FastAPI OpenAPI · Event Webhooks</p>
          <h1 className="text-2xl font-bold tracking-tight text-[#edf2f9] m-0">Multi-Agent Gateway</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/sandbox" className="os-btn-secondary no-underline text-xs py-1.5 px-3">
            <FlaskConical size={13} /> Open Webhook Sandbox
          </Link>
          <div className="flex items-center gap-1 p-1 bg-[#0b101b] border border-[#1e2738] rounded-lg">
            <button
              type="button"
              onClick={() => setTab("bifrost")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer whitespace-nowrap shrink-0 ${tab === "bifrost" ? "bg-[#1e293b] text-white" : "bg-transparent text-[#9aa7bd]"}`}
            >
              BiFrost & Routes
            </button>
            <button
              type="button"
              onClick={() => setTab("webhooks")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer whitespace-nowrap shrink-0 ${tab === "webhooks" ? "bg-[#1e293b] text-white" : "bg-transparent text-[#9aa7bd]"}`}
            >
              Event Webhooks ({webhooksQuery.data?.subscriptions.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setTab("specs")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer whitespace-nowrap shrink-0 ${tab === "specs" ? "bg-[#1e293b] text-white" : "bg-transparent text-[#9aa7bd]"}`}
            >
              OpenAPI & AsyncAPI
            </button>
          </div>
        </div>
      </div>

      {tab === "bifrost" && (
        <div className="flex flex-col gap-5">
          <section className="os-surface flex flex-col gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#edf2f9] m-0">BiFrost Universal Router & /v1/chat/completions</h2>
              <p className="text-xs text-[#9aa7bd] mt-0.5 mb-0">
                Dispatches across Gemini Interactions API, Ollama local daemon, or FTS5-grounded local orchestrator with automatic failover.
              </p>
            </div>
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (prompt.trim()) dispatch.mutate();
              }}
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <select className="os-select" value={strategy} onChange={(e) => setStrategy(e.target.value as typeof strategy)}>
                  <option value="auto-capability">auto-capability</option>
                  <option value="local-first">local-first</option>
                  <option value="lowest-latency">lowest-latency</option>
                  <option value="failover-chain">failover-chain</option>
                </select>
                <input
                  className="os-input font-mono"
                  placeholder="Optional target model slug (e.g. gemini-4-hydrogen)"
                  value={modelSlug}
                  onChange={(e) => setModelSlug(e.target.value)}
                />
                <label className="flex items-center gap-2 text-xs text-[#edf2f9] cursor-pointer">
                  <input type="checkbox" className="w-auto" checked={includeKnowledge} onChange={(e) => setIncludeKnowledge(e.target.checked)} />
                  Inject FTS5 Knowledge Grounding
                </label>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  className="os-input flex-1"
                  placeholder="Enter completion or agent gateway request..."
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  required
                />
                <button className="os-btn-primary" disabled={dispatch.isPending || !prompt.trim()}>
                  <Play size={14} /> {dispatch.isPending ? "Routing..." : "Dispatch"}
                </button>
              </div>
            </form>
            {dispatch.data && (
              <div className="border-t border-[#1e2738] pt-3 flex flex-col gap-2">
                <div className="text-xs font-mono text-[#9aa7bd]">
                  Trace {dispatch.data.traceId.slice(0, 8)} · {dispatch.data.provider} · {dispatch.data.model} · {dispatch.data.latencyMs} ms · fallback: {String(dispatch.data.fallbackTriggered)}
                </div>
                <pre className="text-xs font-mono bg-[#080c14] border border-[#1e2738] rounded p-3 whitespace-pre-wrap text-[#dfe7f3] m-0">
                  {dispatch.data.output}
                </pre>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <section className="lg:col-span-2 os-surface flex flex-col gap-3">
              <h2 className="text-base font-semibold text-[#edf2f9] m-0">Active BiFrost Gateway Routes</h2>
              <div className="overflow-x-auto">
                <table className="os-table">
                  <thead>
                    <tr>
                      <th>Route</th>
                      <th>Strategy</th>
                      <th>Primary / Fallback</th>
                      <th className="text-right">Requests</th>
                      <th className="text-right">Avg ms</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {routesQuery.data?.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <div className="font-medium text-[#edf2f9]">{r.name}</div>
                          <div className="text-xs font-mono text-[#6c7a93]">{r.pathPrefix}</div>
                        </td>
                        <td className="font-mono text-xs">{r.strategy}</td>
                        <td className="font-mono text-xs">
                          {r.primaryTarget}
                          {r.fallbackTarget ? ` -> ${r.fallbackTarget}` : ""}
                        </td>
                        <td className="text-right font-mono tabular-nums">{r.requestsCount}</td>
                        <td className="text-right font-mono tabular-nums">{r.avgLatencyMs}</td>
                        <td className="text-right">
                          {confirmDeleteRouteId === r.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button type="button" className="os-btn-danger text-xs py-1 px-2" onClick={() => deleteRoute.mutate(r.id)}>
                                Confirm
                              </button>
                              <button type="button" className="os-btn-secondary text-xs py-1 px-2" onClick={() => setConfirmDeleteRouteId(null)}>
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button type="button" className="os-btn-danger" aria-label={`Delete route ${r.name}`} onClick={() => setConfirmDeleteRouteId(r.id)}>
                              <Trash2 size={13} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <form
              className="os-surface flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                createRoute.mutate();
              }}
            >
              <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
                <Plus size={16} /> Add Gateway Route
              </h2>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Route Name<input className="os-input" value={routeName} onChange={(e) => setRouteName(e.target.value)} required /></label>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Path Prefix<input className="os-input font-mono" value={pathPrefix} onChange={(e) => setPathPrefix(e.target.value)} required /></label>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Primary Target<input className="os-input font-mono" value={primaryTarget} onChange={(e) => setPrimaryTarget(e.target.value)} required /></label>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Fallback Target<input className="os-input font-mono" value={fallbackTarget} onChange={(e) => setFallbackTarget(e.target.value)} /></label>
              <button className="os-btn-primary" disabled={createRoute.isPending}>Save Route</button>
            </form>
          </div>
        </div>
      )}

      {tab === "webhooks" && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <form
              className="os-surface flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                createWebhook.mutate();
              }}
            >
              <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
                <Webhook size={16} /> Register Outbound Event Webhook (HTTPS + HMAC-SHA256)
              </h2>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Subscription Name<input className="os-input" value={whName} onChange={(e) => setWhName(e.target.value)} placeholder="e.g. Ops Slack Relay" required /></label>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">HTTPS Target URL<input type="url" className="os-input font-mono" value={whUrl} onChange={(e) => setWhUrl(e.target.value)} placeholder="https://example.com/hooks/gsos" required /></label>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Subscribed Events (comma-separated or *)<input className="os-input font-mono text-xs" value={whEvents} onChange={(e) => setWhEvents(e.target.value)} /></label>
              <button className="os-btn-primary self-start" disabled={createWebhook.isPending}>Register Webhook</button>
              {createWebhook.isError && <p role="alert" className="text-xs text-[#f87171] m-0">{createWebhook.error.message}</p>}
            </form>

            <form
              className="os-surface flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                triggerInbound.mutate();
              }}
            >
              <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
                <Send size={16} /> Simulate Inbound Event Trigger
              </h2>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Channel (/api/webhooks/inbound/:channel)<input className="os-input font-mono" value={inboundChannel} onChange={(e) => setInboundChannel(e.target.value)} /></label>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">JSON Payload<textarea className="os-textarea font-mono text-xs" rows={3} value={inboundPayload} onChange={(e) => setInboundPayload(e.target.value)} /></label>
              <button className="os-btn-primary self-start" disabled={triggerInbound.isPending}>Send Inbound Event</button>
            </form>
          </div>

          <section className="os-surface flex flex-col gap-3">
            <h2 className="text-base font-semibold text-[#edf2f9] m-0">Webhook Subscriptions & Delivery Ledger</h2>
            <div className="divide-y divide-[#1e2738]">
              {webhooksQuery.data?.subscriptions.length === 0 && (
                <p className="text-xs text-[#6c7a93] py-3 m-0">No outbound webhooks registered yet.</p>
              )}
              {webhooksQuery.data?.subscriptions.map((wh) => (
                <div key={wh.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-[#edf2f9]">{wh.name}</div>
                    <div className="text-xs font-mono text-[#6c7a93]">{wh.targetUrl} · {wh.events.join(", ")} · {wh.deliveryCount} sent</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusTag status={wh.enabled ? "READY" : "PAUSED"} />
                    <button
                      type="button"
                      className="os-btn-secondary text-xs py-1 px-2.5"
                      onClick={() => toggleWebhook.mutate({ id: wh.id, enabled: !wh.enabled })}
                    >
                      {wh.enabled ? "Pause" : "Enable"}
                    </button>
                    <button type="button" className="os-btn-secondary text-xs py-1 px-2.5" onClick={() => pingWebhook.mutate(wh.id)}>Ping</button>
                    {confirmDeleteWebhookId === wh.id ? (
                      <div className="flex items-center gap-1.5">
                        <button type="button" className="os-btn-danger text-xs py-1 px-2" onClick={() => deleteWebhook.mutate(wh.id)}>
                          Confirm
                        </button>
                        <button type="button" className="os-btn-secondary text-xs py-1 px-2" onClick={() => setConfirmDeleteWebhookId(null)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button type="button" className="os-btn-danger" aria-label={`Delete webhook ${wh.name}`} onClick={() => setConfirmDeleteWebhookId(wh.id)}>
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="overflow-x-auto border-t border-[#1e2738] pt-3">
              <table className="os-table">
                <thead>
                  <tr><th>Direction</th><th>Event</th><th>Target</th><th>Status</th><th className="text-right">Duration</th></tr>
                </thead>
                <tbody>
                  {webhooksQuery.data?.deliveries.map((d) => (
                    <tr key={d.id}>
                      <td className="font-mono text-xs">{d.direction}</td>
                      <td className="font-mono text-xs text-[#edf2f9]">{d.eventType}</td>
                      <td className="text-xs truncate max-w-xs">{d.webhookName} — {d.payloadSummary}</td>
                      <td><StatusTag status={d.success ? "VERIFIED" : "FAILED"} /></td>
                      <td className="text-right font-mono tabular-nums">{d.durationMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === "specs" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="os-surface flex flex-col gap-2">
            <h2 className="text-base font-semibold text-[#edf2f9] m-0">OpenAPI 3.1 Specification</h2>
            <pre className="text-xs font-mono bg-[#080c14] border border-[#1e2738] rounded p-3 overflow-auto max-h-[520px] text-[#dfe7f3] m-0">
              {openApiQuery.data?.spec ?? "Loading OpenAPI spec..."}
            </pre>
          </section>
          <section className="os-surface flex flex-col gap-2">
            <h2 className="text-base font-semibold text-[#edf2f9] m-0">AsyncAPI 3.0 Event Channels</h2>
            <pre className="text-xs font-mono bg-[#080c14] border border-[#1e2738] rounded p-3 overflow-auto max-h-[520px] text-[#dfe7f3] m-0">
              {asyncApiQuery.data?.spec ?? "Loading AsyncAPI spec..."}
            </pre>
          </section>
        </div>
      )}
    </div>
  );
}
