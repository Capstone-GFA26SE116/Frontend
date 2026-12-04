import { useCallback, useState } from "react";
import { runStatusResync } from "../../lib/admin-api";
import type { StatusResyncReportDto } from "../../lib/admin-api";
import {
  AdminConfirmDialog,
  AdminEmptyState,
  AdminErrorState,
  AdminLoading,
  AdminPill,
  AdminToast,
} from "./admin-shared";
import { EMPTY_TOAST } from "./admin-constants";
import type { AdminToastState } from "./admin-constants";
import { useAdminLoad } from "./useAdminLoad";
import "./admin.css";

/**
 * Data maintenance page — resyncs outdated data status.
 *
 * API: POST /api/admin/status-resync?dryRun=true|false
 *  - `dryRun = true` (default): dry run, nothing saved, NO reason needed.
 *  - `dryRun = false`: real run → reason REQUIRED (X-Admin-Reason header),
 *    and writes one `StatusResync.Run` audit log entry.
 */

export function AdminMaintenance() {
  const [toast, setToast] = useState<AdminToastState>(EMPTY_TOAST);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [running, setRunning] = useState(false);
  /** Report after a REAL run (overrides the hook's dry-run result). */
  const [appliedReport, setAppliedReport] = useState<StatusResyncReportDto | null>(null);

  const closeToast = useCallback(() => setToast(EMPTY_TOAST), []);

  /**
   * Dry run — no reason needed, nothing is written.
   * setState happens after `await` → no `react-hooks/set-state-in-effect` violation.
   */
  const {
    data: dryRunReport,
    loading,
    error,
    reload,
  } = useAdminLoad(
    async () => {
      const res = await runStatusResync(true);
      return {
        ok: res.ok,
        error: res.error ?? "Could not run the sync check.",
        data: res.ok ? res.data : null,
      };
    },
    [],
  );

  const report = appliedReport ?? dryRunReport;

  /** Apply for real — reason required. */
  async function handleRealRun() {
    if (!reason.trim()) return;

    setRunning(true);
    const res = await runStatusResync(false, reason.trim());
    setRunning(false);

    if (!res.ok) {
      setToast({
        visible: true,
        tone: "error",
        message: res.error ?? "Could not run the sync.",
      });
      return;
    }

    setConfirmOpen(false);
    setReason("");
    setAppliedReport(res.data ?? null);
    setToast({
      visible: true,
      tone: "success",
      message: "Sync completed and written to the audit log.",
    });
  }

  const changed = report ? report.tasksChanged + report.milestonesChanged + report.slotsCancelled : 0;

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <span className="adm-eyebrow">SYSTEM MAINTENANCE</span>
          <h1 className="adm-page-title">Data status resync</h1>
          <p className="adm-page-sub">
            Recompute the status of tasks, milestones and schedule slots for outdated data.
            Always run a dry run before applying for real.
          </p>
        </div>
        <div className="adm-page-head__actions">
          <button
            type="button"
            className="adm-btn adm-btn--outline"
            onClick={() => {
              setAppliedReport(null);
              reload();
            }}
            disabled={loading || running}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              science
            </span>
            Run dry run again
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            onClick={() => {
              setReason("");
              setConfirmOpen(true);
            }}
            disabled={loading || running}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              play_arrow
            </span>
            Apply for real
          </button>
        </div>
      </div>

      {/* ============ Warning ============ */}
      <section className="adm-callout adm-callout--warn">
        <span className="material-symbols-outlined adm-callout__icon" aria-hidden="true">
          warning
        </span>
        <div className="adm-callout__body">
          <strong>This operation changes data across the whole system.</strong>
          <p>
            Applying for real writes one entry to the Admin audit log with your reason.
            Run a dry run first to preview the list of changes.
          </p>
        </div>
      </section>

      {/* ============ Results ============ */}
      {loading ? (
        <AdminLoading label="Checking data…" />
      ) : error ? (
        <AdminErrorState message={error} onRetry={reload} />
      ) : !report ? (
        <AdminEmptyState
          icon="build"
          title="No check results yet"
          hint="Click “Run dry run again” to recompute the data status."
        />
      ) : (
        <>
          <section className="adm-kpi-grid adm-kpi-grid--4" aria-label="Check results">
            <article className="adm-kpi">
              <span className="adm-kpi__label">Tasks checked</span>
              <strong className="adm-kpi__value adm-mono">{report.tasksChecked}</strong>
              <span className="adm-kpi__foot">Total tasks in the system</span>
            </article>
            <article className="adm-kpi">
              <span className="adm-kpi__label">Tasks to change</span>
              <strong className="adm-kpi__value adm-mono">{report.tasksChanged}</strong>
              <span className="adm-kpi__foot">Status will be recomputed</span>
            </article>
            <article className="adm-kpi">
              <span className="adm-kpi__label">Milestones to change</span>
              <strong className="adm-kpi__value adm-mono">{report.milestonesChanged}</strong>
              <span className="adm-kpi__foot">Roll-up progress</span>
            </article>
            <article className="adm-kpi adm-kpi--accent">
              <span className="adm-kpi__label">Slots to cancel</span>
              <strong className="adm-kpi__value adm-mono">{report.slotsCancelled}</strong>
              <span className="adm-kpi__foot">Schedule is no longer valid</span>
            </article>
          </section>

          <section className="adm-card">
            <header className="adm-card__head">
              <div>
                <span className="adm-eyebrow">LIST OF CHANGES</span>
                <h2 className="adm-card__title">
                  {report.dryRun ? "Dry run result" : "Applied result"}
                </h2>
              </div>
              <div className="adm-card__head-actions">
                <AdminPill tone={report.dryRun ? "warn" : "success"}>
                  {report.dryRun ? "Dry run" : "Applied"}
                </AdminPill>
                {report.truncated && <AdminPill tone="danger">Truncated</AdminPill>}
              </div>
            </header>

            {report.changes.length === 0 ? (
              <AdminEmptyState
                icon="check_circle"
                title="No changes needed"
                hint="The current data is already consistent with the status rules."
              />
            ) : (
              <>
                <p className="adm-hint adm-hint--block">
                  {changed} expected changes
                  {report.truncated && " (the list was truncated)"} — click “Apply for real” above
                  to apply them.
                </p>
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th scope="col">Type</th>
                        <th scope="col">Name</th>
                        <th scope="col">From</th>
                        <th scope="col">To</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.changes.map((c, idx) => (
                        <tr key={`${c.id}-${idx}`}>
                          <td>
                            <AdminPill tone="neutral">{c.kind}</AdminPill>
                          </td>
                          <td className="adm-table__strong">{c.name}</td>
                          <td className="adm-mono">{c.from || "—"}</td>
                          <td className="adm-mono adm-table__strong">{c.to || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* ============ Confirm real run ============ */}
      <AdminConfirmDialog
        open={confirmOpen}
        eyebrow="CANNOT BE UNDONE"
        title="Apply sync for real"
        danger
        busy={running}
        confirmLabel="Apply for real"
        reasonRequired
        reason={reason}
        onReasonChange={setReason}
        message={
          <>
            <p>
              This will apply{" "}
              <strong>
                {report
                  ? `${report.tasksChanged + report.milestonesChanged + report.slotsCancelled} changes`
                  : "the changes"}
              </strong>{" "}
              to the real data.
            </p>
            <p className="adm-confirm__note">
              This operation is written to the Admin audit log with the reason you enter below.
            </p>
          </>
        }
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void handleRealRun()}
      />

      <AdminToast toast={toast} onClose={closeToast} />
    </div>
  );
}
