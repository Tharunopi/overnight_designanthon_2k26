import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiRequest, ClaimSummary, formatDateTime } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";

interface HospitalViewData {
  claim_number: string;
  status: string;
  current_owner: string;
  current_queue: string;
  pending_action: string;
  delay_reason: string | null;
  expected_next_step: string;
  documents_required: Array<{ item: string; why: string; action: string }>;
  queries: Array<{
    id: string;
    subject: string;
    question: string;
    status: string;
    response_text: string | null;
    created_at: string;
  }>;
  submission_history: Array<{
    from_status: string | null;
    to_status: string;
    owner_name: string;
    reason: string;
    created_at: string;
  }>;
}

export const HospitalStatusPage: React.FC = () => {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState("");
  const [responses, setResponses] = useState<Record<string, string>>({});

  const claimsQuery = useQuery({
    queryKey: ["hospital-claims"],
    queryFn: () => apiRequest<{ items: ClaimSummary[] }>("/claims?page_size=30"),
  });

  const activeId = selectedId || claimsQuery.data?.items[0]?.id || "";

  const viewQuery = useQuery({
    queryKey: ["hospital-view", activeId],
    queryFn: () => apiRequest<HospitalViewData>(`/claims/${activeId}/hospital-view`),
    enabled: Boolean(activeId),
  });

  const respondMutation = useMutation({
    mutationFn: ({ queryId, text }: { queryId: string; text: string }) =>
      apiRequest(`/claims/${activeId}/queries/${queryId}/respond`, {
        method: "POST",
        body: JSON.stringify({ response_text: text }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hospital-view", activeId] });
      qc.invalidateQueries({ queryKey: ["hospital-claims"] });
    },
  });

  const view = viewQuery.data;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hospital TPA Claim Portal</h1>
          <p className="text-sm text-slate-500">Track insurer ownership, respond to queries, and view required documents.</p>
        </div>
        <select
          aria-label="Select hospital claim"
          value={activeId}
          onChange={(e) => setSelectedId(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          {(claimsQuery.data?.items || []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.claim_number} — {c.patient_name}
            </option>
          ))}
        </select>
      </div>

      {view && (
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="font-mono text-lg font-bold text-brand-700">{view.claim_number}</span>
                <StatusBadge value={view.status} />
              </div>
              <Link to={`/claims/${activeId}`} className="text-xs font-semibold text-brand-700 hover:underline">
                Open Full Claim Packet &amp; Upload Docs →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-2">
              <div className="rounded-lg bg-slate-50 p-3 border">
                <div className="text-slate-500">Current Insurer Owner</div>
                <div className="font-semibold text-slate-900 mt-0.5">{view.current_owner}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 border">
                <div className="text-slate-500">Pending Action</div>
                <div className="font-semibold text-slate-900 mt-0.5">{view.pending_action}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 border">
                <div className="text-slate-500">Expected Next Step</div>
                <div className="font-semibold text-slate-900 mt-0.5">{view.expected_next_step}</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Required Documents</h2>
              {view.documents_required.length === 0 ? (
                <p className="text-xs text-slate-500">No missing documents flagged.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {view.documents_required.map((d) => (
                    <li key={d.item} className="rounded-lg bg-amber-50 border border-amber-200 p-3">
                      <div className="font-semibold text-amber-900">{d.item}</div>
                      <div className="text-amber-800 mt-0.5">{d.why}</div>
                      <div className="text-slate-700 mt-1">Action: {d.action}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {respondMutation.error && (
              <p className="text-xs text-rose-600 mb-2">
                {respondMutation.error instanceof Error ? respondMutation.error.message : "Failed to submit reply"}
              </p>
            )}
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Insurer Queries</h2>
              {view.queries.length === 0 ? (
                <p className="text-xs text-slate-500">No queries raised on this claim.</p>
              ) : (
                <div className="space-y-3">
                  {view.queries.map((q) => (
                    <div key={q.id} className="rounded-lg border border-slate-200 p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">{q.subject}</span>
                        <StatusBadge value={q.status} />
                      </div>
                      <p className="text-slate-700">{q.question}</p>
                      {q.response_text ? (
                        <div className="rounded bg-emerald-50 border border-emerald-200 p-2 text-emerald-900">
                          <strong>Hospital Response:</strong> {q.response_text}
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <input
                            value={responses[q.id] || ""}
                            onChange={(e) => setResponses((prev) => ({ ...prev, [q.id]: e.target.value }))}
                            placeholder="Enter response for insurer reviewer..."
                            className="flex-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              respondMutation.mutate({ queryId: q.id, text: responses[q.id] || "" })
                            }
                            disabled={!(responses[q.id] || "").trim() || respondMutation.isPending}
                            className="rounded bg-brand-600 text-white px-3 py-1.5 font-semibold disabled:opacity-40"
                          >
                            Reply
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Submission &amp; Status History</h2>
            <ul className="space-y-2 text-xs">
              {view.submission_history.map((h, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between border-b border-slate-100 pb-2">
                  <div>
                    <span className="font-semibold text-slate-900">{h.to_status}</span>
                    <span className="text-slate-500"> — {h.reason}</span>
                  </div>
                  <span className="text-slate-400">{formatDateTime(h.created_at)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
