import { createServer } from "node:http";
import {
  createApp,
  createRouter,
  createError,
  defineEventHandler,
  getHeader,
  getMethod,
  getRouterParam,
  readBody,
  setHeader,
  setResponseStatus,
  toNodeListener
} from "h3";
import { LocalDatabase, type ModelInput } from "./database";

const port = Number(process.env.PORT ?? 3001);
const database = new LocalDatabase();

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const app = createApp({
  onError(error, event) {
    setResponseStatus(event, error.statusCode ?? 500);
  }
});

const allowedOrigins = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3000",
  "http://127.0.0.1:3000"
]);

app.use(defineEventHandler((event) => {
  setHeader(event, "x-content-type-options", "nosniff");
  setHeader(event, "x-frame-options", "DENY");
  setHeader(event, "referrer-policy", "no-referrer");
  setHeader(event, "access-control-allow-methods", "GET,POST,PATCH,DELETE,OPTIONS");
  setHeader(event, "access-control-allow-headers", "content-type");
  const origin = getHeader(event, "origin");
  if (origin && !allowedOrigins.has(origin) && getMethod(event) !== "OPTIONS") {
    throw createError({ statusCode: 403, statusMessage: "Origin not allowed" });
  }
  if (origin && allowedOrigins.has(origin)) {
    setHeader(event, "access-control-allow-origin", origin);
  }
  if (getMethod(event) === "OPTIONS") {
    setResponseStatus(event, 204);
    return "";
  }
}));

const router = createRouter();

router.get("/health", defineEventHandler(() => ({
  status: "ok",
  database: "READY",
  time: new Date().toISOString()
})));

router.get("/api/status", defineEventHandler(() => database.status()));

router.get("/api/models", defineEventHandler(() => database.listModels()));
router.post("/api/models", defineEventHandler(async (event) => {
  const body = await readBody<ModelInput>(event);
  if (!isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Request body must be a JSON object" });
  }
  if (!body.name || !body.provider || !body.license) {
    throw createError({ statusCode: 400, statusMessage: "name, provider, and license are required" });
  }
  if (body.status && !["AVAILABLE", "DOWNLOADING", "UNAVAILABLE", "UNKNOWN"].includes(body.status)) {
    throw createError({ statusCode: 400, statusMessage: "Invalid model status" });
  }
  if (!Array.isArray(body.capabilities ?? [])) {
    throw createError({ statusCode: 400, statusMessage: "capabilities must be an array" });
  }
  if (!body.capabilities?.every((capability) => typeof capability === "string")) {
    throw createError({ statusCode: 400, statusMessage: "capabilities must contain strings" });
  }
  for (const field of ["ramGb", "vramGb"] as const) {
    if (body[field] !== undefined && (typeof body[field] !== "number" || !Number.isFinite(body[field]) || body[field]! < 0)) {
      throw createError({ statusCode: 400, statusMessage: `${field} must be a non-negative number` });
    }
  }
  setResponseStatus(event, 201);
  return database.createModel(body);
}));
router.delete("/api/models/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Model id is required" });
  if (!database.deleteModel(id)) {
    throw createError({ statusCode: 404, statusMessage: "Model not found" });
  }
  setResponseStatus(event, 204);
  return "";
}));

router.get("/api/knowledge/documents", defineEventHandler(() => database.listKnowledgeDocuments()));
router.post("/api/knowledge/documents", defineEventHandler(async (event) => {
  const body = await readBody<{
    title: string;
    content: string;
    source?: string;
    mimeType?: string;
    metadata?: unknown;
  }>(event);
  if (!isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Request body must be a JSON object" });
  }
  if (typeof body.title !== "string" || typeof body.content !== "string") {
    throw createError({ statusCode: 400, statusMessage: "title and content must be strings" });
  }
  if (!body.title || !body.content) {
    throw createError({ statusCode: 400, statusMessage: "title and content are required" });
  }
  if (body.content.length > 2_000_000) {
    throw createError({ statusCode: 413, statusMessage: "Document exceeds 2 MB limit" });
  }
  setResponseStatus(event, 201);
  return database.createKnowledgeDocument(body);
}));
router.get("/api/knowledge/search", defineEventHandler((event) => {
  try {
    const query = new URL(event.req.url ?? "", "http://localhost").searchParams.get("q");
    if (!query) return [];
    return database.searchKnowledge(query);
  } catch {
    throw createError({ statusCode: 400, statusMessage: "Invalid search query" });
  }
}));
router.delete("/api/knowledge/documents/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Document id is required" });
  if (!database.deleteKnowledgeDocument(id)) {
    throw createError({ statusCode: 404, statusMessage: "Knowledge document not found" });
  }
  setResponseStatus(event, 204);
  return "";
}));

router.get("/api/workflows", defineEventHandler(() => database.listWorkflows()));
router.post("/api/workflows", defineEventHandler(async (event) => {
  const body = await readBody<{ name: string; steps?: string[] }>(event);
  if (!isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Request body must be a JSON object" });
  }
  if (!body.name) throw createError({ statusCode: 400, statusMessage: "name is required" });
  if (typeof body.name !== "string") {
    throw createError({ statusCode: 400, statusMessage: "name must be a string" });
  }
  if (body.steps && (!Array.isArray(body.steps) || body.steps.some((step) => typeof step !== "string"))) {
    throw createError({ statusCode: 400, statusMessage: "steps must be an array of strings" });
  }
  setResponseStatus(event, 201);
  return database.createWorkflow(body.name, body.steps ?? []);
}));
router.get("/api/runs", defineEventHandler(() => database.listRuns()));
router.post("/api/runs", defineEventHandler(async (event) => {
  const body = await readBody<{ workflowId: string; budget?: number }>(event);
  if (!isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Request body must be a JSON object" });
  }
  if (!body.workflowId) throw createError({ statusCode: 400, statusMessage: "workflowId is required" });
  if (typeof body.workflowId !== "string") {
    throw createError({ statusCode: 400, statusMessage: "workflowId must be a string" });
  }
  if (body.budget !== undefined && (typeof body.budget !== "number" || !Number.isFinite(body.budget) || body.budget < 0)) {
    throw createError({ statusCode: 400, statusMessage: "budget must be a non-negative number" });
  }
  setResponseStatus(event, 201);
  try {
    return database.createRun(body.workflowId, body.budget);
  } catch (error) {
    if (error instanceof Error && error.message === "Workflow not found") {
      throw createError({ statusCode: 404, statusMessage: "Workflow not found" });
    }
    throw error;
  }
}));
router.patch("/api/runs/:id", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  const body = await readBody<{ state: "PAUSED" | "PREPARING" | "CANCELLED" }>(event);
  if (!isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Request body must be a JSON object" });
  }
  if (!id || !body.state) throw createError({ statusCode: 400, statusMessage: "id and state are required" });
  if (!["PAUSED", "PREPARING", "CANCELLED"].includes(body.state)) {
    throw createError({ statusCode: 400, statusMessage: "Invalid run state" });
  }
  if (!database.setRunState(id, body.state)) {
    throw createError({ statusCode: 404, statusMessage: "Run not found" });
  }
  return database.getRun(id);
}));

router.get("/api/audit", defineEventHandler((event) => {
  const limitText = event.req.url?.match(/limit=(\d+)/)?.[1];
  return database.listAudit(limitText ? Number(limitText) : 100);
}));

app.use(router.handler);

const server = createServer(toNodeListener(app));
server.listen(port, "127.0.0.1", () => {
  console.log(`GENAI SANDWICH OS API listening on http://127.0.0.1:${port}`);
});

function shutdown() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
