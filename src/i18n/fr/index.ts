// Typed against English: a missing namespace or key is a TypeScript error (check:i18n does the deep check).
import type { Strings } from '..';
import common from './common.json';
import home from './home.json';
import core from './core.json';
import about from './about.json';
import products from './products.json';
import product from './product.json';
import notes from './notes.json';
import news from './news.json';
import contact from './contact.json';
import forms from './forms.json';
import errors from './errors.json';
import legal from './legal.json';
import seo from './seo.json';

const strings: Strings = { common, home, core, about, products, product, notes, news, contact, forms, errors, legal, seo };
export default strings;
