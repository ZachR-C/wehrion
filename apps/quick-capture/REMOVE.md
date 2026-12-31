# Remove Quick Capture

Use the platform removal rules in [APP-REMOVAL.md](../../APP-REMOVAL.md). This file is the app-owned inventory.

- The standalone AWS stack is `wehrion-app-quick-capture` in `us-east-1`. The stack owns one Lambda, one execution role, and one log group. There are no app-owned buckets, data tables, credentials, schedules, pipelines, or jobs. Confirm against the current stack inventory before applying changes.
- The only app-scoped objects in shared AWS infrastructure are under `apps/quick-capture/` in the Root deployment bucket and the platform records keyed by `quick-capture`. Check the old `meridian/quick-capture-*` deployment artifact keys from the legacy implementation and remove only exact matches owned by this app. The old embedded Lambda existed before the separate stack and is removed by the platform migration.
- No external accounts, OAuth clients, or vendors are configured. The formatter exports `quick-capture/format@1`. Check deployed manifests for inbound consumers. The app uses Root Notes to create user-owned documents, which do not belong to the app’s removal inventory.
- After reviewing and confirming the removal, use the app-scoped removal command and verify that the app stack, exclusive artifact keys, and Root registration are gone. Delete this directory only after infrastructure and records are accounted for. Preserve the shared Root stack, its table, other app prefixes, and user-owned documents.
