import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CenterToasts } from "../../components/Toast";
import {
  approveScheduleProposal,
  getPendingScheduleProposal,
  listProjectDocuments,
  listScheduleSlotsByTask,
  proposeSchedule,
  type ProjectDocumentDto,
  type ProposeScheduleResponse,
  type ScheduleSlotDto,
  type TaskDto,
} from "../../lib/api-client";
import { ChatFrame, MAX_FILES_PER_MESSAGE, NotesCard } from "../copilot/ChatFrame";
import { ChatHistoryPanel } from "../copilot/ChatHistoryPanel";
import { isTaskDone } from "../copilot/ai-chat-logic";
import { ProjectTree } from "../copilot/ProjectTree";
import { useProjectChat } from "../copilot/useProjectChat";
import { ScheduleReview } from "./ScheduleReview";
import { TaskCompanion } from "./TaskCompanion";
import "../copilot/copilot.css";
import "./project-chat.css";

interface ScheduleScope {
  ids: string[];
  title: string;
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date(value));
}

function canSchedule(task: TaskDto) {
  return task.taskType?.toLowerCase() === "flexible" && !isTaskDone(task.status) &&
    task.status.toLowerCase() !== "skipped";
}

function Companion({ projectId, conversationId }: { projectId: string; conversationId: string | null }) {
  const navigate = useNavigate();
  const chat = useProjectChat({ initialProjectId: projectId, initialConversationId: conversationId });
  const { handlers } = chat;
  const [pane, setPane] = useState<"history" | "work" | null>(null);
  const [documents, setDocuments] = useState<ProjectDocumentDto[]>([]);
  const [documentError, setDocumentError] = useState("");
  const [taskChat, setTaskChat] = useState<{ task: TaskDto; question: string } | null>(null);
  const [suggestAfterSplit, setSuggestAfterSplit] = useState(false);
  const [scope, setScope] = useState<ScheduleScope | null>(null);
  const [proposal, setProposal] = useState<ProposeScheduleResponse | null>(null);
  const [existingSlots, setExistingSlots] = useState<ScheduleSlotDto[]>([]);
  const [usingExisting, setUsingExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [deferred, setDeferred] = useState(false);
  const [scheduleError, setScheduleError] = useState("");
  const scheduleInFlight = useRef(false);
  const didLoadPending = useRef(false);
  const scopeChosen = useRef(false);
  const notes = chat.messages.findLast((message) => message.notes)?.notes;
  const savedDraft = chat.savedDraft && chat.messages.some((message) => message.id === chat.savedDraft?.messageId)
    ? chat.savedDraft : null;
  const savedTasks = savedDraft?.result.milestones.flatMap((milestone) => milestone.tasks) ?? [];
  const recentTaskIds = new Set(savedTasks.map((task) => task.id));
  const splittable = chat.tasks.filter((task) => canSchedule(task) &&
    !chat.subtasksByTaskId.get(task.id)?.length);
  const sample = splittable.find((task) => task.estimatedMinutes > 120) ?? splittable[0];

  useEffect(() => {
    let active = true;
    void listProjectDocuments(projectId, { sourceType: "File" }).then((result) => {
      if (!active) return;
      if (result.ok) {
        setDocuments(result.data.filter((doc) => /\.(pdf|docx|txt|md|xlsx|csv)$/i.test(doc.name ?? "")));
      } else {
        setDocumentError("Could not load the project documents.");
      }
    });
    return () => { active = false; };
  }, [projectId]);

  useEffect(() => {
    if (!chat.tasks.length || didLoadPending.current) return;
    didLoadPending.current = true;
    const titles = new Map(chat.tasks.map((task) => [task.id, task.title]));
    void getPendingScheduleProposal().then((result) => {
      if (!result.ok || !result.data || scopeChosen.current) return;
      const pending = result.data;
      const slots = (pending.slots ?? []).flatMap((slot) => slot.taskId ? [{
        slot_id: slot.id,
        task_id: slot.taskId,
        subtask_id: slot.subTaskId,
        start: slot.startTime,
        end: slot.endTime,
        proposed_minutes: slot.proposedMinutes,
        explanation: slot.explanation,
      }] : []);
      const ids = [...new Set(slots.map((slot) => slot.task_id))];
      if (!ids.length || !ids.every((id) => titles.has(id))) return;
      setScope({ ids, title: ids.length === 1 ? (titles.get(ids[0]) ?? "the selected task") : `${ids.length} tasks in the project` });
      setProposal({
        proposal_id: pending.id,
        is_feasible: pending.isFeasible,
        missing_minutes: pending.missingMinutes ?? 0,
        explanation: pending.explanation,
        slots,
        warnings: [],
      });
      setDeferred(true);
    });
  }, [chat.tasks]);

  function openTask(task: TaskDto, question = `Help me break down the task ${task.title}.`) {
    setPane(null);
    setSuggestAfterSplit(false);
    setTaskChat({ task, question });
  }

  function sendMessage() {
    const message = chat.draftText.trim();
    const text = message.normalize("NFC").toLowerCase();
    if (!chat.files.length && !chat.documentIds.length && proposal && !confirmed &&
      /^(?:(?:tôi|tui|mình|em)\s+)?(?:bận (?:cả )?ngày\s+\d|ngày\s+\S+\s+(?:(?:tôi|tui|mình|em)\s+)?bận\b)/u.test(text)) {
      void recalculate(proposal.unavailable_days ?? [], message).then((updated) => {
        if (updated) chat.setDraftText((current) => current.trim() === message ? "" : current);
      });
      return;
    }
    if (!chat.files.length && !chat.documentIds.length && /chia nhỏ|phân rã|break\s*down|split/i.test(text)) {
      const matches = splittable.filter((task) => text.includes(task.title.normalize("NFC").toLowerCase()));
      if (matches.length === 1) {
        openTask(matches[0], chat.draftText.trim());
        chat.setDraftText("");
        return;
      }
    }
    handlers.onSend();
  }

  async function suggest(nextScope: ScheduleScope) {
    if (scheduleInFlight.current || !nextScope.ids.length) return;
    if (proposal?.proposal_id && !confirmed && !scheduleError &&
      scope?.ids.length === nextScope.ids.length && nextScope.ids.every((id) => scope.ids.includes(id))) {
      setDeferred(false);
      return;
    }
    scopeChosen.current = true;
    scheduleInFlight.current = true;
    setPane(null);
    setBusy(true);
    setScope(nextScope);
    setProposal(null);
    setExistingSlots([]);
    setUsingExisting(false);
    setConfirmed(false);
    setDeferred(false);
    setScheduleError("");

    try {
      if (nextScope.ids.length === 1) {
        const existing = await listScheduleSlotsByTask(nextScope.ids[0]);
        if (!existing.ok) {
          setScheduleError("Could not check the current time of the task. Please try again.");
          return;
        }
        const reserved = existing.data.filter((slot) => !slot.subTaskId &&
          ["approved", "due", "inprogress", "overrun"].includes(slot.status.toLowerCase()));
        if (reserved.length) {
          setExistingSlots(reserved);
          return;
        }
      }

      const result = await proposeSchedule({ task_ids: nextScope.ids, language: "en" });
      if (result.ok) setProposal(result.data);
      else setScheduleError(result.error);
    } finally {
      scheduleInFlight.current = false;
      setBusy(false);
    }
  }

  async function approve() {
    if (scheduleInFlight.current || !proposal?.proposal_id || !proposal.slots.length || confirmed) return;
    scheduleInFlight.current = true;
    setBusy(true);
    setScheduleError("");
    try {
      const result = await approveScheduleProposal(proposal.proposal_id);
      if (result.ok) setConfirmed(true);
      else setScheduleError(result.error);
    } finally {
      scheduleInFlight.current = false;
      setBusy(false);
    }
  }

  function nameOf(taskId: string, subtaskId: string | null) {
    return (subtaskId && chat.subtasksByTaskId.get(taskId)?.find((item) => item.id === subtaskId)?.title) ||
      chat.tasks.find((task) => task.id === taskId)?.title || scope?.title;
  }

  async function recalculate(dates: string[], note?: string) {
    if (!scope?.ids.length || !proposal || confirmed || scheduleInFlight.current) return false;
    scheduleInFlight.current = true;
    setBusy(true);
    setDeferred(false);
    setScheduleError("");
    try {
      const result = await proposeSchedule({
        task_ids: scope.ids,
        language: note ? "vi" : "en",
        unavailable_days: dates,
        availability_note: note,
      });
      if (!result.ok) {
        setScheduleError(result.error);
        return false;
      }
      setProposal(result.data);
      if (result.data.unavailable_days === undefined) {
        setScheduleError("The scheduling service did not confirm the busy dates.");
        return false;
      }
      return true;
    } finally {
      scheduleInFlight.current = false;
      setBusy(false);
    }
  }

  const schedulePanel = scope && (
    <section className="pc-panel" aria-label="Schedule proposal">
      <div className="pc-panel-title">
        <strong>{confirmed ? "Added to the calendar" : proposal ? "Review suggested times" : "Find time for " + scope.title}</strong>
        {proposal && !confirmed && proposal.slots.length > 0 && <span className="pc-schedule-status">Awaiting approval</span>}
      </div>
      {!!existingSlots.length && <>
        <p>{usingExisting ? "You can work on this in the slot you already have." : "This task already has its own slot."}</p>
        <ul>{existingSlots.map((slot) => <li key={slot.id}>{formatTime(slot.startTime)} – {formatTime(slot.endTime)}</li>)}</ul>
        <div className="pc-actions">
          {!usingExisting && <button type="button" className="aic-btn aic-btn--secondary" onClick={() => setUsingExisting(true)}>Use the current slot</button>}
          <button type="button" className="aic-btn aic-btn--ghost" onClick={() => navigate("/schedule")}>Change the time on the calendar</button>
        </div>
      </>}
      {proposal && (deferred ? (
        <button type="button" className="aic-btn aic-btn--secondary" onClick={() => setDeferred(false)}>Review the suggested times</button>
      ) : <ScheduleReview
        proposal={proposal}
        busy={busy}
        confirmed={confirmed}
        nameOf={nameOf}
        onRecalculate={recalculate}
        onApprove={() => void approve()}
        onLater={() => setDeferred(true)}
        onCalendar={() => navigate("/schedule")}
      />)}
      {busy && <p role="status">Processing the schedule…</p>}
      {scheduleError && <p role="alert">{scheduleError}</p>}
      {!busy && (scheduleError || existingSlots.length > 0) &&
        <button type="button" className="aic-btn aic-btn--ghost" onClick={() => void suggest(scope)}>Check and find time again</button>}
    </section>
  );

  const tools = <>
    {taskChat && <TaskCompanion key={taskChat.task.id} task={taskChat.task} initialQuestion={taskChat.question}
      onClose={() => setTaskChat(null)} onSaved={() => {
        setSuggestAfterSplit(true);
        void chat.reloadProjectTree();
      }} />}
    {taskChat && suggestAfterSplit && <div className="pc-actions">
      <button type="button" className="aic-btn aic-btn--secondary" disabled={busy}
        onClick={() => void suggest({ ids: [taskChat.task.id], title: `the subtasks of “${taskChat.task.title}”` })}>
        Find time for the subtasks just saved
      </button>
    </div>}
    {schedulePanel}
  </>;

  return (
    <div className="aic aic--embedded" data-pane={pane ?? "chat"}>
      <ChatHistoryPanel
        activeId={chat.conversationId}
        onOpen={(item) => {
          if (chat.waiting || chat.applying) return;
          setPane(null);
          setTaskChat(null);
          chat.setDraftText("");
          chat.setDocumentIds([]);
          chat.setFiles([]);
          void chat.openConversationById(item.conversation_id);
        }}
        onCreateConversation={() => {
          void chat.createConversation().then((created) => {
            if (!created) return;
            setPane(null);
            setTaskChat(null);
            setSuggestAfterSplit(false);
          });
        }}
        creatingConversation={!chat.project || chat.waiting || chat.applying ||
          ["archived", "completed"].includes(chat.project.status.toLowerCase())}
        activeEmptyConversation={!!chat.conversationId && chat.messages.length === 0}
        refreshKey={chat.refreshKey}
        projectIdFilter={projectId}
        hideFooter
        emptyMessage="This project has no chat history yet."
      />
      <ChatFrame
        projectName={chat.project?.name ?? "Project AI Chat"}
        screenState={chat.screenState}
        hasDraft={chat.hasDraft}
        messages={chat.messages}
        waiting={chat.waiting}
        draftText={chat.draftText}
        onDraftTextChange={chat.setDraftText}
        files={chat.files}
        onFilesChange={chat.setFiles}
        onSend={sendMessage}
        onPlan={handlers.onPlan}
        onApplyAndSchedule={handlers.onApplyAndSchedule}
        onApplyOnly={handlers.onApplyOnly}
        onCreateFixedTask={handlers.onCreateFixedTask}
        onOpenSchedule={() => navigate("/schedule")}
        scheduleResult={null}
        applying={chat.applying}
        planLocked={chat.aiErrorKind === "plan_locked"}
        aiError={chat.aiError}
        onRetry={handlers.onRetry}
        companion={{
          sampleTask: sample?.title,
          onSampleTask: () => { if (sample) openTask(sample); },
          latestDraftId: chat.latestDraft?.message_id,
          savedDraft: savedDraft ? {
            messageId: savedDraft.messageId,
            receipt: <section className="pc-panel" aria-label="Draft save result">
              <strong>{savedTasks.length ? `Saved ${savedTasks.length} tasks in the project` : "No new tasks to save"}</strong>
              {!!savedTasks.length && <ul className="pc-slot-list">
                {savedTasks.map((task) => <li key={task.id}>{task.title}</li>)}
              </ul>}
              {!!savedDraft.result.skipped.length && <p>Skipped {savedDraft.result.skipped.length} duplicate tasks.</p>}
              {!chat.treeLoading && <p>The project now has {chat.tasks.length} tasks.</p>}
              {!!savedTasks.length && <div className="pc-actions">
                <button type="button" className="aic-btn aic-btn--secondary" disabled={busy}
                  onClick={() => void suggest({ ids: savedTasks.map((task) => task.id), title: `${savedTasks.length} tasks just saved` })}>
                  Find time for {savedTasks.length} tasks just saved
                </button>
              </div>}
            </section>,
          } : undefined,
          documentCount: chat.documentIds.length,
          panel: tools,
          navigation: <div className="pc-mobile-nav pc-actions">
            <button type="button" className="aic-btn aic-btn--ghost" aria-expanded={pane === "history"}
              onClick={() => setPane(pane === "history" ? null : "history")}>History</button>
            <button type="button" className="aic-btn aic-btn--ghost" aria-expanded={pane === "work"}
              onClick={() => setPane(pane === "work" ? null : "work")}>Project</button>
          </div>,
          documentPicker: (documents.length > 0 || documentError) && <details className="pc-documents">
            <summary>Project documents{chat.documentIds.length ? ` · ${chat.documentIds.length} selected` : ""}</summary>
            {documentError && <p role="status">{documentError}</p>}
            {documents.map((document) => {
              const chosen = chat.documentIds.includes(document.id);
              const full = chat.documentIds.length + chat.files.length >= MAX_FILES_PER_MESSAGE;
              return <label key={document.id}>
                <input type="checkbox" checked={chosen} disabled={chat.waiting || chat.applying || (!chosen && full)}
                  onChange={() => chat.setDocumentIds((ids) => chosen ? ids.filter((id) => id !== document.id) : [...ids, document.id])} />
                {document.name}
              </label>;
            })}
          </details>,
        }}
      />
      <ProjectTree
        project={chat.project ? { id: chat.project.id, name: chat.project.name, clientName: chat.project.client?.name ?? null, deadline: chat.project.deadline ?? null } : null}
        milestones={chat.milestones}
        tasks={chat.tasks}
        recentTaskIds={recentTaskIds}
        subtasksByTaskId={chat.subtasksByTaskId}
        draftMilestoneTitles={chat.draftMilestoneTitles}
        loading={chat.treeLoading}
        error={chat.treeError}
        planningSummary={notes && <details className="pc-planning-summary">
          <summary>Summary for planning</summary>
          <NotesCard notes={notes} />
        </details>}
        taskActions={(task, subtasks) => canSchedule(task) && <details className="pc-task-actions">
          <summary aria-label={`Actions for ${task.title}`}>Actions</summary>
          <div className="pc-actions">
            {subtasks.length === 0 &&
              <button type="button" className="aic-btn aic-btn--ghost" onClick={() => openTask(task)}>Break it down with AI</button>}
            <button type="button" className="aic-btn aic-btn--ghost" disabled={busy}
              onClick={() => void suggest({ ids: [task.id], title: task.title })}>
              {subtasks.length ? "Schedule the subtasks" : "Schedule this task"}
            </button>
          </div>
        </details>}
        onEditProject={() => navigate(`/projects/${projectId}`)}
        onAddMilestone={handlers.onAddMilestone}
        onAddTask={handlers.onAddTask}
        onAddSubtask={handlers.onAddSubtask}
        onRenameMilestone={handlers.onRenameMilestone}
        onRenameTask={handlers.onRenameTask}
        onRenameSubtask={handlers.onRenameSubtask}
        onDeleteMilestone={handlers.onDeleteMilestone}
        onDeleteTask={handlers.onDeleteTask}
        onDeleteSubtask={handlers.onDeleteSubtask}
        onToggleTaskDone={handlers.onToggleTaskDone}
      />
      <CenterToasts toasts={chat.toasts} onDismiss={chat.toast.dismiss} />
    </div>
  );
}

export function ProjectChatPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [query] = useSearchParams();
  const conversationId = query.get("conversation");
  return projectId ? <Companion key={`${projectId}:${conversationId ?? ""}`} projectId={projectId} conversationId={conversationId} /> : null;
}
