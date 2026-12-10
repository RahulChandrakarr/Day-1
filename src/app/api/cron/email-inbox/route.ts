import { syncEmailInbox } from "@/lib/email-inbox";
import { withDatabase } from "@/lib/integrations/keys";

// Reads bank alert emails for everyone who linked a mailbox, so payments are
// waiting on Daily even on days the app isn't opened. Opening Daily also
// checks, so this is the backstop rather than the main path.

export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  // Vercel sends the secret as a bearer token
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`)
    return Response.json({ error: "Not allowed" }, { status: 401 });

  const users = await withDatabase(async (db) => {
    const { rows } = await db.query<{ user_id: string }>(
      "select user_id from private.integration_keys where provider = 'email'",
    );
    return rows.map((r) => r.user_id);
  });

  let added = 0;
  let failed = 0;
  // One mailbox at a time: each is a separate sign-in to a mail server
  for (const userId of users) {
    const result = await syncEmailInbox(userId).catch(() => null);
    if (result?.ok) added += result.added;
    else failed += 1;
  }
  return Response.json({ ok: true, mailboxes: users.length, added, failed });
}
