"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import {
  connectEmail,
  disconnectEmail,
  syncEmailNow,
  type ConnectState,
  type SyncState,
} from "@/app/(dashboard)/settings/integrations/actions";
import { inputClass, primaryButtonClass, quietButtonClass } from "@/components/ui/kit";
import IntegrationCard, { type IntegrationStatus } from "./integration-card";

// What the server knows about the linked mailbox. Never includes the password.
export type EmailConnection = {
  address: string;
  host: string;
  since: string;
  checkedLabel: string | null;
  lastAdded: number | null;
  problem: string | null;
} | null;

export default function EmailCard({ connection }: { connection: EmailConnection }) {
  const status: IntegrationStatus = !connection
    ? { label: "Not linked", tone: "off" }
    : connection.problem
      ? { label: "Can't read mailbox", tone: "warn" }
      : { label: "Linked", tone: "on" };

  return (
    <IntegrationCard
      letter="@"
      markClassName="bg-[#d4483b]/12 text-[#b3372e]"
      name="Email: payments and job replies"
      description="Records the payments your bank emails you about, and flags replies to your job applications on the home page. Read-only: nothing in your mailbox is changed."
      status={status}
    >
      {connection && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-paper/80">
            Reading <span className="font-semibold">{connection.address}</span> since{" "}
            {connection.since}.{" "}
            {connection.checkedLabel && (
              <>
                Last checked {connection.checkedLabel}
                {connection.lastAdded ? `, found ${connection.lastAdded} new` : ""}.
              </>
            )}
          </p>
          {connection.problem && (
            <p role="alert" className="rounded-inset bg-[#b3372e]/10 px-3 py-2 text-sm text-[#b3372e] dark:text-red-300">
              {connection.problem}
            </p>
          )}
          <CheckNow />
          <Link
            href="/financial/daily"
            className="self-start text-sm font-semibold text-ember hover:underline"
          >
            See payments on Daily →
          </Link>
          <Disconnect />
        </div>
      )}

      {(!connection || connection.problem) && (
        <ConnectForm replacing={connection?.address ?? null} />
      )}
    </IntegrationCard>
  );
}

function CheckNow() {
  const [state, action, pending] = useActionState<SyncState, FormData>(
    () => syncEmailNow(),
    { error: null, added: null },
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button type="submit" disabled={pending} className={quietButtonClass}>
        {pending ? "Checking mail…" : "Check now"}
      </button>
      {state.error ? (
        <span role="alert" className="text-sm text-[#b3372e] dark:text-red-300">
          {state.error}
        </span>
      ) : state.added !== null ? (
        <span className="text-sm text-paper/75">
          {state.added === 0
            ? "No new payments."
            : `${state.added} new ${state.added === 1 ? "payment" : "payments"} recorded.`}
        </span>
      ) : null}
    </form>
  );
}

function ConnectForm({ replacing }: { replacing: string | null }) {
  const [state, action, pending] = useActionState<ConnectState, FormData>(connectEmail, {
    error: null,
  });
  const [otherProvider, setOtherProvider] = useState(false);

  return (
    <form action={action} className="flex flex-col gap-3">
      <p className="text-sm text-paper/80">
        Day One signs in to your mailbox with an <span className="font-semibold">app password</span>
        : a separate password just for this, which you can revoke any time without changing
        your real one.
      </p>
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-paper/80 marker:text-paper/55">
        <li>
          <span className="font-semibold">Gmail:</span> 2-Step Verification must be on. Open{" "}
          <a
            href="https://myaccount.google.com/apppasswords"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-ember hover:underline"
          >
            myaccount.google.com/apppasswords
          </a>
          , name it &ldquo;Day One&rdquo; and copy the 16-letter password.
        </li>
        <li>
          <span className="font-semibold">Outlook, Yahoo, iCloud, Zoho:</span> create an app
          password in that account&apos;s security settings, and check IMAP is on.
        </li>
        <li>Enter your address and the app password below.</li>
      </ol>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">Email address</span>
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          defaultValue={replacing ?? ""}
          placeholder="you@gmail.com"
          className={inputClass}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">App password</span>
        <input
          name="password"
          type="password"
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="abcd efgh ijkl mnop"
          className={inputClass}
        />
      </label>

      {otherProvider ? (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-paper/70">
            IMAP server (leave empty for Gmail, Outlook, Yahoo, iCloud, Zoho)
          </span>
          <input
            name="host"
            autoComplete="off"
            spellCheck={false}
            placeholder="imap.example.com"
            className={inputClass}
          />
        </label>
      ) : (
        <button
          type="button"
          onClick={() => setOtherProvider(true)}
          className="self-start text-[13px] font-medium text-ember"
        >
          Another provider? Set the IMAP server
        </button>
      )}

      {state.error && (
        <p role="alert" className="text-sm text-[#b3372e] dark:text-red-300">
          {state.error}
        </p>
      )}

      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Signing in to your mailbox…" : replacing ? "Save new password" : "Connect"}
      </button>
      <p className="text-xs text-paper/65">
        The password is kept where only Day One&apos;s server can read it. Emails are never
        marked read. Payments are recorded from now on, not from before you linked; job
        applications and replies are read back two months.
      </p>
    </form>
  );
}

function Disconnect() {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!confirming)
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className={`${quietButtonClass} self-start`}
      >
        Disconnect
      </button>
    );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-paper/80">
        Stop reading this mailbox? Payments already waiting on Daily stay there.
      </span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await disconnectEmail();
            if (result.error) setError(result.error);
          })
        }
        className="h-10 rounded-full bg-[#b3372e] px-4 text-sm font-semibold text-white transition disabled:opacity-60"
      >
        {pending ? "Removing…" : "Remove"}
      </button>
      <button
        type="button"
        onClick={() => setConfirming(false)}
        className="h-10 rounded-full px-3 text-sm text-paper/70 transition hover:text-paper"
      >
        Cancel
      </button>
      {error && (
        <p role="alert" className="w-full text-sm text-[#b3372e] dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
