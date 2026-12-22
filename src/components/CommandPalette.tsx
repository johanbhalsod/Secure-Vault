import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon, type IconName } from './Icons';
import type { Entry } from '../types';

export interface PaletteAction {
  id: string;
  label: string;
  detail?: string;
  shortcut?: string;
  icon: IconName;
  run: () => void;
}

interface Props {
  entries: Entry[];
  actions: PaletteAction[];
  onClose: () => void;
  onSelectEntry: (id: string) => void;
}

type Row = { kind: 'action'; action: PaletteAction } | { kind: 'entry'; entry: Entry };

/** Lower is better: label prefix, label substring, then description. -1 means no match. */
function actionScore(action: PaletteAction, q: string): number {
  if (!q) return 0;
  const label = action.label.toLowerCase();
  if (label.startsWith(q)) return 0;
  if (label.includes(q)) return 1;
  if ((action.detail ?? '').toLowerCase().includes(q)) return 2;
  return -1;
}

/** Lower is better: title prefix, title substring, then secondary fields. -1 means no match. */
function entryScore(entry: Entry, q: string): number {
  if (!q) return 0;
  const title = entry.title.toLowerCase();
  if (title.startsWith(q)) return 0;
  if (title.includes(q)) return 1;
  const secondary = [entry.username, entry.url, ...entry.tags].map((value) => value.toLowerCase());
  if (secondary.some((value) => value.includes(q))) return 2;
  return -1;
}

export function CommandPalette({ entries, actions, onClose, onSelectEntry }: Props) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const q = query.trim().toLowerCase();

  const filteredActions = useMemo(
    () =>
      actions
        .map((action) => ({ action, score: actionScore(action, q) }))
        .filter((item) => item.score >= 0)
        .sort((a, b) => a.score - b.score)
        .map((item) => item.action),
    [actions, q],
  );

  const filteredEntries = useMemo(() => {
    const matched = entries
      .map((entry) => ({ entry, score: entryScore(entry, q) }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => a.score - b.score || a.entry.title.localeCompare(b.entry.title));
    return matched.slice(0, q ? 8 : 6).map((item) => item.entry);
  }, [entries, q]);

  const rows = useMemo<Row[]>(
    () => [
      ...filteredActions.map((action): Row => ({ kind: 'action', action })),
      ...filteredEntries.map((entry): Row => ({ kind: 'entry', entry })),
    ],
    [filteredActions, filteredEntries],
  );

  useEffect(() => {
    setActive(0);
  }, [q]);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-row-index="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function runRow(row: Row) {
    onClose();
    if (row.kind === 'action') row.action.run();
    else onSelectEntry(row.entry.id);
  }

  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => (rows.length ? (index + 1) % rows.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => (rows.length ? (index - 1 + rows.length) % rows.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const row = rows[active];
      if (row) runRow(row);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  }

  const actionCount = filteredActions.length;

  return (
    <div
      className="palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-input-wrap">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            className="palette-input"
            placeholder="Search entries or type a command…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onInputKeyDown}
            spellCheck={false}
            aria-label="Search vault and commands"
          />
          <kbd>Esc</kbd>
        </div>

        <div className="palette-list" ref={listRef}>
          {rows.length === 0 && <div className="palette-empty">No results for “{query}”</div>}

          {actionCount > 0 && <div className="palette-section">Actions</div>}
          {filteredActions.map((action, index) => (
            <button
              key={action.id}
              type="button"
              data-row-index={index}
              className={`palette-item ${active === index ? 'active' : ''}`}
              onMouseMove={() => setActive(index)}
              onClick={() => runRow({ kind: 'action', action })}
            >
              <span className="palette-item-icon">
                <Icon name={action.icon} size={15} />
              </span>
              <span className="palette-item-text">
                <span className="palette-item-title">{action.label}</span>
                {action.detail && <span className="palette-item-sub">{action.detail}</span>}
              </span>
              {action.shortcut && <kbd>{action.shortcut}</kbd>}
            </button>
          ))}

          {filteredEntries.length > 0 && <div className="palette-section">Entries</div>}
          {filteredEntries.map((entry, i) => {
            const index = actionCount + i;
            return (
              <button
                key={entry.id}
                type="button"
                data-row-index={index}
                className={`palette-item ${active === index ? 'active' : ''}`}
                onMouseMove={() => setActive(index)}
                onClick={() => runRow({ kind: 'entry', entry })}
              >
                <span className="palette-item-icon monogram-mini">
                  {(entry.title.trim()[0] ?? '?').toUpperCase()}
                </span>
                <span className="palette-item-text">
                  <span className="palette-item-title">{entry.title}</span>
                  <span className="palette-item-sub">{entry.username || entry.url || '—'}</span>
                </span>
                <Icon name="chevron" size={14} />
              </button>
            );
          })}
        </div>

        <div className="palette-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> navigate
          </span>
          <span>
            <kbd>Enter</kbd> select
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}
