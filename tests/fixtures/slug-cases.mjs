// Inputs for the slug helpers' shared fixture. make-slug.mjs turns them into slug.json with src/lib/slug.ts;
// tests/unit/slug.test.ts and tests/php/slug_test.php check both halves against it. A case is { text, max? }, where
// a missing max means the helpers' default. Two kinds of case carry one more key:
//   slugify  the slug the product helpers made from a current product or category name (see PRODUCT_NAMES)
//   table    the text is every key of the transliteration table (see TABLE_KEYS)

const GENERAL = [
  // Bulgarian, Russian and Ukrainian Cyrillic.
  'Доставка на сензори',
  'тхруежисион поситионс',
  'Използването ѝ и Ѝ',
  'Ёлка, Эхо, Ыы',
  'Розробка інноваційного пристрою',
  'Зустріч у Києві: ґрунт, їжа, єдність',
  'ЄВРОПЕЙСЬКИЙ СОЮЗ: ҐАНОК, ЇЖАК, ІСТОРІЯ',
  // Apostrophes are deleted, whichever character is used.
  'М\u{2019}ясо і пам\'ять',
  'Пам\u{2bc}ять і м\u{2018}ясо',
  'L\u{2019}innovation au service de la défense',
  // Latin letters with diacritics.
  'Müller & Söhne: Größe ÄÖÜ ẞ',
  'Señales: año, pingüino, ¿qué?',
  'Perché è così? Città',
  'Łódź, Kraków — Drone Security Expo',
  'İstanbul ıi',
  'Æsir Œuvre Þing Ðað Øre',
  // Combining marks are deleted: a decomposed é gives e, but a decomposed й loses its breve and gives i.
  'Cafe\u{301} re\u{301}sume\u{301}',
  'Krako\u{301}w',
  '\u{301}a',
  'й и\u{306}',
  // Signs, digits, separators, and characters the table leaves out.
  'µm × 12',
  'ThruVision 1280 PRO MAX — 4K @ 60Hz',
  '2026 – Q1/Q2 (Final)',
  'a\u{a0}b\tc\nd\u{2009}e',
  '  --Hello__World--  ',
  'Ελληνικά',
  '😀 Emoji title 🚀',
  '—–…«»„“',
  '---',
  '',
  // Longer than max: cut at the last "-" that fits; inside a word only when the first word is longer than max.
  'a'.repeat(130),
  'x'.repeat(120),
  'x'.repeat(120) + ' y',
  'x'.repeat(119) + '-y',
  'word '.repeat(30),
  'a ' + 'b'.repeat(130),
  'щ'.repeat(50),
].map((text) => ({ text }));

// The titles of the 22 imported posts (content/news): the kind of text the admin makes a post's slug from.
const POST_TITLES = [
  'Извършване на изследвания за оптичен модул (лещи) и създаването му',
  'Преодоляване недостига на средства и липсата на ликвидност, настъпили в резултат от епидемичния взрив от COVID-19',
  'Доставка на материали за създаване на иновативно устройство за термален 3D AI имиджинг ThruVision 1280',
  'Процедура за избор на изпълнител с предмет „Доставка на сензори“',
  'Извършване на изследвания за електронен модул (платка) и създаването му като част от разработване на продуктова иновация',
  'Erglon Group LTD ще участва в престижния AmCham AUSA Defense Forum',
  'Erglon Group LTD is Attending Drone Security Expo in Krakow!',
  'Хардуерен Инженер',
  'Разработване на иновативно устройство за термален 3D AI имиджинг ThruVision 1280',
  'Инженер Проектант',
  'Извършване на изследвания за електронен модул като част от разработване на продуктова иновация Thruvision',
  'Доставка на оптични лещи за създаване на иновативно устройство за термален 3D AI имиджинг ThruVision 1280',
  'Програмист, софтуерни приложения',
  'Доставка на специализирани софтуерни продукти',
  'Разработчик софтуер',
  'СОФТУЕРЕН ИНЖЕНЕР',
  'Системен архитект',
  'Технически мениджър проект',
  'The Evolution of Compact Thermal Cores and AI\u{2011}Enhanced Multi\u{2011}Spectrum Vision for Tactical Dominance',
  'Доставка на специализирано оборудване за създаване на иновативно устройство Thruvision по обособени позиции',
  'Доставка на специализирано оборудване за създаване на иновативно устройство Thruvision',
  'Изследване и развитие на иновативно устройство Thruvison за обработка и интерпретиране на изображения в електромагнитния спектър',
].map((text) => ({ text }));

// The labels of the imported posts' attachments, at max 60: an uploaded attachment's file is named after its label
// with Slug::make($label, 60).
const ATTACHMENT_LABELS = [
  'Техническа спецификация',
  'Проект за договор',
  'Приложение 1. Общи условия към договор',
  'Приложение 3.2. Публична покана',
  'Приложение 3.3. Изисквания към офертите',
  'Приложение 3.4. Оферта',
  'Приложение 3.6. Методика за оценка',
  'Приложение 3.7. Декларация',
  'Приложение 1 – Договор Ерглон',
  'Проектодоговор Ерглон',
  'Приложение 4.1 Образец на Публична покана',
  'Приложение 4.2 Образец на Изисквания към офертите',
  'Приложение 4.3 Образец на Oферта',
  'Приложение 4.4 Методика за комплексна оценка',
  'Приложение 4.5 Образец на Декларация на кандидата',
  'Техническо задание корпус',
  'Техническо задание платки',
  'Приложение 4.4 Примерна Методика за комплексна оценка',
  'Приложение Образец на Декларация на кандидата ЕИК',
  'Техническо Задание Сензор',
  'Решение №1/05/03/2019г. за перекратяване на процедура',
  'Решение №2/24/04/2019г. за перекратяване на процедура',
].map((text) => ({ text, max: 60 }));

// Every product and category name in content/catalog (4 categories, 29 products) at max 80, the product slug length.
// `slugify` is the slug that ProductInput::slugify (run in the PHP 8.1 harness) and slugify in
// src/admin/editor/draft.ts made from the name at commit 3e6224e, before the shared helper existed. The two agreed on
// every name. The tests check that makeSlug, Slug::make and both product helpers still give it, so product slugs
// cannot change if the product call sites move to the shared helper.
const PRODUCT_NAMES = [
  ['Thermal Cores & Components', 'thermal-cores-components'],
  ['Edge AI & Imaging Processors', 'edge-ai-imaging-processors'],
  ['OLED & FLCOS Microdisplays', 'oled-flcos-microdisplays'],
  ['Components on Request', 'components-on-request'],
  ['AR 9321', 'ar-9321'],
  ['AR 9331', 'ar-9331'],
  ['AR 9341', 'ar-9341'],
  ['AR D33', 'ar-d33'],
  ['AR S33', 'ar-s33'],
  ['Automotive components', 'automotive-components'],
  ['Crystal units, crystal oscillators', 'crystal-units-crystal-oscillators'],
  ['ERG 1045', 'erg-1045'],
  ['Ferroelectric LCDs', 'ferroelectric-lcds'],
  ['FHD120', 'fhd120'],
  ['HD036', 'hd036'],
  ['CMOS 3840×2160 HD', 'cmos-3840x2160-hd'],
  ['LEDs for lighting', 'leds-for-lighting'],
  ['Quad-VGA FLCD Module FL1401', 'quad-vga-flcd-module-fl1401'],
  ['SVGA060', 'svga060'],
  ['SXGA060', 'sxga060'],
  ['SXGA+096', 'sxga-096'],
  ['TruVision 1280 PRO MAX', 'truvision-1280-pro-max'],
  ['TruVision 320-19 Kit', 'truvision-320-19-kit'],
  ['TruVision 320-9 Kit', 'truvision-320-9-kit'],
  ['TruVision 320', 'truvision-320'],
  ['TruVision 640-19 Kit', 'truvision-640-19-kit'],
  ['TruVision 640-4.9 kit', 'truvision-640-4-9-kit'],
  ['TruVision 640-50 Kit', 'truvision-640-50-kit'],
  ['TruVision 640-9 Kit', 'truvision-640-9-kit'],
  ['TruVision 640 PRO', 'truvision-640-pro'],
  ['TruVision 640', 'truvision-640'],
  ['XGA039', 'xga039'],
  ['XGA061', 'xga061'],
].map(([text, slugify]) => ({ text, max: 80, slugify }));

// Names a new product could have, at max 80: an apostrophe is deleted and a long name is cut at a word.
const NEW_PRODUCT_NAMES = [
  'Müller & Söhne',
  "Erglon's TruVision 640 Kit",
  'TruVision 640 PRO thermal imaging core with 12 µm pixel pitch, shutterless NUC and a 30 Hz output',
].map((text) => ({ text, max: 80 }));

// Every key of the transliteration table (TRANSLIT in src/lib/slug.ts, Slug::TABLE in private/lib/Slug.php), each
// lowercase letter before its uppercase one. The tests check that these are exactly the characters that transliterate
// in each half; the case's slug has one part per key (max is large enough), so it compares every value.
const TABLE_KEYS = [
  'аАбБвВгГдДеЕжЖзЗиИйЙкКлЛмМнНоОпПрРсСтТуУфФхХцЦчЧшШщЩъЪьЬюЮяЯёЁыЫэЭєЄіІїЇґҐѝЍ',
  'àÀáÁâÂãÃåÅāĀăĂąĄäÄæÆçÇćĆčČďĎđĐðÐèÈéÉêÊëËēĒėĖęĘěĚğĞìÌíÍîÎïÏīĪįĮıİłŁľĽĺĹñÑ',
  'ńŃňŇòÒóÓôÔõÕōŌőŐøØöÖœŒŕŔřŘśŚšŠşŞșȘßẞťŤţŢțȚùÙúÚûÛūŪůŮűŰųŲüÜýÝÿŸźŹżŻžŽþÞ',
  'µ×',
].join('');

export default [
  ...GENERAL,
  ...POST_TITLES,
  ...ATTACHMENT_LABELS,
  ...PRODUCT_NAMES,
  ...NEW_PRODUCT_NAMES,
  { text: [...TABLE_KEYS].join(' '), max: 1000, table: true },
];
