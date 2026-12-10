import "server-only";

// Reads a person's GitHub account with the personal access token they pasted
// in Settings -> Integrations. API reference: https://docs.github.com/rest

const API = "https://api.github.com";

export type GithubResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; keyRejected?: boolean };

export type GithubUser = { id: number; login: string; name: string | null };

// Who the token belongs to. Also how a pasted token is checked before saving.
export async function getGithubUser(token: string): Promise<GithubResult<GithubUser>> {
  let response: Response;
  try {
    response = await fetch(`${API}/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "day-one-app",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, error: "Couldn't reach GitHub. Try again in a moment." };
  }
  if (response.status === 401)
    return {
      ok: false,
      keyRejected: true,
      error: "GitHub didn't accept this token. It may have expired: make a new one and paste it again.",
    };
  if (response.status === 403 || response.status === 429)
    return { ok: false, error: "GitHub is limiting requests right now. Try again in a few minutes." };
  if (!response.ok)
    return { ok: false, error: `GitHub answered with an error (${response.status}). Try again later.` };

  const user = (await response.json()) as { id?: number; login?: string; name?: string | null };
  if (!user.id || !user.login)
    return { ok: false, error: "GitHub's answer couldn't be read. Try again later." };
  return { ok: true, data: { id: user.id, login: user.login, name: user.name ?? null } };
}
