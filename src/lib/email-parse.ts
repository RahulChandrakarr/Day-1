// Reading a bank's alert email. Safe for server and client: no mailbox here.
//
// An email says what the SMS says, but spread over a table of labelled lines
// ("Amount Debited", "Transaction Info") and followed by a long footer. So the
// email is first cut down to the lines that describe the payment, and only
// those are handed to the SMS parser. What the SMS parser can't know is read
// here: the payee inside a bank's "UPI/P2A/<reference>/<NAME>" line.

import { looksLikeJunk, parseBankSms, type ParsedSms } from "./sms-parse";

export type ParsedEmail = ParsedSms & {
  // The lines the payment was read from, kept so a bad parse can be seen
  body: string;
};

const decodeEntities = (text: string) =>
  text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    // Spacers and bullets (&zwnj; &bull; &middot;) carry no words
    .replace(/&[a-z]{2,8};/gi, " ");

// An HTML body as text, one line per table cell or paragraph
function htmlToText(html: string) {
  return decodeEntities(
    html
      .replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|tr|td|th|li|h\d|table)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
}

// The email as its non-empty lines. The plain-text part is used when it has
// one; emails that are HTML only are converted.
export function mailLines(text: string | undefined, html: string | false | undefined): string[] {
  const source = text?.trim() ? text : typeof html === "string" ? htmlToText(html) : "";
  return source
    // Non-breaking and zero-width characters, and bytes that didn't decode
    .replace(/[ ­͏​-‏⁠﻿�]/g, " ")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => /[A-Za-z0-9₹]/.test(line));
}

const AMOUNT = /(?:inr|rs\.?|₹)\s*[\d,]+(?:\.\d{1,2})?/i;
// Money that has moved. "Credit" and "debit" as bare nouns are left out on
// purpose: "get ₹20,000 in ad credit" is an advert.
const MOVED =
  /\b(debited|credited|spent|withdrawn|paid|sent|received|deposited|refunded|used\s+for)\b/i;
// Where the payment ends and the bank's standing advice begins
const FOOTER =
  /not initiated by you|did(?:n't| not) (?:authori[sz]e|make|initiate)|not you\?|call us|toll[\s-]?free|customer care|helpline|warm regards|^regards|disclaimer|unsubscribe|do not reply|never share|feel free to|always open|to block\b/i;

// "UPI/P2A/634320220743/PRAKHAR CHANDRAKAR", "UPI/P2M/1234567/SWIGGY/HDFC/Food",
// "IMPS/P2A/633512345678/RAMESH", "NEFT-N3421987-ACME PVT LTD"
const RAIL_INFO =
  /\b(?:UPI|IMPS|NEFT|RTGS)[/-](?:[A-Z0-9]{2,4}[/-])?([A-Z]{0,4}\d{6,20})[/-]([^/\n]{2,60})/i;

// Banks shout names; "PRAKHAR CHANDRAKAR" reads better as a name. A UPI
// address or anything already mixed-case is left alone.
export function prettyName(raw: string) {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.includes("@") || /[a-z]/.test(name)) return name;
  return name.toLowerCase().replace(/(^|[\s.&-])([a-z])/g, (_, gap, letter) => gap + letter.toUpperCase());
}

// The payment an alert email describes, or null when the email isn't one.
// sentOn is the day the email was sent, used when the email names no date.
export function parseBankEmail(
  subject: string,
  lines: string[],
  sentOn: string,
): ParsedEmail | null {
  const all = [subject.replace(/\s+/g, " ").trim(), ...lines];
  const start = all.findIndex((line) => AMOUNT.test(line) && MOVED.test(line));
  if (start === -1) return null;

  const kept: string[] = [];
  let length = 0;
  for (const line of all.slice(start, start + 20)) {
    if (kept.length > 0 && (FOOTER.test(line) || looksLikeJunk(line))) break;
    if (length + line.length > 800) break;
    kept.push(line);
    length += line.length + 1;
  }
  const passage = kept.join(" ");
  const parsed = parseBankSms(passage, sentOn);
  if (!parsed) return null;

  // The bank's own record of the transfer names the payee and the reference
  // more reliably than the sentence around it
  const rail = RAIL_INFO.exec(kept.join("\n"));
  const merchant = rail ? prettyName(rail[2]) : parsed.merchant ? prettyName(parsed.merchant) : null;
  const reference = rail ? rail[1].slice(0, 60) : parsed.reference;

  // A real alert names the account or card it touched, or carries a reference.
  // An advert that happens to mention money does neither.
  if (!parsed.accountTail && !reference) return null;

  return { ...parsed, merchant: merchant?.slice(0, 120) ?? null, reference, body: passage.slice(0, 1000) };
}

// How an automatic entry is described until the person says what it was for:
// who, and at what time. "Prakhar Chandrakar · 2:08 pm"
export function defaultDescription(
  payment: Pick<ParsedSms, "direction" | "merchant">,
  at: Date,
  timeZone: string,
) {
  const time = new Intl.DateTimeFormat("en-IN", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(at);
  const who = payment.merchant ?? (payment.direction === "credit" ? "Money received" : "Payment");
  return `${who.slice(0, 180)} · ${time}`;
}
