import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, formatDateTime } from "../api/client";
import { SpotlightCard } from "../components/SpotlightCard";

interface GlobalAuditEvent {
  id: string;
  timestamp: string;
  actor_name: string;
  actor_role: string;
  event_type: string;
  claim_id: string | null;
  previous_state: string | null;
  new_state: string | null;
  reason: string;
}

export const AuditTrailPage: React.FC = () => {
  const [eventType, setEventType] = useState("");

  const auditQuery = useQuery({
    queryKey: ["global-audit", eventType],
    queryFn: () =>
      apiRequest<GlobalAuditEvent[]>(
        `/audit-events?limit=150${eventType ? `&event_type=${encodeURIComponent(eventType)}` : ""}`
      ),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Immutable Audit Trail</h1>
          <p className="text-sm text-slate-500">
            Append-only log of claim creations, document uploads, extractions, field corrections, overrides, and reviewer decisions.
          </p>
        </div>
        <select
          aria-label="Filter by event type"
          value={eventType}
          onChange={(e) => setEventType(e.target.value)}
          className="glass-input px-3 py-2 text-sm"
        >
          <option value="">All Event Types</option>
          <option value="CLAIM_CREATED">CLAIM_CREATED</option>
          <option value="DOCUMENT_UPLOADED">DOCUMENT_UPLOADED</option>
          <option value="EXTRACTION_COMPLETED">EXTRACTION_COMPLETED</option>
          <option value="RULE_AND_AI_EVALUATION">RULE_AND_AI_EVALUATION</option>
          <option value="FIELD_CORRECTED">FIELD_CORRECTED</option>
          <option value="STATUS_TRANSITION">STATUS_TRANSITION</option>
          <option value="REVIEWER_APPROVE">REVIEWER_APPROVE</option>
          <option value="REVIEWER_REJECT">REVIEWER_REJECT</option>
          <option value="REVIEWER_RAISE_QUERY">REVIEWER_RAISE_QUERY</option>
          <option value="AI_OVERRIDE">AI_OVERRIDE</option>
        </select>
      </div>

      <SpotlightCard interactive={false} className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200/60 text-xs">
          <thead className="bg-white/60 text-left font-bold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Event Type</th>
              <th className="px-4 py-3">State Change</th>
              <th className="px-4 py-3">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/40">
            {(auditQuery.data || []).map((ev) => (
              <tr key={ev.id} className="transition-colors hover:bg-white/80">
                <td className="px-4 py-2.5 whitespace-nowrap font-mono text-slate-500">{formatDateTime(ev.timestamp)}</td>
                <td className="px-4 py-2.5 font-semibold">{ev.actor_name} ({ev.actor_role})</td>
                <td className="px-4 py-2.5 font-mono font-bold text-teal-800">{ev.event_type}</td>
                <td className="px-4 py-2.5">{ev.previous_state ? `${ev.previous_state} → ` : ""}{ev.new_state || "—"}</td>
                <td className="px-4 py-2.5 text-slate-600">{ev.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </SpotlightCard>
    </div>
  );
};
