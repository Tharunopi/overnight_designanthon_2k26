import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Info,
  XCircle,
} from "lucide-react";

const STATUS_STYLE: Record<string, string> = {
  APPROVED: "bg-emerald-500/15 text-emerald-900 border-emerald-500/30 shadow-[0_2px_10px_-3px_rgba(16,185,129,0.3)]",
  SETTLED: "bg-emerald-500/15 text-emerald-900 border-emerald-500/30",
  REJECTED: "bg-rose-500/15 text-rose-900 border-rose-500/30 shadow-[0_2px_10px_-3px_rgba(244,63,94,0.28)]",
  INFORMATION_REQUIRED: "bg-amber-500/15 text-amber-950 border-amber-500/35",
  HOSPITAL_RESPONSE_PENDING: "bg-amber-500/15 text-amber-950 border-amber-500/35",
  READY_FOR_REVIEW: "bg-sky-500/15 text-sky-900 border-sky-500/30",
  UNDER_REVIEW: "bg-indigo-500/15 text-indigo-900 border-indigo-500/30",
  DRAFT: "bg-slate-500/10 text-slate-700 border-slate-400/30",
  DOCUMENTS_UPLOADED: "bg-cyan-500/15 text-cyan-900 border-cyan-500/30",
  PASS: "bg-emerald-500/15 text-emerald-900 border-emerald-500/30",
  FAIL: "bg-rose-500/15 text-rose-900 border-rose-500/30",
  WARNING: "bg-amber-500/15 text-amber-950 border-amber-500/35",
  UNKNOWN: "bg-violet-500/15 text-violet-900 border-violet-500/30",
  HIGH: "bg-rose-500/15 text-rose-900 border-rose-500/30",
  MEDIUM: "bg-amber-500/15 text-amber-950 border-amber-500/35",
  LOW: "bg-slate-500/10 text-slate-700 border-slate-400/30",
  POSSIBLE_APPROVAL: "bg-emerald-500/15 text-emerald-900 border-emerald-500/30",
  POSSIBLE_REJECTION: "bg-rose-500/15 text-rose-900 border-rose-500/30",
  QUERY_REQUIRED: "bg-amber-500/15 text-amber-950 border-amber-500/35",
};

export const StatusBadge: React.FC<{ value: string; className?: string }> = ({
  value,
  className = "",
}) => {
  const style = STATUS_STYLE[value] || "bg-slate-500/10 text-slate-700 border-slate-300/60";
  const Icon =
    value === "PASS" || value === "APPROVED" || value === "POSSIBLE_APPROVAL"
      ? CheckCircle2
      : value === "FAIL" || value === "REJECTED" || value === "HIGH" || value === "POSSIBLE_REJECTION"
      ? XCircle
      : value === "UNKNOWN"
      ? HelpCircle
      : value.includes("PENDING") || value.includes("REQUIRED") || value === "WARNING" || value === "MEDIUM"
      ? AlertTriangle
      : Clock;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border backdrop-blur-md px-2.5 py-0.5 text-[11px] font-bold tracking-wide transition-transform duration-200 hover:scale-[1.03] ${style} ${className}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{value.replace(/_/g, " ")}</span>
    </span>
  );
};

export const ConfidenceMeter: React.FC<{
  label: string;
  value: number | null | undefined;
  tooltip: string;
  invertRisk?: boolean;
}> = ({ label, value, tooltip, invertRisk = false }) => {
  const pct = value !== null && value !== undefined ? Math.round(value * 100) : 0;
  const barColor = invertRisk
    ? pct >= 35
      ? "from-rose-500 to-red-600"
      : pct >= 15
      ? "from-amber-400 to-orange-500"
      : "from-emerald-400 to-teal-600"
    : pct >= 80
    ? "from-emerald-400 to-teal-600"
    : pct >= 60
    ? "from-amber-400 to-orange-500"
    : "from-rose-500 to-red-600";

  return (
    <div className="group rounded-xl bg-white/55 border border-white/80 p-3 space-y-1.5 transition-all duration-200 hover:bg-white/85 hover:border-teal-500/30 hover:shadow-sm">
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700" title={tooltip}>
          {label}
          <Info className="h-3.5 w-3.5 text-slate-400 group-hover:text-teal-600 transition-colors" aria-label={tooltip} />
        </span>
        <span className="font-mono font-bold text-slate-900">{pct}%</span>
      </div>
      <div
        className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80 p-[1px]"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full bg-gradient-to-r ${barColor} transition-all duration-500 ease-out`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};
