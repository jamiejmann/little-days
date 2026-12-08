-- Little Days migration 013: nursing-side setting shared for each baby (additive, non-destructive, backward compatible)
-- track_side: null = not set (the app treats it as ON, option C), true = on, false = off ("Hide sides").
-- Older app versions never read or write this column, so they keep working unchanged.
alter table public.babies add column if not exists track_side boolean;
comment on column public.babies.track_side is 'Show the optional Left / Right / Both side row for nursing and pumping. null = not set (treated as on), true = on, false = off.';
-- Access: no new policies. Existing row policies on public.babies already let every caregiver of that baby
-- ("members read baby" / "members edit baby": private.is_member(id)) read and update its columns, and
-- authenticated has table-level SELECT/UPDATE on public.babies, which covers new columns.
