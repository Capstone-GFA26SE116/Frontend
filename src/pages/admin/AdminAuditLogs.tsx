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
function splitAction(action: string | null): { table: string; action: string } {
  const safe = action ?? "";
  const idx = safe.lastIndexOf(".");
  if (idx <= 0) return { table: safe, action: "" };
  return { table: safe.slice(0, idx), action: safe.slice(idx + 1) };
}

function actionTone(action: string | null): "success" | "danger" | "accent" | "neutral" {
  const safe = action ?? "";
  if (safe.endsWith("Delete")) return "danger";
  if (safe.endsWith("Create")) return "success";
  if (safe.endsWith("Update")) return "accent";
  return "neutral";
}

const ACTION_LABEL: Record<string, string> = {
  Create: "Create",
  Update: "Edit",
  Delete: "Delete",
  Run: "Run",
};

/* ================================================================
 * Đọc dữ liệu audit theo kiểu "người quản trị" — không phải raw JSON
 * ================================================================ */

/** Kiểu giá trị audit có thể nhận (BE trả object hoặc JSON string). */
type AuditValue = string | Record<string, unknown> | null;

/** Một dòng thay đổi: tên field (đã dịch) + giá trị trước/sau. */
interface AuditChangeRow {
  key: string;
  label: string;
  before: string;
  after: string;
  /** Field chỉ có ở một trong hai vế (thêm mới / bị xoá). */
  kind: "changed" | "added" | "removed";
}

/** Dịch tên field của các bảng phổ biến sang tiếng Anh dễ hiểu. */
const FIELD_LABEL: Record<string, string> = {
  name: "Plan name",
  price: "Price",
  durationDays: "Duration (days)",
  aiCallLimit: "AI call limit",
  storageLimitMb: "Storage limit (MB)",
  projectLimit: "Project limit",
  isActive: "Available for sale",
  isFreePlan: "Free plan",
  role: "Role",
  email: "Email",
  fullName: "Full name",
  phoneNumber: "Phone number",
  status: "Status",
  statusReason: "Status reason",
  archivedAt: "Archived at",
  archivedBy: "Archived by",
  reason: "Reason",
  notes: "Notes",
  planId: "Subscription plan",
  groupId: "Group",
  isDeleted: "Deleted",
  createdAt: "Created at",
  updatedAt: "Updated at",
};

/** Tách `SubscriptionPlan` → "Subscription plan", `PaymentTransaction` → "Payment transaction". */
function humanizeKey(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Nhãn tiêu đề dễ hiểu cho một field. */
function fieldLabel(key: string, targetType: string | null): string {
  const known = FIELD_LABEL[key];
  if (known) return known;
  // Field riêng của từng bảng → ghép với tên bảng cho rõ ngữ cảnh.
  const table = targetType ? humanizeKey(targetType) : "";
  const label = humanizeKey(key);
  return table ? `${label} (${table})` : label;
}

/** Chuẩn hoá một giá trị audit về dạng object (nếu BE trả JSON string thì parse). */
function toRecord(raw: AuditValue): Record<string, unknown> {
  if (raw === null || raw === undefined) return {};
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      // Chuỗi đơn giản (ví dụ "Archived") → coi như một field tên "Value".
      return { Value: parsed };
    } catch {
      return { Value: raw };
    }
  }
  return raw;
}

/** Định dạng một giá trị để hiển thị cho người đọc (không phải kỹ thuật). */
function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value === "" ? "—" : value;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    return value.map((v) => displayValue(v)).join(", ");
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "—";
    return entries
      .map(([k, v]) => `${humanizeKey(k)}: ${displayValue(v)}`)
      .join(", ");
  }
  return String(value);
}

/**
 * So sánh old/new value và sinh danh sách thay đổi dễ đọc.
 *
 * - Field có ở cả hai vế → "Before → After"
 * - Chỉ có ở vế sau    → "Added"
 * - Chỉ có ở vế trước → "Removed"
 */
function buildChangeRows(
  oldValue: AuditValue,
  newValue: AuditValue,
  targetType: string | null,
): AuditChangeRow[] {
  const before = toRecord(oldValue);
  const after = toRecord(newValue);
  const keys = Array.from(
    new Set([...Object.keys(before), ...Object.keys(after)]),
  );

  const rows: AuditChangeRow[] = [];
  for (const key of keys) {
    const inBefore = key in before;
    const inAfter = key in after;
    const b = displayValue(before[key]);
    const a = displayValue(after[key]);

    if (inBefore && inAfter && b === a) continue; // không thay đổi → bỏ qua

    rows.push({
      key,
      label: fieldLabel(key, targetType),
      before: inBefore ? b : "—",
      after: inAfter ? a : "—",
      kind: !inBefore ? "added" : !inAfter ? "removed" : "changed",
    });
  }
  return rows;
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

  /** Danh sách field đã thay đổi (dùng cho modal detail). */
  const changes =
    detail === null
      ? []
      : buildChangeRows(detail.oldValue, detail.newValue, detail.targetType);

  /** Tiêu đề modal dễ đọc: "Archived Group" thay vì "Group.StatusResync". */
  const detailActionTitle = (() => {
    if (!detail) return "Audit log";
    const parsed = splitAction(detail.action);
    const verb = ACTION_LABEL[parsed.action] ?? parsed.action;
    const table = detail.targetType ? humanizeKey(detail.targetType) : "";
    if (!table) return verb || "Audit log";
    return verb ? `${verb} ${table}` : table;
  })();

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
            Every change made by an Admin is recorded: what was changed, who did
            it, when and why. The audit log is read-only.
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
                          <span className="adm-table__strong">
                            {log.adminEmail ?? <span className="adm-muted">—</span>}
                          </span>
                        </td>
                        <td>
                          <AdminPill tone={actionTone(log.action)}>
                            {ACTION_LABEL[parsed.action] ?? parsed.action} · {parsed.table}
                          </AdminPill>
                        </td>
                        <td className="adm-mono adm-table__nowrap">
                          {log.targetType ?? <span className="adm-muted">—</span>}
                        </td>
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
                            View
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
        title={detailActionTitle}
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
                <strong>{detail.adminEmail ?? "—"}</strong>
              </div>
              <div className="adm-detail__item">
                <span className="adm-meta-row__label">Target type</span>
                <strong className="adm-mono">
                  {detail.targetType ? humanizeKey(detail.targetType) : "—"}
                </strong>
              </div>
              <div className="adm-detail__item">
                <span className="adm-meta-row__label">Target ID</span>
                <strong className="adm-mono adm-detail__id">
                  {detail.targetId ?? "—"}
                </strong>
              </div>
            </div>

            {detail.reason && (
              <div className="adm-section">
                <h3 className="adm-section__title">Reason</h3>
                <p className="adm-reason-box">{detail.reason}</p>
              </div>
            )}

            {changes.length > 0 ? (
              <div className="adm-section">
                <div className="adm-section__head">
                  <h3 className="adm-section__title">What changed</h3>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm"
                    onClick={() => {
                      void copy(
                        changes
                          .map(
                            (c) =>
                              `${c.label}: ${c.before} → ${c.after}`,
                          )
                          .join("\n"),
                        "changes",
                      );
                      setToast({
                        visible: true,
                        tone: "info",
                        message: "Change summary copied.",
                      });
                    }}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      content_copy
                    </span>
                    {copied === "changes" ? "Copied" : "Copy summary"}
                  </button>
                </div>

                <div className="adm-table-wrap">
                  <table className="adm-table adm-table--diff">
                    <thead>
                      <tr>
                        <th scope="col">Field</th>
                        <th scope="col">Before</th>
                        <th scope="col">After</th>
                      </tr>
                    </thead>
                    <tbody>
                      {changes.map((c) => (
                        <tr key={c.key} className={`adm-diff__row adm-diff__row--${c.kind}`}>
                          <td className="adm-diff__field">{c.label}</td>
                          <td className="adm-diff__cell adm-diff__cell--before">
                            {c.before}
                          </td>
                          <td className="adm-diff__cell adm-diff__cell--after">
                            {c.after}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="adm-muted">
                This record does not contain any field changes.
              </p>
            )}
          </div>
        )}
      </AdminModal>

      <AdminToast toast={toast} onClose={closeToast} />
    </div>
  );
}
