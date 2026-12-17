import { useEffect, useState } from "react";
import type { OsEventEnvelope } from "@genai-sandwich/contracts";

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers }
  });
  if (!response.ok) {
    const text = await response.text();
    let message = text || `HTTP ${response.status}`;
    try {
      const parsed = JSON.parse(text) as { message?: string; statusMessage?: string };
      if (parsed.statusMessage) message = parsed.statusMessage;
      else if (parsed.message) message = parsed.message;
    } catch {
      // Keep raw error text
    }
    throw new Error(message);
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

export async function downloadWorkspaceBundle(
  format: "json" | "zip",
  workspaceSessions: unknown[]
): Promise<string> {
  const response = await fetch("/api/export/bundle", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      format,
      workspaceSessions,
      includeAgentTasks: true,
      includeWorkflowRuns: true,
      includeMoeRuns: true,
      includeWebSearches: true
    })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `Export failed (HTTP ${response.status})`);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename="([a-zA-Z0-9._-]+)"/);
  const fallbackName = `genai-sandwich-workspace-${new Date().toISOString().slice(0, 10)}.${format}`;
  const filename = match?.[1] ?? fallbackName;

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function useOsEventStream(maxEvents = 25) {
  const [events, setEvents] = useState<OsEventEnvelope[]>([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const source = new EventSource("/api/events/stream");
    source.addEventListener("connected", () => {
      setConnected(true);
    });
    source.onerror = () => {
      setConnected(false);
    };

    const eventNames = [
      "model.downloaded",
      "model.launched",
      "model.stopped",
      "agent.task.finished",
      "workflow.run.started",
      "workflow.step.completed",
      "workflow.run.completed",
      "orchestrator.loop.started",
      "orchestrator.loop.step",
      "orchestrator.reflection.logged",
      "orchestrator.loop.completed",
      "web.search.completed",
      "webhook.sandbox.simulated",
      "databases.probed",
      "health.matrix.probed",
      "workspace.bundle.exported",
      "mcp.tool.executed",
      "gateway.dispatched",
      "knowledge.ingested",
      "moe.team.completed",
      "forge.blueprint.generated",
      "forge.blueprint.deployed",
      "forge.rl.step",
      "forge.rl.completed",
      "webrtp.peer.joined",
      "webrtp.adaptive.adjusted",
      "webrtp.peer.left",
      "defense.artifact.scanned",
      "webhook.ping",
      "inbound.default",
      "inbound.github"
    ];

    const handler = (evt: MessageEvent) => {
      try {
        const parsed = JSON.parse(evt.data) as OsEventEnvelope;
        setEvents((prev) => [parsed, ...prev].slice(0, maxEvents));
      } catch {
        // Ignore malformed SSE frame
      }
    };

    for (const name of eventNames) {
      source.addEventListener(name, handler);
    }

    return () => {
      source.close();
    };
  }, [maxEvents]);

  return { events, connected };
}
