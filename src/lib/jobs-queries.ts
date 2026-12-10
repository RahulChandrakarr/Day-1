import "server-only";
import { createClient } from "@/lib/supabase/server";
import { companyKey, type JobStage } from "./job-mail";
import type { JobListing, JobSave, JobSource, JobStatus } from "./jobs";

const COLUMNS =
  "id, source, source_id, title, company, url, location, pay, summary, status, notes, created_at, updated_at";

export async function getSavedJobs(): Promise<JobSave[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_saves")
    .select(COLUMNS)
    .order("updated_at", { ascending: false })
    .returns<JobSave[]>();
  if (error) throw new Error(error.message);
  return data ?? [];
}

async function userId() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const id = data?.claims?.sub;
  if (!id) throw new Error("Not signed in.");
  return { supabase, userId: id };
}

export async function upsertJobSave(
  listing: JobListing,
  status: JobStatus = "saved",
  notes?: string,
) {
  const { supabase, userId: uid } = await userId();
  const { data, error } = await supabase
    .from("job_saves")
    .upsert(
      {
        user_id: uid,
        source: listing.source,
        source_id: listing.sourceId,
        title: listing.title.slice(0, 200),
        company: listing.company.slice(0, 120) || null,
        url: listing.url.slice(0, 500),
        location: listing.location.slice(0, 160) || null,
        pay: listing.pay?.slice(0, 80) ?? null,
        summary: listing.summary.slice(0, 800) || null,
        status,
        ...(notes != null ? { notes: notes.slice(0, 4000) } : {}),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,source,source_id" },
    )
    .select("id")
    .single<{ id: string }>();
  if (error) throw new Error(error.message);
  return data.id;
}

export async function setJobSaveStatus(id: string, status: JobStatus) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("job_saves")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

export async function setJobSaveNotes(id: string, notes: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("job_saves")
    .update({ notes: notes.slice(0, 4000), updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteJobSave(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("job_saves").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function findSaved(
  source: JobSource,
  sourceId: string,
): Promise<JobSave | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_saves")
    .select(COLUMNS)
    .eq("source", source)
    .eq("source_id", sourceId)
    .maybeSingle<JobSave>();
  if (error) throw new Error(error.message);
  return data;
}

// Job application email found in the linked mailbox
export type JobReply = {
  id: string;
  stage: JobStage;
  company: string | null;
  role: string | null;
  from_name: string | null;
  subject: string;
  snippet: string | null;
  link: string | null;
  received_at: string;
  // new = not read yet; seen = closed or read, so the home page no longer shows it
  status: "new" | "seen";
};

const REPLY_COLUMNS = "id, stage, company, role, from_name, subject, snippet, link, received_at, status";

// Replies from companies that haven't been closed or read yet, newest first:
// the home page's list. Openings people mail about ("Worth applying") are not
// shown anywhere; older rows of that kind stay in the table, unread by the app.
export async function getJobReplies(): Promise<JobReply[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_mail")
    .select(REPLY_COLUMNS)
    .eq("kind", "reply")
    .eq("status", "new")
    .order("received_at", { ascending: false })
    .limit(12)
    .returns<JobReply[]>();
  if (error) return [];
  return data ?? [];
}

// Every reply from a company, read or not, newest first: the Notifications page
export async function getAllJobReplies(limit = 200): Promise<JobReply[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_mail")
    .select(REPLY_COLUMNS)
    .eq("kind", "reply")
    .order("received_at", { ascending: false })
    .limit(limit)
    .returns<JobReply[]>();
  if (error) throw new Error(error.message);
  return data ?? [];
}

// Is anything still unread? Drives the dot on Notifications in the menu
export async function hasUnreadJobReplies(): Promise<boolean> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("job_mail")
    .select("id", { count: "exact", head: true })
    .eq("kind", "reply")
    .eq("status", "new");
  if (error) return false;
  return (count ?? 0) > 0;
}

// Marks several replies read at once: closing the home page's card
export async function dismissJobMails(ids: string[]) {
  if (ids.length === 0) return;
  const supabase = await createClient();
  const { error } = await supabase.from("job_mail").update({ status: "seen" }).in("id", ids);
  if (error) throw new Error(error.message);
}

export type AppliedCompany = {
  company: string;
  roles: string[];
  applications: number;
  lastApplied: string;
  // What the company last wrote back about, if it has
  reply: { stage: JobStage; at: string; link: string | null } | null;
};

// Where the person has applied, from application receipts in the mailbox,
// most recent first, with any reply that came back
export async function getAppliedCompanies(): Promise<AppliedCompany[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_mail")
    .select("kind, stage, company, role, link, received_at")
    .not("company", "is", null)
    .order("received_at", { ascending: true })
    .limit(2000)
    .returns<
      { kind: "applied" | "reply"; stage: JobStage; company: string; role: string | null; link: string | null; received_at: string }[]
    >();
  if (error) return [];
  const byKey = new Map<string, AppliedCompany>();
  for (const row of data ?? []) {
    const key = companyKey(row.company) || row.company.toLowerCase();
    let entry = byKey.get(key);
    if (!entry) {
      if (row.kind !== "applied") continue;
      entry = { company: row.company, roles: [], applications: 0, lastApplied: row.received_at, reply: null };
      byKey.set(key, entry);
    }
    if (row.kind === "applied") {
      entry.applications += 1;
      entry.lastApplied = row.received_at;
      if (row.role && !entry.roles.includes(row.role)) entry.roles.push(row.role);
    } else entry.reply = { stage: row.stage, at: row.received_at, link: row.link };
  }
  return [...byKey.values()].sort((a, b) => b.lastApplied.localeCompare(a.lastApplied));
}

export async function dismissJobMail(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("job_mail").update({ status: "seen" }).eq("id", id);
  if (error) throw new Error(error.message);
}
