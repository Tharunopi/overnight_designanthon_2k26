import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, ClaimSummary, formatINR } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";

interface PatientViewData {
  claim_number: string;
  status: string;
  hospital_name: string;
  procedure_name: string | null;
  summary: string;
  covered_items: string[];
  may_not_be_covered: string[];
  estimated_insurer_contribution: string;
  estimated_patient_responsibility: string;
  missing_documents: Array<{ item: string; who_provides: string; action: string }>;
  pending_action: string;
  delay_reason: string;
  next_expected_step: string;
  disclaimer: string;
}

export const PatientStatusPage: React.FC = () => {
  const [selectedId, setSelectedId] = useState<string>("");
  const [lang, setLang] = useState<"en" | "hi">("en");

  const claimsQuery = useQuery({
    queryKey: ["patient-claims"],
    queryFn: () => apiRequest<{ items: ClaimSummary[] }>("/claims?page_size=20"),
  });

  const activeId = selectedId || claimsQuery.data?.items[0]?.id || "";

  const viewQuery = useQuery({
    queryKey: ["patient-view", activeId, lang],
    queryFn: () => apiRequest<PatientViewData>(`/claims/${activeId}/patient-view?lang=${lang}`),
    enabled: Boolean(activeId),
  });

  const view = viewQuery.data;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Patient Claim Status</h1>
          <p className="text-sm text-slate-500">Plain-language update on your cashless hospitalization claim.</p>
        </div>
        <div className="flex items-center gap-3">
          <select
            aria-label="Select claim"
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
          <select
            aria-label="Language"
            value={lang}
            onChange={(e) => setLang(e.target.value as "en" | "hi")}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी (Hindi Summary)</option>
          </select>
        </div>
      </div>

      {viewQuery.isLoading && <div className="bg-white rounded-xl p-6 border text-sm text-slate-500">Loading patient summary...</div>}

      {view && (
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs text-slate-500 font-mono">{view.claim_number}</div>
                <h2 className="text-lg font-bold text-slate-900">{view.procedure_name || "Hospitalization Claim"}</h2>
                <div className="text-sm text-slate-600">{view.hospital_name}</div>
              </div>
              <StatusBadge value={view.status} />
            </div>

            <p className="text-sm text-slate-800 bg-slate-50 rounded-lg p-4 border border-slate-200 leading-relaxed">
              {view.summary}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4">
                <div className="text-xs font-semibold text-emerald-800 uppercase">Estimated Insurer Contribution</div>
                <div className="text-2xl font-bold text-emerald-900 mt-1">{formatINR(view.estimated_insurer_contribution)}</div>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
                <div className="text-xs font-semibold text-amber-800 uppercase">Estimated Patient Responsibility</div>
                <div className="text-2xl font-bold text-amber-900 mt-1">{formatINR(view.estimated_patient_responsibility)}</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <h3 className="text-sm font-semibold text-emerald-800">What Appears Covered</h3>
              {view.covered_items.length === 0 ? (
                <p className="text-xs text-slate-500">Pending full document verification.</p>
              ) : (
                <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1">
                  {view.covered_items.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <h3 className="text-sm font-semibold text-rose-800">What May Not Be Covered / Needs Check</h3>
              {view.may_not_be_covered.length === 0 ? (
                <p className="text-xs text-slate-500">No exclusions or sub-limit reductions flagged.</p>
              ) : (
                <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1">
                  {view.may_not_be_covered.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 text-sm">
            <div><strong className="text-slate-700">Pending Action:</strong> {view.pending_action}</div>
            <div><strong className="text-slate-700">Current Delay Reason:</strong> {view.delay_reason}</div>
            <div><strong className="text-slate-700">Expected Next Step:</strong> {view.next_expected_step}</div>
            {view.missing_documents.length > 0 && (
              <div className="pt-2">
                <strong className="text-amber-800 text-xs uppercase">Missing Documents</strong>
                <ul className="mt-1 space-y-1 text-xs text-slate-700">
                  {view.missing_documents.map((m) => (
                    <li key={m.item} className="rounded bg-amber-50 border border-amber-200 px-3 py-2">
                      <strong>{m.item}</strong> — Provided by: {m.who_provides}. {m.action}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-500 italic">{view.disclaimer}</p>
        </div>
      )}
    </div>
  );
};
