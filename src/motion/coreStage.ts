// The exploded core on the home page, full tier. The hero and "Inside the core" share one wrapper;
// a sticky stage inside it holds the WebGL canvas while the text scrolls over it (desktop) or under it (phones, where
// the stage is the top 55% of the screen). One ScrollTrigger scrubs one timeline over the wrapper.
//
// Tiers: this module arms the full tier (`.is-armed` on the wrapper) when motion is allowed, Save-Data is off and
// WebGL exists. Until then, and whenever anything fails, the page keeps the still tier it was prerendered with (an
// exploded still, the parts as a numbered list, the stages as sections), which is also the no-JavaScript version.
// three.js loads only after the page has loaded and the visitor has interacted (or the page opened already scrolled
// to the core), so it never loads during a Lighthouse run; until it is ready, the hero's still stands in.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { poseAt, currentPart, PART_KEYS, HERO_ANGLE, LOCK_AT, LABEL_SIDE as SIDE, type PartKey, type Pose } from '../three/core/pose';
import { fitScale, posedBounds, HERO_FILL } from '../three/core/frame';
import type { CoreStage, Rect } from '../three/core/stage';
import { MQ } from './boot';
import { measureSkippedSections } from './measure';
import { refreshSoon } from './scroll';

gsap.registerPlugin(ScrollTrigger);

const LABEL_W = 214;
const LEADER = 92; // label distance from its anchor (px)
const GAP = 10; // between labels, and between a label and a caption
/** Below this height (desktop), labels other than the current part show their title only. */
const SHORT = 840;
/** Labels are placed in the order their parts lock on, so a label never moves to make room for a later one. */
const PLACE_ORDER = [...PART_KEYS].sort((a, b) => LOCK_AT[a] - LOCK_AT[b]);

type Box = { x: number; y: number; w: number; h: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w + GAP && a.x + a.w + GAP > b.x && a.y < b.y + b.h + GAP && a.y + a.h + GAP > b.y;

interface Layout {
  phone: boolean;
  vw: number;
  vh: number;
  stageTop: number;
  stageH: number;
  dist: number;
  hero: Rect;
  diagram: Rect;
  aside: Rect;
  feed: Rect;
  cap: number;
  roll: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpRect = (a: Rect, b: Rect, t: number): Rect => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t) });
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a), 0, 1);

function q<T extends Element>(root: ParentNode, sel: string): T | null {
  return root.querySelector<T>(sel);
}

export function initCoreStage(root: HTMLElement): () => void {
  measureSkippedSections();
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  if (saveData || !('WebGL2RenderingContext' in window)) return () => {}; // three.js needs WebGL 2

  const track = q<HTMLElement>(root, '[data-core-track]');
  const stageEl = q<HTMLElement>(root, '[data-core-stage]');
  const canvasHost = q<HTMLElement>(root, '[data-core-canvas]');
  const leaders = q<SVGSVGElement>(root, '[data-core-leaders]');
  const stageBg = q<HTMLElement>(root, '[data-core-bg]');
  const stageCap = q<HTMLElement>(root, '[data-core-cap]');
  const feed = q<HTMLElement>(root, '[data-core-feed]');
  const feedTarget = feed ? q<SVGGElement>(feed, '[data-feed-target]') : null;
  const heroVisual = q<HTMLElement>(root, '[data-hero-visual]');
  const heroImg = q<HTMLImageElement>(root, '.hero__core img');
  const story = q<HTMLElement>(root, '[data-core-story]');
  const storyInner = story?.querySelector<HTMLElement>(':scope > .container') ?? null;
  const head = story ? q<HTMLElement>(story, '.core-story__head') : null;
  const parts = story ? q<HTMLOListElement>(story, '[data-core-parts]') : null;
  const panels = story ? [...story.querySelectorAll<HTMLElement>('[data-stage]')] : [];
  const cta = story ? q<HTMLElement>(story, '.core-story__cta') : null;
  if (!track || !stageEl || !canvasHost || !leaders || !heroVisual || !heroImg || !story || !storyInner || !head || !parts || panels.length !== 3) return () => {};
  const items = new Map<PartKey, HTMLElement>();
  for (const li of parts.querySelectorAll<HTMLElement>('[data-part]')) items.set(li.dataset.part as PartKey, li);
  const heroFade = [...root.querySelectorAll<HTMLElement>('.hero__text, .hero__hint, .hero__core > .brk, .hero__tele')];
  const strip = q<HTMLElement>(root, '.spec-strip');

  let stage: CoreStage | null = null;
  let layout: Layout | null = null;
  let progress = 0;
  let pose: Pose = poseAt(0);
  let alive = true;
  let loading = false;
  let live = false;
  let inView = true;
  let labelH = new Map<PartKey, number>();
  let labelHc = new Map<PartKey, number>();
  /** The captions' boxes in page coordinates: labels keep clear of them. */
  let obstacles: Box[] = [];
  const pointer = { x: 0, y: 0 };
  const sway = { yaw: 0, pitch: 0 };
  const touched = new Set<HTMLElement | SVGElement>([...heroFade, ...panels, head, parts, story, storyInner, track, heroImg]);
  if (strip) touched.add(strip);
  if (cta) touched.add(cta);
  items.forEach((li) => touched.add(li));

  // ---------- layout ----------
  const svh = document.createElement('div');
  svh.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:100svh;visibility:hidden;pointer-events:none';
  track.appendChild(svh);

  function measure(): void {
    const phone = !matchMedia(MQ.desktop).matches;
    const vw = document.documentElement.clientWidth;
    const vh = svh.offsetHeight || window.innerHeight;
    const rootTop = root.getBoundingClientRect().top;
    const visualTop = heroVisual!.getBoundingClientRect().top - rootTop;
    const stageTop = phone ? Math.round(visualTop) : 0;
    const stageH = phone ? Math.round(vh * 0.55) : vh;
    root.style.setProperty('--stage-top', `${stageTop}px`);
    root.style.setProperty('--stage-h', `${stageH}px`);

    const img = heroImg!.getBoundingClientRect();
    const hero: Rect = { x: img.left, y: img.top - rootTop - stageTop, w: img.width, h: img.height };

    // The caption column (desktop) is the container's left third; the diagram takes the rest.
    const inner = storyInner!.getBoundingClientRect();
    const colW = phone ? inner.width : Math.min(400, Math.round(inner.width * 0.31));
    root.style.setProperty('--col-w', `${colW}px`);
    let diagram: Rect, aside: Rect, feedRect: Rect;
    if (phone) {
      // The label card sits under the stage, so the core has the stage's whole height (less the fade at its foot).
      diagram = { x: 16, y: 56, w: vw - 32, h: stageH - 56 - 32 };
      const fw = Math.min(vw * 0.78, 340);
      feedRect = { x: (vw - fw) / 2, y: 0, w: fw, h: 0 };
      aside = { x: vw * 0.1, y: 40, w: vw * 0.8, h: 0 };
    } else {
      const x0 = inner.left + colW + 56;
      const x1 = Math.max(x0 + 300, inner.right);
      diagram = { x: x0, y: vh * 0.25, w: x1 - x0, h: vh * 0.5 };
      aside = { x: x0, y: vh * 0.28, w: (x1 - x0) * 0.4, h: vh * 0.44 };
      feedRect = { x: x0 + (x1 - x0) * 0.44, y: 0, w: Math.min(520, (x1 - x0) * 0.56), h: 0 };
    }
    const p0 = poseAt(0);
    const cap = fitScale(posedBounds(p0), HERO_ANGLE.yaw, HERO_ANGLE.pitch, hero.w, hero.h, HERO_FILL);

    // Story height and caption places. Desktop: each caption is centred in its window at the middle of its phase, and
    // scrolls past beside the core. Phones: the stage covers the top of the screen and the latest part's label takes
    // the space under it, so only the head scrolls by, while the core is still closed. The three stages follow as plain
    // sections once the sequence has ended and the stage has scrolled away; the text never runs into the core.
    const dist = Math.round(vh * (phone ? 3 : 4.5));
    const storyTop = story!.getBoundingClientRect().top - rootTop;
    const centreY = phone ? (stageH + vh - (vw < 768 ? 72 : 0)) / 2 : vh * 0.5;
    const offset = stageTop - storyTop; // track top minus story top
    // The end of the sequence (the track's bottom) in the story's coordinates: the track is dist + stage height tall
    // from stageTop, and the hero and the strip come before the story.
    const seqEnd = stageTop + dist + stageH - storyTop;
    const blocks: [HTMLElement, number][] = phone
      ? [[head!, 0.08]]
      : [
          [head!, 0.16],
          [panels[0], 0.29],
          [panels[1], 0.585],
          [panels[2], 0.925],
        ];
    // The first block never starts above the story (a hero taller than the screen would run into it).
    let bottom = 0;
    for (const [el, at] of blocks) {
      const h = el.offsetHeight;
      let top = Math.round(at * dist + offset + centreY - h / 2);
      top = Math.max(top, bottom + 48);
      el.style.top = `${top}px`;
      bottom = top + h;
    }
    if (phone) {
      bottom = Math.max(bottom, seqEnd);
      panels.forEach((el, i) => {
        const top = bottom + (i ? 24 : 48);
        el.style.top = `${top}px`;
        bottom = top + el.offsetHeight;
      });
    }
    if (cta) {
      cta.style.top = `${bottom + 28}px`;
      bottom += 28 + cta.offsetHeight;
    }
    const storyH = Math.max(bottom + 40, seqEnd);
    story!.style.height = `${storyH}px`;
    // Phones: the track, and the sticky stage in it, ends with the sequence, before the stages' sections.
    root.style.setProperty('--track-end', `${phone ? storyH - seqEnd : 0}px`);
    layout = { phone, vw, vh, stageTop, stageH, dist, hero, diagram, aside, feed: feedRect, cap, roll: phone ? 38 : 0 };

    if (feed) {
      feed.style.left = `${Math.round(feedRect.x)}px`;
      feed.style.width = `${Math.round(feedRect.w)}px`;
      const fh = feed.offsetHeight;
      // Desktop: centred beside the core. Phones: at the foot of the stage, with the core above it.
      feedRect.y = phone ? stageH - fh - 16 : (vh - fh) / 2;
      feedRect.h = fh;
      feed.style.top = `${Math.round(feedRect.y)}px`;
      if (phone) aside.h = Math.max(80, feedRect.y - aside.y - 12);
    }
    labelH = new Map([...items].map(([k, li]) => [k, li.offsetHeight]));
    items.forEach((li) => li.classList.add('is-compact'));
    labelHc = new Map([...items].map(([k, li]) => [k, li.offsetHeight]));
    items.forEach((li) => li.classList.remove('is-compact'));
    const sy = window.scrollY;
    obstacles = [head!, ...panels, ...(cta ? [cta] : [])].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top + sy, w: r.width, h: r.height };
    });
    sizeStage();
  }

  function sizeStage(): void {
    if (!stage || !layout) return;
    const w = stageEl!.clientWidth;
    const h = stageEl!.clientHeight;
    const max = layout.phone ? 1.5 : 2;
    // Never more than about 4 million pixels, whatever the screen.
    const budget = Math.sqrt(4_000_000 / Math.max(1, w * h));
    stage.resize(w, h, Math.max(1, Math.min(window.devicePixelRatio || 1, max, budget)));
  }

  // ---------- applying a progress value ----------
  function apply(p: number): void {
    progress = p;
    pose = poseAt(p);
    if (!layout) return;
    const L = layout;
    if (!L.phone) {
      for (const el of heroFade) {
        el.style.opacity = String(pose.heroText);
        el.style.pointerEvents = pose.heroText < 0.6 ? 'none' : '';
      }
      if (strip) {
        const o = 1 - seg(p, 0.06, 0.13);
        strip.style.opacity = String(o);
        strip.style.pointerEvents = o < 0.6 ? 'none' : '';
      }
    }
    if (stageBg) stageBg.style.opacity = L.phone ? String(seg(p, 0.0, 0.035)) : '1';
    if (stageCap) stageCap.style.opacity = String(pose.caption);
    if (feed) {
      feed.style.opacity = String(pose.feed);
      feed.style.transform = `translate3d(0, ${Math.round((1 - pose.feed) * 24)}px, 0)`;
      if (feedTarget) {
        const t = pose.feedTrack;
        feedTarget.setAttribute('transform', `translate(${(40 + 240 * t).toFixed(1)} ${(96 + 10 * Math.sin(t * Math.PI * 2)).toFixed(1)})`);
      }
    }
    if (stage) {
      stage.setPose(pose);
      let rect = lerpRect(L.hero, L.diagram, pose.intro);
      rect = lerpRect(rect, L.aside, pose.aside);
      const fill = lerp(lerp(HERO_FILL, 0.94, pose.intro), 0.86, pose.aside);
      const roll = L.roll * pose.intro * (1 - pose.aside);
      stage.setFraming({ rect, fill, cap: L.cap, roll });
    }
    if (live) placeLabels();
    else for (const li of items.values()) li.style.opacity = '0';
    runSway();
  }

  // ---------- labels and leader lines ----------
  const NS = 'http://www.w3.org/2000/svg';
  const lines = new Map<PartKey, { line: SVGLineElement; dot: SVGCircleElement; num: SVGTextElement }>();
  for (const k of PART_KEYS) {
    const line = document.createElementNS(NS, 'line');
    const dot = document.createElementNS(NS, 'circle');
    const num = document.createElementNS(NS, 'text');
    line.setAttribute('class', 'core-leader');
    dot.setAttribute('class', 'core-leader__dot');
    dot.setAttribute('r', '3');
    num.setAttribute('class', 'core-leader__num');
    num.textContent = String(PART_KEYS.indexOf(k) + 1);
    leaders.append(line, dot, num);
    lines.set(k, { line, dot, num });
  }

  function placeLabels(): void {
    if (!stage || !layout) return;
    const L = layout;
    const box = stageEl!.getBoundingClientRect();
    const current = currentPart(pose);
    // Captions on screen are in the way too.
    const sy = window.scrollY;
    const placed: Box[] = L.phone ? [] : obstacles.map((o) => ({ ...o, y: o.y - sy })).filter((o) => o.y < L.vh && o.y + o.h > 0);
    for (const k of PLACE_ORDER) {
      const li = items.get(k)!;
      const v = pose.labels[k];
      const { line, dot, num } = lines.get(k)!;
      const a = stage.project(k);
      const on = v > 0.01;
      li.classList.toggle('is-locked', v > 0.6);
      dot.style.opacity = String(v);
      if (L.phone) {
        // Phones: a numbered mark on the part, and the latest part's label as a card under the core.
        line.style.opacity = '0';
        num.style.opacity = String(v);
        dot.setAttribute('cx', a.x.toFixed(1));
        dot.setAttribute('cy', a.y.toFixed(1));
        num.setAttribute('x', (a.x + 7).toFixed(1));
        num.setAttribute('y', (a.y - 6).toFixed(1));
        const isCurrent = k === current;
        li.classList.toggle('is-current', isCurrent);
        li.style.opacity = isCurrent ? String(v) : '0';
        li.style.transform = '';
        continue;
      }
      num.style.opacity = '0';
      li.style.opacity = String(v);
      line.style.opacity = String(v * 0.9);
      if (!on) continue;
      const compact = L.vh < SHORT && k !== current;
      if (li.classList.contains('is-compact') !== compact) li.classList.toggle('is-compact', compact);
      const h = (compact ? labelHc.get(k) : labelH.get(k)) ?? 80;
      const ax = box.left + a.x;
      const ay = box.top + a.y;
      const spot = findSpot(ax, ay, h, SIDE[k] === 'up', placed, L);
      const { x, y } = spot;
      placed.push({ x, y, w: LABEL_W, h });
      li.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      const ex = clamp(ax, x + 12, x + LABEL_W - 12);
      const ey = spot.up ? y + h : y;
      line.setAttribute('x1', (ax - box.left).toFixed(1));
      line.setAttribute('y1', (ay - box.top).toFixed(1));
      line.setAttribute('x2', (ex - box.left).toFixed(1));
      line.setAttribute('y2', (ey - box.top).toFixed(1));
      dot.setAttribute('cx', (ax - box.left).toFixed(1));
      dot.setAttribute('cy', (ay - box.top).toFixed(1));
    }
  }

  /**
   * A free place for a label: on its own side of the part first, sliding sideways (nearest first), then further out,
   * then on the other side. If nothing is free, the first choice.
   */
  function findSpot(ax: number, ay: number, h: number, up: boolean, placed: Box[], L: Layout): { x: number; y: number; up: boolean } {
    const minX = 16;
    const maxX = L.vw - LABEL_W - 16;
    const minY = 72;
    const maxY = L.vh - h - 16;
    const x0 = clamp(ax - 28, minX, maxX);
    let first: { x: number; y: number; up: boolean } | null = null;
    for (const side of [up, !up]) {
      for (const away of [0, 1]) {
        const y = clamp(side ? ay - LEADER - h - away * (h + GAP) : ay + LEADER + away * (h + GAP), minY, maxY);
        for (let n = 0; n <= 16; n++) {
          // 0, +24, −24, +48, −48 …
          const dx = n === 0 ? 0 : Math.ceil(n / 2) * 24 * (n % 2 ? 1 : -1);
          const x = clamp(x0 + dx, minX, maxX);
          const spot = { x, y, up: side };
          first ??= spot;
          if (!placed.some((r) => overlaps({ x, y, w: LABEL_W, h }, r))) return spot;
        }
      }
    }
    return first!;
  }

  // ---------- the hero's idle sway and pointer follow ----------
  let swayOn = false;
  const swayTick = () => {
    if (!stage) return;
    const k = 1 - seg(progress, 0, 0.06);
    const t = performance.now() / 1000;
    sway.yaw = (2.4 * Math.sin(t * 0.45) + pointer.x * 5) * k;
    sway.pitch = (1.2 * Math.sin(t * 0.31) + pointer.y * 3) * k;
    stage.setExtra(sway.yaw, sway.pitch);
  };
  function runSway(): void {
    const want = !!stage && inView && progress < 0.06 && !document.hidden;
    if (want === swayOn) return;
    swayOn = want;
    if (want) gsap.ticker.add(swayTick);
    else {
      gsap.ticker.remove(swayTick);
      stage?.setExtra(0, 0);
    }
  }
  const px = gsap.quickTo(pointer, 'x', { duration: 0.9, ease: 'power3.out' });
  const py = gsap.quickTo(pointer, 'y', { duration: 0.9, ease: 'power3.out' });
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    px((e.clientX / window.innerWidth) * 2 - 1);
    py((e.clientY / window.innerHeight) * 2 - 1);
  };
  const io = new IntersectionObserver(([en]) => {
    inView = en.isIntersecting;
    runSway();
  });
  io.observe(stageEl);
  const onVisibility = () => runSway();
  document.addEventListener('visibilitychange', onVisibility);

  // ---------- the 3D stage, loaded on demand ----------
  function fail(): void {
    if (!alive) return;
    disarm();
  }
  function startStage(): void {
    if (loading || !alive) return;
    loading = true;
    // A browser can have the API and still refuse a context (WebGL turned off, a blocklisted GPU): ask first, which
    // spares that visitor the download and three.js's console errors. The page keeps the still tier.
    if (!canWebGL2()) return fail();
    import('../three/core/stage')
      .then((m) => {
        if (!alive) return;
        const s = m.createStage(canvasHost!);
        if (!s) return fail();
        stage = s;
        s.onLost = fail;
        s.onRender = () => {
          if (live || !alive) return;
          live = true;
          root.classList.add('is-live');
          placeLabels();
        };
        sizeStage();
        apply(progress);
      })
      .catch(fail);
  }
  const INTERACTIONS = ['pointermove', 'pointerdown', 'wheel', 'touchstart', 'keydown', 'scroll'] as const;
  const onInteract = (e: Event) => {
    // Browsers send a motionless pointermove when the page moves under a resting mouse, and scripts may scroll to
    // where the page already is: neither is the visitor doing anything.
    if (e.type === 'pointermove' && !(e as PointerEvent).movementX && !(e as PointerEvent).movementY) return;
    if (e.type === 'scroll' && window.scrollY === 0) return;
    INTERACTIONS.forEach((t) => window.removeEventListener(t, onInteract));
    whenLoaded(startStage);
  };
  INTERACTIONS.forEach((t) => window.addEventListener(t, onInteract, { passive: true }));
  window.addEventListener('pointermove', onPointer, { passive: true });
  // Opened already scrolled to the core (a #hash, a restored position): no need to wait for a gesture.
  whenLoaded(() => {
    if (window.scrollY > 0 && story.getBoundingClientRect().top < window.innerHeight * 1.5) startStage();
  });

  // ---------- arming, the scroll timeline, responsive set-up ----------
  const proxy = { p: 0 };
  const onRefreshInit = () => {
    if (root.classList.contains('is-armed')) measure();
  };
  const mm = gsap.matchMedia();
  // gsap.matchMedia runs this when any condition matches, and again when one changes: desktop and phone are
  // complementary, so it always runs, and re-runs (re-measured) when the width crosses between them.
  mm.add({ desktop: MQ.desktop, phone: '(max-width: 1023.98px)', reduced: MQ.reduced }, (ctx) => {
    if (ctx.conditions?.reduced) {
      // Motion turned off while on the page: the still tier, and nothing left running.
      swayOn = false;
      gsap.ticker.remove(swayTick);
      return;
    }
    root.classList.add('is-armed');
    measure();
    ScrollTrigger.addEventListener('refreshInit', onRefreshInit);
    const tl = gsap.timeline({
      scrollTrigger: {
        trigger: track,
        start: 'top top',
        end: () => `bottom ${layout?.stageH ?? window.innerHeight}px`,
        scrub: 0.6,
        invalidateOnRefresh: true,
      },
    });
    tl.to(proxy, { p: 1, ease: 'none', duration: 1, onUpdate: () => apply(proxy.p) });
    apply(proxy.p);
    void document.fonts?.ready.then(() => alive && refreshSoon());
    return () => {
      ScrollTrigger.removeEventListener('refreshInit', onRefreshInit);
      tl.scrollTrigger?.kill();
      tl.kill();
      clearStyles();
      root.classList.remove('is-armed');
    };
  });
  const onResize = () => sizeStage();
  window.addEventListener('resize', onResize);

  function clearStyles(): void {
    for (const el of touched) {
      el.style.removeProperty('opacity');
      el.style.removeProperty('pointer-events');
      el.style.removeProperty('top');
      el.style.removeProperty('height');
      el.style.removeProperty('transform');
    }
    items.forEach((li) => li.classList.remove('is-locked', 'is-current'));
    for (const p of ['--stage-top', '--stage-h', '--col-w', '--track-end']) root.style.removeProperty(p);
  }

  /** Back to the still tier for good (no WebGL, a lost context, or leaving the page). */
  function disarm(): void {
    alive = false;
    mm.revert();
    gsap.ticker.remove(swayTick);
    io.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pointermove', onPointer);
    window.removeEventListener('resize', onResize);
    INTERACTIONS.forEach((t) => window.removeEventListener(t, onInteract));
    stage?.dispose();
    stage = null;
    leaders!.replaceChildren();
    svh.remove();
    root.classList.remove('is-armed', 'is-live');
    clearStyles();
    refreshSoon();
  }

  return disarm;
}

/** Whether the browser will make a WebGL 2 context now. The test context is released straight away. */
function canWebGL2(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

function whenLoaded(fn: () => void): void {
  const go = () => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 600 });
    else window.setTimeout(fn, 60);
  };
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}
