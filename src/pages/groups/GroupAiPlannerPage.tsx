/**
 * ===========================================================
 * Chat AI của nhóm — trang riêng `/groups/:groupId/ai`
 * ===========================================================
 *
 * Layout 3 cột FULL-SCREEN — GIỐNG HỆT Chat AI của dự án
 * (`/projects/:projectId/chat`):
 *
 *   ┌──────────────┬────────────────────────┬──────────────┐
 *   │ LỊCH SỬ CHAT │ KHUNG CHAT              │ BẢN NHÁP    │
 *   │ (trái)       │ (giữa)                 │ + VIỆC NHÓM  │
 *   └──────────────┴────────────────────────┴──────────────┘
 *
 * Dùng lại toàn bộ class `.aic-*` của `copilot.css` → giao diện
 * giống hệt màn chat AI của dự án (màu, bo góc, bong bóng, nút...).
 *
 * API (AI service — `VITE_AI_API_URL`), xem `GROUP_AI_FE.md` mục 2:
 *   GET  /groups/{groupId}/chats
 *   POST /groups/{groupId}/chats
 *   GET  /groups/chats/{chatId}
 *   POST /groups/chats/{chatId}/messages
 *   POST /groups/chats/{chatId}/messages/{messageId}/applied
 *
 * Áp dụng bản nháp → gọi **Backend** (`group-api.ts`) tạo giai đoạn / việc /
 * việc con. AI không ghi vào bảng nhóm.
 *
 * Scope class prefix: `.gai-chat` (khung) + `.aic-*` (dùng chung).
 * =========================================================== */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CenterToasts } from "../../components/Toast";
import { useCenterToast } from "../../components/useCenterToast";
import {
  createGroupChat,
  getGroupChat,
  listGroupChats,
  markGroupDraftApplied,
  sendGroupChatMessage,
  type GroupChatMessageDto,
  type GroupChatMode,
  type GroupConversationDto,
} from "../../lib/group-ai-api";
import { validateNotAfter } from "../../lib/date-validation";
import {
  createGroupMilestone,
  createGroupSubTask,
  createGroupTask,
  getGroup,
  listGroupMembers,
  listGroupMilestones,
  listGroupTasks,
  parseAssigneeBusyDetails,
  type GroupDto,
  type GroupMemberDto,
  type GroupMilestoneDto,
  type GroupTaskDto,
} from "../../lib/group-api";
import { GroupWorkPanel } from "./GroupWorkPanel";
import { toGroupAiErrorView, type GroupAiErrorView } from "./group-ai-errors";
import {
  buildApplyPlans,
  findLatestDraft,
  toEditableDraft,
  toVietnamDeadline,
  validateDraft,
  type EditableDraft,
  type EditableMilestone,
  type EditableTask,
} from "./group-ai-logic";
import {
  GroupChatFrame,
  GroupChatHistory,
  GroupDraftPanel,
  type GroupDraftPanelHandle,
} from "./group-ai-parts";
import "../copilot/copilot.css";
import "./group-ai.css";
import "./group-ai-chat.css";

type ApplyProgress = {
  draft: EditableDraft;
  milestones: Record<string, string>;
  tasks: Record<string, string>;
  subtasks: Record<string, number>;
};

export function GroupAiPlannerPage() {
  const { groupId = "" } = useParams();
  const [toasts, toast] = useCenterToast();

  /* ---------- Dữ liệu nhóm ---------- */
  const [group, setGroup] = useState<GroupDto | null>(null);
  const [members, setMembers] = useState<GroupMemberDto[]>([]);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [loadingGroup, setLoadingGroup] = useState(true);
  const [groupMilestones, setGroupMilestones] = useState<GroupMilestoneDto[]>([]);
  const [groupTasks, setGroupTasks] = useState<GroupTaskDto[]>([]);
  const [workError, setWorkError] = useState(false);
  const [loadingWork, setLoadingWork] = useState(true);
  const [workVersion, setWorkVersion] = useState(0);

  /* ---------- Chat ---------- */
  const [chats, setChats] = useState<GroupConversationDto[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<GroupChatMessageDto[]>([]);
  const [loadingChats, setLoadingChats] = useState(true);
  const [loadingChat, setLoadingChat] = useState(false);
  /** Guard chống gọi `loadChats` song song (StrictMode / remount). */
  const loadingChatsRef = useRef(false);
  /** Đã tự tạo chat khi nhóm chưa có cuộc trò chuyện nào → chống tạo trùng. */
  const autoCreatedRef = useRef(false);

  /* ---------- Gửi tin ---------- */
  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [emptyPlan, setEmptyPlan] = useState(false);
  const [thinking, setThinking] = useState(false);
  const chatBusy = useRef(false);
  const creatingChat = useRef(false);
  const [creating, setCreating] = useState(false);

  /* ---------- Bản nháp ---------- */
  const [draftOverride, setDraftOverride] = useState<EditableDraft | null>(null);
  /**
   * `message_id` của bản nháp đã được "Apply" từ khung chat → mới hiện ở
   * cột phải để chỉnh sửa. Trước đó cột phải chỉ hiện trạng thái rỗng.
   */
  const [revealedDraftId, setRevealedDraftId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [busyConflict, setBusyConflict] = useState<{
    taskKey: string;
    milestoneKey: string;
    title: string;
    assigneeId: string | null;
  } | null>(null);
  const [progress, setProgress] = useState<ApplyProgress | null>(null);
  const applyingRef = useRef(false);

  /* ---------- Lỗi ---------- */
  const [errorView, setErrorView] = useState<GroupAiErrorView | null>(null);
  /** Thao tác thử lại cho lỗi tạm thời (502/503/429). */
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null);

  /* ---------- Bố cục 3 cột (mobile) ---------- */
  const [pane, setPane] = useState<"history" | "work" | null>(null);

  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const sendRef = useRef<((mode: GroupChatMode) => Promise<void>) | null>(null);
  const skipChatLoad = useRef<string | null>(null);
  const loadChatRef = useRef<((chatId: string) => Promise<void>) | null>(null);
  /** Handle của cột phải — để cuộn tới bản nháp khi nó vừa xuất hiện. */
  const panelRef = useRef<GroupDraftPanelHandle | null>(null);

  /* ===========================================================
   * Báo lỗi
   * =========================================================== */

  const reportError = useCallback(
    (
      res: { ok: false; error: string; status?: number; errorCode?: string },
      retry?: () => void,
    ) => {
      const view = toGroupAiErrorView(res);
      setErrorView(view);
      setRetryAction(view.showRetry && retry ? () => retry : null);
    },
    [],
  );

  /* ===========================================================
   * Nhóm
   * =========================================================== */

  const loadGroup = useCallback(async () => {
    if (!groupId) return;
    setLoadingWork(true);
    const [gRes, mRes, milestoneRes, taskRes] = await Promise.all([
      getGroup(groupId),
      listGroupMembers(groupId),
      listGroupMilestones(groupId),
      listGroupTasks(groupId),
    ]);
    setLoadingGroup(false);
    setLoadingWork(false);
    if (!gRes.ok) {
      setGroupError(gRes.error);
      return;
    }
    setGroupError(null);
    setGroup(gRes.data);
    if (milestoneRes.ok) setGroupMilestones(milestoneRes.data);
    if (taskRes.ok) setGroupTasks(taskRes.data);
    setWorkError(!milestoneRes.ok || !taskRes.ok);
    if (taskRes.ok && milestoneRes.ok) setWorkVersion((version) => version + 1);
    setMembers(mRes.ok ? (mRes.data ?? []) : []);
  }, [groupId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadGroup();
  }, [loadGroup]);

  /* ===========================================================
   * Chat
   * =========================================================== */

  const loadChats = useCallback(async () => {
    if (!groupId) return;
    /*
     * ⚠️ Guard chống gọi song song: React StrictMode gọi effect 2 lần ở dev
     * → dễ tạo trùng.
     */
    if (loadingChatsRef.current) return;
    loadingChatsRef.current = true;
    setLoadingChats(true);
    const res = await listGroupChats(groupId);
    setLoadingChats(false);
    loadingChatsRef.current = false;
    if (!res.ok) {
      reportError(res);
      return;
    }
    setChats(res.data);
    setActiveChatId((prev) => prev ?? res.data[0]?.conversation_id ?? null);
  }, [groupId, reportError]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadChats();
  }, [loadChats]);

  /*
   * ⚠️ Nhóm CHƯA có cuộc trò chuyện nào → TỰ TẠO 1 cuộc chat mới ngay,
   * để user vào trang là chat đã sẵn sàng (không phải bấm "New chat").
   *
   * - Chỉ chạy khi đã nạp xong danh sách chat + nhóm KHÔNG archived.
   * - `autoCreatedRef` chống tạo trùng (StrictMode gọi effect 2 lần).
   */
  useEffect(() => {
    if (loadingChats || loadingGroup || !groupId) return;
    if (group?.status === "Archived") return;
    if (chats.length > 0) return;
    if (autoCreatedRef.current) return;

    autoCreatedRef.current = true;
    creatingChat.current = true;
    setCreating(true);
    void (async () => {
      try {
        const created = await createGroupChat(groupId);
        if (created.ok) {
          setChats((prev) => [created.data, ...prev]);
          skipChatLoad.current = created.data.conversation_id;
          setActiveChatId(created.data.conversation_id);
        } else {
          reportError(created);
          /* Cho phép thử lại ở lần render sau. */
          autoCreatedRef.current = false;
        }
      } finally {
        creatingChat.current = false;
        setCreating(false);
      }
    })();
  }, [chats.length, group?.status, groupId, loadingChats, loadingGroup, reportError]);

  const loadChat = useCallback(
    async (chatId: string) => {
      setLoadingChat(true);
      const res = await getGroupChat(chatId);
      setLoadingChat(false);
      if (!res.ok) {
        reportError(res, () => void loadChatRef.current?.(chatId));
        return;
      }
      /*
       * Sắp xếp theo `created_at` tăng dần (cũ → mới).
       *
       * ⚠️ `findLatestDraft` quét **từ cuối mảng** → thứ tự mảng PHẢI là
       * thứ tự thời gian, nếu không bản nháp mới nhất bị đẩy lên đầu.
       */
      const loaded = [...(res.data.messages ?? [])].sort((a, b) => {
        const ta = Date.parse(a.created_at ?? "");
        const tb = Date.parse(b.created_at ?? "");
        if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
        return ta - tb;
      });
      setMessages(loaded);
      const draft = findLatestDraft(loaded);
      if (draft?.message.is_applied) {
        setChats((prev) => prev.map((chat) =>
          chat.conversation_id === chatId ? { ...chat, status: "applied" } : chat
        ));
      }
      let saved: ApplyProgress | null = null;
      if (draft && !draft.message.is_applied) {
        try {
          const raw = sessionStorage.getItem(`metanoia:group-plan:${chatId}:${draft.message.message_id}`);
          saved = raw ? JSON.parse(raw) as ApplyProgress : null;
        } catch {
          // The chat can still be opened when storage is unavailable.
        }
      }
      setProgress(saved);
      setApplyError(null);
      setEmptyPlan(false);
      setBusyConflict(null);
      setDraftOverride(saved?.draft ?? null);
      /*
       * Bản nháp đã lưu vào nhóm → mở sẵn ở cột phải để xem lại.
       * Bản nháp chưa lưu → ẩn, người dùng bấm "Apply draft plan" trong
       * khung chat mới mở ra.
       */
      setRevealedDraftId(draft?.message.is_applied ? draft.message.message_id : null);
    },
    [reportError],
  );

  useEffect(() => {
    loadChatRef.current = loadChat;
  }, [loadChat]);

  useEffect(() => {
    if (!activeChatId) return;
    if (skipChatLoad.current === activeChatId) {
      skipChatLoad.current = null;
      return;
    }
    void loadChat(activeChatId);
  }, [activeChatId, loadChat]);

  /* ===========================================================
   * Bản nháp (derived + override)
   * =========================================================== */

  const latest = useMemo(() => findLatestDraft(messages), [messages]);

  const derivedDraft = useMemo<EditableDraft | null>(() => {
    if (!latest) return null;
    return toEditableDraft(
      latest.draft,
      latest.message.is_applied === true,
      latest.message.message_id,
    );
  }, [latest]);

  /**
   * Bản nháp được "Apply" từ khung chat → chính là bản nháp đang mở ở cột
   * phải để chỉnh sửa. Nếu không có thì dùng bản nháp mới nhất (fallback).
   */
  const revealedDraft = useMemo<EditableDraft | null>(() => {
    if (!revealedDraftId) return null;
    const msg = messages.find((m) => m.message_id === revealedDraftId);
    if (!msg?.draft) return null;
    return toEditableDraft(
      msg.draft,
      msg.is_applied === true,
      msg.message_id,
    );
  }, [messages, revealedDraftId]);

  const editableDraft = useMemo<EditableDraft | null>(() => {
    const base = revealedDraft ?? derivedDraft;
    if (!base) return null;
    if (draftOverride && draftOverride.messageId === base.messageId) {
      return draftOverride;
    }
    return base;
  }, [derivedDraft, draftOverride, revealedDraft]);

  /**
   * Bản nháp hiển thị ở cột phải.
   *
   * ⚠️ Chỉ hiện SAU khi người dùng bấm "Apply draft plan" trong khung chat —
   * trước đó cột phải hiện trạng thái rỗng để người dùng tự quyết định
   * khi nào mở bản nháp ra.
   */
  const panelDraft = useMemo<EditableDraft | null>(() => {
    if (!editableDraft) return null;
    if (revealedDraftId && editableDraft.messageId === revealedDraftId) {
      return editableDraft;
    }
    /* Bản nháp đã lưu vào nhóm → vẫn cho xem lại. */
    if (editableDraft.applied) return editableDraft;
    return null;
  }, [editableDraft, revealedDraftId]);

  /**
   * Brief gốc Leader đã gửi (tin `user` đầu tiên có nội dung).
   *
   * Dùng làm ngữ cảnh khi yêu cầu AI sinh kế hoạch: `mode: "plan"` với
   * `text: ""` đôi khi không đủ để AI service dựng lại cấu trúc → gửi kèm
   * brief giúp AI có đủ ngữ cảnh để dựng milestone / task / subtask.
   */
  const originalBrief = useMemo(() => {
    const userMsg = messages.find((m) => m.role === "user" && m.content?.trim());
    return userMsg?.content?.trim() ?? "";
  }, [messages]);

  /* ===========================================================
   * Tạo chat mới
   * =========================================================== */

  const handleNewChat = useCallback(async () => {
    if (!groupId || creatingChat.current) return;
    creatingChat.current = true;
    setCreating(true);
    setErrorView(null);
    try {
      const res = await createGroupChat(groupId);
      if (!res.ok) {
        reportError(res);
        return;
      }
      setChats((prev) => [res.data, ...prev]);
      setMessages([]);
      skipChatLoad.current = res.data.conversation_id;
      setActiveChatId(res.data.conversation_id);
      setProgress(null);
      setDraftText("");
      setApplyError(null);
      setEmptyPlan(false);
      setBusyConflict(null);
      setDraftOverride(null);
      setRevealedDraftId(null);
      setPane(null);
      window.setTimeout(() => composerRef.current?.focus(), 40);
    } finally {
      creatingChat.current = false;
      setCreating(false);
    }
  }, [groupId, reportError]);

  /** Mở 1 cuộc chat trong lịch sử (cột trái). */
  const handleOpenChat = useCallback((chat: GroupConversationDto) => {
    if (chatBusy.current || applyingRef.current) return;
    if (chat.conversation_id === activeChatId) return;
    setMessages([]);
    setDraftText("");
    setDraftOverride(null);
    setProgress(null);
    setEmptyPlan(false);
    setBusyConflict(null);
    setErrorView(null);
    setRevealedDraftId(null);
    setActiveChatId(chat.conversation_id);
    setPane(null);
  }, [activeChatId]);

  const handleSend = useCallback(
    async (mode: GroupChatMode, textOverride?: string) => {
      const text = (textOverride ?? draftText).trim();
      if (chatBusy.current || creatingChat.current || applyingRef.current || loadingChat || loadingChats) return;
      if (mode === "discuss" && !text) return;
      if (mode === "plan" && (!activeChatId || !originalBrief || editableDraft?.applied || progress)) return;

      chatBusy.current = true;
      setSending(true);
      setThinking(true);
      setErrorView(null);
      setApplyError(null);
      setEmptyPlan(false);
      try {
        let chatId = activeChatId;
        if (!chatId) {
          const created = await createGroupChat(groupId);
          if (!created.ok) {
            reportError(created, () => void sendRef.current?.(mode));
            return;
          }
          chatId = created.data.conversation_id;
          skipChatLoad.current = chatId;
          setChats((prev) => [created.data, ...prev]);
          setActiveChatId(chatId);
        }

        const result = await sendGroupChatMessage(chatId, {
          text: mode === "plan" && !text
      ? "Create a draft from the brief and the answers given in this conversation."
            : text,
          mode,
        });
        if (!result.ok) {
          reportError(result, () => void sendRef.current?.(mode));
          return;
        }

        const { user_message, ai_message } = result.data;
        setMessages((prev) => [...prev, user_message, ai_message]);
        if (mode === "plan") {
          setEmptyPlan(!(ai_message.draft?.milestones.length));
          /* Bản nháp mới → ẩn bản nháp cũ khỏi cột phải cho tới khi bấm Apply. */
          setRevealedDraftId(null);
          setDraftOverride(null);
        }
        /*
         * `textOverride` = yêu cầu hệ thống (VD "Create draft") → KHÔNG xoá
         * nội dung người dùng đang gõ trong ô nhập.
         */
        if (textOverride === undefined) setDraftText("");
      } finally {
        chatBusy.current = false;
        setSending(false);
        setThinking(false);
      }
    },
    [activeChatId, draftText, editableDraft?.applied, groupId, loadingChat, loadingChats, originalBrief, progress, reportError],
  );

  useEffect(() => {
    sendRef.current = handleSend;
  }, [handleSend]);

  /**
   * Nút "Create draft" dưới câu trả lời của AI.
   *
   * Gửi yêu cầu `mode: "plan"` với câu lệnh ngầm để AI dựng lại cấu trúc
   * milestone / task / subtask từ brief + các câu trả lời đã có trong chat.
   */
  const handleCreateDraft = useCallback(async () => {
    if (!activeChatId || !originalBrief) return;
    await handleSend(
      "plan",
      "Create a draft from the brief and the answers given in this conversation.",
    );
  }, [activeChatId, handleSend, originalBrief]);

  /**
   * Nút "Apply draft plan" dưới bản nháp trong khung chat.
   *
   * CHỈ mở bản nháp sang cột phải để người dùng chỉnh sửa — CHƯA lưu vào
   * nhóm. Việc lưu thật vẫn do nút "Lưu N việc vào nhóm" ở cột phải.
   */
  const handleApplyInline = useCallback((messageId: string) => {
    setRevealedDraftId(messageId);
    /*
     * Trên màn hình hẹp (<1180px) cột phải bị ẩn → phải bật pane "work"
     * để người dùng thấy bản nháp vừa mở.
     */
    if (window.matchMedia("(max-width: 1180px)").matches) {
      setPane("work");
    } else {
      setPane(null);
    }
    // Chờ render xong rồi mới cuộn tới bản nháp ở cột phải.
    window.setTimeout(() => panelRef.current?.scrollToDraft(), 60);
  }, []);

  /* ===========================================================
   * Sửa bản nháp
   * =========================================================== */

  /** Bản gốc đang mở (bản nháp được Apply) — dùng làm nền khi sửa tay. */
  const baseDraft = revealedDraft ?? derivedDraft;

  const patchMilestone = useCallback(
    (msKey: string, patch: Partial<EditableMilestone>) => {
      setDraftOverride((prev) => {
        const base = prev?.messageId === baseDraft?.messageId ? prev : baseDraft;
        if (!base) return prev;
        return {
          ...base,
          milestones: base.milestones.map((m) =>
            m.key === msKey ? { ...m, ...patch } : m,
          ),
        };
      });
    },
    [baseDraft],
  );

  const patchTask = useCallback(
    (msKey: string, taskKey: string, patch: Partial<EditableTask>) => {
      if (patch.assigneeId !== undefined && busyConflict?.milestoneKey === msKey && busyConflict.taskKey === taskKey) {
        setBusyConflict(null);
      }
      setDraftOverride((prev) => {
        const base = prev?.messageId === baseDraft?.messageId ? prev : baseDraft;
        if (!base) return prev;
        return {
          ...base,
          milestones: base.milestones.map((m) =>
            m.key !== msKey
              ? m
              : {
                  ...m,
                  tasks: m.tasks.map((t) =>
                    t.key === taskKey ? { ...t, ...patch } : t,
                  ),
                },
          ),
        };
      });
    },
    [baseDraft, busyConflict],
  );

  /** Khôi phục bản gốc của AI (bỏ các sửa tay). */
  const restoreDraft = useCallback(() => {
    setDraftOverride(null);
  }, []);

  /* ===========================================================
   * Áp dụng bản nháp → Backend
   * =========================================================== */

  const handleApply = useCallback(
    async (confirmConflicts = false) => {
      if (!editableDraft || editableDraft.applied || !activeChatId || applyingRef.current || chatBusy.current || loadingChat || group?.status === "Archived") return;

      const selectedDraft = {
        ...editableDraft,
        milestones: editableDraft.milestones
          .map((ms) => ({ ...ms, tasks: ms.tasks.filter((task) => task.included !== false) }))
          .filter((ms) => ms.tasks.length),
      };
      const problems = validateDraft(selectedDraft);
      const invalidAssignee = selectedDraft.milestones.flatMap((ms) => ms.tasks).find((task) =>
        task.assigneeId && members.length > 0 && !members.some((member) =>
          member.userId === task.assigneeId && ["leader", "member"].includes(member.role.toLowerCase())
        )
      );
      if (invalidAssignee) {
    setApplyError(`Pick someone else, or leave "${invalidAssignee.title}" unassigned.`);
        return;
      }
      if (problems.length) {
        setApplyError(problems[0]);
        return;
      }
      // Hạn chót milestone không được vượt quá deadline của nhóm.
      const groupDeadline = group?.deadline ? group.deadline.slice(0, 10) : null;
      if (groupDeadline) {
        for (const ms of selectedDraft.milestones) {
          const dueError = validateNotAfter(
            "Due date",
            ms.deadline,
            "group deadline",
            groupDeadline,
          );
          if (dueError) {
            setApplyError(`Milestone "${ms.title || "untitled"}": ${dueError}`);
            return;
          }
        }
      }

      applyingRef.current = true;
      setApplying(true);
      setApplyError(null);
      setErrorView(null);

      const journalKey = `metanoia:group-plan:${activeChatId}:${editableDraft.messageId}`;
      const saved: ApplyProgress = {
        draft: editableDraft,
        milestones: { ...progress?.milestones },
        tasks: { ...progress?.tasks },
        subtasks: { ...progress?.subtasks },
      };
      function remember() {
        setProgress({ ...saved });
        try {
          sessionStorage.setItem(journalKey, JSON.stringify(saved));
        } catch {
          // Keep retry progress in memory when storage is unavailable.
        }
      }

      function fail(res: { ok: false; error: string; status?: number; errorCode?: string }, label: string) {
        setApplyError(label);
        reportError(res);
      }

      try {
        const current = await getGroupChat(activeChatId);
        if (!current.ok) {
          fail(current, "Could not verify the draft state. Try saving again.");
          return;
        }
        const currentDraft = findLatestDraft(current.data.messages);
        if (currentDraft?.message.message_id !== editableDraft.messageId) {
          setApplyError("The draft has changed. Reopen the conversation to see the latest version.");
          return;
        }
        if (currentDraft.message.is_applied || current.data.conversation.status === "applied") {
          setDraftOverride({ ...editableDraft, applied: true });
          setChats((prev) => prev.map((chat) =>
            chat.conversation_id === activeChatId ? { ...chat, status: "applied" } : chat
          ));
          return;
        }

        const msRes = await listGroupMilestones(groupId);
        if (!msRes.ok) {
          fail(msRes, "Could not load the group milestones. Try saving again.");
          return;
        }
        let nextOrder = msRes.data.reduce((max, ms) => Math.max(max, ms.orderIndex ?? 0), 0) + 1;
        const { milestones, tasks } = buildApplyPlans(selectedDraft);

        for (const ms of milestones) {
          let milestoneId = saved.milestones[ms.key];
          if (!milestoneId) {
            const result = await createGroupMilestone(groupId, {
              name: ms.title.trim(),
              orderIndex: nextOrder++,
              dueDate: ms.deadline,
            });
            if (!result.ok) {
        fail(result, `Could not save the milestone "${ms.title}".`);
              return;
            }
            milestoneId = result.data.id;
            saved.milestones[ms.key] = milestoneId;
            remember();
          }

          for (const task of tasks.filter((item) => item.milestoneKey === ms.key)) {
            const taskKey = JSON.stringify([ms.key, task.key]);
            let taskId = saved.tasks[taskKey];
            if (!taskId) {
              const result = await createGroupTask(groupId, {
                title: task.title,
                milestoneId,
                estimatedMinutes: task.estimatedMinutes,
                deadline: toVietnamDeadline(ms.deadline),
                assigneeId: task.assigneeId,
                confirmConflicts: confirmConflicts && busyConflict?.taskKey === task.key &&
                  busyConflict.milestoneKey === ms.key ? true : undefined,
              });
              if (!result.ok) {
                if (result.status === 409 && parseAssigneeBusyDetails(result.details)) {
                  setBusyConflict({ taskKey: task.key, milestoneKey: ms.key, title: task.title, assigneeId: task.assigneeId });
                  return;
                }
        fail(result, `Could not save the task "${task.title}".`);
                return;
              }
              taskId = result.data.id;
              saved.tasks[taskKey] = taskId;
              setBusyConflict(null);
              remember();
            }

            const alreadySaved = saved.subtasks[taskKey] ?? 0;
            for (const [offset, subtask] of task.subtasks.slice(alreadySaved).entries()) {
              const result = await createGroupSubTask(taskId, {
                title: subtask.title,
                estimatedMinutes: subtask.estimatedMinutes,
              });
              if (!result.ok) {
        fail(result, `Could not save the subtask "${subtask.title}". Items that were already saved are skipped when you retry.`);
                return;
              }
              saved.subtasks[taskKey] = alreadySaved + offset + 1;
              remember();
            }
          }
        }

        const result = await markGroupDraftApplied(activeChatId, editableDraft.messageId);
        if (!result.ok && !(result.status === 409 &&
          (result.errorCode ?? result.error).trim().toLowerCase() === "already_applied")) {
        fail(result, "Some milestones were created. Retry to finish saving.");
          return;
        }

        try {
          sessionStorage.removeItem(journalKey);
        } catch {
          // The server records the applied state.
        }
        setProgress(null);
        setBusyConflict(null);
        setDraftOverride({ ...selectedDraft, applied: true });
        void loadGroup();
        setChats((prev) => prev.map((chat) => chat.conversation_id === activeChatId ? { ...chat, status: "applied" } : chat));
    toast.success("Plan saved to the group", `${milestones.length} milestones and ${tasks.length} tasks.`);
      } finally {
        applyingRef.current = false;
        setApplying(false);
      }
    },
    [activeChatId, busyConflict, editableDraft, group?.deadline, group?.status, groupId, loadingChat, loadGroup, members, progress, reportError, toast],
  );

  /* ===========================================================
   * Render
   * =========================================================== */

  const activeChat = useMemo(
    () => chats.find((c) => c.conversation_id === activeChatId) ?? null,
    [chats, activeChatId],
  );

  /** Thành viên có thể được giao việc (Leader / Member, không Viewer). */
  const assignable = useMemo(
    () =>
      members.filter((m) => {
        const role = (m.role ?? "").toLowerCase();
        return role === "leader" || role === "member";
      }),
    [members],
  );

  const isLeader = (group?.myRole ?? "").toLowerCase() === "leader";
  const archived = group?.status === "Archived";
  const pending = creating || sending || applying || loadingChat || loadingChats;
  const canDraft = !!originalBrief && !editableDraft?.applied && !progress;
  const busy = pending || thinking;

  if (loadingGroup) {
    return (
      <div className="aic-left__state" style={{ minHeight: "60vh" }}>
        <span className="material-symbols-outlined aic-spin">progress_activity</span>
        <p>Loading group…</p>
      </div>
    );
  }

  if (groupError || !group) {
    return (
      <div className="aic-left__state" style={{ minHeight: "60vh" }}>
        <span className="material-symbols-outlined">error</span>
        <p>{groupError ?? "Group not found."}</p>
        <Link to="/groups" className="aic-btn aic-btn--ghost">
          Back to the group list
        </Link>
      </div>
    );
  }

  if (!isLeader) {
    return (
      <div className="aic-left__state" style={{ minHeight: "60vh" }}>
        <span className="material-symbols-outlined">lock</span>
        <p>This group has a planning conversation with AI.</p>
      </div>
    );
  }

  return (
    <div className="aic gai-chat" data-pane={pane ?? "chat"}>
      {/* ============ TRÁI: lịch sử chat ============ */}
      <GroupChatHistory
        chats={chats}
        activeId={activeChatId}
        onOpen={handleOpenChat}
        onCreate={() => void handleNewChat()}
        creating={creating}
        disabled={archived}
      />

      {/* ============ GIỮA: khung chat ============ */}
      <GroupChatFrame
        groupName={group.name}
        messages={messages}
        members={members}
        loading={loadingChat}
        thinking={thinking}
        emptyPlan={emptyPlan}
        canRegenerate={!pending && !archived && canDraft}
        onRegenerate={() => void handleSend("plan")}
        onExample={() => {
    setDraftText("Summarize the group brief. The goal is [the result to deliver], the deadline is [date]. The work so far is [tasks]. I want to add [what is missing].");
          composerRef.current?.focus();
        }}
        exampleDisabled={busy || archived}
        draftText={draftText}
        onDraftTextChange={setDraftText}
        onSend={() => void handleSend("discuss")}
        onPlan={() => void handleSend("plan")}
        busy={busy}
        archived={archived}
        hasDraft={!!editableDraft && !editableDraft.applied}
        canCreateDraft={
          !busy && !archived && !!activeChatId && !!originalBrief &&
          !editableDraft?.applied && !progress
        }
        applyingInline={busy}
        latestDraftId={latest?.message.message_id ?? null}
        revealedDraftId={revealedDraftId}
        onCreateDraft={() => void handleCreateDraft()}
        onApplyInline={handleApplyInline}
        composerRef={composerRef}
      />

      {/* ============ PHẢI: bản nháp + việc nhóm ============ */}
      <aside className="aic-right" aria-label="Plan draft">
        <header className="aic-right__head">
          <div className="aic-right__title-row">
            <h2 className="aic-right__title">Group plan</h2>
            <Link
              to={`/groups/${groupId}`}
              className="aic-icon-btn"
              title="Back to the group page"
              aria-label="Back to the group page"
            >
              <span className="material-symbols-outlined">arrow_back</span>
            </Link>
          </div>
          {activeChat && (
            <div className="aic-right__meta">
              <span className="aic-right__client">
                {activeChat.title || "Group plan"}
              </span>
              <span className="aic-right__deadline">
          {activeChat.status === "applied" ? "Saved to group" : "Brief is open"}
              </span>
            </div>
          )}
        </header>

        <div className="aic-right__body">
          {errorView && (
            <div className="aic-bubble aic-bubble--error" role="alert" style={{ marginBottom: 10 }}>
              <p className="aic-bubble__text">
                <strong>{errorView.title}</strong>
                <br />
                {errorView.message}
              </p>
              {retryAction && (
                <button
                  type="button"
                  className="aic-btn aic-btn--ghost"
                  onClick={() => {
                    const fn = retryAction;
                    setRetryAction(null);
                    fn();
                  }}
                >
                  <span className="material-symbols-outlined">refresh</span>
                  Try again
                </button>
              )}
            </div>
          )}

          <GroupDraftPanel
            ref={panelRef}
            draft={panelDraft}
            assignable={assignable}
            applying={applying}
            readOnly={archived || sending || loadingChat || creating}
            savedMilestones={progress?.milestones}
            savedTasks={progress?.tasks}
            groupPath={`/groups/${groupId}`}
            error={applyError}
            groupDeadline={group?.deadline ?? null}
            busyConflict={busyConflict}
            onPatchMilestone={patchMilestone}
            onPatchTask={patchTask}
            onRestore={restoreDraft}
            onApply={() => void handleApply()}
            onConfirmConflicts={() => void handleApply(true)}
          />

          <GroupWorkPanel
            group={group}
            members={members}
            milestones={groupMilestones}
            tasks={groupTasks}
            loading={loadingWork}
            error={workError}
            version={workVersion}
            onRetry={() => void loadGroup()}
          />
        </div>
      </aside>

      {/* ============ Nút chuyển cột (mobile) ============ */}
      <div className="gai-chat-nav">
        <button
          type="button"
          className="aic-btn aic-btn--ghost"
          aria-expanded={pane === "history"}
          onClick={() => setPane(pane === "history" ? null : "history")}
        >
          History
        </button>
        <button
          type="button"
          className="aic-btn aic-btn--ghost"
          aria-expanded={pane === "work"}
          onClick={() => setPane(pane === "work" ? null : "work")}
        >
          Plan
        </button>
      </div>

      <CenterToasts toasts={toasts} onDismiss={toast.dismiss} />
    </div>
  );
}
