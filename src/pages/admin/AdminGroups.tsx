import { useCallback, useState } from "react";
import {
  archiveAdminGroup,
  getAdminGroup,
  getAdminGroupStats,
  listAdminGroupActivity,
  listAdminGroups,
  restoreAdminGroup,
  type AdminGroupActivityDto,
  type AdminGroupDetailDto,
  type AdminGroupListItemDto,
  type AdminGroupStatus,
} from "../../lib/admin-api";
import {
  AdminConfirmDialog,
  AdminEmptyState,
  AdminErrorState,
  AdminLoading,
  AdminModal,
  AdminPagination,
  AdminPill,
  AdminToast,
} from "./admin-shared";
import { EMPTY_TOAST, type AdminToastState } from "./admin-constants";
import { useAdminLoad } from "./useAdminLoad";
import "./admin.css";

/**
 * Group administration page — /admin/groups
 *
 * APIs (backend spec `FE_CHANGES.md` section 9):
 *  - GET    /api/admin/groups?search=&status=&ownerId=&page=&pageSize=
 *  - GET    /api/admin/groups/stats
 *  - GET    /api/admin/groups/{id}
 *  - GET    /api/admin/groups/{id}/activity?skip=&take=
 *  - POST   /api/admin/groups/{id}/archive   ← `X-Admin-Reason` header REQUIRED
 *  - POST   /api/admin/groups/{id}/restore   ← `X-Admin-Reason` header REQUIRED
 *
 * Note: an Admin does NOT need to be a group member, but cannot see the
 * comments or personal schedule.
 *
 * No API yet: changing the Leader as Admin, deleting a group outright.
 */

const PAGE_SIZE = 20;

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

/** Tone of the group status pill. */
function statusTone(status: string): "success" | "neutral" | "warn" {
  if (status === "Active") return "success";
  if (status === "Archived") return "neutral";
  return "warn";
}

/** Tone of the member role pill. */
function memberRoleTone(role: string): "accent" | "neutral" | "success" {
  const r = (role ?? "").toLowerCase();
  if (r === "leader" || r === "owner") return "accent";
  if (r === "member") return "success";
  return "neutral";
}

export function AdminGroups() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | AdminGroupStatus>("");
  const [page, setPage] = useState(1);

  const [toast, setToast] = useState<AdminToastState>(EMPTY_TOAST);
  const closeToast = useCallback(() => setToast(EMPTY_TOAST), []);

  /* ---------- Details groups ---------- */
  const [detailId, setDetailId] = useState<string | null>(null);
  const [activity, setActivity] = useState<AdminGroupActivityDto[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);

  /* ---------- Archive / Restore ---------- */
  const [actionTarget, setActionTarget] = useState<{
    group: AdminGroupListItemDto;
    mode: "archive" | "restore";
  } | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  /* ---------- List ---------- */
  const { data, loading, error, reload } = useAdminLoad(
    async () => {
      const res = await listAdminGroups({
        search: search.trim() || undefined,
        status: status || undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      return {
        ok: res.ok,
        error: res.error ?? "Could not load the group list.",
        data: res.ok ? res.data : null,
      };
    },
    [search, status, page],
  );

  /* ---------- Overview metrics ---------- */
  const { data: stats } = useAdminLoad(
    async () => {
      const res = await getAdminGroupStats();
      return {
        ok: res.ok,
        error: res.error ?? "Could not load group metrics.",
        data: res.ok ? res.data : null,
      };
    },
    [],
  );

  const items = data?.items ?? [];
  const totalCount = data?.totalCount ?? 0;

  /* ---------- Open details ---------- */
  const [detail, setDetail] = useState<AdminGroupDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const openDetail = useCallback(async (groupId: string) => {
    setDetailId(groupId);
    setDetail(null);
    setDetailLoading(true);
    setDetailError(null);
    setActivity([]);

    const [detailRes, actRes] = await Promise.all([
      getAdminGroup(groupId),
      listAdminGroupActivity(groupId, { skip: 0, take: 30 }),
    ]);

    if (detailRes.ok && detailRes.data) setDetail(detailRes.data);
    else setDetailError(detailRes.error ?? "Could not load group details.");

    if (actRes.ok && actRes.data) setActivity(actRes.data);
    setActivityLoading(false);
    setDetailLoading(false);
  }, []);

  const closeDetail = useCallback(() => {
    setDetailId(null);
    setDetail(null);
    setDetailError(null);
    setActivity([]);
  }, []);

  /* ---------- Archive / Restore ---------- */
  const runAction = useCallback(async () => {
    if (!actionTarget) return;
    const reason = actionReason.trim();
    // Missing reason → the backend returns 400 → block it in the UI.
    if (!reason) return;

    setActionBusy(true);
    const isArchive = actionTarget.mode === "archive";
    const res = isArchive
      ? await archiveAdminGroup(actionTarget.group.id, reason)
      : await restoreAdminGroup(actionTarget.group.id, reason);

    setActionBusy(false);

    if (res.ok) {
      setActionTarget(null);
      setActionReason("");
      setToast({
        visible: true,
        tone: "success",
        message: isArchive
          ? `Archived group “${actionTarget.group.name}”.`
          : `Restored group “${actionTarget.group.name}”.`,
      });
      reload();
    } else {
      setToast({
        visible: true,
        tone: "error",
        message: res.error ?? "The operation could not be completed.",
      });
    }
  }, [actionTarget, actionReason, reload]);

  function resetFilters() {
    setSearch("");
    setStatus("");
    setPage(1);
  }

  return (
    <div className="adm-page">
      <AdminToast toast={toast} onClose={closeToast} />

      <div className="adm-page-head">
        <div>
          <span className="adm-eyebrow">GROUP MANAGEMENT</span>
          <h1 className="adm-page-title">Work groups</h1>
          <p className="adm-page-sub">
            Track groups, members and progress. Archiving or restoring a group
            both require an operation reason.
          </p>
        </div>
      </div>

      {/* ============ KPI ============ */}
      {stats && (
        <section className="adm-kpi-grid" aria-label="Group metrics">
          <article className="adm-kpi adm-kpi--accent">
            <span className="adm-kpi__label">Total groups</span>
            <strong className="adm-kpi__value adm-mono">
              {stats.totalGroups ?? 0}
            </strong>
            <span className="adm-kpi__foot">
              {stats.activeGroups ?? 0} active ·{" "}
              {stats.archivedGroups ?? 0} archived
            </span>
          </article>
          <article className="adm-kpi">
            <span className="adm-kpi__label">Members</span>
            <strong className="adm-kpi__value adm-mono">
              {stats.totalMembers ?? 0}
            </strong>
            <span className="adm-kpi__foot">Across all groups</span>
          </article>
          <article className="adm-kpi">
            <span className="adm-kpi__label">Tasks in groups</span>
            <strong className="adm-kpi__value adm-mono">
              {stats.totalTasks ?? 0}
            </strong>
            <span className="adm-kpi__foot">
              {stats.activeFocusSessions ?? 0} running focus sessions
            </span>
          </article>
          <article className="adm-kpi">
            <span className="adm-kpi__label">New groups · 30 days</span>
            <strong className="adm-kpi__value adm-mono">
              {stats.newGroupsLast30Days ?? 0}
            </strong>
            <span className="adm-kpi__foot">
              {stats.pendingInvitations ?? 0} pending invitations
            </span>
          </article>
        </section>
      )}

      {/* ============ Filters ============ */}
      <section className="adm-card adm-card--filter">
        <div className="adm-filter">
          <div className="adm-field">
            <span className="adm-label">Search</span>
            <input
              className="adm-input"
              type="search"
              value={search}
              placeholder="Group name…"
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="adm-field">
            <span className="adm-label">Status</span>
            <select
              className="adm-input adm-select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as "" | AdminGroupStatus);
                setPage(1);
              }}
            >
              <option value="">All</option>
              <option value="Active">Active</option>
              <option value="Archived">Archived</option>
            </select>
          </div>
          <div className="adm-filter__actions">
            <button
              type="button"
              className="adm-btn adm-btn--outline adm-btn--sm"
              onClick={resetFilters}
              disabled={!search && !status}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                filter_alt_off
              </span>
              Clear filters
            </button>
          </div>
        </div>
      </section>

      {/* ============ Table groups ============ */}
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="adm-eyebrow">LIST</span>
            <h2 className="adm-card__title">All groups</h2>
          </div>
          <AdminPill tone="accent">{totalCount} groups</AdminPill>
        </header>

        {loading ? (
          <AdminLoading label="Loading group list…" />
        ) : error ? (
          <AdminErrorState message={error} onRetry={reload} />
        ) : items.length === 0 ? (
          <AdminEmptyState
            icon="groups"
            title="No groups found"
            hint={
              search || status
                ? "Try clearing the filters or changing the search keyword."
                : "There are no groups in the system yet."
            }
          />
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th scope="col">Group</th>
                  <th scope="col">Owner</th>
                  <th scope="col" className="adm-table__num">
                    Members
                  </th>
                  <th scope="col" className="adm-table__num">
                    Tasks
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col" className="adm-table__actions">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((g) => (
                  <tr key={g.id}>
                    <td>
                      <button
                        type="button"
                        className="adm-link-btn"
                        onClick={() => void openDetail(g.id)}
                      >
                        {g.name}
                      </button>
                    </td>
                    <td>
                      <span className="adm-table__strong">
                        {g.ownerName ?? "—"}
                      </span>
                      {g.ownerEmail ? (
                        <span className="adm-table__sub">{g.ownerEmail}</span>
                      ) : null}
                    </td>
                    <td className="adm-table__num adm-mono">{g.memberCount ?? 0}</td>
                    <td className="adm-table__num adm-mono">{g.taskCount ?? 0}</td>
                    <td>
                      <AdminPill tone={statusTone(g.status)}>{g.status}</AdminPill>
                    </td>
                    <td className="adm-table__num adm-mono">
                      {formatDateTime(g.createdAt)}
                    </td>
                    <td className="adm-table__actions">
                      <div className="adm-row-actions">
                        <button
                          type="button"
                          className="adm-btn adm-btn--outline adm-btn--sm"
                          onClick={() => void openDetail(g.id)}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">
                            visibility
                          </span>
                          Details
                        </button>
                        {g.status === "Archived" ? (
                          <button
                            type="button"
                            className="adm-btn adm-btn--outline adm-btn--sm"
                            onClick={() => {
                              setActionTarget({ group: g, mode: "restore" });
                              setActionReason("");
                            }}
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">
                              unarchive
                            </span>
                            Restore
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="adm-btn adm-btn--outline adm-btn--sm"
                            onClick={() => {
                              setActionTarget({ group: g, mode: "archive" });
                              setActionReason("");
                            }}
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">
                              archive
                            </span>
                            Archive
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <AdminPagination
          page={page}
          pageSize={PAGE_SIZE}
          totalCount={totalCount}
          onPageChange={setPage}
        />
      </section>

      {/* ============ Details groups ============ */}
      <AdminModal
        open={detailId !== null}
        title={detail?.name ?? "Group details"}
        eyebrow="GROUP DETAIL"
        onClose={closeDetail}
        footer={
          <button
            type="button"
            className="adm-btn adm-btn--outline"
            onClick={closeDetail}
          >
            Close
          </button>
        }
      >
        {detailLoading ? (
          <AdminLoading label="Loading group details…" />
        ) : detailError ? (
          <AdminErrorState message={detailError} onRetry={() => detailId && void openDetail(detailId)} />
        ) : detail ? (
          <>
            <div className="adm-section">
              <h3 className="adm-section__title">Information</h3>
              <div className="adm-meta-list">
                <div className="adm-meta-row">
                  <span className="adm-meta-row__label">Status</span>
                  <span className="adm-meta-row__value">
                    <AdminPill tone={statusTone(detail.status)}>
                      {detail.status}
                    </AdminPill>
                  </span>
                </div>
                <div className="adm-meta-row">
                  <span className="adm-meta-row__label">Owner</span>
                  <span className="adm-meta-row__value adm-mono">
                    {detail.ownerName ?? "—"}
                    {detail.ownerEmail ? ` · ${detail.ownerEmail}` : ""}
                  </span>
                </div>
                <div className="adm-meta-row">
                  <span className="adm-meta-row__label">Created</span>
                  <span className="adm-meta-row__value adm-mono">
                    {formatDateTime(detail.createdAt)}
                  </span>
                </div>
                {detail.description ? (
                  <div className="adm-meta-row">
                    <span className="adm-meta-row__label">Description</span>
                    <span className="adm-meta-row__value">
                      {detail.description}
                    </span>
                  </div>
                ) : null}
                {detail.progress ? (
                  <div className="adm-meta-row">
                    <span className="adm-meta-row__label">Progress</span>
                    <span className="adm-meta-row__value adm-mono">
                      {detail.progress.completedTasks ?? 0}/
                      {detail.progress.totalTasks ?? 0} tasks ·{" "}
                      {detail.progress.progressPercent ?? 0}%
                    </span>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="adm-section">
              <h3 className="adm-section__title">
                Members · {detail.members?.length ?? 0}
              </h3>
              {!detail.members || detail.members.length === 0 ? (
                <p className="adm-muted">This group has no members yet.</p>
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table adm-table--compact">
                    <thead>
                      <tr>
                        <th scope="col">Members</th>
                        <th scope="col">Role</th>
                        <th scope="col">Tham gia</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.members.map((m) => (
                        <tr key={m.userId}>
                          <td>
                            <span className="adm-table__strong">
                              {m.fullName ?? "—"}
                            </span>
                            {m.email ? (
                              <span className="adm-table__sub">{m.email}</span>
                            ) : null}
                          </td>
                          <td>
                            <AdminPill tone={memberRoleTone(m.role)}>
                              {m.role}
                            </AdminPill>
                          </td>
                          <td className="adm-table__num adm-mono">
                            {formatDateTime(m.joinedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="adm-section">
              <h3 className="adm-section__title">Activity log</h3>
              {activityLoading ? (
                <AdminLoading label="Loading activity log…" />
              ) : activity.length === 0 ? (
                <p className="adm-muted">No activity has been recorded yet.</p>
              ) : (
                <ul className="adm-activity-list">
                  {activity.map((a) => (
                    <li key={a.id} className="adm-activity-item">
                      <span className="adm-activity-dot" aria-hidden="true" />
                      <div className="adm-activity-body">
                        <span className="adm-activity-action">{a.action}</span>
                        <span className="adm-activity-meta">
                          {a.actorName ?? a.actorEmail ?? "System"} ·{" "}
                          {formatDateTime(a.createdAt)}
                        </span>
                        {a.detail ? (
                          <span className="adm-activity-detail">{a.detail}</span>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : null}
      </AdminModal>

      {/* ============ Archive / Restore (reason required) ============ */}
      <AdminConfirmDialog
        open={actionTarget !== null}
        eyebrow={
          actionTarget?.mode === "archive"
            ? "IRREVERSIBLE ACTION"
            : "RESTORE GROUP"
        }
        title={
          actionTarget?.mode === "archive" ? "Archive group" : "Restore group"
        }
        danger={actionTarget?.mode === "archive"}
        busy={actionBusy}
        confirmLabel={
          actionTarget?.mode === "archive" ? "Archive" : "Restore"
        }
        reasonRequired
        reason={actionReason}
        onReasonChange={setActionReason}
        message={
          <>
            <p>
              {actionTarget?.mode === "archive" ? (
                <>
                  Archive group{" "}
                  <strong>{actionTarget?.group.name}</strong> will hide the group from
                  the members' list and send a{" "}
                  <code>GroupStatusChanged</code> notification to every Leader.
                </>
              ) : (
                <>
                  Restore group <strong>{actionTarget?.group.name}</strong> will
                  bring the group back to the active state and notify every
                  Leader.
                </>
              )}
            </p>
            <p className="adm-confirm__note">
              Admins do not need to be members, but cannot see the group's comments
              or personal schedule.
            </p>
          </>
        }
        onClose={() => {
          setActionTarget(null);
          setActionReason("");
        }}
        onConfirm={() => void runAction()}
      />
    </div>
  );
}
