import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  AgentProfile,
  AuditLogRecord,
  AutonomousLoopRunRecord,
  DatabaseConnectorRecord,
  DefenseCaseRecord,
  GatewayRouteRecord,
  McpServerRecord,
  MitigationPlaybookRecord,
  ModelRecord,
  MoeTeamRunRecord,
  ObservabilitySnapshot,
  OpenWeightCatalogItem,
  OsEventEnvelope,
  PlaywrightSearchResponse,
  WebhookSubscriptionRecord,
  WebhookTriggerRuleRecord,
  WebRtpRoomSnapshot,
  WorkflowDefinitionRecord
} from "@genai-sandwich/contracts";
import { Activity, Pause, Play, Radio } from "lucide-react";
import { api, useOsEventStream } from "../lib/api";
import { StatusTag } from "../components/StatusTag";
import { ThemeSwitcher } from "../components/ThemeSwitcher";

type AllRegistryPayload = {
  models: ModelRecord[];
  catalog: OpenWeightCatalogItem[];
  agents: AgentProfile[];
  mcpServers: McpServerRecord[];
  databases: DatabaseConnectorRecord[];
  gatewayRoutes: GatewayRouteRecord[];
  webhooks: WebhookSubscriptionRecord[];
  webhookTriggerRules?: WebhookTriggerRuleRecord[];
  workflows: WorkflowDefinitionRecord[];
  autonomousLoops?: AutonomousLoopRunRecord[];
  webSearches?: PlaywrightSearchResponse[];
  moeRuns?: MoeTeamRunRecord[];
  defenseCases?: DefenseCaseRecord[];
  defensePlaybooks?: MitigationPlaybookRecord[];
  webrtpRooms?: WebRtpRoomSnapshot[];
};

export function RegistryObservabilityPage() {
  const [filter, setFilter] = useState("");
  const [eventFilter, setEventFilter] = useState("");
  const [tickerPaused, setTickerPaused] = useState(false);
  const [frozenEvents, setFrozenEvents] = useState<OsEventEnvelope[] | null>(null);
  const [hoveredBucketIdx, setHoveredBucketIdx] = useState<number | null>(null);

  const registryQuery = useQuery({
    queryKey: ["all-registry"],
    queryFn: () => api<AllRegistryPayload>("/api/registry/all")
  });
  const obsQuery = useQuery({
    queryKey: ["observability"],
    queryFn: () => api<ObservabilitySnapshot>("/api/observability"),
    refetchInterval: 3000
  });
  const auditQuery = useQuery({
    queryKey: ["audit"],
    queryFn: () => api<AuditLogRecord[]>("/api/audit?limit=50")
  });
  const sseStream = useOsEventStream(50);

  const mergedEvents = useMemo(() => {
    const map = new Map<string, OsEventEnvelope>();
    for (const ev of sseStream.events) {
      map.set(ev.id, ev);
    }
    for (const ev of obsQuery.data?.recentEvents ?? []) {
      if (!map.has(ev.id)) {
        map.set(ev.id, ev);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
      .slice(0, 40);
  }, [sseStream.events, obsQuery.data?.recentEvents]);

  const activeEvents = useMemo(() => {
    const source = tickerPaused && frozenEvents ? frozenEvents : mergedEvents;
    const eq = eventFilter.trim().toLowerCase();
    if (!eq) return source;
    return source.filter(
      (ev) =>
        ev.eventType.toLowerCase().includes(eq) ||
        ev.channel.toLowerCase().includes(eq) ||
        JSON.stringify(ev.payload).toLowerCase().includes(eq)
    );
  }, [tickerPaused, frozenEvents, mergedEvents, eventFilter]);

  const togglePause = () => {
    if (!tickerPaused) {
      setFrozenEvents(mergedEvents);
      setTickerPaused(true);
    } else {
      setFrozenEvents(null);
      setTickerPaused(false);
    }
  };

  const buckets = useMemo(() => obsQuery.data?.throughputSeries ?? [], [obsQuery.data?.throughputSeries]);
  const maxVolume = useMemo(
    () => Math.max(4, ...buckets.map((b) => Math.max(b.requests, b.events))),
    [buckets]
  );
  const maxLatency = useMemo(
    () => Math.max(10, ...buckets.map((b) => b.avgLatencyMs)),
    [buckets]
  );
  const activeBucket =
    hoveredBucketIdx !== null && buckets[hoveredBucketIdx]
      ? buckets[hoveredBucketIdx]
      : buckets[buckets.length - 1] ?? null;

  const q = filter.trim().toLowerCase();
  const unifiedEntries = [
    ...(registryQuery.data?.agents.map((a) => ({ kind: "Agent", name: a.name, detail: `${a.role} · ${a.modalities.join("/")}`, status: a.status })) ?? []),
    ...(registryQuery.data?.models.map((m) => ({ kind: "Installed Model", name: m.name, detail: `${m.provider} · ${m.license}`, status: m.status })) ?? []),
    ...(registryQuery.data?.catalog.map((c) => ({ kind: "Catalog Model", name: c.name, detail: `${c.parameters} · ${c.quantization} · ${c.license}`, status: c.runtimeType })) ?? []),
    ...(registryQuery.data?.mcpServers.map((s) => ({ kind: "MCP Server", name: s.name, detail: `${s.transport} · ${s.tools.length} tools`, status: s.status })) ?? []),
    ...(registryQuery.data?.databases.map((d) => ({ kind: "Database", name: d.name, detail: `${d.engine} · ${d.dsnMasked}`, status: d.status })) ?? []),
    ...(registryQuery.data?.gatewayRoutes.map((r) => ({ kind: "Gateway Route", name: r.name, detail: `${r.pathPrefix} -> ${r.primaryTarget}`, status: r.enabled ? "READY" : "PAUSED" })) ?? []),
    ...(registryQuery.data?.webhooks.map((w) => ({ kind: "Webhook", name: w.name, detail: w.targetUrl, status: w.enabled ? "READY" : "PAUSED" })) ?? []),
    ...(registryQuery.data?.webhookTriggerRules?.map((tr) => ({ kind: "Trigger Rule", name: tr.name, detail: `${tr.channel} · ${tr.eventFilter} -> ${tr.targetType}`, status: tr.enabled ? "READY" : "PAUSED" })) ?? []),
    ...(registryQuery.data?.workflows.map((wf) => ({ kind: "Workflow", name: wf.name, detail: "7-phase pipeline", status: "READY" })) ?? []),
    ...(registryQuery.data?.autonomousLoops?.map((al) => ({ kind: "Autonomous Loop", name: al.objective.slice(0, 64), detail: `${al.iterationsCompleted} steps · ${al.reflectionLogs.length} reflections`, status: al.status })) ?? []),
    ...(registryQuery.data?.webSearches?.map((ws) => ({ kind: "Web Search", name: ws.query.slice(0, 64), detail: `${ws.engine} · ${ws.results.length} hits`, status: ws.engine === "error" ? "ERROR" : "VERIFIED" })) ?? []),
    ...(registryQuery.data?.moeRuns?.map((moe) => ({ kind: "SuperMoE", name: moe.objective.slice(0, 64), detail: `${moe.experts.length} experts · ${moe.reflectionRounds} rounds`, status: "COMPLETED" })) ?? []),
    ...(registryQuery.data?.webrtpRooms?.map((rm) => ({ kind: "WebRTP Room", name: rm.roomId, detail: `${rm.peers.length} peers · ${rm.avgBitrateKbps} kbps avg`, status: rm.peers.length > 0 ? "CONNECTED" : "READY" })) ?? []),
    ...(registryQuery.data?.defenseCases?.map((dc) => ({ kind: "SOC Case", name: dc.title, detail: `${dc.severity} · ${dc.techniqueIds.join(", ")}`, status: dc.status })) ?? []),
    ...(registryQuery.data?.defensePlaybooks?.map((pb) => ({ kind: "Playbook", name: `${pb.techniqueId} · ${pb.techniqueName}`, detail: `${pb.platform} · ${pb.steps.length} steps`, status: "READY" })) ?? [])
  ].filter((item) => !q || item.name.toLowerCase().includes(q) || item.kind.toLowerCase().includes(q) || item.detail.toLowerCase().includes(q));

  // Chart coordinates
  const chartW = 640;
  const chartH = 190;
  const padL = 34;
  const padR = 34;
  const padT = 16;
  const padB = 26;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;
  const slotW = buckets.length ? innerW / buckets.length : innerW;
  const latencyPolyline = buckets
    .map((b, i) => {
      const cx = padL + i * slotW + slotW / 2;
      const cy = padT + innerH - (b.avgLatencyMs / maxLatency) * innerH;
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--text-muted)] mb-1">
            Unified OS Directory · Live SSE Event Ticker · Rolling 5s Throughput Telemetry
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] m-0">AllRegistry & Telemetry</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
            Uptime {obsQuery.data?.uptimeSeconds ?? 0}s · {obsQuery.data?.totalRequests ?? 0} req · avg {obsQuery.data?.avgLatencyMs ?? 0} ms
          </span>
          <ThemeSwitcher compact />
        </div>
      </div>

      {/* Real Measured Observability Metrics */}
      <section className="grid grid-cols-2 sm:grid-cols-6 gap-3">
        {[
          { label: "Uptime", value: `${obsQuery.data?.uptimeSeconds ?? 0}s` },
          { label: "API Requests", value: obsQuery.data?.totalRequests ?? 0 },
          { label: "4xx/5xx Errors", value: obsQuery.data?.errorCount ?? 0 },
          { label: "Avg Latency", value: `${obsQuery.data?.avgLatencyMs ?? 0} ms` },
          { label: "SSE Subscribers", value: obsQuery.data?.sseSubscribers ?? 0 },
          { label: "WebRTP Peers", value: obsQuery.data?.webrtp?.activePeers ?? 0 }
        ].map((metric) => (
          <div key={metric.label} className="os-surface p-4 flex flex-col gap-1">
            <span className="text-xs text-[var(--text-muted)]">{metric.label}</span>
            <span className="text-lg font-mono font-semibold tabular-nums text-[var(--text-primary)]">{metric.value}</span>
          </div>
        ))}
      </section>

      {/* Throughput Chart + Real-Time Event Ticker */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-7 os-surface flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)] m-0 flex items-center gap-2">
                <Activity size={16} className="text-[var(--accent-primary)]" /> Throughput & Latency (5s Buckets)
              </h2>
              <p className="text-xs text-[var(--text-muted)] m-0 mt-0.5">
                HTTP requests, domain SSE events, errors, and average response latency over active 5-second windows.
              </p>
            </div>
            {activeBucket && (
              <div className="text-xs font-mono tabular-nums text-[var(--text-secondary)] bg-[var(--bg-input)] border border-[var(--border-hairline)] px-2.5 py-1.5 rounded-md">
                {activeBucket.bucket} · {activeBucket.requests} req · {activeBucket.events} evt · {activeBucket.avgLatencyMs} ms
              </div>
            )}
          </div>

          <div className="bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg p-2">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-48 block"
              role="img"
              aria-label="Rolling 5-second throughput and latency chart"
            >
              {[0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padT + innerH * (1 - frac);
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="var(--border-hairline)"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      fill="var(--text-muted)"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {Math.round(maxVolume * frac)}
                    </text>
                    <text
                      x={chartW - padR + 6}
                      y={y + 3}
                      textAnchor="start"
                      fill="#fbbf24"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {Math.round(maxLatency * frac)}m
                    </text>
                  </g>
                );
              })}

              <line x1={padL} y1={padT + innerH} x2={chartW - padR} y2={padT + innerH} stroke="var(--border-strong)" />

              {buckets.map((bucket, idx) => {
                const xBase = padL + idx * slotW;
                const barW = Math.max(4, Math.min(12, slotW * 0.34));
                const reqH = (bucket.requests / maxVolume) * innerH;
                const evtH = (bucket.events / maxVolume) * innerH;
                const errH = (bucket.errors / maxVolume) * innerH;
                const showTick = idx === 0 || idx === buckets.length - 1 || idx % 4 === 0;

                return (
                  <g
                    key={`${bucket.bucket}-${idx}`}
                    onMouseEnter={() => setHoveredBucketIdx(idx)}
                    onMouseLeave={() => setHoveredBucketIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={xBase}
                      y={padT}
                      width={slotW}
                      height={innerH}
                      fill={hoveredBucketIdx === idx ? "rgba(255,255,255,0.03)" : "transparent"}
                    />
                    <rect
                      x={xBase + slotW / 2 - barW - 1}
                      y={padT + innerH - reqH}
                      width={barW}
                      height={Math.max(1, reqH)}
                      rx={2}
                      fill="var(--accent-primary)"
                      opacity={0.9}
                    />
                    <rect
                      x={xBase + slotW / 2 + 1}
                      y={padT + innerH - evtH}
                      width={barW}
                      height={Math.max(1, evtH)}
                      rx={2}
                      fill="#38bdf8"
                      opacity={0.85}
                    />
                    {bucket.errors > 0 && (
                      <rect
                        x={xBase + slotW / 2 - barW / 2}
                        y={padT + innerH - errH}
                        width={barW}
                        height={Math.max(2, errH)}
                        rx={1}
                        fill="#f87171"
                      />
                    )}
                    {showTick && (
                      <text
                        x={xBase + slotW / 2}
                        y={chartH - 7}
                        textAnchor="middle"
                        fill="var(--text-muted)"
                        fontSize="9"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {bucket.bucket.slice(3)}
                      </text>
                    )}
                  </g>
                );
              })}

              {buckets.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                  points={latencyPolyline}
                />
              )}
              {buckets.map((b, i) => {
                const cx = padL + i * slotW + slotW / 2;
                const cy = padT + innerH - (b.avgLatencyMs / maxLatency) * innerH;
                return <circle key={`pt-${b.bucket}-${i}`} cx={cx} cy={cy} r={hoveredBucketIdx === i ? 4 : 2.3} fill="#fbbf24" />;
              })}
            </svg>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[var(--accent-primary)] inline-block" /> HTTP Requests
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#38bdf8] inline-block" /> Domain Events
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-[#fbbf24] inline-block" /> Avg Latency (ms)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#f87171] inline-block" /> Errors
            </span>
          </div>
        </section>

        <section className="lg:col-span-5 os-surface flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio size={15} className={sseStream.connected ? "text-[var(--accent-primary)]" : "text-[var(--text-muted)]"} />
              <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">Real-Time Event Ticker</h2>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {sseStream.connected ? "SSE LIVE" : "SYNCING"}
              </span>
              <button type="button" className="os-btn-secondary text-xs py-1 px-2.5" onClick={togglePause}>
                {tickerPaused ? <Play size={12} /> : <Pause size={12} />}
                {tickerPaused ? "Resume" : "Pause"}
              </button>
            </div>
          </div>

          <input
            aria-label="Filter live events"
            className="os-input text-xs py-1.5"
            placeholder="Filter events by channel, type, or payload..."
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
          />

          <div className="max-h-60 overflow-y-auto divide-y divide-[var(--border-hairline)] bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg px-3">
            {activeEvents.length === 0 && (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center m-0">
                No SSE events captured yet. Dispatch a BiFrost query, sandbox simulation, or WebRTP connection to observe live frames.
              </p>
            )}
            {activeEvents.map((ev) => (
              <div key={ev.id} className="py-2 flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[var(--accent-primary)] truncate">{ev.eventType}</span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
                    {new Date(ev.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
                  [{ev.channel}] {JSON.stringify(ev.payload)}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Unified AllRegistry */}
      <section className="os-surface flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">AllRegistry Directory ({unifiedEntries.length})</h2>
          <input
            className="os-input w-64"
            placeholder="Search across all registries..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="os-table">
            <thead>
              <tr><th>Category</th><th>Name</th><th>Configuration</th><th>Status</th></tr>
            </thead>
            <tbody>
              {unifiedEntries.map((entry, idx) => (
                <tr key={`${entry.kind}-${entry.name}-${idx}`}>
                  <td className="font-mono text-xs whitespace-nowrap">{entry.kind}</td>
                  <td className="font-medium text-[var(--text-primary)]">{entry.name}</td>
                  <td className="text-xs font-mono text-[var(--text-secondary)]">{entry.detail}</td>
                  <td><StatusTag status={entry.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* HTTP Metrics + Audit Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <section className="os-surface flex flex-col gap-3">
          <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">Recent API Telemetry</h2>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="os-table">
              <thead><tr><th>Method</th><th>Endpoint</th><th>Status</th><th className="text-right">Duration</th></tr></thead>
              <tbody>
                {obsQuery.data?.recentMetrics.map((m, idx) => (
                  <tr key={idx}>
                    <td className="font-mono text-xs">{m.method}</td>
                    <td className="font-mono text-xs text-[var(--text-primary)]">{m.endpoint}</td>
                    <td className="font-mono text-xs">{m.status}</td>
                    <td className="text-right font-mono tabular-nums text-xs">{m.durationMs} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="os-surface flex flex-col gap-3">
          <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">Append-Only Audit Ledger</h2>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="os-table">
              <thead><tr><th>Action</th><th>Resource</th><th className="text-right">Timestamp</th></tr></thead>
              <tbody>
                {auditQuery.data?.map((evt) => (
                  <tr key={evt.id}>
                    <td className="font-mono text-xs text-[var(--text-primary)]">{evt.action}</td>
                    <td className="font-mono text-xs">{evt.resource_type}</td>
                    <td className="text-right font-mono text-xs">{new Date(evt.created_at).toLocaleTimeString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
