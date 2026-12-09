import type { ReactNode } from 'react';
import { Brackets } from './Brackets';
import { caps } from '../lib/caps';
import { useI18n } from '../app/I18n';

/** A small image shown as a "sensor feed": scan lines, corner ticks, a mono caption, brackets that lock on. */
export function FeedFrame({
  children,
  cap,
  label,
  ratio,
  className = '',
  as: Tag = 'figure',
}: {
  children: ReactNode;
  cap?: string;
  label?: ReactNode;
  ratio?: string;
  className?: string;
  as?: 'figure' | 'div';
}) {
  return (
    <Tag className={`feed lock ${className}`} data-lock="">
      <div className="feed__media" style={ratio ? { aspectRatio: ratio } : undefined}>
        {children}
      </div>
      <span className="feed__corners" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      {cap && (
        <span className="feed__cap" aria-hidden="true">
          {cap}
        </span>
      )}
      {label && (Tag === 'figure' ? <figcaption className="feed__label">{label}</figcaption> : <div className="feed__label">{label}</div>)}
      <Brackets />
    </Tag>
  );
}

/** Telemetry: a mono label made only from a real specification. */
/** A telemetry label, in capitals except for units. With `scramble`, it resolves once when seen (screen readers get the text). */
export function Tele({ children, heat, scramble }: { children: string; heat?: boolean; scramble?: boolean }) {
  const { lang } = useI18n();
  const shown = caps(children, lang);
  return (
    <span className={`tele${heat ? ' tele--heat' : ''}`}>
      {scramble ? (
        <>
          <span aria-hidden="true" data-scramble="">
            {shown}
          </span>
          <span className="sr-only">{children}</span>
        </>
      ) : (
        <span aria-label={children === shown ? undefined : children}>{shown}</span>
      )}
    </span>
  );
}
