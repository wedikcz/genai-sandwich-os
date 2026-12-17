import { useMemo, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  DatabaseConnectorRecord,
  DatabaseTableInfo,
  KnowledgeDocumentRecord,
  KnowledgeSearchResult,
  MemoryDomain,
  MemoryEntryRecord,
  VectorChunkPoint,
  VectorIndexSnapshot
} from "@genai-sandwich/contracts";
import { Compass, Database, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { StatusTag } from "../components/StatusTag";
import { ThemeSwitcher } from "../components/ThemeSwitcher";

export function KnowledgeMemoryDbPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"knowledge" | "memory" | "databases">("knowledge");

  // Knowledge state
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [search, setSearch] = useState("");
  const [searchMode, setSearchMode] = useState<"hybrid" | "fts5">("hybrid");
  const [confirmDocId, setConfirmDocId] = useState<string | null>(null);
  const [selectedChunkId, setSelectedChunkId] = useState<string | null>(null);

  // Memory state
  const [memDomainFilter, setMemDomainFilter] = useState<MemoryDomain | "all">("all");
  const [memDomain, setMemDomain] = useState<MemoryDomain>("semantic");
  const [memKey, setMemKey] = useState("");
  const [memContent, setMemContent] = useState("");
  const [memImportance, setMemImportance] = useState(0.8);
  const [confirmMemoryId, setConfirmMemoryId] = useState<string | null>(null);

  // Databases state
  const [selectedTable, setSelectedTable] = useState("agents");

  const docsQuery = useQuery({
    queryKey: ["documents"],
    queryFn: () => api<KnowledgeDocumentRecord[]>("/api/knowledge/documents")
  });
  const searchQuery = useQuery({
    queryKey: ["knowledge-search", search, searchMode],
    queryFn: async () => {
      const res = await api<KnowledgeSearchResult[]>(
        `/api/knowledge/search?q=${encodeURIComponent(search)}&mode=${searchMode}`
      );
      void queryClient.invalidateQueries({ queryKey: ["vector-index"] });
      return res;
    },
    enabled: search.trim().length > 1
  });
  const vectorIndexQuery = useQuery({
    queryKey: ["vector-index", search.trim()],
    queryFn: () =>
      api<VectorIndexSnapshot>(
        search.trim().length > 1
          ? `/api/knowledge/vector-index?q=${encodeURIComponent(search.trim())}`
          : "/api/knowledge/vector-index"
      ),
    enabled: tab === "knowledge"
  });
  const memoryQuery = useQuery({
    queryKey: ["memory", memDomainFilter],
    queryFn: () => api<MemoryEntryRecord[]>(memDomainFilter === "all" ? "/api/memory" : `/api/memory?domain=${memDomainFilter}`)
  });
  const dbQuery = useQuery({
    queryKey: ["databases"],
    queryFn: () => api<{ connectors: DatabaseConnectorRecord[]; tables: DatabaseTableInfo[] }>("/api/databases")
  });
  const previewQuery = useQuery({
    queryKey: ["db-preview", selectedTable],
    queryFn: () =>
      api<{ table: string; columns: string[]; rows: Record<string, unknown>[] }>(
        `/api/databases/tables/${encodeURIComponent(selectedTable)}/preview`
      ),
    enabled: tab === "databases" && Boolean(selectedTable)
  });

  const createDoc = useMutation({
    mutationFn: () =>
      api("/api/knowledge/documents", {
        method: "POST",
        body: JSON.stringify({ title, content, source: "local-ui", mimeType: "text/plain" })
      }),
    onSuccess: () => {
      setTitle("");
      setContent("");
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      queryClient.invalidateQueries({ queryKey: ["vector-index"] });
      queryClient.invalidateQueries({ queryKey: ["databases"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const deleteDoc = useMutation({
    mutationFn: (id: string) => api(`/api/knowledge/documents/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDocId(null);
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      queryClient.invalidateQueries({ queryKey: ["vector-index"] });
      queryClient.invalidateQueries({ queryKey: ["knowledge-search"] });
      queryClient.invalidateQueries({ queryKey: ["databases"] });
    }
  });

  const createMemory = useMutation({
    mutationFn: () =>
      api<MemoryEntryRecord>("/api/memory", {
        method: "POST",
        body: JSON.stringify({ domain: memDomain, key: memKey, content: memContent, importance: memImportance })
      }),
    onSuccess: () => {
      setMemKey("");
      setMemContent("");
      queryClient.invalidateQueries({ queryKey: ["memory"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const deleteMemory = useMutation({
    mutationFn: (id: string) => api(`/api/memory/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmMemoryId(null);
      queryClient.invalidateQueries({ queryKey: ["memory"] });
    }
  });

  const probeDatabases = useMutation({
    mutationFn: () =>
      api<{ connectors: DatabaseConnectorRecord[]; tables: DatabaseTableInfo[] }>("/api/databases/probe", {
        method: "POST"
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["databases"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    }
  });

  const handleKnowledgeFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!title.trim()) setTitle(file.name);
    const text = await file.text();
    setContent(text.slice(0, 1_500_000));
  };

  const vectorPoints = useMemo(() => vectorIndexQuery.data?.points ?? [], [vectorIndexQuery.data?.points]);
  const selectedChunk: VectorChunkPoint | null = useMemo(() => {
    if (!vectorPoints.length) return null;
    if (selectedChunkId) {
      const found = vectorPoints.find((p) => p.chunkId === selectedChunkId);
      if (found) return found;
    }
    const topMatch = vectorPoints
      .filter((p) => (p.similarity ?? 0) > 0)
      .sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0))[0];
    return topMatch ?? vectorPoints[0] ?? null;
  }, [vectorPoints, selectedChunkId]);

  const topSimilarityId = useMemo(() => {
    let bestId: string | null = null;
    let bestScore = 0;
    for (const pt of vectorPoints) {
      if ((pt.similarity ?? 0) > bestScore) {
        bestScore = pt.similarity ?? 0;
        bestId = pt.chunkId;
      }
    }
    return bestId;
  }, [vectorPoints]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--text-muted)] mb-1">
            FTS5 Recall · Semantic Vector Indexing Visualizer · Memory Governance · All-Databases
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] m-0">Knowledge, Memory & Databases</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[var(--bg-chrome)] border border-[var(--border-hairline)] rounded-lg">
            <button
              type="button"
              onClick={() => setTab("knowledge")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer ${
                tab === "knowledge" ? "bg-[var(--bg-active)] text-[var(--text-primary)]" : "bg-transparent text-[var(--text-secondary)]"
              }`}
            >
              Knowledge & Vector DB ({docsQuery.data?.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setTab("memory")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer ${
                tab === "memory" ? "bg-[var(--bg-active)] text-[var(--text-primary)]" : "bg-transparent text-[var(--text-secondary)]"
              }`}
            >
              Memory Domains ({memoryQuery.data?.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setTab("databases")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border-0 cursor-pointer ${
                tab === "databases" ? "bg-[var(--bg-active)] text-[var(--text-primary)]" : "bg-transparent text-[var(--text-secondary)]"
              }`}
            >
              All-Databases ({dbQuery.data?.tables.length ?? 0} tables)
            </button>
          </div>
          <ThemeSwitcher compact />
        </div>
      </div>

      {tab === "knowledge" && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <form
              className="os-surface flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                createDoc.mutate();
              }}
            >
              <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">Ingest Local Document</h2>
              <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
                Title
                <input className="os-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
              </label>
              <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
                Upload Text / Markdown / JSON / Log File (optional)
                <input
                  type="file"
                  accept=".txt,.md,.json,.csv,.log,.yaml,.yml"
                  className="os-input text-xs"
                  onChange={handleKnowledgeFileUpload}
                />
              </label>
              <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
                Content
                <textarea className="os-textarea" rows={5} value={content} onChange={(e) => setContent(e.target.value)} required />
              </label>
              <button className="os-btn-primary self-start" disabled={createDoc.isPending || !title || !content}>
                {createDoc.isPending ? "Ingesting..." : "Ingest & Index FTS5"}
              </button>
              {createDoc.isError && <p role="alert" className="text-xs text-[#f87171] m-0">{createDoc.error.message}</p>}
            </form>

            <section className="os-surface flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">Hybrid Vector & FTS5 Recall</h2>
                <select
                  aria-label="Knowledge search mode"
                  className="os-select w-auto text-xs py-1"
                  value={searchMode}
                  onChange={(e) => setSearchMode(e.target.value as "hybrid" | "fts5")}
                >
                  <option value="hybrid">Hybrid Vector + FTS5</option>
                  <option value="fts5">Exact FTS5 Only</option>
                </select>
              </div>
              <input
                aria-label="Search knowledge"
                className="os-input"
                placeholder="Search indexed chunks via FTS5 & cosine vector similarity..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="divide-y divide-[var(--border-hairline)]">
                {search.trim().length > 1 &&
                  searchQuery.data?.map((item) => (
                    <article key={item.documentId} className="py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-medium text-[var(--text-primary)]">{item.title}</div>
                        <span className="font-mono text-[11px] text-[var(--accent-primary)] tabular-nums">
                          {item.matchMode ?? "fts5"}
                          {item.score !== undefined ? ` · ${item.score}` : ""}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-0">{item.excerpt}</p>
                    </article>
                  ))}
                {search.trim().length > 1 && searchQuery.data?.length === 0 && (
                  <p className="text-xs text-[var(--text-muted)] py-3 m-0">No FTS5 or vector chunk matches found.</p>
                )}
              </div>
            </section>
          </div>

          {/* Semantic Vector Indexing Visualizer + Live Similarity Search Statistics */}
          <section className="os-surface flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)] m-0 flex items-center gap-2">
                  <Compass size={16} className="text-[var(--accent-primary)]" /> Semantic Vector Indexing Visualizer
                </h2>
                <p className="text-xs text-[var(--text-muted)] m-0 mt-0.5">
                  Deterministic 2D semantic chunk projection, TF-vector L2 norms, and live cosine similarity heat scoring.
                </p>
              </div>
              <button
                type="button"
                className="os-btn-secondary text-xs py-1.5 px-3"
                onClick={() => vectorIndexQuery.refetch()}
              >
                <RefreshCw size={12} /> Refresh Index Snapshot
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              {[
                { label: "Indexed Chunks", value: vectorIndexQuery.data?.totalChunks ?? 0 },
                { label: "Vocabulary Terms", value: vectorIndexQuery.data?.vocabularySize ?? 0 },
                { label: "Avg Chunk Tokens", value: vectorIndexQuery.data?.avgChunkTokens ?? 0 },
                {
                  label: "Total Searches",
                  value: `${vectorIndexQuery.data?.stats.totalSearches ?? 0} (${vectorIndexQuery.data?.stats.hybridSearches ?? 0}H/${vectorIndexQuery.data?.stats.fts5Searches ?? 0}F)`
                },
                { label: "Avg Search Latency", value: `${vectorIndexQuery.data?.stats.avgLatencyMs ?? 0} ms` },
                { label: "Avg Top Cosine", value: vectorIndexQuery.data?.stats.avgTopScore ?? 0 }
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg p-3 flex flex-col gap-0.5"
                >
                  <span className="text-[11px] text-[var(--text-muted)]">{stat.label}</span>
                  <span className="text-sm font-mono font-semibold tabular-nums text-[var(--text-primary)]">{stat.value}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-7 bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>
                    2D Semantic Cluster Map ({vectorPoints.length} chunk vectors
                    {vectorIndexQuery.data?.query ? ` · highlighted for "${vectorIndexQuery.data.query}"` : ""})
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    Index compute {vectorIndexQuery.data?.queryLatencyMs ?? 0} ms
                  </span>
                </div>

                <svg
                  viewBox="0 0 600 280"
                  className="w-full h-64 block"
                  role="img"
                  aria-label="2D Semantic Vector Index Scatter Projection"
                >
                  {/* Semantic Quadrant Guides */}
                  <line x1="300" y1="14" x2="300" y2="266" stroke="var(--border-hairline)" strokeDasharray="4 4" />
                  <line x1="16" y1="140" x2="584" y2="140" stroke="var(--border-hairline)" strokeDasharray="4 4" />
                  <rect x="16" y="14" width="568" height="252" fill="none" stroke="var(--border-hairline)" rx="6" />
                  <text x="24" y="28" fill="var(--text-muted)" fontSize="9" fontFamily="JetBrains Mono, monospace">
                    Semantic Vector Space (Normalized TF Projection)
                  </text>

                  {vectorPoints.map((pt) => {
                    const cx = 24 + (pt.x / 100) * 552;
                    const cy = 24 + ((100 - pt.y) / 100) * 232;
                    const sim = pt.similarity ?? 0;
                    const isSelected = selectedChunk?.chunkId === pt.chunkId;
                    const isTop = topSimilarityId === pt.chunkId && sim > 0;
                    const radius = sim > 0 ? 5.5 + sim * 6.5 : 4.5;
                    const fill = sim > 0 ? "var(--accent-primary)" : isSelected ? "#38bdf8" : "var(--text-muted)";

                    return (
                      <g
                        key={pt.chunkId}
                        onClick={() => setSelectedChunkId(pt.chunkId)}
                        className="cursor-pointer"
                      >
                        {isTop && (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={radius + 5}
                            fill="none"
                            stroke="var(--accent-primary)"
                            strokeWidth="1.4"
                            strokeDasharray="3 2"
                          />
                        )}
                        {isSelected && (
                          <circle cx={cx} cy={cy} r={radius + 3} fill="none" stroke="#38bdf8" strokeWidth="1.5" />
                        )}
                        <circle cx={cx} cy={cy} r={radius} fill={fill} opacity={sim > 0 ? 0.95 : 0.6} />
                      </g>
                    );
                  })}
                </svg>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <span>Click any vector node to inspect its chunk norm, top lexical dimensions, and cosine score.</span>
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-primary)] inline-block" /> Query Match
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-[var(--text-muted)] inline-block" /> Indexed Chunk
                    </span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 flex flex-col gap-3">
                <div className="bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                      <Sparkles size={13} className="text-[var(--accent-primary)]" /> Chunk Vector Inspector
                    </span>
                    {selectedChunk && (
                      <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                        Chunk #{selectedChunk.chunkIndex} · L2={selectedChunk.l2Norm}
                      </span>
                    )}
                  </div>
                  {selectedChunk ? (
                    <>
                      <div className="text-sm font-medium text-[var(--text-primary)]">{selectedChunk.title}</div>
                      <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">{selectedChunk.excerpt}</p>
                      <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums pt-1">
                        <div>
                          <span className="text-[var(--text-muted)] block text-[10px]">Coords</span>
                          <span className="text-[var(--text-primary)]">({selectedChunk.x}, {selectedChunk.y})</span>
                        </div>
                        <div>
                          <span className="text-[var(--text-muted)] block text-[10px]">Terms</span>
                          <span className="text-[var(--text-primary)]">{selectedChunk.termCount}</span>
                        </div>
                        <div>
                          <span className="text-[var(--text-muted)] block text-[10px]">Cosine Sim</span>
                          <span className="text-[var(--accent-primary)]">
                            {selectedChunk.similarity !== null ? selectedChunk.similarity : "—"}
                          </span>
                        </div>
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                        Top dimensions: {selectedChunk.topTerms.join(", ") || "—"}
                      </div>
                      {selectedChunk.matchedTerms.length > 0 && (
                        <div className="text-[11px] font-mono text-[var(--accent-primary)]">
                          Matched query terms: {selectedChunk.matchedTerms.join(", ")}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-[var(--text-muted)] m-0">Ingest a document above to generate semantic chunk vectors.</p>
                  )}
                </div>

                <div className="bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-lg p-3 flex flex-col gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">Live Similarity Search Statistics</span>
                  <div className="max-h-40 overflow-y-auto">
                    <table className="os-table text-xs">
                      <thead>
                        <tr><th>Query</th><th>Mode</th><th className="text-right">Top</th><th className="text-right">Time</th></tr>
                      </thead>
                      <tbody>
                        {(vectorIndexQuery.data?.recentSearches ?? []).length === 0 && (
                          <tr>
                            <td colSpan={4} className="text-center text-[var(--text-muted)] py-3">
                              Run a search above to record live similarity telemetry.
                            </td>
                          </tr>
                        )}
                        {vectorIndexQuery.data?.recentSearches.map((item) => (
                          <tr key={item.id}>
                            <td className="font-mono max-w-[140px] truncate text-[var(--text-primary)]">{item.query}</td>
                            <td className="font-mono">{item.mode}</td>
                            <td className="text-right font-mono tabular-nums text-[var(--accent-primary)]">{item.topScore}</td>
                            <td className="text-right font-mono tabular-nums">{item.latencyMs}ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="os-surface flex flex-col gap-3">
            <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">Indexed Documents</h2>
            <div className="divide-y divide-[var(--border-hairline)]">
              {docsQuery.data?.length === 0 && <p className="text-xs text-[var(--text-muted)] py-3 m-0">No documents ingested yet.</p>}
              {docsQuery.data?.map((doc) => (
                <div key={doc.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">{doc.title}</div>
                    <div className="text-xs font-mono text-[var(--text-muted)]">
                      {doc.chunk_count} chunks · sha256:{doc.content_hash.slice(0, 12)} · {doc.source}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {confirmDocId === doc.id ? (
                      <>
                        <button type="button" className="os-btn-danger" onClick={() => deleteDoc.mutate(doc.id)}>Confirm Delete</button>
                        <button type="button" className="os-btn-secondary text-xs py-1 px-2" onClick={() => setConfirmDocId(null)}>Cancel</button>
                      </>
                    ) : (
                      <button type="button" aria-label={`Delete ${doc.title}`} className="os-btn-danger" onClick={() => setConfirmDocId(doc.id)}>
                        <Trash2 size={13} /> Delete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === "memory" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          <section className="lg:col-span-2 os-surface flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">Governed Memory Entries</h2>
              <select
                className="os-select w-auto"
                value={memDomainFilter}
                onChange={(e) => setMemDomainFilter(e.target.value as typeof memDomainFilter)}
              >
                <option value="all">All domains</option>
                <option value="working">working</option>
                <option value="episodic">episodic</option>
                <option value="semantic">semantic</option>
                <option value="procedural">procedural</option>
              </select>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {memoryQuery.data?.map((entry) => (
                <article key={entry.id} className="py-3 flex flex-wrap items-start justify-between gap-2">
                  <div className="flex-1 min-w-[220px]">
                    <div className="text-xs font-mono text-[var(--text-secondary)]">
                      {entry.domain} · importance {entry.importance} · {entry.key}
                    </div>
                    <p className="text-sm text-[var(--text-primary)] mt-1 mb-0">{entry.content}</p>
                  </div>
                  {confirmMemoryId === entry.id ? (
                    <div className="flex items-center gap-1.5">
                      <button type="button" className="os-btn-danger text-xs py-1 px-2" onClick={() => deleteMemory.mutate(entry.id)}>
                        Confirm
                      </button>
                      <button type="button" className="os-btn-secondary text-xs py-1 px-2" onClick={() => setConfirmMemoryId(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Delete memory ${entry.key}`}
                      className="os-btn-danger"
                      onClick={() => setConfirmMemoryId(entry.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </article>
              ))}
            </div>
          </section>

          <form
            className="os-surface flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              createMemory.mutate();
            }}
          >
            <h2 className="text-base font-semibold text-[var(--text-primary)] m-0 flex items-center gap-2"><Plus size={16} /> Store Memory</h2>
            <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
              Domain
              <select className="os-select" value={memDomain} onChange={(e) => setMemDomain(e.target.value as MemoryDomain)}>
                <option value="semantic">semantic</option>
                <option value="procedural">procedural</option>
                <option value="episodic">episodic</option>
                <option value="working">working</option>
              </select>
            </label>
            <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
              Memory Key
              <input
                className="os-input font-mono"
                value={memKey}
                onChange={(e) => setMemKey(e.target.value)}
                placeholder="e.g. policy.deploy.target"
                required
              />
            </label>
            <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
              Content
              <textarea className="os-textarea" rows={4} value={memContent} onChange={(e) => setMemContent(e.target.value)} required />
            </label>
            <label className="text-xs text-[var(--text-secondary)] flex flex-col gap-1">
              Importance (0-1)
              <input
                type="number"
                min="0"
                max="1"
                step="0.05"
                className="os-input font-mono"
                value={memImportance}
                onChange={(e) => setMemImportance(Number(e.target.value))}
              />
            </label>
            <button className="os-btn-primary" disabled={createMemory.isPending}>Persist Memory</button>
          </form>
        </div>
      )}

      {tab === "databases" && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[var(--text-secondary)]">
              Live connectors across SQLite Core, FTS5, Hybrid Vector Index, Governed KV, and LanceDB.
            </span>
            <button
              type="button"
              className="os-btn-secondary text-xs py-1.5 px-3"
              disabled={probeDatabases.isPending}
              onClick={() => probeDatabases.mutate()}
            >
              <RefreshCw size={13} /> {probeDatabases.isPending ? "Probing..." : "Probe All Connectors"}
            </button>
          </div>
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {dbQuery.data?.connectors.map((conn) => (
              <article key={conn.id} className="os-surface flex flex-col gap-2 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] m-0 flex items-center gap-2"><Database size={14} /> {conn.name}</h3>
                  <StatusTag status={conn.status} />
                </div>
                <p className="text-xs text-[var(--text-secondary)] m-0">{conn.role}</p>
                <div className="text-xs font-mono text-[var(--text-muted)]">
                  {conn.engine} · {conn.dsnMasked}
                </div>
                <div className="text-xs font-mono text-[var(--text-secondary)] tabular-nums">
                  {Object.entries(conn.stats).map(([k, v]) => `${k}: ${v}`).join(" · ")}
                </div>
              </article>
            ))}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <section className="os-surface flex flex-col gap-2">
              <h2 className="text-base font-semibold text-[var(--text-primary)] m-0">SQLite Tables</h2>
              <div className="divide-y divide-[var(--border-hairline)]">
                {dbQuery.data?.tables.map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => setSelectedTable(t.name)}
                    className={`w-full text-left py-2.5 px-2.5 rounded border-0 cursor-pointer flex items-center justify-between ${
                      selectedTable === t.name ? "bg-[var(--bg-active)] text-[var(--text-primary)]" : "bg-transparent text-[var(--text-secondary)]"
                    }`}
                  >
                    <span className="font-mono text-xs">{t.name}</span>
                    <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{t.rowCount} rows</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="lg:col-span-2 os-surface flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--text-primary)] m-0 font-mono">Table Preview: {selectedTable}</h2>
                <span className="text-xs font-mono text-[var(--text-muted)]">{previewQuery.data?.rows.length ?? 0} rows shown (read-only)</span>
              </div>
              <div className="overflow-x-auto">
                <table className="os-table">
                  <thead>
                    <tr>
                      {previewQuery.data?.columns.map((col) => <th key={col} className="font-mono">{col}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {previewQuery.data?.rows.length === 0 && (
                      <tr><td colSpan={Math.max(1, previewQuery.data?.columns.length ?? 1)} className="text-center py-4 text-[var(--text-muted)]">Table is empty.</td></tr>
                    )}
                    {previewQuery.data?.rows.map((row, idx) => (
                      <tr key={idx}>
                        {previewQuery.data!.columns.map((col) => (
                          <td key={col} className="font-mono text-xs max-w-[220px] truncate">
                            {row[col] === null ? "NULL" : String(row[col])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
