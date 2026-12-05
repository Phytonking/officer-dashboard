import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useApi } from '../../lib/api/useApi';
import { advancedAttention, ATTENTION_EVENT, needWords } from '../../lib/advancedAttention';
import { attentionWho, cachedAttention, rememberAttention } from '../../lib/attentionCache';
import { can, useMe } from '../../lib/session';
import { CountBadge } from '../components/CountBadge';

/**
 * The red count on the Settings nav item: what in Settings › Advanced needs attention, for
 * someone with Manage connections or Approve sign-in changes (nobody else can act on it, and
 * the server refuses them the status). Settings › Advanced announces a fresher count after it
 * reloads.
 *
 * The count is cheap on ordinary pages: the install status checks Google Drive live, so the
 * nav item reuses the count from the last few minutes in this tab (lib/attentionCache.ts) and
 * only reads the two statuses when it has none. On Settings (`settingsPage`) it never reads
 * them: Advanced reads them anyway and announces its count.
 */
export default function SettingsAttention({ settingsPage = false }: { settingsPage?: boolean }) {
  const me = useMe();
  const user = me.status === 'ready' ? me.user : null;
  const manager = can(user, 'manage_connections');
  const approver = can(user, 'approve_sign_in_changes');
  const counted = manager || approver;
  const who = user ? attentionWho(user.id, manager, approver) : '';
  const cached = useMemo(() => (counted ? cachedAttention(who) : null), [counted, who]);
  const read = counted && !settingsPage && cached === null;
  const status = useApi('setupStatus', {}, null, manager && read);
  const sync = useApi('accessSyncStatus', {}, null, approver && read);
  const [announced, setAnnounced] = useState<number | null>(null);
  useEffect(() => {
    const on = (e: Event) => setAnnounced((e as CustomEvent<number>).detail);
    window.addEventListener(ATTENTION_EVENT, on);
    return () => window.removeEventListener(ATTENTION_EVENT, on);
  }, []);
  // Kept only when every status it needs loaded: after an error the next page tries again.
  const loaded = read && (!manager || status.status === 'ready') && (!approver || sync.status === 'ready');
  const fetched = read ? advancedAttention(status.data, sync.data).items.length : 0;
  useEffect(() => { if (loaded) rememberAttention(who, fetched); }, [loaded, who, fetched]);
  const count = counted ? announced ?? cached ?? fetched : 0;
  // The link's name says both, whether or not its label shows (the icons-only rail hides it).
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const link = ref.current?.closest('a');
    if (!link) return;
    if (count) link.setAttribute('aria-label', `Settings, ${needWords(count)}`);
    else link.removeAttribute('aria-label');
  }, [count]);
  if (!counted) return null;
  return <span class="nav-attention" ref={ref} data-nav-attention={count || undefined}><CountBadge count={count} tone="alert" label={needWords(count)} /></span>;
}
