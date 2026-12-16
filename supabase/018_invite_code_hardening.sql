-- Little Days migration 018: harder, single-use caregiver invite codes.
-- Comes after 017_revoke_anon_launch_signups, which is already on the live database.
-- Do not apply this file from the app. Run it once, by hand, in the Supabase SQL editor.
--
-- What changes for new codes made in the app:
--   * 12 characters from a 32-character alphabet (no 0/O or 1/I/L), about 60 bits.
--     A 6-character code had about 1 billion possibilities. A 12-character code has
--     about a billion billion. The alphabet is unchanged so a code is still easy to read out loud.
--   * The server still picks the code. The app cannot choose "AAAAAA" or a far-off expiry.
--   * A new code expires 48 hours after it is created (was 7 days).
--   * A code can add one new caregiver. After that it is marked used and its expiry is pulled
--     forward so older app versions, which only look at the expiry, stop showing it.
--     Someone who is already on that baby can open the link again without using the code up.
--   * Guessing is still limited to 10 wrong tries per 15 minutes, same as migration 010.
--
-- What does not change:
--   * Nobody is removed from a baby. baby_members is not modified.
--   * Existing invite rows are left as they are, including their expiry.
--   * A still-valid 6-character code keeps working until it expires or is used once.
--   * Joining is still the same function: join_baby_with_code(code). Dashes and spaces are ignored.
--   * The SQL editor (where auth.uid() is null) can still insert a chosen code, which is how
--     the App Review demo script sets the code REVIEW.

-- 1. Remember when a code is used. No foreign key: deleting an account must keep working
--    exactly as delete_my_account already does. used_by is only a note of which account joined.
alter table public.invites
  add column if not exists used_at timestamptz,
  add column if not exists used_by uuid;

comment on column public.invites.used_at is 'When a new caregiver joined with this code. Empty means it has not been used.';
comment on column public.invites.used_by is 'Account that used this code. Empty when unused, or after that account is deleted.';

-- 2. Allow the old 6-character codes and the new 12-character codes. Nothing else.
alter table public.invites drop constraint invites_code_check;
alter table public.invites add constraint invites_code_check
  check (code ~ '^[A-Z0-9]{6}$' or code ~ '^[A-Z0-9]{12}$');

-- 3. 12-character code. One uuid is 16 bytes; 12 of them are used.
--    256 divides evenly by 32, so taking a byte modulo 32 does not bias the alphabet.
create or replace function private.gen_code() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '' order by i)
  from (select uuid_send(gen_random_uuid()) as b) r, generate_series(0, 11) as i
$$;

-- 4. App users always get a server code, a 48-hour expiry, and a fresh unused code.
--    If the random code is already taken, try again. The SQL editor is left alone.
create or replace function private.invites_server_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select auth.uid()) is not null then
    new.created_by := (select auth.uid());
    new.created_at := now();
    new.expires_at := now() + interval '48 hours';
    new.used_at := null;
    new.used_by := null;
    for _try in 1..8 loop
      new.code := private.gen_code();
      exit when not exists (select 1 from public.invites where code = new.code);
    end loop;
  end if;
  return new;
end $$;

alter table public.invites alter column expires_at set default (now() + interval '48 hours');

drop trigger if exists invites_server_defaults on public.invites;
create trigger invites_server_defaults
  before insert on public.invites
  for each row execute function private.invites_server_defaults();

-- 5. Join. Same name and arguments as before, so the current app keeps working.
create or replace function private.join_baby_with_code(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invites;
  uid uuid := (select auth.uid());
  added int;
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
    return null;                                     -- app: "That code didn't work"
  end if;
  -- Already on this baby (the person who made the code, or someone who already joined).
  -- Opening the link again must not use the code up and must not look like a failure.
  if exists (select 1 from public.baby_members m where m.baby_id = inv.baby_id and m.user_id = uid) then
    return inv.baby_id;
  end if;
  if inv.expires_at < now() or inv.used_at is not null then
    insert into private.invite_attempts(user_id) values (uid);
    return null;
  end if;
  insert into public.baby_members(baby_id, user_id, role) values (inv.baby_id, uid, 'caregiver')
    on conflict (baby_id, user_id) do nothing;
  get diagnostics added = row_count;
  if added > 0 then
    -- Pull expiry into the past so app versions that only check expires_at hide the used code.
    update public.invites
      set used_at = now(), used_by = uid, expires_at = now() - interval '1 second'
      where code = inv.code and used_at is null;
  end if;
  return inv.baby_id;
end $$;

revoke execute on function private.join_baby_with_code(text) from public, anon;
grant execute on function private.join_baby_with_code(text) to authenticated;

-- ROLLBACK
-- Households are not changed by this migration, and rolling it back does not remove anyone.
-- Run the statements below by hand in the SQL editor if you need to go back to 6-character,
-- 7-day, reusable codes. They are comments so applying this file does not undo itself.
-- Do this in order. The old check allows only 6 characters, so 12-character codes have to
-- be deleted before that check can be put back. Deleting a code does not remove the
-- caregiver who already joined with it.
--
-- create or replace function private.join_baby_with_code(p_code text) returns uuid
-- language plpgsql security definer set search_path = '' as $$
-- declare inv public.invites; uid uuid := (select auth.uid());
-- begin
--   if uid is null then raise exception 'Not signed in'; end if;
--   delete from private.invite_attempts where user_id = uid and at < now() - interval '1 day';
--   if (select count(*) from private.invite_attempts where user_id = uid and at > now() - interval '15 minutes') >= 10 then
--     raise exception 'Too many tries. Please wait 15 minutes and try again.';
--   end if;
--   select * into inv from public.invites where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
--   if inv.code is null or inv.expires_at < now() then
--     insert into private.invite_attempts(user_id) values (uid);
--     return null;
--   end if;
--   insert into public.baby_members(baby_id, user_id, role) values (inv.baby_id, uid, 'caregiver')
--     on conflict (baby_id, user_id) do nothing;
--   return inv.baby_id;
-- end $$;
-- revoke execute on function private.join_baby_with_code(text) from public, anon;
-- grant execute on function private.join_baby_with_code(text) to authenticated;
--
-- create or replace function private.gen_code() returns text language sql volatile set search_path = '' as $$
--   select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '' order by i)
--   from (select uuid_send(gen_random_uuid()) as b) r, generate_series(0, 5) as i
-- $$;
--
-- create or replace function private.invites_server_defaults() returns trigger
-- language plpgsql set search_path = '' as $$
-- begin
--   if (select auth.uid()) is not null then
--     new.code := private.gen_code();
--     new.expires_at := now() + interval '7 days';
--     new.created_by := (select auth.uid());
--     new.created_at := now();
--   end if;
--   return new;
-- end $$;
--
-- delete from public.invites where code ~ '^[A-Z0-9]{12}$';
-- alter table public.invites drop constraint invites_code_check;
-- alter table public.invites add constraint invites_code_check check (code ~ '^[A-Z0-9]{6}$');
-- alter table public.invites alter column expires_at set default (now() + interval '7 days');
-- alter table public.invites drop column if exists used_by, drop column if exists used_at;
