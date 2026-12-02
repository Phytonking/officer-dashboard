import { expect, test, type Page } from '@playwright/test';

type Access = 'owner' | 'manager' | 'officer';

async function mockSettings(page: Page, access: Access, unfinished = false) {
  const requests: string[] = [];
  const fixtures: Record<string, unknown> = {
    '/api/me': {
      user: { id: 'test', name: 'Sample officer', role: 'officer', isOwner: access === 'owner', avatarUrl: null, discordId: '100000000000000001', title: null },
      permissions: access === 'manager' ? ['manage_connections'] : [], onboarding: null, orgSetupRequired: unfinished,
    },
    '/api/me/prefs': { timezoneMode: 'club', timezone: '', effectiveTimezone: 'UTC', widgetLayout: [] },
    '/api/club/settings': { orgName: 'Sample club', clubTimezone: 'UTC', location: 'Seattle' },
    '/api/subteams': { subteams: [{ id: 'events', name: 'Events', members: 2, handlesDesign: false, permissions: [] }] },
    '/api/settings/backups': { d1Schedule: 'daily', d1UtcHour: 17, driveSchedule: 'monthly' },
    '/api/setup/status': {
      integrations: [{ key: 'drive', label: 'Google Drive', state: 'missing', action: 'connect', detail: 'A'.repeat(200), docs: 'https://example.org' }],
      steps: [{ key: 'owner', label: 'Owner', state: 'todo', detail: 'Review the install', command: 'scripts/setup verify' },
        { key: 'backups', label: 'Backups', state: 'done', detail: 'The last backup succeeded 2026-12-02 03:00 UTC.', command: 'scripts/setup verify' }],
    },
  };
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    await route.fulfill(path in fixtures ? { json: fixtures[path] } : { status: 503, json: { error: 'unavailable' } });
  });
  return requests;
}

test('settings starts collapsed and works with keyboard, fragments and narrow screens', async ({ page }) => {
  await mockSettings(page, 'owner');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings');
  const teams = page.locator('#teams button');
  await expect(teams).toContainText('1 team');
  await expect(page.locator('.settings-toggle[aria-expanded=true]')).toHaveCount(0);
  await teams.focus();
  await teams.press('Enter');
  await expect(page.locator('#teams-panel')).toBeVisible();
  await teams.press('Space');
  await expect(teams).toHaveAttribute('aria-expanded', 'false');
  await expect(teams).toBeFocused();
  await page.goto('/settings#teams');
  await expect(teams).toHaveAttribute('aria-expanded', 'true');
  await page.goto('/setup#drive');
  await expect(page).toHaveURL(/\/settings\/?#drive$/);
  await expect(page.getByRole('heading', { name: 'Google Drive' })).toBeVisible();
  await expect(page.locator('#advanced button')).toContainText('install step');
  await expect(page.locator('#connections')).toBeVisible();
  for (const button of await page.locator('.settings-toggle').all()) {
    if (await button.getAttribute('aria-expanded') === 'false') await button.click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
});

for (const access of ['manager', 'officer'] as const) {
  test(`legacy Setup redirects and respects ${access} permissions`, async ({ page }) => {
    const requests = await mockSettings(page, access);
    await page.goto('/setup');
    await expect(page).toHaveURL(/\/settings\/?#advanced$/);
    await expect(page.locator('#advanced button')).toHaveAttribute('aria-expanded', 'true');
    if (access === 'manager') await expect(page.locator('#install-steps')).toBeVisible();
    else {
      await expect(page.locator('#install-steps')).toHaveCount(0);
      expect(requests).not.toContain('/api/setup/status');
      expect(requests).not.toContain('/api/settings/backups');
      await expect(page.getByLabel('Cloudflare D1 backups')).toHaveCount(0);
    }
    await expect(page.locator('#connections, [data-nav="setup"]')).toHaveCount(0);
    expect(requests).not.toContain('/api/settings/connections');
  });
}

test('an unfinished install can reach the checks and return to its wizard', async ({ page }) => {
  await mockSettings(page, 'owner', true);
  await page.goto('/setup#install-steps');
  await expect(page.locator('#install-steps')).toBeVisible();
  await expect(page.locator('[data-org-setup-unfinished] a')).toHaveAttribute('href', '/org-setup');
  await expect(page.locator('#profile')).toHaveCount(0);
});

test('a connection manager can retry and save backup schedules without changing the configured UTC hour', async ({ page }) => {
  await mockSettings(page, 'manager');
  let saved = { d1Schedule: 'daily', d1UtcHour: 17, driveSchedule: 'monthly' };
  let rejectSave = true;
  await page.route('**/api/settings/backups', async route => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON();
      expect(body).toEqual({ d1Schedule: '6h', driveSchedule: 'weekly' });
      if (rejectSave) {
        rejectSave = false;
        await route.fulfill({ status: 503, json: { error: 'unavailable' } });
        return;
      }
      saved = { ...saved, ...body };
    }
    await route.fulfill({ json: saved });
  });
  await page.goto('/settings#backups');
  const d1 = page.getByLabel('Cloudflare D1 backups');
  const drive = page.getByLabel('Google Drive copies');
  const save = page.getByRole('button', { name: 'Save backup schedule' });
  await expect(d1).toHaveValue('daily');
  await expect(drive).toHaveValue('monthly');
  await expect(save).toBeDisabled();
  await expect(d1).toHaveAccessibleDescription(/24 hours/);
  await expect(page.locator('#backups').locator('xpath=ancestor::section[1]')).toContainText('2026-12-02 03:00 UTC');
  await d1.selectOption('hourly');
  await expect(d1).toHaveAccessibleDescription(/1 hour of changes/);
  await drive.selectOption('off');
  await expect(drive).toHaveAccessibleDescription(/copies are off/);
  await d1.selectOption('6h');
  await expect(d1).toHaveAccessibleDescription(/6 hours/);
  await drive.selectOption('weekly');
  await save.click();
  await expect(save.locator('xpath=ancestor::form').getByRole('alert')).toBeVisible();
  await expect(page.locator('#advanced button')).toContainText('D1 backups daily');
  await save.click();
  await expect(page.getByText('Backup schedule saved.')).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(page.locator('#advanced button')).toContainText('D1 backups every 6 hours');
  await page.reload();
  await expect(d1).toHaveValue('6h');
  await expect(drive).toHaveValue('weekly');
});

