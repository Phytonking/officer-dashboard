import { useState } from 'preact/hooks';
import { api } from '../../lib/api/client';
import type { BackupSettings } from '../../lib/contracts';
import { errorMessage } from '../components/states';

const recoveryWindow = { hourly: '1 hour', '6h': '6 hours', daily: '24 hours' };

export function BackupScheduleForm({ saved, onSaved }: { saved: BackupSettings; onSaved: (settings: BackupSettings) => void }) {
  const [d1, setD1] = useState(saved.d1Schedule);
  const [drive, setDrive] = useState(saved.driveSchedule);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const changed = d1 !== saved.d1Schedule || drive !== saved.driveSchedule;

  async function save(event: Event) {
    event.preventDefault();
    if (!changed || busy) return;
    setBusy(true);
    setError('');
    setConfirmed(false);
    try {
      const result = await api('backupSettingsPut', { body: { d1Schedule: d1, driveSchedule: drive } });
      setD1(result.d1Schedule);
      setDrive(result.driveSchedule);
      onSaved(result);
      setConfirmed(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return <form class="form" onSubmit={save} onChange={() => { setConfirmed(false); setError(''); }}>
    <div class="grid-fields">
      <label class="field">Cloudflare D1 backups
        <select class="select" value={d1} disabled={busy} aria-describedby="backup-d1-hint"
          onChange={e => setD1(e.currentTarget.value as BackupSettings['d1Schedule'])}>
          <option value="hourly">Hourly</option><option value="6h">Every 6 hours</option><option value="daily">Daily</option>
        </select>
      </label>
      <p id="backup-d1-hint" class="field-hint">Cloudflare keeps an encrypted database backup. Up to {recoveryWindow[d1]} of changes could be lost between successful backups.</p>
      <label class="field">Google Drive copies
        <select class="select" value={drive} disabled={busy} aria-describedby="backup-drive-hint"
          onChange={e => setDrive(e.currentTarget.value as BackupSettings['driveSchedule'])}>
          <option value="off">Off</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
        </select>
      </label>
      <p id="backup-drive-hint" class="field-hint">{drive === 'off' ? 'Scheduled Drive copies are off.' : 'An encrypted copy goes to the connected Drive account ' + drive + '.'}</p>
    </div>
    <div><button class="btn btn--primary" type="submit" disabled={busy || !changed}>{busy ? 'Saving…' : 'Save backup schedule'}</button></div>
    {error && <p role="alert" class="field-error">{error}</p>}
    {confirmed && <p role="status">Backup schedule saved.</p>}
  </form>;
}
