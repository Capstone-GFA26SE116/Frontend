# METANOIA - Test Plan & Feature Traceability (Frontend)

| Field | Value | Field | Value |
|---|---|---|---|
| Project | METANOIA | Creator | Duong Gia Bao |
| Project Code | METANOIA | Issue Date | 06/12/2026 |
| Document Code | METANOIA_XXX_v1.0 | Version | 1.0 |

## Record of change

| Effective Date | Version | Change Item | A,D,M | Change description | Reference |
|---|---|---|---|---|---|
| 06/12/2026 | 1.0 | A | A | Initial release - Frontend feature decomposition and test case list for METANOIA web app | activity-diagrams/mw01-mw11, src/App.tsx |

## 1. Scope

Frontend only (React 19 + TypeScript + Vite + Tailwind 4 + react-router-dom 7).

- Source of truth: `src/App.tsx` (25 routes), `src/pages/**`, `src/components/**`, `src/hooks/**`, `src/lib/**`
- Business flow reference: `activity-diagrams/mw01 ... mw11`
- Backend/AI services are only referenced as dependencies of a screen action, not tested here.

## 2. Feature decomposition & test case list

Priority: **A** = must pass (core path), **B** = important (secondary), **C** = nice to have (edge/UX).

| Date | ID | Feature group | Pri | Test cases (user-facing FE flow) |
|---|---|---|---|---|
| 06/12/2026 | 1.0 | Landing & Demo mode (4) | A | Open landing page at `/`; Render demo sections (today, schedule, projects, groups, pricing, CTA); Toggle demo mode via DemoModeContext; Navigate demo sub-routes `/demo/today`, `/demo/schedule`, `/demo/projects`, `/demo/groups` |
| 06/12/2026 | 1.1 | Authentication - Login (5) | A | Open `/login`; Sign in with Google (ID token); Sign in with email + password; Show validation error on invalid credentials; Re-enter credentials after error and succeed; Redirect to intended page after login (post-login-redirect) |
| 06/12/2026 | 1.2 | Authentication - Register (3) | A | Open `/register`; Fill registration form and submit; Validate email / password mismatch; Redirect to onboarding after successful register |
| 06/12/2026 | 1.3 | Authentication - Session & Token (5) | A | Persist session after login (auth/storage); Auto-refresh access token on 401; Manual token refresh via `/api/Auth/refresh`; Logout from site layout and auth layout; Block protected routes when not authenticated (redirect to `/login`) |
| 06/12/2026 | 1.4 | Role-based route guard (4) | A | Open ProtectedRoute as anonymous user (redirect login); Open as normal user (allow); Open `/admin/*` as normal user (block); Open `/admin/*` as admin (allow) |
| 07/12/2026 | 2.0 | Onboarding (4) | A | Open `/onboarding` after first login; Fill role, sectors, goals and submit; Validate required fields; Skip onboarding with confirm dialog; Save profile and enter workspace |
| 07/12/2026 | 2.1 | Profile & Settings (6) | A | Open `/profile`; View personal info; Update profile fields; Update settings (preferences); Change password; Upload / update avatar; Log out from profile |
| 08/12/2026 | 2.2 | Client management (6) | A | Open `/clients`; List clients with completeness indicator; Search / filter client list; Create client with validation; Edit client details; View client detail panel; Delete client with confirm dialog |
| 09/12/2026 | 3.0 | Project list & creation (6) | A | Open `/projects`; View project grid + KPI cards; Filter by status; Create project (pick or create client inline); Validate deadline after start date; Open project detail; Archive / restore project from card menu |
| 10/12/2026 | 3.1 | Project detail (5) | A | Open `/projects/:projectId`; View overview, milestone preview, task/subtask preview; Edit project info; Edit milestone from detail page; Show project error dialog on API failure; Deliver anyway (skip failed part) |
| 10/12/2026 | 3.2 | Milestones (5) | A | Open `/projects/:projectId/milestones`; List milestones with status; Create milestone (name, order, due date); Edit milestone status via MilestoneStatusSelect; Delete milestone with confirm; Show KPI summary of milestone progress |
| 11/12/2026 | 3.3 | Manual task planning (6) | A | Open `/projects/:projectId/planning`; Prompt to create milestone if none; Create task with type, milestone, estimate; Create subtask inline with duration; Fixed-time task auto-creates approved slot; Delete task / subtask with confirm modal |
| 11/12/2026 | 3.4 | Task modal & subtask modal (4) | A | Open TaskModal from list / tree; Open SubtaskModal for a task; Edit title, assignee, duration; Show validation error for empty title / invalid minutes |
| 12/12/2026 | 4.0 | Calendar / Schedule board (7) | A | Open `/schedule` (week + month view); Navigate week / month; Render slot, task and event chips with colors; Click a cell to open event detail modal; Filter slots by status; Drag & drop a slot to another time (ScheduleDrop); Show now badge and KPI cards |
| 12/12/2026 | 4.1 | Slot management (5) | A | Create slot via DateTimePicker; Edit slot via EditSlotDialog; Detect overlapping slots (slot-overlap); Enforce slot status rules (slot-status-rules); Delete / cancel slot; Show ScheduleConfirmDialog before committing |
| 13/12/2026 | 4.2 | AI schedule proposal (5) | A | Click "Propose schedule"; Filter eligible tasks (flexible, no slot, not done); Show nothing-to-schedule notice; Tick / untick individual proposed slots; Approve proposal and write slots to calendar; Show conflict list and re-approval for failed slots |
| 13/12/2026 | 5.0 | Focus session - Start (4) | A | Click "Start" on a slot (SlotFocusPanel); Switch to already running session instead of error; Start focus timer with FocusTimerBar; Open self-report dialog when no session available |
| 13/12/2026 | 5.1 | Focus session - Stop & confirm (5) | A | Click "Stop" and choose stop reason; Add a note to the stop reason; Overrun warning when slot time exceeded (OverrunDialog); Pending confirmation screen (pending-confirmation); Confirm completed subtasks / parent task after stop; Slot returns to pending if stop reason is not "Completed" |
| 14/12/2026 | 5.2 | Focus summary & logs (3) | B | View time summary of a slot; View focus log of a task; Navigate to next pending slot after finishing |
| 14/12/2026 | 6.0 | Daily briefing (4) | A | Open `/briefing`; Render grouped suggestions with reason labels; Show group "tasks missing time"; Show today's schedule section; Read / dismiss briefing |
| 14/12/2026 | 6.1 | Dashboard (5) | A | Open `/dashboard`; Render today's plan and radar rows; Show pending-slot preview card; Focus slot card with live countdown; Quick sync action; Handle empty state (no data today) |
| 15/12/2026 | 7.0 | AI Copilot - Chat (6) | A | Open `/copilot`; Select project + task in ProjectTree and Load; Send quick prompt or free text; Show loading / retry state when AI busy; Render draft card (subtasks / milestones / tasks); Edit draft inline before applying; Accept and apply draft to database |
| 15/12/2026 | 7.1 | AI Copilot - Project tree (5) | A | Render project / milestone / task / subtask tree; Rename node inline; Create child node inline; Request delete and confirm; Show tree sync after apply |
| 15/12/2026 | 7.2 | Chat history (4) | B | Open `/chat-history`; Search conversations; Paginate list; Open a past conversation and continue chatting |
| 16/12/2026 | 7.3 | Project AI chat (5) | A | Open `/projects/:projectId/execution`; Send message with attachment; Render assistant answer / plan; Apply only changes; Apply and schedule in one action; Show error hint when apply fails |
| 16/12/2026 | 7.4 | Project chat (task companion) (3) | B | Open `/projects/:projectId/chat`; Chat with the task companion; Show task context panel |
| 17/12/2026 | 8.0 | Group list & invitations (5) | A | Open `/groups`; List groups with progress; Create group; Accept invitation; Decline invitation; Open group detail |
| 17/12/2026 | 8.1 | Group detail - members & settings (5) | A | View member list and roles; Update member role; Remove member; Leave group with confirm; Edit group info and save |
| 17/12/2026 | 8.2 | Group milestones & tasks (6) | A | Create group milestone; Create group task and subtask; Update task status; Assign / reassign a task; Preview assignee suggestions (assignee-check); Suggest domain change |
| 18/12/2026 | 8.3 | Group discussion & activity (4) | A | Open a task and add comment; Edit / delete own comment; View group activity feed; View group progress board |
| 18/12/2026 | 8.4 | Group schedule board (4) | A | Open group schedule board (week / month); Create / cancel a group slot; Open slot suggestions modal; Show busy periods and workload of members |
| 18/12/2026 | 8.5 | Group change requests (5) | A | Create a change request for an assigned task; Approve with conflicts; Reject request; Cancel own request; Show time added / removed in "My group tasks" |
| 19/12/2026 | 8.6 | My group tasks (5) | A | Open `/my-group-tasks`; Start / stop group focus from task; Show time spent per task; Resync status after action; Show subtask checklist and send comment |
| 19/12/2026 | 8.7 | Group AI planner (5) | A | Open `/groups/:groupId/ai`; Create / open group chat; Send message to group AI; Preview draft plan panel; Apply draft and create group tasks |
| 20/12/2026 | 9.0 | Project documents (6) | A | Open `/projects/:projectId/documents`; List documents with tag and source type; Filter by tag / source type; Upload file (File type, max 20 MB); Add external link (Link type); Edit document name / tag; Download file; Delete document |
| 20/12/2026 | 9.1 | My documents (4) | B | Open `/documents`; List documents of all my projects; Search by name; Filter by tag / source type; Handle empty state |
| 21/12/2026 | 10.0 | Notifications & inbox (5) | A | Open `/notifications`; Group notifications by type; Filter "All" / "Unread"; Mark one as read; Mark all as read; Realtime toast when a new reminder arrives (NotificationToaster); Show unread badge on the layout nav |
| 21/12/2026 | 11.0 | Pricing & plan catalog (4) | A | Open `/pricing`; Render plan cards and comparison table; Toggle monthly / yearly cycle; Show feature limits per plan; Select a plan and start checkout |
| 21/12/2026 | 11.1 | Payment result & reconciliation (5) | A | Redirect to payment success page; Poll payment status and sync transaction; Handle pending status and retry advice; Handle cancel page and cancel transaction; Show error state when payment failed |
| 22/12/2026 | 12.0 | Google Calendar sync (6) | A | Open Google Calendar sync dialog; Connect Google account (OAuth flow); View connection status; Sync events / tasks / task lists and colors; Merge Google data into local data; Disconnect account; Handle callback page result |
| 22/12/2026 | 13.0 | Analytics (4) | B | Open `/analytics`; Render overview chart by range; Render breakdown by dimension; Switch range / group options; Handle no-data state |
| 23/12/2026 | 13.1 | Productive hours (4) | B | Open `/productive-hours`; Render hourly profile heatmap; Save edited blocks; Run productive-hours onboarding; Show recompute result after task completion |
| 23/12/2026 | 14.0 | Project import from file (5) | A | Open `/projects/import`; Pick a supported brief file (reject invalid extension / oversize); Preview parsed plan; Edit rows in ExcelPlanImport; Import project and map to milestones / tasks; Show import errors list |
| 24/12/2026 | 15.0 | Admin - Overview & users (6) | A | Open `/admin` overview (revenue, users, AI usage cards); List users with filter / pagination; Open user detail dialog; Create user; Update user role / status; Lock / unlock user; Soft delete and restore user |
| 24/12/2026 | 15.1 | Admin - Plans & transactions (6) | A | Manage plan catalog (create / edit / toggle active / delete); View transactions list with status filter; Open transaction detail; Update transaction status; Show invoice info in transaction row |
| 25/12/2026 | 15.2 | Admin - Revenue report (3) | B | Open `/admin/revenue`; Filter revenue by period / group; Show revenue summary and breakdown; Export / print report |
| 25/12/2026 | 15.3 | Admin - Audit logs (3) | B | Open `/admin/audit-logs`; List audit records with action label; Filter by target type; Paginate audit list |
| 25/12/2026 | 15.4 | Admin - Groups maintenance (4) | B | Open `/admin/groups`; List all groups with stats; Open group detail and activity; Archive / restore group; Run status resync from maintenance page |
| 26/12/2026 | 16.0 | Layout & navigation (5) | A | Render SiteLayout (sidebar, topbar, content); Navigate between sidebar items and breadcrumbs; Collapse sidebar on small screen; Render AuthLayout on login / register / onboarding; Show demo banner when demo mode is on |
| 26/12/2026 | 16.1 | Shared components (5) | B | Use ConfirmDialog and show destructive confirm; Show toast / center toast feedback; Show ErrorBoundary fallback page; Render GoogleCalendarSyncDialog from schedule; Use AlertDialog in schedule flows |
| 27/12/2026 | 16.2 | Responsive & accessibility (4) | B | Layout correct at 375 / 768 / 1440 width; All interactive targets meet touch size; Forms have labels and keyboard navigation; Focus order and contrast pass review |

## 3. Coverage summary

| Block | ID range | Test cases | Main FE files |
|---|---|---|---|
| Public / Auth | 1.0 - 1.4 | 21 | `pages/login`, `pages/register`, `auth/*`, `router/ProtectedRoute.tsx` |
| Onboarding & Profile | 2.0 - 2.1 | 10 | `pages/onboarding`, `pages/profile` |
| Clients / Projects / Milestones | 2.2 - 3.2 | 22 | `pages/clients`, `pages/projects`, `pages/project-detail`, `pages/milestones` |
| Planning & Task modal | 3.3 - 3.4 | 10 | `pages/planning`, `components/task-modal/*` |
| Schedule | 4.0 - 4.2 | 17 | `pages/schedule`, `components/schedule/*`, `components/ScheduleProposal.tsx` |
| Focus session | 5.0 - 5.2 | 12 | `components/focus/*`, `hooks/useFocusSession.ts` |
| Briefing & Dashboard | 6.0 - 6.1 | 9 | `pages/briefing`, `pages/dashboard` |
| AI Copilot & Chat | 7.0 - 7.4 | 23 | `pages/copilot`, `pages/project-ai-chat`, `pages/project-chat`, `pages/chat-history` |
| Group | 8.0 - 8.7 | 39 | `pages/groups/*` |
| Documents | 9.0 - 9.1 | 10 | `pages/documents/*` |
| Notifications | 10.0 | 6 | `pages/notifications`, `hooks/useNotifications.ts` |
| Pricing & Payment | 11.0 - 11.1 | 9 | `pages/pricing`, `pages/payments` |
| Google Calendar | 12.0 | 6 | `components/GoogleCalendarSyncDialog.tsx`, `pages/auth/GoogleCalendarCallback.tsx` |
| Analytics & Productive hours | 13.0 - 13.1 | 8 | `pages/analytics`, `pages/productive-hours` |
| Project import | 14.0 | 5 | `pages/project-import/*` |
| Admin | 15.0 - 15.4 | 22 | `pages/admin/*` |
| Layout / Shared / Responsive | 16.0 - 16.2 | 14 | `layouts/*`, `components/*`, `index.css` |

**Total: 66 feature groups - 253 test cases**

## 4. Traceability to main workflows

| Workflow | Activity diagram | Covered by |
|---|---|---|
| MW-01 Sign in & profile setup | `mw01-sign-in-profile-setup.puml` | 1.1, 1.3, 1.4, 2.0, 2.1 |
| MW-02 Client management | `mw02-client-management.puml` | 2.2 |
| MW-03 Project & milestone setup | `mw03-project-milestone-setup.puml` | 3.0, 3.2 |
| MW-04 Manual task planning | `mw04-manual-task-planning.puml` | 3.3, 3.4, 4.1 |
| MW-05 AI task decomposition | `mw05-ai-task-decomposition.puml` | 7.0, 7.1 |
| MW-06 AI schedule proposal | `mw06-ai-schedule-proposal.puml` | 4.2 |
| MW-07 Calendar & Google sync | `mw07-calendar-google-sync.puml` | 4.0, 12.0 |
| MW-08 Focus session execution | `mw08-focus-session-execution.puml` | 5.0, 5.1, 5.2 |
| MW-09 Notifications & reminders | `mw09-notifications-reminders.puml` | 10.0 |
| MW-10 Plan upgrade & payment | `mw10-plan-upgrade-payment.puml` | 11.0, 11.1 |
| MW-11 Daily briefing | `mw11-daily-briefing.puml` | 6.0, 6.1 |

Not covered by any MW (supporting / admin screens, tested only in this plan):
2.1 (Profile), 8.1 - 8.7 (Group work), 9.0 - 9.1 (Documents), 13.0 - 13.1 (Analytics),
14.0 (Project import), 15.0 - 15.4 (Admin), 16.0 - 16.2 (Layout & shared).

## 5. Entry / exit criteria

**Entry criteria**
- Build deployed on staging, base URL configured (`.env`: `VITE_API_URL`, `VITE_AI_API_URL`).
- Test accounts available: normal user, group leader, group member, admin.
- Demo mode and production mode both deployable.

**Exit criteria**
- All priority A test cases executed and passed.
- No open defect with severity Critical or High.
- Priority B: pass rate >= 95%, open defects <= 3.
- Priority C: defects logged, may remain open.

## 6. Defect log

| ID | Date | Module | Severity | Description | Status |
|---|---|---|---|---|---|
| | | | | | |


