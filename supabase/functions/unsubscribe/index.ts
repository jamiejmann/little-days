// Babyway unsubscribe Edge Function (public, no login; verify_jwt = false)
// - GET  -> 303 redirect to https://getbabyway.com/unsubscribe.html?token=... (a friendly page with one "Unsubscribe"
//           button). GET never unsubscribes, so email security scanners that prefetch links can't unsubscribe anyone.
//           (Supabase rewrites HTML on GET to text/plain, so the page lives on the website.)
// - POST -> sets launch_signups.unsubscribed_at = now() for the row with that unsubscribe_token. Token from query or body.
//           RFC 8058 one-click (body List-Unsubscribe=One-Click) -> 200 "OK".
//           Form POST from the website button -> 303 back to unsubscribe.html?done=1. JSON -> {"ok":true}.
// unsubscribed_at suppresses every future email (tips, launch, beta). Unknown tokens get the same answer (no leak).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const SITE = "https://getbabyway.com/unsubscribe.html";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cors = { "Access-Control-Allow-Origin": "https://getbabyway.com", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };

Deno.serve(async (req) => {
  const url = new URL(req.url);
  let token = url.searchParams.get("token") ?? "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method === "GET" || req.method === "HEAD") {
    const loc = UUID.test(token) ? `${SITE}?token=${token}` : SITE;
    return new Response(null, { status: 303, headers: { Location: loc, "Cache-Control": "no-store" } });
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const ct = (req.headers.get("content-type") ?? "").toLowerCase();
  let oneClick = false, form = false, isJson = false;
  try {
    if (ct.includes("multipart/form-data")) {
      const fd = await req.formData();
      oneClick = fd.get("List-Unsubscribe") === "One-Click";
      token = String(fd.get("token") ?? "") || token;
      form = !oneClick;
    } else if (ct.includes("application/json")) {
      isJson = true;
      const b = await req.json() as { token?: string };
      token = b.token || token;
    } else {
      const p = new URLSearchParams(await req.text());
      oneClick = p.get("List-Unsubscribe") === "One-Click";
      token = p.get("token") || token;
      form = ct.includes("application/x-www-form-urlencoded") && !oneClick;
    }
  } catch { /* fall through with the query token */ }

  let ok = true;
  if (UUID.test(token)) {
    const { error } = await admin.from("launch_signups").update({ unsubscribed_at: new Date().toISOString() })
      .eq("unsubscribe_token", token).is("unsubscribed_at", null);
    if (error) { ok = false; console.error("unsubscribe update failed", error.message); }
  }
  if (form) return new Response(null, { status: 303, headers: { Location: ok ? `${SITE}?done=1` : `${SITE}?error=1&token=${token}`, "Cache-Control": "no-store" } });
  if (isJson) return new Response(JSON.stringify({ ok }), { status: ok ? 200 : 500, headers: { ...cors, "Content-Type": "application/json" } });
  return new Response(ok ? "OK" : "Error", { status: ok ? 200 : 500, headers: { "Content-Type": "text/plain" } });
});
