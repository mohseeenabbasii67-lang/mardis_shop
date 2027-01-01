// Supabase Edge Function: create-order
// Path: supabase/functions/create-order/index.ts
//
// This version matches the current SQL function:
// public.create_shop_order_v3(
//   p_customer_name text, p_phone text, p_address text,
//   p_postal_code text, p_items jsonb, p_coupon_code text
// )
//
// Expected request:
// {
//   "customer_name": "...",
//   "phone": "...",
//   "address": "...",
//   "postal_code": "...",
//   "items": [{ "product_id": 123, "quantity": 2 }],
//   "coupon_code": "OPTIONAL"
// }
//
// IMPORTANT:
// - Keep Supabase secret keys in Edge Function environment variables only.
// - Never put a secret key in index.html or GitHub Pages.
// - This v3 endpoint does not support product variants (color/size).

const ALLOWED_ORIGINS = new Set([
  "https://mardisshop.ir",
  "https://www.mardisshop.ir",
]);

function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

type OrderItem = {
  product_id: number;
  quantity: number;
};

type RpcResult = {
  success?: boolean;
  order_id?: number | string;
  error?: string;
  [key: string]: unknown;
};

function jsonResponse(body: unknown, status = 200, origin = ""): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function getSecretKey(): string | null {
  // Supabase projects that expose the modern secret-key map.
  const rawSecretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (rawSecretKeys) {
    try {
      const parsed = JSON.parse(rawSecretKeys) as Record<string, unknown>;
      const defaultKey = parsed?.default;
      if (typeof defaultKey === "string" && defaultKey.length > 0) {
        return defaultKey;
      }
    } catch {
      console.error("SUPABASE_SECRET_KEYS is not valid JSON.");
      return null;
    }
  }

  // Compatibility fallback for projects configured with the legacy variable.
  const legacyKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return legacyKey && legacyKey.length > 0 ? legacyKey : null;
}


async function consumeRateLimit(
  supabaseUrl: string,
  secretKey: string,
  req: Request,
  scope: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean | null> {
  // Trust only the platform-provided client IP header. Do not fall back to
  // x-forwarded-for because clients may be able to spoof forwarded values.
  const ip = req.headers.get("cf-connecting-ip")?.trim() || "";
  if (!ip) return null;

  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${secretKey}:${scope}:${ip}`),
  );
  const keyHash = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");

  const response = await fetch(
    `${supabaseUrl.replace(/\/+$/, "")}/rest/v1/rpc/consume_public_api_rate_limit`,
    {
      method: "POST",
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_key_hash: keyHash,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      }),
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!response.ok) return null;
  const allowed: unknown = await response.json().catch(() => null);
  return allowed === true;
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

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseItems(value: unknown): OrderItem[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50) {
    return null;
  }

  const normalized: OrderItem[] = [];

  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;

    const rawProductId = (item as Record<string, unknown>).product_id;
    const rawQuantity = (item as Record<string, unknown>).quantity;

    const productId = Number(rawProductId);
    const quantity = Number(rawQuantity);

    // PostgreSQL column/function expects BIGINT, but JSON numbers must remain
    // within JavaScript's safe integer range to avoid precision corruption.
    if (
      !Number.isSafeInteger(productId) || productId <= 0 ||
      !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 1000
    ) {
      return null;
    }

    normalized.push({ product_id: productId, quantity });
  }

  return normalized;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get("origin") || "";
  if (!ALLOWED_ORIGINS.has(origin)) {
    return new Response("Forbidden origin", { status: 403, headers: { "Vary": "Origin" } });
  }
  const respond = (body: unknown, status = 200): Response =>
    jsonResponse(body, status, origin);

  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders(origin) });
  }

  if (req.method !== "POST") {
    return respond(
      { success: false, error: "فقط درخواست POST مجاز است." },
      405,
    );
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const secretKey = getSecretKey();

    if (!supabaseUrl || !secretKey) {
      console.error("Missing Supabase URL or server-side secret key.");
      return respond(
        { success: false, error: "تنظیمات امن سرور کامل نیست." },
        500,
      );
    }

    const rateAllowed = await consumeRateLimit(
      supabaseUrl, secretKey, req, "create-order", 10, 600,
    );
    if (rateAllowed === null) {
      console.error("create-order rate-limit service unavailable or client IP missing.");
      return respond(
        { success: false, error: "سرویس ثبت سفارش موقتاً در دسترس نیست. کمی بعد دوباره تلاش کنید." },
        503,
      );
    }
    if (!rateAllowed) {
      return respond(
        { success: false, error: "تعداد درخواست‌ها بیش از حد مجاز است. چند دقیقه دیگر دوباره تلاش کنید." },
        429,
      );
    }

    const parsedBody = await readJsonBody(req, 64 * 1024);
    if (!parsedBody.ok) {
      return respond(
        { success: false, error: parsedBody.tooLarge ? "حجم درخواست بیش از حد مجاز است." : "بدنه درخواست JSON معتبر نیست." },
        parsedBody.tooLarge ? 413 : 400,
      );
    }
    const body = parsedBody.value;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return respond(
        { success: false, error: "ساختار درخواست معتبر نیست." },
        400,
      );
    }

    const data = body as Record<string, unknown>;
    const customerName = cleanText(data.customer_name);
    const phone = cleanText(data.phone);
    const address = cleanText(data.address);
    const postalCode = cleanText(data.postal_code);
    const couponCode = cleanText(data.coupon_code);
    const items = parseItems(data.items);

    if (!customerName || customerName.length > 120) {
      return respond(
        { success: false, error: "نام مشتری معتبر نیست." },
        400,
      );
    }

    if (!phone || phone.length > 30) {
      return respond(
        { success: false, error: "شماره تماس معتبر نیست." },
        400,
      );
    }

    if (!address || address.length > 1000) {
      return respond(
        { success: false, error: "نشانی معتبر نیست." },
        400,
      );
    }

    if (postalCode.length > 30) {
      return respond(
        { success: false, error: "کد پستی معتبر نیست." },
        400,
      );
    }

    if (couponCode.length > 40) {
      return respond(
        { success: false, error: "کد تخفیف معتبر نیست." },
        400,
      );
    }

    if (!items) {
      return respond(
        { success: false, error: "سبد خرید یا اطلاعات یکی از محصولات معتبر نیست." },
        400,
      );
    }

    const rpcUrl = `${supabaseUrl.replace(/\/+$/, "")}/rest/v1/rpc/create_shop_order_v3`;

    let rpcResponse: Response;
    try {
      rpcResponse = await fetch(rpcUrl, {
        method: "POST",
        headers: {
          // Supabase secret key is used only server-side.
          // Do not add it to browser code.
          "apikey": secretKey,
          "Authorization": `Bearer ${secretKey}`,
          "Content-Type": "application/json",
          "Accept": "application/json",
        },
        body: JSON.stringify({
          p_customer_name: customerName,
          p_phone: phone,
          p_address: address,
          p_postal_code: postalCode || null,
          p_items: items,
          p_coupon_code: couponCode || null,
        }),
        signal: AbortSignal.timeout(20000),
      });
    } catch (error) {
      console.error("Supabase RPC network error:", error);
      return respond(
        { success: false, error: "ارتباط با سرور ثبت سفارش برقرار نشد. دوباره تلاش کنید." },
        502,
      );
    }

    const responseText = await rpcResponse.text();
    let result: unknown = null;

    if (responseText) {
      try {
        result = JSON.parse(responseText);
      } catch {
        console.error("Supabase RPC returned non-JSON response.");
        return respond(
          { success: false, error: "پاسخ سرور ثبت سفارش قابل‌خواندن نیست." },
          502,
        );
      }
    }

    if (!rpcResponse.ok) {
      // Detailed backend response stays in server logs, not exposed to shoppers.
      console.error("create_shop_order_v3 RPC failed:", rpcResponse.status, responseText);
      return respond(
        { success: false, error: "ثبت سفارش انجام نشد. موجودی و اطلاعات سفارش را بررسی کنید." },
        400,
      );
    }

    if (!result || typeof result !== "object" || Array.isArray(result)) {
      console.error("create_shop_order_v3 returned an unexpected response:", result);
      return respond(
        { success: false, error: "پاسخ ثبت سفارش معتبر نیست." },
        502,
      );
    }

    const orderResult = result as RpcResult;
    const orderId = orderResult.order_id;

    // Do not tell the storefront that checkout succeeded unless the SQL
    // function explicitly confirms success and returns an order ID.
    if (
      orderResult.success !== true ||
      orderId === undefined ||
      orderId === null ||
      String(orderId).trim() === ""
    ) {
      console.error("create_shop_order_v3 did not confirm an order:", result);
      return respond(
        {
          success: false,
          error: typeof orderResult.error === "string"
            ? orderResult.error
            : "شماره سفارش از سرور دریافت نشد؛ سفارش تأیید نشده است.",
        },
        502,
      );
    }

    // Preserve the SQL response fields used by the storefront receipt.
    return respond({
      ...orderResult,
      success: true,
      order_id: orderId,
    });
  } catch (error) {
    console.error("Unexpected create-order error:", error);
    return respond(
      { success: false, error: "خطای غیرمنتظره در ثبت سفارش." },
      500,
    );
  }
});
