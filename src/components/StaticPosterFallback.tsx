export function StaticPosterFallback() {
  return (
    <div className="static-poster" aria-hidden="true">
      <svg className="static-poster-grain" focusable="false">
        <filter id="cotton-grain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.82"
            numOctaves="2"
            stitchTiles="stitch"
          />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#cotton-grain)" />
      </svg>

      <div className="static-poster-stage">
        <span className="static-poster-pip" />
        <p className="static-poster-wordmark">dahdor</p>
      </div>
    </div>
  );
}
