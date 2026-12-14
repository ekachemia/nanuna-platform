/** The design's five line icons, copied from the reference snapshots. All decorative. */

export function Bloom({ className = "bloom" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <g fill="currentColor">
        {[0, 72, 144, 216, 288].map((deg) => (
          <ellipse key={deg} cx="12" cy="6.2" rx="3.1" ry="5" transform={`rotate(${deg} 12 12)`} />
        ))}
      </g>
    </svg>
  );
}

export function Arrow({ className, stroke = 1.5 }: { className?: string; stroke?: number }) {
  return (
    <svg className={className} viewBox="0 0 20 20" aria-hidden="true">
      <path d="M3 10h13M11 5l5 5-5 5" fill="none" stroke="currentColor" strokeWidth={stroke} />
    </svg>
  );
}

export function Plus() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path d="M10 3v14M3 10h14" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function Burger() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 9h18M3 15h18" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
