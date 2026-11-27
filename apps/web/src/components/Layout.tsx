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
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Demo Environment Banner */}
      <div className="bg-slate-900 text-slate-100 text-xs px-4 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span>
            <strong>DEMO MODE (Decision-Support Only):</strong> Synthetic patient/policy data &amp; Mock AI/OCR active. AI never issues autonomous final rejections.
          </span>
        </div>
        <span className="text-slate-300 font-mono">v1.0.0-demo</span>
      </div>

      <div className="flex flex-1">
        {/* Desktop Sidebar */}
        <aside className="hidden md:flex md:w-64 md:flex-col bg-white border-r border-slate-200">
          <div className="p-5 border-b border-slate-200 flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-brand-600 text-white flex items-center justify-center">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <div className="font-bold text-slate-900 leading-tight">Claims Copilot</div>
              <div className="text-xs text-slate-500">Cashless Health TPA</div>
            </div>
          </div>
          <nav className="flex-1 p-3 space-y-1" aria-label="Main Navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-brand-50 text-brand-700 border border-brand-100"
                        : "text-slate-700 hover:bg-slate-100"
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
          <div className="p-4 border-t border-slate-200 space-y-3">
            <div className="text-xs">
              <div className="font-semibold text-slate-900 truncate">{user.full_name}</div>
              <div className="text-slate-500 truncate">{user.email}</div>
              <span className="mt-1 inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-700">
                Role: {user.role}
              </span>
            </div>
            <button
              onClick={handleLogout}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </aside>

        {/* Mobile Header & Drawer */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="md:hidden bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-brand-600" />
              <span className="font-bold text-slate-900">Claims Copilot</span>
            </div>
            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label="Toggle navigation menu"
              className="p-2 rounded-lg border border-slate-200 text-slate-700"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </header>

          {mobileOpen && (
            <div className="md:hidden bg-white border-b border-slate-200 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/"}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium ${
                        isActive ? "bg-brand-50 text-brand-700" : "text-slate-700"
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
                className="w-full text-left px-3 py-2 text-sm font-medium text-rose-700"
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
