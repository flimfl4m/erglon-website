// Legal documents (Terms, Privacy): English text, word for word from the old site.
// `md` and `intro` are Markdown-lite (src/lib/markdown.ts): blank-line paragraphs, "- " bullets, **bold**, links.
export interface LegalSection {
  /** Short ASCII anchor, e.g. "clause-3" or "your-rights". */
  id: string;
  /** The clause title as written, with its number. */
  heading: string;
  md: string;
}

export interface LegalDoc {
  title: string;
  intro?: string;
  sections: LegalSection[];
}
