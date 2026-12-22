import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { LogoMark } from './components/Logo';
import { TitleBar } from './components/TitleBar';
import { VaultView } from './components/VaultView';
import { friendlyError } from './lib/errors';
import { DEFAULT_SETTINGS, type Entry, type Settings } from './types';

type Phase = 'loading' | 'setup' | 'locked' | 'unlocked';

/** How often renderer activity is reported to the main process (idle timer reset). */
const ACTIVITY_REPORT_MS = 1000;
const ACTIVITY_EVENTS = [
  'mousemove',
  'mousedown',
  'pointermove',
  'pointerdown',
  'wheel',
  'keydown',
  'touchstart',
] as const;

export default function App() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [lockReason, setLockReason] = useState<string | null>(null);
  const [hasBackup, setHasBackup] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);

  const notify = useCallback((message: string) => setToast({ id: Date.now(), message }), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    const refreshBackup = () => {
      void window.vaultApi.status().then((result) => {
        if (!cancelled && result.ok) setHasBackup(result.data.hasBackup);
      });
    };
    window.vaultApi.status().then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setPhase(result.data.exists ? 'locked' : 'setup');
        setHasBackup(result.data.hasBackup);
      } else {
        setPhase('setup');
      }
    });
    const unsubscribe = window.vaultApi.onLocked((reason) => {
      setEntries([]);
      setSettings(DEFAULT_SETTINGS);
      setLockReason(reason);
      setToast(null);
      setPhase('locked');
      refreshBackup();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Report activity so the main process can auto-lock after idle time. Wheel, pointer, and
  // scrolling count too, with a short throttle so the effective timeout stays accurate.
  useEffect(() => {
    if (phase !== 'unlocked') return;
    let last = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - last >= ACTIVITY_REPORT_MS) {
        last = now;
        window.vaultApi.activity();
      }
    };
    for (const type of ACTIVITY_EVENTS) {
      window.addEventListener(type, onActivity, { passive: true });
    }
    // `scroll` does not bubble; capture it so scrolling any pane counts as activity.
    window.addEventListener('scroll', onActivity, { passive: true, capture: true });
    return () => {
      for (const type of ACTIVITY_EVENTS) {
        window.removeEventListener(type, onActivity);
      }
      window.removeEventListener('scroll', onActivity, true);
    };
  }, [phase]);

  async function unlock(password: string): Promise<string | null> {
    const result = await window.vaultApi.unlock(password);
    if (!result.ok) {
      return result.error === 'wrong-password'
        ? 'Incorrect master password.'
        : friendlyError(result.error);
    }
    setEntries(result.data.entries);
    setSettings(result.data.settings);
    setLockReason(null);
    setPhase('unlocked');
    return null;
  }

  async function create(password: string): Promise<string | null> {
    const result = await window.vaultApi.create(password);
    if (!result.ok) return friendlyError(result.error);
    setEntries(result.data.entries);
    setSettings(result.data.settings);
    setLockReason(null);
    setPhase('unlocked');
    notify('Vault created');
    return null;
  }

  async function lock() {
    await window.vaultApi.lock();
  }

  async function restoreBackup(): Promise<string | null> {
    const result = await window.vaultApi.restoreBackup();
    if (!result.ok) return friendlyError(result.error);
    const status = await window.vaultApi.status();
    if (status.ok) setHasBackup(status.data.hasBackup);
    setEntries([]);
    setSettings(DEFAULT_SETTINGS);
    setLockReason(null);
    setPhase('locked');
    notify('Backup restored — unlock with the master password for that backup.');
    return null;
  }

  let screen: ReactNode;
  if (phase === 'loading') {
    screen = (
      <div className="splash">
        <LogoMark size={44} />
        <span className="splash-word">Secure Vault</span>
      </div>
    );
  } else if (phase === 'setup') {
    screen = (
      <AuthScreen
        mode="setup"
        hasBackup={hasBackup}
        onRestoreBackup={restoreBackup}
        onSubmit={create}
      />
    );
  } else if (phase === 'locked') {
    screen = (
      <AuthScreen
        mode="unlock"
        reason={lockReason}
        hasBackup={hasBackup}
        onRestoreBackup={restoreBackup}
        onSubmit={unlock}
      />
    );
  } else {
    screen = (
      <VaultView
        entries={entries}
        settings={settings}
        onEntries={setEntries}
        onSettings={setSettings}
        onLock={lock}
        notify={notify}
      />
    );
  }

  return (
    <div className="window">
      <TitleBar showLock={phase === 'unlocked'} onLock={lock} />
      <div className="window-body">{screen}</div>
      {toast && <div className="toast">{toast.message}</div>}
    </div>
  );
}
