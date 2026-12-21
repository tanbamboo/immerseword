/**
 * PR-1 E2E: the service worker's dictionary service answers DICT_LOOKUP
 * from the bundled offline core, and GET_SETTINGS returns stored defaults —
 * verified in a real Chrome with the unpacked extension loaded.
 */

import assert from 'node:assert/strict';
import { withHarness, openExtensionPage, getExtensionId, watchPage } from './harness.mjs';

function sendLookup(page, lemma) {
  return page.evaluate(
    (word) =>
      new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'DICT_LOOKUP', lemma: word }, (resp) => resolve(resp));
      }),
    lemma,
  );
}

export const tests = [
  {
    name: 'DICT_LOOKUP resolves a core word offline-first from dict-core.json',
    async run() {
      await withHarness(async ({ browser }) => {
        const extensionId = getExtensionId(browser);
        const panel = await openExtensionPage(browser, extensionId, 'sidepanel/sidepanel.html');
        const watcher = watchPage(panel, 'sidepanel');

        const result = await sendLookup(panel, 'beautiful');
        assert.equal(result?.type, 'DICT_RESULT');
        assert.equal(result.source, 'core', 'core word must resolve from the bundled dictionary');
        assert.equal(result.lemma, 'beautiful');
        assert.ok(result.entry?.senses?.length >= 1);
        assert.ok(result.entry.senses[0].definition.length > 10);
        assert.ok(['adjective', 'adverb', 'noun', 'verb'].includes(result.entry.senses[0].partOfSpeech));

        // Second lookup for the same word is still 'core' (no API dependency).
        const again = await sendLookup(panel, 'beautiful');
        assert.equal(again.source, 'core');

        watcher.assertClean();
        await panel.close();
      });
    },
  },
  {
    name: 'DICT_LOOKUP keeps headword surfaces and resolves possessives (bug-2026-11-11-003)',
    async run() {
      await withHarness(async ({ browser }) => {
        const extensionId = getExtensionId(browser);
        const panel = await openExtensionPage(browser, extensionId, 'sidepanel/sidepanel.html');
        const watcher = watchPage(panel, 'sidepanel');

        // A surface with its own core entry keeps itself — "roughly" must
        // never resolve to its adjective "rough".
        const roughly = await sendLookup(panel, 'roughly');
        assert.equal(roughly.source, 'core');
        assert.equal(roughly.lemma, 'roughly');
        assert.ok(roughly.entry.senses.length >= 1);

        // Possessive is not a headword → the possessed noun.
        const possessive = await sendLookup(panel, "market's");
        assert.equal(possessive.source, 'core');
        assert.equal(possessive.lemma, 'market');

        watcher.assertClean();
        await panel.close();
      });
    },
  },
  {
    name: 'DICT_LOOKUP handles unknown words deterministically (none or api, never hangs)',
    async run() {
      await withHarness(async ({ browser }) => {
        const extensionId = getExtensionId(browser);
        const panel = await openExtensionPage(browser, extensionId, 'sidepanel/sidepanel.html');

        const result = await sendLookup(panel, 'zzzqqqxyzzy');
        assert.equal(result?.type, 'DICT_RESULT');
        // With network: API 404 → 'none'. Without network: error path → 'none'.
        // A definition with source 'api' would also be acceptable for a rare
        // real word, but for gibberish only 'none' is correct.
        assert.equal(result.source, 'none');
        assert.equal(result.entry, null);

        await panel.close();
      });
    },
  },
  {
    name: 'DICT_LOOKUP of "mingling" no longer answers with the core\'s "ming" (SBFP-018)',
    async run() {
      await withHarness(async ({ browser }) => {
        const extensionId = getExtensionId(browser);
        const panel = await openExtensionPage(browser, extensionId, 'sidepanel/sidepanel.html');
        const watcher = watchPage(panel, 'sidepanel');
        // Offline and deterministic: the cache answers "mingling", as the
        // online tier would. Before the fix the lemmatizer cut "mingl" to
        // "ming" (rank 14,790, in the core) and the core answered at once.
        await panel.evaluate(() =>
          chrome.storage.local.set({
            'iw:dictCache6': {
              mingling: { e: { lemma: 'mingling', senses: [{ partOfSpeech: 'verb', definition: 'to intermix' }] } },
            },
          }),
        );

        const result = await sendLookup(panel, 'mingling');
        assert.equal(result?.type, 'DICT_RESULT');
        assert.equal(result?.lemma, 'mingling', `looked up ${JSON.stringify(result?.lemma)}`);
        assert.equal(result.source, 'cache');
        assert.equal(result.entry?.senses[0]?.definition, 'to intermix');

        watcher.assertClean();
        await panel.close();
      });
    },
  },
  {
    name: 'GET_SETTINGS returns product defaults',
    async run() {
      await withHarness(async ({ browser }) => {
        const extensionId = getExtensionId(browser);
        const panel = await openExtensionPage(browser, extensionId, 'sidepanel/sidepanel.html');

        const settings = await panel.evaluate(
          () =>
            new Promise((resolve) => {
              chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }, (resp) => resolve(resp));
            }),
        );
        assert.equal(settings?.level, '5k');
        assert.equal(settings?.taggingEnabled, true);
        assert.equal(settings?.onlineFallback, true);

        await panel.close();
      });
    },
  },
];
