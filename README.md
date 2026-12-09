# erglon.com

The website of Erglon Group LTD (thermal camera cores, microdisplays, imaging processors), rebuilt from the old WordPress site. Public pages in seven languages, a product catalogue managed in an admin, and enquiry forms that store every message and email it.

Using the admin (products, news, enquiries, users, settings) is covered in `docs/ADMIN-GUIDE.md`.

## Stack

| Part | What it is |
| --- | --- |
| Public site | React 19 and TypeScript on Vite 8. Every page is rendered to HTML at build time (`src/entry-server.tsx`, `scripts/prerender.mjs`), and React takes it over in the browser (`src/entry-client.tsx`). English is at `/`; French, German, Ukrainian, Italian, Spanish and Bulgarian are under `/fr/`, `/de/`, `/uk/`, `/it/`, `/es/` and `/bg/`. |
| Motion | GSAP 3 (ScrollTrigger, SplitText, ScrambleText, Flip), in `src/motion/`. Everything has a still version under reduced motion and without JavaScript. |
| The exploded core | three.js, on the home page only (`src/three/core/`, `src/motion/coreStage.ts`). It loads after the visitor's first gesture, and only when motion is allowed and the browser can make a WebGL 2 context. Otherwise the page keeps its prerendered stills. |
| Server | PHP 8.1 endpoints in `public/api/`, with no framework and no Composer. Shared code is in `public/private/lib/`, which is never served. |
| Database | MySQL 5.7 / MariaDB 10.4 compatible (`database/`). It holds the catalogue, translations, enquiries, subscribers, admin users and settings. |
| Admin | A separate React app at `/admin/` (`admin/index.html`, `src/admin/`), using `public/api/admin/`. |
| Hosting | Apache or LiteSpeed shared hosting, uploaded over FTP. `public/.htaccess` is fixed: the build checks it byte for byte against `scripts/fixtures/htaccess.root`. Nothing runs on Node on the server. |

## Folders

```
src/                 the public site (pages, components, motion, three.js, strings) and the admin app (src/admin/)
public/              copied into dist/ as is: .htaccess, api/ (PHP endpoints), private/ (config, PHP code, logs),
                     documents (files/), icons, share cards (og/), robots.txt, the sitemap index
database/            schema.sql, seed.sql (generated), migrations/
content/             the source of the seed: catalogue JSON per language (catalog/), news posts and their
                     <slug>.<lang>.json translations (news/, imported once from the old site by
                     scripts/import-news.mjs and scripts/convert-news.mjs), and per-language lists of strings
                     allowed to equal English (glossary/<lang>.allow.json)
scripts/             build steps, checks, the local servers, the PHP harness image (harness/)
tests/               unit/ (Vitest), php/, api/ (the PHP back end), e2e/ (Playwright), layout/
docs/                the admin guide
qa/                  reports from the checks (git-ignored)
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run build` | The whole deployable site in `dist/`: the public app, the admin, every page prerendered in every language, the publisher's templates and strings, the PHP endpoints and `private/`. It needs `public/private/config.php`, and it fails if that file still has placeholder values. |
| `npm run preview` | Builds, then serves `dist/` with PHP 8.1 and the database at http://127.0.0.1:4530/. This is the real local site, and every test uses it. `-- --no-build` serves the current `dist/`; `-- --stop` stops it. |
| `npm run preview:php` | Build, then `php -S` with your own PHP and `scripts/dev-router.php`. Without a MySQL driver in that PHP, only the static pages work; `preview` has everything. |
| `npm run dev` | Vite with hot reload at http://127.0.0.1:4532/. `/api` and `/uploads` go to PHP 8.1 with the database on 4531. Product pages render from the API there, because the publisher runs only in `preview`. |
| `npm run db:up` | Starts the local database (MariaDB 10.6, container `erglon-db`, 127.0.0.1:3307). On its first start it loads `schema.sql` and `seed.sql`. |
| `npm run db:reset` | Deletes the local database and loads `schema.sql` and `seed.sql` again. |
| `npm run seed` | Regenerates `database/seed.sql` from `content/catalog/`, after validating it. |
| `npm run check` | Everything below, in order. It must pass before any release. |
| `npm run typecheck`, `lint`, `test` | TypeScript, ESLint, and the Vitest unit tests (`tests/unit/`). |
| `npm run check:i18n` | Every language has every English key, with the same `{placeholders}` and no untranslated copies. Also checks the seed's translations. |
| `npm run check:contrast` | The colour pairs the design uses meet WCAG AA. |
| `npm run check:facts` | The business facts (phone, email, address) are right on every page, no old details come back, and no page shows a price. |
| `npm run check:links` | Every internal link, image, form, fragment, sitemap entry and language alternate resolves to a file in `dist/`. |
| `npm run check:php` | `php -l` with PHP 8.3 and PHP 8.1, then `tests/php/`. Name files (`npm run check:php -- tests/php/news_test.php`) to lint and run only those; the tests that read the build need `npm run build` first. |
| `npm run check:htaccess` | Serves `dist/` with Apache and the real `.htaccess` in Docker (127.0.0.1:4534), and checks the rewrites, the blocked `private/` folder and the headers. |
| `npm run check:api` | The PHP back end, end to end: health, the forms and their limits, the catalogue API, the admin (sign-in, roles, a product's life cycle), uploads, machine translation (with a stand-in translator) and the publisher. It resets the local database to the seed first. |
| `npm run test:e2e` | Playwright against the preview. Desktop Chromium and a phone run everything; WebKit and Firefox run the smoke set. Covers every page in every language, the forms, the core's three tiers, the keyboard, axe, touch targets and the byte budgets. |
| `npm run lighthouse` | Lighthouse on Home, a catalogue page, a product page and Contact, in English and Bulgarian, on mobile and desktop. Each score is the median of three runs, saved in `qa/lighthouse/`. |
| `npm run screens` | Screenshots of the public pages at seven widths (320 to 1920 px) in every language, plus a layout report (overflow, clipped text, broken words), saved in `qa/screens/`. `--langs`, `--widths` and `--only` narrow it down. |
| `npm run check:migrations` | The database files under the deploy tool's rules: every migration frozen in `database/migrations.lock`, safe to run twice, and Set up and Apply ending with the same database, starting from the first release's (`tests/fixtures/db-v1.0.0/`). Needs Docker. |
| `npm run check:release` | `check`, then `check:migrations` on MariaDB 10.4, MySQL 5.7 and MySQL 8.4, then `lighthouse`. |
| `npm run assets`, `og`, `render:core` | Run by hand, and their output is committed: the optimised images, the share cards and icons, and the core's stills. |

## Local setup

You need Node 22 with npm 10, and Docker (rootless is fine). A host PHP is optional; it is used only for `php -l`.

1. `npm ci`
2. Copy `public/private/config.example.php` to `public/private/config.php` (it is git-ignored) and give it local values:

   ```php
   'db' => ['host' => '127.0.0.1', 'port' => 3307, 'name' => 'erglon', 'user' => 'erglon', 'password' => 'erglon-local-dev'],
   'mail' => ['to' => 'test@example.com', 'from' => 'website@erglon.com', 'from_name' => 'Erglon Group LTD'],
   'site_url' => 'https://erglon.com',
   ```

   These are the local Docker database's values. On a server, `private/config.php` holds that server's database login and mail settings; it is never committed.
3. `npm run db:up`
4. `npm run preview`, then open http://127.0.0.1:4530/.

**The PHP harness.** Every PHP that touches the database runs in a small image built from `scripts/harness/` (PHP 8.1 with `pdo_mysql` and GD), started by the scripts:

| Container | Port | Use |
| --- | --- | --- |
| `erglon-php` | 4530 | preview |
| `erglon-dev-php` | 4531 | dev |
| `erglon-apache` | 4534 | the `.htaccess` check |

Inside the harness, port 3307 is forwarded to the database, so `config.php` works unchanged. The image is built the first time a script needs it.

**Mail never leaves the machine.** In the harness, PHP's `mail()` appends every message to `qa/mail/capture.eml` (`scripts/harness/fake-sendmail.sh`). The tests read it from there.

**The admin, locally.** Open http://127.0.0.1:4530/admin/. While no admin exists, the server writes a setup token to `dist/private/state/setup-token.txt`; the setup screen asks for it. A build empties `dist/`, and the next admin request writes a new token.

## How the pages are made

**Static pages** are rendered at build time, in every language they exist in: Home, About, the notes, News and its posts, Contact, the CEO card, the legal pages and 404. Their text lives in the code and the string files.

A post's text lives in `content/news/<post>.json`. Its page hydrates with the body already in the HTML (`[data-post-body]`), so the browser downloads only the rest of the post. That is a `?meta` import, which the `erglon-post-meta` plugin in `vite.config.ts` makes from the same file.

**Product and catalogue pages** come from the database, through the PHP publisher (`public/private/lib/Publisher.php`):

1. The build writes what the publisher needs into `dist/private/`:
   - the page templates (`templates/`), prerendered by React with tokens in place of the product's details;
   - the strings PHP needs (`i18n/<lang>.json`, from `src/i18n/<lang>/php.json`);
   - `build.json`, which holds the build's id and every template's hash.
2. PHP fills the templates and writes:
   - `product/<slug>/index.html` and `<lang>/product/<slug>/index.html`, for every published product in every language;
   - `products/index.html` in every language;
   - `sitemap-products.xml`.
3. It publishes at three moments:
   - on the first API request after a new build arrives, once per build id, and only when every template is present with its listed hash (so never from a half-uploaded build);
   - after every change in the admin that affects the public site;
   - when someone presses Republish on the admin's dashboard.
4. It deletes only files it recorded writing (in `private/state/`), never one of the build's own pages, and never anything outside the site folder. Without `build.json` (in `npm run dev`) it does nothing.

React hydrates a published page, so the publisher's HTML must match React's render of the same data exactly; `tests/php/publisher_test.php` checks the publisher's side.

A product address that has no file yet falls through `.htaccess` to `index.html`. The app then fetches the product from `/api/product.php` and renders it. An address that matches no product goes to `/404/` in its language. Old WordPress addresses are small redirect pages, listed in `src/content/redirects.json`.

## Strings and languages

- Strings live in `src/i18n/<lang>/<namespace>.json`. English is the reference: the `Strings` type is built from it, so a missing English key is a type error.
- In a component, read a string with `const { s } = useI18n()`, then `s.<namespace>.<key>`. Placeholders are written `{name}` and filled with `fmt(s.x.y, { name })`.
- Product, category and post texts are not here: they come from `content/` (the seed) and, once live, from the admin.

**To add a string:**

1. Add the key to the English file.
2. Add the same key to the six other languages' files.
3. Run `npm run check:i18n`. It fails if any language is missing the key or its placeholders, or still has the English text.

**Strings that PHP needs** (published pages, emails) go in `php.json`.

**A new namespace** (a new JSON file) needs four things:

- the file in all seven language folders;
- an import in each `src/i18n/<lang>/index.ts`;
- its name in `ALL` in `src/i18n/index.ts`;
- its name in the `strings` of every route in `src/routes.ts` that uses it, or in `SHELL_NAMESPACES` if every page needs it.

Pages load only the shell's strings and their own namespaces.

## Database changes

`database/schema.sql` builds the whole schema from nothing. `database/seed.sql` is generated, with one row per `INSERT`. Deploy uses them like this:

- On an empty database, it runs `schema.sql`, then `seed.sql`, then records every migration as already applied.
- Later, it applies the migrations it hasn't recorded, in name order (in the table `_rebuildly_migrations`).

**To add a migration:**

1. Make a new file in `database/migrations/` named `NNN_short_name.sql`. Use the next number, zero-padded (`001_…`, `002_…`).
2. Make the same change in `schema.sql`, so a fresh database ends up identical.
3. Never edit a migration once it has been deployed; write another one instead.

Each file must keep to these rules:

- `ENGINE=InnoDB`, `utf8mb4` with `utf8mb4_unicode_ci`;
- nothing newer than MySQL 5.7 or MariaDB 10.4;
- small statements;
- no `DELIMITER`, triggers, procedures, `CREATE DATABASE` or `USE`.

To try one locally, run it against `erglon-db`:

```
docker exec -i erglon-db mariadb -uerglon -perglon-local-dev erglon < database/migrations/NNN_short_name.sql
```

Or run `npm run db:reset` once `schema.sql` has the change.

**To re-seed:**

1. Edit the JSON in `content/catalog/`: one file per product in English, plus one per language with its translated fields.
2. Run `npm run seed`, which validates the files and rewrites `seed.sql`.
3. Run `npm run db:reset`, which reloads the local database.

`seed.sql` runs only on an empty database. Once a server has content, change it in the admin, not by re-seeding.

## Deploying

The server needs Apache or LiteSpeed with PHP 8.1 or later (`pdo_mysql` and GD) and a MySQL 5.7+ or MariaDB 10.4+ database. Nothing runs on Node there.

1. `npm ci`, then `npm run build`.
2. Upload the contents of `dist/` to the web root, including `.htaccess` and `private/`.
3. Give the server its own `private/config.php`, with its database login, the address enquiries are emailed to, and `site_url`.
4. On an empty database, run `database/schema.sql`, then `database/seed.sql`. A database that already has content only needs the migrations it hasn't had, in name order.
5. Open `/api/health.php`: it answers `{"ok":true,…,"db":true}` when PHP reaches the database. The first API request after a new build also publishes the product and news pages.
6. Open `/admin/` to create the first admin. While the database has no admin, the setup screen asks for a one-time token, which the server writes to `private/state/setup-token.txt` (read it through the hosting file manager or FTP).

Uploaded files (`uploads/`) and the publisher's pages survive redeploys. Our deploy tool (configured by `.rebuildly.json`) automates these steps, and after each upload it also posts a test enquiry as a dry run.
