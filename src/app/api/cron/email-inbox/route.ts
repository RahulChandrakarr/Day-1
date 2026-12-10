import { syncEmailInbox } from "@/lib/email-inbox";
import { withDatabase } from "@/lib/integrations/keys";

// Reads new bank alerts and job mail for everyone who linked a mailbox, so
// payments are recorded and replies flagged even while the app is closed.
// Opening Home or Financial -> Daily also checks.

export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  // Vercel sends the secret as a bearer token
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`)
    return Response.json({ error: "Not allowed" }, { status: 401 });

  let users: string[];
  try {
    users = await withDatabase(async (db) => {
      const { rows } = await db.query<{ user_id: string }>(
        "select user_id from private.integration_keys where provider = 'email'",
      );
      return rows.map((r) => r.user_id);
    });
  } catch (error) {
    // Said plainly, so a failed schedule can be diagnosed from its response
    const code = (error as { code?: string }).code;
    return Response.json(
      { ok: false, error: `Couldn't reach the database${code ? ` (${code})` : ""}.` },
      { status: 500 },
    );
  }

  let added = 0;
  let replies = 0;
  const problems: string[] = [];
  // One mailbox at a time: each is a separate sign-in to a mail server
  for (const userId of users) {
    const result = await syncEmailInbox(userId).catch(() => null);
    if (result?.ok) {
      added += result.added;
      replies += result.replies;
    } else problems.push(result?.error ?? "The check stopped unexpectedly.");
  }
  return Response.json({
    ok: true,
    mailboxes: users.length,
    added,
    replies,
    failed: problems.length,
    problems: problems.slice(0, 5),
  });
}
