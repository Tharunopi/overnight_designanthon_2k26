import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useNavigate } from "react-router-dom";
import { Activity, AlertCircle, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  { role: "reviewer", label: "Claims Reviewer", email: "reviewer@claimscopilot.demo", desc: "Full queue, evidence, policy citations, decisions" },
  { role: "hospital", label: "Hospital TPA Desk", email: "hospital@claimscopilot.demo", desc: "Upload claim packets & respond to queries" },
  { role: "patient", label: "Patient Portal", email: "patient@claimscopilot.demo", desc: "Plain-language status & coverage estimate" },
  { role: "manager", label: "Operations Manager", email: "manager@claimscopilot.demo", desc: "Reassign workload & view SLA analytics" },
  { role: "admin", label: "Administrator", email: "admin@claimscopilot.demo", desc: "Configure rules, guidelines, users & reset demo" },
];

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const user = await login(values.email, values.password);
      if (user.role === "patient") navigate("/patient");
      else if (user.role === "hospital") navigate("/hospital");
      else navigate("/");
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Login failed");
    }
  };

  const quickFill = (email: string) => {
    setValue("email", email);
    setValue("password", "DemoPass@2026");
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="max-w-4xl w-full grid md:grid-cols-2 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-8 flex flex-col justify-between bg-slate-900 text-white">
          <div>
            <div className="flex items-center gap-2.5 mb-6">
              <div className="h-10 w-10 rounded-xl bg-brand-600 flex items-center justify-center">
                <Activity className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold">Claims Copilot</h1>
                <p className="text-xs text-slate-300">Cashless Health Insurance Decision Support</p>
              </div>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed mb-6">
              Explainable AI document intake, deterministic policy rule verification with exact clause citations, anomaly audit, and human-in-the-loop claim adjudication.
            </p>
            <div className="rounded-xl bg-slate-800/80 border border-slate-700 p-4 text-xs text-slate-300 space-y-1.5">
              <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" /> Demo-Only Credentials
              </div>
              <p>All seeded patients, policies, bills, and accounts are 100% synthetic demo data. Password for all demo accounts: <code className="text-white font-mono">DemoPass@2026</code></p>
            </div>
          </div>

          <div className="mt-6 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Quick-Fill Demo Account
            </div>
            <div className="grid gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.role}
                  type="button"
                  onClick={() => quickFill(acc.email)}
                  className="text-left rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 px-3 py-2 transition"
                >
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span>{acc.label}</span>
                    <span className="font-mono text-[11px] text-sky-300">{acc.email}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{acc.desc}</div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="p-8 flex flex-col justify-center">
          <h2 className="text-2xl font-bold text-slate-900">Sign in to Claims Copilot</h2>
          <p className="text-sm text-slate-500 mt-1 mb-6">
            Select a demo role on the left or enter your credentials below.
          </p>

          {serverError && (
            <div role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700 mb-1">
                Email Address
              </label>
              <input
                id="email"
                type="email"
                {...register("email")}
                placeholder="reviewer@claimscopilot.demo"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600"
              />
              {errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>}
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700 mb-1">
                Password
              </label>
              <input
                id="password"
                type="password"
                {...register("password")}
                placeholder="DemoPass@2026"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600"
              />
              {errors.password && <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-semibold py-2.5 text-sm transition"
            >
              {isSubmitting ? "Signing in..." : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
