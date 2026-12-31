/** A paper on its way along the road to the sun: a request that was sent and is being worked. Drawn for this screen. */
export function PaperRoad() {
  return (
    <svg className="fa-art" viewBox="0 0 320 190" role="img" aria-label="ورقة تسير على الطريق نحو الشمس">
      <circle cx="244" cy="58" r="44" fill="#fff6d9" />
      <circle className="fa-art-sun" cx="244" cy="58" r="24" fill="#ffc233" />
      <path d="M0 152c40-26 78-30 120-18s70 16 104 2 60-22 96-12v66H0z" fill="#dfe3e8" />
      <path d="M0 170c46-20 92-22 136-10s84 12 184-12v42H0z" fill="#fff" />
      <path className="fa-art-road" pathLength="1" d="M20 186c30-34 70-40 104-30s60 4 78-18 26-44 42-74" fill="none" stroke="#0f2a43" strokeWidth="13" strokeLinecap="round" />
      <path className="fa-art-dash" d="M20 186c30-34 70-40 104-30s60 4 78-18 26-44 42-74" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeDasharray="7 12" />
      <g className="fb-art-paper">
        <rect x="96" y="96" width="46" height="58" rx="8" fill="#fff" stroke="#0f2a43" strokeWidth="3" />
        <path d="M107 114h24M107 126h24M107 138h14" fill="none" stroke="#ff5a3c" strokeWidth="3" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** The road going in at a doorway with the sun behind it: the way into a broker's own requests. Drawn for the door. */
export function DoorRoad() {
  return (
    <svg className="fa-art fb-art-door" viewBox="0 0 320 150" role="img" aria-label="طريق يدخل من باب تشرق خلفه الشمس">
      <path d="M0 118c44-22 84-24 124-14s72 12 108 0 56-16 88-8v54H0z" fill="#dfe3e8" />
      <path d="M0 136c50-16 96-16 140-8s86 8 180-10v32H0z" fill="#fff" />
      <path d="M190 150V70a40 40 0 0 1 80 0v80z" fill="#fff6d9" />
      <circle className="fa-art-sun" cx="230" cy="74" r="20" fill="#ffc233" />
      <path className="fa-art-road" pathLength="1" d="M16 148c30-28 68-34 104-26s72 14 110 28" fill="none" stroke="#0f2a43" strokeWidth="13" strokeLinecap="round" />
      <path className="fa-art-dash" d="M16 148c30-28 68-34 104-26s72 14 110 28" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeDasharray="7 12" />
      <path d="M190 150V70a40 40 0 0 1 80 0v80" fill="none" stroke="#0f2a43" strokeWidth="6" strokeLinecap="round" />
      <g className="fb-art-paper">
        <rect x="70" y="72" width="38" height="48" rx="7" fill="#fff" stroke="#0f2a43" strokeWidth="3" />
        <path d="M80 87h18M80 97h18M80 107h10" fill="none" stroke="#ff5a3c" strokeWidth="3" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** An arrow leaving: send. It points the way the writing runs. */
export function SendIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  );
}
