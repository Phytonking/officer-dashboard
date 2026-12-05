/**
 * The Settings nav item's attention count, kept in the tab for a few minutes so that ordinary
 * page loads don't ask the server again. Working it out reads GET /api/setup/status, which
 * checks Google Drive live, and GET /api/admin/access-sync: once per manager page view was a
 * Drive call per page view on the production server.
 *
 * The count is replaced whenever Settings › Advanced works it out (announceAttention), and
 * forgotten after any successful write through the API client (lib/api/client.ts), so a fix
 * shows on the next page; otherwise it is at most ATTENTION_TTL_MS old. It is keyed by the
 * user and the two permissions that decide what counts, so another sign-in never reuses it.
 */
const KEY = 'cseed:advanced-attention';
export const ATTENTION_TTL_MS = 5 * 60_000;

type Cached = { who: string; count: number; at: number };

/** Whose count it is: the user, and whether they manage connections and approve sign-in changes. */
export const attentionWho = (userId: string, manager: boolean, approver: boolean) => `${userId}:${manager ? 'm' : ''}${approver ? 'a' : ''}`;

export function cachedAttention(who: string): number | null {
  try {
    const c = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Cached | null;
    if (!c || c.who !== who || typeof c.count !== 'number' || typeof c.at !== 'number') return null;
    const age = Date.now() - c.at;
    return age >= 0 && age < ATTENTION_TTL_MS ? c.count : null;
  } catch {
    return null;
  }
}

export function rememberAttention(who: string, count: number) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ who, count, at: Date.now() } satisfies Cached)); } catch { /* storage unavailable: fetch next time */ }
}

export function forgetAttention() {
  try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable: nothing kept */ }
}
