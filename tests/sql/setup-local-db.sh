#!/bin/bash
# Build a local Postgres database with the Little Days schema through migration 019.
# Never point this at the live Supabase project.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DB="${1:-babyway_deletion_test}"

dropdb --if-exists "$DB"
createdb "$DB"

psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/tests/sql/setup-auth.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -c "
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text, decrypted_secret text);
create table if not exists public.launch_signups (
  id uuid primary key default gen_random_uuid(),
  email text,
  source text,
  created_at timestamptz not null default now()
);
" >/dev/null

psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/schema.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/002_birth_time_day_start.sql" >/dev/null
# Local Postgres has no Vault/pg_net/pg_cron. Keep the tables delete_my_account needs.
awk 'BEGIN{skip=0} /^-- push keys/{skip=1} skip==0{print}' "$ROOT/supabase/003_feeding_alarm.sql" > /tmp/little-days-003-local.sql
psql -d "$DB" -v ON_ERROR_STOP=1 -f /tmp/little-days-003-local.sql >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/005_growth_summary.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/006_native_push.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/007_delete_account.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/008_pump_medicine.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/010_security_hardening.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/011_apple_sign_in.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/013_track_side.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/018_invite_code_hardening.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/019_trial_family_unlock.sql" >/dev/null
psql -d "$DB" -v ON_ERROR_STOP=1 -c "
grant usage on schema public, private to authenticated, anon, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
grant execute on all functions in schema private to authenticated;
" >/dev/null

echo "setup-local-db $DB ok"
