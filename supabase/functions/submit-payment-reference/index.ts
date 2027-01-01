// Public payment-reference submission, rate-limited and executed server-side.
const ALLOWED_ORIGINS = new Set(["https://mardisshop.ir", "https://www.mardisshop.ir"]);
function cors(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function json(body: unknown, status: number, origin: string) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
function secretKey(): string | null {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try { const parsed = JSON.parse(raw) as Record<string, unknown>; if (typeof parsed.default === "string" && parsed.default) return parsed.default; }
    catch { console.error("Invalid SUPABASE_SECRET_KEYS JSON"); return null; }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || null;
}
async function rateLimit(url: string, key: string, req: Request, scope: string, limit: number): Promise<boolean | null> {
  const ip = req.headers.get("cf-connecting-ip")?.trim() || "";
  if (!ip) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key + ":" + scope + ":" + ip));
  const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
  const response = await fetch(url + "/rest/v1/rpc/consume_public_api_rate_limit", {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ p_key_hash: hash, p_limit: limit, p_window_seconds: 600 }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  return await response.json().catch(() => null) === true;
}
async function rpc(url: string, key: string, name: string, body: Record<string, unknown>) {
  const response = await fetch(url + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error("Database request failed: " + response.status);
  return data;
}

async function readJsonBody(
  req: Request,
  maxBytes: number,
): Promise<{ ok: true; value: unknown } | { ok: false; tooLarge: boolean }> {
  const declaredLength = req.headers.get("content-length");
  if (declaredLength !== null) {
    const size = Number(declaredLength);
    if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes) return { ok: false, tooLarge: true };
  }
  if (!req.body) return { ok: false, tooLarge: false };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, tooLarge: true };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, tooLarge: false };
  } finally {
    reader.releaseLock();
  }
}

function originFor(req: Request): string { return req.headers.get("origin") || ""; }
function validOrigin(origin: string): boolean { return ALLOWED_ORIGINS.has(origin); }

Deno.serve(async (req: Request) => {
  const origin = originFor(req);
  if (!validOrigin(origin)) return new Response("Forbidden origin", { status: 403, headers: { Vary: "Origin" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ success: false, error: "فقط درخواست POST مجاز است." }, 405, origin);
  const url = Deno.env.get("SUPABASE_URL")?.replace(/\/+$/, "");
  const key = secretKey();
  if (!url || !key) return json({ success: false, error: "تنظیمات امن سرور کامل نیست." }, 500, origin);
  try {
    const allowed = await rateLimit(url, key, req, "submit-payment-reference", 8);
    if (allowed === null) return json({ success: false, error: "سرویس موقتاً در دسترس نیست." }, 503, origin);
    if (!allowed) return json({ success: false, error: "تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید." }, 429, origin);
    const parsedBody = await readJsonBody(req, 8 * 1024);
    if (!parsedBody.ok) return json({ success: false, error: parsedBody.tooLarge ? "حجم درخواست بیش از حد مجاز است." : "بدنه درخواست JSON معتبر نیست." }, parsedBody.tooLarge ? 413 : 400, origin);
    const body = parsedBody.value && typeof parsedBody.value === "object" && !Array.isArray(parsedBody.value) ? parsedBody.value as Record<string, unknown> : {};
    const orderId = Number(body?.order_id);
    const phone = typeof body?.phone === "string" ? body.phone.trim().slice(0, 30) : "";
    const reference = typeof body?.reference === "string" ? body.reference.trim().slice(0, 100) : "";
    if (!Number.isSafeInteger(orderId) || orderId <= 0 || !phone || reference.length < 4 || reference.length > 100) {
      return json({ success: false, error: "اطلاعات ثبت کد پیگیری معتبر نیست." }, 400, origin);
    }
    const result = await rpc(url, key, "submit_order_payment_reference", {
      p_order_id: orderId, p_phone: phone, p_reference: reference,
    });
    return json(result, 200, origin);
  } catch (error) {
    console.error("submit-payment-reference error", error);
    return json({ success: false, error: "ثبت کد پیگیری انجام نشد." }, 502, origin);
  }
});
