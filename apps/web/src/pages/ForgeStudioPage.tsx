import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type {
  AgentAutonomyLevel,
  AgentSkillRecord,
  GenAiSuperpower,
  RlThinkingEpisodeRecord,
  SkillCategory,
  SubAgentBlueprintRecord
} from "@genai-sandwich/contracts";
import {
  Bot,
  BrainCircuit,
  Check,
  Copy,
  Flame,
  Layers,
  Plus,
  Rocket,
  Sparkles,
  Trash2,
  Wand2
} from "lucide-react";
import { api } from "../lib/api";
import { StatusTag } from "../components/StatusTag";
import { ThemeSwitcher } from "../components/ThemeSwitcher";

type StudioTab = "forge" | "rl" | "skills";

const SUPERPOWER_META: Array<{ id: GenAiSuperpower; label: string; hint: string }> = [
  { id: "rl-thinking", label: "RL-Thinking", hint: "Multi-horizon reward optimization" },
  { id: "self-reflection-laser", label: "Learnability Laser", hint: "Precision self-critique focus" },
  { id: "playwright-web-research", label: "Playwright Search", hint: "SSRF-guarded live web evidence" },
  { id: "fts5-hybrid-grounding", label: "FTS5 Grounding", hint: "SQLite BM25 + cosine chunks" },
  { id: "mcp-tool-mesh", label: "AllMCP Mesh", hint: "Typed in-process MCP tools" },
  { id: "supermoe-consensus", label: "SuperMoE Consensus", hint: "Multi-expert cross-audit" },
  { id: "aegis-guardrails", label: "Aegis Guardrails", hint: "Secret hygiene & SSRF policy" },
  { id: "memory-distillation", label: "Memory Distillation", hint: "Procedural policy capture" }
];

const DEFAULT_POWERS: GenAiSuperpower[] = [
  "rl-thinking",
  "self-reflection-laser",
  "fts5-hybrid-grounding",
  "aegis-guardrails"
];

export function ForgeStudioPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<StudioTab>("forge");

  // Forge Form
  const [forgeGoal, setForgeGoal] = useState("");
  const [forgeDomain, setForgeDomain] = useState("autonomous-engineering");
  const [forgeAutonomy, setForgeAutonomy] = useState<AgentAutonomyLevel>("autonomous");
  const [forgeSubAgents, setForgeSubAgents] = useState(3);
  const [forgePowers, setForgePowers] = useState<GenAiSuperpower[]>(DEFAULT_POWERS);
  const [selectedBlueprintId, setSelectedBlueprintId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteBpId, setConfirmDeleteBpId] = useState<string | null>(null);
  const [deployBanner, setDeployBanner] = useState<string | null>(null);

  // RL-Thinking Form
  const [rlGoal, setRlGoal] = useState("");
  const [rlBlueprintId, setRlBlueprintId] = useState("");
  const [rlLaserFocus, setRlLaserFocus] = useState("policy-generalization");
  const [rlHorizons, setRlHorizons] = useState(5);
  const [rlPowers, setRlPowers] = useState<GenAiSuperpower[]>([...DEFAULT_POWERS, "memory-distillation"]);
  const [rlDistill, setRlDistill] = useState(true);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string | null>(null);

  // Skills Form & Filter
  const [skillName, setSkillName] = useState("");
  const [skillCategory, setSkillCategory] = useState<SkillCategory>("prompt-engineering");
  const [skillDesc, setSkillDesc] = useState("");
  const [skillInstructions, setSkillInstructions] = useState("");
  const [skillPatterns, setSkillPatterns] = useState("architecture, verification, contracts");
  const [skillFilter, setSkillFilter] = useState("");
  const [confirmDeleteSkillId, setConfirmDeleteSkillId] = useState<string | null>(null);

  const blueprintsQuery = useQuery({
    queryKey: ["forge-blueprints"],
    queryFn: () => api<SubAgentBlueprintRecord[]>("/api/forge/blueprints")
  });

  const episodesQuery = useQuery({
    queryKey: ["forge-rl-episodes"],
    queryFn: () => api<RlThinkingEpisodeRecord[]>("/api/forge/rl-learn/episodes")
  });

  const skillsQuery = useQuery({
    queryKey: ["forge-skills"],
    queryFn: () => api<AgentSkillRecord[]>("/api/forge/skills")
  });

  const togglePower = (list: GenAiSuperpower[], setList: (next: GenAiSuperpower[]) => void, id: GenAiSuperpower) => {
    if (list.includes(id)) {
      if (list.length > 1) setList(list.filter((p) => p !== id));
    } else {
      setList([...list, id]);
    }
  };

  const generateMutation = useMutation({
    mutationFn: () =>
      api<SubAgentBlueprintRecord>("/api/forge/generate", {
        method: "POST",
        body: JSON.stringify({
          goal: forgeGoal,
          domain: forgeDomain,
          autonomyLevel: forgeAutonomy,
          subAgentCount: forgeSubAgents,
          superpowers: forgePowers,
          includeKnowledgeGrounding: true
        })
      }),
    onSuccess: (bp) => {
      setForgeGoal("");
      setSelectedBlueprintId(bp.id);
      setDeployBanner(null);
      queryClient.invalidateQueries({ queryKey: ["forge-blueprints"] });
      queryClient.invalidateQueries({ queryKey: ["forge-skills"] });
      queryClient.invalidateQueries({ queryKey: ["observability"] });
    }
  });

  const deployMutation = useMutation({
    mutationFn: (id: string) =>
      api<{ blueprint: SubAgentBlueprintRecord; agents: Array<{ id: string; name: string }> }>(
        `/api/forge/blueprints/${id}/deploy`,
        { method: "POST", body: "{}" }
      ),
    onSuccess: (res) => {
      setDeployBanner(`Deployed ${res.agents.length} sub-agents (${res.agents.map((a) => a.name).join(", ")}) to live Omni Agents.`);
      queryClient.invalidateQueries({ queryKey: ["forge-blueprints"] });
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.invalidateQueries({ queryKey: ["observability"] });
    }
  });

  const deleteBlueprintMutation = useMutation({
    mutationFn: (id: string) => api(`/api/forge/blueprints/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDeleteBpId(null);
      setSelectedBlueprintId(null);
      queryClient.invalidateQueries({ queryKey: ["forge-blueprints"] });
    }
  });

  const rlMutation = useMutation({
    mutationFn: () =>
      api<RlThinkingEpisodeRecord>("/api/forge/rl-learn/run", {
        method: "POST",
        body: JSON.stringify({
          goal: rlGoal,
          blueprintId: rlBlueprintId || undefined,
          laserFocus: rlLaserFocus,
          horizons: rlHorizons,
          superpowers: rlPowers,
          distillSkill: rlDistill
        })
      }),
    onSuccess: (ep) => {
      setRlGoal("");
      setSelectedEpisodeId(ep.id);
      queryClient.invalidateQueries({ queryKey: ["forge-rl-episodes"] });
      queryClient.invalidateQueries({ queryKey: ["forge-skills"] });
      queryClient.invalidateQueries({ queryKey: ["forge-blueprints"] });
      queryClient.invalidateQueries({ queryKey: ["observability"] });
    }
  });

  const createSkillMutation = useMutation({
    mutationFn: () =>
      api<AgentSkillRecord>("/api/forge/skills", {
        method: "POST",
        body: JSON.stringify({
          name: skillName,
          category: skillCategory,
          description: skillDesc,
          instructions: skillInstructions,
          triggerPatterns: skillPatterns
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          superpowers: forgePowers
        })
      }),
    onSuccess: () => {
      setSkillName("");
      setSkillDesc("");
      setSkillInstructions("");
      queryClient.invalidateQueries({ queryKey: ["forge-skills"] });
      queryClient.invalidateQueries({ queryKey: ["observability"] });
    }
  });

  const deleteSkillMutation = useMutation({
    mutationFn: (id: string) => api(`/api/forge/skills/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDeleteSkillId(null);
      queryClient.invalidateQueries({ queryKey: ["forge-skills"] });
    }
  });

  const copyPrompt = async (bp: SubAgentBlueprintRecord) => {
    try {
      await navigator.clipboard.writeText(bp.systemPrompt);
      setCopiedId(bp.id);
      setTimeout(() => setCopiedId((prev) => (prev === bp.id ? null : prev)), 2000);
    } catch {
      // Clipboard fallback unavailable
    }
  };

  const blueprints = blueprintsQuery.data ?? [];
  const activeBlueprint = blueprints.find((b) => b.id === selectedBlueprintId) ?? blueprints[0];
  const episodes = episodesQuery.data ?? [];
  const activeEpisode = episodes.find((e) => e.id === selectedEpisodeId) ?? episodes[0];
  const skills = (skillsQuery.data ?? []).filter((s) => {
    const q = skillFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.triggerPatterns.some((p) => p.toLowerCase().includes(q))
    );
  });

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Theme Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--text-muted)] mb-1">
            Auto-Prompt Engineering · Frontier Super-Learnability Laser · RL-Thinking Superintelligence
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] m-0">
            Prompt Forge &amp; RL Studio
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <ThemeSwitcher compact />
          <Link to="/agents" className="os-btn-secondary no-underline text-xs py-1.5 px-3">
            <Bot size={14} /> Omni Agents
          </Link>
        </div>
      </div>

      {/* Studio Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-hairline)] pb-3">
        {[
          { id: "forge", label: `Prompt & Blueprint Forge (${blueprints.length})`, Icon: Wand2 },
          { id: "rl", label: `RL-Thinking & Learnability Laser (${episodes.length})`, Icon: Flame },
          { id: "skills", label: `Custom Skills Library (${skillsQuery.data?.length ?? 0})`, Icon: Layers }
        ].map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id as StudioTab)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer border transition-colors ${
                active
                  ? "bg-[var(--bg-active)] border-[var(--accent-primary)] text-[var(--text-primary)]"
                  : "bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon size={14} />
              {label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PROMPT & SUB-AGENT BLUEPRINT FORGE */}
      {tab === "forge" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Generator Form */}
          <section className="os-surface xl:col-span-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">
                Auto-Generate System Prompt &amp; Blueprint
              </h2>
              <Sparkles size={15} className="text-[var(--accent-primary)]" />
            </div>

            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (forgeGoal.trim()) generateMutation.mutate();
              }}
            >
              <label className="flex flex-col gap-1.5 text-xs text-[var(--text-secondary)]">
                High-Level Task Goal
                <textarea
                  className="os-textarea min-h-[88px]"
                  rows={3}
                  placeholder="e.g. Build an autonomous CVE vulnerability triage pipeline combining Playwright research, SQLite FTS5 cross-checks, and Aegis containment playbooks."
                  value={forgeGoal}
                  onChange={(e) => setForgeGoal(e.target.value)}
                  required
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  Domain
                  <select className="os-select" value={forgeDomain} onChange={(e) => setForgeDomain(e.target.value)}>
                    <option value="autonomous-engineering">Autonomous Engineering</option>
                    <option value="security-soc">Security &amp; Aegis SOC</option>
                    <option value="playwright-research">Live Web Research</option>
                    <option value="full-stack-contracts">Contracts &amp; APIs</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  Autonomy Level
                  <select
                    className="os-select"
                    value={forgeAutonomy}
                    onChange={(e) => setForgeAutonomy(e.target.value as AgentAutonomyLevel)}
                  >
                    <option value="autonomous">Autonomous</option>
                    <option value="semi-autonomous">Semi-Autonomous</option>
                    <option value="supervised">Supervised</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  Sub-Agents
                  <select
                    className="os-select"
                    value={forgeSubAgents}
                    onChange={(e) => setForgeSubAgents(Number(e.target.value))}
                  >
                    <option value={2}>2 Agents</option>
                    <option value={3}>3 Agents</option>
                    <option value={4}>4 Agents</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs text-[var(--text-secondary)]">
                  GenAI Superpowers &amp; Superfeatures ({forgePowers.length} active)
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {SUPERPOWER_META.map((sp) => {
                    const active = forgePowers.includes(sp.id);
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => togglePower(forgePowers, setForgePowers, sp.id)}
                        title={sp.hint}
                        aria-pressed={active}
                        className={`text-left px-2.5 py-2 rounded-md border text-xs cursor-pointer transition-colors ${
                          active
                            ? "bg-[var(--bg-active)] border-[var(--accent-primary)] text-[var(--text-primary)]"
                            : "bg-[var(--bg-input)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <div className="font-medium truncate">{sp.label}</div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate">{sp.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={generateMutation.isPending || !forgeGoal.trim()}
                className="os-btn-primary w-full"
              >
                <Wand2 size={14} />
                {generateMutation.isPending ? "Forging Prompt & Sub-Agents..." : "Forge System Prompt & Blueprint"}
              </button>

              {generateMutation.isError && (
                <p role="alert" className="text-xs text-[#f87171] m-0">
                  {generateMutation.error.message}
                </p>
              )}
            </form>

            {blueprints.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-col gap-2">
                <span className="text-xs font-medium text-[var(--text-muted)]">Forged Blueprints</span>
                <div className="flex flex-col gap-1.5 max-h-[260px] overflow-y-auto">
                  {blueprints.map((bp) => {
                    const selected = activeBlueprint?.id === bp.id;
                    return (
                      <button
                        key={bp.id}
                        type="button"
                        onClick={() => {
                          setSelectedBlueprintId(bp.id);
                          setDeployBanner(null);
                        }}
                        className={`text-left px-3 py-2 rounded-md border cursor-pointer transition-colors ${
                          selected
                            ? "bg-[var(--bg-active)] border-[var(--accent-primary)] text-[var(--text-primary)]"
                            : "bg-[var(--bg-input)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold truncate">{bp.title}</span>
                          <span className="text-[11px] font-mono tabular-nums text-[var(--accent-primary)]">
                            L={bp.learnabilityScore.toFixed(2)}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate">
                          {bp.domain} · {bp.subAgents.length} sub-agents · {bp.deployedAgentId ? "Deployed" : "Draft"}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Blueprint Inspector & 1-Click Deploy */}
          <section className="os-surface xl:col-span-7 flex flex-col gap-4">
            {activeBlueprint ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                  <div className="flex flex-col gap-1 min-w-0">
                    <h2 className="text-lg font-semibold text-[var(--text-primary)] m-0">
                      {activeBlueprint.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[var(--text-secondary)] tabular-nums">
                      <span>{activeBlueprint.domain}</span>
                      <span aria-hidden="true">·</span>
                      <span>Model: {activeBlueprint.recommendedModel}</span>
                      <span aria-hidden="true">·</span>
                      <span>Learnability {activeBlueprint.learnabilityScore.toFixed(2)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeBlueprint.providerUsed}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyPrompt(activeBlueprint)}
                      className="os-btn-secondary py-1.5 px-3 text-xs"
                    >
                      {copiedId === activeBlueprint.id ? <Check size={13} /> : <Copy size={13} />}
                      {copiedId === activeBlueprint.id ? "Copied" : "Copy Prompt"}
                    </button>
                    <button
                      type="button"
                      disabled={deployMutation.isPending}
                      onClick={() => deployMutation.mutate(activeBlueprint.id)}
                      className="os-btn-primary py-1.5 px-3 text-xs"
                    >
                      <Rocket size={13} />
                      {deployMutation.isPending
                        ? "Deploying..."
                        : activeBlueprint.deployedAgentId
                          ? "Re-Deploy to Omni Agents"
                          : "Deploy to Omni Agents"}
                    </button>
                    {confirmDeleteBpId === activeBlueprint.id ? (
                      <button
                        type="button"
                        onClick={() => deleteBlueprintMutation.mutate(activeBlueprint.id)}
                        className="os-btn-danger py-1.5 px-2.5 text-xs"
                      >
                        Confirm Delete
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteBpId(activeBlueprint.id)}
                        className="os-btn-secondary py-1.5 px-2.5 text-xs"
                        aria-label="Delete blueprint"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>

                {deployBanner && (
                  <div className="rounded-md border border-[var(--accent-primary)] bg-[var(--accent-tint)] px-3 py-2 text-xs text-[var(--text-primary)] flex items-center justify-between gap-2">
                    <span>{deployBanner}</span>
                    <Link to="/agents" className="text-[var(--accent-primary)] font-medium no-underline hover:underline shrink-0">
                      Open Omni Agents →
                    </Link>
                  </div>
                )}

                <div className="text-xs font-mono text-[var(--text-secondary)]">
                  Superpowers: {activeBlueprint.superpowers.join(" · ")}
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-[var(--text-muted)]">Generated Complex System Prompt</span>
                  <pre className="text-xs font-mono bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg p-3.5 whitespace-pre-wrap text-[var(--text-primary)] m-0 max-h-[300px] overflow-y-auto leading-relaxed">
                    {activeBlueprint.systemPrompt}
                  </pre>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    Sub-Agent Blueprint Architecture ({activeBlueprint.subAgents.length} nodes)
                  </span>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activeBlueprint.subAgents.map((sa) => (
                      <article
                        key={sa.slug}
                        className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] p-3 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">{sa.name}</span>
                          <StatusTag status={sa.autonomyLevel} />
                        </div>
                        <span className="text-[11px] font-mono text-[var(--accent-primary)]">
                          {sa.role} · {sa.preferredTask}
                        </span>
                        <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">{sa.description}</p>
                        <span className="text-[11px] font-mono text-[var(--text-muted)]">
                          MCP: {sa.mcpServerSlugs.join(", ")} · max {sa.maxSteps} steps
                        </span>
                      </article>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center flex flex-col items-center gap-2 text-[var(--text-muted)]">
                <Wand2 size={22} />
                <p className="text-sm m-0 max-w-md">
                  Describe a high-level objective on the left to synthesize a complex system prompt, custom skill, and deployable sub-agent blueprint.
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: RL-THINKING & FRONTIER SUPER-LEARNABILITY LASER */}
      {tab === "rl" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section className="os-surface xl:col-span-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">
                Frontier Super-Learnability Laser &amp; RL Rollout
              </h2>
              <BrainCircuit size={15} className="text-[var(--accent-primary)]" />
            </div>

            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (rlGoal.trim()) rlMutation.mutate();
              }}
            >
              <label className="flex flex-col gap-1.5 text-xs text-[var(--text-secondary)]">
                Optimization Objective
                <textarea
                  className="os-textarea min-h-[82px]"
                  rows={3}
                  placeholder="e.g. Maximize factual recall precision and zero-secret leakage across BiFrost multi-agent coding loops."
                  value={rlGoal}
                  onChange={(e) => setRlGoal(e.target.value)}
                  required
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  Laser Focus Target
                  <select className="os-select" value={rlLaserFocus} onChange={(e) => setRlLaserFocus(e.target.value)}>
                    <option value="policy-generalization">Policy Generalization</option>
                    <option value="security-hardening">Security &amp; Boundary Hardening</option>
                    <option value="zero-hallucination-grounding">Zero-Hallucination FTS5 Grounding</option>
                    <option value="latency-minimization">Latency &amp; Token Efficiency</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  RL Horizons (Steps)
                  <select
                    className="os-select"
                    value={rlHorizons}
                    onChange={(e) => setRlHorizons(Number(e.target.value))}
                  >
                    <option value={3}>3 Horizons (Fast)</option>
                    <option value={4}>4 Horizons</option>
                    <option value={5}>5 Horizons (Full Cycle)</option>
                    <option value={6}>6 Horizons (Deep Verify)</option>
                  </select>
                </label>
              </div>

              {blueprints.length > 0 && (
                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  Boost Linked Blueprint (optional)
                  <select className="os-select" value={rlBlueprintId} onChange={(e) => setRlBlueprintId(e.target.value)}>
                    <option value="">Standalone Episode</option>
                    {blueprints.map((bp) => (
                      <option key={bp.id} value={bp.id}>
                        {bp.title} (L={bp.learnabilityScore.toFixed(2)})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex flex-col gap-2">
                <span className="text-xs text-[var(--text-secondary)]">Active Superpowers ({rlPowers.length})</span>
                <div className="flex flex-wrap gap-1.5">
                  {SUPERPOWER_META.map((sp) => {
                    const active = rlPowers.includes(sp.id);
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => togglePower(rlPowers, setRlPowers, sp.id)}
                        className={`px-2.5 py-1 rounded-md border text-xs cursor-pointer transition-colors ${
                          active
                            ? "bg-[var(--bg-active)] border-[var(--accent-primary)] text-[var(--text-primary)]"
                            : "bg-[var(--bg-input)] border-[var(--border-hairline)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {sp.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input type="checkbox" checked={rlDistill} onChange={(e) => setRlDistill(e.target.checked)} />
                Auto-distill winning RL trajectory into a reusable OS Skill
              </label>

              <button type="submit" disabled={rlMutation.isPending || !rlGoal.trim()} className="os-btn-primary w-full">
                <Flame size={14} />
                {rlMutation.isPending ? "Running RL Rollout..." : "Launch RL-Thinking Laser Rollout"}
              </button>
            </form>

            {episodes.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-col gap-1.5 max-h-[240px] overflow-y-auto">
                <span className="text-xs font-medium text-[var(--text-muted)]">Recent RL Episodes</span>
                {episodes.map((ep) => (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => setSelectedEpisodeId(ep.id)}
                    className={`text-left px-3 py-2 rounded-md border cursor-pointer transition-colors ${
                      activeEpisode?.id === ep.id
                        ? "bg-[var(--bg-active)] border-[var(--accent-primary)] text-[var(--text-primary)]"
                        : "bg-[var(--bg-input)] border-[var(--border-hairline)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{ep.goal}</span>
                      <span className="text-xs font-mono tabular-nums text-[var(--accent-primary)]">
                        R={ep.cumulativeReward.toFixed(3)}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[var(--text-muted)]">
                      {ep.laserFocus} · {ep.horizons} horizons · {ep.totalLatencyMs} ms
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="os-surface xl:col-span-7 flex flex-col gap-4">
            {activeEpisode ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                  <div className="flex flex-col gap-1">
                    <h2 className="text-lg font-semibold text-[var(--text-primary)] m-0">
                      RL Trajectory Inspector
                    </h2>
                    <div className="text-xs font-mono tabular-nums text-[var(--text-secondary)] flex flex-wrap gap-2">
                      <span className="text-[var(--accent-primary)] font-semibold">
                        Cumulative Reward: {activeEpisode.cumulativeReward.toFixed(3)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Laser: {activeEpisode.laserFocus}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeEpisode.horizons} steps</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeEpisode.totalLatencyMs} ms</span>
                    </div>
                  </div>
                  <StatusTag status="COMPLETED" />
                </div>

                <p className="text-xs text-[var(--text-primary)] m-0 leading-relaxed bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-md p-3">
                  {activeEpisode.policySummary}
                </p>

                {activeEpisode.distilledSkillName && (
                  <div className="flex items-center justify-between gap-3 rounded-md border border-[var(--accent-primary)] bg-[var(--accent-tint)] px-3 py-2 text-xs">
                    <span className="text-[var(--text-primary)]">
                      Distilled Skill Created: <strong>{activeEpisode.distilledSkillName}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab("skills")}
                      className="os-btn-secondary py-1 px-2.5 text-xs"
                    >
                      Inspect in Skills Library
                    </button>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="os-table">
                    <thead>
                      <tr>
                        <th>Phase</th>
                        <th>Action &amp; Evidence</th>
                        <th>Delta</th>
                        <th>Σ Reward</th>
                        <th>Conf</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeEpisode.steps.map((s) => (
                        <tr key={s.stepIndex}>
                          <td className="font-mono text-xs text-[var(--text-primary)] whitespace-nowrap">
                            0{s.stepIndex + 1} · {s.phase}
                          </td>
                          <td>
                            <div className="text-xs font-medium text-[var(--text-primary)]">{s.action}</div>
                            <div className="text-xs text-[var(--text-secondary)] mt-0.5">{s.evidence}</div>
                          </td>
                          <td className="font-mono text-xs text-[var(--accent-primary)] tabular-nums whitespace-nowrap">
                            +{s.rewardDelta.toFixed(3)}
                          </td>
                          <td className="font-mono text-xs text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                            {s.cumulativeReward.toFixed(3)}
                          </td>
                          <td className="font-mono text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                            {Math.round(s.confidence * 100)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="py-12 text-center flex flex-col items-center gap-2 text-[var(--text-muted)]">
                <Flame size={22} />
                <p className="text-sm m-0 max-w-md">
                  Run a Frontier Super-Learnability Laser rollout to observe multi-step RL reward accumulation and automatic skill distillation.
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: CUSTOM SKILLS LIBRARY */}
      {tab === "skills" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section className="os-surface xl:col-span-4 flex flex-col gap-4">
            <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">Create Custom Skill</h2>
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (skillName.trim() && skillDesc.trim() && skillInstructions.trim()) {
                  createSkillMutation.mutate();
                }
              }}
            >
              <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                Skill Name
                <input
                  className="os-input"
                  placeholder="e.g. Zero-Trust API Reviewer"
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  required
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                Category
                <select
                  className="os-select"
                  value={skillCategory}
                  onChange={(e) => setSkillCategory(e.target.value as SkillCategory)}
                >
                  <option value="prompt-engineering">Prompt Engineering</option>
                  <option value="autonomous-loop">Autonomous Loop</option>
                  <option value="code-synthesis">Code Synthesis</option>
                  <option value="security-audit">Security Audit</option>
                  <option value="web-research">Web Research</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                Summary Description
                <input
                  className="os-input"
                  placeholder="Short operational objective..."
                  value={skillDesc}
                  onChange={(e) => setSkillDesc(e.target.value)}
                  required
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                Trigger Keywords (comma-separated)
                <input
                  className="os-input"
                  value={skillPatterns}
                  onChange={(e) => setSkillPatterns(e.target.value)}
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                Step-by-Step Instructions
                <textarea
                  className="os-textarea min-h-[110px]"
                  rows={4}
                  placeholder="1. Inspect contracts..."
                  value={skillInstructions}
                  onChange={(e) => setSkillInstructions(e.target.value)}
                  required
                />
              </label>

              <button type="submit" disabled={createSkillMutation.isPending} className="os-btn-primary">
                <Plus size={14} /> {createSkillMutation.isPending ? "Saving..." : "Save Custom Skill"}
              </button>
            </form>
          </section>

          <section className="os-surface xl:col-span-8 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">
                Registered OS Skills ({skills.length})
              </h2>
              <input
                className="os-input w-full sm:w-64"
                placeholder="Filter skills or triggers..."
                value={skillFilter}
                onChange={(e) => setSkillFilter(e.target.value)}
              />
            </div>

            <div className="flex flex-col divide-y divide-[var(--border-hairline)]">
              {skills.map((skill) => (
                <article key={skill.id} className="py-4 first:pt-0 last:pb-0 flex flex-col gap-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">{skill.name}</span>
                      <span className="text-xs font-mono text-[var(--text-muted)] tabular-nums">
                        {skill.category} · source: {skill.source} · reward {skill.rewardScore.toFixed(2)} · {skill.usageCount} uses
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {confirmDeleteSkillId === skill.id ? (
                        <button
                          type="button"
                          onClick={() => deleteSkillMutation.mutate(skill.id)}
                          className="os-btn-danger py-1 px-2.5 text-xs"
                        >
                          Confirm Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSkillId(skill.id)}
                          className="os-btn-secondary py-1 px-2 text-xs"
                          aria-label={`Delete skill ${skill.name}`}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] m-0">{skill.description}</p>
                  <pre className="text-xs font-mono bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-md p-2.5 whitespace-pre-wrap text-[var(--text-primary)] m-0">
                    {skill.instructions}
                  </pre>
                  {skill.triggerPatterns.length > 0 && (
                    <span className="text-[11px] font-mono text-[var(--text-muted)]">
                      Triggers: {skill.triggerPatterns.join(" · ")}
                    </span>
                  )}
                </article>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
