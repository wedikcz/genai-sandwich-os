export type ServiceStatus = "READY" | "UNKNOWN" | "DISCONNECTED" | "PREPARING" | "NOT_IMPLEMENTED";

export interface StatusCard {
  name: string;
  status: ServiceStatus;
  detail: string;
}

export type ModelStatus = "AVAILABLE" | "RUNNING" | "DOWNLOADING" | "UNAVAILABLE" | "UNKNOWN";

export type ModelTaskType =
  | "general-chat"
  | "coding"
  | "deep-reasoning"
  | "multimodal-vision"
  | "embeddings"
  | "audio-transcription"
  | "agentic-tool-use";

export type ModelModality = "text" | "code" | "vision" | "audio" | "embeddings" | "reasoning" | "tool-use";

export interface ModelRecord {
  id: string;
  slug: string | null;
  name: string;
  version: string;
  provider: string;
  license: string;
  capabilities: string[];
  parameters: string | null;
  quantization: string | null;
  contextWindow: number | null;
  ramGb: number | null;
  vramGb: number | null;
  hash: string | null;
  downloadSource: string | null;
  localPath: string | null;
  runtimeEndpoint: string | null;
  status: ModelStatus;
  createdAt: string;
}

export interface OpenWeightCatalogItem {
  slug: string;
  name: string;
  family: string;
  version: string;
  provider: string;
  runtimeType: "open-weight-local" | "gemini-adapter" | "openai-compatible";
  license: string;
  parameters: string;
  quantization: string;
  contextWindow: number;
  ramGb: number;
  vramGb: number;
  sizeGb: number;
  modalities: ModelModality[];
  recommendedTasks: ModelTaskType[];
  qualityScore: number;
  speedScore: number;
  downloadSource: string;
  sha256Prefix: string;
  summary: string;
}

export interface ModelDownloadJob {
  id: string;
  modelId: string;
  slug: string;
  name: string;
  state: "QUEUED" | "DOWNLOADING" | "VERIFIED" | "FAILED";
  progressPct: number;
  bytesDownloaded: number;
  bytesTotal: number;
  targetPath: string;
  runtimeBackend: string;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModelSelectionRequest {
  taskType: ModelTaskType;
  availableRamGb: number;
  availableVramGb: number;
  preferOffline: boolean;
  priority: "balanced" | "speed" | "quality";
  requiredModalities?: ModelModality[];
}

export interface ModelSelectionRecommendation {
  slug: string;
  name: string;
  provider: string;
  runtimeType: string;
  fitStatus: "OPTIMAL" | "COMPATIBLE" | "CLOUD_FALLBACK";
  score: number;
  ramGb: number;
  vramGb: number;
  installedModelId: string | null;
  installedStatus: ModelStatus | null;
  reason: string;
  catalogItem: OpenWeightCatalogItem;
}

export interface KnowledgeDocumentRecord {
  id: string;
  title: string;
  content_hash: string;
  source: string;
  mime_type: string;
  metadata: string;
  version: number;
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeSearchResult {
  documentId: string;
  title: string;
  excerpt: string;
  score?: number;
  matchMode?: "fts5" | "semantic-hybrid";
}

export type AgentStatus = "READY" | "RUNNING" | "PAUSED" | "IDLE" | "OFFLINE";
export type AgentAutonomyLevel = "supervised" | "semi-autonomous" | "autonomous";
export type AgentModality = "text" | "vision" | "audio" | "code" | "tool-use" | "web" | "memory";

export interface AgentProfile {
  id: string;
  slug: string;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  modalities: AgentModality[];
  preferredTask: ModelTaskType;
  assignedModelId: string | null;
  assignedModelName: string | null;
  autoSelectModel: boolean;
  mcpServerIds: string[];
  memoryDomains: MemoryDomain[];
  autonomyLevel: AgentAutonomyLevel;
  maxSteps: number;
  budgetUsd: number;
  status: AgentStatus;
  tasksCompleted: number;
  lastActiveAt: string | null;
  createdAt: string;
}

export interface AgentTaskRecord {
  id: string;
  agentId: string;
  agentName: string;
  prompt: string;
  modelUsed: string;
  providerUsed: string;
  status: "COMPLETED" | "FAILED" | "RUNNING";
  output: string;
  stepsTrace: Array<{ phase: string; agent: string; detail: string; durationMs: number }>;
  tokensEstimated: number;
  latencyMs: number;
  createdAt: string;
}

export type WorkflowPhase = "PLAN" | "ROUTE" | "EXECUTE" | "VERIFY" | "CRITIQUE" | "REFINE" | "FINALIZE";
export type WorkflowRunState = "PREPARING" | "RUNNING" | "PAUSED" | "COMPLETED" | "CANCELLED" | "FAILED";

export interface WorkflowDefinitionRecord {
  id: string;
  name: string;
  definition: string;
  created_at: string;
}

export interface WorkflowStepRecord {
  id: string;
  run_id: string;
  step_order: number;
  phase: WorkflowPhase | string;
  state: "PENDING" | "RUNNING" | "COMPLETED" | "CANCELLED" | "FAILED";
  agent_id: string | null;
  model_used: string | null;
  output: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface WorkflowRunRecord {
  id: string;
  workflow_id: string;
  workflow_name?: string;
  objective?: string | null;
  execution_mode?: string | null;
  state: WorkflowRunState;
  budget: number | null;
  created_at: string;
  updated_at: string;
  steps?: WorkflowStepRecord[];
}

export type MemoryDomain = "working" | "episodic" | "semantic" | "procedural";

export interface MemoryEntryRecord {
  id: string;
  domain: MemoryDomain;
  agentId: string | null;
  key: string;
  content: string;
  importance: number;
  tags: string[];
  ttlSeconds: number | null;
  createdAt: string;
  updatedAt: string;
}

export type DatabaseEngineType = "sqlite-core" | "sqlite-fts5" | "vector-index" | "lancedb-adapter" | "kv-cache" | "postgres-adapter";

export interface DatabaseConnectorRecord {
  id: string;
  name: string;
  engine: DatabaseEngineType;
  role: string;
  dsnMasked: string;
  status: ServiceStatus;
  readOnly: boolean;
  stats: Record<string, string | number>;
  lastCheckedAt: string;
}

export interface DatabaseTableInfo {
  name: string;
  rowCount: number;
  columns: Array<{ name: string; type: string; pk: boolean }>;
}

export type McpTransport = "in-process" | "stdio" | "sse" | "streamable-http";
export type McpScope = "read" | "write" | "execute" | "network";

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpServerRecord {
  id: string;
  slug: string;
  name: string;
  category: "filesystem" | "git" | "github" | "sqlite" | "knowledge" | "web-search" | "gateway" | "custom";
  transport: McpTransport;
  endpoint: string;
  scopes: McpScope[];
  status: ServiceStatus;
  tools: McpToolDefinition[];
  compatibility: string[];
  invocationCount: number;
  lastHealthCheckAt: string;
  createdAt: string;
}

export interface McpInvocationResult {
  serverId: string;
  serverName: string;
  toolName: string;
  ok: boolean;
  durationMs: number;
  output: unknown;
  error?: string;
}

export interface GatewayRouteRecord {
  id: string;
  name: string;
  pathPrefix: string;
  strategy: "auto-capability" | "lowest-latency" | "local-first" | "gemini-first" | "failover-chain";
  primaryTarget: string;
  fallbackTarget: string | null;
  rateLimitRpm: number;
  enabled: boolean;
  requestsCount: number;
  avgLatencyMs: number;
  createdAt: string;
}

export interface BifrostDispatchRequest {
  prompt: string;
  systemPrompt?: string;
  taskType?: ModelTaskType;
  strategy?: GatewayRouteRecord["strategy"];
  agentId?: string;
  modelSlug?: string;
  includeKnowledge?: boolean;
  emitWebhookEvent?: string;
}

export interface BifrostDispatchResponse {
  traceId: string;
  provider: string;
  model: string;
  strategyUsed: string;
  fallbackTriggered: boolean;
  latencyMs: number;
  knowledgeHits: KnowledgeSearchResult[];
  output: string;
  webhooksDispatched: number;
}

export interface WebhookSubscriptionRecord {
  id: string;
  name: string;
  targetUrl: string;
  events: string[];
  enabled: boolean;
  secretConfigured: boolean;
  lastStatus: number | null;
  deliveryCount: number;
  failureCount: number;
  createdAt: string;
}

export interface WebhookDeliveryRecord {
  id: string;
  webhookId: string;
  webhookName: string;
  eventType: string;
  direction: "outbound" | "inbound";
  statusCode: number | null;
  success: boolean;
  payloadSummary: string;
  durationMs: number;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  action: string;
  actor: string;
  resource_type: string;
  resource_id: string | null;
  payload: string;
  created_at: string;
}

export interface ThroughputBucket {
  bucket: string;
  requests: number;
  errors: number;
  events: number;
  avgLatencyMs: number;
}

export interface OsEventEnvelope {
  id: string;
  channel: string;
  eventType: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

export interface ObservabilitySnapshot {
  uptimeSeconds: number;
  totalRequests: number;
  errorCount: number;
  avgLatencyMs: number;
  sseSubscribers: number;
  counts: {
    models: number;
    runningModels: number;
    agents: number;
    documents: number;
    workflows: number;
    runs: number;
    memoryEntries: number;
    mcpServers: number;
    gatewayRoutes: number;
    webhooks: number;
    auditEvents: number;
    autonomousLoops: number;
    triggerRules: number;
    webSearches: number;
    agentSkills: number;
    subagentBlueprints: number;
    rlEpisodes: number;
  };
  recentMetrics: Array<{ endpoint: string; method: string; status: number; durationMs: number; timestamp: string }>;
  throughputSeries: ThroughputBucket[];
  recentEvents: OsEventEnvelope[];
  webrtp?: {
    activeRooms: number;
    activePeers: number;
    totalSignals: number;
    avgBitrateKbps: number;
  };
}

export type MoeExpertRole =
  | "architect"
  | "code-auditor"
  | "threat-analyst"
  | "ir-coach"
  | "attack-navigator"
  | "self-reflection-critic";

export interface MoeTeamRunRequest {
  objective: string;
  experts: MoeExpertRole[];
  reflectionRounds?: number;
  includeKnowledge?: boolean;
  strategy?: GatewayRouteRecord["strategy"];
}

export interface MoeExpertContribution {
  expert: MoeExpertRole;
  label: string;
  modelUsed: string;
  providerUsed: string;
  analysis: string;
  latencyMs: number;
}

export interface MoeTeamRunRecord {
  id: string;
  objective: string;
  experts: MoeExpertRole[];
  contributions: MoeExpertContribution[];
  critique: string;
  refinedSynthesis: string;
  reflectionRounds: number;
  totalLatencyMs: number;
  createdAt: string;
}

export type DefenseCaseStatus = "NEW" | "TRIAGE" | "CONTAINMENT" | "ERADICATION" | "RECOVERY" | "CLOSED";
export type DefenseSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface DefenseCaseRecord {
  id: string;
  title: string;
  severity: DefenseSeverity;
  status: DefenseCaseStatus;
  summary: string;
  techniqueIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ArtifactScanResult {
  id: string;
  filename: string;
  byteSize: number;
  sha256: string;
  md5: string;
  shannonEntropy: number;
  riskScore: number;
  verdict: "CLEAN" | "SUSPICIOUS" | "HIGH_RISK";
  iocs: {
    ipv4: string[];
    domains: string[];
    urls: string[];
    emails: string[];
    secretPatterns: string[];
  };
  mitigations: Array<{ id: string; title: string; guidance: string }>;
  createdAt: string;
}

export interface MitigationPlaybookRecord {
  id: string;
  techniqueId: string;
  techniqueName: string;
  platform: string;
  steps: Array<{ title: string; done: boolean }>;
  createdAt: string;
}

export type AutonomousLoopStatus = "PLANNING" | "RUNNING" | "COMPLETED" | "FAILED";

export type AutonomousToolHint =
  | "bifrost"
  | "playwright-search"
  | "knowledge-fts"
  | "sqlite-inspect"
  | "artifact-scan";

export interface AutonomousPlanStep {
  stepIndex: number;
  title: string;
  subAgentSlug: string;
  subAgentName: string;
  toolHint: AutonomousToolHint;
  rationale: string;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "REVISED";
  output: string | null;
  durationMs: number;
}

export interface ReflectionLogEntry {
  id: string;
  loopId: string;
  stepIndex: number;
  phase: "PLAN" | "DELEGATE" | "REFLECT" | "REPLAN" | "FINALIZE";
  agentName: string;
  observation: string;
  critique: string;
  decision: "CONTINUE" | "REPLAN" | "COMPLETE";
  confidenceScore: number;
  createdAt: string;
}

export interface AutonomousLoopRequest {
  objective: string;
  maxIterations?: number;
  enableWebSearch?: boolean;
  strategy?: GatewayRouteRecord["strategy"];
  leadAgentId?: string;
}

export interface AutonomousLoopRunRecord {
  id: string;
  objective: string;
  status: AutonomousLoopStatus;
  maxIterations: number;
  iterationsCompleted: number;
  replanCount: number;
  enableWebSearch: boolean;
  strategy: GatewayRouteRecord["strategy"];
  plan: AutonomousPlanStep[];
  reflectionLogs: ReflectionLogEntry[];
  finalSynthesis: string;
  totalLatencyMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlaywrightSearchRequest {
  query: string;
  maxResults?: number;
  includeDomains?: string[];
  deepExtract?: boolean;
  targetUrl?: string;
}

export interface PlaywrightSearchResultItem {
  title: string;
  url: string;
  snippet: string;
  extractedText?: string;
  headings?: string[];
  linksCount?: number;
  statusCode?: number;
}

export interface PlaywrightSearchResponse {
  id: string;
  query: string;
  engine: "playwright-chromium" | "gemini-google-search" | "error";
  durationMs: number;
  results: PlaywrightSearchResultItem[];
  summary: string;
  warnings: string[];
  createdAt: string;
}

export interface WebhookTriggerRuleRecord {
  id: string;
  name: string;
  channel: string;
  eventFilter: string;
  targetType: "agent" | "autonomous-loop";
  targetAgentId: string | null;
  targetAgentName: string | null;
  promptTemplate: string;
  enablePlaywrightSearch: boolean;
  searchQueryTemplate: string | null;
  enabled: boolean;
  triggerCount: number;
  lastTriggeredAt: string | null;
  createdAt: string;
}

export interface WebhookSandboxSimulationRequest {
  channel: string;
  eventType: string;
  payload: Record<string, unknown>;
  ruleId?: string;
  signPayload?: boolean;
  overridePlaywrightQuery?: string;
  deepExtract?: boolean;
}

export interface WebhookSandboxSimulationResult {
  simulationId: string;
  channel: string;
  eventType: string;
  signatureHeader: string;
  signatureVerified: boolean;
  matchedRule: WebhookTriggerRuleRecord | null;
  playwrightSearch: PlaywrightSearchResponse | null;
  agentTask: AgentTaskRecord | null;
  autonomousLoop: AutonomousLoopRunRecord | null;
  webhooksNotified: number;
  durationMs: number;
  createdAt: string;
}

export type HealthItemStatus =
  | "CONNECTED"
  | "FUNCTIONAL"
  | "DOWNLOADABLE"
  | "KEY_MISSING"
  | "DEGRADED"
  | "DISCONNECTED"
  | "UNCONFIGURED";

export type HealthCategory =
  | "ai-provider"
  | "open-weight-model"
  | "agent"
  | "layer"
  | "gateway"
  | "mcp-module"
  | "database";

export interface HealthProbeItem {
  id: string;
  name: string;
  category: HealthCategory;
  status: HealthItemStatus;
  detail: string;
  endpointOrTarget: string;
  latencyMs?: number;
  actionType?: "download-model" | "launch-model" | "resume-agent" | "probe-db" | "configure-env";
  actionTargetId?: string;
}

export interface SystemHealthMatrix {
  overallStatus: "HEALTHY" | "PARTIAL" | "DEGRADED";
  probedAt: string;
  probeMode: "cached" | "deep-probe";
  summary: {
    totalChecks: number;
    connectedOrFunctional: number;
    downloadable: number;
    keyMissingOrUnconfigured: number;
    degradedOrDisconnected: number;
  };
  environment: {
    geminiKeyConfigured: boolean;
    ollamaConfigured: boolean;
    lanceDbConfigured: boolean;
    postgresConfigured: boolean;
    playwrightBinaryAvailable: boolean;
    huggingfaceReachable: boolean | null;
  };
  items: HealthProbeItem[];
}

export interface WorkspaceExportRequest {
  format: "json" | "zip";
  workspaceSessions?: unknown[];
  includeAgentTasks?: boolean;
  includeWorkflowRuns?: boolean;
  includeMoeRuns?: boolean;
  includeWebSearches?: boolean;
}

export type GenAiSuperpower =
  | "rl-thinking"
  | "self-reflection-laser"
  | "playwright-web-research"
  | "fts5-hybrid-grounding"
  | "mcp-tool-mesh"
  | "supermoe-consensus"
  | "aegis-guardrails"
  | "memory-distillation";

export type SkillCategory =
  | "prompt-engineering"
  | "autonomous-loop"
  | "security-audit"
  | "web-research"
  | "code-synthesis"
  | "rl-distilled";

export interface AgentSkillRecord {
  id: string;
  slug: string;
  name: string;
  category: SkillCategory;
  description: string;
  instructions: string;
  triggerPatterns: string[];
  superpowers: GenAiSuperpower[];
  rewardScore: number;
  usageCount: number;
  source: "system" | "user" | "forge-generated" | "rl-distilled";
  createdAt: string;
  updatedAt: string;
}

export interface AgentSkillCreateInput {
  name: string;
  category?: SkillCategory;
  description: string;
  instructions: string;
  triggerPatterns?: string[];
  superpowers?: GenAiSuperpower[];
  rewardScore?: number;
  source?: "system" | "user" | "forge-generated" | "rl-distilled";
}

export interface SubAgentBlueprintSpec {
  slug: string;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  modalities: AgentModality[];
  preferredTask: ModelTaskType;
  mcpServerSlugs: string[];
  autonomyLevel: AgentAutonomyLevel;
  maxSteps: number;
}

export interface SubAgentBlueprintRecord {
  id: string;
  title: string;
  goal: string;
  domain: string;
  systemPrompt: string;
  superpowers: GenAiSuperpower[];
  subAgents: SubAgentBlueprintSpec[];
  recommendedModel: string;
  skillId: string | null;
  deployedAgentId: string | null;
  learnabilityScore: number;
  providerUsed: string;
  createdAt: string;
  updatedAt: string;
}

export interface ForgeGenerateRequest {
  goal: string;
  domain?: string;
  autonomyLevel?: AgentAutonomyLevel;
  superpowers?: GenAiSuperpower[];
  includeKnowledgeGrounding?: boolean;
  subAgentCount?: number;
}

export type RlThinkingPhase = "EXPLORE" | "HYPOTHESIZE" | "VERIFY" | "CRITIQUE" | "DISTILL";

export interface RlThinkingStep {
  stepIndex: number;
  phase: RlThinkingPhase;
  hypothesis: string;
  action: string;
  evidence: string;
  rewardDelta: number;
  cumulativeReward: number;
  confidence: number;
  latencyMs: number;
}

export interface RlThinkingEpisodeRecord {
  id: string;
  goal: string;
  blueprintId: string | null;
  laserFocus: string;
  horizons: number;
  superpowers: GenAiSuperpower[];
  steps: RlThinkingStep[];
  cumulativeReward: number;
  policySummary: string;
  distilledSkillId: string | null;
  distilledSkillName: string | null;
  providerUsed: string;
  totalLatencyMs: number;
  createdAt: string;
}

export interface RlLearnRequest {
  goal: string;
  blueprintId?: string;
  laserFocus?: string;
  horizons?: number;
  superpowers?: GenAiSuperpower[];
  distillSkill?: boolean;
}

export interface VectorChunkPoint {
  chunkId: string;
  documentId: string;
  title: string;
  chunkIndex: number;
  excerpt: string;
  x: number;
  y: number;
  termCount: number;
  l2Norm: number;
  topTerms: string[];
  similarity: number | null;
  matchedTerms: string[];
}

export interface VectorSearchTelemetryItem {
  id: string;
  query: string;
  mode: "hybrid" | "fts5";
  matches: number;
  topScore: number;
  latencyMs: number;
  timestamp: string;
}

export interface VectorIndexSnapshot {
  totalDocuments: number;
  totalChunks: number;
  vocabularySize: number;
  avgChunkTokens: number;
  query: string | null;
  queryLatencyMs: number;
  stats: {
    totalSearches: number;
    hybridSearches: number;
    fts5Searches: number;
    avgLatencyMs: number;
    avgTopScore: number;
  };
  points: VectorChunkPoint[];
  recentSearches: VectorSearchTelemetryItem[];
}

export type WebRtpQualityProfile = "ultra-low-latency" | "balanced" | "high-fidelity" | "congested-fallback";

export type WebRtpCodec = "opus+vp8" | "opus+vp9" | "opus+av1" | "datachannel-binary";

export interface WebRtpAdaptiveState {
  profile: WebRtpQualityProfile;
  targetBitrateKbps: number;
  codec: WebRtpCodec;
  fecEnabled: boolean;
  packetPacingMs: number;
  reason: string;
}

export interface WebRtpTelemetryReport {
  peerId: string;
  roomId: string;
  rttMs: number;
  packetLossPct: number;
  jitterMs: number;
  availableBandwidthKbps: number;
  framesSent?: number;
  bytesSent?: number;
}

export interface WebRtpPeerRecord {
  peerId: string;
  roomId: string;
  label: string;
  role: "agent-node" | "browser-client" | "media-relay";
  joinedAt: string;
  lastSeenAt: string;
  rttMs: number;
  packetLossPct: number;
  jitterMs: number;
  availableBandwidthKbps: number;
  adaptive: WebRtpAdaptiveState;
}

export interface WebRtpRoomSnapshot {
  roomId: string;
  createdAt: string;
  peers: WebRtpPeerRecord[];
  signalCount: number;
  avgRttMs: number;
  avgBitrateKbps: number;
}


