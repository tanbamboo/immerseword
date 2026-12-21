/**
 * ImmerseWord content script (ADR-0001, ADR-0004).
 *
 * Boot order: announce readiness → load settings + frequency data → build
 * vocabulary store, tagger, and popover → scan the page → watch DOM/settings
 * changes. Pass rendering (PR-5) layers on top of the tagger attributes.
 */

import { createTagger, collectPageData } from './tagger';
import { createPopover } from './popover';
import { createPassPill } from './pill';
import { createReader, canRead, DEFAULT_READER_PREFS, type ReaderPrefs } from './reader';
import { createFrequencyIndex } from '../shared/frequency';
import { createLemmatizer } from '../shared/lemmatizer';
import { getSettings, type SyncStorageLike } from '../shared/settings';
import { tokenize, isAcronym } from '../shared/tokenizer';
import { createVocabStore, type VocabStore } from '../shared/vocab';
import {
  DEFAULT_SETTINGS,
  type IwMessage,
  type IwSession,
  type IwSettings,
  type WordStatus,
} from '../shared/types';

document.documentElement.dataset.iwReady = '1';

/* ── bootstrap ─────────────────────────────────────────────────────────── */

let tagger: ReturnType<typeof createTagger> | null = null;
let vocab: VocabStore | null = null;
let currentSettings: IwSettings = DEFAULT_SETTINGS;
let rescanTimer: ReturnType<typeof setTimeout> | null = null;
let readerToggleRef: (() => void) | null = null;
let popoverRef: ReturnType<typeof createPopover> | null = null;
/** The reader's live shadow-root article, when open — a second scan root. */
let readerArticle: HTMLElement | null = null;
/**
 * Surface → canonical vocab key (the frequency index's resolved form). The
 * dblclick/context-menu paths classify words the tagger never wrapped, and
 * the tagger keys vocabulary by canonical lemma ("evening" → "even"), so the
 * popover must too (bug-2026-11-12-001). Null until init builds the index.
 */
let resolveWordKey: ((word: string) => string) | null = null;
/** Sync snapshot for the tagger's synchronous classification; kept fresh by
 *  the storage.onChanged listener and every popover classification. */
const statusMap = new Map<string, WordStatus>();

/**
 * A classification landed (popover here or another context). Beyond
 * re-marking existing spans, learning/unknown words must be TAGGED
 * everywhere — including occurrences the initial scan skipped as common
 * (bug-2026-11-12-001) — so re-examine the page and the reader article.
 * Per-root scan invalidation makes overlapping calls safe.
 */
function onVocabClassified(lemma: string, status: WordStatus): void {
  tagger?.refreshStatus(lemma, status);
  if ((status === 'learning' || status === 'unknown') && currentSettings.taggingEnabled) {
    void tagger?.rescan(document.body);
    if (readerArticle) void tagger?.rescan(readerArticle);
  }
}

/**
 * SBFP-017: a word left the vocabulary — its lookup-made flag was dropped
 * when a phrase of it was recorded. Unclassified again, its tags are
 * released and the page is re-judged.
 */
function onVocabRemoved(lemma: string): void {
  statusMap.delete(lemma);
  if (!tagger) return;
  tagger.release(lemma);
  if (readerArticle) tagger.release(lemma, readerArticle);
  if (currentSettings.taggingEnabled) {
    void tagger.rescan(document.body);
    if (readerArticle) void tagger.rescan(readerArticle);
  }
}

/** The current selection as a popover anchor (null → viewport-centered card). */
function selectionRange(): Range | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  return sel.getRangeAt(0);
}

async function loadFrequencyWords(): Promise<string[]> {
  try {
    const res = await fetch(chrome.runtime.getURL('data/frequency.json'));
    if (!res.ok) return [];
    return (await res.json()) as string[];
  } catch (err) {
    console.error('[ImmerseWord] frequency data failed to load:', err);
    return [];
  }
}

/** SIP-013: whether the optional Learner's dictionary key is stored. */
let mwKeyPresent = false;
function refreshMwKeyPresent(): void {
  void chrome.storage.local
    .get(['iw:mwKey'])
    .then((found: Record<string, unknown>) => {
      mwKeyPresent = typeof found['iw:mwKey'] === 'string' && (found['iw:mwKey'] as string).length > 0;
    })
    .catch(() => undefined);
}

/** SBFP-011: WordNet-derived lexicon separating rare English from non-English. */
async function loadEnglishLemmas(): Promise<Set<string>> {
  try {
    const res = await fetch(chrome.runtime.getURL('data/english.json'));
    if (!res.ok) return new Set();
    return new Set((await res.json()) as string[]);
  } catch (err) {
    console.error('[ImmerseWord] english data failed to load:', err);
    return new Set();
  }
}

const READER_PREFS_KEY = 'iw:readerPrefs';

async function loadReaderPrefs(): Promise<ReaderPrefs> {
  try {
    const found = await chrome.storage.sync.get([READER_PREFS_KEY]);
    return { ...DEFAULT_READER_PREFS, ...(found[READER_PREFS_KEY as string] as Partial<ReaderPrefs> ?? {}) };
  } catch {
    return { ...DEFAULT_READER_PREFS };
  }
}

async function saveReaderPrefs(prefs: ReaderPrefs): Promise<void> {
  try {
    await chrome.storage.sync.set({ [READER_PREFS_KEY]: prefs });
  } catch {
    // Prefs persistence is best-effort.
  }
}

async function lookupDefinition(
  lemma: string,
): Promise<{ entry: import('../shared/types').DictionaryEntry | null; source: string }> {
  const response = (await chrome.runtime.sendMessage({
    type: 'DICT_LOOKUP',
    lemma,
  })) as { type?: string; entry?: import('../shared/types').DictionaryEntry | null; source?: string };
  return { entry: response?.entry ?? null, source: response?.source ?? 'none' };
}

/** SIP-013: on-demand Learner's lookup for the popover's "still don't understand" action. */
async function lookupLearnersDefinition(
  lemma: string,
): Promise<{ entry: import('../shared/types').DictionaryEntry | null; reason?: 'notfound' | 'rejected' | 'nokey' | 'network' }> {
  const response = (await chrome.runtime.sendMessage({
    type: 'DICT_LOOKUP_LEARNERS',
    lemma,
  })) as {
    type?: string;
    entry?: import('../shared/types').DictionaryEntry | null;
    reason?: 'notfound' | 'rejected' | 'nokey' | 'network';
  };
  return { entry: response?.entry ?? null, reason: response?.reason };
}

async function init(): Promise<void> {
  currentSettings = await getSettings(chrome.storage.sync as SyncStorageLike);
  const words = await loadFrequencyWords();
  if (words.length === 0) return; // degraded: no tagging, messaging still works

  vocab = createVocabStore(chrome.storage.local);
  for (const [lemma, entry] of Object.entries(await vocab.all())) {
    statusMap.set(lemma, entry.status);
  }

  const known = new Set(words);
  const lemmatizer = createLemmatizer({ knownLemmas: known });
  const index = createFrequencyIndex(words, (s) => lemmatizer.lemma(s));
  resolveWordKey = (word) => index.resolveForm(word);
  const englishLemmas = await loadEnglishLemmas();
  const isEnglish = (lemma: string): boolean => englishLemmas.has(lemma);
  tagger = createTagger({ frequency: index, settings: currentSettings, isEnglish });
  tagger.setVocab({ statusOf: (lemma) => statusMap.get(lemma) });

  refreshMwKeyPresent();
  const popover = createPopover({
    lookup: lookupDefinition,
    lookupLearners: lookupLearnersDefinition,
    hasLearnersKey: () => mwKeyPresent,
    vocab,
    isWordForm: (lemma, token) => lemmatizer.lemma(token.toLowerCase()) === lemma,
    // SIP-007: words rarer than the level (minus known/ignored) chain lookups.
    // SBFP-011: unlisted tokens must also be validated English.
    isLinkable: (token) => {
      const key = index.resolveForm(token);
      const status = statusMap.get(key);
      if (status === 'known' || status === 'ignored') return false;
      if (!index.isRarerThan(key, currentSettings.level)) return false;
      return index.rankOf(key) !== 0 || isEnglish(key);
    },
    onStatusChange: (lemma, status) => {
      statusMap.set(lemma, status);
      onVocabClassified(lemma, status);
      void chrome.runtime
        .sendMessage({ type: 'SESSION_WORD_CLASSIFIED', lemma, status } satisfies IwMessage)
        .catch(() => undefined);
    },
  });
  popoverRef = popover;
  popover.setWidth(currentSettings.popoverWidth);
  popover.setLayout(currentSettings.popoverLayout);
  popover.setTheme(currentSettings.popoverTheme);

  // Immersive reader (ADR-0006): on-demand overlay, tagging re-scans the
  // extracted article inside the shadow root.
  const readerPrefs = await loadReaderPrefs();
  const reader = createReader({
    prefs: readerPrefs,
    onPrefsChange: (next) => void saveReaderPrefs(next),
    onArticleReady: (articleEl) => {
      readerArticle = articleEl;
      if (currentSettings.taggingEnabled) void tagger?.scan(articleEl);
    },
  });
  readerToggleRef = () => reader.toggle();

  if (canRead(document)) {
    const launcher = document.createElement('button');
    launcher.id = 'iw-reader-launch';
    launcher.className = 'iw-ui';
    launcher.type = 'button';
    launcher.title = 'Immerse — distraction-free reading view';
    launcher.setAttribute('aria-label', 'Open immersive reader');
    launcher.textContent = '❋ Immerse';
    launcher.addEventListener('click', () => reader.open());
    document.documentElement.append(launcher);
  }

  // 3-pass session pill (ADR-0005).
  passPill = createPassPill({
    transition: async (action) => {
      await chrome.runtime.sendMessage({ type: 'SESSION_TRANSITION', action } satisfies IwMessage);
    },
  });
  void chrome.runtime
    .sendMessage({ type: 'SESSION_GET' } satisfies IwMessage)
    .then((session) => {
      if (session) applySession(session as IwSession);
    })
    .catch(() => undefined);

  // Click delegation: any tagged word opens the popover. composedPath()[0]
  // is the real inner target — event.target is retargeted to the host when
  // the click originates inside the reader's shadow root.
  document.addEventListener('click', (event) => {
    if (!currentSettings.taggingEnabled) return;
    const path = event.composedPath();
    const target = (path[0] ?? event.target) as HTMLElement | null;
    const span = target?.closest?.('span.iw-word') as HTMLElement | null;
    if (span?.dataset.lemma) {
      event.preventDefault();
      event.stopPropagation();
      void popover.openFor(span, span.dataset.lemma);
    }
  }, true);

  // Double-click lookup (PRD F2): the browser's native word selection is
  // looked up directly — untagged words included, tagging off included (U8).
  document.addEventListener('dblclick', (event) => {
    for (const target of event.composedPath()) {
      if (!(target instanceof Element)) continue;
      // Our own popover card and editing/form surfaces are not word lookups.
      if (target.id === 'iw-popover-host') return;
      if (target.matches('input, textarea, select, button, [contenteditable="true"], [contenteditable=""]')) {
        return;
      }
      // Tagged words ride the single-click path — skip the second lookup.
      if (target.closest('span.iw-word')) return;
    }
    const word = tokenize(String(window.getSelection() ?? ''))[0]?.text;
    if (!word || isAcronym(word)) return;
    const surface = word.toLowerCase();
    void popoverRef?.openFor(selectionRange(), surface, resolveWordKey?.(surface));
  });

  if (currentSettings.taggingEnabled) {
    void tagger.scan(document.body);
  }
  applyP1MarksSetting(currentSettings);
  applyTagStyleSetting(currentSettings);

  watchMutations();
}

/* ── dynamic content (SPA) ─────────────────────────────────────────────── */

function watchMutations(): void {
  const observer = new MutationObserver((mutations) => {
    if (!tagger || !currentSettings.taggingEnabled) return;
    const relevant = mutations.some((m) => {
      if (m.type === 'characterData') return true;
      for (const node of m.addedNodes) {
        if (node.nodeType === Node.TEXT_NODE) return true;
        if (node.nodeType === Node.ELEMENT_NODE && !(node as Element).closest?.('.iw-ui')) {
          return true;
        }
      }
      return false;
    });
    if (!relevant) return;
    if (rescanTimer) clearTimeout(rescanTimer);
    rescanTimer = setTimeout(() => {
      rescanTimer = null;
      void tagger?.scan(document.body);
    }, 250);
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

/* ── settings changes (from options page or side panel) ────────────────── */

function applyP1MarksSetting(settings: IwSettings): void {
  if (settings.pass1ShowMarks) {
    document.documentElement.dataset.iwP1Marks = '1';
  } else {
    delete document.documentElement.dataset.iwP1Marks;
  }
}

/** Tag decoration placement (SIP-001): absent attribute = whole-word underline. */
function applyTagStyleSetting(settings: IwSettings): void {
  if (settings.tagStyle === 'underline') {
    delete document.documentElement.dataset.iwTagStyle;
  } else {
    document.documentElement.dataset.iwTagStyle = settings.tagStyle;
  }
}

/** Popover card width (SIP-004): inline style overrides the stylesheet default. */
function applyPopoverWidthSetting(settings: IwSettings): void {
  popoverRef?.setWidth(settings.popoverWidth);
}

/** Popover sense layout (SIP-016): applies to the next render. */
function applyPopoverLayoutSetting(settings: IwSettings): void {
  popoverRef?.setLayout(settings.popoverLayout);
}

/** Popover palette (SIP-017): live attribute flip, even on an open card. */
function applyPopoverThemeSetting(settings: IwSettings): void {
  popoverRef?.setTheme(settings.popoverTheme);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync' || !changes['iw:settings'] || !tagger) return;
  const next = { ...DEFAULT_SETTINGS, ...(changes['iw:settings'].newValue as Partial<IwSettings>) };
  const levelChanged = next.level !== currentSettings.level;
  const densityChanged = next.tagDensity !== currentSettings.tagDensity;
  currentSettings = next;
  tagger.applySettings(next);
  applyP1MarksSetting(next);
  applyTagStyleSetting(next);
  applyPopoverWidthSetting(next);
  applyPopoverLayoutSetting(next);
  applyPopoverThemeSetting(next);
  if (levelChanged || densityChanged) {
    tagger.untag();
    if (next.taggingEnabled) void tagger.scan(document.body);
  }
});

/* ── vocabulary changes from other contexts (side panel) ───────────────── */

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes['iw:mwKey']) refreshMwKeyPresent();
  if (area !== 'local' || !changes['iw:vocab'] || !tagger) return;
  const prev = (changes['iw:vocab'].oldValue ?? {}) as Record<string, { status: WordStatus }>;
  const next = (changes['iw:vocab'].newValue ?? {}) as Record<string, { status: WordStatus }>;
  for (const lemma of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    // SBFP-017: a word that left the vocabulary is unclassified again —
    // its tags are re-judged, and nothing is counted as a classification.
    if (prev[lemma] && !next[lemma]) {
      onVocabRemoved(lemma);
    } else if (prev[lemma]?.status !== next[lemma]?.status) {
      const status = next[lemma]?.status;
      if (!status) continue;
      statusMap.set(lemma, status);
      onVocabClassified(lemma, status);
      void chrome.runtime
        .sendMessage({
          type: 'SESSION_WORD_CLASSIFIED',
          lemma,
          status,
        } satisfies IwMessage)
        .catch(() => undefined);
    }
  }
});

/* ── 3-pass session rendering (ADR-0005) ───────────────────────────────── */

let passPill: ReturnType<typeof createPassPill> | null = null;

/** SIP-010: true while the tab's session is in the Study pass (pass 2). */
let studyModeActive = false;

function applySession(session: IwSession | null): void {
  if (session) {
    document.documentElement.dataset.iwPass = String(session.pass);
  } else {
    delete document.documentElement.dataset.iwPass;
  }
  // Study-pass elevation (SIP-010): candidates use the full level band
  // while studying. Only the quiet density feels the flip — under 'full'
  // the effective rule never changes, so no retag churn.
  const study = session?.pass === 2;
  if (tagger && study !== studyModeActive) {
    studyModeActive = study;
    tagger.setStudyMode(study);
    if (currentSettings.tagDensity !== 'full' && currentSettings.taggingEnabled) {
      tagger.untag();
      void tagger.scan(document.body);
    }
  }
  passPill?.update(session);
}

/* ── messaging ─────────────────────────────────────────────────────────── */

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const msg = message as IwMessage;
  if (msg?.type === 'PING') {
    sendResponse({ type: 'PONG' });
    return false;
  }
  if (msg?.type === 'IW_SHOW_LOOKUP') {
    // Context-menu lookup (PRD U8): ANY word is lookup-able, not only tagged
    // ones — a tagged occurrence anchors and scrolls; otherwise the popover
    // rides the selection rect.
    const lemma = (tokenize(msg.lemma)[0]?.text ?? '').toLowerCase();
    if (!lemma) {
      sendResponse({ shown: false });
      return false;
    }
    const span = document.querySelector<HTMLElement>(
      `span.iw-word[data-lemma="${CSS.escape(lemma)}"]`,
    );
    if (span) {
      span.scrollIntoView({ block: 'center', behavior: 'smooth' });
      // Popover opens via the synthetic click path by re-dispatching on the span.
      span.click();
    } else {
      void popoverRef?.openFor(selectionRange(), lemma, resolveWordKey?.(lemma));
    }
    sendResponse({ shown: true });
    return false;
  }
  if (msg?.type === 'SESSION_UPDATED') {
    applySession(msg.session ?? null);
    return false;
  }
  if (msg?.type === 'READER_TOGGLE') {
    readerToggleRef?.();
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === 'GET_PAGE_DATA') {
    // Snapshot after any in-flight scan settles: poll briefly for spans.
    (async () => {
      for (let i = 0; i < 20; i++) {
        const data = collectPageData(document.body);
        // Wait until tagging has produced at least one span OR the page has
        // been fully processed (heuristic: two identical samples in a row).
        if (data.stats.tokensTotal > 0 && (data.words.length > 0 || i > 6)) {
          sendResponse({ type: 'PAGE_DATA', stats: data.stats, words: data.words, url: location.href });
          return;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      sendResponse({
        type: 'PAGE_DATA',
        stats: collectPageData(document.body).stats,
        words: [],
        url: location.href,
      });
    })();
    return true; // async response
  }
  return false;
});

void init();
