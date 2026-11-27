import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Search } from "lucide-react";
import { apiRequest } from "../api/client";
import { SpotlightCard } from "../components/SpotlightCard";

interface PolicySummary {
  id: string;
  policy_number: string;
  plan_name: string;
}

interface PolicyClauseItem {
  id: string;
  clause_id: string;
  title: string;
  section: string;
  page_number: number | null;
  clause_text: string;
  keywords: string[];
}

export const PoliciesPage: React.FC = () => {
  const [selectedPolicyId, setSelectedPolicyId] = useState("");
  const [search, setSearch] = useState("");

  const policiesQuery = useQuery({
    queryKey: ["policies"],
    queryFn: () => apiRequest<PolicySummary[]>("/policies"),
  });

  const activePolicyId = selectedPolicyId || policiesQuery.data?.[0]?.id || "";

  const clausesQuery = useQuery({
    queryKey: ["policy-clauses", activePolicyId, search],
    queryFn: () =>
      apiRequest<PolicyClauseItem[]>(
        `/policies/${activePolicyId}/clauses${search ? `?q=${encodeURIComponent(search)}` : ""}`
      ),
    enabled: Boolean(activePolicyId),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Policy Clause Viewer</h1>
          <p className="text-sm text-slate-500">
            Inspect exact preserved policy wording, stable clause IDs, and page references used for claim citations.
          </p>
        </div>
        <select
          aria-label="Select policy"
          value={activePolicyId}
          onChange={(e) => setSelectedPolicyId(e.target.value)}
          className="glass-input px-3 py-2 text-sm"
        >
          {(policiesQuery.data || []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.policy_number} — {p.plan_name}
            </option>
          ))}
        </select>
      </div>

      <div className="relative max-w-md">
        <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-2.5" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search clauses (e.g., waiting period, room rent, cosmetic)..."
          className="w-full glass-input pl-10 pr-3 py-2 text-sm"
        />
      </div>

      <div className="grid gap-4">
        {(clausesQuery.data || []).map((c) => (
          <SpotlightCard key={c.id} className="p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <BookOpen className="h-4 w-4 text-teal-700" />
                <span className="font-mono text-xs font-bold text-teal-900 bg-teal-500/15 border border-teal-500/25 px-2.5 py-0.5 rounded-full">
                  {c.clause_id}
                </span>
                <h2 className="text-sm font-bold text-slate-900">{c.title}</h2>
              </div>
              <span className="text-xs font-medium text-slate-500">{c.section} • Page {c.page_number ?? "—"}</span>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{c.clause_text}</p>
          </SpotlightCard>
        ))}
      </div>
    </div>
  );
};
