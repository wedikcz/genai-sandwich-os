import { useState } from "react";
import { Archive, FileJson } from "lucide-react";
import { downloadWorkspaceBundle } from "../lib/api";
import { useWorkspaceStore } from "../lib/workspaceStore";

export function ExportBundleControls({ compact = false }: { compact?: boolean }) {
  const sessions = useWorkspaceStore((s) => s.sessions);
  const [busyFormat, setBusyFormat] = useState<"json" | "zip" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async (format: "json" | "zip") => {
    setBusyFormat(format);
    setNotice(null);
    setError(null);
    try {
      const filename = await downloadWorkspaceBundle(format, sessions);
      setNotice(`Exported ${filename}`);
      setTimeout(() => setNotice(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setBusyFormat(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={busyFormat !== null}
        onClick={() => handleExport("json")}
        className={`os-btn-secondary ${compact ? "py-1 px-2.5 text-xs" : "py-1.5 px-3 text-xs"}`}
        title="Export workspace session history, autonomous loops, and agent tasks as JSON"
      >
        <FileJson size={13} />
        {busyFormat === "json" ? "Exporting..." : "Export JSON"}
      </button>
      <button
        type="button"
        disabled={busyFormat !== null}
        onClick={() => handleExport("zip")}
        className={`os-btn-secondary ${compact ? "py-1 px-2.5 text-xs" : "py-1.5 px-3 text-xs"}`}
        title="Export entire workspace session history, autonomous loops, and health snapshot as ZIP archive"
      >
        <Archive size={13} />
        {busyFormat === "zip" ? "Packing ZIP..." : "Export ZIP"}
      </button>
      {notice && <span className="text-[11px] font-mono text-[#4ade80] whitespace-nowrap">{notice}</span>}
      {error && <span className="text-[11px] text-[#f87171] whitespace-nowrap">{error}</span>}
    </div>
  );
}
