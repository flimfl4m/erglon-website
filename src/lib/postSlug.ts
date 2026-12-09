// The news post slug rule and the top-level names no post can take. The router uses it, and the admin
// may import it too, but never src/routes.ts, which pulls in every page loader. It depends only on slug.ts (no
// imports) and reserved.json.
import { top } from '../content/reserved.json';
import { POST_SLUG_RE } from './slug';

// A news post's slug. slug.ts holds the only definition; Slug::POST_RE in PHP is the same pattern, and prerender
// builds the inline guard's from this one.
export { POST_SLUG_RE };

/** The slug the build renders the post template with. It is reserved, so no post can take it. */
export const POST_TEMPLATE_SLUG = 'x-template';

/**
 * Names the site uses at the top level (src/content/reserved.json). Marked pure, so a bundle that imports only
 * POST_SLUG_RE leaves the names out.
 */
export const RESERVED_TOP: ReadonlySet<string> = /* @__PURE__ */ new Set(top);

/** A slug a post can have: it follows the rule and the site doesn't use the name itself. */
export function isPostSlug(s: string): boolean {
  return POST_SLUG_RE.test(s) && !RESERVED_TOP.has(s);
}
