#!/usr/bin/env python3
"""Build and deploy one app without updating the Root stack."""
import argparse
import hashlib
import getpass
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

from portable import export_bundle, read_json, require, setup_for
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent.parent

def sh(*args):
    result = subprocess.run(args, cwd=ROOT, text=True, capture_output=True, check=False)
    if result.returncode:
        raise SystemExit(result.stderr.strip() or result.stdout.strip())
    return result.stdout

def ref(name):
    return {"Ref": name}

def sub(value):
    return {"Fn::Sub": value}

def attr(name, field):
    return {"Fn::GetAtt": [name, field]}

def aws_type(value):
    if value is None:
        return {"NULL": True}
    if isinstance(value, bool):
        return {"BOOL": value}
    if isinstance(value, (int, float)):
        return {"N": str(value)}
    if isinstance(value, str):
        return {"S": value}
    if isinstance(value, list):
        return {"L": [aws_type(item) for item in value]}
    return {"M": {name: aws_type(item) for name, item in value.items()}}

def manifest_for(app_id):
    source = """
      import { readApp } from './platform/manifest.mjs';
      const id = process.argv[1];
      console.log(JSON.stringify(readApp(new URL('./apps/' + id + '/', import.meta.url), id)));
    """
    return json.loads(sh("node", "--input-type=module", "-e", source, app_id))

def setup_name(field):
    return "Setup" + "".join(part.capitalize() for part in field["id"].split("-"))

def generate(app_id, directory, manifest, aws_config, setup):
    template = {
        "AWSTemplateFormatVersion": "2010-09-09",
        "Description": "Standalone Wehrion app " + app_id,
        "Parameters": {name: {"Type": "String"} for name in ("CodeBucket", "CodeKey", "RootOrigin", "RootApiId")},
        "Resources": {
            "AppLogs": {"Type": "AWS::Logs::LogGroup", "Properties": {
                "LogGroupName": sub("/aws/lambda/${AWS::StackName}"), "RetentionInDays": 14,
            }},
            "AppRole": {"Type": "AWS::IAM::Role", "Properties": {
                "AssumeRolePolicyDocument": {"Version": "2012-10-17", "Statement": [{
                    "Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole",
                }]},
                "Policies": [{"PolicyName": "AppPermissions", "PolicyDocument": {"Version": "2012-10-17", "Statement": [
                    {"Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": sub(
                        "arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/${AWS::StackName}:*")},
                    {"Effect": "Allow", "Action": "execute-api:Invoke", "Resource": sub(
                        "arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${RootApiId}/*/POST/api/platform/service/" + app_id)},
                    *aws_config.get("permissions", []),
                ]}}],
            }},
            "AppFunction": {"Type": "AWS::Lambda::Function", "DependsOn": "AppLogs", "Properties": {
                "FunctionName": ref("AWS::StackName"), "Runtime": "nodejs22.x", "Architectures": ["arm64"],
                "Handler": "runtime.handler", "Role": attr("AppRole", "Arn"), "MemorySize": 128, "Timeout": 9,
                "Tags": [{"Key": "WehrionApp", "Value": "true"}, {"Key": "WehrionAppId", "Value": app_id}],
                "Code": {"S3Bucket": ref("CodeBucket"), "S3Key": ref("CodeKey")},
                "Environment": {"Variables": {
                    **aws_config.get("environment", {}), "WEHRION_APP_ID": app_id, "WEHRION_ROOT": ref("RootOrigin"),
                }},
            }},
        },
        "Outputs": {"FunctionArn": {"Value": attr("AppFunction", "Arn")}, "RoleArn": {"Value": attr("AppRole", "Arn")}},
    }
    for name, resource in aws_config.get("resources", {}).items():
        if name in template["Resources"] or not re.fullmatch(r"[A-Za-z][A-Za-z0-9]*", name):
            raise SystemExit("Invalid or reserved resource ID " + name)
        template["Resources"][name] = resource

    for index, logical in enumerate(aws_config.get("serviceRoles", [])):
        if index >= 8 or template["Resources"].get(logical, {}).get("Type") != "AWS::IAM::Role" or logical == "AppRole":
            raise SystemExit("serviceRoles must name up to eight unique execution roles owned by this app")
        template["Outputs"][f"ServiceRole{index + 1}Arn"] = {"Value": attr(logical, "Arn")}

    function_properties = template["Resources"]["AppFunction"]["Properties"]
    env = function_properties["Environment"]["Variables"]
    role_statements = template["Resources"]["AppRole"]["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]
    for field in setup["fields"]:
        logical = setup_name(field)
        env_key = "WEHRION_INPUT_" + field["id"].replace("-", "_").upper()
        require(env_key not in env and env_key + "_ARN" not in env and logical not in template["Parameters"] and logical not in template["Resources"],
                "Setup field collides with another app resource or environment setting.")
        if field["type"] == "text":
            template["Parameters"][logical] = {"Type": "String", "MaxLength": 1000}
            if not field["required"]:
                template["Parameters"][logical]["Default"] = ""
            env[env_key] = ref(logical)
        else:
            template["Resources"][logical] = {"Type": "AWS::SecretsManager::Secret", "Properties": {
                "Name": sub("${AWS::StackName}/setup/" + field["id"]),
                "Description": "Wehrion app installation credential: " + field["label"][:150],
            }}
            env[env_key + "_ARN"] = ref(logical)
            role_statements.append({"Effect": "Allow", "Action": "secretsmanager:GetSecretValue", "Resource": ref(logical)})

    backend = directory / "backend"
    if (backend / "package-lock.json").is_file() and not (backend / "node_modules").is_dir():
        raise SystemExit("Run npm ci --omit=dev in " + str(backend))
    code = io.BytesIO()
    with ZipFile(code, "w", compression=ZIP_DEFLATED) as archive:
        def put(name, data):
            item = ZipInfo(name)
            item.compress_type = ZIP_DEFLATED
            item.external_attr = 0o644 << 16
            archive.writestr(item, data)

        put("runtime.mjs", (ROOT / "platform/app-runtime.mjs").read_bytes())
        put("platform-client.mjs", (ROOT / "platform/client.mjs").read_bytes())
        for section in ("backend", "web"):
            for file in sorted((directory / section).rglob("*")):
                path = file.relative_to(directory)
                if file.is_file() and not file.is_symlink() and not any(
                    part.startswith((".env", ".git", ".DS_Store", ".npmrc")) for part in path.parts
                ):
                    put(path.as_posix(), file.read_bytes())
        sdk_dir = ROOT / "node_modules"
        if not (sdk_dir / "@smithy/signature-v4").is_dir():
            raise SystemExit("Run npm ci --omit=dev in the workspace before packaging.")
        for file in sorted(sdk_dir.rglob("*")):
            if file.is_file() and not file.is_symlink() and not any(
                part.startswith((".env", ".git", ".DS_Store", ".npmrc")) for part in file.relative_to(sdk_dir).parts
            ):
                put(file.relative_to(ROOT).as_posix(), file.read_bytes())

    build = ROOT / ".build" / "apps" / app_id
    build.mkdir(parents=True, exist_ok=True)
    template_text = json.dumps(template, indent=2) + "\n"
    (build / "stack.json").write_text(template_text)
    (build / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    (build / "app.zip").write_bytes(code.getvalue())
    portable = export_bundle(directory, manifest, setup)
    (build / "app.wehrion.json").write_bytes(portable)
    descriptor = json.dumps(manifest, sort_keys=True).encode()
    release = hashlib.sha256(code.getvalue() + template_text.encode() + descriptor + portable).hexdigest()
    return build, release

def console_url(kind, physical, region):
    from urllib.parse import quote
    name = quote(physical, safe="")
    endpoints = {
        "AWS::Lambda::Function": f"https://{region}.console.aws.amazon.com/lambda/home?region={region}#/functions/{name}",
        "AWS::S3::Bucket": f"https://s3.console.aws.amazon.com/s3/buckets/{name}?region={region}",
        "AWS::DynamoDB::Table": f"https://{region}.console.aws.amazon.com/dynamodbv2/home?region={region}#table?name={name}",
        "AWS::IAM::Role": f"https://console.aws.amazon.com/iam/home#/roles/details/{name}",
        "AWS::SQS::Queue": f"https://{region}.console.aws.amazon.com/sqs/v3/home?region={region}#/queues/{name}",
        "AWS::Logs::LogGroup": f"https://{region}.console.aws.amazon.com/cloudwatch/home?region={region}#logsV2:log-groups",
    }
    return endpoints.get(kind, "")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["build", "deploy"])
    parser.add_argument("id")
    parser.add_argument("--settings", type=Path, help="JSON with declared, non-secret installation values")
    parser.add_argument("--configure", action="store_true", help="Prompt for replacement provider credentials")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", args.id) or len(args.id) > 32:
        parser.error("invalid app ID")
    region = os.environ.get("AWS_REGION", "us-east-1")
    root_stack = os.environ.get("MERIDIAN_STACK", "meridian-workspace")
    stack = "wehrion-app-" + args.id
    app_dir = ROOT / "apps" / args.id
    backend_config = app_dir / "aws.json"
    manifest = manifest_for(args.id)
    config = json.loads(backend_config.read_text()) if backend_config.exists() else {}
    setup = setup_for(read_json(app_dir / "setup.json"))
    build, digest = generate(args.id, app_dir, manifest, config, setup)
    print(build, flush=True)
    if args.command == "build":
        return

    def aws(*params):
        return sh("aws", "--region", region, "--no-cli-pager", *params)

    root = json.loads(aws("cloudformation", "describe-stacks", "--stack-name", root_stack, "--output", "json"))["Stacks"][0]
    root_outputs = {row["OutputKey"]: row["OutputValue"] for row in root["Outputs"]}
    root_params = {row["ParameterKey"]: row["ParameterValue"] for row in root["Parameters"]}
    bucket = root_params["DeployBucket"]
    api_id = root_outputs.get("WorkspaceApiId") or aws(
        "cloudformation", "describe-stack-resource", "--stack-name", root_stack, "--logical-resource-id", "Api",
        "--query", "StackResourceDetail.PhysicalResourceId", "--output", "text").strip()
    table = root_outputs.get("WorkspaceTable") or aws(
        "cloudformation", "describe-stack-resource", "--stack-name", root_stack, "--logical-resource-id", "Data",
        "--query", "StackResourceDetail.PhysicalResourceId", "--output", "text").strip()
    for connection in manifest.get("uses", []):
        app_name, endpoint = connection.split("/", 1)
        operation, version = endpoint.split("@", 1)
        key = json.dumps({"pk": {"S": "wehrion-platform"}, "sk": {"S": "apps#" + app_name}})
        provider = json.loads(aws("dynamodb", "get-item", "--table-name", table, "--key", key,
                                  "--consistent-read", "--output", "json") or "{}")
        operations = provider.get("Item", {}).get("manifest", {}).get("M", {}).get("operations", {}).get("M", {})
        spec = operations.get(operation, {}).get("M", {})
        require(spec.get("shared", {}).get("BOOL") and spec.get("version", {}).get("N") == version,
                "The destination workspace needs a compatible provider for " + connection)
    installed_status = subprocess.run(
        ["aws", "--region", region, "--no-cli-pager", "cloudformation", "describe-stacks", "--stack-name", stack, "--output", "json"],
        capture_output=True, text=True,
    )
    if installed_status.returncode and "does not exist" not in installed_status.stderr:
        raise SystemExit(installed_status.stderr.strip())
    existing_stack = not installed_status.returncode
    provided = read_json(args.settings) if args.settings else {}
    text_fields = {field["id"] for field in setup["fields"] if field["type"] == "text"}
    require(isinstance(provided, dict) and all(name in text_fields and isinstance(value, str) and len(value) <= 1000
            for name, value in provided.items()), "Supply only declared non-secret setup values.")
    parameters, secrets = [], {}
    for field in setup["fields"]:
        name = field["id"]
        if field["type"] == "text":
            value = provided.get(name, "").strip()
            if not value and field["required"] and (args.settings or not existing_stack):
                value = input(field["label"] + ": ").strip()
                require(value and len(value) <= 1000, "A valid required value is needed.")
            if value or args.settings:
                parameters.append(setup_name(field) + "=" + value)
            continue
        secret_name = stack + "/setup/" + name
        has_value = False
        if existing_stack and not args.configure:
            current = subprocess.run(["aws", "--region", region, "--no-cli-pager", "secretsmanager", "describe-secret",
                                      "--secret-id", secret_name, "--output", "json"], capture_output=True, text=True)
            if not current.returncode:
                has_value = any("AWSCURRENT" in labels for labels in json.loads(current.stdout).get("VersionIdsToStages", {}).values())
            elif "ResourceNotFoundException" not in current.stderr:
                raise SystemExit(current.stderr.strip())
        if has_value or (existing_stack and not args.configure and not field["required"]):
            continue
        value = getpass.getpass(field["label"] + " (hidden; Enter skips optional values): ")
        require(value or not field["required"], "Required credential is missing.")
        if value:
            secrets[secret_name] = value
    prefix = f"apps/{args.id}/releases/{manifest['version']}/"
    marker = prefix + "release.json"
    control_key = json.dumps({"pk": {"S": "wehrion-platform"}, "sk": {"S": "app-control#" + args.id}})
    control = json.loads(aws("dynamodb", "get-item", "--table-name", table, "--key", control_key,
                            "--consistent-read", "--output", "json") or "{}")
    if control.get("Item", {}).get("status", {}).get("S") == "removing":
        raise SystemExit("This app is being removed.")
    existing = aws("s3api", "list-objects-v2", "--bucket", bucket, "--prefix", marker,
                   "--no-paginate", "--query", "KeyCount", "--output", "text").strip()
    if existing not in ("None", "0"):
        aws("s3", "cp", f"s3://{bucket}/{marker}", str(build / "previous.json"), "--only-show-errors")
        if json.loads((build / "previous.json").read_text())["digest"] != digest:
            raise SystemExit("This release is already published. Increment the app version and add a release entry.")
    code_key = prefix + "app-" + digest[:24] + ".zip"
    (build / "release.json").write_text(json.dumps({"digest": digest, "manifest": manifest}, indent=2))
    for source, destination in [("app.zip", code_key), ("stack.json", prefix + "stack.json"), ("release.json", marker), ("app.wehrion.json", prefix + "app.wehrion.json")]:
        aws("s3", "cp", str(build / source), f"s3://{bucket}/{destination}", "--only-show-errors")
    print("Deploying " + stack, flush=True)
    print(aws("cloudformation", "deploy", "--stack-name", stack, "--template-file", str(build / "stack.json"),
              "--capabilities", "CAPABILITY_IAM", "--no-fail-on-empty-changeset",
              "--tags", "WehrionAppId=" + args.id,
              "--parameter-overrides", "CodeBucket=" + bucket, "CodeKey=" + code_key,
              "RootApiId=" + api_id, "RootOrigin=" + root_outputs["WorkspaceUrl"], *parameters))
    if secrets:
        with tempfile.TemporaryDirectory(prefix="wehrion-secrets-") as directory:
            secret_file = Path(directory) / "secret"
            for name, value in secrets.items():
                secret_file.write_text(value)
                secret_file.chmod(0o600)
                try:
                    aws("secretsmanager", "put-secret-value", "--secret-id", name,
                        "--secret-string", "file://" + str(secret_file))
                finally:
                    secret_file.unlink()
    installed = json.loads(aws("cloudformation", "describe-stacks", "--stack-name", stack, "--output", "json"))["Stacks"][0]
    outputs = {row["OutputKey"]: row["OutputValue"] for row in installed["Outputs"]}
    resources = json.loads(aws("cloudformation", "list-stack-resources", "--stack-name", stack,
                               "--output", "json"))["StackResourceSummaries"]
    notes = {
        "AppFunction": "On-demand arm64 Lambda. Node.js 22, 128 MiB memory and a 9-second timeout.",
        "AppLogs": "Application logs are retained for 14 days.",
        "AppRole": "App execution role with its own log group and app-specific Root service route.",
        **config.get("resourceNotes", {}),
    }
    inventory = [{
        "name": row["LogicalResourceId"], "type": row["ResourceType"], "physical": row["PhysicalResourceId"],
        "region": region, "info": notes.get(row["LogicalResourceId"], ""),
        "url": console_url(row["ResourceType"], row["PhysicalResourceId"], region),
    } for row in resources if row.get("PhysicalResourceId") and row["ResourceStatus"] != "DELETE_COMPLETE"]
    item = {
        "pk": "wehrion-platform", "sk": "apps#" + args.id, "id": args.id, "manifest": manifest,
        "stack": stack, "stackUrl": f"https://{region}.console.aws.amazon.com/cloudformation/home?region={region}#/stacks/stackinfo?stackId={installed['StackId']}",
        "portableKey": prefix + "app.wehrion.json",
        "resources": inventory, "functionArn": outputs["FunctionArn"], "roleArn": outputs["RoleArn"],
        "serviceRoleArns": [arn for name, arn in outputs.items() if re.fullmatch(r"ServiceRole[1-8]Arn", name)],
        "region": region, "version": 1,
    }
    if len(json.dumps(item).encode()) > 300_000:
        raise SystemExit("This app's registry manifest is too large. Keep the UI inventory concise.")
    (build / "registry.json").write_text(json.dumps(aws_type(item)["M"]))
    aws("dynamodb", "put-item", "--table-name", table, "--item", "file://" + str(build / "registry.json"))
    print("Registered " + root_outputs["WorkspaceUrl"] + "/apps/" + args.id)

if __name__ == "__main__":
    main()
