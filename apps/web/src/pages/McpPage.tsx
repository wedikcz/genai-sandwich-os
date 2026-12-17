import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { McpInvocationResult, McpServerRecord } from "@genai-sandwich/contracts";
import { Play, Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { StatusTag } from "../components/StatusTag";

export function McpPage() {
  const queryClient = useQueryClient();
  const [selectedServerId, setSelectedServerId] = useState("");
  const [selectedTool, setSelectedTool] = useState("");
  const [argsJson, setArgsJson] = useState("{}");
  const [confirmDeleteServerId, setConfirmDeleteServerId] = useState<string | null>(null);

  const [srvName, setSrvName] = useState("");
  const [srvEndpoint, setSrvEndpoint] = useState("");
  const [srvTool, setSrvTool] = useState("custom.query");

  const serversQuery = useQuery({ queryKey: ["mcp-servers"], queryFn: () => api<McpServerRecord[]>("/api/mcp/servers") });
  const activeServer = serversQuery.data?.find((s) => s.id === selectedServerId) ?? serversQuery.data?.[0];
  const activeToolName = selectedTool || activeServer?.tools[0]?.name || "";

  const executeTool = useMutation({
    mutationFn: () => {
      const parsed = argsJson.trim() ? JSON.parse(argsJson) : {};
      return api<McpInvocationResult>("/api/mcp/tools/execute", {
        method: "POST",
        body: JSON.stringify({
          serverId: activeServer!.id,
          toolName: activeToolName,
          args: parsed
        })
      });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["mcp-servers"] })
  });

  const createServer = useMutation({
    mutationFn: () =>
      api<McpServerRecord>("/api/mcp/servers", {
        method: "POST",
        body: JSON.stringify({
          name: srvName,
          category: "custom",
          transport: "streamable-http",
          endpoint: srvEndpoint,
          scopes: ["read", "network"],
          toolName: srvTool
        })
      }),
    onSuccess: () => {
      setSrvName("");
      setSrvEndpoint("");
      queryClient.invalidateQueries({ queryKey: ["mcp-servers"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const deleteServer = useMutation({
    mutationFn: (id: string) => api(`/api/mcp/servers/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDeleteServerId(null);
      queryClient.invalidateQueries({ queryKey: ["mcp-servers"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#6c7a93] mb-1">Model Context Protocol Registry & Scoped Executor</p>
          <h1 className="text-2xl font-bold tracking-tight text-[#edf2f9] m-0">AllMCP Hub</h1>
        </div>
        <span className="font-mono text-xs text-[#9aa7bd] tabular-nums">{serversQuery.data?.length ?? 0} MCP servers</span>
      </div>

      {/* Interactive Tool Executor */}
      <section className="os-surface flex flex-col gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#edf2f9] m-0">Scoped MCP Tool Executor</h2>
          <p className="text-xs text-[#9aa7bd] mt-0.5 mb-0">
            Execute FTS5 search, SQLite schema inspection, sandboxed workspace file reads, or remote HTTPS MCP tools.
          </p>
        </div>

        <form
          className="grid grid-cols-1 md:grid-cols-3 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (activeServer && activeToolName) executeTool.mutate();
          }}
        >
          <select
            className="os-select"
            value={activeServer?.id ?? ""}
            onChange={(e) => {
              const next = serversQuery.data?.find((s) => s.id === e.target.value);
              setSelectedServerId(e.target.value);
              setSelectedTool(next?.tools[0]?.name ?? "");
            }}
          >
            {serversQuery.data?.map((srv) => (
              <option key={srv.id} value={srv.id}>{srv.name} ({srv.transport})</option>
            ))}
          </select>
          <select className="os-select font-mono text-xs" value={activeToolName} onChange={(e) => setSelectedTool(e.target.value)}>
            {activeServer?.tools.map((t) => (
              <option key={t.name} value={t.name}>{t.name}</option>
            ))}
          </select>
          <button className="os-btn-primary" disabled={executeTool.isPending || !activeServer}>
            <Play size={14} /> {executeTool.isPending ? "Executing..." : "Execute MCP Tool"}
          </button>
          <textarea
            className="os-textarea font-mono text-xs md:col-span-3"
            rows={2}
            aria-label="Tool JSON arguments"
            value={argsJson}
            onChange={(e) => setArgsJson(e.target.value)}
            placeholder='{"query": "SQLite"}'
          />
        </form>

        {executeTool.isError && <p role="alert" className="text-xs text-[#f87171] m-0">{executeTool.error.message}</p>}
        {executeTool.data && (
          <div className="border-t border-[#1e2738] pt-3 flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs font-mono text-[#9aa7bd]">
              <StatusTag status={executeTool.data.ok ? "VERIFIED" : "FAILED"} />
              <span>{executeTool.data.serverName} · {executeTool.data.toolName} · {executeTool.data.durationMs} ms</span>
            </div>
            <pre className="text-xs font-mono bg-[#080c14] border border-[#1e2738] rounded p-3 overflow-auto max-h-72 text-[#dfe7f3] m-0">
              {executeTool.data.error
                ? executeTool.data.error
                : JSON.stringify(executeTool.data.output, null, 2)}
            </pre>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        <section className="lg:col-span-2 os-surface flex flex-col gap-3">
          <h2 className="text-base font-semibold text-[#edf2f9] m-0">Registered MCP Servers</h2>
          <div className="divide-y divide-[#1e2738]">
            {serversQuery.data?.map((srv) => (
              <article key={srv.id} className="py-3.5 flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#edf2f9] m-0">{srv.name}</h3>
                    <div className="text-xs font-mono text-[#9aa7bd]">
                      {srv.category} · {srv.transport} · scopes: {srv.scopes.join(", ")} · {srv.invocationCount} calls
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusTag status={srv.status} />
                    {srv.category === "custom" &&
                      (confirmDeleteServerId === srv.id ? (
                        <div className="flex items-center gap-1.5">
                          <button type="button" className="os-btn-danger text-xs py-1 px-2" onClick={() => deleteServer.mutate(srv.id)}>
                            Confirm
                          </button>
                          <button type="button" className="os-btn-secondary text-xs py-1 px-2" onClick={() => setConfirmDeleteServerId(null)}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete ${srv.name}`}
                          className="os-btn-danger"
                          onClick={() => setConfirmDeleteServerId(srv.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      ))}
                  </div>
                </div>
                <div className="text-xs font-mono text-[#6c7a93]">
                  Tools: {srv.tools.map((t) => t.name).join(", ")} · Compatibility: {srv.compatibility.join(", ")}
                </div>
              </article>
            ))}
          </div>
        </section>

        <form
          className="os-surface flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            createServer.mutate();
          }}
        >
          <h2 className="text-base font-semibold text-[#edf2f9] m-0 flex items-center gap-2">
            <Plus size={16} /> Register Custom HTTPS MCP
          </h2>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Server Name<input className="os-input" value={srvName} onChange={(e) => setSrvName(e.target.value)} required /></label>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">HTTPS Endpoint<input type="url" className="os-input font-mono" value={srvEndpoint} onChange={(e) => setSrvEndpoint(e.target.value)} placeholder="https://mcp.example.com/rpc" required /></label>
          <label className="text-xs text-[#9aa7bd] flex flex-col gap-1">Primary Tool Name<input className="os-input font-mono" value={srvTool} onChange={(e) => setSrvTool(e.target.value)} /></label>
          <button className="os-btn-primary" disabled={createServer.isPending}>Register MCP Server</button>
          {createServer.isError && <p role="alert" className="text-xs text-[#f87171] m-0">{createServer.error.message}</p>}
        </form>
      </div>
    </div>
  );
}
