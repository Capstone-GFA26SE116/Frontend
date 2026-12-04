import { useMemo } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import { isAdminUser } from "../../auth/types";
import { MetanoiaLogo } from "../../components/MetanoiaLogo";
import "./admin.css";

/**
 * Admin area layout.
 *
 * - Left sidebar: navigation across the Admin modules.
 * - Header: breadcrumb + button back to the app + Admin avatar.
 *
 * All class names use the `.adm-*` prefix (see `admin.css`).
 */

interface AdminNavItem {
  to: string;
  label: string;
  icon: string;
  /** Child paths also count as active (e.g. `/admin/users/abc`). */
  matchPrefix?: string;
  /** Short description shown under the page title. */
  description?: string;
}

const ADMIN_NAV: AdminNavItem[] = [
  {
    to: "/admin",
    label: "Overview",
    icon: "dashboard",
    matchPrefix: "/admin",
    description: "Revenue, user and subscription plan metrics.",
  },
  {
    to: "/admin/revenue",
    label: "Revenue",
    icon: "monitoring",
    description: "Revenue reports by day, month or subscription plan.",
  },
  {
    to: "/admin/users",
    label: "Users",
    icon: "group",
    description: "Search, change roles, lock or delete accounts.",
  },
  {
    to: "/admin/plans",
    label: "Subscription plans",
    icon: "workspace_premium",
    description: "Create, edit and disable subscription plans.",
  },
  {
    to: "/admin/transactions",
    label: "Transactions & Invoices",
    icon: "receipt_long",
    description: "Track payment transactions and issued invoices.",
  },
  {
    to: "/admin/groups",
    label: "Groups",
    icon: "groups",
    description: "Manage work groups: members, progress, archiving and restoring.",
  },
  {
    to: "/admin/audit-logs",
    label: "Audit log",
    icon: "history",
    description: "Every change made by an Admin, together with the operation reason.",
  },
  {
    to: "/admin/maintenance",
    label: "Data maintenance",
    icon: "build",
    description: "Check data integrity and sync project status.",
  },
];

export function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  /** Currently open module — used for the breadcrumb + page description. */
  const activeItem = useMemo(() => {
    const exact = ADMIN_NAV.find((item) => item.to === location.pathname);
    if (exact) return exact;
    return ADMIN_NAV.find(
      (item) =>
        item.matchPrefix &&
        location.pathname.startsWith(item.matchPrefix) &&
        item.to !== "/admin",
    );
  }, [location.pathname]);

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="adm">
      {/* ============ Sidebar ============ */}
      <aside className="adm-sidebar">
        <div className="adm-sidebar__brand">
          <Link to="/admin" className="adm-brand-link" aria-label="METANOIA Admin">
            <MetanoiaLogo size={28} tone="dark" />
            <span className="adm-brand-text">
              <strong>METANOIA</strong>
              <span>Console</span>
            </span>
          </Link>
          <span className="adm-badge">Admin</span>
        </div>

        <nav className="adm-nav" aria-label="Admin">
          {ADMIN_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/admin"}
              className={({ isActive }) =>
                "adm-nav-item" +
                (isActive || (item.matchPrefix && location.pathname.startsWith(item.matchPrefix))
                  ? " adm-nav-item--active"
                  : "")
              }
            >
              <span className="material-symbols-outlined adm-nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span className="adm-nav-label">{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="adm-sidebar__foot">
          <Link to="/dashboard" className="adm-back-link">
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_back
            </span>
            Back to METANOIA
          </Link>
          <div className="adm-admin-card">
            <div className="adm-admin-card__top">
              {user?.avatarUrl ? (
                <img
                  className="adm-admin-card__avatar"
                  src={user.avatarUrl}
                  alt=""
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = "none";
                  }}
                />
              ) : (
                <span className="adm-admin-card__avatar adm-admin-card__avatar--fallback">
                  <span className="material-symbols-outlined" aria-hidden="true">
                    shield_person
                  </span>
                </span>
              )}
              <div className="adm-admin-card__info">
                <strong>{user?.name ?? "Admin"}</strong>
                <span>{user?.email}</span>
              </div>
            </div>
            <button
              type="button"
              className="adm-btn adm-btn--outline adm-btn--sm adm-btn--block"
              onClick={handleLogout}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                logout
              </span>
              Log out
            </button>
          </div>
        </div>
      </aside>

      {/* ============ Main ============ */}
      <div className="adm-main">
        <header className="adm-topbar">
          <div className="adm-topbar__left">
            <span className="adm-topbar__eyebrow">METANOIA CONTROL</span>
            <span className="adm-topbar__divider" aria-hidden="true" />
            {/* Breadcrumb of the current module */}
            <nav className="adm-crumb" aria-label="Admin path">
              <Link to="/admin" className="adm-crumb__link">
                Admin
              </Link>
              {activeItem && activeItem.to !== "/admin" && (
                <>
                  <span className="material-symbols-outlined adm-crumb__sep" aria-hidden="true">
                    chevron_right
                  </span>
                  <span className="adm-crumb__current">{activeItem.label}</span>
                </>
              )}
            </nav>
          </div>
          <div className="adm-topbar__right">
            <span className="adm-topbar__role">
              <span className="material-symbols-outlined" aria-hidden="true">
                shield
              </span>
              {isAdminUser(user) ? "Administrator" : "Restricted access"}
            </span>
            <span className="adm-topbar__divider" aria-hidden="true" />
            <span className="adm-live-dot" aria-hidden="true" />
            <span className="adm-topbar__status">System operational</span>
          </div>
        </header>

        <main className="adm-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
