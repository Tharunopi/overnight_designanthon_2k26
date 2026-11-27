import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileText,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { apiRequest, ClaimDetail, fetchAuthorizedFileUrl, formatDateTime, formatINR } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { SpotlightCard } from "../components/SpotlightCard";
import { ConfidenceMeter, StatusBadge } from "../components/StatusBadge";
import { VoiceAssistantWidget } from "../components/VoiceAssistantWidget";

type WorkspaceTab = "overview" | "extraction" | "policy" | "anomalies" | "timeline" | "audit";

export const ClaimWorkspacePage: React.FC = () => {
  const { claimId = "" } = useParams();
  const { user } = useAuth();
  const qc = useQueryClient();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const [selectedDocName, setSelectedDocName] = useState<string | null>(null);
  const [highlightedSnippet, setHighlightedSnippet] = useState<string>("");

  // Field correction modal state
  const [editingField, setEditingField] = useState<{ id: string; name: string; value: string } | null>(null);
  const [correctionReason, setCorrectionReason] = useState("");

  // Document upload state
  const [uploadDocType, setUploadDocType] = useState("DISCHARGE_SUMMARY");
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  // Reviewer decision state
  const [actionType, setActionType] = useState<string>("APPROVE");
  const [actionComment, setActionComment] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [citedClauseId, setCitedClauseId] = useState("POL-2026-SEC-3.1");
  const [approvedAmount, setApprovedAmount] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reassignUserId, setReassignUserId] = useState("");
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [overrideAnomalyId, setOverrideAnomalyId] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ["claim-detail", claimId],
    queryFn: () => apiRequest<ClaimDetail>(`/claims/${claimId}`),
    enabled: Boolean(claimId),
  });

  const usersQuery = useQuery({
    queryKey: ["staff-users"],
    queryFn: () => apiRequest<Array<{ id: string; full_name: string; role: string }>>("/users"),
    enabled: Boolean(user && ["reviewer", "manager", "admin"].includes(user.role)),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["claim-detail", claimId] });
    qc.invalidateQueries({ queryKey: ["reviewer-queue"] });
  };

  const reprocessMut = useMutation({
    mutationFn: () => apiRequest(`/claims/${claimId}/process`, { method: "POST" }),
    onSuccess: () => {
      setActionFeedback("AI & deterministic policy validation re-run successfully.");
      refresh();
    },
  });

  const uploadMut = useMutation({
    mutationFn: async () => {
      if (!uploadFile) return;
      const fd = new FormData();
      fd.append("document_type", uploadDocType);
      fd.append("file", uploadFile);
      await apiRequest(`/claims/${claimId}/documents`, { method: "POST", body: fd });
      await apiRequest(`/claims/${claimId}/process`, { method: "POST" });
    },
    onSuccess: () => {
      setUploadFile(null);
      setActionFeedback("Document uploaded and claim re-processed.");
      refresh();
    },
  });

  const correctFieldMut = useMutation({
    mutationFn: () =>
      apiRequest(`/claims/${claimId}/extracted-fields/${editingField?.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          normalized_value: editingField?.value || "",
          reason: correctionReason,
        }),
      }),
    onSuccess: () => {
      setEditingField(null);
      setCorrectionReason("");
      setActionFeedback("Extracted field updated with audit trail.");
      refresh();
    },
  });

  const reviewerActionMut = useMutation({
    mutationFn: () =>
      apiRequest(`/claims/${claimId}/reviewer-action`, {
        method: "POST",
        body: JSON.stringify({
          action: actionType,
          comment: actionComment,
          override_reason: overrideReason || undefined,
          cited_clause_id: actionType === "REJECT" ? citedClauseId : undefined,
          approved_amount: actionType === "APPROVE" && approvedAmount ? approvedAmount : undefined,
          anomaly_id: actionType === "OVERRIDE_AI" ? overrideAnomalyId || undefined : undefined,
        }),
      }),
    onSuccess: () => {
      setConfirmOpen(false);
      setActionComment("");
      setOverrideReason("");
      setOverrideAnomalyId(null);
      setValidationError(null);
      setActionFeedback(`Action ${actionType} recorded in immutable audit trail.`);
      refresh();
    },
  });

  const assignMut = useMutation({
    mutationFn: () =>
      apiRequest(`/claims/${claimId}/assign`, {
        method: "POST",
        body: JSON.stringify({ assignee_id: reassignUserId, reason: "Reassigned via workspace" }),
      }),
    onSuccess: () => {
      setActionFeedback("Claim ownership reassigned.");
      refresh();
    },
  });

  const coverageCheckMut = useMutation({
    mutationFn: () => apiRequest(`/claims/${claimId}/coverage-check`, { method: "POST" }),
    onSuccess: () => {
      setActionFeedback("Policy coverage check executed against attached clauses.");
      refresh();
    },
  });

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const currentDocs = detailQuery.data?.documents || [];
  const resolvedActiveDoc =
    currentDocs.find((d) => d.original_filename === selectedDocName) || currentDocs[0] || null;

  useEffect(() => {
    let revoked = false;
    let objectUrl: string | null = null;
    if (
      resolvedActiveDoc &&
      resolvedActiveDoc.content_type.startsWith("image/") &&
      activeTab === "extraction"
    ) {
      fetchAuthorizedFileUrl(`/claims/${claimId}/documents/${resolvedActiveDoc.id}/file`)
        .then((url) => {
          if (revoked) {
            URL.revokeObjectURL(url);
          } else {
            objectUrl = url;
            setPreviewUrl(url);
          }
        })
        .catch(() => setPreviewUrl(null));
    } else {
      setPreviewUrl(null);
    }
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [claimId, resolvedActiveDoc?.id, resolvedActiveDoc?.content_type, activeTab]);

  if (detailQuery.isLoading) {
    return <SpotlightCard interactive={false} className="p-8 text-sm text-slate-500">Loading claim workspace...</SpotlightCard>;
  }
  if (detailQuery.error || !detailQuery.data) {
    return (
      <div className="p-8 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
        {detailQuery.error instanceof Error ? detailQuery.error.message : "Failed to load claim"}
      </div>
    );
  }

  const data = detailQuery.data;
  const { claim, documents, extracted_fields, bills, completeness, coverage_evaluations, anomalies, ai_recommendation, queries, status_history, audit_events } = data;
  const isStaff = user && ["reviewer", "manager", "admin"].includes(user.role);
  const canEdit = user && ["hospital", "reviewer", "manager", "admin"].includes(user.role);

  const clauseOptions = Array.from(
    new Map(
      [
        ...coverage_evaluations.map((e) => [e.clause_id, `${e.clause_id} (${e.rule_name})`]),
        ["POL-2026-SEC-3.1", "POL-2026-SEC-3.1 (30-Day Waiting Period)"],
        ["POL-2026-SEC-3.2", "POL-2026-SEC-3.2 (PED Waiting Period)"],
        ["POL-2026-SEC-4.4", "POL-2026-SEC-4.4 (Network Hospital Requirement)"],
        ["POL-2026-EXC-5.1", "POL-2026-EXC-5.1 (Cosmetic Exclusion)"],
        ["POL-2026-EXC-5.2", "POL-2026-EXC-5.2 (Non-Medical Exclusion)"],
        ["POL-2026-SEC-2.1", "POL-2026-SEC-2.1 (Policy Effective Dates)"],
      ] as Array<[string, string]>
    ).entries()
  );

  const handleOpenConfirm = () => {
    setValidationError(null);
    if (["RAISE_QUERY", "REQUEST_DOCUMENTS", "REJECT"].includes(actionType) && !actionComment.trim()) {
      setValidationError(`A reviewer comment is required for ${actionType.replace(/_/g, " ")}.`);
      return;
    }
    if (actionType === "OVERRIDE_AI" && !overrideReason.trim()) {
      setValidationError("An override reason is required when overriding AI findings.");
      return;
    }
    if (actionType === "REJECT" && !citedClauseId.trim()) {
      setValidationError("An exact policy clause citation is required for rejection.");
      return;
    }
    setConfirmOpen(true);
  };

  const activeDoc =
    documents.find((d) => d.original_filename === selectedDocName) || documents[0] || null;

  const openEvidence = (docName: string, snippet: string) => {
    setSelectedDocName(docName);
    setHighlightedSnippet(snippet);
    setActiveTab("extraction");
  };

  return (
    <div className="space-y-5">
      {/* Frosted Claim Header */}
      <SpotlightCard interactive={false} className="p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-mono text-2xl font-extrabold tracking-tight text-slate-900">{claim.claim_number}</h1>
              <StatusBadge value={claim.status} />
              {ai_recommendation && <StatusBadge value={ai_recommendation.recommended_action} />}
              {claim.scenario_tag && (
                <span className="rounded-full bg-slate-900/5 border border-slate-300/60 px-2.5 py-0.5 text-[11px] font-mono text-slate-600">
                  {claim.scenario_tag}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-700 mt-2">
              <strong className="text-slate-900">{claim.patient_name}</strong> ({claim.patient_member_masked}) • {claim.hospital_name}{" "}
              <span className="text-xs font-bold text-teal-800">
                ({claim.hospital_is_network ? "Network Hospital" : "Non-Network"})
              </span>
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Diagnosis: {claim.diagnosis || "—"} | Procedure: {claim.procedure_name || "—"} | Policy:{" "}
              <span className="font-mono text-slate-700">{claim.policy_number || "Missing"}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={() => reprocessMut.mutate()}
                disabled={reprocessMut.isPending}
                className="btn-glass inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${reprocessMut.isPending ? "animate-spin" : ""}`} />
                Re-run Analysis
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs border-t border-slate-200/60 pt-4">
          <div className="rounded-xl bg-white/60 border border-white p-3">
            <span className="text-slate-500 font-semibold">Current Owner</span>
            <div className="font-bold text-slate-900 mt-0.5">{claim.current_owner_name} ({claim.current_queue})</div>
          </div>
          <div className="rounded-xl bg-white/60 border border-white p-3">
            <span className="text-slate-500 font-semibold">Pending Action</span>
            <div className="font-bold text-slate-900 mt-0.5">{claim.pending_action}</div>
          </div>
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3">
            <span className="text-amber-800 font-semibold">Delay / Routing Signal</span>
            <div className="font-bold text-amber-950 mt-0.5">{claim.delay_reason || "None"}</div>
          </div>
          <div className="rounded-xl bg-white/60 border border-white p-3">
            <span className="text-slate-500 font-semibold">Stage Age / SLA</span>
            <div className="font-bold text-slate-900 mt-0.5 font-mono">
              {claim.time_in_stage_hours}h in stage (Target: {formatDateTime(claim.sla_target_at)})
            </div>
          </div>
        </div>
      </SpotlightCard>

      {actionFeedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 backdrop-blur-md px-4 py-3 text-sm text-emerald-900 flex items-center justify-between shadow-sm">
          <span className="font-medium">{actionFeedback}</span>
          <button onClick={() => setActionFeedback(null)} className="text-xs font-bold underline">Dismiss</button>
        </div>
      )}

      {/* Frosted Pill Tab Bar */}
      <div className="glass-panel p-1.5 flex flex-wrap gap-1">
        {(
          [
            ["overview", "Overview & Reviewer Decision"],
            ["extraction", `Documents & Evidence (${documents.length})`],
            ["policy", `Policy Coverage (${coverage_evaluations.length})`],
            ["anomalies", `Billing & Anomalies (${anomalies.length})`],
            ["timeline", `Journey Timeline (${status_history.length})`],
            ["audit", `Audit Trail (${audit_events.length})`],
          ] as Array<[WorkspaceTab, string]>
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => setActiveTab(tabKey)}
            className={`px-4 py-2 text-xs font-bold rounded-xl transition-all duration-200 ${
              activeTab === tabKey
                ? "bg-gradient-to-r from-teal-700 to-cyan-700 text-white shadow-[0_6px_16px_-4px_rgba(13,148,136,0.5)]"
                : "text-slate-600 hover:bg-white/80 hover:text-teal-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: Overview & Reviewer Actions */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-5">
            {/* Financial Breakdown */}
            <SpotlightCard interactive={false} className="p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Deterministic Financial Estimate</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <SpotlightCard className="p-3.5 bg-white/70">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase">Claimed Total</div>
                  <div className="font-extrabold text-slate-900 mt-1 tabular-money">{formatINR(claim.claimed_amount)}</div>
                </SpotlightCard>
                <SpotlightCard className="p-3.5 bg-emerald-500/10 border-emerald-500/25">
                  <div className="text-[11px] font-semibold text-emerald-900 uppercase">Est. Insurer Share</div>
                  <div className="font-extrabold text-emerald-950 mt-1 tabular-money">{formatINR(claim.estimated_insurer_pay)}</div>
                </SpotlightCard>
                <SpotlightCard className="p-3.5 bg-amber-500/10 border-amber-500/25">
                  <div className="text-[11px] font-semibold text-amber-900 uppercase">Est. Patient Share</div>
                  <div className="font-extrabold text-amber-950 mt-1 tabular-money">{formatINR(claim.estimated_patient_pay)}</div>
                </SpotlightCard>
                <SpotlightCard className="p-3.5 bg-sky-500/10 border-sky-500/25">
                  <div className="text-[11px] font-semibold text-sky-900 uppercase">Final Approved</div>
                  <div className="font-extrabold text-sky-950 mt-1 tabular-money">{formatINR(claim.approved_amount)}</div>
                </SpotlightCard>
              </div>
            </SpotlightCard>

            {/* AI Recommendation & Confidence */}
            {ai_recommendation && (
              <SpotlightCard interactive={false} className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Explainable AI Decision Support</h2>
                    <div className="text-xs text-slate-500">
                      Provider: <span className="font-mono">{ai_recommendation.provider_name}</span> • Always requires human reviewer confirmation
                    </div>
                  </div>
                  <StatusBadge value={ai_recommendation.recommended_action} />
                </div>

                <p className="text-sm text-slate-700 bg-white/75 rounded-xl p-4 border border-white leading-relaxed">
                  {ai_recommendation.rationale}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <ConfidenceMeter label="Overall Confidence" value={ai_recommendation.overall_confidence} tooltip="Weighted score across completeness, coverage certainty, extraction quality, and inverse anomaly risk" />
                  <ConfidenceMeter label="Completeness Score" value={ai_recommendation.completeness_score} tooltip="Percentage of mandatory claim documents present and readable" />
                  <ConfidenceMeter label="Coverage Rule Confidence" value={ai_recommendation.coverage_confidence} tooltip="Certainty of deterministic policy rule evaluations" />
                  <ConfidenceMeter label="Extraction Confidence" value={ai_recommendation.extraction_confidence} tooltip="OCR and field extraction confidence across packet documents" />
                  <ConfidenceMeter label="Anomaly Risk Score" value={ai_recommendation.anomaly_risk_score} tooltip="Risk score derived from billing/consistency flags (higher = more anomalies)" invertRisk />
                </div>

                {ai_recommendation.routing_reasons.length > 0 && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3.5 text-xs text-amber-950 space-y-1">
                    <div className="font-bold">Human Review Routing Triggers:</div>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {ai_recommendation.routing_reasons.map((r) => <li key={r}>{r}</li>)}
                    </ul>
                  </div>
                )}

                {ai_recommendation.unresolved_questions.length > 0 && (
                  <div className="text-xs space-y-1">
                    <div className="font-bold text-slate-800">Unresolved Questions:</div>
                    <ul className="list-disc pl-4 text-slate-600 space-y-0.5">
                      {ai_recommendation.unresolved_questions.map((q) => <li key={q}>{q}</li>)}
                    </ul>
                  </div>
                )}
              </SpotlightCard>
            )}

            {/* Completeness Checklist */}
            <SpotlightCard interactive={false} className="p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">Submission Completeness Validation</h2>
              <div className="space-y-2.5">
                {completeness.map((c) => (
                  <div
                    key={c.id}
                    className={`rounded-xl border p-3.5 text-xs transition-all hover:shadow-sm ${
                      c.is_complete
                        ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-950"
                        : "bg-amber-500/10 border-amber-500/30 text-amber-950"
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold">
                      <span>{c.missing_item}</span>
                      <span>{c.is_complete ? "COMPLETE" : `${c.severity} • ${c.responsible_party}`}</span>
                    </div>
                    <p className="mt-1 opacity-90">{c.why_required}</p>
                    <p className="mt-1 font-semibold">Next Action: {c.recommended_action}</p>
                  </div>
                ))}
              </div>
            </SpotlightCard>
          </div>

          {/* Right Column: Reviewer Controls + Upload + Queries */}
          <div className="space-y-5">
            {isStaff && (
              <SpotlightCard interactive={false} className="p-5 space-y-4">
                <h2 className="text-sm font-bold text-slate-900">Reviewer Decision &amp; Controls</h2>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Action</label>
                  <select
                    aria-label="Reviewer action"
                    value={actionType}
                    onChange={(e) => setActionType(e.target.value)}
                    className="w-full glass-input px-3 py-2 text-sm"
                  >
                    <option value="APPROVE">Approve Claim</option>
                    <option value="RAISE_QUERY">Raise Query to Hospital</option>
                    <option value="REQUEST_DOCUMENTS">Request Missing Documents</option>
                    <option value="RETURN_FOR_CORRECTION">Return for Correction</option>
                    <option value="OVERRIDE_AI">Override AI Finding</option>
                    <option value="REJECT">Reject Claim (Requires Clause)</option>
                  </select>
                </div>

                {actionType === "APPROVE" && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Approved Amount (INR)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={approvedAmount}
                      onChange={(e) => setApprovedAmount(e.target.value)}
                      placeholder={String(claim.estimated_insurer_pay || claim.claimed_amount)}
                      className="w-full glass-input px-3 py-2 text-sm font-mono"
                    />
                  </div>
                )}

                {actionType === "REJECT" && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Exact Policy Clause Citation *</label>
                    <select
                      aria-label="Rejection policy clause"
                      value={citedClauseId}
                      onChange={(e) => setCitedClauseId(e.target.value)}
                      className="w-full glass-input px-3 py-2 text-sm"
                    >
                      {clauseOptions.map(([cid, label]) => (
                        <option key={cid} value={cid}>{label}</option>
                      ))}
                    </select>
                  </div>
                )}

                {actionType === "OVERRIDE_AI" && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Override Reason *</label>
                    <input
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Mandatory rationale for overriding AI finding"
                      className="w-full glass-input px-3 py-2 text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Reviewer Comment {["RAISE_QUERY", "REQUEST_DOCUMENTS", "REJECT"].includes(actionType) ? "*" : ""}
                  </label>
                  <textarea
                    rows={3}
                    value={actionComment}
                    onChange={(e) => setActionComment(e.target.value)}
                    placeholder="Enter clinical/policy rationale..."
                    className="w-full glass-input px-3 py-2 text-sm"
                  />
                </div>

                {validationError && (
                  <p role="alert" className="text-xs font-medium text-rose-600">{validationError}</p>
                )}

                <button
                  type="button"
                  onClick={handleOpenConfirm}
                  className={`w-full py-2.5 text-sm font-bold text-white rounded-xl transition-all hover:-translate-y-0.5 ${
                    actionType === "REJECT"
                      ? "bg-gradient-to-r from-rose-600 to-red-600 shadow-[0_10px_24px_-8px_rgba(225,29,72,0.55)]"
                      : "btn-luminous"
                  }`}
                >
                  Submit {actionType.replace(/_/g, " ")}
                </button>

                {reviewerActionMut.error && (
                  <p className="text-xs text-rose-600">
                    {reviewerActionMut.error instanceof Error ? reviewerActionMut.error.message : "Action failed"}
                  </p>
                )}

                <div className="border-t border-slate-200/60 pt-3 space-y-2">
                  <label className="block text-xs font-bold text-slate-700">Reassign Owner</label>
                  <div className="flex gap-2">
                    <select
                      aria-label="Reassign owner"
                      value={reassignUserId}
                      onChange={(e) => setReassignUserId(e.target.value)}
                      className="flex-1 glass-input px-2.5 py-1.5 text-xs"
                    >
                      <option value="">Select reviewer/manager...</option>
                      {(usersQuery.data || [])
                        .filter((u) => ["reviewer", "manager"].includes(u.role))
                        .map((u) => (
                          <option key={u.id} value={u.id}>{u.full_name}</option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!reassignUserId || assignMut.isPending}
                      onClick={() => assignMut.mutate()}
                      className="btn-glass px-3 py-1.5 text-xs disabled:opacity-40"
                    >
                      Assign
                    </button>
                  </div>
                </div>
              </SpotlightCard>
            )}

            {canEdit && (
              <SpotlightCard interactive={false} className="p-5 space-y-3">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <UploadCloud className="h-4 w-4 text-teal-700" />
                  Add Supporting Document
                </h2>
                <select
                  aria-label="Additional document type"
                  value={uploadDocType}
                  onChange={(e) => setUploadDocType(e.target.value)}
                  className="w-full glass-input px-3 py-2 text-xs"
                >
                  <option value="DISCHARGE_SUMMARY">Discharge Summary</option>
                  <option value="HOSPITAL_BILL">Hospital Bill</option>
                  <option value="PRESCRIPTION">Prescription</option>
                  <option value="DIAGNOSTIC_REPORT">Diagnostic Report</option>
                  <option value="IDENTITY">Identity Document</option>
                  <option value="POLICY_DOCUMENT">Policy Document</option>
                </select>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.txt,.json"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="w-full text-xs"
                />
                <button
                  type="button"
                  disabled={!uploadFile || uploadMut.isPending}
                  onClick={() => uploadMut.mutate()}
                  className="w-full rounded-xl bg-slate-900 hover:bg-slate-800 text-white py-2 text-xs font-bold disabled:opacity-40 transition"
                >
                  {uploadMut.isPending ? "Uploading & Processing..." : "Upload & Re-Process"}
                </button>
                {uploadMut.error && (
                  <p role="alert" className="text-xs text-rose-600">
                    {uploadMut.error instanceof Error ? uploadMut.error.message : "Upload failed"}
                  </p>
                )}
              </SpotlightCard>
            )}

            {queries.length > 0 && (
              <SpotlightCard interactive={false} className="p-5 space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900">Queries &amp; Hospital Responses ({queries.length})</h2>
                <div className="space-y-2">
                  {queries.map((q) => (
                    <div key={q.id} className="rounded-xl border border-white/80 bg-white/70 p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">{q.subject}</span>
                        <StatusBadge value={q.status} />
                      </div>
                      <p className="text-slate-600">{q.question}</p>
                      {q.response_text && (
                        <p className="text-emerald-900 bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-2">
                          <strong>Response:</strong> {q.response_text}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </SpotlightCard>
            )}

            <VoiceAssistantWidget claimId={claim.id} claimNumber={claim.claim_number} />
          </div>
        </div>
      )}

      {/* TAB 2: Extracted Fields beside Source Evidence */}
      {activeTab === "extraction" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SpotlightCard interactive={false} className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200/60 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Extracted &amp; Normalized Fields</h2>
              <span className="text-xs text-slate-500">Click citation to view source snippet</span>
            </div>
            <div className="divide-y divide-slate-200/50 max-h-[600px] overflow-y-auto">
              {extracted_fields.map((f) => (
                <div key={f.id} className="p-4 text-xs space-y-1.5 transition-colors hover:bg-white/75">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-600 uppercase tracking-wider">{f.field_name.replace(/_/g, " ")}</span>
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 font-mono font-bold ${f.confidence < 0.7 ? "bg-rose-500/15 text-rose-800" : "bg-emerald-500/15 text-emerald-800"}`}>
                        {Math.round(f.confidence * 100)}% conf
                      </span>
                      {f.manually_corrected && (
                        <span className="rounded-full bg-sky-500/15 text-sky-800 px-2 py-0.5 font-bold">
                          Corrected
                        </span>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setEditingField({ id: f.id, name: f.field_name, value: f.normalized_value })}
                          className="text-slate-500 hover:text-teal-700 transition-colors"
                          title="Correct extracted field"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-sm font-bold text-slate-900">{f.normalized_value}</div>
                  <button
                    type="button"
                    onClick={() => openEvidence(f.source_document_name, f.evidence_snippet)}
                    className="text-left text-[11px] text-teal-800 hover:text-teal-600 hover:underline flex items-center gap-1"
                  >
                    <FileText className="h-3 w-3 shrink-0" />
                    Source: {f.source_document_name} (p.{f.page_number ?? 1}) — &ldquo;{f.evidence_snippet}&rdquo;
                  </button>
                  {f.correction_history.length > 0 && (
                    <div className="text-[11px] text-slate-600 bg-white/80 rounded-lg p-2 border border-white">
                      Last edit: {f.correction_history[f.correction_history.length - 1].old_value} → {f.correction_history[f.correction_history.length - 1].new_value} ({f.correction_history[f.correction_history.length - 1].reason})
                    </div>
                  )}
                </div>
              ))}
            </div>
          </SpotlightCard>

          <SpotlightCard interactive={false} className="overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200/60 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Document Evidence Viewer</h2>
              <select
                aria-label="Select document to inspect"
                value={activeDoc?.original_filename || ""}
                onChange={(e) => { setSelectedDocName(e.target.value); setHighlightedSnippet(""); }}
                className="glass-input px-2.5 py-1 text-xs"
              >
                {documents.map((d) => (
                  <option key={d.id} value={d.original_filename}>
                    [{d.document_type}] {d.original_filename}
                  </option>
                ))}
              </select>
            </div>
            {activeDoc ? (
              <div className="p-4 space-y-3 flex-1 overflow-y-auto max-h-[600px]">
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                  <span>OCR Confidence: <strong className="font-mono">{Math.round(activeDoc.ocr_confidence * 100)}%</strong></span>
                  <span>Pages: <strong>{activeDoc.page_count}</strong></span>
                  <span>Signature: <strong>{activeDoc.has_signature ? "Present" : "Missing / Unclear"}</strong></span>
                  {activeDoc.vision_metadata?.provider_name && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/15 border border-teal-500/25 px-2.5 py-0.5 font-mono text-[11px] font-bold text-teal-900">
                      <Eye className="h-3 w-3" /> {activeDoc.vision_metadata.provider_name}
                      {activeDoc.vision_metadata.handwriting_detected ? " · Handwritten Rx" : ""}
                    </span>
                  )}
                </div>

                {previewUrl && (
                  <div className="rounded-xl overflow-hidden border border-slate-200 bg-white p-2">
                    <img
                      src={previewUrl}
                      alt={activeDoc.original_filename}
                      className="max-h-56 w-full object-contain rounded-lg"
                    />
                  </div>
                )}

                {activeDoc.vision_metadata?.legibility_warnings &&
                  activeDoc.vision_metadata.legibility_warnings.length > 0 && (
                    <div className="rounded-xl bg-amber-500/15 border border-amber-500/30 p-3 text-xs text-amber-950 space-y-1">
                      <div className="font-bold">Vision Agent Legibility Warnings</div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {activeDoc.vision_metadata.legibility_warnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                {activeDoc.vision_metadata?.prescription_items &&
                  activeDoc.vision_metadata.prescription_items.length > 0 && (
                    <div className="rounded-xl border border-teal-500/25 bg-teal-500/[0.05] p-3 space-y-2">
                      <div className="text-xs font-bold text-teal-950">
                        Vision-Extracted Prescription Medications
                      </div>
                      <table className="min-w-full text-[11px]">
                        <thead>
                          <tr className="text-left text-slate-500 border-b border-teal-500/20">
                            <th className="py-1 pr-2">Medication</th>
                            <th className="py-1 pr-2">Dosage</th>
                            <th className="py-1 pr-2">Freq</th>
                            <th className="py-1 pr-2">Duration</th>
                            <th className="py-1">Legibility</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-teal-500/10">
                          {activeDoc.vision_metadata.prescription_items.map((rx, idx) => (
                            <tr key={`${rx.medication}-${idx}`}>
                              <td className="py-1 pr-2 font-bold text-slate-900">{rx.medication}</td>
                              <td className="py-1 pr-2">{rx.dosage}</td>
                              <td className="py-1 pr-2">{rx.frequency}</td>
                              <td className="py-1 pr-2">{rx.duration}</td>
                              <td className="py-1 font-mono font-bold text-teal-800">
                                {Math.round(rx.legibility_confidence * 100)}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                {highlightedSnippet && (
                  <div className="rounded-xl bg-amber-500/15 border border-amber-500/30 p-3 text-xs text-amber-950">
                    <strong>Cited Snippet:</strong> {highlightedSnippet}
                  </div>
                )}
                <pre className="whitespace-pre-wrap rounded-2xl bg-slate-950 text-teal-50 p-4 text-xs font-mono leading-relaxed overflow-x-auto border border-white/10 shadow-inner">
                  {activeDoc.extracted_text || "(No extractable text)"}
                </pre>
              </div>
            ) : (
              <div className="p-6 text-sm text-slate-500">No documents uploaded yet.</div>
            )}
          </SpotlightCard>
        </div>
      )}

      {/* TAB 3: Policy Coverage & Citations */}
      {activeTab === "policy" && (
        <div className="space-y-4">
          <SpotlightCard interactive={false} className="p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-teal-700" /> Policy Coverage Scorecard:
              </span>
              <span className="rounded-full bg-emerald-500/15 text-emerald-900 px-2.5 py-0.5 font-bold">
                PASS: {coverage_evaluations.filter((e) => e.result === "PASS").length}
              </span>
              <span className="rounded-full bg-amber-500/15 text-amber-950 px-2.5 py-0.5 font-bold">
                WARNING: {coverage_evaluations.filter((e) => e.result === "WARNING").length}
              </span>
              <span className="rounded-full bg-rose-500/15 text-rose-900 px-2.5 py-0.5 font-bold">
                FAIL: {coverage_evaluations.filter((e) => e.result === "FAIL").length}
              </span>
              <span className="rounded-full bg-violet-500/15 text-violet-900 px-2.5 py-0.5 font-bold">
                UNKNOWN: {coverage_evaluations.filter((e) => e.result === "UNKNOWN").length}
              </span>
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={coverageCheckMut.isPending}
                onClick={() => coverageCheckMut.mutate()}
                className="btn-luminous px-4 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${coverageCheckMut.isPending ? "animate-spin" : ""}`} />
                {coverageCheckMut.isPending ? "Checking..." : "Run Policy Coverage Check"}
              </button>
            )}
          </SpotlightCard>

          <SpotlightCard interactive={false} className="divide-y divide-slate-200/60">
            {coverage_evaluations.map((ev) => (
              <div key={ev.id} className="p-5 space-y-2.5 transition-colors hover:bg-white/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <StatusBadge value={ev.result} />
                    <h3 className="text-sm font-bold text-slate-900">{ev.rule_name}</h3>
                  </div>
                  <span className="text-xs font-mono font-semibold text-teal-800 bg-teal-500/10 px-2.5 py-1 rounded-full border border-teal-500/20 inline-flex items-center gap-1">
                    <BookOpen className="h-3 w-3" /> {ev.clause_id} {ev.policy_page_number ? `(Page ${ev.policy_page_number})` : ""}
                  </span>
                </div>
                <p className="text-sm text-slate-700">{ev.explanation}</p>
                <blockquote className="rounded-xl bg-white/75 border-l-4 border-teal-600 p-3.5 text-xs text-slate-700 italic">
                  &ldquo;{ev.clause_text}&rdquo;
                </blockquote>
                <div className="text-xs text-slate-500 flex flex-wrap gap-4">
                  <span>Evidence: {ev.claim_evidence}</span>
                  <span className="font-mono">Confidence: {Math.round(ev.confidence * 100)}%</span>
                  {ev.human_review_required && <span className="text-amber-800 font-bold">Human Review Required</span>}
                </div>
              </div>
            ))}
          </SpotlightCard>
        </div>
      )}

      {/* TAB 4: Anomalies & Itemized Bills */}
      {activeTab === "anomalies" && (
        <div className="space-y-6">
          <SpotlightCard interactive={false} className="p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Detected Billing &amp; Consistency Anomalies</h2>
            {anomalies.length === 0 ? (
              <div className="text-sm text-emerald-700 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4" /> No billing or consistency anomalies detected.
              </div>
            ) : (
              <div className="space-y-3">
                {anomalies.map((a) => (
                  <SpotlightCard key={a.id} className="p-4 space-y-2 bg-white/80">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge value={a.severity} />
                        <span className="text-xs font-mono font-bold text-slate-800">{a.category}</span>
                        {a.is_heuristic && (
                          <span className="rounded-full bg-violet-500/10 text-violet-900 border border-violet-500/25 px-2.5 py-0.5 text-[11px] font-bold">
                            Heuristic Signal (Not Confirmed Fraud)
                          </span>
                        )}
                        {a.is_overridden && (
                          <span className="rounded-full bg-slate-100 text-slate-700 px-2.5 py-0.5 text-[11px] font-bold">
                            Overridden: {a.override_reason}
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-mono text-slate-500">Confidence: {Math.round(a.confidence * 100)}%</span>
                    </div>
                    <p className="text-sm text-slate-800">{a.description}</p>
                    <div className="text-xs text-slate-600">
                      <strong>Affected:</strong> {a.affected_field_or_line} • <strong>Evidence:</strong> {a.supporting_evidence}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="text-xs font-semibold text-teal-800">
                        Recommended Action: {a.recommended_action}
                      </div>
                      {isStaff && !a.is_overridden && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionType("OVERRIDE_AI");
                            setOverrideAnomalyId(a.id);
                            setActiveTab("overview");
                          }}
                          className="btn-glass px-3 py-1 text-xs"
                        >
                          Override Flag
                        </button>
                      )}
                    </div>
                  </SpotlightCard>
                ))}
              </div>
            )}
          </SpotlightCard>

          {bills.map((bill) => (
            <SpotlightCard key={bill.id} interactive={false} className="overflow-x-auto">
              <div className="px-5 py-3.5 border-b border-slate-200/60 flex items-center justify-between text-sm">
                <span className="font-bold text-slate-900">Itemized Bill: <span className="font-mono">{bill.invoice_number}</span></span>
                <span className="text-xs text-slate-600 tabular-money">
                  Subtotal: {formatINR(bill.subtotal_amount)} | Claimed Total: <strong>{formatINR(bill.total_claimed_amount)}</strong>
                </span>
              </div>
              <table className="min-w-full divide-y divide-slate-200/60 text-xs">
                <thead className="bg-white/60 text-left font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">#</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5">Description</th>
                    <th className="px-4 py-2.5">Qty</th>
                    <th className="px-4 py-2.5">Unit</th>
                    <th className="px-4 py-2.5">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/40">
                  {bill.lines.map((l) => (
                    <tr key={l.id} className={`transition-colors hover:bg-white/80 ${l.is_non_medical ? "bg-amber-500/10" : ""}`}>
                      <td className="px-4 py-2.5 font-mono">{l.line_number}</td>
                      <td className="px-4 py-2.5 font-mono">{l.service_date || "—"}</td>
                      <td className="px-4 py-2.5">{l.category}</td>
                      <td className="px-4 py-2.5 font-semibold">
                        {l.description}
                        {l.is_non_medical && (
                          <span className="ml-2 rounded-full bg-amber-500/20 text-amber-900 px-2 py-0.5 text-[10px] font-bold">
                            Non-Medical
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono">{l.quantity}</td>
                      <td className="px-4 py-2.5 tabular-money">{formatINR(l.unit_price)}</td>
                      <td className="px-4 py-2.5 font-bold tabular-money">{formatINR(l.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SpotlightCard>
          ))}
        </div>
      )}

      {/* TAB 5: Journey Timeline */}
      {activeTab === "timeline" && (
        <SpotlightCard interactive={false} className="p-6 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">Claim Journey &amp; Ownership History</h2>
          <ol className="relative border-l-2 border-teal-500/30 ml-3 space-y-5">
            {status_history.map((h) => (
              <li key={h.id} className="ml-6">
                <span className="absolute -left-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-teal-600 text-white ring-4 ring-white shadow">
                  <Clock className="h-3 w-3" />
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={h.to_status} />
                  <span className="text-xs font-mono text-slate-500">{formatDateTime(h.created_at)}</span>
                  <span className="text-xs font-semibold text-slate-700">Owner: {h.owner_name}</span>
                </div>
                <p className="text-xs text-slate-600 mt-1">{h.reason}</p>
              </li>
            ))}
          </ol>
        </SpotlightCard>
      )}

      {/* TAB 6: Audit Trail */}
      {activeTab === "audit" && (
        <SpotlightCard interactive={false} className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200/60 text-xs">
            <thead className="bg-white/60 text-left font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Event Type</th>
                <th className="px-4 py-3">Transition</th>
                <th className="px-4 py-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/40">
              {audit_events.map((ev) => (
                <tr key={ev.id} className="hover:bg-white/80">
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
      )}

      {/* Confirmation Dialog */}
      {confirmOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="glass-panel bg-white/95 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-amber-700 font-bold">
              <ShieldAlert className="h-5 w-5" />
              Confirm Reviewer Action: {actionType.replace(/_/g, " ")}
            </div>
            <p className="text-sm text-slate-600">
              This action will update claim <strong className="font-mono">{claim.claim_number}</strong> and record an immutable audit trail event under your account ({user?.full_name}).
            </p>
            {reviewerActionMut.error && (
              <p role="alert" className="text-xs font-medium text-rose-600">
                {reviewerActionMut.error instanceof Error ? reviewerActionMut.error.message : "Action failed"}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmOpen(false)} className="btn-glass px-4 py-2 text-sm">
                Cancel
              </button>
              <button
                type="button"
                disabled={reviewerActionMut.isPending}
                onClick={() => reviewerActionMut.mutate()}
                className="btn-luminous px-4 py-2 text-sm"
              >
                {reviewerActionMut.isPending ? "Saving..." : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Field Correction Dialog */}
      {editingField && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="glass-panel bg-white/95 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-bold text-slate-900">Correct Field: {editingField.name}</h3>
            <input
              value={editingField.value}
              onChange={(e) => setEditingField({ ...editingField, value: e.target.value })}
              className="w-full glass-input px-3 py-2 text-sm"
            />
            <input
              value={correctionReason}
              onChange={(e) => setCorrectionReason(e.target.value)}
              placeholder="Reason for manual correction (required)..."
              className="w-full glass-input px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingField(null)} className="btn-glass px-4 py-2 text-sm">
                Cancel
              </button>
              <button
                type="button"
                disabled={correctionReason.trim().length < 3 || correctFieldMut.isPending}
                onClick={() => correctFieldMut.mutate()}
                className="btn-luminous px-4 py-2 text-sm disabled:opacity-40"
              >
                Save Correction
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
