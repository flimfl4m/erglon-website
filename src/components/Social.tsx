import { SITE } from '../content/site';
import { useI18n } from '../app/I18n';
import { fmt } from '../i18n';
import { IconFacebook, IconGoogle, IconInstagram, IconLinkedin, IconX } from './Icons';

const ICONS = { facebook: IconFacebook, linkedin: IconLinkedin, instagram: IconInstagram, x: IconX, google: IconGoogle } as const;

export function Social({ className = 'social' }: { className?: string }) {
  const { s } = useI18n();
  return (
    <ul className={className}>
      {SITE.social.map(({ key, href }) => {
        const Icon = ICONS[key];
        const network = s.common.social[key];
        return (
          <li key={key}>
            <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${fmt(s.common.social.label, { network })} ${s.common.newTab}`}>
              <Icon />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
