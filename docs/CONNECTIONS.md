# APIs and notifications

[Wehrion](../README.md) · [Architecture](ARCHITECTURE.md) · [Build with an agent](AI-QUICKSTART.md) · **Connections** · [Operations](OPERATIONS.md)

## Share a capability

An app declares each operation’s name, version, purpose, input, output, and whether other apps can call it. Root’s **Apps → API directory** shows the shared contracts. The app’s **API** button also shows its own operations and proposals.

For example, an app can declare a dependency on `quick-capture/format@1` to turn plain text into Markdown tasks. Root checks that the consumer declared that dependency and that the provider still exposes the requested version. The caller deals with a specific contract. The provider continues to own its implementation and state.

**API ideas** are proposals, with a name, description, and optional modifiers. They let agents and administrators record useful ways to connect apps before committing to a design. An inbox app could propose a latest-message operation with an option to include sender metadata.

## Publish a notification

An app declares notification types and emits an event when a relevant action completes. A background worker can emit the same event after its job finishes. Root routes enabled events to the shared inbox, and the active browser can show them across Root and app pages. The inbox keeps unread notifications for a later visit.

Toggles apply at the app and event-type levels. App-specific rules, such as which inbox to watch or what job result to report, belong in the app. **Notification ideas** capture useful events before an app implements them.

For durable work, return a job ID promptly and store progress in the app’s own AWS resources. The job can continue when the page is closed. Use stable event IDs for retries and keep credentials and sensitive data out of notification messages.

[Manifest fields and client examples](../BUILD-AN-APP.md#2-declare-apis-and-keep-an-ideas-list)
