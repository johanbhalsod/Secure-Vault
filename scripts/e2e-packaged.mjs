// Packaged-build verification.
//
// Playwright's `_electron.launch` starts Electron with `--inspect=0` to attach to the main
// process, but the packaged app disables `EnableNodeCliInspectArguments` (fuse) as a
// hardening measure, so that path cannot attach to a properly fused build. Instead we launch
// the packaged executable directly, let it create the temp copy next to itself, and drive the
// renderer over Chromium's remote debugging endpoint (which is unaffected by the Node fuse).
import { chromium } from 'playwright-core';
import { execFileSync, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const root = process.cwd();
const distDir = await fs.mkdtemp(path.join(os.tmpdir(), 'securevault-packaged-'));
const appDir = path.join(distDir, 'app');
await fs.cp(path.join(root, 'release', 'win-unpacked'), appDir, { recursive: true });
const exe = path.join(appDir, 'Secure Vault.exe');
console.log('packaged app copied to', exe);

function expect(cond, msg) {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
  console.log('ok -', msg);
}

// Verify the hardening fuses were actually applied to the packaged executable.
const fusesBin = path.join(root, 'node_modules', '@electron', 'fuses', 'dist', 'bin.js');
const fuseReport = execFileSync(process.execPath, [fusesBin, 'read', '--app', exe], {
  encoding: 'utf8',
});
for (const line of [
  'RunAsNode is Disabled',
  'EnableNodeOptionsEnvironmentVariable is Disabled',
  'EnableNodeCliInspectArguments is Disabled',
  'EnableEmbeddedAsarIntegrityValidation is Enabled',
  'OnlyLoadAppFromAsar is Enabled',
]) {
  expect(fuseReport.includes(line), `packaged fuse: ${line}`);
}

const child = spawn(exe, ['--remote-debugging-port=0'], {
  env: { ...process.env, SECURE_VAULT_DIR: '', PORTABLE_EXECUTABLE_DIR: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stderr = '';
child.stderr.on('data', (chunk) => {
  stderr += chunk.toString();
});
child.stdout.on('data', () => {});

async function findDevToolsEndpoint(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
    if (match) return match[1];
    if (child.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `packaged app did not expose a DevTools endpoint (exit=${child.exitCode}): ${stderr.slice(-800)}`,
  );
}

let browser = null;
try {
  const wsEndpoint = await findDevToolsEndpoint(60000);
  browser = await chromium.connectOverCDP(wsEndpoint);

  let page = null;
  const pageDeadline = Date.now() + 30000;
  while (!page && Date.now() < pageDeadline) {
    for (const context of browser.contexts()) {
      for (const candidate of context.pages()) {
        if ((await candidate.locator('.auth').count()) > 0) page = candidate;
      }
    }
    if (!page) await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (!page) throw new Error('packaged app did not show the auth screen');
  page.on('pageerror', (err) => console.log('[pageerror]', err.message));

  await page.waitForSelector('.auth', { timeout: 30000 });
  console.log('ok - packaged app reached setup screen');

  const csp = await page.getAttribute('meta[http-equiv="Content-Security-Policy"]', 'content');
  expect(csp && csp.includes("connect-src 'none'"), 'production CSP present: ' + csp);

  // Fonts must load under the production CSP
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
    `bundled fonts loaded in packaged app (${fonts.loaded.join(', ')})`,
  );

  const fetchResult = await page.evaluate(() =>
    fetch('https://example.com').then(
      () => 'allowed',
      () => 'blocked',
    ),
  );
  expect(fetchResult === 'blocked', 'renderer fetch() to internet is blocked');

  const pw = 'Portable!Vault#2026-strong';
  await page.fill('#master', pw);
  await page.fill('#confirm', pw);
  await page.click('button[type=submit]');
  await page.waitForSelector('.vault', { timeout: 30000 });
  console.log('ok - vault created in packaged app');

  await page.click('.toolbar-actions .btn.primary');
  await page.fill('#entry-title', 'Portable Entry');
  await page.fill('#entry-username', 'me@example.com');
  await page.fill('#entry-password', 'packaged-secret-42');
  await page.click('button[type=submit]');
  await page.waitForSelector('.detail .field-list');
  console.log('ok - entry saved in packaged app');

  // Command palette works in the packaged build
  await page.keyboard.press('Control+K');
  await page.waitForSelector('.palette');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.palette'));
  console.log('ok - command palette opens and closes');

  await page.click('.titlebar-action');
  await page.waitForSelector('.auth');
  await page.fill('#master', pw);
  await page.click('button[type=submit]');
  await page.waitForSelector('.vault', { timeout: 30000 });
  await page.waitForSelector('.entry-row');
  expect((await page.$$('.entry-row')).length === 1, 'entry persisted after unlock');

  const vaultNextToExe = path.join(appDir, 'securevault.pmv');
  const raw = await fs.readFile(vaultNextToExe, 'utf8');
  expect(raw.includes('argon2id'), 'vault file created next to the exe');
  expect(!raw.includes('packaged-secret-42') && !raw.includes('Portable Entry'), 'vault is encrypted on disk');
  console.log('vault path:', vaultNextToExe);

  console.log('ALL PACKAGED CHECKS PASSED');
} finally {
  if (browser) await browser.close().catch(() => {});
  if (child.exitCode === null) child.kill();
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (child.exitCode === null) child.kill('SIGKILL');
  await fs
    .rm(distDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    .catch(() => {});
}
