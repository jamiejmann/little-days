-- Account-deletion regressions for migration 019. Fake UUIDs only. Never run against the live project.
-- Household access follows babies.created_by. Membership role is separate.
\set ON_ERROR_STOP on

create or replace function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_uid::text, false);
end $$;

create or replace function pg_temp.add_user(p_uid uuid, p_email text) returns void
language plpgsql as $$
begin
  insert into auth.users(id, email) values (p_uid, p_email);
end $$;

create or replace function pg_temp.create_owned_baby(p_uid uuid, p_name text) returns uuid
language plpgsql as $$
declare bid uuid;
begin
  perform pg_temp.as_user(p_uid);
  set local role authenticated;
  select id into bid from public.create_baby(p_name, '2026-06-01', '🐣', null);
  reset role;
  return bid;
end $$;

create or replace function pg_temp.add_caregiver(p_baby uuid, p_uid uuid) returns void
language sql as $$
  insert into public.baby_members(baby_id, user_id, role) values (p_baby, p_uid, 'caregiver');
$$;

create or replace function pg_temp.grant_unlock(p_owner uuid, p_txn text) returns void
language sql as $$
  insert into private.purchases(original_transaction_id, product_id, user_id, owner_id, environment, source)
  values (p_txn, 'com.jamiejmann.littledays.family_unlock', p_owner, p_owner, 'Sandbox', 'apple');
$$;

create or replace function pg_temp.delete_as(p_uid uuid) returns jsonb
language plpgsql as $$
declare result jsonb;
begin
  perform pg_temp.as_user(p_uid);
  set local role authenticated;
  select public.delete_my_account('DELETE') into result;
  reset role;
  return result;
end $$;

create or replace function pg_temp.expect(p_ok boolean, p_msg text) returns void
language plpgsql as $$
begin
  if p_ok is not true then raise exception '%', p_msg; end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Other family's baby was created first. Deleting the invited caregiver
--    must leave that household alone and keep the unlock with the user's family.
-- ---------------------------------------------------------------------------
begin;
select pg_temp.add_user('10000000-0000-0000-0000-000000000001', 'other-owner-1@example.test');
select pg_temp.add_user('10000000-0000-0000-0000-000000000002', 'other-care-1@example.test');
select pg_temp.add_user('10000000-0000-0000-0000-000000000003', 'deleting-1@example.test');
select pg_temp.add_user('10000000-0000-0000-0000-000000000004', 'own-heir-1@example.test');

select pg_temp.create_owned_baby('10000000-0000-0000-0000-000000000001', 'OtherFirst');
select pg_temp.add_caregiver(id, '10000000-0000-0000-0000-000000000002') from public.babies where name = 'OtherFirst';
select pg_temp.add_caregiver(id, '10000000-0000-0000-0000-000000000003') from public.babies where name = 'OtherFirst';
select pg_temp.create_owned_baby('10000000-0000-0000-0000-000000000003', 'OwnLater');
select pg_temp.add_caregiver(id, '10000000-0000-0000-0000-000000000004') from public.babies where name = 'OwnLater';

update public.profiles set trial_started_at = now() - interval '20 days'
 where id = '10000000-0000-0000-0000-000000000001';
update public.profiles set trial_started_at = now() - interval '20 days', force_unlock = false
 where id = '10000000-0000-0000-0000-000000000003';
select pg_temp.grant_unlock('10000000-0000-0000-0000-000000000003', 'unlock-case-1');

select pg_temp.expect(
  (select a.can_log from private.access_state('10000000-0000-0000-0000-000000000001') a) is not true,
  'case 1 setup: other family should start read-only'
);

select pg_temp.delete_as('10000000-0000-0000-0000-000000000003');

select pg_temp.expect(
  (select created_by from public.babies where name = 'OtherFirst') = '10000000-0000-0000-0000-000000000001',
  'case 1: other family created_by changed'
);
select pg_temp.expect(
  (select count(*) from public.baby_members m join public.babies b on b.id = m.baby_id
    where b.name = 'OtherFirst') = 2,
  'case 1: other family membership changed'
);
select pg_temp.expect(
  (select a.can_log from private.access_state('10000000-0000-0000-0000-000000000001') a) is not true,
  'case 1: other family gained logging access'
);
select pg_temp.expect(
  not exists (select 1 from private.purchases where owner_id = '10000000-0000-0000-0000-000000000001'),
  'case 1: deleting user unlock moved onto the other family'
);
select pg_temp.expect(
  (select created_by from public.babies where name = 'OwnLater') = '10000000-0000-0000-0000-000000000004',
  'case 1: own baby was not transferred to the remaining caregiver'
);
select pg_temp.expect(
  exists (select 1 from private.purchases
           where original_transaction_id = 'unlock-case-1'
             and owner_id = '10000000-0000-0000-0000-000000000004'),
  'case 1: own family lost the unlock'
);
select pg_temp.expect(
  (select a.can_log from private.access_state('10000000-0000-0000-0000-000000000004') a),
  'case 1: own heir cannot log after inheriting the unlock'
);
rollback;

-- ---------------------------------------------------------------------------
-- 2. Same memberships, reverse baby order.
-- ---------------------------------------------------------------------------
begin;
select pg_temp.add_user('20000000-0000-0000-0000-000000000001', 'other-owner-2@example.test');
select pg_temp.add_user('20000000-0000-0000-0000-000000000002', 'other-care-2@example.test');
select pg_temp.add_user('20000000-0000-0000-0000-000000000003', 'deleting-2@example.test');
select pg_temp.add_user('20000000-0000-0000-0000-000000000004', 'own-heir-2@example.test');

select pg_temp.create_owned_baby('20000000-0000-0000-0000-000000000003', 'OwnFirst');
select pg_temp.add_caregiver(id, '20000000-0000-0000-0000-000000000004') from public.babies where name = 'OwnFirst';
select pg_temp.create_owned_baby('20000000-0000-0000-0000-000000000001', 'OtherLater');
select pg_temp.add_caregiver(id, '20000000-0000-0000-0000-000000000002') from public.babies where name = 'OtherLater';
select pg_temp.add_caregiver(id, '20000000-0000-0000-0000-000000000003') from public.babies where name = 'OtherLater';

update public.profiles set trial_started_at = now() - interval '20 days'
 where id in ('20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003');
select pg_temp.grant_unlock('20000000-0000-0000-0000-000000000003', 'unlock-case-2');

select pg_temp.delete_as('20000000-0000-0000-0000-000000000003');

select pg_temp.expect(
  (select created_by from public.babies where name = 'OtherLater') = '20000000-0000-0000-0000-000000000001',
  'case 2: other family created_by changed'
);
select pg_temp.expect(
  (select a.can_log from private.access_state('20000000-0000-0000-0000-000000000001') a) is not true,
  'case 2: other family gained logging access'
);
select pg_temp.expect(
  exists (select 1 from private.purchases
           where original_transaction_id = 'unlock-case-2'
             and owner_id = '20000000-0000-0000-0000-000000000004'),
  'case 2: own family lost the unlock'
);
select pg_temp.expect(
  (select a.can_log from private.access_state('20000000-0000-0000-0000-000000000004') a),
  'case 2: own heir cannot log after inheriting the unlock'
);
rollback;

-- ---------------------------------------------------------------------------
-- 3. Normal owner deletion transfers Family Unlock and beta_comp to the heir.
-- ---------------------------------------------------------------------------
begin;
select pg_temp.add_user('30000000-0000-0000-0000-000000000001', 'owner-3@example.test');
select pg_temp.add_user('30000000-0000-0000-0000-000000000002', 'heir-3@example.test');
select pg_temp.create_owned_baby('30000000-0000-0000-0000-000000000001', 'OwnerBaby');
select pg_temp.add_caregiver(id, '30000000-0000-0000-0000-000000000002') from public.babies where name = 'OwnerBaby';

insert into private.purchases(original_transaction_id, product_id, user_id, owner_id, environment, source)
values
  ('unlock-case-3', 'com.jamiejmann.littledays.family_unlock',
   '30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Sandbox', 'apple'),
  ('beta_comp:30000000-0000-0000-0000-000000000001', 'beta_comp',
   '30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'beta', 'beta_comp');
update public.profiles
   set trial_started_at = now() - interval '20 days', force_unlock = true
 where id = '30000000-0000-0000-0000-000000000001';

select pg_temp.delete_as('30000000-0000-0000-0000-000000000001');

select pg_temp.expect(
  (select created_by from public.babies where name = 'OwnerBaby') = '30000000-0000-0000-0000-000000000002',
  'case 3: created_by did not move to the heir'
);
select pg_temp.expect(
  (select role from public.baby_members m join public.babies b on b.id = m.baby_id
    where b.name = 'OwnerBaby' and m.user_id = '30000000-0000-0000-0000-000000000002') = 'owner',
  'case 3: heir was not promoted to owner'
);
select pg_temp.expect(
  (select count(*) from private.purchases
    where owner_id = '30000000-0000-0000-0000-000000000002'
      and product_id in ('com.jamiejmann.littledays.family_unlock', 'beta_comp')
      and revoked_at is null) = 2,
  'case 3: unlock and beta_comp did not both move to the heir'
);
select pg_temp.expect(
  (select force_unlock from public.profiles where id = '30000000-0000-0000-0000-000000000002'),
  'case 3: force_unlock did not move to the heir'
);
select pg_temp.expect(
  (select trial_started_at is not null from public.profiles where id = '30000000-0000-0000-0000-000000000002'),
  'case 3: trial_started_at did not move to the heir'
);
select pg_temp.expect(
  (select a.can_log from private.access_state('30000000-0000-0000-0000-000000000002') a),
  'case 3: heir household cannot log'
);
rollback;

-- ---------------------------------------------------------------------------
-- 4. A caregiver-purchased unlock stays with the household it was bought for.
-- ---------------------------------------------------------------------------
begin;
select pg_temp.add_user('40000000-0000-0000-0000-000000000001', 'owner-4@example.test');
select pg_temp.add_user('40000000-0000-0000-0000-000000000002', 'buyer-4@example.test');
select pg_temp.create_owned_baby('40000000-0000-0000-0000-000000000001', 'BoughtFor');
select pg_temp.add_caregiver(id, '40000000-0000-0000-0000-000000000002') from public.babies where name = 'BoughtFor';
update public.profiles set trial_started_at = now() - interval '20 days'
 where id = '40000000-0000-0000-0000-000000000001';

select public.record_iap_purchase(
  'unlock-case-4',
  'com.jamiejmann.littledays.family_unlock',
  '40000000-0000-0000-0000-000000000002',
  '40000000-0000-0000-0000-000000000001',
  'Sandbox',
  now()
);

select pg_temp.expect(
  (select a.can_log from private.access_state('40000000-0000-0000-0000-000000000001') a),
  'case 4 setup: caregiver purchase did not unlock the household'
);

select pg_temp.delete_as('40000000-0000-0000-0000-000000000002');

select pg_temp.expect(
  exists (select 1 from public.babies where name = 'BoughtFor'
           and created_by = '40000000-0000-0000-0000-000000000001'),
  'case 4: household baby changed owner'
);
select pg_temp.expect(
  exists (select 1 from private.purchases
           where original_transaction_id = 'unlock-case-4'
             and owner_id = '40000000-0000-0000-0000-000000000001'
             and user_id is null
             and revoked_at is null),
  'case 4: caregiver-purchased unlock did not stay with the household'
);
select pg_temp.expect(
  (select a.can_log from private.access_state('40000000-0000-0000-0000-000000000001') a),
  'case 4: household lost logging after the buyer deleted their account'
);
rollback;

-- ---------------------------------------------------------------------------
-- 5. Deleting the last user still removes the household data.
-- ---------------------------------------------------------------------------
begin;
select pg_temp.add_user('50000000-0000-0000-0000-000000000001', 'solo-5@example.test');
select pg_temp.create_owned_baby('50000000-0000-0000-0000-000000000001', 'SoloBaby');
select pg_temp.as_user('50000000-0000-0000-0000-000000000001');
set role authenticated;
insert into public.entries(baby_id, type, subtype, logged_by)
select id, 'feed', 'bottle', '50000000-0000-0000-0000-000000000001' from public.babies where name = 'SoloBaby';
insert into public.growth(baby_id, weight_g, logged_by)
select id, 3500, '50000000-0000-0000-0000-000000000001' from public.babies where name = 'SoloBaby';
reset role;
select pg_temp.grant_unlock('50000000-0000-0000-0000-000000000001', 'unlock-case-5');

select pg_temp.delete_as('50000000-0000-0000-0000-000000000001');

select pg_temp.expect(not exists (select 1 from public.babies where name = 'SoloBaby'), 'case 5: baby remained');
select pg_temp.expect(not exists (select 1 from public.entries), 'case 5: entries remained');
select pg_temp.expect(not exists (select 1 from public.growth), 'case 5: growth remained');
select pg_temp.expect(
  not exists (select 1 from private.purchases where original_transaction_id = 'unlock-case-5'),
  'case 5: purchase remained'
);
select pg_temp.expect(
  not exists (select 1 from auth.users where id = '50000000-0000-0000-0000-000000000001'),
  'case 5: auth user remained'
);
rollback;

-- ---------------------------------------------------------------------------
-- Extra: an owner who inherited a baby still carries the household unlock.
-- Access follows created_by, which moved to the inheritor on the first deletion.
-- ---------------------------------------------------------------------------
begin;
select pg_temp.add_user('60000000-0000-0000-0000-000000000001', 'owner-6@example.test');
select pg_temp.add_user('60000000-0000-0000-0000-000000000002', 'inheritor-6@example.test');
select pg_temp.add_user('60000000-0000-0000-0000-000000000003', 'later-heir-6@example.test');
select pg_temp.create_owned_baby('60000000-0000-0000-0000-000000000001', 'InheritedBaby');
select pg_temp.add_caregiver(id, '60000000-0000-0000-0000-000000000002') from public.babies where name = 'InheritedBaby';
update public.profiles set trial_started_at = now() - interval '20 days'
 where id = '60000000-0000-0000-0000-000000000001';
select pg_temp.grant_unlock('60000000-0000-0000-0000-000000000001', 'unlock-case-6');

select pg_temp.delete_as('60000000-0000-0000-0000-000000000001');
select pg_temp.expect(
  (select created_by from public.babies where name = 'InheritedBaby') = '60000000-0000-0000-0000-000000000002',
  'inherited setup: first deletion did not move created_by'
);

select pg_temp.add_caregiver(id, '60000000-0000-0000-0000-000000000003') from public.babies where name = 'InheritedBaby';
select pg_temp.delete_as('60000000-0000-0000-0000-000000000002');

select pg_temp.expect(
  (select created_by from public.babies where name = 'InheritedBaby') = '60000000-0000-0000-0000-000000000003',
  'inherited owner deletion did not move created_by'
);
select pg_temp.expect(
  exists (select 1 from private.purchases
           where original_transaction_id = 'unlock-case-6'
             and owner_id = '60000000-0000-0000-0000-000000000003'),
  'inherited owner deletion lost the household unlock'
);
select pg_temp.expect(
  (select a.can_log from private.access_state('60000000-0000-0000-0000-000000000003') a),
  'inherited owner deletion left the household read-only'
);
rollback;

-- ---------------------------------------------------------------------------
-- Extra: last remaining member can still remove a baby they do not own.
-- This matches main: heir is null only when nobody else is left on the baby.
-- ---------------------------------------------------------------------------
begin;
select pg_temp.add_user('70000000-0000-0000-0000-000000000001', 'owner-7@example.test');
select pg_temp.add_user('70000000-0000-0000-0000-000000000002', 'last-care-7@example.test');
select pg_temp.create_owned_baby('70000000-0000-0000-0000-000000000001', 'LeftBehind');
select pg_temp.add_caregiver(id, '70000000-0000-0000-0000-000000000002') from public.babies where name = 'LeftBehind';
delete from public.baby_members
 where user_id = '70000000-0000-0000-0000-000000000001'
   and baby_id = (select id from public.babies where name = 'LeftBehind');

select pg_temp.expect(
  (select created_by from public.babies where name = 'LeftBehind') = '70000000-0000-0000-0000-000000000001',
  'last-member setup: created_by changed too early'
);

select pg_temp.delete_as('70000000-0000-0000-0000-000000000002');

select pg_temp.expect(
  not exists (select 1 from public.babies where name = 'LeftBehind'),
  'last remaining caregiver did not remove the unowned baby, unlike main'
);
select pg_temp.expect(
  exists (select 1 from auth.users where id = '70000000-0000-0000-0000-000000000001'),
  'last remaining caregiver deletion removed the original owner account'
);
rollback;

-- ---------------------------------------------------------------------------
-- Extra: second loop. Owner already left the baby, then deletes the account.
-- created_by, purchases, trial_started_at and force_unlock move to the heir.
-- ---------------------------------------------------------------------------
begin;
select pg_temp.add_user('80000000-0000-0000-0000-000000000001', 'owner-8@example.test');
select pg_temp.add_user('80000000-0000-0000-0000-000000000002', 'heir-8@example.test');
select pg_temp.create_owned_baby('80000000-0000-0000-0000-000000000001', 'AlreadyLeft');
select pg_temp.add_caregiver(id, '80000000-0000-0000-0000-000000000002') from public.babies where name = 'AlreadyLeft';
delete from public.baby_members
 where user_id = '80000000-0000-0000-0000-000000000001'
   and baby_id = (select id from public.babies where name = 'AlreadyLeft');
update public.baby_members set role = 'owner'
 where user_id = '80000000-0000-0000-0000-000000000002'
   and baby_id = (select id from public.babies where name = 'AlreadyLeft');
update public.profiles
   set trial_started_at = '2026-12-01', force_unlock = true
 where id = '80000000-0000-0000-0000-000000000001';
select pg_temp.grant_unlock('80000000-0000-0000-0000-000000000001', 'unlock-case-8');

select pg_temp.delete_as('80000000-0000-0000-0000-000000000001');

select pg_temp.expect(
  (select created_by from public.babies where name = 'AlreadyLeft') = '80000000-0000-0000-0000-000000000002',
  'second loop: created_by did not move'
);
select pg_temp.expect(
  exists (select 1 from private.purchases
           where original_transaction_id = 'unlock-case-8'
             and owner_id = '80000000-0000-0000-0000-000000000002'),
  'second loop: purchase did not move'
);
select pg_temp.expect(
  (select force_unlock from public.profiles where id = '80000000-0000-0000-0000-000000000002'),
  'second loop: force_unlock did not move'
);
select pg_temp.expect(
  (select trial_started_at = '2026-12-01' from public.profiles where id = '80000000-0000-0000-0000-000000000002'),
  'second loop: trial_started_at did not move'
);
rollback;

select 'deletion-regressions ok' as result;
