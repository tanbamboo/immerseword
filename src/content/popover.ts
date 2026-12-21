/**
 * Word-definition popover (ADR-0001 §3, F2). A single fixed-position host
 * element with an open Shadow DOM renders monolingual definitions and the
 * status buttons. Shadow isolation keeps host-page CSS out and our styles
 * in; the tagger's spans stay untouched light-DOM elements.
 */

import type { DictionaryEntry, DictionarySense, WordStatus } from '../shared/types';
import { phraseForms } from '../shared/phrase';
import type { VocabEntry, VocabExample, VocabStore } from '../shared/vocab';
import { isLookupFlag } from '../shared/vocab';
import { extractSentence } from './sentence';

export interface PopoverDeps {
  lookup: (lemma: string) => Promise<{ entry: DictionaryEntry | null; source: string }>;
  vocab: VocabStore;
  onStatusChange?: (lemma: string, status: WordStatus) => void;
  /** Resolves whether a sentence token is a form of the lemma (SIP-003 highlight). */
  isWordForm?: (lemma: string, token: string) => boolean;
  /**
   * SIP-007: whether a definition/example token is worth a chained lookup —
   * the content script answers via the frequency index (rarer than the
   * user's level, minus known/ignored vocabulary).
   */
  isLinkable?: (token: string) => boolean;
  /**
   * SIP-013: on-demand Merriam-Webster Learner's lookup for the popover's
   * "still don't understand" action. Absent ⇒ the button never renders.
   */
  lookupLearners?: (
    lemma: string,
  ) => Promise<{ entry: DictionaryEntry | null; reason?: 'notfound' | 'rejected' | 'nokey' | 'network' }>;
  /** SIP-013: whether a Learner's key is stored — false hides the button. */
  hasLearnersKey?: () => boolean;
}

const STYLE = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  /* SIP-017: palette variables — light (default), sepia, dark; 'system'
     re-evaluates with the OS scheme via the media query at the bottom. */
  .card {
    position: fixed; z-index: 2147483647;
    width: 480px; max-width: calc(100vw - 24px);
    max-height: calc(100vh - 24px); overflow-y: auto; /* SIP-016: never exceed the viewport */
    scrollbar-width: thin; scrollbar-color: var(--iw-border) transparent;
    background: var(--iw-bg); color: var(--iw-fg);
    border: 1px solid var(--iw-border); border-radius: 12px;
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
    font: 13px/1.5 system-ui, "Segoe UI", sans-serif;
    padding: 12px 14px;
    --iw-bg: #fffdf8; --iw-bg2: #ffffff; --iw-fg: #1f2933;
    --iw-muted: #616e7c; --iw-faint: #9aa5b1;
    --iw-border: #d9d4c8; --iw-border2: #ece8df;
    --iw-hover: #efece4;
    --iw-accent: #4f46e5; --iw-accent-deep: #4338ca;
    --iw-chip-bg: #eef2ff; --iw-link: #b45309; --iw-err: #b91c1c;
  }
  .card[data-theme="sepia"] {
    --iw-bg: #f6efe1; --iw-bg2: #fffaf0; --iw-fg: #3f3832;
    --iw-muted: #7a6f61; --iw-faint: #a3927c;
    --iw-border: #d8cbb4; --iw-border2: #e9dec9;
    --iw-hover: #eee4d0;
    --iw-accent: #5b4bc4; --iw-accent-deep: #49389f;
    --iw-chip-bg: #eae6f9; --iw-link: #a3540a; --iw-err: #b03a2e;
  }
  .card[data-theme="dark"] {
    --iw-bg: #202836; --iw-bg2: #2a3444; --iw-fg: #e2e8f0;
    --iw-muted: #9aa8bd; --iw-faint: #7c8aa0;
    --iw-border: #3b4757; --iw-border2: #333f4f;
    --iw-hover: #2c3950;
    --iw-accent: #a5b4fc; --iw-accent-deep: #c7d2fe;
    --iw-chip-bg: rgba(99, 102, 241, 0.18); --iw-link: #e0a458; --iw-err: #f87171;
  }
  @media (prefers-color-scheme: dark) {
    .card[data-theme="system"] {
      --iw-bg: #202836; --iw-bg2: #2a3444; --iw-fg: #e2e8f0;
      --iw-muted: #9aa8bd; --iw-faint: #7c8aa0;
      --iw-border: #3b4757; --iw-border2: #333f4f;
      --iw-hover: #2c3950;
      --iw-accent: #a5b4fc; --iw-accent-deep: #c7d2fe;
      --iw-chip-bg: rgba(99, 102, 241, 0.18); --iw-link: #e0a458; --iw-err: #f87171;
    }
  }
  .head { display: flex; align-items: baseline; gap: 8px; margin-bottom: 6px; }
  .lemma { font-size: 20px; font-weight: 700; }
  .phon { color: var(--iw-muted); font-size: 12px; }
  .add {
    margin-left: 4px; flex: none; align-self: center;
    width: 20px; height: 20px; padding: 0; line-height: 1; font-size: 14px;
    display: inline-flex; align-items: center; justify-content: center;
    border: 1px solid var(--iw-border); background: var(--iw-bg2); color: var(--iw-accent);
    border-radius: 50%; cursor: pointer;
  }
  .add:hover { background: var(--iw-chip-bg); border-color: var(--iw-accent); }
  .add.done { color: #059669; border-color: #059669; background: #ecfdf5; }
  .close {
    margin-left: auto; border: 0; background: transparent; cursor: pointer;
    font-size: 15px; color: #616e7c; padding: 2px 6px; border-radius: 6px;
  }
  .close:hover { background: var(--iw-hover); }
  .sense { margin: 8px 0; }
  .card.compact .sense { margin: 4px 0; }
  .card.compact .def { display: inline; margin: 0; }
  .card.compact .def .pos { margin-right: 6px; }
  .card.compact .ex-inline { color: var(--iw-muted); font-style: italic; }
  .pos {
    display: inline-block; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em;
    color: var(--iw-accent); background: var(--iw-chip-bg); border-radius: 4px; padding: 1px 5px; margin-right: 6px;
  }
  .def { margin: 3px 0 0; }
  .ex { margin: 2px 0 0; color: var(--iw-muted); font-style: italic; }
  .status-row { display: flex; gap: 6px; margin-top: 10px; border-top: 1px solid #ece8df; padding-top: 10px; }
  .status-row button {
    flex: 1; border: 1px solid var(--iw-border); background: var(--iw-bg2); cursor: pointer;
    padding: 5px 0; border-radius: 8px; font-size: 12px; color: var(--iw-fg);
  }
  .status-row button:hover { background: var(--iw-hover); }
  .status-row button.active { border-color: #4f46e5; background: #eef2ff; color: #4f46e5; font-weight: 600; }
  .status-row button[data-status="known"].active { border-color: #059669; background: #ecfdf5; color: #047857; }
  .status-row button[data-status="learning"].active { border-color: #0284c7; background: #f0f9ff; color: #0369a1; }
  .status-row button[data-status="unknown"].active { border-color: #d97706; background: #fffbeb; color: #b45309; }
  .status-row button[data-status="ignored"].active { border-color: #6b7280; background: #f3f4f6; color: #4b5563; }
  .state { color: var(--iw-muted); padding: 8px 0; text-align: center; }
  .state.err { color: var(--iw-err); }
  .src { font-size: 10.5px; color: var(--iw-faint); margin-top: 8px; text-align: right; }
  .met { margin-top: 10px; border-top: 1px dashed var(--iw-border2); padding-top: 8px; }
  .met-h {
    font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em;
    color: var(--iw-faint);
  }
  .met .ex { margin: 5px 0 0; }
  .met .ex mark { background: #fde68a; color: inherit; font-style: italic; border-radius: 2px; padding: 0 1px; }
  .met-src { font-size: 10.5px; color: var(--iw-faint); margin: 1px 0 0; }
  .syn { margin-top: 10px; }
  .syn-h { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em; color: #9aa5b1; }
  /* SIP-020: "Phrases with shake" closes the Learner's section. */
  .phr { margin-top: 8px; }
  .phr-h {
    font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em;
    color: var(--iw-faint);
  }
  /* SIP-006: plain inline words — no tag chrome; hover underlines (layout-stable). */
  .syn-w, .phr-w {
    display: inline; margin: 0; padding: 0;
    border: 0; background: none; border-radius: 0;
    font: inherit; font-size: 12.5px; color: var(--iw-accent-deep); cursor: pointer;
  }
  .syn-w::after, .phr-w::after { content: ", "; color: var(--iw-muted); }
  .syn-w:last-child::after, .phr-w:last-child::after { content: ""; }
  .syn-w:hover, .phr-w:hover { text-decoration: underline; color: var(--iw-accent); }
  /* SIP-007: tappable definition words — dotted like page candidate marks. */
  .def-w {
    display: inline; margin: 0; padding: 0;
    border: 0; background: none; font: inherit; color: inherit;
    cursor: pointer; text-decoration: underline dotted var(--iw-link);
    text-decoration-thickness: 1px; text-underline-offset: 2px;
  }
  .def-w:hover { text-decoration-style: solid; color: var(--iw-accent); }
  /* SIP-008: stacked navigation — Back returns to the entry underneath. */
  .back {
    flex: none; align-self: center; margin-right: 2px;
    border: 0; background: transparent; cursor: pointer;
    font-size: 12px; color: var(--iw-muted); padding: 2px 6px; border-radius: 6px;
  }
  .back:hover { background: var(--iw-hover); color: var(--iw-fg); }
  /* SIP-018: pronunciation audio. */
  .audio-btn {
    flex: none; align-self: center; margin-left: 2px;
    border: 1px solid var(--iw-border); background: var(--iw-bg2);
    color: var(--iw-accent); border-radius: 999px;
    font: 600 10px/1 system-ui, "Segoe UI", sans-serif; letter-spacing: 0.02em;
    padding: 3px 8px; cursor: pointer;
  }
  .audio-btn:hover { border-color: var(--iw-accent); background: var(--iw-chip-bg); }
  .audio-btn.playing { background: var(--iw-chip-bg); border-color: var(--iw-accent); }
  .learners { margin-top: 10px; border-top: 1px dashed var(--iw-border2); padding-top: 8px; }
  .learners-h {
    font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em;
    color: var(--iw-faint);
  }
  .learners-head { margin: 4px 0 0; font-weight: 700; font-size: 14px; }
  .learners-head .phon { color: var(--iw-muted); font-size: 12px; font-weight: 400; margin-left: 6px; }
  /* SBFP-016: "noun form of affluent" — the senses below belong to that word. */
  .form-of { margin: 2px 0 0; color: var(--iw-muted); font-size: 12px; }
  .form-of b { color: var(--iw-fg); font-weight: 600; }
  .form-of .phon, .form-of .audio-btn { margin-left: 6px; }
  .form-of .audio-btn { vertical-align: middle; }
`;

const STATUS_LABELS: Array<[WordStatus, string]> = [
  ['known', 'Known'],
  ['learning', 'Learning'],
  ['unknown', 'Unknown'],
  ['ignored', 'Ignore'],
];

export function createPopover(deps: PopoverDeps) {
  const host = document.createElement('div');
  host.className = 'iw-ui';
  host.id = 'iw-popover-host';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = STYLE;
  const card = document.createElement('div');
  card.className = 'card';
  card.style.display = 'none';
  shadow.append(style, card);
  document.documentElement.append(host);

  let currentLemma: string | null = null;
  /** Vocabulary key (canonical lemma — may differ from the display word). */
  let currentVocabKey: string | null = null;
  let currentAnchor: HTMLElement | Range | null = null;
  let lookupSeq = 0;

  /** SIP-008: a rendered popover state, restorable via Back. */
  interface NavState {
    lemma: string;
    vocabKey: string;
    entry: DictionaryEntry | null;
    source: string;
    vocabEntry?: VocabEntry;
    /**
     * SBFP-017: set when the card was opened from the "Phrases with" row —
     * the vocabulary key of the card it was opened from.
     */
    routeKey?: string;
  }
  /** Entries underneath the current one; Back pops and re-renders. */
  const navStack: NavState[] = [];
  let currentNav: NavState | null = null;
  /** The route of the card being loaded, until that card is rendered (SBFP-017). */
  let pendingRoute: string | undefined;

  function renderLoading(lemma: string): void {
    card.innerHTML = '';
    const state = document.createElement('p');
    state.className = 'state';
    state.textContent = `Looking up “${lemma}”…`;
    card.append(state);
    card.style.display = 'block';
  }

  /** Anchors: a tagged span (click path) or the selection rect (U8 lookup path). */
  function position(near: HTMLElement | Range | null): void {
    const rect = near?.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const box = card.getBoundingClientRect();
    let x: number;
    let y: number;
    if (rect) {
      x = Math.min(Math.max(12, rect.left + rect.width / 2 - box.width / 2), vw - box.width - 12);
      // Prefer above the word; flip below when there is no room.
      y = rect.top - box.height - 8 >= 8 ? rect.top - box.height - 8 : Math.min(rect.bottom + 8, vh - box.height - 12);
    } else {
      x = vw / 2 - box.width / 2;
      y = vh / 2 - box.height / 2;
    }
    card.style.left = `${Math.max(8, x)}px`;
    card.style.top = `${Math.max(8, y)}px`;
  }

  /** SIP-018: one audio element, reused — a new click stops the previous. */
  let audioEl: HTMLAudioElement | null = null;

  /** SBFP-014: total labeling — UK patterns, else US (MW and unknowns). */
  function accentLabel(url: string): string {
    return /[-_](uk|gb)\b|[-_](uk|gb)[._]/i.test(url) ? '🔊 UK' : '🔊 US';
  }

  function audioButtons(urls: string[]): HTMLElement[] {
    return urls.slice(0, 2).map((url) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'audio-btn';
      btn.textContent = accentLabel(url);
      btn.title = `Play pronunciation (${url.includes('merriam-webster') ? 'US, Merriam-Webster' : accentLabel(url).includes('UK') ? 'UK' : 'US'})`;
      btn.addEventListener('click', () => {
        audioEl?.pause();
        audioEl = new Audio(url);
        btn.classList.add('playing');
        audioEl.addEventListener('ended', () => btn.classList.remove('playing'));
        audioEl.addEventListener('error', () => btn.classList.remove('playing'));
        void audioEl.play().catch(() => btn.classList.remove('playing'));
      });
      return btn;
    });
  }

  /** Head row: optional Back (SIP-008), lemma, phonetic, the SIP-003 "+" recorder, close. */
  function headRow(displayLemma: string, phonetic?: string, audioUrls?: string[]): HTMLElement {
    const head = document.createElement('div');
    head.className = 'head';
    if (navStack.length > 0) {
      const back = document.createElement('button');
      back.className = 'back';
      back.type = 'button';
      back.textContent = '‹ Back';
      back.title = 'Back to the previous word';
      back.addEventListener('click', () => goBack());
      head.append(back);
    }
    const lemmaEl = document.createElement('span');
    lemmaEl.className = 'lemma';
    lemmaEl.textContent = displayLemma;
    head.append(lemmaEl);
    if (phonetic) {
      const phon = document.createElement('span');
      phon.className = 'phon';
      phon.textContent = phonetic;
      head.append(phon);
    }
    // SIP-018: pronunciation buttons ride with the entry's audio list.
    if (audioUrls) head.append(...audioButtons(audioUrls));
    if (currentAnchor) head.append(addButton()); // after the IPA when shown (SIP-004)
    const close = document.createElement('button');
    close.className = 'close';
    close.setAttribute('aria-label', 'Close');
    close.textContent = '✕';
    close.addEventListener('click', () => closePopover());
    head.append(close);
    return head;
  }

  /** SIP-003: records the current encounter as a personal example. */
  function addButton(): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.className = 'add';
    btn.type = 'button';
    btn.textContent = '+';
    btn.title = 'Record this sentence as an example';
    btn.setAttribute('aria-label', 'Record this sentence as an example');
    btn.addEventListener('click', () => void onAddExample(btn));
    return btn;
  }

  async function onAddExample(btn: HTMLButtonElement): Promise<void> {
    const lemma = currentVocabKey ?? currentLemma;
    if (!lemma) return;
    if (await captureExample(lemma)) {
      flashDone(btn);
      await dropRouteFlag();
    }
  }

  function flashDone(btn: HTMLButtonElement): void {
    btn.textContent = '✓';
    btn.classList.add('done');
    setTimeout(() => {
      if (!btn.isConnected) return; // popover re-rendered meanwhile
      btn.textContent = '+';
      btn.classList.remove('done');
    }, 1000);
  }

  /** SIP-002: "Recently met" — the ≤3 most recent personal example sentences. */
  function metSection(lemma: string, examples: VocabExample[]): HTMLElement {
    const section = document.createElement('div');
    section.className = 'met';
    const header = document.createElement('div');
    header.className = 'met-h';
    header.textContent = 'Recently met';
    section.append(header);
    for (const example of examples) {
      const ex = document.createElement('p');
      ex.className = 'ex';
      ex.append('“');
      appendHighlighted(ex, example.text, lemma);
      ex.append('”');
      section.append(ex);
      const src = document.createElement('div');
      src.className = 'met-src';
      src.textContent = sourceLabel(example);
      section.append(src);
    }
    return section;
  }

  /**
   * Appends text with every form of the lemma wrapped in a <mark> (SIP-003).
   * A phrase marks the forms of each of its words — the object may sit
   * between them ("shake something up") (SBFP-017).
   */
  function appendHighlighted(target: HTMLElement, text: string, lemma: string): void {
    const words = lemma.split(/\s+/);
    const isHit = deps.isWordForm
      ? (token: string) => words.some((word) => deps.isWordForm?.(word, token) === true)
      : (token: string) => words.includes(token.toLowerCase());
    let last = 0;
    for (const m of text.matchAll(/[A-Za-z][A-Za-z'’-]*/g)) {
      const token = m[0];
      if (!isHit(token)) continue;
      const at = m.index ?? 0;
      if (at > last) target.append(text.slice(last, at));
      const mark = document.createElement('mark');
      mark.textContent = token;
      target.append(mark);
      last = at + token.length;
    }
    if (last < text.length) target.append(text.slice(last));
  }

  function sourceLabel(example: VocabExample): string {
    let host = example.url;
    try {
      host = new URL(example.url).host;
    } catch {
      // Not a parseable URL — show it raw.
    }
    return `${host} · ${new Date(example.capturedAt).toISOString().slice(0, 10)}`;
  }

  /**
   * SIP-005/006: a row of plain inline words under a small heading —
   * synonyms, or the phrases the dictionary defines at a headword
   * (SIP-020). A tap looks the word up, stacked over the current entry.
   */
  function wordRow(kind: 'syn' | 'phr', heading: string, words: string[]): HTMLElement {
    const section = document.createElement('div');
    section.className = kind;
    const header = document.createElement('div');
    header.className = `${kind}-h`;
    header.textContent = heading;
    section.append(header);
    for (const word of words) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `${kind}-w`;
      chip.textContent = word;
      chip.title = `Look up “${word}”`;
      // A phrase is tapped as its first plain form ("act on/upon" → "act on").
      const target = kind === 'phr' ? (phraseForms(word)[0] ?? word) : word;
      chip.addEventListener('click', () => void navigate(target, kind === 'phr' ? 'phrases' : undefined));
      section.append(chip);
    }
    return section;
  }

  /**
   * SIP-020: "Phrases with shake" — named for the headword the phrases are
   * formed from, which for a form of another word is that word.
   */
  function phrasesRow(entry: DictionaryEntry): HTMLElement | null {
    if (!entry.phrases?.length) return null;
    return wordRow('phr', `Phrases with ${entry.formOf?.of ?? entry.lemma}`, entry.phrases);
  }

  /** SIP-007: appends text with tappable unknown-word tokens as buttons. */
  function appendWithDefinitionLinks(target: HTMLElement, text: string, headword: string): void {
    let last = 0;
    for (const m of text.matchAll(/[A-Za-z][A-Za-z'’-]*/g)) {
      const token = m[0];
      // SIP-008 restrictive guard: only pure lowercase words of ≥3 letters
      // can be recommended — never "A"/"O", capitalized words, acronyms,
      // brand-like CamelCase, or apostrophe forms. (Single letters aren't
      // in the frequency list, so the rarity predicate alone would rank
      // them "rarer than every band".) Explicit dblclick remains ungated.
      const linkable =
        /^[a-z]{3,}$/.test(token) &&
        !!deps.isLinkable &&
        deps.isLinkable(token) === true &&
        !isFormOfHeadword(headword, token);
      if (!linkable) continue;
      const at = m.index ?? 0;
      if (at > last) target.append(text.slice(last, at));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'def-w';
      btn.textContent = token;
      btn.title = `Look up “${token}”`;
      btn.addEventListener('click', () => void navigate(token));
      target.append(btn);
      last = at + token.length;
    }
    if (last < text.length) target.append(text.slice(last));
  }

  function isFormOfHeadword(headword: string, token: string): boolean {
    return deps.isWordForm
      ? deps.isWordForm(headword, token) === true
      : token.toLowerCase() === headword;
  }

  /**
   * SBFP-016: "noun form of **affluent** /ˈæfluwənt/" — the senses below
   * belong to `of`, not to the word in the head row ("affluence"). The
   * pronunciation shown here is `of`'s.
   */
  function formOfNote(form: NonNullable<DictionaryEntry['formOf']>): HTMLElement {
    const note = document.createElement('p');
    note.className = 'form-of';
    note.append(`${form.label} `);
    const of = document.createElement('b');
    of.textContent = form.of;
    note.append(of);
    if (form.phonetic) {
      const phon = document.createElement('span');
      phon.className = 'phon';
      phon.textContent = form.phonetic;
      note.append(phon);
    }
    if (form.audio?.length) note.append(...audioButtons(form.audio));
    return note;
  }

  /**
   * SIP-015: Apple-Dictionary-style simultaneous sources — when a key is
   * configured, the Learner's section mounts directly below the
   * definitions in a "Looking up…" state and fills when the (cached)
   * lookup resolves. Misses/network errors remove it again; a rejected
   * key stays visible because it is actionable.
   */
  async function attachLearners(lemma: string): Promise<void> {
    if (!deps.lookupLearners) return;
    const seq = lookupSeq;
    const section = document.createElement('div');
    section.className = 'learners';
    const header = document.createElement('div');
    header.className = 'learners-h';
    header.textContent = "Learner's dictionary · Merriam-Webster";
    section.append(header);
    const state = document.createElement('p');
    state.className = 'state';
    state.textContent = 'Looking up…';
    section.append(state);
    // Mount in natural DOM order: right after the last rendered sense —
    // no post-hoc insertion (the `.before() ?? append` bug class, SBFP'd
    // in SIP-015, cannot recur).
    const senses = card.querySelectorAll('.sense');
    const lastSense = senses.length > 0 ? senses[senses.length - 1] : null;
    if (lastSense) {
      lastSense.after(section);
    } else {
      card.append(section);
    }

    let result: Awaited<ReturnType<NonNullable<typeof deps.lookupLearners>>>;
    try {
      result = await deps.lookupLearners(lemma);
    } catch {
      result = { entry: null, reason: 'network' };
    }
    if (seq !== lookupSeq || !section.isConnected) return; // superseded or closed

    if (result.entry) {
      section.innerHTML = '';
      section.append(header);
      const head = document.createElement('p');
      head.className = 'learners-head';
      head.append(result.entry.lemma);
      if (result.entry.phonetic) {
        const phon = document.createElement('span');
        phon.className = 'phon';
        phon.textContent = result.entry.phonetic;
        head.append(phon);
      }
      if (result.entry.audio?.length) head.append(...audioButtons(result.entry.audio));
      section.append(head);
      if (result.entry.formOf) section.append(formOfNote(result.entry.formOf));
      for (const sense of result.entry.senses.slice(0, 3)) {
        renderSenseBlock(section, sense, result.entry.lemma);
      }
      const phrases = phrasesRow(result.entry);
      if (phrases) section.append(phrases);
    } else if (result.reason === 'rejected') {
      state.textContent =
        "The Merriam-Webster key was rejected — check the Learner's dictionary section on the options page.";
    } else {
      section.remove(); // miss or network hiccup: Apple-style, absent sources are hidden
    }
  }

  /** SIP-016: sense rendering mode, set from settings; applies at render. */
  let layout: 'cozy' | 'compact' = 'cozy';

  /**
   * SIP-016: one sense, in both layouts. Cozy — POS chip, definition
   * paragraph, example paragraph. Compact — one flowing paragraph:
   * "[pos] definition — “example”". Definition-word links are
   * preserved in both.
   */
  function renderSenseBlock(container: HTMLElement, sense: DictionarySense, headword: string): void {
    const wrap = document.createElement('div');
    wrap.className = 'sense';
    if (layout === 'compact') {
      const para = document.createElement('p');
      para.className = 'def';
      if (sense.partOfSpeech) {
        const pos = document.createElement('span');
        pos.className = 'pos';
        pos.textContent = sense.partOfSpeech;
        para.append(pos);
      }
      // SIP-017: "definition. “example”" — normalize WordNet's
      // trailing ;/, first, and only add a period when none ends the sense.
      const defText = sense.definition.replace(/[;,]\s*$/, '').trimEnd();
      appendWithDefinitionLinks(para, defText, headword);
      if (sense.example) {
        if (!/[.!?…["']$/.test(defText)) para.append('.');
        para.append(' ');
        const ex = document.createElement('span');
        ex.className = 'ex-inline';
        ex.append('\u201C');
        appendWithDefinitionLinks(ex, sense.example, headword);
        ex.append('\u201D');
        para.append(ex);
      }
      wrap.append(para);
    } else {
      if (sense.partOfSpeech) {
        const pos = document.createElement('span');
        pos.className = 'pos';
        pos.textContent = sense.partOfSpeech;
        wrap.append(pos);
      }
      const def = document.createElement('p');
      def.className = 'def';
      appendWithDefinitionLinks(def, sense.definition, headword);
      wrap.append(def);
      if (sense.example) {
        const ex = document.createElement('p');
        ex.className = 'ex';
        ex.append('\u201C');
        appendWithDefinitionLinks(ex, sense.example, headword);
        ex.append('\u201D');
        wrap.append(ex);
      }
    }
    container.append(wrap);
  }

  function renderEntry(
    lemma: string,
    entry: DictionaryEntry,
    source: string,
    vocabEntry?: VocabEntry,
    routeKey?: string,
  ): void {
    const activeStatus = vocabEntry?.status;
    card.innerHTML = '';

    currentNav = {
      lemma: entry.lemma ?? lemma,
      vocabKey: currentVocabKey ?? lemma,
      entry,
      source,
      vocabEntry,
      routeKey,
    };
    card.append(headRow(entry.lemma ?? lemma, entry.phonetic, entry.audio));
    card.classList.toggle('compact', layout === 'compact');
    if (entry.formOf) card.append(formOfNote(entry.formOf));

    for (const sense of entry.senses.slice(0, 3)) {
      renderSenseBlock(card, sense, entry.lemma ?? lemma);
    }

    // SIP-015: simultaneous sources — the Learner's section mounts below
    // the definitions when a key is configured and this entry is not
    // already the learner's answer.
    const learnersSection = !!deps.lookupLearners && (deps.hasLearnersKey?.() ?? true) && source !== 'mw';
    // SIP-020: the phrases are the Learner's dictionary's — the main card
    // carries the row only when no Learner's section will.
    if (!learnersSection) {
      const phrases = phrasesRow(entry);
      if (phrases) card.append(phrases);
    }
    if (learnersSection) void attachLearners(entry.lemma ?? lemma);

    if (entry.synonyms?.length) {
      card.append(wordRow('syn', 'Synonyms', entry.synonyms));
    }

    if (vocabEntry?.examples?.length) {
      card.append(metSection(currentVocabKey ?? lemma, vocabEntry.examples));
    }

    const row = document.createElement('div');
    row.className = 'status-row';
    for (const [status, label] of STATUS_LABELS) {
      const btn = document.createElement('button');
      btn.dataset.status = status;
      btn.textContent = label;
      if (status === activeStatus) btn.classList.add('active');
      btn.addEventListener('click', () => void onStatus(status));
      row.append(btn);
    }
    card.append(row);

    if (source === 'core' || source === 'api' || source === 'mw' || source === 'cache') {
      const src = document.createElement('div');
      src.className = 'src';
      src.textContent =
        source === 'core'
          ? 'offline dictionary'
          : source === 'mw'
            ? "Merriam-Webster Learner's"
            : 'dictionaryapi.dev';
      card.append(src);
    }

    card.style.display = 'block';
    position(currentAnchor);
  }

  function renderNoDefinition(lemma: string, vocabEntry?: VocabEntry, routeKey?: string): void {
    card.innerHTML = '';
    currentNav = {
      lemma,
      vocabKey: currentVocabKey ?? lemma,
      entry: null,
      source: 'none',
      vocabEntry,
      routeKey,
    };
    card.append(headRow(lemma));
    const state = document.createElement('p');
    state.className = 'state';
    state.textContent = `No monolingual definition found for “${lemma}”.`;
    card.append(state);
    if (vocabEntry?.examples?.length) {
      card.append(metSection(currentVocabKey ?? lemma, vocabEntry.examples));
    }
    const row = statusRow();
    card.append(row);
    card.style.display = 'block';
    position(currentAnchor);
  }

  function statusRow(): HTMLElement {
    const row = document.createElement('div');
    row.className = 'status-row';
    for (const [status, label] of STATUS_LABELS) {
      const btn = document.createElement('button');
      btn.dataset.status = status;
      btn.textContent = label;
      btn.addEventListener('click', () => void onStatus(status));
      row.append(btn);
    }
    return row;
  }

  async function onStatus(status: WordStatus): Promise<void> {
    const lemma = currentVocabKey ?? currentLemma;
    if (!lemma) return;
    await deps.vocab.setStatus(lemma, status);
    deps.onStatusChange?.(lemma, status);
    await dropRouteFlag();
    if (status === 'learning') await captureExample(lemma);
    // Reflect the new active button without re-looking-up.
    card.querySelectorAll<HTMLButtonElement>('.status-row button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.status === status);
    });
  }

  /**
   * SBFP-017: recording a phrase opened from the "Phrases with" row does
   * not record the word it was reached from. That word keeps whatever the
   * learner gave it — a classification or an example; a flag its own
   * lookup created is dropped. The card underneath forgets it too.
   */
  async function dropRouteFlag(): Promise<void> {
    const route = currentNav?.routeKey;
    if (!route) return;
    try {
      if (!isLookupFlag(await deps.vocab.getEntry(route))) return;
      await deps.vocab.remove(route);
    } catch {
      return; // the recording itself already persisted
    }
    const below = navStack.find((state) => state.vocabKey === route);
    if (below) below.vocabEntry = undefined;
  }

  /** SIP-002: the Learning click remembers the sentence it happened in. */
  async function captureExample(lemma: string): Promise<boolean> {
    const sentence = extractSentence(currentAnchor);
    if (!sentence) return false;
    try {
      const entry = await deps.vocab.addExample(lemma, sentence);
      refreshMet(lemma, entry.examples);
      return true;
    } catch {
      // Capture is best-effort; the classification itself already persisted.
      return false;
    }
  }

  /** Re-render the met section in the open card (used after a live capture). */
  function refreshMet(lemma: string, examples: VocabExample[] | undefined): void {
    card.querySelector('.met')?.remove();
    if (!examples?.length) return;
    card.querySelector('.status-row')?.before(metSection(lemma, examples));
  }

  /** Loads and renders one entry (used by root opens and stacked navigation). */
  async function loadEntry(lemma: string, vocabKey: string): Promise<void> {
    currentLemma = lemma;
    currentVocabKey = vocabKey;
    const route = pendingRoute;
    pendingRoute = undefined;
    const seq = ++lookupSeq;
    renderLoading(lemma);
    position(currentAnchor);

    const [result, entry] = await Promise.all([
      deps.lookup(lemma),
      deps.vocab.getEntry(vocabKey),
    ]);
    if (seq !== lookupSeq || currentLemma !== lemma) return; // superseded or closed

    if (result.entry) {
      renderEntry(lemma, result.entry, result.source, entry, route);
    } else {
      renderNoDefinition(lemma, entry, route);
    }
    void deps.vocab.bumpLookup(vocabKey).catch(() => undefined);
  }

  /**
   * `lemma` is the display word (drives the dictionary lookup);
   * `vocabKey` is the canonical form all vocabulary state keys — the
   * dblclick/context-menu paths resolve it via the frequency index, because
   * the tagger tags e.g. "evening" under lemma "even" (bug-2026-11-12-001).
   */
  async function openFor(
    anchor: HTMLElement | Range | null,
    lemma: string,
    vocabKey?: string,
  ): Promise<void> {
    currentAnchor = anchor;
    navStack.length = 0; // a root open starts a fresh stack (SIP-008)
    pendingRoute = undefined;
    await loadEntry(lemma, vocabKey ?? lemma);
  }

  /**
   * SIP-008: stacked in-popover navigation — the current entry stays
   * underneath. `via: 'phrases'` is a tap in the "Phrases with" row: the
   * card opened is a phrase of the current one (SBFP-017).
   */
  async function navigate(word: string, via?: 'phrases'): Promise<void> {
    if (!currentNav) return;
    navStack.push(currentNav);
    pendingRoute = via === 'phrases' ? (currentVocabKey ?? undefined) : undefined;
    await loadEntry(word, word);
  }

  /** SIP-008: re-render the entry underneath — instant, no re-lookup. */
  function goBack(): void {
    const prev = navStack.pop();
    if (!prev) return;
    lookupSeq++; // cancel any pending load for a superseded navigation
    pendingRoute = undefined;
    currentLemma = prev.lemma;
    currentVocabKey = prev.vocabKey;
    if (prev.entry) {
      renderEntry(prev.lemma, prev.entry, prev.source, prev.vocabEntry, prev.routeKey);
    } else {
      renderNoDefinition(prev.lemma, prev.vocabEntry, prev.routeKey);
    }
  }

  /** SIP-008: dblclick selects a word natively — look it up, whatever it is. */
  function onCardDblClick(event: Event): void {
    if ((event.target as Element | null)?.closest?.('button')) return; // buttons aren't word lookups
    const selection = window.getSelection()?.toString() ?? '';
    const word = (selection.match(/[A-Za-z][A-Za-z'’-]*/) ?? [])[0];
    if (!word) return;
    const key = currentLemma;
    if (key && isFormOfHeadword(key, word)) return; // same word — nothing to learn
    void navigate(word);
  }

  function closePopover(): void {
    currentLemma = null;
    currentVocabKey = null;
    currentAnchor = null;
    currentNav = null;
    navStack.length = 0;
    pendingRoute = undefined;
    lookupSeq++;
    card.style.display = 'none';
    card.innerHTML = '';
  }

  const isOpen = (): boolean => card.style.display === 'block';

  /** SIP-004: inline width overrides the stylesheet default (setting-driven). */
  function setWidth(px: number): void {
    card.style.width = `${px}px`;
  }

  /** SIP-016: sense layout mode for the next render (setting-driven). */
  function setLayout(mode: 'cozy' | 'compact'): void {
    layout = mode;
  }

  /** SIP-017: palette — a live attribute flip, no re-render needed. */
  function setTheme(theme: 'light' | 'sepia' | 'dark' | 'system'): void {
    if (theme === 'light') delete card.dataset.theme;
    else card.dataset.theme = theme;
  }

  function onDocClick(event: Event): void {
    if (!isOpen()) return;
    const path = event.composedPath();
    // A Range anchor never appears in a composed path — only elements do.
    if (!path.includes(host) && !(currentAnchor instanceof HTMLElement && path.includes(currentAnchor))) {
      closePopover();
    }
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') closePopover();
  }

  document.addEventListener('click', onDocClick, true);
  document.addEventListener('keydown', onKey, true);
  card.addEventListener('dblclick', onCardDblClick);

  return {
    openFor,
    close: closePopover,
    isOpen,
    setWidth,
    setLayout,
    setTheme,
    /** Test seam: the shadow card element. */
    _card: card,
  };
}
