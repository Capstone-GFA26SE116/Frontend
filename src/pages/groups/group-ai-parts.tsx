import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type {
  GroupChatMessageDto,
  GroupConversationDto,
} from "../../lib/group-ai-api";
import type { GroupMemberDto } from "../../lib/group-api";
import { MIN_ESTIMATED_MINUTES } from "../../lib/minutes-validation";
import {
  fmtDeadline,
  fmtMinutes,
  REASON_LABEL,
  type EditableDraft,
  type EditableMilestone,
  type EditableTask,
} from "./group-ai-logic";
import "./group-ai-chat.css";

/* ===========================================================
 * Chat AI của nhóm — 3 cột, DÙNG CHUNG design language với
 * Chat AI của dự án (`/projects/:projectId/chat` → `.aic-*`).
 *
 *   ┌──────────────┬────────────────────────┬──────────────┐
 *   │ LỊCH SỬ CHAT │ KHUNG CHAT              │ BẢN NHÁP    │
 *   │ (trái)       │ (giữa)                 │ + VIỆC NHÓM  │
 *   └──────────────┴────────────────────────┴──────────────┘
 *
 * Class prefix: `.aic-*` (dùng lại `copilot.css`) + `.gai-*` cho
 * phần riêng của nhóm.
 * =========================================================== */

/** Giờ kiểu "14:32" — ngắn gọn cho dòng meta. */
function fmtMsgTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/* ===========================================================
 * 1. Cột trái — Lịch sử chat của nhóm
 * =========================================================== */

export interface GroupChatHistoryProps {
  chats: GroupConversationDto[];
  activeId: string | null;
  onOpen: (chat: GroupConversationDto) => void;
  onCreate: () => void;
  creating: boolean;
  disabled?: boolean;
}

export function GroupChatHistory({
  chats,
  activeId,
  onOpen,
  onCreate,
  creating,
  disabled,
}: GroupChatHistoryProps) {
  const [input, setInput] = useState("");

  const filtered = useMemo(() => {
    const q = input.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((c) =>
      `${c.title ?? ""} ${c.status ?? ""}`.toLowerCase().includes(q),
    );
  }, [chats, input]);

  return (
    <aside className="aic-left" aria-label="Group chat history">
      <div className="aic-left__foot pc-chat-new">
        <button
          type="button"
          className="aic-left__foot-btn aic-left__foot-btn--primary"
          onClick={onCreate}
          disabled={creating || disabled}
        >
          <span className="material-symbols-outlined" aria-hidden="true">add</span>
          New chat
        </button>
      </div>

      <div className="aic-left__search">
        <span className="material-symbols-outlined aic-left__search-icon">
          search
        </span>
        <input
          type="search"
          className="aic-left__search-input"
          placeholder="Search chats…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={100}
          aria-label="Search the group chat history"
        />
        {input && (
          <button
            type="button"
            className="aic-left__search-clear"
            onClick={() => setInput("")}
            aria-label="Clear search"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        )}
      </div>

      <div className="aic-left__list" role="list">
        {filtered.length === 0 ? (
          <div className="aic-left__state">
            <span className="material-symbols-outlined">forum</span>
            <p>
              {chats.length === 0
                ? "Starting a new chat for this group…"
                : `No chat matches "${input.trim()}".`}
            </p>
          </div>
        ) : (
          <ul className="aic-left__items">
            {filtered.map((chat) => {
              const active = chat.conversation_id === activeId;
              return (
                <li key={chat.conversation_id}>
                  <button
                    type="button"
                    className={`aic-hist${active ? " aic-hist--active" : ""}`}
                    onClick={() => onOpen(chat)}
                    aria-current={active ? "true" : undefined}
                  >
                    <span className="aic-hist__top">
                      <span className="aic-hist__title">
                        {chat.title || "Group plan"}
                      </span>
                      <span className="aic-hist__time">
                        {fmtMsgTime(chat.created_at)}
                      </span>
                    </span>
                    <span className="aic-hist__preview">
                      {chat.status === "applied"
                        ? "Plan saved to the group"
                        : "Brief is open — not saved yet"}
                    </span>
                    {chat.status === "applied" && (
                      <span className="aic-hist__chips">
                        <span className="aic-chip aic-chip--applied">Applied</span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}

/* ===========================================================
 * 2. Cột giữa — Khung chat
 * =========================================================== */

export interface GroupChatFrameProps {
  groupName: string;
  messages: GroupChatMessageDto[];
  members: GroupMemberDto[];
  loading: boolean;
  thinking: boolean;
  /** AI trả lời nhưng không sinh được bản nháp. */
  emptyPlan: boolean;
  canRegenerate: boolean;
  onRegenerate: () => void;
  onExample: () => void;
  exampleDisabled: boolean;
  /** Nội dung ô nhập. */
  draftText: string;
  onDraftTextChange: (value: string) => void;
  onSend: () => void;
  onPlan: () => void;
  /** Đang bận (gửi / tải / tạo) → khoá nút. */
  busy: boolean;
  archived: boolean;
  /** Bản nháp đã có → nút xanh là "Cập nhật kế hoạch". */
  hasDraft: boolean;
  /**
   * Có thể nhờ AI sinh bản nháp ngay bây giờ (đã có brief, chưa lưu).
   */
  canCreateDraft: boolean;
  /** Đang xử lý → khoá các nút inline. */
  applyingInline: boolean;
  /**
   * `message_id` của bản nháp MỚI NHẤT — chỉ bản nháp này mới áp dụng
   * được (BE chỉ nhận draft mới nhất), nên các tin cũ không hiện nút Apply.
   */
  latestDraftId: string | null;
  /** `message_id` của bản nháp đã mở sang cột phải. */
  revealedDraftId: string | null;
  /** Bấm "Create draft" → nhờ AI sinh bản nháp từ brief hiện tại. */
  onCreateDraft: () => void;
  /** Bấm "Apply draft plan" → mở bản nháp sang cột phải để chỉnh sửa. */
  onApplyInline: (messageId: string) => void;
  composerRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function GroupChatFrame({
  groupName,
  messages,
  members,
  loading,
  thinking,
  emptyPlan,
  canRegenerate,
  onRegenerate,
  onExample,
  exampleDisabled,
  draftText,
  onDraftTextChange,
  onSend,
  onPlan,
  busy,
  archived,
  hasDraft,
  canCreateDraft,
  applyingInline,
  latestDraftId,
  revealedDraftId,
  onCreateDraft,
  onApplyInline,
  composerRef,
}: GroupChatFrameProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  /**
   * Index của tin AI CUỐI CÙNG trong danh sách → tin này mới hiện nút
   * "Create draft" (nút "Apply draft plan" hiện ở mọi tin có bản nháp).
   */
  const lastAiIndex = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role !== "user") return i;
    }
    return -1;
  }, [messages]);

  /* Cuộn xuống cuối khi có tin mới. */
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, thinking]);

  return (
    <section className="aic-mid" aria-label="Khung chat">
      {/* ============ Header ============ */}
      <header className="aic-mid__head">
        <div className="aic-mid__head-top">
          <h1 className="aic-mid__title">{groupName}</h1>
          <div className="aic-mode" role="group" aria-label="AI mode">
            <button
              type="button"
              className="aic-mode__btn aic-mode__btn--on"
              aria-pressed="true"
              disabled={busy || archived}
            >
              Discuss
            </button>
            <button
              type="button"
              className="aic-mode__btn"
              aria-pressed="false"
              disabled={busy || archived}
              onClick={onPlan}
            >
              Plan
            </button>
          </div>
        </div>
      </header>

      {/* ============ Tin nhắn ============ */}
      <div className="aic-mid__scroll" ref={scrollRef} aria-live="polite">
        {messages.length === 0 && !thinking && !loading && (
          <div className="aic-mid__empty">
            <span className="material-symbols-outlined">content_paste</span>
            <p>
              Paste the client brief here — what to build, the deadline and
              any constraints. AI will ask if anything is missing.
            </p>
            <div className="pc-actions">
              <button
                type="button"
                className="aic-btn aic-btn--ghost"
                disabled={exampleDisabled}
                onClick={onExample}
              >
                Fill in a sample brief
              </button>
            </div>
          </div>
        )}

        {loading && (
          <div className="aic-msg aic-msg--ai">
            <div className="aic-bubble aic-bubble--ai">
              <span className="aic-typing" aria-label="Loading the conversation">
                <i />
                <i />
                <i />
              </span>
              <span className="aic-typing__text">Opening the conversation…</span>
            </div>
          </div>
        )}

        {messages.map((m, mi) => (
          <GroupChatMessage
            key={m.message_id}
            message={m}
            members={members}
            isLastAi={lastAiIndex === mi}
            canCreateDraft={canCreateDraft}
            applyingInline={applyingInline}
            latestDraftId={latestDraftId}
            revealedDraftId={revealedDraftId}
            onCreateDraft={onCreateDraft}
            onApplyInline={onApplyInline}
          />
        ))}

        {thinking && (
          <div className="aic-msg aic-msg--ai">
            <div className="aic-bubble aic-bubble--ai">
              <span className="aic-typing" aria-label="AI is replying">
                <i />
                <i />
                <i />
              </span>
              <span className="aic-typing__text">AI is analysing the brief…</span>
            </div>
          </div>
        )}

        {emptyPlan && (
          <div className="aic-bubble aic-bubble--ai aic-bubble--error">
            <p className="aic-bubble__text">
              AI could not create a draft. Add more detail to the brief or
              try again.
            </p>
            <button
              type="button"
              className="aic-btn aic-btn--ghost"
              onClick={onRegenerate}
              disabled={!canRegenerate}
            >
              Try again
            </button>
          </div>
        )}
      </div>

      {/* ============ Ô nhập ============ */}
      <div className="aic-mid__composer">
        <div className="aic-compose">
          <label className="aic-visually-hidden" htmlFor="gai-msg-input">
            Message AI
          </label>
          <textarea
            ref={composerRef}
            id="gai-msg-input"
            className="aic-compose__input"
            rows={1}
            placeholder={
              archived
                ? "This group is archived — AI chat is unavailable."
                : "Paste the client brief here… (Enter to send)"
            }
            value={draftText}
            onChange={(e) => onDraftTextChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onSend();
              }
            }}
            disabled={busy || archived}
          />

          <button
            type="button"
            className="aic-btn aic-btn--secondary aic-compose__send"
            onClick={onSend}
            disabled={busy || archived || !draftText.trim()}
          >
            Send
          </button>

          <button
            type="button"
            className="aic-btn aic-btn--primary aic-compose__plan"
            onClick={onPlan}
            disabled={busy || archived}
          >
            {thinking
              ? "Planning…"
              : hasDraft
                ? "Update the plan"
                : "Create a plan"}
          </button>
        </div>

        <p className="aic-compose__hint">
          Enter to send · Shift + Enter for a new line · 1 AI credit per message
        </p>
      </div>
    </section>
  );
}

/* ===========================================================
 * 3. Cột giữa — 1 tin nhắn
 * =========================================================== */

function GroupChatMessage({
  message,
  members,
  isLastAi,
  canCreateDraft,
  applyingInline,
  latestDraftId,
  revealedDraftId,
  onCreateDraft,
  onApplyInline,
}: {
  message: GroupChatMessageDto;
  members: GroupMemberDto[];
  /** Đây là tin AI cuối cùng → mới hiện nút "Create draft". */
  isLastAi: boolean;
  canCreateDraft: boolean;
  applyingInline: boolean;
  /** `message_id` của bản nháp mới nhất (chỉ bản nháp này áp dụng được). */
  latestDraftId: string | null;
  /** `message_id` của bản nháp đã mở sang cột phải. */
  revealedDraftId: string | null;
  onCreateDraft: () => void;
  onApplyInline: (messageId: string) => void;
}) {
  const notes = message.notes;

  const hasNotes =
    notes &&
    (notes.clear?.length ||
      notes.missing?.length ||
      notes.questions?.length ||
      notes.risks?.length);

  /* ---------- Tin của user: bong bóng bên phải ---------- */
  if (message.role === "user") {
    return (
      <div className="aic-msg aic-msg--user">
        <div className="aic-bubble aic-bubble--user">
          <p className="aic-bubble__text">{message.content}</p>
        </div>
      </div>
    );
  }

  /* ---------- Tin của AI ---------- */
  return (
    <div className="aic-msg aic-msg--ai">
      {/*
       * Bản nháp nằm DƯỚI bong bóng trả lời (dạng cột), không nằm ngang
       * cạnh — giống `MessageRow` của trang Chat AI dự án.
       */}
      <div className="aic-msg__stack">
        <div className="aic-bubble aic-bubble--ai">
          {message.content && (
            <p className="aic-bubble__text">{message.content}</p>
          )}

          {hasNotes && (
            <div className="aic-notes">
              <NotesGroup tone="ok" label="Clear" items={notes?.clear ?? []} />
              <NotesGroup
                tone="muted"
                label="Missing"
                items={notes?.missing ?? []}
              />
              <NotesGroup
                tone="muted"
                label="Ask about"
                items={notes?.questions ?? []}
              />
              <NotesGroup tone="warn" label="Risks" items={notes?.risks ?? []} />
            </div>
          )}

          {message.content && (
            <button
              type="button"
              className="aic-copy"
              onClick={() => void navigator.clipboard?.writeText(message.content)}
              aria-label="Copy content"
              title="Copy"
            >
              <span className="material-symbols-outlined">content_copy</span>
            </button>
          )}
        </div>

        {message.draft && (
          <GroupDraftPreview draft={message.draft} members={members} />
        )}

        {/*
         * ⚠️ Nút hành động NGAY dưới câu trả lời của AI:
         *  - AI đã tạo bản nháp → hiện "Apply draft plan" (mở sang cột
         *    phải để chỉnh sửa, CHƯA lưu vào nhóm).
         *  - AI mới trả lời (chưa có bản nháp) → hiện "Create draft".
         *
         * Chỉ bản nháp MỚI NHẤT mới có nút Apply (BE chỉ nhận draft mới
         * nhất). Nút "Create draft" chỉ hiện ở tin AI cuối cùng.
         */}
        {message.draft ? (
          !message.is_applied &&
          message.message_id === latestDraftId && (
            <div className="aic-msg__actions">
              <button
                type="button"
                className="aic-btn aic-btn--primary aic-btn--tiny"
                onClick={() => onApplyInline(message.message_id)}
                disabled={applyingInline}
              >
                <span className="material-symbols-outlined">
                  {applyingInline ? "hourglass_top" : "check"}
                </span>
                {revealedDraftId === message.message_id
                  ? "Review in editor"
                  : "Apply draft plan"}
              </button>
            </div>
          )
        ) : (
          isLastAi && (
            <div className="aic-msg__actions">
              <button
                type="button"
                className="aic-btn aic-btn--primary aic-btn--tiny"
                onClick={onCreateDraft}
                disabled={applyingInline || !canCreateDraft}
              >
                <span className="material-symbols-outlined">
                  {applyingInline ? "hourglass_top" : "auto_awesome"}
                </span>
                {applyingInline ? "Creating…" : "Create draft"}
              </button>
            </div>
          )
        )}
      </div>
    </div>
  );
}

/** Nhóm ghi chú của tin "bàn bạc". */
function NotesGroup({
  tone,
  label,
  items,
}: {
  tone: "ok" | "warn" | "muted";
  label: string;
  items: string[];
}) {
  if (!items || items.length === 0) return null;
  return (
    <div className={`aic-notes__group aic-notes__group--${tone}`}>
      <span className="aic-notes__label">{label}</span>
      <ul>
        {items.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </ul>
    </div>
  );
}

/** Thẻ bản nháp rút gọn trong luồng chat (bản nháp đầy đủ nằm ở cột phải). */
function GroupDraftPreview({
  draft,
  members,
}: {
  draft: NonNullable<GroupChatMessageDto["draft"]>;
  members: GroupMemberDto[];
}) {
  const msCount = draft.milestones.length;
  const taskCount = draft.milestones.reduce(
    (acc, ms) => acc + (ms.tasks?.length ?? 0),
    0,
  );

  return (
    <div className="aic-draft">
      <div className="aic-draft__head">
        <span className="material-symbols-outlined aic-draft__icon">
          account_tree
        </span>
        <span className="aic-draft__summary">
          Draft: {msCount} milestones · {taskCount} tasks ·{" "}
          {fmtMinutes(draft.total_estimated_minutes)}
        </span>
      </div>
      <div className="aic-draft__body">
        {draft.milestones.map((ms, i) => (
          <section className="aic-dms" key={ms.key ?? `ms-${i}`}>
            <header className="aic-dms__head">
              <span className="aic-dms__title">{ms.title}</span>
              {ms.deadline && (
                <span className="aic-dms__deadline">
                  due {fmtDeadline(ms.deadline)}
                </span>
              )}
              <span className="aic-dms__count">{ms.tasks?.length ?? 0} tasks</span>
            </header>
            {ms.reason && (
              <p className="aic-dms__reason">
                <span className="aic-dms__reason-label">{REASON_LABEL}</span>
                <span className="aic-dms__reason-text">{ms.reason}</span>
              </p>
            )}
            <ul className="aic-dms__tasks">
              {(ms.tasks ?? []).map((t, ti) => {
                const assignee = t.suggested_assignee?.user_id
                  ? members.find((m) => m.userId === t.suggested_assignee?.user_id)
                      ?.fullName
                  : null;
                return (
                  <li className="aic-dtask" key={t.key ?? `t-${ti}`}>
                    <div className="aic-dtask__row">
                      <span className="aic-dtask__title">{t.title}</span>
                      <span className="aic-dtask__meta">
                        {fmtMinutes(t.estimated_minutes)}
                        {assignee ? ` · ${assignee}` : ""}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/* ===========================================================
 * 4. Cột phải — Bản nháp có thể sửa + nút Lưu
 * =========================================================== */

/** Handle để trang cha cuộn tới bản nháp khi nó vừa xuất hiện. */
export interface GroupDraftPanelHandle {
  /** Cuộn tới bản nháp (bản nháp vừa được AI sinh ra). */
  scrollToDraft: () => void;
}

export interface GroupDraftPanelProps {
  draft: EditableDraft | null;
  assignable: GroupMemberDto[];
  applying: boolean;
  readOnly: boolean;
  savedMilestones?: Record<string, string>;
  savedTasks?: Record<string, string>;
  groupPath: string;
  error: string | null;
  /** Deadline của nhóm — hạn chót cột mốc không được vượt quá mốc này. */
  groupDeadline?: string | null;
  busyConflict?: {
    taskKey: string;
    milestoneKey: string;
    title: string;
    assigneeId: string | null;
  } | null;
  onPatchMilestone: (msKey: string, patch: Partial<EditableMilestone>) => void;
  onPatchTask: (
    msKey: string,
    taskKey: string,
    patch: Partial<EditableTask>,
  ) => void;
  onRestore: () => void;
  onApply: () => void;
  onConfirmConflicts: () => void;
}

export const GroupDraftPanel = forwardRef<
  GroupDraftPanelHandle,
  GroupDraftPanelProps
>(function GroupDraftPanel(
  {
    draft,
    assignable,
    applying,
    readOnly,
    savedMilestones,
    savedTasks,
    groupPath,
    error,
    groupDeadline,
    busyConflict,
    onPatchMilestone,
    onPatchTask,
    onRestore,
    onApply,
    onConfirmConflicts,
  },
  ref,
) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useImperativeHandle(ref, () => ({
    scrollToDraft: () => {
      rootRef.current?.scrollIntoView({ block: "nearest" });
      rootRef.current?.focus({ preventScroll: true });
    },
  }));

  const selected = draft?.milestones.map((milestone) =>
    milestone.tasks.filter((task) => task.included !== false)
  ).filter((tasks) => tasks.length) ?? [];
  const selectedTasks = selected.flat();
  const taskCount = selectedTasks.length;
  const subtaskCount = selectedTasks.reduce(
    (total, task) => total + task.subtasks.length,
    0,
  );
  const estimate = selectedTasks.reduce(
    (total, task) => total + (Number(task.estimatedMinutes) || 0),
    0,
  );
  const unassigned = selectedTasks.filter((task) => !task.assigneeId).length;
  const resuming = !!savedMilestones;
  const editingLocked = readOnly || applying || !!draft?.applied;

  /* ---------- Chưa có bản nháp ---------- */
  if (!draft) {
    return (
      <section className="aic-draft aic-draft--empty">
        <div className="aic-draft__head">
          <span className="material-symbols-outlined aic-draft__icon">
            account_tree
          </span>
          <span className="aic-draft__summary">Plan draft</span>
        </div>
        <div className="aic-draft__body">
          <p className="aic-right__state">
            No draft open yet. Ask the AI in the chat, then click{" "}
            <strong>Create draft</strong> to generate a plan and{" "}
            <strong>Apply draft plan</strong> to review and edit it here.
          </p>
        </div>
      </section>
    );
  }

  /* ---------- Bản nháp rỗng ---------- */
  if (draft.milestones.length === 0) {
    return (
      <section className="aic-draft aic-draft--empty">
        <div className="aic-draft__head">
          <span className="material-symbols-outlined aic-draft__icon">
            account_tree
          </span>
          <span className="aic-draft__summary">Plan draft</span>
        </div>
        <div className="aic-draft__body">
          <p className="aic-right__state">
            No tasks to review yet. Add more detail in the chat, then create
            a new draft.
          </p>
        </div>
      </section>
    );
  }

  /* ---------- Bản nháp đầy đủ ---------- */
  return (
    <section className="aic-draft" ref={rootRef} tabIndex={-1}>
      <div className="aic-draft__head">
        <span className="material-symbols-outlined aic-draft__icon">
          account_tree
        </span>
        <span className="aic-draft__summary">
          {draft.applied ? "Plan saved" : "Review draft"}
        </span>
        <span className="aic-draft__meta">
          {draft.applied ? "" : fmtMinutes(estimate)}
        </span>
        {draft.applied && (
          <span className="aic-chip aic-chip--applied">
            <span className="material-symbols-outlined">check</span>
            Saved
          </span>
        )}
      </div>

      <div className="aic-draft__body">
        {draft.applied && (
          <p className="aic-dms__reason aic-dms__reason--info">
            Open the task list to see the saved plan, or assign the tasks that
            still have no owner.
          </p>
        )}

        {draft.warnings.length > 0 && (
          <div className="aic-warn aic-warn--block">
            <span className="material-symbols-outlined">warning</span>
            <div>
              {draft.warnings.map((w, i) => (
                <p key={i} className="aic-warn__line">
                  {w}
                </p>
              ))}
            </div>
          </div>
        )}

        {draft.milestones.map((ms, mi) => (
          <section className="aic-dms" key={ms.key}>
            <header className="aic-dms__head">
              <span className="aic-dms__num">{mi + 1}</span>
              <input
                className="aic-dms__title aic-node__input"
                value={ms.title}
                onChange={(e) => onPatchMilestone(ms.key, { title: e.target.value })}
                disabled={editingLocked || !!savedMilestones?.[ms.key]}
                aria-label={`Milestone title ${mi + 1}`}
              />
              <input
                type="date"
                className="aic-dms__deadline aic-node__input"
                max={groupDeadline ? groupDeadline.slice(0, 10) : undefined}
                value={ms.deadline}
                onChange={(e) =>
                  onPatchMilestone(ms.key, { deadline: e.target.value })
                }
                disabled={editingLocked || !!savedMilestones?.[ms.key]}
                aria-label={`Milestone deadline ${mi + 1}`}
              />
            </header>

            {ms.reason && (
              <p className="aic-dms__reason">
                <span className="aic-dms__reason-label">{REASON_LABEL}</span>
                <span className="aic-dms__reason-text">{ms.reason}</span>
              </p>
            )}

            <ul className="aic-dms__tasks">
              {ms.tasks.map((t) => {
                const taskSaved = !!savedTasks?.[JSON.stringify([ms.key, t.key])];
                const taskLocked = editingLocked || taskSaved || t.included === false;
                return (
                  <li className="aic-dtask aic-dtask--edit" key={t.key}>
                    <div className="aic-dtask__row">
                      <label className="aic-node__check">
                        <input
                          type="checkbox"
                          checked={t.included !== false}
                          disabled={editingLocked || resuming}
                          onChange={(event) =>
                            onPatchTask(ms.key, t.key, {
                              included: event.target.checked,
                            })
                          }
                          aria-label={`Select task ${t.title}`}
                        />
                        <span className="material-symbols-outlined">
                          {t.included !== false
                            ? "check_box"
                            : "check_box_outline_blank"}
                        </span>
                      </label>
                      <input
                        className="aic-dtask__title aic-node__input"
                        value={t.title}
                        onChange={(e) =>
                          onPatchTask(ms.key, t.key, { title: e.target.value })
                        }
                        disabled={taskLocked}
                        aria-label={`Task title ${t.title}`}
                      />
                      {t.domainName && (
                        <span className="aic-chip aic-chip--task">{t.domainName}</span>
                      )}
                    </div>

                    <div className="aic-dtask__fields">
                      <label className="aic-field">
                        <span className="aic-field__label">Minutes</span>
                        <input
                          type="number"
                          min={MIN_ESTIMATED_MINUTES}
                          step={15}
                          className="aic-node__input"
                          value={t.estimatedMinutes}
                          onChange={(e) =>
                            onPatchTask(ms.key, t.key, {
                              estimatedMinutes: e.target.value,
                            })
                          }
                          disabled={taskLocked}
                        />
                      </label>

                      <label className="aic-field">
                        <span className="aic-field__label">Assignee</span>
                        <select
                          className="aic-node__input"
                          value={t.assigneeId ?? ""}
                          onChange={(e) =>
                            onPatchTask(ms.key, t.key, {
                              assigneeId: e.target.value || null,
                            })
                          }
                          disabled={taskLocked}
                          aria-label={`Assignee for ${t.title}`}
                        >
                          <option value="">Unassigned</option>
                          {t.assigneeId &&
                            !assignable.some((m) => m.userId === t.assigneeId) && (
                              <option value={t.assigneeId}>
                                Member has left the group
                              </option>
                            )}
                          {assignable.map((m) => {
                            const isSuggested =
                              t.suggestedAssigneeId === m.userId &&
                              t.assigneeId === m.userId;
                            const role = (m.role ?? "").toLowerCase();
                            const roleLabel =
                              role === "leader" ? "Leader" : "Member";
                            return (
                              <option key={m.userId} value={m.userId}>
                                {m.fullName} · {roleLabel}
                                {isSuggested ? " · AI pick" : ""}
                              </option>
                            );
                          })}
                        </select>
                      </label>

                      {t.suggestedAssigneeId &&
                        t.assigneeId !== t.suggestedAssigneeId && (
                          <button
                            type="button"
                            className="aic-btn aic-btn--tiny"
                            onClick={() =>
                              onPatchTask(ms.key, t.key, {
                                assigneeId: t.suggestedAssigneeId,
                              })
                            }
                            disabled={taskLocked}
                            title="Use the assignee suggested by AI"
                          >
                            <span className="material-symbols-outlined">
                              auto_awesome
                            </span>
                            Using the AI's plan
                          </button>
                        )}
                    </div>

                    {t.assigneeReason && (
                      <p className="aic-dms__reason aic-dms__reason--assignee">
                        <span className="aic-dms__reason-label">{REASON_LABEL}</span>
                        <span className="aic-dms__reason-text">
                          {t.assigneeReason}
                        </span>
                      </p>
                    )}

                    {t.subtasks.length > 0 && (
                      <ul className="aic-dsubs">
                        {t.subtasks.map((st, si) => (
                          <li className="aic-dsub" key={si}>
                            <span className="aic-dsub__title">{st.title}</span>
                            <span className="aic-dsub__min">
                              {fmtMinutes(Number(st.estimatedMinutes) || 0)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {error && (
          <div className="aic-bubble aic-bubble--error" role="alert">
            <p className="aic-bubble__text">{error}</p>
          </div>
        )}

        {busyConflict && (
          <div className="aic-warn">
            <span className="material-symbols-outlined">warning</span>
            <div>
              <p className="aic-warn__line">
                "{busyConflict.title}" clashes with the assignee's schedule. You
                can change the assignee in the draft, or confirm it anyway.
              </p>
              <button
                type="button"
                className="aic-btn aic-btn--tiny aic-btn--primary"
                onClick={onConfirmConflicts}
                disabled={applying || readOnly}
              >
                Assign anyway
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ---------- Nút Lưu ---------- */}
      {!draft.applied && (
        <div className="aic-draft__actions">
          <span className="aic-draft__meta">
            {selected.length} milestones · {taskCount} tasks · {subtaskCount} subtasks
            {unassigned > 0 && ` · ${unassigned} unassigned tasks`}
          </span>
          <button
            type="button"
            className="aic-btn aic-btn--primary"
            onClick={onApply}
            disabled={applying || readOnly || taskCount === 0 || !!busyConflict}
          >
            <span className="material-symbols-outlined">
              {applying ? "hourglass_top" : "check"}
            </span>
            {applying
              ? "Saving…"
              : resuming
                ? "Save the remaining changes"
                : `Save ${taskCount} tasks to the group`}
          </button>
          {!resuming && (
            <button
              type="button"
              className="aic-btn aic-btn--ghost"
              onClick={onRestore}
              disabled={editingLocked}
            >
              <span className="material-symbols-outlined">undo</span>
              Restore the AI plan
            </button>
          )}
        </div>
      )}

      {draft.applied && (
        <div className="aic-draft__actions">
          <Link to={groupPath} className="aic-btn aic-btn--secondary">
            View all group tasks
          </Link>
        </div>
      )}
    </section>
  );
});
