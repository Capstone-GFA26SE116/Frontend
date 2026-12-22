import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useStaggeredMount } from "../../hooks/useStaggeredMount";
import {
  getWorkProfile,
  type WorkProfileDays,
  type WorkProfileDomain,
  type WorkProfileDto,
  type WorkProfileHourScore,
  type WorkProfilePeriod,
  type WorkProfileSchedulingSource,
} from "../../lib/api-client";
import { useAuth } from "../../auth/useAuth";
import { ReviewPreferences } from "./ReviewPreferences";
import "./work-profile.css";

/* ===========================================================
 * Work Profile — Route: /work-profile
 *
 * AI service (không tốn lượt AI):
 *   GET /profile/work-profile?days=30|90&domain_id=<uuid>
 *
 * Trang chỉ ĐỌC dữ liệu: thời lượng theo loại việc, thói quen theo
 * buổi, thiết lập lịch, nhịp làm việc và cập nhật gần nhất.
 * Giao diện theo DESIGN.md (Voltagent): canvas #101010, hairline
 * #3d3a39 làm elevation, accent xanh #00d992 duy nhất, Inter +
 * SF Mono. Prefix `.wp-*`.
 * =========================================================== */

/* ---------------- Helpers định dạng ---------------- */

function num(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Số phút -> "45m" / "2h 30m" (cho phép số lẻ). */
function fmtMinutes(v: number | null | undefined): string {
  const n = num(v);
  if (n === null) return "—";
  if (n < 60) return n % 1 === 0 ? `${n}m` : `${n.toFixed(1)}m`;
  const h = Math.floor(n / 60);
  const m = Math.round(n % 60);
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** "08:00:00" / ISO -> "08:00". */
function fmtClock(v: string | null | undefined): string {
  if (!v) return "—";
  const s = v.trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (m) return `${m[1].padStart(2, "0")}:${m[2]}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** ISO -> "10 Dec 2026, 14:30". */
function fmtDateTime(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** ISO -> "10 Dec 2026". */
function fmtDate(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/** Số (hoặc chuỗi thập phân của JSON) -> số an toàn. */
function toNum(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Điểm 0–1 (hoặc 0–100) -> "80%". */
function fmtScore(v: string | number | null | undefined): string {
  const n = toNum(v);
  if (n === null) return "—";
  const pct = n <= 1 ? n * 100 : n;
  return `${Math.round(pct)}%`;
}

/** Hệ số K -> "1.44" (2 chữ số lẻ). */
function fmtK(v: number | null | undefined): string {
  const n = num(v);
  return n === null ? "—" : n.toFixed(2);
}

/** Chênh lệch phút -> "+25m" / "−10m". */
function fmtDelta(v: number | null | undefined): string {
  const n = num(v);
  if (n === null) return "—";
  if (n === 0) return "0m";
  const abs = fmtMinutes(Math.abs(n));
  return n > 0 ? `+${abs}` : `−${abs}`;
}

/* ---------------- Nhãn ---------------- */

const PERIODS: Array<{ id: WorkProfilePeriod; label: string; range: string }> = [
  { id: "morning", label: "Morning", range: "06:00 – 12:00" },
  { id: "afternoon", label: "Afternoon", range: "12:00 – 18:00" },
  { id: "night", label: "Evening / night", range: "18:00 – 06:00" },
];

const PERIOD_LABEL: Record<string, string> = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
  night: "Evening / night",
};

const SCHED_SOURCE_LABEL: Record<WorkProfileSchedulingSource, string> = {
  learned: "Applying learned K",
  default: "Using default K",
  reference_only: "Reference only — your estimate",
  unavailable: "No active plan",
};

/** Nhãn khối giờ onboarding ("afternoon" -> "Afternoon"). */
function blockLabel(b: string): string {
  return PERIOD_LABEL[b] ?? b;
}

/** "Bạn đã thiết lập" / "Học từ lịch sử" theo nguồn điểm giờ. */
function hourSourceLabel(
  src: WorkProfileHourScore["source"] | null | undefined,
): string {
  if (src === "onboarding") return "You set this";
  if (src === "learned") return "Learned from history";
  return "Unknown source";
}

/* ---------------- Component ---------------- */

export function WorkProfilePage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  /** days chỉ nhận 30 hoặc 90 (mặc định 90). */
  const days: WorkProfileDays = searchParams.get("days") === "30" ? 30 : 90;
  const domainId = searchParams.get("domain_id") ?? "";

  const [data, setData] = useState<WorkProfileDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  /* ---------- load ---------- */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      const res = await getWorkProfile({
        days,
        domainId: domainId || undefined,
      });
      if (cancelled) return;
      if (res.ok) {
        setData(res.data);
      } else if (res.status === 404) {
        setError("Work profile not found.");
      } else if (res.status === 422) {
        setError("Invalid parameters (date range or work type).");
      } else {
        setError(res.error || "Failed to load your work profile.");
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [days, domainId, reloadKey]);

  /* ---------- đồng bộ URL ---------- */

  const updateParams = (next: { days?: WorkProfileDays; domainId?: string | null }) => {
    const params = new URLSearchParams(searchParams);
    params.set("days", String(next.days ?? days));
    if (next.domainId === null) params.delete("domain_id");
    else if (next.domainId) params.set("domain_id", next.domainId);
    setSearchParams(params, { replace: true });
  };

  /**
   * Chưa chọn loại việc → chọn loại có dữ liệu thời lượng hoặc phiên
   * đã ghi nhận, rồi ghi vào URL để người dùng chia sẻ đúng góc nhìn.
   */
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || domainId) return;
    const list = data?.domains ?? [];
    if (list.length === 0) return;
    autoPicked.current = true;
    const withSessions = (d: WorkProfileDomain) =>
      (data?.periods_by_domain?.[d.domain_id] ?? []).some(
        (p) => (p.sessions ?? 0) > 0,
      );
    const preferred =
      list.find((d) => (d.duration_samples ?? 0) > 0) ??
      list.find(withSessions) ??
      list[0];
    updateParams({ domainId: preferred.domain_id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, domainId]);

  /* ---------- derived ---------- */

  const domains = useMemo(() => data?.domains ?? [], [data]);

  const selectedDomain = useMemo(
    () => domains.find((d) => d.domain_id === domainId) ?? null,
    [domains, domainId],
  );

  const periodStats = useMemo(() => {
    const map = new Map<WorkProfilePeriod, { sessions: number; ok: number }>();
    for (const p of data?.periods_by_domain?.[domainId] ?? []) {
      map.set(p.period, {
        sessions: p.sessions ?? 0,
        ok: p.successful_sessions ?? 0,
      });
    }
    return map;
  }, [data, domainId]);

  const minimumSamples = data?.minimum_period_samples ?? null;

  const hours = useMemo(() => {
    const list = data?.productive_hours?.hours ?? [];
    return [...list].sort((a, b) => a.hour - b.hour);
  }, [data]);

  const hoursByHour = useMemo(() => {
    const map = new Map<number, WorkProfileHourScore>();
    for (const h of hours) map.set(h.hour, h);
    return map;
  }, [hours]);

  const maxScore = useMemo(() => {
    let max = 0;
    for (const h of hours) {
      const n = toNum(h.score);
      if (n !== null) max = Math.max(max, n <= 1 ? n : n / 100);
    }
    return max;
  }, [hours]);

  const topHours = (data?.productive_hours?.top_hours ?? []).slice(0, 6);

  const latest = data?.latest_update ?? null;
  const recent = (data?.recent_duration_examples ?? []).slice(0, 3);
  const rhythm = data?.daily_rhythm ?? null;
  const rhythmReady =
    rhythm !== null &&
    rhythm.first_start !== null &&
    rhythm.last_end !== null &&
    (rhythm.sample_days ?? 0) >= (rhythm.minimum_days ?? 5);

  const { mounted, bumpKey, getDelay } = useStaggeredMount(70, 60, domainId);

  const hasAnyDurationData =
    selectedDomain !== null &&
    ((selectedDomain.k ?? null) !== null ||
      (selectedDomain.duration_samples ?? 0) > 0);

  const isNewAccount =
    data !== null &&
    domains.every(
      (d) => d.k === null && (d.duration_samples ?? 0) === 0,
    ) &&
    latest === null;

  /* ---------- render ---------- */

  return (
    <section className="wp">
      <div className="wp-ambient" aria-hidden="true" />
      <div className="wp-grid-bg" aria-hidden="true" />

      <div className="wp-container">
        {/* ============ Header ============ */}
        <header className="wp-header">
          <span className="wp-eyebrow">
            <span className="wp-eyebrow-dot" aria-hidden="true" />
            Work profile
          </span>
          <h1 className="wp-title">How I work</h1>
          <p className="wp-subtitle">
            How METANOIA learns from your work: durations by work type, habits
            by time of day, and schedule settings. This page is read-only.
          </p>
          {data && (
            <span className="wp-range wp-mono">
              {fmtDate(data.since)} → {fmtDateTime(data.until)}
            </span>
          )}
        </header>

        {user?.id && <ReviewPreferences key={user.id} userId={user.id} />}

        {/* ============ Toolbar: days + domain filter ============ */}
        <div className="wp-toolbar">
          <div className="wp-seg" role="group" aria-label="Date range">
            {([30, 90] as WorkProfileDays[]).map((d) => (
              <button
                key={d}
                type="button"
                className={"wp-seg__btn" + (days === d ? " is-active" : "")}
                aria-pressed={days === d}
                onClick={() => updateParams({ days: d })}
              >
                {d} days
              </button>
            ))}
          </div>

          <div className="wp-chips" role="list" aria-label="Work type">
            {domains.length === 0 && !loading && (
              <span className="wp-chips__empty">No work types yet.</span>
            )}
            {domains.map((d) => (
              <button
                key={d.domain_id}
                type="button"
                role="listitem"
                className={
                  "wp-chip" + (d.domain_id === domainId ? " is-active" : "")
                }
                aria-pressed={d.domain_id === domainId}
                onClick={() => updateParams({ domainId: d.domain_id })}
              >
                {d.name ?? "Work type"}
              </button>
            ))}
          </div>

          {loading && data && (
            <span className="wp-loading" role="status">
              <span className="material-symbols-outlined wp-spin wp-icon-16">
                progress_activity
              </span>
              Loading…
            </span>
          )}
        </div>

        {/* ============ Lỗi -============ */}
        {error && (
          <div className="wp-banner wp-banner--error" role="alert">
            <span className="material-symbols-outlined wp-icon-18">error</span>
            <span>{error}</span>
            <button
              type="button"
              className="wp-btn wp-btn--outline wp-btn--sm"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              <span className="material-symbols-outlined wp-icon-16">
                refresh
              </span>
              Reload
            </button>
          </div>
        )}

        {/* ============ Loading lần đầu ============ */}
        {!data && loading && !error && (
          <div className="wp-state" role="status">
            <span className="material-symbols-outlined wp-spin wp-icon-32">
              progress_activity
            </span>
            <span>Loading your work profile…</span>
          </div>
        )}

        {/* ============ Nội dung ============ */}
        {data && !error && (
          <div className="wp-grid" key={bumpKey}>
            {isNewAccount && (
              <article
                className={"wp-card wp-card--full wp-anim" + (mounted ? " is-in" : "")}
                style={getDelay(0)}
              >
                <div className="wp-card__head">
                  <span className="wp-card__eyebrow">New account</span>
                  <span className="material-symbols-outlined wp-card__icon">
                    auto_awesome
                  </span>
                </div>
                <h2 className="wp-card__title">Not enough data to learn yet</h2>
                <p className="wp-card__hint">
                  Complete a few tasks with time estimates and METANOIA will
                  start calibrating to how you actually work. Your work hours
                  still work right away.
                </p>
                {data.productive_hours?.onboarded === false && (
                  <Link to="/productive-hours" className="wp-btn wp-btn--primary">
                    <span className="material-symbols-outlined wp-icon-16">
                      bolt
                    </span>
                    Pick your favorite hours in Settings
                  </Link>
                )}
              </article>
            )}

            {/* ============ Thời lượng theo loại việc ============ */}
            <article
              className={"wp-card wp-anim" + (mounted ? " is-in" : "")}
              style={getDelay(1)}
            >
              <div className="wp-card__head">
                <span className="wp-card__eyebrow">Duration by work type</span>
                <span className="material-symbols-outlined wp-card__icon">
                  timer
                </span>
              </div>

              {!selectedDomain ? (
                <p className="wp-card__hint">
                  {domainId
                    ? "This work type was not found."
                    : "Pick a work type to see its durations."}
                </p>
              ) : (
                <>
                  <h2 className="wp-card__title">
                    {selectedDomain.name ?? "Work type"}
                  </h2>

                  <div className="wp-kpis">
                    <div className="wp-kpi">
                      <span className="wp-kpi__label">K factor</span>
                      <span className="wp-kpi__value wp-mono">
                        {fmtK(selectedDomain.k)}
                      </span>
                      <span className="wp-kpi__meta">
                        {selectedDomain.learning_samples ?? 0} samples learned
                      </span>
                    </div>
                    <div className="wp-kpi">
                      <span className="wp-kpi__label">Duration samples</span>
                      <span className="wp-kpi__value wp-mono">
                        {selectedDomain.duration_samples ?? 0}
                      </span>
                      <span className="wp-kpi__meta">in this period</span>
                    </div>
                    <div className="wp-kpi">
                      <span className="wp-kpi__label">Typical gap</span>
                      <span className="wp-kpi__value wp-mono">
                        {fmtDelta(selectedDomain.median_duration_delta_minutes)}
                      </span>
                      <span className="wp-kpi__meta">median difference</span>
                    </div>
                  </div>

                  <div className="wp-medians">
                    <div className="wp-medians__item">
                      <span className="wp-medians__label">Estimated</span>
                      <span className="wp-medians__value wp-mono">
                        {fmtMinutes(selectedDomain.median_estimated_minutes)}
                      </span>
                    </div>
                    <span
                      className="material-symbols-outlined wp-medians__arrow"
                      aria-hidden="true"
                    >
                      arrow_forward
                    </span>
                    <div className="wp-medians__item">
                      <span className="wp-medians__label">Actual</span>
                      <span className="wp-medians__value wp-mono">
                        {fmtMinutes(selectedDomain.median_actual_minutes)}
                      </span>
                    </div>
                  </div>

                  {/* Ví dụ xếp lịch */}
                  {selectedDomain.scheduling_example && (
                    <div className="wp-sched">
                      <div className="wp-sched__head">
                        <span className="wp-sched__label">
                          How long will METANOIA block?
                        </span>
                        <span className="wp-tag">
                          {selectedDomain.scheduling_example.source
                            ? SCHED_SOURCE_LABEL[
                                selectedDomain.scheduling_example.source
                              ]
                            : "Unknown source"}
                        </span>
                      </div>
                      <div className="wp-sched__body">
                        <span className="wp-sched__value wp-mono">
                          {fmtMinutes(
                            selectedDomain.scheduling_example.work_minutes,
                          )}
                        </span>
                        <span className="wp-sched__meta">
                          for an estimated{" "}
                          <span className="wp-mono">
                            {fmtMinutes(
                              selectedDomain.scheduling_example.estimate_minutes,
                            )}
                          </span>{" "}
                          · before splitting into slots and adding breaks
                        </span>
                      </div>
                    </div>
                  )}

                  {!hasAnyDurationData && !isNewAccount && (
                    <p className="wp-note">Not enough data for this work type.</p>
                  )}
                </>
              )}
            </article>

            {/* ============ Thói quen theo buổi ============ */}
            <article
              className={"wp-card wp-anim" + (mounted ? " is-in" : "")}
              style={getDelay(2)}
            >
              <div className="wp-card__head">
                <span className="wp-card__eyebrow">Habits by time of day</span>
                <span className="wp-tag">Observed from history</span>
              </div>
              <h2 className="wp-card__title">When do you finish best?</h2>

              <ul className="wp-periods">
                {PERIODS.map((p) => {
                  const stat = periodStats.get(p.id);
                  const sessions = stat?.sessions ?? 0;
                  const ok = stat?.ok ?? 0;
                  const enough =
                    minimumSamples === null || sessions >= minimumSamples;
                  const ratio = sessions > 0 ? Math.round((ok / sessions) * 100) : 0;
                  return (
                    <li className="wp-period" key={p.id}>
                      <div className="wp-period__head">
                        <span className="wp-period__label">{p.label}</span>
                        <span className="wp-period__range wp-mono">
                          {p.range}
                        </span>
                        <span className="wp-period__value wp-mono">
                          {enough
                            ? `${ok}/${sessions} sessions met the criteria`
                            : "Not enough data"}
                        </span>
                      </div>
                      <div className="wp-bar" aria-hidden="true">
                        <span
                          className="wp-bar__fill"
                          style={{ width: `${enough ? ratio : 0}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>

              <p className="wp-note">
                {minimumSamples !== null
                  ? `At least ${minimumSamples} sessions per period are needed for stats.`
                  : "Based on confirmed sessions that have ended."}
              </p>
            </article>

            {/* ============ Thiết lập lịch ============ */}
            <article
              className={"wp-card wp-anim" + (mounted ? " is-in" : "")}
              style={getDelay(3)}
            >
              <div className="wp-card__head">
                <span className="wp-card__eyebrow">Schedule settings</span>
                <span className="material-symbols-outlined wp-card__icon">
                  schedule
                </span>
              </div>
              <h2 className="wp-card__title">Work hours &amp; productive hours</h2>

              <dl className="wp-rows">
                <div className="wp-row">
                  <dt>Time zone</dt>
                  <dd className="wp-mono">{data.settings?.time_zone ?? "—"}</dd>
                </div>
                <div className="wp-row">
                  <dt>Work day</dt>
                  <dd className="wp-mono">
                    {fmtClock(data.settings?.workday_start)} →{" "}
                    {fmtClock(data.settings?.workday_end)}
                  </dd>
                </div>
                <div className="wp-row">
                  <dt>Breaks</dt>
                  <dd>
                    {(data.breaks ?? []).length === 0 ? (
                      <span className="wp-mono">—</span>
                    ) : (
                      <span className="wp-inline-chips">
                        {(data.breaks ?? []).map((b, i) => (
                          <span className="wp-code" key={i}>
                            {fmtClock(b.start)}–{fmtClock(b.end)}
                          </span>
                        ))}
                      </span>
                    )}
                  </dd>
                </div>
                <div className="wp-row">
                  <dt>Buffer after tasks</dt>
                  <dd className="wp-mono">
                    {data.settings?.buffer_minutes != null
                      ? `${data.settings.buffer_minutes} min`
                      : "—"}
                  </dd>
                </div>
                <div className="wp-row">
                  <dt>Works weekends</dt>
                  <dd className="wp-mono">
                    {data.settings?.works_on_weekend == null
                      ? "—"
                      : data.settings.works_on_weekend
                        ? "Yes"
                        : "No"}
                  </dd>
                </div>
              </dl>

              <div className="wp-divider" aria-hidden="true" />

              <div className="wp-block-head">
                <span className="wp-card__eyebrow">Favorite hours</span>
                <span className="wp-tag">You set this</span>
              </div>
              {(data.productive_hours?.blocks ?? []).length === 0 ? (
                <div className="wp-invite">
                  <p className="wp-note wp-note--flush">
                    {data.productive_hours?.onboarded === false
                      ? "You haven't picked favorite hours yet. Choose them in Settings so METANOIA schedules hard work at the right time."
                      : "No time blocks selected yet."}
                  </p>
                  <Link
                    to="/productive-hours"
                    className="wp-btn wp-btn--outline wp-btn--sm"
                  >
                    <span className="material-symbols-outlined wp-icon-16">
                      bolt
                    </span>
                    Open Settings
                  </Link>
                </div>
              ) : (
                <div className="wp-inline-chips">
                  {(data.productive_hours?.blocks ?? []).map((b) => (
                    <span className="wp-chip wp-chip--static" key={b}>
                      {blockLabel(b)}
                    </span>
                  ))}
                </div>
              )}

              <div className="wp-block-head">
                <span className="wp-card__eyebrow">Hourly scores</span>
                <span className="wp-tag">
                  {hours.length > 0
                    ? hourSourceLabel(hoursByHour.get(hours[0].hour)?.source)
                    : "No data yet"}
                </span>
              </div>

              <div
                className="wp-hourstrip"
                role="img"
                aria-label="Productive score across 24 hours"
              >
                {Array.from({ length: 24 }, (_, h) => {
                  const score = toNum(hoursByHour.get(h)?.score);
                  const norm =
                    score === null ? 0 : score <= 1 ? score : score / 100;
                  const relative = maxScore > 0 ? norm / maxScore : 0;
                  const isTop = topHours.includes(h);
                  return (
                    <span
                      key={h}
                      className={"wp-hourcell" + (isTop ? " is-top" : "")}
                      title={`${String(h).padStart(2, "0")}:00${
                        score !== null ? ` · ${fmtScore(score)}` : ""
                      }`}
                    >
                      <span
                        className="wp-hourcell__fill"
                        style={{ height: `${Math.round(relative * 100)}%` }}
                      />
                      {h % 3 === 0 && (
                        <span className="wp-hourcell__label wp-mono">{h}</span>
                      )}
                    </span>
                  );
                })}
              </div>

              {topHours.length > 0 && (
                <ul className="wp-top-hours">
                  {topHours.map((h) => {
                    const item = hoursByHour.get(h);
                    return (
                      <li className="wp-top-hours__item" key={h}>
                        <span className="wp-mono">
                          {String(h).padStart(2, "0")}:00
                        </span>
                        <span className="wp-mono wp-top-hours__score">
                          {fmtScore(item?.score)}
                        </span>
                        <span className="wp-top-hours__source">
                          {hourSourceLabel(item?.source ?? null)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}

              <p className="wp-note">
                The scheduler uses the shared hourly scores. Per-type habits by
                time of day are for viewing in this profile only.
              </p>
            </article>

            {/* ============ Nhịp làm việc ============ */}
            <article
              className={"wp-card wp-anim" + (mounted ? " is-in" : "")}
              style={getDelay(4)}
            >
              <div className="wp-card__head">
                <span className="wp-card__eyebrow">Working rhythm</span>
                <span className="material-symbols-outlined wp-card__icon">
                  avg_pace
                </span>
              </div>
              <h2 className="wp-card__title">When you usually start and end</h2>

              {rhythmReady ? (
                <>
                  <div className="wp-rhythm">
                    <div className="wp-rhythm__item">
                      <span className="wp-rhythm__label">Start</span>
                      <span className="wp-rhythm__value wp-mono">
                        {fmtClock(rhythm?.first_start)}
                      </span>
                    </div>
                    <span
                      className="material-symbols-outlined wp-rhythm__arrow"
                      aria-hidden="true"
                    >
                      arrow_forward
                    </span>
                    <div className="wp-rhythm__item">
                      <span className="wp-rhythm__label">End</span>
                      <span className="wp-rhythm__value wp-mono">
                        {fmtClock(rhythm?.last_end)}
                      </span>
                    </div>
                  </div>
                  <p className="wp-note">
                    Based on {rhythm?.sample_days ?? 0} completed days, across
                    all personal work.
                  </p>
                </>
              ) : (
                <>
                  <p className="wp-note">
                    Not enough data
                    {rhythm?.sample_days != null
                      ? ` (${rhythm.sample_days}/${rhythm.minimum_days ?? 5} days)`
                      : ""}
                    .
                  </p>
                  <p className="wp-note">
                    At least {rhythm?.minimum_days ?? 5} completed days are
                    needed to compute your working rhythm.
                  </p>
                </>
              )}
            </article>

            {/* ============ Cập nhật gần nhất ============ */}
            <article
              className={"wp-card wp-anim" + (mounted ? " is-in" : "")}
              style={getDelay(5)}
            >
              <div className="wp-card__head">
                <span className="wp-card__eyebrow">Latest update</span>
                <span className="material-symbols-outlined wp-card__icon">
                  history
                </span>
              </div>

              {!latest ? (
                <p className="wp-card__hint">
                  No updates in this period.
                </p>
              ) : (
                <>
                  <h2 className="wp-card__title">
                    {latest.task_title ?? latest.domain_name ?? "Work type"}
                  </h2>
                  <div className="wp-meta-line">
                    {latest.domain_name && (
                      <span className="wp-tag">{latest.domain_name}</span>
                    )}
                    <span className="wp-meta-line__time wp-mono">
                      {fmtDateTime(latest.learned_at)}
                    </span>
                  </div>

                  <div className="wp-medians wp-medians--compact">
                    <div className="wp-medians__item">
                      <span className="wp-medians__label">Estimated</span>
                      <span className="wp-medians__value wp-mono">
                        {fmtMinutes(latest.estimated_minutes)}
                      </span>
                    </div>
                    <span
                      className="material-symbols-outlined wp-medians__arrow"
                      aria-hidden="true"
                    >
                      arrow_forward
                    </span>
                    <div className="wp-medians__item">
                      <span className="wp-medians__label">Actual</span>
                      <span className="wp-medians__value wp-mono">
                        {fmtMinutes(latest.actual_minutes)}
                      </span>
                    </div>
                  </div>

                  <dl className="wp-rows">
                    <div className="wp-row">
                      <dt>K factor</dt>
                      <dd className="wp-mono">
                        {fmtK(latest.previous_k)}
                        <span className="wp-arrow">→</span>
                        {fmtK(latest.current_k)}
                      </dd>
                    </div>
                    {latest.scheduling_impact && (
                      <>
                        <div className="wp-row">
                          <dt>Estimate</dt>
                          <dd className="wp-mono">
                            {fmtMinutes(
                              latest.scheduling_impact.estimate_minutes,
                            )}
                          </dd>
                        </div>
                        <div className="wp-row">
                          <dt>Schedule time</dt>
                          <dd className="wp-mono">
                            {fmtMinutes(
                              latest.scheduling_impact.previous_work_minutes,
                            )}
                            <span className="wp-arrow">→</span>
                            {fmtMinutes(
                              latest.scheduling_impact.current_work_minutes,
                            )}
                          </dd>
                        </div>
                        {latest.scheduling_impact.applies_to_schedule ===
                          false && (
                          <div className="wp-row">
                            <dt>Applied</dt>
                            <dd>
                              <span className="wp-tag">
                                Reference only
                              </span>
                            </dd>
                          </div>
                        )}
                      </>
                    )}
                  </dl>
                  <p className="wp-note">
                    The latest update may fall outside the period you're viewing.
                  </p>
                </>
              )}
            </article>

            {/* ============ Công việc gần đây ============ */}
            <article
              className={"wp-card wp-card--wide wp-anim" + (mounted ? " is-in" : "")}
              style={getDelay(6)}
            >
              <div className="wp-card__head">
                <span className="wp-card__eyebrow">Recent work</span>
                <span className="wp-tag">Up to 3 pairs</span>
              </div>

              {recent.length === 0 ? (
                <p className="wp-card__hint">
                  {domainId
                    ? "No estimated / actual pairs for this work type yet."
                    : "Pick a work type to see recent examples."}
                </p>
              ) : (
                <ul className="wp-recent">
                  {recent.map((r, i) => (
                    <li className="wp-recent__item" key={r.task_id ?? i}>
                      <div className="wp-recent__main">
                        <span className="wp-recent__title">
                          {r.task_title ?? "Untitled task"}
                        </span>
                        <span className="wp-recent__date wp-mono">
                          {fmtDateTime(r.learned_at)}
                        </span>
                      </div>
                      <div className="wp-recent__nums wp-mono">
                        <span>{fmtMinutes(r.estimated_minutes)}</span>
                        <span className="wp-arrow">→</span>
                        <span className="wp-recent__actual">
                          {fmtMinutes(r.actual_minutes)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </div>
        )}

        {/* ============ Giải thích số liệu ============ */}
        {data && !error && (
          <div className="wp-hint">
            <span className="material-symbols-outlined wp-icon-18">info</span>
            <span>
              Successful-session counts follow the FR-18 rule: confirmed
              sessions on flexible work that have ended count toward the
              sample. A session succeeds when it ends with reason{" "}
              <strong>Completed</strong>, or <strong>Other</strong>{" "}
              and meets the configured minimum duration. Duration stats come
              from recorded K updates.
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
