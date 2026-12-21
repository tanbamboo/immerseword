import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPopover } from '../../src/content/popover';
import { createVocabStore, type VocabStorageLike } from '../../src/shared/vocab';
import type { DictionaryEntry } from '../../src/shared/types';

function fakeStorage(): VocabStorageLike {
  const data = new Map<string, unknown>();
  return {
    async get(keys) {
      const out: Record<string, unknown> = {};
      for (const k of keys) if (data.has(k)) out[k] = data.get(k);
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) data.set(k, v);
    },
  };
}

const ENTRY: DictionaryEntry = {
  lemma: 'observe',
  phonetic: '/əbˈzɜːrv/',
  senses: [
    { partOfSpeech: 'verb', definition: 'discover or determine the existence of something', example: 'she observed a change' },
    { partOfSpeech: 'verb', definition: 'watch carefully' },
  ],
};

function makePopover(overrides: { entry?: DictionaryEntry | null } = {}) {
  const vocab = createVocabStore(fakeStorage());
  const onStatusChange = vi.fn();
  const entry = overrides.entry === undefined ? ENTRY : overrides.entry;
  const popover = createPopover({
    lookup: async () => ({ entry, source: 'core' }),
    vocab,
    onStatusChange,
  });
  return { popover, vocab, onStatusChange };
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.getElementById('iw-popover-host')?.remove();
});

describe('popover', () => {
  it('renders a monolingual entry with senses, phonetics and status buttons', async () => {
    const { popover } = makePopover();
    await popover.openFor(null, 'observe');
    const card = popover._card;

    expect(card.querySelector('.lemma')?.textContent).toBe('observe');
    expect(card.querySelector('.phon')?.textContent).toBe('/əbˈzɜːrv/');
    const defs = [...card.querySelectorAll('.def')].map((d) => d.textContent);
    expect(defs).toHaveLength(2);
    expect(defs[0]).toContain('discover or determine');
    expect(card.querySelector('.ex')?.textContent).toContain('observed a change');
    const buttons = [...card.querySelectorAll<HTMLButtonElement>('.status-row button')];
    expect(buttons.map((b) => b.dataset.status)).toEqual(['known', 'learning', 'unknown', 'ignored']);
    expect(card.textContent).toContain('offline dictionary');
    popover.close();
  });

  it('caps rendered senses at three', async () => {
    const entry: DictionaryEntry = {
      lemma: 'word',
      senses: [1, 2, 3, 4, 5].map((i) => ({ definition: `sense ${i}` })),
    };
    const { popover } = makePopover({ entry });
    await popover.openFor(null, 'word');
    expect(popover._card.querySelectorAll('.def')).toHaveLength(3);
    popover.close();
  });

  it('shows a no-definition state that still allows classification', async () => {
    const { popover, onStatusChange } = makePopover({ entry: null });
    await popover.openFor(null, 'zzzqqq');
    expect(popover._card.textContent).toContain('No monolingual definition found');

    const unknownBtn = popover._card.querySelector<HTMLButtonElement>(
      'button[data-status="unknown"]',
    )!;
    unknownBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(onStatusChange).toHaveBeenCalledWith('zzzqqq', 'unknown');
    popover.close();
  });

  it('status clicks persist to the vocabulary and mark the active button', async () => {
    const { popover, vocab } = makePopover();
    await popover.openFor(null, 'observe');

    const learningBtn = popover._card.querySelector<HTMLButtonElement>(
      'button[data-status="learning"]',
    )!;
    learningBtn.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(learningBtn.classList.contains('active')).toBe(true);
    expect(await vocab.statusOf('observe')).toBe('learning');
    popover.close();
  });

  it('highlights the pre-existing status when reopened', async () => {
    const { popover, vocab } = makePopover();
    await vocab.setStatus('observe', 'unknown');
    await popover.openFor(null, 'observe');
    const active = popover._card.querySelector('.status-row button.active') as HTMLButtonElement;
    expect(active?.dataset.status).toBe('unknown');
    popover.close();
  });

  it('close hides the card and Escape closes it', async () => {
    const { popover } = makePopover();
    await popover.openFor(null, 'observe');
    expect(popover.isOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(popover.isOpen()).toBe(false);
  });

  it('renders saved examples in a Recently met section (SIP-002)', async () => {
    const { popover, vocab } = makePopover();
    await vocab.setStatus('observe', 'learning');
    await vocab.addExample('observe', {
      text: 'We observed the eclipse together.',
      url: 'https://example.com/post',
    });
    await popover.openFor(null, 'observe');
    const text = popover._card.textContent ?? '';
    expect(text).toContain('Recently met');
    expect(text).toContain('We observed the eclipse together.');
    expect(text).toContain('example.com');
    popover.close();
  });

  it('clicking Learning captures the sentence around the clicked word (SIP-002)', async () => {
    document.body.innerHTML =
      '<p>He was tired. The <span class="iw-word" data-lemma="gossamer">gossamer</span> veil shone.</p>';
    const span = document.querySelector('span.iw-word') as HTMLElement;
    const vocab = createVocabStore(fakeStorage());
    const popover = createPopover({
      lookup: async () => ({ entry: ENTRY, source: 'core' }),
      vocab,
      onStatusChange: vi.fn(),
    });

    await popover.openFor(span, 'gossamer');
    const learningBtn = popover._card.querySelector<HTMLButtonElement>(
      'button[data-status="learning"]',
    )!;
    expect(popover._card.textContent).not.toContain('Recently met'); // nothing captured yet

    learningBtn.click();
    await new Promise((r) => setTimeout(r, 0));

    const entry = await vocab.getEntry('gossamer');
    expect(entry?.status).toBe('learning');
    expect(entry?.examples?.[0]?.text).toBe('The gossamer veil shone.');
    // The open card shows the capture without a reopen.
    expect(popover._card.textContent).toContain('Recently met');
    expect(popover._card.textContent).toContain('The gossamer veil shone.');
    popover.close();
  });

  it('does not capture anything when the anchor is gone (SIP-002)', async () => {
    const { popover, vocab } = makePopover();
    await popover.openFor(null, 'observe'); // no anchor at all
    const learningBtn = popover._card.querySelector<HTMLButtonElement>(
      'button[data-status="learning"]',
    )!;
    learningBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    const entry = await vocab.getEntry('observe');
    expect(entry?.status).toBe('learning');
    expect(entry?.examples).toBeUndefined();
    popover.close();
  });

  it('shows a + recorder from a page anchor and records the exposure on demand (SIP-003)', async () => {
    document.body.innerHTML =
      '<p>Before. The <span class="iw-word" data-lemma="gossamer">gossamer</span> veil shone. After.</p>';
    const span = document.querySelector('span.iw-word') as HTMLElement;
    const vocab = createVocabStore(fakeStorage());
    const popover = createPopover({
      lookup: async () => ({ entry: ENTRY, source: 'core' }),
      vocab,
      onStatusChange: vi.fn(),
    });
    // Word is already learning — no Learning re-click available (the gap this fixes).
    await vocab.setStatus('gossamer', 'learning');

    await popover.openFor(span, 'gossamer');
    const add = popover._card.querySelector<HTMLButtonElement>('button.add')!;
    expect(add).not.toBeNull();
    add.click();
    await new Promise((r) => setTimeout(r, 0));

    const entry = await vocab.getEntry('gossamer');
    expect(entry?.status).toBe('learning'); // classification untouched
    expect(entry?.examples?.[0]?.text).toBe('The gossamer veil shone.');
    expect(popover._card.textContent).toContain('Recently met');
    expect(add.textContent).toBe('✓'); // flashes confirmation
    popover.close();
  });

  it('keeps the + recorder hidden without a page anchor (SIP-003)', async () => {
    const { popover } = makePopover();
    await popover.openFor(null, 'observe');
    expect(popover._card.querySelector('button.add')).toBeNull();
    popover.close();
  });

  it('highlights the word inside example sentences (SIP-003)', async () => {
    const { popover, vocab } = makePopover();
    await vocab.setStatus('observe', 'learning');
    await vocab.addExample('observe', { text: 'We observe the eclipse.', url: 'https://a/post' });
    await popover.openFor(null, 'observe');
    const marks = [...popover._card.querySelectorAll('.met .ex mark')].map((m) => m.textContent);
    expect(marks).toEqual(['observe']);
    popover.close();
  });

  it('highlights inflected forms through isWordForm (SIP-003)', async () => {
    const vocab = createVocabStore(fakeStorage());
    await vocab.setStatus('observe', 'learning');
    await vocab.addExample('observe', { text: 'She observed it, and we observe again.', url: 'https://a/' });
    const popover = createPopover({
      lookup: async () => ({ entry: ENTRY, source: 'core' }),
      vocab,
      isWordForm: (lemma, token) => token.toLowerCase().startsWith(lemma.slice(0, 6)),
    });
    await popover.openFor(null, 'observe');
    const marks = [...popover._card.querySelectorAll('.met .ex mark')].map((m) => m.textContent);
    expect(marks).toEqual(['observed', 'observe']);
    popover.close();
  });

  it('places the + recorder after the IPA in the head (SIP-004)', async () => {
    document.body.innerHTML =
      '<p>The <span class="iw-word" data-lemma="observe">observed</span> thing.</p>';
    const span = document.querySelector('span.iw-word') as HTMLElement;
    const popover = createPopover({
      lookup: async () => ({ entry: ENTRY, source: 'core' }), // ENTRY carries a phonetic
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(span, 'observe');
    const classes = [...popover._card.querySelector('.head')!.children].map((c) => c.className);
    expect(classes).toEqual(['lemma', 'phon', 'add', 'close']);
    popover.close();
  });

  it('keeps the + recorder right after the word when no IPA exists (SIP-004)', async () => {
    const entry: DictionaryEntry = { lemma: 'word', senses: [{ definition: 'a unit of language' }] };
    document.body.innerHTML = '<p>A <span class="iw-word" data-lemma="word">word</span> here.</p>';
    const span = document.querySelector('span.iw-word') as HTMLElement;
    const popover = createPopover({
      lookup: async () => ({ entry, source: 'core' }),
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(span, 'word');
    const classes = [...popover._card.querySelector('.head')!.children].map((c) => c.className);
    expect(classes).toEqual(['lemma', 'add', 'close']);
    popover.close();
  });

  it('setWidth overrides the stylesheet width and survives re-renders (SIP-004)', async () => {
    const { popover } = makePopover();
    popover.setWidth(640);
    await popover.openFor(null, 'observe'); // render happens after setWidth
    expect(popover._card.style.width).toBe('640px');
    popover.close();
  });

  it('classifies under the canonical vocab key while looking up the display word (bug-2026-11-12-001)', async () => {
    document.body.innerHTML = '<p>The <span class="iw-word">evening</span> fell.</p>';
    const span = document.querySelector('span.iw-word') as HTMLElement;
    const vocab = createVocabStore(fakeStorage());
    const onStatusChange = vi.fn();
    const lookup = vi.fn(async () => ({ entry: ENTRY, source: 'core' }));
    const popover = createPopover({ lookup, vocab, onStatusChange });

    await popover.openFor(span, 'evening', 'even'); // dblclick-style: surface vs canonical key
    expect(lookup).toHaveBeenCalledWith('evening'); // display word drives the dictionary lookup

    popover._card.querySelector<HTMLButtonElement>('button[data-status="learning"]')!.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(await vocab.statusOf('even')).toBe('learning');
    expect(await vocab.statusOf('evening')).toBeUndefined();
    expect(onStatusChange).toHaveBeenCalledWith('even', 'learning');
    popover.close();
  });
});

describe('synonyms section (SIP-005)', () => {
  it('renders synonym chips and looks the clicked word up', async () => {
    const entries = new Map<string, DictionaryEntry | null>([
      ['happy', {
        lemma: 'happy',
        senses: [{ partOfSpeech: 'adjective', definition: 'enjoying or showing joy' }],
        synonyms: ['felicitous', 'glad'],
      }],
      ['glad', {
        lemma: 'glad',
        senses: [{ partOfSpeech: 'adjective', definition: 'showing or causing joy' }],
      }],
    ]);
    const lookup = vi.fn(async (word: string) => ({
      entry: entries.get(word) ?? null,
      source: 'core',
    }));
    const popover = createPopover({ lookup, vocab: createVocabStore(fakeStorage()) });

    await popover.openFor(null, 'happy');
    const chips = [...popover._card.querySelectorAll<HTMLButtonElement>('.syn-w')];
    expect(chips.map((c) => c.textContent)).toEqual(['felicitous', 'glad']);
    expect(popover._card.querySelector('.syn-h')?.textContent).toBe('Synonyms');

    chips[1]?.click();
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.lemma')?.textContent).toBe('glad');
    });
    expect(lookup).toHaveBeenCalledWith('glad');
    popover.close();
  });

  it('keeps the section hidden for entries without synonyms', async () => {
    const { popover } = makePopover(); // ENTRY has no synonyms field
    await popover.openFor(null, 'observe');
    expect(popover._card.querySelector('.syn')).toBeNull();
    popover.close();
  });
});

describe('tappable definition words (SIP-007)', () => {
  const COPIOUSLY: DictionaryEntry = {
    lemma: 'copiously',
    senses: [
      { partOfSpeech: 'adverb', definition: 'in a copious manner', example: 'she wept copiously' },
    ],
  };

  it('links unknown words in definitions and examples; taps chain the lookup', async () => {
    const lookup = vi.fn(async (word: string) => ({
      entry: word === 'copiously'
        ? COPIOUSLY
        : { lemma: word, senses: [{ definition: `definition of ${word}` }] } as DictionaryEntry,
      source: 'core',
    }));
    const popover = createPopover({
      lookup,
      vocab: createVocabStore(fakeStorage()),
      isWordForm: (lemma, token) => token.toLowerCase() === lemma,
      isLinkable: (token) => token.toLowerCase() === 'copious',
    });
    await popover.openFor(null, 'copiously');

    const linked = [...popover._card.querySelectorAll<HTMLButtonElement>('.def-w')];
    expect(linked.map((b) => b.textContent)).toEqual(['copious']); // only the rare word
    expect(popover._card.querySelector('.def')?.textContent).toBe('in a copious manner');

    linked[0]?.click();
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.lemma')?.textContent).toBe('copious');
    });
    expect(lookup).toHaveBeenCalledWith('copious');
    popover.close();
  });

  it('never links forms of the headword itself', async () => {
    const entry: DictionaryEntry = {
      lemma: 'observe',
      senses: [{ definition: 'to observe and observe it' }],
    };
    const popover = createPopover({
      lookup: async () => ({ entry, source: 'core' }),
      vocab: createVocabStore(fakeStorage()),
      isWordForm: (lemma, token) => token.toLowerCase().startsWith(lemma.slice(0, 6)),
      // only headword forms qualify by rarity… ('to'/'and'/'it' do not)
      isLinkable: (token) => token.toLowerCase().startsWith('observ'),
    });
    await popover.openFor(null, 'observe');
    // …but the headword exclusion wins: no links at all.
    expect(popover._card.querySelectorAll('.def-w')).toHaveLength(0);
    popover.close();
  });

  it('renders definitions verbatim without the predicate', async () => {
    const { popover } = makePopover(); // no isLinkable dep
    await popover.openFor(null, 'observe');
    const def = popover._card.querySelector('.def');
    expect(def?.textContent).toBe('discover or determine the existence of something');
    expect(def?.querySelector('.def-w')).toBeNull();
    popover.close();
  });
});

describe('restrictive link rules + stacked navigation (SIP-008)', () => {
  function entryWithDefinition(definition: string): DictionaryEntry {
    return { lemma: 'word', senses: [{ definition }] };
  }

  it('never links single letters, capitalized, CamelCase, or apostrophe forms', async () => {
    const entry = entryWithDefinition(
      'A O In a copious manner, VirusTotal URLs and don\'t stop Copious quickly',
    );
    const popover = createPopover({
      lookup: async () => ({ entry, source: 'core' }),
      vocab: createVocabStore(fakeStorage()),
      isLinkable: () => true, // predicate accepts everything — guards must reject
    });
    await popover.openFor(null, 'word');
    const linked = [...popover._card.querySelectorAll('.def-w')].map((b) => b.textContent);
    // Survivors in order of appearance: pure lowercase, ≥3 letters only.
    expect(linked).toEqual(['copious', 'manner', 'and', 'stop', 'quickly']);
    // Explicitly: never A, O, In, Copious, VirusTotal, URLs, don't
    for (const bad of ['A', 'O', 'In', 'Copious', 'VirusTotal', 'URLs', "don't"]) {
      expect(linked).not.toContain(bad);
    }
    popover.close();
  });

  it('double-clicking a word in the card opens it stacked, Back returns', async () => {
    const lookups: string[] = [];
    const entries: Record<string, DictionaryEntry> = {
      observe: {
        lemma: 'observe',
        senses: [{ definition: 'to watch with great attention repeatedly' }],
      },
      attention: {
        lemma: 'attention',
        senses: [{ definition: 'the act of close observation' }],
      },
    };
    const popover = createPopover({
      lookup: async (w) => {
        lookups.push(w);
        return { entry: entries[w] ?? { lemma: w, senses: [{ definition: `def of ${w}` }] }, source: 'core' };
      },
      vocab: createVocabStore(fakeStorage()),
      isLinkable: () => false,
    });
    await popover.openFor(null, 'observe');
    expect(popover._card.querySelector('.back')).toBeNull(); // root: no Back

    // Simulate the native dblclick: word selection + bubbling dblclick (detail 2)
    // on the definition text (the same gesture the page-level e2e reproduces).
    await selectWordInCard(popover._card, 'attention');
    await popover._card.querySelector('.def')!.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, detail: 2 }),
    );
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.lemma')?.textContent).toBe('attention');
    });
    expect(popover._card.querySelector('.back')?.textContent).toContain('Back');

    // Back restores the original entry instantly — no second lookup.
    const lookupCount = lookups.length;
    (popover._card.querySelector('.back') as HTMLButtonElement).click();
    expect(popover._card.querySelector('.lemma')?.textContent).toBe('observe');
    expect(popover._card.querySelector('.back')).toBeNull();
    expect(lookups.length).toBe(lookupCount);
    popover.close();
  });

  it('double-clicking a button does not navigate', async () => {
    const lookup = vi.fn(async () => ({
      entry: { lemma: 'observe', senses: [{ definition: 'to watch' }] } as DictionaryEntry,
      source: 'core',
    }));
    const popover = createPopover({ lookup, vocab: createVocabStore(fakeStorage()) });
    await popover.openFor(null, 'observe');
    await selectWordInCard(popover._card, 'watch');
    const status = popover._card.querySelector('.status-row button') as HTMLButtonElement;
    status.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    await new Promise((r) => setTimeout(r, 20));
    expect(lookup).toHaveBeenCalledTimes(1); // only the root lookup
    expect(popover._card.querySelector('.lemma')?.textContent).toBe('observe');
    popover.close();
  });
});

/** Sets the document selection to a word inside the popover card (helper). */
async function selectWordInCard(card: HTMLElement, word: string): Promise<void> {
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode() as Text | null;
  while (node && !node.nodeValue?.includes(word)) node = walker.nextNode() as Text | null;
  if (!node) throw new Error(`word ${word} not found in card`);
  const idx = node.nodeValue!.indexOf(word);
  const range = document.createRange();
  range.setStart(node, idx);
  range.setEnd(node, idx + word.length);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

describe("Learner's section, simultaneous with sources (SIP-015)", () => {
  const MW_ENTRY: DictionaryEntry = {
    lemma: 'observe',
    phonetic: '/əbˈzɜːrv/',
    senses: [{ partOfSpeech: 'verb', definition: 'to watch and listen carefully', example: 'Observe what happens.' }],
  };
  type LearnersResult = { entry: DictionaryEntry | null; reason?: 'notfound' | 'rejected' | 'nokey' | 'network' };

  function makeWithLearners(result: LearnersResult) {
    const lookupLearners = vi.fn(async (): Promise<LearnersResult> => result);
    const popover = createPopover({
      lookup: async () => ({ entry: ENTRY, source: 'core' }),
      lookupLearners,
      vocab: createVocabStore(fakeStorage()),
    });
    return { popover, lookupLearners };
  }

  it('mounts below the definitions and fills automatically when a key is set', async () => {
    const { popover, lookupLearners } = makeWithLearners({ entry: MW_ENTRY });
    await popover.openFor(null, 'observe');
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.learners .def')?.textContent).toContain('watch and listen');
    });
    expect(lookupLearners).toHaveBeenCalledWith('observe');
    // Placement: directly after the definition senses, before any syn row.
    const kids = [...popover._card.children];
    const learnersAt = kids.findIndex((n) => n.classList.contains('learners'));
    const lastSenseAt = kids.reduce((acc, n, i) => (n.classList.contains('sense') ? i : acc), -1);
    expect(lastSenseAt).toBeGreaterThan(-1);
    expect(learnersAt).toBe(lastSenseAt + 1);
    // The original definition is still on top.
    expect(popover._card.querySelector('.sense .def')?.textContent).toContain('discover or determine');
    popover.close();
  });

  it('a miss or network hiccup removes the section (Apple-style hidden sources)', async () => {
    for (const reason of ['notfound', 'network'] as const) {
      const { popover } = makeWithLearners({ entry: null, reason });
      await popover.openFor(null, 'observe');
      await vi.waitFor(() => {
        expect(popover._card.querySelector('.learners')).toBeNull();
      });
      popover.close();
    }
  });

  it('a rejected key stays visible with its message', async () => {
    const { popover } = makeWithLearners({ entry: null, reason: 'rejected' });
    await popover.openFor(null, 'observe');
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.learners .state')?.textContent).toContain('key was rejected');
    });
    popover.close();
  });

  it('no key configured → no section and no fetch', async () => {
    const lookupLearners = vi.fn(async (): Promise<LearnersResult> => ({ entry: MW_ENTRY }));
    const popover = createPopover({
      lookup: async () => ({ entry: ENTRY, source: 'core' }),
      lookupLearners,
      hasLearnersKey: () => false,
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(null, 'observe');
    await new Promise((r) => setTimeout(r, 20));
    expect(popover._card.querySelector('.learners')).toBeNull();
    expect(lookupLearners).not.toHaveBeenCalled();
    popover.close();
  });

  it('no section when the entry already IS the learner answer (source mw)', async () => {
    const lookupLearners = vi.fn(async (): Promise<LearnersResult> => ({ entry: MW_ENTRY }));
    const popover = createPopover({
      lookup: async () => ({ entry: MW_ENTRY, source: 'mw' }),
      lookupLearners,
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(null, 'observe');
    await new Promise((r) => setTimeout(r, 20));
    expect(popover._card.querySelector('.learners')).toBeNull();
    expect(lookupLearners).not.toHaveBeenCalled();
    popover.close();
  });
});

describe('a form of another word says so (SBFP-016)', () => {
  const AFFLUENCE: DictionaryEntry = {
    lemma: 'affluence',
    phonetic: '/ˈæfluwəns/',
    senses: [
      {
        partOfSpeech: 'adjective',
        definition: 'having a large amount of money and owning many expensive things',
        example: 'an affluent country',
      },
    ],
    formOf: { of: 'affluent', label: 'noun [noncount] form of', phonetic: '/ˈæfluwənt/' },
  };
  const CORE_AFFLUENCE: DictionaryEntry = {
    lemma: 'affluence',
    senses: [{ partOfSpeech: 'noun', definition: 'an abundant amount of money' }],
  };

  it("Learner's section: the note sits between the word looked up and the parent's senses", async () => {
    const popover = createPopover({
      lookup: async () => ({ entry: CORE_AFFLUENCE, source: 'core' }),
      lookupLearners: async () => ({ entry: AFFLUENCE }),
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(null, 'affluence');
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.learners .form-of')).not.toBeNull();
    });
    const section = popover._card.querySelector('.learners') as HTMLElement;
    // order: header, the word looked up, the note, then the parent's senses
    expect([...section.children].map((n) => n.className)).toEqual([
      'learners-h',
      'learners-head',
      'form-of',
      'sense',
    ]);
    const head = section.querySelector('.learners-head') as HTMLElement;
    const note = section.querySelector('.form-of') as HTMLElement;
    const sense = section.querySelector('.sense') as HTMLElement;
    // The word looked up leads, with ITS pronunciation — not the parent's.
    expect(head.textContent).toBe('affluence/ˈæfluwəns/');
    expect((note.querySelector('b') as HTMLElement).textContent).toBe('affluent');
    expect(note.textContent).toBe('noun [noncount] form of affluent/ˈæfluwənt/');
    expect((sense.querySelector('.pos') as HTMLElement).textContent).toBe('adjective');
    popover.close();
  });

  it('the main card shows the same note when the chain itself answers from MW', async () => {
    const popover = createPopover({
      lookup: async () => ({ entry: AFFLUENCE, source: 'mw' }),
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(null, 'affluence');
    const classes = [...popover._card.children].map((n) => n.className);
    expect(classes.slice(0, 3)).toEqual(['head', 'form-of', 'sense']);
    expect(popover._card.querySelector('.head .lemma')?.textContent).toBe('affluence');
    expect(popover._card.querySelector('.form-of')?.textContent).toContain('affluent');
    popover.close();
  });

  it('no note for a word that is its own headword', async () => {
    const popover = createPopover({
      lookup: async () => ({ entry: CORE_AFFLUENCE, source: 'core' }),
      lookupLearners: async () => ({ entry: { lemma: 'affluent', phonetic: '/ˈæfluwənt/', senses: AFFLUENCE.senses } }),
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(null, 'affluent');
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.learners .def')).not.toBeNull();
    });
    expect(popover._card.querySelector('.form-of')).toBeNull();
    popover.close();
  });
});

describe('popover layout modes (SIP-016)', () => {
  const SENSES_ENTRY: DictionaryEntry = {
    lemma: 'observe',
    senses: [
      {
        partOfSpeech: 'verb',
        definition: 'discover or determine the existence of something',
        example: 'she observed a change',
      },
    ],
  };

  it('cozy (default): POS chip, definition paragraph, example paragraph separate', async () => {
    const popover = createPopover({
      lookup: async () => ({ entry: SENSES_ENTRY, source: 'core' }),
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(null, 'observe');
    const sense = popover._card.querySelector('.sense') as HTMLElement;
    expect(sense.querySelector('.pos')?.textContent).toBe('verb');
    expect(popover._card.querySelector('.def')?.textContent).toContain('discover or determine');
    expect(popover._card.querySelector('.ex')?.textContent).toContain('she observed a change');
    expect(popover._card.querySelector('.ex-inline')).toBeNull();
    expect(popover._card.classList.contains('compact')).toBe(false);
    popover.close();
  });

  it('compact: POS inline in the definition paragraph, example joined with an em dash', async () => {
    const popover = createPopover({
      lookup: async () => ({ entry: SENSES_ENTRY, source: 'core' }),
      vocab: createVocabStore(fakeStorage()),
    });
    popover.setLayout('compact');
    await popover.openFor(null, 'observe');
    expect(popover._card.classList.contains('compact')).toBe(true);
    const para = popover._card.querySelector('.def') as HTMLElement;
    expect(para.querySelector('.pos')?.textContent).toBe('verb'); // inline POS
    expect(para.textContent).toContain('discover or determine');
    expect(para.textContent).toContain('.');
    expect(para.querySelector('.ex-inline')?.textContent).toContain('she observed a change');
    expect(popover._card.querySelector('.sense > .ex')).toBeNull(); // no separate example paragraph
    popover.close();
  });

  it('compact also applies to the Learner\u2019s section senses', async () => {
    const mw: DictionaryEntry = {
      lemma: 'observe',
      senses: [{ partOfSpeech: 'verb', definition: 'to watch and listen carefully', example: 'Observe what happens.' }],
    };
    const popover = createPopover({
      lookup: async () => ({ entry: SENSES_ENTRY, source: 'core' }),
      lookupLearners: async () => ({ entry: mw }),
      vocab: createVocabStore(fakeStorage()),
    });
    popover.setLayout('compact');
    await popover.openFor(null, 'observe');
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.learners .def .ex-inline')?.textContent).toContain('Observe what happens.');
    });
    popover.close();
  });

  it('setLayout affects the next render, not the open card', async () => {
    const popover = createPopover({
      lookup: async () => ({ entry: SENSES_ENTRY, source: 'core' }),
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(null, 'observe');
    popover.setLayout('compact');
    expect(popover._card.classList.contains('compact')).toBe(false); // still cozy
    await popover.openFor(null, 'observe');
    expect(popover._card.classList.contains('compact')).toBe(true);
    popover.close();
  });
});

describe('compact separator + popover themes (SIP-017)', () => {
  function openWith(sense: { definition: string; example?: string; partOfSpeech?: string }) {
    const entry: DictionaryEntry = { lemma: 'w', senses: [sense] };
    const popover = createPopover({
      lookup: async () => ({ entry, source: 'core' }),
      vocab: createVocabStore(fakeStorage()),
    });
    popover.setLayout('compact');
    return popover.openFor(null, 'w').then(() => popover);
  }

  it('adds a period after a bare definition, never after a sentence', async () => {
    const p1 = await openWith({ definition: 'to watch carefully', example: 'Observe it.' });
    expect(p1._card.querySelector('.def')?.textContent).toContain('carefully. ');
    p1.close();

    const p2 = await openWith({ definition: 'to watch carefully.', example: 'Observe it.' });
    const t = p2._card.querySelector('.def')?.textContent ?? '';
    expect(t).toContain('carefully. ');
    expect(t).not.toContain('carefully.. ');
    p2.close();
  });

  it('normalizes WordNet trailing semicolons before adding the period', async () => {
    const p = await openWith({ definition: 'the state or fact of existing;', example: 'It exists.' });
    const t = p._card.querySelector('.def')?.textContent ?? '';
    expect(t).toContain('existing. ');
    expect(t).not.toContain(';');
    p.close();
  });

  it('setTheme flips the card attribute live, including on an open popover', async () => {
    const popover = await openWith({ definition: 'to watch' });
    expect(popover._card.dataset.theme).toBeUndefined(); // light = no attribute
    popover.setTheme('sepia');
    expect(popover._card.dataset.theme).toBe('sepia');
    popover.setTheme('system');
    expect(popover._card.dataset.theme).toBe('system');
    popover.setTheme('light');
    expect(popover._card.dataset.theme).toBeUndefined();
    popover.close();
  });
});

describe('pronunciation audio buttons (SIP-018)', () => {
  const AUDIO_ENTRY: DictionaryEntry = {
    lemma: 'hello',
    phonetic: '/həˈloʊ/',
    senses: [{ partOfSpeech: 'verb', definition: 'to greet' }],
    audio: [
      'https://media.merriam-webster.com/soundc11/h/hello001.wav',
      'https://ssl.gstatic.com/dictionary/static/sounds/20200429/hello--_gb_1.mp3',
    ],
  };

  it('always shows the accent: US for MW/unknown, UK for uk/gb URLs (SBFP-014)', async () => {
    const popover = createPopover({
      lookup: async () => ({ entry: AUDIO_ENTRY, source: 'api' }),
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(null, 'hello');
    const labels = [...popover._card.querySelectorAll('.head .audio-btn')].map((b) => b.textContent);
    expect(labels).toEqual(['🔊 US', '🔊 UK']);
    popover.close();

    const bare = createPopover({
      lookup: async () => ({ entry: ENTRY, source: 'core' }), // no audio field
      vocab: createVocabStore(fakeStorage()),
    });
    await bare.openFor(null, 'observe');
    expect(bare._card.querySelector('.audio-btn')).toBeNull();
    bare.close();
  });

  it('clicking plays via a media element and stops the previous one', async () => {
    const played: string[] = [];
    const pauses: string[] = [];
    class FakeAudio {
      url: string;
      constructor(url: string) {
        this.url = url;
      }
      play() {
        played.push(this.url);
        return Promise.resolve();
      }
      pause() {
        pauses.push(this.url);
      }
      addEventListener() {}
    }
    const origAudio = (globalThis as { Audio?: unknown }).Audio;
    (globalThis as { Audio?: unknown }).Audio = FakeAudio;
    try {
      const popover = createPopover({
        lookup: async () => ({ entry: AUDIO_ENTRY, source: 'api' }),
        vocab: createVocabStore(fakeStorage()),
      });
      await popover.openFor(null, 'hello');
      const buttons = [...popover._card.querySelectorAll<HTMLButtonElement>('.head .audio-btn')];
      const urls = AUDIO_ENTRY.audio ?? [];
      buttons[0]?.click();
      buttons[1]?.click(); // second click pauses the first
      expect(played).toEqual(urls);
      expect(pauses).toEqual([urls[0]]);
      popover.close();
    } finally {
      (globalThis as { Audio?: unknown }).Audio = origAudio;
    }
  });
});

describe('"Phrases with this word" row (SIP-020)', () => {
  const CORE_SHAKE: DictionaryEntry = {
    lemma: 'shake',
    senses: [{ partOfSpeech: 'verb', definition: 'move or cause to move back and forth' }],
    synonyms: ['agitate'],
  };
  const SHAKE_MW: DictionaryEntry = {
    lemma: 'shake',
    phonetic: '/ˈʃeɪk/',
    senses: [{ partOfSpeech: 'verb', definition: 'to move sometimes violently back and forth', example: 'Shake the salad dressing well.' }],
    phrases: ['shake down', 'shake up'],
  };
  const SHAKE_UP_DEV: DictionaryEntry = {
    lemma: 'shake up',
    senses: [{ partOfSpeech: 'verb', definition: 'To agitate by shaking.' }],
  };
  const SHAKE_UP_MW: DictionaryEntry = {
    lemma: 'shake up',
    senses: [
      {
        definition: 'to make many changes in (something, such as a company or organization)',
        example: 'The coach shook things up by hiring new assistants.',
      },
    ],
  };
  type Result = { entry: DictionaryEntry | null; reason?: 'notfound' | 'rejected' | 'nokey' | 'network' };

  function make(chain: Record<string, DictionaryEntry>, learners: Record<string, DictionaryEntry>, withKey = true) {
    const lookup = vi.fn(async (word: string) => ({ entry: chain[word] ?? null, source: 'core' }));
    const lookupLearners = vi.fn(
      async (word: string): Promise<Result> => ({ entry: learners[word] ?? null, reason: 'notfound' }),
    );
    const popover = createPopover({
      lookup,
      lookupLearners,
      hasLearnersKey: () => withKey,
      vocab: createVocabStore(fakeStorage()),
    });
    return { popover, lookup, lookupLearners };
  }
  const words = (popover: ReturnType<typeof createPopover>, scope: string) =>
    [...popover._card.querySelectorAll<HTMLButtonElement>(`${scope} .phr-w`)].map((w) => w.textContent);

  it("closes the Learner's section; a tap opens the phrase stacked and Back restores the row", async () => {
    const { popover, lookup } = make(
      { shake: CORE_SHAKE, 'shake up': SHAKE_UP_DEV },
      { shake: SHAKE_MW, 'shake up': SHAKE_UP_MW },
    );
    await popover.openFor(null, 'shake');
    await vi.waitFor(() => {
      expect(words(popover, '.learners')).toEqual(['shake down', 'shake up']);
    });
    const section = popover._card.querySelector('.learners') as HTMLElement;
    // The row is the section's last child — after its own senses — and the card has only one.
    expect([...section.children].at(-1)?.className).toBe('phr');
    expect(section.querySelector('.phr-h')?.textContent).toBe('Phrases with shake');
    expect(popover._card.querySelectorAll('.phr')).toHaveLength(1);
    expect(popover._card.querySelector('.syn-h')?.textContent).toBe('Synonyms'); // the synonyms row is unchanged

    (section.querySelectorAll<HTMLButtonElement>('.phr-w')[1] as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.learners .def')?.textContent).toContain('make many changes');
    });
    expect(lookup).toHaveBeenCalledWith('shake up');
    expect(popover._card.querySelector('.head .lemma')?.textContent).toBe('shake up');
    expect(popover._card.querySelector('.back')).not.toBeNull();
    expect(popover._card.querySelector('.phr')).toBeNull(); // a phrase's own card has no row

    (popover._card.querySelector('.back') as HTMLElement).click();
    await vi.waitFor(() => {
      expect(words(popover, '.learners')).toEqual(['shake down', 'shake up']);
    });
    expect(popover._card.querySelector('.head .lemma')?.textContent).toBe('shake');
    popover.close();
  });

  it('shows a slash phrase as printed and taps it as its first form', async () => {
    const { popover, lookup } = make(
      { act: { lemma: 'act', senses: [{ partOfSpeech: 'verb', definition: 'perform an action' }] } },
      { act: { lemma: 'act', senses: [], phrases: ['act on/upon', 'act out'] } },
    );
    await popover.openFor(null, 'act');
    await vi.waitFor(() => {
      expect(words(popover, '.learners')).toEqual(['act on/upon', 'act out']);
    });
    (popover._card.querySelector('.learners .phr-w') as HTMLElement).click();
    await vi.waitFor(() => {
      expect(lookup).toHaveBeenCalledWith('act on');
    });
    popover.close();
  });

  it('names the parent for a word that is a form of another (SBFP-016)', async () => {
    const { popover } = make(
      { shook: { lemma: 'shook', senses: [] } },
      {
        shook: {
          lemma: 'shook',
          senses: SHAKE_MW.senses,
          formOf: { of: 'shake', label: 'past tense form of' },
          phrases: ['shake up'],
        },
      },
    );
    await popover.openFor(null, 'shook');
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.learners .phr-h')).not.toBeNull();
    });
    expect(popover._card.querySelector('.learners .phr-h')?.textContent).toBe('Phrases with shake');
    popover.close();
  });

  it('no row without phrases, and none without a key', async () => {
    const bare = make(
      { shake: CORE_SHAKE },
      { shake: { lemma: 'shake', senses: SHAKE_MW.senses } },
    );
    await bare.popover.openFor(null, 'shake');
    await vi.waitFor(() => {
      expect(bare.popover._card.querySelector('.learners .def')).not.toBeNull();
    });
    expect(bare.popover._card.querySelector('.phr')).toBeNull();
    bare.popover.close();

    const noKey = make({ shake: CORE_SHAKE }, { shake: SHAKE_MW }, false);
    await noKey.popover.openFor(null, 'shake');
    await new Promise((r) => setTimeout(r, 20));
    expect(noKey.lookupLearners).not.toHaveBeenCalled();
    expect(noKey.popover._card.querySelector('.phr')).toBeNull();
    noKey.popover.close();
  });

  it('the main card carries the row when the chain itself answered from Merriam-Webster', async () => {
    const entry: DictionaryEntry = { ...SHAKE_MW, synonyms: ['agitate'] };
    const lookupLearners = vi.fn(async (): Promise<Result> => ({ entry }));
    const popover = createPopover({ lookup: async () => ({ entry, source: 'mw' }), lookupLearners, vocab: createVocabStore(fakeStorage()) });
    await popover.openFor(null, 'shake');
    // after the senses, before the synonyms
    expect([...popover._card.children].map((n) => n.className).slice(0, 4)).toEqual(['head', 'sense', 'phr', 'syn']);
    expect(lookupLearners).not.toHaveBeenCalled();
    popover.close();
  });

  it('a cached Merriam-Webster entry with a key configured keeps the row in the Learner’s section alone', async () => {
    const popover = createPopover({
      lookup: async () => ({ entry: SHAKE_MW, source: 'cache' }),
      lookupLearners: async (): Promise<Result> => ({ entry: SHAKE_MW }),
      vocab: createVocabStore(fakeStorage()),
    });
    await popover.openFor(null, 'shake');
    await vi.waitFor(() => {
      expect(words(popover, '.learners')).toEqual(['shake down', 'shake up']);
    });
    expect(popover._card.querySelectorAll('.phr')).toHaveLength(1);
    popover.close();
  });
});

describe('recording a phrase does not record the word it was reached from (SBFP-017)', () => {
  const SHAKE: DictionaryEntry = { lemma: 'shake', senses: [{ partOfSpeech: 'verb', definition: 'move back and forth' }] };
  const SHAKE_MW: DictionaryEntry = { lemma: 'shake', senses: [{ definition: 'to move violently' }], phrases: ['shake up'] };
  const SHAKE_UP: DictionaryEntry = {
    lemma: 'shake up',
    senses: [{ partOfSpeech: 'verb', definition: 'To agitate by shaking.' }],
    synonyms: ['agitate'],
  };
  const SHAKE_UP_MW: DictionaryEntry = { lemma: 'shake up', senses: [{ definition: 'to make many changes in (something)' }] };
  const AGITATE: DictionaryEntry = { lemma: 'agitate', senses: [{ partOfSpeech: 'verb', definition: 'to shake' }] };
  const SENTENCE = 'Maybe I needed to shake something up in my life.';
  const FORMS: Record<string, string> = { shook: 'shake', shaking: 'shake', shakes: 'shake' };

  /** The report's sentence, with "shake" as the page word the popover is anchored to. */
  function make(sentenceHtml = `<p>Maybe I needed to <span class="iw-word" data-lemma="shake">shake</span> something up in my life. It was time.</p>`) {
    document.body.innerHTML = sentenceHtml;
    const span = document.querySelector('span.iw-word') as HTMLElement;
    const vocab = createVocabStore(fakeStorage());
    const chain: Record<string, DictionaryEntry> = { shake: SHAKE, 'shake up': SHAKE_UP, agitate: AGITATE };
    const learners: Record<string, DictionaryEntry> = { shake: SHAKE_MW, 'shake up': SHAKE_UP_MW };
    const popover = createPopover({
      lookup: async (word: string) => ({ entry: chain[word] ?? null, source: 'core' }),
      lookupLearners: async (word: string) => ({ entry: learners[word] ?? null, reason: 'notfound' as const }),
      vocab,
      isWordForm: (lemma, token) => (FORMS[token.toLowerCase()] ?? token.toLowerCase()) === lemma,
    });
    const tapPhrase = async () => {
      await popover.openFor(span, 'shake', 'shake');
      await vi.waitFor(() => {
        expect(popover._card.querySelector('.learners .phr-w')).not.toBeNull();
      });
      (popover._card.querySelector('.learners .phr-w') as HTMLElement).click();
      await vi.waitFor(() => {
        expect(popover._card.querySelector('.learners .def')?.textContent).toContain('many changes');
      });
    };
    const clickPlus = () => (popover._card.querySelector('.head .add') as HTMLElement).click();
    const keys = async () => Object.keys(await vocab.all()).sort();
    return { popover, vocab, tapPhrase, clickPlus, keys };
  }

  it('"+": the example goes to the phrase, and the word’s lookup-made Unknown flag is dropped', async () => {
    const { popover, vocab, tapPhrase, clickPlus, keys } = make();
    await tapPhrase();
    // Opening "shake" flagged it Unknown — the lookup rule (ADR-0003).
    expect((await vocab.getEntry('shake'))?.status).toBe('unknown');

    clickPlus();
    await vi.waitFor(async () => {
      await expect(keys()).resolves.not.toContain('shake');
    });
    expect(await keys()).toEqual(['shake up']);
    expect((await vocab.getEntry('shake up'))?.examples?.[0]?.text).toBe(SENTENCE);

    // The card underneath no longer claims a status for the word.
    (popover._card.querySelector('.back') as HTMLElement).click();
    expect(popover._card.querySelector('.head .lemma')?.textContent).toBe('shake');
    expect(popover._card.querySelector('.status-row button.active')).toBeNull();
    expect(popover._card.querySelector('.met')).toBeNull();
    popover.close();
  });

  it('a word the learner classified themselves is kept', async () => {
    const { popover, vocab, tapPhrase, clickPlus } = make();
    await vocab.setStatus('shake', 'unknown'); // their own click, another day
    await tapPhrase();
    clickPlus();
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.met')).not.toBeNull();
    });
    expect((await vocab.getEntry('shake'))?.status).toBe('unknown');
    popover.close();
  });

  it('a word with a recorded example is kept', async () => {
    const { popover, vocab, tapPhrase, clickPlus } = make();
    await vocab.addExample('shake', { text: 'Shake the bottle first.', url: '' });
    await tapPhrase();
    clickPlus();
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.met')).not.toBeNull();
    });
    expect((await vocab.getEntry('shake'))?.examples).toHaveLength(1);
    popover.close();
  });

  it('looking at the phrase without recording it changes nothing', async () => {
    const { popover, vocab, tapPhrase } = make();
    await tapPhrase();
    expect((await vocab.getEntry('shake'))?.status).toBe('unknown');
    popover.close();
  });

  it('a status click on the phrase drops the flag too', async () => {
    const { popover, vocab, tapPhrase, keys } = make();
    await tapPhrase();
    (popover._card.querySelector<HTMLButtonElement>('button[data-status="learning"]') as HTMLButtonElement).click();
    await vi.waitFor(async () => {
      await expect(keys()).resolves.toEqual(['shake up']);
    });
    expect((await vocab.getEntry('shake up'))?.status).toBe('learning');
    popover.close();
  });

  it('only while the phrase is the card: a further lookup from it does not drop the word', async () => {
    const { popover, vocab, tapPhrase, clickPlus } = make();
    await tapPhrase();
    (popover._card.querySelector('.syn-w') as HTMLElement).click(); // the phrase’s synonym "agitate"
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.head .lemma')?.textContent).toBe('agitate');
    });
    clickPlus();
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.met')).not.toBeNull();
    });
    expect((await vocab.getEntry('agitate'))?.examples).toHaveLength(1);
    expect((await vocab.getEntry('shake'))?.status).toBe('unknown');
    popover.close();
  });

  it('Recently met marks each word of the phrase in the recorded sentence, inflected forms included', async () => {
    const { popover, tapPhrase, clickPlus } = make(
      '<p>The coach <span class="iw-word" data-lemma="shake">shook</span> things up by hiring new assistants. More.</p>',
    );
    await tapPhrase();
    clickPlus();
    await vi.waitFor(() => {
      expect(popover._card.querySelector('.met mark')).not.toBeNull();
    });
    expect(popover._card.querySelector('.met .ex')?.textContent).toBe(
      '“The coach shook things up by hiring new assistants.”',
    );
    expect([...popover._card.querySelectorAll('.met mark')].map((m) => m.textContent)).toEqual(['shook', 'up']);
    popover.close();
  });
});
