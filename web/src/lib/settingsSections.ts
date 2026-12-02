const setupSections = new Set(['connections', 'managed-on-server', 'drive', 'backups', 'org-calendar', 'sign-in-list', 'install-steps',
  'discord-login', 'smtp', 'cloudflare', 'd1-backups', 'bootstrap-owner', 'sealing-key']);

export function settingsTarget() {
  const params = new URLSearchParams(location.search);
  if (params.has('orgGoogle') || location.hash === '#org-google') return 'org-calendar';
  if (params.has('drive')) return 'drive';
  if (params.has('google')) return 'calendar';
  return location.hash.slice(1);
}

export function settingsSection(target: string) {
  if (setupSections.has(target) || target.startsWith('step-') || target.startsWith('connection-') || target === 'integrations') return 'advanced';
  if (target === 'session') return 'profile';
  if (target === 'dashboard') return 'advanced';
  if (target === 'club-location') return 'organization';
  return target;
}

