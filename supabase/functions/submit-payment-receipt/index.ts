// MardisShop: secure manual-payment receipt upload
// Customer verification uses order code + normalized phone.
// Files are written only by this server function to a private Storage bucket.

const ALLOWED_ORIGINS = new Set([
  "https://mardisshop.ir",
  "https://www.mardisshop.ir",
]);

function getSecretKey(): string | null {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (typeof parsed.default === "string" && parsed.default.length > 0) return parsed.default;
    } catch {
      console.error("SUPABASE_SECRET_KEYS is not valid JSON.");
      return null;
    }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return legacy && legacy.length > 0 ? legacy : null;
}

function jsonResponse(body: unknown, status: number, origin: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Vary": "Origin",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    },
  });
}

function digits(value: string): string {
  const normalized = value.replace(/[۰-۹]/g, c => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)))
    .replace(/[٠-٩]/g, c => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)));
  return normalized.replace(/[^0-9]/g, "");
}

function validImage(type: string, bytes: Uint8Array): boolean {
  if (type === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  if (type === "image/webp") return bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  return false;
}

async function readBoundedBody(req: Request, maxBytes: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array();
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
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function storageDelete(url: string, key: string, path: string): Promise<void> {
  const response = await fetch(`${url}/storage/v1/object/payment-receipts/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "DELETE",
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!response.ok && response.status !== 404) {
    console.error("Could not remove superseded receipt object:", response.status);
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get("origin") || "";
  if (!ALLOWED_ORIGINS.has(origin)) {
    return new Response("Forbidden origin", { status: 403, headers: { "Vary": "Origin" } });
  }
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      },
    });
  }
  if (req.method !== "POST") return jsonResponse({ success: false, error: "فقط درخواست POST مجاز است." }, 405, origin);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.replace(/\/+$/, "");
  const secretKey = getSecretKey();
  if (!supabaseUrl || !secretKey) {
    console.error("Receipt function is missing server-side configuration.");
    return jsonResponse({ success: false, error: "تنظیمات امن سرور کامل نیست." }, 500, origin);
  }

  // Trust only the platform-provided client IP header; never use a
  // client-controlled x-forwarded-for fallback for rate-limit identity.
  const clientIp = req.headers.get("cf-connecting-ip")?.trim() || "";
  if (!clientIp) {
    return jsonResponse({ success: false, error: "سرویس موقتاً در دسترس نیست." }, 503, origin);
  }
  const hashBuffer = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${secretKey}:${clientIp}`),
  );
  const ipHash = Array.from(new Uint8Array(hashBuffer))
    .map(byte => byte.toString(16).padStart(2, "0")).join("");
  let rateResponse: Response;
  try {
    rateResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/consume_payment_receipt_rate_limit`, {
      method: "POST",
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_ip_hash: ipHash }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    console.error("Receipt rate-limit request failed:", error);
    return jsonResponse({ success: false, error: "سرویس موقتاً در دسترس نیست." }, 503, origin);
  }
  if (!rateResponse.ok) {
    console.error("Receipt rate-limit service returned:", rateResponse.status);
    return jsonResponse({ success: false, error: "سرویس موقتاً در دسترس نیست." }, 503, origin);
  }
  const rateAllowed = await rateResponse.json().catch(() => false);
  if (rateAllowed !== true) {
    return jsonResponse({ success: false, error: "تعداد درخواست‌ها زیاد است. چند دقیقه دیگر دوباره تلاش کنید." }, 429, origin);
  }

  // Enforce the complete multipart request cap while streaming, including
  // clients that omit Content-Length, before invoking the multipart parser.
  const maxRequestBytes = 5 * 1024 * 1024 + 256 * 1024;
  const contentLength = req.headers.get("content-length");
  if (contentLength !== null) {
    const declaredSize = Number(contentLength);
    if (!Number.isSafeInteger(declaredSize) || declaredSize < 0 || declaredSize > maxRequestBytes) {
      return jsonResponse({ success: false, error: "حجم درخواست بارگذاری بیش از حد مجاز است." }, 413, origin);
    }
  }
  const boundedBody = await readBoundedBody(req, maxRequestBytes);
  if (boundedBody === null) {
    return jsonResponse({ success: false, error: "حجم درخواست بارگذاری بیش از حد مجاز است." }, 413, origin);
  }
  const bodyBuffer = new ArrayBuffer(boundedBody.byteLength);
  new Uint8Array(bodyBuffer).set(boundedBody);
  const formRequest = new Request(req.url, { method: "POST", headers: req.headers, body: bodyBuffer });

  try {
    const form = await formRequest.formData();
    const orderCodeRaw = form.get("order_code");
    const phoneRaw = form.get("phone");
    const file = form.get("receipt");

    const orderCode = typeof orderCodeRaw === "string"
      ? orderCodeRaw.replace(/[\s\u200c]/g, "").replace(/[۰-۹]/g, c => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).replace(/[٠-٩]/g, c => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
      : "";
    const phone = typeof phoneRaw === "string" ? digits(phoneRaw) : "";

    if (!/^1[34][0-9]{2}[0-9]{2,9}$/.test(orderCode) || phone.length < 7 || phone.length > 15) {
      return jsonResponse({ success: false, error: "کد سفارش یا شماره موبایل معتبر نیست." }, 400, origin);
    }
    if (!(file instanceof File) || file.size < 1 || file.size > 5 * 1024 * 1024) {
      return jsonResponse({ success: false, error: "رسید باید یک تصویر حداکثر ۵ مگابایتی باشد." }, 400, origin);
    }

    const orderUrl = new URL(`${supabaseUrl}/rest/v1/orders`);
    orderUrl.searchParams.set("select", "id,order_code,phone,payment_status,payment_receipt_path,payment_receipt_upload_count");
    orderUrl.searchParams.set("order_code", `eq.${orderCode}`);
    const orderResponse = await fetch(orderUrl, {
      headers: { apikey: secretKey, Authorization: `Bearer ${secretKey}` },
    });
    if (!orderResponse.ok) {
      console.error("Order lookup failed:", orderResponse.status);
      return jsonResponse({ success: false, error: "بررسی سفارش فعلاً انجام نشد. دوباره تلاش کنید." }, 502, origin);
    }
    const orders = await orderResponse.json();
    if (!Array.isArray(orders) || orders.length !== 1) {
      return jsonResponse({ success: false, error: "سفارشی با این کد و شماره موبایل پیدا نشد." }, 404, origin);
    }
    const order = orders[0];
    if (digits(String(order.phone || "")) !== phone) {
      return jsonResponse({ success: false, error: "سفارشی با این کد و شماره موبایل پیدا نشد." }, 404, origin);
    }
    if (order.payment_status === "paid") {
      return jsonResponse({ success: false, error: "پرداخت این سفارش قبلاً تأیید شده است." }, 409, origin);
    }
    if (order.payment_status === "pending_review" && order.payment_receipt_path) {
      return jsonResponse({ success: false, error: "رسید این سفارش قبلاً ثبت شده و در انتظار بررسی است." }, 409, origin);
    }

    const uploadCount = Number(order.payment_receipt_upload_count || 0);
    if (!Number.isInteger(uploadCount) || uploadCount < 0 || uploadCount >= 5) {
      return jsonResponse({ success: false, error: "حداکثر دفعات ثبت رسید برای این سفارش انجام شده است. با پشتیبانی فروشگاه تماس بگیرید." }, 429, origin);
    }
    if (!["unpaid", "pending_review", "rejected"].includes(String(order.payment_status || "unpaid"))) {
      return jsonResponse({ success: false, error: "وضعیت فعلی سفارش اجازه ثبت رسید نمی‌دهد." }, 409, origin);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!validImage(file.type, bytes)) {
      return jsonResponse({ success: false, error: "فرمت تصویر معتبر نیست. فقط JPG، PNG یا WEBP پذیرفته می‌شود." }, 400, origin);
    }

    const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
    const path = `${String(order.id)}/${crypto.randomUUID()}.${extension}`;
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const uploadResponse = await fetch(`${supabaseUrl}/storage/v1/object/payment-receipts/${encodedPath}`, {
      method: "POST",
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": file.type,
        "x-upsert": "false",
        "Cache-Control": "3600",
      },
      body: bytes,
    });
    if (!uploadResponse.ok) {
      console.error("Private receipt upload failed:", uploadResponse.status, await uploadResponse.text());
      return jsonResponse({ success: false, error: "بارگذاری امن رسید انجام نشد. دوباره تلاش کنید." }, 502, origin);
    }

    const rpcResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/register_payment_receipt_upload`, {
      method: "POST",
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_order_id: order.id,
        p_expected_upload_count: uploadCount,
        p_receipt_path: path,
        p_mime_type: file.type,
        p_size_bytes: file.size,
      }),
    });
    let rpcResult: Record<string, unknown> | null = null;
    try { rpcResult = await rpcResponse.json(); } catch { /* handled below */ }
    if (!rpcResponse.ok || rpcResult?.success !== true) {
      await storageDelete(supabaseUrl, secretKey, path);
      const error = rpcResult?.error === "order_not_eligible"
        ? "وضعیت سفارش تغییر کرده است. صفحه را تازه‌سازی و دوباره بررسی کنید."
        : "ثبت رسید روی سفارش انجام نشد. دوباره تلاش کنید.";
      return jsonResponse({ success: false, error }, 409, origin);
    }

    if (typeof order.payment_receipt_path === "string" && order.payment_receipt_path) {
      await storageDelete(supabaseUrl, secretKey, order.payment_receipt_path);
    }
    return jsonResponse({ success: true, message: "رسید با موفقیت ثبت شد و در انتظار بررسی مدیر است." }, 200, origin);
  } catch (error) {
    console.error("Unexpected receipt upload error:", error instanceof Error ? error.message : "unknown");
    return jsonResponse({ success: false, error: "خطای غیرمنتظره در ثبت رسید. دوباره تلاش کنید." }, 500, origin);
  }
});
