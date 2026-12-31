# Build an app with Codex, Claude Code, or another agent

[Wehrion](../README.md) · [Architecture](ARCHITECTURE.md) · **AI quickstart** · [Connections](CONNECTIONS.md) · [Operations](OPERATIONS.md)

## Open the repository and give the agent a concrete goal

Use Codex or Claude Code in this repository. For another coding agent, provide access to the repository and point it to [AGENTS.md](../AGENTS.md) and [BUILD-AN-APP.md](../BUILD-AN-APP.md).

> Read `AGENTS.md` and `BUILD-AN-APP.md`. Create an app named [name] that lets me [specific outcome]. Put its UI, backend, resources, and runbooks in a single app directory. Include useful versioned APIs, API ideas, live notifications where useful, and notification ideas. Include live or proposed dashboard widgets and maintain the portable setup instructions. Follow the release, pause, and removal rules. Test the app through Wehrion locally and show me the app-only deployment plan.

To update an existing app, give the agent its ID and ask it to start with that app’s `APP.md`, `manifest.json`, `REMOVE.md`, and current release. For an integration, give it the provider app ID and capability you need. Ask it to use the provider’s declared contract and record the dependency.

## What you should receive

1. **An app you can open.** Its own pages, operations, and optional dashboard launcher widget.
2. **An isolated deployment.** An app manifest and app-scoped AWS resources, with a separate account or development stack when appropriate.
3. **A complete app card.** Purpose, capabilities, actual and proposed APIs, notification settings and proposals, AWS inventory, releases, pause behavior, and removal ownership.
4. **A verified handoff.** The next agent can read the app folder, see the changes by release, and continue work in the same structure.

## Try it locally

```bash
npm ci --omit=dev
python3 scripts/new-app.py example-app "Example App"
node scripts/dev.mjs
```

Open [the local workspace](http://127.0.0.1:4587) and use **Apps**. The scaffold is a draft for your agent to complete. Before deployment, run `node --test` and build the app with `python3 scripts/app.py build example-app`. The build enforces the app manifest and release requirements.

To deploy a finished app, use an authenticated AWS profile or AWS Core connection with the [app deployment procedure](../BUILD-AN-APP.md#5-verify-and-release). Repository access and AWS access are separate. The local preview works without AWS credentials.
