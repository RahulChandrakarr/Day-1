-- Bank alert emails, read from the person's own mailbox.
--
-- Banks email the same debit and credit alerts they text. Settings ->
-- Integrations links a mailbox over IMAP with an app password (Gmail, Outlook,
-- Yahoo and the rest all offer one), and new alert emails are parsed into
-- finance_inbox exactly like forwarded SMS: suggestions that become money only
-- when accepted.
--
-- The app password sits in private.integration_keys like every other secret,
-- with the address as account_name and the IMAP server as account_id. App
-- passwords are short (Gmail's is 16 letters), so the lower length bound drops.

alter table private.integration_keys
  drop constraint if exists integration_keys_provider_check,
  drop constraint if exists integration_keys_secret_check;

alter table private.integration_keys
  add constraint integration_keys_provider_check
    check (provider in ('splitwise', 'freelancer', 'upwork', 'youtube', 'instagram', 'email')),
  add constraint integration_keys_secret_check
    check (length(secret) between 8 and 2000);

-- Where reading the mailbox left off, so each check only looks at new mail.
-- A message's UID is only meaningful while the mailbox's UIDVALIDITY stays the
-- same; when it changes, the next check starts again from recent days.
create table if not exists private.email_sync (
  user_id uuid primary key references auth.users (id) on delete cascade,
  uid_validity text,
  last_uid bigint,
  last_synced_at timestamptz,
  -- How the last check went, shown on the integration card
  last_added integer,
  last_error text check (length(last_error) <= 300)
);

revoke all on private.email_sync from public, anon, authenticated;

comment on table private.email_sync is
  'How far the linked mailbox has been read for bank alert emails. Server-only.';
