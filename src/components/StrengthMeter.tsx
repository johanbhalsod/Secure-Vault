import { measureStrength, type Strength } from '../lib/strength';

export function StrengthMeter({
  password,
  showLabel = true,
  strength,
}: {
  password: string;
  showLabel?: boolean;
  /** Optional assessment to display instead of zxcvbn (e.g. real passphrase entropy). */
  strength?: Strength;
}) {
  const assessed = strength ?? measureStrength(password);
  return (
    <div className="strength">
      <div className="strength-bars" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className={i <= assessed.score && password ? `on s${assessed.score}` : ''} />
        ))}
      </div>
      {showLabel && (
        <span className={`strength-label ${password ? `s${assessed.score}` : ''}`}>
          {password ? assessed.label : 'Enter a password'}
          {password && assessed.warning ? ` — ${assessed.warning}` : ''}
        </span>
      )}
    </div>
  );
}
