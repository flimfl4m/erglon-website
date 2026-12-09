// Category filter for the catalogue (PHP markup: a[data-filter] chips, section[data-cat] groups): shows and hides
// the groups and marks the current chip. No GSAP here: the page needs this at load (an address with #category),
// while the animated version (catalogFlip.ts, with Flip) loads only when someone uses the chips.
export function applyFilter(root: HTMLElement, filter: string): void {
  for (const sec of root.querySelectorAll<HTMLElement>('[data-cat]')) sec.hidden = filter !== 'all' && sec.dataset.cat !== filter;
  for (const c of root.querySelectorAll<HTMLAnchorElement>('a[data-filter]')) {
    if ((c.dataset.filter || 'all') === filter) c.setAttribute('aria-current', 'true');
    else c.removeAttribute('aria-current');
  }
  void import('./scroll').then(({ refreshSoon }) => refreshSoon(200));
}
