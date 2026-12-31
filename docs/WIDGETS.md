# Dashboard widgets

[Wehrion](../README.md) · [App contract](../BUILD-AN-APP.md) · [Import and export](PORTABILITY.md)

Widgets put small, useful parts of an app on the dashboard. Their data access, selection, settings interpretation, text and links stay in the **app**. Root provides a common layout and renders the app’s response.

## Rules for every app release

- Review both live widgets and widget ideas whenever you create or change an app, even if the user only requested a main app feature. Add actionable proposals in `widgetIdeas` with `name`, `description`, and `modifiers`. If there is no useful proposal, document why in `review.noWidgetIdeasReason`. Users can also save ideas from **Apps → App details → Widget ideas**.
- Declare each installed widget in `manifest.widgets` using a unique app-local ID and a readable title. Put the implementation in `backend/widgets.mjs` and list that source in `setup.json`. Keep provider credentials, private storage, and source data behind the app’s own IAM role.
- Keep dashboard fetches read-only, short, and bounded. Use the verified `user` and enforce ownership when reading a configured account. Cache costly upstream calls inside the app or serve from the app’s own recent snapshot. A widget fetch must never start jobs, trigger AI generation, create notifications, or perform destructive operations.
- Use relative app routes for links. Pause disables data fetching and shows **App deactivated** on previously visible cards. Archive hides them. Removing the app hides them and the removal workflow clears only its saved widget settings and layout entries.

## Implementation

```json
{
  "widgets": [{
    "id": "recent-email",
    "title": "Recent email",
    "fields": [{"id": "inbox", "label": "Inbox alias"}]
  }],
  "widgetIdeas": [{
    "name": "Unread by inbox",
    "description": "Show unread counts with a link to each inbox.",
    "modifiers": "Inbox selection and whether to include muted folders"
  }]
}
```

Root calls the app’s `renderWidget({ contract: 1, widget, user, settings })` on an authenticated read. Return an optional `status` and up to six `blocks`. Supported blocks are:

| Type | Fields | Example |
| --- | --- | --- |
| `text` | `text` | “Choose an inbox in widget settings.” |
| `metric` | `value`, `label` | `"3"`, `"Unread"` |
| `list` | Up to eight `items` with `title`, optional `detail` and `href` | Three recent subjects, each linking to its email |
| `link` | `label`, `href` | “Open inbox” |

For an email widget, query only the latest three authorized items in the selected inbox. Return titles and deep links such as `/apps/email-manager/inbox/work/message/msg-123`. Keep message bodies out of the card unless they are specifically needed. Use safe path identifiers your app can resolve. Widget fields accept text or an optional fixed list of `options`. Validate selected records in the app before showing private data.

The Root renderer does not use app-supplied HTML or JavaScript. Compose blocks to make app-specific cards and link through to full app interactions. Users add or resize cards from **Dashboard → Customize**. The [Quick Capture example](../apps/quick-capture/backend/widgets.mjs) includes a configurable card and app links.
