import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowRight, Bell, ChevronRight, Clock, FileCheck2, FilePlus2, IndianRupee, ShieldAlert } from "lucide-react";
import { apiRequest, ClaimSummary, formatINR } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { SpotlightCard } from "../components/SpotlightCard";
import { StatusBadge } from "../components/StatusBadge";

interface AnalyticsSummary {
  total_claims: number;
  total_claimed_amount: string;
  total_estimated_insurer_pay: string;
  status_breakdown: Array<{ status: string; count: number }>;
  aging_buckets: Array<{ bucket: string; count: number }>;
}

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const isStaff = user && ["reviewer", "manager", "admin"].includes(user.role);

  const claimsQuery = useQuery({
    queryKey: ["claims-dashboard"],
    queryFn: () => apiRequest<{ items: ClaimSummary[]; total: number }>("/claims?page_size=50"),
  });

  const analyticsQuery = useQuery({
    queryKey: ["analytics-summary"],
    queryFn: () => apiRequest<AnalyticsSummary>("/analytics/summary"),
    enabled: Boolean(isStaff),
  });

  const notificationsQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: () =>
      apiRequest<
        Array<{ id: string; claim_id: string | null; channel: string; subject: string; message: string; created_at: string }>
      >("/notifications"),
  });

  const claims = claimsQuery.data?.items || [];

  return (
    <div className="space-y-6">
      {/* Hero Glass Header */}
      <SpotlightCard interactive={false} className="p-6 md:p-7 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-teal-500/10 border border-teal-500/20 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-teal-800 mb-2">
            {user?.role} Command Center
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-slate-900">
            Welcome, {user?.full_name}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Real-time cashless claim intake, deterministic coverage verification, and human-in-the-loop routing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {user?.role !== "patient" && (
            <Link
              to="/claims/new"
              className="btn-luminous inline-flex items-center gap-2 px-4 py-2.5 text-sm"
            >
              <FilePlus2 className="h-4 w-4" />
              New Claim Packet
            </Link>
          )}
          {isStaff && (
            <Link
              to="/queue"
              className="btn-glass inline-flex items-center gap-2 px-4 py-2.5 text-sm"
            >
              Open Reviewer Queue
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </SpotlightCard>

      {/* Spotlight KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SpotlightCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Visible Claims</span>
            <div className="h-8 w-8 rounded-xl bg-teal-500/10 text-teal-700 flex items-center justify-center">
              <FileCheck2 className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-2 tabular-money">
            {claimsQuery.data?.total ?? "—"}
          </div>
          <div className="text-xs text-slate-500 mt-1">Scoped to active role permissions</div>
        </SpotlightCard>

        <SpotlightCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Ready / Under Review</span>
            <div className="h-8 w-8 rounded-xl bg-sky-500/10 text-sky-700 flex items-center justify-center">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-sky-700 mt-2 tabular-money">
            {claims.filter((c) => ["READY_FOR_REVIEW", "UNDER_REVIEW"].includes(c.status)).length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Awaiting adjudicator decision</div>
        </SpotlightCard>

        <SpotlightCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Info / Query Pending</span>
            <div className="h-8 w-8 rounded-xl bg-amber-500/15 text-amber-700 flex items-center justify-center">
              <ShieldAlert className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-amber-700 mt-2 tabular-money">
            {claims.filter((c) => ["INFORMATION_REQUIRED", "HOSPITAL_RESPONSE_PENDING"].includes(c.status)).length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Missing docs or hospital reply</div>
        </SpotlightCard>

        <SpotlightCard className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Total Claimed Value</span>
            <div className="h-8 w-8 rounded-xl bg-emerald-500/10 text-emerald-700 flex items-center justify-center">
              <IndianRupee className="h-4 w-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-2 tabular-money">
            {analyticsQuery.data
              ? formatINR(analyticsQuery.data.total_claimed_amount)
              : formatINR(claims.reduce((acc, c) => acc + Number(c.claimed_amount || 0), 0))}
          </div>
          <div className="text-xs text-slate-500 mt-1">Decimal-safe ledger totals</div>
        </SpotlightCard>
      </div>

      {/* Analytics Charts for Staff */}
      {isStaff && analyticsQuery.data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SpotlightCard interactive={false} className="p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-4">Claims by Workflow Status</h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analyticsQuery.data.status_breakdown}>
                  <XAxis dataKey="status" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" radius={[8, 8, 0, 0]} fill="#0f766e" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </SpotlightCard>

          <SpotlightCard interactive={false} className="p-5">
            <h2 className="text-sm font-bold text-slate-900 mb-4">Stage Aging &amp; Turnaround Buckets</h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analyticsQuery.data.aging_buckets}>
                  <XAxis dataKey="bucket" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                    {analyticsQuery.data.aging_buckets.map((entry, idx) => (
                      <Cell key={entry.bucket} fill={idx === 2 ? "#e11d48" : idx === 1 ? "#d97706" : "#0d9488"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </SpotlightCard>
        </div>
      )}

      {/* Recent Claims & Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SpotlightCard interactive={false} className="lg:col-span-2 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200/60 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Recent Cashless Claims</h2>
            <span className="text-xs text-slate-500">Hover &amp; click to inspect evidence &amp; citations</span>
          </div>
          {claimsQuery.isLoading ? (
            <div className="p-6 text-sm text-slate-500">Loading claims...</div>
          ) : claims.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">No claims available for this role.</div>
          ) : (
            <div className="divide-y divide-slate-200/50">
              {claims.slice(0, 8).map((c) => (
                <Link
                  key={c.id}
                  to={user?.role === "patient" ? "/patient" : `/claims/${c.id}`}
                  className="group flex items-center justify-between gap-4 px-6 py-4 transition-all duration-200 hover:bg-white/90 hover:pl-7"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-teal-800">{c.claim_number}</span>
                      <span className="text-slate-300">•</span>
                      <span className="text-sm font-semibold text-slate-900">{c.patient_name}</span>
                      {c.scenario_tag && (
                        <span className="text-[10px] font-mono rounded-full bg-slate-900/5 border border-slate-300/60 px-2 py-0.5 text-slate-600">
                          {c.scenario_tag}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                      <span>{c.procedure_name || c.diagnosis || "Procedure pending"}</span>
                      <span className="font-semibold text-slate-700 tabular-money">Claimed: {formatINR(c.claimed_amount)}</span>
                      <span>Owner: {c.current_owner_name}</span>
                      {c.overall_confidence !== null && (
                        <span className="font-mono font-semibold text-teal-800">
                          Conf: {Math.round(c.overall_confidence * 100)}%
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <StatusBadge value={c.status} />
                    <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-teal-600 group-hover:translate-x-1 transition-all" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </SpotlightCard>

        <SpotlightCard interactive={false} className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/60 flex items-center gap-2">
            <Bell className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-bold text-slate-900">Notifications (Mock Channels)</h2>
          </div>
          <div className="divide-y divide-slate-200/50 max-h-[28rem] overflow-y-auto">
            {(notificationsQuery.data || []).length === 0 ? (
              <div className="p-5 text-xs text-slate-500">No notifications yet.</div>
            ) : (
              (notificationsQuery.data || []).slice(0, 8).map((n) => (
                <div key={n.id} className="p-4 text-xs space-y-1 transition-colors hover:bg-white/70">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{n.subject}</span>
                    <span className="rounded-full bg-teal-500/10 border border-teal-500/20 px-2 py-0.5 text-[10px] font-mono font-semibold text-teal-900 shrink-0">
                      {n.channel}
                    </span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{n.message}</p>
                </div>
              ))
            )}
          </div>
        </SpotlightCard>
      </div>
    </div>
  );
};
