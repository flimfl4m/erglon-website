import { useI18n } from '../../app/I18n';
import { localize } from '../../lib/paths';
import { Picture } from '../Picture';
import { FeedFrame } from '../Feed';
import { IconArrow } from '../Icons';
import { SensorFeed } from './SensorFeed';
import { Brackets } from '../Brackets';

const STAGE_IMAGES = ['stage-sense', 'stage-process', 'stage-understand'] as const;

/**
 * "Inside the core". Rendered as the still tier (an exploded still, the parts as a numbered list, the three
 * stages as sections). The full tier (motion/core-stage.ts) re-uses these same elements: the list items become
 * the labels it positions over the WebGL stage, and the stage panels become the scroll-through captions.
 */
export function CoreStory() {
  const { s, lang } = useI18n();
  const c = s.core;
  return (
    <section className="core-story" id="inside" aria-labelledby="core-title" data-core-story="">
      <div className="container">
        <header className="core-story__head">
          <p className="eyebrow">{c.eyebrow}</p>
          <h2 id="core-title" className="display-2" data-split="">
            {c.title}
          </h2>
          <p className="lead">{c.lead}</p>
        </header>

        <div className="core-story__exploded" data-core-still="">
          <figure className="core-still lock is-locked">
            <div className="core-still__media">
              <Picture name="core-exploded" alt={c.stillAlt} sizes="(min-width: 1024px) 50vw, 100vw" />
            </div>
            <figcaption className="core-still__cap mono">{c.caption}</figcaption>
          </figure>
          <ol className="core-parts" aria-label={c.listLabel} data-core-parts="">
            {c.parts.map((p, i) => (
              <li key={p.key} className="core-part" data-part={p.key}>
                <span className="core-part__idx" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="core-part__body">
                  <span className="core-part__title">{p.title}</span>
                  <span className="core-part__text">{p.text}</span>
                </span>
                <Brackets />
              </li>
            ))}
          </ol>
        </div>

        <ol className="core-stages" data-core-stages="">
          {c.stages.map((st, i) => (
            <li key={st.key} className="core-stage-panel" data-stage={st.key} data-reveal="">
              <div className="core-stage-panel__text">
                <p className="core-stage-panel__idx mono">
                  {st.index} / {st.title.toUpperCase()}
                </p>
                <h3 className="display-3">{st.title}</h3>
                <p className="core-stage-panel__cap tele">{st.caption}</p>
                <p>{st.text}</p>
              </div>
              {i < 2 ? (
                <FeedFrame cap={`${st.index} · ${st.title}`} ratio="500 / 273" className="core-stage-panel__feed">
                  <Picture name={STAGE_IMAGES[i]} alt="" sizes="(min-width: 1024px) 30vw, 90vw" />
                </FeedFrame>
              ) : (
                <SensorFeed />
              )}
            </li>
          ))}
        </ol>
        <p className="core-story__cta">
          <a className="text-link" href={localize('/product/truvision-640-pro/', lang)}>
            {c.cta} <IconArrow className="arrow" width={16} height={16} />
          </a>
        </p>
      </div>
    </section>
  );
}
