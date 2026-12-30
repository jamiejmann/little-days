// Verify a StoreKit 2 signed transaction and credit Family Unlock to the household owner.
// Secrets: none beyond the standard Supabase service role, which the runtime already provides.
// Optional: IAP_ALLOW_XCODE=true lets a local StoreKit Testing build verify. Leave it unset in production.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { BUNDLE_ID, TRIAL_PRODUCT, UNLOCK_PRODUCT, verifyAppleJws } from "../_shared/apple-jws.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function userFrom(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (!token) return null;
  const { data: u, error } = await admin.auth.getUser(token);
  return error || !u?.user ? null : u.user;
}

async function ownerForBaby(babyId: string, uid: string) {
  const { data: mem } = await admin.from("baby_members").select("user_id").eq("baby_id", babyId).eq("user_id", uid).maybeSingle();
  if (!mem) return null;
  const { data: baby } = await admin.from("babies").select("created_by").eq("id", babyId).maybeSingle();
  return baby?.created_by || null;
}

async function recordOne(jws: string, buyer: string, owner: string) {
  const allowXcode = (Deno.env.get("IAP_ALLOW_XCODE") || "") === "true";
  const payload = await verifyAppleJws(jws, { allowXcode });
  if (String(payload.bundleId || "") !== BUNDLE_ID) throw new Error("Wrong bundle");
  const product = String(payload.productId || "");
  if (product !== TRIAL_PRODUCT && product !== UNLOCK_PRODUCT) throw new Error("Unknown product");
  const env = String(payload.environment || "Sandbox");
  if (!["Sandbox", "Production", "Xcode"].includes(env)) throw new Error("Unknown environment");
  const original = String(payload.originalTransactionId || payload.transactionId || "");
  if (!original) throw new Error("Missing transaction id");
  if (payload.revocationDate) {
    await admin.rpc("revoke_iap_purchase", { p_original_transaction_id: original, p_revoked_at: new Date(Number(payload.revocationDate)).toISOString() });
    return { product, original, revoked: true, environment: env };
  }
  const purchased = payload.purchaseDate ? new Date(Number(payload.purchaseDate)).toISOString() : new Date().toISOString();
  const { error } = await admin.rpc("record_iap_purchase", {
    p_original_transaction_id: original,
    p_product_id: product,
    p_buyer: buyer,
    p_owner: owner,
    p_environment: env,
    p_purchased_at: purchased,
  });
  if (error) throw error;
  return { product, original, revoked: false, environment: env };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) return json({ error: "Please sign in again." }, 401);
    const body = await req.json().catch(() => ({})) as { baby_id?: string; jws?: string; transactions?: string[] };
    const babyId = String(body.baby_id || "");
    if (!babyId) return json({ error: "Missing baby." }, 400);
    const owner = await ownerForBaby(babyId, user.id);
    if (!owner) return json({ error: "Not a member of this baby." }, 403);
    const list = [...(body.jws ? [body.jws] : []), ...((body.transactions || []).filter(Boolean))];
    if (!list.length) return json({ error: "Missing transaction." }, 400);
    const recorded = [];
    for (const jws of list) recorded.push(await recordOne(jws, user.id, owner));
    return json({ ok: true, owner_id: owner, recorded });
  } catch (e) {
    console.error("iap-verify", String(e));
    return json({ error: "Could not verify that purchase." }, 400);
  }
});
