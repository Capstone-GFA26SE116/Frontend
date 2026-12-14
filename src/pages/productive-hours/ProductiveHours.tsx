import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CenterToasts } from "../../components/Toast";
import { useCenterToast } from "../../components/useCenterToast";
import {
  getProductiveHours,
  saveProductiveHoursOnboarding,
  type ProductiveHoursBlock,
  type ProductiveHoursDto,
} from "../../lib/api-client";
import "./productive-hours.css";

/* ===========================================================
 * Productive hours — Route: /productive-hours
 *
 * AI service endpoints (no AI credits):
 *   GET /profile/productive-hours              → onboarded, hours[], top_hours
 *   PUT /profile/productive-hours/onboarding   → { blocks }
 *
 * Picker = 24-hour clock dial. Drag around the ring to paint
 * focus hours, drag over selected hours to erase them, or
 * click a single hour to toggle it. Learned focus scores show
 * as a heat ring behind the selection.
 *
 * Scope prefix `.pho-*`. Visuals follow DESIGN.md (Voltagent).
 * =========================================================== */

/** All 24 hours of the day. */
const HOURS = Array.from({ length: 24 }, (_, i) => i);

/** Quick presets that replace the current selection. */
const PRESETS: Array<{
  id: string;
  label: string;
  blocks: ProductiveHoursBlock[];
}> = [
  { id: "work", label: "Work hours", blocks: [{ start: 9, end: 18 }] },
  { id: "morning", label: "Morning", blocks: [{ start: 8, end: 12 }] },
  { id: "afternoon", label: "Afternoon", blocks: [{ start: 13, end: 18 }] },
  { id: "evening", label: "Evening", blocks: [{ start: 18, end: 22 }] },
];

/* ---------- dial geometry ---------- */
const VB = 360; // viewBox size
const CX = VB / 2;
const CY = VB / 2;
const R_FRAME = 160; // hairline frame
const R_LABEL = 172; // hour labels
const R_SEL_OUT = 150; // selection ring outer
const R_SEL_IN = 132; // selection ring inner
const R_HEAT_OUT = 130; // heat ticks outer
const R_HEAT_IN = 121; // heat ticks inner
const R_NEEDLE = 156; // hover needle

/** Hour (0–24, fractional) -> point on a circle. 00:00 sits at the top. */
function polar(r: number, hour: number): [number, number] {
  const a = (hour / 24) * 2 * Math.PI - Math.PI / 2;
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)];
}

/** Annulus-sector path between two hours. */
function arcPath(h1: number, h2: number, rOut: number, rIn: number): string {
  const [x1, y1] = polar(rOut, h1);
  const [x2, y2] = polar(rOut, h2);
  const [x3, y3] = polar(rIn, h2);
  const [x4, y4] = polar(rIn, h1);
  const large = h2 - h1 > 12 ? 1 : 0;
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 ${large} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}

/* ---------- data helpers ---------- */

/** "09:00 – 12:00". */
function fmtBlock(b: ProductiveHoursBlock): string {
  const p = (h: number) => String(Math.round(h)).padStart(2, "0");
  return `${p(b.start)}:00 – ${p(b.end)}:00`;
}

/** Score 0–1 (or 0–100) → "80%". */
function fmtScore(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${Math.round(v <= 1 ? v * 100 : v)}%`;
}

/** "09:00" / "9" -> hour number. */
function toHour(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const m = v.trim().match(/^(\d{1,2})/);
  return m ? Number(m[1]) : null;
}

/** Clamp, sort and merge overlapping / adjacent blocks. */
function normalizeBlocks(blocks: ProductiveHoursBlock[]): ProductiveHoursBlock[] {
  const sorted = blocks
    .map((b) => ({
      start: Math.max(0, Math.min(24, b.start)),
      end: Math.max(0, Math.min(24, b.end)),
    }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start);
  const merged: ProductiveHoursBlock[] = [];
  for (const b of sorted) {
    const last = merged[merged.length - 1];
    if (last && b.start <= last.end) last.end = Math.max(last.end, b.end);
    else merged.push({ ...b });
  }
  return merged;
}

/** API `top_hours` ({start, end} strings) -> numeric blocks. */
function topHoursToBlocks(
  top: Array<{ start: string; end: string }> | null | undefined,
): ProductiveHoursBlock[] {
  const blocks: ProductiveHoursBlock[] = [];
  for (const t of top ?? []) {
    const start = toHour(t.start);
    const end = toHour(t.end);
    if (start !== null && end !== null && end > start) {
      blocks.push({ start, end });
    }
  }
  return normalizeBlocks(blocks);
}

/** Add every hour in [a, b] (inclusive) to the selection. */
function addRange(
  blocks: ProductiveHoursBlock[],
  a: number,
  b: number,
): ProductiveHoursBlock[] {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return normalizeBlocks([...blocks, { start: lo, end: hi + 1 }]);
}

/** Remove every hour in [a, b] (inclusive) from the selection. */
function removeRange(
  blocks: ProductiveHoursBlock[],
  a: number,
  b: number,
): ProductiveHoursBlock[] {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const out: ProductiveHoursBlock[] = [];
  for (const bl of blocks) {
    if (bl.end <= lo || bl.start > hi) {
      out.push(bl);
      continue;
    }
    if (bl.start < lo) out.push({ start: bl.start, end: lo });
    if (bl.end > hi + 1) out.push({ start: hi + 1, end: bl.end });
  }
  return normalizeBlocks(out);
}

/* ---------- page ---------- */

export function ProductiveHoursPage() {
  const [toasts, toast] = useCenterToast();

  const [data, setData] = useState<ProductiveHoursDto | null>(null);
  const [blocks, setBlocks] = useState<ProductiveHoursBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoverHour, setHoverHour] = useState<number | null>(null);

  /* ---------- load ---------- */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await getProductiveHours();
      if (cancelled) return;
      if (!res.ok) {
        setError(res.error);
        setLoading(false);
        return;
      }
      setData(res.data);
      setBlocks(topHoursToBlocks(res.data.top_hours));
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------- derived ---------- */

  /** Hour → focus score (0–1). */
  const scores = useMemo(() => {
    const arr = data?.hours ?? [];
    const map = new Map<number, number>();
    arr.forEach((v, h) => {
      if (typeof v === "number" && Number.isFinite(v)) {
        map.set(h, v <= 1 ? v : v / 100);
      }
    });
    return map;
  }, [data]);

  /** Highest score of the day, used to scale the heat ring. */
  const maxScore = useMemo(() => {
    let max = 0;
    for (const v of scores.values()) max = Math.max(max, v);
    return max;
  }, [scores]);

  /** The best hour of the day. */
  const bestHour = useMemo(() => {
    let best: number | null = null;
    let bestScore = -1;
    for (const [h, v] of scores) {
      if (v > bestScore) {
        bestScore = v;
        best = h;
      }
    }
    return best;
  }, [scores]);

  /** Total selected hours. */
  const totalHours = useMemo(
    () => blocks.reduce((n, b) => n + (b.end - b.start), 0),
    [blocks],
  );

  const dirty = useMemo(() => {
    if (!data) return true;
    return JSON.stringify(blocks) !== JSON.stringify(topHoursToBlocks(data.top_hours));
  }, [data, blocks]);

  /** Is hour `h` inside the selection? */
  function inSelected(h: number): boolean {
    return blocks.some((b) => h >= b.start && h < b.end);
  }

  /* ---------- dial interaction ---------- */

  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{
    origin: number;
    erase: boolean;
    base: ProductiveHoursBlock[];
    moved: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  /** Pointer position -> hour cell (0–23), or null outside the ring. */
  function hourAt(clientX: number, clientY: number): number | null {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return null;
    const x = ((clientX - rect.left) / rect.width) * VB;
    const y = ((clientY - rect.top) / rect.height) * VB;
    const dx = x - CX;
    const dy = y - CY;
    const r = Math.hypot(dx, dy);
    if (r < 90 || r > R_FRAME + 8) return null;
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const hour = (((deg + 90 + 360) % 360) / 360) * 24;
    return Math.floor(hour) % 24;
  }

  useEffect(() => {
    if (!dragging) return;
    const onMove = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const h = hourAt(ev.clientX, ev.clientY);
      if (h === null) return;
      if (h !== d.origin) d.moved = true;
      setHoverHour(h);
      setBlocks(
        d.erase ? removeRange(d.base, d.origin, h) : addRange(d.base, d.origin, h),
      );
    };
    const onUp = () => {
      const d = drag.current;
      // Click without dragging → toggle the single hour.
      if (d && !d.moved) {
        setBlocks(d.erase ? removeRange(d.base, d.origin, d.origin) : addRange(d.base, d.origin, d.origin));
      }
      drag.current = null;
      setDragging(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [dragging]);

  function handlePointerDown(ev: React.PointerEvent) {
    if (saving) return;
    const h = hourAt(ev.clientX, ev.clientY);
    if (h === null) return;
    ev.preventDefault();
    drag.current = {
      origin: h,
      erase: inSelected(h),
      base: blocks,
      moved: false,
    };
    setDragging(true);
  }

  /* ---------- save ---------- */
  async function handleSave() {
    if (blocks.length === 0) {
      setError("Pick at least one hour first.");
      return;
    }
    setSaving(true);
    setError(null);
    const res = await saveProductiveHoursOnboarding(blocks);
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setData(res.data);
    toast.success(
      "Focus hours saved",
      "METANOIA will prioritize hard work in these hours.",
    );
  }

  /* ---------- render ---------- */

  const readoutHour = hoverHour;
  const readoutScore = readoutHour !== null ? fmtScore(scores.get(readoutHour)) : null;

  return (
    <section className="pho">
      <div className="pho-container">
        {/* ============ Header ============ */}
        <header className="pho-header">
          <span className="pho-eyebrow">
            <span className="material-symbols-outlined pho-icon-16">bolt</span>
            Productive hours
          </span>
          <h1 className="pho-title">When do you focus best?</h1>
          <p className="pho-subtitle">
            Pick the hours you do your best work in. METANOIA schedules hard
            work into them and keeps learning from your habits.
          </p>
        </header>

        {error && (
          <div className="pho-banner pho-banner--error" role="alert">
            <span className="material-symbols-outlined pho-icon-18">error</span>
            <span>{error}</span>
          </div>
        )}

        {/* ============ Status ============ */}
        {data && (
          <div className="pho-status">
            <span
              className={
                "pho-status-chip" + (data.onboarded ? " pho-status-chip--ok" : "")
              }
            >
              <span className="material-symbols-outlined pho-icon-16">
                {data.onboarded ? "check_circle" : "pending"}
              </span>
              {data.onboarded ? "Set up" : "Not set up"}
            </span>
            {bestHour !== null && (
              <span className="pho-status-chip">
                <span className="material-symbols-outlined pho-icon-16">star</span>
                Best hour:{" "}
                <span className="pho-mono">
                  {String(bestHour).padStart(2, "0")}:00
                </span>{" "}
                · {fmtScore(scores.get(bestHour))}
              </span>
            )}
          </div>
        )}

        {/* ============ Dial picker ============ */}
        <div className="pho-card">
          <div className="pho-card-head">
            <div className="pho-card-head-left">
              <span className="material-symbols-outlined pho-card-icon">
                timer
              </span>
              <h2 className="pho-card-title">Focus clock</h2>
            </div>
            <span className="pho-card-meta">{totalHours}h selected</span>
          </div>

          {loading ? (
            <div className="pho-state" role="status">
              <span className="material-symbols-outlined pho-spin pho-icon-28">
                progress_activity
              </span>
              <p>Loading your focus data…</p>
            </div>
          ) : (
            <>
              <div className="pho-dial-wrap">
                <svg
                  ref={svgRef}
                  className={"pho-dial" + (dragging ? " is-dragging" : "")}
                  viewBox={`0 0 ${VB} ${VB}`}
                  role="img"
                  aria-label="24-hour focus dial. Drag around the ring to select hours."
                  onPointerDown={handlePointerDown}
                  onPointerMove={(ev) => {
                    if (dragging) return;
                    setHoverHour(hourAt(ev.clientX, ev.clientY));
                  }}
                  onPointerLeave={() => {
                    if (!dragging) setHoverHour(null);
                  }}
                >
                  {/* Frame + inner guide */}
                  <circle cx={CX} cy={CY} r={R_FRAME} className="pho-dial__frame" />
                  <circle cx={CX} cy={CY} r={R_SEL_IN - 12} className="pho-dial__guide" />

                  {/* Heat ticks from learned scores */}
                  {HOURS.map((h) => {
                    const score = scores.get(h);
                    if (score === undefined || maxScore <= 0) return null;
                    const rel = score / maxScore;
                    const [x1, y1] = polar(R_HEAT_IN, h + 0.15);
                    const [x2, y2] = polar(R_HEAT_OUT, h + 0.85);
                    return (
                      <line
                        key={h}
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        className="pho-dial__heat"
                        style={{ opacity: 0.15 + rel * 0.6 }}
                      />
                    );
                  })}

                  {/* Hour ticks */}
                  {HOURS.map((h) => {
                    const [x1, y1] = polar(R_FRAME - 4, h);
                    const [x2, y2] = polar(R_FRAME, h);
                    return (
                      <line
                        key={h}
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        className={
                          "pho-dial__tick" + (h % 6 === 0 ? " is-major" : "")
                        }
                      />
                    );
                  })}

                  {/* Hour labels at 0/6/12/18 */}
                  {[0, 6, 12, 18].map((h) => {
                    const [x, y] = polar(R_LABEL, h);
                    return (
                      <text
                        key={h}
                        x={x}
                        y={y}
                        className="pho-dial__label"
                        textAnchor="middle"
                        dominantBaseline="middle"
                      >
                        {String(h).padStart(2, "0")}
                      </text>
                    );
                  })}

                  {/* Selected arcs */}
                  {blocks.map((b) => {
                    const span = b.end - b.start;
                    if (span >= 24) {
                      return (
                        <circle
                          key={`${b.start}-${b.end}`}
                          cx={CX}
                          cy={CY}
                          r={(R_SEL_OUT + R_SEL_IN) / 2}
                          className="pho-dial__arc"
                          strokeWidth={R_SEL_OUT - R_SEL_IN}
                        />
                      );
                    }
                    return (
                      <path
                        key={`${b.start}-${b.end}`}
                        d={arcPath(b.start, b.end, R_SEL_OUT, R_SEL_IN)}
                        className="pho-dial__arc"
                      />
                    );
                  })}

                  {/* Best-hour marker */}
                  {bestHour !== null && (
                    <line
                      x1={polar(R_SEL_OUT - 4, bestHour + 0.5)[0]}
                      y1={polar(R_SEL_OUT - 4, bestHour + 0.5)[1]}
                      x2={polar(R_SEL_OUT + 6, bestHour + 0.5)[0]}
                      y2={polar(R_SEL_OUT + 6, bestHour + 0.5)[1]}
                      className="pho-dial__best"
                    />
                  )}

                  {/* Hover needle */}
                  {hoverHour !== null && (
                    <line
                      x1={polar(R_SEL_IN - 8, hoverHour + 0.5)[0]}
                      y1={polar(R_SEL_IN - 8, hoverHour + 0.5)[1]}
                      x2={polar(R_NEEDLE, hoverHour + 0.5)[0]}
                      y2={polar(R_NEEDLE, hoverHour + 0.5)[1]}
                      className="pho-dial__needle"
                    />
                  )}
                </svg>

                {/* Center readout */}
                <div className="pho-dial__center" aria-live="polite">
                  {readoutHour !== null ? (
                    <>
                      <span className="pho-dial__center-hour pho-mono">
                        {String(readoutHour).padStart(2, "0")}:00
                      </span>
                      <span className="pho-dial__center-meta">
                        focus {readoutScore}
                      </span>
                      <span
                        className={
                          "pho-dial__center-state" +
                          (inSelected(readoutHour) ? " is-on" : "")
                        }
                      >
                        {inSelected(readoutHour) ? "selected" : "not selected"}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="pho-dial__center-hour pho-mono">
                        {totalHours}h
                      </span>
                      <span className="pho-dial__center-meta">selected</span>
                    </>
                  )}
                </div>
              </div>

              <p className="pho-dial-hint">
                Drag around the ring to select a range · drag over selected
                hours to clear them · click to toggle one hour
              </p>

              {/* Presets */}
              <div className="pho-presets">
                <span className="pho-presets__label">Presets</span>
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="pho-preset"
                    onClick={() => setBlocks(normalizeBlocks(p.blocks))}
                    disabled={saving}
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="pho-preset pho-preset--clear"
                  onClick={() => setBlocks([])}
                  disabled={saving || blocks.length === 0}
                >
                  <span className="material-symbols-outlined pho-icon-16">
                    backspace
                  </span>
                  Clear
                </button>
              </div>

              {/* Legend */}
              <div className="pho-legend">
                <span className="pho-legend-item">
                  <span className="pho-legend-swatch pho-legend-swatch--low" />
                  Low focus
                </span>
                <span className="pho-legend-item">
                  <span className="pho-legend-swatch pho-legend-swatch--high" />
                  High focus
                </span>
                <span className="pho-legend-item">
                  <span className="pho-legend-swatch pho-legend-swatch--on" />
                  Selected
                </span>
              </div>

              {/* Selected blocks */}
              <div className="pho-blocks-head">
                <span className="pho-blocks-label">Selected blocks</span>
                <span className="pho-mono pho-blocks-count">
                  {blocks.length === 0
                    ? "none"
                    : `${blocks.length} block${blocks.length > 1 ? "s" : ""}`}
                </span>
              </div>
              {blocks.length > 0 ? (
                <div className="pho-blocks">
                  {blocks.map((b) => (
                    <span className="pho-block" key={`${b.start}-${b.end}`}>
                      <span className="material-symbols-outlined pho-icon-14">
                        schedule
                      </span>
                      {fmtBlock(b)}
                      <button
                        type="button"
                        className="pho-block__remove"
                        aria-label={`Remove ${fmtBlock(b)}`}
                        onClick={() =>
                          setBlocks((prev) => removeRange(prev, b.start, b.end - 1))
                        }
                        disabled={saving}
                      >
                        <span className="material-symbols-outlined pho-icon-14">
                          close
                        </span>
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="pho-empty">
                  No hours selected yet. Drag on the dial above.
                </p>
              )}

              {/* Actions */}
              <div className="pho-actions">
                {!dirty && <span className="pho-actions-hint">No changes yet</span>}
                <button
                  type="button"
                  className="pho-btn pho-btn--ghost"
                  onClick={() => setBlocks(topHoursToBlocks(data?.top_hours))}
                  disabled={saving || !dirty}
                >
                  <span className="material-symbols-outlined pho-icon-18">
                    restart_alt
                  </span>
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  className="pho-btn pho-btn--primary"
                  onClick={() => void handleSave()}
                  disabled={saving || blocks.length === 0}
                >
                  <span className="material-symbols-outlined pho-icon-18">
                    {saving ? "progress_activity" : "check"}
                  </span>
                  <span>{saving ? "Saving…" : "Save focus hours"}</span>
                </button>
              </div>
            </>
          )}
        </div>

        {/* ============ Hint ============ */}
        <div className="pho-hint">
          <span className="material-symbols-outlined pho-icon-18">info</span>
          <span>
            You can skip this step — METANOIA still learns from your habits as
            you complete tasks. See how this feeds your profile in{" "}
            <Link to="/work-profile">Work profile</Link>.
          </span>
        </div>
      </div>

      <CenterToasts toasts={toasts} onDismiss={toast.dismiss} />
    </section>
  );
}
