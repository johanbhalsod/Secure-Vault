import { useEffect, useState } from 'react';
import { Icon } from './Icons';
import { Modal } from './Modal';
import { StrengthMeter } from './StrengthMeter';
import { masterPasswordProblem, type MasterPasswordProblem } from '../lib/strength';
import { friendlyError, masterPasswordErrorMessage } from '../lib/errors';
import { AUTO_LOCK_PRESETS, CLIPBOARD_CLEAR_PRESETS, type Settings } from '../types';

interface Props {
  settings: Settings;
  onSettings: (settings: Settings) => void;
  onClose: () => void;
  notify: (message: string) => void;
}

const AUTO_LOCK_LABELS: Record<number, string> = {
  0: 'Never',
  1: '1 minute',
  5: '5 minutes',
  15: '15 minutes',
  30: '30 minutes',
  60: '1 hour',
};

const CLIPBOARD_LABELS: Record<number, string> = {
  0: 'Never',
  5: '5 seconds',
  15: '15 seconds',
  30: '30 seconds',
  60: '1 minute',
  120: '2 minutes',
};

function isPasswordProblem(code: string): code is MasterPasswordProblem {
  return code === 'password-too-short' || code === 'password-too-long' || code === 'password-too-weak';
}

export function SettingsModal({ settings, onSettings, onClose, notify }: Props) {
  const [vaultPath, setVaultPath] = useState('');
  const [version, setVersion] = useState('');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [changing, setChanging] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [importPath, setImportPath] = useState<string | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.vaultApi.info().then((result) => {
      if (cancelled || !result.ok) return;
      setVaultPath(result.data.vaultPath);
      setVersion(result.data.version);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function applySettings(partial: Partial<Settings>) {
    const result = await window.vaultApi.setSettings(partial);
    if (result.ok) {
      onSettings(result.data);
      notify('Settings saved');
    } else {
      notify(friendlyError(result.error));
    }
  }

  async function changePassword() {
    setChangeError(null);
    const problem = masterPasswordProblem(next);
    if (problem) {
      setChangeError(masterPasswordErrorMessage(problem));
      return;
    }
    if (next !== confirm) {
      setChangeError('New passwords do not match.');
      return;
    }
    if (!current) {
      setChangeError('Enter your current master password.');
      return;
    }
    setChanging(true);
    const result = await window.vaultApi.changeMasterPassword(current, next);
    setChanging(false);
    if (!result.ok) {
      if (result.error === 'wrong-password') {
        setChangeError('Current password is incorrect.');
      } else if (isPasswordProblem(result.error)) {
        setChangeError(masterPasswordErrorMessage(result.error));
      } else {
        setChangeError(friendlyError(result.error));
      }
      return;
    }
    setCurrent('');
    setNext('');
    setConfirm('');
    notify('Master password changed');
  }

  async function exportBackup() {
    const result = await window.vaultApi.exportBackup();
    if (result.ok) notify('Encrypted backup exported');
    else if (result.error !== 'canceled') notify(friendlyError(result.error));
  }

  async function pickImport() {
    setImportError(null);
    const result = await window.vaultApi.pickImportFile();
    if (result.ok) {
      setImportPath(result.data);
      setImportPassword('');
    }
  }

  async function confirmImport() {
    if (!importPath) return;
    setImporting(true);
    setImportError(null);
    const result = await window.vaultApi.importBackup(importPassword);
    setImporting(false);
    if (!result.ok) {
      if (result.error === 'wrong-password') {
        setImportError('That password does not unlock this backup.');
      } else if (result.error === 'vault-format') {
        setImportError('This file is not a valid Secure Vault backup.');
      } else {
        setImportError(friendlyError(result.error));
      }
      return;
    }
    notify('Backup imported. Unlock with the backup’s master password.');
  }

  const autoLockOptions = AUTO_LOCK_PRESETS.includes(
    settings.autoLockMinutes as (typeof AUTO_LOCK_PRESETS)[number],
  )
    ? AUTO_LOCK_PRESETS
    : [...AUTO_LOCK_PRESETS, settings.autoLockMinutes];
  const clipboardOptions = CLIPBOARD_CLEAR_PRESETS.includes(
    settings.clipboardClearSeconds as (typeof CLIPBOARD_CLEAR_PRESETS)[number],
  )
    ? CLIPBOARD_CLEAR_PRESETS
    : [...CLIPBOARD_CLEAR_PRESETS, settings.clipboardClearSeconds];

  return (
    <Modal title="Settings" onClose={onClose} wide>
      <section className="settings-section">
        <h3>Security</h3>
        <label className="settings-row">
          <span>Auto-lock after inactivity</span>
          <select
            className="input small"
            value={settings.autoLockMinutes}
            onChange={(event) => applySettings({ autoLockMinutes: Number(event.target.value) })}
          >
            {autoLockOptions.map((value) => (
              <option key={value} value={value}>
                {AUTO_LOCK_LABELS[value] ?? `${value} minutes`}
              </option>
            ))}
          </select>
        </label>
        <label className="settings-row">
          <span>Clear clipboard after copying</span>
          <select
            className="input small"
            value={settings.clipboardClearSeconds}
            onChange={(event) => applySettings({ clipboardClearSeconds: Number(event.target.value) })}
          >
            {clipboardOptions.map((value) => (
              <option key={value} value={value}>
                {CLIPBOARD_LABELS[value] ?? `${value} seconds`}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="settings-section">
        <h3>Change master password</h3>
        <input
          className="input"
          type="password"
          placeholder="Current master password"
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
          autoComplete="off"
        />
        <div className="two-col">
          <input
            className="input"
            type="password"
            placeholder="New master password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            autoComplete="off"
          />
          <input
            className="input"
            type="password"
            placeholder="Confirm new password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            autoComplete="off"
          />
        </div>
        {next && <StrengthMeter password={next} />}
        {changeError && <div className="form-error">{changeError}</div>}
        <button
          type="button"
          className="btn"
          onClick={() => void changePassword()}
          disabled={changing || !current || !next || !confirm}
        >
          <Icon name="key" size={16} /> {changing ? 'Re-encrypting…' : 'Change password'}
        </button>
      </section>

      <section className="settings-section">
        <h3>Backup</h3>
        <p className="settings-note">
          Export saves a copy of the encrypted vault file; the master password is required to open it.
          Importing a backup replaces the current vault and removes its old backup copy.
        </p>
        <div className="button-row">
          <button type="button" className="btn" onClick={() => void exportBackup()}>
            <Icon name="download" size={16} /> Export encrypted backup
          </button>
          <button type="button" className="btn" onClick={() => void pickImport()}>
            <Icon name="upload" size={16} /> Import backup
          </button>
        </div>
        {importPath && (
          <div className="import-box">
            <p className="settings-note">
              Unlock <span className="mono">{importPath}</span> to import it. This replaces the current
              vault.
            </p>
            <div className="two-col">
              <input
                className="input"
                type="password"
                placeholder="Backup master password"
                value={importPassword}
                onChange={(event) => setImportPassword(event.target.value)}
                autoComplete="off"
              />
              <button
                type="button"
                className="btn primary"
                onClick={() => void confirmImport()}
                disabled={importing || !importPassword}
              >
                {importing ? 'Importing…' : 'Import'}
              </button>
            </div>
            {importError && <div className="form-error">{importError}</div>}
          </div>
        )}
      </section>

      <section className="settings-section">
        <h3>Storage</h3>
        <p className="settings-note mono">{vaultPath || '—'}</p>
        <div className="button-row">
          <button type="button" className="btn" onClick={() => window.vaultApi.revealVault()}>
            <Icon name="folder" size={16} /> Show vault folder
          </button>
          <span className="settings-note">Secure Vault {version}</span>
        </div>
      </section>
    </Modal>
  );
}
