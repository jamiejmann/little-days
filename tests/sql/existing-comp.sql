-- Existing households must stay able to log after 019. Fake UUIDs only.
\set ON_ERROR_STOP on

do $$
declare n int; can boolean;
begin
  select count(*) into n from private.purchases
   where owner_id = '11111111-1111-1111-1111-111111111111'
     and source = 'beta_comp' and revoked_at is null;
  if n < 1 then raise exception 'existing household was not beta-comped'; end if;
  select a.can_log into can from private.access_state('11111111-1111-1111-1111-111111111111') a;
  if can is not true then raise exception 'existing household became read-only'; end if;
end $$;

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
set role authenticated;
insert into public.entries(baby_id, type, subtype, logged_by)
select id, 'diaper', 'pee', '11111111-1111-1111-1111-111111111111' from public.babies where name = 'Olive';
reset role;

select 'existing-comp ok' as result;
