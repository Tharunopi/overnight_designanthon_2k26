import React, { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Activity,
  BookOpen,
  Building2,
  ClipboardCheck,
  FilePlus2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldAlert,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

export const Layout: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const navItems = [
    { to: "/", label: "Dashboard", icon: LayoutDashboard, roles: ["patient", "hospital", "reviewer", "manager", "admin"] },
    { to: "/queue", label: "Reviewer Queue", icon: ClipboardCheck, roles: ["reviewer", "manager", "admin"] },
    { to: "/claims/new", label: "New Claim Wizard", icon: FilePlus2, roles: ["hospital", "reviewer", "manager", "admin"] },
    { to: "/patient", label: "Patient Status", icon: UserCheck, roles: ["patient", "reviewer", "manager", "admin"] },
    { to: "/hospital", label: "Hospital Portal", icon: Building2, roles: ["hospital", "reviewer", "manager", "admin"] },
    { to: "/policies", label: "Policy Clauses", icon: BookOpen, roles: ["patient", "hospital", "reviewer", "manager", "admin"] },
    { to: "/audit", label: "Audit Trail", icon: History, roles: ["reviewer", "manager", "admin"] },
    { to: "/admin", label: "Admin & Rules", icon: Settings, roles: ["admin", "manager"] },
  ].filter((item) => item.roles.includes(user.role));

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <div className="min-h-screen flex flex-col relative">
      {/* Top Frosted Status Ribbon */}
      <div className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-xl text-slate-100 text-xs px-4 py-2 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          <ShieldAlert className="h-3.5 w-3.5 text-amber-300 shrink-0" />
          <span>
            <strong className="text-white">DEMO WORKSPACE</strong> — Synthetic patient &amp; policy data · Mock AI/OCR · Human confirmation required for all claim decisions
          </span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[11px] text-teal-200 border border-white/10">
          <Sparkles className="h-3 w-3" /> v1.0.0-copilot
        </span>
      </div>

      <div className="flex flex-1">
        {/* Frosted Glass Sidebar */}
        <aside className="hidden md:flex md:w-72 md:flex-col p-4 pr-0">
          <div className="glass-panel flex-1 flex flex-col overflow-hidden">
            <div className="p-5 border-b border-slate-200/60 flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-teal-600 to-cyan-700 text-white flex items-center justify-center shadow-[0_8px_20px_-6px_rgba(13,148,136,0.6)]">
                <Activity className="h-5 w-5" />
              </div>
              <div>
                <div className="font-extrabold text-slate-900 tracking-tight leading-tight">Claims Copilot</div>
                <div className="text-[11px] font-medium text-teal-700">Cashless Health Intelligence</div>
              </div>
            </div>

            <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Main Navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/"}
                    className={({ isActive }) =>
                      `group flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 ${
                        isActive
                          ? "bg-gradient-to-r from-teal-700 to-cyan-700 text-white shadow-[0_8px_20px_-6px_rgba(13,148,136,0.55)]"
                          : "text-slate-700 hover:bg-white/90 hover:text-teal-800 hover:translate-x-1 hover:shadow-sm"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={`h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                            isActive ? "text-teal-100" : "text-slate-400 group-hover:text-teal-600"
                          }`}
                        />
                        <span>{item.label}</span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            <div className="p-4 border-t border-slate-200/60 bg-white/40 space-y-3">
              <div className="rounded-xl bg-white/70 border border-white p-3 text-xs space-y-1">
                <div className="font-bold text-slate-900 truncate">{user.full_name}</div>
                <div className="text-slate-500 truncate font-mono text-[11px]">{user.email}</div>
                <span className="mt-1 inline-flex items-center rounded-full bg-teal-500/15 border border-teal-500/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-teal-900">
                  {user.role}
                </span>
              </div>
              <button
                onClick={handleLogout}
                className="w-full btn-glass inline-flex items-center justify-center gap-2 px-3 py-2 text-xs"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile Header & Main Content */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="md:hidden m-3 mb-0 glass-panel px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-teal-600 to-cyan-700 text-white flex items-center justify-center">
                <Activity className="h-4 w-4" />
              </div>
              <span className="font-extrabold text-slate-900">Claims Copilot</span>
            </div>
            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label="Toggle navigation menu"
              className="p-2 rounded-xl bg-white/80 border border-slate-200 text-slate-700"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </header>

          {mobileOpen && (
            <div className="md:hidden m-3 mt-2 glass-panel p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/"}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold ${
                        isActive ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-white/80"
                      }`
                    }
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
              <button
                onClick={handleLogout}
                className="w-full text-left px-3 py-2 text-sm font-semibold text-rose-700"
              >
                Sign Out ({user.role})
              </button>
            </div>
          )}

          <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-7xl w-full mx-auto">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
};
