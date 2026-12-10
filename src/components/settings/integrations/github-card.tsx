"use client";

import { useActionState, useState, useTransition } from "react";
import {
  connectGithub,
  disconnectGithub,
  type ConnectState,
} from "@/app/(dashboard)/settings/integrations/actions";
import { inputClass, primaryButtonClass, quietButtonClass } from "@/components/ui/kit";
import IntegrationCard, { type IntegrationStatus } from "./integration-card";

// What the server found when the page opened. Never includes the token itself.
export type GithubConnection = {
  accountName: string | null;
  since: string;
  problem: string | null;
  keyRejected: boolean;
} | null;

export default function GithubCard({ connection }: { connection: GithubConnection }) {
  const status: IntegrationStatus = !connection
    ? { label: "Not linked", tone: "off" }
    : connection.problem
      ? { label: connection.keyRejected ? "Token stopped working" : "Can't reach GitHub", tone: "warn" }
      : { label: "Linked", tone: "on" };

  return (
    <IntegrationCard
      letter="G"
      markClassName="bg-paper/[0.08] text-paper"
      name="GitHub"
      description="Link your GitHub account with an access token, so Day One can work with your repositories. The token decides what it may touch."
      status={status}
    >
      {connection && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-paper/80">
            {connection.accountName ? (
              <>
                Linked to <span className="font-semibold">@{connection.accountName}</span> since{" "}
                {connection.since}.
              </>
            ) : (
              <>Linked since {connection.since}.</>
            )}
          </p>
          {connection.problem && (
            <p role="alert" className="rounded-inset bg-[#b3372e]/10 px-3 py-2 text-sm text-[#b3372e] dark:text-red-300">
              {connection.problem}
            </p>
          )}
          <Disconnect />
        </div>
      )}

      {(!connection || connection.problem) && <ConnectForm replacing={Boolean(connection)} />}
    </IntegrationCard>
  );
}

function ConnectForm({ replacing }: { replacing: boolean }) {
  const [state, action, pending] = useActionState<ConnectState, FormData>(connectGithub, {
    error: null,
  });

  return (
    <form action={action} className="flex flex-col gap-3">
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-paper/80 marker:text-paper/55">
        <li>
          Open{" "}
          <a
            href="https://github.com/settings/personal-access-tokens/new"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-ember hover:underline"
          >
            github.com/settings/personal-access-tokens/new
          </a>{" "}
          (a fine-grained token).
        </li>
        <li>
          Under <span className="font-semibold">Repository access</span>, choose only the
          repositories Day One should reach.
        </li>
        <li>
          Under <span className="font-semibold">Permissions</span>, give{" "}
          <span className="font-semibold">Contents</span> read (or read and write, if it should
          be able to change code). Set an expiry date.
        </li>
        <li>Generate the token, copy it, paste it below and tap {replacing ? "Save new token" : "Connect"}.</li>
      </ol>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">Your GitHub access token</span>
        <input
          name="key"
          type="password"
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="github_pat_…"
          className={inputClass}
        />
      </label>

      {state.error && (
        <p role="alert" className="text-sm text-[#b3372e] dark:text-red-300">
          {state.error}
        </p>
      )}

      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Checking with GitHub…" : replacing ? "Save new token" : "Connect"}
      </button>
      <p className="text-xs text-paper/65">
        The token is kept where only Day One&apos;s server can read it. It can do exactly what
        you allowed when creating it, and you can revoke it on GitHub at any time.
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
        Remove the saved token? Revoke it on GitHub too if you no longer need it.
      </span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await disconnectGithub();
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
