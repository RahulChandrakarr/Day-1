-- Learn: subjects (English, Maths…), a course for each uploaded book or file,
-- and the day-by-day lessons the assistant builds from it. Each scheduled
-- lesson is also a Plan task for its day, so it shows in today's to-dos.

-- ---------------------------------------------------------------------------
-- Documents can now be Word, Excel, PowerPoint and plain text too, up to 25 MB
-- ---------------------------------------------------------------------------
update storage.buckets
   set file_size_limit = 26214400,
       allowed_mime_types = array[
         'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'application/vnd.openxmlformats-officedocument.presentationml.presentation',
         'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
         'text/plain', 'text/csv', 'text/markdown'
       ]
 where id = 'documents';

-- ---------------------------------------------------------------------------
-- Subjects
-- ---------------------------------------------------------------------------
create table if not exists public.learn_subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  emoji text not null default '📘' check (length(emoji) <= 8),
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists learn_subjects_user_name on public.learn_subjects (user_id, lower(name));

alter table public.learn_subjects enable row level security;

drop policy if exists "Own learn subjects" on public.learn_subjects;
create policy "Own learn subjects"
  on public.learn_subjects for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Courses: one per uploaded file
-- ---------------------------------------------------------------------------
create table if not exists public.learn_courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  subject_id uuid not null references public.learn_subjects (id) on delete cascade,
  document_id uuid references public.documents (id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 80),
  -- What they want out of it, in their words
  goal text not null default '' check (length(goal) <= 500),
  -- How the tutor should teach: language, pace, style
  instructions text not null default '' check (length(instructions) <= 1000),
  minutes_per_day smallint not null default 20 check (minutes_per_day between 5 and 120),
  -- Days of the week to study, 0 = Sunday … 6 = Saturday
  weekdays smallint[] not null default '{0,1,2,3,4,5,6}'
    check (cardinality(weekdays) between 1 and 7 and weekdays <@ '{0,1,2,3,4,5,6}'::smallint[]),
  start_on date not null default current_date,
  status text not null default 'new' check (status in ('new', 'building', 'ready', 'failed')),
  error text not null default '' check (length(error) <= 500),
  summary text not null default '' check (length(summary) <= 2000),
  -- The file's text, one entry per page (or per ~3000 characters for files without pages).
  -- Empty when the file has no text layer (a photo or a scan): the file itself is read instead.
  source jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists learn_courses_user on public.learn_courses (user_id, created_at);
create index if not exists learn_courses_subject on public.learn_courses (subject_id);

alter table public.learn_courses enable row level security;

drop policy if exists "Own learn courses" on public.learn_courses;
create policy "Own learn courses"
  on public.learn_courses for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.learn_subjects s
      where s.id = subject_id and s.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- Plan tasks can point at a page in the app (a lesson), and goals can belong
-- to a course: one goal per course and year holds that year's lesson tasks.
-- ---------------------------------------------------------------------------
alter table public.plan_items
  add column if not exists link text check (link is null or (length(link) <= 200 and link like '/%'));

alter table public.plan_goals
  add column if not exists learn_course_id uuid references public.learn_courses (id) on delete cascade;

create unique index if not exists plan_goals_learn_course_year
  on public.plan_goals (learn_course_id, year) where learn_course_id is not null;

-- ---------------------------------------------------------------------------
-- Lessons
-- ---------------------------------------------------------------------------
create table if not exists public.learn_lessons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  course_id uuid not null references public.learn_courses (id) on delete cascade,
  -- lesson: new material; review: goes back over earlier lessons;
  -- practice: an extra session started on demand, never scheduled
  kind text not null default 'lesson' check (kind in ('lesson', 'review', 'practice')),
  position integer not null default 0,
  title text not null check (length(trim(title)) between 1 and 120),
  focus text not null default '' check (length(focus) <= 1500),
  -- Pages of the source this lesson teaches from (1-based, inclusive)
  page_from integer check (page_from >= 1),
  page_to integer check (page_to >= page_from),
  scheduled_on date,
  plan_item_id uuid references public.plan_items (id) on delete set null,
  -- Written by the tutor the first time the lesson is opened
  content jsonb,
  -- What they answered, and how it was marked
  answers jsonb,
  results jsonb,
  score smallint check (score between 0 and 100),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists learn_lessons_course on public.learn_lessons (course_id, position);
create index if not exists learn_lessons_user_day on public.learn_lessons (user_id, scheduled_on);

alter table public.learn_lessons enable row level security;

drop policy if exists "Own learn lessons" on public.learn_lessons;
create policy "Own learn lessons"
  on public.learn_lessons for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.learn_courses c
      where c.id = course_id and c.user_id = (select auth.uid())
    )
  );

-- The assistant may now be given Learn
alter table public.assistant_personas
  drop constraint if exists assistant_personas_sections_check;
alter table public.assistant_personas
  add constraint assistant_personas_sections_check check (
    sections <@ array[
      'daily', 'plan', 'health', 'finance', 'documents', 'reports',
      'settings', 'world', 'jobs', 'watch', 'learn'
    ]::text[]
  );

comment on table public.learn_subjects is 'Things the user is learning (English, Maths…). Each holds courses; uploads for it go to the Documents folder of the same name.';
comment on table public.learn_courses is 'A course built from one uploaded file: goal, minutes a day, study weekdays (0=Sun), start date, status (new/building/ready/failed). source holds the file text per page.';
comment on table public.learn_lessons is 'Lessons of a course in order (kind lesson/review/practice), with scheduled_on day, the Plan task for that day, generated content, answers, results and score (0-100). completed_at marks it done.';
comment on column public.plan_items.link is 'Optional page in the app this task opens, e.g. /learn/lesson/<id>';
comment on column public.plan_goals.learn_course_id is 'Set when the goal holds a Learn course''s lesson tasks for its year';
