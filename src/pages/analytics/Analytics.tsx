import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getAnalyticsBreakdown,
  getAnalyticsOverview,
  type AnalyticsBreakdownBy,
  type AnalyticsBreakdownDto,
  type AnalyticsOverviewDto,
  type AnalyticsRange,
} from "../../lib/api-client";
import "./analytics.css";

/* ===========================================================
 * Analytics — Route: /analytics
 *
 * 2 endpoints of the AI service (no AI credits):
 *   GET /analytics/overview?range=&language=
 *   GET /analytics/breakdown?by=&range=&language=&limit=
 *
 * ⚠️ Enums must match the AI service OpenAPI exactly, otherwise
 *    the backend answers 422 (Unprocessable Entity):
 *      range: 30d | 90d | all
 *      by   : project | client | task
 *
 * Scope class prefix `.ana-*`.
 * =========================================================== */

/* ---------- helpers ---------- */

/** "2h 05" / "45m" — format minutes. */
function fmtMinutes(m: number | null | undefined): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return "—";
  if (m <= 0) return "0m";
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}m`;
  if (r === 0) return `${h}h`;
  return `${h}h ${String(r).padStart(2, "0")}`;
}

/** Rate 0–1 → percentage. */
function fmtPct(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return "—";
  // The backend may return 0–1 or 0–100 → normalise to %.
  const pct = rate <= 1 ? rate * 100 : rate;
  return `${Math.round(pct)}%`;
}

/** Normalise a rate to 0–1 so it can be used as a bar width. */
function normRate(rate: number | null | undefined): number {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return 0;
  const pct = rate <= 1 ? rate * 100 : rate;
  return Math.max(0, Math.min(100, pct));
}

/** "27 Oct 2026" — compact, locale-independent. */
function fmtDate(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/* ---------- filters ---------- */

const RANGES: Array<{ id: AnalyticsRange; label: string }> = [
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
  { id: "all", label: "All time" },
];

const BY_OPTIONS: Array<{ id: AnalyticsBreakdownBy; label: string }> = [
  { id: "project", label: "Project" },
  { id: "client", label: "Client" },
  { id: "task", label: "Task" },
];

export function AnalyticsPage() {
  const [range, setRange] = useState<AnalyticsRange>("30d");
  const [by, setBy] = useState<AnalyticsBreakdownBy>("project");
  const [limit, setLimit] = useState(10);

  const [overview, setOverview] = useState<AnalyticsOverviewDto | null>(null);
  const [breakdown, setBreakdown] = useState<AnalyticsBreakdownDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /* ---------- load ---------- */
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [ovRes, bdRes] = await Promise.all([
      getAnalyticsOverview({ range, language: "en" }),
      getAnalyticsBreakdown({ by, range, language: "en", limit }),
    ]);
    setLoading(false);

    if (!ovRes.ok && !bdRes.ok) {
      setError(ovRes.error || bdRes.error);
      return;
    }
    if (ovRes.ok) setOverview(ovRes.data);
    if (bdRes.ok) setBreakdown(bdRes.data);
  }, [range, by, limit]);

  // setState only runs AFTER await → does not violate react-hooks/set-state-in-effect.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await load();
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  /* ---------- derived ---------- */

  /** Headline numbers — taken from `completion`, falling back to zeros. */
  const stats = useMemo(() => {
    const c = overview?.completion;
    return {
      completion: normRate(c?.completion_rate),
      onTime: normRate(c?.on_time_rate),
      done: c?.done ?? 0,
      total: c?.total ?? 0,
      skipped: c?.skipped ?? 0,
      overdue: c?.overdue_open ?? 0,
    };
  }, [overview]);

  /** Estimated vs actual minutes — summed from the breakdown rows. */
  const minutes = useMemo(() => {
    const items = breakdown?.items ?? [];
    const estimated = items.reduce((s, i) => s + (i.estimated_minutes ?? 0), 0);
    const actual = items.reduce((s, i) => s + (i.actual_minutes ?? 0), 0);
    return { estimated, actual, diff: actual - estimated };
  }, [breakdown]);

  /**
   * AI insights — chỉ lấy `insights` của overview.
   *
   * ⚠️ `breakdown.items[].text` là mô tả riêng từng dòng (VD "Dự án X chậm
   * hơn 12%"), không phải nhận xét tổng quát → không gộp vào đây để tránh
   * danh sách bị dài lê thê.
   */
  const insights = useMemo(() => {
    const list = (overview?.insights ?? []).map((i) => i.text).filter(Boolean);
    return Array.from(new Set(list));
  }, [overview]);

  const byLabel =
    BY_OPTIONS.find((o) => o.id === by)?.label.toLowerCase() ?? "project";

  return (
    <section className="ana">
      <div className="ana-container">
        {/* ============ Header ============ */}
        <header className="ana-header">
          <div className="ana-header-text">
            <span className="ana-eyebrow">
              <span className="material-symbols-outlined">query_stats</span>
              Analytics
            </span>
            <h1 className="ana-title">How effective is your work?</h1>
            <p className="ana-subtitle">
              AI compares your estimates with reality to show where you tend to
              run late — and where you beat your own plan.
            </p>
          </div>
        </header>

        {/* ============ Filters ============ */}
        <div className="ana-filters">
          <div className="ana-chip-group" role="group" aria-label="Time range">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                className={
                  "ana-chip" + (range === r.id ? " ana-chip--on" : "")
                }
                onClick={() => setRange(r.id)}
                disabled={loading}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="ana-chip-group" role="group" aria-label="Break down by">
            {BY_OPTIONS.map((o) => (
              <button
                key={o.id}
                type="button"
                className={"ana-chip" + (by === o.id ? " ana-chip--on" : "")}
                onClick={() => setBy(o.id)}
                disabled={loading}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="ana-banner ana-banner--error" role="alert">
            <span className="material-symbols-outlined">error</span>
            <span>{error}</span>
            <button
              type="button"
              className="ana-btn ana-btn--ghost ana-btn--sm"
              onClick={() => void load()}
            >
              <span className="material-symbols-outlined">refresh</span>
              Try again
            </button>
          </div>
        )}

        {loading ? (
          <div className="ana-state" role="status">
            <span className="material-symbols-outlined ana-spin">
              progress_activity
            </span>
            <p>Loading analytics…</p>
          </div>
        ) : (
          <>
            {/* ============ KPI ============ */}
            <div className="ana-kpis">
              <div className="ana-kpi">
                <span className="ana-kpi-label">Completion rate</span>
                <span className="ana-kpi-value">{fmtPct(stats.completion)}</span>
                <div className="ana-kpi-bar">
                  <div
                    className="ana-kpi-bar-fill"
                    style={{ width: `${stats.completion}%` }}
                  />
                </div>
                <span className="ana-kpi-foot">
                  {stats.done}/{stats.total} tasks
                </span>
              </div>

              <div className="ana-kpi">
                <span className="ana-kpi-label">On-time rate</span>
                <span className="ana-kpi-value">{fmtPct(stats.onTime)}</span>
                <span className="ana-kpi-foot">
                  {stats.overdue} overdue · {stats.skipped} skipped
                </span>
              </div>

              <div className="ana-kpi">
                <span className="ana-kpi-label">Estimated vs actual</span>
                <span className="ana-kpi-value">
                  {fmtMinutes(minutes.estimated)}
                </span>
                <span className="ana-kpi-foot">
                  Actual {fmtMinutes(minutes.actual)}
                </span>
              </div>

              <div className="ana-kpi">
                <span className="ana-kpi-label">Difference</span>
                <span
                  className={
                    "ana-kpi-value " +
                    (minutes.diff > 0
                      ? "ana-kpi-value--over"
                      : minutes.diff < 0
                        ? "ana-kpi-value--under"
                        : "")
                  }
                >
                  {minutes.diff > 0 ? "+" : ""}
                  {fmtMinutes(Math.abs(minutes.diff))}
                </span>
                <span className="ana-kpi-foot">
                  {minutes.diff > 0
                    ? "Usually runs longer than planned"
                    : minutes.diff < 0
                      ? "Usually faster than planned"
                      : "Matches the plan"}
                </span>
              </div>

              <div className="ana-kpi">
                <span className="ana-kpi-label">Detail rows</span>
                <input
                  type="number"
                  className="ana-limit"
                  value={limit}
                  min={1}
                  max={50}
                  onChange={(e) =>
                    setLimit(
                      Math.max(
                        1,
                        Math.min(50, Number(e.target.value) || 1),
                      ),
                    )
                  }
                  aria-label="Detail rows"
                />
                <span className="ana-kpi-foot">Max 50</span>
              </div>
            </div>

            {/* ============ AI insights ============ */}
            {insights.length > 0 && (
              <div className="ana-card">
                <div className="ana-card-head">
                  <span className="material-symbols-outlined ana-card-icon">
                    auto_awesome
                  </span>
                  <h2 className="ana-card-title">AI insights</h2>
                </div>
                <ul className="ana-insights">
                  {insights.map((t, i) => (
                    <li key={i}>
                      <span className="material-symbols-outlined">lightbulb</span>
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* ============ Domains (bias per domain) ============ */}
            {(overview?.domains ?? []).length > 0 && (
              <div className="ana-card">
                <div className="ana-card-head">
                  <span className="material-symbols-outlined ana-card-icon">
                    donut_large
                  </span>
                  <h2 className="ana-card-title">Bias by domain</h2>
                </div>
                <ul className="ana-domains">
                  {(overview?.domains ?? []).map((d) => {
                    const pct = d.percent ?? 0;
                    return (
                      <li className="ana-domain" key={d.domain_id}>
                        <div className="ana-domain-head">
                          <span className="ana-domain-name">{d.domain_name}</span>
                          <span className="ana-domain-rate">
                            {d.percent === null ? "—" : `${pct > 0 ? "+" : ""}${pct}%`}
                          </span>
                        </div>
                        <div className="ana-domain-bar">
                          <div
                            className="ana-domain-bar-fill"
                            style={{ width: `${Math.min(100, Math.abs(pct))}%` }}
                          />
                        </div>
                        <div className="ana-domain-foot">
                          <span>
                            {d.direction === "slower"
                              ? "Runs slower"
                              : d.direction === "faster"
                                ? "Runs faster"
                                : "Accurate"}
                          </span>
                          <span>
                            {d.samples} sample{d.samples === 1 ? "" : "s"}
                          </span>
                          <span className="ana-domain-conf">
                            {d.confidence}
                          </span>
                        </div>
                        {(d.trend ?? []).length > 0 && (
                          <div
                            className="ana-trend"
                            role="img"
                            aria-label={`Trend for ${d.domain_name}`}
                          >
                            {d.trend.map((p) => {
                              const max = Math.max(
                                ...d.trend.map((x) => Math.abs(x.factor)),
                                1,
                              );
                              const h = Math.max(6, (Math.abs(p.factor) / max) * 28);
                              return (
                                <span
                                  className="ana-trend-bar"
                                  key={p.week_start}
                                  style={{ height: `${h}px` }}
                                  title={`${fmtDate(p.week_start)} · ${p.factor.toFixed(2)} · ${p.samples} samples`}
                                />
                              );
                            })}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* ============ Breakdown ============ */}
            <div className="ana-card">
              <div className="ana-card-head">
                <span className="material-symbols-outlined ana-card-icon">
                  bar_chart
                </span>
                <h2 className="ana-card-title">
                  Estimated vs actual by {byLabel}
                </h2>
              </div>

              {(breakdown?.items ?? []).length === 0 ? (
                <p className="ana-empty">No data for this time range.</p>
              ) : (
                <ul className="ana-domains">
                  {(breakdown?.items ?? []).map((it, i) => {
                    const diff = (it.actual_minutes ?? 0) - (it.estimated_minutes ?? 0);
                    const rate = Math.min(
                      100,
                      Math.max(
                        0,
                        it.estimated_minutes > 0
                          ? (it.actual_minutes / it.estimated_minutes) * 100
                          : 0,
                      ),
                    );
                    return (
                      <li className="ana-domain" key={it.id ?? `${it.name}-${i}`}>
                        <div className="ana-domain-head">
                          <span className="ana-domain-name">
                            {it.name || it.project_name || it.domain_name || "—"}
                          </span>
                          <span className="ana-domain-rate">
                            {it.difference_percent > 0 ? "+" : ""}
                            {it.difference_percent}%
                          </span>
                        </div>
                        <div className="ana-domain-bar">
                          <div
                            className="ana-domain-bar-fill"
                            style={{ width: `${rate}%` }}
                          />
                        </div>
                        <div className="ana-domain-foot">
                          <span>Est {fmtMinutes(it.estimated_minutes)}</span>
                          <span>Actual {fmtMinutes(it.actual_minutes)}</span>
                          <span
                            className={
                              "ana-domain-diff " +
                              (diff > 0
                                ? "ana-domain-diff--over"
                                : diff < 0
                                  ? "ana-domain-diff--under"
                                  : "")
                            }
                          >
                            {diff > 0 ? "+" : ""}
                            {fmtMinutes(Math.abs(diff))}
                          </span>
                        </div>
                        <div className="ana-domain-foot">
                          <span>
                            {it.task_count} task{it.task_count === 1 ? "" : "s"}
                          </span>
                          {it.estimate_source && (
                            <span className="ana-domain-conf">
                              {it.estimate_source === "user" ? "your estimate" : "AI estimate"}
                            </span>
                          )}
                          {it.completed_at && (
                            <span className="ana-domain-conf">
                              {fmtDate(it.completed_at)}
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
