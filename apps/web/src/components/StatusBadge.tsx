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
  APPROVED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  SETTLED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  REJECTED: "bg-rose-50 text-rose-800 border-rose-200",
  INFORMATION_REQUIRED: "bg-amber-50 text-amber-800 border-amber-200",
  HOSPITAL_RESPONSE_PENDING: "bg-amber-50 text-amber-800 border-amber-200",
  READY_FOR_REVIEW: "bg-blue-50 text-blue-800 border-blue-200",
  UNDER_REVIEW: "bg-indigo-50 text-indigo-800 border-indigo-200",
  DRAFT: "bg-slate-100 text-slate-700 border-slate-300",
  DOCUMENTS_UPLOADED: "bg-sky-50 text-sky-800 border-sky-200",
  PASS: "bg-emerald-50 text-emerald-800 border-emerald-200",
  FAIL: "bg-rose-50 text-rose-800 border-rose-200",
  WARNING: "bg-amber-50 text-amber-800 border-amber-200",
  UNKNOWN: "bg-purple-50 text-purple-800 border-purple-200",
  HIGH: "bg-rose-50 text-rose-800 border-rose-200",
  MEDIUM: "bg-amber-50 text-amber-800 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-300",
  POSSIBLE_APPROVAL: "bg-emerald-50 text-emerald-800 border-emerald-200",
  POSSIBLE_REJECTION: "bg-rose-50 text-rose-800 border-rose-200",
  QUERY_REQUIRED: "bg-amber-50 text-amber-800 border-amber-200",
};

export const StatusBadge: React.FC<{ value: string; className?: string }> = ({
  value,
  className = "",
}) => {
  const style = STATUS_STYLE[value] || "bg-slate-100 text-slate-700 border-slate-200";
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
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style} ${className}`}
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
      ? "bg-rose-500"
      : pct >= 15
      ? "bg-amber-500"
      : "bg-emerald-500"
    : pct >= 80
    ? "bg-emerald-500"
    : pct >= 60
    ? "bg-amber-500"
    : "bg-rose-500";

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1 font-medium text-slate-700" title={tooltip}>
          {label}
          <Info className="h-3.5 w-3.5 text-slate-400" aria-label={tooltip} />
        </span>
        <span className="font-semibold text-slate-900">{pct}%</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};
