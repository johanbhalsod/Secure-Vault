import { useMemo } from 'react';
import { Icon } from './Icons';
import { analyzeHealth } from '../lib/health';
import type { Entry } from '../types';

interface Props {
  entries: Entry[];
  onSelect: (id: string) => void;
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: 'ok' | 'warn' | 'danger';
}) {
  return (
    <div className={`stat ${tone ? `tone-${tone}` : ''}`}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}

function EntryRow({
  entry,
  onSelect,
  hint,
}: {
  entry: Entry;
  onSelect: (id: string) => void;
  hint?: string;
}) {
  return (
    <button type="button" className="health-row" onClick={() => onSelect(entry.id)}>
      <span className="monogram small">{(entry.title[0] ?? '?').toUpperCase()}</span>
      <span className="health-row-text">
        <span className="health-row-title">{entry.title}</span>
        <span className="health-row-sub">{hint ?? (entry.username || entry.url || '—')}</span>
      </span>
      <span className="health-row-arrow">
        <Icon name="chevron" size={15} />
      </span>
    </button>
  );
}

export function HealthView({ entries, onSelect }: Props) {
  const report = useMemo(() => analyzeHealth(entries), [entries]);
  const issues = report.issues;

  return (
    <div className="health">
      <header className="content-head">
        <p className="eyebrow">Security report</p>
        <h1>Password health</h1>
        <p className="sub">
          Weak, reused, aging, and missing passwords across your vault.
        </p>
      </header>

      <div className="stat-strip">
        <Stat label="Entries" value={report.total} />
        <Stat label="Healthy" value={report.healthy} tone="ok" />
        <Stat
          label="Weak"
          value={report.weak.length}
          tone={report.weak.length ? 'danger' : undefined}
        />
        <Stat
          label="Reused"
          value={report.reusedCount}
          tone={report.reusedCount ? 'warn' : undefined}
        />
        <Stat
          label="Over a year old"
          value={report.old.length}
          tone={report.old.length ? 'warn' : undefined}
        />
      </div>

      {issues === 0 ? (
        <div className="empty-detail small">
          <Icon name="check" size={34} />
          <h2 className="empty-title">All clear</h2>
          <p className="empty-sub">No weak, reused, aging, or missing passwords found.</p>
        </div>
      ) : (
        <>
          {report.weak.length > 0 && (
            <section className="health-section">
              <h3>Weak passwords</h3>
              {report.weak.map((entry) => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  onSelect={onSelect}
                  hint="Easy to guess — replace it"
                />
              ))}
            </section>
          )}

          {report.reused.length > 0 && (
            <section className="health-section">
              <h3>Reused passwords</h3>
              {report.reused.map((group, index) => (
                <div key={index} className="reused-group">
                  <div className="reused-head">Used by {group.entries.length} entries</div>
                  {group.entries.map((entry) => (
                    <EntryRow key={entry.id} entry={entry} onSelect={onSelect} />
                  ))}
                </div>
              ))}
            </section>
          )}

          {report.old.length > 0 && (
            <section className="health-section">
              <h3>Over a year old</h3>
              {report.old.map((entry) => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  onSelect={onSelect}
                  hint="Consider rotating this password"
                />
              ))}
            </section>
          )}

          {report.empty.length > 0 && (
            <section className="health-section">
              <h3>No password saved</h3>
              {report.empty.map((entry) => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  onSelect={onSelect}
                  hint="Add a password to count this entry as healthy"
                />
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
