# Operations

[Wehrion](../README.md) · [Architecture](ARCHITECTURE.md) · [Build with an agent](AI-QUICKSTART.md) · [Connections](CONNECTIONS.md) · **Operations**

[Wehrion](https://wehrion.work) is a private administrator workspace with a dashboard, Calendar, Notes, a download and repository Library, and a launcher for standalone apps.

Start with [AGENTS.md](../AGENTS.md) and [BUILD-AN-APP.md](../BUILD-AN-APP.md) for app work. The live example is [Quick Capture](../apps/quick-capture/APP.md). App lifecycle and removal procedures are in [APP-REMOVAL.md](../APP-REMOVAL.md).

## Access and testing

Production uses Cognito administrator invitations and authenticator-app MFA. Root and app APIs are private. App service-to-service calls are signed by the app’s AWS role and checked against its registered API connections.

Run `node --test` for the workspace tests. Run `node scripts/dev.mjs` for the loopback-only preview at [127.0.0.1:4587](http://127.0.0.1:4587). Preview comes with a simulated administrator and discovers local app manifests. Development data lives in `.dev/`. Use `MERIDIAN_DEV_DATA` to point a test run at a separate folder.

## Deployment

The stable production Root stack is `meridian-workspace` in `us-east-1`. Each app is separately packaged and deployed to `wehrion-app-<id>`. The app deploy registers current resources, release notes, and contracts in Root without updating the Root stack.

```bash
AWS_PROFILE=meridian-deploy AWS_REGION=us-east-1 python3 scripts/app.py deploy quick-capture
AWS_PROFILE=meridian-deploy AWS_REGION=us-east-1 bash scripts/deploy.sh
```

Use the first command for an app change, with that app’s ID. Use the second for a Root change. These commands use an authenticated AWS CLI profile, Python 3, and Node.js 22 or newer. Install Root dependencies with `npm ci --omit=dev` before packaging when needed. For a brand-new Root stack provide `MERIDIAN_ADMIN_EMAIL` at bootstrap. Routine deploys preserve the existing login and domain configuration.

CloudFormation Root infrastructure is in `infra/workspace.json`. It uses HTTP API Gateway, on-demand Lambda, DynamoDB, private S3, and short-retention logs. Component costs vary with requests, retention, storage, transfer and app-specific resources. Pausing an app applies that app’s policy. Retained data, provider minimums and external billing can still incur costs.

Namecheap’s apex ALIAS points to the regional API endpoint and the ACM validation CNAME supports certificate renewals. Leave that CNAME in place. If the URL times out on a client, compare a public resolver response against the client’s current DNS and verify HTTPS independently. The deployment assigns the current custom domain to the Cognito redirects and the application origin.

App deploy events, services, settings, AWS details, notification ideas, and release history are available in **Apps → App details**. App code and operation examples remain in the app folder.
