import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import { useStaggeredMount } from "../../hooks/useStaggeredMount";
import {
  getMe,
  getMyUsage,
  listInvoices,
  listSubscriptionPlans,
  listUserSubscriptions,
  updateProfile,
  updateSettings,
  type InvoiceDto,
  type MeResponse,
  type MyUsageDto,
  type SubscriptionPlanDto,
  type UserSubscriptionDto,
} from "../../lib/api-client";
import {
  COMMON_TIME_ZONES,
  createSettingsFormState,
  isSettingsFormDirty,
  toSettingsRequest,
  validateSettingsForm,
  type SettingsFieldErrors,
  type SettingsFormState,
} from "./profile-settings-logic";
import "./profile.css";

/* ===========================================================
 * Hồ sơ người dùng  (/profile)
 * Nguồn dữ liệu: GET /api/me  (BE trả profile + cấu hình lịch + gói).
 *
 * Giao diện theo DESIGN.md (Voltagent):
 *   - canvas #101010, canvas-soft #1a1a1a, hairline #3d3a39
 *   - electric-green #00d992 làm accent duy nhất
 *   - Inter cho chữ, SF Mono (JetBrains Mono) cho số / mã / thời gian
 *   - KHÔNG dùng box-shadow để tạo chiều sâu cho card — elevation = hairline.
 *     (Chỉ hover mới dùng inset glow rất nhẹ theo Level 2 của DESIGN.md.)
 * =========================================================== */

/* ---------- Helpers định dạng ---------- */

/** Chuẩn hoá chuỗi "HH:mm" để hiển thị đồng nhất. */
function fmtClock(v: string | null | undefined): string {
  if (!v) return "—";
  const s = v.trim();
  // BE có thể trả "08:00", "08:00:00" hoặc ISO.
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (m) return `${m[1].padStart(2, "0")}:${m[2]}`;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  return s;
}

/** Định dạng ngày kiểu "27 Oct 2026". */
function fmtDate(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Số phút -> "45m" / "2h 30m". */
function fmtMinutes(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  if (v < 60) return `${v}m`;
  const h = Math.floor(v / 60);
  const m = v % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** "08:30" -> số phút kể từ nửa đêm (để vẽ thanh timeline). */
function clockToMinutes(v: string | null | undefined): number | null {
  if (!v) return null;
  const m = v.trim().match(/^(\d{1,2}):(\d{2})/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const d = new Date(v);
  if (!Number.isNaN(d.getTime())) return d.getHours() * 60 + d.getMinutes();
  return null;
}

/** Trạng thái Google Calendar -> nhãn + tone hiển thị. */
function calendarBadge(status: string | null | undefined): {
  label: string;
  tone: "on" | "off";
} {
  const s = (status ?? "").toLowerCase().replace(/[_-]+/g, " ").trim();
  if (!s) return { label: "Not connected", tone: "off" };
  if (s === "connected" || s === "active" || s === "linked") {
    return { label: "Connected", tone: "on" };
  }
  if (s === "expired" || s === "revoked" || s === "error") {
    return { label: "Needs attention", tone: "off" };
  }
  if (s === "not connected" || s === "disconnected") {
    return { label: "Not connected", tone: "off" };
  }
  return { label: s.charAt(0).toUpperCase() + s.slice(1), tone: "off" };
}

/** Các ngày trong tuần — dùng cho visualizer "days". */
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function ProfilePage() {
  const { user } = useAuth();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /* ---- Chế độ sửa tên (PUT /api/me/profile) ---- */
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  /* ---- Chỉnh sửa cài đặt giờ làm (PUT /api/me/settings) ---- */
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsForm, setSettingsForm] = useState<SettingsFormState | null>(
    null,
  );
  /** Bản gốc khi mở form — dùng để biết user đã sửa gì chưa. */
  const [settingsInitial, setSettingsInitial] =
    useState<SettingsFormState | null>(null);
  const [settingsErrors, setSettingsErrors] = useState<SettingsFieldErrors>({});
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  /** Báo thành công (auto ẩn). */
  const [settingsSaved, setSettingsSaved] = useState(false);

  /** Nạp lại hồ sơ — dùng cho nút "Retry" khi lần đầu load lỗi. */
  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await getMe();
    if (res.ok) {
      setMe(res.data);
    } else {
      setError(res.error ?? "Failed to load profile");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      const res = await getMe();
      if (cancelled) return;
      if (res.ok) {
        setMe(res.data);
      } else {
        setError(res.error ?? "Failed to load profile");
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* Tên hiển thị: ưu tiên dữ liệu từ API, fallback về user trong context. */
  const displayName = me?.fullName || user?.name || "Not set";
  const displayEmail = me?.email || user?.email || "—";
  const initial = (displayName || "?").trim().charAt(0).toUpperCase();

  /* Gói thuê bao: BE deploy mới trả `currentSubscription`, cũ trả `currentPlanName`. */
  const planName = useMemo(() => {
    const raw =
      me?.currentSubscription?.planName || me?.currentPlanName || null;
    if (!raw) return null;
    // Ưu tiên tên BE trả về ("Free", "Standard", "test").
    // Chỉ map mã kỹ thuật cũ ("starter", "pro", "team") sang tên hiển thị.
    const key = raw.trim().toLowerCase();
    const known: Record<string, string> = {
      starter: "Free",
      free: "Free",
      "gói miễn phí": "Free",
      "miễn phí": "Free",
      pro: "Standard",
      professional: "Standard",
      "gói pro": "Standard",
      team: "Team",
      "gói nhóm": "Team",
    };
    return known[key] ?? raw.trim();
  }, [me]);

  const planEndAt = me?.currentSubscription?.endAt ?? null;

  /** Gói Free -> CTA "Upgrade"; gói trả phí -> CTA "Manage plan". */
  const isFreePlan = useMemo(() => {
    const raw = me?.currentSubscription?.planName || me?.currentPlanName || "";
    const key = raw.trim().toLowerCase();
    return (
      key === "" ||
      key === "starter" ||
      key === "free" ||
      key === "miễn phí" ||
      key === "gói miễn phí"
    );
  }, [me]);

  /** Gói đang chờ (Scheduled) + hoá đơn + lịch sử giao dịch. */
  const [scheduled, setScheduled] = useState<UserSubscriptionDto[]>([]);
  /** Subscription đang ACTIVE — nguồn fallback cho `aiCallsUsed`. */
  const [activeSub, setActiveSub] = useState<UserSubscriptionDto | null>(null);
  const [invoices, setInvoices] = useState<InvoiceDto[]>([]);
  /** Tên gói theo planId — để hiện tên thay vì GUID thô. */
  const [planNames, setPlanNames] = useState<Record<string, string>>({});
  /** Hạn mức gói (số project/nhóm đã dùng) — nguồn: GET /api/me/usage. */
  const [usage, setUsage] = useState<MyUsageDto | null>(null);
  /** Danh sách gói đầy đủ — fallback cho hạn mức AI calls / storage. */
  const [plans, setPlans] = useState<SubscriptionPlanDto[]>([]);

  /**
   * Tên gói hiển thị, ưu tiên theo thứ tự:
   *   1. `usage.planName` — từ `GET /api/me/usage` (nguồn chuẩn theo spec)
   *   2. `planNames[planId]` — từ GET /api/subscription-plans (tên chuẩn của BE)
   *   3. `currentSubscription.planName` — BE gửi kèm trong /api/me
   *   4. `currentPlanName` — BE deploy cũ
   * Dùng để thay cho GUID thô ở mọi chỗ hiện `planId`.
   */
  const currentPlanTitle = useMemo(() => {
    const usageName = usage?.planName?.trim();
    if (usageName) return usageName;
    const sub = me?.currentSubscription;
    if (!sub) return planName ?? "Free plan";
    return planNames[sub.planId] || sub.planName || planName || "Free plan";
  }, [me, planName, planNames, usage]);

  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    void (async () => {
      const [subRes, invRes, plansRes, usageRes] = await Promise.all([
        listUserSubscriptions(),
        listInvoices(),
        listSubscriptionPlans(),
        getMyUsage(),
      ]);
      if (cancelled) return;
      if (subRes.ok) {
        setScheduled(
          subRes.data.filter(
            (s) => (s.status ?? "").toLowerCase() === "scheduled",
          ),
        );
        setActiveSub(
          subRes.data.find(
            (s) => (s.status ?? "").toLowerCase() === "active",
          ) ?? null,
        );
      }
      if (invRes.ok) setInvoices(invRes.data);
      if (plansRes.ok) {
        setPlans(plansRes.data);
        const map: Record<string, string> = {};
        for (const p of plansRes.data) {
          if (p.id && p.name) map[p.id] = p.name;
        }
        setPlanNames(map);
      }
      if (usageRes.ok) setUsage(usageRes.data);
    })();
    return () => {
      cancelled = true;
    };
  }, [me]);

  /**
   * Hạn mức số project/nhóm theo gói.
   *
   * - `projectLimit = null` → không giới hạn → không hiện thanh tiến trình.
   * - Người dùng có `usage.totalProjectsUsed` / `usage.projectLimit`.
   */
  const projectQuota = useMemo(() => {
    if (!usage) return null;
    const limit = usage.projectLimit;
    if (limit == null || limit <= 0) return null;
    const used = usage.totalProjectsUsed;
    return {
      used,
      limit,
      remaining: Math.max(0, limit - used),
      percent: Math.min(100, Math.round((used / limit) * 100)),
      personal: usage.personalProjectsUsed,
      groups: usage.ownedGroupsUsed,
    };
  }, [usage]);

  /**
   * Hạn mức lượt gọi AI.
   *
   * Ưu tiên `usage.aiCallLimit` (BE trả trực tiếp). Nếu BE không trả →
   * fallback về hạn mức của gói hiện tại trong `GET /api/subscription-plans`.
   *
   * - limit = null → không giới hạn → không hiện thanh tiến trình.
   */
  const aiCallQuota = useMemo(() => {
    if (!usage) return null;
    const currentPlanId = me?.currentSubscription?.planId ?? null;

    // Ưu tiên giá trị BE trả trong /api/me/usage.
    let limit = usage.aiCallLimit ?? null;
    // Fallback: lấy từ danh sách gói theo planId của subscription hiện tại.
    if (limit == null && currentPlanId) {
      const plan = plans.find((p) => p.id === currentPlanId);
      if (plan) limit = plan.aiCallLimit;
    }

    const used = usage.aiCallsUsed ?? activeSub?.aiCallsUsed ?? 0;
    if (limit == null || limit <= 0) {
      // Không giới hạn → vẫn hiện số đã dùng, không hiện thanh tiến trình.
      return { used, limit: null, percent: 0 };
    }
    return {
      used,
      limit,
      percent: Math.min(100, Math.round((used / limit) * 100)),
    };
  }, [usage, plans, activeSub, me]);

  /**
   * Hạn mức dung lượng lưu trữ.
   *
   * BE trả `storageLimitMb` (null = không giới hạn) + `storageUsedBytes`.
   * → Đổi bytes ra MB để hiển thị cùng đơn vị với hạn mức.
   *
   * Nếu BE không trả `storageLimitMb` → fallback về gói hiện tại trong
   * `GET /api/subscription-plans`.
   */
  const storageQuota = useMemo(() => {
    if (!usage) return null;
    const usedBytes = usage.storageUsedBytes ?? 0;
    const usedMb = Math.round((usedBytes / (1024 * 1024)) * 10) / 10;

    let limit = usage.storageLimitMb ?? null;
    if (limit == null) {
      const currentPlanId = me?.currentSubscription?.planId ?? null;
      if (currentPlanId) {
        const plan = plans.find((p) => p.id === currentPlanId);
        if (plan) limit = plan.storageLimitMb ?? null;
      }
    }

    if (limit == null || limit <= 0) {
      return { usedMb, limit: null, percent: 0 };
    }
    return {
      usedMb,
      limit,
      percent: Math.min(100, Math.round((usedMb / limit) * 100)),
    };
  }, [usage, plans, me]);

  const gcal = useMemo(() => calendarBadge(me?.googleCalendarStatus), [me]);

  /* Work hours: nếu user làm cuối tuần thì hiện thêm block cuối tuần. */
  const workDays = useMemo(() => {
    if (!me) return null;
    const base = "Mon – Fri";
    return me.worksOnWeekend ? `${base} + Sat – Sun` : base;
  }, [me]);

  /* Timeline ngày làm việc — vẽ thanh 06:00 → 22:00. */
  const timeline = useMemo(() => {
    const T0 = 6 * 60;
    const T1 = 22 * 60;
    const span = T1 - T0;
    const start = clockToMinutes(me?.workDayStart);
    const end = clockToMinutes(me?.workDayEnd);
    if (start == null || end == null || end <= start) return null;
    return {
      left: ((start - T0) / span) * 100,
      width: ((end - start) / span) * 100,
      totalHours: (end - start) / 60,
    };
  }, [me]);

  /* Ngày trong tuần được bật — dùng để tô xanh các chip ngày. */
  const activeDays = useMemo(() => {
    const set = new Set<number>([0, 1, 2, 3, 4]);
    if (me?.worksOnWeekend) {
      set.add(5);
      set.add(6);
    }
    return set;
  }, [me]);

  const { mounted, bumpKey } = useStaggeredMount(70, 60, me?.id);

  /** Delay dồn cho từng card (animation chạy dần theo thứ tự). */
  const cardDelay = (i: number) => ({ animationDelay: `${i * 70}ms` });

  /* ---------- Sửa tên ---------- */

  /** Mở form sửa — điền sẵn tên hiện tại và focus input. */
  const startEdit = useCallback(() => {
    setNameDraft(displayName);
    setSaveError(null);
    setEditing(true);
    // Đợi input mount xong rồi focus + chọn hết chữ.
    window.setTimeout(() => {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }, 30);
  }, [displayName]);

  /** Đóng form, xoá nháp + lỗi. */
  const cancelEdit = useCallback(() => {
    setEditing(false);
    setNameDraft("");
    setSaveError(null);
  }, []);

  /** Lưu tên qua PUT /api/me/profile. */
  const saveName = useCallback(async () => {
    const next = nameDraft.trim();
    if (!next) {
      setSaveError("Display name cannot be empty.");
      return;
    }
    if (next === (me?.fullName ?? "").trim()) {
      cancelEdit();
      return;
    }

    setSaving(true);
    setSaveError(null);
    const res = await updateProfile({ fullName: next });
    setSaving(false);

    if (!res.ok) {
      setSaveError(res.error ?? "Could not save the name. Please try again.");
      return;
    }
    setMe(res.data);
    setEditing(false);
    setNameDraft("");
  }, [nameDraft, me, cancelEdit]);

  /* ---------- Chỉnh sửa cài đặt giờ làm (PUT /api/me/settings) ---------- */

  /** Mở form — điền sẵn giá trị hiện tại từ GET /api/me. */
  const openSettings = useCallback(() => {
    if (!me) return;
    const initial = createSettingsFormState(me);
    setSettingsInitial(initial);
    setSettingsForm(initial);
    setSettingsErrors({});
    setSettingsError(null);
    setSettingsSaved(false);
    setSettingsOpen(true);
  }, [me]);

  /** Đóng form + reset. */
  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    setSettingsForm(null);
    setSettingsInitial(null);
    setSettingsErrors({});
    setSettingsError(null);
    setSettingsSaved(false);
  }, []);

  /** Cập nhật 1 field của form + xoá lỗi của field đó. */
  const setSettingsField = useCallback(
    <K extends keyof SettingsFormState>(
      key: K,
      value: SettingsFormState[K],
    ) => {
      setSettingsForm((prev) => (prev ? { ...prev, [key]: value } : prev));
      setSettingsErrors((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    },
    [],
  );

  /** Lưu cài đặt qua PUT /api/me/settings. */
  const saveSettings = useCallback(async () => {
    if (!settingsForm) return;

    const errs = validateSettingsForm(settingsForm);
    setSettingsErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSettingsSaving(true);
    setSettingsError(null);
    const res = await updateSettings(toSettingsRequest(settingsForm));
    setSettingsSaving(false);

    if (!res.ok) {
      setSettingsError(
        res.error ?? "Could not save your settings. Please try again.",
      );
      return;
    }

    /* BE trả về MeDto mới — cập nhật luôn để UI phản ánh dữ liệu đã lưu. */
    setMe(res.data);
    setSettingsSaved(true);
    window.setTimeout(() => {
      setSettingsSaved(false);
      closeSettings();
    }, 1200);
  }, [settingsForm, closeSettings]);

  return (
    <section className="prof">
      <div className="prof-ambient" aria-hidden="true" />
      <div className="prof-grid-bg" aria-hidden="true" />

      <div className="prof-container">
        {/* ============ Header — "Account" phóng to, căn trái ============ */}
        <header className="prof-header">
          <span className="prof-eyebrow">
            <span className="prof-eyebrow-dot" aria-hidden="true" />
            Account
          </span>
        </header>

        {loading && (
          <div className="prof-state" role="status">
            <span className="material-symbols-outlined prof-state__icon prof-spin">
              progress_activity
            </span>
            <span>Loading your profile…</span>
          </div>
        )}

        {!loading && error && (
          <div className="prof-state prof-state--error" role="alert">
            <span className="material-symbols-outlined prof-state__icon">
              error
            </span>
            <span>{error}</span>
            <button
              type="button"
              className="prof-btn prof-btn--soft"
              onClick={() => void reload()}
            >
              <span className="material-symbols-outlined prof-icon-18">
                refresh
              </span>
              Retry
            </button>
          </div>
        )}

        {!loading && !error && (
          <div className="prof-grid" key={bumpKey}>
            {/* ============ Identity — hero panel ============ */}
            <article
              className={`prof-card prof-card--identity prof-anim${
                mounted ? " is-in" : ""
              }`}
              style={cardDelay(0)}
            >
              <div className="prof-identity">
                <div className="prof-avatar" aria-hidden="true">
                  <span className="prof-avatar__ring" />
                  <span className="prof-avatar__letter">{initial}</span>
                </div>
                <div className="prof-identity__body">
                  <div className="prof-identity__tags">
                    {me?.role && (
                      <span className="prof-tag prof-tag--primary">
                        {me.role}
                      </span>
                    )}
                    <span
                      className={
                        "prof-tag" +
                        (me?.onboardingCompleted ? " prof-tag--primary" : "")
                      }
                    >
                      {me?.onboardingCompleted ? "Onboarded" : "Onboarding"}
                    </span>
                  </div>

                  {/* Tên hiển thị — đổi inline qua PUT /api/me/profile */}
                  {editing ? (
                    <div className="prof-name-edit">
                      <input
                        ref={nameInputRef}
                        className="prof-name-input"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void saveName();
                          }
                          if (e.key === "Escape") {
                            e.preventDefault();
                            cancelEdit();
                          }
                        }}
                        maxLength={100}
                        disabled={saving}
                        placeholder="Your display name"
                        aria-label="Display name"
                        aria-invalid={saveError ? true : undefined}
                      />
                      <div className="prof-name-actions">
                        <button
                          type="button"
                          className="prof-btn prof-btn--primary prof-btn--sm"
                          onClick={() => void saveName()}
                          disabled={saving}
                        >
                          {saving ? (
                            <>
                              <span className="material-symbols-outlined prof-icon-16 prof-spin">
                                progress_activity
                              </span>
                              Saving
                            </>
                          ) : (
                            <>
                              <span className="material-symbols-outlined prof-icon-16">
                                check
                              </span>
                              Save
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          className="prof-btn prof-btn--soft prof-btn--sm"
                          onClick={cancelEdit}
                          disabled={saving}
                        >
                          Cancel
                        </button>
                        <span className="prof-name-count">
                          {nameDraft.trim().length}/100
                        </span>
                      </div>
                      {saveError && (
                        <span className="prof-name-error" role="alert">
                          <span className="material-symbols-outlined prof-icon-14">
                            error
                          </span>
                          {saveError}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="prof-name-row">
                      <h2 className="prof-identity__name">{displayName}</h2>
                      <button
                        type="button"
                        className="prof-edit-btn"
                        onClick={startEdit}
                        title="Edit display name"
                        aria-label="Edit display name"
                      >
                        <span className="material-symbols-outlined prof-icon-16">
                          edit
                        </span>
                      </button>
                    </div>
                  )}

                  <span className="prof-identity__email">{displayEmail}</span>
                </div>
              </div>

              <dl className="prof-fields">
                <div className="prof-field">
                  <dt>User ID</dt>
                  <dd className="prof-mono">{me?.id ?? "—"}</dd>
                </div>
                <div className="prof-field">
                  <dt>Time zone</dt>
                  <dd className="prof-mono">{me?.timeZone ?? "—"}</dd>
                </div>
                <div className="prof-field">
                  <dt>Account</dt>
                  <dd className="prof-mono">{me?.id?.slice(0, 8) ?? "—"}</dd>
                </div>
              </dl>
            </article>

            {/* ============ Left column: Schedule defaults + Integrations ============ */}
            <div className="prof-col">
              {/* ============ Work rhythm ============ */}
              <article
                className={`prof-card prof-card--work prof-anim${mounted ? " is-in" : ""}`}
                style={cardDelay(1)}
              >
                <div className="prof-card__head">
                  <span className="prof-card__eyebrow">Schedule defaults</span>
                  <div className="prof-card__head-tools">
                    {settingsSaved ? (
                      <span className="prof-saved-chip" role="status">
                        <span className="material-symbols-outlined prof-icon-16">
                          check_circle
                        </span>
                        Saved
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="prof-edit-btn"
                        onClick={openSettings}
                        title="Edit schedule defaults"
                        aria-label="Edit schedule defaults"
                        aria-expanded={settingsOpen}
                      >
                        <span className="material-symbols-outlined prof-icon-16">
                          edit
                        </span>
                      </button>
                    )}
                    <span className="material-symbols-outlined prof-card__icon">
                      schedule
                    </span>
                  </div>
                </div>
                <h3 className="prof-card__title">Working rhythm</h3>

                {/* ---- Form chỉnh sửa cài đặt giờ làm ---- */}
                {settingsOpen && settingsForm ? (
                  <div className="prof-settings">
                    <div className="prof-settings__grid">
                      {/* Giờ bắt đầu */}
                      <div className="prof-settings__field">
                        <label
                          className="prof-settings__label"
                          htmlFor="ps-start"
                        >
                          Start time
                        </label>
                        <input
                          id="ps-start"
                          type="time"
                          className={
                            "prof-settings__input prof-mono" +
                            (settingsErrors.workDayStart
                              ? " prof-settings__input--error"
                              : "")
                          }
                          value={settingsForm.workDayStart}
                          onChange={(e) =>
                            setSettingsField("workDayStart", e.target.value)
                          }
                          disabled={settingsSaving}
                        />
                        {settingsErrors.workDayStart && (
                          <span className="prof-settings__error" role="alert">
                            {settingsErrors.workDayStart}
                          </span>
                        )}
                      </div>

                      {/* Giờ kết thúc */}
                      <div className="prof-settings__field">
                        <label
                          className="prof-settings__label"
                          htmlFor="ps-end"
                        >
                          End time
                        </label>
                        <input
                          id="ps-end"
                          type="time"
                          className={
                            "prof-settings__input prof-mono" +
                            (settingsErrors.workDayEnd
                              ? " prof-settings__input--error"
                              : "")
                          }
                          value={settingsForm.workDayEnd}
                          onChange={(e) =>
                            setSettingsField("workDayEnd", e.target.value)
                          }
                          disabled={settingsSaving}
                        />
                        {settingsErrors.workDayEnd && (
                          <span className="prof-settings__error" role="alert">
                            {settingsErrors.workDayEnd}
                          </span>
                        )}
                      </div>

                      {/* Múi giờ */}
                      <div className="prof-settings__field prof-settings__field--wide">
                        <label className="prof-settings__label" htmlFor="ps-tz">
                          Time zone
                        </label>
                        <select
                          id="ps-tz"
                          className={
                            "prof-settings__input prof-settings__input--select prof-mono" +
                            (settingsErrors.timeZone
                              ? " prof-settings__input--error"
                              : "")
                          }
                          value={settingsForm.timeZone}
                          onChange={(e) =>
                            setSettingsField("timeZone", e.target.value)
                          }
                          disabled={settingsSaving}
                        >
                          {/* Luôn giữ giá trị hiện tại trong danh sách (có thể
                            không nằm trong COMMON_TIME_ZONES). */}
                          {!COMMON_TIME_ZONES.some(
                            (tz) => tz.id === settingsForm.timeZone,
                          ) && (
                            <option value={settingsForm.timeZone}>
                              {settingsForm.timeZone}
                            </option>
                          )}
                          {COMMON_TIME_ZONES.map((tz) => (
                            <option key={tz.id} value={tz.id}>
                              {tz.label} · {tz.id}
                            </option>
                          ))}
                        </select>
                        {settingsErrors.timeZone && (
                          <span className="prof-settings__error" role="alert">
                            {settingsErrors.timeZone}
                          </span>
                        )}
                      </div>

                      {/* Buffer */}
                      <div className="prof-settings__field">
                        <label
                          className="prof-settings__label"
                          htmlFor="ps-buffer"
                        >
                          Default buffer
                        </label>
                        <div className="prof-settings__suffix">
                          <input
                            id="ps-buffer"
                            type="number"
                            min={0}
                            max={120}
                            step={5}
                            className={
                              "prof-settings__input prof-mono" +
                              (settingsErrors.defaultBufferMinutes
                                ? " prof-settings__input--error"
                                : "")
                            }
                            value={settingsForm.defaultBufferMinutes}
                            onChange={(e) =>
                              setSettingsField(
                                "defaultBufferMinutes",
                                Number(e.target.value),
                              )
                            }
                            disabled={settingsSaving}
                          />
                          <span className="prof-settings__unit">min</span>
                        </div>
                        {settingsErrors.defaultBufferMinutes && (
                          <span className="prof-settings__error" role="alert">
                            {settingsErrors.defaultBufferMinutes}
                          </span>
                        )}
                      </div>

                      {/* Reminder */}
                      <div className="prof-settings__field">
                        <label
                          className="prof-settings__label"
                          htmlFor="ps-reminder"
                        >
                          Reminder lead
                        </label>
                        <div className="prof-settings__suffix">
                          <input
                            id="ps-reminder"
                            type="number"
                            min={0}
                            max={120}
                            step={5}
                            className={
                              "prof-settings__input prof-mono" +
                              (settingsErrors.reminderLeadMinutes
                                ? " prof-settings__input--error"
                                : "")
                            }
                            value={settingsForm.reminderLeadMinutes}
                            onChange={(e) =>
                              setSettingsField(
                                "reminderLeadMinutes",
                                Number(e.target.value),
                              )
                            }
                            disabled={settingsSaving}
                          />
                          <span className="prof-settings__unit">min</span>
                        </div>
                        {settingsErrors.reminderLeadMinutes && (
                          <span className="prof-settings__error" role="alert">
                            {settingsErrors.reminderLeadMinutes}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Cuối tuần */}
                    <label className="prof-settings__check">
                      <input
                        type="checkbox"
                        checked={settingsForm.worksOnWeekend}
                        onChange={(e) =>
                          setSettingsField("worksOnWeekend", e.target.checked)
                        }
                        disabled={settingsSaving}
                      />
                      <span
                        className="prof-settings__check-box"
                        aria-hidden="true"
                      >
                        <span className="material-symbols-outlined prof-icon-14">
                          check
                        </span>
                      </span>
                      <span className="prof-settings__check-text">
                        I also work on weekends
                      </span>
                    </label>

                    {settingsError && (
                      <div className="prof-settings__alert" role="alert">
                        <span className="material-symbols-outlined prof-icon-16">
                          error
                        </span>
                        <span>{settingsError}</span>
                      </div>
                    )}

                    {/* Actions */}
                    <div className="prof-settings__actions">
                      <button
                        type="button"
                        className="prof-btn prof-btn--primary prof-btn--sm"
                        onClick={() => void saveSettings()}
                        disabled={settingsSaving}
                      >
                        {settingsSaving ? (
                          <>
                            <span className="material-symbols-outlined prof-icon-16 prof-spin">
                              progress_activity
                            </span>
                            Saving
                          </>
                        ) : (
                          <>
                            <span className="material-symbols-outlined prof-icon-16">
                              check
                            </span>
                            Save changes
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        className="prof-btn prof-btn--soft prof-btn--sm"
                        onClick={closeSettings}
                        disabled={settingsSaving}
                      >
                        Cancel
                      </button>
                      {settingsInitial &&
                        !isSettingsFormDirty(settingsForm, settingsInitial) && (
                          <span className="prof-settings__hint">
                            No changes yet
                          </span>
                        )}
                    </div>

                    <p className="prof-settings__note">
                      Changing your work hours recalculates the 24
                      productive-hour points used when planning your schedule.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Timeline ngày làm việc */}
                    {timeline && (
                      <div className="prof-timeline">
                        <div className="prof-timeline__track">
                          <div
                            className="prof-timeline__fill"
                            style={{
                              left: `${timeline.left}%`,
                              width: `${timeline.width}%`,
                            }}
                          />
                        </div>
                        <div className="prof-timeline__axis">
                          <span>06:00</span>
                          <span>12:00</span>
                          <span>18:00</span>
                          <span>22:00</span>
                        </div>
                      </div>
                    )}

                    {/* Chips ngày trong tuần */}
                    <div
                      className="prof-days"
                      role="list"
                      aria-label="Working days"
                    >
                      {WEEKDAYS.map((d, i) => (
                        <span
                          key={d}
                          role="listitem"
                          className={
                            "prof-day" +
                            (activeDays.has(i) ? " prof-day--on" : "")
                          }
                          style={{ animationDelay: `${i * 45}ms` }}
                        >
                          {d.slice(0, 1)}
                        </span>
                      ))}
                    </div>

                    <dl className="prof-hours">
                      <div className="prof-hours__slot">
                        <dt className="prof-hours__label">Work day</dt>
                        <dd className="prof-hours__value prof-mono">
                          {fmtClock(me?.workDayStart)} →{" "}
                          {fmtClock(me?.workDayEnd)}
                        </dd>
                      </div>
                      <div className="prof-hours__slot">
                        <dt className="prof-hours__label">Days</dt>
                        <dd className="prof-hours__value">{workDays ?? "—"}</dd>
                      </div>
                      <div className="prof-hours__slot">
                        <dt className="prof-hours__label">Default buffer</dt>
                        <dd className="prof-hours__value prof-mono">
                          {fmtMinutes(me?.defaultBufferMinutes)}
                        </dd>
                      </div>
                      <div className="prof-hours__slot">
                        <dt className="prof-hours__label">Reminder lead</dt>
                        <dd className="prof-hours__value prof-mono">
                          {fmtMinutes(me?.reminderLeadMinutes)}
                        </dd>
                      </div>
                    </dl>
                  </>
                )}
              </article>
              {/* ============ Integrations ============ */}
              <article
                className={`prof-card prof-card--gcal prof-anim${mounted ? " is-in" : ""}`}
                style={cardDelay(3)}
              >
                <div className="prof-card__head">
                  <span className="prof-card__eyebrow">Integrations</span>
                  <span className="material-symbols-outlined prof-card__icon">
                    hub
                  </span>
                </div>
                <h3 className="prof-card__title">Google Calendar</h3>

                <div className="prof-integration">
                  <span
                    className="prof-integration__dot"
                    data-tone={gcal.tone}
                    aria-hidden="true"
                  />
                  <span className="prof-integration__label">{gcal.label}</span>
                  <Link to="/schedule" className="prof-link">
                    Manage
                    <span className="material-symbols-outlined prof-icon-14">
                      arrow_forward
                    </span>
                  </Link>
                </div>

                <p className="prof-card__hint">
                  Two-way sync mirrors your scheduled blocks into your Google
                  account and pulls external events back.
                </p>
              </article>
            </div>

            {/* ============ Right column: Your subscription ============ */}
            <div className="prof-col">
              {/* ============ Subscription ============ */}
              <article
                className={`prof-card prof-card--billing prof-anim${mounted ? " is-in" : ""}`}
                style={cardDelay(2)}
              >
                <div className="prof-card__head">
                  <span className="prof-card__eyebrow">Your subscription</span>
                  <span className="material-symbols-outlined prof-card__icon">
                    workspace_premium
                  </span>
                </div>

                <div className="prof-plan">
                  <div className="prof-plan__badge">
                    <span className="material-symbols-outlined prof-icon-20">
                      {isFreePlan ? "bolt" : "workspace_premium"}
                    </span>
                  </div>
                  <div className="prof-plan__body">
                    <h3 className="prof-card__title">{currentPlanTitle}</h3>
                    <p className="prof-card__hint">
                      {isFreePlan
                        ? "Upgrade to unlock deeper planning and unlimited AI blocks."
                        : `Your workspace runs on the ${currentPlanTitle} plan.`}
                    </p>
                  </div>
                </div>

                {me?.currentSubscription && (
                  <dl className="prof-fields prof-fields--2">
                    <div className="prof-field">
                      <dt>Plan</dt>
                      <dd className="prof-plan-chip">
                        <span className="material-symbols-outlined prof-icon-16">
                          {isFreePlan ? "bolt" : "workspace_premium"}
                        </span>
                        <span>{currentPlanTitle}</span>
                      </dd>
                    </div>
                    <div className="prof-field">
                      <dt>Renews on</dt>
                      <dd className="prof-mono">{fmtDate(planEndAt)}</dd>
                    </div>
                  </dl>
                )}

                {/* ============ Hạn mức project / nhóm (GET /api/me/usage) ============ */}
                {projectQuota && (
                  <div className="prof-usage">
                    <div className="prof-usage__head">
                      <span className="prof-scheduled__label">
                        Projects & groups
                      </span>
                      <span className="prof-mono prof-usage__count">
                        {projectQuota.used} / {projectQuota.limit}
                      </span>
                    </div>
                    <div
                      className="prof-usage__bar prof-usage__bar--split"
                      role="progressbar"
                      aria-valuenow={projectQuota.used}
                      aria-valuemin={0}
                      aria-valuemax={projectQuota.limit}
                    >
                      <span
                        className="prof-usage__fill prof-usage__fill--personal"
                        style={{
                          width: `${Math.min(100, Math.round((projectQuota.personal / projectQuota.limit) * 100))}%`,
                        }}
                      />
                      <span
                        className="prof-usage__fill prof-usage__fill--groups"
                        style={{
                          width: `${Math.min(100, Math.round((projectQuota.groups / projectQuota.limit) * 100))}%`,
                        }}
                      />
                    </div>
                    <dl className="prof-usage__breakdown">
                      <div className="prof-usage__row">
                        <dt>
                          <span className="material-symbols-outlined prof-icon-16">
                            folder
                          </span>
                          Personal projects
                        </dt>
                        <dd className="prof-mono">{projectQuota.personal}</dd>
                      </div>
                      <div className="prof-usage__row">
                        <dt>
                          <span className="material-symbols-outlined prof-icon-16">
                            groups
                          </span>
                          Owned groups
                        </dt>
                        <dd className="prof-mono">{projectQuota.groups}</dd>
                      </div>
                      <div className="prof-usage__row">
                        <dt>
                          <span className="material-symbols-outlined prof-icon-16">
                            event_available
                          </span>
                          Remaining
                        </dt>
                        <dd className="prof-mono">{projectQuota.remaining}</dd>
                      </div>
                    </dl>
                    {projectQuota.remaining === 0 && (
                      <p className="prof-usage__warn">
                        <span className="material-symbols-outlined prof-icon-16">
                          warning
                        </span>
                        You have used all your projects. Archive one to free a
                        slot, or upgrade your plan.
                      </p>
                    )}
                  </div>
                )}

                {/* ============ AI Calls ============ */}
                {aiCallQuota && (
                  <div className="prof-usage">
                    <div className="prof-usage__head">
                      <span className="prof-scheduled__label">AI calls</span>
                      <span className="prof-mono prof-usage__count">
                        {aiCallQuota.limit == null
                          ? `${aiCallQuota.used} / ∞`
                          : `${aiCallQuota.used} / ${aiCallQuota.limit}`}
                      </span>
                    </div>
                    {aiCallQuota.limit != null && (
                      <div
                        className="prof-usage__bar"
                        role="progressbar"
                        aria-valuenow={aiCallQuota.used}
                        aria-valuemin={0}
                        aria-valuemax={aiCallQuota.limit}
                      >
                        <span
                          className="prof-usage__fill"
                          style={{ width: `${aiCallQuota.percent}%` }}
                        />
                      </div>
                    )}
                    <dl className="prof-usage__breakdown">
                      <div className="prof-usage__row">
                        <dt>
                          <span className="material-symbols-outlined prof-icon-16">
                            auto_awesome
                          </span>
                          Used this period
                        </dt>
                        <dd className="prof-mono">
                          {aiCallQuota.limit == null
                            ? `${aiCallQuota.used} calls · unlimited`
                            : `${Math.max(0, aiCallQuota.limit - aiCallQuota.used)} remaining`}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}

                {/* ============ Storage ============ */}
                {storageQuota && (
                  <div className="prof-usage">
                    <div className="prof-usage__head">
                      <span className="prof-scheduled__label">Storage</span>
                      <span className="prof-mono prof-usage__count">
                        {storageQuota.limit == null
                          ? `${storageQuota.usedMb} MB / ∞`
                          : `${storageQuota.usedMb} / ${storageQuota.limit} MB`}
                      </span>
                    </div>
                    {storageQuota.limit != null && (
                      <div
                        className="prof-usage__bar"
                        role="progressbar"
                        aria-valuenow={storageQuota.usedMb}
                        aria-valuemin={0}
                        aria-valuemax={storageQuota.limit}
                      >
                        <span
                          className="prof-usage__fill"
                          style={{ width: `${storageQuota.percent}%` }}
                        />
                      </div>
                    )}
                    <dl className="prof-usage__breakdown">
                      <div className="prof-usage__row">
                        <dt>
                          <span className="material-symbols-outlined prof-icon-16">
                            storage
                          </span>
                          Used
                        </dt>
                        <dd className="prof-mono">
                          {storageQuota.limit == null
                            ? `${storageQuota.usedMb} MB · unlimited`
                            : `${Math.max(0, storageQuota.limit - storageQuota.usedMb)} MB remaining`}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}

                {/* Gói đang chờ (Scheduled) — khi mua gói mới trong khi gói cũ còn hạn */}
                {scheduled.length > 0 && (
                  <div className="prof-scheduled">
                    <span className="prof-scheduled__label">
                      Plan waiting for activation
                    </span>
                    {scheduled.map((s) => (
                      <div key={s.id} className="prof-scheduled__item">
                        <span className="material-symbols-outlined prof-icon-16">
                          event_repeat
                        </span>
                        <span className="prof-scheduled__name">
                          {planNames[s.planId] ?? "Upcoming plan"}
                        </span>
                        <span className="prof-mono prof-scheduled__date">
                          {s.endAt ? fmtDate(s.endAt) : "—"}
                        </span>
                      </div>
                    ))}
                    <p className="prof-scheduled__hint">
                      The new plan starts automatically after the current one
                      expires — no paid day is lost.
                    </p>
                  </div>
                )}

                <Link
                  to="/pricing"
                  className={`prof-btn prof-btn--primary${
                    isFreePlan ? " prof-btn--full" : ""
                  }`}
                >
                  <span className="material-symbols-outlined prof-icon-18">
                    {isFreePlan ? "bolt" : "workspace_premium"}
                  </span>
                  {isFreePlan ? "Upgrade plan" : "Manage plan"}
                </Link>

                {/* Hoá đơn gần nhất */}
                {invoices.length > 0 && (
                  <div className="prof-invoices">
                    <span className="prof-scheduled__label">
                      Recent invoices
                    </span>
                    {invoices.slice(0, 3).map((inv) => (
                      <div key={inv.id} className="prof-invoice">
                        <span className="prof-mono prof-invoice__no">
                          {inv.invoiceNumber ?? "—"}
                        </span>
                        <span className="prof-invoice__plan">
                          {inv.planName ?? "—"}
                        </span>
                        <span className="prof-mono prof-invoice__amount">
                          {inv.amount.toLocaleString("vi-VN")}đ
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
