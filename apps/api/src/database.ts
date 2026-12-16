import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";

export interface ModelInput {
  name: string;
  version?: string;
  provider: string;
  license: string;
  capabilities?: string[];
  parameters?: string;
  quantization?: string;
  ramGb?: number;
  vramGb?: number;
  hash?: string;
  downloadSource?: string;
  status?: "AVAILABLE" | "DOWNLOADING" | "UNAVAILABLE" | "UNKNOWN";
}

export class LocalDatabase {
  readonly db: DatabaseSync;

  constructor(path = process.env.DB_PATH ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../../data/genai-sandwich.db")) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    try {
      this.db.exec("PRAGMA foreign_keys = ON");
      this.db.exec("PRAGMA journal_mode = WAL");
      this.migrate();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close() {
    this.db.close();
  }

  private migrate() {
    const currentVersion = (this.db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
    if (currentVersion > 2) {
      throw new Error(`Database schema version ${currentVersion} is newer than this application supports`);
    }

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.exec(`
      CREATE TABLE IF NOT EXISTS models (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        version TEXT NOT NULL DEFAULT 'unknown',
        provider TEXT NOT NULL,
        license TEXT NOT NULL,
        capabilities TEXT NOT NULL DEFAULT '[]',
        parameters TEXT,
        quantization TEXT,
        ram_gb REAL,
        vram_gb REAL,
        hash TEXT,
        download_source TEXT,
        status TEXT NOT NULL DEFAULT 'UNKNOWN',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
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
        name TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'UNKNOWN',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      `);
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
      this.db.exec("PRAGMA user_version = 2");
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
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

  listModels() {
    return this.all<{
      id: string; name: string; version: string; provider: string; license: string;
      capabilities: string; parameters: string | null; quantization: string | null;
      ram_gb: number | null; vram_gb: number | null; hash: string | null;
      download_source: string | null; status: string; created_at: string;
    }>("SELECT * FROM models ORDER BY created_at DESC").map((row) => ({
      id: row.id,
      name: row.name,
      version: row.version,
      provider: row.provider,
      license: row.license,
      capabilities: JSON.parse(row.capabilities),
      parameters: row.parameters,
      quantization: row.quantization,
      ramGb: row.ram_gb,
      vramGb: row.vram_gb,
      hash: row.hash,
      downloadSource: row.download_source,
      status: row.status,
      createdAt: row.created_at
    }));
  }

  createModel(input: ModelInput) {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO models (
          id, name, version, provider, license, capabilities, parameters, quantization,
          ram_gb, vram_gb, hash, download_source, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, input.name, input.version ?? "unknown", input.provider, input.license,
        JSON.stringify(input.capabilities ?? []), input.parameters ?? null,
        input.quantization ?? null, input.ramGb ?? null, input.vramGb ?? null,
        input.hash ?? null, input.downloadSource ?? null, input.status ?? "UNKNOWN"
      );
      this.audit("model.created", "local-unauthenticated", "model", id, { name: input.name });
      return this.listModels().find((model) => model.id === id);
    });
  }

  deleteModel(id: string) {
    return this.transaction(() => {
      const result = this.db.prepare("DELETE FROM models WHERE id = ?").run(id);
      if (result.changes) this.audit("model.deleted", "local-unauthenticated", "model", id);
      return result.changes > 0;
    });
  }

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

  searchKnowledge(query: string) {
    const escaped = query.replaceAll('"', '""');
    return this.all<{
      title: string; excerpt: string; document_id: string;
    }>(
      "SELECT title, snippet(knowledge_fts, 1, '', '...', '...', 24) AS excerpt, document_id FROM knowledge_fts WHERE knowledge_fts MATCH ? LIMIT 20",
      [`"${escaped}"`]
    ).map((row) => ({
      documentId: row.document_id,
      title: row.title,
      excerpt: row.excerpt
    }));
  }

  deleteKnowledgeDocument(id: string) {
    return this.transaction(() => {
      this.db.prepare("DELETE FROM knowledge_fts WHERE document_id = ?").run(id);
      const result = this.db.prepare("DELETE FROM knowledge_documents WHERE id = ?").run(id);
      if (result.changes) this.audit("knowledge.document.deleted", "local-unauthenticated", "knowledge_document", id);
      return result.changes > 0;
    });
  }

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

  createRun(workflowId: string, budget?: number) {
    return this.transaction(() => {
      const workflow = this.row<{ id: string; name: string; definition: string }>(
        "SELECT * FROM workflows WHERE id = ?", [workflowId]
      );
      if (!workflow) throw new Error("Workflow not found");
      const runId = randomUUID();
      this.db.prepare(
        "INSERT INTO workflow_runs (id, workflow_id, state, budget) VALUES (?, ?, 'PREPARING', ?)"
      ).run(runId, workflowId, budget ?? null);

      const phases = JSON.parse(workflow.definition).steps as string[];
      const insert = this.db.prepare(
        "INSERT INTO workflow_steps (id, run_id, step_order, phase, state) VALUES (?, ?, ?, ?, 'PENDING')"
      );
      const orderedPhases = phases.length ? phases : ["PLAN", "ROUTE", "EXECUTE", "VERIFY", "CRITIQUE", "REFINE", "FINALIZE"];
      for (let index = 0; index < orderedPhases.length; index += 1) {
        insert.run(randomUUID(), runId, index, orderedPhases[index]);
      }
      this.audit("workflow.run.preparing", "local-unauthenticated", "workflow_run", runId, { workflowId });
      return this.getRun(runId);
    });
  }

  getRun(id: string) {
    const run = this.row<Record<string, unknown>>("SELECT * FROM workflow_runs WHERE id = ?", [id]);
    if (!run) return undefined;
    return {
      ...run,
      steps: this.all<Record<string, unknown>>(
        "SELECT * FROM workflow_steps WHERE run_id = ? ORDER BY step_order", [id]
      )
    };
  }

  listRuns() {
    return this.all<Record<string, unknown>>(
      "SELECT r.*, w.name AS workflow_name FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id ORDER BY r.created_at DESC"
    );
  }

  setRunState(id: string, state: "PAUSED" | "PREPARING" | "CANCELLED"): "updated" | "not_found" | "conflict" {
    return this.transaction(() => {
      const run = this.row<{ id: string; state: string }>(
        "SELECT id, state FROM workflow_runs WHERE id = ?", [id]
      );
      if (!run) return "not_found";
      const allowed =
        (run.state === "PREPARING" && (state === "PAUSED" || state === "CANCELLED")) ||
        (run.state === "PAUSED" && (state === "PREPARING" || state === "CANCELLED"));
      if (!allowed) return "conflict";
      this.db.prepare("UPDATE workflow_runs SET state = ?, updated_at = ? WHERE id = ?")
        .run(state, new Date().toISOString(), id);
      if (state === "CANCELLED") {
        this.db.prepare("UPDATE workflow_steps SET state = 'CANCELLED', finished_at = ? WHERE run_id = ? AND state = 'PENDING'")
          .run(new Date().toISOString(), id);
      }
      this.audit(`workflow.run.${state.toLowerCase()}`, "local-unauthenticated", "workflow_run", id);
      return "updated";
    });
  }

  listAudit(limit = 100) {
    return this.all<Record<string, unknown>>(
      "SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?",
      [Math.min(limit, 500)]
    );
  }

  status() {
    return {
      runtime: { name: "API Runtime", status: "READY", detail: "H3 API responding" },
      model: { name: "Model Runtime", status: this.listModels().length ? "UNKNOWN" : "DISCONNECTED", detail: "No local runtime probe configured" },
      provider: { name: "Provider Runtime", status: "DISCONNECTED", detail: "No provider registered" },
      memory: { name: "Memory", status: "NOT_IMPLEMENTED", detail: "Memory governance is not implemented" },
      knowledge: { name: "Knowledge", status: "READY", detail: "SQLite + FTS5 is available" },
      tools: { name: "Tools", status: "NOT_IMPLEMENTED", detail: "Tool registry is not implemented" },
      automation: { name: "Automation", status: "NOT_IMPLEMENTED", detail: "Scheduler is not implemented" },
      storage: { name: "Storage", status: "READY", detail: "Local SQLite storage available" },
      security: { name: "Security", status: "PREPARING", detail: "Baseline audit and origin controls active" },
      observability: { name: "Observability", status: "NOT_IMPLEMENTED", detail: "OpenTelemetry is not configured" }
    };
  }
}
