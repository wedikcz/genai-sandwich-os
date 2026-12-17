import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, Link, Outlet, RouterProvider, useNavigate, useRouterState } from "@tanstack/react-router";
import type { AutonomousLoopRunRecord } from "@genai-sandwich/contracts";
import {
  Activity,
  Bot,
  Database,
  GitBranch,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ShieldCheck,
  Trash2
} from "lucide-react";
import "./styles.css";
import { api } from "./lib/api";
import { useWorkspaceStore } from "./lib/workspaceStore";
import { WorkspaceTabs } from "./components/WorkspaceTabs";
import { WorkspaceChatPage } from "./pages/WorkspaceChatPage";
import { MissionControl } from "./pages/MissionControl";
import { AgentsPage } from "./pages/AgentsPage";
import { ModelsPage } from "./pages/ModelsPage";
import { WorkflowsPage } from "./pages/WorkflowsPage";
import { GatewayPage } from "./pages/GatewayPage";
import { WebhookSandboxPage } from "./pages/WebhookSandboxPage";
import { McpPage } from "./pages/McpPage";
import { KnowledgeMemoryDbPage } from "./pages/KnowledgeMemoryDbPage";
import { RegistryObservabilityPage } from "./pages/RegistryObservabilityPage";
import { SuperMoeDefensePage } from "./pages/SuperMoeDefensePage";
import { HealthMonitorPage } from "./pages/HealthMonitorPage";
import { ForgeStudioPage } from "./pages/ForgeStudioPage";
import { WebRtpPage } from "./pages/WebRtpPage";

const queryClient = new QueryClient();

function RootLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const {
    sidebarCollapsed,
    toggleSidebar,
    sessions,
    activeSessionId,
    startNewSession,
    selectSession,
    deleteSession,
    inspectLoopFromHistory
  } = useWorkspaceStore();

  const loopsQuery = useQuery({
    queryKey: ["autonomous-loops"],
    queryFn: () => api<AutonomousLoopRunRecord[]>("/api/orchestrator/loops"),
    staleTime: 15000
  });

  const isChatHome = pathname === "/";

  const pageTitle =
    pathname === "/" ? "All-in-One Workspace" :
    pathname.startsWith("/console") ? "Mission Control" :
    pathname.startsWith("/agents") ? "Omni Agent Mesh" :
    pathname.startsWith("/models") ? "Models & Auto-Selector" :
    pathname.startsWith("/forge") ? "Prompt Forge & RL Studio" :
    pathname.startsWith("/workflows") ? "Autonomous Orchestrator" :
    pathname.startsWith("/sandbox") ? "Webhook Sandbox & Web Search" :
    pathname.startsWith("/gateway") ? "BiFrost Multi-AgentGateway" :
    pathname.startsWith("/webrtp") ? "Adaptive WebRTP Mesh" :
    pathname.startsWith("/knowledge") ? "Knowledge, Memory & Databases" :
    pathname.startsWith("/mcp") ? "AllMCP Hub" :
    pathname.startsWith("/defense") ? "SuperMoE & Aegis SOC" :
    pathname.startsWith("/registry") ? "AllRegistry & Telemetry" :
    pathname.startsWith("/system-health") ? "System Health & Connectivity" :
    "Mission Control";

  const isAgentsGroup = pathname.startsWith("/agents") || pathname.startsWith("/models") || pathname.startsWith("/forge");
  const isOrchestrationGroup =
    pathname.startsWith("/workflows") ||
    pathname.startsWith("/sandbox") ||
    pathname.startsWith("/gateway") ||
    pathname.startsWith("/webrtp");
  const isInfraGroup = pathname.startsWith("/knowledge") || pathname.startsWith("/mcp") || pathname.startsWith("/defense") || pathname.startsWith("/registry") || pathname.startsWith("/system-health");

  return (
    <div className={`os-shell ${sidebarCollapsed ? "is-collapsed" : ""}`}>
      <aside className="os-sidebar">
        <div className="flex items-center justify-between gap-2">
          {!sidebarCollapsed && (
            <div className="os-brand">
              GENAI <span>SANDWICH</span>
            </div>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
            title={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] border-0 bg-transparent cursor-pointer shrink-0"
          >
            {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            startNewSession();
            navigate({ to: "/" });
          }}
          className={`os-btn-primary ${sidebarCollapsed ? "px-0 py-2.5 justify-center" : "w-full justify-start px-3 py-2"}`}
          title="New Workspace Task"
        >
          <Plus size={15} />
          {!sidebarCollapsed && <span>New Task</span>}
        </button>

        <nav className="os-nav" aria-label="Primary navigation">
          {!sidebarCollapsed && <span className="os-nav-group-label">Workspace</span>}
          <Link to="/" className={isChatHome ? "is-active" : ""} title="All-in-One Chat">
            <MessageSquare size={15} />
            {!sidebarCollapsed && <span>All-in-One Chat</span>}
          </Link>
          <Link to="/console" className={pathname.startsWith("/console") ? "is-active" : ""} title="Mission Control">
            <Activity size={15} />
            {!sidebarCollapsed && <span>Mission Control</span>}
          </Link>
          <Link to="/system-health" className={pathname.startsWith("/system-health") ? "is-active" : ""} title="System Health">
            <ShieldCheck size={15} />
            {!sidebarCollapsed && <span>System Health</span>}
          </Link>

          {!sidebarCollapsed && <span className="os-nav-group-label">Modules</span>}
          <Link to="/agents" className={isAgentsGroup ? "is-active" : ""} title="Agents, Models & Forge">
            <Bot size={15} />
            {!sidebarCollapsed && <span>Agents, Models &amp; Forge</span>}
          </Link>
          <Link to="/workflows" className={isOrchestrationGroup ? "is-active" : ""} title="Orchestration & Net">
            <GitBranch size={15} />
            {!sidebarCollapsed && <span>Orchestration &amp; Net</span>}
          </Link>
          <Link to="/knowledge" className={isInfraGroup ? "is-active" : ""} title="Data, MCP & Security">
            <Database size={15} />
            {!sidebarCollapsed && <span>Data, MCP &amp; SOC</span>}
          </Link>
        </nav>

        {/* Recent Chat Sessions & Persisted Autonomous Runs */}
        {!sidebarCollapsed && (
          <div className="os-recent-tasks flex-1 min-h-0 flex flex-col gap-3 pt-2 border-t border-[var(--border-hairline)] overflow-y-auto">
            {sessions.some((s) => s.turns.length > 0) && (
              <div className="flex flex-col gap-1">
                <span className="os-nav-group-label pt-1">Recent Sessions</span>
                {sessions
                  .filter((s) => s.turns.length > 0)
                  .slice(0, 6)
                  .map((sess) => (
                    <div key={sess.id} className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          selectSession(sess.id);
                          navigate({ to: "/" });
                        }}
                        className={`flex-1 min-w-0 text-left px-2.5 py-1.5 rounded-md text-xs truncate border-0 cursor-pointer transition-colors ${
                          sess.id === activeSessionId && isChatHome
                            ? "bg-[var(--bg-active)] text-[var(--text-primary)] font-medium"
                            : "bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {sess.title}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete session ${sess.title}`}
                        onClick={() => deleteSession(sess.id)}
                        className="opacity-0 group-hover:opacity-100 p-1 text-[var(--text-muted)] hover:text-[#f87171] border-0 bg-transparent cursor-pointer shrink-0"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
              </div>
            )}

            {loopsQuery.data && loopsQuery.data.length > 0 && (
              <div className="flex flex-col gap-1">
                <span className="os-nav-group-label pt-1">Autonomous History</span>
                {loopsQuery.data.slice(0, 5).map((loop) => (
                  <button
                    key={loop.id}
                    type="button"
                    onClick={() => {
                      inspectLoopFromHistory(loop);
                      navigate({ to: "/" });
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-md text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] truncate border-0 bg-transparent cursor-pointer"
                    title={loop.objective}
                  >
                    {loop.objective}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>

      <div className="os-main-wrap">
        <header className="os-topbar">
          <div className="text-sm font-medium text-[var(--text-secondary)] whitespace-nowrap shrink-0 truncate">
            GENAI SANDWICH OS / <span className="text-[var(--text-primary)]">{pageTitle}</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {isChatHome ? (
              <Link to="/console" className="os-btn-secondary no-underline text-xs py-1.5 px-3">
                Mission Control
              </Link>
            ) : (
              <Link to="/" className="os-btn-primary no-underline text-xs py-1.5 px-3">
                All-in-One Chat
              </Link>
            )}
          </div>
        </header>

        <WorkspaceTabs />

        <main className={`os-content ${isChatHome ? "is-chat-full" : ""}`}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

const rootRoute = createRootRoute({ component: RootLayout });
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: WorkspaceChatPage });
const consoleRoute = createRoute({ getParentRoute: () => rootRoute, path: "/console", component: MissionControl });
const agentsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/agents", component: AgentsPage });
const modelsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/models", component: ModelsPage });
const forgeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/forge", component: ForgeStudioPage });
const workflowsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/workflows", component: WorkflowsPage });
const gatewayRoute = createRoute({ getParentRoute: () => rootRoute, path: "/gateway", component: GatewayPage });
const webrtpRoute = createRoute({ getParentRoute: () => rootRoute, path: "/webrtp", component: WebRtpPage });
const sandboxRoute = createRoute({ getParentRoute: () => rootRoute, path: "/sandbox", component: WebhookSandboxPage });
const mcpRoute = createRoute({ getParentRoute: () => rootRoute, path: "/mcp", component: McpPage });
const knowledgeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/knowledge", component: KnowledgeMemoryDbPage });
const registryRoute = createRoute({ getParentRoute: () => rootRoute, path: "/registry", component: RegistryObservabilityPage });
const defenseRoute = createRoute({ getParentRoute: () => rootRoute, path: "/defense", component: SuperMoeDefensePage });
const healthMonitorRoute = createRoute({ getParentRoute: () => rootRoute, path: "/system-health", component: HealthMonitorPage });

const routeTree = rootRoute.addChildren([
  indexRoute,
  consoleRoute,
  agentsRoute,
  defenseRoute,
  modelsRoute,
  forgeRoute,
  workflowsRoute,
  gatewayRoute,
  webrtpRoute,
  sandboxRoute,
  mcpRoute,
  knowledgeRoute,
  registryRoute,
  healthMonitorRoute
]);

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>
);
