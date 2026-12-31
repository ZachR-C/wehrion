#!/usr/bin/env python3
"""Plan or remove only a registered app's platform footprint."""
import argparse
import json
import os
import re
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent.parent

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("id")
    parser.add_argument("--apply", metavar="EXACT_APP_ID")
    args = parser.parse_args()
    app_id = args.id
    if not re.fullmatch(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", app_id) or len(app_id) > 32:
        parser.error("invalid app ID")
    if args.apply is not None and args.apply != app_id:
        parser.error("--apply must repeat the exact app ID")
    if not (ROOT / "apps" / app_id / "REMOVE.md").is_file():
        parser.error("restore this app's REMOVE.md before removing any resources")
    region = os.environ.get("AWS_REGION", "us-east-1")
    root_stack = os.environ.get("MERIDIAN_STACK", "meridian-workspace")
    app_stack = "wehrion-app-" + app_id
    if app_stack == root_stack:
        parser.error("the app stack must differ from the Root stack")

    def aws(*command, allow_missing=False):
        result = subprocess.run(["aws", "--region", region, "--no-cli-pager", *command], text=True, capture_output=True)
        if result.returncode:
            if allow_missing and "does not exist" in result.stderr:
                return None
            raise SystemExit(result.stderr.strip() or result.stdout.strip())
        return json.loads(result.stdout) if result.stdout.strip() else None

    root = aws("cloudformation", "describe-stacks", "--stack-name", root_stack)["Stacks"][0]
    outputs = {row["OutputKey"]: row["OutputValue"] for row in root["Outputs"]}
    params = {row["ParameterKey"]: row["ParameterValue"] for row in root["Parameters"]}
    table = outputs["WorkspaceTable"]
    bucket = params["DeployBucket"]

    def key(pk, sk):
        return json.dumps({"pk": {"S": pk}, "sk": {"S": sk}})

    filters = json.dumps({":platform": {"S": "wehrion-platform"}, ":apps": {"S": "apps#"}})
    registry = aws("dynamodb", "query", "--table-name", table, "--key-condition-expression",
                   "pk = :platform AND begins_with(sk, :apps)", "--expression-attribute-values", filters)["Items"]
    consumers = []
    for record in registry:
        uses = record["manifest"]["M"].get("uses", {}).get("L", [])
        name = record["id"]["S"]
        if name != app_id and any(entry["S"].startswith(app_id + "/") for entry in uses):
            consumers.append(name)

    stack = aws("cloudformation", "describe-stacks", "--stack-name", app_stack, allow_missing=True)
    resources = (aws("cloudformation", "list-stack-resources", "--stack-name", app_stack)["StackResourceSummaries"]
                 if stack else [])
    if stack and not any(tag["Key"] == "WehrionAppId" and tag["Value"] == app_id
                         for tag in stack["Stacks"][0].get("Tags", [])):
        parser.error("the AWS stack is missing the matching WehrionAppId tag")

    raw = aws("cloudformation", "get-template", "--stack-name", app_stack)["TemplateBody"] if stack else {}
    template = json.loads(raw) if isinstance(raw, str) else raw
    retained = [name for name, resource in template.get("Resources", {}).items()
                if resource.get("DeletionPolicy") in ("Retain", "RetainExceptOnCreate", "Snapshot")]
    input_manifest = json.loads((ROOT / "apps" / app_id / "manifest.json").read_text())
    external = input_manifest["removal"]["external"]

    def scoped_records():
        values = json.dumps({":control": {"S": "app-control#" + app_id}, ":registration": {"S": "apps#" + app_id},
            ":ideas": {"S": "app-ideas#" + app_id}, ":settings": {"S": "app-notification-settings#" + app_id},
            ":inbox": {"S": "app-notifications#" + app_id + ":"}, ":widget": {"S": "app-widget-settings#" + app_id + ":"}, ":dashboard": {"S": "settings#dashboard"}})
        return aws("dynamodb", "scan", "--table-name", table,
                   "--projection-expression", "pk, sk, widgets, #version",
                   "--expression-attribute-names", '{"#version":"version"}',
                   "--filter-expression", "sk IN (:control, :registration, :ideas, :settings, :dashboard) OR begins_with(sk, :inbox) OR begins_with(sk, :widget)",
                   "--expression-attribute-values", values)["Items"]

    prefix = "apps/" + app_id + "/"
    versioned = aws("s3api", "get-bucket-versioning", "--bucket", bucket) or {}
    if versioned.get("Status") in ("Enabled", "Suspended"):
        items = aws("s3api", "list-object-versions", "--bucket", bucket, "--prefix", prefix)
        artifacts = [{"Key": row["Key"], "VersionId": row["VersionId"]}
                     for row in items.get("Versions", []) + items.get("DeleteMarkers", [])]
    else:
        items = aws("s3api", "list-objects-v2", "--bucket", bucket, "--prefix", prefix)
        artifacts = [{"Key": row["Key"]} for row in (items or {}).get("Contents", [])]
    if any(not artifact["Key"].startswith(prefix) for artifact in artifacts):
        raise SystemExit("Refusing an object outside this app's prefix.")
    widget_id = input_manifest.get("widget", {}).get("id")
    def owns_widget(item):
        saved_id = item.get("M", {}).get("id", {}).get("S", "")
        return saved_id == widget_id or saved_id.startswith("app-" + app_id + "--")

    rows = [row for row in scoped_records() if row["sk"]["S"] != "settings#dashboard"
            or any(owns_widget(item) for item in row.get("widgets", {}).get("L", []))]
    print(json.dumps({
        "app": app_id, "appStack": app_stack, "resources": [
            {k: row[k] for k in ("LogicalResourceId", "PhysicalResourceId", "ResourceType") if k in row} for row in resources],
        "appPrefix": prefix, "artifactCount": len(artifacts), "matchingRootRecords": len(rows),
        "consumers": consumers, "externalIntegrations": external, "retainedOrSnapshotResources": retained,
    }, indent=2), flush=True)
    if not args.apply:
        return
    if consumers or external or retained or any(row["ResourceType"] == "AWS::S3::Bucket" for row in resources):
        raise SystemExit("Follow this app's REMOVE.md for dependent apps, external integrations, retained resources or app-owned buckets. The shared command will not assume those have been erased.")
    current = aws("dynamodb", "get-item", "--table-name", table,
                  "--key", key("wehrion-platform", "app-control#" + app_id), "--consistent-read") or {}
    state = current.get("Item", {}).get("status", {}).get("S")
    if stack and state not in ("paused", "removing"):
        raise SystemExit("Pause the app and verify its work has drained before removing it.")
    aws("dynamodb", "update-item", "--table-name", table, "--key", key("wehrion-platform", "app-control#" + app_id),
        "--update-expression", "SET #status = :removing, id = :id",
        "--expression-attribute-names", '{"#status":"status"}',
        "--expression-attribute-values", json.dumps({":removing": {"S": "removing"}, ":id": {"S": app_id}}))
    if stack:
        aws("cloudformation", "delete-stack", "--stack-name", app_stack)
        aws("cloudformation", "wait", "stack-delete-complete", "--stack-name", app_stack)
    for start in range(0, len(artifacts), 1000):
        result = aws("s3api", "delete-objects", "--bucket", bucket, "--delete",
                     json.dumps({"Objects": artifacts[start:start + 1000], "Quiet": True}))
        if result.get("Errors"):
            raise SystemExit("Some app artifact versions could not be removed. Review S3 and retry.")
    for row in scoped_records():
        pk, sk = row["pk"]["S"], row["sk"]["S"]
        if sk == "settings#dashboard":
            widgets = row.get("widgets", {}).get("L", [])
            kept = [item for item in widgets if not owns_widget(item)]
            if len(kept) == len(widgets):
                continue
            aws("dynamodb", "update-item", "--table-name", table, "--key", key(pk, sk),
                "--update-expression", "SET widgets = :widgets ADD #version :one", "--condition-expression", "#version = :old",
                "--expression-attribute-names", '{"#version":"version"}',
                "--expression-attribute-values", json.dumps({":widgets": {"L": kept}, ":one": {"N": "1"}, ":old": row["version"]}))
            continue
        if sk == "app-control#" + app_id or sk == "apps#" + app_id:
            if pk != "wehrion-platform":
                continue
        aws("dynamodb", "delete-item", "--table-name", table, "--key", key(pk, sk))
    print("App stack, release prefix, and scoped Root records removed. Review the app's remaining runbook items before deleting its source.", flush=True)

if __name__ == "__main__":
    main()
