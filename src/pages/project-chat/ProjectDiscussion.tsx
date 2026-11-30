import { useState, type RefObject } from "react";
import {
  getProject,
  updateProject,
  type MilestoneDto,
  type ProjectChatUpdateDto,
  type ProjectDto,
  type TaskDto,
} from "../../lib/api-client";
import { isTaskDone } from "../copilot/ai-chat-logic";

function dateLabel(value: string | null | undefined) {
  return value ? value.slice(0, 10).split("-").reverse().join("/") : "Chưa đặt";
}

export function ProjectReview({
  project, tasks, milestones, incomplete, canPlan, onPlan, onSplit, onSchedule,
}: {
  project: ProjectDto;
  tasks: TaskDto[];
  milestones: MilestoneDto[];
  incomplete: boolean;
  canPlan: boolean;
  onPlan: () => void;
  onSplit?: { title: string; open: () => void };
  onSchedule?: () => void;
}) {
  const now = new Date().getTime();
  const open = tasks.filter((task) => !isTaskDone(task.status) && task.status.toLowerCase() !== "skipped");
  const overdue = open.filter((task) => {
    const deadline = task.deadline;
    if (!deadline) return false;
    return Date.parse(deadline.length === 10 ? `${deadline}T23:59:59` : deadline) < now;
  });
  const missing = [
    !project.description?.trim() && "Mô tả phạm vi bàn giao",
    !project.deadline && "Hạn bàn giao",
  ].filter(Boolean);

  return (
    <section className="pc-panel pc-project-review" aria-label="Rà soát dự án">
      <strong>Mình hiểu dự án như sau</strong>
      <p>{project.description?.trim() || "Dự án chưa có mô tả phạm vi."}</p>
      <p>Hạn bàn giao: {dateLabel(project.deadline)}</p>
      {incomplete ? <p role="status">Chưa tải được đầy đủ công việc của dự án.</p> : (
        <p>{milestones.length} cột mốc · {tasks.length} việc · {open.length} việc còn mở</p>
      )}
      {!!overdue.length && <p>{overdue.length} việc đã quá hạn. Xem lại hạn trước khi tìm giờ.</p>}
      {!!missing.length && <p>Còn thiếu: {missing.join(", ")}. Bạn có thể bổ sung trong chat.</p>}
      <div className="pc-actions">
        <button type="button" className="aic-btn aic-btn--primary" disabled={!canPlan} onClick={onPlan}>
          Tạo bản nháp
        </button>
        {onSplit && <button type="button" className="aic-btn aic-btn--ghost" onClick={onSplit.open}>
          Chia nhỏ {onSplit.title}
        </button>}
        {onSchedule && <button type="button" className="aic-btn aic-btn--ghost" onClick={onSchedule}>
          Tìm giờ cho việc có sẵn
        </button>}
      </div>
    </section>
  );
}

function currentValue(project: ProjectDto, field: ProjectChatUpdateDto["field"]) {
  return field === "scope" ? project.description?.trim() ?? "" : project.deadline?.slice(0, 10) ?? "";
}

export function ProjectUpdateCard({
  change, project, disabled, submitLockRef, onReload,
}: {
  change: ProjectChatUpdateDto;
  project: ProjectDto;
  disabled: boolean;
  submitLockRef: RefObject<boolean>;
  onReload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scope = change.field === "scope";
  const current = currentValue(project, change.field);
  const applied = scope ? current.split("\n").some((line) => line.trim() === change.value) : current === change.value;
  const closed = ["archived", "completed"].includes(project.status.toLowerCase());

  async function save() {
    if (submitLockRef.current || applied || closed || disabled) return;
    submitLockRef.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await getProject(project.id);
      if (!result.ok) {
        setError(result.error || "Chưa đọc được thông tin mới nhất.");
        return;
      }
      const latest = result.data;
      if (["archived", "completed"].includes(latest.status.toLowerCase()) ||
          currentValue(latest, change.field) !== current) {
        setError("Thông tin dự án đã đổi. Hãy xem lại trước khi xác nhận.");
        await onReload();
        return;
      }
      const description = scope
        ? [latest.description?.trimEnd(), change.value].filter(Boolean).join("\n")
        : latest.description ?? null;
      const deadline = scope ? latest.deadline ?? null : change.value;
      const saved = await updateProject(project.id, {
        name: latest.name,
        description,
        deadline,
        startDate: latest.startDate ?? null,
        clientId: latest.clientId ?? latest.client?.id ?? null,
      });
      if (!saved.ok) {
        setError(saved.error || "Chưa lưu được thay đổi. Hãy thử lại.");
        return;
      }
      await onReload();
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="pc-panel" aria-label={scope ? "Đề xuất sửa mô tả" : "Đề xuất đổi hạn bàn giao"}>
      <strong>{scope ? "Thêm vào mô tả dự án" : "Đổi hạn bàn giao"}</strong>
      <p>{scope ? change.value : `${dateLabel(current)} → ${dateLabel(change.value)}`}</p>
      <details><summary>Tin nhắn làm căn cứ</summary><p>{change.evidence}</p></details>
      {error && <p role="alert">{error}</p>}
      {applied ? <p role="status">Đã cập nhật</p> : (
        <button type="button" className="aic-btn aic-btn--secondary"
          disabled={busy || closed || disabled} onClick={() => void save()}>
          {busy ? "Đang lưu…" : scope ? "Cập nhật mô tả" : "Đổi hạn bàn giao"}
        </button>
      )}
    </section>
  );
}
