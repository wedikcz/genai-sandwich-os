import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createApp,
  createRouter,
  createError,
  defineEventHandler,
  getHeader,
  getMethod,
  getRouterParam,
  readBody,
  send,
  setHeader,
  setResponseStatus,
  toNodeListener
} from "h3";
import { LocalDatabase, type ModelInput } from "./database.js";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "127.0.0.1";
const database = new LocalDatabase();
const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../web/dist");
const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff2": "font/woff2"
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const app = createApp({
  onError(error, event) {
    setResponseStatus(event, error.statusCode ?? 500);
  }
});

const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS ??
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);

app.use(defineEventHandler((event) => {
  setHeader(event, "x-content-type-options", "nosniff");
  setHeader(event, "x-frame-options", "DENY");
  setHeader(event, "referrer-policy", "no-referrer");
  setHeader(event, "content-security-policy", "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'");
  setHeader(event, "permissions-policy", "camera=(), microphone=(), geolocation=()");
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
  for (const field of ["name", "version", "provider", "license", "parameters", "quantization", "hash", "downloadSource"] as const) {
    if (body[field] !== undefined && typeof body[field] !== "string") {
      throw createError({ statusCode: 400, statusMessage: `${field} must be a string` });
    }
  }
  if (!body.name?.trim() || !body.provider?.trim() || !body.license?.trim()) {
    throw createError({ statusCode: 400, statusMessage: "name, provider, and license are required" });
  }
  if (body.status !== undefined && body.status !== "UNKNOWN") {
    throw createError({ statusCode: 400, statusMessage: "Model availability is probe-managed and currently UNKNOWN" });
  }
  if (!Array.isArray(body.capabilities ?? [])) {
    throw createError({ statusCode: 400, statusMessage: "capabilities must be an array" });
  }
  if (body.capabilities && !body.capabilities.every((capability) => typeof capability === "string")) {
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
  if (!body.title.trim() || !body.content) {
    throw createError({ statusCode: 400, statusMessage: "title and content are required" });
  }
  if ((body.source !== undefined && typeof body.source !== "string") ||
      (body.mimeType !== undefined && typeof body.mimeType !== "string") ||
      (body.metadata !== undefined && !isPlainObject(body.metadata))) {
    throw createError({ statusCode: 400, statusMessage: "source and mimeType must be strings and metadata must be an object" });
  }
  if (Buffer.byteLength(body.content, "utf8") > 2_000_000) {
    throw createError({ statusCode: 413, statusMessage: "Document exceeds 2 MB limit" });
  }
  setResponseStatus(event, 201);
  return database.createKnowledgeDocument(body);
}));
router.get("/api/knowledge/search", defineEventHandler((event) => {
  const query = new URL(event.req.url ?? "/", "http://localhost").searchParams.get("q");
  if (!query) return [];
  if (query.length > 1000) {
    throw createError({ statusCode: 400, statusMessage: "Search query must be 1000 characters or fewer" });
  }
  return database.searchKnowledge(query);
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
  if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 200) {
    throw createError({ statusCode: 400, statusMessage: "name must be a string" });
  }
  if (body.steps && (!Array.isArray(body.steps) || body.steps.some((step) => typeof step !== "string"))) {
    throw createError({ statusCode: 400, statusMessage: "steps must be an array of strings" });
  }
  if (body.steps && (body.steps.length > 32 || body.steps.some((step) => step.length > 100))) {
    throw createError({ statusCode: 400, statusMessage: "A workflow may contain at most 32 steps of up to 100 characters" });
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
  const result = database.setRunState(id, body.state);
  if (result === "not_found") {
    throw createError({ statusCode: 404, statusMessage: "Run not found" });
  }
  if (result === "conflict") {
    throw createError({ statusCode: 409, statusMessage: "Run state transition is not allowed" });
  }
  return database.getRun(id);
}));

router.get("/api/audit", defineEventHandler((event) => {
  const limitText = event.req.url?.match(/limit=(\d+)/)?.[1];
  return database.listAudit(limitText ? Number(limitText) : 100);
}));

app.use(router.handler);

app.use(defineEventHandler(async (event) => {
  const url = new URL(event.req.url ?? "/", `http://${host}`);
  if (url.pathname === "/health" || url.pathname.startsWith("/api/") || url.pathname === "/api") {
    throw createError({ statusCode: 404, statusMessage: "API route not found" });
  }
  if (getMethod(event) !== "GET" && getMethod(event) !== "HEAD") {
    throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    throw createError({ statusCode: 400, statusMessage: "Invalid URL path" });
  }
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = resolve(webRoot, `.${requestedPath}`);
  if (filePath !== webRoot && !filePath.startsWith(`${webRoot}${sep}`)) {
    throw createError({ statusCode: 400, statusMessage: "Invalid URL path" });
  }
  let content: Buffer;
  let contentType = contentTypes[extname(filePath)] ?? "application/octet-stream";
  try {
    content = await readFile(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    if (extname(pathname)) throw createError({ statusCode: 404, statusMessage: "Asset not found" });
    content = await readFile(resolve(webRoot, "index.html"));
    contentType = contentTypes[".html"];
  }
  setHeader(event, "cache-control", extname(pathname) && extname(pathname) !== ".html" ? "public, max-age=31536000, immutable" : "no-cache");
  return send(event, content, contentType);
}));

const server = createServer(toNodeListener(app));
server.listen(port, host, () => {
  console.log(`GENAI SANDWICH OS listening on http://${host}:${port}`);
});

function shutdown() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
