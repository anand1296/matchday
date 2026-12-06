/** Matchday mark: a bracket with a ball at the end. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Matchday logo">
      <defs>
        <linearGradient id="md-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#10b981" />
          <stop offset="1" stopColor="#4f46e5" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#md-g)" />
      <path d="M14 18h12v10H14M14 46h12V36H14M26 23h8v18h-8M34 32h8" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="49" cy="32" r="6" fill="#fff" />
    </svg>
  );
}
