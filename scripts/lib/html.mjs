// HTML: a small tokenizer, tree and serializer. Enough for the recovered WordPress output, which is well formed.
// Moved verbatim from scripts/import-news.mjs, which cleans the recovered posts with it. scripts/convert-news.mjs
// and scripts/lib/news.mjs use it to turn a post's bodyHtml into news Markdown and to prove that the Markdown
// renders back to the same tree.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp']);
const TAG_RE = /<!--[\s\S]*?-->|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
const ATTR_RE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '–', mdash: '—', hellip: '…', laquo: '«',
  raquo: '»', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', bdquo: '„', sbquo: '‚', copy: '©', reg: '®', trade: '™',
  deg: '°', micro: 'µ', times: '×', middot: '·', bull: '•', euro: '€', shy: '\u00ad', thinsp: '\u2009', ensp: '\u2002',
  emsp: '\u2003', zwj: '\u200d', zwnj: '\u200c',
};

function decodeEntities(s) {
  return s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (all, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : all;
    }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? all;
  });
}

/** Parses HTML into nodes: { type: 'text', text } (decoded) and { type: 'el', name, attrs, children }. */
function parseHtml(html) {
  const root = { type: 'root', children: [] };
  const stack = [root];
  const pushText = (raw) => raw && stack.at(-1).children.push({ type: 'text', text: decodeEntities(raw) });
  let last = 0;
  TAG_RE.lastIndex = 0;
  for (let m; (m = TAG_RE.exec(html)); ) {
    pushText(html.slice(last, m.index));
    last = TAG_RE.lastIndex;
    if (!m[2]) continue; // comment, doctype, processing instruction
    const name = m[2].toLowerCase();
    if (m[1]) {
      // End tag: close the nearest open element of that name; a stray end tag is ignored.
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].name === name) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const attrs = {};
    for (const a of m[3].matchAll(ATTR_RE)) attrs[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? '');
    const el = { type: 'el', name, attrs, children: [] };
    stack.at(-1).children.push(el);
    if (VOID.has(name) || m[4]) continue;
    if (RAW_TEXT.has(name)) {
      const end = html.toLowerCase().indexOf(`</${name}`, last);
      const gt = end < 0 ? -1 : html.indexOf('>', end);
      el.children.push({ type: 'text', text: html.slice(last, end < 0 ? html.length : end) });
      last = gt < 0 ? html.length : gt + 1;
      TAG_RE.lastIndex = last;
      continue;
    }
    stack.push(el);
  }
  pushText(html.slice(last));
  return root.children;
}

const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;');
const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function serialize(nodes) {
  return nodes
    .map((n) => {
      if (n.type === 'text') return escText(n.text);
      const attrs = Object.entries(n.attrs)
        .filter(([, v]) => v !== undefined && v !== null)
        .map(([k, v]) => ` ${k}="${escAttr(String(v))}"`)
        .join('');
      return VOID.has(n.name) ? `<${n.name}${attrs}>` : `<${n.name}${attrs}>${serialize(n.children)}</${n.name}>`;
    })
    .join('');
}

const BLOCK_LEVEL = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'pre', 'div']);

/** Visible text of nodes, with a space at block boundaries and line breaks. */
function textOf(nodes) {
  return nodes
    .map((n) => {
      if (n.type === 'text') return n.text;
      if (n.name === 'br') return ' ';
      const inner = textOf(n.children);
      return BLOCK_LEVEL.has(n.name) ? ` ${inner} ` : inner;
    })
    .join('');
}
const squash = (s) => s.replace(/[\s\u00a0]+/g, ' ').trim();

export { VOID, RAW_TEXT, BLOCK_LEVEL, decodeEntities, parseHtml, escText, escAttr, serialize, textOf, squash };
