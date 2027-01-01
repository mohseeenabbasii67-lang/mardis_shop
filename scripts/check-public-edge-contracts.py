#!/usr/bin/env python3
"""Static contract checks; not a substitute for live Supabase integration tests."""
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
def read(path):
    return (ROOT / path).read_text(encoding="utf-8")
tracking = read("supabase/functions/customer-track-order/index.ts")
payment = read("supabase/functions/submit-payment-reference/index.ts")
receipt = read("supabase/functions/submit-payment-receipt/index.ts")
order = read("supabase/functions/create-order/index.ts")
tracking_page = read("tracking.html")
storefront = read("index.html")
config = read("supabase/config.toml")
rate_migration = read("supabase/migrations/202612310001_public_api_rate_limits.sql").lower()
lockdown_migration = read("supabase/migrations/202612310002_lockdown_customer_rpcs.sql").lower()
def require(condition, message):
    if not condition:
        raise SystemExit("FAIL: " + message)
    print("PASS: " + message)
for name, source, rpc_name, scope, limit in [
    ("tracking", tracking, '"customer_track_order"', "customer-track-order", "15"),
    ("payment reference", payment, '"submit_order_payment_reference"', "submit-payment-reference", "8"),
]:
    require('"https://mardisshop.ir"' in source and '"https://www.mardisshop.ir"' in source,
            f"{name}: production origin allowlist is explicit")
    require("if (!validOrigin(origin))" in source, f"{name}: rejects unlisted origins")
    require('req.method !== "POST"' in source and 'req.method === "OPTIONS"' in source,
            f"{name}: only POST plus CORS preflight are handled")
    require("cf-connecting-ip" in source and "x-forwarded-for" not in source,
            f"{name}: trusts only platform client-IP header")
    require("allowed === null" in source, f"{name}: fails closed when rate limiting is unavailable")
    require(f'"{scope}"' in source and f", {limit})" in source,
            f"{name}: endpoint-specific rate limit is configured")
    require(rpc_name in source, f"{name}: calls the intended database RPC")
    require("SUPABASE_SECRET_KEYS" in source and "SUPABASE_SERVICE_ROLE_KEY" in source,
            f"{name}: reads server-side credentials from environment only")
require("consume_public_api_rate_limit" in order and "cf-connecting-ip" in order,
        "order creation is rate-limited using platform client-IP")
require('"https://mardisshop.ir"' in order and '"https://www.mardisshop.ir"' in order,
        "order creation allows only the storefront origins")
require("if (!ALLOWED_ORIGINS.has(origin))" in order and "Vary" in order,
        "order creation rejects unlisted origins and varies CORS by origin")
require('"cf-connecting-ip"' in receipt and '"x-forwarded-for"' not in receipt,
        "receipt upload trusts only the platform client-IP header")
require("if (!clientIp)" in receipt and "AbortSignal.timeout(8000)" in receipt,
        "receipt rate limiting fails closed on missing IP or timeout")
require("if (!rateResponse.ok)" in receipt and "503, origin)" in receipt,
        "receipt rate-limit service failures return service unavailable")
require("readBoundedBody(req, maxRequestBytes)" in receipt and "reader.read()" in receipt and "total > maxBytes" in receipt,
        "receipt upload enforces the complete request cap while streaming")
require(receipt.index("readBoundedBody(req, maxRequestBytes)") < receipt.index("formRequest.formData()"),
        "receipt request-size guard runs before multipart parsing")
require("file.size > 5 * 1024 * 1024" in receipt,
        "receipt file remains independently limited to 5 MiB")
require('req.headers.get("x-forwarded-for")' not in order,
        "order creation does not trust client-supplied forwarded-IP")
require("/functions/v1/customer-track-order" in tracking_page,
        "tracking page calls the tracking Edge Function")
require("/functions/v1/submit-payment-reference" in storefront,
        "storefront submits payment references through the Edge Function")
require("result?.success !== true" in storefront and "result.order_id === undefined" in storefront,
        "checkout requires explicit server confirmation and order ID before clearing the cart")
require("function validCampaignButtonUrl" in storefront and "url.protocol==='https:'" in storefront and "raw.startsWith('//')" in storefront and "raw.includes('\\\\')" in storefront,
        "campaign buttons allow only HTTPS destinations or safe internal links without backslash redirects")
require("if(c.starts_at&&!Number.isFinite(start))return false;" in storefront and "if(c.ends_at&&!Number.isFinite(end))return false;" in storefront,
        "campaigns with malformed schedule dates fail closed and remain inactive")
tracking_migration = read("supabase/migrations/202612310004_tracking_payment_details.sql").lower()
require("v_code !~ ('^[0-9]{4}[0-9]{2,9}' || chr(36))" in tracking_migration,
        "tracking order code format follows the generated four-digit Jalali year")
for name, source, limit in [
    ("order creation", order, "64 * 1024"),
    ("customer tracking", tracking, "8 * 1024"),
    ("payment reference", payment, "8 * 1024"),
]:
    require("readJsonBody(req," in source and limit in source,
            f"{name}: JSON request body has an explicit byte limit")
    require("reader.read()" in source and "total > maxBytes" in source,
            f"{name}: body size is enforced while streaming, not only by Content-Length")
    require("req.json()" not in source,
            f"{name}: unbounded JSON parser is not used")
require("SUPABASE_SERVICE_ROLE_KEY" not in tracking_page + storefront,
        "browser files do not expose a service-role key")
require("[functions.customer-track-order]" in config and "[functions.submit-payment-reference]" in config,
        "both public functions have explicit JWT configuration")
require("grant execute on function public.consume_public_api_rate_limit" in rate_migration,
        "rate-limit RPC is granted to service_role")
require("from public, anon, authenticated" in lockdown_migration,
        "customer RPC direct browser privileges are revoked")
print("All public Edge Function contract checks passed.")
" in tracking_migration,
        "tracking order code format follows the generated four-digit Jalali year")
for name, source, limit in [
    ("order creation", order, "64 * 1024"),
    ("customer tracking", tracking, "8 * 1024"),
    ("payment reference", payment, "8 * 1024"),
]:
    require("readJsonBody(req," in source and limit in source,
            f"{name}: JSON request body has an explicit byte limit")
    require("reader.read()" in source and "total > maxBytes" in source,
            f"{name}: body size is enforced while streaming, not only by Content-Length")
    require("req.json()" not in source,
            f"{name}: unbounded JSON parser is not used")
require("SUPABASE_SERVICE_ROLE_KEY" not in tracking_page + storefront,
        "browser files do not expose a service-role key")
require("[functions.customer-track-order]" in config and "[functions.submit-payment-reference]" in config,
        "both public functions have explicit JWT configuration")
require("grant execute on function public.consume_public_api_rate_limit" in rate_migration,
        "rate-limit RPC is granted to service_role")
require("from public, anon, authenticated" in lockdown_migration,
        "customer RPC direct browser privileges are revoked")
print("All public Edge Function contract checks passed.")
