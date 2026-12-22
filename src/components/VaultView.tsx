import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CommandPalette, type PaletteAction } from './CommandPalette';
import { Icon } from './Icons';
import { LogoMark } from './Logo';
import { EntryDetail } from './EntryDetail';
import { EntryEditor } from './EntryEditor';
import { Generator } from './Generator';
import { HealthView } from './HealthView';
import { SettingsModal } from './SettingsModal';
import { analyzeHealth } from '../lib/health';
import { friendlyError } from '../lib/errors';
import type { Entry, EntryInput, Settings } from '../types';

interface Props {
  entries: Entry[];
  settings: Settings;
  onEntries: (entries: Entry[]) => void;
  onSettings: (settings: Settings) => void;
  onLock: () => void;
  notify: (message: string) => void;
}

type View = 'all' | 'favorites' | 'health';
type Mode = { kind: 'view' } | { kind: 'new' } | { kind: 'edit'; entry: Entry };

export function VaultView({ entries, settings, onEntries, onSettings, onLock, notify }: Props) {
  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const [editorDirty, setEditorDirty] = useState(false);
  const [editorNonce, setEditorNonce] = useState(0);
  const [showGenerator, setShowGenerator] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const filterRef = useRef<HTMLInputElement>(null);
  const entriesRef = useRef(entries);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  const applyEntries = useCallback(
    (next: Entry[]) => {
      entriesRef.current = next;
      onEntries(next);
    },
    [onEntries],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((entry) => (view === 'favorites' ? entry.favorite : true))
      .filter(
        (entry) =>
          !q ||
          [entry.title, entry.username, entry.url, ...entry.tags].some((value) =>
            value.toLowerCase().includes(q),
          ),
      )
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [entries, query, view]);

  const groups = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const entry of filtered) {
      const first = (entry.title.trim()[0] ?? '#').toUpperCase();
      const letter = /[A-Z]/.test(first) ? first : '#';
      const list = map.get(letter);
      if (list) list.push(entry);
      else map.set(letter, [entry]);
    }
    return [...map.entries()];
  }, [filtered]);

  const selected = entries.find((entry) => entry.id === selectedId) ?? null;
  const favoritesCount = entries.filter((entry) => entry.favorite).length;
  const issueCount = useMemo(() => analyzeHealth(entries).issues, [entries]);

  useEffect(() => {
    if (!selectedId || view === 'health') return;
    document
      .querySelector(`[data-entry-id="${CSS.escape(selectedId)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [selectedId, view]);

  const copy = useCallback(
    async (text: string, sensitive: boolean, label: string) => {
      if (!text) return;
      const result = await window.vaultApi.copy(text, sensitive);
      if (result.ok) notify(`Copied ${label}`);
    },
    [notify],
  );

  // --- Unsaved-edit guards -------------------------------------------------

  const confirmDiscard = useCallback((): boolean => {
    if (mode.kind === 'view' || !editorDirty) return true;
    return window.confirm('Discard your unsaved changes?');
  }, [editorDirty, mode.kind]);

  const closeEditor = useCallback(() => {
    if (mode.kind === 'view') return;
    if (!confirmDiscard()) return;
    setEditorDirty(false);
    setMode({ kind: 'view' });
  }, [confirmDiscard, mode.kind]);

  const startNew = useCallback(() => {
    if (!confirmDiscard()) return;
    setEditorDirty(false);
    setEditorNonce((nonce) => nonce + 1);
    setView('all');
    setMode({ kind: 'new' });
  }, [confirmDiscard]);

  const startEdit = useCallback(
    (entry: Entry) => {
      if (!confirmDiscard()) return;
      setEditorDirty(false);
      setEditorNonce((nonce) => nonce + 1);
      setMode({ kind: 'edit', entry });
    },
    [confirmDiscard],
  );

  const switchView = useCallback(
    (next: View) => {
      if (!confirmDiscard()) return;
      setEditorDirty(false);
      setView(next);
      setMode({ kind: 'view' });
    },
    [confirmDiscard],
  );

  const closePalette = useCallback(() => setShowPalette(false), []);

  const openEntry = useCallback(
    (id: string) => {
      if (!confirmDiscard()) return;
      setEditorDirty(false);
      setSelectedId(id);
      setView('all');
      setQuery('');
      setMode({ kind: 'view' });
    },
    [confirmDiscard],
  );

  const selectRow = useCallback(
    (id: string) => {
      if (!confirmDiscard()) return;
      setEditorDirty(false);
      setSelectedId(id);
      setMode({ kind: 'view' });
    },
    [confirmDiscard],
  );

  async function saveEntry(input: EntryInput) {
    if (mode.kind === 'edit') {
      const result = await window.vaultApi.updateEntry(mode.entry.id, input);
      if (!result.ok) throw new Error(friendlyError(result.error));
      applyEntries(
        entriesRef.current.map((entry) => (entry.id === result.data.id ? result.data : entry)),
      );
      setSelectedId(result.data.id);
    } else {
      const result = await window.vaultApi.addEntry(input);
      if (!result.ok) throw new Error(friendlyError(result.error));
      applyEntries([...entriesRef.current, result.data]);
      setSelectedId(result.data.id);
    }
    setEditorDirty(false);
    setMode({ kind: 'view' });
    notify('Entry saved');
  }

  async function deleteEntry(entry: Entry) {
    if (!window.confirm(`Delete "${entry.title}"? This cannot be undone.`)) return;
    const result = await window.vaultApi.deleteEntry(entry.id);
    if (!result.ok) {
      notify(friendlyError(result.error));
      return;
    }
    applyEntries(entriesRef.current.filter((item) => item.id !== entry.id));
    setSelectedId(null);
    notify('Entry deleted');
  }

  async function toggleFavorite(id: string) {
    const current = entriesRef.current.find((entry) => entry.id === id);
    if (!current) return;
    const previousFavorite = current.favorite;
    const nextFavorite = !previousFavorite;
    // Optimistic update keyed off the latest local state, so rapid double-clicks toggle
    // correctly instead of both sending the same stale value.
    applyEntries(
      entriesRef.current.map((entry) =>
        entry.id === id ? { ...entry, favorite: nextFavorite } : entry,
      ),
    );
    const result = await window.vaultApi.updateEntry(id, { favorite: nextFavorite });
    if (!result.ok) {
      applyEntries(
        entriesRef.current.map((entry) =>
          entry.id === id && entry.favorite === nextFavorite
            ? { ...entry, favorite: previousFavorite }
            : entry,
        ),
      );
      notify(friendlyError(result.error));
      return;
    }
    applyEntries(
      entriesRef.current.map((entry) => {
        if (entry.id !== id) return entry;
        // Keep a newer local toggle if the user clicked again while this request was in flight.
        return entry.favorite === result.data.favorite
          ? result.data
          : { ...result.data, favorite: entry.favorite };
      }),
    );
  }

  const exportBackup = useCallback(async () => {
    const result = await window.vaultApi.exportBackup();
    if (result.ok) notify('Encrypted backup exported');
    else if (result.error !== 'canceled') notify(friendlyError(result.error));
  }, [notify]);

  const paletteActions = useMemo<PaletteAction[]>(
    () => [
      {
        id: 'new',
        label: 'New entry',
        detail: 'Create a new vault entry',
        shortcut: 'Ctrl N',
        icon: 'plus',
        run: startNew,
      },
      {
        id: 'generator',
        label: 'Open generator',
        detail: 'Create a strong password or passphrase',
        shortcut: 'Ctrl G',
        icon: 'refresh',
        run: () => setShowGenerator(true),
      },
      {
        id: 'health',
        label: 'Password health',
        detail: 'Find weak, reused, and aging passwords',
        icon: 'alert',
        run: () => switchView('health'),
      },
      {
        id: 'favorites',
        label: 'Go to favorites',
        icon: 'heart',
        run: () => switchView('favorites'),
      },
      {
        id: 'all',
        label: 'Go to all items',
        icon: 'key',
        run: () => switchView('all'),
      },
      {
        id: 'export',
        label: 'Export encrypted backup',
        detail: 'Save a copy of the encrypted vault file',
        icon: 'download',
        run: () => {
          void exportBackup();
        },
      },
      {
        id: 'settings',
        label: 'Settings',
        detail: 'Auto-lock, clipboard, backup, master password',
        shortcut: 'Ctrl ,',
        icon: 'gear',
        run: () => setShowSettings(true),
      },
      {
        id: 'lock',
        label: 'Lock vault',
        shortcut: 'Ctrl L',
        icon: 'lock',
        run: onLock,
      },
    ],
    [exportBackup, onLock, startNew, switchView],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (mod && key === 'k') {
        event.preventDefault();
        setShowGenerator(false);
        setShowSettings(false);
        setShowPalette(true);
        return;
      }
      if (showPalette) return;
      if (showGenerator || showSettings) return;

      if (event.key === 'Escape') {
        if (mode.kind !== 'view') {
          closeEditor();
          return;
        }
        if (target === filterRef.current && query) {
          setQuery('');
          return;
        }
        return;
      }

      if (mod && key === 'l') {
        event.preventDefault();
        onLock();
        return;
      }
      if (mod && key === 'n') {
        event.preventDefault();
        startNew();
        return;
      }
      if (mod && key === 'f') {
        event.preventDefault();
        setView((current) => (current === 'health' ? 'all' : current));
        requestAnimationFrame(() => {
          filterRef.current?.focus();
          filterRef.current?.select();
        });
        return;
      }
      if (mod && key === 'g') {
        event.preventDefault();
        setShowGenerator(true);
        return;
      }
      if (mod && event.key === ',') {
        event.preventDefault();
        setShowSettings(true);
        return;
      }
      if (mod && event.shiftKey && key === 'c') {
        if (selected && mode.kind === 'view' && !typing) {
          event.preventDefault();
          void copy(selected.password, true, 'password');
        }
        return;
      }
      if (mod && key === 'b') {
        if (selected && mode.kind === 'view' && !typing) {
          event.preventDefault();
          void copy(selected.username, false, 'username');
        }
        return;
      }
      if (mod && key === 'e') {
        if (selected && mode.kind === 'view' && !typing) {
          event.preventDefault();
          startEdit(selected);
        }
        return;
      }
      if (
        mode.kind === 'view' &&
        view !== 'health' &&
        !typing &&
        !mod &&
        (event.key === 'ArrowDown' || event.key === 'ArrowUp')
      ) {
        if (filtered.length === 0) return;
        event.preventDefault();
        const index = filtered.findIndex((entry) => entry.id === selectedId);
        let next: number;
        if (index === -1) next = event.key === 'ArrowDown' ? 0 : filtered.length - 1;
        else
          next = Math.min(
            filtered.length - 1,
            Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)),
          );
        setSelectedId(filtered[next].id);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    closeEditor,
    copy,
    filtered,
    mode.kind,
    onLock,
    query,
    selected,
    selectedId,
    showGenerator,
    showPalette,
    showSettings,
    startEdit,
    startNew,
    view,
  ]);

  return (
    <div className="vault">
      <header className="toolbar">
        <nav className="toolbar-tabs" aria-label="Views">
          <button
            type="button"
            className={`toolbar-tab ${view === 'all' ? 'active' : ''}`}
            onClick={() => switchView('all')}
          >
            All Items <span className="count">{entries.length}</span>
          </button>
          <button
            type="button"
            className={`toolbar-tab ${view === 'favorites' ? 'active' : ''}`}
            onClick={() => switchView('favorites')}
          >
            Favorites <span className="count">{favoritesCount}</span>
          </button>
          <button
            type="button"
            className={`toolbar-tab ${view === 'health' ? 'active' : ''}`}
            onClick={() => switchView('health')}
          >
            Health {issueCount > 0 && <span className="count warn">{issueCount}</span>}
          </button>
        </nav>

        <div className="toolbar-spacer" />

        {view !== 'health' && (
          <div className="toolbar-filter">
            <Icon name="search" size={14} />
            <input
              ref={filterRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter"
              aria-label="Filter entries"
              spellCheck={false}
            />
            <kbd>Ctrl F</kbd>
          </div>
        )}

        <div className="toolbar-actions">
          <button
            type="button"
            className="icon-btn"
            title="Generator (Ctrl+G)"
            onClick={() => setShowGenerator(true)}
          >
            <Icon name="refresh" />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Settings (Ctrl+,)"
            onClick={() => setShowSettings(true)}
          >
            <Icon name="gear" />
          </button>
          <button
            type="button"
            className="btn primary small"
            title="New entry (Ctrl+N)"
            onClick={startNew}
          >
            <Icon name="plus" size={15} />
            <span>New Entry</span>
          </button>
        </div>
      </header>

      {view === 'health' ? (
        <main className="content">
          <HealthView entries={entries} onSelect={openEntry} />
        </main>
      ) : (
        <div className="panes">
          <section className="list-pane" aria-label="Entries">
            <div className="list-scroll">
              {groups.length === 0 && (
                <div className="empty-list">{query ? 'No matches' : 'No entries yet'}</div>
              )}
              {groups.map(([letter, items]) => (
                <div key={letter} className="list-group">
                  <div className="list-letter">{letter}</div>
                  {items.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      data-entry-id={entry.id}
                      className={`entry-row ${
                        selectedId === entry.id && mode.kind === 'view' ? 'active' : ''
                      }`}
                      onClick={() => selectRow(entry.id)}
                    >
                      <span className="monogram">
                        {(entry.title.trim()[0] ?? '?').toUpperCase()}
                      </span>
                      <span className="entry-row-text">
                        <span className="entry-row-title">{entry.title}</span>
                        <span className="entry-row-sub">{entry.username || entry.url || '—'}</span>
                      </span>
                      {entry.favorite && (
                        <span className="fav">
                          <Icon name="heart" size={12} filled />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="list-foot">
              {filtered.length} of {entries.length} items
            </div>
          </section>

          <main className="content">
            {mode.kind === 'new' ? (
              <EntryEditor
                key={`new-${editorNonce}`}
                entry={null}
                onSave={saveEntry}
                onCancel={closeEditor}
                onCopy={copy}
                onDirtyChange={setEditorDirty}
              />
            ) : mode.kind === 'edit' ? (
              <EntryEditor
                key={`edit-${mode.entry.id}-${editorNonce}`}
                entry={mode.entry}
                onSave={saveEntry}
                onCancel={closeEditor}
                onCopy={copy}
                onDirtyChange={setEditorDirty}
              />
            ) : selected ? (
              <EntryDetail
                key={selected.id}
                entry={selected}
                onEdit={() => startEdit(selected)}
                onDelete={() => deleteEntry(selected)}
                onToggleFavorite={() => toggleFavorite(selected.id)}
                onCopy={copy}
              />
            ) : (
              <div className="empty-detail">
                <LogoMark size={36} />
                <p className="empty-title">Nothing selected</p>
                <p className="empty-sub">
                  Pick an entry from the index, or press <kbd>Ctrl</kbd> <kbd>N</kbd> to create one.
                </p>
                <button type="button" className="btn primary small" onClick={startNew}>
                  <Icon name="plus" size={14} /> New Entry
                </button>
              </div>
            )}
          </main>
        </div>
      )}

      {showGenerator && (
        <Generator
          onClose={() => setShowGenerator(false)}
          onCopy={(value) => copy(value, true, 'password')}
        />
      )}
      {showSettings && (
        <SettingsModal
          settings={settings}
          onSettings={onSettings}
          onClose={() => setShowSettings(false)}
          notify={notify}
        />
      )}
      {showPalette && (
        <CommandPalette
          entries={entries}
          actions={paletteActions}
          onClose={closePalette}
          onSelectEntry={openEntry}
        />
      )}
    </div>
  );
}
