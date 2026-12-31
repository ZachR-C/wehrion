# Export and import an app

[Wehrion](../README.md) · [App contract](../BUILD-AN-APP.md) · [Widgets](WIDGETS.md)

## Share a release

Open **Apps → app menu → Download app** to get a `.wehrion.json` source bundle. The bundle contains the manifest, source, infrastructure template inputs, release history, and the app’s installation instructions. It excludes local build dependencies, live app data, account settings, deployment output, and credentials. Bundles support up to 4 MB of reviewed source. Distribute larger datasets separately and opt in to copying any seed data.

In the destination workspace, open **Apps → Import app** and select the bundle. Root previews what the recipient needs, accepts non-secret settings, and exports an installation plan. Browser preview doesn’t execute code or grant permission to deploy. Review the people sharing the app, its code, dependencies, and AWS policies before approving provisioning.

From the destination Wehrion repository:

```bash
python3 scripts/portable.py import ~/Downloads/example.wehrion-install.json --review-dir /tmp/wehrion-example-review
AWS_PROFILE=your-destination-profile AWS_REGION=us-east-1 \
  python3 scripts/portable.py import ~/Downloads/example.wehrion-install.json --apply example
```

The first command lists the contents and optionally extracts a review copy. The second installs a new app source directory, installs locked npm dependencies with lifecycle scripts disabled, creates a dedicated stack in the selected account, and registers it with that Root. Install any compatible app API dependencies first. Use a distinct app ID or a workspace without the app. If installation stops, the source stays available and can be reviewed before retrying the normal app deploy command. The installer prompts for provider credentials in the terminal. Choose your AWS identity through the AWS CLI, using a profile or IAM Identity Center. Never share or import somebody else’s AWS access keys.

## Rules for agents

Every app maintains `setup.json` and reviews it when changing its dependencies, permissions, data stores, or providers. Include the setup summary, ordered steps, destination resources, required and optional inputs, and an explicit list of portable source files. Do not include actual input values, runtime data, provider credentials, or unreviewed build outputs. Setup documentation is bundled with the release and displayed during import.

```json
{
  "contract": 1,
  "summary": "Connect your own provider account and create storage in this workspace.",
  "steps": ["Create an API key for the destination provider account."],
  "resources": ["A new private S3 bucket and an app-owned Lambda", "An app-specific Secrets Manager secret"],
  "fields": [
    {"id":"project","label":"Provider project ID","type":"text","required":true,"help":"Use a project you control."},
    {"id":"provider-key","label":"Provider API key","type":"secret","required":true,"help":"Create a key scoped to that project."}
  ],
  "files": ["backend/index.mjs", "web/index.mjs"]
}
```

- A text field such as `project` becomes CloudFormation parameter `SetupProject` and app environment variable `WEHRION_INPUT_PROJECT`. Use parameter references for destination resources. Required inputs must be supplied on first installation.
- A secret field such as `provider-key` creates an app-scoped Secrets Manager secret in the destination stack. The app gets `WEHRION_INPUT_PROVIDER_KEY_ARN` and scoped read permission. The credential is written separately with a hidden terminal prompt, never supplied to CloudFormation as a plaintext parameter or written into the bundle. Use `python3 scripts/app.py deploy <id> --configure` to rotate or configure values. Secrets Manager storage and API calls may incur charges.
- Put AWS resources in the app template and derive IDs from CloudFormation or explicit recipient inputs. Do not hard-code the author’s bucket, account, credentials, GCP project, OAuth client, or AI account. For external OAuth setup or actions needing owner consent, document registration, callback allowlists, permissions, verification and rollback. If automation is appropriate, keep the provisioner under the app’s `install/` directory, include it in the source allowlist, and give the recipient an explicit review and invocation step. Root and the standard installer never run arbitrary provider scripts from an imported bundle.
- Keep source bundles compatible with fresh installations. Review setup values and rights, then test with empty app data in a development workspace. Define who owns external resources and what can be paused, revoked, or removed.
- Release files, declared secrets, widget settings, and provider-owned connections belong in the app’s removal inventory. Pausing stops use according to the app’s lifecycle. It preserves configuration and private release files for recovery or download.

[Quick Capture setup](../apps/quick-capture/setup.json) · [Removal rules](../APP-REMOVAL.md)
