// Plain-English wording for the API's error codes. One place, so every screen says the same thing.
import { ApiError } from './api';

const MESSAGES: Record<string, string> = {
  required: 'This is required.',
  too_long: 'This is too long.',
  too_many: 'There are too many entries.',
  invalid: 'This value isn’t valid.',
  invalid_slug: 'Use lowercase letters, numbers and hyphens only.',
  slug_taken: 'This address is already in use. Choose another.',
  reserved: 'This address belongs to an old page of the site. Choose another.',
  reserved_top: 'This address is used by a page of the site. Choose another.',
  post_slug_taken: 'Another news post uses this address, now or as an old address. Choose another.',
  invalid_date: 'Enter a real date.',
  invalid_email: 'Enter a valid email address.',
  email_taken: 'There is already a user with this email address.',
  password_too_short: 'Use at least 12 characters.',
  password_is_email: 'The password can’t be the email address.',
  wrong_password: 'The current password is wrong.',
  invalid_token: 'This link or token isn’t valid. It may have expired or been used already.',
  login_failed: 'The email or password is wrong. After 5 failed attempts the account is locked for 15 minutes.',
  rate_limited: 'Too many attempts. Wait 15 minutes and try again.',
  conflict: 'Someone else changed this while you were editing. Reload it to see their changes (your unsaved changes will be lost).',
  csrf: 'Your session token is out of date. Reload the page.',
  forbidden: 'Only an owner can do this.',
  forbidden_origin: 'The request came from another site and was refused.',
  unauthorized: 'Your session has ended. Sign in again.',
  must_change_password: 'Choose a new password first.',
  not_found: 'Not found. It may have been deleted.',
  trashed: 'This is in the Trash. Restore it first.',
  already_trashed: 'This is already in the Trash.',
  not_trashed: 'Move it to the Trash first.',
  already_set_up: 'The first admin already exists. Sign in instead.',
  invalid_video: 'Use a YouTube or Vimeo address.',
  both_or_neither: 'Enter both angles, or neither.',
  invalid_number: 'Enter a valid number.',
  title_required: 'Give this group a title.',
  rows_required: 'Add at least one row.',
  columns_required: 'A table needs at least two columns.',
  row_incomplete: 'Every row needs both a label and a value.',
  too_large: 'The file is too large.',
  no_file: 'Choose a file.',
  upload_failed: 'The upload failed. Try again.',
  invalid_image: 'Use a JPEG, PNG or WebP image.',
  image_dimensions: 'Images must be between 16 and 6000 pixels on each side.',
  gd_missing: 'This server can’t process images (the PHP GD extension is missing). Ask the hosting company to enable it.',
  too_many_images: 'A product can have up to 20 images.',
  invalid_pdf: 'Use a PDF file.',
  pdf_required: 'A public download needs a PDF file.',
  invalid_attachment: 'Choose a PDF, DOC or DOCX file without macros.',
  too_many_attachments: 'A post can have up to 30 attachments.',
  shape: 'Keep the same structure as the English: the same number of groups, rows and cells.',
  empty_cell: 'Fill in every title, label and value.',
  category_not_empty: 'This category still has products (including any in the Trash). Move or delete them first.',
  last_owner: 'There must always be at least one active owner.',
  cannot_disable_self: 'You can’t disable your own account.',
  translator_off: 'Machine translation is off. An owner can add a DeepL key in Settings.',
  translator: 'The translation service failed.',
  no_key: 'Save a DeepL key first.',
  invalid_lang: 'Unknown language.',
  translation_exists: 'There is already a translation into that language. Confirm that it may be deleted.',
  translation_incomplete: 'Translate every field into that language first, then make it the original.',
  unchanged: 'That is already the original language.',
  news_not_ready:
    'News isn’t set up in this database yet: the news tables are missing. They come with the site’s database update, which the agency runs.',
  preview_failed: 'The preview couldn’t be made. Try again; if it keeps happening, tell the agency.',
  bad_action: 'The server didn’t understand that request.',
  revision_required: 'Reload the page and try again.',
  method_not_allowed: 'The server didn’t accept that request.',
  server_error: 'Something went wrong on the server. Try again; if it keeps happening, tell the agency.',
  network: 'Couldn’t reach the server. Check your internet connection and try again.',
  // Publishing results (Publisher::publishAll).
  inactive: 'Publishing is off on this server (the development server). Pages are not written here.',
  not_writable: 'The server can’t write the site’s files, so pages were not updated. Ask the hosting company to make the site folder writable for PHP.',
  busy: 'Pages are being published already. Try again in a moment.',
  lock: 'Publishing couldn’t start: the server can’t open its lock file. Try again; if it keeps happening, tell the agency.',
  failed: 'Publishing the pages failed. Try “Republish all pages” on the Dashboard; if it keeps failing, tell the agency.',
  catalog_failed:
    'The product and catalogue pages couldn’t be written. Try “Republish all pages” on the Dashboard; if it keeps failing, tell the agency.',
  news_failed:
    'Products were published, but the news pages couldn’t be written. Try “Republish all pages” on the Dashboard; if it keeps failing, tell the agency.',
};

/** Where a message is shown. The news screens get their own wording where a product text would be wrong. */
export type MessageContext = 'product' | 'news';

const NEWS_MESSAGES: Record<string, string> = {
  too_many_images: 'A post can have up to 30 pictures.',
};

export function message(code: string | undefined | null, ctx: MessageContext = 'product'): string {
  if (!code) return MESSAGES.server_error;
  return (ctx === 'news' ? NEWS_MESSAGES[code] : undefined) ?? MESSAGES[code] ?? `Error: ${code}`;
}

/** The message for an error thrown by api.ts (or anything else). */
export function errorText(e: unknown, ctx?: MessageContext): string {
  if (e instanceof ApiError) {
    if (e.code === 'translator' && typeof e.data.message === 'string') return `${MESSAGES.translator} ${e.data.message}`;
    if (e.code === 'invalid' && Object.keys(e.errors).length) return 'Some fields need attention: see the messages below them.';
    return message(e.code, ctx);
  }
  return MESSAGES.server_error;
}

/** Field errors from an ApiError, as messages. */
export function fieldErrors(e: unknown, ctx?: MessageContext): Record<string, string> {
  if (!(e instanceof ApiError)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(e.errors)) out[k] = message(v, ctx);
  return out;
}

export function formatDateTime(s: string | null | undefined): string {
  if (!s) return '—';
  const d = new Date(s.replace(' ', 'T') + (s.endsWith('Z') || s.includes('+') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** A calendar date ('2025-09-01', a post's date) as "1 Sept 2025". It has no time, so no time zone may shift it. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function formatBytes(n: number | null | undefined): string {
  if (!n) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

export const LANG_NAMES: Record<string, string> = {
  en: 'English',
  fr: 'French',
  de: 'German',
  uk: 'Ukrainian',
  it: 'Italian',
  es: 'Spanish',
  bg: 'Bulgarian',
};
/** The site's languages, in the site's order (ERG_LANGS). */
export const ALL_LANGS = ['en', 'fr', 'de', 'uk', 'it', 'es', 'bg'] as const;
export type Lang = (typeof ALL_LANGS)[number];
/** The languages products and categories are translated into: their source is always English. */
export const OTHER_LANGS = ['fr', 'de', 'uk', 'it', 'es', 'bg'] as const;

/** The languages an item written in `source` is translated into, in the site's order. */
export function targetsOf(source: string): Lang[] {
  return ALL_LANGS.filter((l) => l !== source);
}

/** An audit-log entry as a plain sentence: "Published product #12", "Signed in". */
const ALONE: Record<string, string> = {
  setup: 'Set up the admin',
  login: 'Signed in',
  login_failed: 'Failed to sign in',
  login_throttled: 'Sign-in blocked after too many attempts',
  logout: 'Signed out',
  password_change: 'Changed their password',
  password_reset_requested: 'Asked for a password reset link',
  password_reset: 'Reset their password',
  republish: 'Republished all pages',
};
const VERBS: Record<string, string> = {
  create: 'Added',
  update: 'Edited',
  publish: 'Published',
  unpublish: 'Unpublished',
  trash: 'Moved to the Trash:',
  restore: 'Restored',
  delete: 'Deleted',
  duplicate: 'Duplicated',
  reorder: 'Reordered',
  translate: 'Edited the translations of',
  machine_translate: 'Machine-translated',
  set_source: 'Changed the original language of',
  upload_image: 'Added an image to',
  update_images: 'Edited the images of',
  delete_image: 'Removed an image from',
  set_cover: 'Changed the cover picture of',
  add_document: 'Added a document to',
  update_document: 'Edited a document of',
  replace_document: 'Replaced a document file of',
  delete_document: 'Removed a document from',
  reorder_documents: 'Reordered the documents of',
  add_attachment: 'Added an attachment to',
  update_attachment: 'Edited an attachment of',
  replace_attachment: 'Replaced an attachment file of',
  delete_attachment: 'Removed an attachment from',
  reorder_attachments: 'Reordered the attachments of',
  handled: 'Marked as handled:',
  reopen: 'Marked as new:',
  spam: 'Marked as spam:',
  note: 'Added a note to',
  role: 'Changed the role of',
  disable: 'Disabled',
  enable: 'Enabled',
  temp_password: 'Set a temporary password for',
};
const SPECIAL: Record<string, string> = {
  'update settings': 'Changed the settings',
  'export enquiry': 'Exported the enquiries',
  'export subscriber': 'Exported the subscribers',
  'purge enquiry': 'Deleted enquiries past the keeping period',
  'reorder category': 'Reordered the categories',
  'reorder_documents site': 'Reordered the site-wide documents',
};
/** How an entity reads in a sentence when it isn't its own name ("news post #3", not "news #3"). */
const TARGETS: Record<string, string> = { news: 'news post', site: 'the site' };
/** Where an entity's screen is. Deleted items have none. */
const SCREENS: Record<string, string> = { product: '#/products/', enquiry: '#/enquiries/', news: '#/news/' };
export function activityText(e: { action: string; entity: string | null; entity_id: number | null }): { text: string; href?: string; target?: string } {
  if (ALONE[e.action]) return { text: ALONE[e.action] };
  const special = SPECIAL[`${e.action} ${e.entity ?? ''}`];
  if (special) return { text: special };
  const verb = VERBS[e.action] ?? e.action.replace(/_/g, ' ');
  const target = e.entity ? `${TARGETS[e.entity] ?? e.entity}${e.entity_id ? ` #${e.entity_id}` : ''}` : '';
  const screen = e.entity ? SCREENS[e.entity] : undefined;
  const href = e.entity_id && e.action !== 'delete' && screen ? `${screen}${e.entity_id}` : undefined;
  return { text: verb, target, href };
}
