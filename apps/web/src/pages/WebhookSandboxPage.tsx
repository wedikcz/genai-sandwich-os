import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AgentProfile,
  PlaywrightSearchResponse,
  WebhookSandboxSimulationResult,
  WebhookTriggerRuleRecord
} from "@genai-sandwich/contracts";
import { ExternalLink, FlaskConical, Globe, Play, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { api, useOsEventStream } from "../lib/api";
import { StatusTag } from "../components/StatusTag";

type SandboxPreset = {
  id: string;
  label: string;
  channel: string;
  eventType: string;
  queryOverride: string;
  payload: string;
};

const PRESETS: SandboxPreset[] = [
  {
    id: "cve",
    label: "Security CVE Advisory",
    channel: "security",
    eventType: "security.cve",
    queryOverride: "OpenSSL HTTP/2 security advisory mitigation guidance",
    payload: JSON.stringify(
      {
        cve: "CVE-2025-32433",
        component: "gateway-edge-tls",
        severity: "CRITICAL",
        summary: "Remote pre-auth protocol flaw reported in upstream dependency"
      },
      null,
      2
    )
  },
  {
    id: "release",
    label: "GitHub Release Published",
    channel: "github",
    eventType: "github.release",
    queryOverride: "Model Context Protocol specification release notes",
    payload: JSON.stringify(
      {
        repository: "modelcontextprotocol/specification",
        tag: "2025-03-26",
        author: "release-bot",
        notes: "Streamable HTTP transport and scoped authorization updates"
      },
      null,
      2
    )
  },
  {
    id: "web-watch",
    label: "Web Docs Monitor",
    channel: "monitor",
    eventType: "web.changed",
    queryOverride: "Playwright headless Chromium security best practices",
    payload: JSON.stringify(
      {
        topic: "Playwright headless Chromium security",
        url: "https://playwright.dev/docs/intro",
        changeType: "release-note-update"
      },
      null,
      2
    )
  }
];

function isSafeHttpsUrl(raw: string): boolean {
  return raw.startsWith("https://");
}

function extractHostname(raw: string): string {
  try {
    return new URL(raw).hostname;
  } catch {
    return "external";
  }
}

export function WebhookSandboxPage() {
  const queryClient = useQueryClient();
  const { events, connected } = useOsEventStream(30);

  // Simulator State
  const [channel, setChannel] = useState(PRESETS[0].channel);
  const [eventType, setEventType] = useState(PRESETS[0].eventType);
  const [payloadText, setPayloadText] = useState(PRESETS[0].payload);
  const [selectedRuleId, setSelectedRuleId] = useState<string>("");
  const [overrideQuery, setOverrideQuery] = useState(PRESETS[0].queryOverride);
  const [deepExtract, setDeepExtract] = useState(false);
  const [signPayload, setSignPayload] = useState(true);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [lastSimulation, setLastSimulation] = useState<WebhookSandboxSimulationResult | null>(null);

  // Trigger Rule Form State
  const [ruleName, setRuleName] = useState("");
  const [ruleChannel, setRuleChannel] = useState("security");
  const [ruleEventFilter, setRuleEventFilter] = useState("security.cve");
  const [ruleTargetType, setRuleTargetType] = useState<"agent" | "autonomous-loop">("autonomous-loop");
  const [ruleAgentId, setRuleAgentId] = useState("");
  const [rulePromptTemplate, setRulePromptTemplate] = useState(
    "Investigate {{event}} for {{cve}} / {{component}} using live web evidence and produce mitigation steps."
  );
  const [ruleSearchEnabled, setRuleSearchEnabled] = useState(true);
  const [ruleSearchTemplate, setRuleSearchTemplate] = useState("{{cve}} {{component}} advisory mitigation");
  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<string | null>(null);

  // Playwright Direct Search Lab State
  const [pwQuery, setPwQuery] = useState("OWASP LLM Top 10 prompt injection mitigation");
  const [pwDomains, setPwDomains] = useState("");
  const [pwTargetUrl, setPwTargetUrl] = useState("");
  const [pwDeepExtract, setPwDeepExtract] = useState(false);
  const [lastSearch, setLastSearch] = useState<PlaywrightSearchResponse | null>(null);

  const rulesQuery = useQuery({
    queryKey: ["webhook-rules"],
    queryFn: () => api<WebhookTriggerRuleRecord[]>("/api/webhooks/rules")
  });
  const agentsQuery = useQuery({
    queryKey: ["agents"],
    queryFn: () => api<AgentProfile[]>("/api/agents")
  });
  const searchHistoryQuery = useQuery({
    queryKey: ["web-search-history"],
    queryFn: () => api<PlaywrightSearchResponse[]>("/api/web-search/history")
  });

  const simulateMutation = useMutation({
    mutationFn: (parsedPayload: Record<string, unknown>) =>
      api<WebhookSandboxSimulationResult>("/api/webhooks/sandbox/simulate", {
        method: "POST",
        body: JSON.stringify({
          channel,
          eventType,
          payload: parsedPayload,
          ruleId: selectedRuleId || undefined,
          overridePlaywrightQuery: overrideQuery.trim() || undefined,
          deepExtract,
          signPayload
        })
      }),
    onSuccess: (res) => {
      setLastSimulation(res);
      queryClient.invalidateQueries({ queryKey: ["webhook-rules"] });
      queryClient.invalidateQueries({ queryKey: ["webhooks"] });
      queryClient.invalidateQueries({ queryKey: ["web-search-history"] });
      queryClient.invalidateQueries({ queryKey: ["autonomous-loops"] });
    }
  });

  const createRuleMutation = useMutation({
    mutationFn: () =>
      api<WebhookTriggerRuleRecord>("/api/webhooks/rules", {
        method: "POST",
        body: JSON.stringify({
          name: ruleName,
          channel: ruleChannel,
          eventFilter: ruleEventFilter,
          targetType: ruleTargetType,
          targetAgentId: ruleTargetType === "agent" && ruleAgentId ? ruleAgentId : null,
          promptTemplate: rulePromptTemplate,
          enablePlaywrightSearch: ruleSearchEnabled,
          searchQueryTemplate: ruleSearchEnabled ? ruleSearchTemplate : null
        })
      }),
    onSuccess: () => {
      setRuleName("");
      queryClient.invalidateQueries({ queryKey: ["webhook-rules"] });
    }
  });

  const toggleRuleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api<WebhookTriggerRuleRecord>(`/api/webhooks/rules/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled })
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhook-rules"] })
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (id: string) => api(`/api/webhooks/rules/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDeleteRuleId(null);
      queryClient.invalidateQueries({ queryKey: ["webhook-rules"] });
    }
  });

  const playwrightSearchMutation = useMutation({
    mutationFn: () =>
      api<PlaywrightSearchResponse>("/api/web-search/playwright", {
        method: "POST",
        body: JSON.stringify({
          query: pwQuery.trim() || pwTargetUrl.trim(),
          targetUrl: pwTargetUrl.trim() || undefined,
          includeDomains: pwDomains
            .split(",")
            .map((d) => d.trim())
            .filter(Boolean),
          maxResults: 4,
          deepExtract: pwDeepExtract
        })
      }),
    onSuccess: (res) => {
      setLastSearch(res);
      queryClient.invalidateQueries({ queryKey: ["web-search-history"] });
    }
  });

  function applyPreset(preset: SandboxPreset) {
    setChannel(preset.channel);
    setEventType(preset.eventType);
    setPayloadText(preset.payload);
    setOverrideQuery(preset.queryOverride);
    setJsonError(null);
  }

  function handleSimulate(e: React.FormEvent) {
    e.preventDefault();
    try {
      const parsed = JSON.parse(payloadText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setJsonError("Payload must be a valid JSON object.");
        return;
      }
      setJsonError(null);
      simulateMutation.mutate(parsed as Record<string, unknown>);
    } catch {
      setJsonError("Invalid JSON syntax in payload.");
    }
  }

  const sandboxEvents = events.filter(
    (evt) => evt.eventType === "webhook.sandbox.simulated" || evt.eventType === "web.search.completed"
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6c7a93] mb-1">
            HMAC-SHA256 Webhook Simulator · Event Trigger Rules · Playwright Headless Web Search
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#edf2f9] m-0">Webhook Sandbox & Web Search</h1>
        </div>
        <span className="font-mono text-xs text-[#9aa7bd] tabular-nums">
          {rulesQuery.data?.length ?? 0} trigger rules · {searchHistoryQuery.data?.length ?? 0} web searches ·{" "}
          {connected ? "SSE Live" : "SSE Reconnecting"}
        </span>
      </div>

      {/* Interactive Webhook Event Sandbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-5 os-surface flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
              <FlaskConical size={16} className="text-[#34d399]" /> Event Payload Simulator
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="os-btn-secondary text-xs py-1 px-2.5"
                  onClick={() => applyPreset(preset)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <form className="flex flex-col gap-3" onSubmit={handleSimulate}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
                Inbound Channel
                <input className="os-input font-mono" value={channel} onChange={(e) => setChannel(e.target.value)} required />
              </label>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
                Event Type
                <input className="os-input font-mono" value={eventType} onChange={(e) => setEventType(e.target.value)} required />
              </label>
            </div>

            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
              Target Trigger Rule (optional — auto-matches by channel/event if blank)
              <select className="os-select font-mono text-xs" value={selectedRuleId} onChange={(e) => setSelectedRuleId(e.target.value)}>
                <option value="">Auto-match active rule</option>
                {rulesQuery.data?.map((rule) => (
                  <option key={rule.id} value={rule.id}>
                    {rule.name} ({rule.channel} · {rule.targetType})
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
              Playwright Search Enrichment Query (optional override)
              <input
                className="os-input"
                value={overrideQuery}
                onChange={(e) => setOverrideQuery(e.target.value)}
                placeholder="Leave blank to use rule template..."
              />
            </label>

            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
              Webhook JSON Payload
              <textarea
                className="os-textarea font-mono text-xs"
                rows={6}
                value={payloadText}
                onChange={(e) => setPayloadText(e.target.value)}
              />
            </label>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-[#edf2f9] cursor-pointer">
                <input type="checkbox" className="w-auto" checked={signPayload} onChange={(e) => setSignPayload(e.target.checked)} />
                Sign with HMAC-SHA256
              </label>
              <label className="flex items-center gap-2 text-xs text-[#edf2f9] cursor-pointer">
                <input type="checkbox" className="w-auto" checked={deepExtract} onChange={(e) => setDeepExtract(e.target.checked)} />
                Playwright Deep Page Extract
              </label>
            </div>

            {jsonError && <p role="alert" className="text-xs text-[#f87171] m-0">{jsonError}</p>}
            {simulateMutation.isError && <p role="alert" className="text-xs text-[#f87171] m-0">{simulateMutation.error.message}</p>}

            <button className="os-btn-primary" disabled={simulateMutation.isPending}>
              <Play size={14} /> {simulateMutation.isPending ? "Simulating Trigger & Playwright..." : "Simulate Webhook Trigger"}
            </button>
          </form>
        </section>

        {/* Simulation Trace Output */}
        <section className="lg:col-span-7 os-surface flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
              <ShieldCheck size={16} className="text-[#34d399]" /> Simulation & Agent Execution Trace
            </h2>
            {lastSimulation && (
              <div className="flex items-center gap-2">
                <StatusTag status={lastSimulation.signatureVerified ? "VERIFIED" : "FAILED"} />
                <span className="font-mono text-xs text-[#9aa7bd] tabular-nums">{lastSimulation.durationMs} ms</span>
              </div>
            )}
          </div>

          {!lastSimulation ? (
            <div className="py-8 text-center border border-dashed border-[#1e2738] rounded-lg">
              <p className="text-xs text-[#9aa7bd] m-0">
                Run a webhook simulation on the left to inspect HMAC-SHA256 verification, Playwright live web intelligence, and triggered sub-agent execution.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="bg-[#080c14] border border-[#1e2738] rounded p-3 flex flex-col gap-1 text-xs font-mono">
                <div className="text-[#edf2f9]">
                  {lastSimulation.channel} · {lastSimulation.eventType} · matched rule:{" "}
                  {lastSimulation.matchedRule ? lastSimulation.matchedRule.name : "none (logged only)"}
                </div>
                <div className="text-[#6c7a93] truncate">{lastSimulation.signatureHeader}</div>
              </div>

              {lastSimulation.playwrightSearch && (
                <div className="flex flex-col gap-2 border-t border-[#1e2738] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#edf2f9]">
                      Playwright Web Intelligence · {lastSimulation.playwrightSearch.engine}
                    </span>
                    <span className="font-mono text-xs text-[#9aa7bd] tabular-nums">
                      {lastSimulation.playwrightSearch.results.length} hits · {lastSimulation.playwrightSearch.durationMs} ms
                    </span>
                  </div>
                  <div className="divide-y divide-[#1e2738]">
                    {lastSimulation.playwrightSearch.results.map((item) => (
                      <div key={item.url} className="py-2 flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[#edf2f9]">{item.title}</span>
                          {isSafeHttpsUrl(item.url) && (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-mono text-[#34d399] inline-flex items-center gap-1 shrink-0"
                            >
                              {extractHostname(item.url)} <ExternalLink size={11} />
                            </a>
                          )}
                        </div>
                        <p className="text-xs text-[#9aa7bd] m-0">{item.snippet}</p>
                        {item.extractedText && (
                          <pre className="text-[11px] font-mono bg-[#080c14] border border-[#1e2738] rounded p-2 whitespace-pre-wrap text-[#dfe7f3] max-h-28 overflow-y-auto m-0">
                            {item.extractedText}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {lastSimulation.agentTask && (
                <div className="flex flex-col gap-2 border-t border-[#1e2738] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#34d399]">
                      Triggered Agent: {lastSimulation.agentTask.agentName} ({lastSimulation.agentTask.modelUsed})
                    </span>
                    <StatusTag status={lastSimulation.agentTask.status} />
                  </div>
                  <pre className="text-xs font-mono bg-[#080c14] border border-[#1e2738] rounded p-3 whitespace-pre-wrap text-[#dfe7f3] max-h-56 overflow-y-auto m-0">
                    {lastSimulation.agentTask.output}
                  </pre>
                </div>
              )}

              {lastSimulation.autonomousLoop && (
                <div className="flex flex-col gap-2 border-t border-[#1e2738] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#34d399]">
                      Triggered Autonomous Loop ({lastSimulation.autonomousLoop.iterationsCompleted} steps ·{" "}
                      {lastSimulation.autonomousLoop.reflectionLogs.length} reflection logs)
                    </span>
                    <StatusTag status={lastSimulation.autonomousLoop.status} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {lastSimulation.autonomousLoop.reflectionLogs.map((log) => (
                      <div key={log.id} className="bg-[#080c14] border border-[#1e2738] rounded p-2 text-xs">
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#9aa7bd]">
                          <span>
                            {log.phase} · {log.agentName}
                          </span>
                          <StatusTag status={log.decision} />
                        </div>
                        <p className="text-xs text-[#dfe7f3] mt-1 mb-0">{log.observation}</p>
                      </div>
                    ))}
                  </div>
                  <pre className="text-xs font-mono bg-[#080c14] border border-[#1e2738] rounded p-3 whitespace-pre-wrap text-[#dfe7f3] max-h-48 overflow-y-auto m-0">
                    {lastSimulation.autonomousLoop.finalSynthesis}
                  </pre>
                </div>
              )}
            </div>
          )}

          {sandboxEvents.length > 0 && (
            <div className="border-t border-[#1e2738] pt-3 flex flex-col gap-1">
              <span className="text-xs font-mono text-[#6c7a93]">Live SSE Sandbox & Web Search Events</span>
              {sandboxEvents.slice(0, 4).map((evt) => (
                <div key={evt.id} className="text-[11px] font-mono text-[#9aa7bd] truncate tabular-nums">
                  {new Date(evt.timestamp).toLocaleTimeString()} · {evt.eventType} · {JSON.stringify(evt.payload)}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Trigger Rules Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <form
          className="lg:col-span-5 os-surface flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            createRuleMutation.mutate();
          }}
        >
          <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
            <Plus size={16} /> Create Event Trigger Rule
          </h2>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
            Rule Name
            <input className="os-input" value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="e.g. Critical CVE Playwright Triage" required />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
              Channel
              <input className="os-input font-mono" value={ruleChannel} onChange={(e) => setRuleChannel(e.target.value)} required />
            </label>
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
              Event Filter (* or exact)
              <input className="os-input font-mono" value={ruleEventFilter} onChange={(e) => setRuleEventFilter(e.target.value)} required />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
              Trigger Target
              <select className="os-select" value={ruleTargetType} onChange={(e) => setRuleTargetType(e.target.value as "agent" | "autonomous-loop")}>
                <option value="autonomous-loop">Autonomous Loop</option>
                <option value="agent">Single Omni Agent</option>
              </select>
            </label>
            {ruleTargetType === "agent" && (
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
                Omni Agent
                <select className="os-select" value={ruleAgentId} onChange={(e) => setRuleAgentId(e.target.value)}>
                  <option value="">Default Agent</option>
                  {agentsQuery.data?.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
            Prompt Template (supports {"{{field}}"} and {"{{payload}}"})
            <textarea className="os-textarea font-mono text-xs" rows={2} value={rulePromptTemplate} onChange={(e) => setRulePromptTemplate(e.target.value)} required />
          </label>
          <label className="flex items-center gap-2 text-xs text-[#edf2f9] cursor-pointer">
            <input type="checkbox" className="w-auto" checked={ruleSearchEnabled} onChange={(e) => setRuleSearchEnabled(e.target.checked)} />
            Auto-run Playwright Web Search before agent trigger
          </label>
          {ruleSearchEnabled && (
            <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
              Playwright Query Template
              <input className="os-input font-mono text-xs" value={ruleSearchTemplate} onChange={(e) => setRuleSearchTemplate(e.target.value)} />
            </label>
          )}
          <button className="os-btn-primary" disabled={createRuleMutation.isPending || !ruleName.trim()}>
            Save Trigger Rule
          </button>
          {createRuleMutation.isError && <p role="alert" className="text-xs text-[#f87171] m-0">{createRuleMutation.error.message}</p>}
        </form>

        <section className="lg:col-span-7 os-surface flex flex-col gap-3">
          <h2 className="text-base font-semibold text-[#edf2f9] m-0">Active Event-Driven Trigger Rules</h2>
          <div className="divide-y divide-[#1e2738]">
            {rulesQuery.data?.map((rule) => (
              <div key={rule.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-[#edf2f9]">{rule.name}</span>
                    <StatusTag status={rule.enabled ? "READY" : "PAUSED"} />
                  </div>
                  <div className="text-xs font-mono text-[#6c7a93] mt-0.5 tabular-nums">
                    {rule.channel} · {rule.eventFilter} · target: {rule.targetType}
                    {rule.targetAgentName ? ` (${rule.targetAgentName})` : ""} ·{" "}
                    {rule.enablePlaywrightSearch ? "Playwright enabled" : "no search"} · {rule.triggerCount} triggers
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="os-btn-secondary text-xs py-1 px-2.5"
                    onClick={() => toggleRuleMutation.mutate({ id: rule.id, enabled: !rule.enabled })}
                  >
                    {rule.enabled ? "Pause" : "Enable"}
                  </button>
                  {confirmDeleteRuleId === rule.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        className="os-btn-danger text-xs py-1 px-2.5"
                        onClick={() => deleteRuleMutation.mutate(rule.id)}
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        className="os-btn-secondary text-xs py-1 px-2"
                        onClick={() => setConfirmDeleteRuleId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="os-btn-danger"
                      aria-label={`Delete rule ${rule.name}`}
                      onClick={() => setConfirmDeleteRuleId(rule.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Standalone Playwright Advanced Web Search Lab */}
      <section className="os-surface flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
              <Globe size={16} className="text-[#34d399]" /> Playwright Advanced Web Search Lab
            </h2>
            <p className="text-xs text-[#9aa7bd] mt-0.5 mb-0">
              Executes headless Chromium with SSRF-blocked network routing (HTTPS-only, blocks private/loopback DNS targets) and optional deep content extraction.
            </p>
          </div>
        </div>

        <form
          className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            playwrightSearchMutation.mutate();
          }}
        >
          <label className="md:col-span-4 text-xs text-[#9aa7bd] flex flex-col gap-1">
            Search Query
            <input className="os-input" value={pwQuery} onChange={(e) => setPwQuery(e.target.value)} placeholder="Search query..." />
          </label>
          <label className="md:col-span-3 text-xs text-[#9aa7bd] flex flex-col gap-1">
            Domain Filters (comma-separated)
            <input className="os-input font-mono text-xs" value={pwDomains} onChange={(e) => setPwDomains(e.target.value)} placeholder="owasp.org, github.com" />
          </label>
          <label className="md:col-span-3 text-xs text-[#9aa7bd] flex flex-col gap-1">
            Direct HTTPS Target URL (optional)
            <input className="os-input font-mono text-xs" value={pwTargetUrl} onChange={(e) => setPwTargetUrl(e.target.value)} placeholder="https://example.com" />
          </label>
          <div className="md:col-span-2 flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs text-[#edf2f9] cursor-pointer whitespace-nowrap">
              <input type="checkbox" className="w-auto" checked={pwDeepExtract} onChange={(e) => setPwDeepExtract(e.target.checked)} />
              Deep
            </label>
            <button className="os-btn-primary" disabled={playwrightSearchMutation.isPending || (!pwQuery.trim() && !pwTargetUrl.trim())}>
              {playwrightSearchMutation.isPending ? "Searching..." : "Search"}
            </button>
          </div>
        </form>

        {playwrightSearchMutation.isError && (
          <p role="alert" className="text-xs text-[#f87171] m-0">
            {playwrightSearchMutation.error.message}
          </p>
        )}

        {lastSearch && (
          <div className="border-t border-[#1e2738] pt-3 flex flex-col gap-2">
            <div className="text-xs font-mono text-[#9aa7bd] tabular-nums">
              Engine: {lastSearch.engine} · {lastSearch.results.length} results · {lastSearch.durationMs} ms
            </div>
            {lastSearch.warnings.length > 0 && (
              <div className="text-xs text-[#fbbf24]">{lastSearch.warnings.join(" | ")}</div>
            )}
            <div className="divide-y divide-[#1e2738]">
              {lastSearch.results.map((r) => (
                <div key={r.url} className="py-2 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#edf2f9]">{r.title}</span>
                    {isSafeHttpsUrl(r.url) && (
                      <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-xs font-mono text-[#34d399] inline-flex items-center gap-1 shrink-0">
                        {extractHostname(r.url)} <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                  <p className="text-xs text-[#9aa7bd] m-0">{r.snippet}</p>
                  {r.headings && r.headings.length > 0 && (
                    <div className="text-[11px] font-mono text-[#6c7a93]">Headings: {r.headings.join(" · ")}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="overflow-x-auto border-t border-[#1e2738] pt-3">
          <table className="os-table">
            <thead>
              <tr>
                <th>Query</th>
                <th>Engine</th>
                <th className="text-right">Results</th>
                <th className="text-right">Duration</th>
                <th className="text-right">Time</th>
              </tr>
            </thead>
            <tbody>
              {searchHistoryQuery.data?.slice(0, 8).map((s) => (
                <tr key={s.id}>
                  <td className="text-xs text-[#edf2f9] max-w-md truncate">{s.query}</td>
                  <td className="font-mono text-xs">{s.engine}</td>
                  <td className="text-right font-mono tabular-nums">{s.results.length}</td>
                  <td className="text-right font-mono tabular-nums">{s.durationMs} ms</td>
                  <td className="text-right font-mono text-xs tabular-nums">{new Date(s.createdAt).toLocaleTimeString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
