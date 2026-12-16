import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { LocalDatabase } from "../src/database";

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

  test("database schema is versioned", () => {
    withDatabase((database) => {
      const version = database.db.prepare("PRAGMA user_version").get() as { user_version: number };
      assert.equal(version.user_version, 2);
    });
  });

  test("database migrates version one workflow steps in their stored order", () => {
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
});

test("workflow runner prepares all production phases without fabricating completion", () => {
  withDatabase((database) => {
    const workflow = database.createWorkflow("reference", []) as Record<string, unknown>;
    const run = database.createRun(workflow.id as string) as Record<string, unknown>;
    assert.equal(run.state, "PREPARING");
    assert.equal((run.steps as unknown[]).length, 7);
    assert.ok((run.steps as Array<Record<string, unknown>>).every((step) => step.state === "PENDING"));
    assert.ok(database.listAudit().some((entry) => entry.action === "workflow.run.preparing"));
  });
});

test("workflow lifecycle rejects invalid terminal transitions and audits cancellation", () => {
  withDatabase((database) => {
    const workflow = database.createWorkflow("lifecycle", []) as Record<string, unknown>;
    const run = database.createRun(workflow.id as string) as Record<string, unknown>;
    const runId = run.id as string;
    assert.equal(database.setRunState(runId, "PAUSED"), "updated");
    assert.equal(database.setRunState(runId, "PREPARING"), "updated");
    assert.equal(database.setRunState(runId, "CANCELLED"), "updated");
    assert.equal(database.setRunState(runId, "PREPARING"), "conflict");
    assert.equal(database.setRunState("missing", "CANCELLED"), "not_found");
    assert.ok(database.listAudit().some((entry) => entry.action === "workflow.run.cancelled"));
  });
});
