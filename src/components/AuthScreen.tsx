import { useState, type FormEvent } from 'react';
import { Icon } from './Icons';
import { LogoMark } from './Logo';
import { StrengthMeter } from './StrengthMeter';
import { masterPasswordProblem } from '../lib/strength';
import { masterPasswordErrorMessage } from '../lib/errors';

interface Props {
  mode: 'setup' | 'unlock';
  reason?: string | null;
  hasBackup?: boolean;
  onRestoreBackup?: () => Promise<string | null>;
  onSubmit: (password: string) => Promise<string | null>;
}

export function AuthScreen({ mode, reason, hasBackup, onRestoreBackup, onSubmit }: Props) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const isSetup = mode === 'setup';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setInfo(null);
    if (isSetup) {
      const problem = masterPasswordProblem(password);
      if (problem) {
        setError(masterPasswordErrorMessage(problem));
        return;
      }
      if (password !== confirm) {
        setError('Passwords do not match.');
        return;
      }
    }
    setBusy(true);
    const message = await onSubmit(password);
    if (message) {
      setError(message);
      setBusy(false);
    }
  }

  async function restore() {
    if (!onRestoreBackup || restoring) return;
    const ok = window.confirm(
      'Restore the previous version of the vault from its backup?\n\nThe current vault file will be replaced. You will need the master password that was active for that backup.',
    );
    if (!ok) return;
    setRestoring(true);
    setError(null);
    setInfo(null);
    const message = await onRestoreBackup();
    setRestoring(false);
    if (message) setError(message);
    else setInfo('Backup restored. Unlock with the master password that was active for that backup.');
  }

  return (
    <div className="auth">
      <div className="auth-sheet">
        <div className="auth-masthead">
          <div className="auth-seal">
            <LogoMark size={44} />
          </div>
          <h1 className="auth-title">Secure Vault</h1>
          <div className="auth-rule" />
          <p className="auth-kicker">{isSetup ? 'Create your vault' : 'Unlock your vault'}</p>
        </div>

        <form onSubmit={submit} className="auth-form">
          <label className="field-label" htmlFor="master">
            Master password
          </label>
          <div className="input-wrap">
            <input
              id="master"
              autoFocus
              className="input mono"
              type={show ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={isSetup ? 'Choose a strong passphrase' : 'Enter your master password'}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              className="icon-btn inside"
              onClick={() => setShow((value) => !value)}
              title={show ? 'Hide password' : 'Show password'}
            >
              <Icon name={show ? 'eyeOff' : 'eye'} />
            </button>
          </div>

          {isSetup && <StrengthMeter password={password} />}

          {isSetup && (
            <>
              <label className="field-label" htmlFor="confirm">
                Confirm master password
              </label>
              <input
                id="confirm"
                className="input mono"
                type={show ? 'text' : 'password'}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder="Repeat it exactly"
                autoComplete="off"
                spellCheck={false}
              />
            </>
          )}

          {error && <div className="form-error">{error}</div>}
          {!isSetup && !error && !info && (reason === 'auto' || reason === 'system') && (
            <div className="hint">
              {reason === 'auto'
                ? 'Locked automatically after inactivity.'
                : 'Locked automatically when Windows locked or suspended.'}
            </div>
          )}
          {info && <div className="form-info">{info}</div>}

          <button type="submit" className="btn primary block" disabled={busy || password.length === 0}>
            {busy ? (isSetup ? 'Encrypting vault…' : 'Unlocking…') : isSetup ? 'Create Vault' : 'Unlock'}
          </button>

          {hasBackup && onRestoreBackup && (
            <button
              type="button"
              className="btn small auth-restore"
              onClick={() => void restore()}
              disabled={busy || restoring}
              title="Replace the current vault with securevault.pmv.bak"
            >
              {restoring ? 'Restoring…' : 'Restore previous version from backup'}
            </button>
          )}
        </form>

        <p className="auth-note">
          {isSetup
            ? 'There is no recovery. If you forget this password, the vault stays sealed.'
            : 'Your encrypted vault is stored on this device only.'}
        </p>
      </div>
    </div>
  );
}
