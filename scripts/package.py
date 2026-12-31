from pathlib import Path
import hashlib
import json
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parent.parent
output = root / ".build"
output.mkdir(exist_ok=True)

def package(name, files):
    target = output / (name + ".zip")
    with ZipFile(target, "w", compression=ZIP_DEFLATED, compresslevel=6) as archive:
        for file, destination in sorted(files, key=lambda entry: str(entry[1])):
            info = ZipInfo(str(destination))
            info.compress_type = ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, file.read_bytes())
    digest = hashlib.sha256(target.read_bytes()).hexdigest()[:24]
    return {"path": str(target), "key": f"meridian/{name}-{digest}.zip"}

if not (root / "node_modules/aws-jwt-verify").is_dir():
    raise SystemExit("Run npm ci --omit=dev before packaging.")
core_files = [(root / "package.json", Path("package.json"))]
for folder in ("server", "public", "node_modules"):
    core_files.extend(
        (file, file.relative_to(root)) for file in (root / folder).rglob("*")
        if file.is_file() and not file.is_symlink() and ".DS_Store" not in file.parts
    )

core_files.append((root / "platform/widgets.mjs", Path("platform/widgets.mjs")))
bundle = [{**package("core", core_files), "parameter": "CoreCodeKey"}]
(output / "workspace.json").write_text((root / "infra/workspace.json").read_text())
(output / "bundle.json").write_text(json.dumps(bundle, indent=2) + "\n")
for artifact in bundle:
    print(artifact["parameter"], artifact["path"], artifact["key"], sep="\t")
