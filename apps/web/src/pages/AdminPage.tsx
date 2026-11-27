import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { apiRequest, formatINR } from "../api/client";
import { useAuth } from "../context/AuthContext";

export const AdminPage: React.FC = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("reviewer");
  const [newPassword, setNewPassword] = useState("DemoPass@2026");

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
      setMsg(`Created demo user ${newEmail} (${newRole}).`);
      setNewEmail("");
      setNewName("");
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
    queryFn: () => apiRequest<Array<{ id: string; email: string; full_name: string; role: string; is_demo: boolean }>>("/users"),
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
    mutationFn: () => apiRequest("/demo/reset-seed", { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries();
      setMsg("Demo dataset reset and re-seeded with all 12 scenarios.");
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Administration &amp; Rule Configuration</h1>
          <p className="text-sm text-slate-500">Manage deterministic policy rules, clinical length-of-stay guidelines, and demo environment state.</p>
        </div>
        {user?.role === "admin" && (
          <button
            type="button"
            disabled={resetSeedMut.isPending}
            onClick={() => resetSeedMut.mutate()}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 text-xs font-semibold"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${resetSeedMut.isPending ? "animate-spin" : ""}`} />
            Reset &amp; Re-seed Demo Data
          </button>
        )}
      </div>

      {msg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-sm text-emerald-900">
          {msg}
        </div>
      )}
      {(errMsg || toggleRuleMut.error || resetSeedMut.error) && (
        <div role="alert" className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-sm text-rose-800">
          {errMsg ||
            (toggleRuleMut.error instanceof Error ? toggleRuleMut.error.message : null) ||
            (resetSeedMut.error instanceof Error ? resetSeedMut.error.message : "Operation failed")}
        </div>
      )}

      {/* Policy Rules */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Deterministic Policy Rules ({policiesQuery.data?.[0]?.policy_number || "Template"})
        </div>
        <div className="divide-y divide-slate-100">
          {(rulesQuery.data || []).map((r) => (
            <div key={r.id} className="px-5 py-3 flex items-center justify-between text-sm">
              <div>
                <div className="font-semibold text-slate-900">{r.rule_name}</div>
                <div className="text-xs text-slate-500 font-mono">
                  {r.rule_code} • Type: {r.rule_type} • Clause: {r.clause_id}
                </div>
              </div>
              {user?.role === "admin" && (
                <button
                  type="button"
                  onClick={() => toggleRuleMut.mutate({ id: r.id, is_enabled: !r.is_enabled })}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    r.is_enabled ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-slate-100 text-slate-600 border"
                  }`}
                >
                  {r.is_enabled ? "Enabled" : "Disabled"}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Clinical Guidelines */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Clinical Length-of-Stay &amp; Benchmark Reference Table
        </div>
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-left font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Procedure</th>
              <th className="px-4 py-2.5">Code</th>
              <th className="px-4 py-2.5">Expected LOS</th>
              <th className="px-4 py-2.5">Reference Cost</th>
              <th className="px-4 py-2.5">Clinical Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(guidelinesQuery.data || []).map((g) => (
              <tr key={g.id}>
                <td className="px-4 py-2.5 font-semibold capitalize">{g.procedure_keyword}</td>
                <td className="px-4 py-2.5 font-mono">{g.procedure_code}</td>
                <td className="px-4 py-2.5">{g.expected_min_los_days}–{g.expected_max_los_days} days</td>
                <td className="px-4 py-2.5">{formatINR(g.reference_cost)}</td>
                <td className="px-4 py-2.5 text-slate-600">{g.clinical_notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Demo Users */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Demo Users (Demo-Only Credentials)
        </div>
        {user?.role === "admin" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createUserMut.mutate();
            }}
            className="p-4 border-b border-slate-100 bg-slate-50 grid grid-cols-1 sm:grid-cols-5 gap-2"
          >
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full Name"
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="email@claimscopilot.demo"
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <select
              aria-label="New user role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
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
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Demo password"
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={createUserMut.isPending}
              className="rounded bg-brand-600 text-white px-3 py-1.5 text-xs font-semibold hover:bg-brand-700 disabled:opacity-50"
            >
              {createUserMut.isPending ? "Creating..." : "Create Demo User"}
            </button>
          </form>
        )}
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-left font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Name</th>
              <th className="px-4 py-2.5">Email</th>
              <th className="px-4 py-2.5">Role</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(usersQuery.data || []).map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-2.5 font-medium">{u.full_name}</td>
                <td className="px-4 py-2.5 font-mono">{u.email}</td>
                <td className="px-4 py-2.5 uppercase font-semibold">{u.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
