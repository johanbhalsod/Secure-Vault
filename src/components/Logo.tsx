/** Brand mark: an oxblood wax seal with a cream keyhole. Matches build/icon.svg. */
export function LogoMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo-mark">
      <circle cx="32" cy="32" r="30.5" fill="var(--seal-bg)" />
      <circle
        cx="32"
        cy="32"
        r="26.5"
        fill="none"
        stroke="var(--seal-fg)"
        strokeOpacity="0.36"
        strokeWidth="1.1"
      />
      <circle cx="32" cy="26.5" r="7.1" fill="var(--seal-fg)" />
      <path
        d="M29.5 31.2h5L37 46.3a2.2 2.2 0 0 1-2.2 2.5h-5.6a2.2 2.2 0 0 1-2.2-2.5z"
        fill="var(--seal-fg)"
      />
    </svg>
  );
}
