#!/usr/bin/env python3
"""Manual Beta App Review submission helper for Babyway build 13. Prints no secrets and no personal contact details."""
import os, sys, time, json, base64, urllib.request, urllib.error
import jwt  # pyjwt

MODE = os.environ.get("MODE", "inspect")
APP_ID = "6838328299"
BUILD_VERSION = os.environ.get("BUILD_VERSION", "13")
GROUP_NAME = "Public Beta"
WHAT_TO_TEST = os.environ.get("WHAT_TO_TEST", "").strip()
APPLY_GROUPS = [g.strip() for g in os.environ.get("GROUPS", GROUP_NAME).split(",") if g.strip()]
KEEP_REVIEW_DETAIL = os.environ.get("KEEP_REVIEW_DETAIL", "false").strip().lower() == "true"
BASE = "https://api.appstoreconnect.apple.com"

p8 = os.environ["ASC_KEY_P8"].strip()
if "BEGIN PRIVATE KEY" not in p8:
    p8 = base64.b64decode(p8).decode()
def token():
    return jwt.encode({"iss": os.environ["ASC_ISSUER_ID"].strip(), "iat": int(time.time()), "exp": int(time.time()) + 900,
                       "aud": "appstoreconnect-v1"}, p8, algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"].strip(), "typ": "JWT"})
TOK = token()

def api(method, path, body=None, ok_404=False):
    req = urllib.request.Request(BASE + path if path.startswith("/") else path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + TOK, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        txt = e.read().decode()
        if ok_404 and e.code == 404:
            return None
        try:
            errs = [(x.get("code"), x.get("title"), x.get("detail")) for x in json.loads(txt).get("errors", [])]
        except Exception:
            errs = txt[:300]
        print("HTTP", e.code, method, path.split("?")[0], errs)
        raise SystemExit(1)

def say(*a): print(*a, flush=True)

# 1. Build
b = api("GET", f"/v1/builds?filter[app]={APP_ID}&filter[version]={BUILD_VERSION}&include=preReleaseVersion&limit=5")
builds = b["data"]
if not builds:
    say("No build with version", BUILD_VERSION); raise SystemExit(1)
build = builds[0]; bid = build["id"]; ba = build["attributes"]
pre = [i for i in b.get("included", []) if i["type"] == "preReleaseVersions"]
say("BUILD", bid, "version", ba.get("version"), "short", pre[0]["attributes"]["version"] if pre else "?",
    "processingState", ba.get("processingState"), "expired", ba.get("expired"),
    "usesNonExemptEncryption", ba.get("usesNonExemptEncryption"), "uploaded", ba.get("uploadedDate"))
cur = api("GET", f"/v1/builds/{bid}/buildBetaDetail")["data"]["attributes"]
say("BUILD BETA DETAIL", json.dumps(cur))
sub = api("GET", f"/v1/builds/{bid}/betaAppReviewSubmission", ok_404=True)
say("EXISTING REVIEW SUBMISSION", json.dumps(sub["data"]["attributes"]) if sub and sub.get("data") else None)

# 2. Test information
locs = api("GET", f"/v1/apps/{APP_ID}/betaAppLocalizations")["data"]
loc = next((l for l in locs if l["attributes"]["locale"] == "en-US"), None)
want_loc = {"description": "Babyway is a simple baby tracker for the whole family. Log feeds, diapers and sleep, see daily summaries, and share one baby between caregivers, each with their own login.",
            "feedbackEmail": "hello@getbabyway.com", "marketingUrl": "https://getbabyway.com", "privacyPolicyUrl": "https://getbabyway.com/privacy"}
say("BETA APP LOCALIZATIONS", [l["attributes"]["locale"] for l in locs])
if loc:
    say("en-US present; filled fields:", {k: bool(loc["attributes"].get(k)) for k in want_loc})
bbl = api("GET", f"/v1/builds/{bid}/betaBuildLocalizations")["data"]
bbl_en = next((l for l in bbl if l["attributes"]["locale"] == "en-US"), None)
say("BETA BUILD LOCALIZATION en-US whatsNew filled:", bool(bbl_en and bbl_en["attributes"].get("whatsNew")))
if WHAT_TO_TEST:
    say("REQUESTED What to Test already set on this build:", bool(bbl_en and (bbl_en["attributes"].get("whatsNew") or "").strip() == WHAT_TO_TEST))
rd = api("GET", f"/v1/apps/{APP_ID}/betaAppReviewDetail")["data"]
rda = rd["attributes"]
say("REVIEW DETAIL filled:", {k: (v if k == "demoAccountRequired" else bool(v)) for k, v in rda.items()})
phone_ok = bool((rda.get("contactPhone") or "").strip())
groups = api("GET", f"/v1/apps/{APP_ID}/betaGroups?limit=50")["data"]
for g in groups:
    a = g["attributes"]
    gb = api("GET", f"/v1/betaGroups/{g['id']}/builds?limit=50").get("data", [])
    say("GROUP", g["id"], a.get("name"), "internal" if a.get("isInternalGroup") else "external", "publicLinkEnabled", a.get("publicLinkEnabled"),
        "limit", a.get("publicLinkLimit"), "limitEnabled", a.get("publicLinkLimitEnabled"),
        "hasAccessToAllBuilds", a.get("hasAccessToAllBuilds"), "publicLink", a.get("publicLink"),
        "| builds:", sorted([x["attributes"].get("version") for x in gb], key=lambda v: int(v) if str(v).isdigit() else 0))

if MODE != "apply":
    say("INSPECT ONLY. Phone on file:", phone_ok); raise SystemExit(0)
if not phone_ok:
    say("STOP: no review contact phone on file; nothing was changed."); raise SystemExit(2)
if ba.get("processingState") != "VALID":
    say("STOP: build not VALID yet; nothing was changed."); raise SystemExit(3)

# Export compliance
if ba.get("usesNonExemptEncryption") is None:
    api("PATCH", f"/v1/builds/{bid}", {"data": {"type": "builds", "id": bid, "attributes": {"usesNonExemptEncryption": False}}})
    say("Set usesNonExemptEncryption=false")

# Localization (fill only what is empty)
if loc:
    patch = {k: v for k, v in want_loc.items() if not (loc["attributes"].get(k) or "").strip()}
    if patch:
        api("PATCH", f"/v1/betaAppLocalizations/{loc['id']}", {"data": {"type": "betaAppLocalizations", "id": loc["id"], "attributes": patch}})
    say("Updated en-US app localization fields:", list(patch))
else:
    api("POST", "/v1/betaAppLocalizations", {"data": {"type": "betaAppLocalizations", "attributes": dict(want_loc, locale="en-US"),
        "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}}}}})
    say("Created en-US app localization")

whats = WHAT_TO_TEST or "Create a baby, log feeds, diapers and sleep, invite a partner from the Family tab, and check the daily summary."
if bbl_en:
    if WHAT_TO_TEST or not (bbl_en["attributes"].get("whatsNew") or "").strip():
        if (bbl_en["attributes"].get("whatsNew") or "").strip() != whats:
            api("PATCH", f"/v1/betaBuildLocalizations/{bbl_en['id']}", {"data": {"type": "betaBuildLocalizations", "id": bbl_en["id"], "attributes": {"whatsNew": whats}}})
            say("Set What to Test (requested text)" if WHAT_TO_TEST else "Set What to Test")
else:
    api("POST", "/v1/betaBuildLocalizations", {"data": {"type": "betaBuildLocalizations", "attributes": {"locale": "en-US", "whatsNew": whats},
        "relationships": {"build": {"data": {"type": "builds", "id": bid}}}}})
    say("Created What to Test")

notes = "Sign in with Apple; reviewers can use any Apple ID. Tap 'Try the demo with sample data (no account)' on the first screen to explore with sample data without an account."
want_rd = {"contactFirstName": "Jamie", "contactLastName": "Manning", "contactEmail": "jamiejmanning@gmail.com", "demoAccountRequired": False, "notes": notes}
if KEEP_REVIEW_DETAIL:
    say("Review detail left untouched (keep_review_detail=true)")
else:
    patch = {k: v for k, v in want_rd.items() if k in ("demoAccountRequired", "notes") or not (rda.get(k) or "").strip()}
    api("PATCH", f"/v1/betaAppReviewDetails/{rd['id']}", {"data": {"type": "betaAppReviewDetails", "id": rd["id"], "attributes": patch}})
    say("Updated review detail fields:", list(patch))

# 3. Groups (only the groups named in the "groups" input; default "Public Beta", same behaviour as before)
for gname in APPLY_GROUPS:
    matches = [g for g in groups if g["attributes"].get("name") == gname]
    if not matches:
        if gname != GROUP_NAME:
            say("STOP: no beta group named", gname, "; skipping it"); continue
        grp = api("POST", "/v1/betaGroups", {"data": {"type": "betaGroups", "attributes": {"name": GROUP_NAME, "publicLinkEnabled": True,
            "publicLinkLimit": 10000, "publicLinkLimitEnabled": False, "feedbackEnabled": True},
            "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}}}}})["data"]
        say("Created group", grp["id"])
    else:
        grp = matches[0]
        if gname == GROUP_NAME and not grp["attributes"].get("isInternalGroup"):
            grp = api("PATCH", f"/v1/betaGroups/{grp['id']}", {"data": {"type": "betaGroups", "id": grp["id"], "attributes": {
                "publicLinkEnabled": True, "publicLinkLimit": 10000, "publicLinkLimitEnabled": False}}})["data"]
            say("Updated existing group", grp["id"])
    gid = grp["id"]
    gb = api("GET", f"/v1/betaGroups/{gid}/builds?limit=50").get("data", [])
    if any(x["id"] == bid for x in gb) or grp["attributes"].get("hasAccessToAllBuilds"):
        say("Build already available to group", gname, "(hasAccessToAllBuilds)" if grp["attributes"].get("hasAccessToAllBuilds") else "")
    else:
        api("POST", f"/v1/betaGroups/{gid}/relationships/builds", {"data": [{"type": "builds", "id": bid}]})
        say("Added build to group", gname)

# 4. Submit
if not (sub and sub.get("data")):
    s = api("POST", "/v1/betaAppReviewSubmissions", {"data": {"type": "betaAppReviewSubmissions",
        "relationships": {"build": {"data": {"type": "builds", "id": bid}}}}})
    say("SUBMITTED", s["data"]["attributes"].get("betaReviewState"))

# 5. Final state
time.sleep(3)
s = api("GET", f"/v1/builds/{bid}/betaAppReviewSubmission", ok_404=True)
say("FINAL REVIEW STATE", json.dumps(s["data"]["attributes"]) if s and s.get("data") else None)
for g in api("GET", f"/v1/apps/{APP_ID}/betaGroups?limit=50")["data"]:
    ga = g["attributes"]
    gb = api("GET", f"/v1/betaGroups/{g['id']}/builds?limit=50").get("data", [])
    say("FINAL GROUP", json.dumps({k: ga.get(k) for k in ("name", "isInternalGroup", "publicLinkEnabled", "publicLink", "publicLinkId", "publicLinkLimit", "publicLinkLimitEnabled", "hasAccessToAllBuilds")}),
        "| builds:", sorted([x["attributes"].get("version") for x in gb], key=lambda v: int(v) if str(v).isdigit() else 0))
bbl = api("GET", f"/v1/builds/{bid}/betaBuildLocalizations")["data"]
for l in bbl:
    say("FINAL What to Test", l["attributes"].get("locale"), json.dumps(l["attributes"].get("whatsNew"), ensure_ascii=False))
bd = api("GET", f"/v1/builds/{bid}/buildBetaDetail")["data"]["attributes"]
say("FINAL BUILD BETA DETAIL", json.dumps(bd))
