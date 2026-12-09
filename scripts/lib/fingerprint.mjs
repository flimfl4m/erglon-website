// Source fingerprints for translations. private/lib/Catalog.php::fingerprint() is the PHP
// twin: a translation counts only while its stored hash equals the current English field's hash.
import { createHash } from 'node:crypto';

const US = '\x1f';
const RS = '\x1e';
const GS = '\x1d';
// PHP trim()'s default set, not String.prototype.trim (which also strips Unicode spaces). NUL and VT are meant.
// eslint-disable-next-line no-control-regex
const norm = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '');

export function flatten(field, value) {
  switch (field) {
    case 'highlights':
      return (value ?? []).map(norm).join(US);
    case 'specs':
      return (value ?? []).map((g) => norm(g.title) + RS + (g.rows ?? []).map((r) => norm(r.label) + US + norm(r.value)).join(RS)).join(GS);
    case 'spec_tables':
      return (value ?? [])
        .map((t) => norm(t.title) + RS + (t.columns ?? []).map(norm).join(US) + RS + (t.rows ?? []).map((r) => r.map(norm).join(US)).join(RS))
        .join(GS);
    default:
      return norm(value);
  }
}

export function fingerprint(field, value) {
  return createHash('sha1').update(flatten(field, value), 'utf8').digest('hex');
}
