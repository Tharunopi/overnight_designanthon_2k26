import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useNavigate } from "react-router-dom";
import { Activity, AlertCircle, ArrowRight, Lock, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth } from "../context/AuthContext";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  { role: "reviewer", label: "Claims Reviewer", email: "reviewer@claimscopilot.demo", desc: "Full queue, evidence, policy citations, decisions", tag: "ADJUDICATION" },
  { role: "hospital", label: "Hospital TPA Desk", email: "hospital@claimscopilot.demo", desc: "Upload claim packets & respond to queries", tag: "PROVIDER" },
  { role: "patient", label: "Patient Portal", email: "patient@claimscopilot.demo", desc: "Plain-language status & coverage estimate", tag: "MEMBER" },
  { role: "manager", label: "Operations Manager", email: "manager@claimscopilot.demo", desc: "Reassign workload & view SLA analytics", tag: "OPS LEAD" },
  { role: "admin", label: "Administrator", email: "admin@claimscopilot.demo", desc: "Configure rules, guidelines, users & reset demo", tag: "GOVERNANCE" },
];

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<string | null>(null);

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

  const quickFill = (email: string, role: string) => {
    setSelectedRole(role);
    setValue("email", email);
    setValue("password", "DemoPass@2026");
  };

  return (
    <div className="min-h-screen relative overflow-hidden flex items-center justify-center p-4 md:p-8 bg-slate-950">
      {/* Ambient Animated Aurora Orbs */}
      <div className="pointer-events-none absolute -top-24 -left-24 h-96 w-96 rounded-full bg-teal-500/25 blur-[110px]" />
      <div className="pointer-events-none absolute top-1/3 -right-24 h-[28rem] w-[28rem] rounded-full bg-cyan-500/20 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-24 left-1/3 h-80 w-80 rounded-full bg-emerald-500/15 blur-[110px]" />

      <div className="relative z-10 max-w-5xl w-full grid lg:grid-cols-12 rounded-3xl overflow-hidden border border-white/15 shadow-[0_32px_90px_-20px_rgba(0,0,0,0.7)] bg-slate-900/60 backdrop-blur-2xl">
        {/* Left Obsidian Glass Showcase */}
        <div className="lg:col-span-7 p-8 md:p-10 flex flex-col justify-between text-white border-b lg:border-b-0 lg:border-r border-white/10">
          <div>
            <div className="flex items-center justify-between gap-3 mb-7">
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 rounded-2xl bg-gradient-to-br from-teal-400 to-cyan-600 flex items-center justify-center shadow-[0_10px_28px_-6px_rgba(20,184,166,0.65)]">
                  <Activity className="h-6 w-6 text-slate-950" />
                </div>
                <div>
                  <h1 className="text-xl font-extrabold tracking-tight text-white">Claims Copilot</h1>
                  <p className="text-xs font-medium text-teal-300/90">Cashless Health Insurance Decision Support</p>
                </div>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[11px] font-semibold text-teal-200">
                <Sparkles className="h-3 w-3" /> Glass Edition
              </span>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed mb-6">
              Explainable AI document intake, deterministic policy rule verification with exact clause citations, anomaly audit, and human-in-the-loop claim adjudication.
            </p>

            <div className="rounded-2xl bg-white/[0.06] backdrop-blur-md border border-white/15 p-4 text-xs text-slate-300 space-y-1.5 mb-6">
              <div className="font-bold text-amber-300 flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 shrink-0" /> Demo-Only Credentials
              </div>
              <p>
                All seeded patients, policies, bills, and accounts are 100% synthetic demo data. Password for all demo accounts:{" "}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-teal-200 font-mono">DemoPass@2026</code>
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
              Quick-Fill Demo Account
            </div>
            <div className="grid gap-2.5">
              {DEMO_ACCOUNTS.map((acc) => {
                const isSelected = selectedRole === acc.role;
                return (
                  <button
                    key={acc.role}
                    type="button"
                    onClick={() => quickFill(acc.email, acc.role)}
                    className={`group text-left rounded-2xl border px-4 py-3 transition-all duration-200 flex items-center justify-between gap-3 ${
                      isSelected
                        ? "bg-teal-500/20 border-teal-400/60 shadow-[0_8px_24px_-8px_rgba(20,184,166,0.45)] -translate-y-0.5"
                        : "bg-white/[0.05] border-white/10 hover:bg-white/[0.11] hover:border-teal-400/40 hover:-translate-y-0.5"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-bold text-white">
                        <span>{acc.label}</span>
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-mono tracking-wider text-teal-200">
                          {acc.tag}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        <span className="font-mono text-sky-300/90">{acc.email}</span> · {acc.desc}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-teal-300 group-hover:translate-x-1 transition-all shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Frosted Light Sign-In Panel */}
        <div className="lg:col-span-5 p-8 md:p-10 flex flex-col justify-center bg-white/95 backdrop-blur-xl">
          <div className="mb-7">
            <span className="inline-flex items-center rounded-full bg-teal-50 border border-teal-200/80 px-2.5 py-0.5 text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-3">
              Secure Workspace Access
            </span>
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">Sign in to Claims Copilot</h2>
            <p className="text-sm text-slate-500 mt-1">
              Select a demo role on the left or enter your credentials below.
            </p>
          </div>

          {serverError && (
            <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50/90 p-3 text-sm text-rose-800 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  id="email"
                  type="email"
                  {...register("email")}
                  placeholder="reviewer@claimscopilot.demo"
                  className="w-full glass-input pl-10 pr-3.5 py-2.5 text-sm"
                />
              </div>
              {errors.email && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.email.message}</p>}
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  id="password"
                  type="password"
                  {...register("password")}
                  placeholder="DemoPass@2026"
                  className="w-full glass-input pl-10 pr-3.5 py-2.5 text-sm"
                />
              </div>
              {errors.password && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.password.message}</p>}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full btn-luminous py-3 text-sm flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span>{isSubmitting ? "Signing in..." : "Sign In"}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
