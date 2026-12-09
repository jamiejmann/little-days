#!/usr/bin/env python3
"""Upload Babyway Option A App Store screenshots (7 slides) to the version 1.0 en-US regular iPhone sets, then remove the 5 old
images in the iMessage screenshot set. MODE=inspect (read only, default) or apply. Idempotent. Prints no secrets."""
import os, sys, time, json, base64, hashlib, struct, urllib.request, urllib.error
import jwt

MODE = os.environ.get("MODE", "inspect")
APP_ID = "6838328299"
VERSION_STRING = "1.0"
LOCALE = "en-US"
BASE = "https://api.appstoreconnect.apple.com"
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "appstore-media", "optionA")
NAMES = ["01-today.png", "02-family.png", "03-feed.png", "04-charts.png", "05-pediatrician.png", "06-diaper.png", "07-growth.png"]
TARGETS = [("APP_IPHONE_67", "6.9", (1320, 2868)), ("APP_IPHONE_61", "6.3", (1206, 2622))]  # 6.9" large, 6.3" medium (required)
IMESSAGE_TYPE = "IMESSAGE_APP_IPHONE_61"

p8 = os.environ["ASC_KEY_P8"].strip()
if "BEGIN PRIVATE KEY" not in p8:
    p8 = base64.b64decode(p8).decode()
def token():
    return jwt.encode({"iss": os.environ["ASC_ISSUER_ID"].strip(), "iat": int(time.time()), "exp": int(time.time()) + 900,
                       "aud": "appstoreconnect-v1"}, p8, algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"].strip(), "typ": "JWT"})
def say(*a): print(*a, flush=True)

def api(method, path, body=None, ok404=False):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + token(), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        if ok404 and e.code == 404:
            return None
        try: errs = [(x.get("code"), x.get("title"), x.get("detail")) for x in json.loads(e.read().decode()).get("errors", [])]
        except Exception: errs = "?"
        say("HTTP", e.code, method, path.split("?")[0], errs)
        raise SystemExit(1)

def png_size(path):
    with open(path, "rb") as f:
        h = f.read(24)
    return struct.unpack(">II", h[16:24])
def md5(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()

# ---- local files ----
local = {}
for dtype, folder, size in TARGETS:
    files = []
    for n in NAMES:
        p = os.path.join(ROOT, folder, n)
        if not os.path.exists(p):
            say("MISSING LOCAL FILE", p); raise SystemExit(1)
        if png_size(p) != size:
            say("WRONG SIZE", p, png_size(p), "expected", size); raise SystemExit(1)
        files.append({"name": n, "path": p, "md5": md5(p), "size": os.path.getsize(p)})
    local[dtype] = files
say("LOCAL FILES OK:", {d: len(local[d]) for d in local})

# ---- locate version + localization ----
vs = api("GET", f"/v1/apps/{APP_ID}/appStoreVersions?filter[platform]=IOS&limit=20")["data"]
vers = [v for v in vs if v["attributes"].get("versionString") == VERSION_STRING]
if len(vers) != 1:
    say("STOP: expected exactly one iOS version", VERSION_STRING, "found", len(vers)); raise SystemExit(1)
ver = vers[0]
vstate = ver["attributes"].get("appStoreState")
say("VERSION", ver["attributes"]["versionString"], "state", vstate)
locs = api("GET", f"/v1/appStoreVersions/{ver['id']}/appStoreVersionLocalizations?limit=50")["data"]
loc = next((l for l in locs if l["attributes"]["locale"] == LOCALE), None)
if not loc:
    say("STOP: no", LOCALE, "localization"); raise SystemExit(1)
LOC_ID = loc["id"]

def list_sets():
    out = {}
    for s in api("GET", f"/v1/appStoreVersionLocalizations/{LOC_ID}/appScreenshotSets?limit=50")["data"]:
        shots = api("GET", f"/v1/appScreenshotSets/{s['id']}/appScreenshots?limit=50")["data"]
        items = []
        for x in shots:
            a = x["attributes"]
            st = (a.get("assetDeliveryState") or {}).get("state")
            img = a.get("imageAsset") or {}
            items.append({"id": x["id"], "name": a.get("fileName"), "md5": a.get("sourceFileChecksum"), "state": st,
                          "w": img.get("width"), "h": img.get("height")})
        out.setdefault(s["attributes"]["screenshotDisplayType"], []).append({"id": s["id"], "items": items})
    return out

def show(sets, title):
    say("=== " + title + " ===")
    if not sets: say("  (no screenshot sets)")
    for dtype, lst in sets.items():
        for s in lst:
            say(f"  SET {dtype} id={s['id']} count={len(s['items'])}")
            for i, it in enumerate(s["items"], 1):
                say(f"     {i}. {it['name']} {it['w']}x{it['h']} state={it['state']} md5={(it['md5'] or '')[:10]}")

def set_matches(s, files):
    its = s["items"]
    return len(its) == len(files) and all(it["name"] == f["name"] and (it["md5"] or "").lower() == f["md5"] and it["state"] == "COMPLETE"
                                          for it, f in zip(its, files))

sets = list_sets()
show(sets, "CURRENT STATE")
plan = []
for dtype, folder, size in TARGETS:
    existing = sets.get(dtype, [])
    if len(existing) > 1:
        say("STOP: more than one set for", dtype); raise SystemExit(1)
    if not existing:
        plan.append(f"{dtype}: create set and upload 7 screenshots")
    elif set_matches(existing[0], local[dtype]):
        plan.append(f"{dtype}: already has the 7 Option A screenshots in order, COMPLETE -> no change")
    elif not existing[0]["items"]:
        plan.append(f"{dtype}: empty set exists; upload 7 screenshots into it")
    else:
        say(f"STOP: {dtype} set exists but does not match Option A exactly; refusing to touch it automatically."); raise SystemExit(1)
imsg = sets.get(IMESSAGE_TYPE, [])
imsg_items = [it for s in imsg for it in s["items"]]
plan.append(f"{IMESSAGE_TYPE}: {len(imsg_items)} image(s) present -> " + ("delete them" if imsg_items else "already empty, no change"))
say("PLAN:"); [say("  -", p) for p in plan]

if MODE != "apply":
    say("INSPECT ONLY. Nothing changed."); raise SystemExit(0)
if vstate not in ("PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED"):
    say("STOP: version state", vstate, "is not editable; nothing changed."); raise SystemExit(2)

def upload_one(set_id, f):
    res = api("POST", "/v1/appScreenshots", {"data": {"type": "appScreenshots", "attributes": {"fileName": f["name"], "fileSize": f["size"]},
              "relationships": {"appScreenshotSet": {"data": {"type": "appScreenshotSets", "id": set_id}}}}})["data"]
    data = open(f["path"], "rb").read()
    for op in res["attributes"]["uploadOperations"]:
        chunk = data[op["offset"]: op["offset"] + op["length"]]
        hdrs = {h["name"]: h["value"] for h in (op.get("requestHeaders") or [])}
        req = urllib.request.Request(op["url"], data=chunk, method=op["method"], headers=hdrs)
        with urllib.request.urlopen(req, timeout=180) as r:
            r.read()
    api("PATCH", f"/v1/appScreenshots/{res['id']}", {"data": {"type": "appScreenshots", "id": res["id"],
        "attributes": {"uploaded": True, "sourceFileChecksum": f["md5"]}}})
    return res["id"]

def wait_complete(set_id, tries=40):
    for _ in range(tries):
        shots = api("GET", f"/v1/appScreenshotSets/{set_id}/appScreenshots?limit=50")["data"]
        states = [(x["attributes"].get("assetDeliveryState") or {}).get("state") for x in shots]
        if states and all(s == "COMPLETE" for s in states): return True
        if any(s == "FAILED" for s in states):
            say("  asset FAILED:", [ (x["attributes"].get("fileName"), (x["attributes"].get("assetDeliveryState") or {}).get("errors")) for x in shots]); return False
        time.sleep(6)
    return False

for dtype, folder, size in TARGETS:
    existing = sets.get(dtype, [])
    if existing and set_matches(existing[0], local[dtype]):
        say(dtype, "already complete; skip upload"); continue
    if existing:
        set_id = existing[0]["id"]
    else:
        set_id = api("POST", "/v1/appScreenshotSets", {"data": {"type": "appScreenshotSets", "attributes": {"screenshotDisplayType": dtype},
            "relationships": {"appStoreVersionLocalization": {"data": {"type": "appStoreVersionLocalizations", "id": LOC_ID}}}}})["data"]["id"]
        say("created set", dtype, set_id)
    ids = []
    for f in local[dtype]:
        ids.append(upload_one(set_id, f)); say("  uploaded", dtype, f["name"])
    api("PATCH", f"/v1/appScreenshotSets/{set_id}/relationships/appScreenshots", {"data": [{"type": "appScreenshots", "id": i} for i in ids]})
    ok = wait_complete(set_id)
    say(dtype, "processing COMPLETE" if ok else "NOT complete yet")
    if not ok:
        say("STOP before deleting anything: uploads not complete."); raise SystemExit(3)

# confirm both target sets match before touching the iMessage set
sets = list_sets()
for dtype, folder, size in TARGETS:
    ex = sets.get(dtype, [])
    if not (ex and set_matches(ex[0], local[dtype])):
        say("STOP before deleting: ", dtype, "does not match Option A."); show(sets, "STATE"); raise SystemExit(3)

for s in sets.get(IMESSAGE_TYPE, []):
    for it in s["items"]:
        api("DELETE", f"/v1/appScreenshots/{it['id']}")
        say("deleted old iMessage image", it["name"])

time.sleep(3)
show(list_sets(), "FINAL STATE")
