import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  getTodayBriefing,
  type BriefingAtRisk,
  type BriefingReasonCode,
  type BriefingResponse,
  type BriefingScheduleItem,
  type BriefingTopTask,
} from "../../lib/api-client";
import "./briefing.css";

/* ===========================================================
 * Briefing hôm nay  (/briefing)
 *
 * Trang "1 màn hình, 1 việc": AI service gộp sẵn task + slot + lịch
 * Google + hồ sơ năng suất của user rồi trả về trong **1** call
 * `GET /briefing/today?language=vi|en`.
 *
 * Vì sao không đưa vào Dashboard?
 *   Dashboard đã có 7 khối (welcome, 4 metric, mini-calendar, stats
 *   "Hôm nay", schedule, radar, tip) → thêm nữa sẽ loãng. Brief có
 *   4 nhóm nội dung riêng (gợi ý, task ưu tiên, task thiếu thời gian,
 *   lịch hôm nay) → tách trang riêng, Dashboard chỉ link sang.
 *
 * Quy tắc:
 *   - Read-only: endpoint này **không** tốn quota AI, không gọi LLM.
 *   - `schedule[]` của AI chỉ để HIỂN THỊ. Nguồn sự thật cho các
 *     hành động tương tác (bấm slot để bắt đầu focus) vẫn là
 *     `GET /api/calendar` của BE — vì calendar BE giàu thông tin hơn
 *     (subTaskId, googleEventId, syncFailed, isManualOverride).
 *   - `top_tasks[]` KHÔNG có `project_id` (chỉ có `project_name` dạng
 *     text) → không deep-link được tới project. Chỉ hiển thị.
 *
 * ─────────────────────────────────────────────────────────────
 * THIẾT KẾ GIAO DIỆN (theo DESIGN.md — Voltagent)
 * ─────────────────────────────────────────────────────────────
 *  • Nền canvas #101010, chrome hairline #3d3a39, 1 accent xanh
 *    #00d992 — KHÔNG thêm accent thứ hai cho chrome.
 *  • Không gradient mesh, không shadow trên card: elevation =
 *    hairline + 1 dải xanh 2px làm accent.
 *  • Inter cho narrative, SF Mono cho MỌI con số / giờ / mã.
 *  • Eyebrow: Inter 600 / 14px / tracking 2.52px (chữ signature).
 *  • Tiêu đề trang: display-lg (36px / 400) — calm, không 700+.
 *  • Tiêu đề card: display-sm (20px / 600).
 *  • Bo góc: 8px cho card, 6px cho button/input, pill CHỈ cho
 *    status tag.
 *
 * Bố cục cố định 2 cột (KHÔNG dùng `:nth-child` để chia cột —
 * vì card cảnh báo chỉ render khi có data nên vị trí sẽ nhảy):
 *    cột trái  → Task nên làm + Task thiếu thời gian
 *    cột phải → Lịch hôm nay (sticky)
 *
 * Scope class prefix `.brf-*`.
 * =========================================================== */

/* ---------- helpers ---------- */

/** "2h 05" / "45m" — định dạng phút cho giao diện. */
function fmtMinutes(m: number | null | undefined): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return "—";
  if (m <= 0) return "0m";
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}m`;
  if (r === 0) return `${h}h`;
  return `${h}h ${String(r).padStart(2, "0")}`;
}

/** "09:00" — giờ theo múi giờ máy. */
function fmtHHmm(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes(),
  ).padStart(2, "0")}`;
}

/**
 * "1h 30m" — khoảng thời gian giữa 2 mốc.
 * Trả `null` nếu thiếu mốc hoặc mốc không hợp lệ.
 */
function fmtSpan(
  fromIso: string | null | undefined,
  toIso: string | null | undefined,
): string | null {
  if (!fromIso || !toIso) return null;
  const a = new Date(fromIso).getTime();
  const b = new Date(toIso).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return null;
  return fmtMinutes(Math.round((b - a) / 60_000));
}

/** "12/01/2026" — ngày kiểu Anh, không phụ thuộc locale máy. */
function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** "Tuesday" — tên ngày trong tuần. */
function fmtWeekday(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const raw = d.toLocaleDateString("en-GB", { weekday: "long" });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/**
 * Icon + tone cho 1 mã lý do của AI.
 * `ReasonCode` trong openapi: overdue | at_risk | in_progress |
 * deadline_soon | bias
 */
const REASON_META: Record<
  BriefingReasonCode,
  { icon: string; label: string; tone: string }
> = {
  overdue: { icon: "event_busy", label: "Overdue", tone: "danger" },
  at_risk: { icon: "warning", label: "Short on time", tone: "warning" },
  in_progress: { icon: "play_circle", label: "In progress", tone: "info" },
  deadline_soon: { icon: "schedule", label: "Due soon", tone: "neutral" },
  bias: { icon: "psychology", label: "Estimate drift", tone: "primary" },
};

/** Nhãn + màu cho nguồn của 1 dòng lịch. */
const KIND_META: Record<
  BriefingScheduleItem["kind"],
  { icon: string; label: string }
> = {
  slot: { icon: "bolt", label: "METANOIA" },
  fixed: { icon: "lock", label: "Fixed" },
  google: { icon: "event", label: "Google" },
  /* Slot của việc nhóm (AI PR #58) — mở việc nhóm, không mở task cá nhân. */
  group: { icon: "groups", label: "Group" },
};

/** Thứ tự hiển thị trong chú giải timeline. */
const KIND_ORDER: BriefingScheduleItem["kind"][] = [
  "slot",
  "fixed",
  "google",
  "group",
];

/* ===========================================================
 * Main page
 * =========================================================== */
export function BriefingPage() {
  const [data, setData] = useState<BriefingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /**
   * Nạp lại briefing (dùng cho nút "Làm mới" / "Thử lại").
   *
   * Lưu ý: hàm này setState **đồng bộ** ở đầu → không gọi trực tiếp trong
   * `useEffect` (react-hooks/set-state-in-effect). Effect đầu tiên dùng
   * đường riêng bên dưới.
   */
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await getTodayBriefing("en");
    if (res.ok) {
      setData(res.data);
    } else {
      setData(null);
      setError(res.error);
    }
    setLoading(false);
  }, []);

  /* Lần tải đầu tiên: setState chỉ chạy SAU await → không vi phạm
     react-hooks/set-state-in-effect, và không render 2 lần liên tiếp. */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await getTodayBriefing("en");
      if (cancelled) return;
      if (res.ok) {
        setData(res.data);
      } else {
        setError(res.error);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------- derived ---------- */

  /** Lịch hôm nay: gộp `schedule[]` (có giờ) + `all_day[]` (cả ngày). */
  const timeline = useMemo(() => {
    const items = (data?.schedule ?? []).map((s) => ({
      key: `${s.kind}-${s.start}-${s.title}`,
      kind: s.kind,
      title: s.title,
      start: s.start,
      end: s.end,
      task_id: s.task_id,
      group_id: s.group_id ?? null,
      status: s.status,
      allDay: false,
    }));
    const allDay = (data?.all_day ?? []).map((a, i) => ({
      key: `allday-${i}-${a.title}`,
      kind: "google" as const,
      title: a.title,
      start: "",
      end: "",
      task_id: null,
      group_id: null,
      status: null,
      allDay: true,
    }));
    return [...allDay, ...items].sort((a, b) => {
      // All-day luôn lên trước; còn lại sort theo giờ bắt đầu.
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return new Date(a.start).getTime() - new Date(b.start).getTime();
    });
  }, [data]);

  const topTasks = useMemo<BriefingTopTask[]>(
    () => data?.top_tasks ?? [],
    [data],
  );
  const atRisk = useMemo<BriefingAtRisk[]>(
    () => data?.at_risk ?? [],
    [data],
  );
  const hint = data?.productive_hint ?? null;

  /** Các loại nguồn thực sự xuất hiện trong timeline (để chú giải). */
  const timelineKinds = useMemo(() => {
    const set = new Set(timeline.map((t) => t.kind));
    return KIND_ORDER.filter((k) => set.has(k));
  }, [timeline]);

  /** Tổng số phút task ưu tiên còn lại — hiển thị bằng mono counter. */
  const remainingTotal = useMemo(
    () =>
      topTasks.reduce((sum, t) => sum + Math.max(0, t.remaining_minutes ?? 0), 0),
    [topTasks],
  );

  /**
   * Dải số liệu: mọi con số đều là SF Mono theo DESIGN.md.
   *
   * ⚠️ Chỉ 4 mục — số mục phải CHIA HẾT số cột ở mọi breakpoint, nếu không
   * hàng cuối sẽ lủng lẳng (5 item / 3 cột → hàng 2 chỉ 2 ô).
   * "Focus windows" không kể ở đây vì đã hiện ngay trong hero (ranges).
   */
  const stats = useMemo(
    () => [
      {
        key: "focus",
        label: "Priority tasks",
        value: topTasks.length,
        icon: "target",
      },
      {
        key: "remaining",
        label: "Time left",
        value: remainingTotal > 0 ? fmtMinutes(remainingTotal) : "—",
        icon: "hourglass_top",
        text: true,
      },
      {
        key: "risk",
        label: "Short on time",
        value: atRisk.length,
        icon: "warning",
        tone: atRisk.length > 0 ? "warn" : undefined,
      },
      {
        key: "schedule",
        label: "Schedule items",
        value: timeline.length,
        icon: "calendar_month",
      },
    ],
    [topTasks.length, remainingTotal, atRisk.length, timeline.length],
  );

  return (
    <div className="brf">
      <div className="brf-container">
        {/* ============ Header ============ */}
        <header className="brf-head">
          <div className="brf-head-text">
            <span className="brf-eyebrow">
              <span
                className="material-symbols-outlined"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                auto_awesome
              </span>
              Daily Briefing
            </span>
            <h1 className="brf-title">What you need to know today</h1>
            <p className="brf-sub">
              {data ? (
                <>
                  {fmtWeekday(data.date)} · {fmtDate(data.date)} ·{" "}
                  <span className="brf-mono">{data.time_zone}</span>
                </>
              ) : (
                "AI brings together your tasks, schedule and peak-focus windows."
              )}
            </p>
          </div>
          <div className="brf-head-actions">
            <button
              type="button"
              className="brf-btn brf-btn--ghost"
              onClick={() => void load()}
              disabled={loading}
            >
              <span
                className={
                  "material-symbols-outlined brf-btn-icon" +
                  (loading ? " brf-btn-icon--spin" : "")
                }
                aria-hidden="true"
              >
                refresh
              </span>
              <span>Refresh</span>
            </button>
            <Link to="/copilot" className="brf-btn brf-btn--primary">
              <span
                className="material-symbols-outlined brf-btn-icon"
                aria-hidden="true"
              >
                neurology
              </span>
              <span>AI Copilot</span>
            </Link>
          </div>
        </header>

        {/* ============ Error ============ */}
        {error && !loading && (
          <div className="brf-banner brf-banner--error" role="alert">
            <span className="material-symbols-outlined" aria-hidden="true">
              error
            </span>
            <span className="brf-banner-text">{error}</span>
            <button
              type="button"
              className="brf-btn brf-btn--ghost brf-btn--sm"
              onClick={() => void load()}
            >
              Try again
            </button>
          </div>
        )}

        {/* ============ Loading ============ */}
        {loading && !data && (
          <div className="brf-state" role="status">
            <span
              className="material-symbols-outlined brf-state-icon"
              aria-hidden="true"
            >
              progress_activity
            </span>
            <span>Building today's briefing…</span>
          </div>
        )}

        {data && (
          <>
            {/* ============ Hero: gợi ý của AI ============
                Flat canvas + dải xanh 2px bên trái (green-divider-band).
                KHÔNG gradient — DESIGN.md không dùng gradient mesh. */}
            <section className="brf-hero">
              <div className="brf-hero-main">
                <div className="brf-hero-icon" aria-hidden="true">
                  <span className="material-symbols-outlined">neurology</span>
                </div>
                <div className="brf-hero-body">
                  <p className="brf-hero-eyebrow">Gợi ý của AI</p>
                  {hint ? (
                    <>
                      <p className="brf-hero-text">{hint.text}</p>
                      {hint.ranges.length > 0 && (
                        <div className="brf-hero-ranges">
                          {hint.ranges.map((r, i) => (
                            <span className="brf-range" key={`${r.start}-${i}`}>
                              <span
                                className="material-symbols-outlined brf-range-icon"
                                aria-hidden="true"
                              >
                                schedule
                              </span>
                              <span className="brf-mono">
                                {r.start} – {r.end}
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="brf-hero-text brf-hero-text--muted">
                      Chưa có dữ liệu giờ tập trung — hoàn tất vài phiên focus để AI
                      học được khung giờ của bạn.
                    </p>
                  )}
                </div>
              </div>

              {/* Cờ trạng thái — pill, nằm cạnh nhau ngang */}
              <div className="brf-hero-flags">
                <span
                  className={
                    "brf-flag " +
                    (data.calendar_connected
                      ? "brf-flag--on"
                      : "brf-flag--off")
                  }
                  title={
                    data.calendar_connected
                      ? "Google Calendar đã liên kết"
                      : "Chưa liên kết Google Calendar"
                  }
                >
                  <span
                    className="material-symbols-outlined brf-flag-icon"
                    aria-hidden="true"
                  >
                    event
                  </span>
                  {data.calendar_connected
                    ? "Google Calendar đã liên kết"
                    : "Chưa liên kết Google Calendar"}
                </span>
                {data.has_pending_proposal && (
                  <Link to="/copilot" className="brf-flag brf-flag--pending">
                    <span
                      className="material-symbols-outlined brf-flag-icon"
                      aria-hidden="true"
                    >
                      pending_actions
                    </span>
                    AI đang chờ duyệt lịch
                  </Link>
                )}
              </div>
            </section>

            {/* ============ Dải số liệu ============
                Counter đơn vị, SF Mono — đúng "metric counter" của brand. */}
            <section className="brf-stats" aria-label="Tổng quan hôm nay">
              {stats.map((s) => (
                <div
                  key={s.key}
                  className={
                    "brf-stat" + (s.tone === "warn" ? " brf-stat--warn" : "")
                  }
                >
                  <span className="brf-stat-head">
                    <span
                      className="material-symbols-outlined brf-stat-icon"
                      aria-hidden="true"
                    >
                      {s.icon}
                    </span>
                    <span className="brf-stat-label">{s.label}</span>
                  </span>
                  <span
                    className={
                      "brf-stat-value" + (s.text ? " brf-stat-value--text" : "")
                    }
                  >
                    {s.value}
                  </span>
                </div>
              ))}
            </section>

            {/* ============ 2 cột cố định ============
                Cột trái: task. Cột phải: lịch (sticky).
                KHÔNG dùng :nth-child → vị trí ổn định dù data có hay không. */}
            <div className="brf-grid">
              <div className="brf-col brf-col--main">
                {/* ============ Task nên làm hôm nay ============ */}
                <section className="brf-card">
                  <div className="brf-card-head">
                    <div className="brf-card-head-left">
                      <span
                        className="material-symbols-outlined brf-card-icon brf-card-icon--primary"
                        aria-hidden="true"
                      >
                        target
                      </span>
                      <h2 className="brf-card-title">Task nên làm hôm nay</h2>
                    </div>
                    {topTasks.length > 0 && (
                      <span className="brf-card-meta brf-mono">
                        {topTasks.length} task
                      </span>
                    )}
                  </div>

                  {topTasks.length === 0 ? (
                    <div className="brf-empty">
                      <span
                        className="material-symbols-outlined brf-empty-icon"
                        aria-hidden="true"
                      >
                        task_alt
                      </span>
                      <p className="brf-empty-text">
                        Hôm nay không có task nào ưu tiên — hoặc bạn đã xong hết.
                      </p>
                    </div>
                  ) : (
                    <ul className="brf-list">
                      {topTasks.map((t, i) => (
                        <li className="brf-task" key={t.task_id}>
                          <span className="brf-task-index brf-mono" aria-hidden="true">
                            {String(i + 1).padStart(2, "0")}
                          </span>
                          <div className="brf-task-main">
                            <span className="brf-task-title">{t.title}</span>
                            <span className="brf-task-meta">
                              <span className="brf-task-project">
                                {t.project_name}
                              </span>
                              <span className="brf-dot" aria-hidden="true">
                                ·
                              </span>
                              <span>Hạn {fmtDate(t.deadline)}</span>
                            </span>
                            {t.similar_warning && (
                              <p className="brf-task-warning">
                                <span
                                  className="material-symbols-outlined brf-task-warning-icon"
                                  aria-hidden="true"
                                >
                                  history
                                </span>
                                {t.similar_warning.text}
                              </p>
                            )}
                          </div>
                          <div className="brf-task-side">
                            <span
                              className={
                                "brf-remaining brf-mono" +
                                (t.remaining_minutes > 0
                                  ? ""
                                  : " brf-remaining--overdue")
                              }
                              title="Thời gian còn lại tới deadline"
                            >
                              {t.remaining_minutes > 0
                                ? fmtMinutes(t.remaining_minutes)
                                : "quá hạn"}
                            </span>
                            {t.reasons.length > 0 && (
                              <div className="brf-task-reasons">
                                {t.reasons.map((r, j) => {
                                  const meta = REASON_META[r.code] ?? REASON_META.bias;
                                  return (
                                    <span
                                      className={`brf-reason brf-reason--${meta.tone}`}
                                      key={`${r.code}-${j}`}
                                      title={r.text}
                                    >
                                      <span
                                        className="material-symbols-outlined brf-reason-icon"
                                        aria-hidden="true"
                                      >
                                        {meta.icon}
                                      </span>
                                      {meta.label}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* ============ Thiếu thời gian ============ */}
                {atRisk.length > 0 && (
                  <section className="brf-card brf-card--warn">
                    <div className="brf-card-head">
                      <div className="brf-card-head-left">
                        <span
                          className="material-symbols-outlined brf-card-icon brf-card-icon--warn"
                          aria-hidden="true"
                        >
                          warning
                        </span>
                        <h2 className="brf-card-title">Task thiếu thời gian</h2>
                      </div>
                      <span className="brf-card-meta brf-mono">
                        {atRisk.length} task
                      </span>
                    </div>
                    <ul className="brf-list brf-list--compact">
                      {atRisk.map((t) => (
                        <li className="brf-task" key={t.task_id}>
                          <div className="brf-task-main">
                            <span className="brf-task-title">{t.title}</span>
                            <span className="brf-task-meta">
                              <span>Hạn {fmtDate(t.deadline)}</span>
                            </span>
                          </div>
                          <span className="brf-missing brf-mono">
                            Thiếu {fmtMinutes(t.missing_minutes)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>

              {/* ============ Lịch hôm nay ============ */}
              <div className="brf-col brf-col--side">
                <section className="brf-card brf-card--schedule">
                  <div className="brf-card-head">
                    <div className="brf-card-head-left">
                      <span
                        className="material-symbols-outlined brf-card-icon"
                        aria-hidden="true"
                      >
                        calendar_month
                      </span>
                      <h2 className="brf-card-title">Lịch hôm nay</h2>
                    </div>
                    {timeline.length > 0 && (
                      <span className="brf-card-meta brf-mono">
                        {timeline.length} mục
                      </span>
                    )}
                  </div>

                  {timeline.length === 0 ? (
                    <div className="brf-empty">
                      <span
                        className="material-symbols-outlined brf-empty-icon"
                        aria-hidden="true"
                      >
                        event_busy
                      </span>
                      <p className="brf-empty-text">
                        Chưa có khối thời gian nào hôm nay. Mở AI Copilot để AI
                        xếp hộ bạn theo deadline gần nhất.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Chú giải nguồn — để màu dot không bị "màu rác" */}
                      {timelineKinds.length > 1 && (
                        <div className="brf-legend">
                          {timelineKinds.map((k) => {
                            const meta = KIND_META[k] ?? KIND_META.slot;
                            return (
                              <span className="brf-legend-item" key={k}>
                                <span
                                  className={`brf-legend-dot brf-legend-dot--${k}`}
                                  aria-hidden="true"
                                />
                                {meta.label}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      <ul className="brf-timeline">
                        {timeline.map((it) => {
                          const meta = KIND_META[it.kind] ?? KIND_META.slot;
                          /*
                           * Slot của việc nhóm (AI PR #58): `task_id` là id việc
                           * nhóm → bấm vào mở trang nhóm, KHÔNG mở `/tasks/{id}`.
                           */
                          const groupHref =
                            it.kind === "group" && it.group_id
                              ? `/groups/${it.group_id}`
                              : null;
                          const span = it.allDay
                            ? null
                            : fmtSpan(it.start, it.end);
                          const row = (
                            <>
                              <span className="brf-tl-time brf-mono">
                                {it.allDay ? "Cả ngày" : fmtHHmm(it.start)}
                              </span>
                              <span className="brf-tl-bar" aria-hidden="true">
                                <span
                                  className={`brf-tl-dot brf-tl-dot--${it.kind}`}
                                />
                              </span>
                              <span className="brf-tl-body">
                                <span className="brf-tl-title">{it.title}</span>
                                <span className="brf-tl-meta">
                                  <span className="brf-kind">
                                    <span
                                      className="material-symbols-outlined brf-kind-icon"
                                      aria-hidden="true"
                                    >
                                      {meta.icon}
                                    </span>
                                    {meta.label}
                                  </span>
                                  {!it.allDay && it.end && (
                                    <>
                                      <span className="brf-dot" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="brf-mono">
                                        {fmtHHmm(it.end)}
                                      </span>
                                    </>
                                  )}
                                  {span && (
                                    <>
                                      <span className="brf-dot" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="brf-mono">{span}</span>
                                    </>
                                  )}
                                  {it.status && (
                                    <>
                                      <span className="brf-dot" aria-hidden="true">
                                        ·
                                      </span>
                                      <span
                                        className={
                                          "brf-status" +
                                          (it.status === "Done"
                                            ? " brf-status--done"
                                            : "")
                                        }
                                      >
                                        {it.status === "Done" ? "Đã xong" : "Đã duyệt"}
                                      </span>
                                    </>
                                  )}
                                </span>
                              </span>
                            </>
                          );
                          return (
                            <li className="brf-tl" key={it.key}>
                              {groupHref ? (
                                <Link
                                  to={groupHref}
                                  className="brf-tl-link"
                                  title="Open this group task"
                                >
                                  {row}
                                </Link>
                              ) : (
                                row
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )}
                </section>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
