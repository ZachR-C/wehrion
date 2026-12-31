# Architecture

[Wehrion](../README.md) · **Architecture** · [Build with an agent](AI-QUICKSTART.md) · [Connections](CONNECTIONS.md) · [Operations](OPERATIONS.md)

## What Wehrion is for

Wehrion puts personal tools behind one administrator sign-in. Root stays small as your collection grows. An app can be a single tool like Quick Capture or a multi-page product with its own data, jobs, and AWS services. Each app should be understandable, deployable, and removable on its own.

| Area | Responsibility |
| --- | --- |
| Root | Dashboard, calendar, notes, streaks, Library, app launch and administration, and the shared notification inbox |
| App | App-specific pages, business logic, integrations, jobs, persistent state, documentation, and AWS resources |
| Shared platform | Administrator access, app discovery, versioned connections, notification preferences, and lifecycle controls |

## From the launcher to AWS

Root uses Cognito administrator sign-in, an API Gateway HTTP API, Lambda, DynamoDB, and private S3. The Root stack brokers calls to authorized app Lambdas. An app can add its own queues, buckets, workers, or databases to its own stack as needed. The standard launch path is `/apps/<id>`, with any additional pages owned by that app.

An app release packages its frontend and backend and updates only `wehrion-app-<id>`. Root reads that app’s registered manifest and AWS inventory to fill in its launcher and details. The live Quick Capture app demonstrates a standalone Lambda and a shared formatter operation.

Browser apps use a common authenticated shell and are trusted administrator UI. Backend code executes with an app-scoped role. Connections across apps use declared operations and version checks, so callers can work with capabilities without depending on another app’s internal storage or implementation.

## What scales independently

- **Code and infrastructure.** App implementation files are grouped under `apps/<id>/`. A standard app release updates its own stack.
- **Background work.** An app can enqueue a job and persist its status in app-owned storage. Results can be picked up after navigating away.
- **Lifecycle.** Archive organizes the launcher. Pause gates app access and follows the app’s shutdown procedure. Removal is an operator workflow based on verified ownership. Retained or third-party resources can continue to accrue costs while paused.

[App contract](../BUILD-AN-APP.md) · [App removal runbook](../APP-REMOVAL.md)
