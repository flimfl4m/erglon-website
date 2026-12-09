# ERGLON website: admin guide

This guide is for the people at Erglon Group LTD who look after the website's products and answer its enquiries. You don't need to know anything technical: everything here happens in your web browser.

The admin is at **https://erglon.com/admin/**. It works on a computer, a tablet or a phone, in any current browser.

## Contents

1. [Signing in](#1-signing-in)
2. [The dashboard](#2-the-dashboard)
3. [Adding a product](#3-adding-a-product)
4. [Editing a product](#4-editing-a-product)
5. [Translating a product](#5-translating-a-product)
6. [Removing a product](#6-removing-a-product)
7. [Categories](#7-categories)
8. [Answering enquiries](#8-answering-enquiries)
9. [Newsletter subscribers, users and settings (owners)](#9-newsletter-subscribers-users-and-settings-owners)
10. [If something goes wrong](#10-if-something-goes-wrong)

---

## 1. Signing in

### The very first time

The first account is made once, with a one-time code that the website keeps in a private file on the web server. Your web agency will normally do this with you. If you do it yourself:

1. Ask whoever manages the hosting to open the file `private/state/setup-token.txt` (through the host's file manager or FTP) and send you its contents: a long line of letters and numbers.
2. Go to https://erglon.com/admin/. You'll see **Set up the admin**.
3. Paste the code into **Setup token**, then enter your name, your email address and a password, and press **Create owner account**.

![The setup screen](admin-guide/01-setup.webp)

That account is an **owner**. The code works once: the file is deleted as soon as the account exists.

### Every other time

Enter your email address and password and press **Sign in**.

![Signing in](admin-guide/16-sign-in.webp)

- **Passwords** must be at least 12 characters and can't be your email address. A short sentence ("our cores see through fog") is easy to remember and hard to guess.
- **Forgot your password?** Use **Forgot password** on the sign-in screen. If the address has an account, a link arrives by email. It works once, for 30 minutes.
- **Too many wrong passwords**: after five wrong tries, that account can't sign in for 15 minutes, even with the right password. Wait, or use **Forgot password**.
- **You're signed out automatically** after 30 minutes without using the admin, and after 12 hours in any case. Anything you hadn't saved is still on screen: sign in again in another tab, then save.
- **People an owner adds** get a temporary password and must choose their own the first time they sign in.

## 2. The dashboard

The dashboard is the first screen after signing in. It shows how many products are published, how many are drafts or in the Trash, new enquiries, subscribers, and the latest changes made by anyone.

![The dashboard](admin-guide/02-dashboard.webp)

The **Publishing** panel says whether the website's pages are up to date. You normally never need it: pages update by themselves every time you save. **Republish all pages** rebuilds every page from scratch, which is safe to press at any time.

## 3. Adding a product

Go to **Products** and press **Add product**.

![The product list](admin-guide/03-products.webp)

A product has five tabs. Only **Details** and **Specifications** can be filled in before the first save. The others open once the product has been saved.

### Details

![Adding a product](admin-guide/04-add-product.webp)

- **Name**: as customers know it, for example "TruVision 640 PRO".
- **Address**: the end of the product's web address (`erglon.com/product/truvision-640-pro/`). It is filled in from the name; change it only if you need to. Once a product is published, changing its address is allowed and old links keep working, but it is best to choose it once.
- **Category**: where the product appears on the Products page.
- **SKU / model code**: optional; shown with the specifications.
- **Summary**: one or two sentences, up to 200 characters. It appears on the product card, at the top of the product page, and in search results and link previews.
- **Description**: the main text. You can format it:
  - a blank line starts a new paragraph;
  - `## ` at the start of a line makes a heading;
  - `- ` at the start of a line makes a bullet point;
  - `**words**` makes them **bold**;
  - `[link text](https://…)` makes a link.

  A preview under the box shows how it will look.
- **Highlights**: up to six short points shown as tags at the top of the page ("12 µm pixel pitch").
- **Related products**: up to four, shown at the bottom of the page.
- **Video address**: a YouTube or Vimeo link. Visitors see a "Play video" button; nothing is loaded from YouTube or Vimeo until they press it.
- **Field of view**: the horizontal and vertical angles, if you want the field-of-view diagram. Fill in both or neither.

Press **Save draft**. The product now exists, but only you can see it: drafts are never on the website.

### Specifications

![Specifications](admin-guide/06-editor-specs.webp)

- **Groups** are titled lists of label and value rows ("Detector" with "Resolution: 640 × 512").
- **Tables** compare models or lens variants. The fastest way to fill one: select the cells in Excel or Google Sheets, copy, click the first cell of the table here, and paste. The header row goes in the top row.
- The arrows move groups, rows and tables up and down; **✕** removes a row.

### Images

![Images](admin-guide/07-editor-media.webp)

- Press **Choose images** or drop files on the box. JPEG, PNG or WebP, up to 8 MB each. Photos at least 1600 pixels wide look best.
- The website makes three sizes of each image and removes camera data (such as the location) from it.
- **Main image** (the round button under each picture) is the one on the product card, at the top of the page and in link previews.
- **Description (alt text)**: one short sentence saying what the picture shows, for people who can't see it ("TruVision 640 PRO core with a 19 mm lens, front view"). It starts as the product's name.
- Use the arrows to change the order, then press **Save order and descriptions**.

### Documents

![Documents](admin-guide/08-editor-documents.webp)

Each document has a title, a kind (datasheet, manual, software, catalogue or other) and an access level:

- **On request**: the page shows the document's name with a **Request** button. The visitor fills in a short form and you receive an enquiry saying which document they want. No file is needed.
- **Public download**: anyone can download the PDF (up to 25 MB).

### Publishing

When the product is ready, press **Publish** at the bottom of the screen. It is on the website straight away, in all seven languages, on the Products page and at its own address. The message at the top says where.

**Unpublish** takes it off the website again and makes it a draft.

## 4. Editing a product

Open the product from **Products** and change what you need. The bar at the bottom says **Unsaved changes** until you press **Save**. Published products update on the website as soon as you save.

![Editing a product](admin-guide/05-editor-details.webp)

- If you try to leave with unsaved changes, the admin asks first.
- **If two people edit the same product** at the same time, the second to save is told "Someone else changed this product while you were editing it" and can load the other version. Nothing is overwritten silently.
- **Duplicate** (in the product list) makes a draft copy, with its specifications, images and documents. This is the quickest way to add a similar model.
- **Order on the Products page**: in the product list, choose one category, then drag the rows (or use the arrows) and press **Save order**.

## 5. Translating a product

Product information is always typed in English first. The **Translations** tab then holds the French, German, Ukrainian, Italian, Spanish and Bulgarian versions.

![Translations](admin-guide/09-editor-translations.webp)

Each field has one of three states:

- **Translated**: the translation shows on that language's page.
- **Outdated**: someone changed the English after this translation was written. **The website shows English for that field** until the translation is updated, so visitors never see text that no longer matches the English. If the translation is still right (for example, the English change was a typo), tick **Still correct** and save.
- **Using English**: there is no translation yet; the page shows the English text.

To translate, type in the box under the English text and press **Save**. **Use English instead** removes a translation.

The dots in the product list show each product's translations at a glance.

### Automatic translation

If an owner has added a DeepL key in **Settings**, two more buttons appear: **Translate missing and outdated** (for the language on screen) and **… in all six languages**. They fill in every field that is missing or outdated. Product names, model codes and figures are never changed.

Machine translations are marked **Machine translated** until someone checks them and ticks **Checked: the translation is right**. Have a native speaker read them when you can, especially the Ukrainian and Bulgarian defence terms.

Image descriptions and document titles can be translated in the same tab.

## 6. Removing a product

Press **Move to Trash** (in the product, or in the list). The product disappears from the website at once, in every language. Anyone visiting its address sees the "page not found" page.

![Moving a product to the Trash](admin-guide/10-trash-confirm.webp)

- The **Trash** tab of the product list shows removed products. **Restore** puts one back exactly as it was. If it was published, it is live again.
- **Delete permanently** (owners only, and only from the Trash) removes the product, its images and its documents for good.
- Three products have cards on the home page: TruVision 640 PRO, TruVision 1280 PRO MAX and ERG 1045. The admin warns you before trashing one of them, because its home-page card would then lead to the "page not found" page. Ask your web agency to change the card first.

## 7. Categories

**Categories** lists the groups on the Products page, in order.

![Categories](admin-guide/13-categories.webp)

- **Edit** changes a category's name and its introduction text. **Translations** works as for products.
- The arrows and **Save order** change the order on the Products page.
- **Add category** makes a new one. Its address is fixed once it is made. New categories appear on the Products page and in its filter buttons, but not in the site's top menu, which lists the four original categories. Ask your web agency if you want a new one there.
- A category can only be deleted when it has no products. Move or remove its products first.

## 8. Answering enquiries

Every form on the website (quotes, document requests, engineering support, contact, the CEO card) arrives in two places: the company inbox by email, and **Enquiries** in the admin. The admin keeps a copy even if an email goes astray.

![Enquiries](admin-guide/11-enquiries.webp)

- The tabs show **New**, **Handled**, **Spam** and **All**. A number on **Enquiries** in the menu counts the new ones.
- Open an enquiry to see everything the visitor sent: the message, their details, the product or document they asked about, the language they were browsing in and the page they sent it from.

![One enquiry](admin-guide/12-enquiry.webp)

- **Reply by email** opens your email program with the visitor's address and a subject filled in.
- **Mark handled** files it away; **Mark as new** brings it back. **Mark spam** moves junk out of the way. **Delete** removes an enquiry for good.
- **Internal note**: a note only admins can see ("Sent the quote on 3 March").
- **Export CSV** downloads the list for Excel.
- Enquiries are kept for 24 months and then deleted automatically. An owner can change this in **Settings**.

## 9. Newsletter subscribers, users and settings (owners)

These screens are for owners only.

- **Subscribers**: everyone who signed up to the newsletter in the website footer, and anyone who has since unsubscribed. **Export CSV** downloads the list for your mailing tool; **Remove** deletes an address for good. Every newsletter email you send must include a way to unsubscribe.
- **Users**: the people who can use the admin.

  ![Users](admin-guide/14-users.webp)

  - **Add user** creates an account with a temporary password, shown once: send it to the person privately. They choose their own when they first sign in.
  - **Owners** can do everything. **Editors** can do everything except manage users, settings and subscribers, and can't delete products permanently.
  - **Disable** stops someone signing in without deleting their history. There is always at least one active owner.
- **Settings**: how long enquiries are kept, and the DeepL key for automatic translation (**Test key** checks it).

  ![Settings](admin-guide/15-settings.webp)

- **Activity** lists every change made in the admin: who, what and when.

## 10. If something goes wrong

- **"Saved, but the pages couldn't be updated."** Your change is saved, but the website's page files weren't rewritten. Press **Republish all pages** on the dashboard. If the message says **the server can't write the site's pages**, the hosting's folder permissions have changed: the Products page already shows your change, but links shared elsewhere may show the old page until your web agency fixes the permissions.
- **An image is refused**: it must be a real JPEG, PNG or WebP of 8 MB or less, no more than 6000 pixels on a side. Screenshots and photos from phones are fine; files renamed from other formats are not.
- **"Someone else changed this product while you were editing it."** See [Editing a product](#4-editing-a-product). Press **Load their version**, then make your change again.
- **You are locked out**: wait 15 minutes, or use **Forgot password**. If no owner can sign in at all, contact your web agency: they can restore access on the server.
