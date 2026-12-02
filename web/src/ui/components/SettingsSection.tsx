import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { settingsSection, settingsTarget } from '../../lib/settingsSections';

export function SettingsSection({ id, title, summary, attention, children }: {
  id: string; title: string; summary: string; attention?: string; children: ComponentChildren;
}) {
  const [target, setTarget] = useState(settingsTarget);
  const [open, setOpen] = useState(() => settingsSection(target) === id);
  useEffect(() => {
    const navigate = () => {
      const next = settingsTarget();
      setTarget(next);
      setOpen(settingsSection(next) === id);
    };
    window.addEventListener('hashchange', navigate);
    window.addEventListener('cseed:locationchange', navigate);
    return () => {
      window.removeEventListener('hashchange', navigate);
      window.removeEventListener('cseed:locationchange', navigate);
    };
  }, [id]);
  useEffect(() => {
    if (!open || settingsSection(target) !== id) return;
    const heading = document.getElementById(id);
    const anchor = document.getElementById(target);
    (anchor ?? heading)?.scrollIntoView({ block: 'start' });
    const panel = document.getElementById(id + '-panel');
    if (anchor || !panel) return;
    // Integration tables and their anchors arrive after the status requests.
    const observer = new MutationObserver(() => {
      const row = document.getElementById(target);
      if (row) {
        row.scrollIntoView({ block: 'start' });
        observer.disconnect();
      }
    });
    observer.observe(panel, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [open, target, id]);
  return <section class="settings-section">
    <h2 id={id}>
      <button type="button" class="settings-toggle" aria-expanded={open} aria-controls={id + '-panel'} onClick={() => {
        setOpen(!open);
        if (open && settingsSection(target) === id) {
          history.replaceState(history.state, '', location.pathname + location.search);
          setTarget('');
        }
      }}>
        <span>{title}</span>
        <span class="settings-summary">{summary}</span>
        {attention && <span class="badge badge--attention">{attention}</span>}
      </button>
    </h2>
    <div id={id + '-panel'} class="settings-content" hidden={!open}>{children}</div>
  </section>;
}

