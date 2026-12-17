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
import type {
  AgentAutonomyLevel,
  AgentSkillCreateInput,
  AutonomousLoopRequest,
  BifrostDispatchRequest,
  DefenseCaseStatus,
  DefenseSeverity,
  ForgeGenerateRequest,
  GatewayRouteRecord,
  GenAiSuperpower,
  McpScope,
  McpServerRecord,
  McpTransport,
  MemoryDomain,
  ModelSelectionRequest,
  MoeExpertRole,
  MoeTeamRunRequest,
  PlaywrightSearchRequest,
  RlLearnRequest,
  SkillCategory,
  WebhookSandboxSimulationRequest,
  WebRtpTelemetryReport,
  WorkspaceExportRequest
} from "@genai-sandwich/contracts";
import { LocalDatabase, type AgentInput, type ModelInput } from "./database.js";
import { assertSafeHttpsTarget } from "./playwrightSearch.js";
import { assertSafeExternalUrl, OsRuntimeEngine } from "./runtime.js";
import { WebRtpSignalingHub } from "./webrtp.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const database = new LocalDatabase();
const runtime = new OsRuntimeEngine(database);
const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../web/dist");
const docsRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docs");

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

function isOriginAllowed(origin: string | undefined, requestHost: string | undefined): boolean {
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;
  if (requestHost) {
    try {
      return new URL(origin).host === requestHost;
    } catch {
      return false;
    }
  }
  return false;
}

const webrtpHub = new WebRtpSignalingHub(
  (channel, eventType, payload) => runtime.publishEvent(channel, eventType, payload),
  isOriginAllowed
);
runtime.setWebRtpStatsProvider(() => webrtpHub.getSummaryStats());

app.use(defineEventHandler((event) => {
  const started = performance.now();
  const reqPath = event.req.url ?? "/";
  event.node.res.on("finish", () => {
    if (reqPath.startsWith("/api/") || reqPath.startsWith("/v1/") || reqPath === "/health") {
      if (!reqPath.startsWith("/api/events/stream")) {
        runtime.recordHttpMetric(reqPath.split("?")[0], getMethod(event), event.node.res.statusCode, performance.now() - started);
      }
    }
  });

  setHeader(event, "x-content-type-options", "nosniff");
  setHeader(event, "referrer-policy", "no-referrer");
  setHeader(
    event,
    "content-security-policy",
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com; form-action 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'"
  );
  setHeader(event, "permissions-policy", "camera=(), microphone=(self), geolocation=()");
  setHeader(event, "access-control-allow-methods", "GET,POST,PATCH,DELETE,OPTIONS");
  setHeader(event, "access-control-allow-headers", "content-type,authorization,x-gsos-event,x-gsos-signature");

  const origin = getHeader(event, "origin");
  const requestHost = (getHeader(event, "x-forwarded-host") ?? getHeader(event, "host"))?.split(",")[0]?.trim();
  const allowed = origin ? isOriginAllowed(origin, requestHost) : false;
  if (origin && !allowed && getMethod(event) !== "OPTIONS") {
    throw createError({ statusCode: 403, statusMessage: "Origin not allowed" });
  }
  if (origin && allowed) {
    setHeader(event, "access-control-allow-origin", origin);
  }
  if (getMethod(event) === "OPTIONS") {
    setResponseStatus(event, 204);
    return "";
  }
}));

const router = createRouter();

// --- HEALTH, STATUS, CONTRACTS, SPECS ---

router.get("/health", defineEventHandler(() => ({
  status: "ok",
  database: "READY",
  schemaVersion: 6,
  geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  ollamaConfigured: Boolean((process.env.OLLAMA_HOST ?? process.env.OLLAMA_BASE_URL)?.trim()),
  time: new Date().toISOString()
})));

router.get("/api/status", defineEventHandler(() => database.status()));

router.get("/api/observability", defineEventHandler(() => runtime.getObservabilitySnapshot()));

router.get("/api/health/matrix", defineEventHandler(() => runtime.buildSystemHealthMatrix(false)));

router.post("/api/health/matrix/probe", defineEventHandler(async () => {
  const matrix = await runtime.buildSystemHealthMatrix(true);
  await runtime.publishEvent("health.watchdog", "health.matrix.probed", {
    overallStatus: matrix.overallStatus,
    connectedOrFunctional: matrix.summary.connectedOrFunctional,
    downloadable: matrix.summary.downloadable,
    degradedOrDisconnected: matrix.summary.degradedOrDisconnected
  });
  return matrix;
}));

router.post("/api/export/bundle", defineEventHandler(async (event) => {
  const body = await readBody<Partial<WorkspaceExportRequest>>(event);
  if (body !== undefined && !isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Export payload must be a JSON object" });
  }
  const format: "json" | "zip" = body?.format === "json" ? "json" : "zip";
  if (body?.workspaceSessions !== undefined && !Array.isArray(body.workspaceSessions)) {
    throw createError({ statusCode: 400, statusMessage: "workspaceSessions must be an array" });
  }
  const approxBytes = Buffer.byteLength(JSON.stringify(body?.workspaceSessions ?? []), "utf8");
  if (approxBytes > 5_000_000) {
    throw createError({ statusCode: 413, statusMessage: "Workspace session payload exceeds 5 MB limit" });
  }
  const bundle = await runtime.buildWorkspaceExportBundle({
    format,
    workspaceSessions: body?.workspaceSessions ?? [],
    includeAgentTasks: body?.includeAgentTasks !== false,
    includeWorkflowRuns: body?.includeWorkflowRuns !== false,
    includeMoeRuns: body?.includeMoeRuns !== false,
    includeWebSearches: body?.includeWebSearches !== false
  });
  await runtime.publishEvent("workspace.export", "workspace.bundle.exported", {
    format,
    filename: bundle.filename
  });
  setHeader(event, "content-disposition", `attachment; filename="${bundle.filename}"`);
  return send(event, bundle.data, bundle.contentType);
}));

router.get("/api/contracts", defineEventHandler(() => ({
  name: "GENAI SANDWICH OS",
  version: "0.5.0",
  protocols: ["REST/JSON", "OpenAPI 3.1", "AsyncAPI 3.0", "OpenAI /v1/chat/completions", "MCP 2025", "SSE", "WebSocket + WebRTC/WebRTP", "HMAC-SHA256 Webhooks"],
  modules: [
    "Mission Control",
    "System Health & Connectivity Watchdog",
    "Workspace JSON/ZIP Bundle Exporter",
    "Open-Weight Model Catalog & Auto-Selector",
    "Omni Multi-Modular Agent Manager",
    "Prompt & Blueprint Forge + RL-Thinking",
    "SuperMoE & Self-Reflection",
    "Autonomous 7-Phase Workflow Orchestrator",
    "Autonomous Sub-Agent Orchestration Loop",
    "Interactive Webhook Sandbox & Playwright Search",
    "Knowledge Center (SQLite FTS5 + Vector Indexing Visualizer)",
    "Memory Governance (Working/Episodic/Semantic/Procedural)",
    "All-Databases Inspector",
    "AllMCP Hub & Scoped Executor",
    "BiFrost Multi-AgentGateway & Webhook Event Bus",
    "Adaptive WebRTP Transport Mesh",
    "Aegis Defensive SOC & Static Scanner",
    "AllRegistry & Live Observability"
  ],
  endpoints: {
    openapi: "/api/openapi.json",
    asyncapi: "/api/asyncapi.json",
    healthMatrix: "/api/health/matrix",
    healthProbe: "/api/health/matrix/probe",
    workspaceExport: "/api/export/bundle",
    sse: "/api/events/stream",
    vectorIndex: "/api/knowledge/vector-index",
    webrtpWs: "/api/webrtp/ws",
    webrtpRooms: "/api/webrtp/rooms",
    bifrost: "/api/gateway/bifrost/dispatch",
    openaiCompat: "/v1/chat/completions",
    superMoe: "/api/moe/run",
    autonomousLoop: "/api/orchestrator/autonomous-loop",
    playwrightSearch: "/api/web-search/playwright",
    webhookSandbox: "/api/webhooks/sandbox/simulate",
    defenseScan: "/api/defense/scan",
    inboundWebhook: "/api/webhooks/inbound/:channel"
  }
})));

router.get("/api/openapi.json", defineEventHandler(async () => {
  const yamlText = await readFile(resolve(docsRoot, "api/OPENAPI.yaml"), "utf8");
  return { format: "openapi-3.1.0-yaml", source: "docs/api/OPENAPI.yaml", spec: yamlText };
}));

router.get("/api/asyncapi.json", defineEventHandler(async () => {
  const yamlText = await readFile(resolve(docsRoot, "api/ASYNCAPI.yaml"), "utf8");
  return { format: "asyncapi-3.0.0-yaml", source: "docs/api/ASYNCAPI.yaml", spec: yamlText };
}));

// --- LIVE SSE STREAM ---

router.get("/api/events/stream", defineEventHandler((event) => {
  const res = event.node.res;
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive"
  });
  res.write(`event: connected\ndata: ${JSON.stringify({ status: "READY", time: new Date().toISOString() })}\n\n`);

  const unsubscribe = runtime.subscribeSse((envelope) => {
    res.write(`event: ${envelope.eventType}\ndata: ${JSON.stringify(envelope)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    res.write(`: heartbeat ${Date.now()}\n\n`);
  }, 15000);

  event.node.req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });

  return new Promise<void>(() => {
    // Keep SSE stream open until client disconnects
  });
}));

// --- MODELS, CATALOG, DOWNLOAD, LAUNCH & AUTO-SELECTOR ---

router.get("/api/models", defineEventHandler(() => database.listModels()));

router.get("/api/models/catalog", defineEventHandler(() => runtime.getCatalog()));

router.get("/api/models/downloads", defineEventHandler(() => database.listDownloadJobs()));

router.post("/api/models/catalog/:slug/download", defineEventHandler(async (event) => {
  const slug = getRouterParam(event, "slug");
  if (!slug) throw createError({ statusCode: 400, statusMessage: "Model slug is required" });
  try {
    setResponseStatus(event, 201);
    return await runtime.downloadCatalogModel(slug);
  } catch (err) {
    throw createError({ statusCode: 404, statusMessage: err instanceof Error ? err.message : "Catalog model not found" });
  }
}));

router.post("/api/models/auto-select", defineEventHandler(async (event) => {
  const body = await readBody<Partial<ModelSelectionRequest>>(event);
  if (!isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Request body must be a JSON object" });
  }
  const req: ModelSelectionRequest = {
    taskType: body.taskType ?? "general-chat",
    availableRamGb: typeof body.availableRamGb === "number" && body.availableRamGb >= 0 ? body.availableRamGb : 16,
    availableVramGb: typeof body.availableVramGb === "number" && body.availableVramGb >= 0 ? body.availableVramGb : 8,
    preferOffline: Boolean(body.preferOffline),
    priority: body.priority ?? "balanced",
    requiredModalities: Array.isArray(body.requiredModalities) ? body.requiredModalities : undefined
  };
  return {
    request: req,
    recommendations: runtime.autoSelectModel(req)
  };
}));

router.post("/api/models/:id/launch", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Model id is required" });
  try {
    return await runtime.launchModel(id);
  } catch {
    throw createError({ statusCode: 404, statusMessage: "Model not found" });
  }
}));

router.post("/api/models/:id/stop", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Model id is required" });
  try {
    return await runtime.stopModel(id);
  } catch {
    throw createError({ statusCode: 404, statusMessage: "Model not found" });
  }
}));

router.post("/api/models", defineEventHandler(async (event) => {
  const body = await readBody<ModelInput>(event);
  if (!isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Request body must be a JSON object" });
  }
  for (const field of ["name", "version", "provider", "license", "parameters", "quantization", "hash", "downloadSource", "slug"] as const) {
    if (body[field] !== undefined && typeof body[field] !== "string") {
      throw createError({ statusCode: 400, statusMessage: `${field} must be a string` });
    }
  }
  if (!body.name?.trim() || !body.provider?.trim() || !body.license?.trim()) {
    throw createError({ statusCode: 400, statusMessage: "name, provider, and license are required" });
  }
  if (body.status !== undefined && !["UNKNOWN", "AVAILABLE"].includes(body.status)) {
    throw createError({ statusCode: 400, statusMessage: "Initial model status must be UNKNOWN or AVAILABLE" });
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
  if (body.downloadSource?.trim()) {
    try {
      assertSafeExternalUrl(body.downloadSource.trim());
    } catch (err) {
      throw createError({ statusCode: 400, statusMessage: err instanceof Error ? err.message : "Invalid downloadSource URL" });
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

// --- OMNI MULTI-MODULAR AGENTS ---

router.get("/api/agents", defineEventHandler(() => database.listAgents()));

router.get("/api/agents/tasks", defineEventHandler((event) => {
  const limitText = event.req.url?.match(/limit=(\d+)/)?.[1];
  return database.listAgentTasks(limitText ? Number(limitText) : 50);
}));

router.post("/api/agents", defineEventHandler(async (event) => {
  const body = await readBody<AgentInput>(event);
  if (!isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Request body must be a JSON object" });
  }
  if (typeof body.name !== "string" || !body.name.trim() || typeof body.role !== "string" || !body.role.trim()) {
    throw createError({ statusCode: 400, statusMessage: "name and role are required strings" });
  }
  setResponseStatus(event, 201);
  return database.createAgent(body);
}));

router.patch("/api/agents/:id", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  const body = await readBody<Partial<AgentInput>>(event);
  if (!id || !isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Agent id and JSON object body required" });
  }
  const updated = database.updateAgent(id, body);
  if (!updated) throw createError({ statusCode: 404, statusMessage: "Agent not found" });
  return updated;
}));

router.delete("/api/agents/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Agent id is required" });
  if (!database.deleteAgent(id)) throw createError({ statusCode: 404, statusMessage: "Agent not found" });
  setResponseStatus(event, 204);
  return "";
}));

router.post("/api/agents/:id/execute", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  const body = await readBody<{ prompt: string }>(event);
  if (!id || !isPlainObject(body) || typeof body.prompt !== "string" || !body.prompt.trim()) {
    throw createError({ statusCode: 400, statusMessage: "Agent id and non-empty prompt are required" });
  }
  try {
    return await runtime.executeAgentTask(id, body.prompt);
  } catch (err) {
    throw createError({ statusCode: 404, statusMessage: err instanceof Error ? err.message : "Agent execution failed" });
  }
}));

// --- KNOWLEDGE ENGINE ---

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
  const doc = database.createKnowledgeDocument(body);
  await runtime.publishEvent("knowledge.ingested", "knowledge.ingested", { title: body.title });
  return doc;
}));

router.get("/api/knowledge/search", defineEventHandler((event) => {
  const url = new URL(event.req.url ?? "/", "http://localhost");
  const query = url.searchParams.get("q");
  const mode = url.searchParams.get("mode") === "hybrid" ? "hybrid" : "fts5";
  if (!query) return [];
  if (query.length > 1000) {
    throw createError({ statusCode: 400, statusMessage: "Search query must be 1000 characters or fewer" });
  }
  const started = performance.now();
  const results = database.searchKnowledge(query, mode);
  database.recordVectorSearchMetric(query, mode, results, performance.now() - started);
  return results;
}));

router.get("/api/knowledge/vector-index", defineEventHandler((event) => {
  const url = new URL(event.req.url ?? "/", "http://localhost");
  const query = url.searchParams.get("q") ?? undefined;
  if (query && query.length > 1000) {
    throw createError({ statusCode: 400, statusMessage: "Vector index query must be 1000 characters or fewer" });
  }
  return database.getVectorIndexSnapshot(query);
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

// --- WORKFLOWS & AUTONOMOUS ORCHESTRATOR ---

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
  const body = await readBody<{ workflowId: string; budget?: number; objective?: string; autoExecute?: boolean }>(event);
  if (!isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Request body must be a JSON object" });
  }
  if (!body.workflowId || typeof body.workflowId !== "string") {
    throw createError({ statusCode: 400, statusMessage: "workflowId must be a string" });
  }
  if (body.budget !== undefined && (typeof body.budget !== "number" || !Number.isFinite(body.budget) || body.budget < 0)) {
    throw createError({ statusCode: 400, statusMessage: "budget must be a non-negative number" });
  }
  setResponseStatus(event, 201);
  try {
    const run = database.createRun(body.workflowId, body.budget, body.objective) as { id: string };
    if (body.autoExecute) {
      return await runtime.executeWorkflowRun(run.id, body.objective);
    }
    return run;
  } catch (error) {
    if (error instanceof Error && error.message === "Workflow not found") {
      throw createError({ statusCode: 404, statusMessage: "Workflow not found" });
    }
    throw error;
  }
}));

router.post("/api/runs/:id/execute", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Run id is required" });
  const body = (await readBody<{ objective?: string }>(event).catch(() => ({}))) ?? {};
  try {
    return await runtime.executeWorkflowRun(id, isPlainObject(body) && typeof body.objective === "string" ? body.objective : undefined);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Run execution failed";
    throw createError({ statusCode: message === "Run not found" ? 404 : 409, statusMessage: message });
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

router.get("/api/orchestrator/loops", defineEventHandler(() => database.listAutonomousLoops(20)));

router.get("/api/orchestrator/loops/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Loop id is required" });
  const loop = database.getAutonomousLoop(id);
  if (!loop) throw createError({ statusCode: 404, statusMessage: "Autonomous loop not found" });
  return loop;
}));

router.post("/api/orchestrator/autonomous-loop", defineEventHandler(async (event) => {
  const body = await readBody<Partial<AutonomousLoopRequest>>(event);
  if (!isPlainObject(body) || typeof body.objective !== "string" || !body.objective.trim()) {
    throw createError({ statusCode: 400, statusMessage: "objective must be a non-empty string" });
  }
  if (body.objective.length > 4000) {
    throw createError({ statusCode: 400, statusMessage: "objective exceeds 4000 character limit" });
  }
  const validStrategies = new Set(["auto-capability", "local-first", "lowest-latency", "failover-chain"]);
  const strategy = body.strategy && validStrategies.has(body.strategy) ? body.strategy : "auto-capability";
  setResponseStatus(event, 201);
  return runtime.runAutonomousOrchestrationLoop({
    objective: body.objective.trim(),
    maxIterations: typeof body.maxIterations === "number" && Number.isFinite(body.maxIterations) ? body.maxIterations : 4,
    enableWebSearch: body.enableWebSearch !== false,
    strategy
  });
}));

// --- MEMORY GOVERNANCE ---

router.get("/api/memory", defineEventHandler((event) => {
  const domain = new URL(event.req.url ?? "/", "http://localhost").searchParams.get("domain") as MemoryDomain | null;
  return database.listMemory(domain ?? undefined);
}));

router.post("/api/memory", defineEventHandler(async (event) => {
  const body = await readBody<{ domain?: MemoryDomain; agentId?: string | null; key: string; content: string; importance?: number; tags?: string[] }>(event);
  if (!isPlainObject(body) || typeof body.key !== "string" || !body.key.trim() || typeof body.content !== "string" || !body.content.trim()) {
    throw createError({ statusCode: 400, statusMessage: "key and content are required strings" });
  }
  const validDomains: MemoryDomain[] = ["working", "episodic", "semantic", "procedural"];
  const domain = body.domain && validDomains.includes(body.domain) ? body.domain : "semantic";
  setResponseStatus(event, 201);
  return database.createMemory({
    domain,
    agentId: body.agentId ?? null,
    key: body.key.trim(),
    content: body.content.trim(),
    importance: typeof body.importance === "number" ? Math.max(0, Math.min(1, body.importance)) : 0.7,
    tags: Array.isArray(body.tags) ? body.tags.filter((t): t is string => typeof t === "string") : []
  });
}));

router.delete("/api/memory/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Memory id is required" });
  if (!database.deleteMemory(id)) throw createError({ statusCode: 404, statusMessage: "Memory entry not found" });
  setResponseStatus(event, 204);
  return "";
}));

// --- ALL-DATABASES INSPECTOR ---

router.get("/api/databases", defineEventHandler(() => ({
  connectors: database.listDatabaseConnectors(),
  tables: database.listSqliteTables()
})));

router.post("/api/databases/probe", defineEventHandler(async () => {
  const connectors = database.probeDatabaseConnectors();
  await runtime.publishEvent("databases.probe", "databases.probed", { count: connectors.length });
  return {
    connectors,
    tables: database.listSqliteTables()
  };
}));

router.get("/api/databases/tables/:table/preview", defineEventHandler((event) => {
  const table = getRouterParam(event, "table");
  if (!table) throw createError({ statusCode: 400, statusMessage: "Table name is required" });
  try {
    return database.previewSqliteTable(table, 25);
  } catch (err) {
    throw createError({ statusCode: 404, statusMessage: err instanceof Error ? err.message : "Table not found" });
  }
}));

// --- ALLMCP HUB ---

router.get("/api/mcp/servers", defineEventHandler(() => database.listMcpServers()));

router.post("/api/mcp/servers", defineEventHandler(async (event) => {
  const body = await readBody<{
    name: string;
    category?: McpServerRecord["category"];
    transport?: McpTransport;
    endpoint: string;
    scopes?: McpScope[];
    toolName?: string;
    toolDescription?: string;
  }>(event);
  if (!isPlainObject(body) || typeof body.name !== "string" || !body.name.trim() || typeof body.endpoint !== "string" || !body.endpoint.trim()) {
    throw createError({ statusCode: 400, statusMessage: "name and endpoint are required" });
  }
  const transport: McpTransport = body.transport ?? "streamable-http";
  if (transport === "streamable-http" || transport === "sse") {
    try {
      assertSafeExternalUrl(body.endpoint);
    } catch (err) {
      throw createError({ statusCode: 400, statusMessage: err instanceof Error ? err.message : "Invalid endpoint URL" });
    }
  }
  setResponseStatus(event, 201);
  return database.createMcpServer({
    name: body.name.trim(),
    category: body.category ?? "custom",
    transport,
    endpoint: body.endpoint.trim(),
    scopes: Array.isArray(body.scopes) && body.scopes.length ? body.scopes : ["read"],
    tools: body.toolName
      ? [{ name: body.toolName, description: body.toolDescription || "Custom MCP tool", inputSchema: { type: "object" } }]
      : undefined
  });
}));

router.delete("/api/mcp/servers/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "MCP server id is required" });
  if (!database.deleteMcpServer(id)) throw createError({ statusCode: 404, statusMessage: "MCP server not found" });
  setResponseStatus(event, 204);
  return "";
}));

router.post("/api/mcp/tools/execute", defineEventHandler(async (event) => {
  const body = await readBody<{ serverId: string; toolName: string; args?: Record<string, unknown> }>(event);
  if (!isPlainObject(body) || typeof body.serverId !== "string" || typeof body.toolName !== "string") {
    throw createError({ statusCode: 400, statusMessage: "serverId and toolName are required" });
  }
  return runtime.executeMcpTool(body.serverId, body.toolName, isPlainObject(body.args) ? body.args : {});
}));

// --- BIFROST / MULTI-AGENT GATEWAY & OPENAI COMPAT ---

router.get("/api/gateway/routes", defineEventHandler(() => database.listGatewayRoutes()));

router.post("/api/gateway/routes", defineEventHandler(async (event) => {
  const body = await readBody<{
    name: string;
    pathPrefix: string;
    strategy: GatewayRouteRecord["strategy"];
    primaryTarget: string;
    fallbackTarget?: string | null;
    rateLimitRpm?: number;
  }>(event);
  if (!isPlainObject(body) || typeof body.name !== "string" || !body.name.trim() || typeof body.primaryTarget !== "string") {
    throw createError({ statusCode: 400, statusMessage: "name and primaryTarget are required" });
  }
  setResponseStatus(event, 201);
  return database.createGatewayRoute({
    name: body.name.trim(),
    pathPrefix: body.pathPrefix?.trim() || "/api/gateway/custom",
    strategy: body.strategy ?? "auto-capability",
    primaryTarget: body.primaryTarget.trim(),
    fallbackTarget: body.fallbackTarget ?? null,
    rateLimitRpm: typeof body.rateLimitRpm === "number" ? body.rateLimitRpm : 60
  });
}));

router.delete("/api/gateway/routes/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Route id is required" });
  if (!database.deleteGatewayRoute(id)) throw createError({ statusCode: 404, statusMessage: "Route not found" });
  setResponseStatus(event, 204);
  return "";
}));

router.post("/api/gateway/bifrost/dispatch", defineEventHandler(async (event) => {
  const body = await readBody<BifrostDispatchRequest>(event);
  if (!isPlainObject(body) || typeof body.prompt !== "string" || !body.prompt.trim()) {
    throw createError({ statusCode: 400, statusMessage: "prompt is required" });
  }
  return runtime.dispatchBifrost(body);
}));

router.post("/v1/chat/completions", defineEventHandler(async (event) => {
  const body = await readBody<{
    model?: string;
    messages?: Array<{ role: string; content: string }>;
    strategy?: GatewayRouteRecord["strategy"];
  }>(event);
  if (!isPlainObject(body) || !Array.isArray(body.messages) || body.messages.length === 0) {
    throw createError({ statusCode: 400, statusMessage: "messages array is required" });
  }
  const systemMsg = body.messages.find((m) => m.role === "system")?.content;
  const userMsgs = body.messages.filter((m) => m.role !== "system").map((m) => `${m.role}: ${m.content}`).join("\n");
  const res = await runtime.dispatchBifrost({
    prompt: userMsgs,
    systemPrompt: systemMsg,
    modelSlug: body.model,
    strategy: body.strategy ?? "auto-capability",
    includeKnowledge: true
  });
  return {
    id: `chatcmpl-${res.traceId}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: res.model,
    provider: res.provider,
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: res.output },
        finish_reason: "stop"
      }
    ],
    gsos_trace: {
      traceId: res.traceId,
      strategyUsed: res.strategyUsed,
      latencyMs: res.latencyMs,
      knowledgeHits: res.knowledgeHits.length
    }
  };
}));

// --- WEBHOOK EVENT-DRIVEN ENGINE ---

router.get("/api/webhooks", defineEventHandler(() => ({
  subscriptions: database.listWebhooks(),
  deliveries: database.listWebhookDeliveries(50)
})));

router.post("/api/webhooks", defineEventHandler(async (event) => {
  const body = await readBody<{ name: string; targetUrl: string; events?: string[] }>(event);
  if (!isPlainObject(body) || typeof body.name !== "string" || !body.name.trim() || typeof body.targetUrl !== "string") {
    throw createError({ statusCode: 400, statusMessage: "name and targetUrl are required" });
  }
  try {
    assertSafeExternalUrl(body.targetUrl);
  } catch (err) {
    throw createError({ statusCode: 400, statusMessage: err instanceof Error ? err.message : "Invalid webhook URL" });
  }
  setResponseStatus(event, 201);
  return database.createWebhook({
    name: body.name.trim(),
    targetUrl: body.targetUrl.trim(),
    events: Array.isArray(body.events) ? body.events.filter((e): e is string => typeof e === "string") : ["*"]
  });
}));

router.patch("/api/webhooks/:id", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  const body = await readBody<{ enabled: boolean }>(event);
  if (!id || !isPlainObject(body) || typeof body.enabled !== "boolean") {
    throw createError({ statusCode: 400, statusMessage: "id and boolean enabled required" });
  }
  const updated = database.toggleWebhook(id, body.enabled);
  if (!updated) throw createError({ statusCode: 404, statusMessage: "Webhook not found" });
  return updated;
}));

router.delete("/api/webhooks/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Webhook id is required" });
  if (!database.deleteWebhook(id)) throw createError({ statusCode: 404, statusMessage: "Webhook not found" });
  setResponseStatus(event, 204);
  return "";
}));

router.post("/api/webhooks/:id/test", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  const wh = database.listWebhooks().find((w) => w.id === id);
  if (!wh) throw createError({ statusCode: 404, statusMessage: "Webhook not found" });
  const delivered = await runtime.publishEvent("webhook.test", "webhook.ping", {
    webhookId: wh.id,
    name: wh.name,
    message: "GENAI SANDWICH OS event-driven test ping"
  });
  return { ok: true, webhooksEvaluated: delivered };
}));

router.post("/api/webhooks/inbound/:channel", defineEventHandler(async (event) => {
  const channel = getRouterParam(event, "channel") ?? "default";
  const body = (await readBody<Record<string, unknown>>(event).catch(() => ({}))) ?? {};
  const started = performance.now();
  const payloadSummary = isPlainObject(body) ? JSON.stringify(body).slice(0, 240) : "empty";

  database.recordWebhookDelivery({
    webhookId: `inbound-${channel}`,
    webhookName: `Inbound:${channel}`,
    eventType: `inbound.${channel}`,
    direction: "inbound",
    statusCode: 202,
    success: true,
    payloadSummary,
    durationMs: Math.round(performance.now() - started)
  });

  database.audit("webhook.inbound.received", "external-webhook", "webhook", channel, { payloadSummary });
  await runtime.publishEvent("webhook.inbound", `inbound.${channel}`, {
    channel,
    payloadSummary
  });

  let agentTask = null;
  if (isPlainObject(body) && typeof body.agentId === "string" && typeof body.prompt === "string" && body.prompt.trim()) {
    try {
      agentTask = await runtime.executeAgentTask(body.agentId, body.prompt);
    } catch {
      agentTask = null;
    }
  }

  setResponseStatus(event, 202);
  return { accepted: true, channel, triggeredAgentTaskId: agentTask?.id ?? null };
}));

// --- PLAYWRIGHT ADVANCED WEB SEARCH & WEBHOOK SANDBOX ---

router.get("/api/web-search/history", defineEventHandler(() => database.listWebSearches(30)));

router.post("/api/web-search/playwright", defineEventHandler(async (event) => {
  const body = await readBody<Partial<PlaywrightSearchRequest>>(event);
  if (!isPlainObject(body)) {
    throw createError({ statusCode: 400, statusMessage: "Request body must be a JSON object" });
  }
  const query = typeof body.query === "string" ? body.query.trim() : "";
  const targetUrl = typeof body.targetUrl === "string" ? body.targetUrl.trim() : "";
  if (!query && !targetUrl) {
    throw createError({ statusCode: 400, statusMessage: "query or targetUrl is required" });
  }
  if (query.length > 500) {
    throw createError({ statusCode: 400, statusMessage: "query must be 500 characters or fewer" });
  }
  if (targetUrl) {
    try {
      await assertSafeHttpsTarget(targetUrl);
    } catch (err) {
      throw createError({ statusCode: 400, statusMessage: err instanceof Error ? err.message : "Invalid targetUrl" });
    }
  }
  const includeDomains = Array.isArray(body.includeDomains)
    ? body.includeDomains.filter((d): d is string => typeof d === "string" && Boolean(d.trim())).slice(0, 8)
    : undefined;
  return runtime.runPlaywrightSearch({
    query: query || targetUrl,
    targetUrl: targetUrl || undefined,
    maxResults: typeof body.maxResults === "number" && Number.isFinite(body.maxResults) ? Math.max(1, Math.min(8, Math.round(body.maxResults))) : 4,
    deepExtract: Boolean(body.deepExtract),
    includeDomains
  });
}));

router.get("/api/webhooks/rules", defineEventHandler(() => database.listWebhookTriggerRules()));

router.post("/api/webhooks/rules", defineEventHandler(async (event) => {
  const body = await readBody<{
    name?: string;
    channel?: string;
    eventFilter?: string;
    targetType?: "agent" | "autonomous-loop";
    targetAgentId?: string | null;
    promptTemplate?: string;
    enablePlaywrightSearch?: boolean;
    searchQueryTemplate?: string | null;
  }>(event);
  if (
    !isPlainObject(body) ||
    typeof body.name !== "string" ||
    !body.name.trim() ||
    typeof body.channel !== "string" ||
    !body.channel.trim() ||
    typeof body.promptTemplate !== "string" ||
    !body.promptTemplate.trim()
  ) {
    throw createError({ statusCode: 400, statusMessage: "name, channel, and promptTemplate are required" });
  }
  const targetType = body.targetType === "autonomous-loop" ? "autonomous-loop" : "agent";
  const agent = body.targetAgentId ? database.getAgent(body.targetAgentId) : undefined;
  setResponseStatus(event, 201);
  return database.createWebhookTriggerRule({
    name: body.name.trim(),
    channel: body.channel.trim(),
    eventFilter: typeof body.eventFilter === "string" && body.eventFilter.trim() ? body.eventFilter.trim() : "*",
    targetType,
    targetAgentId: agent?.id ?? null,
    targetAgentName: agent?.name ?? null,
    promptTemplate: body.promptTemplate.trim(),
    enablePlaywrightSearch: Boolean(body.enablePlaywrightSearch),
    searchQueryTemplate: typeof body.searchQueryTemplate === "string" && body.searchQueryTemplate.trim() ? body.searchQueryTemplate.trim() : null
  });
}));

router.patch("/api/webhooks/rules/:id", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  const body = await readBody<{ enabled: boolean }>(event);
  if (!id || !isPlainObject(body) || typeof body.enabled !== "boolean") {
    throw createError({ statusCode: 400, statusMessage: "Valid rule id and boolean enabled are required" });
  }
  const updated = database.toggleWebhookTriggerRule(id, body.enabled);
  if (!updated) throw createError({ statusCode: 404, statusMessage: "Webhook trigger rule not found" });
  return updated;
}));

router.delete("/api/webhooks/rules/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Rule id is required" });
  if (!database.deleteWebhookTriggerRule(id)) {
    throw createError({ statusCode: 404, statusMessage: "Webhook trigger rule not found" });
  }
  setResponseStatus(event, 204);
  return "";
}));

router.post("/api/webhooks/sandbox/simulate", defineEventHandler(async (event) => {
  const body = await readBody<Partial<WebhookSandboxSimulationRequest>>(event);
  if (
    !isPlainObject(body) ||
    typeof body.channel !== "string" ||
    !body.channel.trim() ||
    typeof body.eventType !== "string" ||
    !body.eventType.trim() ||
    !isPlainObject(body.payload)
  ) {
    throw createError({ statusCode: 400, statusMessage: "channel, eventType, and JSON object payload are required" });
  }
  setResponseStatus(event, 201);
  return runtime.simulateWebhookSandbox({
    channel: body.channel.trim(),
    eventType: body.eventType.trim(),
    payload: body.payload,
    ruleId: typeof body.ruleId === "string" && body.ruleId.trim() ? body.ruleId.trim() : undefined,
    overridePlaywrightQuery:
      typeof body.overridePlaywrightQuery === "string" && body.overridePlaywrightQuery.trim()
        ? body.overridePlaywrightQuery.trim()
        : undefined,
    deepExtract: Boolean(body.deepExtract),
    signPayload: body.signPayload !== false
  });
}));

// --- SUPERMOE DEVELOPER TEAMING & SELF-REFLECTION ---

const VALID_MOE_ROLES = new Set<MoeExpertRole>([
  "architect",
  "code-auditor",
  "threat-analyst",
  "ir-coach",
  "attack-navigator",
  "self-reflection-critic"
]);

router.get("/api/moe/runs", defineEventHandler(() => database.listMoeRuns(20)));

router.post("/api/moe/run", defineEventHandler(async (event) => {
  const body = await readBody<Partial<MoeTeamRunRequest>>(event);
  if (!isPlainObject(body) || typeof body.objective !== "string" || !body.objective.trim()) {
    throw createError({ statusCode: 400, statusMessage: "objective must be a non-empty string" });
  }
  const experts = Array.isArray(body.experts)
    ? body.experts.filter((role): role is MoeExpertRole => typeof role === "string" && VALID_MOE_ROLES.has(role as MoeExpertRole))
    : (["architect", "code-auditor", "threat-analyst"] as MoeExpertRole[]);
  setResponseStatus(event, 201);
  return runtime.runSuperMoeTeam({
    objective: body.objective.trim(),
    experts,
    reflectionRounds: typeof body.reflectionRounds === "number" ? body.reflectionRounds : 1,
    includeKnowledge: body.includeKnowledge !== false,
    strategy: body.strategy
  });
}));

// --- AEGIS DEFENSIVE SOC (CASES, STATIC SCANNER, PLAYBOOKS) ---

const VALID_CASE_STATUSES = new Set<DefenseCaseStatus>(["NEW", "TRIAGE", "CONTAINMENT", "ERADICATION", "RECOVERY", "CLOSED"]);
const VALID_SEVERITIES = new Set<DefenseSeverity>(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);

router.get("/api/defense/cases", defineEventHandler(() => database.listDefenseCases()));

router.post("/api/defense/cases", defineEventHandler(async (event) => {
  const body = await readBody<{ title: string; severity?: DefenseSeverity; summary: string; techniqueIds?: string[] }>(event);
  if (!isPlainObject(body) || typeof body.title !== "string" || !body.title.trim() || typeof body.summary !== "string" || !body.summary.trim()) {
    throw createError({ statusCode: 400, statusMessage: "title and summary are required strings" });
  }
  const severity: DefenseSeverity = body.severity && VALID_SEVERITIES.has(body.severity) ? body.severity : "MEDIUM";
  const techniqueIds = Array.isArray(body.techniqueIds)
    ? body.techniqueIds.filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
    : [];
  setResponseStatus(event, 201);
  return database.createDefenseCase({
    title: body.title.trim(),
    severity,
    summary: body.summary.trim(),
    techniqueIds
  });
}));

router.patch("/api/defense/cases/:id", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  const body = await readBody<{ status: DefenseCaseStatus }>(event);
  if (!id || !isPlainObject(body) || !VALID_CASE_STATUSES.has(body.status)) {
    throw createError({ statusCode: 400, statusMessage: "Valid case id and status are required" });
  }
  const updated = database.updateDefenseCaseStatus(id, body.status);
  if (!updated) throw createError({ statusCode: 404, statusMessage: "Defense case not found" });
  return updated;
}));

router.delete("/api/defense/cases/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Case id is required" });
  if (!database.deleteDefenseCase(id)) throw createError({ statusCode: 404, statusMessage: "Defense case not found" });
  setResponseStatus(event, 204);
  return "";
}));

router.get("/api/defense/scans", defineEventHandler(() => database.listArtifactScans(30)));

router.post("/api/defense/scan", defineEventHandler(async (event) => {
  const body = await readBody<{ filename?: string; content: string }>(event);
  if (!isPlainObject(body) || typeof body.content !== "string" || !body.content.length) {
    throw createError({ statusCode: 400, statusMessage: "content must be a non-empty string" });
  }
  if (Buffer.byteLength(body.content, "utf8") > 2_000_000) {
    throw createError({ statusCode: 413, statusMessage: "Artifact content exceeds 2 MB limit" });
  }
  setResponseStatus(event, 201);
  return runtime.scanDefensiveArtifact({
    filename: typeof body.filename === "string" && body.filename.trim() ? body.filename.trim() : "artifact.txt",
    content: body.content
  });
}));

router.get("/api/defense/playbooks", defineEventHandler(() => database.listDefensePlaybooks()));

router.post("/api/defense/playbooks", defineEventHandler(async (event) => {
  const body = await readBody<{ techniqueId: string; techniqueName: string; platform?: string; steps: Array<{ title: string; done?: boolean }> }>(event);
  if (
    !isPlainObject(body) ||
    typeof body.techniqueId !== "string" ||
    !body.techniqueId.trim() ||
    typeof body.techniqueName !== "string" ||
    !body.techniqueName.trim() ||
    !Array.isArray(body.steps) ||
    body.steps.length === 0
  ) {
    throw createError({ statusCode: 400, statusMessage: "techniqueId, techniqueName, and non-empty steps array are required" });
  }
  const normalizedSteps = body.steps
    .filter((s) => isPlainObject(s) && typeof s.title === "string" && s.title.trim())
    .map((s) => ({ title: s.title.trim(), done: Boolean(s.done) }));
  if (normalizedSteps.length === 0) {
    throw createError({ statusCode: 400, statusMessage: "At least one valid step title is required" });
  }
  setResponseStatus(event, 201);
  return database.createDefensePlaybook({
    techniqueId: body.techniqueId.trim(),
    techniqueName: body.techniqueName.trim(),
    platform: typeof body.platform === "string" && body.platform.trim() ? body.platform.trim() : "Cross-Platform",
    steps: normalizedSteps
  });
}));

router.patch("/api/defense/playbooks/:id", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  const body = await readBody<{ stepIndex: number }>(event);
  if (!id || !isPlainObject(body) || typeof body.stepIndex !== "number" || !Number.isInteger(body.stepIndex) || body.stepIndex < 0) {
    throw createError({ statusCode: 400, statusMessage: "Valid playbook id and non-negative integer stepIndex required" });
  }
  const updated = database.toggleDefensePlaybookStep(id, body.stepIndex);
  if (!updated) throw createError({ statusCode: 404, statusMessage: "Playbook or step not found" });
  return updated;
}));

// --- PROMPT/SKILL/BLUEPRINT FORGE & RL-THINKING SUPERINTELLIGENCE ---

const VALID_SUPERPOWERS = new Set<GenAiSuperpower>([
  "rl-thinking",
  "self-reflection-laser",
  "playwright-web-research",
  "fts5-hybrid-grounding",
  "mcp-tool-mesh",
  "supermoe-consensus",
  "aegis-guardrails",
  "memory-distillation"
]);

const VALID_SKILL_CATEGORIES = new Set<SkillCategory>([
  "prompt-engineering",
  "autonomous-loop",
  "security-audit",
  "web-research",
  "code-synthesis",
  "rl-distilled"
]);

const VALID_AUTONOMY = new Set<AgentAutonomyLevel>(["supervised", "semi-autonomous", "autonomous"]);

router.get("/api/forge/skills", defineEventHandler(() => database.listAgentSkills()));

router.post("/api/forge/skills", defineEventHandler(async (event) => {
  const body = await readBody<Partial<AgentSkillCreateInput>>(event);
  if (
    !isPlainObject(body) ||
    typeof body.name !== "string" ||
    !body.name.trim() ||
    typeof body.description !== "string" ||
    !body.description.trim() ||
    typeof body.instructions !== "string" ||
    !body.instructions.trim()
  ) {
    throw createError({ statusCode: 400, statusMessage: "name, description, and instructions are required strings" });
  }
  const superpowers = Array.isArray(body.superpowers)
    ? body.superpowers.filter((s): s is GenAiSuperpower => typeof s === "string" && VALID_SUPERPOWERS.has(s as GenAiSuperpower))
    : undefined;
  const triggerPatterns = Array.isArray(body.triggerPatterns)
    ? body.triggerPatterns.filter((t): t is string => typeof t === "string" && Boolean(t.trim())).map((t) => t.trim())
    : [];
  const category =
    typeof body.category === "string" && VALID_SKILL_CATEGORIES.has(body.category as SkillCategory)
      ? (body.category as SkillCategory)
      : "prompt-engineering";
  setResponseStatus(event, 201);
  return database.createAgentSkill({
    name: body.name.trim(),
    category,
    description: body.description.trim(),
    instructions: body.instructions.trim(),
    triggerPatterns,
    superpowers,
    source: "user"
  });
}));

router.delete("/api/forge/skills/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Skill id is required" });
  if (!database.deleteAgentSkill(id)) {
    throw createError({ statusCode: 404, statusMessage: "Skill not found" });
  }
  setResponseStatus(event, 204);
  return "";
}));

router.get("/api/forge/blueprints", defineEventHandler(() => database.listSubAgentBlueprints(30)));

router.post("/api/forge/generate", defineEventHandler(async (event) => {
  const body = await readBody<Partial<ForgeGenerateRequest>>(event);
  if (!isPlainObject(body) || typeof body.goal !== "string" || !body.goal.trim()) {
    throw createError({ statusCode: 400, statusMessage: "goal must be a non-empty string" });
  }
  const superpowers = Array.isArray(body.superpowers)
    ? body.superpowers.filter((s): s is GenAiSuperpower => typeof s === "string" && VALID_SUPERPOWERS.has(s as GenAiSuperpower))
    : undefined;
  const autonomyLevel =
    typeof body.autonomyLevel === "string" && VALID_AUTONOMY.has(body.autonomyLevel as AgentAutonomyLevel)
      ? (body.autonomyLevel as AgentAutonomyLevel)
      : "autonomous";
  setResponseStatus(event, 201);
  return runtime.generateBlueprintAndPrompt({
    goal: body.goal.trim(),
    domain: typeof body.domain === "string" && body.domain.trim() ? body.domain.trim() : undefined,
    autonomyLevel,
    superpowers,
    includeKnowledgeGrounding: body.includeKnowledgeGrounding !== false,
    subAgentCount: typeof body.subAgentCount === "number" ? body.subAgentCount : 3
  });
}));

router.post("/api/forge/blueprints/:id/deploy", defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Blueprint id is required" });
  try {
    setResponseStatus(event, 201);
    return await runtime.deployBlueprintAsAgents(id);
  } catch (err) {
    throw createError({ statusCode: 404, statusMessage: err instanceof Error ? err.message : "Blueprint deployment failed" });
  }
}));

router.delete("/api/forge/blueprints/:id", defineEventHandler((event) => {
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "Blueprint id is required" });
  if (!database.deleteSubAgentBlueprint(id)) {
    throw createError({ statusCode: 404, statusMessage: "Blueprint not found" });
  }
  setResponseStatus(event, 204);
  return "";
}));

router.get("/api/forge/rl-learn/episodes", defineEventHandler(() => database.listRlThinkingEpisodes(30)));

router.post("/api/forge/rl-learn/run", defineEventHandler(async (event) => {
  const body = await readBody<Partial<RlLearnRequest>>(event);
  if (!isPlainObject(body) || typeof body.goal !== "string" || !body.goal.trim()) {
    throw createError({ statusCode: 400, statusMessage: "goal must be a non-empty string" });
  }
  const superpowers = Array.isArray(body.superpowers)
    ? body.superpowers.filter((s): s is GenAiSuperpower => typeof s === "string" && VALID_SUPERPOWERS.has(s as GenAiSuperpower))
    : undefined;
  setResponseStatus(event, 201);
  return runtime.runRlThinkingSuperintelligence({
    goal: body.goal.trim(),
    blueprintId: typeof body.blueprintId === "string" && body.blueprintId.trim() ? body.blueprintId.trim() : undefined,
    laserFocus: typeof body.laserFocus === "string" && body.laserFocus.trim() ? body.laserFocus.trim() : undefined,
    horizons: typeof body.horizons === "number" ? body.horizons : 5,
    superpowers,
    distillSkill: body.distillSkill !== false
  });
}));

// --- ADAPTIVE WEBRTP MESH REST & TELEMETRY ---

router.get("/api/webrtp/rooms", defineEventHandler(() => ({
  summary: webrtpHub.getSummaryStats(),
  rooms: webrtpHub.listRooms()
})));

router.get("/api/webrtp/rooms/:roomId", defineEventHandler((event) => {
  const roomId = getRouterParam(event, "roomId");
  if (!roomId) throw createError({ statusCode: 400, statusMessage: "roomId is required" });
  const room = webrtpHub.getRoom(roomId);
  if (!room) throw createError({ statusCode: 404, statusMessage: "WebRTP room not found" });
  return room;
}));

router.post("/api/webrtp/telemetry", defineEventHandler(async (event) => {
  const body = await readBody<Partial<WebRtpTelemetryReport> & { label?: string; role?: "agent-node" | "browser-client" | "media-relay" }>(event);
  if (
    !isPlainObject(body) ||
    typeof body.roomId !== "string" ||
    !body.roomId.trim() ||
    typeof body.peerId !== "string" ||
    !body.peerId.trim()
  ) {
    throw createError({ statusCode: 400, statusMessage: "roomId and peerId are required strings" });
  }
  const rttMs = typeof body.rttMs === "number" && Number.isFinite(body.rttMs) && body.rttMs >= 0 ? body.rttMs : 25;
  const packetLossPct =
    typeof body.packetLossPct === "number" && Number.isFinite(body.packetLossPct) && body.packetLossPct >= 0
      ? Math.min(100, body.packetLossPct)
      : 0;
  const jitterMs = typeof body.jitterMs === "number" && Number.isFinite(body.jitterMs) && body.jitterMs >= 0 ? body.jitterMs : 3;
  const availableBandwidthKbps =
    typeof body.availableBandwidthKbps === "number" && Number.isFinite(body.availableBandwidthKbps) && body.availableBandwidthKbps > 0
      ? body.availableBandwidthKbps
      : 2200;

  return webrtpHub.ingestTelemetry(
    {
      roomId: body.roomId.trim(),
      peerId: body.peerId.trim(),
      rttMs,
      packetLossPct,
      jitterMs,
      availableBandwidthKbps,
      framesSent: typeof body.framesSent === "number" ? body.framesSent : undefined,
      bytesSent: typeof body.bytesSent === "number" ? body.bytesSent : undefined
    },
    typeof body.label === "string" ? body.label : undefined,
    body.role === "agent-node" || body.role === "media-relay" ? body.role : "browser-client"
  );
}));

// --- UNIFIED ALLREGISTRY & AUDIT ---

router.get("/api/registry/all", defineEventHandler(() => ({
  models: database.listModels(),
  catalog: runtime.getCatalog(),
  downloads: database.listDownloadJobs(),
  agents: database.listAgents(),
  mcpServers: database.listMcpServers(),
  databases: database.listDatabaseConnectors(),
  gatewayRoutes: database.listGatewayRoutes(),
  webhooks: database.listWebhooks(),
  webhookTriggerRules: database.listWebhookTriggerRules(),
  workflows: database.listWorkflows(),
  autonomousLoops: database.listAutonomousLoops(20),
  webSearches: database.listWebSearches(20),
  moeRuns: database.listMoeRuns(20),
  defenseCases: database.listDefenseCases(),
  defensePlaybooks: database.listDefensePlaybooks(),
  forgeSkills: database.listAgentSkills(),
  subagentBlueprints: database.listSubAgentBlueprints(20),
  rlEpisodes: database.listRlThinkingEpisodes(20),
  webrtpRooms: webrtpHub.listRooms()
})));

router.get("/api/audit", defineEventHandler((event) => {
  const limitText = event.req.url?.match(/limit=(\d+)/)?.[1];
  return database.listAudit(limitText ? Number(limitText) : 100);
}));

app.use(router.handler);

app.use(defineEventHandler(async (event) => {
  const url = new URL(event.req.url ?? "/", `http://${host}`);
  if (url.pathname === "/health" || url.pathname.startsWith("/api/") || url.pathname === "/api" || url.pathname.startsWith("/v1/")) {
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
webrtpHub.attachToServer(server);
server.listen(port, host, () => {
  console.log(`GENAI SANDWICH OS listening on http://${host}:${port}`);
});

function shutdown() {
  webrtpHub.close();
  server.close(() => {
    database.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
