import { useCallback, useMemo, useState } from "react";
import {
  createSubscriptionPlan,
  deleteSubscriptionPlan,
  listSubscriptionPlans,
  updateSubscriptionPlan,
} from "../../lib/admin-api";
import type {
  SubscriptionPlanDto,
  SubscriptionPlanRequestDto,
} from "../../lib/admin-api";
import {
  AdminConfirmDialog,
  AdminEmptyState,
  AdminErrorState,
  AdminLoading,
  AdminModal,
  AdminPill,
  AdminReasonField,
  AdminToast,
} from "./admin-shared";
import { EMPTY_TOAST } from "./admin-constants";
import type { AdminToastState } from "./admin-constants";
import { useAdminLoad } from "./useAdminLoad";
import "./admin.css";

/**
 * Subscription plan management page.
 *
 * API: GET/POST /api/subscription-plans, PUT/DELETE /api/subscription-plans/{id}
 *
 * Important rules (ADMIN_FE.md section 2):
 *  - Edit / disable / delete a plan → reason REQUIRED (X-Admin-Reason header).
 *  - Free plan: cannot be disabled, cannot be repriced to anything but 0, cannot be deleted.
 *    Its name and limits can still be edited.
 *  - A plan with users/transactions cannot be deleted (400) — disable it instead.
 *  - Create a plan: reason optional.
 */

const VND = new Intl.NumberFormat("en-US");

/** Free plan names — detected by the backend, the frontend only shows a warning. */
const FREE_PLAN_NAMES = ["miễn phí", "free", "mien phi"];

function isFreePlan(plan: Pick<SubscriptionPlanDto, "name">): boolean {
  const n = plan.name.trim().toLowerCase();
  return FREE_PLAN_NAMES.some((k) => n === k || n.startsWith(`${k} `));
}

function formatVnd(value: number): string {
  return `${VND.format(value)} VND`;
}

interface PlanFormState {
  name: string;
  price: string;
  durationDays: string;
  aiCallLimit: string;
  storageLimitMb: string;
  projectLimit: string;
  isActive: boolean;
}

const EMPTY_FORM: PlanFormState = {
  name: "",
  price: "",
  durationDays: "30",
  aiCallLimit: "",
  storageLimitMb: "",
  projectLimit: "",
  isActive: true,
};

function planToForm(plan: SubscriptionPlanDto): PlanFormState {
  return {
    name: plan.name,
    price: String(plan.price),
    durationDays: String(plan.durationDays),
    aiCallLimit: plan.aiCallLimit === null ? "" : String(plan.aiCallLimit),
    storageLimitMb:
      plan.storageLimitMb === null ? "" : String(plan.storageLimitMb),
    projectLimit: plan.projectLimit === null ? "" : String(plan.projectLimit),
    isActive: plan.isActive,
  };
}

function buildPayload(form: PlanFormState): SubscriptionPlanRequestDto | null {
  const price = Number(form.price);
  const durationDays = Number(form.durationDays);

  if (!form.name.trim()) return null;
  if (!Number.isFinite(price) || price < 0) return null;
  if (!Number.isFinite(durationDays) || durationDays <= 0) return null;

  const aiCallLimit = form.aiCallLimit.trim() === "" ? null : Number(form.aiCallLimit);
  const storageLimitMb =
    form.storageLimitMb.trim() === "" ? null : Number(form.storageLimitMb);
  const projectLimit =
    form.projectLimit.trim() === "" ? null : Number(form.projectLimit);

  if (aiCallLimit !== null && (!Number.isFinite(aiCallLimit) || aiCallLimit < 0)) {
    return null;
  }
  if (
    storageLimitMb !== null &&
    (!Number.isFinite(storageLimitMb) || storageLimitMb <= 0)
  ) {
    return null;
  }
  if (
    projectLimit !== null &&
    (!Number.isFinite(projectLimit) || projectLimit <= 0)
  ) {
    return null;
  }

  return {
    name: form.name.trim(),
    price,
    durationDays,
    aiCallLimit,
    storageLimitMb,
    projectLimit,
    isActive: form.isActive,
  };
}

export function AdminPlans() {
  const [toast, setToast] = useState<AdminToastState>(EMPTY_TOAST);

  // --- Create/edit form ---
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SubscriptionPlanDto | null>(null);
  const [form, setForm] = useState<PlanFormState>(EMPTY_FORM);
  const [formReason, setFormReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  /** Lỗi riêng của ô "Operation reason" (để user biết cần sửa ô nào). */
  const [formReasonError, setFormReasonError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // --- Delete ---
  const [deleteTarget, setDeleteTarget] = useState<SubscriptionPlanDto | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);

  // --- Enable / Disable (reason required) ---
  const [toggleTarget, setToggleTarget] = useState<SubscriptionPlanDto | null>(null);
  const [toggleReason, setToggleReason] = useState("");
  const [toggleBusy, setToggleBusy] = useState(false);

  const closeToast = useCallback(() => setToast(EMPTY_TOAST), []);

  const { data: plans, loading, error, reload } = useAdminLoad(
    async () => {
      const res = await listSubscriptionPlans();
      return {
        ok: res.ok,
        error: res.error ?? "Could not load the plan list.",
        data: res.ok ? (res.data ?? []) : [],
      };
    },
    [],
  );

  const planList = useMemo(() => plans ?? [], [plans]);

  const stats = useMemo(() => {
    const active = planList.filter((p) => p.isActive);
    const free = planList.filter(isFreePlan);
    const avg = active.length
      ? Math.round(active.reduce((s, p) => s + p.price, 0) / active.length)
      : 0;
    return {
      active,
      inactive: planList.filter((p) => !p.isActive),
      free,
      avg,
    };
  }, [planList]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormReason("");
    setFormError(null);
    setFormReasonError(null);
    setFormOpen(true);
  }

  function openEdit(plan: SubscriptionPlanDto) {
    setEditing(plan);
    setForm(planToForm(plan));
    setFormReason("");
    setFormError(null);
    setFormReasonError(null);
    setFormOpen(true);
  }

  /** The Free plan cannot be disabled or repriced to anything but 0. */
  function validateFreePlan(plan: Pick<SubscriptionPlanDto, "name">, next: SubscriptionPlanRequestDto) {
    if (!isFreePlan(plan)) return null;
    if (!next.isActive) {
      return "The Free plan cannot be disabled. Use another plan for new users.";
    }
    if (next.price !== 0) {
      return "The Free plan cannot have a price other than 0.";
    }
    return null;
  }

  async function handleSave() {
    if (!editing) return;

    const payload = buildPayload(form);
    if (!payload) {
      setFormError(
        "Check again: plan name is required, price must not be negative, duration > 0, limits > 0.",
      );
      return;
    }

    if (editing) {
      const freeError = validateFreePlan(editing, payload);
      if (freeError) {
        setFormError(freeError);
        return;
      }
      if (!formReason.trim()) {
        setFormReasonError(
          "Please explain why you are making this change.",
        );
        return;
      }
    }

    setSaving(true);
    setFormError(null);
    setFormReasonError(null);

    const res = editing
      ? await updateSubscriptionPlan(editing.id, payload, formReason.trim())
      : await createSubscriptionPlan(payload);
    setSaving(false);

    if (!res.ok) {
      setFormError(res.error ?? "Could not save the plan.");
      return;
    }

    setFormOpen(false);
    setToast({
      visible: true,
      tone: "success",
      message: editing
        ? `Updated plan ${payload.name}.`
        : `Created plan ${payload.name}.`,
    });
    reload();
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    if (!deleteReason.trim()) return;

    setDeleteBusy(true);
    const res = await deleteSubscriptionPlan(deleteTarget.id, deleteReason.trim());
    setDeleteBusy(false);

    if (!res.ok) {
      setToast({
        visible: true,
        tone: "error",
        message:
          res.error ??
          "Could not delete the plan. If it already has users or transactions, disable it instead of deleting it.",
      });
      return;
    }

    setDeleteTarget(null);
    setDeleteReason("");
    setToast({
      visible: true,
      tone: "success",
      message: `Deleted plan ${deleteTarget.name}.`,
    });
    reload();
  }

  /** Quick enable/disable a plan — still a write operation, so a reason is needed. */
  async function handleToggleActive(plan: SubscriptionPlanDto, reason: string) {
    const payload: SubscriptionPlanRequestDto = {
      name: plan.name,
      price: plan.price,
      durationDays: plan.durationDays,
      aiCallLimit: plan.aiCallLimit,
      storageLimitMb: plan.storageLimitMb,
      projectLimit: plan.projectLimit,
      isActive: !plan.isActive,
    };

    const freeError = validateFreePlan(plan, payload);
    if (freeError) {
      setToggleTarget(null);
      setToast({ visible: true, tone: "error", message: freeError });
      return;
    }

    setToggleBusy(true);
    const res = await updateSubscriptionPlan(plan.id, payload, reason);
    setToggleBusy(false);

    if (!res.ok) {
      setToast({
        visible: true,
        tone: "error",
        message: res.error ?? "Could not update the plan status.",
      });
      return;
    }

    setToggleTarget(null);
    setToggleReason("");
    setToast({
      visible: true,
      tone: "success",
      message: plan.isActive
        ? `Disabled plan ${plan.name}.`
        : `Enabled plan ${plan.name}.`,
    });
    reload();
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <span className="adm-eyebrow">PRODUCT CATALOG</span>
          <h1 className="adm-page-title">Subscription plans</h1>
          <p className="adm-page-sub">
            Admins see every plan, including disabled ones. Limit changes take effect
            immediately for everyone on that plan.
          </p>
        </div>
        <div className="adm-page-head__actions">
          <button type="button" className="adm-btn adm-btn--primary" onClick={openCreate}>
            <span className="material-symbols-outlined" aria-hidden="true">
              add
            </span>
            Create plan
          </button>
        </div>
      </div>

      <section className="adm-kpi-grid adm-kpi-grid--4" aria-label="Plan overview">
        <article className="adm-kpi adm-kpi--accent">
          <span className="adm-kpi__label">Plans on sale</span>
          <strong className="adm-kpi__value adm-mono">{stats.active.length}</strong>
          <span className="adm-kpi__foot">Visible to users</span>
        </article>
        <article className="adm-kpi">
          <span className="adm-kpi__label">Disabled plans</span>
          <strong className="adm-kpi__value adm-mono">{stats.inactive.length}</strong>
          <span className="adm-kpi__foot">Visible to admins only</span>
        </article>
        <article className="adm-kpi">
          <span className="adm-kpi__label">Average price</span>
          <strong className="adm-kpi__value adm-mono adm-kpi__value--sm">
            {formatVnd(stats.avg)}
          </strong>
          <span className="adm-kpi__foot">Across the plans on sale</span>
        </article>
        <article className="adm-kpi">
          <span className="adm-kpi__label">Free plan</span>
          <strong className="adm-kpi__value adm-mono">{stats.free.length}</strong>
          <span className="adm-kpi__foot">Cannot be disabled or repriced</span>
        </article>
      </section>

      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="adm-eyebrow">ALL PLANS</span>
            <h2 className="adm-card__title">
              {loading ? "Loading…" : `${planList.length} plan`}
            </h2>
          </div>
        </header>

        {loading ? (
          <AdminLoading label="Loading subscription plans…" />
        ) : error ? (
          <AdminErrorState message={error} onRetry={reload} />
        ) : planList.length === 0 ? (
          <AdminEmptyState
            icon="workspace_premium"
            title="No subscription plans yet"
            hint="Create the first plan so users can upgrade."
            action={
              <button type="button" className="adm-btn adm-btn--primary" onClick={openCreate}>
                Create plan
              </button>
            }
          />
        ) : (
          <div className="adm-plan-grid">
            {planList.map((plan) => {
              const free = isFreePlan(plan);
              return (
                <article
                  key={plan.id}
                  className={`adm-plan${plan.isActive ? "" : " adm-plan--off"}`}
                >
                  <header className="adm-plan__head">
                    <div>
                      <h3 className="adm-plan__name">{plan.name}</h3>
                      <span className="adm-plan__price adm-mono">
                        {formatVnd(plan.price)}
                        <span className="adm-plan__duration"> / {plan.durationDays} days</span>
                      </span>
                    </div>
                    <AdminPill tone={plan.isActive ? "success" : "neutral"}>
                      {plan.isActive ? "On sale" : "Disabled"}
                    </AdminPill>
                  </header>

                  <ul className="adm-plan__limits">
                    <li>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        folder_open
                      </span>
                      Projects:{" "}
                      <strong className="adm-mono">{plan.projectLimit ?? "∞"}</strong>
                    </li>
                    <li>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        neurology
                      </span>
                      AI calls:{" "}
                      <strong className="adm-mono">{plan.aiCallLimit ?? "∞"}</strong>
                    </li>
                    <li>
                      <span className="material-symbols-outlined" aria-hidden="true">
                        database
                      </span>
                      Storage:{" "}
                      <strong className="adm-mono">
                        {plan.storageLimitMb === null
                          ? "∞"
                          : `${VND.format(plan.storageLimitMb)} MB`}
                      </strong>
                    </li>
                  </ul>

                  {free && (
                    <p className="adm-plan__note">
                      The default plan for new sign-ups and expired paying users.
                      It cannot be disabled, repriced or deleted.
                    </p>
                  )}

                  <footer className="adm-plan__actions">
                    <button
                      type="button"
                      className="adm-btn adm-btn--outline adm-btn--sm"
                      onClick={() => openEdit(plan)}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        edit
                      </span>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="adm-btn adm-btn--outline adm-btn--sm"
                      onClick={() => {
                        setToggleTarget(plan);
                        setToggleReason("");
                      }}
                      disabled={free}
                      title={free ? "The Free plan cannot be disabled" : undefined}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        {plan.isActive ? "toggle_off" : "toggle_on"}
                      </span>
                      {plan.isActive ? "Disable" : "Enable"}
                    </button>
                    <button
                      type="button"
                      className="adm-btn adm-btn--danger-ghost adm-btn--sm"
                      onClick={() => {
                        setDeleteTarget(plan);
                        setDeleteReason("");
                      }}
                      disabled={free}
                      title={free ? "The Free plan cannot be deleted" : undefined}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        delete
                      </span>
                      Delete
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ============ Create/edit form ============ */}
      <AdminModal
        open={formOpen}
        wide
        eyebrow={editing ? "UPDATE PLAN" : "NEW PLAN"}
        title={editing ? `Edit plan ${editing.name}` : "Create subscription plan"}
        onClose={saving ? () => undefined : () => setFormOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="adm-btn adm-btn--outline"
              onClick={() => setFormOpen(false)}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving && (
                <span className="material-symbols-outlined adm-spin" aria-hidden="true">
                  progress_activity
                </span>
              )}
              {editing ? "Save changes" : "Create plan"}
            </button>
          </>
        }
      >
        <div className="adm-form adm-form--grid">
          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-plan-name">
              Plan name <span className="adm-req">*required*</span>
            </label>
            <input
              id="adm-plan-name"
              type="text"
              className="adm-input"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              maxLength={50}
              placeholder="Pro plan"
            />
            <span className="adm-field__hint">Max 50 characters, case-insensitive.</span>
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-plan-price">
              Price (VND) <span className="adm-req">*required*</span>
            </label>
            <input
              id="adm-plan-price"
              type="number"
              min={0}
              step={1000}
              className="adm-input adm-mono"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
              placeholder="199000"
            />
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-plan-duration">
              Duration (days) <span className="adm-req">*required*</span>
            </label>
            <input
              id="adm-plan-duration"
              type="number"
              min={1}
              className="adm-input adm-mono"
              value={form.durationDays}
              onChange={(e) => setForm({ ...form, durationDays: e.target.value })}
            />
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-plan-ai">
              AI call limit
            </label>
            <input
              id="adm-plan-ai"
              type="number"
              min={0}
              className="adm-input adm-mono"
              value={form.aiCallLimit}
              onChange={(e) => setForm({ ...form, aiCallLimit: e.target.value })}
              placeholder="Leave blank = unlimited"
            />
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-plan-storage">
              Storage (MB)
            </label>
            <input
              id="adm-plan-storage"
              type="number"
              min={1}
              className="adm-input adm-mono"
              value={form.storageLimitMb}
              onChange={(e) => setForm({ ...form, storageLimitMb: e.target.value })}
              placeholder="Leave blank = unlimited"
            />
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="adm-plan-projects">
              Max projects
            </label>
            <input
              id="adm-plan-projects"
              type="number"
              min={1}
              className="adm-input adm-mono"
              value={form.projectLimit}
              onChange={(e) => setForm({ ...form, projectLimit: e.target.value })}
              placeholder="Leave blank = unlimited"
            />
          </div>

          <label className="adm-check adm-field--full">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            <span>Plan on sale (visible to users)</span>
          </label>

          {editing && (
            <div className="adm-field--full">
              <AdminReasonField
                value={formReason}
                onChange={(v) => {
                  setFormReason(v);
                  if (formReasonError) setFormReasonError(null);
                }}
                id="adm-plan-reason"
                error={formReasonError ?? undefined}
                placeholder="Example: Update the Pro plan price per the new price sheet"
              />
            </div>
          )}

          {formError && (
            <p className="adm-inline-error adm-field--full" role="alert">
              <span className="material-symbols-outlined" aria-hidden="true">error</span>
              {formError}
            </p>
          )}
        </div>
      </AdminModal>

      {/* ============ Enable / Disable plan ============ */}
      <AdminConfirmDialog
        open={toggleTarget !== null}
        eyebrow={
          toggleTarget?.isActive ? "TAKE OFF THE SHELF" : "PUT BACK ON SALE"
        }
        title={
          toggleTarget?.isActive
            ? "Disable subscription plan"
            : "Enable subscription plan"
        }
        busy={toggleBusy}
        danger={toggleTarget?.isActive ?? false}
        confirmLabel={toggleTarget?.isActive ? "Disable plan" : "Enable plan"}
        reasonRequired
        reason={toggleReason}
        onReasonChange={setToggleReason}
        message={
          toggleTarget?.isActive ? (
            <>
              <p>
                Disable plan <strong>{toggleTarget.name}</strong>?
              </p>
              <p className="adm-confirm__note">
                It will no longer be offered to users. People already on this plan
                keep their current limits and their subscription keeps running — only
                new and renewing customers are affected. You can enable it again
                later.
              </p>
            </>
          ) : (
            <>
              <p>
                Put plan <strong>{toggleTarget?.name}</strong> back on sale?
              </p>
              <p className="adm-confirm__note">
                It will be visible to users again and new customers will be able to
                buy it.
              </p>
            </>
          )
        }
        onClose={() => {
          if (toggleBusy) return;
          setToggleTarget(null);
          setToggleReason("");
        }}
        onConfirm={() => {
          if (!toggleTarget) return;
          void handleToggleActive(toggleTarget, toggleReason.trim());
        }}
      />

      {/* ============ Delete plan ============ */}
      <AdminConfirmDialog
        open={deleteTarget !== null}
        eyebrow="IRREVERSIBLE ACTION"
        title="Delete subscription plan"
        danger
        busy={deleteBusy}
        confirmLabel="Delete plan"
        reasonRequired
        reason={deleteReason}
        onReasonChange={setDeleteReason}
        message={
          <>
            <p>
              Delete plan <strong>{deleteTarget?.name}</strong>?
            </p>
            <p className="adm-confirm__note">
              If the plan already has users or transactions, the backend will reject it
              (400). Disable the plan (<code>isActive = false</code>) instead of
              deleting it.
            </p>
          </>
        }
        onClose={() => {
          setDeleteTarget(null);
          setDeleteReason("");
        }}
        onConfirm={() => void handleDelete()}
      />

      <AdminToast toast={toast} onClose={closeToast} />
    </div>
  );
}
