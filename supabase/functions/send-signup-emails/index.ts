// Babyway send-signup-emails Edge Function (Resend)
// - Called by the launch_signups AFTER INSERT trigger with {"id": "<row id>"} -> sends the printable-log email
//   (source = 'printable-log') and/or the beta welcome (source = 'beta' or beta_optin = true), as two separate emails.
// - Called hourly by pg_cron with {"mode":"retry"} -> retries rows created after the cutoff that still need an email (max 3 attempts).
// - {"mode":"test"} -> sends both emails ONLY to jamiejmanning@gmail.com (hard-coded); touches no rows.
// Every call needs the x-signup-secret header (stored in Supabase Vault as signup_email_secret).
// Row sends happen only while private.signup_email_settings.live = true, and only for rows created after its cutoff.
// RESEND_API_KEY lives in Edge Function secrets. Nothing secret is in this file. Email addresses are never logged.
// Email text is the approved copy from little-days-marketing/emails/beta-welcome-draft.md and printable-log-email-draft.md.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const FN_BASE = "https://dpuzbskjivrbfapadewy.supabase.co/functions/v1";
const SITE_UNSUB = "https://getbabyway.com/unsubscribe.html";
const FROM = "Jamie from Babyway <hello@getbabyway.com>";
const REPLY_TO = "hello@getbabyway.com";
const TEST_TO = "jamiejmanning@gmail.com";
const TESTFLIGHT = "https://testflight.apple.com/join/PgmVKHY6";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Kind = "beta" | "printable";
const T: Record<Kind, { subject: string; preview: string; body: string }> = {
  "beta": {
    "subject": "Your Babyway beta link is here",
    "preview": "Three short steps to try Babyway on your iPhone. It's free.",
    "body": "Hi there,\n\nThanks for signing up for the Babyway beta! The beta is the real Babyway iPhone app, the same app that's coming to the App Store, and it's free. Here's how to get it on your iPhone:\n\n1. Install TestFlight, Apple's free app for trying apps before they're in the App Store:\nhttps://apps.apple.com/app/testflight/id899247664\n\n2. Open this link on the same iPhone and tap Install:\n[TESTFLIGHT PUBLIC LINK]\n\n3. Open Babyway and sign in with Continue with Apple, or with your email. Then add your baby, or join your partner's baby with their invite code.\n\nOne important tip: if you see a \"Demo mode\" banner with Olive's sample data, tap \"Make it real\" and sign in. Demo data is only on that phone and isn't saved to an account.\n\nYour log is saved to your account. When Babyway comes to the App Store, it's the same app: install it, sign in, and your whole log is there.\n\nInvite your partner: open the Family tab and tap \"Make an invite code.\" Your partner, or a grandparent or nanny, signs in with their own account and joins with the code. You'll all see the same log, live.\n\nIt's free for beta families: the beta is free, and beta families get Family Unlock free at launch, for the whole family. It doesn't depend on a review or rating.\n\nTell us what you think: just reply to this email. You can also open the Family tab in Babyway and tap \"Send feedback,\" or take a screenshot in the app and tap Share Beta Feedback. We read every message.\n\nNeed help? The same steps and answers to common questions are here:\nhttps://getbabyway.com/beta\n\nThank you for being one of the first families to try Babyway!\n\nJamie\ngetbabyway.com\n\n---\nJamie Manning · Babyway · getbabyway.com\nYou're getting this because you asked for the Babyway beta on getbabyway.com.\nDon't want emails from us? Unsubscribe: [UNSUBSCRIBE LINK]"
  },
  "printable": {
    "subject": "Your free printable newborn log",
    "preview": "Your newborn week log and first-week cheat sheet, ready to print.",
    "body": "Hi there,\n\nThank you for asking for the free printable newborn log. Here are both PDFs, ready to print on US Letter paper:\n\n1. Newborn week log (2 pages)\nhttps://getbabyway.com/downloads/babyway-newborn-log.pdf\n\nPage 1 is a week log with our little chick at the top. It has one row for each day of the week, with room to make a mark for each feed and each wet or dirty diaper, jot each bottle amount in ounces, and tick Vitamin D if you gave it. There's also a small box for questions for the doctor. Page 2 is \"Questions for the doctor\": 9 common questions for your baby's first checkups, with lines to write the answers, plus room for your own questions.\n\n2. First-week cheat sheet (1 page)\nhttps://getbabyway.com/downloads/first-week-cheat-sheet.pdf\n\n\"Your baby's first week: what's typical,\" with two half-page copies on one page. Cut along the line, and tape one to the fridge.\n\nNewborns can't tell you if they're getting enough. In those first weeks, the pediatrician often asks about feeds and wet and dirty diapers, along with weight checks. When you're exhausted and taking turns, those details are easy to forget. Writing them down means you can walk into a checkup with real answers.\n\nIf you already downloaded them on the page, these links are just a copy to keep. If either link doesn't open, reply to this email and we'll help.\n\nTake good care,\nJamie\ngetbabyway.com\n\n---\nJamie Manning · Babyway · getbabyway.com\nYou're getting this because you asked for the free printable newborn log on getbabyway.com.\nDon't want emails from us? Unsubscribe: [UNSUBSCRIBE LINK]"
  }
};

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const linkify = (s: string) => s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#0A5F5E;word-break:break-all">$1</a>');
const para = (p: string, style: string) => `<p style="${style}">${linkify(esc(p)).replace(/\n/g, "<br>")}</p>`;

function toHtml(text: string, preview: string) {
  const cut = text.lastIndexOf("\n---\n");
  const main = cut >= 0 ? text.slice(0, cut) : text;
  const foot = cut >= 0 ? text.slice(cut + 5) : "";
  const mainHtml = main.split(/\n{2,}/).map((p) => para(p, "margin:0 0 16px;font-size:16px;line-height:1.5;color:#2E2A3F")).join("");
  const footHtml = foot ? para(foot, "margin:0;font-size:13px;line-height:1.5;color:#66617D") : "";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>` +
    `<body style="margin:0;padding:0;background:#ffffff">` +
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preview)}&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>` +
    `<div style="max-width:560px;margin:0 auto;padding:24px 20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">` +
    mainHtml + (footHtml ? `<hr style="border:none;border-top:1px solid #E5E0D8;margin:24px 0 16px">${footHtml}` : "") +
    `</div></body></html>`;
}

async function sendOne(kind: Kind, to: string, token: string, idemKey?: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return { ok: false, status: 0, error: "RESEND_API_KEY missing" };
  const t = T[kind];
  const unsubPage = `${SITE_UNSUB}?token=${token}`;
  const oneClick = `${FN_BASE}/unsubscribe?token=${token}`;
  const text = t.body.replace("[TESTFLIGHT PUBLIC LINK]", TESTFLIGHT).replace("[UNSUBSCRIBE LINK]", unsubPage);
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  if (idemKey) headers["Idempotency-Key"] = idemKey;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST", headers,
    body: JSON.stringify({
      from: FROM, to: [to], reply_to: REPLY_TO, subject: t.subject, text, html: toHtml(text, t.preview),
      headers: { "List-Unsubscribe": `<${oneClick}>, <mailto:hello@getbabyway.com?subject=Unsubscribe>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      tags: [{ name: "kind", value: kind }],
    }),
  });
  const b = await res.json().catch(() => ({})) as { id?: string; message?: string; name?: string };
  if (!res.ok) console.error("resend failed", kind, res.status, b.name ?? "", b.message ?? "");
  return { ok: res.ok, status: res.status, id: b.id, error: res.ok ? undefined : (b.message ?? b.name ?? "error") };
}

async function processRow(id: string, kinds: Kind[] = ["printable", "beta"]) {
  const out: Record<string, unknown> = {};
  for (const kind of kinds) {
    const { data, error } = await admin.rpc("signup_email_claim", { p_id: id, p_kind: kind });
    if (error) { out[kind] = { error: error.message }; continue; }
    const row = (data as { email: string; token: string }[] | null)?.[0];
    if (!row) { out[kind] = "not-eligible"; continue; }
    const r = await sendOne(kind, row.email, row.token, `${kind}-${id}`);
    if (r.ok) {
      const m = await admin.rpc("signup_email_mark_sent", { p_id: id, p_kind: kind });
      if (m.error) console.error("mark_sent failed", kind, m.error.message);
    }
    out[kind] = { ok: r.ok, status: r.status, id: r.id, error: r.error };
  }
  return out;
}


// One-time approved backfill: claim a PRE-cutoff beta row (never printable) for the beta welcome.
async function claimBackfill(id: string) {
  const cut = (await admin.rpc("signup_email_config")).data as { cutoff: string };
  return await admin.from("launch_signups")
    .update({ beta_welcome_attempts: 1 })
    .eq("id", id).or("source.eq.beta,beta_optin.is.true")
    .is("beta_welcome_sent_at", null).is("unsubscribed_at", null)
    .lt("beta_welcome_attempts", 3).lt("created_at", cut.cutoff)
    .select("email, unsubscribe_token");
}

function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const { data: cfg, error } = await admin.rpc("signup_email_config");
  if (error || !cfg) return json({ error: "config unavailable" }, 500);
  const c = cfg as { secret: string | null; live: boolean; cutoff: string };
  if (!c.secret || !sameSecret(req.headers.get("x-signup-secret") ?? "", c.secret)) return json({ error: "unauthorized" }, 401);
  const b = await req.json().catch(() => ({})) as { mode?: string; id?: string; kind?: Kind };

  if (b.mode === "test") {
    const kinds: Kind[] = b.kind === "beta" || b.kind === "printable" ? [b.kind] : ["beta", "printable"];
    const token = crypto.randomUUID();
    const results: Record<string, unknown> = {};
    for (const k of kinds) results[k] = await sendOne(k, TEST_TO, token);
    return json({ mode: "test", to: TEST_TO, results });
  }

  if (b.mode === "backfill-beta") {
    // Beta welcome only, for rows created before the cutoff. Printable emails are never backfilled.
    if (!c.live) return json({ skipped: "not live" });
    if (typeof b.id !== "string" || !UUID.test(b.id)) return json({ error: "bad request" }, 400);
    const { data, error: e } = await claimBackfill(b.id);
    if (e) return json({ id: b.id, beta: { error: e.message } }, 500);
    const row = (data as { email: string; unsubscribe_token: string }[] | null)?.[0];
    if (!row) return json({ id: b.id, beta: "not-eligible" });
    const r = await sendOne("beta", row.email, row.unsubscribe_token, `backfill-beta-${b.id}`);
    if (r.ok) await admin.from("launch_signups").update({ beta_welcome_sent_at: new Date().toISOString() }).eq("id", b.id).is("beta_welcome_sent_at", null);
    return json({ id: b.id, beta: { ok: r.ok, status: r.status, id: r.id, error: r.error } });
  }

  if (!c.live) return json({ skipped: "not live" });

  if (b.mode === "retry") {
    const { data, error: e } = await admin.rpc("signup_email_pending");
    if (e) return json({ error: e.message }, 500);
    const rows = (data ?? []) as { id: string; kind: Kind }[];
    const results = [];
    for (const r of rows) results.push({ id: r.id, ...(await processRow(r.id, [r.kind])) });
    return json({ mode: "retry", count: rows.length, results });
  }

  if (typeof b.id === "string" && UUID.test(b.id)) return json({ id: b.id, ...(await processRow(b.id)) });
  return json({ error: "bad request" }, 400);
});
