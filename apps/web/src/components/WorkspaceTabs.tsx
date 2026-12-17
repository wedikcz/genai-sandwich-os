import { Link, useRouterState } from "@tanstack/react-router";

interface TabDef {
  label: string;
  to: string;
}

const TAB_GROUPS: Array<{ prefixes: string[]; tabs: TabDef[] }> = [
  {
    prefixes: ["/agents", "/models", "/forge"],
    tabs: [
      { label: "Omni Agents", to: "/agents" },
      { label: "Models & Auto-Selector", to: "/models" },
      { label: "Prompt Forge & RL Studio", to: "/forge" }
    ]
  },
  {
    prefixes: ["/workflows", "/sandbox", "/gateway", "/webrtp"],
    tabs: [
      { label: "Autonomous Orchestrator", to: "/workflows" },
      { label: "Webhook Sandbox & Web Search", to: "/sandbox" },
      { label: "BiFrost Gateway", to: "/gateway" },
      { label: "Adaptive WebRTP", to: "/webrtp" }
    ]
  },
  {
    prefixes: ["/knowledge", "/mcp", "/defense", "/registry", "/system-health"],
    tabs: [
      { label: "Knowledge & Databases", to: "/knowledge" },
      { label: "AllMCP Hub", to: "/mcp" },
      { label: "SuperMoE & Aegis SOC", to: "/defense" },
      { label: "AllRegistry & Telemetry", to: "/registry" },
      { label: "System Health", to: "/system-health" }
    ]
  }
];

export function WorkspaceTabs() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const group = TAB_GROUPS.find((g) => g.prefixes.some((p) => pathname.startsWith(p)));
  if (!group) return null;

  return (
    <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-chrome)] px-4 sm:px-7 py-2 flex items-center gap-1.5 overflow-x-auto">
      {group.tabs.map((tab) => {
        const active = pathname.startsWith(tab.to);
        return (
          <Link
            key={tab.to}
            to={tab.to}
            className={`px-3 py-1.5 rounded-md text-xs font-medium no-underline whitespace-nowrap shrink-0 transition-colors ${
              active
                ? "bg-[var(--bg-active)] text-[var(--text-primary)] border border-[var(--border-strong)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] border border-transparent"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
