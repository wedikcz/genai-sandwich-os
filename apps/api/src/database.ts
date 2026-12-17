import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import type {
  AgentAutonomyLevel,
  AgentModality,
  AgentProfile,
  AgentSkillCreateInput,
  AgentSkillRecord,
  AgentStatus,
  AgentTaskRecord,
  ArtifactScanResult,
  AutonomousLoopRunRecord,
  AutonomousLoopStatus,
  AutonomousPlanStep,
  DatabaseConnectorRecord,
  DatabaseTableInfo,
  DefenseCaseRecord,
  DefenseCaseStatus,
  DefenseSeverity,
  GatewayRouteRecord,
  GenAiSuperpower,
  KnowledgeSearchResult,
  McpScope,
  McpServerRecord,
  McpToolDefinition,
  McpTransport,
  MemoryDomain,
  MemoryEntryRecord,
  MitigationPlaybookRecord,
  ModelDownloadJob,
  ModelRecord,
  ModelStatus,
  ModelTaskType,
  MoeTeamRunRecord,
  PlaywrightSearchResponse,
  ReflectionLogEntry,
  RlThinkingEpisodeRecord,
  RlThinkingStep,
  SkillCategory,
  StatusCard,
  SubAgentBlueprintRecord,
  SubAgentBlueprintSpec,
  VectorChunkPoint,
  VectorIndexSnapshot,
  VectorSearchTelemetryItem,
  WebhookDeliveryRecord,
  WebhookSubscriptionRecord,
  WebhookTriggerRuleRecord,
  WorkflowRunRecord,
  WorkflowStepRecord
} from "@genai-sandwich/contracts";

export interface ModelInput {
  slug?: string;
  name: string;
  version?: string;
  provider: string;
  license: string;
  capabilities?: string[];
  parameters?: string;
  quantization?: string;
  contextWindow?: number;
  ramGb?: number;
  vramGb?: number;
  hash?: string;
  downloadSource?: string;
  localPath?: string;
  runtimeEndpoint?: string;
  status?: ModelStatus;
}

export interface AgentInput {
  slug?: string;
  name: string;
  role: string;
  description?: string;
  systemPrompt?: string;
  modalities?: AgentModality[];
  preferredTask?: ModelTaskType;
  assignedModelId?: string | null;
  assignedModelName?: string | null;
  autoSelectModel?: boolean;
  mcpServerIds?: string[];
  memoryDomains?: MemoryDomain[];
  autonomyLevel?: AgentAutonomyLevel;
  maxSteps?: number;
  budgetUsd?: number;
  status?: AgentStatus;
}

export class LocalDatabase {
  readonly db: DatabaseSync;
  readonly dbPath: string;
  private searchTelemetry: VectorSearchTelemetryItem[] = [];

  constructor(path = process.env.DB_PATH ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../../data/genai-sandwich.db")) {
    this.dbPath = path;
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    try {
      this.db.exec("PRAGMA foreign_keys = ON");
      this.db.exec("PRAGMA journal_mode = WAL");
      this.migrate();
      this.seedDefaults();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close() {
    this.db.close();
  }

  private ensureColumn(table: string, column: string, definition: string) {
    const columns = this.all<{ name: string }>(`PRAGMA table_info(${table})`);
    if (!columns.some((col) => col.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private migrate() {
    const currentVersion = (this.db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
    if (currentVersion > 6) {
      throw new Error(`Database schema version ${currentVersion} is newer than this application supports`);
    }

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.exec(`
      CREATE TABLE IF NOT EXISTS models (
        id TEXT PRIMARY KEY,
        slug TEXT,
        name TEXT NOT NULL,
        version TEXT NOT NULL DEFAULT 'unknown',
        provider TEXT NOT NULL,
        license TEXT NOT NULL,
        capabilities TEXT NOT NULL DEFAULT '[]',
        parameters TEXT,
        quantization TEXT,
        context_window INTEGER,
        ram_gb REAL,
        vram_gb REAL,
        hash TEXT,
        download_source TEXT,
        local_path TEXT,
        runtime_endpoint TEXT,
        status TEXT NOT NULL DEFAULT 'UNKNOWN',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS model_downloads (
        id TEXT PRIMARY KEY,
        model_id TEXT NOT NULL,
        slug TEXT NOT NULL,
        name TEXT NOT NULL,
        state TEXT NOT NULL,
        progress_pct INTEGER NOT NULL DEFAULT 0,
        bytes_downloaded INTEGER NOT NULL DEFAULT 0,
        bytes_total INTEGER NOT NULL DEFAULT 0,
        target_path TEXT NOT NULL,
        runtime_backend TEXT NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS knowledge_documents (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        source TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        metadata TEXT NOT NULL DEFAULT '{}',
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS knowledge_chunks (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        content TEXT NOT NULL,
        metadata TEXT NOT NULL DEFAULT '{}',
        FOREIGN KEY(document_id) REFERENCES knowledge_documents(id) ON DELETE CASCADE,
        UNIQUE(document_id, chunk_index)
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
        title, content, document_id UNINDEXED
      );

      CREATE TABLE IF NOT EXISTS workflows (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        definition TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS workflow_runs (
        id TEXT PRIMARY KEY,
        workflow_id TEXT NOT NULL,
        state TEXT NOT NULL,
        budget REAL,
        objective TEXT,
        execution_mode TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        FOREIGN KEY(workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workflow_steps (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        step_order INTEGER NOT NULL DEFAULT 0,
        phase TEXT NOT NULL,
        state TEXT NOT NULL,
        agent_id TEXT,
        model_used TEXT,
        output TEXT,
        started_at TEXT,
        finished_at TEXT,
        FOREIGN KEY(run_id) REFERENCES workflow_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        actor TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id TEXT,
        payload TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'Generalist Agent',
        description TEXT,
        system_prompt TEXT NOT NULL DEFAULT '',
        modalities TEXT NOT NULL DEFAULT '["text"]',
        preferred_task TEXT NOT NULL DEFAULT 'general-chat',
        assigned_model_id TEXT,
        assigned_model_name TEXT,
        auto_select_model INTEGER NOT NULL DEFAULT 1,
        mcp_server_ids TEXT NOT NULL DEFAULT '[]',
        memory_domains TEXT NOT NULL DEFAULT '["working","semantic"]',
        autonomy_level TEXT NOT NULL DEFAULT 'semi-autonomous',
        max_steps INTEGER NOT NULL DEFAULT 7,
        budget_usd REAL NOT NULL DEFAULT 0.5,
        status TEXT NOT NULL DEFAULT 'READY',
        tasks_completed INTEGER NOT NULL DEFAULT 0,
        last_active_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS agent_tasks (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        prompt TEXT NOT NULL,
        model_used TEXT NOT NULL,
        provider_used TEXT NOT NULL,
        status TEXT NOT NULL,
        output TEXT NOT NULL,
        steps_trace TEXT NOT NULL DEFAULT '[]',
        tokens_estimated INTEGER NOT NULL DEFAULT 0,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS memory_entries (
        id TEXT PRIMARY KEY,
        domain TEXT NOT NULL,
        agent_id TEXT,
        mem_key TEXT NOT NULL,
        content TEXT NOT NULL,
        importance REAL NOT NULL DEFAULT 0.5,
        tags TEXT NOT NULL DEFAULT '[]',
        ttl_seconds INTEGER,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS database_connectors (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        engine TEXT NOT NULL,
        role TEXT NOT NULL,
        dsn_masked TEXT NOT NULL,
        status TEXT NOT NULL,
        read_only INTEGER NOT NULL DEFAULT 0,
        stats TEXT NOT NULL DEFAULT '{}',
        last_checked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS mcp_servers (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        transport TEXT NOT NULL,
        endpoint TEXT NOT NULL,
        scopes TEXT NOT NULL DEFAULT '["read"]',
        status TEXT NOT NULL DEFAULT 'READY',
        tools TEXT NOT NULL DEFAULT '[]',
        compatibility TEXT NOT NULL DEFAULT '[]',
        invocation_count INTEGER NOT NULL DEFAULT 0,
        last_health_check_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS gateway_routes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        path_prefix TEXT NOT NULL,
        strategy TEXT NOT NULL,
        primary_target TEXT NOT NULL,
        fallback_target TEXT,
        rate_limit_rpm INTEGER NOT NULL DEFAULT 60,
        enabled INTEGER NOT NULL DEFAULT 1,
        requests_count INTEGER NOT NULL DEFAULT 0,
        avg_latency_ms REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS webhooks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        target_url TEXT NOT NULL,
        events TEXT NOT NULL DEFAULT '["*"]',
        enabled INTEGER NOT NULL DEFAULT 1,
        secret_configured INTEGER NOT NULL DEFAULT 1,
        last_status INTEGER,
        delivery_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS webhook_deliveries (
        id TEXT PRIMARY KEY,
        webhook_id TEXT NOT NULL,
        webhook_name TEXT NOT NULL,
        event_type TEXT NOT NULL,
        direction TEXT NOT NULL DEFAULT 'outbound',
        status_code INTEGER,
        success INTEGER NOT NULL DEFAULT 0,
        payload_summary TEXT NOT NULL DEFAULT '',
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS moe_runs (
        id TEXT PRIMARY KEY,
        objective TEXT NOT NULL,
        experts TEXT NOT NULL,
        contributions TEXT NOT NULL,
        critique TEXT NOT NULL,
        refined_synthesis TEXT NOT NULL,
        reflection_rounds INTEGER NOT NULL DEFAULT 1,
        total_latency_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS defense_cases (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'MEDIUM',
        status TEXT NOT NULL DEFAULT 'NEW',
        summary TEXT NOT NULL,
        technique_ids TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS artifact_scans (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        byte_size INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        md5 TEXT NOT NULL,
        shannon_entropy REAL NOT NULL,
        risk_score INTEGER NOT NULL,
        verdict TEXT NOT NULL,
        iocs TEXT NOT NULL,
        mitigations TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS defense_playbooks (
        id TEXT PRIMARY KEY,
        technique_id TEXT NOT NULL,
        technique_name TEXT NOT NULL,
        platform TEXT NOT NULL,
        steps TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS autonomous_loops (
        id TEXT PRIMARY KEY,
        objective TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PLANNING',
        max_iterations INTEGER NOT NULL DEFAULT 4,
        iterations_completed INTEGER NOT NULL DEFAULT 0,
        replan_count INTEGER NOT NULL DEFAULT 0,
        enable_web_search INTEGER NOT NULL DEFAULT 1,
        strategy TEXT NOT NULL DEFAULT 'auto-capability',
        plan TEXT NOT NULL DEFAULT '[]',
        final_synthesis TEXT NOT NULL DEFAULT '',
        total_latency_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS reflection_logs (
        id TEXT PRIMARY KEY,
        loop_id TEXT NOT NULL,
        step_index INTEGER NOT NULL,
        phase TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        observation TEXT NOT NULL,
        critique TEXT NOT NULL,
        decision TEXT NOT NULL,
        confidence_score REAL NOT NULL DEFAULT 0.8,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        FOREIGN KEY(loop_id) REFERENCES autonomous_loops(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS webhook_trigger_rules (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        channel TEXT NOT NULL,
        event_filter TEXT NOT NULL DEFAULT '*',
        target_type TEXT NOT NULL DEFAULT 'agent',
        target_agent_id TEXT,
        target_agent_name TEXT,
        prompt_template TEXT NOT NULL,
        enable_playwright_search INTEGER NOT NULL DEFAULT 0,
        search_query_template TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        trigger_count INTEGER NOT NULL DEFAULT 0,
        last_triggered_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS web_searches (
        id TEXT PRIMARY KEY,
        query TEXT NOT NULL,
        engine TEXT NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        results TEXT NOT NULL DEFAULT '[]',
        summary TEXT NOT NULL DEFAULT '',
        warnings TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      `);

      // Legacy v1->v2 step_order migration
      const stepColumns = this.all<{ name: string }>("PRAGMA table_info(workflow_steps)");
      if (!stepColumns.some((column) => column.name === "step_order")) {
        this.db.exec("ALTER TABLE workflow_steps ADD COLUMN step_order INTEGER NOT NULL DEFAULT 0");
        this.db.exec(`
          WITH ordered_steps AS (
            SELECT id, ROW_NUMBER() OVER (PARTITION BY run_id ORDER BY rowid) - 1 AS position
            FROM workflow_steps
          )
          UPDATE workflow_steps
          SET step_order = (SELECT position FROM ordered_steps WHERE ordered_steps.id = workflow_steps.id)
        `);
      }

      // v2->v3 additive columns on existing tables
      this.ensureColumn("models", "slug", "TEXT");
      this.ensureColumn("models", "context_window", "INTEGER");
      this.ensureColumn("models", "local_path", "TEXT");
      this.ensureColumn("models", "runtime_endpoint", "TEXT");

      this.ensureColumn("workflow_runs", "objective", "TEXT");
      this.ensureColumn("workflow_runs", "execution_mode", "TEXT");
      this.ensureColumn("workflow_steps", "agent_id", "TEXT");
      this.ensureColumn("workflow_steps", "model_used", "TEXT");

      this.ensureColumn("agents", "slug", "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn("agents", "role", "TEXT NOT NULL DEFAULT 'Generalist Agent'");
      this.ensureColumn("agents", "system_prompt", "TEXT NOT NULL DEFAULT ''");
      this.ensureColumn("agents", "modalities", "TEXT NOT NULL DEFAULT '[\"text\"]'");
      this.ensureColumn("agents", "preferred_task", "TEXT NOT NULL DEFAULT 'general-chat'");
      this.ensureColumn("agents", "assigned_model_id", "TEXT");
      this.ensureColumn("agents", "assigned_model_name", "TEXT");
      this.ensureColumn("agents", "auto_select_model", "INTEGER NOT NULL DEFAULT 1");
      this.ensureColumn("agents", "mcp_server_ids", "TEXT NOT NULL DEFAULT '[]'");
      this.ensureColumn("agents", "memory_domains", "TEXT NOT NULL DEFAULT '[\"working\",\"semantic\"]'");
      this.ensureColumn("agents", "autonomy_level", "TEXT NOT NULL DEFAULT 'semi-autonomous'");
      this.ensureColumn("agents", "max_steps", "INTEGER NOT NULL DEFAULT 7");
      this.ensureColumn("agents", "budget_usd", "REAL NOT NULL DEFAULT 0.5");
      this.ensureColumn("agents", "tasks_completed", "INTEGER NOT NULL DEFAULT 0");
      this.ensureColumn("agents", "last_active_at", "TEXT");

      this.db.exec(`
      CREATE TABLE IF NOT EXISTS agent_skills (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'prompt-engineering',
        description TEXT NOT NULL,
        instructions TEXT NOT NULL,
        trigger_patterns TEXT NOT NULL DEFAULT '[]',
        superpowers TEXT NOT NULL DEFAULT '[]',
        reward_score REAL NOT NULL DEFAULT 0.75,
        usage_count INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS subagent_blueprints (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        goal TEXT NOT NULL,
        domain TEXT NOT NULL DEFAULT 'autonomous-engineering',
        system_prompt TEXT NOT NULL,
        superpowers TEXT NOT NULL DEFAULT '[]',
        sub_agents TEXT NOT NULL DEFAULT '[]',
        recommended_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
        skill_id TEXT,
        deployed_agent_id TEXT,
        learnability_score REAL NOT NULL DEFAULT 0.82,
        provider_used TEXT NOT NULL DEFAULT 'local-deterministic-forge',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );

      CREATE TABLE IF NOT EXISTS rl_thinking_episodes (
        id TEXT PRIMARY KEY,
        goal TEXT NOT NULL,
        blueprint_id TEXT,
        laser_focus TEXT NOT NULL DEFAULT 'policy-generalization',
        horizons INTEGER NOT NULL DEFAULT 5,
        superpowers TEXT NOT NULL DEFAULT '[]',
        steps TEXT NOT NULL DEFAULT '[]',
        cumulative_reward REAL NOT NULL DEFAULT 0,
        policy_summary TEXT NOT NULL,
        distilled_skill_id TEXT,
        distilled_skill_name TEXT,
        provider_used TEXT NOT NULL DEFAULT 'local-rl-engine',
        total_latency_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      `);

      this.db.exec("PRAGMA user_version = 6");
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private seedDefaults() {
    this.transaction(() => {
      // Seed All-Databases connectors if empty
      const dbCount = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM database_connectors")?.count) ?? 0;
      if (dbCount === 0) {
        const insertDb = this.db.prepare(
          "INSERT INTO database_connectors (id, name, engine, role, dsn_masked, status, read_only, stats) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        );
        insertDb.run(randomUUID(), "SQLite Core Ledger", "sqlite-core", "Primary transactional state, models, agents, workflows, and audit log", "file:./data/genai-sandwich.db (WAL)", "READY", 0, JSON.stringify({ journalMode: "WAL", foreignKeys: "ON" }));
        insertDb.run(randomUUID(), "SQLite FTS5 Recall Engine", "sqlite-fts5", "Full-text BM25 document & chunk recall index", "sqlite://knowledge_fts", "READY", 0, JSON.stringify({ tokenizer: "unicode61" }));
        insertDb.run(randomUUID(), "Local Vector & Chunk Store", "vector-index", "Chunked semantic embeddings & cosine retrieval buffer", "sqlite://knowledge_chunks", "READY", 0, JSON.stringify({ chunkSizeChars: 800 }));
        insertDb.run(randomUUID(), "In-Memory KV & Rate Limiter", "kv-cache", "Ephemeral session, BiFrost routing cache, and SSE pub/sub buffer", "memory://kv-bus", "READY", 0, JSON.stringify({ persistence: "ephemeral" }));
        insertDb.run(randomUUID(), "PostgreSQL / Cloud SQL Adapter", "postgres-adapter", "Optional relational database bridge for multi-node deployments", process.env.DATABASE_URL ? "postgres://***@configured" : "not-configured", process.env.DATABASE_URL ? "PREPARING" : "DISCONNECTED", 0, JSON.stringify({ driver: "unix-socket / tcp" }));
      }
      const lanceExists = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM database_connectors WHERE engine = 'lancedb-adapter'")?.count) ?? 0;
      if (lanceExists === 0) {
        this.db.prepare(
          "INSERT INTO database_connectors (id, name, engine, role, dsn_masked, status, read_only, stats) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(
          randomUUID(),
          "LanceDB Vector Adapter",
          "lancedb-adapter",
          "External LanceDB multimodal vector store adapter (Docker Compose hermes_unified_lancedb)",
          process.env.LANCEDB_URI?.trim() ? "lancedb://configured" : "not-configured",
          process.env.LANCEDB_URI?.trim() ? "PREPARING" : "DISCONNECTED",
          0,
          JSON.stringify({ volume: "lancedb_storage" })
        );
      }

      // Seed Aegis Defensive Playbooks if empty
      const pbCount = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM defense_playbooks")?.count) ?? 0;
      if (pbCount === 0) {
        const insertPb = this.db.prepare(
          "INSERT INTO defense_playbooks (id, technique_id, technique_name, platform, steps) VALUES (?, ?, ?, ?, ?)"
        );
        insertPb.run(
          randomUUID(),
          "M1041",
          "Encrypt Sensitive Information & Secret Hygiene",
          "Android / Web / API",
          JSON.stringify([
            { title: "Scan repository & uploaded artifacts for hardcoded API keys or PEM headers", done: true },
            { title: "Move all provider credentials into server-side Secrets / Keystore", done: true },
            { title: "Verify TLS certificate pinning & HTTPS-only outbound webhooks", done: false }
          ])
        );
        insertPb.run(
          randomUUID(),
          "M1047",
          "Audit & Defensive Incident Containment",
          "Cross-Platform SOC",
          JSON.stringify([
            { title: "Enable append-only audit logging across model, agent, and gateway boundaries", done: true },
            { title: "Verify Origin allowlist and HMAC-SHA256 webhook signatures", done: true },
            { title: "Isolate affected workflow run or revoke compromised token", done: false }
          ])
        );
      }

      // Seed baseline defensive case if empty
      const caseCount = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM defense_cases")?.count) ?? 0;
      if (caseCount === 0) {
        this.db.prepare(
          "INSERT INTO defense_cases (id, title, severity, status, summary, technique_ids) VALUES (?, ?, ?, ?, ?, ?)"
        ).run(
          randomUUID(),
          "Baseline Secret & Boundary Verification",
          "MEDIUM",
          "TRIAGE",
          "Defensive audit case tracking API origin validation, server-side secret isolation, and static artifact scanning.",
          JSON.stringify(["M1041", "M1047"])
        );
      }

      // Seed AllMCP built-in servers if empty
      const mcpCount = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM mcp_servers")?.count) ?? 0;
      if (mcpCount === 0) {
        const insertMcp = this.db.prepare(
          "INSERT INTO mcp_servers (id, slug, name, category, transport, endpoint, scopes, status, tools, compatibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        );
        insertMcp.run(
          randomUUID(),
          "mcp-knowledge-fts",
          "Knowledge FTS5 MCP",
          "knowledge",
          "in-process",
          "internal://mcp/knowledge",
          JSON.stringify(["read"]),
          "READY",
          JSON.stringify([
            { name: "knowledge.fts_search", description: "Search local FTS5 knowledge base with BM25 snippets", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
            { name: "knowledge.list_documents", description: "List indexed knowledge documents and chunk counts", inputSchema: { type: "object", properties: {} } }
          ]),
          JSON.stringify(["claude-mcp-2025", "openai-tools", "gemini-function-call"])
        );
        insertMcp.run(
          randomUUID(),
          "mcp-sqlite-inspector",
          "SQLite Database MCP",
          "sqlite",
          "in-process",
          "internal://mcp/sqlite",
          JSON.stringify(["read"]),
          "READY",
          JSON.stringify([
            { name: "sqlite.list_tables", description: "Inspect all SQLite tables, columns, and row counts", inputSchema: { type: "object", properties: {} } },
            { name: "sqlite.describe_table", description: "Describe schema and sample rows for a verified table", inputSchema: { type: "object", properties: { table: { type: "string" } }, required: ["table"] } }
          ]),
          JSON.stringify(["claude-mcp-2025", "gemini-function-call"])
        );
        insertMcp.run(
          randomUUID(),
          "mcp-workspace-fs",
          "Workspace Filesystem MCP",
          "filesystem",
          "in-process",
          "internal://mcp/filesystem",
          JSON.stringify(["read"]),
          "READY",
          JSON.stringify([
            { name: "filesystem.list_workspace", description: "List files inside the sandboxed repository root", inputSchema: { type: "object", properties: { subdir: { type: "string" } } } },
            { name: "filesystem.read_file", description: "Read a non-secret source/documentation file within workspace bounds", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } }
          ]),
          JSON.stringify(["claude-mcp-2025", "manus-sandbox"])
        );
        insertMcp.run(
          randomUUID(),
          "mcp-model-router",
          "Model Auto-Selector & Memory MCP",
          "gateway",
          "in-process",
          "internal://mcp/router",
          JSON.stringify(["read", "execute"]),
          "READY",
          JSON.stringify([
            { name: "models.auto_select", description: "Recommend optimal open-weight or Gemini model for task & hardware", inputSchema: { type: "object", properties: { taskType: { type: "string" }, availableRamGb: { type: "number" }, availableVramGb: { type: "number" } } } },
            { name: "memory.recall", description: "Query governed episodic/semantic/procedural memory", inputSchema: { type: "object", properties: { domain: { type: "string" }, query: { type: "string" } } } },
            { name: "memory.store", description: "Persist a governed memory item", inputSchema: { type: "object", properties: { domain: { type: "string" }, key: { type: "string" }, content: { type: "string" } }, required: ["key", "content"] } }
          ]),
          JSON.stringify(["gemini-function-call", "bifrost-router"])
        );
        insertMcp.run(
          randomUUID(),
          "mcp-gemini-grounding",
          "Gemini & Web Grounding MCP",
          "web-search",
          "streamable-http",
          "internal://mcp/gemini-grounding",
          JSON.stringify(["read", "network"]),
          process.env.GEMINI_API_KEY ? "READY" : "DISCONNECTED",
          JSON.stringify([
            { name: "gateway.health_matrix", description: "Return live provider, gateway, and MCP health matrix", inputSchema: { type: "object", properties: {} } }
          ]),
          JSON.stringify(["gemini-interactions-v1"])
        );
      }
      const playwrightMcpExists = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM mcp_servers WHERE slug = 'mcp-playwright-web'")?.count) ?? 0;
      if (playwrightMcpExists === 0) {
        this.db.prepare(
          "INSERT INTO mcp_servers (id, slug, name, category, transport, endpoint, scopes, status, tools, compatibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(
          randomUUID(),
          "mcp-playwright-web",
          "Playwright Browser & Web Search MCP",
          "web-search",
          "in-process",
          "internal://mcp/playwright-web",
          JSON.stringify(["read", "network"]),
          "READY",
          JSON.stringify([
            { name: "web.playwright_search", description: "Run SSRF-safe Playwright headless Chromium advanced web search and extract structured results", inputSchema: { type: "object", properties: { query: { type: "string" }, maxResults: { type: "number" }, deepExtract: { type: "boolean" } }, required: ["query"] } },
            { name: "web.playwright_fetch", description: "Render and extract text/headings from a verified HTTPS URL in headless Chromium", inputSchema: { type: "object", properties: { targetUrl: { type: "string" } }, required: ["targetUrl"] } }
          ]),
          JSON.stringify(["claude-mcp-2025", "manus-sandbox", "gemini-function-call"])
        );
      }

      // Seed Omni Multi-Modular Agents if empty
      const agentCount = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM agents")?.count) ?? 0;
      if (agentCount === 0) {
        const insertAgent = this.db.prepare(`
          INSERT INTO agents (
            id, slug, name, role, description, system_prompt, modalities, preferred_task,
            auto_select_model, mcp_server_ids, memory_domains, autonomy_level, max_steps, budget_usd, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        insertAgent.run(
          randomUUID(),
          "manus-core-planner",
          "Manus-Core Planner",
          "Autonomous Task Orchestrator",
          "Decomposes complex objectives into verifiable 7-phase DAG steps and coordinates specialist agents.",
          "You are Manus-Core Planner inside GENAI SANDWICH OS. Break goals into precise, testable milestones grounded in local knowledge and tools.",
          JSON.stringify(["text", "tool-use", "memory"]),
          "deep-reasoning",
          1,
          JSON.stringify(["mcp-knowledge-fts", "mcp-model-router"]),
          JSON.stringify(["working", "episodic", "semantic", "procedural"]),
          "autonomous",
          12,
          2.0,
          "READY"
        );
        insertAgent.run(
          randomUUID(),
          "omni-multimodal-agent",
          "Omni Multimodal Synthesizer",
          "Vision, Audio & Cross-Modal Specialist",
          "Handles multimodal reasoning, document analysis, image/audio pipelines, and structured extraction.",
          "You are the Omni Multimodal Synthesizer. Combine visual, textual, and audio context with strict factual grounding.",
          JSON.stringify(["text", "vision", "audio", "tool-use"]),
          "multimodal-vision",
          1,
          JSON.stringify(["mcp-knowledge-fts", "mcp-gemini-grounding"]),
          JSON.stringify(["working", "semantic"]),
          "semi-autonomous",
          8,
          1.5,
          "READY"
        );
        insertAgent.run(
          randomUUID(),
          "code-repo-architect",
          "Code & Repo Architect",
          "Software Engineering & Verification Agent",
          "Designs contracts, inspects repository files via scoped FS MCP, and validates TypeScript/SQL architectures.",
          "You are Code & Repo Architect. Inspect real repository constraints and produce clean, typed engineering deliverables.",
          JSON.stringify(["code", "text", "tool-use"]),
          "coding",
          1,
          JSON.stringify(["mcp-workspace-fs", "mcp-sqlite-inspector"]),
          JSON.stringify(["working", "procedural"]),
          "semi-autonomous",
          10,
          1.5,
          "READY"
        );
        insertAgent.run(
          randomUUID(),
          "deep-research-synthesizer",
          "Deep Research Synthesizer",
          "Knowledge FTS5 & Grounded Research Agent",
          "Queries local FTS5 knowledge bases, correlates citations, and compiles structured intelligence briefs.",
          "You are Deep Research Synthesizer. Ground every assertion in retrieved FTS5 chunks, memory, or explicit system state.",
          JSON.stringify(["text", "web", "memory", "tool-use"]),
          "agentic-tool-use",
          1,
          JSON.stringify(["mcp-knowledge-fts", "mcp-gemini-grounding"]),
          JSON.stringify(["semantic", "episodic"]),
          "autonomous",
          10,
          1.0,
          "READY"
        );
        insertAgent.run(
          randomUUID(),
          "critic-guardrail-verifier",
          "Critic & Guardrail Verifier",
          "Quality Assurance & Security Policy Gate",
          "Critiques outputs, checks constraint compliance, blocks fabricated metrics, and scores policy alignment.",
          "You are Critic & Guardrail Verifier. Audit outputs for factual grounding, security hygiene, and schema fidelity.",
          JSON.stringify(["text", "code", "tool-use"]),
          "deep-reasoning",
          1,
          JSON.stringify(["mcp-sqlite-inspector", "mcp-model-router"]),
          JSON.stringify(["procedural", "working"]),
          "supervised",
          5,
          0.5,
          "READY"
        );
      }

      // Seed BiFrost Gateway Routes if empty
      const routeCount = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM gateway_routes")?.count) ?? 0;
      if (routeCount === 0) {
        const insertRoute = this.db.prepare(`
          INSERT INTO gateway_routes (
            id, name, path_prefix, strategy, primary_target, fallback_target, rate_limit_rpm, enabled
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        insertRoute.run(
          randomUUID(),
          "BiFrost Frontier Auto-Router",
          "/v1/chat/completions",
          "auto-capability",
          "gemini:gemini-4-hydrogen",
          "local:deterministic-orchestrator",
          120,
          1
        );
        insertRoute.run(
          randomUUID(),
          "Local-First Open-Weight Mesh",
          "/api/gateway/local",
          "local-first",
          "ollama:qwen2.5-coder:7b",
          "gemini:gemini-4-hydrogen",
          240,
          1
        );
        insertRoute.run(
          randomUUID(),
          "Manus Autonomous Agent Bus",
          "/api/agents/execute",
          "failover-chain",
          "omni-orchestrator:auto",
          "local:deterministic-orchestrator",
          60,
          1
        );
      }

      // Seed Memory baseline if empty
      const memCount = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM memory_entries")?.count) ?? 0;
      if (memCount === 0) {
        const insertMem = this.db.prepare(
          "INSERT INTO memory_entries (id, domain, agent_id, mem_key, content, importance, tags) VALUES (?, ?, ?, ?, ?, ?, ?)"
        );
        insertMem.run(
          randomUUID(),
          "procedural",
          null,
          "os.truthfulness.invariant",
          "All status metrics and runtime states must reflect measured database, environment, or probe results without fabricated telemetry.",
          0.98,
          JSON.stringify(["governance", "core-invariant"])
        );
        insertMem.run(
          randomUUID(),
          "semantic",
          null,
          "os.architecture.bifrost",
          "BiFrost Multi-AgentGateway routes /v1/chat/completions and /api/gateway/bifrost/dispatch across Gemini Interactions API, Ollama local daemons, and deterministic local FTS5 fallback.",
          0.9,
          JSON.stringify(["gateway", "bifrost", "routing"])
        );
      }

      // Seed Webhook Trigger Rules if empty
      const ruleCount = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM webhook_trigger_rules")?.count) ?? 0;
      if (ruleCount === 0) {
        const researcher = this.row<{ id: string; name: string }>("SELECT id, name FROM agents WHERE slug = 'deep-research-synthesizer'");
        const architect = this.row<{ id: string; name: string }>("SELECT id, name FROM agents WHERE slug = 'code-repo-architect'");
        const insertRule = this.db.prepare(`
          INSERT INTO webhook_trigger_rules (
            id, name, channel, event_filter, target_type, target_agent_id, target_agent_name,
            prompt_template, enable_playwright_search, search_query_template, enabled
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        insertRule.run(
          randomUUID(),
          "CVE Security Advisory -> Threat Research & Playwright Search",
          "security",
          "security.cve",
          "agent",
          researcher?.id ?? null,
          researcher?.name ?? "Deep Research Synthesizer",
          "Analyze incoming security advisory payload and synthesize immediate defensive mitigations: {{payload}}",
          1,
          "{{cve}} {{package}} security advisory mitigation",
          1
        );
        insertRule.run(
          randomUUID(),
          "GitHub Release / PR -> Autonomous Sub-Agent Loop",
          "github",
          "github.release",
          "autonomous-loop",
          architect?.id ?? null,
          architect?.name ?? "Code & Repo Architect",
          "Evaluate repository release/PR webhook event, verify breaking contract changes, and produce rollout verification plan: {{payload}}",
          1,
          "{{repo}} {{tag}} changelog release notes",
          1
        );
        insertRule.run(
          randomUUID(),
          "Live Web Monitor -> Playwright Deep Research Loop",
          "web-monitor",
          "web.changed",
          "autonomous-loop",
          researcher?.id ?? null,
          researcher?.name ?? "Deep Research Synthesizer",
          "Investigate monitored external endpoint update and assess impact on GENAI SANDWICH OS integrations: {{payload}}",
          1,
          "{{topic}} {{url}}",
          1
        );
      }

      // Seed baseline Forge & RL Skills if empty
      const skillCount = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM agent_skills")?.count) ?? 0;
      if (skillCount === 0) {
        const insertSkill = this.db.prepare(`
          INSERT INTO agent_skills (
            id, slug, name, category, description, instructions, trigger_patterns, superpowers, reward_score, usage_count, source
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        insertSkill.run(
          randomUUID(),
          "contract-boundary-verifier",
          "Contract & Boundary Verifier",
          "code-synthesis",
          "Validates REST/AsyncAPI schemas, TypeScript contracts, SSRF boundaries, and strict origin hygiene before finalizing deliverables.",
          "1. Inspect @genai-sandwich/contracts types first.\n2. Verify every input parameter against strict runtime bounds.\n3. Confirm zero secrets or raw HTML injection paths.\n4. Summarize verified invariants with concrete evidence.",
          JSON.stringify(["contract", "schema", "api", "security", "boundary"]),
          JSON.stringify(["aegis-guardrails", "self-reflection-laser", "fts5-hybrid-grounding"]),
          0.91,
          4,
          "system"
        );
        insertSkill.run(
          randomUUID(),
          "playwright-evidence-harvester",
          "Playwright Evidence Harvester",
          "web-research",
          "Runs HTTPS-guarded live headless browser searches, extracts clean text evidence, and synthesizes timestamped citations.",
          "1. Formulate targeted search queries free of PII.\n2. Filter results strictly to HTTPS external hosts.\n3. Cross-check claims against local SQLite FTS5 knowledge documents.\n4. Emit concise bullet citations with timestamps.",
          JSON.stringify(["search", "web", "playwright", "research", "cve"]),
          JSON.stringify(["playwright-web-research", "fts5-hybrid-grounding", "mcp-tool-mesh"]),
          0.88,
          3,
          "system"
        );
        insertSkill.run(
          randomUUID(),
          "rl-policy-distiller",
          "RL-Thinking Policy Distiller",
          "autonomous-loop",
          "Applies multi-horizon EXPLORE -> HYPOTHESIZE -> VERIFY -> CRITIQUE -> DISTILL reinforcement thinking and captures high-reward heuristics.",
          "1. Explore baseline context via FTS5 and active MCP registries.\n2. Generate 2+ competing hypotheses and assign expected reward.\n3. Verify against factual invariants & penalize speculative leaps.\n4. Distill winning trajectory into reusable procedural memory.",
          JSON.stringify(["rl", "learnability", "optimize", "plan", "reasoning"]),
          JSON.stringify(["rl-thinking", "self-reflection-laser", "memory-distillation", "supermoe-consensus"]),
          0.94,
          5,
          "system"
        );
      }
    });
  }

  private row<T>(sql: string, params: SQLInputValue[] = []): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  private all<T>(sql: string, params: SQLInputValue[] = []): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  audit(action: string, actor: string, resourceType: string, resourceId: string | null, payload: unknown = {}) {
    this.db.prepare(
      "INSERT INTO audit_logs (id, action, actor, resource_type, resource_id, payload) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(randomUUID(), action, actor, resourceType, resourceId, JSON.stringify(payload));
  }

  // --- MODELS ---

  private mapModel(row: Record<string, unknown>): ModelRecord {
    return {
      id: row.id as string,
      slug: (row.slug as string | null) ?? null,
      name: row.name as string,
      version: row.version as string,
      provider: row.provider as string,
      license: row.license as string,
      capabilities: JSON.parse((row.capabilities as string) || "[]"),
      parameters: (row.parameters as string | null) ?? null,
      quantization: (row.quantization as string | null) ?? null,
      contextWindow: (row.context_window as number | null) ?? null,
      ramGb: (row.ram_gb as number | null) ?? null,
      vramGb: (row.vram_gb as number | null) ?? null,
      hash: (row.hash as string | null) ?? null,
      downloadSource: (row.download_source as string | null) ?? null,
      localPath: (row.local_path as string | null) ?? null,
      runtimeEndpoint: (row.runtime_endpoint as string | null) ?? null,
      status: row.status as ModelStatus,
      createdAt: row.created_at as string
    };
  }

  listModels(): ModelRecord[] {
    return this.all<Record<string, unknown>>("SELECT * FROM models ORDER BY created_at DESC").map((r) => this.mapModel(r));
  }

  getModel(id: string): ModelRecord | undefined {
    const row = this.row<Record<string, unknown>>("SELECT * FROM models WHERE id = ?", [id]);
    return row ? this.mapModel(row) : undefined;
  }

  findModelBySlug(slug: string): ModelRecord | undefined {
    const row = this.row<Record<string, unknown>>("SELECT * FROM models WHERE slug = ?", [slug]);
    return row ? this.mapModel(row) : undefined;
  }

  createModel(input: ModelInput): ModelRecord {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO models (
          id, slug, name, version, provider, license, capabilities, parameters, quantization,
          context_window, ram_gb, vram_gb, hash, download_source, local_path, runtime_endpoint, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        input.slug ?? null,
        input.name,
        input.version ?? "unknown",
        input.provider,
        input.license,
        JSON.stringify(input.capabilities ?? []),
        input.parameters ?? null,
        input.quantization ?? null,
        input.contextWindow ?? null,
        input.ramGb ?? null,
        input.vramGb ?? null,
        input.hash ?? null,
        input.downloadSource ?? null,
        input.localPath ?? null,
        input.runtimeEndpoint ?? null,
        input.status ?? "UNKNOWN"
      );
      this.audit("model.created", "local-unauthenticated", "model", id, { name: input.name, slug: input.slug ?? null });
      return this.getModel(id)!;
    });
  }

  updateModelState(id: string, status: ModelStatus, extra?: { localPath?: string | null; runtimeEndpoint?: string | null; hash?: string | null }) {
    return this.transaction(() => {
      const existing = this.getModel(id);
      if (!existing) return undefined;
      this.db.prepare(
        "UPDATE models SET status = ?, local_path = COALESCE(?, local_path), runtime_endpoint = COALESCE(?, runtime_endpoint), hash = COALESCE(?, hash) WHERE id = ?"
      ).run(status, extra?.localPath ?? null, extra?.runtimeEndpoint ?? null, extra?.hash ?? null, id);
      this.audit(`model.status.${status.toLowerCase()}`, "local-unauthenticated", "model", id, { status });
      return this.getModel(id);
    });
  }

  deleteModel(id: string) {
    return this.transaction(() => {
      const result = this.db.prepare("DELETE FROM models WHERE id = ?").run(id);
      if (result.changes) this.audit("model.deleted", "local-unauthenticated", "model", id);
      return result.changes > 0;
    });
  }

  createDownloadJob(input: Omit<ModelDownloadJob, "id" | "createdAt" | "updatedAt">): ModelDownloadJob {
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO model_downloads (
        id, model_id, slug, name, state, progress_pct, bytes_downloaded, bytes_total, target_path, runtime_backend, error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, input.modelId, input.slug, input.name, input.state, input.progressPct,
      input.bytesDownloaded, input.bytesTotal, input.targetPath, input.runtimeBackend, input.error
    );
    return this.listDownloadJobs().find((j) => j.id === id)!;
  }

  updateDownloadJob(id: string, patch: Partial<Pick<ModelDownloadJob, "state" | "progressPct" | "bytesDownloaded" | "error">>) {
    this.db.prepare(`
      UPDATE model_downloads
      SET state = COALESCE(?, state),
          progress_pct = COALESCE(?, progress_pct),
          bytes_downloaded = COALESCE(?, bytes_downloaded),
          error = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ?
    `).run(patch.state ?? null, patch.progressPct ?? null, patch.bytesDownloaded ?? null, patch.error ?? null, id);
  }

  listDownloadJobs(): ModelDownloadJob[] {
    return this.all<Record<string, unknown>>("SELECT * FROM model_downloads ORDER BY created_at DESC LIMIT 50").map((r) => ({
      id: r.id as string,
      modelId: r.model_id as string,
      slug: r.slug as string,
      name: r.name as string,
      state: r.state as ModelDownloadJob["state"],
      progressPct: r.progress_pct as number,
      bytesDownloaded: r.bytes_downloaded as number,
      bytesTotal: r.bytes_total as number,
      targetPath: r.target_path as string,
      runtimeBackend: r.runtime_backend as string,
      error: (r.error as string | null) ?? null,
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string
    }));
  }

  // --- KNOWLEDGE ---

  createKnowledgeDocument(input: {
    title: string;
    content: string;
    source?: string;
    mimeType?: string;
    metadata?: unknown;
  }) {
    const id = randomUUID();
    const hash = createHash("sha256").update(input.content).digest("hex");
    const metadata = JSON.stringify(input.metadata ?? {});
    const chunks = this.chunkText(input.content);
    this.transaction(() => {
      this.db.prepare(`
        INSERT INTO knowledge_documents (
          id, title, content_hash, source, mime_type, metadata
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, input.title, hash, input.source ?? "local", input.mimeType ?? "text/plain", metadata);

      const insertChunk = this.db.prepare(
        "INSERT INTO knowledge_chunks (id, document_id, chunk_index, content) VALUES (?, ?, ?, ?)"
      );
      const insertFts = this.db.prepare(
        "INSERT INTO knowledge_fts (title, content, document_id) VALUES (?, ?, ?)"
      );
      for (let index = 0; index < chunks.length; index += 1) {
        insertChunk.run(randomUUID(), id, index, chunks[index]);
      }
      insertFts.run(input.title, input.content, id);
      this.audit("knowledge.document.created", "local-unauthenticated", "knowledge_document", id, {
        title: input.title,
        hash,
        chunkCount: chunks.length
      });
    });
    return this.row<Record<string, unknown>>("SELECT * FROM knowledge_documents WHERE id = ?", [id]);
  }

  private chunkText(content: string, size = 800) {
    const chunks: string[] = [];
    const characters = Array.from(content);
    for (let index = 0; index < characters.length; index += size) {
      chunks.push(characters.slice(index, index + size).join(""));
    }
    return chunks.length ? chunks : [""];
  }

  listKnowledgeDocuments() {
    return this.all<Record<string, unknown>>(`
      SELECT d.*, COUNT(c.id) AS chunk_count
      FROM knowledge_documents d
      LEFT JOIN knowledge_chunks c ON c.document_id = d.id
      GROUP BY d.id
      ORDER BY d.updated_at DESC
    `);
  }

  private tokenizeForSimilarity(text: string): Map<string, number> {
    const tokens = text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [];
    const tf = new Map<string, number>();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) ?? 0) + 1);
    }
    return tf;
  }

  private cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
    if (a.size === 0 || b.size === 0) return 0;
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (const [term, valA] of a.entries()) {
      normA += valA * valA;
      const valB = b.get(term);
      if (valB) dot += valA * valB;
    }
    for (const valB of b.values()) {
      normB += valB * valB;
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  searchKnowledge(query: string, mode: "fts5" | "hybrid" = "fts5"): KnowledgeSearchResult[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const escaped = trimmed.replaceAll('"', '""');
    let ftsResults: KnowledgeSearchResult[] = [];
    try {
      ftsResults = this.all<{
        title: string; excerpt: string; document_id: string;
      }>(
        "SELECT title, snippet(knowledge_fts, 1, '', '...', '...', 24) AS excerpt, document_id FROM knowledge_fts WHERE knowledge_fts MATCH ? LIMIT 20",
        [`"${escaped}"`]
      ).map((row, idx) => ({
        documentId: row.document_id,
        title: row.title,
        excerpt: row.excerpt,
        score: Math.max(0.5, Math.round((1 - idx * 0.04) * 100) / 100),
        matchMode: "fts5" as const
      }));
    } catch {
      ftsResults = [];
    }

    if (mode !== "hybrid") {
      return ftsResults;
    }

    const queryVec = this.tokenizeForSimilarity(trimmed);
    const seen = new Map<string, KnowledgeSearchResult>();
    for (const item of ftsResults) {
      seen.set(item.documentId, item);
    }

    const chunks = this.all<{ document_id: string; title: string; content: string }>(
      "SELECT c.document_id, d.title, c.content FROM knowledge_chunks c JOIN knowledge_documents d ON d.id = c.document_id ORDER BY d.updated_at DESC LIMIT 250"
    );

    for (const chunk of chunks) {
      const sim = this.cosineSimilarity(queryVec, this.tokenizeForSimilarity(`${chunk.title} ${chunk.content}`));
      if (sim <= 0.05) continue;
      const rounded = Math.round(sim * 100) / 100;
      const existing = seen.get(chunk.document_id);
      if (!existing) {
        seen.set(chunk.document_id, {
          documentId: chunk.document_id,
          title: chunk.title,
          excerpt: chunk.content.slice(0, 180) + (chunk.content.length > 180 ? "..." : ""),
          score: rounded,
          matchMode: "semantic-hybrid"
        });
      } else if ((existing.score ?? 0) < rounded) {
        existing.score = rounded;
      }
    }

    return Array.from(seen.values())
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 20);
  }

  recordVectorSearchMetric(
    query: string,
    mode: "hybrid" | "fts5",
    results: KnowledgeSearchResult[],
    latencyMs: number
  ) {
    const topScore = results.reduce((max, r) => Math.max(max, r.score ?? 0), 0);
    this.searchTelemetry.unshift({
      id: randomUUID(),
      query: query.trim().slice(0, 140),
      mode,
      matches: results.length,
      topScore: Number(topScore.toFixed(3)),
      latencyMs: Math.round(latencyMs * 10) / 10,
      timestamp: new Date().toISOString()
    });
    if (this.searchTelemetry.length > 30) {
      this.searchTelemetry.length = 30;
    }
  }

  getVectorIndexSnapshot(query?: string): VectorIndexSnapshot {
    const started = performance.now();
    const totalDocuments = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM knowledge_documents")?.count) ?? 0;
    const totalChunks = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM knowledge_chunks")?.count) ?? 0;

    const rows = this.all<{ id: string; document_id: string; chunk_index: number; content: string; title: string }>(
      "SELECT c.id, c.document_id, c.chunk_index, c.content, d.title FROM knowledge_chunks c JOIN knowledge_documents d ON d.id = c.document_id ORDER BY d.updated_at DESC, c.chunk_index ASC LIMIT 120"
    );

    const vocab = new Set<string>();
    let totalTokens = 0;
    const cleanQuery = query?.trim() || "";
    const queryVec = cleanQuery ? this.tokenizeForSimilarity(cleanQuery) : null;

    const hashUnit = (token: string, seed: number): number => {
      let h = seed;
      for (let i = 0; i < token.length; i += 1) {
        h = (h * 31 + token.charCodeAt(i)) | 0;
      }
      return Math.sin(h);
    };

    const points: VectorChunkPoint[] = rows.map((row) => {
      const tf = this.tokenizeForSimilarity(`${row.title} ${row.content}`);
      let normSq = 0;
      let tokenSum = 0;
      let sumX = 0;
      let sumY = 0;

      for (const [term, count] of tf.entries()) {
        vocab.add(term);
        tokenSum += count;
        normSq += count * count;
        sumX += count * hashUnit(term, 17);
        sumY += count * hashUnit(term, 53);
      }
      totalTokens += tokenSum;
      const l2Norm = Math.sqrt(normSq) || 1;
      const x = Math.max(6, Math.min(94, Math.round((50 + (sumX / l2Norm) * 24) * 10) / 10));
      const y = Math.max(8, Math.min(92, Math.round((50 + (sumY / l2Norm) * 24) * 10) / 10));

      const topTerms = Array.from(tf.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([term]) => term);

      let similarity: number | null = null;
      let matchedTerms: string[] = [];
      if (queryVec && queryVec.size > 0) {
        similarity = Math.round(this.cosineSimilarity(queryVec, tf) * 1000) / 1000;
        matchedTerms = Array.from(queryVec.keys()).filter((t) => tf.has(t));
      }

      return {
        chunkId: row.id,
        documentId: row.document_id,
        title: row.title,
        chunkIndex: Number(row.chunk_index),
        excerpt: row.content.slice(0, 160) + (row.content.length > 160 ? "..." : ""),
        x,
        y,
        termCount: tf.size,
        l2Norm: Math.round(l2Norm * 100) / 100,
        topTerms,
        similarity,
        matchedTerms
      };
    });

    const queryLatencyMs = Math.round((performance.now() - started) * 10) / 10;
    const totalSearches = this.searchTelemetry.length;
    const hybridSearches = this.searchTelemetry.filter((s) => s.mode === "hybrid").length;
    const fts5Searches = this.searchTelemetry.filter((s) => s.mode === "fts5").length;
    const avgLatencyMs = totalSearches
      ? Math.round((this.searchTelemetry.reduce((sum, s) => sum + s.latencyMs, 0) / totalSearches) * 10) / 10
      : 0;
    const avgTopScore = totalSearches
      ? Math.round((this.searchTelemetry.reduce((sum, s) => sum + s.topScore, 0) / totalSearches) * 1000) / 1000
      : 0;

    return {
      totalDocuments,
      totalChunks,
      vocabularySize: vocab.size,
      avgChunkTokens: rows.length ? Math.round((totalTokens / rows.length) * 10) / 10 : 0,
      query: cleanQuery || null,
      queryLatencyMs,
      stats: {
        totalSearches,
        hybridSearches,
        fts5Searches,
        avgLatencyMs,
        avgTopScore
      },
      points,
      recentSearches: this.searchTelemetry
    };
  }

  deleteKnowledgeDocument(id: string) {
    return this.transaction(() => {
      this.db.prepare("DELETE FROM knowledge_fts WHERE document_id = ?").run(id);
      const result = this.db.prepare("DELETE FROM knowledge_documents WHERE id = ?").run(id);
      if (result.changes) this.audit("knowledge.document.deleted", "local-unauthenticated", "knowledge_document", id);
      return result.changes > 0;
    });
  }

  // --- WORKFLOWS & RUNS ---

  createWorkflow(name: string, steps: string[]) {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare("INSERT INTO workflows (id, name, definition) VALUES (?, ?, ?)").run(
        id, name, JSON.stringify({ steps })
      );
      this.audit("workflow.created", "local-unauthenticated", "workflow", id, { name, steps });
      return this.row<Record<string, unknown>>("SELECT * FROM workflows WHERE id = ?", [id]);
    });
  }

  listWorkflows() {
    return this.all<Record<string, unknown>>("SELECT * FROM workflows ORDER BY created_at DESC");
  }

  createRun(workflowId: string, budget?: number, objective?: string): WorkflowRunRecord {
    return this.transaction(() => {
      const workflow = this.row<{ id: string; name: string; definition: string }>(
        "SELECT * FROM workflows WHERE id = ?", [workflowId]
      );
      if (!workflow) throw new Error("Workflow not found");
      const runId = randomUUID();
      this.db.prepare(
        "INSERT INTO workflow_runs (id, workflow_id, state, budget, objective) VALUES (?, ?, 'PREPARING', ?, ?)"
      ).run(runId, workflowId, budget ?? null, objective ?? null);

      const phases = JSON.parse(workflow.definition).steps as string[];
      const insert = this.db.prepare(
        "INSERT INTO workflow_steps (id, run_id, step_order, phase, state) VALUES (?, ?, ?, ?, 'PENDING')"
      );
      const orderedPhases = phases.length ? phases : ["PLAN", "ROUTE", "EXECUTE", "VERIFY", "CRITIQUE", "REFINE", "FINALIZE"];
      for (let index = 0; index < orderedPhases.length; index += 1) {
        insert.run(randomUUID(), runId, index, orderedPhases[index]);
      }
      this.audit("workflow.run.preparing", "local-unauthenticated", "workflow_run", runId, { workflowId });
      return this.getRun(runId)!;
    });
  }

  getRun(id: string): WorkflowRunRecord | undefined {
    const run = this.row<Omit<WorkflowRunRecord, "steps">>(
      "SELECT r.*, w.name AS workflow_name FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id WHERE r.id = ?",
      [id]
    );
    if (!run) return undefined;
    return {
      ...run,
      steps: this.all<WorkflowStepRecord>(
        "SELECT * FROM workflow_steps WHERE run_id = ? ORDER BY step_order", [id]
      )
    };
  }

  listRuns(): WorkflowRunRecord[] {
    return this.all<Omit<WorkflowRunRecord, "steps">>(
      "SELECT r.*, w.name AS workflow_name FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id ORDER BY r.created_at DESC"
    ).map((r) => ({
      ...r,
      steps: this.all<WorkflowStepRecord>(
        "SELECT * FROM workflow_steps WHERE run_id = ? ORDER BY step_order", [r.id]
      )
    }));
  }

  setRunState(id: string, state: "PAUSED" | "PREPARING" | "CANCELLED" | "RUNNING" | "COMPLETED" | "FAILED", executionMode?: string): "updated" | "not_found" | "conflict" {
    return this.transaction(() => {
      const run = this.row<{ id: string; state: string }>(
        "SELECT id, state FROM workflow_runs WHERE id = ?", [id]
      );
      if (!run) return "not_found";
      const allowed =
        (run.state === "PREPARING" && ["PAUSED", "CANCELLED", "RUNNING"].includes(state)) ||
        (run.state === "PAUSED" && ["PREPARING", "CANCELLED", "RUNNING"].includes(state)) ||
        (run.state === "RUNNING" && ["COMPLETED", "FAILED", "CANCELLED", "PAUSED"].includes(state));
      if (!allowed) return "conflict";
      this.db.prepare("UPDATE workflow_runs SET state = ?, execution_mode = COALESCE(?, execution_mode), updated_at = ? WHERE id = ?")
        .run(state, executionMode ?? null, new Date().toISOString(), id);
      if (state === "CANCELLED") {
        this.db.prepare("UPDATE workflow_steps SET state = 'CANCELLED', finished_at = ? WHERE run_id = ? AND state IN ('PENDING', 'RUNNING')")
          .run(new Date().toISOString(), id);
      }
      this.audit(`workflow.run.${state.toLowerCase()}`, "local-unauthenticated", "workflow_run", id, { executionMode: executionMode ?? null });
      return "updated";
    });
  }

  updateWorkflowStep(
    stepId: string,
    patch: { state: "PENDING" | "RUNNING" | "COMPLETED" | "CANCELLED" | "FAILED"; agentId?: string | null; modelUsed?: string | null; output?: string | null; startedAt?: string | null; finishedAt?: string | null }
  ) {
    this.db.prepare(`
      UPDATE workflow_steps
      SET state = ?,
          agent_id = COALESCE(?, agent_id),
          model_used = COALESCE(?, model_used),
          output = COALESCE(?, output),
          started_at = COALESCE(?, started_at),
          finished_at = COALESCE(?, finished_at)
      WHERE id = ?
    `).run(
      patch.state,
      patch.agentId ?? null,
      patch.modelUsed ?? null,
      patch.output ?? null,
      patch.startedAt ?? null,
      patch.finishedAt ?? null,
      stepId
    );
  }

  // --- OMNI MULTI-MODULAR AGENTS ---

  private mapAgent(row: Record<string, unknown>): AgentProfile {
    return {
      id: row.id as string,
      slug: row.slug as string,
      name: row.name as string,
      role: row.role as string,
      description: (row.description as string) ?? "",
      systemPrompt: (row.system_prompt as string) ?? "",
      modalities: JSON.parse((row.modalities as string) || '["text"]'),
      preferredTask: (row.preferred_task as ModelTaskType) || "general-chat",
      assignedModelId: (row.assigned_model_id as string | null) ?? null,
      assignedModelName: (row.assigned_model_name as string | null) ?? null,
      autoSelectModel: Boolean(row.auto_select_model),
      mcpServerIds: JSON.parse((row.mcp_server_ids as string) || "[]"),
      memoryDomains: JSON.parse((row.memory_domains as string) || '["working","semantic"]'),
      autonomyLevel: (row.autonomy_level as AgentAutonomyLevel) || "semi-autonomous",
      maxSteps: (row.max_steps as number) || 7,
      budgetUsd: (row.budget_usd as number) || 0.5,
      status: (row.status as AgentStatus) || "READY",
      tasksCompleted: (row.tasks_completed as number) || 0,
      lastActiveAt: (row.last_active_at as string | null) ?? null,
      createdAt: row.created_at as string
    };
  }

  listAgents(): AgentProfile[] {
    return this.all<Record<string, unknown>>("SELECT * FROM agents ORDER BY created_at ASC").map((r) => this.mapAgent(r));
  }

  getAgent(id: string): AgentProfile | undefined {
    const row = this.row<Record<string, unknown>>("SELECT * FROM agents WHERE id = ? OR slug = ?", [id, id]);
    return row ? this.mapAgent(row) : undefined;
  }

  createAgent(input: AgentInput): AgentProfile {
    const id = randomUUID();
    const slug = input.slug?.trim() || input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO agents (
          id, slug, name, role, description, system_prompt, modalities, preferred_task,
          assigned_model_id, assigned_model_name, auto_select_model, mcp_server_ids, memory_domains,
          autonomy_level, max_steps, budget_usd, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        slug,
        input.name,
        input.role,
        input.description ?? "",
        input.systemPrompt ?? `You are ${input.name}, ${input.role}.`,
        JSON.stringify(input.modalities ?? ["text", "tool-use"]),
        input.preferredTask ?? "general-chat",
        input.assignedModelId ?? null,
        input.assignedModelName ?? null,
        input.autoSelectModel === false ? 0 : 1,
        JSON.stringify(input.mcpServerIds ?? []),
        JSON.stringify(input.memoryDomains ?? ["working", "semantic"]),
        input.autonomyLevel ?? "semi-autonomous",
        input.maxSteps ?? 7,
        input.budgetUsd ?? 0.5,
        input.status ?? "READY"
      );
      this.audit("agent.created", "local-unauthenticated", "agent", id, { name: input.name, role: input.role });
      return this.getAgent(id)!;
    });
  }

  updateAgent(id: string, patch: Partial<AgentInput>): AgentProfile | undefined {
    return this.transaction(() => {
      const existing = this.getAgent(id);
      if (!existing) return undefined;
      this.db.prepare(`
        UPDATE agents
        SET name = COALESCE(?, name),
            role = COALESCE(?, role),
            description = COALESCE(?, description),
            system_prompt = COALESCE(?, system_prompt),
            modalities = COALESCE(?, modalities),
            preferred_task = COALESCE(?, preferred_task),
            assigned_model_id = ?,
            assigned_model_name = ?,
            auto_select_model = COALESCE(?, auto_select_model),
            mcp_server_ids = COALESCE(?, mcp_server_ids),
            memory_domains = COALESCE(?, memory_domains),
            autonomy_level = COALESCE(?, autonomy_level),
            max_steps = COALESCE(?, max_steps),
            budget_usd = COALESCE(?, budget_usd),
            status = COALESCE(?, status)
        WHERE id = ?
      `).run(
        patch.name ?? null,
        patch.role ?? null,
        patch.description ?? null,
        patch.systemPrompt ?? null,
        patch.modalities ? JSON.stringify(patch.modalities) : null,
        patch.preferredTask ?? null,
        patch.assignedModelId !== undefined ? patch.assignedModelId : existing.assignedModelId,
        patch.assignedModelName !== undefined ? patch.assignedModelName : existing.assignedModelName,
        patch.autoSelectModel !== undefined ? (patch.autoSelectModel ? 1 : 0) : null,
        patch.mcpServerIds ? JSON.stringify(patch.mcpServerIds) : null,
        patch.memoryDomains ? JSON.stringify(patch.memoryDomains) : null,
        patch.autonomyLevel ?? null,
        patch.maxSteps ?? null,
        patch.budgetUsd ?? null,
        patch.status ?? null,
        existing.id
      );
      this.audit("agent.updated", "local-unauthenticated", "agent", existing.id, patch);
      return this.getAgent(existing.id);
    });
  }

  deleteAgent(id: string): boolean {
    return this.transaction(() => {
      const result = this.db.prepare("DELETE FROM agents WHERE id = ?").run(id);
      if (result.changes) this.audit("agent.deleted", "local-unauthenticated", "agent", id);
      return result.changes > 0;
    });
  }

  recordAgentTask(task: Omit<AgentTaskRecord, "id" | "createdAt">): AgentTaskRecord {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO agent_tasks (
          id, agent_id, agent_name, prompt, model_used, provider_used, status, output, steps_trace, tokens_estimated, latency_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        task.agentId,
        task.agentName,
        task.prompt,
        task.modelUsed,
        task.providerUsed,
        task.status,
        task.output,
        JSON.stringify(task.stepsTrace),
        task.tokensEstimated,
        task.latencyMs
      );
      this.db.prepare(
        "UPDATE agents SET tasks_completed = tasks_completed + 1, last_active_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
      ).run(task.agentId);
      this.audit("agent.task.executed", "local-unauthenticated", "agent_task", id, {
        agentId: task.agentId,
        modelUsed: task.modelUsed,
        providerUsed: task.providerUsed,
        status: task.status
      });
      return this.listAgentTasks(50).find((t) => t.id === id)!;
    });
  }

  listAgentTasks(limit = 50): AgentTaskRecord[] {
    return this.all<Record<string, unknown>>("SELECT * FROM agent_tasks ORDER BY created_at DESC LIMIT ?", [Math.min(limit, 200)]).map((r) => ({
      id: r.id as string,
      agentId: r.agent_id as string,
      agentName: r.agent_name as string,
      prompt: r.prompt as string,
      modelUsed: r.model_used as string,
      providerUsed: r.provider_used as string,
      status: r.status as AgentTaskRecord["status"],
      output: r.output as string,
      stepsTrace: JSON.parse((r.steps_trace as string) || "[]"),
      tokensEstimated: r.tokens_estimated as number,
      latencyMs: r.latency_ms as number,
      createdAt: r.created_at as string
    }));
  }

  // --- MEMORY GOVERNANCE ---

  listMemory(domain?: MemoryDomain): MemoryEntryRecord[] {
    const rows = domain
      ? this.all<Record<string, unknown>>("SELECT * FROM memory_entries WHERE domain = ? ORDER BY importance DESC, updated_at DESC", [domain])
      : this.all<Record<string, unknown>>("SELECT * FROM memory_entries ORDER BY importance DESC, updated_at DESC");
    return rows.map((r) => ({
      id: r.id as string,
      domain: r.domain as MemoryDomain,
      agentId: (r.agent_id as string | null) ?? null,
      key: r.mem_key as string,
      content: r.content as string,
      importance: r.importance as number,
      tags: JSON.parse((r.tags as string) || "[]"),
      ttlSeconds: (r.ttl_seconds as number | null) ?? null,
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string
    }));
  }

  createMemory(input: {
    domain: MemoryDomain;
    agentId?: string | null;
    key: string;
    content: string;
    importance?: number;
    tags?: string[];
    ttlSeconds?: number | null;
  }): MemoryEntryRecord {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO memory_entries (id, domain, agent_id, mem_key, content, importance, tags, ttl_seconds)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        input.domain,
        input.agentId ?? null,
        input.key,
        input.content,
        input.importance ?? 0.7,
        JSON.stringify(input.tags ?? []),
        input.ttlSeconds ?? null
      );
      this.audit("memory.stored", "local-unauthenticated", "memory", id, { domain: input.domain, key: input.key });
      return this.listMemory().find((m) => m.id === id)!;
    });
  }

  deleteMemory(id: string): boolean {
    return this.transaction(() => {
      const result = this.db.prepare("DELETE FROM memory_entries WHERE id = ?").run(id);
      if (result.changes) this.audit("memory.deleted", "local-unauthenticated", "memory", id);
      return result.changes > 0;
    });
  }

  // --- ALL-DATABASES INSPECTOR ---

  listDatabaseConnectors(): DatabaseConnectorRecord[] {
    let dbBytes = 0;
    try {
      dbBytes = statSync(this.dbPath).size;
    } catch {
      dbBytes = 0;
    }
    const tables = this.listSqliteTables();
    const totalRows = tables.reduce((sum, t) => sum + t.rowCount, 0);

    return this.all<Record<string, unknown>>("SELECT * FROM database_connectors ORDER BY engine ASC").map((r) => {
      const stats = JSON.parse((r.stats as string) || "{}");
      if (r.engine === "sqlite-core") {
        stats.tables = tables.length;
        stats.totalRows = totalRows;
        stats.sizeKb = Math.round((dbBytes / 1024) * 10) / 10;
      } else if (r.engine === "sqlite-fts5") {
        stats.indexedDocs = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM knowledge_documents")?.count) ?? 0;
      } else if (r.engine === "vector-index") {
        stats.chunks = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM knowledge_chunks")?.count) ?? 0;
      }
      return {
        id: r.id as string,
        name: r.name as string,
        engine: r.engine as DatabaseConnectorRecord["engine"],
        role: r.role as string,
        dsnMasked: r.dsn_masked as string,
        status: r.status as DatabaseConnectorRecord["status"],
        readOnly: Boolean(r.read_only),
        stats,
        lastCheckedAt: r.last_checked_at as string
      };
    });
  }

  probeDatabaseConnectors(): DatabaseConnectorRecord[] {
    const now = new Date().toISOString();
    const journalMode = (this.row<{ journal_mode: string }>("PRAGMA journal_mode")?.journal_mode) ?? "wal";
    const ftsRows = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM knowledge_fts")?.count) ?? 0;
    const chunkRows = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM knowledge_chunks")?.count) ?? 0;
    const memRows = (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM memory_entries")?.count) ?? 0;
    const lanceUri = process.env.LANCEDB_URI?.trim();

    this.transaction(() => {
      this.db.prepare(
        "UPDATE database_connectors SET status = 'READY', last_checked_at = ?, stats = ? WHERE engine = 'sqlite-core'"
      ).run(now, JSON.stringify({ journalMode }));

      this.db.prepare(
        "UPDATE database_connectors SET status = 'READY', last_checked_at = ?, stats = ? WHERE engine = 'sqlite-fts5'"
      ).run(now, JSON.stringify({ indexedDocs: ftsRows }));

      this.db.prepare(
        "UPDATE database_connectors SET status = 'READY', last_checked_at = ?, stats = ? WHERE engine = 'vector-index'"
      ).run(now, JSON.stringify({ chunks: chunkRows, mode: "tf-cosine-hybrid" }));

      this.db.prepare(
        "UPDATE database_connectors SET status = 'READY', last_checked_at = ?, stats = ? WHERE engine IN ('kv-cache', 'memory-kv')"
      ).run(now, JSON.stringify({ entries: memRows }));

      this.db.prepare(
        "UPDATE database_connectors SET status = ?, dsn_masked = ?, last_checked_at = ? WHERE engine = 'lancedb-adapter'"
      ).run(lanceUri ? "PREPARING" : "DISCONNECTED", lanceUri ? "lancedb://configured" : "not-configured", now);

      this.audit("databases.connectors.probed", "local-unauthenticated", "database_connectors", null, {
        journalMode,
        ftsRows,
        chunkRows,
        lanceConfigured: Boolean(lanceUri)
      });
    });

    return this.listDatabaseConnectors();
  }

  listSqliteTables(): DatabaseTableInfo[] {
    const names = this.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'knowledge_fts_%' ORDER BY name"
    ).map((r) => r.name);

    return names.map((table) => {
      const quoted = `"${table.replaceAll('"', '""')}"`;
      const rowCount = (this.row<{ count: number }>(`SELECT COUNT(*) AS count FROM ${quoted}`)?.count) ?? 0;
      const columns = this.all<{ name: string; type: string; pk: number }>(`PRAGMA table_info(${quoted})`).map((c) => ({
        name: c.name,
        type: c.type || "TEXT",
        pk: c.pk > 0
      }));
      return { name: table, rowCount, columns };
    });
  }

  previewSqliteTable(tableName: string, limit = 25): { table: string; columns: string[]; rows: Record<string, unknown>[] } {
    const validTables = this.listSqliteTables().map((t) => t.name);
    if (!validTables.includes(tableName)) {
      throw new Error(`Unknown table: ${tableName}`);
    }
    const quoted = `"${tableName.replaceAll('"', '""')}"`;
    const rows = this.all<Record<string, unknown>>(`SELECT * FROM ${quoted} LIMIT ?`, [Math.min(limit, 100)]);
    const columns = rows.length
      ? Object.keys(rows[0])
      : this.all<{ name: string }>(`PRAGMA table_info(${quoted})`).map((c) => c.name);
    return { table: tableName, columns, rows };
  }

  // --- ALLMCP HUB ---

  private mapMcp(row: Record<string, unknown>): McpServerRecord {
    return {
      id: row.id as string,
      slug: row.slug as string,
      name: row.name as string,
      category: row.category as McpServerRecord["category"],
      transport: row.transport as McpTransport,
      endpoint: row.endpoint as string,
      scopes: JSON.parse((row.scopes as string) || '["read"]'),
      status: row.status as McpServerRecord["status"],
      tools: JSON.parse((row.tools as string) || "[]"),
      compatibility: JSON.parse((row.compatibility as string) || "[]"),
      invocationCount: (row.invocation_count as number) || 0,
      lastHealthCheckAt: row.last_health_check_at as string,
      createdAt: row.created_at as string
    };
  }

  listMcpServers(): McpServerRecord[] {
    return this.all<Record<string, unknown>>("SELECT * FROM mcp_servers ORDER BY created_at ASC").map((r) => this.mapMcp(r));
  }

  getMcpServer(idOrSlug: string): McpServerRecord | undefined {
    const row = this.row<Record<string, unknown>>("SELECT * FROM mcp_servers WHERE id = ? OR slug = ?", [idOrSlug, idOrSlug]);
    return row ? this.mapMcp(row) : undefined;
  }

  createMcpServer(input: {
    slug?: string;
    name: string;
    category: McpServerRecord["category"];
    transport: McpTransport;
    endpoint: string;
    scopes: McpScope[];
    tools?: McpToolDefinition[];
    compatibility?: string[];
  }): McpServerRecord {
    const id = randomUUID();
    const slug = input.slug?.trim() || `mcp-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${id.slice(0, 6)}`;
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO mcp_servers (id, slug, name, category, transport, endpoint, scopes, status, tools, compatibility)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'READY', ?, ?)
      `).run(
        id,
        slug,
        input.name,
        input.category,
        input.transport,
        input.endpoint,
        JSON.stringify(input.scopes),
        JSON.stringify(input.tools ?? [{ name: "custom.invoke", description: "Invoke remote MCP tool", inputSchema: { type: "object" } }]),
        JSON.stringify(input.compatibility ?? ["mcp-2025"])
      );
      this.audit("mcp.server.registered", "local-unauthenticated", "mcp_server", id, { slug, name: input.name });
      return this.getMcpServer(id)!;
    });
  }

  deleteMcpServer(id: string): boolean {
    return this.transaction(() => {
      const result = this.db.prepare("DELETE FROM mcp_servers WHERE id = ?").run(id);
      if (result.changes) this.audit("mcp.server.deleted", "local-unauthenticated", "mcp_server", id);
      return result.changes > 0;
    });
  }

  incrementMcpInvocation(serverId: string) {
    this.db.prepare(
      "UPDATE mcp_servers SET invocation_count = invocation_count + 1, last_health_check_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
    ).run(serverId);
  }

  // --- BIFROST GATEWAY ROUTES ---

  listGatewayRoutes(): GatewayRouteRecord[] {
    return this.all<Record<string, unknown>>("SELECT * FROM gateway_routes ORDER BY created_at ASC").map((r) => ({
      id: r.id as string,
      name: r.name as string,
      pathPrefix: r.path_prefix as string,
      strategy: r.strategy as GatewayRouteRecord["strategy"],
      primaryTarget: r.primary_target as string,
      fallbackTarget: (r.fallback_target as string | null) ?? null,
      rateLimitRpm: r.rate_limit_rpm as number,
      enabled: Boolean(r.enabled),
      requestsCount: r.requests_count as number,
      avgLatencyMs: Math.round((r.avg_latency_ms as number) * 10) / 10,
      createdAt: r.created_at as string
    }));
  }

  createGatewayRoute(input: {
    name: string;
    pathPrefix: string;
    strategy: GatewayRouteRecord["strategy"];
    primaryTarget: string;
    fallbackTarget?: string | null;
    rateLimitRpm?: number;
  }): GatewayRouteRecord {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO gateway_routes (id, name, path_prefix, strategy, primary_target, fallback_target, rate_limit_rpm)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        input.name,
        input.pathPrefix,
        input.strategy,
        input.primaryTarget,
        input.fallbackTarget ?? null,
        input.rateLimitRpm ?? 60
      );
      this.audit("gateway.route.created", "local-unauthenticated", "gateway_route", id, { name: input.name, strategy: input.strategy });
      return this.listGatewayRoutes().find((r) => r.id === id)!;
    });
  }

  deleteGatewayRoute(id: string): boolean {
    return this.transaction(() => {
      const result = this.db.prepare("DELETE FROM gateway_routes WHERE id = ?").run(id);
      if (result.changes) this.audit("gateway.route.deleted", "local-unauthenticated", "gateway_route", id);
      return result.changes > 0;
    });
  }

  recordGatewayDispatch(strategy: string, latencyMs: number) {
    this.db.prepare(`
      UPDATE gateway_routes
      SET requests_count = requests_count + 1,
          avg_latency_ms = CASE WHEN requests_count = 0 THEN ? ELSE ((avg_latency_ms * requests_count) + ?) / (requests_count + 1) END
      WHERE strategy = ? OR path_prefix = '/v1/chat/completions'
    `).run(latencyMs, latencyMs, strategy);
  }

  // --- WEBHOOKS ---

  listWebhooks(): WebhookSubscriptionRecord[] {
    return this.all<Record<string, unknown>>("SELECT * FROM webhooks ORDER BY created_at DESC").map((r) => ({
      id: r.id as string,
      name: r.name as string,
      targetUrl: r.target_url as string,
      events: JSON.parse((r.events as string) || '["*"]'),
      enabled: Boolean(r.enabled),
      secretConfigured: Boolean(r.secret_configured),
      lastStatus: (r.last_status as number | null) ?? null,
      deliveryCount: r.delivery_count as number,
      failureCount: r.failure_count as number,
      createdAt: r.created_at as string
    }));
  }

  createWebhook(input: { name: string; targetUrl: string; events: string[] }): WebhookSubscriptionRecord {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare("INSERT INTO webhooks (id, name, target_url, events) VALUES (?, ?, ?, ?)").run(
        id, input.name, input.targetUrl, JSON.stringify(input.events.length ? input.events : ["*"])
      );
      this.audit("webhook.created", "local-unauthenticated", "webhook", id, { name: input.name, events: input.events });
      return this.listWebhooks().find((w) => w.id === id)!;
    });
  }

  toggleWebhook(id: string, enabled: boolean): WebhookSubscriptionRecord | undefined {
    this.db.prepare("UPDATE webhooks SET enabled = ? WHERE id = ?").run(enabled ? 1 : 0, id);
    return this.listWebhooks().find((w) => w.id === id);
  }

  deleteWebhook(id: string): boolean {
    return this.transaction(() => {
      const result = this.db.prepare("DELETE FROM webhooks WHERE id = ?").run(id);
      if (result.changes) this.audit("webhook.deleted", "local-unauthenticated", "webhook", id);
      return result.changes > 0;
    });
  }

  recordWebhookDelivery(delivery: Omit<WebhookDeliveryRecord, "id" | "createdAt">): WebhookDeliveryRecord {
    const id = randomUUID();
    this.transaction(() => {
      this.db.prepare(`
        INSERT INTO webhook_deliveries (id, webhook_id, webhook_name, event_type, direction, status_code, success, payload_summary, duration_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        delivery.webhookId,
        delivery.webhookName,
        delivery.eventType,
        delivery.direction,
        delivery.statusCode,
        delivery.success ? 1 : 0,
        delivery.payloadSummary,
        delivery.durationMs
      );
      if (delivery.direction === "outbound") {
        this.db.prepare(`
          UPDATE webhooks
          SET delivery_count = delivery_count + 1,
              failure_count = failure_count + ?,
              last_status = ?
          WHERE id = ?
        `).run(delivery.success ? 0 : 1, delivery.statusCode, delivery.webhookId);
      }
    });
    return this.listWebhookDeliveries(50).find((d) => d.id === id)!;
  }

  listWebhookDeliveries(limit = 50): WebhookDeliveryRecord[] {
    return this.all<Record<string, unknown>>("SELECT * FROM webhook_deliveries ORDER BY created_at DESC LIMIT ?", [Math.min(limit, 200)]).map((r) => ({
      id: r.id as string,
      webhookId: r.webhook_id as string,
      webhookName: r.webhook_name as string,
      eventType: r.event_type as string,
      direction: r.direction as "outbound" | "inbound",
      statusCode: (r.status_code as number | null) ?? null,
      success: Boolean(r.success),
      payloadSummary: r.payload_summary as string,
      durationMs: r.duration_ms as number,
      createdAt: r.created_at as string
    }));
  }

  // --- SUPERMOE & SELF-REFLECTION RUNS ---

  recordMoeRun(run: Omit<MoeTeamRunRecord, "id" | "createdAt">): MoeTeamRunRecord {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO moe_runs (id, objective, experts, contributions, critique, refined_synthesis, reflection_rounds, total_latency_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        run.objective,
        JSON.stringify(run.experts),
        JSON.stringify(run.contributions),
        run.critique,
        run.refinedSynthesis,
        run.reflectionRounds,
        run.totalLatencyMs
      );
      this.audit("moe.team.completed", "local-unauthenticated", "moe_run", id, {
        experts: run.experts,
        reflectionRounds: run.reflectionRounds
      });
      return this.listMoeRuns(20).find((r) => r.id === id)!;
    });
  }

  listMoeRuns(limit = 20): MoeTeamRunRecord[] {
    return this.all<Record<string, unknown>>("SELECT * FROM moe_runs ORDER BY created_at DESC LIMIT ?", [Math.min(limit, 100)]).map((r) => ({
      id: r.id as string,
      objective: r.objective as string,
      experts: JSON.parse((r.experts as string) || "[]"),
      contributions: JSON.parse((r.contributions as string) || "[]"),
      critique: r.critique as string,
      refinedSynthesis: r.refined_synthesis as string,
      reflectionRounds: r.reflection_rounds as number,
      totalLatencyMs: r.total_latency_ms as number,
      createdAt: r.created_at as string
    }));
  }

  // --- AEGIS DEFENSIVE SOC (CASES, SCANS, PLAYBOOKS) ---

  listDefenseCases(): DefenseCaseRecord[] {
    return this.all<Record<string, unknown>>("SELECT * FROM defense_cases ORDER BY updated_at DESC").map((r) => ({
      id: r.id as string,
      title: r.title as string,
      severity: r.severity as DefenseSeverity,
      status: r.status as DefenseCaseStatus,
      summary: r.summary as string,
      techniqueIds: JSON.parse((r.technique_ids as string) || "[]"),
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string
    }));
  }

  createDefenseCase(input: { title: string; severity: DefenseSeverity; summary: string; techniqueIds?: string[] }): DefenseCaseRecord {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(
        "INSERT INTO defense_cases (id, title, severity, status, summary, technique_ids) VALUES (?, ?, ?, 'NEW', ?, ?)"
      ).run(id, input.title, input.severity, input.summary, JSON.stringify(input.techniqueIds ?? []));
      this.audit("defense.case.created", "local-unauthenticated", "defense_case", id, { title: input.title, severity: input.severity });
      return this.listDefenseCases().find((c) => c.id === id)!;
    });
  }

  updateDefenseCaseStatus(id: string, status: DefenseCaseStatus): DefenseCaseRecord | undefined {
    this.db.prepare("UPDATE defense_cases SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(status, id);
    const updated = this.listDefenseCases().find((c) => c.id === id);
    if (updated) this.audit("defense.case.updated", "local-unauthenticated", "defense_case", id, { status });
    return updated;
  }

  deleteDefenseCase(id: string): boolean {
    const res = this.db.prepare("DELETE FROM defense_cases WHERE id = ?").run(id);
    if (res.changes) this.audit("defense.case.deleted", "local-unauthenticated", "defense_case", id);
    return res.changes > 0;
  }

  recordArtifactScan(scan: Omit<ArtifactScanResult, "id" | "createdAt">): ArtifactScanResult {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO artifact_scans (id, filename, byte_size, sha256, md5, shannon_entropy, risk_score, verdict, iocs, mitigations)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        scan.filename,
        scan.byteSize,
        scan.sha256,
        scan.md5,
        scan.shannonEntropy,
        scan.riskScore,
        scan.verdict,
        JSON.stringify(scan.iocs),
        JSON.stringify(scan.mitigations)
      );
      this.audit("defense.artifact.scanned", "local-unauthenticated", "artifact_scan", id, {
        filename: scan.filename,
        verdict: scan.verdict,
        riskScore: scan.riskScore
      });
      return this.listArtifactScans(30).find((s) => s.id === id)!;
    });
  }

  listArtifactScans(limit = 30): ArtifactScanResult[] {
    return this.all<Record<string, unknown>>("SELECT * FROM artifact_scans ORDER BY created_at DESC LIMIT ?", [Math.min(limit, 100)]).map((r) => ({
      id: r.id as string,
      filename: r.filename as string,
      byteSize: r.byte_size as number,
      sha256: r.sha256 as string,
      md5: r.md5 as string,
      shannonEntropy: r.shannon_entropy as number,
      riskScore: r.risk_score as number,
      verdict: r.verdict as ArtifactScanResult["verdict"],
      iocs: JSON.parse((r.iocs as string) || "{}"),
      mitigations: JSON.parse((r.mitigations as string) || "[]"),
      createdAt: r.created_at as string
    }));
  }

  listDefensePlaybooks(): MitigationPlaybookRecord[] {
    return this.all<Record<string, unknown>>("SELECT * FROM defense_playbooks ORDER BY created_at DESC").map((r) => ({
      id: r.id as string,
      techniqueId: r.technique_id as string,
      techniqueName: r.technique_name as string,
      platform: r.platform as string,
      steps: JSON.parse((r.steps as string) || "[]"),
      createdAt: r.created_at as string
    }));
  }

  createDefensePlaybook(input: { techniqueId: string; techniqueName: string; platform: string; steps: Array<{ title: string; done: boolean }> }): MitigationPlaybookRecord {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(
        "INSERT INTO defense_playbooks (id, technique_id, technique_name, platform, steps) VALUES (?, ?, ?, ?, ?)"
      ).run(id, input.techniqueId, input.techniqueName, input.platform, JSON.stringify(input.steps));
      this.audit("defense.playbook.created", "local-unauthenticated", "defense_playbook", id, { techniqueId: input.techniqueId });
      return this.listDefensePlaybooks().find((p) => p.id === id)!;
    });
  }

  toggleDefensePlaybookStep(id: string, stepIndex: number): MitigationPlaybookRecord | undefined {
    const pb = this.listDefensePlaybooks().find((p) => p.id === id);
    if (!pb || stepIndex < 0 || stepIndex >= pb.steps.length) return undefined;
    const nextSteps = pb.steps.map((s, idx) => (idx === stepIndex ? { ...s, done: !s.done } : s));
    this.db.prepare("UPDATE defense_playbooks SET steps = ? WHERE id = ?").run(JSON.stringify(nextSteps), id);
    return this.listDefensePlaybooks().find((p) => p.id === id);
  }

  // --- AUTONOMOUS SUB-AGENT ORCHESTRATION LOOPS & REFLECTION LOGS ---

  createAutonomousLoop(input: {
    objective: string;
    maxIterations: number;
    enableWebSearch: boolean;
    strategy: GatewayRouteRecord["strategy"];
    plan: AutonomousPlanStep[];
  }): AutonomousLoopRunRecord {
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO autonomous_loops (id, objective, status, max_iterations, enable_web_search, strategy, plan)
      VALUES (?, ?, 'PLANNING', ?, ?, ?, ?)
    `).run(id, input.objective, input.maxIterations, input.enableWebSearch ? 1 : 0, input.strategy, JSON.stringify(input.plan));
    this.audit("orchestrator.loop.created", "local-unauthenticated", "autonomous_loop", id, { objective: input.objective });
    return this.getAutonomousLoop(id)!;
  }

  updateAutonomousLoop(
    id: string,
    patch: {
      status?: AutonomousLoopStatus;
      iterationsCompleted?: number;
      replanCount?: number;
      plan?: AutonomousPlanStep[];
      finalSynthesis?: string;
      totalLatencyMs?: number;
    }
  ): AutonomousLoopRunRecord | undefined {
    this.db.prepare(`
      UPDATE autonomous_loops
      SET status = COALESCE(?, status),
          iterations_completed = COALESCE(?, iterations_completed),
          replan_count = COALESCE(?, replan_count),
          plan = COALESCE(?, plan),
          final_synthesis = COALESCE(?, final_synthesis),
          total_latency_ms = COALESCE(?, total_latency_ms),
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ?
    `).run(
      patch.status ?? null,
      patch.iterationsCompleted ?? null,
      patch.replanCount ?? null,
      patch.plan ? JSON.stringify(patch.plan) : null,
      patch.finalSynthesis ?? null,
      patch.totalLatencyMs ?? null,
      id
    );
    return this.getAutonomousLoop(id);
  }

  appendReflectionLog(entry: Omit<ReflectionLogEntry, "id" | "createdAt">): ReflectionLogEntry {
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO reflection_logs (id, loop_id, step_index, phase, agent_name, observation, critique, decision, confidence_score)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      entry.loopId,
      entry.stepIndex,
      entry.phase,
      entry.agentName,
      entry.observation,
      entry.critique,
      entry.decision,
      entry.confidenceScore
    );
    const row = this.row<Record<string, unknown>>("SELECT * FROM reflection_logs WHERE id = ?", [id])!;
    return {
      id: row.id as string,
      loopId: row.loop_id as string,
      stepIndex: row.step_index as number,
      phase: row.phase as ReflectionLogEntry["phase"],
      agentName: row.agent_name as string,
      observation: row.observation as string,
      critique: row.critique as string,
      decision: row.decision as ReflectionLogEntry["decision"],
      confidenceScore: row.confidence_score as number,
      createdAt: row.created_at as string
    };
  }

  getAutonomousLoop(id: string): AutonomousLoopRunRecord | undefined {
    const row = this.row<Record<string, unknown>>("SELECT * FROM autonomous_loops WHERE id = ?", [id]);
    if (!row) return undefined;
    const logs = this.all<Record<string, unknown>>(
      "SELECT * FROM reflection_logs WHERE loop_id = ? ORDER BY created_at ASC, rowid ASC",
      [id]
    ).map((l) => ({
      id: l.id as string,
      loopId: l.loop_id as string,
      stepIndex: l.step_index as number,
      phase: l.phase as ReflectionLogEntry["phase"],
      agentName: l.agent_name as string,
      observation: l.observation as string,
      critique: l.critique as string,
      decision: l.decision as ReflectionLogEntry["decision"],
      confidenceScore: l.confidence_score as number,
      createdAt: l.created_at as string
    }));
    return {
      id: row.id as string,
      objective: row.objective as string,
      status: row.status as AutonomousLoopStatus,
      maxIterations: row.max_iterations as number,
      iterationsCompleted: row.iterations_completed as number,
      replanCount: row.replan_count as number,
      enableWebSearch: Boolean(row.enable_web_search),
      strategy: row.strategy as GatewayRouteRecord["strategy"],
      plan: JSON.parse((row.plan as string) || "[]"),
      reflectionLogs: logs,
      finalSynthesis: row.final_synthesis as string,
      totalLatencyMs: row.total_latency_ms as number,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string
    };
  }

  listAutonomousLoops(limit = 20): AutonomousLoopRunRecord[] {
    const rows = this.all<Record<string, unknown>>(
      "SELECT id FROM autonomous_loops ORDER BY created_at DESC LIMIT ?",
      [Math.min(limit, 50)]
    );
    return rows.map((r) => this.getAutonomousLoop(r.id as string)!).filter(Boolean);
  }

  // --- WEBHOOK EVENT TRIGGER RULES ---

  private mapTriggerRule(r: Record<string, unknown>): WebhookTriggerRuleRecord {
    return {
      id: r.id as string,
      name: r.name as string,
      channel: r.channel as string,
      eventFilter: r.event_filter as string,
      targetType: r.target_type as "agent" | "autonomous-loop",
      targetAgentId: (r.target_agent_id as string | null) ?? null,
      targetAgentName: (r.target_agent_name as string | null) ?? null,
      promptTemplate: r.prompt_template as string,
      enablePlaywrightSearch: Boolean(r.enable_playwright_search),
      searchQueryTemplate: (r.search_query_template as string | null) ?? null,
      enabled: Boolean(r.enabled),
      triggerCount: r.trigger_count as number,
      lastTriggeredAt: (r.last_triggered_at as string | null) ?? null,
      createdAt: r.created_at as string
    };
  }

  listWebhookTriggerRules(): WebhookTriggerRuleRecord[] {
    return this.all<Record<string, unknown>>("SELECT * FROM webhook_trigger_rules ORDER BY created_at DESC").map((r) =>
      this.mapTriggerRule(r)
    );
  }

  createWebhookTriggerRule(input: {
    name: string;
    channel: string;
    eventFilter: string;
    targetType: "agent" | "autonomous-loop";
    targetAgentId?: string | null;
    targetAgentName?: string | null;
    promptTemplate: string;
    enablePlaywrightSearch?: boolean;
    searchQueryTemplate?: string | null;
  }): WebhookTriggerRuleRecord {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO webhook_trigger_rules (
          id, name, channel, event_filter, target_type, target_agent_id, target_agent_name,
          prompt_template, enable_playwright_search, search_query_template, enabled
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
        id,
        input.name,
        input.channel,
        input.eventFilter,
        input.targetType,
        input.targetAgentId ?? null,
        input.targetAgentName ?? null,
        input.promptTemplate,
        input.enablePlaywrightSearch ? 1 : 0,
        input.searchQueryTemplate ?? null
      );
      this.audit("webhook.rule.created", "local-unauthenticated", "webhook_trigger_rule", id, {
        name: input.name,
        channel: input.channel
      });
      return this.mapTriggerRule(this.row<Record<string, unknown>>("SELECT * FROM webhook_trigger_rules WHERE id = ?", [id])!);
    });
  }

  toggleWebhookTriggerRule(id: string, enabled: boolean): WebhookTriggerRuleRecord | undefined {
    this.db.prepare("UPDATE webhook_trigger_rules SET enabled = ? WHERE id = ?").run(enabled ? 1 : 0, id);
    const row = this.row<Record<string, unknown>>("SELECT * FROM webhook_trigger_rules WHERE id = ?", [id]);
    return row ? this.mapTriggerRule(row) : undefined;
  }

  deleteWebhookTriggerRule(id: string): boolean {
    const res = this.db.prepare("DELETE FROM webhook_trigger_rules WHERE id = ?").run(id);
    if (res.changes) this.audit("webhook.rule.deleted", "local-unauthenticated", "webhook_trigger_rule", id);
    return res.changes > 0;
  }

  recordWebhookRuleTriggered(id: string) {
    this.db.prepare(
      "UPDATE webhook_trigger_rules SET trigger_count = trigger_count + 1, last_triggered_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
    ).run(id);
  }

  // --- PLAYWRIGHT WEB SEARCH HISTORY ---

  recordWebSearch(entry: Omit<PlaywrightSearchResponse, "id" | "createdAt">): PlaywrightSearchResponse {
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO web_searches (id, query, engine, duration_ms, results, summary, warnings)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      entry.query,
      entry.engine,
      entry.durationMs,
      JSON.stringify(entry.results),
      entry.summary,
      JSON.stringify(entry.warnings)
    );
    this.audit("web_search.executed", "local-unauthenticated", "web_search", id, {
      query: entry.query,
      engine: entry.engine,
      resultCount: entry.results.length
    });
    return this.listWebSearches(30).find((w) => w.id === id)!;
  }

  listWebSearches(limit = 30): PlaywrightSearchResponse[] {
    return this.all<Record<string, unknown>>("SELECT * FROM web_searches ORDER BY created_at DESC LIMIT ?", [Math.min(limit, 100)]).map((r) => ({
      id: r.id as string,
      query: r.query as string,
      engine: r.engine as PlaywrightSearchResponse["engine"],
      durationMs: r.duration_ms as number,
      results: JSON.parse((r.results as string) || "[]"),
      summary: r.summary as string,
      warnings: JSON.parse((r.warnings as string) || "[]"),
      createdAt: r.created_at as string
    }));
  }

  // --- AUDIT & LIVE STATUS ---

  listAudit(limit = 100) {
    return this.all<Record<string, unknown>>(
      "SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?",
      [Math.min(limit, 500)]
    );
  }

  // --- FORGE SKILLS, SUB-AGENT BLUEPRINTS & RL-THINKING EPISODES ---

  private safeJson<T>(raw: unknown, fallback: T): T {
    if (typeof raw !== "string" || !raw.trim()) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private mapAgentSkill(row: Record<string, unknown>): AgentSkillRecord {
    return {
      id: String(row.id),
      slug: String(row.slug),
      name: String(row.name),
      category: String(row.category) as SkillCategory,
      description: String(row.description),
      instructions: String(row.instructions),
      triggerPatterns: this.safeJson(row.trigger_patterns, [] as string[]),
      superpowers: this.safeJson(row.superpowers, [] as GenAiSuperpower[]),
      rewardScore: Number(row.reward_score ?? 0.75),
      usageCount: Number(row.usage_count ?? 0),
      source: String(row.source ?? "user") as AgentSkillRecord["source"],
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at)
    };
  }

  listAgentSkills(): AgentSkillRecord[] {
    return this.all<Record<string, unknown>>(
      "SELECT * FROM agent_skills ORDER BY reward_score DESC, updated_at DESC"
    ).map((r) => this.mapAgentSkill(r));
  }

  getAgentSkill(id: string): AgentSkillRecord | undefined {
    const row = this.row<Record<string, unknown>>("SELECT * FROM agent_skills WHERE id = ?", [id]);
    return row ? this.mapAgentSkill(row) : undefined;
  }

  createAgentSkill(input: AgentSkillCreateInput): AgentSkillRecord {
    const id = randomUUID();
    const baseSlug = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "custom-skill";
    const slug = `${baseSlug}-${id.slice(0, 6)}`;
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO agent_skills (
        id, slug, name, category, description, instructions, trigger_patterns, superpowers, reward_score, usage_count, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `).run(
      id,
      slug,
      input.name.trim(),
      input.category ?? "prompt-engineering",
      input.description.trim(),
      input.instructions.trim(),
      JSON.stringify(input.triggerPatterns ?? []),
      JSON.stringify(input.superpowers ?? ["rl-thinking"]),
      typeof input.rewardScore === "number" ? Math.max(0, Math.min(1, Number(input.rewardScore.toFixed(3)))) : 0.8,
      input.source ?? "user",
      now,
      now
    );
    this.audit("forge.skill.created", "local-unauthenticated", "skill", id, { name: input.name, source: input.source ?? "user" });
    return this.getAgentSkill(id)!;
  }

  updateAgentSkillMetrics(id: string, rewardScore: number, incrementUsage = true) {
    const current = this.getAgentSkill(id);
    if (!current) return undefined;
    const nextScore = Math.max(0.1, Math.min(1, Number(rewardScore.toFixed(3))));
    const nextUsage = current.usageCount + (incrementUsage ? 1 : 0);
    this.db.prepare(
      "UPDATE agent_skills SET reward_score = ?, usage_count = ?, updated_at = ? WHERE id = ?"
    ).run(nextScore, nextUsage, new Date().toISOString(), id);
    return this.getAgentSkill(id);
  }

  deleteAgentSkill(id: string): boolean {
    const result = this.db.prepare("DELETE FROM agent_skills WHERE id = ?").run(id);
    if (result.changes > 0) {
      this.audit("forge.skill.deleted", "local-unauthenticated", "skill", id);
      return true;
    }
    return false;
  }

  private mapSubAgentBlueprint(row: Record<string, unknown>): SubAgentBlueprintRecord {
    return {
      id: String(row.id),
      title: String(row.title),
      goal: String(row.goal),
      domain: String(row.domain),
      systemPrompt: String(row.system_prompt),
      superpowers: this.safeJson(row.superpowers, [] as GenAiSuperpower[]),
      subAgents: this.safeJson(row.sub_agents, [] as SubAgentBlueprintSpec[]),
      recommendedModel: String(row.recommended_model),
      skillId: row.skill_id ? String(row.skill_id) : null,
      deployedAgentId: row.deployed_agent_id ? String(row.deployed_agent_id) : null,
      learnabilityScore: Number(row.learnability_score ?? 0.82),
      providerUsed: String(row.provider_used),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at)
    };
  }

  listSubAgentBlueprints(limit = 30): SubAgentBlueprintRecord[] {
    return this.all<Record<string, unknown>>(
      "SELECT * FROM subagent_blueprints ORDER BY created_at DESC LIMIT ?",
      [Math.min(limit, 100)]
    ).map((r) => this.mapSubAgentBlueprint(r));
  }

  getSubAgentBlueprint(id: string): SubAgentBlueprintRecord | undefined {
    const row = this.row<Record<string, unknown>>("SELECT * FROM subagent_blueprints WHERE id = ?", [id]);
    return row ? this.mapSubAgentBlueprint(row) : undefined;
  }

  createSubAgentBlueprint(input: {
    title: string;
    goal: string;
    domain: string;
    systemPrompt: string;
    superpowers: GenAiSuperpower[];
    subAgents: SubAgentBlueprintSpec[];
    recommendedModel: string;
    skillId?: string | null;
    learnabilityScore?: number;
    providerUsed: string;
  }): SubAgentBlueprintRecord {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO subagent_blueprints (
        id, title, goal, domain, system_prompt, superpowers, sub_agents, recommended_model, skill_id, learnability_score, provider_used, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.title,
      input.goal,
      input.domain,
      input.systemPrompt,
      JSON.stringify(input.superpowers),
      JSON.stringify(input.subAgents),
      input.recommendedModel,
      input.skillId ?? null,
      input.learnabilityScore ?? 0.84,
      input.providerUsed,
      now,
      now
    );
    this.audit("forge.blueprint.created", "local-unauthenticated", "blueprint", id, { title: input.title, subAgents: input.subAgents.length });
    return this.getSubAgentBlueprint(id)!;
  }

  markBlueprintDeployed(id: string, deployedAgentId: string, learnabilityScore?: number): SubAgentBlueprintRecord | undefined {
    const current = this.getSubAgentBlueprint(id);
    if (!current) return undefined;
    const score = typeof learnabilityScore === "number" ? Math.max(0.1, Math.min(1, Number(learnabilityScore.toFixed(3)))) : current.learnabilityScore;
    this.db.prepare(
      "UPDATE subagent_blueprints SET deployed_agent_id = ?, learnability_score = ?, updated_at = ? WHERE id = ?"
    ).run(deployedAgentId, score, new Date().toISOString(), id);
    return this.getSubAgentBlueprint(id);
  }

  deleteSubAgentBlueprint(id: string): boolean {
    const result = this.db.prepare("DELETE FROM subagent_blueprints WHERE id = ?").run(id);
    if (result.changes > 0) {
      this.audit("forge.blueprint.deleted", "local-unauthenticated", "blueprint", id);
      return true;
    }
    return false;
  }

  private mapRlThinkingEpisode(row: Record<string, unknown>): RlThinkingEpisodeRecord {
    return {
      id: String(row.id),
      goal: String(row.goal),
      blueprintId: row.blueprint_id ? String(row.blueprint_id) : null,
      laserFocus: String(row.laser_focus),
      horizons: Number(row.horizons),
      superpowers: this.safeJson(row.superpowers, [] as GenAiSuperpower[]),
      steps: this.safeJson(row.steps, [] as RlThinkingStep[]),
      cumulativeReward: Number(row.cumulative_reward ?? 0),
      policySummary: String(row.policy_summary),
      distilledSkillId: row.distilled_skill_id ? String(row.distilled_skill_id) : null,
      distilledSkillName: row.distilled_skill_name ? String(row.distilled_skill_name) : null,
      providerUsed: String(row.provider_used),
      totalLatencyMs: Number(row.total_latency_ms ?? 0),
      createdAt: String(row.created_at)
    };
  }

  listRlThinkingEpisodes(limit = 30): RlThinkingEpisodeRecord[] {
    return this.all<Record<string, unknown>>(
      "SELECT * FROM rl_thinking_episodes ORDER BY created_at DESC LIMIT ?",
      [Math.min(limit, 100)]
    ).map((r) => this.mapRlThinkingEpisode(r));
  }

  recordRlThinkingEpisode(input: {
    goal: string;
    blueprintId?: string | null;
    laserFocus: string;
    horizons: number;
    superpowers: GenAiSuperpower[];
    steps: RlThinkingStep[];
    cumulativeReward: number;
    policySummary: string;
    distilledSkillId?: string | null;
    distilledSkillName?: string | null;
    providerUsed: string;
    totalLatencyMs: number;
  }): RlThinkingEpisodeRecord {
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO rl_thinking_episodes (
        id, goal, blueprint_id, laser_focus, horizons, superpowers, steps, cumulative_reward, policy_summary, distilled_skill_id, distilled_skill_name, provider_used, total_latency_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.goal,
      input.blueprintId ?? null,
      input.laserFocus,
      input.horizons,
      JSON.stringify(input.superpowers),
      JSON.stringify(input.steps),
      Number(input.cumulativeReward.toFixed(3)),
      input.policySummary,
      input.distilledSkillId ?? null,
      input.distilledSkillName ?? null,
      input.providerUsed,
      input.totalLatencyMs
    );
    this.audit("forge.rl.completed", "local-unauthenticated", "rl_episode", id, {
      goal: input.goal.slice(0, 80),
      cumulativeReward: Number(input.cumulativeReward.toFixed(3)),
      horizons: input.horizons
    });
    const row = this.row<Record<string, unknown>>("SELECT * FROM rl_thinking_episodes WHERE id = ?", [id]);
    return this.mapRlThinkingEpisode(row!);
  }

  counts() {
    const models = this.listModels();
    return {
      models: models.length,
      runningModels: models.filter((m) => m.status === "RUNNING").length,
      agents: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM agents")?.count) ?? 0,
      documents: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM knowledge_documents")?.count) ?? 0,
      workflows: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM workflows")?.count) ?? 0,
      runs: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM workflow_runs")?.count) ?? 0,
      memoryEntries: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM memory_entries")?.count) ?? 0,
      mcpServers: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM mcp_servers")?.count) ?? 0,
      gatewayRoutes: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM gateway_routes")?.count) ?? 0,
      webhooks: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM webhooks")?.count) ?? 0,
      auditEvents: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM audit_logs")?.count) ?? 0,
      autonomousLoops: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM autonomous_loops")?.count) ?? 0,
      triggerRules: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM webhook_trigger_rules")?.count) ?? 0,
      webSearches: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM web_searches")?.count) ?? 0,
      agentSkills: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM agent_skills")?.count) ?? 0,
      subagentBlueprints: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM subagent_blueprints")?.count) ?? 0,
      rlEpisodes: (this.row<{ count: number }>("SELECT COUNT(*) AS count FROM rl_thinking_episodes")?.count) ?? 0
    };
  }

  status(): Record<string, StatusCard> {
    const c = this.counts();
    const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
    const hasOllama = Boolean((process.env.OLLAMA_HOST ?? process.env.OLLAMA_BASE_URL)?.trim());
    const runningModels = c.runningModels;

    return {
      runtime: { name: "API Runtime", status: "READY", detail: "H3 FastAPI-style OpenAPI & BiFrost Gateway active" },
      model: {
        name: "Model Runtime",
        status: runningModels > 0 || hasGemini || hasOllama ? "READY" : c.models > 0 ? "PREPARING" : "DISCONNECTED",
        detail: runningModels > 0
          ? `${runningModels} model runtime active · ${c.models} registered`
          : hasGemini
            ? "Gemini Interactions API ready · auto-select enabled"
            : `${c.models} registered · download or launch from catalog`
      },
      provider: {
        name: "Provider Bridge (BiFrost)",
        status: hasGemini || hasOllama ? "READY" : "PREPARING",
        detail: hasGemini
          ? "Gemini API + Local Orchestrator routes active"
          : hasOllama
            ? "Ollama local bridge + deterministic engine active"
            : `${c.gatewayRoutes} BiFrost routes active (local deterministic mode)`
      },
      agents: {
        name: "Omni Agent Mesh & Autonomous Loop",
        status: c.agents > 0 ? "READY" : "DISCONNECTED",
        detail: `${c.agents} agents · ${c.autonomousLoops} autonomous loops + SuperMoE reflection`
      },
      memory: {
        name: "Memory Governance",
        status: "READY",
        detail: `${c.memoryEntries} governed memory entries across 4 domains`
      },
      knowledge: {
        name: "Knowledge (FTS5)",
        status: "READY",
        detail: `${c.documents} documents indexed in SQLite FTS5`
      },
      tools: {
        name: "AllMCP & Playwright Search",
        status: c.mcpServers > 0 ? "READY" : "DISCONNECTED",
        detail: `${c.mcpServers} MCP servers · ${c.webSearches} Playwright searches executed`
      },
      storage: {
        name: "All-Databases",
        status: "READY",
        detail: "SQLite WAL + FTS5 + Vector/LanceDB + KV active"
      },
      security: {
        name: "Aegis SOC & Webhook Sandbox",
        status: "READY",
        detail: `${c.triggerRules} trigger rules · ${c.webhooks} webhooks · ${c.auditEvents} audits`
      },
      observability: {
        name: "Observability & SSE",
        status: "READY",
        detail: "Live SSE event stream, reflection logs & endpoint telemetry active"
      }
    };
  }
}
