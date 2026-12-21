import { describe, expect, it } from 'vitest';
import {
  cleanSynonyms,
  createDictionaryService,
  normalizeApiEntry,
  normalizeMwLearnersEntry,
  type CoreDictionary,
} from '../../src/background/dictionary';
import { DEFAULT_SETTINGS, type IwSettings } from '../../src/shared/types';

function fakeStorage() {
  const data = new Map<string, unknown>();
  return {
    async get(keys: string[]) {
      const out: Record<string, unknown> = {};
      for (const k of keys) if (data.has(k)) out[k] = data.get(k);
      return out;
    },
    async set(items: Record<string, unknown>) {
      for (const [k, v] of Object.entries(items)) data.set(k, v);
    },
    dump: () => data,
  };
}

const CORE: CoreDictionary = {
  study: { s: [['n', 'a detailed critical inspection']] },
  happy: {
    s: [['a', 'enjoying or showing joy'], ['adj2', 'well expressed']],
    syn: ['Felicitous', 'glad', 'glad', 'happy', 'x', 'well'],
  },
  shape: { s: [['n', 'the external form of something'], ['v', 'give form to']] },
  roughly: { s: [['r', 'about; approximately']] },
  rough: { s: [['a', 'having an uneven surface']] },
  market: { s: [['n', 'a place where goods are traded']] },
  hope: { s: [['v', 'expect and wish']] },
};

function apiResponse(lemma: string) {
  return [
    {
      word: lemma,
      phonetic: '/səˈlendɪpɪti/',
      phonetics: [{ text: '/səˈlendɪpɪti/' }, { text: '' }],
      meanings: [
        {
          partOfSpeech: 'noun',
          definitions: [
            { definition: 'good luck in making unexpected discoveries', example: 'a fortunate find' },
          ],
        },
      ],
    },
  ];
}

// The REAL Learner's JSON shape, per the official product page's sample
// (SBFP-013): `ipa` phonetics, senses as tagged tuples in def[].sseq[][],
// {it}/{bc} markup, hw with syllable asterisks, top-level shortdef.
const MW_LEARNERS_FIXTURE = [
  {
    meta: { id: 'qat', src: 'learners', stems: ['qat', 'qats'] },
    hwi: { hw: 'qat', prs: [{ ipa: 'ˈkɑːt', sound: { audio: 'qat0001' } }] },
    fl: 'noun',
    shortdef: ['a plant whose leaves are chewed as a stimulant'],
    def: [
      {
        sseq: [
          [
            [
              'sense',
              {
                sn: '1',
                dt: [
                  ['text', '{bc}a plant whose leaves are chewed {it}as a stimulant{/it}'],
                  ['vis', [{ t: 'The leaves of the {it}qat{/it} plant are chewed.' }]],
                ],
              },
            ],
            ['sen', { sn: '2' }], // truncated sense — no dt, must be skipped
            // pseq is a TUPLE inside the sequence, wrapping its own senses
            [
              'pseq',
              [
                [
                  'sense',
                  {
                    sn: '3a',
                    dt: [['text', '{bc}the leaves of this plant']],
                  },
                ],
              ],
            ],
          ],
        ],
      },
    ],
  },
];

function makeService(overrides: { settings?: IwSettings; mwKey?: string } = {}) {
  const storage = fakeStorage();
  const fetchCalls: string[] = [];
  const service = createDictionaryService({
    fetchImpl: (async (url: string) => {
      fetchCalls.push(url);
      if (url.includes('dictionaryapi.com') && url.includes('/qat')) {
        return { ok: true, status: 200, json: async () => MW_LEARNERS_FIXTURE };
      }
      if (url.endsWith('/serendipity')) {
        return { ok: true, status: 200, json: async () => apiResponse('serendipity') };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    }) as never,
    storage,
    loadCore: async () => CORE,
    getSettings: async () => overrides.settings ?? DEFAULT_SETTINGS,
    getMwKey: async () => overrides.mwKey ?? '',
  });
  return { service, storage, fetchCalls };
}

describe('dictionary service — lookup chain', () => {
  it('resolves bundled core words instantly without cache or network', async () => {
    const { service, storage, fetchCalls } = makeService();
    const result = await service.lookup('study');
    expect(result.source).toBe('core');
    expect(result.entry?.senses[0]?.definition).toBe('a detailed critical inspection');
    expect(result.entry?.senses[0]?.partOfSpeech).toBe('noun');
    expect(fetchCalls).toHaveLength(0);
    expect(storage.dump().size).toBe(0);
  });

  it('resolves surfaces against core headwords before the chain (bug-2026-11-11-003)', async () => {
    const { service, fetchCalls } = makeService();
    // Own-headword surfaces keep themselves — never a related word's entry.
    const roughly = await service.lookup('roughly');
    expect(roughly.source).toBe('core');
    expect(roughly.lemma).toBe('roughly');
    expect(roughly.entry?.senses[0]?.definition).toBe('about; approximately');
    // Possessive is not a headword → possessed noun's entry.
    const possessive = await service.lookup("market's");
    expect(possessive.source).toBe('core');
    expect(possessive.lemma).toBe('market');
    // Unlisted inflection → base headword's entry.
    const hoped = await service.lookup('hoped');
    expect(hoped.source).toBe('core');
    expect(hoped.lemma).toBe('hope');
    expect(hoped.entry?.senses[0]?.definition).toBe('expect and wish');
    // Inflections whose base is not in core stay themselves for the API.
    const embedding = await service.lookup('embedding');
    expect(embedding.source).toBe('none');
    expect(embedding.lemma).toBe('embedding');
    expect(fetchCalls.some((url) => url.endsWith('/embedding'))).toBe(true);
  });

  it('normalizes case and skips empty input', async () => {
    const { service } = makeService();
    expect((await service.lookup('Study')).source).toBe('core');
    expect((await service.lookup('  ')).source).toBe('none');
  });

  it('fetches the API for non-core words, then serves from cache', async () => {
    const { service, fetchCalls } = makeService();
    const first = await service.lookup('serendipity');
    expect(first.source).toBe('api');
    expect(first.entry?.phonetic).toBe('/səˈlendɪpɪti/');
    expect(first.entry?.senses[0]?.example).toBe('a fortunate find');
    expect(fetchCalls).toHaveLength(1);

    const second = await service.lookup('serendipity');
    expect(second.source).toBe('cache');
    expect(second.entry?.lemma).toBe('serendipity');
    expect(fetchCalls).toHaveLength(1); // no refetch
  });

  it('negative-caches 404s so unknown words never hit the network twice', async () => {
    const { service, fetchCalls } = makeService();
    expect((await service.lookup('zzzqqq')).source).toBe('none');
    expect((await service.lookup('zzzqqq')).source).toBe('none');
    expect(fetchCalls).toHaveLength(1);
  });

  it('does not go online when onlineFallback is disabled', async () => {
    const { service, fetchCalls } = makeService({ settings: { ...DEFAULT_SETTINGS, onlineFallback: false } });
    expect((await service.lookup('serendipity')).source).toBe('none');
    expect(fetchCalls).toHaveLength(0);
  });

  it('network errors return none without negative caching', async () => {
    const storage = fakeStorage();
    const service = createDictionaryService({
      fetchImpl: (async () => {
        throw new Error('offline');
      }) as never,
      storage,
      loadCore: async () => null, // no core at all
      getSettings: async () => DEFAULT_SETTINGS,
    getMwKey: async () => '',
    });
    expect((await service.lookup('serendipity')).source).toBe('none');
    expect((await service.lookup('serendipity')).source).toBe('none');
    expect(storage.dump().size).toBe(0); // nothing cached
  });

  it('retries a failed core load on the next lookup instead of caching it (bug-2026-11-11-006)', async () => {
    let attempts = 0;
    const service = createDictionaryService({
      fetchImpl: (async (url: string) => {
        return { ok: false, status: 404, json: async () => ({}) };
      }) as never,
      storage: fakeStorage(),
      loadCore: async () => {
        attempts += 1;
        if (attempts === 1) throw new TypeError('Failed to fetch');
        return CORE;
      },
      getSettings: async () => ({ ...DEFAULT_SETTINGS, onlineFallback: false }),
    getMwKey: async () => '',
    });

    // First lookup: core load fails transiently → degrades (offline → none)…
    const degraded = await service.lookup('study');
    expect(degraded.source).toBe('none');
    expect(attempts).toBe(1);

    // …but the failure is not cached: the next lookup retries and recovers.
    const recovered = await service.lookup('study');
    expect(recovered.source).toBe('core');
    expect(recovered.lemma).toBe('study');
    expect(attempts).toBe(2);
  });

  it('survives a missing core dictionary (online-only degradation)', async () => {
    const { service } = makeService();
    const custom = createDictionaryService({
      fetchImpl: (async (_url: string) => ({ ok: false, status: 404, json: async () => ({}) })) as never,
      storage: fakeStorage(),
      loadCore: async () => null,
      getSettings: async () => DEFAULT_SETTINGS,
    getMwKey: async () => '',
    });
    expect((await custom.lookup('study')).source).toBe('none');
    expect((await service.lookup('study')).source).toBe('core'); // sanity
  });
});

describe('dictionary cache — LRU pruning', () => {
  it('prunes oldest entries when the cap is exceeded', async () => {
    const storage = fakeStorage();
    const service = createDictionaryService({
      fetchImpl: (async () => ({ ok: false, status: 404, json: async () => ({}) })) as never,
      storage,
      loadCore: async () => null,
      getSettings: async () => DEFAULT_SETTINGS,
    getMwKey: async () => '',
    });
    for (let i = 0; i < 2_050; i++) {
      await service.lookup(`w${i}q`); // 404 → negative cache entries
    }
    const cache = storage.dump().get('iw:dictCache6') as Record<string, unknown>;
    expect(Object.keys(cache).length).toBe(1_650); // 2050 − 400 pruned
    expect(cache['w0q']).toBeUndefined(); // oldest gone
    expect(cache['w2049q']).toBeDefined(); // newest kept
  });
});

describe('normalizeApiEntry', () => {
  it('caps senses at 3 and prefers definitions with examples', () => {
    const entry = normalizeApiEntry('word', [
      {
        word: 'word',
        meanings: [1, 2, 3, 4].map((i) => ({
          partOfSpeech: i === 1 ? 'noun' : 'verb',
          definitions: [{ definition: `sense ${i}`, example: i === 2 ? 'an example' : undefined }],
        })),
      },
    ]);
    expect(entry?.senses).toHaveLength(3);
    expect(entry?.senses[1]?.example).toBe('an example');
  });

  it('returns null for empty or malformed bodies', () => {
    expect(normalizeApiEntry('x', [])).toBeNull();
    expect(normalizeApiEntry('x', [{ word: 'x' }])).toBeNull();
    expect(normalizeApiEntry('x', [{ word: 'x', meanings: [{ definitions: [] }] }])).toBeNull();
  });

  it('a phrase keeps definitions up to the cap — all its senses sit under one part of speech (SIP-020)', () => {
    // Recorded live, 2026-12-21: GET https://api.dictionaryapi.dev/api/v2/entries/en/shake%20up
    const body = [
      {
        word: 'shake up',
        phonetics: [],
        meanings: [
          {
            partOfSpeech: 'verb',
            definitions: [
              {
                definition: 'To agitate by shaking.',
                synonyms: [],
                antonyms: [],
                example: 'If you shake up a can of cola and then open, you get an explosion.',
              },
              { definition: 'To restore to its original shape by shaking.', synonyms: [], antonyms: [] },
              {
                definition: 'To upset or distress (a person).',
                synonyms: [],
                antonyms: [],
                example: 'Seeing the car accident really shook her up.',
              },
              {
                definition: 'To reorganize, to make reforms in.',
                synonyms: [],
                antonyms: [],
                example: 'The new boss is going to shake things up, so be aware.',
              },
            ],
            synonyms: [],
            antonyms: [],
          },
        ],
        license: { name: 'CC BY-SA 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0' },
        sourceUrls: ['https://en.wiktionary.org/wiki/shake%20up'],
      },
    ];
    const entry = normalizeApiEntry('shake up', body);
    expect(entry?.senses.map((s) => s.definition)).toEqual([
      'To agitate by shaking.',
      'To restore to its original shape by shaking.',
      'To upset or distress (a person).', // the cap — the fourth sense is not reached
    ]);
    expect(entry?.senses.every((s) => s.partOfSpeech === 'verb')).toBe(true);
    // A word keeps its first definition per part of speech, as before.
    expect(normalizeApiEntry('shake', body)?.senses.map((s) => s.definition)).toEqual(['To agitate by shaking.']);
  });
});

describe('synonyms (SIP-005)', () => {
  it('core entries carry cleaned same-synset words', async () => {
    const { service } = makeService();
    const result = await service.lookup('happy');
    expect(result.source).toBe('core');
    // lowercased, deduped, headword and single letters dropped
    expect(result.entry?.synonyms).toEqual(['felicitous', 'glad', 'well']);
  });

  it('entries without syn data simply have no synonyms', async () => {
    const { service } = makeService();
    expect((await service.lookup('study')).entry?.synonyms).toBeUndefined();
  });

  it('normalizes API synonyms from meanings and definitions', () => {
    const entry = normalizeApiEntry('serendipity', [
      {
        word: 'serendipity',
        meanings: [
          {
            partOfSpeech: 'noun',
            synonyms: ['lucky strike', 'fluke'],
            definitions: [
              { definition: 'good luck in discovery', synonyms: ['serendipity', 'FLUKE', 'chance'] },
            ],
          },
        ],
      },
    ]);
    // multiword dropped, case folded, deduped, headword excluded
    expect(entry?.synonyms).toEqual(['fluke', 'chance']);
  });

  it('cleanSynonyms caps at 8', () => {
    const words = Array.from({ length: 12 }, (_, i) => `w${'abcdefghijkl'[i]}${'mnopqrstuvwxyz'[i]}`);
    expect(words).toHaveLength(12); // e.g. wam, wbn … letter-only, all valid
    expect(cleanSynonyms(words, 'lemma')).toHaveLength(8);
    expect(cleanSynonyms('not-an-array' as never, 'lemma')).toEqual([]);
  });
});

describe("Merriam-Webster Learner's tier (SIP-012)", () => {
  it('normalizes the REAL shape (SBFP-012): sseq tuples, pseq, markup, sen skipped', () => {
    const entry = normalizeMwLearnersEntry('qat', MW_LEARNERS_FIXTURE);
    expect(entry?.lemma).toBe('qat');
    expect(entry?.phonetic).toBe('/ˈkɑːt/');
    expect(entry?.senses).toHaveLength(2); // sense + pseq-wrapped sense; sen skipped
    expect(entry?.senses[0]?.partOfSpeech).toBe('noun'); // from top-level fl
    expect(entry?.senses[0]?.definition).toBe('a plant whose leaves are chewed as a stimulant');
    expect(entry?.senses[0]?.example).toBe('The leaves of the qat plant are chewed.');
    expect(entry?.senses[1]?.definition).toBe('the leaves of this plant');
  });

  it('returns null for empty or malformed bodies, and for suggestion arrays', () => {
    expect(normalizeMwLearnersEntry('x', [])).toBeNull();
    expect(normalizeMwLearnersEntry('x', [{ meta: { id: 'x' } }])).toBeNull();
    // MW suggests similar words as a plain string array — not an entry.
    expect(normalizeMwLearnersEntry('x', ['qat', 'quad'])).toBeNull();
  });

  it('answers last: only after core miss, cache miss, and dev miss', async () => {
    const { service, storage, fetchCalls } = makeService({ mwKey: 'test-key' });
    const result = await service.lookup('qat');
    expect(fetchCalls.some((u) => u.includes('dictionaryapi.dev'))).toBe(true);
    // SBFP-013: the exact documented host — api.dictionaryapi.com (no www)
    // silently never answers, so pin the full prefix.
    expect(
      fetchCalls.some((u) =>
        u.startsWith('https://www.dictionaryapi.com/api/v3/references/learners/json/') &&
        u.includes('key=test-key'),
      ),
    ).toBe(true);
    expect(result.source).toBe('mw');
    // Cached: the second lookup makes no network calls at all.
    const again = await service.lookup('qat');
    expect(again.source).toBe('cache');
    expect(fetchCalls.filter((u) => u.includes('dictionaryapi.com'))).toHaveLength(1);
    expect(storage.dump().size).toBeGreaterThan(0);
  });

  it('never contacts MW without a key', async () => {
    const { service, fetchCalls } = makeService();
    await service.lookup('qat'); // core miss → dev 404 → no key → none
    expect(fetchCalls.some((u) => u.includes('dictionaryapi.com'))).toBe(false);
  });

  it('a MW 404 ends the chain as none', async () => {
    const { service } = makeService({ mwKey: 'test-key' });
    const result = await service.lookup('zzzznope');
    expect(result.source).toBe('none');
    expect(result.entry).toBeNull();
  });
});

describe("on-demand lookupLearners (SIP-013)", () => {
  it('answers from the mw: namespace cache without refetching', async () => {
    const { service, fetchCalls } = makeService({ mwKey: 'k' });
    const first = await service.lookupLearners('qat');
    expect(first.entry?.senses[0]?.definition).toContain('stimulant');
    const second = await service.lookupLearners('qat');
    expect(second.entry).not.toBeNull();
    expect(fetchCalls.filter((u) => u.includes('dictionaryapi.com'))).toHaveLength(1);
  });

  it('does not pollute the automatic chain cache', async () => {
    const { service } = makeService({ mwKey: 'k' });
    await service.lookupLearners('qat'); // caches under mw:qat
    // The plain chain for qat: core miss → dev 404 → MW tier (chain path,
    // own cache key) → answers 'mw' via a second network call.
    const chain = await service.lookup('qat');
    expect(chain.source).toBe('mw');
  });

  it('a network failure reports network and is never negative-cached (SBFP-012)', async () => {
    const storage = fakeStorage();
    let down = true;
    const service = createDictionaryService({
      fetchImpl: (async () => {
        if (down) throw new Error('offline');
        return { ok: false, status: 404, json: async () => ({}) };
      }) as never,
      storage,
      loadCore: async () => null,
      getSettings: async () => DEFAULT_SETTINGS,
      getMwKey: async () => 'k',
    });
    expect((await service.lookupLearners('qat')).reason).toBe('network');
    // Recovery: once the network is back, the same word fetches afresh.
    down = false;
    expect((await service.lookupLearners('qat')).reason).toBe('notfound');
  });

  it('404 → notfound; 403 → rejected; no key → nokey without fetching', async () => {
    const { service, fetchCalls } = makeService({ mwKey: 'k' });
    expect((await service.lookupLearners('zzzznope')).reason).toBe('notfound');

    const rejected = makeService({ mwKey: 'k' });
    rejected.service = createDictionaryService({
      fetchImpl: (async (url: string) => {
        if (url.includes('dictionaryapi.com')) {
          return { ok: false, status: 403, json: async () => ({}) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }) as never,
      storage: fakeStorage(),
      loadCore: async () => null,
      getSettings: async () => DEFAULT_SETTINGS,
      getMwKey: async () => 'k',
    });
    expect((await rejected.service.lookupLearners('qat')).reason).toBe('rejected');

    const nokey = makeService();
    expect((await nokey.service.lookupLearners('qat')).reason).toBe('nokey');
    expect(fetchCalls.filter((u) => u.includes('dictionaryapi.com')).length).toBeLessThan(3);
  });
});

describe('pronunciation audio (SIP-018)', () => {
  it('builds MW audio URLs per the documented subdirectory rules', async () => {
    const { mwAudioUrl, normalizeMwLearnersEntry } = await import('../../src/background/dictionary');
    expect(mwAudioUrl('apple001')).toBe('https://media.merriam-webster.com/soundc11/a/apple001.wav');
    expect(mwAudioUrl('bixobject')).toBe('https://media.merriam-webster.com/soundc11/bix/bixobject.wav');
    expect(mwAudioUrl('gg object')).toBe('https://media.merriam-webster.com/soundc11/gg/gg%20object.wav');
    expect(mwAudioUrl('00clock')).toBe('https://media.merriam-webster.com/soundc11/number/00clock.wav');

    const entry = normalizeMwLearnersEntry('qat', [
      { ...MW_LEARNERS_FIXTURE[0], hwi: { hw: 'qat', prs: [{ ipa: 'ˈkɑːt', sound: { audio: 'qat0001' } }] } },
    ]);
    expect(entry?.audio).toEqual(['https://media.merriam-webster.com/soundc11/q/qat0001.wav']);
  });

  it('collects documented gstatic audio (normalized); dead self-hosted paths filtered (SBFP-014)', () => {
    // The documented response format (dictionaryapi.dev homepage example).
    const entry = normalizeApiEntry('hello', [
      {
        word: 'hello',
        phonetics: [
          { text: 'həˈləʊ', audio: '//ssl.gstatic.com/dictionary/static/sounds/20200429/hello--_gb_1.mp3' },
          { text: 'hɛˈləʊ' },
        ],
        meanings: [{ partOfSpeech: 'exclamation', definitions: [{ definition: 'used as a greeting' }] }],
      },
      {
        word: 'hello',
        phonetics: [
          // newer self-hosted URLs 404 (recorded) — must be dropped
          { audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/hello-au.mp3' },
          { audio: 'http://ssl.gstatic.com/dictionary/static/sounds/20200429/hello--_us_1.mp3' },
        ],
      },
    ]);
    expect(entry?.audio).toEqual([
      'https://ssl.gstatic.com/dictionary/static/sounds/20200429/hello--_us_1.mp3', // http upgraded, US first
      'https://ssl.gstatic.com/dictionary/static/sounds/20200429/hello--_gb_1.mp3', // protocol-relative normalized
    ]);
  });
});

describe("MW {bc} gloss separator (SBFP-015)", () => {
  // Recorded live response shape for "colleague" (2026-12-02):
  // text => "{bc}a person who works with you {bc}a fellow worker "
  const mwSense = (text: string, example?: string) => [
    {
      meta: { id: 'colleague', src: 'learners' },
      hwi: { hw: 'col*league', prs: [{ ipa: 'ˈkɑːˌliːɡ' }] },
      fl: 'noun',
      def: [
        {
          sseq: [
            [
              [
                'sense',
                {
                  dt: [
                    ['text', text],
                    ...(example ? [['vis', [{ t: example }]]] : []),
                  ],
                },
              ],
            ],
          ],
        },
      ],
    },
  ];

  it('renders the recorded colleague gloss with "; " between the glosses', () => {
    const entry = normalizeMwLearnersEntry(
      'colleague',
      mwSense('{bc}a person who works with you {bc}a fellow worker '),
    );
    expect(entry?.senses[0]?.definition).toBe('a person who works with you; a fellow worker');
  });

  it('a leading {bc} alone introduces the definition with no stray punctuation', () => {
    const entry = normalizeMwLearnersEntry(
      'apple',
      mwSense('{bc}a round fruit with red, yellow, or green skin'),
    );
    expect(entry?.senses[0]?.definition).toBe('a round fruit with red, yellow, or green skin');
    expect(entry?.senses[0]?.definition.startsWith(';')).toBe(false);
  });

  it('joins three glosses with "; " and keeps inline emphasis collapsed', () => {
    const entry = normalizeMwLearnersEntry(
      'colleague',
      mwSense('{bc}one {bc}two {bc}three {it}emphasized{/it} end'),
    );
    expect(entry?.senses[0]?.definition).toBe('one; two; three emphasized end');
  });

  it('cleans the example sentence too (inline {it} emphasis)', () => {
    const entry = normalizeMwLearnersEntry(
      'colleague',
      mwSense(
        '{bc}a person who works with you {bc}a fellow worker ',
        'A {it}colleague{/it} of mine will be speaking at the conference.',
      ),
    );
    expect(entry?.senses[0]?.example).toBe(
      'A colleague of mine will be speaking at the conference.',
    );
  });
});

describe('MW derived forms and run-ons (SBFP-016)', () => {
  // The Learner's product page's own sample response
  // (dictionaryapi.com/products/api-learners-dictionary): ipa phonetics,
  // `ins` inflection, one main sense, and a defined run-on in `dros`.
  const MW_APPLE_FIXTURE = [
    {
      meta: { id: 'apple', src: 'learners', stems: ['apple', 'apples', "the apple of someone's eye"] },
      hwi: { hw: 'ap*ple', prs: [{ ipa: 'ˈæpəl', sound: { audio: 'apple001' } }] },
      fl: 'noun',
      ins: [{ il: 'plural', if: 'ap*ples' }],
      def: [
        {
          sseq: [
            [
              [
                'sense',
                {
                  dt: [
                    ['text', '{bc}a round fruit with red, yellow, or green skin and firm white flesh '],
                    ['vis', [{ t: 'crisp juicy {it}apples{/it}' }]],
                  ],
                },
              ],
            ],
          ],
        },
      ],
      dros: [
        {
          drp: "the apple of someone's eye",
          def: [
            {
              sseq: [
                [
                  [
                    'sense',
                    {
                      dt: [
                        ['text', '{bc}a person or thing that someone loves very much '],
                        ['vis', [{ t: 'His daughter is {it}the apple of his eye{/it}.' }]],
                      ],
                    },
                  ],
                ],
              ],
            },
          ],
        },
      ],
    },
  ];

  // NOT a recorded payload. The shape follows the official JSON structure
  // reference — §2.1 meta.id/stems ("undefined entry words … Each stem
  // string is a valid search term that should match this entry"), §2.3 hwi,
  // §2.18 uros {ure, fl, prs}, §4.3 gram — and the content is the vendor's
  // own web entry for the reported word: britannica.com/dictionary/affluence
  // resolves to "affluent" ("1 ENTRIES FOUND") and lists "— affluence
  // /ˈæfluwəns/ noun [noncount]". The audio file names are placeholders:
  // the tests only pin WHICH pronunciation set feeds the head row.
  const MW_AFFLUENT_FIXTURE = [
    {
      meta: { id: 'affluent', src: 'learners', stems: ['affluent', 'affluence', 'affluently'] },
      hwi: { hw: 'af*flu*ent', prs: [{ ipa: 'ˈæfluwənt', sound: { audio: 'affluent01' } }] },
      fl: 'adjective',
      def: [
        {
          sseq: [
            [
              [
                'sense',
                {
                  dt: [
                    ['text', '{bc}having a large amount of money and owning many expensive things '],
                    ['vis', [{ t: 'an {it}affluent{/it} country' }]],
                  ],
                },
              ],
            ],
          ],
        },
      ],
      uros: [
        {
          ure: 'af*flu*ence',
          prs: [{ ipa: 'ˈæfluwəns', sound: { audio: 'affluence01' } }],
          fl: 'noun',
          gram: 'noncount',
        },
      ],
    },
  ];
  const MW_AUDIO = (name: string) => `https://media.merriam-webster.com/soundc11/a/${name}.wav`;

  it('a derived word keeps its own pronunciation and names its parent (the affluence report)', () => {
    const entry = normalizeMwLearnersEntry('affluence', MW_AFFLUENT_FIXTURE);
    // Reported: "affluence /ˈæfluwənt/" — the parent's pronunciation on the word looked up.
    expect(entry?.lemma).toBe('affluence');
    expect(entry?.phonetic).toBe('/ˈæfluwəns/');
    expect(entry?.audio).toEqual([MW_AUDIO('affluence01')]);
    // The senses are the parent's — stated, never implied.
    expect(entry?.formOf).toEqual({
      of: 'affluent',
      label: 'noun [noncount] form of',
      phonetic: '/ˈæfluwənt/',
      audio: [MW_AUDIO('affluent01')],
    });
    expect(entry?.senses[0]).toEqual({
      partOfSpeech: 'adjective',
      definition: 'having a large amount of money and owning many expensive things',
      example: 'an affluent country',
    });
  });

  it("the parent's own lookup is unchanged: no note, its own pronunciation", () => {
    const entry = normalizeMwLearnersEntry('affluent', MW_AFFLUENT_FIXTURE);
    expect(entry?.formOf).toBeUndefined();
    expect(entry?.phonetic).toBe('/ˈæfluwənt/');
    expect(entry?.audio).toEqual([MW_AUDIO('affluent01')]);
  });

  it('an undefined run-on without a pronunciation leaves the head row bare, not borrowed', () => {
    const entry = normalizeMwLearnersEntry('affluently', MW_AFFLUENT_FIXTURE.map((e) => ({
      ...e,
      uros: [{ ure: 'af*flu*ent*ly', fl: 'adverb' }],
    })));
    expect(entry?.phonetic).toBeUndefined();
    expect(entry?.audio).toBeUndefined();
    // … while the note still carries the parent's pronunciation and audio.
    expect(entry?.formOf).toEqual({
      of: 'affluent',
      label: 'adverb form of',
      phonetic: '/ˈæfluwənt/',
      audio: [MW_AUDIO('affluent01')],
    });
  });

  it('picks the entry whose id is the word over the first one returned', () => {
    // A word with its own entry must not be answered with a sibling's, even
    // when a sibling lists it among its stems and comes first.
    const own = {
      meta: { id: 'affluence', src: 'learners', stems: ['affluence'] },
      hwi: { hw: 'af*flu*ence', prs: [{ ipa: 'ˈæfluwəns' }] },
      fl: 'noun',
      def: [{ sseq: [[['sense', { dt: [['text', '{bc}definition text ']] }]]] }],
    };
    const entry = normalizeMwLearnersEntry('affluence', [MW_AFFLUENT_FIXTURE[0], own]);
    expect(entry?.formOf).toBeUndefined();
    expect(entry?.senses[0]?.definition).toBe('definition text');
    expect(entry?.senses[0]?.partOfSpeech).toBe('noun');
  });

  it('else an entry listing the word among its stems, else the first', () => {
    // Definition texts below are filler: only the relation is asserted.
    const filler = [{ sseq: [[['sense', { dt: [['text', '{bc}definition text ']] }]]] }];
    const unrelated = {
      meta: { id: 'unrelated', stems: ['unrelated'] },
      hwi: { hw: 'unrelated', prs: [{ ipa: 'x' }] },
      fl: 'noun',
      def: filler,
    };
    const listing = {
      ...unrelated,
      meta: { id: 'listing', stems: ['listing', 'quickly'] },
      hwi: { hw: 'quick', prs: [{ ipa: 'ˈkwɪk' }] },
      uros: [{ ure: 'quick*ly', fl: 'adverb' }],
    };
    expect(normalizeMwLearnersEntry('quickly', [unrelated, listing])?.formOf).toEqual({
      of: 'quick',
      label: 'adverb form of',
      phonetic: '/ˈkwɪk/',
    });
    // Nothing lists the word: the first entry answers, and still says so.
    expect(normalizeMwLearnersEntry('quickly', [unrelated])?.formOf).toEqual({
      of: 'unrelated',
      label: 'form of',
      phonetic: '/x/',
    });
  });

  it('an inflection names its headword; the head row keeps no borrowed pronunciation', () => {
    const entry = normalizeMwLearnersEntry('apples', MW_APPLE_FIXTURE);
    expect(entry?.phonetic).toBeUndefined();
    expect(entry?.audio).toBeUndefined();
    // The note carries the headword's pronunciation instead.
    expect(entry?.formOf).toEqual({
      of: 'apple',
      label: 'plural form of',
      phonetic: '/ˈæpəl/',
      audio: [MW_AUDIO('apple001')],
    });
    expect(entry?.senses[0]?.definition).toBe(
      'a round fruit with red, yellow, or green skin and firm white flesh',
    );
  });

  it('a variant spelling is a variant of its headword (vrs per JSON reference §2.5)', () => {
    const entry = normalizeMwLearnersEntry('cabala', [
      {
        meta: { id: 'kabbalah', stems: ['kabbalah', 'cabala'] },
        hwi: { hw: 'kab*ba*lah', prs: [{ mw: 'kə-ˈbä-lə' }] },
        fl: 'noun',
        vrs: [
          { vl: 'or less commonly', va: 'kab*ba*la' },
          { vl: 'or', va: 'ka*ba*la' },
          { vl: 'or', va: 'ca*ba*la' },
          { vl: 'or', va: 'cab*ba*la' },
          { vl: 'or', va: 'cab*ba*lah' },
        ],
        def: [{ sseq: [[['sense', { dt: [['text', '{bc}definition text ']] }]]] }],
      },
    ]);
    expect(entry?.phonetic).toBeUndefined(); // the variant carries no prs of its own
    expect(entry?.formOf).toEqual({ of: 'kabbalah', label: 'variant of', phonetic: '/kə-ˈbä-lə/' });
  });

  it('a homograph id ("battle:2") is still its own headword', () => {
    const entry = normalizeMwLearnersEntry('battle', [
      {
        meta: { id: 'battle:2', stems: ['battle'] },
        hwi: { hw: 'bat*tle', prs: [{ ipa: 'ˈbætəl' }] },
        fl: 'verb',
        def: [{ sseq: [[['sense', { dt: [['text', '{bc}definition text ']] }]]] }],
      },
    ]);
    expect(entry?.formOf).toBeUndefined();
    expect(entry?.phonetic).toBe('/ˈbætəl/');
  });

  it('a defined run-on phrase is an entry of its own (dros per the product page sample)', () => {
    const entry = normalizeMwLearnersEntry("the apple of someone's eye", MW_APPLE_FIXTURE);
    expect(entry?.lemma).toBe("the apple of someone's eye");
    expect(entry?.formOf).toBeUndefined();
    expect(entry?.phonetic).toBeUndefined(); // the phrase carries no prs in the sample
    expect(entry?.senses[0]?.definition).toBe('a person or thing that someone loves very much');
    expect(entry?.senses[0]?.example).toContain('His daughter is the apple of his eye');
    expect(entry?.senses[0]?.partOfSpeech).toBeUndefined(); // the sample's dro carries no fl
  });

  it('the on-demand lookup answers a derived word, then serves it from the cache', async () => {
    const calls: string[] = [];
    const service = createDictionaryService({
      fetchImpl: (async (url: string) => {
        calls.push(url);
        return { ok: true, status: 200, json: async () => MW_AFFLUENT_FIXTURE };
      }) as never,
      storage: fakeStorage(),
      loadCore: async () => null,
      getSettings: async () => DEFAULT_SETTINGS,
      getMwKey: async () => 'k',
    });
    const first = await service.lookupLearners('affluence');
    expect(first.entry?.formOf).toEqual({
      of: 'affluent',
      label: 'noun [noncount] form of',
      phonetic: '/ˈæfluwənt/',
      audio: [MW_AUDIO('affluent01')],
    });
    const again = await service.lookupLearners('affluence');
    expect(again.entry?.phonetic).toBe('/ˈæfluwəns/');
    expect(calls).toHaveLength(1);
  });
});

describe('phrases with this word (SIP-020)', () => {
  const sense = (text: string, example?: string) => [
    'sense',
    { dt: [['text', text], ...(example ? [['vis', [{ t: example }]]] : [])] },
  ];
  const dro = (drp: string, ...senses: unknown[]) => ({ drp, def: [{ sseq: senses.map((s) => [s]) }] });
  const SHAKE_PHRASES = ['shake down', 'shake out', 'shake up', 'shake a leg', 'fair shake'];

  // NOT a recorded payload. The shape follows the official JSON structure
  // reference — §2.1 meta.id ("… in homograph entries, an appended colon
  // and homograph number") and meta.stems ("… defined run-on phrases. Each
  // stem string is a valid search term that should match this entry"), §2.3
  // hwi, §2.19 dros {drp, def} — and the content is the vendor's own web
  // entry for the word (britannica.com/dictionary/shake, read 2026-12-21):
  // the phrasal verbs "shake down", "shake out", "shake up" and the idiom
  // "shake a leg" under the verb, "fair shake" under the noun. The {it}
  // positions, the stems and the §4.7 `gram` value are illustrative.
  const MW_SHAKE_FIXTURE = [
    {
      meta: {
        id: 'shake',
        src: 'learners',
        stems: ['shake', 'shakes', 'shook', 'shaken', 'shaking', 'shake down', 'shook down', 'shake up', 'shook up'],
      },
      hwi: { hw: 'shake', prs: [{ ipa: 'ˈʃeɪk', sound: { audio: 'shake0001' } }] },
      fl: 'verb',
      def: [
        {
          sseq: [
            [
              sense(
                '{bc}to move sometimes violently back and forth or up and down with short, quick movements ',
                'Shake the salad dressing well before using it.',
              ),
            ],
          ],
        },
      ],
      dros: [
        dro(
          'shake down',
          sense('{bc}to get money from (someone) by using deception or threats ', 'mobsters {it}shaking down{/it} store owners for protection'),
        ),
        dro(
          'shake out',
          sense('{bc}to shake (something) back and forth or up and down in order to remove dirt, wrinkles, etc., from it ', 'She {it}shook out{/it} the clothes as she took them from the dryer.'),
        ),
        {
          drp: 'shake up',
          gram: 'phrasal verb',
          def: [
            {
              sseq: [
                [sense('{bc}to upset (someone) {bc}to shock or frighten (someone) ', 'The accident {it}shook up{/it} both drivers.')],
                [
                  sense(
                    '{bc}to make many changes in (something, such as a company or organization) ',
                    'The coach {it}shook{/it} things {it}up{/it} by hiring new assistants.',
                  ),
                ],
              ],
            },
          ],
        },
        // a run-on whose definition section carries no plain-text sense
        { drp: 'shake hands', def: [{ sseq: [[['sen', { sn: '1' }]]] }] },
        dro('shake a leg', sense('{bc}to move or go quickly ', 'It’s time to {it}shake a leg{/it}—we’re running late.')),
      ],
    },
    {
      meta: { id: 'shake:2', src: 'learners', stems: ['shake', 'shakes'] },
      hwi: { hw: 'shake', prs: [{ ipa: 'ˈʃeɪk' }] },
      fl: 'noun',
      def: [
        {
          sseq: [
            [
              sense(
                '{bc}a short, quick movement back and forth or up and down ',
                'He responded to the question with a {it}shake{/it} of his head.',
              ),
            ],
          ],
        },
      ],
      dros: [dro('fair shake', sense('{bc}a fair deal {bc}fair treatment ', 'The judge gave him a {it}fair shake{/it}.'))],
    },
    // a headword of its own that the dictionary also files near "shake"
    {
      meta: { id: 'shake-up', src: 'learners', stems: ['shake-up'] },
      hwi: { hw: 'shake-up' },
      fl: 'noun',
      def: [{ sseq: [[sense('{bc}a major change ')]] }],
      dros: [dro('not a phrase of shake', sense('{bc}must not be listed '))],
    },
  ];

  it("lists the headword's run-on phrases — every homograph, dictionary order, only tappable ones", () => {
    const entry = normalizeMwLearnersEntry('shake', MW_SHAKE_FIXTURE);
    expect(entry?.formOf).toBeUndefined();
    expect(entry?.senses[0]?.definition).toContain('to move sometimes violently');
    expect(entry?.phrases).toEqual(SHAKE_PHRASES);
    // "shake hands" is a run-on without plain-text senses; "shake-up" is not this headword
    expect(MW_SHAKE_FIXTURE[0]?.dros?.map((d: { drp: string }) => d.drp)).toContain('shake hands');
  });

  it('a form of the headword (an inflection) carries the headword’s phrases', () => {
    const entry = normalizeMwLearnersEntry('shook', MW_SHAKE_FIXTURE);
    expect(entry?.formOf?.of).toBe('shake');
    expect(entry?.phrases).toEqual(SHAKE_PHRASES);
  });

  it('a phrase’s own lookup is an entry of its own — its senses, and no row', () => {
    const entry = normalizeMwLearnersEntry('shake up', MW_SHAKE_FIXTURE);
    expect(entry?.lemma).toBe('shake up');
    expect(entry?.formOf).toBeUndefined();
    expect(entry?.phrases).toBeUndefined();
    expect(entry?.senses.map((s) => s.definition)).toEqual([
      'to upset (someone); to shock or frighten (someone)',
      'to make many changes in (something, such as a company or organization)',
    ]);
    expect(entry?.senses[1]?.example).toBe('The coach shook things up by hiring new assistants.');
  });

  it('a slash phrase ("act on/upon") lists as printed and answers to either alternative (§4.7)', () => {
    const body = [
      {
        meta: { id: 'act', src: 'learners', stems: ['act', 'acts', 'act on', 'act upon'] },
        hwi: { hw: 'act' },
        fl: 'verb',
        def: [{ sseq: [[sense('{bc}to do something ')]] }],
        dros: [
          dro(
            'act on/upon',
            sense('{bc}to use (something, such as a feeling or suggestion) as a reason or basis for doing something ', 'They never {it}acted on{/it} the information they had.'),
          ),
        ],
      },
    ];
    expect(normalizeMwLearnersEntry('act', body)?.phrases).toEqual(['act on/upon']);
    for (const query of ['act on', 'act upon']) {
      const entry = normalizeMwLearnersEntry(query, body);
      expect(entry?.lemma, query).toBe(query);
      expect(entry?.senses[0]?.definition, query).toContain('as a reason or basis for doing something');
      expect(entry?.phrases, query).toBeUndefined();
    }
  });

  it('dedupes the row and caps it at eight', () => {
    const phrase = (i: number) => dro(`phrase ${i}`, sense('{bc}a sense '));
    const body = [
      {
        meta: { id: 'word', stems: ['word'] },
        hwi: { hw: 'word' },
        fl: 'noun',
        def: [{ sseq: [[sense('{bc}a headword ')]] }],
        dros: [phrase(1), phrase(1), ...Array.from({ length: 9 }, (_, i) => phrase(i + 2))],
      },
    ];
    expect(normalizeMwLearnersEntry('word', body)?.phrases).toEqual(
      Array.from({ length: 8 }, (_, i) => `phrase ${i + 1}`),
    );
  });

  it('a phrase reaches both online tiers intact, the space URL-encoded; the row survives the cache', async () => {
    const calls: string[] = [];
    const service = createDictionaryService({
      fetchImpl: (async (url: string) => {
        calls.push(url);
        if (url.includes('dictionaryapi.com')) {
          return { ok: true, status: 200, json: async () => MW_SHAKE_FIXTURE };
        }
        if (url.endsWith('/shake%20up')) {
          // Recorded live, 2026-12-21 (four verb senses under one meaning).
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                word: 'shake up',
                phonetics: [],
                meanings: [
                  {
                    partOfSpeech: 'verb',
                    definitions: [
                      { definition: 'To agitate by shaking.', example: 'If you shake up a can of cola and then open, you get an explosion.' },
                      { definition: 'To restore to its original shape by shaking.' },
                      { definition: 'To upset or distress (a person).', example: 'Seeing the car accident really shook her up.' },
                      { definition: 'To reorganize, to make reforms in.', example: 'The new boss is going to shake things up, so be aware.' },
                    ],
                  },
                ],
              },
            ],
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }) as never,
      storage: fakeStorage(),
      loadCore: async () => CORE,
      getSettings: async () => DEFAULT_SETTINGS,
      getMwKey: async () => 'k',
    });

    // The automatic chain: the phrase as typed, three of its four verb senses.
    const chain = await service.lookup('shake up');
    expect(chain.lemma).toBe('shake up');
    expect(chain.source).toBe('api');
    expect(chain.entry?.senses).toHaveLength(3);
    expect(calls).toEqual(['https://api.dictionaryapi.dev/api/v2/entries/en/shake%20up']);

    // The Learner's section: the same phrase to MW's documented endpoint.
    const learners = await service.lookupLearners('shake up');
    expect(learners.entry?.senses[0]?.definition).toContain('to upset (someone)');
    expect(calls[1]).toBe('https://www.dictionaryapi.com/api/v3/references/learners/json/shake%20up?key=k');

    // The headword's row, then the same row served from the cache.
    expect((await service.lookupLearners('shake')).entry?.phrases).toEqual(SHAKE_PHRASES);
    expect((await service.lookupLearners('shake')).entry?.phrases).toEqual(SHAKE_PHRASES);
    expect(calls.filter((u) => u.includes('dictionaryapi.com'))).toHaveLength(2);
  });
});
