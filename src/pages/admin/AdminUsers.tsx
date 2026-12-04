import { useCallback, useState } from "react";
import {
  createAdminUser,
  deleteAdminUser,
  getAdminUser,
  listAdminUsers,
  restoreAdminUser,
  updateAdminUser,
} from "../../lib/admin-api";
import type {
  AdminUserListItemDto,
  AdminUserRequestDto,
} from "../../lib/admin-api";
import {
  AdminConfirmDialog,
  AdminEmptyState,
  AdminErrorState,
  AdminLoading,
  AdminModal,
  AdminPagination,
  AdminPill,
  AdminReasonField,
  AdminToast,
} from "./admin-shared";
import { EMPTY_TOAST } from "./admin-constants";
import type { AdminToastState } from "./admin-constants";
import { useAdminLoad } from "./useAdminLoad";
import "./admin.css";

/**
 * User management page.
 *
 * API: GET/POST /api/admin/users, GET/PUT/DELETE /api/admin/users/{id},
 *      POST /api/admin/users/{id}/restore
 *
 * Important rules (ADMIN_FE.md section 3):
 *  - Changing `role` → reason REQUIRED (X-Admin-Reason header).
 *  - Locking an account (DELETE) → reason REQUIRED.
 *  - The last Admin cannot be deleted or demoted; an Admin cannot delete themselves.
 *  - A role change only applies to new tokens.
 */

const VND = new Intl.NumberFormat("en-US");

/**
 * Roles accepted by the backend.
 *
 * BE only knows two roles: `Admin` and `Freelancer` (see `FE_CHANGES.md`
 * section 1.1 — new accounts are created with role `Freelancer`).
 */
const ROLE_OPTIONS = ["Admin", "Freelancer"];

const PAGE_SIZE = 20;

function formatVnd(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${VND.format(value)} VND`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function roleTone(role: string): "accent" | "neutral" | "warn" {
  const r = role.trim().toLowerCase();
  if (r === "admin") return "accent";
  if (r === "freelancer") return "neutral";
  return "warn";
}

export function AdminUsers() {
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [page, setPage] = useState(1);

  const [toast, setToast] = useState<AdminToastState>(EMPTY_TOAST);

  // --- Modal / actions ---
  const [detailId, setDetailId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [lockTarget, setLockTarget] = useState<AdminUserListItemDto | null>(null);
  const [lockReason, setLockReason] = useState("");
  const [lockBusy, setLockBusy] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<AdminUserListItemDto | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);

  const closeToast = useCallback(() => setToast(EMPTY_TOAST), []);

  /**
   * setState happens after `await` (inside the hook) → no violation
   * `react-hooks/set-state-in-effect`.
   */
  const { data, loading, error, reload } = useAdminLoad(
    async () => {
      const res = await listAdminUsers({
        search: search || undefined,
        role: roleFilter || undefined,
        includeDeleted,
        page,
        pageSize: PAGE_SIZE,
      });
      return {
        ok: res.ok,
        error: res.error,
        data: res.ok ? res.data : null,
      };
    },
    [search, roleFilter, includeDeleted, page],
  );

  const items = data?.items ?? [];
  const totalCount = data?.totalCount ?? 0;

  function applySearch() {
    setSearch(searchInput.trim());
    setPage(1);
  }

  /** Lock an account — reason required (X-Admin-Reason header). */
  async function handleLock() {
    if (!lockTarget) return;
    if (!lockReason.trim()) return;

    setLockBusy(true);
    const res = await deleteAdminUser(lockTarget.id, lockReason.trim());
    setLockBusy(false);

    if (!res.ok) {
      setToast({
        visible: true,
        tone: "error",
        message: res.error ?? "Could not lock the account.",
      });
      return;
    }

    setLockTarget(null);
    setLockReason("");
    setToast({
      visible: true,
      tone: "success",
      message: `Locked account ${lockTarget.email}.`,
    });
    reload();
  }

  /** Restore a locked account. */
  async function handleRestore() {
    if (!restoreTarget) return;

    setRestoreBusy(true);
    const res = await restoreAdminUser(restoreTarget.id);
    setRestoreBusy(false);

    if (!res.ok) {
      setToast({
        visible: true,
        tone: "error",
        message: res.error ?? "Could not restore the account.",
      });
      return;
    }

    setRestoreTarget(null);
    setToast({
      visible: true,
      tone: "success",
      message: `Restored account ${restoreTarget.email}.`,
    });
    reload();
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <span className="adm-eyebrow">USER MANAGEMENT</span>
          <h1 className="adm-page-title">Users</h1>
          <p className="adm-page-sub">
            Search, change roles, lock and restore accounts. Every write
            operation is recorded in the Admin audit log.
          </p>
        </div>
        <div className="adm-page-head__actions">
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            onClick={() => setCreateOpen(true)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              person_add
            </span>
            Create account
          </button>
        </div>
      </div>

      {/* ============ Filters ============ */}
      <section className="adm-card adm-card--filter">
        <div className="adm-filter adm-filter--wrap">
          <div className="adm-field adm-field--grow">
            <label className="adm-label" htmlFor="adm-user-search">
              Search
            </label>
            <div className="adm-search">
              <span className="material-symbols-outlined adm-search__icon" aria-hidden="true">
                search
              </span>
              <input
                id="adm-user-search"
                type="search"
                className="adm-input adm-search__input"
                placeholder="Name or email…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") applySearch();
                }}
              />
            </div>
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-user-role">
              Role
            </label>
            <select
              id="adm-user-role"
              className="adm-input adm-select"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              {ROLE_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <label className="adm-check">
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(e) => {
                setIncludeDeleted(e.target.checked);
                setPage(1);
              }}
            />
            <span>Show locked accounts</span>
          </label>

          <div className="adm-filter__actions">
            <button type="button" className="adm-btn adm-btn--primary" onClick={applySearch}>
              <span className="material-symbols-outlined" aria-hidden="true">
                search
              </span>
              Filter
            </button>
          </div>
        </div>
      </section>

      {/* ============ Table ============ */}
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="adm-eyebrow">LIST</span>
            <h2 className="adm-card__title">
              {loading ? "Loading…" : `${totalCount} accounts`}
            </h2>
          </div>
        </header>

        {loading ? (
          <AdminLoading label="Loading users…" />
        ) : error ? (
          <AdminErrorState message={error} onRetry={reload} />
        ) : items.length === 0 ? (
          <AdminEmptyState
            icon="group"
            title="No users match the filters"
            hint="Try a different keyword, clear the role filter, or show locked accounts."
          />
        ) : (
          <>
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col">Role</th>
                    <th scope="col">Current plan</th>
                    <th scope="col" className="adm-table__num">Created</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="adm-table__actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((u) => (
                    <tr key={u.id} className={u.deletedAt ? "adm-table__row--muted" : ""}>
                      <td>
                        <div className="adm-user-cell">
                          <span className="adm-user-cell__avatar" aria-hidden="true">
                            {(u.fullName || u.email || "?").charAt(0).toUpperCase()}
                          </span>
                          <div className="adm-user-cell__info">
                            <span className="adm-table__strong">{u.fullName || "Unnamed"}</span>
                            <span className="adm-user-cell__email">{u.email}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <AdminPill tone={roleTone(u.role)}>{u.role}</AdminPill>
                      </td>
                      <td>
                        {u.currentPlanName ? (
                          <div className="adm-plan-cell">
                            <span>{u.currentPlanName}</span>
                            {u.currentPlanEndAt && (
                              <span className="adm-plan-cell__end adm-mono">
                                until {formatDateTime(u.currentPlanEndAt)}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="adm-muted">—</span>
                        )}
                      </td>
                      <td className="adm-table__num adm-mono">{formatDateTime(u.createdAt)}</td>
                      <td>
                        {u.deletedAt ? (
                          <AdminPill tone="danger">Locked</AdminPill>
                        ) : u.onboardingCompleted ? (
                          <AdminPill tone="success">Completed</AdminPill>
                        ) : (
                          <AdminPill tone="warn">Not onboarded</AdminPill>
                        )}
                      </td>
                      <td className="adm-table__actions">
                        <div className="adm-row-actions">
                          <button
                            type="button"
                            className="adm-btn adm-btn--ghost adm-btn--sm"
                            onClick={() => setDetailId(u.id)}
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">
                              visibility
                            </span>
                            Details
                          </button>
                          {u.deletedAt ? (
                            <button
                              type="button"
                              className="adm-btn adm-btn--outline adm-btn--sm"
                              onClick={() => setRestoreTarget(u)}
                              disabled={restoreBusy}
                            >
                              <span className="material-symbols-outlined" aria-hidden="true">
                                restore
                              </span>
                              Restore
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="adm-btn adm-btn--danger-ghost adm-btn--sm"
                              onClick={() => setLockTarget(u)}
                            >
                              <span className="material-symbols-outlined" aria-hidden="true">
                                lock
                              </span>
                              Lock
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <AdminPagination
              page={page}
              pageSize={PAGE_SIZE}
              totalCount={totalCount}
              onPageChange={setPage}
            />
          </>
        )}
      </section>

      {detailId && (
        <AdminUserDetailDialog
          userId={detailId}
          onClose={() => setDetailId(null)}
          onChanged={reload}
          onToast={setToast}
        />
      )}

      {createOpen && (
        <AdminCreateUserDialog
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false);
            reload();
            setToast({
              visible: true,
              tone: "success",
              message: "Account created. The user can sign in with this email.",
            });
          }}
          onToast={setToast}
        />
      )}

      {/* ============ Lock account (reason required) ============ */}
      <AdminConfirmDialog
        open={lockTarget !== null}
        eyebrow="IRREVERSIBLE ACTION"
        title="Lock account"
        danger
        busy={lockBusy}
        confirmLabel="Lock account"
        reasonRequired
        reason={lockReason}
        onReasonChange={setLockReason}
        message={
          <>
            <p>
              Lock account <strong>{lockTarget?.email}</strong> will revoke every sign-in
              session and cancel the Google link.
            </p>
            <p className="adm-confirm__note">
              The data is kept. The account can be restored later.
            </p>
          </>
        }
        onClose={() => {
          setLockTarget(null);
          setLockReason("");
        }}
        onConfirm={handleLock}
      />

      {/* ============ Restore ============ */}
      <AdminConfirmDialog
        open={restoreTarget !== null}
        title="Restore account"
        busy={restoreBusy}
        confirmLabel="Restore"
        message={
          <>
            <p>
              Restore account <strong>{restoreTarget?.email}</strong>?
            </p>
            <p className="adm-confirm__note">
              The user will be able to sign in again, and the Google link may need to be
              reconnected.
            </p>
          </>
        }
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleRestore}
      />

      <AdminToast toast={toast} onClose={closeToast} />
    </div>
  );
}

/* ================================================================
 * User details + role editing
 * ================================================================ */

function AdminUserDetailDialog({
  userId,
  onClose,
  onChanged,
  onToast,
}: {
  userId: string;
  onClose: () => void;
  onChanged: () => void;
  onToast: (t: AdminToastState) => void;
}) {
  const [role, setRole] = useState("");
  const [roleReason, setRoleReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);

  const { data: detail, loading, error, reload } = useAdminLoad(
    async () => {
      const res = await getAdminUser(userId);
      return {
        ok: res.ok,
        error: res.error,
        data: res.ok ? res.data : null,
      };
    },
    [userId],
  );

  // Sync the select with the current role once the data has loaded.
  const [syncedRole, setSyncedRole] = useState<string | null>(null);
  if (detail && syncedRole !== detail.id) {
    setSyncedRole(detail.id);
    setRole(detail.role);
  }

  const roleChanged = detail !== null && role !== detail.role;

  async function handleSaveRole() {
    if (!detail) return;
    setRoleError(null);

    if (!roleChanged) {
      setRoleError("The role has not changed.");
      return;
    }
    if (!roleReason.trim()) {
      setRoleError("Please explain why you are changing this role.");
      return;
    }

    setSaving(true);
    const res = await updateAdminUser(
      detail.id,
      { role } as AdminUserRequestDto,
      roleReason.trim(),
    );
    setSaving(false);

    if (!res.ok) {
      setRoleError(res.error ?? "Could not change the role.");
      return;
    }

    onToast({
      visible: true,
      tone: "success",
      message: `Changed the role to ${role}. The change applies to new tokens.`,
    });
    setRoleReason("");
    onChanged();
    reload();
  }

  return (
    <AdminModal
      open
      wide
      title="User details"
      eyebrow={detail?.email ?? "LOADING"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="adm-btn adm-btn--outline" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            onClick={() => void handleSaveRole()}
            disabled={saving || !roleChanged}
          >
            {saving && (
              <span className="material-symbols-outlined adm-spin" aria-hidden="true">
                progress_activity
              </span>
            )}
            Save role
          </button>
        </>
      }
    >
      {loading ? (
        <AdminLoading label="Loading details…" />
      ) : error || !detail ? (
        <AdminErrorState message={error ?? "No data."} onRetry={reload} />
      ) : (
        <div className="adm-detail">
          {/* ---------- Basic information ---------- */}
          <div className="adm-detail__grid">
            <div className="adm-detail__item">
              <span className="adm-meta-row__label">Full name</span>
              <strong>{detail.fullName || "—"}</strong>
            </div>
            <div className="adm-detail__item">
              <span className="adm-meta-row__label">Email</span>
              <strong className="adm-mono">{detail.email}</strong>
            </div>
            <div className="adm-detail__item">
              <span className="adm-meta-row__label">Created</span>
              <strong className="adm-mono">{formatDateTime(detail.createdAt)}</strong>
            </div>
            <div className="adm-detail__item">
              <span className="adm-meta-row__label">Time zone</span>
              <strong className="adm-mono">{detail.timeZone ?? "—"}</strong>
            </div>
            <div className="adm-detail__item">
              <span className="adm-meta-row__label">Google Calendar</span>
              <strong>{detail.googleCalendarStatus ?? "—"}</strong>
            </div>
            <div className="adm-detail__item">
              <span className="adm-meta-row__label">Current plan</span>
              <strong>{detail.currentPlanName ?? "—"}</strong>
            </div>
          </div>

          {/* ---------- Metrics ---------- */}
          <div className="adm-stat-row">
            <div className="adm-stat">
              <span className="adm-stat__value adm-mono">{detail.projectCount}</span>
              <span className="adm-stat__label">Projects</span>
            </div>
            <div className="adm-stat">
              <span className="adm-stat__value adm-mono">{detail.taskCount}</span>
              <span className="adm-stat__label">Tasks</span>
            </div>
            <div className="adm-stat">
              <span className="adm-stat__value adm-mono">{detail.paymentCount}</span>
              <span className="adm-stat__label">Transactions</span>
            </div>
            <div className="adm-stat">
              <span className="adm-stat__value adm-mono">{detail.aiCallCount}</span>
              <span className="adm-stat__label">AI calls</span>
            </div>
            <div className="adm-stat">
              <span className="adm-stat__value adm-mono adm-stat__value--vnd">
                {formatVnd(detail.totalPaid)}
              </span>
              <span className="adm-stat__label">Paid</span>
            </div>
          </div>

          {/* ---------- Change role ---------- */}
          <div className="adm-section">
            <h3 className="adm-section__title">Role</h3>
            <div className="adm-field">
              <label className="adm-label" htmlFor="adm-detail-role">
                New role
              </label>
              <select
                id="adm-detail-role"
                className="adm-input adm-select"
                value={role}
                onChange={(e) => setRole(e.target.value)}
              >
                {!ROLE_OPTIONS.includes(detail.role) && (
                  <option value={detail.role}>{detail.role}</option>
                )}
                {ROLE_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            {roleChanged && (
              <>
                <AdminReasonField
                  value={roleReason}
                  onChange={(v) => {
                    setRoleReason(v);
                    if (roleError) setRoleError(null);
                  }}
                  id="adm-role-reason"
                  error={roleError ?? undefined}
                  placeholder="Example: Grant admin rights to a new colleague"
                />
                <p className="adm-hint">
                  A role change only applies to new sign-in tokens — the old token keeps
                  the previous role until it expires.
                </p>
              </>
            )}
          </div>

          {/* ---------- Subscription plans ---------- */}
          <div className="adm-section">
            <h3 className="adm-section__title">Subscription plans</h3>
            {detail.subscriptions.length === 0 ? (
              <p className="adm-muted">No subscription plans yet.</p>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table adm-table--compact">
                  <thead>
                    <tr>
                      <th scope="col">Plan</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="adm-table__num">AI calls</th>
                      <th scope="col" className="adm-table__num">Expires</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.subscriptions.map((s) => (
                      <tr key={s.id}>
                        <td>{s.planName}</td>
                        <td>
                          <AdminPill
                            tone={s.status === "Active" ? "success" : "neutral"}
                          >
                            {s.status}
                          </AdminPill>
                        </td>
                        <td className="adm-table__num adm-mono">
                          {s.aiCallsUsed}/{s.aiCallLimit ?? "∞"}
                        </td>
                        <td className="adm-table__num adm-mono">{formatDateTime(s.endAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* ---------- Recent transactions ---------- */}
          <div className="adm-section">
            <h3 className="adm-section__title">Recent transactions</h3>
            {detail.recentPayments.length === 0 ? (
              <p className="adm-muted">No transactions yet.</p>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table adm-table--compact">
                  <thead>
                    <tr>
                      <th scope="col">Order ID</th>
                      <th scope="col">Plan</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="adm-table__num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.recentPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="adm-mono">{p.orderCode}</td>
                        <td>{p.planName}</td>
                        <td>
                          <AdminPill
                            tone={p.status === "Succeeded" ? "success" : "neutral"}
                          >
                            {p.status}
                          </AdminPill>
                        </td>
                        <td className="adm-table__num adm-mono">{formatVnd(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </AdminModal>
  );
}

/* ================================================================
 * Create an account ahead of the first Google sign-in
 * ================================================================ */

function AdminCreateUserDialog({
  onClose,
  onCreated,
  onToast,
}: {
  onClose: () => void;
  onCreated: () => void;
  onToast: (t: AdminToastState) => void;
}) {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState("Freelancer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!email.trim()) {
      setError("Email is required.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Invalid email address.");
      return;
    }

    setBusy(true);
    const res = await createAdminUser({
      email: email.trim(),
      fullName: fullName.trim() || undefined,
      role,
    });
    setBusy(false);

    if (!res.ok) {
      setError(res.error ?? "Could not create the account.");
      return;
    }

    onToast({
      visible: true,
      tone: "success",
      message: "Account created.",
    });
    onCreated();
  }

  return (
    <AdminModal
      open
      title="Create account"
      eyebrow="ACCOUNT AWAITING GOOGLE SIGN-IN"
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <button
            type="button"
            className="adm-btn adm-btn--outline"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="adm-create-user-form"
            className="adm-btn adm-btn--primary"
            disabled={busy}
          >
            {busy && (
              <span className="material-symbols-outlined adm-spin" aria-hidden="true">
                progress_activity
              </span>
            )}
            Create account
          </button>
        </>
      }
    >
      <form id="adm-create-user-form" className="adm-form" onSubmit={handleSubmit}>
        <p className="adm-hint adm-hint--block">
          Pre-create an account so its owner can sign in with Google. Once they sign
          in with this email, the account is linked automatically.
        </p>

        <div className="adm-field">
          <label className="adm-label" htmlFor="adm-create-email">
            Email <span className="adm-req">*required*</span>
          </label>
          <input
            id="adm-create-email"
            type="email"
            className="adm-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ten@congty.vn"
            autoComplete="off"
          />
        </div>

        <div className="adm-field">
          <label className="adm-label" htmlFor="adm-create-name">
            Full name
          </label>
          <input
            id="adm-create-name"
            type="text"
            className="adm-input"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Alex Nguyen"
            autoComplete="off"
          />
        </div>

        <div className="adm-field">
          <label className="adm-label" htmlFor="adm-create-role">
            Role
          </label>
          <select
            id="adm-create-role"
            className="adm-input adm-select"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <p className="adm-inline-error" role="alert">
            <span className="material-symbols-outlined" aria-hidden="true">error</span>
            {error}
          </p>
        )}
      </form>
    </AdminModal>
  );
}
