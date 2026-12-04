import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  getRevenueReport,
  listAdminUsers,
  listSubscriptionPlans,
} from "../../lib/admin-api";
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
 * Admin overview page.
 *
 * Aggregates metrics from:
 *   - GET /api/admin/revenue      → revenue over the last 30 days
 *   - GET /api/admin/users        → user total (pageSize=1, read totalCount)
 *   - GET /api/subscription-plans → number of active / disabled plans
 */

const VND = new Intl.NumberFormat("en-US");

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

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function AdminOverview() {
  const [toast, setToast] = useState<AdminToastState>(EMPTY_TOAST);

  const closeToast = useCallback(() => setToast(EMPTY_TOAST), []);

  /**
   * Merge 3 data sources into one payload so the hook only runs once.
   * setState happens after `await` → no `react-hooks/set-state-in-effect` violation.
   */
  const { data, loading, error, reload } = useAdminLoad(
    async () => {
      const [revRes, planRes, userRes] = await Promise.all([
        getRevenueReport({ groupBy: "day" }),
        listSubscriptionPlans(),
        listAdminUsers({ page: 1, pageSize: 1 }),
      ]);

      const allFailed = !revRes.ok && !planRes.ok && !userRes.ok;

      return {
        ok: !allFailed,
        error: allFailed
          ? (revRes.error ??
            planRes.error ??
            userRes.error ??
            "Could not load the data.")
          : undefined,
        data: {
          revenue: revRes.ok ? revRes.data : null,
          plans: planRes.ok ? planRes.data : [],
          userCount: userRes.ok ? (userRes.data?.totalCount ?? null) : null,
        },
      };
    },
    [],
  );

  const revenue = data?.revenue ?? null;
  const plans = useMemo(() => data?.plans ?? [], [data]);
  const userCount = data?.userCount ?? null;
  const activeUserCount = userCount;

  const planStats = useMemo(() => {
    const active = plans.filter((p) => p.isActive);
    const inactive = plans.filter((p) => !p.isActive);
    const avgPrice = active.length
      ? Math.round(active.reduce((s, p) => s + p.price, 0) / active.length)
      : 0;
    return { active, inactive, avgPrice };
  }, [plans]);

  const topPlans = useMemo(() => {
    if (!revenue) return [];
    return [...revenue.rows]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5)
      .map((row) => ({
        key: row.key,
        revenue: row.revenue,
        share: row.sharePercent,
        transactions: row.transactions,
      }));
  }, [revenue]);

  const maxRevenue = useMemo(
    () => Math.max(1, ...topPlans.map((p) => Math.abs(p.revenue))),
    [topPlans],
  );

  if (loading) {
    return (
      <div className="adm-page">
        <AdminLoading label="Loading admin metrics…" />
      </div>
    );
  }

  if (error && !revenue) {
    return (
      <div className="adm-page">
        <AdminErrorState message={error} onRetry={reload} />
      </div>
    );
  }

  const totals = revenue?.total;

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <span className="adm-eyebrow">SYSTEM OVERVIEW</span>
          <h1 className="adm-page-title">Admin dashboard</h1>
          <p className="adm-page-sub">
            Revenue over the last 30 days, user scale and the status of the
            subscription plans.
          </p>
        </div>
        <div className="adm-page-head__actions">
          <Link to="/admin/revenue" className="adm-btn adm-btn--outline">
            <span className="material-symbols-outlined" aria-hidden="true">
              monitoring
            </span>
            Revenue report
          </Link>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            onClick={() => {
              reload();
              setToast({
                visible: true,
                tone: "info",
                message: "Refreshing metrics…",
              });
            }}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              refresh
            </span>
            Refresh
          </button>
        </div>
      </div>

      <section className="adm-kpi-grid" aria-label="Key metrics">
        <article className="adm-kpi adm-kpi--accent">
          <span className="adm-kpi__label">Revenue</span>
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
          <span className="adm-kpi__foot">
            Average order value {formatVnd(totals?.averageOrderValue ?? 0)}
          </span>
        </article>

        <article className="adm-kpi">
          <span className="adm-kpi__label">User</span>
          <strong className="adm-kpi__value adm-mono">
            {activeUserCount ?? userCount ?? 0}
          </strong>
          <span className="adm-kpi__foot">
            {userCount !== null &&
            activeUserCount !== null &&
            userCount !== activeUserCount
              ? `${userCount - activeUserCount} locked accounts`
              : "Active accounts"}
          </span>
        </article>

        <article className="adm-kpi">
          <span className="adm-kpi__label">New paying users</span>
          <strong className="adm-kpi__value adm-mono">
            {totals?.newPayingUsers ?? 0}
          </strong>
          <span className="adm-kpi__foot">
            {totals?.invoicesIssued ?? 0} invoices issued
          </span>
        </article>

        <article className="adm-kpi">
          <span className="adm-kpi__label">Plans on sale</span>
          <strong className="adm-kpi__value adm-mono">{planStats.active.length}</strong>
          <span className="adm-kpi__foot">
            {planStats.inactive.length} disabled plans · Avg{" "}
            {formatVnd(planStats.avgPrice)}
          </span>
        </article>
      </section>

      <section className="adm-grid adm-grid--2">
        <article className="adm-card">
          <header className="adm-card__head">
            <div>
              <span className="adm-eyebrow">REVENUE BY PLAN</span>
              <h2 className="adm-card__title">Revenue breakdown</h2>
            </div>
            <Link to="/admin/revenue" className="adm-btn adm-btn--ghost adm-btn--sm">
              Details
              <span className="material-symbols-outlined" aria-hidden="true">
                arrow_forward
              </span>
            </Link>
          </header>

          {topPlans.length === 0 ? (
            <AdminEmptyState
              icon="monitoring"
              title="No revenue in this period"
              hint="Open the Revenue page for daily or monthly details."
            />
          ) : (
            <ul className="adm-barlist">
              {topPlans.map((row) => (
                <li key={row.key} className="adm-barlist__row">
                  <div className="adm-barlist__head">
                    <span className="adm-barlist__label">{row.key}</span>
                    <span className="adm-barlist__value adm-mono">
                      {formatVnd(row.revenue)}
                    </span>
                  </div>
                  <div className="adm-barlist__track" aria-hidden="true">
                    <div
                      className="adm-barlist__fill"
                      style={{
                        width: `${Math.max(2, (Math.abs(row.revenue) / maxRevenue) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="adm-barlist__foot">
                    <span className="adm-mono">{row.transactions} transactions</span>
                    <span className="adm-mono">{row.share.toFixed(1)}%</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="adm-card">
          <header className="adm-card__head">
            <div>
              <span className="adm-eyebrow">TRANSACTIONS BY STATUS</span>
              <h2 className="adm-card__title">Status breakdown</h2>
            </div>
          </header>

          {revenue && Object.keys(revenue.transactionsByStatus).length > 0 ? (
            <ul className="adm-statuslist">
              {Object.entries(revenue.transactionsByStatus).map(([status, count]) => (
                <li key={status} className="adm-statuslist__row">
                  <AdminPill
                    tone={
                      status === "Succeeded"
                        ? "success"
                        : status === "Failed"
                          ? "danger"
                          : status === "Pending"
                            ? "warn"
                            : "neutral"
                    }
                  >
                    {status}
                  </AdminPill>
                  <span className="adm-statuslist__count adm-mono">{count}</span>
                </li>
              ))}
            </ul>
          ) : (
            <AdminEmptyState icon="receipt_long" title="No transactions yet" />
          )}

          <div className="adm-card__divider" />

          <div className="adm-meta-list">
            <div className="adm-meta-row">
              <span className="adm-meta-row__label">Reporting period</span>
              <span className="adm-meta-row__value adm-mono">
                {formatDate(revenue?.from)} → {formatDate(revenue?.to)}
              </span>
            </div>
            <div className="adm-meta-row">
              <span className="adm-meta-row__label">Invoices issued</span>
              <span className="adm-meta-row__value adm-mono">
                {totals?.invoicesIssued ?? 0}
              </span>
            </div>
          </div>
        </article>
      </section>

      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="adm-eyebrow">SUBSCRIPTION PLANS</span>
            <h2 className="adm-card__title">Plans in the system</h2>
          </div>
          <Link to="/admin/plans" className="adm-btn adm-btn--outline adm-btn--sm">
            Manage plans
            <span className="material-symbols-outlined" aria-hidden="true">
              arrow_forward
            </span>
          </Link>
        </header>

        {plans.length === 0 ? (
          <AdminEmptyState
            icon="workspace_premium"
            title="No subscription plans yet"
            hint="Create the first plan so users can upgrade."
          />
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th scope="col">Plan name</th>
                  <th scope="col" className="adm-table__num">Price</th>
                  <th scope="col" className="adm-table__num">Duration</th>
                  <th scope="col" className="adm-table__num">Projects</th>
                  <th scope="col" className="adm-table__num">AI calls</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => (
                  <tr key={plan.id}>
                    <td>
                      <span className="adm-table__strong">{plan.name}</span>
                    </td>
                    <td className="adm-table__num adm-mono">
                      {plan.price === 0 ? "Free" : formatVnd(plan.price)}
                    </td>
                    <td className="adm-table__num adm-mono">{plan.durationDays} days</td>
                    <td className="adm-table__num adm-mono">{plan.projectLimit ?? "∞"}</td>
                    <td className="adm-table__num adm-mono">{plan.aiCallLimit ?? "∞"}</td>
                    <td>
                      <AdminPill tone={plan.isActive ? "success" : "neutral"}>
                        {plan.isActive ? "On sale" : "Disabled"}
                      </AdminPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AdminToast toast={toast} onClose={closeToast} />
    </div>
  );
}
