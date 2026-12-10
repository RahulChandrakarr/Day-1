// Telling job-application email apart from everything else in a mailbox.
// Safe for server and client: no mailbox here.
//
// Three kinds of mail look alike. A receipt ("Application to Taskade
// successfully submitted") says where the person applied. A reply ("Next Step
// in Your Application") is the company writing back, and is the one worth
// interrupting for. Job alerts ("Wipro is hiring!") are neither, and are by far
// the most common, so they are ruled out first.

export type JobStage = "applied" | "reply" | "task" | "interview" | "offer" | "rejected" | "lead";

export type JobMail = {
  kind: "applied" | "reply" | "lead";
  stage: JobStage;
  company: string | null;
  role: string | null;
};

export const STAGE_LABEL: Record<JobStage, string> = {
  applied: "Applied",
  reply: "Reply",
  task: "Next step",
  interview: "Interview",
  offer: "Offer",
  rejected: "Not selected",
  lead: "Opening",
};

// Boards' own mailings: alerts, digests and nudges, never an employer
const NOISE_SENDER =
  /jobalert\.|match\.indeed|alerts?@|naukrialerts|\.news$|minis\.naukri|newsletter|digest|marketing|promo|udemy|coursera|reviews@/i;
const NOISE_SUBJECT =
  /\bis hiring\b|hiring alert|hiring now|jobs? (?:for you|alerts?|opportunities|recommend|matches)|\bnew jobs?\b|\d+\+? (?:new )?jobs\b|top companies|resume is incomplete|check out jobs|jobs applied by other|complete your profile|profile (?:views?|strength|visits?)|webinar|\bcourse\b|special .*offer|career starts|salary|reviews?,|^\W*job \||project opportunity|one[\s-]?time|passcode|\botp\b|verif(?:y|ication)|password|confirm your email|sign[\s-]?in/i;

// Hiring systems a company writes through. Mail from one that isn't a receipt
// is the company's reply.
const HIRING_SYSTEM =
  /applytojob\.com|breezy-mail\.com|breezy\.hr|smartrecruiters\.com|recooty\.com|greenhouse(?:-mail)?\.io|lever\.co|workable(?:mail)?\.com|zohorecruit|freshteam\.com|keka\.com|darwinbox|ashbyhq\.com|bamboohr\.com|teamtailor|recruitee\.com|indeedemail\.com|jobvite\.com|icims\.com|myworkday|successfactors/i;
// Job boards: their mail counts only when its subject says it's a reply
const JOB_BOARD =
  /indeed\.com|naukri\.com|wellfound\.com|linkedin\.com|internshala\.com|glassdoor\.|unstop\.|ambitionbox\.com|instahyre\.com|hirist\.|cutshort\.io|foundit\.|shine\.com/i;

const RECEIPT =
  /application (?:received|submitted|sent)|received your (?:resume|application|cv)|thanks? (?:you )?for (?:applying|your application|your interest)|successfully (?:applied|submitted)|^indeed application:|^\W*you applied to\b/i;
// Receipts whose company is only in the body
const BODY_RECEIPT = /^indeed application:|^you applied for \d+ jobs?\b/i;
const REPLY_SUBJECT =
  /interview|next steps?|shortlist|assessment|assignment|coding (?:test|challenge|round)|technical round|offer letter|job offer|regarding your application|update on your application|your application (?:for|to|with|at|status)|application status|unfortunately|not (?:moving|been selected)|schedule a call|your availability/i;
// What a person writes when they apply by email
const APPLICATION_SUBJECT =
  /\bapplication\b|\bapplying\b|\bresume\b|\bcv\b|\bposition\b|\bvacancy\b|\bopening\b|\bjob\b|\brole\b/i;

const GENERIC_NAME =
  /^(?:the )?(?:hiring|recruit(?:ing|ment)|talent(?: acquisition)?|hr|careers?|people|jobs?)?\s*(?:team|department|desk)?$|^(?:no-?reply|notifications?|support|info|admin)$/i;
const PUBLIC_DOMAIN = /^(?:gmail|googlemail|yahoo|ymail|outlook|hotmail|live|icloud|proton|protonmail|rediffmail|zoho)\./i;

const tidy = (text: string | undefined | null, max: number) =>
  (text ?? "").replace(/\s+/g, " ").replace(/^[\s|:–-]+|[\s|:–.!-]+$/g, "").trim().slice(0, max) || null;

// "info@avefold.com" -> "Avefold"; null for a personal address
export function companyFromAddress(address: string) {
  const domain = address.split("@")[1]?.toLowerCase() ?? "";
  if (!domain || PUBLIC_DOMAIN.test(domain) || JOB_BOARD.test(domain) || HIRING_SYSTEM.test(domain))
    return null;
  const label = domain.split(".").slice(-2)[0] === "co" ? domain.split(".").slice(-3)[0] : domain.split(".").slice(-2)[0];
  return label ? label[0].toUpperCase() + label.slice(1) : null;
}

// A company name as a key for matching: "Cellexia Ltd" and "cellexia labs"
// both start with "cellexia"
export function companyKey(name: string) {
  return name
    .toLowerCase()
    .replace(/\b(?:pvt|private|ltd|limited|llp|llc|inc|technologies|technology|solutions|labs?|software|softwares|infotech|infoservices|services|global|india|systems)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

function companyOf(fromName: string, subject: string, fromEmail: string) {
  const patterns = [
    /^application to (.+?) successfully submitted/i,
    /^\W*you applied to (.+?)\s+-\s/i,
    /thank you for applying to (.+)$/i,
    /\b(?:opportunity|position|role|interview|application) (?:at|with) ([\w&.' -]{2,50})$/i,
  ];
  for (const pattern of patterns) {
    const found = pattern.exec(subject);
    if (found) return tidy(found[1], 120);
  }
  const name = tidy(fromName, 120);
  if (name && !GENERIC_NAME.test(name) && !JOB_BOARD.test(fromEmail) && !/^indeed|^naukri|^wellfound/i.test(name))
    return name;
  // "A | B | Company" — hiring systems put the company last
  const parts = subject.split("|").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) return tidy(parts[parts.length - 1], 120);
  return companyFromAddress(fromEmail);
}

function roleOf(subject: string) {
  const indeed = /^indeed application:\s*(?:job description\s*[–-]\s*)?(.+)$/i.exec(subject);
  if (indeed) return tidy(indeed[1], 160);
  const named = /\b(?:for|as)(?: the| an?)? (.{3,80}?) (?:role|position|opening)\b/i.exec(subject);
  if (named) return tidy(named[1], 160);
  const parts = subject.split("|").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) return tidy(parts[1], 160);
  return null;
}

// What a reply is about, from its subject and opening lines
export function stageOf(text: string): JobStage {
  if (/unfortunately|we regret|regret to inform|not (?:be )?moving forward|not been selected|other candidates|decided not to|will not be proceeding/i.test(text))
    return "rejected";
  if (/offer letter|pleased to offer|job offer|delighted to offer/i.test(text)) return "offer";
  if (/assessment|assignment|\btests?\b|challenge|complete the form|questionnaire|few more questions|test task/i.test(text))
    return "task";
  if (/interview|schedule a call|your availability|meeting invite|technical round/i.test(text))
    return "interview";
  return "reply";
}

export type MailHead = {
  fromName: string;
  fromEmail: string;
  subject: string;
};

// Is this inbox message about a job application? knownCompanies are keys
// (companyKey) of places already applied to; writtenTo are addresses the
// person sent an application to themselves.
export function classifyJobMail(
  mail: MailHead,
  context: { knownCompanies: Set<string>; writtenTo: Set<string> },
): JobMail | null {
  const subject = mail.subject.replace(/\s+/g, " ").trim();
  const from = mail.fromEmail.toLowerCase();
  const bare = subject.replace(/^(?:re|fwd?):\s*/i, "");

  // Someone the person applied to by email writes back: always a reply
  if (context.writtenTo.has(from))
    return { kind: "reply", stage: stageOf(subject), company: companyOf(mail.fromName, bare, from), role: roleOf(bare) };

  if (NOISE_SENDER.test(from) && !/^\W*you applied to\b/i.test(subject)) return null;
  if (NOISE_SUBJECT.test(subject) && !RECEIPT.test(subject) && !BODY_RECEIPT.test(subject)) return null;

  // A receipt. Some name the company only inside the message (Indeed, Naukri):
  // company is null here and receiptDetails reads it from the body.
  if (RECEIPT.test(subject) || BODY_RECEIPT.test(subject))
    return {
      kind: "applied",
      stage: "applied",
      company: BODY_RECEIPT.test(subject) ? null : companyOf(mail.fromName, bare, from),
      role: roleOf(bare),
    };

  const reply = (): JobMail => ({
    kind: "reply",
    stage: stageOf(subject),
    company: companyOf(mail.fromName, bare, from),
    role: roleOf(bare),
  });

  if (HIRING_SYSTEM.test(from)) return reply();
  if (REPLY_SUBJECT.test(subject) && !/\bjobs\b/i.test(subject)) return reply();

  // Mail from a company on the applied list, sent from its own address
  if (!JOB_BOARD.test(from)) {
    const keys = [mail.fromName, companyFromAddress(from) ?? ""]
      .map(companyKey)
      .filter((key) => key.length >= 4);
    if (keys.some((key) => [...context.knownCompanies].some((known) => known.length >= 4 && (key.startsWith(known) || known.startsWith(key)))))
      return reply();
  }
  return null;
}

// The applications a receipt lists inside its body, for the boards that keep
// the company out of the subject. lines are the message's text lines.
//   Indeed: "The following items were sent to Sofueled. Good luck!"
//   Naukri: "Applied on December 02, 2026" then role / company pairs
export function receiptDetails(
  subject: string,
  lines: string[],
): { company: string; role: string | null }[] {
  if (/^indeed application:/i.test(subject)) {
    for (const line of lines) {
      const sent = /^The following items were sent to (.+?)\.\s*Good luck/i.exec(line);
      const company = tidy(sent?.[1], 120);
      if (company) return [{ company, role: roleOf(subject) }];
    }
    return [];
  }
  const start = lines.findIndex((line) => /^Applied on\b/i.test(line));
  if (start === -1) return [];
  const listed: { company: string; role: string | null }[] = [];
  for (let i = start + 1; i + 1 < lines.length && listed.length < 30; i += 2) {
    if (/^(?:track applications|similar jobs|view all|get app)/i.test(lines[i])) break;
    if (/^(?:track applications|similar jobs|view all)/i.test(lines[i + 1])) break;
    const company = tidy(lines[i + 1], 120);
    if (company) listed.push({ company, role: tidy(lines[i], 160) });
  }
  return listed;
}

// Does a message the person sent look like an application? Replies they wrote
// in a thread don't count as a new one.
export function sentApplication(subject: string, to: string): { company: string | null; role: string | null } | null {
  const clean = subject.replace(/\s+/g, " ").trim();
  if (/^(?:re|fwd?):/i.test(clean) || !APPLICATION_SUBJECT.test(clean)) return null;
  const company = companyOf("", clean, to);
  const role =
    tidy(/\b(?:for|as)(?: the| an?)? (.{3,80}?)(?: (?:role|position|opening|post))?$/i.exec(clean)?.[1], 160) ?? null;
  return { company, role };
}

// Words that say what kind of work the person looks for, taken from the roles
// they applied to: "Full Stack Developer" -> full, stack, developer
const FILLER =
  /^(?:senior|junior|lead|remote|india|fresher|native|the|and|for|with|job|description|idea|production|applications?|based|level|ii|iii|sr|jr|wfo|wfh|hybrid|years?)$/;
export function interestWords(roles: string[]) {
  const words = new Set<string>();
  for (const role of roles)
    for (const word of role.toLowerCase().split(/[^a-z0-9+#.]+/))
      if (word.length >= 2 && !FILLER.test(word)) words.add(word);
  // Before any application is known, assume software work
  if (words.size === 0)
    for (const word of ["developer", "engineer", "software", "full", "stack", "frontend", "backend", "web"])
      words.add(word);
  return words;
}

const LEAD_SUBJECT =
  /invit(?:e|ed|ation) (?:you )?to (?:apply|interview|bid|submit|join)|invited you|job invitation|project invitation|is interested in you|interested in your profile|opportunity for you|we are hiring|opening for|hiring for|looking for (?:a|an) /i;

// Is this someone writing to the person about an opening they could apply to?
// Bulk alerts ("24 new jobs for you") are not: they come from alert senders.
// interests are interestWords(); a lead for unrelated work is dropped.
export function classifyLead(
  mail: MailHead,
  interests: Set<string>,
): { company: string | null; role: string | null } | null {
  const subject = mail.subject.replace(/\s+/g, " ").trim();
  const from = mail.fromEmail.toLowerCase();
  let company: string | null = null;
  let role: string | null = null;

  // A recruiter writing through Naukri: "✉️ Job | WordPress Developer in Bengaluru"
  const naukri = /^\W*job \|\s*(.+?)(?:\s+(?:based )?in\s+[\w ,/&-]+)?$/i.exec(subject);
  // An employer on Indeed who picked the person: "Hiring Full Stack Developer @ Acme"
  const indeed = /^(?:hiring\s+|job description\s*[–-]\s*)?(.+?)\s+(?:@|at)\s+(.+)$/i.exec(subject);
  const project = /^(?:[\w ]+,\s*)?(.+? (?:project|contract|freelance) opportunity) at (.+)$/i.exec(subject);

  if (naukri && /@naukri\.com$/.test(from) && !/^(?:info|naukrialerts)@/.test(from)) {
    role = tidy(naukri[1], 160);
    company = tidy(mail.fromName, 120);
  } else if (indeed && /match\.indeed/.test(from)) {
    role = tidy(indeed[1], 160);
    // "Acme in Nagpur, Maharashtra and 1 more new job" -> "Acme"
    company = tidy(indeed[2].replace(/\s+and \d+ more\b.*$/i, "").replace(/\s+in\s+[A-Z][\w ,.-]*$/, ""), 120);
  } else if (project) {
    role = tidy(project[1], 160);
    company = tidy(project[2], 120);
  } else if (
    LEAD_SUBJECT.test(subject) &&
    !/jobalert\.|naukrialerts|\.news$|newsletter|digest|marketing|promo/i.test(from) &&
    !/\d+\+? (?:new )?jobs\b|jobs for you|top companies/i.test(subject)
  ) {
    company = companyOf(mail.fromName, subject, from);
    role = roleOf(subject);
  } else return null;

  if (role) {
    const words = role.toLowerCase().split(/[^a-z0-9+#.]+/);
    if (!words.some((word) => interests.has(word))) return null;
  }
  return { company, role };
}
