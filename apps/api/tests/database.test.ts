import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
    assert.equal(database.listKnowledgeDocuments().length, 1);
    const results = database.searchKnowledge("SQLite");
    assert.equal(results.length, 1);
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
