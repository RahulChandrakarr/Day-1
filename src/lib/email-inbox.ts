import "server-only";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import type { Client } from "pg";
import { defaultDescription, mailLines, parseBankEmail, type ParsedEmail } from "@/lib/email-parse";
import { guessCategory } from "@/lib/payment-category";
import { addDays, APP_TIMEZONE, formatMoney, todayISO } from "@/lib/finance";
import { getIntegrationKey, withDatabase } from "@/lib/integrations/keys";
import {
  classifyJobMail,
  companyKey,
  receiptDetails,
  sentApplication,
  stageOf,
  STAGE_LABEL,
  type JobMail,
} from "@/lib/job-mail";
import { sendPush, type PushPayload } from "@/lib/push/server";
import { smsFingerprint } from "@/lib/sms-parse";

// The person's own mailbox, read over IMAP for two things.
//
// Payments: banks email the same debit and credit alerts they text. Each new
// alert is recorded as an entry at once, described by who was paid and when,
// and for a day the home page asks what it was for. Only alerts that arrive
// after the mailbox is linked are read; what was spent before is left alone.
//
// Job mail: receipts for applications build the list of companies applied to,
// and anything a company sends back is flagged as a reply. This looks back two
// months the first time, because applications from then may still be answered.
//
// Nothing in the mailbox is changed — not even the "seen" flag, because
// messages are fetched without marking them read.

// How many alert emails one check reads
const MAX_PER_CHECK = 150;
// Alert emails are small; a big one is a statement or a newsletter
const MAX_MESSAGE_BYTES = 400_000;
// How long a page open waits before checking the mailbox again. Two minutes,
// so a payment just made shows up the next time Home or Money is opened
export const RECHECK_AFTER_MS = 2 * 60 * 1000;
// How long the home page asks what an automatic entry was for
export const ASK_FOR_HOURS = 24;
// How far back job mail is read the first time, and how much of it
const JOB_LOOK_BACK_DAYS = 62;
const MAX_JOB_MESSAGES = 4000;
// A notification is for something that just happened, not for history
const NOTIFY_WITHIN_MS = 36 * 60 * 60 * 1000;

// The IMAP server for the common providers. Anything else can be typed in.
const KNOWN_HOSTS: [RegExp, string][] = [
  [/^(gmail|googlemail)\.com$/, "imap.gmail.com"],
  [/^(outlook|hotmail|live|msn)\.[a-z.]+$/, "outlook.office365.com"],
  [/^(yahoo|ymail|rocketmail)\.[a-z.]+$/, "imap.mail.yahoo.com"],
  [/^(icloud|me|mac)\.com$/, "imap.mail.me.com"],
  [/^zoho(mail)?\.[a-z.]+$/, "imap.zoho.in"],
  [/^rediffmail\.com$/, "imap.rediffmail.com"],
];

export function imapHostFor(email: string): string | null {
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain) return null;
  return KNOWN_HOSTS.find(([pattern]) => pattern.test(domain))?.[1] ?? null;
}

export function isGmail(host: string | null) {
  return host === "imap.gmail.com";
}

function mailClient(email: string, password: string, host: string) {
  return new ImapFlow({
    host,
    port: 993,
    secure: true,
    auth: { user: email, pass: password },
    logger: false,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 45_000,
  });
}

// A failed login, said in words that say what to do about it
function explain(error: unknown, host: string): string {
  const e = error as {
    authenticationFailed?: boolean;
    responseText?: string;
    code?: string;
    message?: string;
  };
  const said = `${e.responseText ?? ""} ${e.message ?? ""}`.toLowerCase();
  if (e.authenticationFailed || /auth|credential|password|login/.test(said)) {
    if (isGmail(host))
      return "Gmail didn't accept that. Use a 16-letter app password, not your normal Gmail password.";
    return "The mailbox didn't accept that address and password. Check both, and use an app password if your provider offers one.";
  }
  if (/imap.*(disabled|not enabled)|web login required/.test(said))
    return "IMAP access is turned off for this mailbox. Turn it on in your email settings and try again.";
  if (e.code === "ENOTFOUND" || e.code === "ECONNREFUSED")
    return `Couldn't find a mail server at ${host}. Check the IMAP server name.`;
  if (e.code === "ETIMEDOUT" || /timeout/.test(said))
    return `${host} didn't answer in time. Try again in a minute.`;
  return "Couldn't read the mailbox just now. Try again in a minute.";
}

// Signs in and out again, so a wrong password is caught before it's saved
export async function checkMailboxLogin(
  email: string,
  password: string,
  host: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = mailClient(email, password, host);
  try {
    await client.connect();
    await client.logout();
    return { ok: true };
  } catch (error) {
    client.close();
    return { ok: false, error: explain(error, host) };
  }
}

type SyncState = {
  uid_validity: string | null;
  last_uid: string | null;
  job_uid: string | null;
  sent_uid: string | null;
  sent_validity: string | null;
  last_synced_at: Date | null;
  last_added: number | null;
  last_error: string | null;
};

export type EmailSyncStatus = {
  lastSyncedAt: string | null;
  lastAdded: number | null;
  lastError: string | null;
};

export async function getEmailSyncStatus(userId: string): Promise<EmailSyncStatus | null> {
  return withDatabase(async (db) => {
    const { rows } = await db.query<SyncState>(
      "select * from private.email_sync where user_id = $1",
      [userId],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      lastSyncedAt: row.last_synced_at?.toISOString() ?? null,
      lastAdded: row.last_added,
      lastError: row.last_error,
    };
  });
}

export async function forgetEmailSync(userId: string) {
  await withDatabase((db) =>
    db.query("delete from private.email_sync where user_id = $1", [userId]),
  );
}

type Cursors = {
  uidValidity?: string;
  lastUid?: number;
  jobUid?: number;
  sentUid?: number;
  sentValidity?: string;
};

async function recordSync(
  db: Client,
  userId: string,
  values: Cursors & { added: number; error: string | null },
) {
  await db.query(
    `insert into private.email_sync
       (user_id, uid_validity, last_uid, job_uid, sent_uid, sent_validity,
        last_synced_at, last_added, last_error)
     values ($1, $2, $3, $4, $5, $6, now(), $7, $8)
     on conflict (user_id) do update
       set uid_validity = coalesce(excluded.uid_validity, email_sync.uid_validity),
           last_uid = coalesce(excluded.last_uid, email_sync.last_uid),
           job_uid = coalesce(excluded.job_uid, email_sync.job_uid),
           sent_uid = coalesce(excluded.sent_uid, email_sync.sent_uid),
           sent_validity = coalesce(excluded.sent_validity, email_sync.sent_validity),
           last_synced_at = now(),
           last_added = excluded.last_added,
           last_error = excluded.last_error`,
    [
      userId,
      values.uidValidity ?? null,
      values.lastUid ?? null,
      values.jobUid ?? null,
      values.sentUid ?? null,
      values.sentValidity ?? null,
      values.added,
      values.error?.slice(0, 300) ?? null,
    ],
  );
}

// Sends notifications to every phone and browser the person turned them on
// for. Best effort: a failure here never fails the check that found the news.
async function notify(db: Client, userId: string, payloads: PushPayload[]) {
  if (payloads.length === 0) return;
  try {
    const { rows: subs } = await db.query<{ endpoint: string; p256dh: string; auth: string }>(
      "select endpoint, p256dh, auth from public.push_subscriptions where user_id = $1",
      [userId],
    );
    for (const sub of subs)
      for (const payload of payloads) {
        const status = await sendPush(sub, payload);
        if (status === "gone") {
          await db.query("delete from public.push_subscriptions where endpoint = $1", [sub.endpoint]);
          break;
        }
      }
  } catch {
    // Notifications are a nicety
  }
}

type NewPayment = { direction: "debit" | "credit"; amount: number; merchant: string | null; at: Date };
type NewReply = { company: string | null; stage: JobMail["stage"]; subject: string; at: Date };

function paymentPushes(payments: NewPayment[]): PushPayload[] {
  const fresh = payments.filter((p) => Date.now() - p.at.getTime() < NOTIFY_WITHIN_MS);
  if (fresh.length === 0) return [];
  if (fresh.length > 3) {
    const out = fresh.filter((p) => p.direction === "debit").reduce((sum, p) => sum + p.amount, 0);
    const into = fresh.filter((p) => p.direction === "credit").reduce((sum, p) => sum + p.amount, 0);
    return [
      {
        title: `${fresh.length} new payments`,
        body: `${formatMoney(out)} went out, ${formatMoney(into)} came in. Tap to say what they were for.`,
        url: "/",
        tag: "payments",
      },
    ];
  }
  return fresh.map((p, index) => ({
    title:
      p.direction === "debit"
        ? `${formatMoney(p.amount)} paid${p.merchant ? ` to ${p.merchant}` : ""}`
        : `${formatMoney(p.amount)} received${p.merchant ? ` from ${p.merchant}` : ""}`,
    body: "Saved. Tap to say what it was for.",
    url: "/",
    tag: `payment-${p.at.getTime()}-${index}`,
  }));
}

function replyPushes(replies: NewReply[]): PushPayload[] {
  const fresh = replies.filter((r) => Date.now() - r.at.getTime() < NOTIFY_WITHIN_MS);
  if (fresh.length > 3)
    return [
      {
        title: `${fresh.length} job emails worth a look`,
        body: fresh.map((r) => r.company ?? "A company").slice(0, 4).join(", "),
        url: "/notifications",
        tag: "job-replies",
      },
    ];
  return fresh.map((r, index) => ({
    title: `${r.company ?? "A company"} replied${r.stage === "reply" ? "" : `: ${STAGE_LABEL[r.stage]}`}`,
    body: r.subject.slice(0, 160),
    url: "/notifications",
    tag: `job-reply-${r.at.getTime()}-${index}`,
  }));
}

const istDay = (at: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIMEZONE }).format(at);

// Gives a new entry its category: what this payee was last saved as, or else a
// guess from the name. A category that doesn't exist yet is made.
async function fileUnderCategory(
  db: Client,
  userId: string,
  transactionId: string,
  payment: ParsedEmail,
) {
  const type = payment.direction === "debit" ? "expense" : "income";

  // Only answers the person has saved are learned from, not earlier guesses
  const { rows: known } = await db.query<{ id: string }>(
    `select t.category_id as id
     from public.finance_inbox i
     join public.finance_transactions t on t.id = i.transaction_id
     where i.user_id = $1 and i.status = 'accepted' and i.ask_until is null
       and lower(i.merchant) = lower($2) and t.type = $3 and t.category_id is not null
     order by i.received_at desc
     limit 1`,
    [userId, payment.merchant, type],
  );

  let categoryId = known[0]?.id;
  if (!categoryId) {
    const guess = guessCategory(payment);
    const names = [guess.name, ...(guess.aliases ?? [])].map((n) => n.toLowerCase());
    const find = () =>
      db.query<{ id: string }>(
        `select id from public.finance_categories
         where user_id = $1 and type = $2 and lower(name) = any($3::text[])
         order by array_position($3::text[], lower(name))
         limit 1`,
        [userId, type, names],
      );
    categoryId = (await find()).rows[0]?.id;
    if (!categoryId) {
      // In whichever chart colour is used least so far
      await db.query(
        `insert into public.finance_categories (user_id, name, type, color)
         select $1, $2, $3, slot
         from generate_series(1, 8) as slot
         left join public.finance_categories c
           on c.user_id = $1 and c.type = $3 and c.color = slot
         group by slot
         order by count(c.id), slot
         limit 1
         on conflict do nothing`,
        [userId, guess.name, type],
      );
      categoryId = (await find()).rows[0]?.id;
    }
  }

  if (categoryId)
    await db.query(
      `update public.finance_transactions set category_id = $3 where id = $2 and user_id = $1`,
      [userId, transactionId, categoryId],
    );
}

// New bank alerts in the open inbox, each recorded as an entry
async function readPayments(
  client: ImapFlow,
  db: Client,
  userId: string,
  lastUid: number,
): Promise<NewPayment[]> {
  // Alerts say debited or credited; everything else in the inbox is skipped
  // by the server, so a busy mailbox costs no more than a quiet one
  const words = ["debited", "credited", "debit", "credit", "spent", "received"];
  const found = (
    (await client.search(
      {
        uid: `${lastUid + 1}:*`,
        smaller: MAX_MESSAGE_BYTES,
        or: words.flatMap((w) => [{ subject: w }, { body: w }]),
      },
      { uid: true },
    )) || []
  )
    .filter((uid) => uid > lastUid)
    .sort((a, b) => a - b)
    .slice(-MAX_PER_CHECK);
  if (found.length === 0) return [];

  const { rows: accounts } = await db.query<{ id: string; account_tail: string }>(
    `select id, account_tail from public.bank_accounts
     where user_id = $1 and account_tail is not null`,
    [userId],
  );

  const recorded: NewPayment[] = [];
  for await (const message of client.fetch(
    found,
    { uid: true, source: true, internalDate: true },
    { uid: true },
  )) {
    if (!message.source) continue;
    const mail = await simpleParser(message.source);
    const sentAt = mail.date ?? (message.internalDate ? new Date(message.internalDate) : new Date());
    const parsed = parseBankEmail(mail.subject ?? "", mailLines(mail.text, mail.html), istDay(sentAt));
    // An email that isn't clearly a payment is left alone: unlike a bank SMS,
    // most email that mentions money isn't one
    if (!parsed || parsed.amount >= 1e10) continue;

    const account = parsed.accountTail
      ? accounts.find((a) => parsed.accountTail!.endsWith(a.account_tail))
      : undefined;
    const sender = (mail.from?.value[0]?.address ?? mail.from?.text ?? "email").slice(0, 60);
    const sourceId = (mail.messageId ?? `uid:${message.uid}`).slice(0, 300);
    const fingerprint = smsFingerprint(parsed, parsed.body);

    // The entry and the message it came from are written together, and not at
    // all when this payment is already known (the same email read before, or
    // the same payment forwarded by SMS)
    const inserted = await db.query(
      `with entry as (
         insert into public.finance_transactions
           (user_id, type, amount, description, bank_account_id, occurred_on, period)
         select $1, $2, $3, $4, $5, $6, 'daily'
         where not exists (
           select 1 from public.finance_inbox
           where user_id = $1 and (fingerprint = $7 or source_id = $8)
         )
         returning id
       )
       insert into public.finance_inbox
         (user_id, source, source_id, sender, body, received_at, direction, amount,
          account_tail, merchant, reference, occurred_on, bank_account_id, fingerprint,
          status, transaction_id, auto_entered, ask_until)
       select $1, 'email', $8, $9, $10, $11, $12, $3, $13, $14, $15, $6, $5, $7,
              'accepted', entry.id, true, now() + make_interval(hours => $16)
       from entry
       returning transaction_id`,
      [
        userId,
        parsed.direction === "debit" ? "expense" : "income",
        parsed.amount,
        defaultDescription(parsed, sentAt, APP_TIMEZONE),
        account?.id ?? null,
        parsed.occurredOn ?? istDay(sentAt),
        fingerprint,
        sourceId,
        sender,
        parsed.body,
        sentAt,
        parsed.direction,
        parsed.accountTail,
        parsed.merchant,
        parsed.reference,
        ASK_FOR_HOURS,
      ],
    );
    if (inserted.rowCount) {
      await fileUnderCategory(db, userId, inserted.rows[0].transaction_id, parsed);
      recorded.push({
        direction: parsed.direction,
        amount: parsed.amount,
        merchant: parsed.merchant,
        at: sentAt,
      });
    }
  }
  return recorded;
}

type Head = { uid: number; messageId: string; fromName: string; fromEmail: string; subject: string; at: Date };

async function heads(client: ImapFlow, uids: number[], who: "from" | "to"): Promise<Head[]> {
  const list: Head[] = [];
  if (uids.length === 0) return list;
  for await (const message of client.fetch(uids, { uid: true, envelope: true }, { uid: true })) {
    const envelope = message.envelope;
    const person = envelope?.[who]?.[0];
    if (!envelope || !person?.address) continue;
    list.push({
      uid: message.uid,
      messageId: (envelope.messageId ?? `uid:${message.uid}`).slice(0, 280),
      fromName: (person.name ?? "").slice(0, 120),
      fromEmail: person.address.toLowerCase().slice(0, 200),
      subject: (envelope.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 300),
      at: envelope.date ? new Date(envelope.date) : new Date(),
    });
  }
  return list;
}

async function saveJobMail(
  db: Client,
  userId: string,
  head: Head,
  found: JobMail,
  extra: { snippet?: string | null; link?: string | null; messageId?: string } = {},
) {
  const { rowCount } = await db.query(
    `insert into public.job_mail
       (user_id, message_id, kind, stage, company, role, from_name, from_email, subject,
        snippet, link, received_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     on conflict (user_id, message_id) do nothing`,
    [
      userId,
      extra.messageId ?? head.messageId,
      found.kind,
      found.stage,
      found.company,
      found.role,
      head.fromName || null,
      head.fromEmail,
      head.subject || "(no subject)",
      extra.snippet?.slice(0, 400) ?? null,
      extra.link?.slice(0, 600) ?? null,
      head.at,
    ],
  );
  return Boolean(rowCount);
}

// Applications the person sent by email themselves, from the Sent folder
async function readSentApplications(
  client: ImapFlow,
  db: Client,
  userId: string,
  state: SyncState | undefined,
): Promise<Cursors> {
  const sent = (await client.list()).find((box) => box.specialUse === "\\Sent");
  if (!sent) return {};
  const lock = await client.getMailboxLock(sent.path, { readOnly: true });
  try {
    const box = client.mailbox;
    if (!box) return {};
    const validity = String(box.uidValidity);
    const lastUid =
      state?.sent_validity === validity && state.sent_uid ? Number(state.sent_uid) : null;
    const uids = (
      (await client.search(
        lastUid
          ? { uid: `${lastUid + 1}:*` }
          : { since: new Date(`${addDays(todayISO(), -JOB_LOOK_BACK_DAYS)}T00:00:00Z`) },
        { uid: true },
      )) || []
    )
      .filter((uid) => !lastUid || uid > lastUid)
      .slice(-MAX_JOB_MESSAGES);
    for (const head of await heads(client, uids, "to")) {
      const application = sentApplication(head.subject, head.fromEmail);
      if (!application) continue;
      await saveJobMail(
        db,
        userId,
        { ...head, fromName: "" },
        { kind: "applied", stage: "applied", ...application },
        { messageId: `sent:${head.messageId}` },
      );
    }
    return { sentValidity: validity, sentUid: Math.max(lastUid ?? 0, box.uidNext - 1) };
  } finally {
    lock.release();
  }
}

// Receipts and replies in the open inbox
async function readJobMail(
  client: ImapFlow,
  db: Client,
  userId: string,
  jobUid: number | null,
  mailboxLink: (messageId: string) => string | null,
): Promise<NewReply[]> {
  const uids = (
    (await client.search(
      jobUid
        ? { uid: `${jobUid + 1}:*` }
        : { since: new Date(`${addDays(todayISO(), -JOB_LOOK_BACK_DAYS)}T00:00:00Z`) },
      { uid: true },
    )) || []
  )
    .filter((uid) => !jobUid || uid > jobUid)
    .sort((a, b) => a - b)
    .slice(-MAX_JOB_MESSAGES);
  const inbox = await heads(client, uids, "from");
  if (inbox.length === 0) return [];

  const { rows: known } = await db.query<{ company: string | null; from_email: string | null; message_id: string }>(
    "select company, from_email, message_id from public.job_mail where user_id = $1 and kind = 'applied'",
    [userId],
  );
  const context = {
    knownCompanies: new Set(known.flatMap((k) => (k.company ? [companyKey(k.company)] : []))),
    writtenTo: new Set(
      known.flatMap((k) => (k.message_id.startsWith("sent:") && k.from_email ? [k.from_email] : [])),
    ),
  };

  // Receipts first, so a reply later in the same batch can be matched to a
  // company applied to earlier in it
  const replies: { head: Head; found: JobMail }[] = [];
  const undecided: Head[] = [];
  const unnamed: Head[] = [];
  for (const head of inbox) {
    const found = classifyJobMail(head, context);
    if (found?.kind === "applied") {
      if (!found.company) {
        unnamed.push(head);
        continue;
      }
      await saveJobMail(db, userId, head, found, { link: mailboxLink(head.messageId) });
      context.knownCompanies.add(companyKey(found.company));
    } else if (found) replies.push({ head, found });
    else undecided.push(head);
  }

  // Indeed and Naukri name the company only inside the receipt
  if (unnamed.length > 0) {
    const byUid = new Map(unnamed.map((head) => [head.uid, head]));
    for await (const message of client.fetch(
      unnamed.map((head) => head.uid),
      { uid: true, source: { start: 0, maxLength: 300_000 } },
      { uid: true },
    )) {
      const head = byUid.get(message.uid);
      if (!head || !message.source) continue;
      try {
        const mail = await simpleParser(message.source);
        const lines = mailLines(typeof mail.html === "string" ? undefined : mail.text, mail.html);
        const listed = receiptDetails(head.subject, lines);
        for (const [index, application] of listed.entries()) {
          await saveJobMail(
            db,
            userId,
            head,
            { kind: "applied", stage: "applied", ...application },
            {
              link: mailboxLink(head.messageId),
              messageId: index === 0 ? head.messageId : `${head.messageId}#${index}`,
            },
          );
          context.knownCompanies.add(companyKey(application.company));
        }
      } catch {
        // One unreadable receipt doesn't stop the rest
      }
    }
  }

  // What is left is a reply from a company, or of no use. Openings people mail
  // about ("Worth applying") are no longer kept: for this person they were
  // spam, so they are neither saved nor pushed.
  for (const head of undecided) {
    const found = classifyJobMail(head, context);
    if (found?.kind === "reply") replies.push({ head, found });
  }
  if (replies.length === 0) return [];

  // A reply is worth opening: its first lines say what it is about
  const openings = new Map<number, string>();
  for await (const message of client.fetch(
    replies.map((r) => r.head.uid),
    { uid: true, source: { start: 0, maxLength: 120_000 } },
    { uid: true },
  )) {
    if (!message.source) continue;
    try {
      const mail = await simpleParser(message.source);
      openings.set(
        message.uid,
        mailLines(mail.text, mail.html)
          .filter((line) => !/^https?:\/\/\S+$/.test(line))
          .join(" ")
          .slice(0, 400),
      );
    } catch {
      // The subject alone still says who replied
    }
  }

  const fresh: NewReply[] = [];
  for (const { head, found } of replies) {
    const snippet = openings.get(head.uid) ?? null;
    const stage = stageOf(`${head.subject} ${snippet ?? ""}`);
    const saved = await saveJobMail(db, userId, head, { ...found, stage }, {
      snippet,
      link: mailboxLink(head.messageId),
    });
    if (saved) fresh.push({ company: found.company, stage, subject: head.subject, at: head.at });
  }
  return fresh;
}

export type SyncResult =
  | { ok: true; added: number; replies: number }
  | { ok: false; error: string };

// Reads what is new in the mailbox. Only one check runs for a person at a
// time, so a page open and the scheduled check can't record a payment twice.
export async function syncEmailInbox(
  userId: string,
  options: { onlyIfStale?: boolean } = {},
): Promise<SyncResult> {
  const saved = await getIntegrationKey(userId, "email");
  if (!saved?.accountName || !saved.accountId)
    return { ok: false, error: "No mailbox is linked." };
  const email = saved.accountName;
  const host = saved.accountId;
  const mailboxLink = (messageId: string) =>
    isGmail(host) && messageId.startsWith("<")
      ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(email)}#search/rfc822msgid%3A${encodeURIComponent(messageId.slice(1, -1))}`
      : null;

  return withDatabase(async (db) => {
    const { rows } = await db.query<SyncState>(
      "select * from private.email_sync where user_id = $1",
      [userId],
    );
    const state = rows[0];
    if (
      options.onlyIfStale &&
      state?.last_synced_at &&
      Date.now() - state.last_synced_at.getTime() < RECHECK_AFTER_MS
    )
      return { ok: true, added: 0, replies: 0 };

    const { rows: lock } = await db.query<{ got: boolean }>(
      "select pg_try_advisory_lock(hashtext($1)) as got",
      [`email-sync:${userId}`],
    );
    if (!lock[0]?.got) return { ok: true, added: 0, replies: 0 };

    const client = mailClient(email, saved.secret, host);
    try {
      await client.connect();
    } catch (error) {
      const message = explain(error, host);
      await recordSync(db, userId, { added: 0, error: message });
      return { ok: false, error: message };
    }

    try {
      // Sent first: an address the person applied to is one whose mail is a reply
      const sentCursors = await readSentApplications(client, db, userId, state).catch(
        () => ({}) as Cursors,
      );

      const inboxLock = await client.getMailboxLock("INBOX", { readOnly: true });
      try {
        const box = client.mailbox;
        if (!box) throw new Error("INBOX did not open");
        const uidValidity = String(box.uidValidity);
        const sameBox = state?.uid_validity === uidValidity;
        const newest = box.uidNext - 1;

        // Payments start from the moment the mailbox is linked: with no place
        // to resume from, nothing older is read
        const lastUid = sameBox && state?.last_uid ? Number(state.last_uid) : null;
        const payments = lastUid === null ? [] : await readPayments(client, db, userId, lastUid);

        const jobUid = sameBox && state?.job_uid ? Number(state.job_uid) : null;
        const replies = await readJobMail(client, db, userId, jobUid, mailboxLink);

        await recordSync(db, userId, {
          ...sentCursors,
          uidValidity,
          lastUid: Math.max(lastUid ?? 0, newest),
          jobUid: Math.max(jobUid ?? 0, newest),
          added: payments.length,
          error: null,
        });
        await notify(db, userId, [...paymentPushes(payments), ...replyPushes(replies)]);
        return { ok: true as const, added: payments.length, replies: replies.length };
      } finally {
        inboxLock.release();
      }
    } catch (error) {
      const message = explain(error, host);
      await recordSync(db, userId, { added: 0, error: message });
      return { ok: false as const, error: message };
    } finally {
      await client.logout().catch(() => client.close());
    }
  });
}
