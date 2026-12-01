import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileSearch,
  Lock,
  Mail,
  Server,
  ShieldCheck,
  Volume2,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { getApiBaseUrl, setApiBaseUrl } from "../api/client";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const PLATFORM_PILLARS = [
  {
    icon: ShieldCheck,
    title: "Deterministic Clause Citations",
    desc: "Evaluates waiting periods, exclusions, room-rent sub-limits, deductibles, and network status against exact policy clauses.",
    badge: "RULES ENGINE",
  },
  {
    icon: FileSearch,
    title: "Vision OCR & Document Intake",
    desc: "Extracts structured line items from bills, discharge summaries, and handwritten prescriptions with evidence pinning.",
    badge: "DOCUMENT AI",
  },
  {
    icon: Volume2,
    title: "Multilingual Voice Status Agent",
    desc: "Real-time claim status, policy coverage, and missing-document answers across English, Hindi, Tamil, Telugu, and Spanish.",
    badge: "VOICE COPILOT",
  },
  {
    icon: CheckCircle2,
    title: "Reviewer-in-the-Loop Governance",
    desc: "Role-scoped portals for adjudicators, hospitals, patients, and ops leads backed by an immutable audit trail.",
    badge: "AUDIT READY",
  },
];

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [apiUrlInput, setApiUrlInput] = useState(() => getApiBaseUrl());
  const [apiSavedMsg, setApiSavedMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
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
      const msg = err instanceof Error ? err.message : "Login failed";
      setServerError(msg);
      if (msg.toLowerCase().includes("cannot reach backend api")) {
        setShowApiConfig(true);
      }
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden flex items-center justify-center p-4 md:p-8 bg-slate-950">
      {/* Ambient Aurora Orbs */}
      <div className="pointer-events-none absolute -top-24 -left-24 h-96 w-96 rounded-full bg-teal-500/25 blur-[110px]" />
      <div className="pointer-events-none absolute top-1/3 -right-24 h-[28rem] w-[28rem] rounded-full bg-cyan-500/20 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-24 left-1/3 h-80 w-80 rounded-full bg-emerald-500/15 blur-[110px]" />

      <div className="relative z-10 max-w-5xl w-full grid lg:grid-cols-12 rounded-3xl overflow-hidden border border-white/15 shadow-[0_32px_90px_-20px_rgba(0,0,0,0.7)] bg-slate-900/60 backdrop-blur-2xl">
        {/* Left Obsidian Glass Overview */}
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
                <ShieldCheck className="h-3.5 w-3.5" /> Enterprise Platform
              </span>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed mb-7">
              Accelerate pre-authorization and cashless claim settlement with evidence-linked AI extraction, deterministic policy rule validation, billing anomaly detection, and full audit governance.
            </p>
          </div>

          <div className="space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
              Platform Capabilities
            </div>
            <div className="grid gap-3">
              {PLATFORM_PILLARS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-3.5 flex items-start gap-3.5 transition-colors hover:bg-white/[0.08]"
                  >
                    <div className="h-9 w-9 rounded-xl bg-teal-500/15 border border-teal-400/25 flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="h-4 w-4 text-teal-300" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-bold text-white">
                        <span>{item.title}</span>
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-mono tracking-wider text-teal-200">
                          {item.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{item.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Frosted Sign-In Panel */}
        <div className="lg:col-span-5 p-8 md:p-10 flex flex-col justify-center bg-white/95 backdrop-blur-xl">
          <div className="mb-7">
            <span className="inline-flex items-center rounded-full bg-teal-50 border border-teal-200/80 px-2.5 py-0.5 text-[11px] font-bold text-teal-800 uppercase tracking-wider mb-3">
              Role-Based Access Control
            </span>
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">Sign in to Claims Copilot</h2>
            <p className="text-sm text-slate-500 mt-1">
              Enter your organization credentials to access your claims workspace.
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
                  autoComplete="email"
                  {...register("email")}
                  placeholder="name@organization.com"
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
                  autoComplete="current-password"
                  {...register("password")}
                  placeholder="Enter your password"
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

          <div className="mt-6 pt-4 border-t border-slate-200/70 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>PBKDF2-SHA256 &amp; signed JWT authentication</span>
              <button
                type="button"
                onClick={() => {
                  setShowApiConfig((v) => !v);
                  setApiSavedMsg(null);
                }}
                className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800"
              >
                <Server className="h-3 w-3" />
                <span>API Endpoint</span>
              </button>
            </div>

            {showApiConfig && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3 space-y-2">
                <label htmlFor="api-base-url" className="block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  Backend API Base URL
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="api-base-url"
                    type="url"
                    value={apiUrlInput}
                    onChange={(e) => setApiUrlInput(e.target.value)}
                    placeholder="https://api.example.com/api/v1"
                    className="flex-1 glass-input px-2.5 py-1.5 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setApiBaseUrl(apiUrlInput);
                      setApiSavedMsg("Saved API endpoint.");
                    }}
                    className="btn-glass px-2.5 py-1.5 text-xs"
                  >
                    Save
                  </button>
                </div>
                {apiSavedMsg && <p className="text-[11px] font-medium text-emerald-700">{apiSavedMsg}</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
