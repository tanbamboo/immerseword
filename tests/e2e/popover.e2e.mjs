/**
 * PR-3 E2E: clicking a tagged word opens the definition popover, statuses
 * classify the word, and the classification persists across reloads and
 * changes rendering. 'observe' (rank 7565, in WordNet) resolves from the
 * bundled core dictionary — no network needed for the deterministic path.
 */

import assert from 'node:assert/strict';
import { withHarness, watchPage, setSyncSettings } from './harness.mjs';

async function openArticle(browser, baseUrl) {
  // SIP-010: these flows click band-level tagged words ("observe", rank
  // 7565) — declare full density before load so the initial tag uses it.
  await setSyncSettings(browser, { tagDensity: 'full' });
  const page = await browser.newPage();
  await page.goto(`${baseUrl}/article.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelectorAll('span.iw-word').length >= 7, {
    timeout: 10_000,
  });
  return page;
}

async function clickWord(page, lemma) {
  const clicked = await page.evaluate((word) => {
    const span = document.querySelector(`span.iw-word[data-lemma="${word}"]`);
    if (!span) return false;
    span.click();
    return true;
  }, lemma);
  assert.ok(clicked, `span for ${lemma} not found`);
}

function cardText(page) {
  return page.evaluate(() => {
    const host = document.getElementById('iw-popover-host');
    const card = host?.shadowRoot?.querySelector('.card');
    return card && card.style.display !== 'none' ? card.textContent : null;
  });
}

export const tests = [
  {
    name: 'context-menu lookup works for an untagged word (PRD U8)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        // Select the common word "house" (rank 279 — never tagged at 5k).
        await page.evaluate(() => {
          const p = document.getElementById('para-common');
          const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          let node = walker.nextNode();
          while (node && !node.nodeValue.includes('house')) node = walker.nextNode();
          const idx = node.nodeValue.indexOf('house');
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, idx + 'house'.length);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        });
        const extensionId = (await import('./harness.mjs')).getExtensionId(browser);
        const panel = await (await import('./harness.mjs')).openExtensionPage(
          browser,
          extensionId,
          'sidepanel/sidepanel.html',
        );
        await page.bringToFront();
        const response = await panel.evaluate(
          (lemma) =>
            new Promise((resolve) => {
              chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
                if (!tab?.id) return resolve({ error: 'no tab' });
                chrome.tabs.sendMessage(tab.id, { type: 'IW_SHOW_LOOKUP', lemma }, (resp) =>
                  resolve(resp ?? { error: chrome.runtime.lastError?.message }),
                );
              });
            }),
          'house',
        );
        assert.equal(response?.shown, true, `any word should be lookup-able: ${JSON.stringify(response)}`);
        // "house" is in the bundled core dictionary → full entry renders.
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .lemma')?.textContent === 'house',
          { timeout: 10_000 },
        );
        await panel.close();
        await page.close();
      });
    },
  },
  {
    name: 'popover shows WordNet synonyms; a chip tap looks the word up (SIP-005)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        await clickWord(page, 'observe');

        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .lemma')?.textContent === 'observe',
          { timeout: 15_000 },
        );
        // Same-synset chips from the bundled WordNet data.
        const chips = await page.evaluate(() => [
          ...document
            .getElementById('iw-popover-host')
            .shadowRoot.querySelectorAll('.syn-w'),
        ].map((c) => c.textContent));
        assert.ok(
          chips.includes('discover') && chips.length > 1,
          `expected observe's synonym chips, got: ${JSON.stringify(chips)}`,
        );

        // Tap a chip → thesaurus browsing: popover re-opens for that word.
        await page.evaluate(() => {
          [...document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.syn-w')]
            .find((c) => c.textContent === 'discover')
            .click();
        });
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .lemma')?.textContent === 'discover',
          { timeout: 15_000 },
        );
        const text = await cardText(page);
        assert.ok(text?.length, 'discover entry renders');
        await page.close();
      });
    },
  },
  {
    name: 'rare words inside definitions are tappable and chain the lookup (SIP-007)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        const extensionId = (await import('./harness.mjs')).getExtensionId(browser);
        const panel = await (await import('./harness.mjs')).openExtensionPage(
          browser,
          extensionId,
          'sidepanel/sidepanel.html',
        );
        // Level 2k makes definition words beyond rank 2000 tappable:
        // observe's gloss links "discover" (2969) and "existence" (4349).
        await panel.evaluate(
          () =>
            new Promise((resolve) => {
              chrome.storage.sync.get(['iw:settings'], (found) => {
                chrome.storage.sync.set(
                  { 'iw:settings': { ...found['iw:settings'], level: '2k' } },
                  () => resolve(),
                );
              });
            }),
        );
        try {
          // The level change re-tags the page (untag → batched re-wrap).
          // Barrier: words that only tag at 2k with stable lemmas — quiet
          // (4179) and moment (2232) are untagged at 5k — plus observe.
          // All three present ⇒ the retag finished (clicking mid-rescan
          // races the span unwrap). Polled manually: the condition checks
          // the post-change DOM state, which puppeteer's rAF-polled
          // waitForFunction can miss on a background tab.
          const deadline = Date.now() + 20_000;
          for (;;) {
            const settled = await page.evaluate(
              () =>
                !!document.querySelector('span.iw-word[data-lemma="quiet"]') &&
                !!document.querySelector('span.iw-word[data-lemma="moment"]') &&
                !!document.querySelector('span.iw-word[data-lemma="observe"]'),
            );
            if (settled) break;
            if (Date.now() > deadline) {
              throw new Error('level-2k retag did not settle (quiet/moment/observe missing)');
            }
            await new Promise((r) => setTimeout(r, 250));
          }
          await clickWord(page, 'observe');
          // NB: interval polling — this spec's article tab stays backgrounded
          // behind the panel page, and waitForFunction's default rAF polling
          // can starve on backgrounded headless tabs.
          await page.waitForFunction(
            () =>
              document
                .getElementById('iw-popover-host')
                ?.shadowRoot?.querySelector('.card .lemma')?.textContent === 'observe',
            { timeout: 15_000, polling: 500 },
          );
          console.log('[SIP-007] clicked observe');
          await page.waitForFunction(
            () =>
              document
                .getElementById('iw-popover-host')
                ?.shadowRoot?.querySelector('.card .lemma')?.textContent === 'observe',
            { timeout: 15_000 },
          );
          const linked = await page.evaluate(() =>
            [
              ...document
                .getElementById('iw-popover-host')
                .shadowRoot.querySelectorAll('.def-w'),
            ].map((b) => b.textContent),
          );
          assert.ok(
            linked.includes('existence') && linked.includes('discover'),
            `expected discover/existence links at level 2k, got: ${JSON.stringify(linked)}`,
          );

          // Chained lookup: tap "existence" → its own entry opens.
          await page.evaluate(() => {
            [
              ...document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.def-w'),
            ]
              .find((b) => b.textContent === 'existence')
              .click();
          });
          await page.waitForFunction(
            () =>
              document
                .getElementById('iw-popover-host')
                ?.shadowRoot?.querySelector('.card .lemma')?.textContent === 'existence',
            { timeout: 15_000, polling: 500 },
          );

          // SIP-008: the chained entry floats over the original — Back returns.
          const backText = await page.evaluate(
            () =>
              document
                .getElementById('iw-popover-host')
                .shadowRoot.querySelector('.back')?.textContent,
          );
          assert.ok(backText?.includes('Back'), 'Back button visible on the stacked entry');
          await page.evaluate(() => {
            document.getElementById('iw-popover-host').shadowRoot.querySelector('.back').click();
          });
          await page.waitForFunction(
            () =>
              document
                .getElementById('iw-popover-host')
                ?.shadowRoot?.querySelector('.card .lemma')?.textContent === 'observe',
            { timeout: 15_000, polling: 500 },
          );
          const backGone = await page.evaluate(
            () =>
              document
                .getElementById('iw-popover-host')
                .shadowRoot.querySelector('.back') === null,
          );
          assert.ok(backGone, 'Back hidden again at the root entry');

          // SIP-008: double-click any word in the card — "determine" (rank
          // 1888) is not a recommended link even at 2k, only dblclick reaches
          // it. Reproduce the gesture: selection + bubbling dblclick (detail 2).
          await page.evaluate(() => {
            const card = document.getElementById('iw-popover-host').shadowRoot.querySelector('.card');
            const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
            let node = walker.nextNode();
            while (node && !node.nodeValue.includes('determine')) node = walker.nextNode();
            const idx = node.nodeValue.indexOf('determine');
            const range = document.createRange();
            range.setStart(node, idx);
            range.setEnd(node, idx + 'determine'.length);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
            card.querySelector('.def').dispatchEvent(
              new MouseEvent('dblclick', { bubbles: true, detail: 2 }),
            );
          });
          await page.waitForFunction(
            () =>
              document
                .getElementById('iw-popover-host')
                ?.shadowRoot?.querySelector('.card .lemma')?.textContent === 'determine',
            { timeout: 15_000, polling: 500 },
          );
        } finally {
          // Restore the stock level for later specs.
          await panel.evaluate(
            () =>
              new Promise((resolve) => {
                chrome.storage.sync.get(['iw:settings'], (found) => {
                  chrome.storage.sync.set(
                    { 'iw:settings': { ...found['iw:settings'], level: '5k' } },
                    () => resolve(),
                  );
                });
              }),
          );
          await panel.close();
          await page.close();
        }
      });
    },
  },
  {
    name: 'double-clicking an untagged word opens the popover',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        // Headless CDP cannot synthesize a native double-click gesture (the
        // second click's detail stays 1, so Chrome fires no dblclick), so
        // reproduce exactly what a real double-click produces: the browser's
        // word selection plus a bubbling dblclick with detail 2. "evening" is
        // common (untagged) — only the dblclick path can open the popover.
        await page.evaluate(() => {
          const p = document.getElementById('para-common');
          const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          let node = walker.nextNode();
          while (node && !node.nodeValue.includes('evening')) node = walker.nextNode();
          const idx = node.nodeValue.indexOf('evening');
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, idx + 'evening'.length);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          p.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
        });
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .lemma')?.textContent === 'evening',
          { timeout: 10_000 },
        );
        await page.close();
      });
    },
  },
  {
    name: 'context-menu path: IW_SHOW_LOOKUP opens the popover for the word',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        const extensionId = (await import('./harness.mjs')).getExtensionId(browser);
        const panel = await (await import('./harness.mjs')).openExtensionPage(
          browser,
          extensionId,
          'sidepanel/sidepanel.html',
        );
        // Opening the panel made IT the active tab — restore the fixture.
        await page.bringToFront();
        // Send from the extension context exactly like the SW menu handler:
        // tabs.sendMessage(tabId, { type: 'IW_SHOW_LOOKUP', lemma }).
        const response = await panel.evaluate(
          (lemma) =>
            new Promise((resolve) => {
              chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
                if (!tab?.id) return resolve({ error: 'no tab' });
                chrome.tabs.sendMessage(tab.id, { type: 'IW_SHOW_LOOKUP', lemma }, (resp) =>
                  resolve(resp ?? { error: chrome.runtime.lastError?.message }),
                );
              });
            }),
          'observe',
        );
        assert.equal(response?.shown, true, `content script should confirm: ${JSON.stringify(response)}`);
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .def') !== null,
          { timeout: 10_000 },
        );
        const text = await cardText(page);
        assert.ok(text && text.length > 20, 'popover should show a definition');
        await panel.close();
        await page.close();
      });
    },
  },
  {
    name: 'clicking a tagged word opens a popover with a monolingual definition',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        const watcher = watchPage(page, 'fixture');

        await clickWord(page, 'observe');
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .def') !== null,
          { timeout: 10_000 },
        );

        const text = await cardText(page);
        assert.ok(text.length > 20, 'popover should contain a definition');
        assert.ok(/discover|watch|notice|see/i.test(text), 'definition should be monolingual English');
        assert.ok(text.includes('Known'), 'status buttons should render');
        watcher.assertClean();
        await page.close();
      });
    },
  },
  {
    name: 'classifying a word as unknown updates the page rendering immediately',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);

        await clickWord(page, 'observe');
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.status-row button') !== null,
          { timeout: 10_000 },
        );

        // Click "Unknown" inside the shadow DOM.
        await page.evaluate(() => {
          const card = document.getElementById('iw-popover-host').shadowRoot.querySelector('.card');
          card.querySelector('button[data-status="unknown"]').click();
        });
        await page.waitForFunction(
          () =>
            document.querySelector('span.iw-word[data-lemma="observe"]')?.dataset.iwStatus ===
            'unknown',
          { timeout: 5_000 },
        );
        await page.close();
      });
    },
  },
  {
    name: 'vocabulary classifications persist across page reloads',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);

        // Classify observe → unknown, effulgence → known.
        for (const [lemma, status] of [
          ['observe', 'unknown'],
          ['effulgence', 'known'],
        ]) {
          await clickWord(page, lemma);
          // Wait until lookup settles: the status row renders in BOTH the
          // entry and the no-definition states (not during "Looking up…").
          await page.waitForFunction(
            () =>
              document
                .getElementById('iw-popover-host')
                ?.shadowRoot?.querySelector('.card .status-row button') !== null,
            { timeout: 15_000 },
          );
          await page.evaluate((s) => {
            const card = document
              .getElementById('iw-popover-host')
              .shadowRoot.querySelector('.card');
            card.querySelector(`button[data-status="${s}"]`).click();
          }, status);
        }
        await page.waitForFunction(
          () => document.querySelector('span.iw-word[data-lemma="observe"]')?.dataset.iwStatus === 'unknown',
          { timeout: 5_000 },
        );

        // Reload: statuses must survive (chrome.storage.local).
        await page.reload({ waitUntil: 'load' });
        await page.waitForFunction(
          () => document.querySelectorAll('span.iw-word').length >= 6,
          { timeout: 10_000 },
        );
        const statuses = await page.evaluate(() => ({
          observe: document.querySelector('span.iw-word[data-lemma="observe"]')?.dataset.iwStatus,
          effulgenceSpan: document.querySelector('span.iw-word[data-lemma="effulgence"]') !== null,
        }));
        assert.equal(statuses.observe, 'unknown', 'observe stays unknown after reload');
        // Known words are not tagged at all on fresh scans — the
        // personalization loop (PRD §7): every page you classify gets quieter.
        assert.equal(statuses.effulgenceSpan, false, 'effulgence (known) is no longer tagged');
        await page.close();
      });
    },
  },
  {
    name: 'marking a word Learning captures the sentence and remembers it across reloads (SIP-002)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        const watcher = watchPage(page, 'fixture');

        // A paragraph no other test touches; the MutationObserver rescan tags it.
        // (The fixture article already mentions gossamer, so target OUR span.)
        const sentence = 'The gossamer threads glittered in the morning sun.';
        await page.evaluate((s) => {
          const p = document.createElement('p');
          p.id = 'iw-sip002-single';
          p.textContent = s;
          document.body.append(p);
        }, sentence);
        const clickInjected = () =>
          page.evaluate(() => {
            const span = document.querySelector('#iw-sip002-single span.iw-word');
            if (!span) return false;
            span.click();
            return true;
          });
        await page.waitForFunction(
          () => document.querySelector('#iw-sip002-single span.iw-word') !== null,
          { timeout: 10_000 },
        );

        assert.ok(await clickInjected(), 'injected gossamer span should be clickable');
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .status-row button') !== null,
          { timeout: 10_000 },
        );
        await page.evaluate(() => {
          const card = document.getElementById('iw-popover-host').shadowRoot.querySelector('.card');
          card.querySelector('button[data-status="learning"]').click();
        });
        // The capture lands storage-first, then re-renders the open card.
        await page.waitForFunction(
          () =>
            document.getElementById('iw-popover-host')?.shadowRoot?.querySelector('.card .met .ex') !==
            null,
          { timeout: 5_000 },
        );
        let text = await cardText(page);
        assert.ok(text.includes('Recently met'), 'Recently met section renders');
        assert.ok(text.includes(sentence), 'the met sentence renders');
        assert.ok(text.includes('127.0.0.1'), 'source host renders');

        // The example survives a reload (chrome.storage.local), proving the
        // personal language lifecycle across pages.
        await page.reload({ waitUntil: 'load' });
        await page.waitForFunction(
          () => document.querySelectorAll('span.iw-word').length >= 6,
          { timeout: 10_000 },
        );
        await page.evaluate((s) => {
          const p = document.createElement('p');
          p.id = 'iw-sip002-single';
          p.textContent = s;
          document.body.append(p);
        }, sentence);
        await page.waitForFunction(
          () => document.querySelector('#iw-sip002-single span.iw-word') !== null,
          { timeout: 10_000 },
        );
        assert.ok(await clickInjected(), 'injected gossamer span should be clickable after reload');
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .met .ex') !== null,
          { timeout: 10_000 },
        );
        text = await cardText(page);
        assert.ok(text.includes('Recently met'), 'example persists across reload');
        watcher.assertClean();
        await page.close();
      });
    },
  },
  {
    name: 'a second Learning encounter adds another example, newest first (SIP-002)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);

        const sentences = [
          'A first encounter with gossamer happened here.',
          'The second encounter mentioned gossamer again, later.',
        ];
        await page.evaluate((ss) => {
          ss.forEach((s, i) => {
            const p = document.createElement('p');
            p.id = `iw-sip002-multi-${i}`;
            p.textContent = s;
            document.body.append(p);
          });
        }, sentences);
        await page.waitForFunction(
          () => document.querySelectorAll('span.iw-word[data-lemma="gossamer"]').length >= 2,
          { timeout: 10_000 },
        );

        for (let i = 0; i < sentences.length; i++) {
          // Click the occurrence inside the i-th injected paragraph.
          await page.evaluate((needle) => {
            const span = [...document.querySelectorAll('span.iw-word[data-lemma="gossamer"]')].find(
              (s) => s.closest('p')?.textContent.includes(needle),
            );
            span?.click();
          }, sentences[i]);
          await page.waitForFunction(
            () =>
              document
                .getElementById('iw-popover-host')
                ?.shadowRoot?.querySelector('.card .status-row button') !== null,
            { timeout: 10_000 },
          );
          await page.evaluate(() => {
            const card = document.getElementById('iw-popover-host').shadowRoot.querySelector('.card');
            card.querySelector('button[data-status="learning"]').click();
          });
          // Wait for this click's async capture to settle before the next one.
          await page.waitForFunction(
            (expected) =>
              document
                .getElementById('iw-popover-host')
                ?.shadowRoot?.querySelectorAll('.card .met .ex').length === expected,
            { timeout: 5_000 },
            i + 1,
          );
        }

        const items = await page.evaluate(() =>
          [...document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.card .met .ex')].map(
            (e) => e.textContent,
          ),
        );
        assert.equal(items.length, 2, 'two examples captured');
        assert.ok(items[0].includes('second encounter'), 'newest example first');
        assert.ok(items[1].includes('first encounter'), 'older example second');
        await page.close();
      });
    },
  },
  {
    name: '+ button records exposures on demand, highlights the word, wider card (SIP-003)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        const watcher = watchPage(page, 'fixture');

        const sentences = [
          'A gossamer first exposure gets marked Learning.',
          'The gossamer second exposure is recorded with the plus button.',
        ];
        await page.evaluate((ss) => {
          ss.forEach((s, i) => {
            const p = document.createElement('p');
            p.id = `iw-sip003-${i}`;
            p.textContent = s;
            document.body.append(p);
          });
        }, sentences);
        const clickInParagraph = (needle) =>
          page.evaluate((n) => {
            const span = [...document.querySelectorAll('p[id^="iw-sip003-"] span.iw-word')].find((s) =>
              s.closest('p')?.textContent.includes(n),
            );
            span?.click();
          }, needle);
        const waitForStatusRow = () =>
          page.waitForFunction(
            () =>
              document
                .getElementById('iw-popover-host')
                ?.shadowRoot?.querySelector('.card .status-row button') !== null,
            { timeout: 10_000 },
          );

        // Exposure 1: classify Learning once (this also records sentence 1).
        await page.waitForFunction(
          () => document.querySelectorAll('p[id^="iw-sip003-"] span.iw-word').length >= 2,
          { timeout: 10_000 },
        );
        await clickInParagraph('first exposure');
        await waitForStatusRow();
        await page.evaluate(() => {
          const card = document.getElementById('iw-popover-host').shadowRoot.querySelector('.card');
          card.querySelector('button[data-status="learning"]').click();
        });
        await page.waitForFunction(
          () => document.getElementById('iw-popover-host')?.shadowRoot?.querySelector('.card .met .ex') !== null,
          { timeout: 5_000 },
        );

        // Exposure 2: same learning word — only the + button records it now.
        await clickInParagraph('second exposure');
        await waitForStatusRow();
        assert.ok(
          await page.evaluate(
            () => document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .add') !== null,
          ),
          '+ recorder renders after the word',
        );
        await page.evaluate(() => {
          document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .add').click();
        });
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelectorAll('.card .met .ex').length === 2,
          { timeout: 5_000 },
        );

        const items = await page.evaluate(() => {
          const card = document.getElementById('iw-popover-host').shadowRoot.querySelector('.card');
          return {
            sentences: [...card.querySelectorAll('.met .ex')].map((e) => e.textContent),
            marks: [...card.querySelectorAll('.met .ex mark')].map((m) => m.textContent),
            width: getComputedStyle(card).width,
            status: document.querySelector('p[id^="iw-sip003-"] span.iw-word')?.dataset.iwStatus,
          };
        });
        assert.equal(items.sentences.length, 2, 'two exposures recorded');
        assert.ok(items.sentences[0].includes('second exposure'), 'newest exposure first');
        assert.deepEqual(items.marks, ['gossamer', 'gossamer'], 'the word is highlighted in every example');
        assert.equal(items.width, '480px', 'popover card is wide enough for example sentences');
        assert.equal(items.status, 'learning', 'classification untouched by the + recorder');
        watcher.assertClean();
        await page.close();
      });
    },
  },
  {
    name: 'popover width follows the setting live; "+" sits after the IPA (SIP-004)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        // chrome.storage lives in the isolated world — write it from an
        // extension page (side panel), exactly like a real settings change.
        const extensionId = (await import('./harness.mjs')).getExtensionId(browser);
        const panel = await (await import('./harness.mjs')).openExtensionPage(
          browser,
          extensionId,
          'sidepanel/sidepanel.html',
        );
        await page.bringToFront();

        const waitForStatusRow = () =>
          page.waitForFunction(
            () =>
              document
                .getElementById('iw-popover-host')
                ?.shadowRoot?.querySelector('.card .status-row button') !== null,
            { timeout: 10_000 },
          );

        // Default: 480 px; head is word · (IPA ·) "+" · close.
        await clickWord(page, 'observe');
        await waitForStatusRow();
        const initial = await page.evaluate(() => {
          const card = document.getElementById('iw-popover-host').shadowRoot.querySelector('.card');
          const classes = [...card.querySelector('.head').children].map((c) => c.className);
          return { width: getComputedStyle(card).width, classes };
        });
        assert.equal(initial.width, '480px', 'default popover width is 480px');
        assert.equal(initial.classes[0], 'lemma', 'head starts with the word');
        assert.ok(initial.classes.includes('add'), '+ recorder is in the head');
        if (initial.classes.includes('phon')) {
          assert.ok(
            initial.classes.indexOf('phon') < initial.classes.indexOf('add'),
            '"+" comes after the IPA',
          );
        }

        // Switch to 640 px; storage.onChanged applies it without a reload.
        await panel.evaluate(() => {
          chrome.storage.sync.set({
            'iw:settings': {
              level: '5k', tagDensity: 'full', taggingEnabled: true, pass1ShowMarks: false,
              onlineFallback: true, tagStyle: 'underline', popoverWidth: 640,
            },
          });
        });
        await page.evaluate(() => {
          document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .close').click();
        });
        await clickWord(page, 'observe');
        await waitForStatusRow();
        const width = await page.evaluate(
          () =>
            getComputedStyle(
              document.getElementById('iw-popover-host').shadowRoot.querySelector('.card'),
            ).width,
        );
        assert.equal(width, '640px', 'width setting applies to the next popover');
        await panel.close();
        await page.close();
      });
    },
  },
  {
    name: 'classifying a double-clicked common word tags it immediately (bug-2026-11-12-001)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        const watcher = watchPage(page, 'fixture');
        await page.bringToFront(); // rAF-starvation guard (SIP-007 lesson)

        // "evening" is common (never tagged); the dblclick path is the only
        // way in. Reproduce a real double-click: word selection + detail 2.
        await page.evaluate(() => {
          const p = document.getElementById('para-common');
          const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          let node = walker.nextNode();
          while (node && !node.nodeValue.includes('evening')) node = walker.nextNode();
          const idx = node.nodeValue.indexOf('evening');
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, idx + 'evening'.length);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          p.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
        });
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .status-row button') !== null,
          { timeout: 10_000, polling: 500 },
        );
        assert.equal(
          await page.evaluate(
            () => document.querySelectorAll('span.iw-word[data-lemma="evening"]').length,
          ),
          0,
          'common word is untagged before classification',
        );

        await page.evaluate(() => {
          const card = document.getElementById('iw-popover-host').shadowRoot.querySelector('.card');
          card.querySelector('button[data-status="learning"]').click();
        });
        // The tagger keys vocabulary by canonical lemma: "evening" (rank 2352)
        // resolves to "even" (rank 253) — the span carries that lemma while
        // wrapping exactly the "evening" occurrence.
        await page.waitForFunction(
          () =>
            [...document.querySelectorAll('span.iw-word[data-lemma="even"]')].some(
              (s) => s.dataset.iwStatus === 'learning' && s.textContent === 'evening',
            ),
          { timeout: 10_000, polling: 500 },
        );
        const info = await page.evaluate(() => {
          const span = [...document.querySelectorAll('span.iw-word[data-lemma="even"]')].find(
            (s) => s.textContent === 'evening',
          );
          return { underlined: getComputedStyle(span).textDecorationLine !== 'none' };
        });
        assert.ok(info.underlined, 'the learning tag is underlined');
        watcher.assertClean();
        await page.close();
      });
    },
  },
  {
    name: "learner's section: absent without a key, auto-mounts with one (SIP-015)",
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const page = await openArticle(browser, baseUrl);
        await clickWord(page, 'observe');
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .lemma')?.textContent === 'observe',
          { timeout: 15_000, polling: 500 },
        );
        // No key configured → no Learner's section mounts at all.
        assert.equal(
          await page.evaluate(
            () =>
              document.getElementById('iw-popover-host').shadowRoot.querySelector('.learners') !== null,
          ),
          false,
          'no learners section without a key',
        );

        // Store a key from an extension page (the options page owns it;
        // writing storage.local from the page context is the same path).
        const extensionId = (await import('./harness.mjs')).getExtensionId(browser);
        const panel = await (await import('./harness.mjs')).openExtensionPage(
          browser,
          extensionId,
          'sidepanel/sidepanel.html',
        );
        await panel.evaluate(() => {
          chrome.storage.local.set({ 'iw:mwKey': 'e2e-key' });
        });
        await page.evaluate(() => {
          document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .close').click();
        });
        await clickWord(page, 'observe');
        // SIP-015: with a key set, the section mounts automatically below
        // the definitions (placeholder state; the fake key's fetch outcome
        // is timing-dependent, so only the mount is asserted here).
        await page.waitForFunction(
          () =>
            document
              .getElementById('iw-popover-host')
              ?.shadowRoot?.querySelector('.card .learners .learners-h') !== null,
          { timeout: 15_000, polling: 500 },
        );
        await panel.evaluate(() => {
          chrome.storage.local.remove(['iw:mwKey']);
        });
        await panel.close();
        await page.close();
      });
    },
  },
  {
    name: '"Phrases with this word": the row lists the Learner\u2019s phrases; a tap opens the phrase stacked (SIP-020)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        // What the two services would have cached: a Learner's entry for
        // "observe" that carries phrases, and answers for the phrase a tap
        // sends. Seeded, so the spec is offline and deterministic (the
        // real dictionary has no run-on phrases for "observe").
        const extensionId = (await import('./harness.mjs')).getExtensionId(browser);
        const panel = await (await import('./harness.mjs')).openExtensionPage(
          browser,
          extensionId,
          'sidepanel/sidepanel.html',
        );
        await panel.evaluate(() => {
          const sense = (definition, example) => (example ? { definition, example } : { definition });
          chrome.storage.local.set({
            'iw:mwKey': 'e2e-key',
            'iw:dictCache6': {
              'mw:observe': {
                e: {
                  lemma: 'observe',
                  senses: [sense('to watch and listen carefully', 'Observe what happens.')],
                  phrases: ['observe on', 'observe from'],
                },
              },
              'observe on': { e: { lemma: 'observe on', senses: [sense('to act on (something)')] } },
              'mw:observe on': {
                e: { lemma: 'observe on', senses: [sense('to act on (something)', 'observed on the news')] },
              },
            },
          });
        });
        await panel.close();

        const page = await openArticle(browser, baseUrl);
        const watcher = watchPage(page, 'phrases');
        await clickWord(page, 'observe');
        await page.waitForFunction(
          () => document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.card .learners .phr-w').length === 2,
          { timeout: 15_000, polling: 500 },
        );
        const listed = await page.evaluate(() => ({
          heading: document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .learners .phr-h').textContent,
          phrases: [...document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.card .phr-w')].map((b) => b.textContent),
        }));
        assert.equal(listed.heading, 'Phrases with observe');
        assert.deepEqual(listed.phrases, ['observe on', 'observe from']);

        // Tap → the phrase opens over the word; its own definition fills
        // the Learner's section; a phrase's card carries no row.
        await page.evaluate(() => {
          [...document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.card .phr-w')]
            .find((b) => b.textContent === 'observe on')
            .click();
        });
        await page.waitForFunction(
          () =>
            document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .head .lemma')?.textContent ===
              'observe on' &&
            document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .learners .def')?.textContent.includes(
              'act on',
            ),
          { timeout: 15_000, polling: 500 },
        );
        const stacked = await page.evaluate(() => ({
          back: document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .back') !== null,
          rows: document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.card .phr').length,
        }));
        assert.equal(stacked.back, true, 'the phrase opens stacked, with ‹ Back');
        assert.equal(stacked.rows, 0, "a phrase's own card has no row");

        // ‹ Back → the word, with its row.
        await page.evaluate(() => {
          document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .back').click();
        });
        await page.waitForFunction(
          () =>
            document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .head .lemma')?.textContent ===
              'observe' &&
            document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.card .learners .phr-w').length === 2,
          { timeout: 15_000, polling: 500 },
        );
        watcher.assertClean();
        await page.close();
      });
    },
  },
  {
    name: 'recording a phrase with "+" releases the word it was reached from; the example marks the phrase (SBFP-017)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const extensionId = (await import('./harness.mjs')).getExtensionId(browser);
        const panel = await (await import('./harness.mjs')).openExtensionPage(
          browser,
          extensionId,
          'sidepanel/sidepanel.html',
        );
        await panel.evaluate(() => {
          const sense = (definition, example) => (example ? { definition, example } : { definition });
          chrome.storage.local.set({
            'iw:mwKey': 'e2e-key',
            'iw:dictCache6': {
              'mw:observe': {
                e: { lemma: 'observe', senses: [sense('to watch carefully')], phrases: ['observe on', 'observe from'] },
              },
              'observe on': { e: { lemma: 'observe on', senses: [sense('to act on (something)')] } },
              'mw:observe on': {
                e: { lemma: 'observe on', senses: [sense('to act on (something)', 'observed on the news')] },
              },
            },
          });
        });
        // The panel stays open to read the vocabulary back.
        const vocab = () =>
          panel.evaluate(
            () =>
              new Promise((resolve) =>
                chrome.storage.local.get('iw:vocab', (found) =>
                  resolve(
                    Object.fromEntries(
                      Object.entries(found['iw:vocab'] ?? {}).map(([k, v]) => [k, { status: v.status, examples: (v.examples ?? []).length }]),
                    ),
                  ),
                ),
              ),
          );
        const page = await openArticle(browser, baseUrl);
        const watcher = watchPage(page, 'phrase-record');

        await clickWord(page, 'observe');
        // Opening the word flags it Unknown — the lookup rule (ADR-0003).
        await page.waitForFunction(
          () =>
            document.querySelector('span.iw-word[data-lemma="observe"]')?.dataset.iwStatus === 'unknown' &&
            document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.card .phr-w').length === 2,
          { timeout: 15_000, polling: 200 },
        );
        assert.deepEqual(await vocab(), { observe: { status: 'unknown', examples: 0 } });

        await page.evaluate(() => {
          [...document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.card .phr-w')]
            .find((b) => b.textContent === 'observe on')
            .click();
        });
        await page.waitForFunction(
          () =>
            document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .head .lemma')?.textContent ===
              'observe on' &&
            document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .learners .def') !== null,
          { timeout: 15_000, polling: 200 },
        );
        await page.evaluate(() => {
          document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .head .add').click();
        });

        // The phrase holds the example and the word is gone from the vocabulary…
        await page.waitForFunction(
          () => document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .met') !== null,
          { timeout: 15_000, polling: 200 },
        );
        assert.deepEqual(await vocab(), { 'observe on': { status: 'unknown', examples: 1 } });
        // …and the page re-judges the word: a candidate again (rank 7,565 at
        // full density), no longer Unknown.
        await page.waitForFunction(
          () => document.querySelector('span.iw-word[data-lemma="observe"]')?.dataset.iwStatus === 'candidate',
          { timeout: 15_000, polling: 200 },
        );
        const recorded = await page.evaluate(() => ({
          marks: [...document.getElementById('iw-popover-host').shadowRoot.querySelectorAll('.card .met mark')].map((m) => m.textContent),
          sentence: document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .met .ex')?.textContent,
        }));
        assert.equal(
          recorded.sentence,
          '“She kept studying for the exam because she wanted to observe how language slowly reveals itself, word by word.”',
        );
        assert.deepEqual(recorded.marks, ['observe']); // each word of the phrase the sentence contains

        // ‹ Back: the word's card claims no status for it any more.
        await page.evaluate(() => {
          document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .back').click();
        });
        await page.waitForFunction(
          () =>
            document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .head .lemma')?.textContent ===
              'observe' &&
            document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .learners .phr-w') !== null,
          { timeout: 15_000, polling: 200 },
        );
        assert.equal(
          await page.evaluate(
            () =>
              document.getElementById('iw-popover-host').shadowRoot.querySelector('.card .status-row button.active')?.dataset.status ??
              null,
          ),
          null,
        );
        watcher.assertClean();
        await page.close();
        await panel.close();
      });
    },
  },
  {
    name: '"mingling" is tagged under its base "mingle", never as "ming"; a click opens "mingle" (SBFP-018)',
    async run() {
      await withHarness(async ({ browser, baseUrl }) => {
        const extensionId = (await import('./harness.mjs')).getExtensionId(browser);
        const panel = await (await import('./harness.mjs')).openExtensionPage(
          browser,
          extensionId,
          'sidepanel/sidepanel.html',
        );
        await panel.evaluate(() =>
          chrome.storage.local.set({
            'iw:dictCache6': {
              mingle: { e: { lemma: 'mingle', senses: [{ partOfSpeech: 'verb', definition: 'to intermix' }] } },
            },
          }),
        );
        await panel.close();

        await setSyncSettings(browser, { tagDensity: 'full' });
        const page = await browser.newPage();
        const watcher = watchPage(page, 'inflection');
        await page.goto(`${baseUrl}/inflection.html`, { waitUntil: 'load' });
        await page.waitForFunction(() => document.querySelectorAll('span.iw-word').length >= 4, {
          timeout: 10_000,
          polling: 200,
        });
        const tags = await page.evaluate(() =>
          [...document.querySelectorAll('span.iw-word')].map((s) => `${s.textContent}[${s.dataset.lemma}:${s.dataset.iwStatus}]`),
        );
        // Each base is beyond the corpus (a candidate under the quiet rule
        // too); the short words one letter shorter than the stem must never appear.
        for (const expected of ['mingling[mingle:candidate]', 'kindled[kindle:candidate]', 'startling[startle:candidate]', 'rustling[rustle:candidate]']) {
          assert.ok(tags.includes(expected), `missing ${expected} in ${JSON.stringify(tags)}`);
        }
        for (const wrong of ['ming', 'kind', 'start', 'rust', 'nest']) {
          assert.ok(!tags.some((t) => t.includes(`[${wrong}:`)), `"${wrong}" tagged: ${JSON.stringify(tags)}`);
        }

        await page.evaluate(() => {
          document.querySelector('span.iw-word[data-lemma="mingle"]').click();
        });
        await page.waitForFunction(
          () =>
            document.getElementById('iw-popover-host')?.shadowRoot?.querySelector('.card .head .lemma')?.textContent ===
            'mingle',
          { timeout: 15_000, polling: 200 },
        );
        watcher.assertClean();
        await page.close();
      });
    },
  },
];
