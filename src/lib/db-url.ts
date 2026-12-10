import "server-only";

// Where server code reaches Postgres directly (integration keys, the mailbox
// check, forwarded SMS, the reminder cron).
//
// Supabase's direct address, db.<project>.supabase.co, answers over IPv6 only.
// Vercel's functions, and many home networks, have no IPv6, so a connection to
// it fails before it starts. The same database is reachable over IPv4 through
// Supabase's session pooler, with the project named in the user. A direct
// address is therefore rewritten to the pooler here, so the app works wherever
// it runs without anyone having to change DATABASE_URL.

// The pooler for the project's region (Mumbai). Set SUPABASE_POOLER_HOST if the
// project ever moves.
const POOLER_HOST = process.env.SUPABASE_POOLER_HOST ?? "aws-0-ap-south-1.pooler.supabase.com";

const DIRECT = /^(postgres(?:ql)?:\/\/)postgres(:[^@]*)?@db\.([a-z0-9]+)\.supabase\.co(?::5432)?(?=\/|$)/;

export function viaPooler(url: string) {
  return url.replace(DIRECT, (_, scheme, password, project) =>
    `${scheme}postgres.${project}${password ?? ""}@${POOLER_HOST}:5432`,
  );
}

function isLoopback(url: string) {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return /@localhost\b|@127\.0\.0\.1\b/.test(url);
  }
}

// The connection string to use, or null when the database isn't configured
export function databaseUrl(): string | null {
  const url = process.env.DATABASE_URL;
  if (url && !isLoopback(url)) return viaPooler(url);
  const ref = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/^https?:\/\//, "").split(".")[0];
  const password = process.env.SUPABASE_DB_PASSWORD;
  if (ref && password)
    return viaPooler(
      `postgresql://postgres:${encodeURIComponent(password)}@db.${ref}.supabase.co:5432/postgres`,
    );
  return url ?? null;
}
