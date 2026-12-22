import { Icon } from './Icons';
import { LogoMark } from './Logo';

interface Props {
  showLock?: boolean;
  onLock?: () => void;
}

/**
 * Custom window title bar. The region is draggable; native window controls are drawn by
 * Electron's titleBarOverlay on the right (the CSS reserves space for them).
 */
export function TitleBar({ showLock, onLock }: Props) {
  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <LogoMark size={18} />
        <span className="titlebar-word">Secure Vault</span>
      </div>
      <div className="titlebar-spacer" />
      {showLock && (
        <button
          type="button"
          className="titlebar-action"
          onClick={onLock}
          title="Lock vault (Ctrl+L)"
        >
          <Icon name="lock" size={13} />
          <span>Lock</span>
        </button>
      )}
    </header>
  );
}
