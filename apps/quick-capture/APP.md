# Quick Capture

Quick Capture turns rough lines into an unchecked Markdown checklist. It has one workspace page and a user-scoped `format@1` operation. The page can use Root Notes to save the result. The app never stores original text outside the request.

- `web/index.mjs` owns the UI.
- `backend/index.mjs` owns formatting and emits the optional `formatted` event.
- `manifest.json` is the automation and user-reference source. It includes workflows, API and notification proposals, lifecycle behavior, and capabilities. Each release has its own JSON record in `releases/`.
- Deployment provisions the app's own on-demand Lambda, role, and 14-day CloudWatch log group. The app has no persistent database, schedule, or background worker.
- Next goal: evaluate importing open tasks from apps that expose a compatible versioned operation.
