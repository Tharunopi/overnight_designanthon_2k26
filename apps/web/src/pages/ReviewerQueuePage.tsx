import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { apiRequest, ClaimSummary, formatINR } from "../api/client";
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
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Reviewer Work Queue</h1>
        <p className="text-sm text-slate-500">
          Filter by workflow status, anomaly risk, AI confidence, stage age, hospital, and claimed amount.
        </p>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            aria-label="Search claims"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Claim #, patient, diagnosis..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
          />
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All Confidence Levels</option>
          <option value="0.75">Low Confidence (&le; 75%)</option>
          <option value="0.60">Very Low Confidence (&le; 60%)</option>
        </select>

        <select
          aria-label="Filter by hospital"
          value={hospitalId}
          onChange={(e) => { setHospitalId(e.target.value); setPage(1); }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />

        <input
          type="number"
          aria-label="Minimum age in hours"
          value={minAgeHours}
          onChange={(e) => { setMinAgeHours(e.target.value); setPage(1); }}
          placeholder="Min Stage Age (hours)"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Reset Filters
        </button>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">Claim</th>
              <th className="px-4 py-3">Patient &amp; Hospital</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">AI Suggestion</th>
              <th className="px-4 py-3">Confidence</th>
              <th className="px-4 py-3">Claimed</th>
              <th className="px-4 py-3">Stage Age</th>
              <th className="px-4 py-3">Owner</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {queueQuery.isLoading ? (
              <tr><td colSpan={8} className="p-6 text-center text-slate-500">Loading reviewer queue...</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={8} className="p-6 text-center text-slate-500">No matching claims found.</td></tr>
            ) : (
              items.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link to={`/claims/${c.id}`} className="font-mono font-semibold text-brand-700 hover:underline">
                      {c.claim_number}
                    </Link>
                    {c.scenario_tag && (
                      <div className="text-[11px] text-slate-500">{c.scenario_tag}</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{c.patient_name}</div>
                    <div className="text-xs text-slate-500">{c.hospital_name}</div>
                  </td>
                  <td className="px-4 py-3"><StatusBadge value={c.status} /></td>
                  <td className="px-4 py-3">
                    {c.recommended_action ? <StatusBadge value={c.recommended_action} /> : "—"}
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    {c.overall_confidence !== null ? `${Math.round(c.overall_confidence * 100)}%` : "—"}
                  </td>
                  <td className="px-4 py-3 font-medium">{formatINR(c.claimed_amount)}</td>
                  <td className="px-4 py-3 text-slate-600">{c.time_in_stage_hours}h</td>
                  <td className="px-4 py-3 text-slate-700">{c.current_owner_name}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {queueQuery.data && (
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>
            Showing page {queueQuery.data.page} of {queueQuery.data.total_pages} ({queueQuery.data.total} claims)
          </span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              disabled={page >= queueQuery.data.total_pages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
