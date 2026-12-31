#!/usr/bin/env python3
"""Export, review, and install credential-free Wehrion app releases."""
import argparse
import base64
import binascii
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
LIMIT = 4_000_000
ID = re.compile(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*")
RELEASE = re.compile(r"\d+\.\d+\.\d+")
ROOT_FILES = {"APP.md", "REMOVE.md", "manifest.json", "setup.json", "aws.json", "platform-client.mjs"}
SOURCE_SUFFIXES = {".md", ".mjs", ".js", ".cjs", ".ts", ".jsx", ".tsx", ".css", ".html", ".json", ".svg", ".png", ".jpg", ".webp", ".woff2"}
SECRET = re.compile(rb"AKIA[A-Z0-9]{16}|ASIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-|svcacct-|ant-)?[A-Za-z0-9_-]{24,}|AIza[A-Za-z0-9_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----")

def require(condition, message):
    if not condition:
        raise SystemExit(message)

def read_json(path):
    try:
        return json.loads(path.read_text())
    except (ValueError, OSError) as error:
        raise SystemExit("Could not read " + str(path)) from error

def valid_id(value, max_length=32):
    return isinstance(value, str) and len(value) <= max_length and ID.fullmatch(value)

def valid_path(name):
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,199}", name):
        return False
    parts = name.split("/")
    if any(not part or part.startswith(".") or part.lower() in {
        "node_modules", "vendor", "secrets", "credentials", "data", "backups", "exports",
    } for part in parts):
        return False
    if name in ROOT_FILES or re.fullmatch(r"releases/\d+\.\d+\.\d+\.json", name):
        return True
    if len(parts) >= 2 and parts[0] == "install":
        return PurePosixPath(name).suffix.lower() in {".md", ".json", ".py", ".sh", ".mjs"}
    return len(parts) >= 2 and parts[0] in {"backend", "web"} and PurePosixPath(name).suffix.lower() in SOURCE_SUFFIXES

def setup_for(data):
    require(isinstance(data, dict) and data.get("contract") == 1, "Unsupported setup contract.")
    require(isinstance(data.get("summary"), str) and data["summary"].strip(), "Write setup instructions.")
    for name in ("steps", "resources", "files"):
        value = data.get(name)
        require(isinstance(value, list) and all(isinstance(item, str) and item.strip() for item in value),
                "Setup " + name + " must be a list of strings.")
    fields = data.get("fields")
    require(isinstance(fields, list) and len(fields) <= 20, "Declare up to 20 setup fields.")
    names = set()
    for field in fields:
        require(isinstance(field, dict) and valid_id(field.get("id"), 28) and field["id"] not in names
                and field.get("type") in {"text", "secret"} and type(field.get("required")) is bool
                and isinstance(field.get("label"), str) and field["label"].strip()
                and isinstance(field.get("help"), str) and field["help"].strip(), "Invalid or duplicate setup field.")
        require(set(field) == {"id", "type", "required", "label", "help"}, "Setup fields contain definitions only.")
        names.add(field["id"])
    require(len(data["files"]) == len(set(data["files"])) and all(valid_path(name) for name in data["files"]),
            "Setup includes a disallowed or duplicate source path.")
    return data

def selected_paths(directory, setup):
    releases = sorted("releases/" + path.name for path in (directory / "releases").glob("*.json"))
    paths = set(setup["files"]) | {"APP.md", "REMOVE.md", "manifest.json", "setup.json"} | set(releases)
    if (directory / "aws.json").is_file():
        paths.add("aws.json")
    require({"web/index.mjs", "backend/index.mjs"} <= paths, "Include both app entry points in setup files.")
    require(len(paths) <= 300, "Portable source supports up to 300 files.")
    return sorted(paths)

def secret_check(name, contents):
    require(not SECRET.search(contents), "Possible credential in portable file: " + name)
    if name == "aws.json":
        require(not re.search(rb"arn:aws[a-z-]*:[^:\" ]*:[^:\" ]*:[0-9]{12}:", contents),
                "Use destination account references instead of hard-coded AWS account ARNs.")

def export_bundle(directory, manifest, setup):
    files = {}
    for name in selected_paths(directory, setup):
        path = directory / name
        require(path.is_file() and all(not (directory / parent).is_symlink()
                for parent in (PurePosixPath(name), *PurePosixPath(name).parents)), "Missing or linked portable file: " + name)
        require(path.stat().st_size <= LIMIT, "Portable source file is too large: " + name)
        raw = path.read_bytes()
        secret_check(name, raw)
        files[name] = base64.b64encode(raw).decode("ascii")
    if manifest.get("widgets"):
        require("backend/widgets.mjs" in files, "Include the app widget source in setup files.")
    require(not setup["summary"].startswith("TODO:"), "Complete the portable setup instructions.")
    bundle = {"format": "wehrion-app", "version": 1, "app": {
        "id": manifest["id"], "title": manifest["title"], "release": manifest["version"],
    }, "setup": {key: setup[key] for key in ("summary", "steps", "resources", "fields")}, "files": files}
    encoded = json.dumps(bundle, separators=(",", ":"), sort_keys=True).encode()
    require(len(encoded) <= LIMIT, "Portable source bundle exceeds 4 MB.")
    return encoded

def decode_document(document):
    require(isinstance(document, dict), "Invalid portable file.")
    settings = {}
    if document.get("format") == "wehrion-install":
        require(document.get("version") == 1 and isinstance(document.get("settings"), dict), "Invalid installation plan.")
        settings, document = document["settings"], document.get("bundle")
    require(isinstance(document, dict) and document.get("format") == "wehrion-app" and document.get("version") == 1,
            "Unsupported portable app format.")
    files = document.get("files")
    require(isinstance(files, dict) and 6 <= len(files) <= 300, "Invalid app source inventory.")
    decoded = {}
    for name, data in files.items():
        require(valid_path(name) and isinstance(data, str), "Unsafe or invalid app source path.")
        try:
            raw = base64.b64decode(data, validate=True)
        except (ValueError, binascii.Error):
            raise SystemExit("Corrupt app source file: " + name)
        secret_check(name, raw)
        decoded[name] = raw
    try:
        manifest = json.loads(decoded["manifest.json"])
        setup = setup_for(json.loads(decoded["setup.json"]))
        descriptor = document["app"]
        app_id, release = manifest["id"], manifest["version"]
        require(valid_id(app_id) and RELEASE.fullmatch(release) and
                descriptor == {"id": app_id, "release": release, "title": manifest["title"]} and
                document["setup"] == {key: setup[key] for key in ("summary", "steps", "resources", "fields")},
                "The display metadata does not match the app source.")
        expected = set(setup["files"]) | {"APP.md", "REMOVE.md", "manifest.json", "setup.json"}
        if "aws.json" in decoded:
            expected.add("aws.json")
        expected.update(name for name in decoded if name.startswith("releases/"))
        require(set(decoded) == expected and {"backend/index.mjs", "web/index.mjs", f"releases/{release}.json"} <= expected,
                "The source inventory does not match setup.json.")
    except (KeyError, ValueError, TypeError):
        raise SystemExit("Invalid source manifest or setup document.")
    fields = {field["id"] for field in setup["fields"] if field["type"] == "text"}
    require(all(name in fields and isinstance(value, str) and len(value) <= 1000 for name, value in settings.items()),
            "The plan must contain only declared non-secret settings.")
    return manifest, setup, decoded, settings

def import_app(args):
    require(args.source.is_file() and args.source.stat().st_size <= LIMIT + 32_000, "Choose a portable bundle under 4 MB.")
    manifest, setup, files, settings = decode_document(read_json(args.source))
    app_id = manifest["id"]
    destination = ROOT / "apps" / app_id
    digest = hashlib.sha256(b"".join(name.encode() + b"\0" + content + b"\0" for name, content in sorted(files.items()))).hexdigest()
    print(json.dumps({"app": app_id, "release": manifest["version"], "sourceDigest": digest, "destination": str(destination),
                      "setup": {key: setup[key] for key in ("summary", "steps", "resources", "fields")},
                      "dependencies": manifest.get("uses", []), "files": sorted(files)}, indent=2), flush=True)

    def extract(directory):
        for name, content in files.items():
            target = directory / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)

    if args.review_dir:
        args.review_dir.mkdir(parents=True, exist_ok=False)
        extract(args.review_dir)
        print("Review copy written to " + str(args.review_dir), flush=True)
    if not args.apply:
        return
    require(args.apply == app_id, "--apply must repeat the exact app ID.")
    require(not destination.exists(), "An app directory already exists. Review it and use the normal app deploy command to resume an interrupted installation.")
    with tempfile.TemporaryDirectory(prefix="wehrion-import-", dir=destination.parent) as scratch:
        staging = Path(scratch) / app_id
        staging.mkdir()
        extract(staging)
        staging.rename(destination)
    with tempfile.TemporaryDirectory(prefix="wehrion-setup-") as scratch:
        plan = Path(scratch) / "settings.json"
        plan.write_text(json.dumps(settings))
        try:
            backend = destination / "backend"
            if (backend / "package-lock.json").is_file():
                subprocess.run(["npm", "ci", "--omit=dev", "--ignore-scripts"], cwd=backend, check=True)
            subprocess.run([sys.executable, "scripts/app.py", "deploy", app_id, "--settings", str(plan)],
                           cwd=ROOT, check=True)
        except (OSError, subprocess.CalledProcessError):
            raise SystemExit("Installation stopped. The app source remains available for review and retry.")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="command", required=True)
    export = actions.add_parser("export")
    export.add_argument("app")
    export.add_argument("--output", type=Path, required=True)
    install = actions.add_parser("import")
    install.add_argument("source", type=Path)
    install.add_argument("--review-dir", type=Path)
    install.add_argument("--apply", metavar="APP_ID")
    args = parser.parse_args()
    if args.command == "import":
        return import_app(args)
    require(valid_id(args.app), "Invalid app ID.")
    directory = ROOT / "apps" / args.app
    args.output.write_bytes(export_bundle(directory, read_json(directory / "manifest.json"),
                                         setup_for(read_json(directory / "setup.json"))))

if __name__ == "__main__":
    main()
