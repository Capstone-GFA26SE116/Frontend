# Frontend Excel Plan Import: Update the Existing Feature

## 1. Instructions for the Frontend AI Agent

The application already has an Excel Import feature. **Fix and extend that existing feature using the updated API contracts below.** Inspect the Frontend repository first and reuse its import screen/modal, components, styling, authenticated HTTP client, state management and tests.

- Keep the existing entry point and navigation. Do not build a separate Smart Import page or duplicate wizard.
- Use the configured AI service base URL and existing Bearer authentication.
- Use only the three import APIs in this document. Do not add another approval request after Confirm.
- Make Frontend changes only. No server implementation, database changes or additional endpoints are needed.
- After success, refresh the existing Project, Task and Calendar views through the application's existing read/cache mechanisms.
- Discover actual FE paths and component names in its repository; this guide does not prescribe new ones.

Required user flow:

**Choose files → Preview → Edit and resolve → Review proposals → Approve all → Refresh existing views.**

## 2. Three API Contracts

| Purpose | Method and path | Request | Success |
|---|---|---|---|
| Read Excel files | `POST /projects/import/plan/preview` | `multipart/form-data` | 200 |
| Apply edits and propose conflict solutions | `POST /projects/import/plan/resolve` | JSON | 200 |
| Save the reviewed import and accepted schedule | `POST /projects/import/plan` | JSON | 201 |

### Preview

Use a file picker supporting one or multiple `.xlsx` files. Append actual `File` objects under the repeated `files` key. Never send text placeholders, empty strings or a second populated `file` field. Let the browser set the multipart Content-Type and boundary; remove any default JSON Content-Type for this request.

```ts
const form = new FormData();
for (const file of selectedFiles) form.append("files", file);
// Send form through the existing authenticated AI HTTP client.
```

Upload limits: 10 files, 20 MiB per file, 50 MiB combined. Client validation is for feedback; display returned file/row errors too.

The updated workbook format uses `Project`, `Tasks`, and an optional `Schedule` sheet, with one project per workbook. Reuse the existing template selection/download UI where available. Do not invent another workbook format.

A Smart response is the complete signed review: `{ draft, token }`. Store it intact as `latestReview`.

### Resolve

Send the complete latest review, supported edits and the user's scheduling preference:

```ts
const resolveBody = {
  review: latestReview,
  edits: [
    { entity_ref: taskRow.ref, field: "name", value: "Updated task name" },
    { entity_ref: taskRow.ref, field: "duration_hours", value: "2.5" },
  ],
  fill_missing: true,
};
```

Identifiers in this example come from returned rows. Do not hardcode them. For the first resolution without edits, send `edits: []`.

- Replace `latestReview` with the **entire successful Resolve response**.
- Send subsequent edits against that latest response.
- `fill_missing: true` requests proposals for missing work. It is not a request to rearrange every valid original slot.
- Preview alone is insufficient for Smart confirmation; a successful Resolve is required.
- Preview and Resolve do not create the imported projects, tasks or calendar slots.

### Confirm / Approve All

Connect the existing final confirmation action to this request:

```ts
const confirmBody = {
  review: latestReview, // Complete latest Resolve response: { draft, token }.
  request_id: crypto.randomUUID(), // Generate once for this accepted operation.
  schedule: true,
  allow_unscheduled: false,
};
```

Send only these four properties. Do not send `edits`, `fill_missing`, legacy row arrays, a token alone, `draft` alone, or `review: null`.

| Flags | User intent |
|---|---|
| `schedule: true`, `allow_unscheduled: false` | Save the reviewed data and complete accepted schedules for every selected task. Default UI choice. |
| `schedule: true`, `allow_unscheduled: true` | Also permit tasks with zero accepted slots, after explicit user consent. |
| `schedule: false`, `allow_unscheduled: true` | Import data without calendar slots, after explicit user consent. Resolve is still required. |

`allow_unscheduled` never permits an incomplete nonempty task schedule. Do not send both flags as false.

On **201**, use the returned counts and IDs, show success, and refresh the existing views. Returned slots have status **`Approved`** and tasks with slots become **`Scheduled`**. The accepted times are saved through this API; no separate schedule approval call is needed.

### Minimum Response Types

These are wire types for the Smart flow. Preserve every returned property, including properties not used by the UI.

```ts
interface SourceRef {
  file_id: string;
  filename: string;
  sheet: string;
  row_number: number;
  column: string | null;
}
interface ImportRow {
  ref: string;
  kind: "project" | "task" | "slot";
  source: SourceRef;
  values: Record<string, string>;
  original: Record<string, string>;
  selected: boolean;
  unscheduled: boolean;
  convert_to_flexible: boolean;
  cells: Record<string, SourceRef>;
}
interface ImportFile {
  file_id: string;
  filename: string;
  content_hash: string;
  rows: ImportRow[];
  error: string | null;
  selected: boolean;
  create_new: boolean;
}
interface ImportIssue {
  code: string;
  severity: "warning" | "error";
  blocking_scope: "data" | "schedule" | "none";
  entity_ref: string;
  source: SourceRef;
  message: string;
  allowed_actions: string[];
}
interface ImportInterval {
  ref: string;
  task_ref: string;
  file_id: string;
  start: string;
  end: string;
  slot_type: string;
  source: SourceRef;
  flags: string[];
}
interface ImportConflict {
  id: string;
  type: string;
  left_ref: string;
  right_ref: string;
  overlap_start: string;
  overlap_end: string;
  flags: string[];
}
interface ScheduleChange {
  id: string;
  task_ref: string;
  action: "KEEP" | "MOVE" | "ADD" | "UNSCHEDULED" | "MANUAL_REQUIRED";
  original_slots: ImportInterval[];
  proposed_slots: ImportInterval[];
  reason_codes: string[];
  estimated_minutes: number;
  required_minutes: number;
  allocated_minutes: number;
  missing_minutes: number;
}
interface BatchReview {
  draft: {
    batch_id: string;
    revision: number;
    expires_at: string;
    timezone: string;
    server_now: string;
    files: ImportFile[];
    domains: string[];
    projects_left: number | null;
    issues: ImportIssue[];
    conflicts: ImportConflict[];
    changes: ScheduleChange[];
    resolved: boolean;
    context_version: string | null;
    existing_intervals: ImportInterval[];
    calendar_context: Record<string, string>;
    summary: Record<string, number>;
    normalized_projects: Record<string, string>[];
    normalized_tasks: Record<string, string>[];
    capabilities: Record<string, boolean>;
  };
  token: string;
}
interface ResolveEdit {
  entity_ref: string;
  field: string;
  value: string | boolean;
}
interface ImportResult {
  projects: { project_ref: string; project_id: string }[];
  tasks: { task_ref: string; task_id: string }[];
  milestone_count: number;
  task_count: number;
  approved_slot_count: number;
  result_status: "imported_with_schedule" | "imported_unscheduled";
  safe_confirm_replay: boolean;
  warnings: string[];
  approved_slots: {
    slot_ref: string;
    slot_id: string;
    task_id: string;
    start: string;
    end: string;
    status: "Approved";
  }[];
  unscheduled_task_refs: string[];
}
```

Legacy compatibility: a single legacy workbook may return `{ rows, domains, issues, project_limit, projects_left }` instead of `{ draft, token }`. Detect the response shape. Preserve the existing legacy confirmation flow using `{ request_id, projects, milestones, tasks }` on the same Confirm endpoint. Never mix the two payload formats, send legacy results to Resolve, or claim a legacy import created calendar slots. Multiple-file upload targets the updated workbook format.

## 3. Update the Existing UI

Keep the current layout and add only what is needed:

- **Upload:** choose one/multiple files; show loading, file errors and selected files.
- **Preview/edit:** show projects, milestones and tasks with source file/row errors. Keep edits in separate local form state.
- **Resolve:** submit edits and expose an explicit option to propose missing work. Re-resolve whenever edits or scheduling choices change.
- **Review:** show original conflicts and proposed replacements, including dates, times, required/allocated minutes and unresolved tasks.
- **Approve all:** save the final reviewed changes and proposals together. Show counts from the successful result, then refresh existing views.

### Supported Edits

Use `file_id` for file decisions and row `ref` for row edits. Milestones are task groupings, not separately editable rows.

| Target | Supported fields | Value |
|---|---|---|
| File | `selected`, `create_new` | boolean |
| Project row | `name`, `description`, `start_date`, `deadline` | string |
| Project row | `selected` | boolean |
| Task row | `task_id`, `milestone`, `name`, `domain`, `duration_hours`, `deadline`, `milestone_deadline` | string |
| Task row | `selected`, `unscheduled`, `convert_to_flexible` | boolean |
| Slot row | `task_id`, `date`, `start_time`, `end_time`, `slot_type` | string |
| Slot row | `selected` | boolean |

Use `YYYY-MM-DD`, `HH:MM`, and `Fixed`/`Flexible` for the corresponding fields. Use returned `domains` as the domain choices. Duration remains a decimal-hours string. Rename a milestone or change its deadline consistently across its affected tasks.

Do not add arbitrary rows, priorities or editors targeting generated proposal IDs. Adjust source rows through Resolve. Preserve child selections when excluding/reselecting a parent. Require explicit consent for duplicate-content `create_new` and Fixed-to-Flexible conversion; never silently move or unschedule original Fixed intent.

### Review and Display Rules

- Preserve the signed review unchanged. Never edit `draft`, strip properties, change dates or rebuild it from visible rows. Send supported changes in `edits`.
- `conflicts` describes original overlaps; it can remain nonempty after a successful replacement. Show accepted work from `changes[].proposed_slots`.
- Explain `KEEP`, `MOVE`, `ADD`, `UNSCHEDULED` and `MANUAL_REQUIRED` with concise labels. Show original/proposed times side by side when changed.
- Use `draft.timezone` for timestamp display. Keep date-only values as calendar dates without timezone shifts.
- Numeric/boolean values in normalized dictionaries can be strings. Convert only in derived UI data, e.g. `Number(value)` or `value === "true"`; never mutate the signed review.
- Show returned warnings in plain language. `Approved` refers to the application's calendar; it does not promise Google synchronization.

## 4. Validation, State and Errors

Reuse the existing async/state conventions. Keep `latestReview`, pending edits, user choices and request status separately. Ignore out-of-order Preview/Resolve responses so an older response cannot replace newer user work. Clear previous review state when starting a different upload.

Disable confirmation while a request is running, edits are pending, the review is unresolved/expired, no valid project is selected, or data-blocking issues remain. For scheduled confirmation, also block unresolved source/Fixed decisions, `MANUAL_REQUIRED`, incomplete nonempty allocations, and zero-slot tasks without explicit unscheduled consent. Do not gate solely on `conflicts.length`. Tasks-only confirmation still needs valid data and any explicit Fixed conversion.

Keep expiry from the returned `expires_at`; Resolve does not extend it. Do not persist the signed review to browser storage or promise draft restoration after refresh. Prevent double submission and keep the accepted request ID/payload in memory until the outcome is known.

Errors can contain `detail.code`, `detail.issues`, a validation array under `detail`, or plain text. Map known cases to actionable messages and retain source file/sheet/row details where available.

| Response | FE action |
|---|---|
| 401 | Use existing authentication handling. |
| 404 `INVALID_OR_EXPIRED_DRAFT` | Restart Preview/Resolve; preserve local choices where practical. |
| 409 `REVIEW_REQUIRED` | Resolve before confirmation. |
| 409 `STALE_CONTEXT` | Resolve again, show the updated proposal and require review before another confirmation. |
| Project limit / `NO_ACTIVE_PLAN` | Show the returned limit or existing subscription guidance. Allow selection changes where applicable. |
| 409 `APPROVAL_CONCURRENT_WRITE` | Offer deliberate Resolve/review again; do not retry automatically. |
| 409 `CONFIRM_REPLAY_UNAVAILABLE` | Verify existing results; do not generate another request ID automatically. |
| 413 / file or batch limits | Ask the user to reduce the upload size/count. |
| 422 upload/validation errors | Correct files or request construction; never send text in file fields. |
| 422 `INVALID_BATCH` / `INVALID_ACCEPTED_SCHEDULE` | Display attached issues and resolve the affected rows/choices. |
| 422 `EXPLICIT_UNSCHEDULED_REQUIRED` / `EXPLICIT_FIXED_CONVERSION_REQUIRED` | Obtain the corresponding explicit user choice and Resolve again. |
| 503 / unknown errors | Show existing service-error UI; preserve review state when possible. |

**Uncertain Confirm outcome:** after a timeout, connection loss or ambiguous service error, do not assume failure or automatically resubmit. Keep the submitted payload/request ID, disable another submission and refresh existing Project/Calendar data to help verify the result. Smart confirmation has no safe result replay or result-lookup API. An expired review later does not prove the earlier confirmation failed. Use the application's existing support/reconciliation flow when the outcome cannot be established. Do not expose full reviews, tokens or credentials in logs.

## 5. Acceptance Checklist

Use the existing FE test runner and conventions. Verify:

- Existing Import Excel entry point and legacy import continue working.
- Single/multiple XLSX files are uploaded as actual files through `files`.
- Edits use returned refs; successful Resolve replaces the entire review.
- Conflicts and proposals are readable; resolved original overlaps do not incorrectly block approval.
- Pending edits, expired reviews, incomplete schedules and unsupported Fixed choices prevent confirmation.
- “Approve all” sends the latest resolved review with one request ID and explicit flags, with no extra approval call.
- A 201 result displays actual counts and Approved slots, then refreshes existing views.
- Tasks-only and zero-slot consent work without accepting partially allocated task schedules.
- Stale responses, double clicks, expired drafts and uncertain confirmation outcomes are handled safely.
- The import flow calls only the three documented endpoints and adds no separate import page.

In the implementation report, list the existing FE components updated, behavior fixed and checks actually run. Do not claim successful live import or calendar verification unless those checks were performed.
