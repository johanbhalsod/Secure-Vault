import { useMemo, useState } from 'react';
import { Icon } from './Icons';
import { Modal } from './Modal';
import { StrengthMeter } from './StrengthMeter';
import {
  DEFAULT_PASSPHRASE_OPTIONS,
  DEFAULT_PASSWORD_OPTIONS,
  MAX_PASSPHRASE_WORDS,
  MIN_PASSPHRASE_WORDS,
  PASSPHRASE_BITS_PER_WORD,
  effectivePassphraseWords,
  generatePassphrase,
  generatePassword,
  passphraseEntropyBits,
  type PasswordOptions,
  type PassphraseOptions,
} from '../lib/pwgen';
import type { Strength } from '../lib/strength';

interface Props {
  onClose: () => void;
  onUse?: (value: string) => void;
  onCopy: (value: string) => void;
}

export function Generator({ onClose, onUse, onCopy }: Props) {
  const [tab, setTab] = useState<'password' | 'passphrase'>('password');
  const [options, setOptions] = useState<PasswordOptions>(DEFAULT_PASSWORD_OPTIONS);
  const [passOptions, setPassOptions] = useState<PassphraseOptions>(DEFAULT_PASSPHRASE_OPTIONS);
  const [seed, setSeed] = useState(0);

  const value = useMemo(
    () => (tab === 'password' ? generatePassword(options) : generatePassphrase(passOptions)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, options, passOptions, seed],
  );

  // zxcvbn is tuned for human-chosen passwords and mislabels random word sequences, so show
  // the generator's real entropy for passphrases instead.
  const passphraseStrength = useMemo<Strength | undefined>(() => {
    if (tab !== 'passphrase') return undefined;
    const words = effectivePassphraseWords(passOptions.words);
    const bits = passphraseEntropyBits(words);
    const score: Strength['score'] =
      bits >= 75 ? 4 : bits >= 60 ? 3 : bits >= 45 ? 2 : bits >= 30 ? 1 : 0;
    return {
      score,
      label: `${bits.toFixed(1)} bits of entropy (${words} words × ${PASSPHRASE_BITS_PER_WORD.toFixed(1)} bits)`,
      warning: '',
    };
  }, [tab, passOptions.words]);

  function toggle(key: 'lower' | 'upper' | 'digits' | 'symbols') {
    setOptions((current) => ({ ...current, [key]: !current[key] }));
  }

  return (
    <Modal title="Password generator" onClose={onClose}>
      <div className="tabs" role="tablist" aria-label="Generator type">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'password'}
          className={`tab ${tab === 'password' ? 'active' : ''}`}
          onClick={() => setTab('password')}
        >
          Random password
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'passphrase'}
          className={`tab ${tab === 'passphrase' ? 'active' : ''}`}
          onClick={() => setTab('passphrase')}
        >
          Passphrase
        </button>
      </div>

      <div className="generator-output">
        <code>{value}</code>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setSeed((s) => s + 1)}
          title="Regenerate"
        >
          <Icon name="refresh" size={16} />
        </button>
      </div>
      <StrengthMeter password={value} strength={passphraseStrength} />

      {tab === 'password' ? (
        <div className="generator-controls">
          <label className="range-row">
            <span>Length</span>
            <input
              type="range"
              min={8}
              max={64}
              value={options.length}
              onChange={(event) => setOptions({ ...options, length: Number(event.target.value) })}
            />
            <span className="range-value">{options.length}</span>
          </label>
          <div className="checkbox-grid">
            {(
              [
                ['lower', 'Lowercase (a-z)'],
                ['upper', 'Uppercase (A-Z)'],
                ['digits', 'Digits (2-9)'],
                ['symbols', 'Symbols (!@#$)'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="checkbox">
                <input type="checkbox" checked={options[key]} onChange={() => toggle(key)} />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>
      ) : (
        <div className="generator-controls">
          <label className="range-row">
            <span>Words</span>
            <input
              type="range"
              min={MIN_PASSPHRASE_WORDS}
              max={MAX_PASSPHRASE_WORDS}
              value={passOptions.words}
              onChange={(event) =>
                setPassOptions({ ...passOptions, words: Number(event.target.value) })
              }
            />
            <span className="range-value">{passOptions.words}</span>
          </label>
          <label className="range-row">
            <span>Separator</span>
            <select
              className="input small"
              value={passOptions.separator}
              onChange={(event) => setPassOptions({ ...passOptions, separator: event.target.value })}
            >
              <option value="-">hyphen (-)</option>
              <option value=" ">space</option>
              <option value=".">dot (.)</option>
              <option value="_">underscore (_)</option>
            </select>
          </label>
        </div>
      )}

      <div className="modal-actions">
        <button type="button" className="btn" onClick={() => onCopy(value)}>
          <Icon name="copy" size={15} /> Copy
        </button>
        {onUse && (
          <button type="button" className="btn primary" onClick={() => onUse(value)}>
            <Icon name="check" size={15} /> Use this password
          </button>
        )}
      </div>
    </Modal>
  );
}
