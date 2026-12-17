export function StatusTag({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  let classes = "border-[#2d3950] text-[#9aa7bd] bg-[#141c2c]";
  if (
    [
      "READY",
      "RUNNING",
      "AVAILABLE",
      "COMPLETED",
      "OPTIMAL",
      "VERIFIED",
      "CLEAN",
      "CLOSED",
      "LOW",
      "COMPLETE",
      "CONTINUE",
      "CONNECTED",
      "FUNCTIONAL",
      "HEALTHY"
    ].includes(normalized)
  ) {
    classes = "border-[#166534] text-[#4ade80] bg-[#0d2217]";
  } else if (
    [
      "PREPARING",
      "DOWNLOADING",
      "PAUSED",
      "COMPATIBLE",
      "QUEUED",
      "PENDING",
      "IDLE",
      "SUSPICIOUS",
      "TRIAGE",
      "CONTAINMENT",
      "ERADICATION",
      "RECOVERY",
      "MEDIUM",
      "NEW",
      "PLANNING",
      "REVISED",
      "REPLAN",
      "DOWNLOADABLE",
      "PARTIAL",
      "KEY_MISSING",
      "UNCONFIGURED"
    ].includes(normalized)
  ) {
    classes = "border-[#92400e] text-[#fbbf24] bg-[#211708]";
  } else if (
    [
      "DISCONNECTED",
      "FAILED",
      "CANCELLED",
      "UNAVAILABLE",
      "OFFLINE",
      "ERROR",
      "HIGH_RISK",
      "HIGH",
      "CRITICAL",
      "DEGRADED"
    ].includes(normalized)
  ) {
    classes = "border-[#7f1d1d] text-[#f87171] bg-[#260e12]";
  }

  return (
    <span className={`inline-block font-mono text-[11px] font-medium px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${classes}`}>
      {status}
    </span>
  );
}
