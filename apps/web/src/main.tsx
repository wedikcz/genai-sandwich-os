import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, Outlet, RouterProvider, Link } from "@tanstack/react-router";
import "./styles.css";

const queryClient = new QueryClient();

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers }
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `HTTP ${response.status}`);
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

type StatusCard = { name: string; status: string; detail: string };

function StatusBadge({ status }: { status: string }) {
  const tone = status === "READY" ? "ready" : status === "UNKNOWN" || status === "PREPARING" ? "prepare" : "disconnected";
  return <span className={`badge ${tone}`}>{status}</span>;
}

function MissionControl() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["status"],
    queryFn: () => api<Record<string, StatusCard>>("/api/status")
  });

  return (
    <main>
      <header className="page-header">
        <div>
          <p className="eyebrow">GENAI SANDWICH OS</p>
          <h1>Mission Control</h1>
        </div>
        <StatusBadge status={error ? "DISCONNECTED" : isLoading ? "PREPARING" : "READY"} />
      </header>
      {error && <div className="alert">API unavailable: {(error as Error).message}</div>}
      <section className="grid">
        {data ? Object.values(data).map((card) => (
          <article className="card" key={card.name}>
            <div className="card-title"><h2>{card.name}</h2><StatusBadge status={card.status} /></div>
            <p>{card.detail}</p>
          </article>
        )) : !error && <article className="card"><div className="card-title"><h2>Runtime Status</h2><StatusBadge status="PREPARING" /></div><p>Loading local status...</p></article>}
      </section>
    </main>
  );
}

function Knowledge() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [search, setSearch] = useState("");
  const documents = useQuery({ queryKey: ["documents"], queryFn: () => api<any[]>("/api/knowledge/documents") });
  const results = useQuery({
    queryKey: ["knowledge-search", search],
    queryFn: () => api<any[]>(`/api/knowledge/search?q=${encodeURIComponent(search)}`),
    enabled: search.length > 1
  });
  const create = useMutation({
    mutationFn: () => api("/api/knowledge/documents", { method: "POST", body: JSON.stringify({ title, content, source: "local-ui", mimeType: "text/plain" }) }),
    onSuccess: () => { setTitle(""); setContent(""); queryClient.invalidateQueries({ queryKey: ["documents"] }); }
  });

  return (
    <main>
      <header className="page-header"><div><p className="eyebrow">LOCAL KNOWLEDGE</p><h1>Knowledge Center</h1></div></header>
      <section className="two-column">
        <form className="panel" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
          <h2>Ingest document</h2>
          <label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} required /></label>
          <label>Content<textarea rows={8} value={content} onChange={(event) => setContent(event.target.value)} required /></label>
          <button disabled={create.isPending || !title || !content}>{create.isPending ? "Ingesting..." : "Ingest locally"}</button>
        </form>
        <section className="panel">
          <h2>Recall</h2>
          <input aria-label="Search knowledge" placeholder="Search FTS5..." value={search} onChange={(event) => setSearch(event.target.value)} />
          <div className="list">
            {search.length > 1 && results.data?.map((item) => <article key={item.documentId}><strong>{item.title}</strong><p>{item.excerpt}</p></article>)}
            {search.length > 1 && results.data?.length === 0 && <p>No matches.</p>}
          </div>
        </section>
      </section>
      <section className="panel"><h2>Documents</h2><div className="list">
        {documents.data?.map((document) => <article key={document.id}><strong>{document.title}</strong><span>{document.chunk_count} chunks</span></article>)}
        {documents.data?.length === 0 && <p>No documents ingested.</p>}
      </div></section>
    </main>
  );
}

function Models() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [provider, setProvider] = useState("");
  const [license, setLicense] = useState("");
  const models = useQuery({ queryKey: ["models"], queryFn: () => api<any[]>("/api/models") });
  const create = useMutation({
    mutationFn: () => api("/api/models", { method: "POST", body: JSON.stringify({ name, provider, license, status: "UNKNOWN" }) }),
    onSuccess: () => { setName(""); setProvider(""); setLicense(""); queryClient.invalidateQueries({ queryKey: ["models"] }); queryClient.invalidateQueries({ queryKey: ["status"] }); }
  });

  return (
    <main>
      <header className="page-header"><div><p className="eyebrow">LOCAL REGISTRY</p><h1>Model Manager</h1></div></header>
      <section className="two-column">
        <form className="panel" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
          <h2>Register model</h2>
          <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <label>Provider<input value={provider} onChange={(event) => setProvider(event.target.value)} required /></label>
          <label>License<input value={license} onChange={(event) => setLicense(event.target.value)} required /></label>
          <button disabled={create.isPending}>Register</button>
        </form>
        <section className="panel"><h2>Registry</h2><div className="list">
          {models.data?.map((model) => <article key={model.id}><strong>{model.name}</strong><StatusBadge status={model.status} /><p>{model.provider} · {model.license}</p></article>)}
          {models.data?.length === 0 && <p>No models registered.</p>}
        </div></section>
      </section>
    </main>
  );
}

function Workflows() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const workflows = useQuery({ queryKey: ["workflows"], queryFn: () => api<any[]>("/api/workflows") });
  const runs = useQuery({ queryKey: ["runs"], queryFn: () => api<any[]>("/api/runs") });
  const create = useMutation({
    mutationFn: () => api("/api/workflows", { method: "POST", body: JSON.stringify({ name, steps: ["PLAN", "ROUTE", "EXECUTE", "VERIFY", "CRITIQUE", "REFINE", "FINALIZE"] }) }),
    onSuccess: () => { setName(""); queryClient.invalidateQueries({ queryKey: ["workflows"] }); }
  });
  const run = useMutation({
    mutationFn: (workflowId: string) => api("/api/runs", { method: "POST", body: JSON.stringify({ workflowId }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["runs"] })
  });
  return (
    <main>
      <header className="page-header"><div><p className="eyebrow">PRODUCTION ORCHESTRATOR</p><h1>Workflow Center</h1></div></header>
      <section className="two-column">
        <form className="panel" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
          <h2>Create workflow</h2>
          <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <button>Save workflow</button>
        </form>
        <section className="panel"><h2>Definitions</h2><div className="list">
          {workflows.data?.map((workflow) => <article key={workflow.id}><strong>{workflow.name}</strong><button className="small" onClick={() => run.mutate(workflow.id)}>Run</button></article>)}
          {workflows.data?.length === 0 && <p>No workflows defined.</p>}
        </div></section>
      </section>
      <section className="panel"><h2>Run audit</h2><div className="list">
        {runs.data?.map((run) => <article key={run.id}><strong>{run.workflow_name}</strong><StatusBadge status={run.state} /><span>{run.id.slice(0, 8)}</span></article>)}
        {runs.data?.length === 0 && <p>No runs.</p>}
      </div></section>
    </main>
  );
}

function RootLayout() {
  return (
    <div className="app-shell">
      <aside>
        <div className="brand">GS<span>OS</span></div>
        <nav>
          <Link to="/console">Mission Control</Link>
          <Link to="/knowledge">Knowledge</Link>
          <Link to="/models">Models</Link>
          <Link to="/workflows">Workflows</Link>
        </nav>
      </aside>
      <div className="content"><Outlet /></div>
    </div>
  );
}

const rootRoute = createRootRoute({ component: RootLayout });
const consoleRoute = createRoute({ getParentRoute: () => rootRoute, path: "/console", component: MissionControl });
const knowledgeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/knowledge", component: Knowledge });
const modelsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/models", component: Models });
const workflowsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/workflows", component: Workflows });
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: MissionControl });

const routeTree = rootRoute.addChildren([indexRoute, consoleRoute, knowledgeRoute, modelsRoute, workflowsRoute]);
const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register { router: typeof router }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>
  </StrictMode>
);
