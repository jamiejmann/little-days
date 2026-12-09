#!/usr/bin/env python3
"""Upload the approved Babyway no-Dad app preview (886x1920, 17 s) to the version 1.0 en-US iPhone preview sets
(IPHONE_67 = 6.9" and IPHONE_61 = 6.3"), then set the poster frame. MODE=inspect (read only, default) or apply.
Idempotent. Never submits for review. Touches nothing except app preview sets. Prints no secrets."""
import os, sys, time, json, base64, hashlib, urllib.request, urllib.error
import jwt

MODE = os.environ.get("MODE", "inspect")
APP_ID = "6838328299"
VERSION_STRING = "1.0"
LOCALE = "en-US"
BASE = "https://api.appstoreconnect.apple.com"
FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "appstore-media", "preview",
                    "babyway-app-preview-iphone-886x1920-noDad-h264.mp4")
FILE_NAME = "babyway-app-preview-iphone-886x1920-noDad-h264.mp4"
POSTER = "00:00:11:00"          # Last 24h view is on screen from ~8.8 s to the end (17 s)
TARGETS = ["IPHONE_67", "IPHONE_61"]

p8 = os.environ["ASC_KEY_P8"].strip()
if "BEGIN PRIVATE KEY" not in p8:
    p8 = base64.b64decode(p8).decode()
def token():
    return jwt.encode({"iss": os.environ["ASC_ISSUER_ID"].strip(), "iat": int(time.time()), "exp": int(time.time()) + 900,
                       "aud": "appstoreconnect-v1"}, p8, algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"].strip(), "typ": "JWT"})
def say(*a): print(*a, flush=True)

def api(method, path, body=None, ok404=False, soft=False):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + token(), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        if ok404 and e.code == 404:
            return None
        try: errs = [(x.get("code"), x.get("title"), x.get("detail")) for x in json.loads(e.read().decode()).get("errors", [])]
        except Exception: errs = "?"
        say("HTTP", e.code, method, path.split("?")[0], errs)
        if soft: return {"__error__": e.code}
        raise SystemExit(1)

if not os.path.exists(FILE):
    say("MISSING LOCAL FILE", FILE); raise SystemExit(1)
SIZE = os.path.getsize(FILE); MD5 = hashlib.md5(open(FILE, "rb").read()).hexdigest()
say("LOCAL PREVIEW", FILE_NAME, "bytes", SIZE, "md5", MD5)

vs = api("GET", f"/v1/apps/{APP_ID}/appStoreVersions?filter[platform]=IOS&limit=20")["data"]
vers = [v for v in vs if v["attributes"].get("versionString") == VERSION_STRING]
if len(vers) != 1:
    say("STOP: expected exactly one iOS version", VERSION_STRING, "found", len(vers)); raise SystemExit(1)
ver = vers[0]; vstate = ver["attributes"].get("appStoreState")
say("VERSION", ver["attributes"]["versionString"], "state", vstate)
locs = api("GET", f"/v1/appStoreVersions/{ver['id']}/appStoreVersionLocalizations?limit=50")["data"]
loc = next((l for l in locs if l["attributes"]["locale"] == LOCALE), None)
if not loc:
    say("STOP: no", LOCALE, "localization"); raise SystemExit(1)
LOC_ID = loc["id"]

def list_sets():
    out = {}
    for s in api("GET", f"/v1/appStoreVersionLocalizations/{LOC_ID}/appPreviewSets?limit=50")["data"]:
        pv = api("GET", f"/v1/appPreviewSets/{s['id']}/appPreviews?limit=50")["data"]
        items = []
        for x in pv:
            a = x["attributes"]
            items.append({"id": x["id"], "name": a.get("fileName"), "size": a.get("fileSize"), "md5": a.get("sourceFileChecksum"),
                          "state": (a.get("videoDeliveryState") or {}).get("state"), "errors": (a.get("videoDeliveryState") or {}).get("errors"),
                          "poster": a.get("previewFrameTimeCode"), "mime": a.get("mimeType")})
        out.setdefault(s["attributes"]["previewType"], []).append({"id": s["id"], "items": items})
    return out

def show(sets, title):
    say("=== " + title + " ===")
    if not sets: say("  (no app preview sets)")
    for ptype, lst in sets.items():
        for s in lst:
            say(f"  PREVIEW SET {ptype} id={s['id']} count={len(s['items'])}")
            for i, it in enumerate(s["items"], 1):
                say(f"     {i}. {it['name']} bytes={it['size']} md5={it['md5']} state={it['state']} poster={it['poster']} mime={it['mime']}"
                    + (f" errors={it['errors']}" if it["errors"] else ""))

def ours(it):
    return it["name"] == FILE_NAME and it["size"] == SIZE and (it["md5"] or "").lower() == MD5

sets = list_sets()
show(sets, "CURRENT PREVIEW STATE")
plan = []
for ptype in TARGETS:
    ex = sets.get(ptype, [])
    if len(ex) > 1:
        say("STOP: more than one preview set for", ptype); raise SystemExit(1)
    if not ex or not ex[0]["items"]:
        plan.append(f"{ptype}: create set (if needed) and upload the preview")
    elif len(ex[0]["items"]) == 1 and ours(ex[0]["items"][0]):
        plan.append(f"{ptype}: our preview already present (state {ex[0]['items'][0]['state']}) -> no re-upload; poster {'ok' if ex[0]['items'][0]['poster'] == POSTER else 'will be set to ' + POSTER}")
    else:
        say(f"STOP: {ptype} preview set has other preview(s); refusing to touch it automatically."); raise SystemExit(1)
other = [k for k in sets if k not in TARGETS]
if other: say("Other preview sets present (left alone):", other)
say("PLAN:"); [say("  -", p) for p in plan]

if MODE != "apply":
    say("INSPECT ONLY. Nothing changed."); raise SystemExit(0)
if vstate not in ("PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED"):
    say("STOP: version state", vstate, "is not editable; nothing changed."); raise SystemExit(2)

def upload(set_id):
    res = api("POST", "/v1/appPreviews", {"data": {"type": "appPreviews", "attributes": {"fileName": FILE_NAME, "fileSize": SIZE, "mimeType": "video/mp4"},
              "relationships": {"appPreviewSet": {"data": {"type": "appPreviewSets", "id": set_id}}}}}, soft=True)
    if "__error__" in res: return None
    res = res["data"]
    data = open(FILE, "rb").read()
    for op in res["attributes"]["uploadOperations"]:
        chunk = data[op["offset"]: op["offset"] + op["length"]]
        hdrs = {h["name"]: h["value"] for h in (op.get("requestHeaders") or [])}
        req = urllib.request.Request(op["url"], data=chunk, method=op["method"], headers=hdrs)
        with urllib.request.urlopen(req, timeout=600) as r:
            r.read()
    c = api("PATCH", f"/v1/appPreviews/{res['id']}", {"data": {"type": "appPreviews", "id": res["id"],
        "attributes": {"uploaded": True, "sourceFileChecksum": MD5}}}, soft=True)
    if "__error__" in c: return None
    return res["id"]

results = {}
for ptype in TARGETS:
    ex = list_sets().get(ptype, [])
    if ex and len(ex[0]["items"]) == 1 and ours(ex[0]["items"][0]):
        pid = ex[0]["items"][0]["id"]; say(ptype, "already has our preview; skip upload")
    elif ex and not ex[0]["items"]:
        pid = upload(ex[0]["id"])
    elif not ex:
        cs = api("POST", "/v1/appPreviewSets", {"data": {"type": "appPreviewSets", "attributes": {"previewType": ptype},
            "relationships": {"appStoreVersionLocalization": {"data": {"type": "appStoreVersionLocalizations", "id": LOC_ID}}}}}, soft=True)
        if "__error__" in cs:
            say(ptype, "could not create preview set"); results[ptype] = "SET_REJECTED"; continue
        say("created preview set", ptype, cs["data"]["id"])
        pid = upload(cs["data"]["id"])
    else:
        say(ptype, "unexpected content; skip"); results[ptype] = "SKIPPED"; continue
    if not pid:
        say(ptype, "upload rejected by Apple"); results[ptype] = "UPLOAD_REJECTED"; continue
    results[ptype] = pid
    say(ptype, "uploaded, preview id", pid)

# poll processing
deadline = time.time() + 15 * 60
while True:
    sets = list_sets()
    states = {}
    for ptype, pid in results.items():
        if not isinstance(pid, str) or pid in ("SET_REJECTED", "UPLOAD_REJECTED", "SKIPPED"): continue
        for s in sets.get(ptype, []):
            for it in s["items"]:
                if it["id"] == pid: states[ptype] = it["state"]
    if states and all(s in ("COMPLETE", "FAILED") for s in states.values()): break
    if time.time() > deadline: say("poll timeout"); break
    time.sleep(20)
say("PROCESSING:", states)

# poster frame on completed previews
for ptype, pid in results.items():
    if states.get(ptype) == "COMPLETE":
        r = api("PATCH", f"/v1/appPreviews/{pid}", {"data": {"type": "appPreviews", "id": pid, "attributes": {"previewFrameTimeCode": POSTER}}}, soft=True)
        say(ptype, "poster frame set to", POSTER if "__error__" not in r else "FAILED")

time.sleep(3)
show(list_sets(), "FINAL PREVIEW STATE")
