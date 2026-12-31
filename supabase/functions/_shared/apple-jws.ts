// Verify a StoreKit 2 / App Store Server Notifications JWS against Apple Root CA G3.
// The root certificate is public. No secrets live here.
export const APPLE_ROOT_CA_G3_SHA256 = "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179";
export const BUNDLED_APPLE_ROOT_CA_G3 = `-----BEGIN CERTIFICATE-----
MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwS
QXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9u
IEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcN
MTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBS
b290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9y
aXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49
AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtf
TjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517
IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySr
MA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gA
MGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4
at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM
6BgD56KyKA==
-----END CERTIFICATE-----`;

export const BUNDLE_ID = "com.jamiejmann.littledays";
export const TRIAL_PRODUCT = "com.jamiejmann.littledays.trial14";
export const UNLOCK_PRODUCT = "com.jamiejmann.littledays.family_unlock";

const te = new TextEncoder();
const OID_P256 = "1.2.840.10045.3.1.7";
const OID_P384 = "1.3.132.0.34";
const OID_SHA256_ECDSA = "1.2.840.10045.4.3.2";
const OID_SHA384_ECDSA = "1.2.840.10045.4.3.3";

function b64urlToBytes(s: string): Uint8Array {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64ToBytes(s: string): Uint8Array {
  const bin = atob(s.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToHex(b: Uint8Array): string {
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}
function pemToDer(pem: string): Uint8Array {
  const b64 = pem.replace(/-----BEGIN CERTIFICATE-----/g, "").replace(/-----END CERTIFICATE-----/g, "").replace(/\s+/g, "");
  return b64ToBytes(b64);
}

type TLV = { tag: number; start: number; hdr: number; len: number; end: number };
type Cert = {
  der: Uint8Array; tbs: Uint8Array; sig: Uint8Array; spki: Uint8Array;
  subject: string; issuer: string; notBefore: number; notAfter: number;
  curve: "P-256" | "P-384"; hash: "SHA-256" | "SHA-384"; coord: number;
};

function readLen(buf: Uint8Array, i: number): { len: number; next: number } {
  const first = buf[i];
  if (first < 0x80) return { len: first, next: i + 1 };
  const n = first & 0x7f;
  let len = 0;
  for (let k = 0; k < n; k++) len = (len << 8) | buf[i + 1 + k];
  return { len, next: i + 1 + n };
}
function readTLV(buf: Uint8Array, i: number): TLV {
  const tag = buf[i];
  const { len, next } = readLen(buf, i + 1);
  return { tag, start: i, hdr: next, len, end: next + len };
}
function children(buf: Uint8Array, start: number, end: number): TLV[] {
  const out: TLV[] = [];
  let i = start;
  while (i < end) { const t = readTLV(buf, i); out.push(t); i = t.end; }
  return out;
}
function oidFrom(buf: Uint8Array, tlv: TLV): string {
  const bytes = buf.slice(tlv.hdr, tlv.end);
  if (!bytes.length) return "";
  const parts = [Math.floor(bytes[0] / 40), bytes[0] % 40];
  let n = 0;
  for (let i = 1; i < bytes.length; i++) {
    n = (n << 7) | (bytes[i] & 0x7f);
    if ((bytes[i] & 0x80) === 0) { parts.push(n); n = 0; }
  }
  return parts.join(".");
}
function parseTime(buf: Uint8Array, tlv: TLV): number {
  const s = new TextDecoder().decode(buf.slice(tlv.hdr, tlv.end));
  if (tlv.tag === 0x17) {
    const yy = +s.slice(0, 2);
    const year = yy >= 50 ? 1900 + yy : 2000 + yy;
    return Date.UTC(year, +s.slice(2, 4) - 1, +s.slice(4, 6), +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12) || 0);
  }
  return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14) || 0);
}

export function parseCert(der: Uint8Array): Cert {
  const root = readTLV(der, 0);
  const parts = children(der, root.hdr, root.end);
  const tbsTLV = parts[0];
  const sigAlg = parts[1];
  const sigTLV = parts[2];
  const tbs = der.slice(tbsTLV.start, tbsTLV.end);
  let sig = der.slice(sigTLV.hdr, sigTLV.end);
  if (sig[0] === 0x00) sig = sig.slice(1);
  const tbsKids = children(der, tbsTLV.hdr, tbsTLV.end);
  let idx = 0;
  if (tbsKids[0].tag === 0xa0) idx = 1;
  const issuer = tbsKids[idx + 2];
  const validity = tbsKids[idx + 3];
  const subject = tbsKids[idx + 4];
  const spkiTLV = tbsKids[idx + 5];
  const valKids = children(der, validity.hdr, validity.end);
  const spkiKids = children(der, spkiTLV.hdr, spkiTLV.end);
  const algKids = children(der, spkiKids[0].hdr, spkiKids[0].end);
  const curveOid = algKids[1] ? oidFrom(der, algKids[1]) : "";
  const curve = curveOid === OID_P384 ? "P-384" : "P-256";
  if (curveOid && curveOid !== OID_P256 && curveOid !== OID_P384) throw new Error("Unsupported certificate curve");
  const sigAlgKids = children(der, sigAlg.hdr, sigAlg.end);
  const sigOid = oidFrom(der, sigAlgKids[0]);
  const hash = sigOid === OID_SHA384_ECDSA ? "SHA-384" : "SHA-256";
  if (sigOid && sigOid !== OID_SHA256_ECDSA && sigOid !== OID_SHA384_ECDSA) throw new Error("Unsupported certificate signature");
  return {
    der, tbs, sig,
    spki: der.slice(spkiTLV.start, spkiTLV.end),
    subject: bytesToHex(der.slice(subject.start, subject.end)),
    issuer: bytesToHex(der.slice(issuer.start, issuer.end)),
    notBefore: parseTime(der, valKids[0]),
    notAfter: parseTime(der, valKids[1]),
    curve, hash, coord: curve === "P-384" ? 48 : 32,
  };
}

function derEcdsaToRaw(der: Uint8Array, coord: number): Uint8Array {
  const seq = readTLV(der, 0);
  const ints = children(der, seq.hdr, seq.end);
  const r = der.slice(ints[0].hdr, ints[0].end);
  const s = der.slice(ints[1].hdr, ints[1].end);
  const raw = new Uint8Array(coord * 2);
  const rSrc = r.length > coord ? r.slice(r.length - coord) : r;
  const sSrc = s.length > coord ? s.slice(s.length - coord) : s;
  raw.set(rSrc, coord - rSrc.length);
  raw.set(sSrc, coord * 2 - sSrc.length);
  return raw;
}

async function importSpki(spki: Uint8Array, curve: "P-256" | "P-384"): Promise<CryptoKey> {
  return crypto.subtle.importKey("spki", spki, { name: "ECDSA", namedCurve: curve }, false, ["verify"]);
}

async function verifyCertSignedBy(child: Cert, issuer: Cert): Promise<boolean> {
  const key = await importSpki(issuer.spki, issuer.curve);
  const raw = derEcdsaToRaw(child.sig, issuer.coord);
  return crypto.subtle.verify({ name: "ECDSA", hash: child.hash }, key, raw, child.tbs);
}

let pinnedRoot: Cert | null = null;
async function appleRoot(): Promise<Cert> {
  if (pinnedRoot) return pinnedRoot;
  let der: Uint8Array | null = null;
  try {
    const r = await fetch("https://www.apple.com/certificateauthority/AppleRootCA-G3.cer");
    if (r.ok) der = new Uint8Array(await r.arrayBuffer());
  } catch { /* bundled copy below */ }
  if (!der) der = pemToDer(BUNDLED_APPLE_ROOT_CA_G3);
  const fp = bytesToHex(await sha256(der));
  if (fp !== APPLE_ROOT_CA_G3_SHA256) throw new Error("Apple Root CA G3 fingerprint mismatch");
  pinnedRoot = parseCert(der);
  return pinnedRoot;
}

export type JwsPayload = Record<string, unknown>;

export async function verifyAppleJws(jws: string, opts?: { allowXcode?: boolean }): Promise<JwsPayload> {
  const parts = String(jws || "").split(".");
  if (parts.length !== 3) throw new Error("Bad JWS");
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0]))) as { alg?: string; x5c?: string[] };
  if (header.alg !== "ES256") throw new Error("Unexpected JWS alg");
  const x5c = header.x5c || [];
  if (x5c.length < 2) throw new Error("Missing certificate chain");
  const chain = x5c.map((c) => parseCert(b64ToBytes(c)));
  const now = Date.now();
  for (const c of chain) {
    if (now < c.notBefore - 60_000 || now > c.notAfter + 60_000) throw new Error("Certificate outside validity");
  }
  for (let i = 0; i < chain.length - 1; i++) {
    if (chain[i].issuer !== chain[i + 1].subject) throw new Error("Broken certificate chain");
    if (!(await verifyCertSignedBy(chain[i], chain[i + 1]))) throw new Error("Certificate signature failed");
  }
  const root = await appleRoot();
  const last = chain[chain.length - 1];
  const lastFp = bytesToHex(await sha256(last.der));
  const rootFp = bytesToHex(await sha256(root.der));
  if (lastFp !== rootFp) {
    if (last.issuer !== root.subject) throw new Error("Chain does not end at Apple Root CA G3");
    if (!(await verifyCertSignedBy(last, root))) throw new Error("Root signature failed");
  }
  const leafKey = await importSpki(chain[0].spki, chain[0].curve);
  const signingInput = te.encode(parts[0] + "." + parts[1]);
  const sig = b64urlToBytes(parts[2]);
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, leafKey, sig, signingInput);
  if (!ok) throw new Error("JWS signature failed");
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1]))) as JwsPayload;
  const env = String(payload.environment || "");
  if (env === "Xcode" && !opts?.allowXcode) throw new Error("Xcode StoreKit transactions are not accepted here");
  return payload;
}
