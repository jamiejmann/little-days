// App Store Server Notifications V2. Apple posts { signedPayload }.
// REFUND / REVOKE (including leaving a Family Sharing group) marks the purchase revoked.
// No user JWT: Apple is the caller. The signed payload is verified against Apple Root CA G3.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { BUNDLE_ID, verifyAppleJws } from "../_shared/apple-jws.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

const REVOKE_TYPES = new Set(["REFUND", "REVOKE", "EXPIRED"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  try {
    const body = await req.json().catch(() => ({})) as { signedPayload?: string };
    if (!body.signedPayload) return json({ error: "missing payload" }, 400);
    const allowXcode = (Deno.env.get("IAP_ALLOW_XCODE") || "") === "true";
    const outer = await verifyAppleJws(body.signedPayload, { allowXcode });
    const noteType = String(outer.notificationType || "");
    const data = (outer.data || {}) as { signedTransactionInfo?: string; bundleId?: string; environment?: string };
    if (data.bundleId && data.bundleId !== BUNDLE_ID) return json({ error: "wrong bundle" }, 400);
    if (!data.signedTransactionInfo) return json({ ok: true, ignored: noteType });
    const tx = await verifyAppleJws(data.signedTransactionInfo, { allowXcode });
    if (String(tx.bundleId || "") !== BUNDLE_ID) return json({ error: "wrong bundle" }, 400);
    const original = String(tx.originalTransactionId || tx.transactionId || "");
    if (!original) return json({ error: "missing transaction" }, 400);
    if (REVOKE_TYPES.has(noteType) || tx.revocationDate) {
      const when = tx.revocationDate ? new Date(Number(tx.revocationDate)).toISOString() : new Date().toISOString();
      const { error } = await admin.rpc("revoke_iap_purchase", { p_original_transaction_id: original, p_revoked_at: when });
      if (error) throw error;
      return json({ ok: true, revoked: original, type: noteType });
    }
    return json({ ok: true, type: noteType });
  } catch (e) {
    console.error("iap-notifications", String(e));
    return json({ error: "invalid notification" }, 400);
  }
});
