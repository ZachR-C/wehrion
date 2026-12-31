# Build an app inside Wehrion

This guide turns a short product request into a complete Wehrion app. Follow [AGENTS.md](AGENTS.md), [Dashboard widgets](docs/WIDGETS.md), [Portable installation](docs/PORTABILITY.md), and [App removal](APP-REMOVAL.md). Read only the app and platform references needed for the work, starting with this guide. The user describes the outcome. The repository supplies the integration requirements.

## 1. Start inside one app

Run `python3 scripts/new-app.py <app-id> "App name"` for a new app. IDs are lowercase, hyphenated, and at most 32 characters. Quick Capture is the live example in [apps/quick-capture](apps/quick-capture).

| App file | Required content |
| --- | --- |
| `web/index.mjs` | App entry exporting `page(root, context)`. This app owns its views, styles and frontend modules. |
| `backend/index.mjs` | Backend handler, with app modules and lockfiles beside it. |
| `manifest.json` | Title, vision, functions, operations, declared consumers of other APIs, live notifications and widgets, the API, notification, and widget idea inventories, workflow, goals, lifecycle, release version, and app removal ownership. Root reads this data for the launcher and human details. |
| `aws.json` | Optional AWS resources, scoped role permissions, environment references, and resource notes. |
| `setup.json` | Required portable setup instructions, recipient input declarations, resource inventory, and source file allowlist. |
| `APP.md` | Short guide for the next agent. Explain purpose, scope, file map, data model, integrations, workflows, costs, and what to work on next. |
| `releases/<version>.json` | Date, summary, and concrete changes. Record API compatibility and migration or operational changes. |
| `REMOVE.md` | Exact app-owned and shared resources, dependents, external services, and teardown and verification steps. Follow [APP-REMOVAL.md](APP-REMOVAL.md). |

The launcher registers this data automatically. A module is loaded only when the administrator opens its app. Use `context.route` and `context.navigate('/settings')` for app-owned routes such as `/apps/<id>/settings`. Refreshing or bookmarking a nested route opens it. Use `context.stylesheet('app.css')` and scope selectors under your page’s own class. `context.signal` is aborted when the user leaves. Return a cleanup function when you register subscriptions or timers. Put sizable media and files in your app’s private storage and serve them through authorized short-lived URLs. Root’s data navigation, global notifications, and API button surround the app, while the app UI and backend are delivered by the app Lambda.

**Apps** in Root opens the installed software. Its card menu exposes archive, settings, details, and lifecycle operations. Library links and downloads are a separate feature of Root. Review dashboard widgets and widget ideas on every app change. Root’s Customize dialog installs declared widgets. Keep their read-only data logic inside the app. See [Dashboard widgets](docs/WIDGETS.md).

## 2. Declare APIs and keep an ideas list

Every app page gets an **API** button with live contracts and proposed connections. Root’s Apps page has an API directory. The source of truth for live operations is `manifest.operations`. Each operation has a name, integer contract version, summary, `shared` flag, and input/output field definitions. Describe type, required fields, defaults, bounds, optional modifiers, and meaningful error cases. An incompatible change must use a new versioned operation ID, or keep its existing version supported until all consumers migrate.

- App UI calls `context.call(operation, input)`. Use for first-party operations, including app-private operations.
- To use another app, declare `"uses": ["provider/operation@1"]` in the consumer manifest. Inspect the provider’s manifest or the API directory. Call `context.connections.call('provider', 'operation', 1, input)` from the app UI. For backend and background connections, use the IAM-authenticated platform client described below. Root checks the caller’s declared dependency, provider’s shared flag, exact version, and lifecycle.
- A handler receives `{ contract: 1, kind: "operation", operation, version, input, user, source? }`. `user` is the verified Cognito subject from Root or the subject carried by an approved app job. Validate input in the handler and scope reads and writes to that subject. Return `{ data: ... }` or a concise `{ error: "..." }`. An app can also return a `notifications` array.
- Review API opportunities on every change. Publish genuinely reusable low-risk operations and propose other connections in `apiIdeas`. Describe useful modifiers such as including sender metadata in an inbox result. A proposal has `name`, `description`, and `modifiers`. If no idea applies, supply `review.noApiIdeasReason`. Root stores user proposals as app-scoped workspace records. Deployed proposals come from the app manifest. The app removal procedure covers both.
- Keep application credentials inside the provider. For an email app, prefer delegated OAuth, then share capabilities such as `latest-message@1` or a limited account-enrollment workflow. Exchange opaque account references wherever practical. Never put Graph access or refresh tokens, client secrets, or message body text in manifests, release notes, notifications, log output, or example credentials. Outside coordination and third-party access require the appropriate authorization.

## 3. Notifications and durable work

Every app reviews notification opportunities even if the user hasn’t asked. Declare live types in `notifications` with a readable title, summary, and `defaultEnabled`. Add specific proposals to `notificationIdeas`, or explain the absence in `review.noNotificationIdeasReason`. Every app gets a notification settings menu with both an app-wide switch and a switch for each live type. Root’s bell and bottom-right toast work across Root and app pages while a browser session is open. Background delivery remains in the inbox when the browser is closed. App-specific filters such as selected inboxes live in the app’s own settings and determine when it emits the event.

Event shape: `{ id, type, title, message, href }`. Use a stable unique ID for retryable jobs. Keep title and message brief and free of credentials or sensitive source data. Links stay within the emitting app. To send a notification from a synchronous app operation, return it in `notifications`. From a Lambda worker or another AWS workload, use the provided client:

```js
// In a backend handler or worker. The packager supplies the client in the archive.
import { platformClient } from '../platform-client.mjs';
const platform = platformClient();
await platform.notify(job.user, {
  id: job.id + ':complete', type: 'completed', title: 'Export ready',
  message: 'Your export is ready to download.', href: '/apps/example/jobs'
});
const data = await platform.call(job.user, 'provider', 'operation', 1, { reference: job.id });
```

The scaffold includes a local client re-export. For cloud-only paths, use an isolated AWS development stack or inject a client mock in local tests. The default app Lambda role signs requests for its own Root service path. For a dedicated worker, grant `execute-api:Invoke` only on this app’s service route and list its app-owned IAM role logical ID in `aws.json` under `serviceRoles`. The deployer verifies the role belongs to the app’s stack. The worker may also delegate through the app Lambda. Never send fake identity headers. Keep original verified subject with the job. Use `platform.status(job.user)` before accepting new billable/background units. A paused app returns a locked error. Preserve job context through app-owned storage. Keep UI polling separated from the work and allow reconnects. Recommended flow for jobs is validate, create an idempotent record, queue or start workflow, return a job ID, then report status and notify on completion. Add workload-specific safeguards: concurrency, retries, budgets or limits, cancellation, DLQ, and recovery steps. Long work can use app-owned SQS, EventBridge, Step Functions, ECS or other appropriate compute. The shared invoker is for bounded requests and must return promptly.

## 4. AWS and lifecycle

The app is deployed under `wehrion-app-<id>`. `aws.json` can supply standard CloudFormation JSON in `resources`, execution-role grants in `permissions`, environment references in `environment`, and a map of logical IDs to descriptions in `resourceNotes`. Every resource the app owns belongs in its own stack or a documented child stack/inventory. Keep app-private storage and compute separate from Root and neighboring apps. List external integrations and shared references in `REMOVE.md`, even if they are configured outside AWS. Prefer on-demand and scale-to-zero designs where suitable. Preserve app data according to its declared retention policy.

Every app must select and explain one lifecycle mode:

| Mode | Use when | Required behavior |
| --- | --- | --- |
| `on-demand` | Root operation requests are the only triggers. | Root blocks new UI assets, calls, and app service traffic while paused. Existing calls may finish. Record retained data and continuing storage or log costs. |
| `managed` | The app has workers, schedules, external triggers, or billable idle compute that can be controlled programmatically. | Declare separate `lifecycle.pause` and `lifecycle.resume` hook operation names. Root gates traffic during transitions. Hooks handle only that app, are idempotent, and return `{ data: { ready: true } }` after verifying the app’s safe state. Disable triggers and schedules, prevent new jobs, drain or cancel existing work as documented, and stop or scale down supported compute. Restore settings from app-owned state on resume. |
| `manual` | The provider cannot be paused safely, a workload needs an operator, or steps are too slow for the synchronous lifecycle hook. | Document exact stop and resume steps, checks, owner, and residual costs. Root applies its access gate and displays the procedure. As a separate explicit platform improvement, managed hooks can be extended with an asynchronous reconciliation mechanism. |

If managed verification fails, Root keeps traffic blocked and shows an attention state. A retry must be safe. Disabling Root traffic does not stop an app’s external producers or schedules. Document which ongoing jobs can still finish, where queues and data are preserved, and which storage, backups, DNS, logs, external subscriptions, or service minimums still accrue charges. Avoid deleting databases or buckets on pause. For any expensive external provider, document its own pause or spending controls. See [AWS Lambda concurrency](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html) and [Amazon S3 pricing](https://aws.amazon.com/s3/pricing/).

## 5. Verify and release

Maintain the app’s [portable setup](docs/PORTABILITY.md). A release includes a credential-free export so another workspace can provision its own resources and credentials.

1. Run `node --test` and `node scripts/dev.mjs`. Open the app from Apps, refresh a nested route, and try live API contracts, ideas, notification preferences, lifecycle and recovery. Use a sandbox stack or mocks for cloud-only dependencies.
2. For each releasable change, increase the version and add `releases/<version>.json`. Preserve prior files. If dependencies exist, install from the app-local lockfile. Run `python3 scripts/app.py build <id>` and review the app-only template at `.build/apps/<id>/stack.json`.
3. Deploy just the app with `AWS_PROFILE=meridian-deploy AWS_REGION=us-east-1 python3 scripts/app.py deploy <id>`. With AWS Core, upload the generated app release artifacts, deploy only `wehrion-app-<id>`, and register it using the same versioned deployment contract. If the CLI is authenticated, the command automates the whole release. See the current details and releases from the app card in Root.
4. The release bundle is retained privately under `apps/<id>/releases/<version>/`. Redeploys with identical contents are safe. For rollback, select a compatible previous archive and template, check required data migrations, and publish a new release record describing the reversal. Never overwrite the historical release or assume a code rollback can reverse a destructive data migration.

### App release checklist

- [ ] The app opens from Root and its main workflow works. App code, state, infrastructure, and dependencies have clear ownership.
- [ ] The manifest has a deliberate review of APIs, notifications, and dashboard widgets. Any live integrations work through Root, proposals are concrete, and empty proposal categories have a documented reason.
- [ ] The portable bundle builds from its declared source files and can be reviewed without sharing secrets, personal data, or the author’s provider resources.
- [ ] The release record, AWS inventory, pause and resume behavior, and removal plan reflect the shipped app.
- [ ] When deployment was requested, the separate app stack is deployed and the app is registered. Report the live URL and distinguish verified behavior from provider setup or live checks that still need the user.

### AWS Core only

Use the same app artifact and registration contract when working through the AWS Core connection. Build the isolated app locally and use the app’s `.build/apps/<id>/` output. Read the Root stack’s `WorkspaceApiId`, `WorkspaceUrl`, `WorkspaceTable`, and `DeployBucket` stack parameter. Upload the app archive, stack template, release record, and portable bundle to its private release prefix. Deploy the separate stack with `CodeBucket`, `CodeKey`, `RootOrigin`, and `RootApiId`, keeping the `WehrionAppId=<id>` stack tag. Read its Lambda and role ARNs from the stack outputs and inventory the app stack resources. Inspect `scripts/app.py` for the registry payload format: the Root table item is `pk=wehrion-platform`, `sk=apps#<id>`, with the validated manifest, app stack identity and resources, Lambda ARN, execution role ARN, optional worker service role ARNs, and the portable bundle object key. Preserve the separate lifecycle and user-settings records. Prefer the automated deployment command whenever the AWS profile is available.
