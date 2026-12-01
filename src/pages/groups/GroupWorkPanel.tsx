import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  listGroupSubTasks,
  type GroupDto,
  type GroupMemberDto,
  type GroupMilestoneDto,
  type GroupSubTaskDto,
  type GroupTaskDto,
} from "../../lib/group-api";
import { fmtMinutes } from "./group-ai-logic";

const statusLabels: Record<string, string> = {
  ToDo: "To do",
  Planned: "Planned",
  InProgress: "In progress",
  Done: "Done",
  Skipped: "Skipped",
  Delivered: "Delivered",
  Approved: "Approved",
  InRevision: "In revision",
};

function formatDate(value?: string | null, withTime = false) {
  if (!value) return "Not set";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "short",
    ...(withTime ? { timeStyle: "short" } : {}),
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

interface GroupWorkPanelProps {
  group: GroupDto;
  members: GroupMemberDto[];
  milestones: GroupMilestoneDto[];
  tasks: GroupTaskDto[];
  loading: boolean;
  error: boolean;
  version: number;
  onRetry: () => void;
}

export function GroupWorkPanel({
  group, members, milestones, tasks, loading, error, version, onRetry,
}: GroupWorkPanelProps) {
  const membersById = new Map(members.map((member) => [member.userId, member.fullName]));
  const tasksByMilestone = new Map<string, GroupTaskDto[]>();
  const milestoneIds = new Set(milestones.map((milestone) => milestone.id));
  const ungrouped: GroupTaskDto[] = [];
  for (const task of tasks) {
    if (!task.milestoneId || !milestoneIds.has(task.milestoneId)) {
      ungrouped.push(task);
      continue;
    }
    const milestoneTasks = tasksByMilestone.get(task.milestoneId) ?? [];
    milestoneTasks.push(task);
    tasksByMilestone.set(task.milestoneId, milestoneTasks);
  }
  const done = tasks.filter((task) => task.status === "Done").length;

  return (
    <section className="gai-group-work" aria-label="Group info and work">
      <div className="gai-group-work-head">
        <span className="material-symbols-outlined gai-group-work-icon" aria-hidden="true">groups</span>
        <h2 className="gai-group-work-title">{group.name}</h2>
        <Link className="aic-btn aic-btn--tiny" to={`/groups/${group.id}`}>Open group</Link>
      </div>

      {group.description && <p className="gai-group-work-description">{group.description}</p>}

      <dl className="gai-group-work-info">
        <div><dt>Status</dt><dd>{group.status === "Archived" ? "Archived" : "Active"}</dd></div>
        <div><dt>Starts</dt><dd>{formatDate(group.startDate)}</dd></div>
        <div><dt>Deadline</dt><dd>{formatDate(group.deadline)}</dd></div>
        <div><dt>Members</dt><dd>{group.memberCount}</dd></div>
      </dl>

      <div className="gai-group-work-heading">
        <h3>Milestones and tasks</h3>
        {(!loading && !error) && <span>{done}/{tasks.length} tasks done</span>}
      </div>

      {loading && <p className="aic-right__state" role="status">Loading tasks…</p>}
      {error && (
        <div className="aic-right__state aic-right__state--error">
          <span className="material-symbols-outlined">error</span>
          <p>Could not load all milestones and tasks.</p>
          <button type="button" className="aic-btn aic-btn--tiny" disabled={loading} onClick={onRetry}>
            Reload tasks
          </button>
        </div>
      )}
      {!loading && !error && !milestones.length && !tasks.length && (
        <p className="aic-right__state">This group has no milestones or tasks yet.</p>
      )}

      {[...milestones].sort((a, b) => a.orderIndex - b.orderIndex).map((milestone) => {
        const list = tasksByMilestone.get(milestone.id) ?? [];
        return (
          <details key={milestone.id} className="gai-group-work-milestone" open>
            <summary>
              <strong>{milestone.name}</strong>
              <span className="gai-group-work-meta">
                {list.length} tasks
                {milestone.dueDate && ` · Due ${formatDate(milestone.dueDate)}`}
                {milestone.status && ` · ${statusLabels[milestone.status] ?? milestone.status}`}
              </span>
            </summary>
            {list.length ? (
              <ul className="gai-group-work-list">
                {list.map((task) => <WorkItem key={task.id} task={task} members={membersById} version={version} />)}
              </ul>
            ) : <p className="aic-right__state">No tasks in this milestone.</p>}
          </details>
        );
      })}

      {ungrouped.length > 0 && (
        <details className="gai-group-work-milestone" open>
          <summary><strong>No milestone</strong><span className="gai-group-work-meta">{ungrouped.length} tasks</span></summary>
          <ul className="gai-group-work-list">
            {ungrouped.map((task) => <WorkItem key={task.id} task={task} members={membersById} version={version} />)}
          </ul>
        </details>
      )}
    </section>
  );
}

function WorkItem({ task, members, version }: {
  task: GroupTaskDto;
  members: Map<string, string>;
  version: number;
}) {
  const [opened, setOpened] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<{
    version: number;
    retry: number;
    subtasks: GroupSubTaskDto[] | null;
  } | null>(null);
  const hasSubtasks = task.subTaskCount > 0;
  const current = loaded?.version === version && loaded.retry === retry ? loaded : null;

  useEffect(() => {
    if (!opened || !hasSubtasks || current) return;
    let active = true;
    void listGroupSubTasks(task.id).then((result) => {
      if (active) setLoaded({ version, retry, subtasks: result.ok ? result.data : null });
    });
    return () => { active = false; };
  }, [opened, hasSubtasks, current, retry, task.id, version]);

  const assignee = task.assigneeName || (task.assigneeId && members.get(task.assigneeId));
  return (
    <li className="gai-group-work-item">
      <details onToggle={(event) => setOpened(event.currentTarget.open)}>
        <summary>
          <strong>{task.title}</strong>
          <span className="gai-group-work-meta">
            {statusLabels[task.status] ?? task.status}
            {" · "}{assignee || (task.assigneeId ? "Assigned" : "Unassigned")}
            {task.estimatedMinutes != null && ` · ${fmtMinutes(task.estimatedMinutes)}`}
            {hasSubtasks && ` · ${task.subTaskDoneCount}/${task.subTaskCount} subtasks`}
          </span>
        </summary>
        <div className="gai-group-work-detail">
          {task.description && <p className="aic-right__state">{task.description}</p>}
          <span className="gai-group-work-meta">
            {task.fixedStart && task.fixedEnd
              ? `Fixed time: ${formatDate(task.fixedStart, true)} – ${formatDate(task.fixedEnd, true)}`
              : `Due: ${formatDate(task.deadline, true)}`}
            {task.priority && ` · Priority ${task.priority}`}
          </span>
          {hasSubtasks && !current && <p className="aic-right__state" role="status">Loading subtasks…</p>}
          {hasSubtasks && current && (current.subtasks === null ? (
            <button className="aic-btn aic-btn--tiny" type="button" onClick={() => setRetry((count) => count + 1)}>
              Reload subtasks
            </button>
          ) : current.subtasks.length ? (
            <ul className="gai-group-work-list">
              {[...current.subtasks].sort((a, b) => a.orderIndex - b.orderIndex).map((subtask) => {
                const name = subtask.assigneeName || (subtask.assigneeId && members.get(subtask.assigneeId));
                return (
                  <li key={subtask.id} className="gai-group-work-subtask">
                    <strong>{subtask.title}</strong>
                    <span className="gai-group-work-meta">
                      {statusLabels[subtask.status] ?? subtask.status}
                      {name && ` · ${name}`}
                      {subtask.estimatedMinutes != null && ` · ${fmtMinutes(subtask.estimatedMinutes)}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="aic-right__state">No subtasks yet.</p>)}
        </div>
      </details>
    </li>
  );
}
