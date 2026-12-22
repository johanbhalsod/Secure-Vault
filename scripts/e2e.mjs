import { _electron as electron } from 'playwright-core';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const root = process.cwd();
const vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), 'securevault-e2e-'));
const shots = process.env.E2E_SHOTS || path.join(os.tmpdir(), 'securevault-shots');
await fs.mkdir(shots, { recursive: true });

const app = await electron.launch({
  executablePath: path.join(root, 'node_modules/electron/dist/electron.exe'),
  args: [root],
  env: { ...process.env, SECURE_VAULT_DIR: vaultDir, VITE_DEV_SERVER_URL: '' },
});

const page = await app.firstWindow();
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('[console.error]', msg.text());
});
page.on('pageerror', (err) => console.log('[pageerror]', err.message));

const clipboardText = () => app.evaluate(({ clipboard }) => clipboard.readText());

function expect(cond, msg) {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
  console.log('ok -', msg);
}

async function waitForClipboard(expected, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await clipboardText()) === expected) return true;
    await page.waitForTimeout(100);
  }
  return (await clipboardText()) === expected;
}

/** Run an action that opens a native confirm dialog, handle it, and return its message. */
async function triggerDialog(trigger, accept) {
  const dialogPromise = page.waitForEvent('dialog');
  const triggered = trigger();
  const dialog = await dialogPromise;
  const message = dialog.message();
  if (accept) await dialog.accept();
  else await dialog.dismiss();
  await triggered;
  return message;
}

try {
  await page.waitForSelector('.auth', { timeout: 15000 });
  expect((await page.textContent('.auth-title')) === 'Secure Vault', 'auth masthead shown');

  // Custom title bar is present
  await page.waitForSelector('.titlebar');
  expect((await page.textContent('.titlebar-word')) === 'Secure Vault', 'custom title bar rendered');

  // Fonts are embedded and actually loaded from the bundle
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    const loaded = [...document.fonts]
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family.replace(/["']/g, ''));
    return {
      fraunces: loaded.some((f) => f.includes('Fraunces')),
      instrument: loaded.some((f) => f.includes('Instrument Sans')),
      plex: loaded.some((f) => f.includes('IBM Plex Mono')),
      loaded: [...new Set(loaded)],
    };
  });
  expect(
    fonts.fraunces && fonts.instrument && fonts.plex,
    `bundled fonts loaded (${fonts.loaded.join(', ')})`,
  );

  await page.screenshot({ path: path.join(shots, '01-setup.png') });

  // Weak master password is rejected by the form and by the main process policy.
  await page.fill('#master', 'password');
  await page.fill('#confirm', 'password');
  await page.click('button[type=submit]');
  await page.waitForSelector('.form-error');
  expect((await page.textContent('.form-error')).includes('stronger'), 'weak master password rejected');

  const mainWeakCreate = await page.evaluate(() => window.vaultApi.create('password'));
  expect(
    !mainWeakCreate.ok && mainWeakCreate.error === 'password-too-weak',
    'main process rejects weak master password on create',
  );
  const mainShortCreate = await page.evaluate(() => window.vaultApi.create('Ab1!'));
  expect(
    !mainShortCreate.ok && mainShortCreate.error === 'password-too-short',
    'main process rejects short master password on create',
  );

  // Create vault
  const pw = 'Tr0ub4dor&3-correct-horse';
  await page.fill('#master', pw);
  await page.fill('#confirm', pw);
  await page.click('button[type=submit]');
  await page.waitForSelector('.vault', { timeout: 20000 });
  await page.waitForSelector('.toolbar');
  expect(await page.isVisible('.toolbar-tab:has-text("All Items")'), 'vault created and unlocked');
  await page.screenshot({ path: path.join(shots, '02-vault-empty.png') });

  // The main process enforces the same master-password policy when changing it.
  const mainWeakChange = await page.evaluate(() =>
    window.vaultApi.changeMasterPassword('', 'password'),
  );
  expect(
    !mainWeakChange.ok && mainWeakChange.error === 'password-too-weak',
    'main process rejects weak master password on change',
  );
  const mainShortChange = await page.evaluate(() =>
    window.vaultApi.changeMasterPassword('', 'Ab1!'),
  );
  expect(
    !mainShortChange.ok && mainShortChange.error === 'password-too-short',
    'main process rejects short master password on change',
  );

  const bodyText = await page.textContent('body');
  expect(!bodyText.includes('Offline. Encrypted. Yours.'), 'old tagline removed');

  // Empty health report
  await page.click('.toolbar-tab:has-text("Health")');
  await page.waitForSelector('.health');
  expect((await page.textContent('.health')).includes('All clear'), 'empty vault reports all clear');
  await page.screenshot({ path: path.join(shots, '02b-health-clear.png') });
  await page.click('.toolbar-tab:has-text("All Items")');
  await page.waitForSelector('.panes');

  const vaultPath = path.join(vaultDir, 'securevault.pmv');
  const raw = await fs.readFile(vaultPath, 'utf8');
  expect(raw.includes('argon2id'), 'vault uses argon2id');
  expect(!raw.includes(pw), 'vault file does not contain the master password');

  // Add an entry with the Ctrl+N shortcut (title is trimmed on save).
  await page.keyboard.press('Control+N');
  await page.waitForSelector('.editor-form');
  await page.fill('#entry-title', '  GitHub  ');
  await page.fill('#entry-username', 'johan@example.com');
  await page.fill('#entry-password', 'SuperSecret!123');
  await page.fill('#entry-url', 'github.com');
  await page.fill('#entry-tags', 'work, dev');
  await page.fill('#entry-notes', 'Recovery codes in the safe.');
  await page.screenshot({ path: path.join(shots, '03-editor.png') });
  await page.click('button[type=submit]');
  await page.waitForSelector('.detail .field-list');
  expect((await page.textContent('.detail-title h2')) === 'GitHub', 'entry saved and displayed (title trimmed)');
  const tags = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.tag')];
    return {
      labels: els.map((el) => el.textContent),
      before: els[0] ? getComputedStyle(els[0], '::before').content : '',
      after: els[0] ? getComputedStyle(els[0], '::after').content : '',
    };
  });
  expect(
    tags.labels.join(',') === 'work,dev' && tags.before.includes('[') && tags.after.includes(']'),
    'tags rendered as bracketed text',
  );

  const raw2 = await fs.readFile(vaultPath, 'utf8');
  expect(
    !raw2.includes('SuperSecret!123') && !raw2.includes('GitHub') && !raw2.includes('johan@example.com'),
    'vault file contains no plaintext entry data',
  );

  // Copy password shows toast and places the secret on the clipboard.
  await page.click('button[title="Copy password"]');
  await page.waitForSelector('.toast:has-text("Copied password")');
  expect((await clipboardText()) === 'SuperSecret!123', 'copy password writes the secret to the clipboard');

  // Sensitive copies are written atomically together with Windows exclusion formats.
  const exclusionFormats = await app.evaluate(async ({ clipboard }) => {
    const out = {};
    for (const name of [
      'ExcludeClipboardContentFromMonitorProcessing',
      'CanIncludeInClipboardHistory',
      'CanUploadToCloudClipboard',
    ]) {
      out[name] = await clipboard.has(`electron application/osclipboard;format="${name}"`);
    }
    return out;
  });
  expect(
    Object.values(exclusionFormats).every(Boolean),
    `sensitive copies carry Windows clipboard-history exclusion formats (${JSON.stringify(exclusionFormats)})`,
  );

  // Sensitive clipboard copies auto-clear after the configured timeout (5s for the test).
  const shortClipboard = await page.evaluate(() =>
    window.vaultApi.setSettings({ clipboardClearSeconds: 5 }),
  );
  expect(
    shortClipboard.ok && shortClipboard.data.clipboardClearSeconds === 5,
    'clipboard timeout can be set to 5 seconds',
  );
  await page.click('button[title="Copy password"]');
  expect(
    await waitForClipboard('SuperSecret!123', 3000),
    'sensitive copy written before timeout check',
  );
  expect(await waitForClipboard('', 8000), 'sensitive clipboard auto-clears after the timeout');
  const resetClipboard = await page.evaluate(() =>
    window.vaultApi.setSettings({ clipboardClearSeconds: 30 }),
  );
  expect(
    resetClipboard.ok && resetClipboard.data.clipboardClearSeconds === 30,
    'clipboard timeout restored to 30 seconds',
  );

  // Generator via toolbar
  await page.click('button[title^="Generator"]');
  await page.waitForSelector('.generator-output code');
  const gen1 = await page.textContent('.generator-output code');
  await page.click('button[title="Regenerate"]');
  const gen2 = await page.textContent('.generator-output code');
  expect(gen1 !== gen2 && gen2.length === 20, 'generator produces fresh 20-character passwords');

  // Passphrase tab uses the EFF wordlist and shows real entropy instead of zxcvbn's guess.
  await page.click('.tabs .tab:has-text("Passphrase")');
  await page.waitForSelector('.strength-label');
  const passphraseLabel = await page.textContent('.strength-label');
  expect(
    passphraseLabel.includes('bits of entropy') && passphraseLabel.includes('6 words'),
    `passphrase tab shows real entropy for six words (${passphraseLabel})`,
  );
  const passphrase = await page.textContent('.generator-output code');
  expect(typeof passphrase === 'string' && passphrase.length > 20, 'passphrase generated');
  await page.click('.tabs .tab:has-text("Random password")');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(shots, '04-generator.png') });
  await page.click('button[title="Close"]');

  // Second entry reusing the same password
  await page.click('.toolbar-actions .btn.primary');
  await page.fill('#entry-title', 'Old Forum');
  await page.fill('#entry-username', 'olduser');
  await page.fill('#entry-password', 'SuperSecret!123');
  await page.click('button[type=submit]');
  await page.waitForSelector('.detail .field-list');
  expect((await page.$$('.entry-row')).length === 2, 'two entries in the index');

  // Rapid double-click on favorite toggles twice (no stale-closure collapse).
  const favButton = '.detail-actions button[title="Favorite"]';
  await page.click(favButton);
  await page.click(favButton);
  await page.waitForTimeout(600);
  expect(
    (await page.getAttribute(favButton, 'aria-pressed')) === 'false',
    'rapid favorite double-click ends unfavorited',
  );
  await page.screenshot({ path: path.join(shots, '05-vault-detail.png') });

  // Command palette: search entries and jump to one
  await page.keyboard.press('Control+K');
  await page.waitForSelector('.palette');
  await page.keyboard.type('Old');
  await page.waitForSelector('.palette-item:has-text("Old Forum")');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(shots, '06-palette.png') });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('.palette'));
  expect((await page.textContent('.detail-title h2')) === 'Old Forum', 'command palette opens an entry');

  // Keyboard shortcuts on the selected entry
  await page.keyboard.press('Control+Shift+C');
  await page.waitForSelector('.toast:has-text("Copied password")');
  expect(true, 'Ctrl+Shift+C copies password');

  await page.keyboard.press('Control+B');
  await page.waitForSelector('.toast:has-text("Copied username")');
  expect(true, 'Ctrl+B copies username');

  await page.keyboard.press('Control+E');
  await page.waitForSelector('.editor-form');
  expect((await page.inputValue('#entry-title')) === 'Old Forum', 'Ctrl+E opens the selected entry for editing');

  // Dirty editor: Escape asks before discarding; dismissing keeps the edits.
  await page.fill('#entry-title', 'Old Forum (draft)');
  const escapeMessage = await triggerDialog(() => page.keyboard.press('Escape'), false);
  expect(escapeMessage.includes('unsaved changes'), 'dirty editor warns before Escape');
  expect(
    (await page.isVisible('.editor-form')) &&
      (await page.inputValue('#entry-title')) === 'Old Forum (draft)',
    'dismissing the discard prompt keeps editing',
  );

  // Switching entries with unsaved edits also asks first.
  const switchMessage = await triggerDialog(() => page.click('.entry-row:has-text("GitHub")'), false);
  expect(switchMessage.includes('unsaved changes'), 'dirty editor warns before switching entries');
  expect(await page.isVisible('.editor-form'), 'dismissing the prompt keeps the dirty editor open');

  // Accepting the prompt discards the edits and closes the editor.
  await triggerDialog(() => page.keyboard.press('Escape'), true);
  await page.waitForFunction(() => !document.querySelector('.editor-form'));
  await page.waitForSelector('.detail .field-list');
  expect(
    (await page.textContent('.detail-title h2')) === 'Old Forum',
    'discarding edits leaves the original entry intact',
  );

  // Clean editor (no edits) closes on Escape without a prompt.
  await page.keyboard.press('Control+E');
  await page.waitForSelector('.editor-form');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.editor-form'));
  await page.waitForSelector('.detail .field-list');

  // Ctrl+F focuses the filter and narrows the list
  await page.keyboard.press('Control+F');
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === 'Filter entries',
    null,
    { timeout: 3000 },
  );
  expect(true, 'Ctrl+F focuses the filter');
  await page.keyboard.type('Git');
  await page.waitForFunction(() => document.querySelectorAll('.entry-row').length === 1);
  await page.fill('.toolbar-filter input', '');
  await page.waitForFunction(() => document.querySelectorAll('.entry-row').length === 2);

  // Arrow keys move the selection (Old Forum -> GitHub -> Old Forum)
  await page.locator('.toolbar-filter input').blur();
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(
    () => document.querySelector('.detail-title h2')?.textContent === 'GitHub',
  );
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(
    () => document.querySelector('.detail-title h2')?.textContent === 'Old Forum',
  );
  expect(true, 'arrow keys move the selection');

  // Health view flags the reuse
  await page.click('.toolbar-tab:has-text("Health")');
  await page.waitForSelector('.health');
  const healthText = await page.textContent('.health');
  expect(healthText.includes('Reused passwords'), 'health view flags reused password');
  await page.screenshot({ path: path.join(shots, '07-health.png') });
  await page.click('.health-row');
  await page.waitForSelector('.detail .field-list');

  // Settings modal
  await page.click('button[title^="Settings"]');
  await page.waitForSelector('.modal');
  expect((await page.textContent('.modal')).includes('Change master password'), 'settings modal opens');
  await page.fill('input[placeholder="New master password"]', 'password');
  await page.waitForSelector('.modal .strength-label');
  const weakLabel = await page.textContent('.modal .strength-label');
  expect(/weak/i.test(weakLabel), 'settings shows strength meter for new master password');
  await page.fill('input[placeholder="New master password"]', '');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(shots, '08-settings.png') });
  await page.click('button[title="Close"]');
  await page.waitForFunction(() => !document.querySelector('.modal'));

  // Copying a password then locking clears the pending sensitive clipboard.
  await page.click('button[title="Copy password"]');
  await page.waitForSelector('.toast:has-text("Copied password")');
  expect((await clipboardText()) === 'SuperSecret!123', 'selected password copied before lock');

  // Ctrl+K palette action: lock the vault
  await page.keyboard.press('Control+K');
  await page.waitForSelector('.palette');
  await page.keyboard.type('lock');
  await page.waitForSelector('.palette-item.active:has-text("Lock vault")');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.auth');
  expect(!(await page.isVisible('.titlebar-action')), 'vault locked via command palette');
  await page.waitForTimeout(150);
  expect((await clipboardText()) === '', 'locking clears a pending sensitive clipboard');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(shots, '09-unlock.png') });

  // IPC surface is gated while locked.
  const lockedStatus = await page.evaluate(() => window.vaultApi.status());
  expect(
    lockedStatus.ok &&
      lockedStatus.data.exists &&
      !lockedStatus.data.unlocked &&
      lockedStatus.data.hasBackup,
    'status reports locked vault with a valid backup',
  );
  const lockedList = await page.evaluate(() => window.vaultApi.listEntries());
  expect(!lockedList.ok && lockedList.error === 'vault-locked', 'entry list is rejected while locked');
  const lockedImport = await page.evaluate(() => window.vaultApi.importBackup('anything'));
  expect(
    !lockedImport.ok && lockedImport.error === 'vault-locked',
    'import is rejected while locked',
  );
  const lockedChange = await page.evaluate(() =>
    window.vaultApi.changeMasterPassword('x', 'Another!Strong-Passphrase-2026'),
  );
  expect(
    !lockedChange.ok && lockedChange.error === 'vault-locked',
    'change password is rejected while locked',
  );

  // Wrong password rejected, then unlock
  await page.fill('#master', 'wrong-password');
  await page.click('button[type=submit]');
  await page.waitForSelector('.form-error', { timeout: 15000 });
  expect((await page.textContent('.form-error')).includes('Incorrect'), 'wrong password rejected');

  await page.fill('#master', pw);
  await page.click('button[type=submit]');
  await page.waitForSelector('.vault', { timeout: 20000 });
  await page.waitForSelector('.entry-row');
  expect((await page.$$('.entry-row')).length === 2, 'entries persisted across lock/unlock');
  await page.click('.entry-row:has-text("GitHub")');
  await page.waitForSelector('.detail .field-list');

  // Password is masked until revealed, and reveal resets between entries
  await page.click('button[title="Reveal password"]');
  expect((await page.textContent('.field-list')).includes('SuperSecret!123'), 'reveal shows password');
  await page.click('.entry-row:has-text("Old Forum")');
  await page.waitForSelector('.detail .field-list');
  const oldForumFields = await page.textContent('.field-list');
  expect(!oldForumFields.includes('SuperSecret!123'), 'revealed password hides again on entry switch');
  await page.click('.entry-row:has-text("GitHub")');
  await page.waitForSelector('.detail .field-list');

  // Dark theme (Ink) follows prefers-color-scheme
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(300);
  const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(darkBg === 'rgb(23, 21, 18)', `dark theme applies (body bg ${darkBg})`);
  await page.screenshot({ path: path.join(shots, '10-vault-dark.png') });
  await page.click('.toolbar-tab:has-text("Health")');
  await page.waitForSelector('.health');
  await page.screenshot({ path: path.join(shots, '11-health-dark.png') });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(300);
  const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(lightBg === 'rgb(245, 241, 232)', `light theme restored (body bg ${lightBg})`);
  await page.click('.entry-row:has-text("GitHub")').catch(async () => {
    await page.click('.toolbar-tab:has-text("All Items")');
    await page.click('.entry-row:has-text("GitHub")');
  });
  await page.waitForSelector('.detail .field-list');

  // Title bar lock button, then unlock
  await page.click('.titlebar-action');
  await page.waitForSelector('.auth');
  await page.fill('#master', pw);
  await page.click('button[type=submit]');
  await page.waitForSelector('.vault', { timeout: 20000 });
  await page.waitForSelector('.entry-row');

  // Delete entry (accept confirm dialog)
  await page.click('.entry-row:has-text("Old Forum")');
  await page.waitForSelector('.detail .field-list');
  await triggerDialog(() => page.click('button[title="Delete entry"]'), true);
  await page.waitForFunction(() => document.querySelectorAll('.entry-row').length === 1);
  expect(true, 'entry deleted');

  // Backups are recoverable from the lock screen even after the current vault changed.
  await page.click('.titlebar-action');
  await page.waitForSelector('.auth');
  await page.waitForSelector('.auth-restore');
  expect(
    (await page.textContent('.auth-restore')).includes('Restore previous version'),
    'restore-from-backup offered when a valid backup exists',
  );
  await triggerDialog(() => page.click('.auth-restore'), true);
  await page.waitForSelector('.form-info');
  expect(
    (await page.textContent('.form-info')).includes('Backup restored'),
    'restore confirmation shown',
  );
  await page.fill('#master', pw);
  await page.click('button[type=submit]');
  await page.waitForSelector('.vault', { timeout: 20000 });
  await page.waitForSelector('.entry-row');
  expect((await page.$$('.entry-row')).length === 2, 'restored backup contains the pre-delete vault');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(shots, '12-restored.png') });

  console.log('ALL E2E CHECKS PASSED');
  console.log('screenshots:', shots);
} finally {
  await app.close();
}
