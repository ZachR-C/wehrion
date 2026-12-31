#!/usr/bin/env python3
"""Create one app directory with the Wehrion contracts."""
import argparse
from datetime import date
import json
from pathlib import Path
import re

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("id")
parser.add_argument("title")
args = parser.parse_args()
if not re.fullmatch(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", args.id) or len(args.id) > 32 or not args.title.strip():
    parser.error("use a lowercase app ID of up to 32 characters and a title")
app = Path(__file__).resolve().parent.parent / "apps" / args.id
app.mkdir(exist_ok=False)

def write(path, value):
    target = app / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(value if isinstance(value, str) else json.dumps(value, indent=2) + "\n")

write("manifest.json", {
    "contract": 1, "id": args.id, "title": args.title.strip(), "summary": "TODO: describe the user outcome.",
    "icon": "extensions", "version": "0.1.0", "functions": [], "goals": [], "workflow": [],
    "operations": {}, "uses": [], "apiIdeas": [], "notifications": {}, "notificationIdeas": [],
    "widgets": [], "widgetIdeas": [],
    "review": {
        "noApiIdeasReason": "TODO: propose useful APIs with optional modifiers, or document the reason for none.",
        "noWidgetIdeasReason": "TODO: propose useful dashboard widgets, or document the reason for none.",
        "noNotificationIdeasReason": "TODO: review useful notifications, or document the reason for none.",
    },
    "lifecycle": {
        "mode": "on-demand", "behavior": "TODO: confirm all triggers are on demand or choose managed or manual.",
        "retained": "TODO: list persistent state.", "residualCosts": "TODO: list charges after pause.",
    },
    "removal": {
        "inventory": ["TODO: list stack, role, app-owned data, and app release prefix."], "external": [],
        "shared": ["TODO: list shared connections and what to preserve."], "procedure": ["TODO: fill REMOVE.md with verified steps."],
    },
})
write("APP.md", f"# {args.title}\n\nDescribe vision, workflows, implementation map, data ownership, integrations, tests, costs, and future goals.\n")
write("REMOVE.md", f"# Remove {args.title}\n\nFollow [APP-REMOVAL.md](../../APP-REMOVAL.md).\n\n"
      "Record exact AWS and external ownership, app-owned data, shared records, consumers, and verification steps.\n")
write("setup.json", {
    "contract": 1,
    "summary": "TODO: describe what recipients need for a fresh installation.",
    "steps": [],
    "resources": [],
    "fields": [],
    "files": ["web/index.mjs", "backend/index.mjs", "platform-client.mjs"],
})
write("platform-client.mjs", "export { platformClient } from '../../platform/client.mjs';\n")
write("backend/index.mjs", "export async function handler() {\n  return { error: 'No app operations implemented.' };\n}\n")
write("web/index.mjs", "export default {\n  page(root) {\n    root.textContent = 'App setup in progress.';\n  },\n};\n")
write("releases/0.1.0.json", {"version": "0.1.0", "date": date.today().isoformat(),
      "summary": "TODO: summarize the first release.", "changes": ["TODO: list the delivered changes."]})
print(app)
