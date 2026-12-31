-- Local RLS checks for migration 019. Uses fake UUIDs only. Never run against the live project.
\set ON_ERROR_STOP on

-- owners and a caregiver
insert into auth.users(id, email) values
  ('11111111-1111-1111-1111-111111111111', 'owner@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'caregiver@example.test')
on conflict do nothing;
insert into public.profiles(id, display_name) values
  ('11111111-1111-1111-1111-111111111111', 'Owner'),
  ('22222222-2222-2222-2222-222222222222', 'Caregiver')
on conflict do nothing;

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
set role authenticated;
select public.create_baby('Olive', '2026-11-01', '🐣', null);
reset role;

-- caregiver joins by membership row (invite flow is already covered by 018)
insert into public.baby_members(baby_id, user_id, role)
select id, '22222222-2222-2222-2222-222222222222', 'caregiver' from public.babies where name = 'Olive';

-- old-build insert shape: baby_id, type, logged_by. Pending household can still log.
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;
insert into public.entries(baby_id, type, subtype, logged_by)
select id, 'feed', 'bottle', '22222222-2222-2222-2222-222222222222' from public.babies where name = 'Olive';
reset role;

-- clock started on the owner
do $$
declare started timestamptz;
begin
  select trial_started_at into started from public.profiles where id = '11111111-1111-1111-1111-111111111111';
  if started is null then raise exception 'trial clock did not start'; end if;
end $$;

-- expire the trial
update public.profiles set trial_started_at = now() - interval '15 days'
 where id = '11111111-1111-1111-1111-111111111111';

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
set role authenticated;
do $$
begin
  begin
    insert into public.entries(baby_id, type, subtype, logged_by)
    select id, 'diaper', 'pee', '11111111-1111-1111-1111-111111111111' from public.babies where name = 'Olive';
    raise exception 'expired insert should have failed';
  exception when insufficient_privilege then
    null; -- expected under RLS
  when others then
    if SQLERRM not like '%row-level security%' and SQLSTATE <> '42501' then
      raise;
    end if;
  end;
end $$;
-- history stays readable
do $$
declare n int;
begin
  select count(*) into n from public.entries;
  if n < 1 then raise exception 'expired household lost read access'; end if;
end $$;
reset role;

-- beta comp unlocks logging again
insert into private.purchases(original_transaction_id, product_id, user_id, owner_id, environment, source)
values ('beta_comp:11111111-1111-1111-1111-111111111111', 'beta_comp',
        '11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'beta', 'beta_comp');

select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;
insert into public.entries(baby_id, type, subtype, logged_by)
select id, 'sleep', null, '22222222-2222-2222-2222-222222222222' from public.babies where name = 'Olive';
reset role;

-- caregiver purchase credited to the owner
select public.record_iap_purchase(
  'orig-caregiver-1',
  'com.jamiejmann.littledays.family_unlock',
  '22222222-2222-2222-2222-222222222222',
  '11111111-1111-1111-1111-111111111111',
  'Sandbox',
  now()
);

-- refund / revoke returns the household to the trial clock (already expired)
select public.revoke_iap_purchase('orig-caregiver-1', now());
update private.purchases set revoked_at = now()
 where original_transaction_id = 'beta_comp:11111111-1111-1111-1111-111111111111';

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
set role authenticated;
do $$
begin
  begin
    insert into public.entries(baby_id, type, subtype, logged_by)
    select id, 'feed', 'bottle', '11111111-1111-1111-1111-111111111111' from public.babies where name = 'Olive';
    raise exception 'revoked unlock should be read-only';
  exception when insufficient_privilege then
    null;
  when others then
    if SQLERRM not like '%row-level security%' and SQLSTATE <> '42501' then
      raise;
    end if;
  end;
end $$;
reset role;

select 'rls-trial ok' as result;
