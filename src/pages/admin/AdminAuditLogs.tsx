import { useCallback, useState } from "react";
import { listAdminAuditLogs } from "../../lib/admin-api";
import type { AdminAuditLogDto } from "../../lib/admin-api";
import {
  AdminEmptyState,
  AdminErrorState,
  AdminLoading,
  AdminModal,
  AdminPagination,
  AdminPill,
  AdminToast,
} from "./admin-shared";
import { EMPTY_TOAST, useCopyToClipboard } from "./admin-constants";
import type { AdminToastState } from "./admin-constants";
import { useAdminLoad } from "./useAdminLoad";
import "./admin.css";

/**
 * Admin audit log page.
 *
 * API: GET /api/admin/audit-logs?adminId=&targetType=&targetId=&action=&from=&to=&page=&pageSize=
 *  - Newest first.
 *  - `action` looks like `<Table>.<Create|Update|Delete>`; status-resync uses `StatusResync.Run`.
 *  - `oldValue`/`newValue` are JSON strings.
 *  - The audit log is read-only — there is no edit/delete API.
 */

const PAGE_SIZE = 20;

/** Common target types — used for the filter dropdown. */
const TARGET_TYPES = [
  "SubscriptionPlan",
  "User",
  "UserSubscription",
  "PaymentTransaction",
  "Invoice",
  "StatusResync",
  "Group",
];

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
    second: "2-digit",
  });
}

/** Split `SubscriptionPlan.Update` → table + action. */
function splitAction(action: string): { table: string; action: string } {
  const idx = action.lastIndexOf(".");
  if (idx <= 0) return { table: action, action: "" };
  return { table: action.slice(0, idx), action: action.slice(idx + 1) };
}

function actionTone(action: string): "success" | "danger" | "accent" | "neutral" {
  if (action.endsWith("Delete")) return "danger";
  if (action.endsWith("Create")) return "success";
  if (action.endsWith("Update")) return "accent";
  return "neutral";
}

const ACTION_LABEL: Record<string, string> = {
  Create: "Create",
  Update: "Edit",
  Delete: "Delete",
  Run: "Run",
};

/** Format JSON for reading: try to parse, pretty-print when valid. */
function formatJson(raw: string | null): string {
  if (!raw) return "";
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function AdminAuditLogs() {
  const [targetType, setTargetType] = useState("");
  const [action, setAction] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);

  const [toast, setToast] = useState<AdminToastState>(EMPTY_TOAST);

  const [detail, setDetail] = useState<AdminAuditLogDto | null>(null);
  const { copied, copy } = useCopyToClipboard();

  const closeToast = useCallback(() => setToast(EMPTY_TOAST), []);

  const { data, loading, error, reload } = useAdminLoad(
    async () => {
      const res = await listAdminAuditLogs({
        targetType: targetType || undefined,
        action: action || undefined,
        from: fromDate ? new Date(fromDate).toISOString() : undefined,
        to: toDate
          ? new Date(new Date(toDate).getTime() + 86400000).toISOString()
          : undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      return {
        ok: res.ok,
        error: res.error ?? "Could not load the audit log.",
        data: res.ok ? res.data : null,
      };
    },
    [targetType, action, fromDate, toDate, page],
  );

  const items = data?.items ?? [];
  const totalCount = data?.totalCount ?? 0;

  function resetFilters() {
    setTargetType("");
    setAction("");
    setFromDate("");
    setToDate("");
    setPage(1);
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <span className="adm-eyebrow">QUERY</span>
          <h1 className="adm-page-title">Audit log</h1>
          <p className="adm-page-sub">
            Every change made by an Admin is recorded: the old value, the new
            value, who did it, when and why. The audit log is read-only.
          </p>
        </div>
      </div>

      {/* ============ Filters ============ */}
      <section className="adm-card adm-card--filter">
        <div className="adm-filter adm-filter--wrap">
          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-log-target">
              Target type
            </label>
            <select
              id="adm-log-target"
              className="adm-input adm-select"
              value={targetType}
              onChange={(e) => {
                setTargetType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              {TARGET_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-log-action">
              Action
            </label>
            <select
              id="adm-log-action"
              className="adm-input adm-select"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              <option value="Create">Create</option>
              <option value="Update">Update</option>
              <option value="Delete">Delete</option>
              <option value="StatusResync.Run">StatusResync.Run</option>
            </select>
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-log-from">
              From date
            </label>
            <input
              id="adm-log-from"
              type="date"
              className="adm-input adm-mono"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-log-to">
              To date
            </label>
            <input
              id="adm-log-to"
              type="date"
              className="adm-input adm-mono"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="adm-filter__actions">
            <button type="button" className="adm-btn adm-btn--outline" onClick={resetFilters}>
              Reset
            </button>
          </div>
        </div>
      </section>

      {/* ============ Table ============ */}
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="adm-eyebrow">HISTORY</span>
            <h2 className="adm-card__title">
              {loading ? "Loading…" : `${totalCount} records`}
            </h2>
          </div>
        </header>

        {loading ? (
          <AdminLoading label="Loading activity log…" />
        ) : error ? (
          <AdminErrorState message={error} onRetry={reload} />
        ) : items.length === 0 ? (
          <AdminEmptyState
            icon="history"
            title="No records found"
            hint="The audit log only records changes, not sign-ins or data reads."
          />
        ) : (
          <>
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col">Timestamp</th>
                    <th scope="col">Admin</th>
                    <th scope="col">Action</th>
                    <th scope="col">Target</th>
                    <th scope="col">Reason</th>
                    <th scope="col" className="adm-table__actions">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((log) => {
                    const parsed = splitAction(log.action);
                    return (
                      <tr key={log.id}>
                        <td className="adm-mono adm-table__nowrap">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td>
                          <span className="adm-table__strong">{log.adminEmail}</span>
                        </td>
                        <td>
                          <AdminPill tone={actionTone(log.action)}>
                            {ACTION_LABEL[parsed.action] ?? parsed.action} · {parsed.table}
                          </AdminPill>
                        </td>
                        <td className="adm-mono adm-table__nowrap">{log.targetType}</td>
                        <td className="adm-table__reason">
                          {log.reason ? (
                            <span title={log.reason}>{log.reason}</span>
                          ) : (
                            <span className="adm-muted">—</span>
                          )}
                        </td>
                        <td className="adm-table__actions">
                          <button
                            type="button"
                            className="adm-btn adm-btn--ghost adm-btn--sm"
                            onClick={() => setDetail(log)}
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">
                              visibility
                            </span>
                            Xem
                          </button>
                        </td>
                      </tr>
                    );
                  })}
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

      {/* ============ Record details ============ */}
      <AdminModal
        open={detail !== null}
        wide
        eyebrow="AUDIT LOG DETAIL"
        title={detail?.action ?? "Audit log"}
        onClose={() => setDetail(null)}
      >
        {detail && (
          <div className="adm-detail">
            <div className="adm-detail__grid">
              <div className="adm-detail__item">
                <span className="adm-meta-row__label">Timestamp</span>
                <strong className="adm-mono">{formatDateTime(detail.createdAt)}</strong>
              </div>
              <div className="adm-detail__item">
                <span className="adm-meta-row__label">Admin</span>
                <strong>{detail.adminEmail}</strong>
              </div>
              <div className="adm-detail__item">
                <span className="adm-meta-row__label">Target type</span>
                <strong className="adm-mono">{detail.targetType}</strong>
              </div>
              <div className="adm-detail__item">
                <span className="adm-meta-row__label">Target ID</span>
                <strong className="adm-mono adm-detail__id">{detail.targetId}</strong>
              </div>
            </div>

            {detail.reason && (
              <div className="adm-section">
                <h3 className="adm-section__title">Reason</h3>
                <p className="adm-reason-box">{detail.reason}</p>
              </div>
            )}

            {detail.oldValue && (
              <div className="adm-section">
                <div className="adm-section__head">
                  <h3 className="adm-section__title">Old value</h3>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm"
                    onClick={() => {
                      void copy(formatJson(detail.oldValue), "old");
                      setToast({
                        visible: true,
                        tone: "info",
                        message: "Old value copied.",
                      });
                    }}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      content_copy
                    </span>
                    {copied === "old" ? "Copied" : "Copy"}
                  </button>
                </div>
                <pre className="adm-code">{formatJson(detail.oldValue)}</pre>
              </div>
            )}

            {detail.newValue && (
              <div className="adm-section">
                <div className="adm-section__head">
                  <h3 className="adm-section__title">New value</h3>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm"
                    onClick={() => {
                      void copy(formatJson(detail.newValue), "new");
                      setToast({
                        visible: true,
                        tone: "info",
                        message: "New value copied.",
                      });
                    }}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      content_copy
                    </span>
                    {copied === "new" ? "Copied" : "Copy"}
                  </button>
                </div>
                <pre className="adm-code">{formatJson(detail.newValue)}</pre>
              </div>
            )}

            {!detail.oldValue && !detail.newValue && (
              <p className="adm-muted">This record has no old/new value.</p>
            )}
          </div>
        )}
      </AdminModal>

      <AdminToast toast={toast} onClose={closeToast} />
    </div>
  );
}
