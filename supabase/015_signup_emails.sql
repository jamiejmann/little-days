-- Little Days / Babyway migration 015: sign-up emails through Resend (beta welcome + printable-log PDF email)
-- Additive and idempotent. Approved by Jamie on Dec 12, 2026 (t581s2687).
--
-- Safety gates (no retroactive or surprise sends):
--   * private.signup_email_settings.live starts FALSE. While false, the trigger and the hourly retry
--     do nothing. Flip it with:  update private.signup_email_settings set live = true, updated_at = now();
--   * private.signup_email_settings.cutoff = the moment this migration ran. Rows created before it are
--     never emailed by the trigger, the retry job or the Edge Function (Legal: no retroactive printable
--     sends; the existing beta rows wait for Jamie's one-time backfill decision).
--   * unsubscribed_at set => nothing is ever sent to that row again.

alter table public.launch_signups
  add column if not exists beta_welcome_sent_at timestamptz,
  add column if not exists beta_welcome_attempts int not null default 0,
  add column if not exists printable_email_sent_at timestamptz,
  add column if not exists printable_email_attempts int not null default 0,
  add column if not exists unsubscribed_at timestamptz,
  add column if not exists unsubscribe_token uuid not null default gen_random_uuid();

create unique index if not exists launch_signups_unsubscribe_token_key on public.launch_signups (unsubscribe_token);

comment on column public.launch_signups.unsubscribed_at is 'Set by the unsubscribe Edge Function (or by hand for reply-to unsubscribes). Suppresses all future emails.';
comment on column public.launch_signups.unsubscribe_token is 'Secret per-row token used in unsubscribe links. Never exposed to anon.';

-- Settings (single row) in the non-exposed private schema
create schema if not exists private;
create table if not exists private.signup_email_settings (
  id int primary key default 1 check (id = 1),
  live boolean not null default false,
  cutoff timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table private.signup_email_settings enable row level security;
revoke all on private.signup_email_settings from public, anon, authenticated;
insert into private.signup_email_settings (id) values (1) on conflict (id) do nothing;

-- Shared secret between the database (trigger / cron) and the send-signup-emails function
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'signup_email_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
      'signup_email_secret', 'x-signup-secret header for the send-signup-emails Edge Function');
  end if;
end $$;

-- Config for the Edge Function (service_role only), same pattern as feed_alarm_config
create or replace function private.signup_email_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'secret', (select decrypted_secret from vault.decrypted_secrets where name = 'signup_email_secret'),
    'live', s.live, 'cutoff', s.cutoff)
  from private.signup_email_settings s where s.id = 1
$$;
create or replace function public.signup_email_config() returns jsonb
language sql stable set search_path = '' as $$ select private.signup_email_config() $$;

-- Claim one email for sending (atomic attempt counter; returns nothing if not eligible)
create or replace function private.signup_email_claim(p_id uuid, p_kind text)
returns table (email text, token uuid)
language plpgsql security definer set search_path = '' as $$
declare cut timestamptz;
begin
  select s.cutoff into cut from private.signup_email_settings s where s.id = 1;
  if p_kind = 'printable' then
    return query update public.launch_signups l
      set printable_email_attempts = l.printable_email_attempts + 1
      where l.id = p_id and l.source = 'printable-log' and l.printable_email_sent_at is null
        and l.printable_email_attempts < 3 and l.unsubscribed_at is null and l.created_at >= cut
      returning l.email, l.unsubscribe_token;
  elsif p_kind = 'beta' then
    return query update public.launch_signups l
      set beta_welcome_attempts = l.beta_welcome_attempts + 1
      where l.id = p_id and (l.source = 'beta' or l.beta_optin is true) and l.beta_welcome_sent_at is null
        and l.beta_welcome_attempts < 3 and l.unsubscribed_at is null and l.created_at >= cut
      returning l.email, l.unsubscribe_token;
  end if;
end $$;
create or replace function public.signup_email_claim(p_id uuid, p_kind text)
returns table (email text, token uuid)
language sql set search_path = '' as $$ select * from private.signup_email_claim(p_id, p_kind) $$;

create or replace function private.signup_email_mark_sent(p_id uuid, p_kind text) returns void
language sql security definer set search_path = '' as $$
  update public.launch_signups set
    printable_email_sent_at = case when p_kind = 'printable' then now() else printable_email_sent_at end,
    beta_welcome_sent_at   = case when p_kind = 'beta' then now() else beta_welcome_sent_at end
  where id = p_id
$$;
create or replace function public.signup_email_mark_sent(p_id uuid, p_kind text) returns void
language sql set search_path = '' as $$ select private.signup_email_mark_sent(p_id, p_kind) $$;

-- Rows still owed an email (created after the cutoff, older than 5 minutes so the trigger had its turn)
create or replace function private.signup_email_pending() returns table (id uuid, kind text)
language sql stable security definer set search_path = '' as $$
  select l.id, 'printable'::text from public.launch_signups l, private.signup_email_settings s
   where s.id = 1 and l.created_at >= s.cutoff and l.created_at < now() - interval '5 minutes'
     and l.unsubscribed_at is null and l.source = 'printable-log'
     and l.printable_email_sent_at is null and l.printable_email_attempts < 3
  union all
  select l.id, 'beta'::text from public.launch_signups l, private.signup_email_settings s
   where s.id = 1 and l.created_at >= s.cutoff and l.created_at < now() - interval '5 minutes'
     and l.unsubscribed_at is null and (l.source = 'beta' or l.beta_optin is true)
     and l.beta_welcome_sent_at is null and l.beta_welcome_attempts < 3
  limit 50
$$;
create or replace function public.signup_email_pending() returns table (id uuid, kind text)
language sql stable set search_path = '' as $$ select * from private.signup_email_pending() $$;

revoke execute on function private.signup_email_config(), public.signup_email_config(),
  private.signup_email_claim(uuid, text), public.signup_email_claim(uuid, text),
  private.signup_email_mark_sent(uuid, text), public.signup_email_mark_sent(uuid, text),
  private.signup_email_pending(), public.signup_email_pending()
  from public, anon, authenticated;
grant execute on function private.signup_email_config(), public.signup_email_config(),
  private.signup_email_claim(uuid, text), public.signup_email_claim(uuid, text),
  private.signup_email_mark_sent(uuid, text), public.signup_email_mark_sent(uuid, text),
  private.signup_email_pending(), public.signup_email_pending()
  to service_role;

-- AFTER INSERT trigger: hand qualifying new sign-ups to the Edge Function. Never blocks a sign-up.
create or replace function private.launch_signups_email_hook() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s record; sec text;
begin
  select * into s from private.signup_email_settings where id = 1;
  if s is null or not s.live or new.created_at < s.cutoff then return null; end if;
  select decrypted_secret into sec from vault.decrypted_secrets where name = 'signup_email_secret';
  perform net.http_post(
    url := 'https://dpuzbskjivrbfapadewy.supabase.co/functions/v1/send-signup-emails',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-signup-secret', sec),
    body := jsonb_build_object('id', new.id),
    timeout_milliseconds := 20000);
  return null;
exception when others then
  raise warning 'launch_signups_email_hook: %', sqlerrm;
  return null;
end $$;
revoke execute on function private.launch_signups_email_hook() from public, anon, authenticated;

drop trigger if exists launch_signups_email_hook on public.launch_signups;
create trigger launch_signups_email_hook after insert on public.launch_signups
  for each row when (new.source in ('beta', 'printable-log') or new.beta_optin is true)
  execute function private.launch_signups_email_hook();

-- Hourly retry (minute 17) for rows created after the cutoff that still need an email (max 3 attempts)
do $$ begin
  if exists (select 1 from cron.job where jobname = 'babyway-signup-email-retry') then
    perform cron.unschedule('babyway-signup-email-retry');
  end if;
end $$;
select cron.schedule('babyway-signup-email-retry', '17 * * * *', $job$
  select net.http_post(
    url := 'https://dpuzbskjivrbfapadewy.supabase.co/functions/v1/send-signup-emails',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-signup-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'signup_email_secret')),
    body := '{"mode":"retry"}'::jsonb,
    timeout_milliseconds := 30000)
  where (select live from private.signup_email_settings where id = 1)
    and exists (select 1 from private.signup_email_pending());
$job$);
