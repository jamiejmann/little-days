-- Little Days migration 014: channel src and beta opt-in on launch_signups
-- (additive, non-destructive, backward compatible)
--
-- src: optional marketing-channel tag from ?src= on the marketing site
--      (for example friend, pinterest, meta). Max 40 characters.
-- beta_optin: true if the visitor also asked for the TestFlight beta from
--      the printable form. null = not asked or not set.
--
-- Existing rows are left unchanged (both columns nullable, no backfill).
-- The live homepage form can keep posting only email + source.

alter table public.launch_signups
  add column if not exists src text,
  add column if not exists beta_optin boolean;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'launch_signups_src_len') then
    alter table public.launch_signups
      add constraint launch_signups_src_len
      check (src is null or char_length(src) <= 40) not valid;
  end if;
end $$;

comment on column public.launch_signups.src is
  'Optional marketing-channel tag from ?src= on getbabyway.com, max 40 characters.';
comment on column public.launch_signups.beta_optin is
  'True if the visitor opted in to the TestFlight beta from the printable form. null = not asked or not set.';

-- Anon already has column-level INSERT on email and source only. New columns
-- need the same grant, or the public form cannot send them (table-level INSERT
-- is not granted to anon).
grant insert (src, beta_optin) on public.launch_signups to anon;

-- Keep the existing insert policy's email and source checks; add a matching
-- src length check. beta_optin is an unconstrained nullable boolean.
drop policy if exists anon_insert_launch_signups on public.launch_signups;
create policy anon_insert_launch_signups on public.launch_signups
  for insert
  to anon
  with check (
    (email is not null)
    and ((char_length(btrim(email)) >= 3) and (char_length(btrim(email)) <= 254))
    and (position(('@'::text) in (email)) > 1)
    and ((source is null) or (char_length(source) <= 64))
    and ((src is null) or (char_length(src) <= 40))
  );
