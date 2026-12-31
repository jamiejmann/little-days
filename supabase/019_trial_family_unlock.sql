-- Babyway migration 019: 14-day trial + Family Unlock.
-- Additive. Existing babies, entries, growth, members and invites are not deleted or rewritten
-- except for a one-time backfill of profiles.trial_started_at from each owner's first logged entry.
-- Every household that already owns a baby when this file is applied is beta-comped in the same
-- migration, so applying 019 does not make any current household read-only.
-- Do not apply this file from the app. Jamie applies it by hand after a fresh database backup.
--
-- Access (server is the source of truth):
--   * The 14-day clock starts at the first entry logged on any of the owner's babies, by any caregiver.
--   * Before that first entry the household is "pending": logging is allowed, and the trial has not started.
--   * An active Family Unlock (Apple purchase or beta_comp) unlocks every baby the owner has, for every caregiver.
--   * After the trial, with no active unlock, the household is read-only: history, growth and export stay;
--     new entries and growth rows are refused by RLS so old app builds follow the same rule.
--   * profiles.force_unlock is a hidden comp switch Jamie can flip in Supabase if verification is down.
--
-- Soft cap: 6 children and 10 caregivers per household, with optional per-owner overrides.
-- Product IDs (must match App Store Connect and the iOS StoreKit config):
--   com.jamiejmann.littledays.trial14
--   com.jamiejmann.littledays.family_unlock

-- ---------------------------------------------------------------------------
-- 1. Owner trial clock, intro flag, hidden comp, optional cap overrides
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists trial_started_at timestamptz,
  add column if not exists trial_intro_seen_at timestamptz,
  add column if not exists force_unlock boolean not null default false,
  add column if not exists child_cap_override int,
  add column if not exists caregiver_cap_override int;

comment on column public.profiles.trial_started_at is
  'When the 14-day trial started: the first entry logged on any baby this account owns. Empty until that first entry.';
comment on column public.profiles.trial_intro_seen_at is
  'When the owner dismissed or completed the 14-day Trial disclosure. Invited caregivers never see that screen.';
comment on column public.profiles.force_unlock is
  'Hidden support switch. When true, this owner''s household is treated as unlocked even without a purchase row.';

-- Clients must not write the trial clock, the comp switch, or the cap overrides.
revoke update on public.profiles from authenticated;
grant update (display_name, color) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Purchases (private). One row per Apple original transaction, plus beta comps.
-- ---------------------------------------------------------------------------
create table if not exists private.purchases (
  id uuid primary key default gen_random_uuid(),
  original_transaction_id text not null,
  product_id text not null check (product_id in (
    'com.jamiejmann.littledays.trial14',
    'com.jamiejmann.littledays.family_unlock',
    'beta_comp'
  )),
  user_id uuid references auth.users(id) on delete set null,          -- buyer
  owner_id uuid not null references auth.users(id) on delete cascade, -- household the unlock covers
  environment text not null check (environment in ('Sandbox','Production','Xcode','beta')),
  source text not null check (source in ('apple','beta_comp')),
  purchased_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (original_transaction_id)
);
create index if not exists purchases_owner_idx on private.purchases(owner_id);
create index if not exists purchases_user_idx on private.purchases(user_id);

revoke all on private.purchases from public, anon, authenticated;
grant select, insert, update on private.purchases to service_role;

-- ---------------------------------------------------------------------------
-- 3. Household helpers
-- ---------------------------------------------------------------------------
create or replace function private.household_owner(p_baby uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select created_by from public.babies where id = p_baby
$$;

create or replace function private.child_cap(p_owner uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select child_cap_override from public.profiles where id = p_owner), 6)
$$;

create or replace function private.caregiver_cap(p_owner uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select caregiver_cap_override from public.profiles where id = p_owner), 10)
$$;

create or replace function private.household_child_count(p_owner uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.babies where created_by = p_owner
$$;

create or replace function private.household_caregiver_count(p_owner uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(distinct m.user_id)::int
  from public.baby_members m
  join public.babies b on b.id = m.baby_id
  where b.created_by = p_owner
$$;

create or replace function private.has_active_unlock(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select force_unlock from public.profiles where id = p_owner), false)
      or exists (
        select 1 from private.purchases p
        where p.owner_id = p_owner
          and p.revoked_at is null
          and p.product_id in ('com.jamiejmann.littledays.family_unlock', 'beta_comp')
      )
$$;

create or replace function private.access_state(p_owner uuid)
returns table(state text, trial_started_at timestamptz, trial_ends_at timestamptz, can_log boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  started timestamptz;
  ends timestamptz;
begin
  if p_owner is null then
    state := 'expired'; trial_started_at := null; trial_ends_at := null; can_log := false; return next; return;
  end if;
  if private.has_active_unlock(p_owner) then
    select p.trial_started_at into started from public.profiles p where p.id = p_owner;
    state := 'unlocked'; trial_started_at := started; trial_ends_at := case when started is null then null else started + interval '14 days' end; can_log := true;
    return next; return;
  end if;
  select p.trial_started_at into started from public.profiles p where p.id = p_owner;
  if started is null then
    state := 'pending'; trial_started_at := null; trial_ends_at := null; can_log := true;
    return next; return;
  end if;
  ends := started + interval '14 days';
  if now() < ends then
    state := 'trial'; trial_started_at := started; trial_ends_at := ends; can_log := true;
  else
    state := 'expired'; trial_started_at := started; trial_ends_at := ends; can_log := false;
  end if;
  return next;
end $$;

create or replace function private.baby_can_log(p_baby uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.can_log from private.access_state(private.household_owner(p_baby)) a), false)
$$;

-- App RPC: trial | unlocked | expired | pending, plus dates and household flags.
create or replace function public.baby_access(p_baby uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  owner uuid;
  a record;
  intro timestamptz;
  role text;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not private.is_member(p_baby) then raise exception 'Not a member of this baby'; end if;
  owner := private.household_owner(p_baby);
  select * into a from private.access_state(owner);
  select trial_intro_seen_at into intro from public.profiles where id = owner;
  select m.role into role from public.baby_members m where m.baby_id = p_baby and m.user_id = uid;
  return jsonb_build_object(
    'state', a.state,
    'trial_started_at', a.trial_started_at,
    'trial_ends_at', a.trial_ends_at,
    'can_log', a.can_log,
    'is_owner', role = 'owner',
    'owner_id', owner,
    'trial_intro_seen', intro is not null,
    'unlocked', a.state = 'unlocked',
    'child_count', private.household_child_count(owner),
    'caregiver_count', private.household_caregiver_count(owner),
    'child_cap', private.child_cap(owner),
    'caregiver_cap', private.caregiver_cap(owner)
  );
end $$;

revoke execute on function public.baby_access(uuid) from public, anon;
grant execute on function public.baby_access(uuid) to authenticated;

create or replace function public.mark_trial_intro_seen()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  update public.profiles set trial_intro_seen_at = coalesce(trial_intro_seen_at, now()) where id = auth.uid();
end $$;
revoke execute on function public.mark_trial_intro_seen() from public, anon;
grant execute on function public.mark_trial_intro_seen() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. First logged entry starts the owner's clock (any caregiver, any of the owner's babies)
-- ---------------------------------------------------------------------------
create or replace function private.start_trial_on_first_entry() returns trigger
language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  owner := private.household_owner(new.baby_id);
  if owner is not null then
    update public.profiles
      set trial_started_at = coalesce(trial_started_at, coalesce(new.start_at, now()))
      where id = owner and trial_started_at is null;
  end if;
  return new;
end $$;

drop trigger if exists entries_start_trial on public.entries;
create trigger entries_start_trial
  after insert on public.entries
  for each row execute function private.start_trial_on_first_entry();

-- Backfill clocks for households that already logged before this migration.
-- Existing rows are not otherwise changed.
update public.profiles p
set trial_started_at = s.first_at
from (
  select b.created_by as owner_id, min(e.start_at) as first_at
  from public.babies b
  join public.entries e on e.baby_id = b.id
  group by b.created_by
) s
where p.id = s.owner_id and p.trial_started_at is null;

-- Comp every household that already owns a baby. New owners created after this
-- migration are not included; they get the 14-day trial. No review or survey condition.
insert into private.purchases (original_transaction_id, product_id, user_id, owner_id, environment, source)
select 'beta_comp:' || b.created_by::text, 'beta_comp', b.created_by, b.created_by, 'beta', 'beta_comp'
from public.babies b
group by b.created_by
on conflict (original_transaction_id) do nothing;

-- ---------------------------------------------------------------------------
-- 5. RLS: expired households can read, not insert. Updates/deletes of existing
--    rows stay allowed so a parent can still fix a mistaken entry they can see.
--    Old builds keep inserting the same way; they succeed while pending/trial/unlocked.
-- ---------------------------------------------------------------------------
drop policy if exists "members add entries as themselves" on public.entries;
create policy "members add entries as themselves" on public.entries for insert to authenticated
  with check (
    private.is_member(baby_id)
    and logged_by = (select auth.uid())
    and private.baby_can_log(baby_id)
  );

drop policy if exists "members add growth as themselves" on public.growth;
create policy "members add growth as themselves" on public.growth for insert to authenticated
  with check (
    private.is_member(baby_id)
    and logged_by = (select auth.uid())
    and private.baby_can_log(baby_id)
  );

-- ---------------------------------------------------------------------------
-- 6. Soft cap on creating a baby and joining a household
-- ---------------------------------------------------------------------------
create or replace function private.create_baby(p_name text, p_birthdate date, p_emoji text, p_birth_time time default null)
returns public.babies language plpgsql security definer set search_path = '' as $$
declare r public.babies; uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if private.household_child_count(uid) >= private.child_cap(uid) then
    raise exception 'Running a daycare or care business? Email us at hello@getbabyway.com';
  end if;
  insert into public.babies(name, birthdate, emoji, created_by, birth_time)
    values (p_name, p_birthdate, coalesce(nullif(p_emoji,''),'🐣'), uid, p_birth_time) returning * into r;
  insert into public.baby_members(baby_id, user_id, role) values (r.id, uid, 'owner');
  return r;
end $$;

create or replace function private.join_baby_with_code(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invites;
  uid uuid := (select auth.uid());
  added int;
  owner uuid;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  delete from private.invite_attempts where user_id = uid and at < now() - interval '1 day';
  if (select count(*) from private.invite_attempts where user_id = uid and at > now() - interval '15 minutes') >= 10 then
    raise exception 'Too many tries. Please wait 15 minutes and try again.';
  end if;
  select * into inv from public.invites
    where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
    for update;
  if inv.code is null then
    insert into private.invite_attempts(user_id) values (uid);
    return null;
  end if;
  if exists (select 1 from public.baby_members m where m.baby_id = inv.baby_id and m.user_id = uid) then
    return inv.baby_id;
  end if;
  if inv.expires_at < now() or inv.used_at is not null then
    insert into private.invite_attempts(user_id) values (uid);
    return null;
  end if;
  owner := private.household_owner(inv.baby_id);
  if private.household_caregiver_count(owner) >= private.caregiver_cap(owner)
     and not exists (
       select 1 from public.baby_members m
       join public.babies b on b.id = m.baby_id
       where b.created_by = owner and m.user_id = uid
     ) then
    raise exception 'Running a daycare or care business? Email us at hello@getbabyway.com';
  end if;
  insert into public.baby_members(baby_id, user_id, role) values (inv.baby_id, uid, 'caregiver')
    on conflict (baby_id, user_id) do nothing;
  get diagnostics added = row_count;
  if added > 0 then
    update public.invites
      set used_at = now(), used_by = uid, expires_at = now() - interval '1 second'
      where code = inv.code and used_at is null;
  end if;
  return inv.baby_id;
end $$;

revoke execute on function private.create_baby(text, date, text, time) from public, anon;
grant execute on function private.create_baby(text, date, text, time) to authenticated;
revoke execute on function private.join_baby_with_code(text) from public, anon;
grant execute on function private.join_baby_with_code(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Record a verified Apple purchase against the household owner. Service role only.
-- ---------------------------------------------------------------------------
create or replace function public.record_iap_purchase(
  p_original_transaction_id text,
  p_product_id text,
  p_buyer uuid,
  p_owner uuid,
  p_environment text,
  p_purchased_at timestamptz default now()
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  if p_original_transaction_id is null or p_product_id is null or p_owner is null then
    raise exception 'Missing purchase fields';
  end if;
  insert into private.purchases(
    original_transaction_id, product_id, user_id, owner_id, environment, source, purchased_at
  ) values (
    p_original_transaction_id, p_product_id, p_buyer, p_owner, p_environment, 'apple', coalesce(p_purchased_at, now())
  )
  on conflict (original_transaction_id) do update
    set revoked_at = null,
        owner_id = excluded.owner_id,
        product_id = excluded.product_id,
        environment = excluded.environment
  returning id into rid;
  return rid;
end $$;

create or replace function public.revoke_iap_purchase(p_original_transaction_id text, p_revoked_at timestamptz default now())
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update private.purchases
    set revoked_at = coalesce(p_revoked_at, now())
    where original_transaction_id = p_original_transaction_id
      and revoked_at is null;
end $$;

revoke execute on function public.record_iap_purchase(text, text, uuid, uuid, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.revoke_iap_purchase(text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_iap_purchase(text, text, uuid, uuid, text, timestamptz) to service_role;
grant execute on function public.revoke_iap_purchase(text, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- 8. Account deletion: keep the household unlock if ownership transfers.
-- ---------------------------------------------------------------------------
create or replace function private.delete_my_account(p_confirm text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r record;
  heir uuid;
  heir_name text;
  owned boolean;
  unlock_moved boolean := false;
  done jsonb := '[]'::jsonb;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if p_confirm is distinct from 'DELETE' then raise exception 'Type DELETE to confirm'; end if;
  perform set_config('littledays.deleting_user', uid::text, true);

  for r in select b.id, b.name, m.role from public.baby_members m join public.babies b on b.id = m.baby_id
           where m.user_id = uid order by b.created_at for update of b loop
    heir := private.baby_heir(r.id, uid);
    -- Household unlock follows babies.created_by, not membership role. An invited
    -- caregiver leaving must not move this account's purchases onto the other family.
    select b.created_by = uid into owned from public.babies b where b.id = r.id;
    if heir is null then
      -- Same as main: the last remaining member removes the baby, even if they
      -- are not created_by. That only happens when nobody else is left on it.
      delete from public.babies where id = r.id;
      done := done || jsonb_build_object('baby', r.name, 'action', 'deleted');
    else
      select coalesce(display_name, 'Caregiver') into heir_name from public.profiles where id = heir;
      if r.role = 'owner' and not exists (select 1 from public.baby_members o where o.baby_id = r.id and o.user_id <> uid and o.role = 'owner') then
        update public.baby_members set role = 'owner' where baby_id = r.id and user_id = heir;
        done := done || jsonb_build_object('baby', r.name, 'action', 'transferred', 'to', heir_name);
      else
        done := done || jsonb_build_object('baby', r.name, 'action', 'left');
      end if;
      if owned then
        update public.babies set created_by = heir where id = r.id and created_by = uid;
        if not unlock_moved then
          update private.purchases set owner_id = heir where owner_id = uid;
          update public.profiles dst
            set trial_started_at = coalesce(dst.trial_started_at, src.trial_started_at),
                force_unlock = dst.force_unlock or src.force_unlock
            from public.profiles src
            where src.id = uid and dst.id = heir;
          unlock_moved := true;
        end if;
      end if;
      delete from public.baby_members where baby_id = r.id and user_id = uid;
    end if;
  end loop;

  -- Babies this user still owns after leaving. Move created_by, and the household
  -- unlock if it has not already moved with an earlier owned baby.
  for r in select b.id from public.babies b where b.created_by = uid for update loop
    heir := private.baby_heir(r.id, uid);
    if heir is null then delete from public.babies where id = r.id;
    else
      update public.babies set created_by = heir where id = r.id;
      if not unlock_moved then
        update private.purchases set owner_id = heir where owner_id = uid;
        update public.profiles dst
          set trial_started_at = coalesce(dst.trial_started_at, src.trial_started_at),
              force_unlock = dst.force_unlock or src.force_unlock
          from public.profiles src
          where src.id = uid and dst.id = heir;
        unlock_moved := true;
      end if;
    end if;
  end loop;

  update public.entries set logged_by = null where logged_by = uid;
  update public.growth  set logged_by = null where logged_by = uid;
  delete from public.invites where created_by = uid;
  delete from public.push_subscriptions where user_id = uid;
  delete from public.device_tokens where user_id = uid;
  delete from private.purchases where owner_id = uid; -- household is gone
  delete from public.profiles where id = uid;
  delete from auth.users where id = uid;
  return done;
end $$;

revoke execute on function private.delete_my_account(text) from public, anon;
grant execute on function private.delete_my_account(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Existing households are already beta-comped above. Later comps, if needed,
--    can reuse the same insert shape. The App Review demo account is comped
--    separately after that login exists; see 019b_beta_comp.sql.
-- ---------------------------------------------------------------------------
