import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { apiRequest, formatINR } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { SpotlightCard } from "../components/SpotlightCard";

export const AdminPage: React.FC = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("reviewer");
  const [newPassword, setNewPassword] = useState("");

  const createUserMut = useMutation({
    mutationFn: () =>
      apiRequest("/users", {
        method: "POST",
        body: JSON.stringify({
          email: newEmail,
          full_name: newName,
          role: newRole,
          password: newPassword,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      setErrMsg(null);
      setMsg(`Provisioned user ${newEmail} (${newRole}).`);
      setNewEmail("");
      setNewName("");
      setNewPassword("");
    },
    onError: (err) => setErrMsg(err instanceof Error ? err.message : "Failed to create user"),
  });

  const policiesQuery = useQuery({
    queryKey: ["admin-policies"],
    queryFn: () => apiRequest<Array<{ id: string; policy_number: string; plan_name: string }>>("/policies"),
  });

  const firstPolicyId = policiesQuery.data?.[0]?.id || "";

  const rulesQuery = useQuery({
    queryKey: ["admin-rules", firstPolicyId],
    queryFn: () =>
      apiRequest<
        Array<{ id: string; rule_code: string; rule_name: string; rule_type: string; clause_id: string; is_enabled: boolean }>
      >(`/policies/${firstPolicyId}/rules`),
    enabled: Boolean(firstPolicyId),
  });

  const guidelinesQuery = useQuery({
    queryKey: ["clinical-guidelines"],
    queryFn: () =>
      apiRequest<
        Array<{
          id: string;
          procedure_keyword: string;
          procedure_code: string;
          expected_min_los_days: number;
          expected_max_los_days: number;
          reference_cost: string;
          clinical_notes: string;
        }>
      >("/guidelines"),
  });

  const usersQuery = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => apiRequest<Array<{ id: string; email: string; full_name: string; role: string; is_seeded: boolean }>>("/users"),
  });

  const toggleRuleMut = useMutation({
    mutationFn: ({ id, is_enabled }: { id: string; is_enabled: boolean }) =>
      apiRequest(`/policy-rules/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_enabled }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-rules", firstPolicyId] });
      setMsg("Policy rule configuration updated.");
    },
  });

  const resetSeedMut = useMutation({
    mutationFn: () => apiRequest("/admin/seed-reset", { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries();
      setMsg("Reference dataset reset and re-initialized across all 12 claim scenarios.");
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Administration &amp; Rule Configuration</h1>
          <p className="text-sm text-slate-500">Manage deterministic policy rules, clinical length-of-stay guidelines, and user access control.</p>
        </div>
        {user?.role === "admin" && (
          <button
            type="button"
            disabled={resetSeedMut.isPending}
            onClick={() => resetSeedMut.mutate()}
            className="btn-luminous inline-flex items-center gap-2 px-4 py-2 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${resetSeedMut.isPending ? "animate-spin" : ""}`} />
            Re-initialize Reference Data
          </button>
        )}
      </div>

      {msg && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/25 px-4 py-2.5 text-sm text-emerald-950">
          {msg}
        </div>
      )}
      {(errMsg || toggleRuleMut.error || resetSeedMut.error) && (
        <div role="alert" className="rounded-xl bg-rose-500/15 border border-rose-500/25 px-4 py-2.5 text-sm text-rose-900">
          {errMsg ||
            (toggleRuleMut.error instanceof Error ? toggleRuleMut.error.message : null) ||
            (resetSeedMut.error instanceof Error ? resetSeedMut.error.message : "Operation failed")}
        </div>
      )}

      {/* Policy Rules */}
      <SpotlightCard interactive={false} className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/60 text-sm font-bold text-slate-900">
          Deterministic Policy Rules ({policiesQuery.data?.[0]?.policy_number || "Template"})
        </div>
        <div className="divide-y divide-slate-200/50">
          {(rulesQuery.data || []).map((r) => (
            <div key={r.id} className="px-5 py-3.5 flex items-center justify-between text-sm transition-colors hover:bg-white/70">
              <div>
                <div className="font-bold text-slate-900">{r.rule_name}</div>
                <div className="text-xs text-slate-500 font-mono">
                  {r.rule_code} • Type: {r.rule_type} • Clause: {r.clause_id}
                </div>
              </div>
              {user?.role === "admin" && (
                <button
                  type="button"
                  onClick={() => toggleRuleMut.mutate({ id: r.id, is_enabled: !r.is_enabled })}
                  className={`rounded-full px-3.5 py-1 text-xs font-bold transition-all ${
                    r.is_enabled
                      ? "bg-emerald-500/15 text-emerald-900 border border-emerald-500/30 hover:bg-emerald-500/25"
                      : "bg-slate-200/70 text-slate-600 border border-slate-300"
                  }`}
                >
                  {r.is_enabled ? "Enabled" : "Disabled"}
                </button>
              )}
            </div>
          ))}
        </div>
      </SpotlightCard>

      {/* Clinical Guidelines */}
      <SpotlightCard interactive={false} className="overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-200/60 text-sm font-bold text-slate-900">
          Clinical Length-of-Stay &amp; Benchmark Reference Table
        </div>
        <table className="min-w-full divide-y divide-slate-200/60 text-xs">
          <thead className="bg-white/60 text-left font-bold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Procedure</th>
              <th className="px-4 py-2.5">Code</th>
              <th className="px-4 py-2.5">Expected LOS</th>
              <th className="px-4 py-2.5">Reference Cost</th>
              <th className="px-4 py-2.5">Clinical Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/40">
            {(guidelinesQuery.data || []).map((g) => (
              <tr key={g.id} className="hover:bg-white/80">
                <td className="px-4 py-2.5 font-bold capitalize">{g.procedure_keyword}</td>
                <td className="px-4 py-2.5 font-mono">{g.procedure_code}</td>
                <td className="px-4 py-2.5 font-mono">{g.expected_min_los_days}–{g.expected_max_los_days} days</td>
                <td className="px-4 py-2.5 tabular-money font-semibold">{formatINR(g.reference_cost)}</td>
                <td className="px-4 py-2.5 text-slate-600">{g.clinical_notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </SpotlightCard>

      {/* Users & Access Control */}
      <SpotlightCard interactive={false} className="overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-200/60 text-sm font-bold text-slate-900">
          User Directory &amp; Access Provisioning
        </div>
        {user?.role === "admin" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createUserMut.mutate();
            }}
            className="p-4 border-b border-slate-200/60 bg-white/50 grid grid-cols-1 sm:grid-cols-5 gap-2"
          >
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full Name"
              className="glass-input px-2.5 py-1.5 text-xs"
            />
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="user@claimscopilot.ai"
              className="glass-input px-2.5 py-1.5 text-xs"
            />
            <select
              aria-label="New user role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              className="glass-input px-2.5 py-1.5 text-xs"
            >
              <option value="reviewer">Reviewer</option>
              <option value="hospital">Hospital</option>
              <option value="patient">Patient</option>
              <option value="manager">Manager</option>
              <option value="admin">Admin</option>
            </select>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Password (min 8 chars)"
              className="glass-input px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={createUserMut.isPending}
              className="btn-luminous px-3 py-1.5 text-xs disabled:opacity-50"
            >
              {createUserMut.isPending ? "Provisioning..." : "Provision User"}
            </button>
          </form>
        )}
        <table className="min-w-full divide-y divide-slate-200/60 text-xs">
          <thead className="bg-white/60 text-left font-bold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Name</th>
              <th className="px-4 py-2.5">Email</th>
              <th className="px-4 py-2.5">Role</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/40">
            {(usersQuery.data || []).map((u) => (
              <tr key={u.id} className="hover:bg-white/80">
                <td className="px-4 py-2.5 font-semibold">{u.full_name}</td>
                <td className="px-4 py-2.5 font-mono">{u.email}</td>
                <td className="px-4 py-2.5 uppercase font-bold text-teal-800">{u.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </SpotlightCard>
    </div>
  );
};
