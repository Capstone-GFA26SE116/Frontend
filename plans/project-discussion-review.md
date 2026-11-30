# Personal project chat review

## Goal
Show the project's existing context before the first message, let the user request a draft directly, and make confirmed updates reviewable in chat.

## API
Use existing project and task reads. Read optional `notes.project_updates` from AI. On confirmation, refetch the project and send the complete editable project payload through `PUT /api/projects/{id}` with the selected change. If the displayed value has changed, refresh the review before accepting another confirmation.

## Interaction
- Show the current description, deadline, counts and objective risks. Keep chat available for corrections.
- Place scope and deadline suggestions beside their source reply. Append scope to the description. Display the before and after values for a deadline.
- Keep failed updates visible and reload the project tree on success.

## Tests
- Open a chat and request a draft without a typed message.
- Preview both types of changes and confirm independently. Verify the current description, client and dates survive the write.
- Retry a failed update and check behavior when the project changed since the card was rendered.
- Build, lint and verify the existing saved-task schedule actions.
