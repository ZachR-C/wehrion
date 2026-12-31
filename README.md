# Wehrion

**A private dashboard for running your own apps.** Wehrion Root gives you a dashboard, calendar, notes, and a launcher. Each app you add has its own pages, backend, and AWS stack. Open it from Root, deploy it independently, and manage it from its app card.

[How it works](docs/ARCHITECTURE.md) · [Build with an AI agent](docs/AI-QUICKSTART.md) · [APIs and notifications](docs/CONNECTIONS.md) · [Operate on AWS](docs/OPERATIONS.md)

```mermaid
flowchart LR
    You["Administrator"] --> Root["Wehrion Root<br/>Dashboard · Apps · Activity"]
    Root --> Capture["Quick Capture<br/>Its own pages, Lambda, and IAM role"]
    Root --> Another["Your next app<br/>Its own AWS stack and resources"]
    Capture --> Platform["Shared contracts<br/>Versioned APIs · Global notifications"]
    Another --> Platform
    Platform --> Root
```

- **Apps** runs software inside Wehrion. **Library** holds links, downloads, and source archives.
- **APIs** let apps share capabilities by name and version. **API ideas** record possible connections and modifiers before they’re implemented.
- **Notifications** from any app appear across Root and app pages. You can toggle them by app or type, and save notification ideas for later.
- **App details** shows AWS resources, release notes, settings, and the app’s pause and removal procedures.

- **Dashboard widgets** render app-owned summaries, links, and metrics. **Portable app bundles** let another workspace review and install an app with its own provider settings.

## Build your first app

Open this repository in Codex, Claude Code, or another coding agent and give it this prompt:

> Read `AGENTS.md` and `BUILD-AN-APP.md`. Build [describe the app] as a standalone Wehrion app. Keep its code and AWS resources isolated, document its APIs and notification ideas, test it locally, and prepare an app-only deployment.

[Step-by-step agent guide](docs/AI-QUICKSTART.md) · [Quick Capture example](apps/quick-capture/APP.md)

<details>
<summary><strong>More documentation</strong></summary>

| Guide | What it covers |
| --- | --- |
| [Architecture and goals](docs/ARCHITECTURE.md) | What belongs in Root, what belongs in an app, and how AWS fits together |
| [API and notification connections](docs/CONNECTIONS.md) | Cross-app capabilities, ideas, preferences, and background work |
| [App-building contract](BUILD-AN-APP.md) | File layout, manifest fields, lifecycle rules, and releases |
| [Dashboard widgets](docs/WIDGETS.md) | App-owned cards, ideas, settings, and deep links |
| [Import and export](docs/PORTABILITY.md) | Sharing releases and setting up destination accounts |
| [AWS operations](docs/OPERATIONS.md) | Local preview, testing, AWS deployment, and domain configuration |
| [Remove an app](APP-REMOVAL.md) | Ownership, dependent apps, third-party cleanup, and verification |

</details>
