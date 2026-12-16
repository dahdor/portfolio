export function mountBrutalistFallback(
  stage: HTMLElement,
  canvas: HTMLCanvasElement,
  container: HTMLElement
): void {
  stage.classList.add('is-fallback');
  canvas.hidden = true;
  container.hidden = false;

  container.innerHTML = `
    <svg
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label="Brutalist concrete wind tunnel architectural elevation with carbon dart silhouette"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="hazeGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#EAE8E2" />
          <stop offset="56%" stop-color="#E3E1DB" />
          <stop offset="100%" stop-color="#D5D2CA" />
        </linearGradient>
        <linearGradient id="sunShaft" x1="0" y1="0" x2="0.25" y2="1">
          <stop offset="0%" stop-color="#FAF8F2" stop-opacity="0.52" />
          <stop offset="100%" stop-color="#FAF8F2" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="slipstream" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#E11D25" stop-opacity="0.95" />
          <stop offset="65%" stop-color="#E11D25" stop-opacity="0.45" />
          <stop offset="100%" stop-color="#E11D25" stop-opacity="0" />
        </linearGradient>
      </defs>

      <rect width="1440" height="900" fill="url(#hazeGrad)" />

      <!-- Brutalist perspective concrete walls -->
      <polygon points="0,0 590,370 590,520 0,900" fill="#D9D6CE" />
      <polygon points="1440,0 850,370 850,520 1440,900" fill="#CBC7BF" />

      <!-- Recessed concrete perspective rib bays -->
      <g fill="#C8C4BC" opacity="0.72">
        <polygon points="80,50 155,98 155,802 80,850" />
        <polygon points="245,154 302,190 302,710 245,746" />
        <polygon points="382,240 422,265 422,635 382,660" />
        <polygon points="484,304 510,320 510,580 484,596" />

        <polygon points="1360,50 1285,98 1285,802 1360,850" />
        <polygon points="1195,154 1138,190 1138,710 1195,746" />
        <polygon points="1058,240 1018,265 1018,635 1058,660" />
        <polygon points="956,304 930,320 930,580 956,596" />
      </g>

      <!-- Architectural perspective lines -->
      <g stroke="#9F9A90" stroke-width="1" opacity="0.45" fill="none">
        <line x1="0" y1="0" x2="720" y2="450" />
        <line x1="1440" y1="0" x2="720" y2="450" />
        <line x1="0" y1="900" x2="720" y2="450" />
        <line x1="1440" y1="900" x2="720" y2="450" />
        <line x1="360" y1="900" x2="670" y2="495" />
        <line x1="1080" y1="900" x2="770" y2="495" />
      </g>

      <!-- Diagonal overhead skylight shafts -->
      <polygon points="240,0 480,0 740,900 460,900" fill="url(#sunShaft)" />
      <polygon points="620,0 820,0 1040,900 800,900" fill="url(#sunShaft)" opacity="0.7" />

      <!-- Drifting pale-grey concrete monolith silhouettes -->
      <rect x="448" y="340" width="66" height="260" fill="#D5D2CA" stroke="#B7B3AA" stroke-width="1" />
      <rect x="926" y="310" width="76" height="310" fill="#CFCBC2" stroke="#B2AEA4" stroke-width="1" />
      <rect x="598" y="392" width="32" height="128" fill="#D8D5CD" />

      <!-- Pearlescent horizon aperture -->
      <rect x="615" y="376" width="210" height="142" fill="#EAE8E2" opacity="0.82" />

      <!-- Crimson vertical slipstream vector -->
      <polygon points="717,525 723,525 734,900 706,900" fill="url(#slipstream)" />

      <!-- Faceted matte-carbon origami dart silhouette -->
      <g transform="translate(720 488)">
        <polygon points="0,-78 88,42 0,18 -88,42" fill="#0B0B0D" />
        <polygon points="0,-78 24,26 0,18" fill="#1F2024" />
        <polygon points="-24,18 -34,-12 -14,22" fill="#18191D" />
        <polygon points="24,18 34,-12 14,22" fill="#2A2B2F" />
        <rect x="-11" y="21" width="22" height="4" fill="#E11D25" />
      </g>
    </svg>
  `;
}
