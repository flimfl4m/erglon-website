// The smaller moments, started per page by reveal.ts. Each runs only with motion allowed; the
// markup's resting state is the finished one, so reduced motion and no JavaScript show every final state.
//   [data-marquee]      the specification strip: a loop whose speed follows scroll velocity; pauses on hover
//   [data-tune]         feeds "tune in" in turn: a burst of static, then the picture, then the brackets lock
//   [data-why-line]     the claims light in sequence as their line draws itself
//   .featured-card      cards tilt a little towards the pointer (fine pointers only); the Pixel Lock and NPU Lock
//                       pictures get a lock box that closes on the target and then tracks it
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { MQ } from './boot';

gsap.registerPlugin(ScrollTrigger);

const belowFold = (el: Element) => el.getBoundingClientRect().top > window.innerHeight * 0.85;

export function initMoments(root: HTMLElement): () => void {
  const mm = gsap.matchMedia(root);
  mm.add(MQ.motion, () => {
    const offs = [marquees(root), tuneIn(root), whyLine(root), lockBoxes(root)];
    return () => offs.forEach((f) => f());
  });
  mm.add(`${MQ.motion} and ${MQ.fine}`, () => tilt(root));
  return () => mm.revert();
}

function marquees(root: HTMLElement): () => void {
  const offs: (() => void)[] = [];
  root.querySelectorAll<HTMLElement>('[data-marquee]').forEach((m) => {
    const track = m.querySelector<HTMLElement>('.marquee__track');
    if (!track) return;
    const loop = gsap.to(track, { xPercent: -50, ease: 'none', duration: 42, repeat: -1, paused: true });
    let hover = false;
    let base = 1;
    const speed = (to: number, duration: number) => gsap.to(loop, { timeScale: to, duration, overwrite: true });
    const st = ScrollTrigger.create({
      trigger: m,
      start: 'top bottom',
      end: 'bottom top',
      onToggle: (self) => (self.isActive ? loop.play() : loop.pause()),
      onUpdate: (self) => {
        if (hover) return;
        // Faster while the page moves, easing back to the resting speed.
        base = 1 + Math.min(Math.abs(self.getVelocity()) / 350, 6);
        speed(base, 0.2).then(() => !hover && speed(1, 1.4));
      },
    });
    const enter = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      hover = true;
      speed(0, 0.5);
    };
    const leave = () => {
      hover = false;
      speed(1, 0.8);
    };
    m.addEventListener('pointerenter', enter);
    m.addEventListener('pointerleave', leave);
    offs.push(() => {
      m.removeEventListener('pointerenter', enter);
      m.removeEventListener('pointerleave', leave);
      st.kill();
      loop.kill();
      gsap.set(track, { clearProps: 'transform' });
    });
  });
  return () => offs.forEach((f) => f());
}

function tuneIn(root: HTMLElement): () => void {
  const offs: (() => void)[] = [];
  root.querySelectorAll<HTMLElement>('[data-tune]').forEach((group) => {
    const feeds = [...group.querySelectorAll<HTMLElement>('.feed')];
    if (!feeds.length || !belowFold(group)) {
      feeds.forEach((f) => f.classList.add('is-locked'));
      return;
    }
    const media = feeds.map((f) => f.querySelector<HTMLElement>('.feed__media'));
    // The static is made here, not in the markup: without motion there is nothing to tune.
    const noise = feeds.map((f) => {
      const n = document.createElement('span');
      n.className = 'feed__static';
      n.setAttribute('aria-hidden', 'true');
      f.appendChild(n);
      return n;
    });
    gsap.set(media, { opacity: 0.12 });
    const tl = gsap.timeline({ scrollTrigger: { trigger: group, start: 'top 78%', once: true } });
    feeds.forEach((f, i) => {
      const at = i * 0.24;
      tl.fromTo(noise[i], { opacity: 0.9 }, { opacity: 0, duration: 0.42, ease: 'steps(6)' }, at)
        .fromTo(media[i], { opacity: 0.12, scaleY: 1.04 }, { opacity: 1, scaleY: 1, duration: 0.38, ease: 'power2.out', clearProps: 'transform,opacity' }, at + 0.06)
        .call(() => f.classList.add('is-locked'), [], at + 0.36);
    });
    offs.push(() => {
      tl.scrollTrigger?.kill();
      tl.kill();
      gsap.set(media, { clearProps: 'opacity,transform' });
      noise.forEach((n) => n.remove());
      feeds.forEach((f) => f.classList.add('is-locked'));
    });
  });
  return () => offs.forEach((f) => f());
}

function whyLine(root: HTMLElement): () => void {
  const line = root.querySelector<HTMLElement>('[data-why-line]');
  if (!line || !belowFold(line)) return () => {};
  const items = [...line.querySelectorAll<HTMLElement>(':scope > li')];
  line.dataset.armed = '';
  line.style.setProperty('--why-p', '0');
  const draw = 1.6;
  const tl = gsap.timeline({ scrollTrigger: { trigger: line, start: 'top 75%', once: true } });
  tl.to(line, { '--why-p': 1, duration: draw, ease: 'power2.inOut' });
  items.forEach((li, i) => tl.call(() => li.classList.add('is-lit'), [], ((i + 0.6) / items.length) * draw));
  return () => {
    tl.scrollTrigger?.kill();
    tl.kill();
    delete line.dataset.armed;
    line.style.removeProperty('--why-p');
    items.forEach((li) => li.classList.remove('is-lit'));
  };
}

function tilt(root: HTMLElement): () => void {
  const offs: (() => void)[] = [];
  root.querySelectorAll<HTMLElement>('.featured-card').forEach((card) => {
    let rx: gsap.QuickToFunc | null = null;
    let ry: gsap.QuickToFunc | null = null;
    const move = (e: PointerEvent) => {
      // Not while the card is still waiting for or running its reveal: that tween owns the transform.
      if (e.pointerType !== 'mouse' || gsap.isTweening(card) || Number(gsap.getProperty(card, 'opacity')) < 1) return;
      if (!rx || !ry) {
        gsap.set(card, { transformPerspective: 1000 });
        rx = gsap.quickTo(card, 'rotationX', { duration: 0.6, ease: 'power3.out' });
        ry = gsap.quickTo(card, 'rotationY', { duration: 0.6, ease: 'power3.out' });
      }
      const r = card.getBoundingClientRect();
      ry(((e.clientX - r.left) / r.width - 0.5) * 6);
      rx(-((e.clientY - r.top) / r.height - 0.5) * 5);
    };
    const leave = () => {
      rx?.(0);
      ry?.(0);
    };
    card.addEventListener('pointermove', move);
    card.addEventListener('pointerleave', leave);
    offs.push(() => {
      card.removeEventListener('pointermove', move);
      card.removeEventListener('pointerleave', leave);
      gsap.set(card, { clearProps: 'transform' });
    });
  });
  return () => offs.forEach((f) => f());
}

function lockBoxes(root: HTMLElement): () => void {
  const offs: (() => void)[] = [];
  root.querySelectorAll<HTMLElement>('.featured-card__lockbox').forEach((box) => {
    // Acquire: the box closes in from wide and faint, the ticks turn lock-green; then it follows the target.
    box.dataset.armed = '';
    gsap.set(box, { scale: 1.8, opacity: 0 });
    const track = gsap.timeline({ paused: true, repeat: -1, yoyo: true, defaults: { ease: 'sine.inOut' } });
    track.to(box, { xPercent: 7, yPercent: -5, duration: 2.2 }).to(box, { xPercent: -5, yPercent: 4, duration: 2.6 });
    const acquire = gsap.to(box, {
      scale: 1,
      opacity: 1,
      duration: 0.9,
      ease: 'back.out(1.6)',
      paused: true,
      onComplete: () => {
        box.classList.add('is-locked');
        track.play();
      },
    });
    const st = ScrollTrigger.create({
      trigger: box,
      start: 'top 85%',
      end: 'bottom top',
      onEnter: () => (acquire.progress() < 1 ? acquire.play() : track.play()),
      onEnterBack: () => acquire.progress() === 1 && track.play(),
      onLeave: () => track.pause(),
      onLeaveBack: () => track.pause(),
    });
    offs.push(() => {
      st.kill();
      acquire.kill();
      track.kill();
      box.classList.remove('is-locked');
      delete box.dataset.armed;
      gsap.set(box, { clearProps: 'transform,opacity' });
    });
  });
  return () => offs.forEach((f) => f());
}
