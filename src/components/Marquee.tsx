import { caps } from '../lib/caps';
import { useI18n } from '../app/I18n';

/** The specification strip. Static (wrapping) without JavaScript or with reduced motion; motion/marquee.ts animates it. */
export function Marquee({ items, label }: { items: string[]; label: string }) {
  const { lang } = useI18n();
  const group = (hidden: boolean) => (
    <ul className="marquee__group" aria-hidden={hidden || undefined}>
      {items.map((it, i) => (
        <li key={i} className={`marquee__item${/\d/.test(it) ? ' marquee__item--num' : ''}`}>
          {caps(it, lang)}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="marquee" role="region" aria-label={label} data-marquee="">
      <div className="marquee__track">
        {group(false)}
        {group(true)}
      </div>
    </div>
  );
}
