/**
 * Phrase lookup terms (SIP-020). A dictionary phrase is displayed as the
 * dictionary prints it — "act on/upon" — while only its plain forms are
 * search terms (Merriam-Webster JSON reference §2.1: each stem string is a
 * valid search term). A slash inside one word names that word's
 * alternatives: "act on/upon" → "act on", "act upon".
 */

/** Every plain form of `phrase`, lowercase and whitespace-collapsed. */
export function phraseForms(phrase: string): string[] {
  let forms = [''];
  for (const token of phrase.toLowerCase().split(/\s+/).filter(Boolean)) {
    const alternatives = token.split('/').filter(Boolean);
    if (alternatives.length === 0) continue;
    forms = forms.flatMap((form) => alternatives.map((alt) => (form ? `${form} ${alt}` : alt)));
  }
  return forms;
}
