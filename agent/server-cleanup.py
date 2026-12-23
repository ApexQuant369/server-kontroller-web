#!/usr/bin/env python3
import json, os, pathlib, shutil, sys, time

NOW = time.time()
POLICIES = [
    ("package-cache", pathlib.Path("/var/cache/apt/archives"), 7 * 86400, lambda p: p.suffix == ".deb"),
    ("rotated-logs", pathlib.Path("/var/log"), 30 * 86400, lambda p: p.suffix in {".gz", ".old"} or p.suffix[1:].isdigit()),
    ("stale-temp", pathlib.Path("/var/tmp"), 30 * 86400, lambda p: True),
]

def candidates():
    for category, root, age, match in POLICIES:
        if not root.exists(): continue
        for base, dirs, files in os.walk(root, followlinks=False):
            dirs[:] = [d for d in dirs if not pathlib.Path(base, d).is_symlink()]
            for name in files:
                path = pathlib.Path(base, name)
                try:
                    stat = path.lstat()
                    if path.is_symlink() or not path.is_file() or not match(path) or NOW - stat.st_mtime < age: continue
                    yield category, path, stat.st_size
                except OSError: continue

def run(clean):
    items, errors = {}, []
    for category, path, size in candidates():
        item = items.setdefault(category, {"category": category, "files": 0, "bytes": 0})
        if clean:
            try: path.unlink()
            except OSError as exc:
                errors.append(f"{category}: {path.name}: {exc}")
                continue
        item["files"] += 1; item["bytes"] += size
    values = list(items.values())
    return {"items": values, "files": sum(x["files"] for x in values), "bytes": sum(x["bytes"] for x in values), "errors": errors[:50], "dryRun": not clean}

if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in {"scan", "clean"}: raise SystemExit("usage: server-cleanup.py scan|clean")
    print(json.dumps(run(sys.argv[1] == "clean")))
