import type { Page } from '@playwright/test';

export const E2E_ADMIN_PASSWORD = 'e2e-admin-password';

/**
 * Settings are protected by the admin password since 2.0. On a fresh data dir the app asks
 * to set one, afterwards it asks to log in. Handles whichever dialog appears (if any).
 */
export async function passAdminGate(page: Page, timeout = 3000): Promise<void> {
  const setup = page.getByRole('dialog', { name: 'Set admin password' });
  const login = page.getByRole('dialog', { name: 'Admin login' });
  const settings = page.getByRole('heading', { name: 'System Settings' });

  const which = await Promise.race([
    setup.waitFor({ state: 'visible', timeout }).then(() => 'setup' as const),
    login.waitFor({ state: 'visible', timeout }).then(() => 'login' as const),
    settings.waitFor({ state: 'visible', timeout }).then(() => 'open' as const),
  ]).catch(() => 'none' as const);

  if (which === 'setup') {
    await setup.getByLabel('Password', { exact: true }).fill(E2E_ADMIN_PASSWORD);
    await setup.getByLabel('Repeat password').fill(E2E_ADMIN_PASSWORD);
    await setup.getByRole('button', { name: 'Set password' }).click();
  } else if (which === 'login') {
    await login.getByLabel('Password', { exact: true }).fill(E2E_ADMIN_PASSWORD);
    await login.getByRole('button', { name: 'Log in' }).click();
  }
}
