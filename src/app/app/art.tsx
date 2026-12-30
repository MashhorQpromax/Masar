/** A clear road that ends at the sun: nothing is waiting. Drawn for this screen. */
export function ClearRoad() {
  return (
    <svg className="fa-art" viewBox="0 0 320 190" role="img" aria-label="طريق خالٍ ينتهي عند الشمس">
      <circle cx="238" cy="62" r="44" fill="#fff6d9" />
      <circle className="fa-art-sun" cx="238" cy="62" r="24" fill="#ffc233" />
      <path d="M0 150c40-26 78-30 120-18s70 16 104 2 60-22 96-12v68H0z" fill="#dfe3e8" />
      <path d="M0 168c46-20 92-22 136-10s84 12 184-12v44H0z" fill="#fff" />
      <path className="fa-art-road" pathLength="1" d="M20 186c30-34 70-40 104-30s60 4 78-18 26-44 36-70" fill="none" stroke="#0f2a43" strokeWidth="13" strokeLinecap="round" />
      <path className="fa-art-dash" d="M20 186c30-34 70-40 104-30s60 4 78-18 26-44 36-70" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeDasharray="7 12" />
      <circle cx="20" cy="186" r="7" fill="#ff5a3c" />
    </svg>
  );
}

export function PhoneIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.5 4h3l1.5 4-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4.5 6.2 2 2 0 0 1 6.5 4z" />
    </svg>
  );
}

/** A speech bubble with a tail: write to them. */
export function ChatIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4a8 8 0 0 0-6.9 12L4 20l4.200-1A8 8 0 1 0 12 4z" />
      <path d="M9 11.5h6M9 14h3.5" />
    </svg>
  );
}
