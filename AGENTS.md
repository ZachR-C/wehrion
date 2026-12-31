# Wehrion Root

A short app request is enough. Treat the user’s prompt as the desired product behavior and this repository as the integration specification.

- **Create or update an app:** Read [BUILD-AN-APP.md](BUILD-AN-APP.md) before editing. It links the required widget, portability, and removal standards. For an existing app, read its `APP.md`, `manifest.json`, `setup.json`, `REMOVE.md`, and current release first.
- **Remove an app:** Read [APP-REMOVAL.md](APP-REMOVAL.md) and that app’s removal inventory before acting.
- **Ownership:** Wehrion Root provides the dashboard, launcher, administration, and shared platform. App features belong in their own directory and deployment.

## Required on every new app or app change

1. Work inside `apps/<id>/`. App UI, backend, dependencies, AWS resources, integrations, workflows, and documentation stay together. Register through the app deploy command. Root source, stack, and other app directories only change for an explicit platform task.
2. Maintain the agent guide, human-facing manifest, resource inventory, and immutable release notes as the work evolves. Update lifecycle, owned resources, and removal steps whenever the footprint changes.
3. Proactively maintain live and potential APIs, notifications, and dashboard widgets. Review all three even if the request omits them. Expose safe reusable operations when the feature has a stable contract. Add concrete proposals with inputs, outputs, or optional modifiers for ideas that deserve review. If a category has no applicable proposal, record the reason in the manifest.
4. Use declared, versioned inter-app connections and the shared notification contract. Never bind to another app’s database, bucket keys, OAuth secrets, or internal runtime. Treat all browser code as trusted administrator UI and keep sensitive credentials in app-owned server storage.
5. Maintain the app’s portable `setup.json` and source allowlist. Document recipient-owned resources, authentication and secrets, setup validation, pause, and teardown. Review the [widget contract](docs/WIDGETS.md) and [portable installation rules](docs/PORTABILITY.md) on every app release.
6. Verify the app through its normal Wehrion entry points and check the release checklist in the build guide. Use `scripts/app.py` for app releases and reserve `scripts/deploy.sh` for Root. If the user asks to make the app live, carry development through app-only deployment and verification. If a provider requires registration, credentials, or user consent, complete everything you can independently and report the exact remaining setup step. Never ask for secrets in chat.

Production is [wehrion.work](https://wehrion.work) in `us-east-1`. Its stable Root stack is `meridian-workspace`. App stacks are `wehrion-app-<id>`.
