"""Writes the built-in exercises and foods into the web app, which works without a server.

Run it against an API on a freshly migrated database whenever a migration changes the catalog:
    python scripts/export_catalog.py http://localhost:8080

Exercise ids already in the file are kept, because sets on people's phones point at them.
"""
import json
import sys
import urllib.request
import uuid
from pathlib import Path

API = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080"
OUT = Path(__file__).resolve().parent.parent / "web/src/local/catalog"


def call(path, token=None, body=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode() if body is not None else None
    with urllib.request.urlopen(urllib.request.Request(API + "/api/v1" + path, data, headers), timeout=30) as response:
        return json.load(response)


def write(name, rows):
    lines = ",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in rows)
    (OUT / name).write_text(f"[\n{lines}\n]\n", encoding="utf-8", newline="\n")
    print(name, len(rows))


token = call("/auth/register", body={"email": f"catalog-{uuid.uuid4()}@liftlog.test", "password": uuid.uuid4().hex})["token"]

known = {}
if (OUT / "exercises.json").exists():
    known = {row["name"]: row["id"] for row in json.loads((OUT / "exercises.json").read_text(encoding="utf-8"))}
next_id = max(known.values(), default=0) + 1
exercises = []
for exercise in sorted(call("/exercises", token), key=lambda e: e["id"]):
    if exercise["name"] not in known:
        known[exercise["name"]] = next_id
        next_id += 1
    del exercise["custom"]
    exercises.append({**exercise, "id": known[exercise["name"]]})
write("exercises.json", exercises)
write("foods.json", call("/foods", token))
