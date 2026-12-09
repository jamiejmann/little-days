#!/usr/bin/env python3
"""READ-ONLY: inspect App Store Connect version, screenshot sets and app previews for Babyway. Only GET calls. Prints no secrets."""
import os, time, json, base64, urllib.request, urllib.error
import jwt
APP_ID = "6838328299"
BASE = "https://api.appstoreconnect.apple.com"
p8 = os.environ["ASC_KEY_P8"].strip()
if "BEGIN PRIVATE KEY" not in p8:
    p8 = base64.b64decode(p8).decode()
TOK = jwt.encode({"iss": os.environ["ASC_ISSUER_ID"].strip(), "iat": int(time.time()), "exp": int(time.time()) + 900, "aud": "appstoreconnect-v1"},
                 p8, algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"].strip(), "typ": "JWT"})
def get(path):
    req = urllib.request.Request(BASE + path, method="GET", headers={"Authorization": "Bearer " + TOK})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        try: errs = [(x.get("code"), x.get("title"), x.get("detail")) for x in json.loads(e.read().decode()).get("errors", [])]
        except Exception: errs = "?"
        print("HTTP", e.code, path.split("?")[0], errs); return None
def say(*a): print(*a, flush=True)

vs = get(f"/v1/apps/{APP_ID}/appStoreVersions?limit=10")
for v in (vs or {}).get("data", []):
    a = v["attributes"]
    say("VERSION", v["id"], a.get("platform"), a.get("versionString"), "state", a.get("appStoreState"), "release", a.get("releaseType"), "created", a.get("createdDate"))
for v in (vs or {}).get("data", []):
    vid = v["id"]
    bld = get(f"/v1/appStoreVersions/{vid}/build")
    if bld and bld.get("data"):
        say("  VERSION BUILD", bld["data"]["attributes"].get("version"))
    else:
        say("  VERSION BUILD none attached")
    locs = get(f"/v1/appStoreVersions/{vid}/appStoreVersionLocalizations?limit=50")
    for l in (locs or {}).get("data", []):
        la = l["attributes"]
        say("  LOCALIZATION", la.get("locale"), "desc chars", len(la.get("description") or ""), "keywords chars", len(la.get("keywords") or ""),
            "promo", bool(la.get("promotionalText")), "whatsNew", bool(la.get("whatsNew")), "support", la.get("supportUrl"), "marketing", la.get("marketingUrl"))
        sets = get(f"/v1/appStoreVersionLocalizations/{l['id']}/appScreenshotSets?limit=50")
        if not (sets or {}).get("data"): say("    NO SCREENSHOT SETS")
        for s in (sets or {}).get("data", []):
            shots = get(f"/v1/appScreenshotSets/{s['id']}/appScreenshots?limit=50")
            lst = (shots or {}).get("data", [])
            say("    SCREENSHOT SET", s["attributes"].get("screenshotDisplayType"), "count", len(lst))
            for x in lst:
                xa = x["attributes"]
                say("      ", xa.get("fileName"), xa.get("fileSize"), (xa.get("imageAsset") or {}).get("width"), "x", (xa.get("imageAsset") or {}).get("height"),
                    xa.get("assetDeliveryState", {}).get("state") if xa.get("assetDeliveryState") else None, (xa.get("imageAsset") or {}).get("templateUrl"))
        pset = get(f"/v1/appStoreVersionLocalizations/{l['id']}/appPreviewSets?limit=50")
        if not (pset or {}).get("data"): say("    NO APP PREVIEW SETS")
        for s in (pset or {}).get("data", []):
            pv = get(f"/v1/appPreviewSets/{s['id']}/appPreviews?limit=50")
            lst = (pv or {}).get("data", [])
            say("    PREVIEW SET", s["attributes"].get("previewType"), "count", len(lst))
            for x in lst:
                xa = x["attributes"]
                say("      ", xa.get("fileName"), xa.get("fileSize"), xa.get("mimeType"), xa.get("videoDeliveryState", {}).get("state") if xa.get("videoDeliveryState") else None)
info = get(f"/v1/apps/{APP_ID}/appInfos?limit=5")
for i in (info or {}).get("data", []):
    say("APPINFO", i["id"], i["attributes"].get("appStoreState"), i["attributes"].get("state"))
    il = get(f"/v1/appInfos/{i['id']}/appInfoLocalizations")
    for l in (il or {}).get("data", []):
        say("  APPINFO LOC", l["attributes"].get("locale"), l["attributes"].get("name"), "|", l["attributes"].get("subtitle"))
