#!/usr/bin/env python3
"""Static contract checks for public storefront Edge Function wiring.

These checks catch accidental endpoint, CORS, rate-limit, and privilege regressions.
They are not a substitute for live Supabase integration tests.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

def read(path: str) -> str:
    return (ROOT / path).read_text(encoding="utf-8")

tracking = read("supabase/functions/customer-track-order/index.ts")
payment = read("supabase/functions/submit-payment-reference/index.ts")
order = read("supabase/functions/create-order/index.ts")
tracking_page = read("tracking.html")
storefront = read("index.html")
config = read("supabase/config.toml")
rate_migration = read("supabase/migrations/202612310001_public_api_rate_limits.sql")
lockdown_migration = read("supabase/migrations/202612310002_lockdown_customer_rpcs.sql")

def require(condition: bool, message: str) -> None:
    if not condition:
        raise SystemExit("FAIL: " + message)
    print("PASS: " + message)

for name, source, rpc_name, limit in [
    ("tracking", tracking, '"customer_track_order"', "15"),
    ("payment reference", payment, '"submit_order_payment_reference"', "8"),
]:
    require('"https://mardisshop.ir"' in source and '"https://www.mardisshop.ir"' in source,
            f"{name}: production origin allowlist is explicit")
    require("if (!validOrigin(origin))" in source,
            f"{name}: rejects unlisted origins")
    require('req.method !== "POST"' in source and 'req.method === "OPTIONS"' in source,
            f"{name}: only POST plus CORS preflight are handled")
    require("cf-connecting-ip" in source and "x-forwarded-for" not in source,
            f"{name}: uses platform client-IP header without forwarded-header fallback")
    require("allowed === null" in source and "return json({ success: false" in source,
            f"{name}: fails closed when rate limiting is unavailable")
    require(f'"{name.replace(" ", "-")}"' in source and f", {limit})" in source,
            f"{name}: endpoint-specific rate limit is configured")
    require(rpc_name in source, f"{name}: calls the intended database RPC")
    require("SUPABASE_SECRET_KEYS" in source and "SUPABASE_SERVICE_ROLE_KEY" in source,
            f"{name}: reads server-side credentials from environment only")

require("consume_public_api_rate_limit" in order and "cf-connecting-ip" in order,
        "order creation is rate-limited using the platform client-IP header")
require('req.headers.get("x-forwarded-for")' not in order,
        "order creation does not trust a client-supplied forwarded-IP fallback")
require("/functions/v1/customer-track-order" in tracking_page,
        "tracking page calls the customer-track-order Edge Function")
require("/functions/v1/submit-payment-reference" in storefront,
        "storefront submits payment references through the Edge Function")
require("SUPABASE_SERVICE_ROLE_KEY" not in tracking_page + storefront,
        "browser files do not expose a service-role key")
require("[functions.customer-track-order]" in config and "[functions.submit-payment-reference]" in config,
        "both public functions have explicit JWT configuration")
require("grant execute on function public.consume_public_api_rate_limit" in rate_migration.lower(),
        "rate-limit RPC is granted to service_role")
require("from public, anon, authenticated" in lockdown_migration.lower(),
        "customer RPC direct browser privileges are revoked")

print("All public Edge Function contract checks passed.")
