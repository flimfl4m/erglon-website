// ERGLON logo, rebuilt as SVG from the raster logo (interim trace, until the original vector file is supplied): the four-band cube mark
// in the logo's own blue, silver and orange, and the extended wordmark drawn with strokes.
import { useId } from 'react';

/** The cube mark. `mono` draws it in the current text colour only (the footer's faint watermark). */
export function LogoMark({ className, title, mono = false }: { className?: string; title?: string; mono?: boolean }) {
  const id = useId().replace(/:/g, '');
  if (mono)
    return (
      <svg className={className} viewBox="0 0 64 64" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
        <g fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="butt">
          <path d="M9.5 31V20A10.5 10.5 0 0 1 20 9.5H31" />
          <path d="M33 9.5H44A10.5 10.5 0 0 1 54.5 20V31" />
          <path d="M54.5 33V44A10.5 10.5 0 0 1 44 54.5H33" />
          <path d="M31 54.5H20A10.5 10.5 0 0 1 9.5 44V33" />
        </g>
      </svg>
    );
  return (
    <svg className={className} viewBox="0 0 64 64" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <defs>
        <linearGradient id={`${id}b`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#2a6fd6" />
          <stop offset="1" stopColor="#7cb4f6" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e3e8ee" />
          <stop offset="1" stopColor="#8d97a3" />
        </linearGradient>
        <linearGradient id={`${id}o`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f6a24c" />
          <stop offset="1" stopColor="#e2661c" />
        </linearGradient>
        <linearGradient id={`${id}d`} x1="1" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#c6ccd4" />
          <stop offset="1" stopColor="#6f7884" />
        </linearGradient>
      </defs>
      <g fill="none" strokeWidth="9" strokeLinecap="butt">
        <path d="M9.5 31V20A10.5 10.5 0 0 1 20 9.5H31" stroke={`url(#${id}b)`} />
        <path d="M33 9.5H44A10.5 10.5 0 0 1 54.5 20V31" stroke={`url(#${id}s)`} />
        <path d="M54.5 33V44A10.5 10.5 0 0 1 44 54.5H33" stroke={`url(#${id}o)`} />
        <path d="M31 54.5H20A10.5 10.5 0 0 1 9.5 44V33" stroke={`url(#${id}d)`} />
      </g>
    </svg>
  );
}

export function Logo({ className, title = 'ERGLON' }: { className?: string; title?: string }) {
  return (
    <svg className={className} viewBox="0 0 352 64" role="img" aria-label={title}>
      <g transform="translate(0 0)">
        <LogoMarkPaths />
      </g>
      <g transform="translate(0 6)" fill="none" stroke="currentColor" strokeWidth="8" strokeLinejoin="miter" strokeMiterlimit="10">
        <path d="M112 4H82V36H112M82 20H108" />
        <path d="M125 40V4H147A8 8 0 0 1 155 12V14A8 8 0 0 1 147 22H125M141 22L155 40" />
        <path d="M206 4H180A8 8 0 0 0 172 12V28A8 8 0 0 0 180 36H198A8 8 0 0 0 206 28V20H190" />
        <path d="M223 0V36H251" />
        <path d="M272 4H290A8 8 0 0 1 298 12V28A8 8 0 0 1 290 36H272A8 8 0 0 1 264 28V12A8 8 0 0 1 272 4Z" />
        <path d="M311 40V0H320L341 27V0H349V40H340L319 13V40Z" fill="currentColor" stroke="none" />
      </g>
      <text x="80" y="63" fill="currentColor" opacity="0.72" fontFamily="'Sofia Sans', sans-serif" fontSize="11" fontWeight="600" textLength="269" lengthAdjust="spacing">GROUP</text>
    </svg>
  );
}

function LogoMarkPaths() {
  return (
    <g fill="none" strokeWidth="9">
      <path d="M9.5 31V20A10.5 10.5 0 0 1 20 9.5H31" stroke="#3f86e6" />
      <path d="M33 9.5H44A10.5 10.5 0 0 1 54.5 20V31" stroke="#c3cad3" />
      <path d="M54.5 33V44A10.5 10.5 0 0 1 44 54.5H33" stroke="#ec8b34" />
      <path d="M31 54.5H20A10.5 10.5 0 0 1 9.5 44V33" stroke="#8d97a3" />
    </g>
  );
}
