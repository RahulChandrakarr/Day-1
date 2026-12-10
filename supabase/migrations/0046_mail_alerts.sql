-- What the linked mailbox is read for, beyond a list of suggestions.
--
-- Payments: a bank alert email is now recorded as an entry the moment it is
-- read, described by who was paid and when ("Prakhar Chandrakar · 2:08 pm").
-- For a day afterwards the home page asks what it was for; an answer replaces
-- the description, and no answer leaves it as it is. Forwarded SMS keep the
-- older accept-or-ignore flow.
--
-- Job mail: the same mailbox is where job applications are answered. Receipts
-- ("Application to Taskade successfully submitted") build the list of
-- companies applied to; anything a company sends back is a reply, shown on
-- the home page until it is dismissed.

alter table public.finance_inbox
  -- The email's Message-ID, so the same email is never read into two rows
  -- even if the way it is parsed changes
  add column if not exists source_id text check (length(source_id) <= 300),
  add column if not exists auto_entered boolean not null default false,
  -- Until when the home page asks what the payment was for; null once
  -- answered, dismissed or never asked
  add column if not exists ask_until timestamptz;

create unique index if not exists finance_inbox_source_id
  on public.finance_inbox (user_id, source_id) where source_id is not null;
create index if not exists finance_inbox_asking
  on public.finance_inbox (user_id, ask_until) where ask_until is not null;

comment on column public.finance_inbox.auto_entered is
  'True when the entry in transaction_id was created automatically from this message, described by payee and time';
comment on column public.finance_inbox.ask_until is
  'While in the future, the home page asks what this payment was for';
comment on table public.finance_inbox is
  'Bank alerts read from forwarded SMS or the linked mailbox. An email alert is recorded as a finance_transactions row at once (auto_entered, transaction_id); a forwarded SMS waits as status new until accepted. ignored means dismissed as not a payment.';

create table if not exists public.job_mail (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  message_id text not null check (length(message_id) <= 300),
  -- applied = a receipt for an application the person sent; reply = something
  -- the company sent back
  kind text not null check (kind in ('applied', 'reply')),
  stage text not null default 'reply'
    check (stage in ('applied', 'reply', 'task', 'interview', 'offer', 'rejected')),
  company text check (length(company) <= 120),
  role text check (length(role) <= 160),
  from_name text check (length(from_name) <= 120),
  from_email text check (length(from_email) <= 200),
  subject text not null check (length(subject) <= 300),
  snippet text check (length(snippet) <= 400),
  -- Opens the message in the mailbox, when the provider has such an address
  link text check (length(link) <= 600),
  received_at timestamptz not null,
  status text not null default 'new' check (status in ('new', 'seen')),
  created_at timestamptz not null default now(),
  unique (user_id, message_id)
);

create index if not exists job_mail_user_recent
  on public.job_mail (user_id, kind, received_at desc);

alter table public.job_mail enable row level security;

drop policy if exists "Own job mail" on public.job_mail;
create policy "Own job mail"
  on public.job_mail for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

comment on table public.job_mail is
  'Job application emails found in the linked mailbox. kind applied = a receipt for an application sent (company is where they applied); kind reply = the company wrote back, stage says what about (task = a test or form to complete). status new = not yet dismissed on the home page.';

-- Job mail is read on its own track: it looks back two months the first time,
-- while payments only ever start from the moment the mailbox is linked.
alter table private.email_sync
  add column if not exists job_uid bigint,
  add column if not exists sent_uid bigint,
  add column if not exists sent_validity text;
