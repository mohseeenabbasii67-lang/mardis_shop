-- Atomic rate limiting for public storefront Edge Functions.
-- Apply only after review; this file is not executed by GitHub Pages or GitHub Actions.

create table if not exists private.public_api_rate_limit_attempts (
  id bigint generated always as identity primary key,
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create index if not exists public_api_rate_limit_attempts_key_created_idx
  on private.public_api_rate_limit_attempts (key_hash, created_at desc);

create index if not exists public_api_rate_limit_attempts_created_idx
  on private.public_api_rate_limit_attempts (created_at);

create or replace function public.consume_public_api_rate_limit(
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private, pg_temp
as $function$
declare
  v_count integer;
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$'
     or p_limit is null or p_limit < 1 or p_limit > 100
     or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_key_hash, 0));

  delete from private.public_api_rate_limit_attempts
   where created_at < now() - interval '1 day';

  select count(*)::integer
    into v_count
    from private.public_api_rate_limit_attempts
   where key_hash = p_key_hash
     and created_at > now() - make_interval(secs => p_window_seconds);

  if v_count >= p_limit then
    return false;
  end if;

  insert into private.public_api_rate_limit_attempts(key_hash) values (p_key_hash);
  return true;
end;
$function$;

revoke all on table private.public_api_rate_limit_attempts from public, anon, authenticated;
revoke all on function public.consume_public_api_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_public_api_rate_limit(text, integer, integer) to service_role;
