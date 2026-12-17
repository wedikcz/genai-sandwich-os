import { useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ArtifactScanResult,
  DefenseCaseRecord,
  DefenseCaseStatus,
  DefenseSeverity,
  GatewayRouteRecord,
  MitigationPlaybookRecord,
  MoeExpertRole,
  MoeTeamRunRecord
} from "@genai-sandwich/contracts";
import { CheckSquare, FileSearch, Play, Plus, ShieldCheck, Sparkles, Square, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { StatusTag } from "../components/StatusTag";

type WorkspaceTab = "supermoe" | "scanner" | "soc";

const EXPERT_OPTIONS: Array<{ role: Exclude<MoeExpertRole, "self-reflection-critic">; label: string; hint: string }> = [
  { role: "architect", label: "System Architect", hint: "Contracts & boundaries" },
  { role: "code-auditor", label: "Code Auditor", hint: "Safety & validation" },
  { role: "threat-analyst", label: "Threat Analyst", hint: "Threat posture" },
  { role: "ir-coach", label: "IR Coach", hint: "Triage & containment" },
  { role: "attack-navigator", label: "MITRE Navigator", hint: "Mitigations & ASVS" }
];

const CASE_STATUS_OPTIONS: DefenseCaseStatus[] = ["NEW", "TRIAGE", "CONTAINMENT", "ERADICATION", "RECOVERY", "CLOSED"];

export function SuperMoeDefensePage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("supermoe");

  // SuperMoE state
  const [objective, setObjective] = useState("");
  const [selectedExperts, setSelectedExperts] = useState<Array<Exclude<MoeExpertRole, "self-reflection-critic">>>([
    "architect",
    "code-auditor",
    "threat-analyst"
  ]);
  const [reflectionRounds, setReflectionRounds] = useState(1);
  const [strategy, setStrategy] = useState<GatewayRouteRecord["strategy"]>("auto-capability");

  // Static Scanner state
  const [scanFilename, setScanFilename] = useState("config-sample.txt");
  const [scanContent, setScanContent] = useState("");

  // SOC Cases & Playbooks state
  const [caseTitle, setCaseTitle] = useState("");
  const [caseSeverity, setCaseSeverity] = useState<DefenseSeverity>("MEDIUM");
  const [caseSummary, setCaseSummary] = useState("");
  const [caseTechniques, setCaseTechniques] = useState("M1041, M1047");
  const [confirmDeleteCaseId, setConfirmDeleteCaseId] = useState<string | null>(null);

  const [pbTechniqueId, setPbTechniqueId] = useState("");
  const [pbTechniqueName, setPbTechniqueName] = useState("");
  const [pbPlatform, setPbPlatform] = useState("Web / API");
  const [pbStepsText, setPbStepsText] = useState("");

  const moeRunsQuery = useQuery({ queryKey: ["moe-runs"], queryFn: () => api<MoeTeamRunRecord[]>("/api/moe/runs") });
  const scansQuery = useQuery({ queryKey: ["defense-scans"], queryFn: () => api<ArtifactScanResult[]>("/api/defense/scans") });
  const casesQuery = useQuery({ queryKey: ["defense-cases"], queryFn: () => api<DefenseCaseRecord[]>("/api/defense/cases") });
  const playbooksQuery = useQuery({ queryKey: ["defense-playbooks"], queryFn: () => api<MitigationPlaybookRecord[]>("/api/defense/playbooks") });

  const runMoe = useMutation({
    mutationFn: () =>
      api<MoeTeamRunRecord>("/api/moe/run", {
        method: "POST",
        body: JSON.stringify({
          objective,
          experts: selectedExperts,
          reflectionRounds,
          strategy,
          includeKnowledge: true
        })
      }),
    onSuccess: () => {
      setObjective("");
      queryClient.invalidateQueries({ queryKey: ["moe-runs"] });
      queryClient.invalidateQueries({ queryKey: ["memory"] });
    }
  });

  const runScan = useMutation({
    mutationFn: () =>
      api<ArtifactScanResult>("/api/defense/scan", {
        method: "POST",
        body: JSON.stringify({
          filename: scanFilename,
          content: scanContent
        })
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["defense-scans"] });
    }
  });

  const createCase = useMutation({
    mutationFn: () =>
      api<DefenseCaseRecord>("/api/defense/cases", {
        method: "POST",
        body: JSON.stringify({
          title: caseTitle,
          severity: caseSeverity,
          summary: caseSummary,
          techniqueIds: caseTechniques
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean)
        })
      }),
    onSuccess: () => {
      setCaseTitle("");
      setCaseSummary("");
      queryClient.invalidateQueries({ queryKey: ["defense-cases"] });
    }
  });

  const updateCaseStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: DefenseCaseStatus }) =>
      api<DefenseCaseRecord>(`/api/defense/cases/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["defense-cases"] });
    }
  });

  const deleteCase = useMutation({
    mutationFn: (id: string) => api(`/api/defense/cases/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDeleteCaseId(null);
      queryClient.invalidateQueries({ queryKey: ["defense-cases"] });
    }
  });

  const createPlaybook = useMutation({
    mutationFn: () =>
      api<MitigationPlaybookRecord>("/api/defense/playbooks", {
        method: "POST",
        body: JSON.stringify({
          techniqueId: pbTechniqueId,
          techniqueName: pbTechniqueName,
          platform: pbPlatform,
          steps: pbStepsText
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .map((title) => ({ title, done: false }))
        })
      }),
    onSuccess: () => {
      setPbTechniqueId("");
      setPbTechniqueName("");
      setPbStepsText("");
      queryClient.invalidateQueries({ queryKey: ["defense-playbooks"] });
    }
  });

  const togglePlaybookStep = useMutation({
    mutationFn: ({ id, stepIndex }: { id: string; stepIndex: number }) =>
      api<MitigationPlaybookRecord>(`/api/defense/playbooks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ stepIndex })
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["defense-playbooks"] });
    }
  });

  const toggleExpert = (role: Exclude<MoeExpertRole, "self-reflection-critic">) => {
    setSelectedExperts((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setScanFilename(file.name);
    const text = await file.text();
    setScanContent(text.slice(0, 500_000));
  };

  const latestMoe = runMoe.data ?? moeRunsQuery.data?.[0];
  const latestScan = runScan.data ?? scansQuery.data?.[0];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6c7a93] mb-1">SuperMoE Developer Teaming & Aegis Defensive SOC</p>
          <h1 className="text-2xl font-bold tracking-tight text-[#edf2f9] m-0">SuperMoE, Self-Reflection & Defense</h1>
        </div>
        <span className="font-mono text-xs text-[#9aa7bd] tabular-nums">
          {moeRunsQuery.data?.length ?? 0} MoE runs · {scansQuery.data?.length ?? 0} scans · {casesQuery.data?.length ?? 0} cases
        </span>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-[#1e2738] pb-3">
        <button
          type="button"
          className={activeTab === "supermoe" ? "os-btn-primary" : "os-btn-secondary"}
          onClick={() => setActiveTab("supermoe")}
        >
          <Sparkles size={14} /> SuperMoE & Self-Reflection
        </button>
        <button
          type="button"
          className={activeTab === "scanner" ? "os-btn-primary" : "os-btn-secondary"}
          onClick={() => setActiveTab("scanner")}
        >
          <FileSearch size={14} /> Aegis Artifact Scanner
        </button>
        <button
          type="button"
          className={activeTab === "soc" ? "os-btn-primary" : "os-btn-secondary"}
          onClick={() => setActiveTab("soc")}
        >
          <ShieldCheck size={14} /> Cases & Playbooks
        </button>
      </div>

      {activeTab === "supermoe" && (
        <div className="flex flex-col gap-5">
          <section className="os-surface flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#edf2f9] m-0">Multi-Expert Developer Team & Self-Reflection Critic</h2>
                <p className="text-xs text-[#9aa7bd] mt-0.5 mb-0">
                  Routes an engineering or security objective across selected specialists, then runs critic self-reflection to synthesize a verified plan.
                </p>
              </div>
              <span className="font-mono text-xs text-[#6c7a93]">
                Always includes self-reflection-critic
              </span>
            </div>

            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (objective.trim()) runMoe.mutate();
              }}
            >
              <div className="flex flex-wrap gap-2">
                {EXPERT_OPTIONS.map((opt) => {
                  const selected = selectedExperts.includes(opt.role);
                  return (
                    <button
                      key={opt.role}
                      type="button"
                      onClick={() => toggleExpert(opt.role)}
                      className={`text-xs px-3 py-1.5 rounded border cursor-pointer text-left ${
                        selected
                          ? "border-[#34d399] bg-[#0d2217] text-[#4ade80]"
                          : "border-[#2d3950] bg-[#080c14] text-[#9aa7bd]"
                      }`}
                    >
                      <span className="font-medium">{opt.label}</span>
                      <span className="text-[#6c7a93] ml-1.5">· {opt.hint}</span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <textarea
                  className="os-textarea md:col-span-2"
                  rows={2}
                  placeholder="Describe engineering, architecture, or defensive audit objective..."
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  required
                />
                <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
                  Reflection Rounds
                  <select
                    className="os-select"
                    value={reflectionRounds}
                    onChange={(e) => setReflectionRounds(Number(e.target.value))}
                  >
                    <option value={1}>1 Critic Pass</option>
                    <option value={2}>2 Deep Reflection Passes</option>
                  </select>
                </label>
                <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
                  BiFrost Strategy
                  <select
                    className="os-select"
                    value={strategy}
                    onChange={(e) => setStrategy(e.target.value as GatewayRouteRecord["strategy"])}
                  >
                    <option value="auto-capability">auto-capability</option>
                    <option value="local-first">local-first</option>
                    <option value="gemini-first">gemini-first</option>
                    <option value="lowest-latency">lowest-latency</option>
                  </select>
                </label>
              </div>

              <div className="flex items-center justify-end">
                <button className="os-btn-primary" disabled={runMoe.isPending || !objective.trim() || selectedExperts.length === 0}>
                  <Play size={14} /> {runMoe.isPending ? "Running SuperMoE..." : "Execute SuperMoE Team"}
                </button>
              </div>
            </form>

            {runMoe.isError && <p role="alert" className="text-xs text-[#f87171] m-0">{runMoe.error.message}</p>}
          </section>

          {latestMoe && (
            <section className="os-surface flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#edf2f9] m-0">{latestMoe.objective}</h3>
                  <div className="text-xs font-mono text-[#6c7a93] mt-0.5 tabular-nums">
                    {latestMoe.reflectionRounds} reflection round(s) · {latestMoe.totalLatencyMs} ms · {new Date(latestMoe.createdAt).toLocaleString()}
                  </div>
                </div>
                <StatusTag status="COMPLETED" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {latestMoe.contributions.map((c) => (
                  <article key={c.expert} className="bg-[#080c14] border border-[#1e2738] rounded-md p-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#edf2f9]">{c.label}</span>
                      <span className="text-[11px] font-mono text-[#6c7a93] tabular-nums">{c.latencyMs} ms</span>
                    </div>
                    <div className="text-[11px] font-mono text-[#9aa7bd]">
                      {c.providerUsed} · {c.modelUsed}
                    </div>
                    <pre className="text-xs font-mono text-[#dfe7f3] whitespace-pre-wrap m-0 max-h-48 overflow-y-auto">
                      {c.analysis}
                    </pre>
                  </article>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="bg-[#080c14] border border-[#1e2738] rounded-md p-3 flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#fbbf24]">Self-Reflection Critique</span>
                  <pre className="text-xs font-mono text-[#dfe7f3] whitespace-pre-wrap m-0">
                    {latestMoe.critique}
                  </pre>
                </div>
                <div className="bg-[#080c14] border border-[#166534] rounded-md p-3 flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#4ade80]">Refined Synthesis</span>
                  <pre className="text-xs font-mono text-[#dfe7f3] whitespace-pre-wrap m-0">
                    {latestMoe.refinedSynthesis}
                  </pre>
                </div>
              </div>
            </section>
          )}

          <section className="os-surface flex flex-col gap-3">
            <h2 className="text-base font-semibold text-[#edf2f9] m-0">Recent SuperMoE Sessions</h2>
            <div className="overflow-x-auto">
              <table className="os-table">
                <thead>
                  <tr>
                    <th>Objective</th>
                    <th>Experts</th>
                    <th className="text-right">Rounds</th>
                    <th className="text-right">Latency</th>
                    <th className="text-right">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {moeRunsQuery.data?.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-center py-6 text-[#6c7a93]">
                        No SuperMoE team sessions recorded yet.
                      </td>
                    </tr>
                  )}
                  {moeRunsQuery.data?.map((r) => (
                    <tr key={r.id}>
                      <td className="max-w-sm truncate text-[#edf2f9]">{r.objective}</td>
                      <td className="font-mono text-xs">{r.experts.join(", ")}</td>
                      <td className="text-right font-mono tabular-nums">{r.reflectionRounds}</td>
                      <td className="text-right font-mono tabular-nums">{r.totalLatencyMs} ms</td>
                      <td className="text-right font-mono text-xs">{new Date(r.createdAt).toLocaleTimeString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === "scanner" && (
        <div className="flex flex-col gap-5">
          <section className="os-surface flex flex-col gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#edf2f9] m-0">Static Artifact, Entropy & Secret-Leak Scanner</h2>
              <p className="text-xs text-[#9aa7bd] mt-0.5 mb-0">
                Computes SHA-256/MD5 hashes, Shannon entropy, network IOCs, hardcoded credential patterns, and OWASP/MITRE mitigations locally.
              </p>
            </div>

            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (scanContent.trim()) runScan.mutate();
              }}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
                  Artifact Filename
                  <input
                    className="os-input"
                    value={scanFilename}
                    onChange={(e) => setScanFilename(e.target.value)}
                    placeholder="e.g. mobile-config.json"
                  />
                </label>
                <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
                  Upload Local Text / Config / Log Artifact
                  <input
                    type="file"
                    accept=".txt,.log,.json,.yaml,.yml,.xml,.js,.ts,.env,.conf,.ini,.md"
                    className="os-input"
                    onChange={handleFileUpload}
                  />
                </label>
              </div>
              <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">
                Artifact Content
                <textarea
                  className="os-textarea font-mono text-xs"
                  rows={6}
                  placeholder="Paste source snippet, log extract, or configuration manifest to analyze statically..."
                  value={scanContent}
                  onChange={(e) => setScanContent(e.target.value)}
                  required
                />
              </label>
              <div className="flex justify-end">
                <button className="os-btn-primary" disabled={runScan.isPending || !scanContent.trim()}>
                  <FileSearch size={14} /> {runScan.isPending ? "Scanning..." : "Scan Artifact"}
                </button>
              </div>
            </form>
            {runScan.isError && <p role="alert" className="text-xs text-[#f87171] m-0">{runScan.error.message}</p>}
          </section>

          {latestScan && (
            <section className="os-surface flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#edf2f9] m-0">{latestScan.filename}</h3>
                  <div className="text-xs font-mono text-[#6c7a93] mt-0.5 tabular-nums">
                    {latestScan.byteSize} B · Entropy {latestScan.shannonEntropy} · Risk Score {latestScan.riskScore}/100
                  </div>
                </div>
                <StatusTag status={latestScan.verdict} />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
                <div className="bg-[#080c14] border border-[#1e2738] rounded-md p-3">
                  <div className="text-[#6c7a93] mb-1">Checksums</div>
                  <div className="text-[#dfe7f3] break-all">SHA-256: {latestScan.sha256}</div>
                  <div className="text-[#9aa7bd] break-all mt-1">MD5: {latestScan.md5}</div>
                </div>
                <div className="bg-[#080c14] border border-[#1e2738] rounded-md p-3">
                  <div className="text-[#6c7a93] mb-1">Detected Patterns & IOCs</div>
                  <div className="text-[#dfe7f3]">
                    Secrets/Sinks: {latestScan.iocs.secretPatterns.length ? latestScan.iocs.secretPatterns.join(", ") : "None detected"}
                  </div>
                  <div className="text-[#9aa7bd] mt-1">
                    IPv4: {latestScan.iocs.ipv4.join(", ") || "0"} · URLs: {latestScan.iocs.urls.length} · Domains: {latestScan.iocs.domains.length}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-[#edf2f9]">Recommended Mitigations</span>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {latestScan.mitigations.map((m) => (
                    <div key={m.id} className="bg-[#080c14] border border-[#1e2738] rounded-md p-3">
                      <div className="text-xs font-semibold text-[#4ade80]">{m.id} · {m.title}</div>
                      <p className="text-xs text-[#9aa7bd] mt-1 mb-0">{m.guidance}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          <section className="os-surface flex flex-col gap-3">
            <h2 className="text-base font-semibold text-[#edf2f9] m-0">Artifact Scan History</h2>
            <div className="overflow-x-auto">
              <table className="os-table">
                <thead>
                  <tr>
                    <th>Filename</th>
                    <th>Verdict</th>
                    <th className="text-right">Risk</th>
                    <th className="text-right">Entropy</th>
                    <th>SHA-256 Prefix</th>
                    <th className="text-right">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {scansQuery.data?.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-center py-6 text-[#6c7a93]">
                        No static artifact scans recorded yet.
                      </td>
                    </tr>
                  )}
                  {scansQuery.data?.map((s) => (
                    <tr key={s.id}>
                      <td className="text-[#edf2f9] font-medium">{s.filename}</td>
                      <td><StatusTag status={s.verdict} /></td>
                      <td className="text-right font-mono tabular-nums">{s.riskScore}/100</td>
                      <td className="text-right font-mono tabular-nums">{s.shannonEntropy}</td>
                      <td className="font-mono text-xs">{s.sha256.slice(0, 16)}...</td>
                      <td className="text-right font-mono text-xs">{new Date(s.createdAt).toLocaleTimeString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === "soc" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Cases Column */}
          <div className="flex flex-col gap-5">
            <section className="os-surface flex flex-col gap-3">
              <h2 className="text-base font-semibold text-[#edf2f9] m-0">Defensive Incident Cases</h2>
              <div className="divide-y divide-[#1e2738]">
                {casesQuery.data?.map((c) => (
                  <article key={c.id} className="py-3 flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#edf2f9] m-0">{c.title}</h3>
                        <div className="text-xs font-mono text-[#6c7a93] mt-0.5">
                          Techniques: {c.techniqueIds.join(", ") || "none"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusTag status={c.severity} />
                        <StatusTag status={c.status} />
                      </div>
                    </div>
                    <p className="text-xs text-[#9aa7bd] m-0">{c.summary}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <select
                        aria-label={`Status for ${c.title}`}
                        className="os-select w-auto text-xs py-1"
                        value={c.status}
                        onChange={(e) => updateCaseStatus.mutate({ id: c.id, status: e.target.value as DefenseCaseStatus })}
                      >
                        {CASE_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                      {confirmDeleteCaseId === c.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            className="os-btn-danger"
                            onClick={() => deleteCase.mutate(c.id)}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="os-btn-secondary text-xs py-1 px-2"
                            onClick={() => setConfirmDeleteCaseId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete ${c.title}`}
                          className="os-btn-danger"
                          onClick={() => setConfirmDeleteCaseId(c.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <form
              className="os-surface flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                createCase.mutate();
              }}
            >
              <h3 className="text-sm font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
                <Plus size={15} /> Open Defensive Case
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  className="os-input md:col-span-2"
                  placeholder="Case title"
                  value={caseTitle}
                  onChange={(e) => setCaseTitle(e.target.value)}
                  required
                />
                <select
                  className="os-select"
                  value={caseSeverity}
                  onChange={(e) => setCaseSeverity(e.target.value as DefenseSeverity)}
                >
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>
              <input
                className="os-input"
                placeholder="Mitigation IDs (comma-separated, e.g. M1041, M1047)"
                value={caseTechniques}
                onChange={(e) => setCaseTechniques(e.target.value)}
              />
              <textarea
                className="os-textarea"
                rows={3}
                placeholder="Defensive case summary & evidence notes"
                value={caseSummary}
                onChange={(e) => setCaseSummary(e.target.value)}
                required
              />
              <button className="os-btn-primary" disabled={createCase.isPending}>
                {createCase.isPending ? "Saving..." : "Create Case"}
              </button>
            </form>
          </div>

          {/* Playbooks Column */}
          <div className="flex flex-col gap-5">
            <section className="os-surface flex flex-col gap-3">
              <h2 className="text-base font-semibold text-[#edf2f9] m-0">MITRE & OWASP Mitigation Playbooks</h2>
              <div className="flex flex-col gap-3">
                {playbooksQuery.data?.map((pb) => {
                  const doneCount = pb.steps.filter((s) => s.done).length;
                  return (
                    <article key={pb.id} className="bg-[#080c14] border border-[#1e2738] rounded-md p-3 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-[#edf2f9]">
                            {pb.techniqueId} · {pb.techniqueName}
                          </div>
                          <div className="text-xs font-mono text-[#6c7a93]">
                            {pb.platform} · {doneCount}/{pb.steps.length} verified
                          </div>
                        </div>
                        <StatusTag status={doneCount === pb.steps.length ? "VERIFIED" : "PREPARING"} />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {pb.steps.map((step, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => togglePlaybookStep.mutate({ id: pb.id, stepIndex: idx })}
                            className="flex items-center gap-2 text-left text-xs text-[#dfe7f3] bg-transparent border-0 p-1 cursor-pointer hover:text-[#4ade80]"
                          >
                            {step.done ? <CheckSquare size={14} className="text-[#4ade80] shrink-0" /> : <Square size={14} className="text-[#6c7a93] shrink-0" />}
                            <span className={step.done ? "line-through text-[#6c7a93]" : ""}>{step.title}</span>
                          </button>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            <form
              className="os-surface flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                createPlaybook.mutate();
              }}
            >
              <h3 className="text-sm font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
                <Plus size={15} /> Add Mitigation Playbook
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  className="os-input"
                  placeholder="ID (e.g. M1041)"
                  value={pbTechniqueId}
                  onChange={(e) => setPbTechniqueId(e.target.value)}
                  required
                />
                <input
                  className="os-input md:col-span-2"
                  placeholder="Playbook Title"
                  value={pbTechniqueName}
                  onChange={(e) => setPbTechniqueName(e.target.value)}
                  required
                />
              </div>
              <input
                className="os-input"
                placeholder="Platform scope (e.g. Web / API)"
                value={pbPlatform}
                onChange={(e) => setPbPlatform(e.target.value)}
              />
              <textarea
                className="os-textarea"
                rows={3}
                placeholder="Checklist steps (one per line)"
                value={pbStepsText}
                onChange={(e) => setPbStepsText(e.target.value)}
                required
              />
              <button className="os-btn-primary" disabled={createPlaybook.isPending}>
                {createPlaybook.isPending ? "Adding..." : "Save Playbook"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
