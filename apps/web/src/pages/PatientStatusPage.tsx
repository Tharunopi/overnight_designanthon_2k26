import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Globe2, HelpCircle, ShieldAlert } from "lucide-react";
import { apiRequest, ClaimSummary, formatINR } from "../api/client";
import { SpotlightCard } from "../components/SpotlightCard";
import { StatusBadge } from "../components/StatusBadge";
import { VoiceAssistantWidget } from "../components/VoiceAssistantWidget";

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
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Patient Claim Status</h1>
          <p className="text-sm text-slate-500">Plain-language update on your cashless hospitalization claim.</p>
        </div>
        <div className="flex items-center gap-3">
          <select
            aria-label="Select claim"
            value={activeId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="glass-input px-3 py-2 text-sm"
          >
            {(claimsQuery.data?.items || []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.claim_number} — {c.patient_name}
              </option>
            ))}
          </select>
          <div className="relative flex items-center">
            <Globe2 className="h-4 w-4 text-teal-700 absolute left-3 pointer-events-none" />
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as "en" | "hi")}
              className="glass-input pl-9 pr-3 py-2 text-sm"
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी (Hindi Summary)</option>
            </select>
          </div>
        </div>
      </div>

      {viewQuery.isLoading && (
        <SpotlightCard interactive={false} className="p-6 text-sm text-slate-500">
          Loading patient summary...
        </SpotlightCard>
      )}

      {view && (
        <div className="space-y-5">
          <SpotlightCard interactive={false} className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs text-teal-800 font-bold font-mono">{view.claim_number}</div>
                <h2 className="text-xl font-extrabold text-slate-900">{view.procedure_name || "Hospitalization Claim"}</h2>
                <div className="text-sm text-slate-600">{view.hospital_name}</div>
              </div>
              <StatusBadge value={view.status} />
            </div>

            <p className="text-sm text-slate-800 bg-white/75 rounded-xl p-4 border border-white leading-relaxed shadow-sm">
              {view.summary}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SpotlightCard className="p-5 bg-emerald-500/10 border-emerald-500/25">
                <div className="text-xs font-bold text-emerald-900 uppercase tracking-wider">Estimated Insurer Contribution</div>
                <div className="text-3xl font-extrabold text-emerald-950 mt-1 tabular-money">
                  {formatINR(view.estimated_insurer_contribution)}
                </div>
              </SpotlightCard>
              <SpotlightCard className="p-5 bg-amber-500/10 border-amber-500/25">
                <div className="text-xs font-bold text-amber-900 uppercase tracking-wider">Estimated Patient Responsibility</div>
                <div className="text-3xl font-extrabold text-amber-950 mt-1 tabular-money">
                  {formatINR(view.estimated_patient_responsibility)}
                </div>
              </SpotlightCard>
            </div>
          </SpotlightCard>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <SpotlightCard className="p-5 space-y-2.5">
              <h3 className="text-sm font-bold text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" /> What Appears Covered
              </h3>
              {view.covered_items.length === 0 ? (
                <p className="text-xs text-slate-500">Pending full document verification.</p>
              ) : (
                <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1.5">
                  {view.covered_items.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
            </SpotlightCard>

            <SpotlightCard className="p-5 space-y-2.5">
              <h3 className="text-sm font-bold text-rose-800 flex items-center gap-1.5">
                <HelpCircle className="h-4 w-4" /> What May Not Be Covered / Needs Check
              </h3>
              {view.may_not_be_covered.length === 0 ? (
                <p className="text-xs text-slate-500">No exclusions or sub-limit reductions flagged.</p>
              ) : (
                <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1.5">
                  {view.may_not_be_covered.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
            </SpotlightCard>
          </div>

          <SpotlightCard interactive={false} className="p-5 space-y-3 text-sm">
            <div><strong className="text-slate-700">Pending Action:</strong> {view.pending_action}</div>
            <div><strong className="text-slate-700">Current Delay Reason:</strong> {view.delay_reason}</div>
            <div><strong className="text-slate-700">Expected Next Step:</strong> {view.next_expected_step}</div>
            {view.missing_documents.length > 0 && (
              <div className="pt-2">
                <strong className="text-amber-800 text-xs uppercase flex items-center gap-1">
                  <ShieldAlert className="h-3.5 w-3.5" /> Missing Documents
                </strong>
                <ul className="mt-2 space-y-2 text-xs text-slate-700">
                  {view.missing_documents.map((m) => (
                    <li key={m.item} className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5">
                      <strong>{m.item}</strong> — Provided by: {m.who_provides}. {m.action}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </SpotlightCard>

          <p className="text-xs text-slate-500 italic">{view.disclaimer}</p>

          <VoiceAssistantWidget
            claimId={activeId}
            claimNumber={view.claim_number}
            defaultLanguage={lang}
          />
        </div>
      )}
    </div>
  );
};
