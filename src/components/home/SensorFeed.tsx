import { useI18n } from '../../app/I18n';
import { fmt } from '../../i18n';

/**
 * The UNDERSTAND panel: a drawn silhouette crossing a noise field with green lock brackets tracking it.
 * An illustration, marked as one. Static by default; motion/core-stage.ts animates the target.
 */
export function SensorFeed({ idPrefix = 'sf' }: { idPrefix?: string }) {
  const { s } = useI18n();
  const f = s.core.feed;
  const noise = `${idPrefix}-noise`;
  const heat = `${idPrefix}-heat`;
  return (
    <figure className="sensor-feed" data-sensor-feed="">
      <div className="sensor-feed__screen">
        <svg viewBox="0 0 320 200" role="img" aria-label={fmt(s.common.labelled, { label: f.label, value: f.caption })} focusable="false">
          <defs>
            <filter id={noise} x="0" y="0" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" />
              <feColorMatrix values="0 0 0 0 0.55  0 0 0 0 0.6  0 0 0 0 0.7  0 0 0 0.35 0" />
            </filter>
            <radialGradient id={heat} cx="50%" cy="45%" r="60%">
              <stop offset="0" stopColor="#ffd35a" />
              <stop offset="0.45" stopColor="#ec8b34" />
              <stop offset="1" stopColor="#b5367a" />
            </radialGradient>
          </defs>
          <rect width="320" height="200" fill="#0a1018" />
          <rect width="320" height="200" filter={`url(#${noise})`} />
          <g className="sensor-feed__grid" stroke="rgba(140,155,176,0.12)" strokeWidth="0.5">
            <path d="M0 50H320M0 100H320M0 150H320M80 0V200M160 0V200M240 0V200" />
          </g>
          <g className="sensor-feed__target" data-feed-target="" transform="translate(150 92)">
            <path d="M-26 0 L-8 -4 L0 -12 L6 -4 L26 -1 L28 2 L6 3 L2 12 L-2 12 L-3 3 L-26 2 Z" fill={`url(#${heat})`} />
            <g className="sensor-feed__lock" fill="none" stroke="#3ddc84" strokeWidth="1.5">
              <path d="M-36 -22 h10 M-36 -22 v10" />
              <path d="M36 -22 h-10 M36 -22 v10" />
              <path d="M36 22 h-10 M36 22 v-10" />
              <path d="M-36 22 h10 M-36 22 v-10" />
            </g>
            <text x="-36" y="-28" fill="#3ddc84" fontFamily="'JetBrains Mono', monospace" fontSize="8" letterSpacing="1">
              {f.status.toUpperCase()}
            </text>
          </g>
          <path d="M160 92 m-6 0 h12 M160 92 m0 -6 v12" stroke="rgba(242,246,250,0.5)" strokeWidth="0.75" />
        </svg>
        <span className="sensor-feed__mark mono" aria-hidden="true">
          {f.label}
        </span>
        <span className="sensor-feed__ill mono">{s.common.illustration}</span>
      </div>
      <figcaption className="sensor-feed__cap mono">{f.caption}</figcaption>
    </figure>
  );
}
