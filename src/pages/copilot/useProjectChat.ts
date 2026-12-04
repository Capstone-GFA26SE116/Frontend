/* ============================================================
 * useProjectChat — hook dùng chung cho màn chat AI
 * ------------------------------------------------------------
 * Gộp toàn bộ state + logic của màn chat AI 3 cột vào 1 hook
 * để dùng lại ở 2 nơi:
 *
 *   1. `/copilot`                    → CopilotPage
 *   2. `/projects/:projectId/chat`   → ProjectChatPage
 *
 * Nội dung hook gồm:
 *   - State cột giữa: messages, draft, applied, lỗi AI, kết quả xếp lịch
 *   - State cột phải: cây milestone › task › subtask
 *   - Handler: gửi tin, lập kế hoạch, apply, apply-and-schedule, xếp lịch lại,
 *     thêm/sửa/xoá node, đánh dấu xong, tạo task cố định
 *
 * Spec: `ui-man-chat-ai.md` (BE gửi FE).
 * Class prefix của giao diện: `.aic-*` (dùng chung với trang /copilot).
 * ============================================================ */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyAndScheduleProjectBreakdown,
  applyProjectBreakdown,
  createMilestone,
  createProject,
  createSubtask,
  createTask,
  deleteMilestone,
  deleteSubtask,
  deleteTask,
  getProject,
  getProjectChat,
  listMilestones,
  listProjectConversations,
  listSubtasks,
  listTasks,
  proposeSchedule,
  sendProjectChatMessage,
  sendProjectChatMessageWithFiles,
  startProjectConversation,
  updateMilestone,
  updateSubtask,
  updateTask,
  type CreateTaskRequest,
  type AppliedScheduleDto,
  type AppliedProjectBreakdownDto,
  type EditedProjectMilestone,
  type MilestoneDto,
  type ProjectChatDto,
  type ProjectChatMessageDto,
  type ProjectDraftDto,
  type ProjectDto,
  type SubtaskDto,
  type TaskDto,
} from "../../lib/api-client";
import { validateNotAfter, validateNotPast } from "../../lib/date-validation";
import { validateEstimatedMinutes } from "../../lib/minutes-validation";
import { useCenterToast } from "../../components/useCenterToast";
import {
  classifyChatError,
  deriveScreenState,
  scheduleErrorHint,
  type ChatErrorKind,
  type ChatScreenState,
} from "./ai-chat-logic";
import type { PendingFile } from "./ChatFrame";

export interface UseProjectChatOptions {
  /**
   * Dự án đang mở (dùng cho trang trong project).
   *
   * - `null` → trang `/copilot`: chưa chọn dự án nào, chờ user bấm ở cột trái.
   * - có id → trang `/projects/:id/chat`: tự mở (hoặc tạo) chat của dự án.
   */
  initialProjectId?: string | null;
  initialConversationId?: string | null;
}

export interface ProjectChatHandlers {
  onSend: () => void;
  onPlan: () => void;
  onApplyAndSchedule: (messageId: string) => void;
  onApplyOnly: (messageId: string, milestones?: EditedProjectMilestone[]) => void;
  onCreateFixedTask: (reminder: string) => void;
  onRetry: () => void;
  onRetrySchedule: () => void;
  onAddMilestone: (name: string) => Promise<boolean>;
  onAddTask: (milestoneId: string, task: CreateTaskRequest) => Promise<boolean>;
  onAddSubtask: (taskId: string, title: string, minutes: number) => Promise<boolean>;
  onRenameMilestone: (milestoneId: string, name: string) => Promise<boolean>;
  onRenameTask: (taskId: string, title: string) => Promise<boolean>;
  onRenameSubtask: (subtaskId: string, title: string) => Promise<boolean>;
  onDeleteMilestone: (milestoneId: string) => Promise<boolean>;
  onDeleteTask: (taskId: string) => Promise<boolean>;
  onDeleteSubtask: (subtaskId: string) => Promise<boolean>;
  onToggleTaskDone: (task: TaskDto) => void;
}

export function useProjectChat(options: UseProjectChatOptions = {}) {
  const { initialProjectId = null, initialConversationId = null } = options;
  const [toasts, toast] = useCenterToast();

  /* ===========================================================
   * State — cột giữa
   * =========================================================== */
  /** Conversation đang mở. */
  const [conversationId, setConversationId] = useState<string | null>(null);
  /** Load the project tree even when its AI conversation is unavailable. */
  const [projectId, setProjectId] = useState<string | null>(initialProjectId);
  const [messages, setMessages] = useState<ProjectChatMessageDto[]>([]);
  const [draftText, setDraftText] = useState("");
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [documentIds, setDocumentIds] = useState<string[]>([]);
  const lastSendMode = useRef<"discuss" | "plan">("discuss");
  const [waiting, setWaiting] = useState(false);
  const creatingConversation = useRef(false);
  const [applying, setApplying] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  /**
   * Loại lỗi AI theo spec mục 7 — dùng để rẽ nhánh UI:
   *   - `plan_locked`  → ẩn nút "Lên kế hoạch", hiện thẻ nâng cấp gói
   *   - `quota`        → toast hết lượt AI (sửa tay ở cột phải vẫn dùng được)
   *   - `ai_busy`      → bong bóng lỗi + nút "Thử lại" (không bị trừ lượt)
   *   - `stale_draft`  → tải lại chat
   */
  const [aiErrorKind, setAiErrorKind] = useState<ChatErrorKind | null>(null);
  const [scheduleResult, setScheduleResult] = useState<AppliedScheduleDto | null>(
    null,
  );
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  /**
   * ID các việc **mới tạo** trong lần apply gần nhất (spec mục 5).
   *
   * Khi `apply-and-schedule` trả `schedule_error` → việc đã tạo nhưng chưa xếp
   * được lịch. Nút "Xếp lịch" gọi `POST /schedule/propose` với đúng danh sách
   * này — **gửi tất cả trong 1 request** (tránh trùng giờ do gọi AI riêng cho
   * từng task).
   */
  const [newTaskIds, setNewTaskIds] = useState<string[]>([]);
  const [savedDraft, setSavedDraft] = useState<{
    messageId: string;
    result: AppliedProjectBreakdownDto;
  } | null>(null);
  /** Đang gọi `POST /schedule/propose` (nút "Xếp lịch" sau khi lỗi xếp lịch). */
  const [scheduleBusy, setScheduleBusy] = useState(false);
  /** Bản nháp hiện tại (dùng cho cột phải + trạng thái màn hình). */
  const [latestDraft, setLatestDraft] = useState<ProjectDraftDto | null>(null);
  /** Chat đã apply hay chưa. */
  const [applied, setApplied] = useState(false);

  /* ===========================================================
   * State — cột phải
   * =========================================================== */
  const [project, setProject] = useState<ProjectDto | null>(null);
  const [milestones, setMilestones] = useState<MilestoneDto[]>([]);
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  const [subtasksByTaskId, setSubtasksByTaskId] = useState<
    Map<string, SubtaskDto[]>
  >(new Map());
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);

  /* ===========================================================
   * State — modal tạo dự án (chỉ dùng ở trang /copilot)
   * =========================================================== */
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDeadline, setNewProjectDeadline] = useState("");
  const [newProjectError, setNewProjectError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  /**
   * Bộ đếm để cột trái tải lại danh sách chat.
   *
   * Tăng sau mỗi lần apply / tạo dự án → lịch sử chat hiện mới nhất.
   */
  const [refreshKey, setRefreshKey] = useState(0);

  /* ===========================================================
   * Trạng thái màn hình
   * =========================================================== */
  const screenState: ChatScreenState = deriveScreenState({
    hasDraft: !!latestDraft && latestDraft.applied !== true,
    applied,
    busy: waiting,
    applying,
  });

  /* ===========================================================
   * Helpers
   * =========================================================== */

  /** Load lịch sử + draft của 1 conversation. */
  const openConversationById = useCallback(
    async (cid: string) => {
      setWaiting(true);
      setAiError(null);
      const res = await getProjectChat(cid);
      setWaiting(false);
      if (!res.ok) {
        setAiError(res.error ?? "Could not load the chat.");
        return;
      }
      const data: ProjectChatDto = res.data;
      if (initialProjectId && data.project_id !== initialProjectId) {
        toast.error("This chat belongs to another project.");
        return;
      }
      setConversationId(data.conversation_id);
      setProjectId(data.project_id);
      const latest = data.latest_draft;
      const savedLatest = data.applied || latest?.applied ||
        data.messages?.some((message) => message.id === latest?.message_id && message.applied);
      setMessages((data.messages ?? []).map((message) => {
        const isSaved = message.applied || message.draft?.applied ||
          (savedLatest && message.id === latest?.message_id);
        return isSaved && message.draft
          ? { ...message, applied: true, draft: { ...message.draft, applied: true } }
          : message;
      }));
      setLatestDraft(latest && savedLatest ? { ...latest, applied: true } : latest);
      setApplied(data.applied === true);
      setScheduleResult(null);
      setScheduleError(null);
    },
    [initialProjectId, toast],
  );

  /**
   * Mở chat của 1 dự án.
   *
   * Mỗi dự án đúng 1 cuộc chat → dự án chưa có chat thì gọi
   * `POST /chat/projects/{project_id}/conversations` để tạo.
   */
  const openProject = useCallback(
    async (pid: string) => {
      setWaiting(true);
      setAiError(null);
      const listRes = await listProjectConversations(pid);
      if (!listRes.ok) {
        setWaiting(false);
        setAiError(listRes.error ?? "Could not load the chat list.");
        return;
      }
      const first = listRes.data?.[0];
      if (first) {
        setWaiting(false);
        await openConversationById(first.conversation_id);
        return;
      }
      // Chưa có chat → tạo mới.
      const createRes = await startProjectConversation(pid);
      setWaiting(false);
      if (!createRes.ok) {
        setAiError(createRes.error ?? "Could not open the chat.");
        return;
      }
      await openConversationById(createRes.data.conversation_id);
    },
    [openConversationById],
  );

  async function createConversation() {
    if (!projectId || waiting || applying || creatingConversation.current) return false;
    creatingConversation.current = true;
    setWaiting(true);
    try {
      const result = await startProjectConversation(projectId);
      if (!result.ok) {
        toast.error(result.error ?? "Could not create the conversation.");
        return false;
      }
      setConversationId(result.data.conversation_id);
      setMessages([]);
      setDraftText("");
      setFiles([]);
      setDocumentIds([]);
      setLatestDraft(null);
      setApplied(false);
      setSavedDraft(null);
      setNewTaskIds([]);
      setAiError(null);
      setAiErrorKind(null);
      setScheduleResult(null);
      setScheduleError(null);
      setRefreshKey((key) => key + 1);
      return true;
    } finally {
      creatingConversation.current = false;
      setWaiting(false);
    }
  }

  /** Load cây cột mốc › việc › việc con của dự án. */
  const loadTree = useCallback(async (pid: string) => {
    setTreeLoading(true);
    setTreeError(null);

    const [projRes, msRes, taskRes] = await Promise.all([
      getProject(pid),
      listMilestones(pid),
      listTasks(pid),
    ]);

    if (projRes.ok) setProject(projRes.data);
    if (msRes.ok) setMilestones(msRes.data ?? []);
    else setTreeError(msRes.error ?? "Could not load the milestones.");
    if (taskRes.ok) setTasks(taskRes.data ?? []);
    else setTreeError(taskRes.error ?? "Could not load the task list.");

    // Việc con: gọi song song theo từng task.
    const allTasks = taskRes.ok ? (taskRes.data ?? []) : [];
    const subLists = await Promise.all(
      allTasks.map((t) => listSubtasks(t.id).catch(() => null)),
    );
    const map = new Map<string, SubtaskDto[]>();
    allTasks.forEach((t, i) => {
      const r = subLists[i];
      map.set(t.id, r && r.ok ? (r.data ?? []) : []);
    });

    setSubtasksByTaskId(map);
    setTreeLoading(false);
  }, []);

  /* Load cây khi đổi dự án. */
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    // setState chỉ chạy SAU await → không vi phạm
    // react-hooks/set-state-in-effect.
    void (async () => {
      await loadTree(projectId);
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, loadTree]);

  /**
   * Mở chat của dự án khi vào trang `/projects/:id/chat`.
   *
   * Chạy 1 lần cho mỗi projectId (dùng ref để không mở lại khi user đổi
   * conversation trong cùng dự án).
   */
  const openedProjectRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialProjectId) return;
    if (openedProjectRef.current === initialProjectId) return;
    openedProjectRef.current = initialProjectId;
    void (async () => {
      if (initialConversationId) await openConversationById(initialConversationId);
      else await openProject(initialProjectId);
    })();
  }, [initialConversationId, initialProjectId, openConversationById, openProject]);

  /* ===========================================================
   * Gửi tin
   * =========================================================== */

  /**
   * Xử lý lỗi theo spec mục 7.
   *
   * - `plan_locked` → set cờ khoá gói (ẩn nút "Lên kế hoạch")
   * - `quota`       → toast "hết lượt AI"
   * - `stale_draft` → tải lại cuộc chat + toast ngắn
   * - `ai_busy`     → bong bóng lỗi + nút "Thử lại"
   */
  function handleChatError(res: {
    error?: string;
    status?: number;
    errorCode?: string;
  }) {
    const info = classifyChatError(res.status, res.errorCode);
    setAiErrorKind(info.kind);

    switch (info.kind) {
      case "plan_locked":
        setAiError(null);
        break;
      case "quota":
        setAiError(null);
        toast.error(info.message);
        break;
      case "stale_draft":
        setAiError(null);
        toast.info(info.message);
        if (conversationId) void openConversationById(conversationId);
        break;
      case "ai_busy":
      default:
        setAiError(res.error ?? info.message);
        break;
    }
  }

  async function sendTurn(mode: "discuss" | "plan") {
    if (!conversationId || waiting || applying) return;
    const text = draftText.trim();
    if (mode === "discuss" && !text && !files.length && !documentIds.length) return;
    lastSendMode.current = mode;
    setWaiting(true);
    setAiError(null);
    setAiErrorKind(null);

    const res =
      files.length > 0
        ? await sendProjectChatMessageWithFiles(
            conversationId,
            text,
            files.map((f) => f.file),
            mode,
            documentIds,
          )
        : await sendProjectChatMessage(conversationId, text, mode, documentIds);

    setWaiting(false);

    if (!res.ok) {
      handleChatError(res);
      return;
    }

    setDraftText("");
    setFiles([]);
    setDocumentIds([]);
    setMessages((prev) => [
      ...prev,
      res.data.user_message,
      res.data.ai_message,
    ]);
    if (res.data.ai_message.draft) {
      setLatestDraft(res.data.ai_message.draft);
    }
    setRefreshKey((k) => k + 1);
  }

  /** Thử lại sau lỗi AI. */
  function handleRetry() {
    setAiError(null);
    setAiErrorKind(null);
    if (!conversationId && initialProjectId) {
      if (initialConversationId) void openConversationById(initialConversationId);
      else void openProject(initialProjectId);
      return;
    }
    void sendTurn(lastSendMode.current);
  }

  /**
   * Nút "Tạo task cố định" ở phần `reminders` của thẻ kế hoạch (spec mục 3.3).
   *
   * Reminder là 1 chuỗi (VD: "Họp kickoff dự án — 10:00"). Ta tạo 1 task cố định
   * (fixedStart/fixedEnd) trong project hiện tại, ghim vào khung giờ đầu tiên của
   * ngày làm việc kế tiếp.
   */
  async function handleCreateFixedTask(reminder: string) {
    if (!projectId) return;
    const title = reminder.trim() || "Fixed meeting";
    // Gom giờ nếu reminder có dạng "... 10:00" hoặc "... 10:00-11:00".
    const hhmm = reminder.match(/(\d{1,2}):(\d{2})/);
    const startHour = hhmm ? Number(hhmm[1]) : 9;
    const startMinute = hhmm ? Number(hhmm[2]) : 0;
    const durationMin = 60;

    const base = new Date();
    base.setHours(startHour, startMinute, 0, 0);
    if (base.getTime() <= Date.now()) base.setDate(base.getDate() + 1);
    const end = new Date(base.getTime() + durationMin * 60_000);

    const res = await createTask(projectId, {
      title,
      taskType: "Meeting",
      fixedStart: base.toISOString(),
      fixedEnd: end.toISOString(),
      estimatedMinutes: durationMin,
    });
    if (!res.ok) {
      toast.error(res.error ?? "Could not create the fixed task.");
      return;
    }
    setTasks((prev) => [...prev, res.data]);
    toast.success("Fixed task created.");
  }

  /* ===========================================================
   * Áp dụng
   * =========================================================== */
  function markDraftSaved(messageId: string) {
    setApplied(true);
    setLatestDraft((draft) => draft?.message_id === messageId ? { ...draft, applied: true } : draft);
    setMessages((items) => items.map((message) =>
      message.id === messageId && message.draft
        ? { ...message, applied: true, draft: { ...message.draft, applied: true } }
        : message,
    ));
  }

  async function handleApplyAndSchedule(messageId: string) {
    if (!conversationId) return;
    const draftMinutesError = getDraftMinutesError();
    if (draftMinutesError) {
      toast.error(draftMinutesError);
      return;
    }
    const draftDeadlineError = getDraftDeadlineError();
    if (draftDeadlineError) {
      toast.error(draftDeadlineError);
      return;
    }
    setApplying(true);
    setScheduleError(null);

    const res = await applyAndScheduleProjectBreakdown(
      conversationId,
      messageId,
    );
    setApplying(false);

    if (!res.ok) {
      if (res.status === 409) {
        toast.error("This draft was already applied or is no longer the latest.");
        await openConversationById(conversationId);
        return;
      }
      toast.error(res.error ?? "Could not apply the draft.");
      return;
    }

    markDraftSaved(messageId);

    // Gom ID các việc vừa tạo → dùng cho nút "Xếp lịch" khi xếp lịch lỗi.
    const createdIds = (res.data.applied?.milestones ?? []).flatMap((m) =>
      (m.tasks ?? []).map((t) => t.id),
    );
    setNewTaskIds(createdIds);

    if (res.data.schedule) {
      setScheduleResult(res.data.schedule);
      setScheduleError(null);
      toast.success("Tasks created and scheduled successfully.");
    } else if (res.data.schedule_error) {
      setScheduleError(res.data.schedule_error);
      setScheduleResult(null);
      // ⚠️ Việc ĐÃ tạo thành công — chỉ phần xếp lịch chưa được (spec mục 5).
      toast.info(
        scheduleErrorHint(res.data.schedule_error).title,
        scheduleErrorHint(res.data.schedule_error).hint,
      );
    }

    // Việc đã tạo → tải lại cây bên phải.
    if (projectId) void loadTree(projectId);
    await openConversationById(conversationId);
    setRefreshKey((k) => k + 1);
  }

  /**
   * Nút "Xếp lịch" sau khi `apply-and-schedule` trả `schedule_error` (spec mục 5).
   *
   * Gọi `POST /schedule/propose` với **toàn bộ** việc mới trong **1 request**
   * → AI xếp cùng lúc nên không trùng giờ.
   */
  async function handleRetrySchedule() {
    if (newTaskIds.length === 0) return;
    setScheduleBusy(true);
    const res = await proposeSchedule({
      task_ids: newTaskIds,
      language: "vi",
    });
    setScheduleBusy(false);

    if (!res.ok) {
      toast.error(res.error ?? "Could not schedule.");
      return;
    }
    setScheduleError(null);
    setScheduleResult({
      proposal_id: res.data.proposal_id ?? null,
      is_feasible: res.data.is_feasible ?? true,
      missing_minutes: res.data.missing_minutes ?? 0,
      explanation: res.data.explanation ?? null,
      slots: res.data.slots ?? [],
      warnings: res.data.warnings ?? [],
    });
    toast.success("Scheduled successfully.");
  }

  async function handleApplyOnly(messageId: string, edits?: EditedProjectMilestone[]) {
    if (!conversationId || waiting || applying) return;
    const draftMinutesError = getDraftMinutesError();
    if (draftMinutesError) {
      toast.error(draftMinutesError);
      return;
    }
    const draftDeadlineError = getDraftDeadlineError();
    if (draftDeadlineError) {
      toast.error(draftDeadlineError);
      return;
    }
    // Bản sửa tay cũng phải đạt tối thiểu 10 phút.
    if (edits) {
      for (const m of edits) {
        for (const t of m.tasks ?? []) {
          const err = validateEstimatedMinutes(
            "Duration (minutes)",
            t.estimated_minutes,
          );
          if (err) {
            toast.error(err);
            return;
          }
          for (const s of t.subtasks ?? []) {
            const subErr = validateEstimatedMinutes(
              "Duration (minutes)",
              s.estimated_minutes,
            );
            if (subErr) {
              toast.error(subErr);
              return;
            }
          }
        }
      }
    }
    setApplying(true);
    setScheduleError(null);

    const res = await applyProjectBreakdown(conversationId, messageId, edits);
    setApplying(false);

    if (!res.ok) {
      if (res.status === 409) {
        toast.error("This draft was already applied or is no longer the latest.");
        await openConversationById(conversationId);
        return;
      }
      toast.error(res.error ?? "Could not apply the draft.");
      return;
    }

    markDraftSaved(messageId);
    setSavedDraft({ messageId, result: res.data });

    // Gom ID việc mới (để nút "Xếp lịch" dùng được sau nếu cần).
    setNewTaskIds(
      (res.data.milestones ?? []).flatMap((m) =>
        (m.tasks ?? []).map((t) => t.id),
      ),
    );

    // Milestone được giao vào cột mốc cũ → toast.
    for (const ms of res.data.milestones ?? []) {
      if (ms.reused) {
        toast.success(`Added to milestone ${ms.title}.`);
      }
    }

    if (projectId) void loadTree(projectId);
    await openConversationById(conversationId);
    setRefreshKey((k) => k + 1);
    const count = res.data.milestones.flatMap((m) => m.tasks).length;
    toast.success(count ? `Saved ${count} tasks in the project.` : "No new tasks to save.");
  }

  /* ===========================================================
   * Cột phải — thêm / sửa / xoá
   * =========================================================== */
  async function handleAddMilestone(name: string) {
    if (!projectId) return false;
    const orderIndex =
      milestones.reduce((m, x) => Math.max(m, x.orderIndex ?? 0), 0) + 1;
    const res = await createMilestone(projectId, {
      name,
      orderIndex,
    });
    if (!res.ok) {
      toast.error(res.error ?? "Could not create the milestone.");
      return false;
    }
    setMilestones((prev) => [...prev, res.data]);
    toast.success("Milestone added.");
    return true;
  }

  async function handleAddTask(milestoneId: string, task: CreateTaskRequest) {
    if (!projectId) return false;
    const res = await createTask(projectId, {
      ...task,
      milestoneId,
    });
    if (!res.ok) {
      toast.error(res.error ?? "Could not create the task.");
      return false;
    }
    setTasks((prev) => [...prev, res.data]);
    return true;
  }

  async function handleAddSubtask(taskId: string, title: string, estimatedMinutes: number) {
    const current = await listSubtasks(taskId);
    if (!current.ok) {
      toast.error(current.error ?? "Could not load the subtask list.");
      return false;
    }
    const orderIndex = current.data.reduce((max, subtask) => Math.max(max, subtask.orderIndex), 0) + 1;
    const res = await createSubtask(taskId, {
      title,
      estimatedMinutes,
      orderIndex,
    });
    if (!res.ok) {
      toast.error(res.error ?? "Could not create the subtask.");
      return false;
    }
    setSubtasksByTaskId((prev) => {
      const next = new Map(prev);
      next.set(taskId, [...current.data, res.data]);
      return next;
    });
    return true;
  }

  async function handleRenameMilestone(milestoneId: string, name: string) {
    const ms = milestones.find((m) => m.id === milestoneId);
    if (!ms) return false;
    // ⚠️ PUT /api/milestones/{id} thay thế toàn bộ entity → gửi đủ mọi trường.
    const res = await updateMilestone(milestoneId, {
      name,
      orderIndex: ms.orderIndex,
      dueDate: ms.dueDate,
      status: ms.status,
      revisionCount: ms.revisionCount,
    });
    if (!res.ok) {
      toast.error(res.error ?? "Could not edit the milestone.");
      return false;
    }
    setMilestones((prev) =>
      prev.map((m) => (m.id === milestoneId ? res.data : m)),
    );
    return true;
  }

  async function handleRenameTask(taskId: string, title: string) {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return false;
    // ⚠️ PUT /api/tasks/{id} thay thế toàn bộ entity → phải gửi đủ mọi trường,
    // nếu không sẽ mất `aiEstimatedMinutes` (ước lượng của AI) và làm hệ thống
    // học thói quen sai (spec ui-man-chat-ai.md mục 4.3).
    const res = await updateTask(taskId, {
      title,
      description: task.description,
      taskType: task.taskType,
      domainId: task.domainId,
      milestoneId: task.milestoneId,
      deadline: task.deadline,
      estimatedMinutes: task.estimatedMinutes,
      aiEstimatedMinutes: task.aiEstimatedMinutes,
      fixedStart: task.fixedStart,
      fixedEnd: task.fixedEnd,
      status: task.status,
    });
    if (!res.ok) {
      toast.error(res.error ?? "Could not edit the task.");
      return false;
    }
    setTasks((prev) => prev.map((t) => (t.id === taskId ? res.data : t)));
    return true;
  }

  async function handleRenameSubtask(subtaskId: string, title: string) {
    const current = Array.from(subtasksByTaskId.values())
      .flat()
      .find((s) => s.id === subtaskId);
    if (!current) return false;
    // ⚠️ PUT /api/subtasks/{id} cũng thay thế toàn bộ → gửi đủ trường.
    const res = await updateSubtask(subtaskId, {
      title,
      estimatedMinutes: current.estimatedMinutes,
      orderIndex: current.orderIndex,
      status: current.status,
    });
    if (!res.ok) {
      toast.error(res.error ?? "Could not edit the subtask.");
      return false;
    }
    setSubtasksByTaskId((prev) => {
      const next = new Map(prev);
      for (const [k, list] of next) {
        next.set(
          k,
          list.map((s) => (s.id === subtaskId ? res.data : s)),
        );
      }
      return next;
    });
    return true;
  }

  async function handleDeleteMilestone(milestoneId: string) {
    const res = await deleteMilestone(milestoneId);
    if (!res.ok) {
      toast.error(res.error ?? "Could not delete the milestone.");
      return false;
    }
    setMilestones((prev) => prev.filter((m) => m.id !== milestoneId));
    setTasks((prev) => prev.map((task) => task.milestoneId === milestoneId ? { ...task, milestoneId: null } : task));
    return true;
  }

  async function handleDeleteTask(taskId: string) {
    const res = await deleteTask(taskId);
    if (!res.ok) {
      toast.error(res.error ?? "Could not delete the task.");
      return false;
    }
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    return true;
  }

  async function handleDeleteSubtask(subtaskId: string) {
    const res = await deleteSubtask(subtaskId);
    if (!res.ok) {
      toast.error(res.error ?? "Could not delete the subtask.");
      return false;
    }
    setSubtasksByTaskId((prev) => {
      const next = new Map(prev);
      for (const [k, list] of next) {
        next.set(k, list.filter((s) => s.id !== subtaskId));
      }
      return next;
    });
    return true;
  }

  async function handleToggleTaskDone(task: TaskDto) {
    const nextStatus = task.status === "Done" ? "ToDo" : "Done";
    // ⚠️ PUT thay thế toàn bộ entity → gửi đủ trường, chỉ đổi `status`.
    const res = await updateTask(task.id, {
      title: task.title,
      description: task.description,
      taskType: task.taskType,
      domainId: task.domainId,
      milestoneId: task.milestoneId,
      deadline: task.deadline,
      estimatedMinutes: task.estimatedMinutes,
      aiEstimatedMinutes: task.aiEstimatedMinutes,
      fixedStart: task.fixedStart,
      fixedEnd: task.fixedEnd,
      status: nextStatus,
    });
    if (!res.ok) {
      toast.error(res.error ?? "Could not update the task.");
      return;
    }
    setTasks((prev) => prev.map((t) => (t.id === task.id ? res.data : t)));
  }

  /* ===========================================================
   * Tạo dự án mới (chỉ dùng ở trang /copilot)
   * =========================================================== */
  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    const name = newProjectName.trim();
    if (!name) {
      setNewProjectError("Please enter a project name.");
      return;
    }
    // Hạn chót phải ở tương lai (không nhận ngày quá khứ).
    const dateError = validateNotPast("Due date", newProjectDeadline);
    if (dateError) {
      setNewProjectError(dateError);
      return;
    }
    setCreating(true);
    setNewProjectError(null);

    const res = await createProject({
      name,
      description: "",
      startDate: new Date().toISOString(),
      deadline: newProjectDeadline
        ? new Date(newProjectDeadline).toISOString()
        : new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
      clientId: null,
    });
    setCreating(false);

    if (!res.ok) {
      setNewProjectError(res.error ?? "Could not create the project.");
      return;
    }

    setNewProjectOpen(false);
    setNewProjectName("");
    setNewProjectDeadline("");
    // Mở chat của dự án vừa tạo.
    await openProject(res.data.id);
  }

  /* ===========================================================
   * Tên các cột mốc trong bản nháp chưa áp dụng
   * =========================================================== */
  const draftMilestoneTitles = useMemo(() => {
    if (!latestDraft || latestDraft.applied === true) return [];
    return (latestDraft.milestones ?? []).map((m) => m.title);
  }, [latestDraft]);

  /**
   * Lỗi validate số phút trong bản nháp AI (tối thiểu 10 phút / việc).
   *
   * AI có thể sinh ước lượng rất nhỏ (vd 5 phút) → chặn trước khi apply
   * để không tạo ra việc không làm nổi trong thực tế.
   *
   * ⚠️ Dùng hàm thường thay vì `useMemo`: giá trị này chỉ được đọc trong
   * các handler (không render), và React Compiler không bảo toàn được
   * memoization thủ công ở đây → lint error `preserve-manual-memoization`.
   */
  function getDraftMinutesError(): string | null {
    if (!latestDraft || latestDraft.applied === true) return null;
    for (const m of latestDraft.milestones ?? []) {
      for (const t of m.tasks ?? []) {
        const err = validateEstimatedMinutes("Duration (minutes)", t.estimated_minutes);
        if (err) return err;
        for (const s of t.subtasks ?? []) {
          const subErr = validateEstimatedMinutes(
            "Duration (minutes)",
            s.estimated_minutes,
          );
          if (subErr) return subErr;
        }
      }
    }
    return null;
  }

  /**
   * Lỗi validate hạn chót của các cột mốc trong bản nháp AI.
   *
   * Hạn chót cột mốc không được vượt quá deadline của project — chặn trước
   * khi apply để không tạo ra cột mốc trễ hạn so với project.
   *
   * ⚠️ So sánh theo NGÀY (`YYYY-MM-DD`) → không lệch do timezone.
   */
  function getDraftDeadlineError(): string | null {
    const projectDeadline = project?.deadline?.slice(0, 10) ?? null;
    if (!projectDeadline || !latestDraft || latestDraft.applied === true) return null;
    for (const m of latestDraft.milestones ?? []) {
      const err = validateNotAfter(
        "Due date",
        m.deadline,
        "project deadline",
        projectDeadline,
      );
      if (err) return `Milestone "${m.title}": ${err}`;
    }
    return null;
  }

  const handlers: ProjectChatHandlers = {
    onSend: () => void sendTurn("discuss"),
    onPlan: () => void sendTurn("plan"),
    onApplyAndSchedule: (id) => void handleApplyAndSchedule(id),
    onApplyOnly: (id, edits) => void handleApplyOnly(id, edits),
    onCreateFixedTask: (reminder) => void handleCreateFixedTask(reminder),
    onRetry: handleRetry,
    onRetrySchedule: () => void handleRetrySchedule(),
    onAddMilestone: handleAddMilestone,
    onAddTask: handleAddTask,
    onAddSubtask: handleAddSubtask,
    onRenameMilestone: handleRenameMilestone,
    onRenameTask: handleRenameTask,
    onRenameSubtask: handleRenameSubtask,
    onDeleteMilestone: handleDeleteMilestone,
    onDeleteTask: handleDeleteTask,
    onDeleteSubtask: handleDeleteSubtask,
    onToggleTaskDone: (t) => void handleToggleTaskDone(t),
  };

  return {
    /* --- cột giữa --- */
    conversationId,
    projectId,
    messages,
    draftText,
    setDraftText,
    files,
    setFiles,
    documentIds,
    setDocumentIds,
    waiting,
    applying,
    aiError,
    aiErrorKind,
    screenState,
    scheduleResult,
    scheduleError,
    scheduleBusy,
    newTaskIds,
    savedDraft,
    latestDraft,
    applied,
    hasDraft: !!latestDraft && latestDraft.applied !== true,

    /* --- cột phải --- */
    project,
    milestones,
    tasks,
    subtasksByTaskId,
    treeLoading,
    treeError,
    draftMilestoneTitles,

    /* --- modal tạo dự án --- */
    newProjectOpen,
    setNewProjectOpen,
    newProjectName,
    setNewProjectName,
    newProjectDeadline,
    setNewProjectDeadline,
    newProjectError,
    creating,
    handleCreateProject,
    refreshKey,

    /* --- toast --- */
    toasts,
    toast,

    /* --- handlers --- */
    handlers,
    openProject,
    openConversationById,
    createConversation,
    reloadProjectTree: () => projectId ? loadTree(projectId) : Promise.resolve(),
  };
}
