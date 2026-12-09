import type { ReactNode } from 'react';
import { useId } from 'react';

export function SectionHead({
  eyebrow,
  title,
  lead,
  index,
  id,
  split,
  level = 2,
  children,
}: {
  eyebrow?: string;
  title: string;
  lead?: ReactNode;
  index?: string;
  id?: string;
  split?: boolean;
  level?: 1 | 2;
  children?: ReactNode;
}) {
  const H = level === 1 ? 'h1' : 'h2';
  return (
    <header className={`section-head${split ? ' section-head--split' : ''}`}>
      <div className="section-head__main">
        {(eyebrow || index) && (
          <p className="eyebrow">
            {index && <span className="section-head__idx">{index}</span>}
            {eyebrow}
          </p>
        )}
        <H id={id} className={level === 1 ? 'display-1' : 'display-2'} data-split={level === 2 ? '' : undefined} tabIndex={level === 1 ? -1 : undefined}>
          {title}
        </H>
      </div>
      {(lead || children) && (
        <div className="section-head__aside">
          {lead && <p className="lead">{lead}</p>}
          {children}
        </div>
      )}
    </header>
  );
}

/** Thin contour lines used as a divider (decorative). */
export function Isotherm({ className = '' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={`isotherm ${className}`} viewBox="0 0 1200 64" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`iso${id}`} x1="0" x2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0" />
          <stop offset="0.2" stopColor="currentColor" />
          <stop offset="0.8" stopColor="currentColor" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#iso${id})`} strokeWidth="1" vectorEffect="non-scaling-stroke">
        <path d="M0 40 C 150 22, 300 52, 450 34 S 750 14, 900 30 S 1100 48, 1200 28" />
        <path d="M0 48 C 170 32, 320 60, 470 42 S 760 24, 910 38 S 1110 56, 1200 38" opacity="0.6" />
        <path d="M0 30 C 140 14, 290 42, 440 26 S 740 6, 890 22 S 1090 40, 1200 18" opacity="0.35" />
      </g>
    </svg>
  );
}
