import { useCallback, useMemo, useState } from "react";
import {
  getRevenueReport,
  listInvoices,
  listPaymentTransactions,
} from "../../lib/admin-api";
import type { RevenueGroupBy } from "../../lib/admin-api";
import {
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
 * Revenue report page.
 *
 * API: GET /api/admin/revenue?groupBy=day|month|plan&from=&to=
 *  - `from`/`to` are ISO 8601, `from` inclusive, `to` exclusive.
 *  - Defaults to the last 30 days, maximum 366 days.
 *  - By day/month: `rows` covers every period (including zero rows) → no gaps in the chart.
 *  - By plan: the highest revenue plan comes first, `key` is the plan name.
 */

const VND = new Intl.NumberFormat("en-US");

const GROUP_OPTIONS: Array<{ value: RevenueGroupBy; label: string }> = [
  { value: "day", label: "By day" },
  { value: "month", label: "By month" },
  { value: "plan", label: "By plan" },
];

function formatVnd(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${VND.format(value)} VND`;
}

function formatShortVnd(value: number): string {
  if (Math.abs(value) >= 1000000000) {
    return `${(value / 1000000000).toFixed(1).replace(/\.0$/, "")}B`;
  }
  if (Math.abs(value) >= 1000000) {
    return `${(value / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (Math.abs(value) >= 1000) {
    return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return VND.format(value);
}

/** `yyyy-MM-dd` in local time (the backend defaults to the last 30 days in UTC). */
function toDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * X-axis label — shortened so labels do not overlap.
 *
 * - By day  : `2026-10-17` → `17/10`
 * - By month: `2026-10`    → `T10/26`
 * - By plan : keep the plan name (the backend returns the name as the key).
 */
function formatAxisLabel(key: string, groupBy: RevenueGroupBy): string {
  if (groupBy === "day") {
    // yyyy-MM-dd → dd/MM
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
    if (m) return `${m[3]}/${m[2]}`;
    return key;
  }
  if (groupBy === "month") {
    // yyyy-MM → MM/yy
    const m = /^(\d{4})-(\d{2})$/.exec(key);
    if (m) return `${m[2]}/${m[1].slice(2)}`;
    return key;
  }
  return key;
}

/**
 * Label display step: show one label every `step` columns.
 *
 * Each day label is ~34px wide, so the step must be large enough to avoid overlap.
 * Since the column count changes with the range, we prefer “nice” steps
 * (1, 2, 3, 5, 7, 10, 14, 20, 30...) so the total label count stays <= 12.
 */
function axisLabelStep(total: number): number {
  if (total <= 1) return 1;
  const niceSteps = [1, 2, 3, 5, 7, 10, 14, 20, 30, 45, 60];
  for (const s of niceSteps) {
    if (Math.ceil(total / s) <= 12) return s;
  }
  return Math.ceil(total / 12);
}

function defaultRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 30);
  return { from: toDateInput(from), to: toDateInput(to) };
}

export function AdminRevenue() {
  const initial = useMemo(() => defaultRange(), []);
  const [groupBy, setGroupBy] = useState<RevenueGroupBy>("day");
  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);

  const [toast, setToast] = useState<AdminToastState>(EMPTY_TOAST);

  const closeToast = useCallback(() => setToast(EMPTY_TOAST), []);

  /**
   * Validate the date range on the client before calling the API.
   * Returns the normalized payload (from/to ISO, `to` exclusive).
   */
  const range = useMemo(() => {
    if (!fromDate || !toDate) {
      return { error: "Please pick both a start date and an end date." };
    }
    if (toDate <= fromDate) {
      return { error: "The end date must be after the start date." };
    }
    const spanDays =
      (new Date(toDate).getTime() - new Date(fromDate).getTime()) / 86400000;
    if (spanDays > 366) {
      return { error: "The maximum period is 366 days." };
    }
    // `from` inclusive, `to` exclusive → add one day so `to` covers the selected day.
    const toInclusive = new Date(toDate);
    toInclusive.setDate(toInclusive.getDate() + 1);
    return {
      from: new Date(fromDate).toISOString(),
      to: toInclusive.toISOString(),
    };
  }, [fromDate, toDate]);

  const { data, loading, error, reload } = useAdminLoad(
    async () => {
      if ("error" in range) {
        return { ok: false, error: range.error };
      }
      const [revRes, txRes, invRes] = await Promise.all([
        getRevenueReport({ groupBy, from: range.from, to: range.to }),
        listPaymentTransactions({ from: range.from, to: range.to, pageSize: 20 }),
        listInvoices({ from: range.from, to: range.to, pageSize: 20 }),
      ]);

      if (!revRes.ok) {
        return { ok: false, error: revRes.error ?? "Could not load the revenue report." };
      }

      return {
        ok: true,
        data: {
          report: revRes.data,
          transactions: txRes.ok ? (txRes.data ?? []) : [],
          invoices: invRes.ok ? (invRes.data ?? []) : [],
        },
      };
    },
    [groupBy, range.from, range.to],
  );

  const transactions = data?.transactions ?? [];
  const invoices = data?.invoices ?? [];
  const report = data?.report ?? null;

  const dateError = "error" in range ? range.error : null;

  const maxRowRevenue = useMemo(() => {
    if (!report) return 1;
    return Math.max(1, ...report.rows.map((r) => Math.abs(r.revenue)));
  }, [report]);

  const totals = report?.total;

  function applyPreset(days: number) {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - days);
    setFromDate(toDateInput(from));
    setToDate(toDateInput(to));
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <span className="adm-eyebrow">FINANCIAL REPORT</span>
          <h1 className="adm-page-title">Doanh thu</h1>
          <p className="adm-page-sub">
            Revenue is calculated from the payment date of successful transactions.
          </p>
        </div>
      </div>

      {/* ============ Filters ============ */}
      <section className="adm-card adm-card--filter">
        <div className="adm-filter">
          <div className="adm-field">
            <span className="adm-label">Aggregate by</span>
            <div className="adm-segment" role="radiogroup" aria-label="Aggregate by">
              {GROUP_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={groupBy === opt.value}
                  className={`adm-segment__btn${groupBy === opt.value ? " adm-segment__btn--on" : ""}`}
                  onClick={() => setGroupBy(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-rev-from">
              From date
            </label>
            <input
              id="adm-rev-from"
              type="date"
              className="adm-input adm-mono"
              value={fromDate}
              max={toDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-rev-to">
              To date
            </label>
            <input
              id="adm-rev-to"
              type="date"
              className="adm-input adm-mono"
              value={toDate}
              min={fromDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>

          <div className="adm-field">
            <span className="adm-label">Quick range</span>
            <div className="adm-preset-row">
              <button type="button" className="adm-chip" onClick={() => applyPreset(7)}>
                7 days
              </button>
              <button type="button" className="adm-chip" onClick={() => applyPreset(30)}>
                30 days
              </button>
              <button type="button" className="adm-chip" onClick={() => applyPreset(90)}>
                90 days
              </button>
              <button type="button" className="adm-chip" onClick={() => applyPreset(365)}>
                1 year
              </button>
            </div>
          </div>

          <button type="button" className="adm-btn adm-btn--primary" onClick={reload}>
            <span className="material-symbols-outlined" aria-hidden="true">
              search
            </span>
            Apply
          </button>
        </div>

        {dateError && (
          <p className="adm-inline-error" role="alert">
            <span className="material-symbols-outlined" aria-hidden="true">error</span>
            {dateError}
          </p>
        )}
      </section>

      {loading ? (
        <AdminLoading label="Loading report…" />
      ) : error ? (
        <AdminErrorState message={error} onRetry={reload} />
      ) : (
        <>
          {/* ============ KPI ============ */}
          <section className="adm-kpi-grid" aria-label="Revenue overview">
            <article className="adm-kpi adm-kpi--accent">
              <span className="adm-kpi__label">Doanh thu</span>
              <strong className="adm-kpi__value adm-mono">
                {formatShortVnd(totals?.grossRevenue ?? 0)}
              </strong>
              <span className="adm-kpi__foot">Total value of successful transactions</span>
            </article>
            <article className="adm-kpi">
              <span className="adm-kpi__label">Successful transactions</span>
              <strong className="adm-kpi__value adm-mono">
                {totals?.succeededTransactions ?? 0}
              </strong>
              <span className="adm-kpi__foot">In the current period</span>
            </article>
            <article className="adm-kpi">
              <span className="adm-kpi__label">Average order value</span>
              <strong className="adm-kpi__value adm-mono">
                {formatShortVnd(totals?.averageOrderValue ?? 0)}
              </strong>
              <span className="adm-kpi__foot">Per successful transaction</span>
            </article>
            <article className="adm-kpi">
              <span className="adm-kpi__label">Invoices issued</span>
              <strong className="adm-kpi__value adm-mono">{totals?.invoicesIssued ?? 0}</strong>
              <span className="adm-kpi__foot">
                {totals?.newPayingUsers ?? 0} new paying users
              </span>
            </article>
          </section>

          {/* ============ Chart ============ */}
          <section className="adm-card">
            <header className="adm-card__head">
              <div>
                <span className="adm-eyebrow">
                  {groupBy === "plan" ? "BY PLAN" : "OVER TIME"}
                </span>
                <h2 className="adm-card__title">Revenue trend</h2>
              </div>
              <AdminPill tone="accent">
                {report?.rows.length ?? 0} periods
              </AdminPill>
            </header>

            {!report || report.rows.length === 0 ? (
              <AdminEmptyState
                icon="monitoring"
                title="No data in this period"
                hint="Try widening the date range or picking another quick range."
              />
            ) : (
              <div className="adm-chart" role="img" aria-label="Revenue chart for the period">
                <div className="adm-chart__bars">
                  {report.rows.map((row, index) => {
                    const height = Math.max(
                      2,
                      (Math.abs(row.revenue) / maxRowRevenue) * 100,
                    );
                    /* Only show a label every `step` columns — avoid overlapping text. */
                    const showLabel =
                      index % axisLabelStep(report.rows.length) === 0;
                    return (
                      <div
                        key={row.key}
                        className="adm-chart__col"
                        title={`${row.key} · ${formatVnd(row.revenue)}`}
                      >
                        <div className="adm-chart__stack">
                          <div
                            className="adm-chart__bar adm-chart__bar--net"
                            style={{ height: `${height}%` }}
                          />
                        </div>
                        {showLabel && (
                          <span className="adm-chart__x adm-mono">
                            {formatAxisLabel(row.key, groupBy)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="adm-legend">
                  <span className="adm-legend__item">
                    <span className="adm-legend__swatch adm-legend__swatch--net" />
                    Doanh thu
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* ============ Detail table ============ */}
          <section className="adm-card">
            <header className="adm-card__head">
              <div>
                <span className="adm-eyebrow">DETAIL</span>
                <h2 className="adm-card__title">
                  {groupBy === "plan" ? "Revenue by plan" : "Revenue by period"}
                </h2>
              </div>
            </header>

            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col">{groupBy === "plan" ? "Plan" : "Period"}</th>
                    <th scope="col" className="adm-table__num">Doanh thu</th>
                    <th scope="col" className="adm-table__num">Transactions</th>
                    <th scope="col" className="adm-table__num">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {(report?.rows ?? []).map((row) => (
                    <tr key={row.key}>
                      <td>
                        <span className="adm-table__strong">{row.key}</span>
                      </td>
                      <td className="adm-table__num adm-mono adm-table__strong">
                        {formatVnd(row.revenue)}
                      </td>
                      <td className="adm-table__num adm-mono">{row.transactions}</td>
                      <td className="adm-table__num adm-mono">{row.sharePercent.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* ============ Transactions & invoices ============ */}
          <section className="adm-grid adm-grid--2">
            <article className="adm-card">
              <header className="adm-card__head">
                <div>
                  <span className="adm-eyebrow">TRANSACTIONS</span>
                  <h2 className="adm-card__title">Recent transactions</h2>
                </div>
              </header>

              {transactions.length === 0 ? (
                <AdminEmptyState icon="receipt_long" title="No transactions in this period" />
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table adm-table--compact">
                    <thead>
                      <tr>
                        <th scope="col">Order ID</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="adm-table__num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transactions.map((tx) => (
                        <tr key={tx.id}>
                          <td className="adm-mono">{tx.orderCode}</td>
                          <td>
                            <AdminPill
                              tone={
                                tx.status === "Succeeded"
                                  ? "success"
                                  : tx.status === "Failed"
                                    ? "danger"
                                    : tx.status === "Pending"
                                      ? "warn"
                                      : "neutral"
                              }
                            >
                              {tx.status}
                            </AdminPill>
                          </td>
                          <td className="adm-table__num adm-mono">{formatVnd(tx.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>

            <article className="adm-card">
              <header className="adm-card__head">
                <div>
                  <span className="adm-eyebrow">INVOICES</span>
                  <h2 className="adm-card__title">Recent invoices</h2>
                </div>
              </header>

              {invoices.length === 0 ? (
                <AdminEmptyState icon="receipt_long" title="No invoices in this period" />
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table adm-table--compact">
                    <thead>
                      <tr>
                        <th scope="col">Invoice number</th>
                        <th scope="col">Plan</th>
                        <th scope="col" className="adm-table__num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="adm-mono">{inv.invoiceNumber}</td>
                          <td>{inv.planName}</td>
                          <td className="adm-table__num adm-mono">{formatVnd(inv.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          </section>
        </>
      )}

      <AdminToast toast={toast} onClose={closeToast} />
    </div>
  );
}
