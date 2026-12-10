-- A third kind of job mail: a lead. Someone writing to the person about an
-- opening they could apply to — a recruiter's own email, an employer's "you
-- look like a match", a freelance invitation. Bulk job alerts are not leads
-- and are never stored.

alter table public.job_mail
  drop constraint if exists job_mail_kind_check,
  drop constraint if exists job_mail_stage_check;

alter table public.job_mail
  add constraint job_mail_kind_check check (kind in ('applied', 'reply', 'lead')),
  add constraint job_mail_stage_check
    check (stage in ('applied', 'reply', 'task', 'interview', 'offer', 'rejected', 'lead'));

comment on table public.job_mail is
  'Job email found in the linked mailbox. kind applied = a receipt for an application sent (company is where they applied); kind reply = the company wrote back, stage says what about (task = a test or form to complete); kind lead = an opening someone wrote to them about, worth applying to. status new = not yet dismissed on the home page.';
