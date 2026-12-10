-- The year's plan map: a mind map of every area of life for one year, plus
-- whatever the user typed into it (book names, trips, routine, money plan).
-- The map's shape comes from a template in the app (src/lib/plan-map-2027.ts);
-- this row keeps the user's own values and any branches they edited.

create table if not exists public.plan_maps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  year smallint not null check (year between 2000 and 2200),
  -- Template the map was started from, e.g. 'life-2027'
  template text not null default '' check (length(template) <= 40),
  -- Values typed into the map, keyed like 'slot:life.book1', 'list:web',
  -- 'routine:weekday', 'budget'. Capped so one row stays small.
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 200000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists plan_maps_user_year on public.plan_maps (user_id, year);

alter table public.plan_maps enable row level security;

drop policy if exists "Own plan maps" on public.plan_maps;
create policy "Own plan maps"
  on public.plan_maps for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

comment on table public.plan_maps is
  'One mind map per user per year (Plan → Map). data holds typed values: slot:<key> text, list:<key> string[], routine:<weekday|saturday|sunday> [time, activity][], budget {startDebt, startSave, rows[12]}.';
