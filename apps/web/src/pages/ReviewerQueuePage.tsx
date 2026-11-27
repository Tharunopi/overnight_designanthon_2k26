import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { apiRequest, ClaimSummary, formatINR } from "../api/client";
import { SpotlightCard } from "../components/SpotlightCard";
import { StatusBadge } from "../components/StatusBadge";

export const ReviewerQueuePage: React.FC = () => {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [riskLevel, setRiskLevel] = useState("");
  const [maxConfidence, setMaxConfidence] = useState("");
  const [minAmount, setMinAmount] = useState("");
  const [hospitalId, setHospitalId] = useState("");
  const [minAgeHours, setMinAgeHours] = useState("");
  const [page, setPage] = useState(1);

  const refQuery = useQuery({
    queryKey: ["reference-data"],
    queryFn: () =>
      apiRequest<{ hospitals: Array<{ id: string; name: string }> }>("/reference-data"),
  });

  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("page_size", "10");
  if (search) params.set("search", search);
  if (statusFilter) params.set("status", statusFilter);
  if (riskLevel) params.set("risk_level", riskLevel);
  if (maxConfidence) params.set("max_confidence", maxConfidence);
  if (minAmount) params.set("min_amount", minAmount);
  if (hospitalId) params.set("hospital_id", hospitalId);
  if (minAgeHours) params.set("min_age_hours", minAgeHours);

  const queueQuery = useQuery({
    queryKey: ["reviewer-queue", params.toString()],
    queryFn: () =>
      apiRequest<{
        items: ClaimSummary[];
        total: number;
        page: number;
        total_pages: number;
      }>(`/claims?${params.toString()}`),
  });

  const items = queueQuery.data?.items || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/10 border border-teal-500/20 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-teal-800 mb-1.5">
            <SlidersHorizontal className="h-3 w-3" /> Adjudication Workbench
          </span>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Reviewer Work Queue</h1>
          <p className="text-sm text-slate-500">
            Filter by workflow status, anomaly risk, AI confidence, stage age, hospital, and claimed amount.
          </p>
        </div>
      </div>

      {/* Glass Filter Bar */}
      <SpotlightCard interactive={false} className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            aria-label="Search claims"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Claim #, patient, diagnosis..."
            className="w-full glass-input pl-9 pr-3 py-2 text-sm"
          />
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="glass-input px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="READY_FOR_REVIEW">Ready for Review</option>
          <option value="UNDER_REVIEW">Under Review</option>
          <option value="INFORMATION_REQUIRED">Information Required</option>
          <option value="HOSPITAL_RESPONSE_PENDING">Hospital Response Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>

        <select
          aria-label="Filter by anomaly risk"
          value={riskLevel}
          onChange={(e) => { setRiskLevel(e.target.value); setPage(1); }}
          className="glass-input px-3 py-2 text-sm"
        >
          <option value="">All Risk Levels</option>
          <option value="HIGH">High Risk (&ge; 35%)</option>
          <option value="MEDIUM">Medium Risk (15–34%)</option>
          <option value="LOW">Low Risk (&lt; 15%)</option>
        </select>

        <select
          aria-label="Filter by confidence"
          value={maxConfidence}
          onChange={(e) => { setMaxConfidence(e.target.value); setPage(1); }}
          className="glass-input px-3 py-2 text-sm"
        >
          <option value="">All Confidence Levels</option>
          <option value="0.75">Low Confidence (&le; 75%)</option>
          <option value="0.60">Very Low Confidence (&le; 60%)</option>
        </select>

        <select
          aria-label="Filter by hospital"
          value={hospitalId}
          onChange={(e) => { setHospitalId(e.target.value); setPage(1); }}
          className="glass-input px-3 py-2 text-sm"
        >
          <option value="">All Hospitals</option>
          {(refQuery.data?.hospitals || []).map((h) => (
            <option key={h.id} value={h.id}>{h.name}</option>
          ))}
        </select>

        <input
          type="number"
          aria-label="Minimum claimed amount"
          value={minAmount}
          onChange={(e) => { setMinAmount(e.target.value); setPage(1); }}
          placeholder="Min Claimed INR"
          className="glass-input px-3 py-2 text-sm"
        />

        <input
          type="number"
          aria-label="Minimum age in hours"
          value={minAgeHours}
          onChange={(e) => { setMinAgeHours(e.target.value); setPage(1); }}
          placeholder="Min Stage Age (hours)"
          className="glass-input px-3 py-2 text-sm"
        />

        <button
          type="button"
          onClick={() => {
            setSearch("");
            setStatusFilter("");
            setRiskLevel("");
            setMaxConfidence("");
            setHospitalId("");
            setMinAmount("");
            setMinAgeHours("");
            setPage(1);
          }}
          className="btn-glass inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Filters
        </button>
      </SpotlightCard>

      {/* Table */}
      <SpotlightCard interactive={false} className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200/70 text-sm">
          <thead className="bg-white/60 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3.5">Claim</th>
              <th className="px-4 py-3.5">Patient &amp; Hospital</th>
              <th className="px-4 py-3.5">Status</th>
              <th className="px-4 py-3.5">AI Suggestion</th>
              <th className="px-4 py-3.5">Confidence</th>
              <th className="px-4 py-3.5">Claimed</th>
              <th className="px-4 py-3.5">Stage Age</th>
              <th className="px-4 py-3.5">Owner</th>
              <th className="px-3 py-3.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/50">
            {queueQuery.isLoading ? (
              <tr><td colSpan={9} className="p-8 text-center text-slate-500">Loading reviewer queue...</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={9} className="p-8 text-center text-slate-500">No matching claims found.</td></tr>
            ) : (
              items.map((c) => (
                <tr key={c.id} className="group transition-colors duration-150 hover:bg-white/85">
                  <td className="px-4 py-3.5">
                    <Link to={`/claims/${c.id}`} className="font-mono font-bold text-teal-800 hover:text-teal-600 hover:underline">
                      {c.claim_number}
                    </Link>
                    {c.scenario_tag && (
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">{c.scenario_tag}</div>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-semibold text-slate-900">{c.patient_name}</div>
                    <div className="text-xs text-slate-500">{c.hospital_name}</div>
                  </td>
                  <td className="px-4 py-3.5"><StatusBadge value={c.status} /></td>
                  <td className="px-4 py-3.5">
                    {c.recommended_action ? <StatusBadge value={c.recommended_action} /> : "—"}
                  </td>
                  <td className="px-4 py-3.5 font-mono font-bold text-slate-900">
                    {c.overall_confidence !== null ? `${Math.round(c.overall_confidence * 100)}%` : "—"}
                  </td>
                  <td className="px-4 py-3.5 font-semibold tabular-money text-slate-900">{formatINR(c.claimed_amount)}</td>
                  <td className="px-4 py-3.5 font-mono text-xs text-slate-600">{c.time_in_stage_hours}h</td>
                  <td className="px-4 py-3.5 text-slate-700 text-xs font-medium">{c.current_owner_name}</td>
                  <td className="px-3 py-3.5">
                    <Link to={`/claims/${c.id}`} aria-label={`Open ${c.claim_number}`} className="text-slate-300 group-hover:text-teal-600 transition-colors">
                      <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" />
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </SpotlightCard>

      {/* Pagination */}
      {queueQuery.data && (
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>
            Showing page <strong>{queueQuery.data.page}</strong> of <strong>{queueQuery.data.total_pages}</strong> ({queueQuery.data.total} claims)
          </span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="btn-glass px-3.5 py-1.5 text-xs disabled:opacity-40"
            >
              Previous
            </button>
            <button
              disabled={page >= queueQuery.data.total_pages}
              onClick={() => setPage((p) => p + 1)}
              className="btn-glass px-3.5 py-1.5 text-xs disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
