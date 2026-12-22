import { useEffect, useState } from 'react';
import { Icon } from './Icons';
import type { Entry } from '../types';

interface Props {
  entry: Entry;
  onEdit: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
  onCopy: (text: string, sensitive: boolean, label: string) => void;
}

/** Fixed-width mask so the rendered dots never reveal the password's length. */
const PASSWORD_MASK = '••••••••••••';
const REVEAL_TIMEOUT_MS = 15_000;

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function EntryDetail({ entry, onEdit, onDelete, onToggleFavorite, onCopy }: Props) {
  const [revealed, setRevealed] = useState(false);

  // Revealed passwords hide again automatically on timeout, window blur, or tab hide.
  useEffect(() => {
    if (!revealed) return;
    const hide = () => setRevealed(false);
    const timer = setTimeout(hide, REVEAL_TIMEOUT_MS);
    const onVisibility = () => {
      if (document.hidden) hide();
    };
    window.addEventListener('blur', hide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('blur', hide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [revealed]);

  return (
    <article className="detail">
      <header className="detail-head">
        <div className="detail-title">
          <h2>{entry.title}</h2>
          {entry.url && <span className="detail-url">{entry.url}</span>}
        </div>
        <div className="detail-actions">
          <button
            type="button"
            className={`icon-btn ${entry.favorite ? 'active' : ''}`}
            onClick={onToggleFavorite}
            title="Favorite"
            aria-pressed={entry.favorite}
          >
            <Icon name="heart" filled={entry.favorite} />
          </button>
          <button type="button" className="icon-btn" onClick={onEdit} title="Edit entry">
            <Icon name="edit" />
          </button>
          <button type="button" className="icon-btn danger" onClick={onDelete} title="Delete entry">
            <Icon name="trash" />
          </button>
        </div>
      </header>

      <dl className="field-list">
        <div className="field">
          <dt className="field-label">Username</dt>
          <dd className="field-value">
            {entry.username || <span className="empty-value">—</span>}
          </dd>
          {entry.username && (
            <div className="field-actions">
              <button
                type="button"
                className="icon-btn"
                onClick={() => onCopy(entry.username, false, 'username')}
                title="Copy username"
              >
                <Icon name="copy" size={15} />
              </button>
            </div>
          )}
        </div>

        <div className="field">
          <dt className="field-label">Password</dt>
          <dd className={`field-value mono ${revealed ? '' : 'masked'}`}>
            {entry.password ? (
              revealed ? (
                entry.password
              ) : (
                PASSWORD_MASK
              )
            ) : (
              <span className="empty-value">—</span>
            )}
          </dd>
          {entry.password && (
            <div className="field-actions">
              <button
                type="button"
                className="icon-btn"
                onClick={() => setRevealed((value) => !value)}
                title={revealed ? 'Hide password' : 'Reveal password'}
                aria-pressed={revealed}
              >
                <Icon name={revealed ? 'eyeOff' : 'eye'} size={15} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => onCopy(entry.password, true, 'password')}
                title="Copy password"
              >
                <Icon name="copy" size={15} />
              </button>
            </div>
          )}
        </div>

        {entry.url && (
          <div className="field">
            <dt className="field-label">Website</dt>
            <dd className="field-value">{entry.url}</dd>
            <div className="field-actions">
              <button
                type="button"
                className="icon-btn"
                onClick={() => onCopy(entry.url, false, 'website')}
                title="Copy website"
              >
                <Icon name="copy" size={15} />
              </button>
            </div>
          </div>
        )}

        {entry.tags.length > 0 && (
          <div className="field">
            <dt className="field-label">Tags</dt>
            <dd className="tags-row">
              {entry.tags.map((tag) => (
                <span key={tag} className="tag">
                  {tag}
                </span>
              ))}
            </dd>
          </div>
        )}

        {entry.notes && (
          <div className="field field-block">
            <dt className="field-label">Notes</dt>
            <dd className="field-value field-notes">{entry.notes}</dd>
          </div>
        )}
      </dl>

      <footer className="detail-meta">
        <span>Created {formatDate(entry.createdAt)}</span>
        <span>Password changed {formatDate(entry.passwordUpdatedAt)}</span>
      </footer>
    </article>
  );
}
