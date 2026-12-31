-- Restrict direct browser execution of customer-facing SECURITY DEFINER RPCs.
-- Edge Functions call these RPCs with server-side credentials after rate limiting.
revoke all on function public.customer_track_order(text, text) from public, anon, authenticated;
revoke all on function public.submit_order_payment_reference(bigint, text, text) from public, anon, authenticated;
grant execute on function public.customer_track_order(text, text) to service_role;
grant execute on function public.submit_order_payment_reference(bigint, text, text) to service_role;
