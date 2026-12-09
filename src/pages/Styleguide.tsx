import type { HeadCtx, PageProps } from '../lib/types';
import { Brackets } from '../components/Brackets';
import { FeedFrame, Tele } from '../components/Feed';
import { Picture } from '../components/Picture';
import { Isotherm } from '../components/Section';
import { EnquiryForm } from '../components/EnquiryForm';

export function head(_ctx: HeadCtx) {
  return { title: 'Style guide | ERGLON', noindex: true, alternates: [] };
}

const SWATCHES = ['void', 'night', 'armor', 'steel', 'gunmetal', 'fog', 'mist', 'white', 'paper', 'ink', 'blue', 'blue-deep', 'cyan', 'navy', 'heat', 'lock', 'alert'];

/** Development only: every token and component in one place, with motion off. */
export default function Styleguide(_props: PageProps) {
  return (
    <div className="container section styleguide">
      <h1 className="display-1" tabIndex={-1}>
        Style guide
      </h1>
      <h2 className="display-3" style={{ marginTop: 48 }}>
        Colour
      </h2>
      <ul className="styleguide__swatches">
        {SWATCHES.map((c) => (
          <li key={c}>
            <span style={{ background: `var(--color-${c})` }} />
            <code className="mono">--{c}</code>
          </li>
        ))}
      </ul>
      <h2 className="display-3" style={{ marginTop: 48 }}>
        Type
      </h2>
      <p className="display-1">Display 1</p>
      <p className="display-2">Display 2</p>
      <p className="display-3">Display 3</p>
      <p className="h3">Heading 3</p>
      <p className="lead">Lead text: European intelligent imaging components for UAV, C-UAS and defense.</p>
      <p>Body text: Ерглон · Українська мова: і, ї, є, ґ · Français : « oui » · Deutsch: Wärmebildkern</p>
      <p className="mono">MONO 640 × 480 · 12 µm · NETD &lt; 20 mK</p>
      <h2 className="display-3" style={{ marginTop: 48 }}>
        Actions
      </h2>
      <p style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <a className="btn btn--primary lock" href="#x">
          Primary
          <Brackets />
        </a>
        <a className="btn btn--ghost lock" href="#x">
          Ghost
          <Brackets />
        </a>
        <a className="btn btn--heat" href="#x">
          Heat
        </a>
        <a className="text-link" href="#x">
          Text link
        </a>
      </p>
      <p className="chips" style={{ marginTop: 24 }}>
        <span className="chip">640 × 480 · 12 µm</span>
        <Tele>LWIR 8–14 µm</Tele>
        <Tele heat>60 Hz</Tele>
      </p>
      <Isotherm />
      <div style={{ maxWidth: 360 }}>
        <FeedFrame cap="Feed 01" ratio="200 / 133" label="UAV">
          <Picture name="market-uav" alt="" />
        </FeedFrame>
      </div>
      <div className="panel" style={{ marginTop: 48, maxWidth: 720 }}>
        <EnquiryForm kind="contact" idPrefix="sg" />
      </div>
      <div className="surface-paper" style={{ padding: 32, marginTop: 48 }}>
        <p className="display-3">Paper surface</p>
        <div className="panel panel--paper" style={{ marginTop: 16 }}>
          <EnquiryForm kind="quote" idPrefix="sg2" />
        </div>
      </div>
    </div>
  );
}
