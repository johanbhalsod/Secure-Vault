import {
  app,
  BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  powerMonitor,
  session,
  shell,
} from 'electron';
import * as path from 'node:path';
import {
  encryptVault,
  resealVault,
  unlockVault,
  VaultFormatError,
  WrongPasswordError,
  type KdfParams,
} from './vault/crypto';
import {
  VaultStore,
  normalizePayload,
  sanitizeSettings,
  createEntry,
  updateEntry,
  DEFAULT_SETTINGS,
  MAX_FAILED_ATTEMPTS,
  type EntryInput,
  type Payload,
  type Settings,
} from './vault/store';
import { importVault, reencryptVault } from './vault/operations';
import { IdleLock } from './vault/autolock';
import { throttleDelayMs } from './vault/throttle';
import { ClipboardGuard } from './clipboard';
import { masterPasswordProblem } from '../src/lib/strength';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const TITLEBAR_HEIGHT = 40;

/** Window chrome colors, matched to the Paper (light) and Ink (dark) themes in styles.css. */
const THEMES = {
  light: { bg: '#F5F1E8', symbol: '#1C1A17' },
  dark: { bg: '#171512', symbol: '#EDE7DB' },
} as const;

function currentChrome(): { bg: string; symbol: string } {
  return nativeTheme.shouldUseDarkColors ? THEMES.dark : THEMES.light;
}

let win: BrowserWindow | null = null;
let store: VaultStore;

interface SessionState {
  key: Uint8Array | null;
  kdf: KdfParams | null;
  payload: Payload | null;
}

const state: SessionState = { key: null, kdf: null, payload: null };
/** Bumped on every lock so async work started before a lock cannot resurrect a session. */
let sessionEpoch = 0;

type LockReason = 'manual' | 'auto' | 'system';
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const idleLock = new IdleLock(() => lock('auto'));

let failedAttempts = 0;
let throttleLoaded = false;
let throttleLoad: Promise<void> | null = null;
let pendingImportPath: string | null = null;

// Every vault mutation and file write runs one at a time so concurrent IPC calls cannot
// interleave read-modify-write cycles or let an older snapshot land after a newer one.
let opQueue: Promise<unknown> = Promise.resolve();

function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = opQueue.then(task, task);
  opQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

function fail(error: string): Result<never> {
  return { ok: false, error };
}

function errorMessage(err: unknown): string {
  if (err instanceof WrongPasswordError) return 'wrong-password';
  if (err instanceof VaultFormatError) return 'vault-format';
  return err instanceof Error ? err.message : 'Unexpected error';
}

function handle<T>(channel: string, fn: (...args: any[]) => T | Promise<T>): void {
  ipcMain.handle(channel, async (_event, ...args: unknown[]) => {
    try {
      return ok(await fn(...args));
    } catch (err) {
      return fail(errorMessage(err));
    }
  });
}

/** Vault lives next to the executable (portable mode) or in ./vault-data during dev. */
function vaultDir(): string {
  if (process.env.SECURE_VAULT_DIR) return process.env.SECURE_VAULT_DIR;
  if (app.isPackaged) {
    return process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'));
  }
  return path.join(app.getAppPath(), 'vault-data');
}

function requireUnlocked(): Payload {
  if (!state.payload || !state.key || !state.kdf) throw new Error('vault-locked');
  return state.payload;
}

/** Install a new session, zeroing any previous key buffer first. */
function adoptSession(payload: Payload, key: Uint8Array, kdf: KdfParams): void {
  if (state.key) state.key.fill(0);
  state.payload = payload;
  state.key = key;
  state.kdf = kdf;
}

async function saveVault(): Promise<void> {
  if (!state.key || !state.kdf || !state.payload) throw new Error('vault-locked');
  await store.write(resealVault(state.payload, state.key, state.kdf));
}

function resetLockTimer(): void {
  if (!state.payload) {
    idleLock.cancel();
    return;
  }
  idleLock.schedule(state.payload.settings.autoLockMinutes);
}

// ---------------------------------------------------------------------------
// Wrong-password throttle (persisted across restarts, shared by unlock/change/import)
// ---------------------------------------------------------------------------

async function ensureThrottleLoaded(): Promise<void> {
  if (throttleLoaded) return;
  if (!throttleLoad) {
    throttleLoad = store
      .readFailedAttempts()
      .then((count) => {
        failedAttempts = Math.max(failedAttempts, count);
        throttleLoaded = true;
      })
      .finally(() => {
        throttleLoad = null;
      });
  }
  await throttleLoad;
}

async function resetThrottle(): Promise<void> {
  failedAttempts = 0;
  throttleLoaded = true;
  await store.writeFailedAttempts(0);
}

async function guardedAttempt<T>(fn: () => Promise<T> | T): Promise<T> {
  await ensureThrottleLoaded();
  if (failedAttempts > 0) await sleep(throttleDelayMs(failedAttempts));
  try {
    const result = await fn();
    if (failedAttempts !== 0) await resetThrottle();
    return result;
  } catch (err) {
    if (err instanceof WrongPasswordError) {
      failedAttempts = Math.min(MAX_FAILED_ATTEMPTS, failedAttempts + 1);
      await store.writeFailedAttempts(failedAttempts);
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Clipboard handling
// ---------------------------------------------------------------------------

/**
 * Windows registered clipboard formats that keep sensitive copies out of Clipboard History
 * (Win+V) and Cloud Clipboard sync. Written atomically together with the text via
 * ClipboardItem. Electron exposes raw Windows formats under its `osclipboard` MIME type.
 */
const WINDOWS_CLIPBOARD_EXCLUSION: Record<string, Blob> =
  process.platform === 'win32'
    ? {
        'electron application/osclipboard;format="ExcludeClipboardContentFromMonitorProcessing"':
          new Blob([new Uint8Array([1, 0, 0, 0])]),
        'electron application/osclipboard;format="CanIncludeInClipboardHistory"':
          new Blob([new Uint8Array(4)]),
        'electron application/osclipboard;format="CanUploadToCloudClipboard"':
          new Blob([new Uint8Array(4)]),
      }
    : {};

async function writeClipboard(text: string, sensitive: boolean): Promise<void> {
  if (sensitive && Object.keys(WINDOWS_CLIPBOARD_EXCLUSION).length > 0) {
    try {
      await clipboard.write([
        new ClipboardItem({ 'text/plain': text, ...WINDOWS_CLIPBOARD_EXCLUSION }),
      ]);
      return;
    } catch {
      // Fall back to plain text if the platform rejects the extra formats.
    }
  }
  await clipboard.writeText(text);
}

const clipboardGuard = new ClipboardGuard({
  write: writeClipboard,
  readText: () => clipboard.readText(),
  clear: () => clipboard.clear(),
});

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------

function lock(reason: LockReason): void {
  sessionEpoch++;
  if (state.key) {
    state.key.fill(0);
    state.key = null;
  }
  state.kdf = null;
  state.payload = null;
  pendingImportPath = null;
  idleLock.cancel();
  clipboardGuard.clearSensitive();
  if (win && !win.isDestroyed()) win.webContents.send('vault:locked', reason);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function registerIpc(): void {
  handle('app:info', async () => ({
    vaultPath: store.vaultPath,
    version: app.getVersion(),
  }));

  handle('vault:status', async () => ({
    exists: await store.exists(),
    unlocked: state.payload !== null,
    hasBackup: await store.hasValidBackup(),
  }));

  handle('vault:create', (password: string) =>
    serialize(async () => {
      const epoch = sessionEpoch;
      const pw = String(password ?? '');
      const problem = masterPasswordProblem(pw);
      if (problem) throw new Error(problem);
      if (await store.exists()) throw new Error('vault-exists');
      const payload: Payload = { entries: [], settings: DEFAULT_SETTINGS };
      const { file, key } = encryptVault(payload, pw);
      try {
        await store.write(file, { keepBackup: false });
      } catch (err) {
        key.fill(0);
        throw err;
      }
      if (epoch !== sessionEpoch) {
        key.fill(0);
        throw new Error('vault-locked');
      }
      adoptSession(payload, key, file.kdf);
      await resetThrottle();
      resetLockTimer();
      return { entries: payload.entries, settings: payload.settings };
    }),
  );

  handle('vault:unlock', (password: string) => {
    const epoch = sessionEpoch;
    return serialize(() =>
      guardedAttempt(async () => {
        const file = await store.read();
        const { payload, key } = unlockVault(file, String(password ?? ''));
        try {
          const normalized = normalizePayload(payload);
          if (epoch !== sessionEpoch) throw new Error('vault-locked');
          adoptSession(normalized, key, file.kdf);
          resetLockTimer();
          return { entries: normalized.entries, settings: normalized.settings };
        } catch (err) {
          key.fill(0);
          throw err;
        }
      }),
    );
  });

  handle('vault:lock', () => {
    lock('manual');
    return true;
  });

  handle('entries:list', () => {
    const payload = requireUnlocked();
    resetLockTimer();
    return { entries: payload.entries, settings: payload.settings };
  });

  handle('entries:add', (input: EntryInput) =>
    serialize(async () => {
      const payload = requireUnlocked();
      const entry = createEntry(input ?? {});
      const previous = payload.entries;
      payload.entries = [...previous, entry];
      try {
        await saveVault();
      } catch (err) {
        payload.entries = previous;
        throw err;
      }
      resetLockTimer();
      return entry;
    }),
  );

  handle('entries:update', (id: string, input: EntryInput) =>
    serialize(async () => {
      const payload = requireUnlocked();
      const index = payload.entries.findIndex((e) => e.id === id);
      if (index === -1) throw new Error('Entry not found');
      const previous = payload.entries;
      const entry = updateEntry(previous[index], input ?? {});
      payload.entries = previous.map((item, i) => (i === index ? entry : item));
      try {
        await saveVault();
      } catch (err) {
        payload.entries = previous;
        throw err;
      }
      resetLockTimer();
      return entry;
    }),
  );

  handle('entries:delete', (id: string) =>
    serialize(async () => {
      const payload = requireUnlocked();
      const previous = payload.entries;
      const next = previous.filter((e) => e.id !== id);
      if (next.length === previous.length) throw new Error('Entry not found');
      payload.entries = next;
      try {
        await saveVault();
      } catch (err) {
        payload.entries = previous;
        throw err;
      }
      resetLockTimer();
      return true;
    }),
  );

  handle('settings:set', (partial: Partial<Settings>) =>
    serialize(async () => {
      const payload = requireUnlocked();
      const previous = payload.settings;
      payload.settings = sanitizeSettings(partial ?? {}, previous);
      try {
        await saveVault();
      } catch (err) {
        payload.settings = previous;
        throw err;
      }
      resetLockTimer();
      return payload.settings;
    }),
  );

  handle('vault:changePassword', (current: string, next: string) =>
    serialize(async () => {
      requireUnlocked();
      const epoch = sessionEpoch;
      const nextPassword = String(next ?? '');
      const problem = masterPasswordProblem(nextPassword);
      if (problem) throw new Error(problem);
      const result = await guardedAttempt(() =>
        reencryptVault(store, String(current ?? ''), nextPassword),
      );
      if (epoch !== sessionEpoch || !state.payload) {
        result.key.fill(0);
        throw new Error('vault-locked');
      }
      adoptSession(result.payload, result.key, result.kdf);
      resetLockTimer();
      return true;
    }),
  );

  handle('vault:export', async () => {
    requireUnlocked();
    const options: Electron.SaveDialogOptions = {
      title: 'Export encrypted backup',
      defaultPath: path.join(app.getPath('documents'), 'securevault-backup.pmv'),
      filters: [{ name: 'Secure Vault backup', extensions: ['pmv'] }],
    };
    const result = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) throw new Error('canceled');
    await serialize(async () => {
      requireUnlocked();
      await store.exportTo(result.filePath);
    });
    return result.filePath;
  });

  handle('vault:importPick', async () => {
    requireUnlocked();
    const options: Electron.OpenDialogOptions = {
      title: 'Import encrypted backup',
      properties: ['openFile'],
      filters: [{ name: 'Secure Vault backup', extensions: ['pmv', 'json'] }],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      pendingImportPath = null;
      throw new Error('canceled');
    }
    if (!state.payload) {
      pendingImportPath = null;
      throw new Error('vault-locked');
    }
    // Remember the chosen path in the main process; the renderer never supplies it back.
    pendingImportPath = result.filePaths[0];
    return path.basename(pendingImportPath);
  });

  handle('vault:importCommit', (password: string) =>
    serialize(async () => {
      requireUnlocked();
      const epoch = sessionEpoch;
      const src = pendingImportPath;
      if (!src) throw new Error('import-not-picked');
      await guardedAttempt(() => importVault(store, src, String(password ?? '')));
      pendingImportPath = null;
      if (epoch !== sessionEpoch || !state.payload) throw new Error('vault-locked');
      lock('manual');
      return true;
    }),
  );

  handle('vault:restoreBackup', () =>
    serialize(async () => {
      if (state.payload) throw new Error('vault-unlocked');
      const restored = await store.restoreBackup();
      if (!restored) throw new Error('no-backup');
      return true;
    }),
  );

  handle('clipboard:copy', async (text: string, sensitive: boolean) => {
    const seconds =
      state.payload?.settings.clipboardClearSeconds ?? DEFAULT_SETTINGS.clipboardClearSeconds;
    await clipboardGuard.copy(String(text ?? ''), Boolean(sensitive), seconds);
    return true;
  });

  handle('vault:reveal', () => {
    shell.showItemInFolder(store.vaultPath);
    return true;
  });

  ipcMain.on('session:activity', () => {
    if (state.payload) resetLockTimer();
  });
}

/** Only local app files (and the exact Vite dev origin in development) may be requested. */
function isAllowedUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol === 'file:') {
    return url.hostname === '' || url.hostname === 'localhost';
  }
  if (!DEV_URL) return false;
  let dev: URL;
  try {
    dev = new URL(DEV_URL);
  } catch {
    return false;
  }
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    return url.origin === dev.origin;
  }
  if (url.protocol === 'ws:' || url.protocol === 'wss:') {
    const wsProtocol = dev.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.origin === `${wsProtocol}//${dev.host}`;
  }
  return false;
}

/** Deny all permissions and block every network request the app could ever attempt. */
function hardenSession(): void {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAllowedUrl(details.url) });
  });
}

/** Keep the native window controls and background in sync with the OS theme. */
function applyChrome(): void {
  if (!win || win.isDestroyed()) return;
  const chrome = currentChrome();
  win.setTitleBarOverlay({ color: chrome.bg, symbolColor: chrome.symbol, height: TITLEBAR_HEIGHT });
  win.setBackgroundColor(chrome.bg);
}

function createWindow(): void {
  const chrome = currentChrome();
  win = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: chrome.bg,
    show: false,
    title: 'Secure Vault',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: chrome.bg, symbolColor: chrome.symbol, height: TITLEBAR_HEIGHT },
    icon: app.isPackaged ? undefined : path.join(app.getAppPath(), 'build', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => win?.show());
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());

  if (DEV_URL) {
    void win.loadURL(DEV_URL);
  } else {
    void win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }

  win.on('closed', () => {
    win = null;
    lock('system');
  });
}

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    store = new VaultStore(vaultDir());
    hardenSession();
    registerIpc();
    if (app.isPackaged) Menu.setApplicationMenu(null);
    powerMonitor.on('lock-screen', () => lock('system'));
    powerMonitor.on('suspend', () => lock('system'));
    createWindow();
    nativeTheme.on('updated', applyChrome);
  });

  app.on('window-all-closed', () => {
    lock('system');
    app.quit();
  });

  app.on('before-quit', () => {
    lock('system');
  });
}
