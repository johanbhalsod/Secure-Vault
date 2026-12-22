import { useEffect, useState, type FormEvent } from 'react';
import { Icon } from './Icons';
import { StrengthMeter } from './StrengthMeter';
import { Generator } from './Generator';
import type { Entry, EntryInput } from '../types';

interface Props {
  entry: Entry | null;
  onSave: (input: EntryInput) => Promise<void>;
  onCancel: () => void;
  onCopy: (text: string, sensitive: boolean, label: string) => void;
  /** Reports whether the form differs from its initial values (unsaved edits). */
  onDirtyChange?: (dirty: boolean) => void;
}

export function EntryEditor({ entry, onSave, onCancel, onCopy, onDirtyChange }: Props) {
  const initial = {
    title: entry?.title ?? '',
    username: entry?.username ?? '',
    password: entry?.password ?? '',
    url: entry?.url ?? '',
    notes: entry?.notes ?? '',
    tags: (entry?.tags ?? []).join(', '),
    favorite: entry?.favorite ?? false,
  };
  const [title, setTitle] = useState(initial.title);
  const [username, setUsername] = useState(initial.username);
  const [password, setPassword] = useState(initial.password);
  const [url, setUrl] = useState(initial.url);
  const [notes, setNotes] = useState(initial.notes);
  const [tags, setTags] = useState(initial.tags);
  const [favorite, setFavorite] = useState(initial.favorite);
  const [showPassword, setShowPassword] = useState(false);
  const [showGenerator, setShowGenerator] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty =
    title !== initial.title ||
    username !== initial.username ||
    password !== initial.password ||
    url !== initial.url ||
    notes !== initial.notes ||
    tags !== initial.tags ||
    favorite !== initial.favorite;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave({
        title: title.trim() || 'Untitled',
        username,
        password,
        url,
        notes,
        tags: tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        favorite,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this entry.');
      setSaving(false);
    }
  }

  return (
    <div className="detail editor">
      <header className="detail-head">
        <div className="detail-title">
          <p className="eyebrow">{entry ? 'Edit entry' : 'New entry'}</p>
          <h2>{title.trim() || 'Untitled entry'}</h2>
        </div>
        <div className="detail-actions">
          <button
            type="button"
            className={`icon-btn ${favorite ? 'active' : ''}`}
            onClick={() => setFavorite((value) => !value)}
            title="Favorite"
            aria-pressed={favorite}
          >
            <Icon name="heart" filled={favorite} />
          </button>
        </div>
      </header>

      <form onSubmit={submit} className="editor-form">
        <div className="editor-row editor-row-title">
          <label className="field-label" htmlFor="entry-title">
            Title
          </label>
          <input
            id="entry-title"
            className="input title-input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. GitHub, Bank, Email"
            autoFocus
            spellCheck={false}
          />
        </div>

        <div className="editor-row">
          <label className="field-label" htmlFor="entry-username">
            Username
          </label>
          <input
            id="entry-username"
            className="input"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="you@example.com"
            spellCheck={false}
          />
        </div>

        <div className="editor-row">
          <label className="field-label" htmlFor="entry-password">
            Password
          </label>
          <div className="editor-control">
            <div className="input-wrap">
              <input
                id="entry-password"
                className="input mono"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Password"
                autoComplete="off"
                spellCheck={false}
              />
              <div className="input-actions">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setShowPassword((value) => !value)}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  <Icon name={showPassword ? 'eyeOff' : 'eye'} size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setShowGenerator(true)}
                  title="Generate password"
                >
                  <Icon name="refresh" size={15} />
                </button>
              </div>
            </div>
            {password && <StrengthMeter password={password} />}
          </div>
        </div>

        <div className="editor-row">
          <label className="field-label" htmlFor="entry-url">
            Website
          </label>
          <input
            id="entry-url"
            className="input"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="example.com"
            spellCheck={false}
          />
        </div>

        <div className="editor-row">
          <label className="field-label" htmlFor="entry-tags">
            Tags
          </label>
          <input
            id="entry-tags"
            className="input"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="work, personal, finance"
          />
        </div>

        <div className="editor-row">
          <label className="field-label" htmlFor="entry-notes">
            Notes
          </label>
          <textarea
            id="entry-notes"
            className="input textarea"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Recovery codes, security questions, anything else…"
            rows={4}
          />
        </div>

        {error && <div className="form-error">{error}</div>}

        <div className="editor-actions">
          <span className="editor-hint">
            <kbd>Esc</kbd> to cancel
            {dirty ? ' · unsaved changes' : ''}
          </span>
          <div className="editor-buttons">
            <button type="button" className="btn" onClick={onCancel} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save entry'}
            </button>
          </div>
        </div>
      </form>

      {showGenerator && (
        <Generator
          onClose={() => setShowGenerator(false)}
          onCopy={(value) => onCopy(value, true, 'password')}
          onUse={(value) => {
            setPassword(value);
            setShowPassword(true);
            setShowGenerator(false);
          }}
        />
      )}
    </div>
  );
}
