import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { LocalDatabase } from "../src/database";
import { recommendModels } from "../src/catalog";
import { assertSafeHttpsTarget } from "../src/playwrightSearch";
import { OsRuntimeEngine } from "../src/runtime";
import { computeAdaptiveTransport, WebRtpSignalingHub } from "../src/webrtp";
import { createZipArchive } from "../src/zipBundle";

function withDatabase(run: (database: LocalDatabase) => void) {
  const directory = mkdtempSync(join(tmpdir(), "genai-sandwich-"));
  const database = new LocalDatabase(join(directory, "test.db"));
  try {
    run(database);
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

test("model registry creates and lists an UNKNOWN model", () => {
  withDatabase((database) => {
    database.createModel({
      name: "test-model",
      provider: "test-provider",
      license: "MIT",
      status: "UNKNOWN"
    });
    const models = database.listModels();
    assert.equal(models.length, 1);
    assert.equal(models[0].name, "test-model");
    assert.equal(models[0].status, "UNKNOWN");
  });
});

test("knowledge engine hashes, chunks, and recalls a document", () => {
  withDatabase((database) => {
    const document = database.createKnowledgeDocument({
      title: "Architecture",
      content: "The local-first knowledge engine uses SQLite and FTS5.",
      source: "test"
    }) as Record<string, unknown>;
    assert.ok(document.content_hash);
    assert.equal(
      (database.db.prepare("SELECT COUNT(*) AS count FROM knowledge_chunks").get() as { count: number }).count,
      1
    );
    assert.equal(database.listKnowledgeDocuments().length, 1);
    const results = database.searchKnowledge("SQLite");
    assert.equal(results.length, 1);
    assert.match(results[0].excerpt, /SQLite/);
  });
});

test("database schema is versioned at v6 and migrates v1 steps", () => {
  withDatabase((database) => {
    const version = database.db.prepare("PRAGMA user_version").get() as { user_version: number };
    assert.equal(version.user_version, 6);
    assert.ok(database.listAgents().length >= 5);
    assert.ok(database.listAgentSkills().length >= 3);
    assert.ok(database.listMcpServers().length >= 6);
    assert.ok(database.listMcpServers().some((m) => m.slug === "mcp-playwright-web"));
    assert.ok(database.listWebhookTriggerRules().length >= 3);
    assert.ok(database.listDatabaseConnectors().length >= 6);
    assert.ok(database.listDatabaseConnectors().some((c) => c.engine === "lancedb-adapter"));
    assert.ok(database.listGatewayRoutes().length >= 3);
    assert.ok(database.listDefenseCases().length >= 1);
    assert.ok(database.listDefensePlaybooks().length >= 2);
  });

  const directory = mkdtempSync(join(tmpdir(), "genai-sandwich-v1-"));
  const path = join(directory, "legacy.db");
  const legacy = new DatabaseSync(path);
  legacy.exec(`
    CREATE TABLE workflow_steps (
      id TEXT PRIMARY KEY, run_id TEXT NOT NULL, phase TEXT NOT NULL, state TEXT NOT NULL,
      output TEXT, started_at TEXT, finished_at TEXT
    );
    INSERT INTO workflow_steps (id, run_id, phase, state) VALUES
      ('step-a', 'run-a', 'PLAN', 'PENDING'),
      ('step-b', 'run-a', 'ROUTE', 'PENDING');
    PRAGMA user_version = 1;
  `);
  legacy.close();

  const database = new LocalDatabase(path);
  try {
    const steps = database.db.prepare("SELECT id, step_order FROM workflow_steps ORDER BY step_order").all() as Array<{ id: string; step_order: number }>;
    assert.deepEqual(steps.map(({ id, step_order }) => [id, step_order]), [
      ["step-a", 0],
      ["step-b", 1]
    ]);
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("workflow runner prepares all production phases and audits cancellation", () => {
  withDatabase((database) => {
    const workflow = database.createWorkflow("reference", []) as Record<string, unknown>;
    const run = database.createRun(workflow.id as string) as Record<string, unknown>;
    assert.equal(run.state, "PREPARING");
    assert.equal((run.steps as unknown[]).length, 7);
    assert.ok((run.steps as Array<Record<string, unknown>>).every((step) => step.state === "PENDING"));
    assert.ok(database.listAudit().some((entry) => entry.action === "workflow.run.preparing"));

    const runId = run.id as string;
    assert.equal(database.setRunState(runId, "PAUSED"), "updated");
    assert.equal(database.setRunState(runId, "PREPARING"), "updated");
    assert.equal(database.setRunState(runId, "CANCELLED"), "updated");
    assert.equal(database.setRunState(runId, "PREPARING"), "conflict");
    assert.equal(database.setRunState("missing", "CANCELLED"), "not_found");
    assert.ok(database.listAudit().some((entry) => entry.action === "workflow.run.cancelled"));
  });
});

test("auto-selector filters offline hardware constraints and ranks coding models", () => {
  const recs = recommendModels(
    {
      taskType: "coding",
      availableRamGb: 8,
      availableVramGb: 6,
      preferOffline: true,
      priority: "quality"
    },
    []
  );
  assert.ok(recs.length > 0);
  assert.ok(recs.every((r) => r.runtimeType === "open-weight-local"));
  assert.ok(recs.every((r) => r.ramGb <= 8));
  assert.equal(recs[0].slug, "qwen-2.5-coder-7b-q4");
});

test("SuperMoE runs and Aegis defensive SOC cases, scans, and playbooks persist in SQLite", () => {
  withDatabase((database) => {
    const moeRun = database.recordMoeRun({
      objective: "Verify contract and security boundaries",
      experts: ["architect", "code-auditor", "self-reflection-critic"],
      contributions: [
        {
          expert: "architect",
          label: "System Architect",
          modelUsed: "sandwich-local-synthesizer",
          providerUsed: "local-deterministic-orchestrator",
          analysis: "Contract verified.",
          latencyMs: 12
        }
      ],
      critique: "No blind spots found.",
      refinedSynthesis: "Proceed with verified rollout.",
      reflectionRounds: 1,
      totalLatencyMs: 25
    });
    assert.equal(moeRun.reflectionRounds, 1);
    assert.equal(database.listMoeRuns().length, 1);

    const createdCase = database.createDefenseCase({
      title: "Suspicious outbound token",
      severity: "HIGH",
      summary: "Detected exposed token signature during static artifact audit.",
      techniqueIds: ["M1041"]
    });
    assert.equal(createdCase.status, "NEW");
    const updatedCase = database.updateDefenseCaseStatus(createdCase.id, "CONTAINMENT");
    assert.equal(updatedCase?.status, "CONTAINMENT");
    assert.equal(database.deleteDefenseCase(createdCase.id), true);

    const scan = database.recordArtifactScan({
      filename: "sample.env",
      byteSize: 42,
      sha256: "abc",
      md5: "def",
      shannonEntropy: 4.1,
      riskScore: 35,
      verdict: "SUSPICIOUS",
      iocs: { ipv4: [], domains: [], urls: [], emails: [], secretPatterns: ["Google API Key signature (AIza...)"] },
      mitigations: [{ id: "M1041", title: "Rotate", guidance: "Move to server env" }]
    });
    assert.equal(scan.verdict, "SUSPICIOUS");
    assert.equal(database.listArtifactScans().length, 1);

    const playbooks = database.listDefensePlaybooks();
    const toggled = database.toggleDefensePlaybookStep(playbooks[0].id, 2);
    assert.equal(toggled?.steps[2].done, !playbooks[0].steps[2].done);
  });
});

test("autonomous loops, reflection logs, trigger rules, and web searches persist and enforce SSRF guards", async () => {
  withDatabase((database) => {
    const loop = database.createAutonomousLoop({
      objective: "Verify autonomous planning loop",
      maxIterations: 3,
      enableWebSearch: true,
      strategy: "auto-capability",
      plan: [
        {
          stepIndex: 0,
          title: "Search live docs",
          subAgentSlug: "deep-research-synthesizer",
          subAgentName: "Deep Research Synthesizer",
          toolHint: "playwright-search",
          rationale: "Initial test plan",
          status: "PENDING",
          output: null,
          durationMs: 0
        }
      ]
    });
    assert.equal(loop.status, "PLANNING");

    const log = database.appendReflectionLog({
      loopId: loop.id,
      stepIndex: 0,
      phase: "PLAN",
      agentName: "Manus-Core Dynamic Planner",
      observation: "Planned 1 initial step",
      critique: "Aligned with objective",
      decision: "CONTINUE",
      confidenceScore: 0.9
    });
    assert.equal(log.decision, "CONTINUE");

    const updated = database.updateAutonomousLoop(loop.id, {
      status: "COMPLETED",
      iterationsCompleted: 1,
      finalSynthesis: "Completed successfully",
      totalLatencyMs: 42
    });
    assert.equal(updated?.status, "COMPLETED");
    assert.equal(updated?.reflectionLogs.length, 1);

    const rule = database.createWebhookTriggerRule({
      name: "Test Rule",
      channel: "security",
      eventFilter: "security.cve",
      targetType: "autonomous-loop",
      promptTemplate: "Analyze {{cve}}",
      enablePlaywrightSearch: true,
      searchQueryTemplate: "{{cve}} advisory"
    });
    assert.equal(rule.enabled, true);
    const paused = database.toggleWebhookTriggerRule(rule.id, false);
    assert.equal(paused?.enabled, false);
    assert.equal(database.deleteWebhookTriggerRule(rule.id), true);

    const search = database.recordWebSearch({
      query: "Model Context Protocol 2025",
      engine: "duckduckgo-playwright",
      durationMs: 120,
      results: [{ title: "MCP Spec", url: "https://modelcontextprotocol.io", snippet: "Official spec" }],
      summary: "Found 1 result",
      warnings: []
    });
    assert.equal(search.results.length, 1);
    assert.ok(database.listWebSearches().length >= 1);
  });

  await assert.rejects(() => assertSafeHttpsTarget("http://127.0.0.1:3000"), /https:\/\//);
  await assert.rejects(() => assertSafeHttpsTarget("https://169.254.169.254/latest/meta-data"), /private network|restricted/i);
  await assert.rejects(() => assertSafeHttpsTarget("https://localhost/admin"), /Loopback|local|private/i);
});

test("hybrid knowledge search ranks chunk similarity and connector probe refreshes stats", () => {
  withDatabase((database) => {
    database.createKnowledgeDocument({
      title: "BiFrost Multi-Agent Gateway",
      content: "Deterministic routing with token bucket throttling and circuit breaker protection for SSE event streams.",
      source: "test"
    });
    database.createKnowledgeDocument({
      title: "Model Quantization Notes",
      content: "Q4_K_M weights compress llama 3.2 parameters cleanly for local inference.",
      source: "test"
    });

    // Hybrid query with non-contiguous keywords that phrase-only FTS5 might miss
    const hybrid = database.searchKnowledge("routing circuit breaker throttling", "hybrid");
    assert.ok(hybrid.length >= 1);
    assert.equal(hybrid[0].title, "BiFrost Multi-Agent Gateway");
    assert.equal(hybrid[0].matchMode, "semantic-hybrid");
    assert.equal(typeof hybrid[0].score, "number");
    assert.ok((hybrid[0].score ?? 0) > 0.1);

    // Connector probe updates vector-index and kv-cache stats and writes audit entry
    const connectors = database.probeDatabaseConnectors();
    const vec = connectors.find((c) => c.engine === "vector-index");
    assert.ok(vec);
    assert.equal(vec.stats.mode, "tf-cosine-hybrid");
    assert.equal(vec.stats.chunks, 2);
    const kv = connectors.find((c) => c.engine === "kv-cache");
    assert.ok(kv);
    assert.equal(kv.status, "READY");
    assert.ok(database.listAudit().some((entry) => entry.action === "databases.connectors.probed"));
  });
});

test("system health matrix inspects all 7 layers and workspace bundle exports valid JSON and ZIP", async () => {
  const directory = mkdtempSync(join(tmpdir(), "genai-sandwich-export-"));
  const database = new LocalDatabase(join(directory, "test.db"));
  try {
    const runtime = new OsRuntimeEngine(database);
    const matrix = await runtime.buildSystemHealthMatrix(false);
    assert.ok(matrix.items.length >= 15);
    const categories = new Set(matrix.items.map((i) => i.category));
    for (const expected of ["ai-provider", "open-weight-model", "agent", "layer", "gateway", "mcp-module", "database"]) {
      assert.ok(categories.has(expected as never), `Expected health category ${expected}`);
    }
    assert.equal(matrix.summary.totalChecks, matrix.items.length);

    // JSON export
    const jsonBundle = await runtime.buildWorkspaceExportBundle({
      format: "json",
      workspaceSessions: [{ id: "sess-1", title: "Test Session", turns: [] }]
    });
    assert.equal(jsonBundle.contentType, "application/json; charset=utf-8");
    const parsed = JSON.parse(String(jsonBundle.data)) as { manifest: { counts: { workspaceSessions: number } } };
    assert.equal(parsed.manifest.counts.workspaceSessions, 1);

    // ZIP export & PKZIP header check
    const zipBundle = await runtime.buildWorkspaceExportBundle({
      format: "zip",
      workspaceSessions: [{ id: "sess-1", title: "Test Session", turns: [] }]
    });
    assert.equal(zipBundle.contentType, "application/zip");
    const buf = zipBundle.data as Buffer;
    assert.equal(buf.readUInt32LE(0), 0x04034b50);
    assert.ok(buf.includes(Buffer.from("autonomous-loops.json")));
    assert.ok(buf.includes(Buffer.from("workspace-sessions.json")));

    // Direct ZIP utility check
    const miniZip = createZipArchive([{ name: "hello.txt", content: "sandwich" }]);
    assert.equal(miniZip.readUInt32LE(0), 0x04034b50);
    assert.ok(database.listAudit().some((entry) => entry.action === "workspace.bundle.exported"));
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("forge synthesizes system prompts, deploys sub-agent blueprints, and runs RL-Thinking skill distillation", async () => {
  const directory = mkdtempSync(join(tmpdir(), "genai-sandwich-forge-"));
  const database = new LocalDatabase(join(directory, "test.db"));
  try {
    const runtime = new OsRuntimeEngine(database);
    const initialAgents = database.listAgents().length;

    const blueprint = await runtime.generateBlueprintAndPrompt({
      goal: "Automate CVE contract validation and Playwright advisory research",
      domain: "security-soc",
      autonomyLevel: "autonomous",
      superpowers: ["rl-thinking", "self-reflection-laser", "aegis-guardrails", "fts5-hybrid-grounding"],
      subAgentCount: 3
    });
    assert.ok(blueprint.systemPrompt.includes("PRIMARY MISSION"));
    assert.equal(blueprint.subAgents.length, 3);
    assert.ok(blueprint.skillId);

    const deployed = await runtime.deployBlueprintAsAgents(blueprint.id);
    assert.equal(deployed.agents.length, 3);
    assert.ok(deployed.blueprint.deployedAgentId);
    assert.equal(database.listAgents().length, initialAgents + 3);

    const episode = await runtime.runRlThinkingSuperintelligence({
      goal: "Optimize security policy precision across webhook pipelines",
      blueprintId: blueprint.id,
      laserFocus: "security-hardening",
      horizons: 5,
      superpowers: ["rl-thinking", "self-reflection-laser", "aegis-guardrails"],
      distillSkill: true
    });
    assert.equal(episode.steps.length, 5);
    assert.ok(episode.cumulativeReward > 0.5);
    assert.ok(episode.distilledSkillId);

    const updatedBp = database.getSubAgentBlueprint(blueprint.id);
    assert.ok((updatedBp?.learnabilityScore ?? 0) >= blueprint.learnabilityScore);

    // Custom skill creation & deletion
    const customSkill = database.createAgentSkill({
      name: "Custom Contract Auditor",
      category: "code-synthesis",
      description: "Verifies typed schema boundaries.",
      instructions: "Check request bodies and return 400 on invalid inputs.",
      triggerPatterns: ["contract", "schema"]
    });
    assert.equal(database.listAgentSkills().some((s) => s.id === customSkill.id), true);
    assert.equal(database.deleteAgentSkill(customSkill.id), true);
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("vector index snapshot computes 2D points, cosine similarity, and live search statistics", () => {
  withDatabase((database) => {
    database.createKnowledgeDocument({
      title: "WebRTP Transport Spec",
      content: "Adaptive congestion control switches between opus+av1 high-fidelity and datachannel-binary under packet loss.",
      source: "test"
    });
    database.createKnowledgeDocument({
      title: "SQLite FTS5 Guide",
      content: "Full-text BM25 ranking combined with TF cosine vector indexing yields sub-millisecond retrieval.",
      source: "test"
    });

    const results = database.searchKnowledge("adaptive packet loss codec", "hybrid");
    database.recordVectorSearchMetric("adaptive packet loss codec", "hybrid", results, 2.4);

    const snapshot = database.getVectorIndexSnapshot("adaptive packet loss codec");
    assert.equal(snapshot.totalDocuments, 2);
    assert.equal(snapshot.totalChunks, 2);
    assert.ok(snapshot.vocabularySize > 10);
    assert.equal(snapshot.stats.totalSearches, 1);
    assert.equal(snapshot.stats.hybridSearches, 1);
    assert.equal(snapshot.recentSearches.length, 1);

    const topPoint = [...snapshot.points].sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0))[0];
    assert.equal(topPoint.title, "WebRTP Transport Spec");
    assert.ok((topPoint.similarity ?? 0) > 0.15);
    assert.ok(topPoint.x >= 6 && topPoint.x <= 94);
    assert.ok(topPoint.y >= 6 && topPoint.y <= 94);
  });
});

test("adaptive WebRTP controller and signaling hub compute congestion profiles and track runtime throughput", async () => {
  const ultraLow = computeAdaptiveTransport({ rttMs: 18, packetLossPct: 0, jitterMs: 2, availableBandwidthKbps: 2600 });
  assert.equal(ultraLow.profile, "ultra-low-latency");
  assert.equal(ultraLow.packetPacingMs, 5);

  const balanced = computeAdaptiveTransport({ rttMs: 120, packetLossPct: 1.5, jitterMs: 32, availableBandwidthKbps: 900 });
  assert.equal(balanced.profile, "balanced");
  assert.equal(balanced.fecEnabled, true);

  const congested = computeAdaptiveTransport({ rttMs: 310, packetLossPct: 7.2, jitterMs: 65, availableBandwidthKbps: 150 });
  assert.equal(congested.profile, "congested-fallback");
  assert.equal(congested.codec, "datachannel-binary");
  assert.equal(congested.fecEnabled, true);

  const directory = mkdtempSync(join(tmpdir(), "genai-sandwich-telemetry-"));
  const database = new LocalDatabase(join(directory, "test.db"));
  try {
    const runtime = new OsRuntimeEngine(database);
    const hub = new WebRtpSignalingHub(
      (ch, ev, pl) => runtime.publishEvent(ch, ev, pl),
      () => true
    );
    runtime.setWebRtpStatsProvider(() => hub.getSummaryStats());

    const peer = hub.ingestTelemetry({
      roomId: "mesh-alpha",
      peerId: "peer-1",
      rttMs: 290,
      packetLossPct: 6.5,
      jitterMs: 45,
      availableBandwidthKbps: 280
    });
    assert.equal(peer.adaptive.profile, "congested-fallback");

    runtime.recordHttpMetric("/api/webrtp/rooms", "GET", 200, 3.2);
    await runtime.publishEvent("telemetry.test", "telemetry.ping", { ok: true });

    const obs = runtime.getObservabilitySnapshot();
    assert.ok(obs.throughputSeries.length >= 1);
    const latestBucket = obs.throughputSeries[obs.throughputSeries.length - 1];
    assert.ok(latestBucket.requests >= 1);
    assert.ok(latestBucket.events >= 2);
    assert.ok(obs.recentEvents.some((e) => e.eventType === "telemetry.ping"));
    assert.equal(obs.webrtp?.activeRooms, 1);
    assert.equal(obs.webrtp?.activePeers, 1);
    hub.close();
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});


