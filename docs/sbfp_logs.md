# Structured Bugfix Proposal (SBFP) Log

One proposal per analyzed bug report ([raw records](user_feedback/bugs.md)).
Write the proposal before implementing; append the outcome after the PR
merges. Append-only — never rewrite a merged proposal.

---

## SBFP-001 — reader e2e flake: shadow-root tagging stalls without frames

- **Reported:** 2026-11-11 (`bug-2026-11-11-001`)
- **Symptom:** `launcher opens the reader with the extracted, tagged article`
  fails intermittently (~1/12 runs) on `assert.ok(state.taggedLemmas.includes('serendipity'))`
  — the reader renders, but zero `span.iw-word` appear inside its shadow root.
- **Root cause (two layers):**
  1. `Tagger.scan()` advanced only via `requestAnimationFrame`. Chrome produces
     no frames for an idle page (headless steady-state, hidden/occluded tabs),
     so a scan scheduled after the page settled could stall forever with the
     article untagged.
  2. The test sampled `taggedLemmas` immediately after `.article h1` appeared;
     the first wrap batch is always ≥1 frame/timer away, so even a healthy
     scan can lose the sample race.
- **Evidence:** instrumented runs — a fresh rAF callback failed to fire within
  800ms on a `visibilityState: 'visible'` page in 3/10 headless runs; one run
  showed `sampled: [] → settled: []` (tags never appeared, 400ms+).
- **Fix:**
  - `src/content/tagger.ts`: each batch awaits `nextBatchSlot()` — a frame
    raced against a 150ms timer fallback. Frame-flowing pages pace unchanged;
    frame-starved scans still finish. (Also removes a real-browser hazard:
    background tabs previously got zero tagging progress.)
  - `tests/e2e/reader.e2e.mjs`: test 1 waits for the three expected lemmas
    before sampling (same pattern the exit/popover test already used).
  - `vitest.config.ts`: `name: 'unit'` so `npm run test:unit` (`--project
    unit`) resolves again (pre-existing breakage found during diagnosis).
- **Verification:** typecheck clean; unit 95/95; e2e 24/24; the failing test
  looped 20/20 pass (was ~1/12 failures).
- **Risks / edge cases:** with the budget hit repeatedly (true frame
  starvation), batches run at ≥150ms intervals — slower but still progressing;
  timer throttling in real hidden tabs bounds throughput, never correctness.
- **Outcome:** merged as PR-8 (`pr/08-reader-e2e-flake`, PR #1, commit `0f6dcc8`).

---

## SBFP-002 — context-menu lookup and double-click show no popover

- **Reported:** 2026-11-11 (`bug-2026-11-11-002`)
- **Symptom:** right-click a selected word → "Look up … with ImmerseWord" does
  nothing (no popover); double-clicking a word does nothing either.
- **Root cause:**
  1. The `IW_SHOW_LOOKUP` content-script handler only acted when a tagged
     `span.iw-word[data-lemma=…]` existed. Any word that is not tagged —
     common words inside the level band, known/ignored words, tagging still
     scanning, or tagging disabled — resolved to `shown: false` with no UI.
     This violates PRD U8 ("look up any word via right-click even when
     tagging is off").
  2. Double-click lookup was never implemented — no `dblclick` handler
     exists; it only worked incidentally on already-tagged words via the
     single-click delegation.
  3. (Minor) the SW menu handler took `selectionText.split(/\s+/)[0]`
     verbatim, keeping trailing punctuation ("word," → lookup misses).
- **Fix:**
  - `service-worker.ts`: extract the lemma with the shared tokenizer (first
    clean word token of the selection).
  - `content/index.ts`: `IW_SHOW_LOOKUP` opens the popover for ANY word —
    tagged span preferred as anchor (scroll + click, unchanged), otherwise
    anchored to the selection; no tagging gate (U8).
  - `content/index.ts`: new `dblclick` delegation — double-click selects the
    word natively; the handler looks it up, anchored to the selection rect,
    skipping editable/form surfaces and the popover's own UI; tagged words
    stay on the single-click path (no double lookup flicker).
  - `content/popover.ts`: `openFor`/`position` accept `HTMLElement | Range`
    so the popover anchors to the exact selection rect, not the paragraph.
  - `docs/PRD.md` F2: document double-click alongside click/right-click.
- **Verification plan:** new e2e cases — context-menu message for an
  untagged word ("house") shows the popover; real double-click on an
  untagged word ("evening") shows the popover; existing gates green.
- **Risks / edge cases:** empty/cleared selection → popover falls back to
  viewport-centered; acronyms skipped; dblclick inside inputs/textareas/
  contentable or on toolbar buttons ignored; popover-over-popover blocked.
- **Outcome:** fixed in PR-12 (`pr/12-lookup-any-word`). Verification: new
  e2e cases pass — context-menu lookup for untagged "house", double-click
  lookup for untagged "evening" (headless CDP cannot synthesize a native
  dblclick gesture, so the test reproduces the gesture's DOM effects:
  word selection + bubbling dblclick with detail 2); typecheck, unit 95/95,
  e2e 26/26.

---

## SBFP-003 — wrong lemmas: possessives, ing/ed fallbacks, -ly adverbs

- **Reported:** 2026-11-11 (`bug-2026-11-11-003`)
- **Symptom (as reported):** "market's"/"vendor's" mishandled; `shaping`
  should resolve to `shape`; `roughly` must not collapse to `rough`;
  `embedding` → "no definition for embedd"; `overstated → overstat`,
  `disgruntled → disgruntl`, `shaping → shap`.
- **Root cause (verified against the shipped data):**
  1. Possessives: the tokenizer keeps `market's` as one token (correct for
     display), but the lemmatizer never strips `['’]s` — every possessive
     is unranked (rank 0), so common-word possessives get tagged as
     ultra-rare with the garbage lemma `market's`.
  2. Rare-word fallback (`FALLBACK_RULES`) returns the first candidate of
     length ≥ 3 with no validation and worst-first ordering: bare stem
     before e-restore/dedup → `embedding→embedd`, `overstated→overstat`,
     `disgruntled→disgruntl`. Pass-1 validated rules have the same ordering
     flaw when bare and e-restored stems are both listed (`hoped→hop`).
  3. `-ly` is treated as inflectional: listed adverbs with their own
     dictionary headwords (`roughly`, freq 8296, in dict-core) collapse to
     the adjective (`rough`) because `resolveForm` prefers the lower rank.
  4. The dictionary service never lemmatizes: raw tokens from the
     double-click/context-menu paths (`shaping`, `market's`) go straight to
     core/API and miss.
- **Fix:**
  - `lemmatizer.ts`: strip `['’]s$` on entry; shared `edIngCandidates()`
    ordering — doubled consonant → dedup (`embedd→embed`), vowel + e-drop
    consonant (p b t d c g v z m k f s) → e-restore first (`shap→shape`,
    `overstat→overstate`, `hop→hope`), consonant+l → e-restore first
    (`disgruntl→disgruntle`), otherwise bare first (`glisten`, `walk` stay)
    — applied in both validated Pass 1 and the rare-word fallback.
  - `dictionary.ts`: surface-first resolution — a surface with its own core
    entry keeps itself (`roughly`, `evening`, `slowly`, `shaping` are
    headwords); only a core miss resolves via a core-validated lemmatizer
    (`market's`→`market`, `hoped`→`hope`), and the resolved form must itself
    be a headword, else the surface stays as the cache/API key
    (`embedding` queries the API as itself).
  - Design pivot during implementation: the first cut collapsed `-ing`
    forms before checking the surface (and kept listed `-ly` surfaces in
    the tagger). Both broke in review: `evening`→`even` (wrong word's
    entry) and `slowly` (rank 5048) became a tagging candidate at the
    default level. Settled rule: headword surfaces are authoritative in the
    dictionary; the tagger's `-ly` band behavior is unchanged.
- **Verification plan:** unit — lemmatizer (all reported pairs, `hoped→hope`
  vs `hopped→hop`, `glistened→glisten` regression), dictionary service
  (surface-first + possessive + API-key behavior), tagger (possessives:
  `family's` untagged, `vendor's` tagged with lemma `vendor`); e2e —
  `DICT_LOOKUP` keeps `roughly`, resolves `market's`→`market` through the
  real worker + core data.
- **Risks / edge cases:** gerunds with own entries show their own
  definition (`shaping` shows the "process" noun, not `shape`'s entry) —
  a real, on-topic definition either way, never `shap`; fallback remains
  best-effort for words absent from every list; `ll` excluded from dedup
  (`polling→poll`, `controlling→control` via late dedup candidate).
- **Outcome:** fixed in PR-13 (`pr/13-lemma-quality`). Gates: typecheck,
  unit 101/101, e2e 27/27. Spot check on the shipped data: all six reported
  words produce sane tagger keys and popover lookups on every path.

---

## SBFP-004 — brands and domain names tagged as unknown words

- **Reported:** 2026-11-11 (`bug-2026-11-11-004`)
- **Symptom:** in "hashes, external IPs, domains and URLs (VirusTotal,
  abuse.ch, AbuseIPDB, GreyNoise, urlscan.io)" the tagger flags
  VirusTotal, AbuseIPDB, GreyNoise, urlscan — product names, brands, and
  domain components.
- **Root cause (verified on the shipped corpus):**
  1. Mixed-case compounds are one token with no interior boundaries;
     lowercased (`virustotal`) they are unlisted → rank 0 → "rarer than
     every band" → always tagged. `isAcronym` only catches pure ALL-CAPS.
  2. Acronym plurals (`URLs` rank 9196, `IPs` 9663) and TLD pieces (`io`
     8996) sit just beyond the 5k band → tagged as ordinary rare words.
  3. `urlscan` is all-lowercase — indistinguishable from a rare word at
     token level; only its raw-text context (`.io` immediately after, or a
     `.` immediately before for TLD pieces) identifies it as a hostname
     component.
- **Fix:**
  - `tokenizer.ts` `isBrandLike()`: interior case boundary
    (`/[a-z][A-Z]/` — VirusTotal, AbuseIPDB, GreyNoise, iPhone, McDonald)
    or pluralized acronym (`/^[A-Z]{2,}s$/` — URLs, IPs, IDs); classify()
    skips them like acronyms.
  - `tagger.ts` `insideHostname()`: a token whose raw text is immediately
    followed by `.letters` (urlscan in urlscan.io, abuse in abuse.ch) or
    immediately preceded by `.` (io, ch, com pieces) is a hostname
    component — never tagged.
  - User-initiated lookups (double-click / context menu) still work on any
    string by design; only automatic tagging skips these shapes.
- **Verification plan:** unit — the reported sentence tags none of the
  brand/domain/acronym tokens while still tagging ordinary rare words;
  e2e — the sentence injected into the live page tags none of them (with a
  sentinel rare word proving the rescan ran).
- **Risks / edge cases:** CamelCase detection cannot distinguish a brand
  from a legitimately rare CamelCase neologism — both are proper nouns and
  skipping is correct; a rare word in typo'd no-space-after-period text
  ("word.Io") is skipped — acceptable collateral; hostname detection is
  single-text-node scoped (components split across nodes are not joined).
- **Outcome:** fixed in PR-14 (`pr/14-brand-domain-tagging`). Gates:
  typecheck, unit 102/102, e2e 28/28 — including the reported sentence
  asserted end-to-end on the live page.

---

## SBFP-005 — contractions tagged as unknown words

- **Reported:** 2026-11-11 (`bug-2026-11-11-005`)
- **Symptom:** "you're", "I'm", "you'll" tagged as unknown words; reporter
  notes the list is not exhaustive ("I can't recognize them all").
- **Root cause (verified on the shipped corpus):** the tokenizer keeps
  apostrophe forms as single tokens (right for display), but the corpus has
  no rank for them and the lemmatizer only reduces possessive `'s`. Every
  clitic contraction (`you're`, `I'm`, `you'll`, `can't`, `won't`,
  `don't` …) and fixed apostrophe form (`o'clock`, `ma'am`) resolves to
  itself at rank 0 → "rarer than every band" → tagged at every level.
  (`it's`, `John's` are fine since PR-13's possessive strip.)
- **Fix (class-wide, not a suffix list):** in `classify()`, after
  `resolveForm`, a lemma that STILL contains an apostrophe and ranks 0 is
  not vocabulary — no analysis could make sense of it — skip it like
  acronyms/brands. Possessives keep working because `resolveForm` strips
  `'s` first ("vendor's" → "vendor" ranks-or-not without an apostrophe and
  stays taggable).
- **Verification plan:** unit — the reported contractions plus `can't`,
  `won't`, `o'clock`, `ma'am` untagged while `vendor's`→vendor and
  ordinary rare words still tag; e2e — contraction sentence on the live
  page (sentinel-proven rescan) tags none of them.
- **Risks / edge cases:** a rare word that happens to contain an apostrophe
  and is absent from all lists is skipped — English has no such learnable
  vocabulary (contractions/possessives/fixed forms only); user-initiated
  lookups still accept any string.
- **Outcome:** fixed in PR-15 (`pr/15-contractions`). Gates: typecheck,
  unit 103/103, e2e 29/29 — contraction sentence (straight and curly
  apostrophes) asserted end-to-end on the live page.

---

## SBFP-006 — transient core-dictionary load failure is cached forever

- **Reported:** 2026-11-11 (`bug-2026-11-11-006`)
- **Symptom:** after reloading the unpacked extension, chrome://extensions
  shows: "[ImmerseWord] core dictionary failed to load: TypeError: Failed
  to fetch" in `background/service-worker.js`.
- **Root cause:** `corePromise ??= loadCore().catch(...)` caches the
  rejection's null result for the worker's whole lifetime. A single
  transient fetch failure — classically the old worker being torn down
  mid-load when the extension is reloaded, exactly the reported scenario —
  permanently degrades every later lookup to API-only (or "no definition"
  when offline). The `console.error` also surfaces in the extension Errors
  dialog, which is how the user noticed.
- **Fix:** on load failure, clear `corePromise` so the next lookup retries,
  and log at `console.warn` ("unavailable, will retry") — transient
  teardown noise no longer lights up the Errors badge; a genuinely missing
  file retries cheaply per lookup.
- **Verification plan:** unit — `loadCore` failing once then succeeding:
  first lookup degrades (no core), second lookup resolves from core without
  a worker restart; existing gates green.
- **Risks / edge cases:** a permanently missing core file now logs a warn
  per lookup and retries the fetch each time — a packaged-resource fetch,
  negligible cost.
- **Outcome:** fixed in PR-16 (`pr/16-core-load-retry`). Gates: typecheck,
  unit 104/104, e2e 29/29.

---

## SBFP-007 — classifying a double-clicked common word never tags it

- **Reported:** 2026-11-12 (`bug-2026-11-12-001`)
- **Symptom:** double-click a word that is *not* a candidate (common, inside
  the level band — never wrapped by the tagger), classify it **Learning** or
  **Unknown** in the popover → nothing happens on the page. The word is never
  tagged or underlined, contradicting PRD F1 and ADR-0003 ("learning/unknown —
  always shown"). Tagged (candidate) words classify fine.
- **Root cause (three layers):**
  1. `Tagger.classify` checks the frequency band **before** the personal
     vocabulary: a within-band token returns `null` early, so a `learning`/
     `unknown` status can never produce a tag — the personal layer was meant
     to *override* the band (ADR-0003 layer 2), but only did so for words
     that were already rare.
  2. Even with (1) fixed, the word's text node was consumed by the initial
     scan (`processed` set), and `refreshStatus` only mutates existing
     `span.iw-word` elements — nothing re-examines already-processed nodes,
     so the new status never materializes as a span.
  3. The dblclick/context-menu lookup paths classify under the **raw
     surface** ("evening"), while the tagger's vocab key is the canonical
     resolved form — `resolveForm("evening")` = "even" (rank 2352 vs 253:
     the lemma outranks the surface, so it wins per `frequency.ts`). The
     keys never meet, so even (1)+(2) left the word untagged. Tagged-span
     popovers never hit this — their `data-lemma` is already canonical.
- **Evidence:** `src/content/tagger.ts` `classify` (band check at the
  `isRarerThan` guard precedes `vocab.statusOf`); `refreshStatus` queries
  existing spans only; `collectTextNodes` rejects `processed` nodes;
  `public/data/frequency.json` ranks evening=2352, even=253 →
  `resolveForm` returns the lemma. Repro in e2e conditions: dblclick
  "evening" → Learning → zero matching spans on the page.
- **Fix:**
  - `classify` reordered to honor ADR-0003's layering: acronym/brand/
    contraction guards first, resolve the lemma, then **vocab status before
    the band check** — `known`/`ignored` → null, `learning`/`unknown` → tag
    with that status regardless of band; only then the candidate band check.
  - New `Tagger.rescan(root)`: same batched loop as `scan`, but
    re-examines already-processed nodes too (wrapping is idempotent —
    wrapped tokens were split off the node, so no double-wrapping).
  - `content/index.ts`: on any classification to `learning`/`unknown`
    (popover path and side-panel `storage.onChanged` path), `rescan` the
    page body and the reader's live article so all occurrences — including
    previously untagged common ones — get wrapped; per-root scan
    invalidation makes overlapping calls safe.
  - `content/popover.ts`: `openFor` gains an optional `vocabKey` — the
    display word still drives the dictionary lookup ("evening" keeps its
    own definition), while every vocabulary interaction (status, examples,
    `onStatusChange`) keys the canonical form. The content script resolves
    it via the frequency index for the dblclick and context-menu paths.
- **Verification plan:** unit — classify returns `learning`/`unknown` for a
  within-band word with a vocab status; scan initially skips it, `rescan`
  after the status lands wraps it (and inflected surfaces share the lemma);
  known/ignored still never tag; popover classifies under `vocabKey` while
  looking up the display word. e2e — dblclick "evening" → Learning → a
  `span.iw-word` with the canonical lemma `even` and status `learning`
  appears wrapping exactly the word "evening"; existing gates green.
- **Risks / edge cases:** `classify` now resolves a lemma for every token
  (previously only rare ones) — one extra Map lookup per token inside
  already batched scans, negligible; contractions stay untaggable (the
  apostrophe guard runs before the vocab check, preserving bug-2026-11-11-005);
  classifying from the side panel now also triggers a rescan (cheap, and
  correct — same requirement); words inside links/code stay untouchable
  (skip filter unchanged); the `vocabKey` split means a dblclicked word
  whose canonical lemma differs ("evening" → "even") classifies under the
  canonical lemma — exactly how the tagger already treats those tokens.
- **Outcome:** fixed in PR-22 (`pr/22-tag-classified-common-words`). Gates:
  typecheck, unit 136/136, e2e 36/36. Layer 3 (the lemma-key mismatch) only
  surfaced when the first e2e run of the repro stayed red after layers 1–2 —
  the fix was extended with the popover `vocabKey` and verified with the
  real-corpus ranks (evening 2352 / even 253).

---

## SBFP-008 — Pass 1 "faint candidate marks" never renders (light DOM and reader)

- **Reported:** 2026-11-16 (`bug-2026-11-16-001`, found by code analysis)
- **Symptom:** with F6's "Pass 1 behavior" set to *faint marks*
  (`pass1ShowMarks: true`), candidate words in Pass 1 show **no decoration**
  anywhere — identical to the hide-entirely mode, on regular pages and in
  the immersive reader alike.
- **Root cause:** in `tag-css.ts`, the compound Pass 1 selector was built by
  passing `attr('data-iw-pass="1"][data-iw-p1-marks]')` — the argument
  already closed its own bracket, and `attr()` appends the closing bracket,
  emitting `html[data-iw-pass="1"][data-iw-p1-marks]]` (and the
  `:host-context(...)` shadow equivalent). CSS error recovery silently drops
  the entire rule. The hand-copied `public/content/content.css` faithfully
  reproduced the broken generator output, so every scope was affected.
  (Initial analysis blamed the hand copy and credited the generator —
  the parity test added below disproved that within the first run: the
  mismatch sat on the generated side.)
- **Evidence:** `src/content/tag-css.ts` `passCss()` line
  `${attr('data-iw-pass="1"][data-iw-p1-marks]')}` vs `attr()`'s
  `` (a) => `html[${a}]` ``; the committed file and the generated CSS both
  contain `p1-marks]]`. Every other rule matches. Nothing caught it: no
  test compared file with generated source, and the e2e pass tests run
  with the default `pass1ShowMarks: false`, so the rule never fired under
  test.
- **Fix:**
  - `src/content/tag-css.ts`: `attr()` now takes variadic `name="value"`
    expressions and adds all brackets itself (`html[a][b]`); the compound
    rule passes two arguments. Bracket-closing lives in exactly one place.
  - `public/content/content.css`: drop the stray `]` so the hand copy
    matches the corrected generator (dist/ refreshes on the next
    `npm run build`; it is untracked build output).
  - `tests/unit/content-css.test.ts` (new): the generated
    `TAG_CSS + tagStyleCss('light') + passCss('light')` must appear in the
    committed file (whitespace-normalized containment) — the "keep in
    sync" invariant becomes machine-checked; plus an exact-selector
    assertion for the p1-marks rule in both scopes.
  - `tests/e2e/passes.e2e.mjs` (new case): enable `pass1ShowMarks` via
    `chrome.storage.sync` from the panel, start a session, assert a
    candidate computes `underline|dotted` in Pass 1 — render-level proof
    in a real browser, in the default-off configuration the suite never
    covered.
- **Verification plan:** unit — parity test passes on the fixed pair and
  fails if any generated rule drifts; exact-selector test pins the
  compound selector. e2e — new Pass 1 case shows faint candidate marks
  (`underline|dotted`) while the default-mode case still shows none;
  existing gates green.
- **Risks / edge cases:** the parity test pins the file to the generated
  source — future tag-CSS changes must be made in `tag-css.ts` and the
  file regenerated (the documented workflow; the header already instructs
  it). Whitespace normalization tolerates formatting drift only, which is
  the intent. The e2e case mutates `chrome.storage.sync`; it restores the
  default after the assertion so later specs see the stock configuration.
- **Outcome:** fixed in PR-23 (`pr/23-pass1-marks-selector`). Gates:
  typecheck, unit 138/138, e2e 37/37.

---

## SBFP-009 — store upload rejected: `key` field in packaged manifest

- **Reported:** 2026-11-16 (`bug-2026-11-16-002`)
- **Symptom:** uploading the submission zip to the Chrome Web Store
  Developer Dashboard fails with "There was a problem uploading your file.
  Please try again. key field is not allowed in manifest."
- **Root cause:** `public/manifest.json` pins a public `key`
  (`scripts/gen-key.mjs`) so the unpacked dev extension has a deterministic
  ID — the e2e harness *requires* it (`harness.mjs` throws without it and
  derives the ID from the DER key). The store, however, assigns its own
  key/ID at upload and its validator rejects any submitted manifest that
  already contains `key`. The submission zip was produced by zipping
  `dist/` as-is, so the dev `key` shipped inside it. Nothing in the repo
  produced a store-legal package — the defect is a missing packaging step,
  not a wrong manifest.
- **Evidence:** dashboard error above; `public/manifest.json` `key` field;
  `tests/e2e/harness.mjs:28` (`manifest.json has no "key" — run
  node scripts/gen-key.mjs`); the zip was created manually via
  `zip -qr ../immerseword-1.0.0.zip .` from `dist/` (2026-11-16 session).
- **Fix:**
  - `scripts/package.mjs` (new): stages `dist/` to a temp dir, removes the
    `key` field from the staged `manifest.json` (dev `dist/` and the e2e
    pipeline keep the key), validates the staged manifest still parses and
    still matches `dist/` otherwise, then zips the staging dir to
    `immerseword-<version>.zip` at the repo root via the system `zip`.
  - `package.json`: `npm run package` = `npm run build && node
    scripts/package.mjs` — one command to a store-legal artifact; the
    output zip is already gitignored (`immerseword-*.zip`).
  - `tests/unit/package.test.ts` (new): the key-stripper removes only
    `key` (everything else byte-identical, version untouched); a
    regression guard asserts `public/manifest.json` still *has* the key
    (the e2e stable-ID contract stays locked).
  - `CHROMEWEBSTORE.md` packaging notes: upload package must come from
    `npm run package`, never a raw zip of `dist/`.
- **Verification plan:** unit — stripper + key-presence guards; shell —
    `npm run package`, then `unzip -p` the artifact and assert no `key`
    member while `dist/manifest.json` still has it; standard gates green
    (e2e re-proves the dev key path).
- **Risks / edge cases:** after the store assigns its own ID, the
    published extension ID will differ from the dev ID (expected; noted in
    packaging notes — nothing today depends on the public ID); if the
    system lacks `zip`, the script fails loudly (same class of local-tool
    dependency the repo already has via puppeteer/sharp).
- **Outcome:** fixed in PR-26 (`pr/26-package-without-key`). Gates:
  typecheck, unit 140/140, e2e 37/37. Packaged artifact verified:
  zip manifest has no `key` member (`unzip -p immerseword-1.0.0.zip
  manifest.json`), while `dist/manifest.json` keeps the pinned dev key.

---

## SBFP-010 — dashboard icon upload fails: icons 3.125× declared size, no guideline-compliant store icon

- **Reported:** 2026-11-16 (`bug-2026-11-16-003`)
- **Symptom:** uploading the 128×128 icon to the Developer Dashboard
  fails; user asks for a new store icon per
  https://developer.chrome.com/webstore/images#icons.
- **Root cause (two layers):**
  1. `scripts/gen-icons.mjs` renders the SVG with `density: 300`, but
     sharp/librsvg treats SVG user units as 72 dpi — every "128px" icon
     comes out **533×533** (128 × 300/72), "48" as 200×200, "16" as
     67×67. Chrome scales manifest icons to whatever it needs without
     validating dimensions, so dev loads and e2e never surfaced it; the
     dashboard, however, validates strictly and rejects a 533×533 upload
     in the 128-icon slot.
  2. Even at the right size, the manifest icon is the wrong *artwork
     format* for the dashboard: the store guidelines require the icon
     upload to be 128×128 PNG whose square artwork occupies ~96×96 with
     ~16 px of transparent padding per side (full-bleed opaque images get
     auto-framed; edges/shadows discouraged; must work on light and dark
     backgrounds). No such artifact existed — the dashboard upload needs
     its own file, distinct from the in-zip manifest icons.
- **Evidence:** `sharp('public/icons/icon-128.png').metadata()` →
  533×533 (also 16→67, 48→200); `gen-icons.mjs` line
  `sharp(Buffer.from(svg(size)), { density: 300 })` with no resize;
  guidelines page (fetched 2026-11-16): "The actual icon size should be
  96x96 … an additional 16 pixels per side should be transparent
  padding, adding up to 128x128 total image size."
- **Fix:**
  - `gen-icons.mjs`: after the density-300 render (kept for crisp
    text), `resize(size, size)` to the exact declared pixel size —
    outputs are now truly 16/48/128.
  - New store-icon artifact: same script renders
    `store/icons/store-icon-128.png` — 128×128 RGBA, brand tile
    artwork at 96×96 centered (16 px transparent padding per side),
    flat, front-facing, no edge, legible on light and dark.
  - `CHROMEWEBSTORE.md`: store-icon row points at the new artifact with
    the guideline rationale; notes manifest icons ≠ store upload.
- **Verification plan:** script asserts each output's metadata matches
  its declared size (hard error otherwise, so density regressions
  can't slip through again); store icon verified 128×128 with alpha
  and an opaque bounding box of ~96×96 centered; standard gates green
  (e2e reloads the extension with the resized manifest icons).
- **Risks / edge cases:** manifest icons change pixel size (533→128
  etc.) — content identical after downscale, and correct-sized source
  art is strictly better for toolbar rendering; store icon keeps the
  transparent padding so the store renders the artwork unframed, per
  the "no alpha → auto 12px rounded frame" note in the guidelines.
- **Outcome:** fixed in PR-27 (`pr/27-store-icon`). Gates: typecheck,
  unit 140/140, e2e 37/37. Verified: manifest icons exactly
  16/48/128 px; `store/icons/store-icon-128.png` is 128×128 RGBA with
  a 96×96 opaque artwork box centered (16 px padding).

---

## SBFP-011 — non-English words tagged: rank-0 conflates "rare English" with "not English"

- **Reported:** 2026-11-24 (`bug-2026-11-24-001`)
- **Symptom:** pages mark many non-English words (transliterations,
  foreign vocabulary, name-like strings) as candidates, in every density
  mode — "too much none English words been tagged".
- **Root cause:** the candidate rule treats **rank 0** (absent from the
  bundled 20k frequency list) as "rarer than every band" — i.e. rare
  *English*. But rank 0 also describes every token that simply is not
  English at all: a frequency list proves membership of its 20k entries,
  nothing about the rest of the language, let alone other languages.
- **Evidence:** `frequency.isRarerThan` (`r === 0 || …`); `tagger.classify`
  rank-0 path; repro: any pinyin/romanized string on a page gets a
  dotted mark.
- **Dictionary survey (reporter asked for OED):** OED is proprietary with
  no offline dump — unusable. WordNet 3.1 (~155k curated lemmas,
  Princeton license, attribution already shipped, index parser already in
  `build-data.mjs`) is the validated offline lexicon that fits this
  project. SCOWL/hunspell (permissive, spell-checker grade) and
  Wiktionary extractions (MIT, but permissive to the point of admitting
  junk) noted as alternatives.
- **Fix:**
  - `build-data.mjs` emits `public/data/english.json` — the union of
    single-word lowercase lemmas across WordNet's four POS index files
    (the same `/^[a-z]+$/` filter `parseIndex` already applies).
  - Manifest `web_accessible_resources` adds `data/english.json`.
  - `content/index.ts` loads it and hands the tagger an `isEnglish`
    predicate; `tagger.classify` gates the rank-0 path in **both**
    densities: unlisted + not in the lexicon → never tagged; unlisted +
    in the lexicon → the "really complex English" candidate as before.
    Statuses (learning/unknown) still override — the user's own
    classifications are truth regardless of lexicons.
  - Popover definition-links (`isLinkable`) get the same gate for
    consistency.
- **Verification plan:** unit — classify matrix (unlisted+English →
  candidate; unlisted+non-English → null; both densities; statuses
  override); data — english.json contains the fixture's rare English
  (petrichor, gossamer, serendipity, tintinnabulation, defenestration,
  susurrus) and excludes non-English probes; e2e — a mixed-language
  paragraph tags the English rare words and none of the non-English ones.
- **Risks / edge cases:** loanwords genuinely in English dictionaries
  (schadenfreude) tag — correct, they are English now; rare English
  absent from WordNet (~rare, e.g. very new coinages) goes untagged —
  acceptable, dblclick still reaches them; data grows (~1 MB raw JSON,
  compresses well in the store zip); no new license (WordNet attribution
  already shipped).
- **Outcome:** fixed in PR-37 (`pr/37-english-validation`). Gates:
  typecheck, unit 162/162, e2e 40/40 (new live-page case: a mixed-language
  paragraph tags only the validated-English rare word). english.json =
  77,561 lemmas / 0.86 MB; store zip 1.0.2 = 961 KB. One consequence
  recorded: "petrichor" postdates WordNet 3.1 and is now untagged — the
  fixture vocabulary swapped it for "effulgence" (WordNet ✓ rank 0 ✓).

---

## SBFP-012 — Learner's lookups fail on every real word: normalizer built from an invented shape

- **Reported:** 2026-11-25 (`bug-2026-11-25-002`)
- **Symptom:** tapping "Still don't understand?" always yields "The
  Learner's dictionary has no entry for this word." — for words the
  dictionary certainly has.
- **Root cause (verified against MW's official JSON structure docs):**
  the real Learner's response nests senses as **tagged tuples** —
  `def[].sseq[][] → ["sense", { sn, dt: [["text", …], ["vis", […]] }] ]`,
  with `pseq`/`sen` variants. `normalizeMwLearnersEntry` (SIP-012) was
  written against a hand-invented fixture using `def[].senses[]` — a key
  that does not exist in real responses. Every real entry parsed to
  `null`, was treated as a miss, and was **negative-cached for 7 days**
  (`mw:<lemma>`), making the failure look permanent. Compounding it,
  fetch throws (network/timeout) also mapped to the same "no entry"
  message, hiding connectivity causes behind a false claim.
- **Evidence:** dictionaryapi.com JSON structure reference (sseq/sense
  tuples, `{bc}`/`{it}` markers, `hwi.hw` asterisks); the unit fixture
  `MW_LEARNERS_FIXTURE` in dictionary.test.ts — invented, passing.
- **Fix:**
  - Normalizer walks the real shape: `def[].sseq[]`, handling `sense`
    tuples (and `sense` inside `pseq`), skipping `sen`/`bs`; part of
    speech from the top-level `fl`; `{bc}` and other `{…}` markup
    stripped from text and examples.
  - New `network` reason for fetch throws/timeout (never negative
    cached; SW console warns) with its own popover message; `notfound`
    reserved for genuine misses.
  - **Cache version bump** (`iw:dictCache` → `iw:dictCache2`): the 7-day
    negative entries written by the broken normalizer must not survive
    the fix.
  - Unit fixtures replaced with the documented real shape (+ pseq and
    `{bc}` cases); the invented SIP-012 fixture removed.
- **Verification plan:** unit — real-shape fixture parses (senses,
  examples, phonetics, POS); pseq nesting; marker cleanup; network-throw
    → reason `network` without negative caching; genuine miss →
    `notfound` + cached. Full gates green.
- **Risks / edge cases:** exotic sense constructs (`bs`, `ri`, `snote`)
  are skipped rather than rendered — fewer senses, never wrong ones;
  existing users' caches reset once (refill on demand).
- **Outcome:** fixed in PR-40 (`pr/40-mw-shape`). Gates: typecheck,
  unit 176/176, e2e 42/42. Fixtures replaced with the documented real
  shape (sseq/sense/pseq, {bc}/{wi} markup, suggestion arrays); network
  failures report their own reason and are never cached; the cache
  version bump orphans every poisoned negative entry. v1.0.5 packaged.

---

## SBFP-013 — Learner's requests went to a host the API doesn't serve

- **Reported:** 2026-11-25 (`bug-2026-11-25-003`)
- **Symptom:** after the SBFP-012 shape fix, on-demand learner's lookups
  still fail for every word.
- **Root cause (from the official product page the reporter linked):**
  the documented endpoint is
  `https://www.dictionaryapi.com/api/v3/references/learners/json/<word>?key=…`
  — SIP-012 called **`api.dictionaryapi.com`**, a host the service does
  not answer on. Unit tests inject the fetcher (URL host never
  validated) and e2e makes no live calls, so no gate could catch it.
  Additionally, the Learner's sample shows pronunciations in an `ipa`
  field (`prs: [{ ipa: "ˈæpəl" }]`), not `mw` — phonetics would have
  silently dropped even with the right host.
- **Fix:** request host → `www.dictionaryapi.com`; phonetics read
  `ipa ?? mw`; the unit fixture rebuilt from the page's "apple" sample
  (sseq/sense tuples, ipa, {it} markup, shortdef present but unused).
- **Process changes recorded with this fix (reporter-directed):**
  1. **Version bumps are manual** — never bump automatically; the
     maintainer bumps after testing the packaged zip (added to
     AGENTS.md; this fix ships at 1.0.5, un-bumped).
  2. External-API URLs and fixtures must come from the vendor's own
     product/endpoint documentation (this is the second consecutive
     bug caused by writing them from memory).
- **Verification plan:** unit — the fetched URL is asserted to start
  with the documented `https://www.dictionaryapi.com/api/v3/references/
  learners/json/` prefix (host regressions now fail tests); fixture
  round-trips the official sample; full gates green.
- **Risks / edge cases:** none beyond the request itself; cache keys
  unchanged from SBFP-012.
- **Outcome:** fixed in PR-41 (`pr/41-mw-host`). Gates: typecheck,
  unit 176/176, e2e 42/42. The fetched URL prefix is now pinned to the
  documented `https://www.dictionaryapi.com/api/v3/references/learners/
  json/` in tests (host regressions fail CI); phonetics read
  `ipa ?? mw` per the official sample. Version intentionally NOT
  bumped — maintainer-directed bumps only (AGENTS.md); the test zip
  remains 1.0.5.

---

## SBFP-014 — dev media host dead (404s); accent labels must always render

- **Reported:** 2026-12-01 (`bug-2026-12-01-004`)
- **Symptom:** MW audio buttons play; dictionaryapi.dev ones never do.
  Bare 🔊 buttons appear when the accent can't be inferred.
- **Root cause (recorded live evidence, 2026-12-01):** the URLs the dev
  API returns (`api.dictionaryapi.dev/media/pronunciations/en/<word>-<cc>.mp3`)
  do not serve — HTTP 403 for non-browser agents and **404 with browser
  headers** across probed files (hello-uk, hello-au, water-us, water-uk,
  serendipity-us). The provider's media host is dead while the API keeps
  returning the links. Not fixable client-side.
- **Fix:** stop collecting dev audio (dead buttons are worse than none);
  pronunciation audio comes from Merriam-Webster only (US). Accent
  labeling becomes total: UK patterns (-uk/-gb/_gb_) → "🔊 UK",
  everything else (incl. MW and unknown URLs) → "🔊 US" — a button
  without an accent no longer renders. UK audio returns when a live
  source exists (candidates: a future provider or bundled Wikimedia
  files — out of scope).
- **Verification plan:** unit — dev normalizer collects no audio
  (documents the dead host); MW URL→button label "🔊 US"; -uk URL →
  "🔊 UK"; unknown URL → "🔊 US". Gates green.
- **Risks / edge cases:** if the provider revives its media host,
  re-enabling collection is a one-block revert (noted here).
- **Outcome:** fixed in PR-49 (`pr/49-dev-audio-dead`). Gates: typecheck,
  unit 187/187, e2e 42/42 twice consecutively.
- **Addendum (same day, PR-50):** the reporter supplied the provider's
  DOCUMENTED example response — audio as protocol-relative gstatic URLs
  (`//ssl.gstatic.com/dictionary/static/sounds/20200429/hello--_gb_1.mp3`),
  verified live here (200, audio/mpeg). The initial fix wrongly dropped
  ALL dev audio: the API serves BOTH formats — documented gstatic URLs
  (working) and newer self-hosted media paths (404, recorded above).
  Refined: collect gstatic URLs (normalized `//`→`https://`,
  `http://`→`https://`), filter only the dead
  `api.dictionaryapi.dev/media/` paths. The "collects NO dev audio"
  test became "collects documented gstatic audio; dead paths filtered",
  built from the provider's own example payload. Lesson re-confirmed:
  vendor documentation first — including when concluding something is
  broken. Diagnosing this PR's gate
  runs also surfaced a persistently flaky spec (dblclick-classify,
  bug-2026-11-12-001): its waitForFunction waits used default rAF polling
  on a possibly-backgrounded tab — the documented SIP-007 lesson —
  stabilized with interval polling + bringToFront (5/5 standalone, 2×
  full-suite green). Version NOT bumped; test zip at 1.0.4.

---

## SBFP-015 — Learner's glosses fused: MW's `{bc}` sense separator was stripped

- **Reported:** 2026-12-02 (`bug-2026-12-02-001`)
- **Symptom:** the Learner's section showed "a person who works with you
  a fellow worker" for *colleague* — two glosses with no separator.
- **Root cause (live response recorded via the user's key, 2026-12-02):**
  MW's sense text is
  `"{bc}a person who works with you {bc}a fellow worker "`.
  `{bc}` is MW's "bold colon" marker: the FIRST one introduces the
  definition; each SUBSEQUENT one separates alternative glosses.
  `normalizeMwLearnersEntry` (SIP-012) replaced every `{…}` marker with
  a space — correct for inline emphasis (`{it}`, `{wi}`) but wrong for
  `{bc}`, which fused the glosses.
- **First-diagnosis correction:** the offline core ("an associate that
  one works with") and dictionaryapi.dev ("…; an associate.") both
  keep their separators; the renderer preserves punctuation. The fused
  text existed only in the MW section — the reporter's follow-up
  identified the source after the initial three-source survey.
- **Fix:** `{bc}` handled by position — the leading `{bc}` is dropped;
  later ones become `; ` (gloss separator). Inline emphasis pairs
  (`{it}`, `{wi}`, `{a_link}`, `{sx}`… ) still collapse to a space via
  the generic marker strip. Applied to definitions and examples alike.
- **Verification plan:** unit — the recorded colleague payload renders
  "a person who works with you; a fellow worker"; leading-only `{bc}`
  yields no leading punctuation; three-way gloss joins with "; ";
  inline `{it}` emphasis still cleans up; the normalizer test fixture
  gains a multi-gloss sense. Gates green.
- **Risks / edge cases:** MW occasionally uses `{bc}` mid-sentence as a
  true colon (e.g. "used to say…{bc}…") — such a spot would now read
  "; " instead of ": "; rare, and still a visible separator (the bug's
  opposite). `{/bc}` closing tags, if present, strip via the generic
  rule.
- **Outcome:** fixed in PR-51 (`pr/51-mw-bc-separator`). Gates:
  typecheck, unit 191/191, e2e 42/42. Tests are built from the recorded
  live payload (colleague: `{bc}a person who works with you {bc}a
  fellow worker`). Cache bumped v3 → v4 so cached MW entries with fused
  glosses refresh on demand. Version NOT bumped — test zip at 1.0.4.

---

## SBFP-016 — Learner's section labels a parent's entry with a derived word ("affluence" → "affluent")

- **Reported:** 2026-12-04 (`bug-2026-12-04-001`)
- **Symptom:** the Learner's section showed "affluence /ˈæfluwənt/" above
  "adjective having a large amount of money and owning many expensive
  things. “an affluent country”" — *affluent*'s pronunciation, part of
  speech, definition and example, all labeled with the word *affluence*.
  The reporter's reading was exactly right: it was *affluent*'s entry.
- **Root cause (Merriam-Webster's own dictionary + JSON reference):**
  *affluence* is not a headword of the Learner's Dictionary. MW's own page
  for it (britannica.com/dictionary/affluence) answers "affluent — 1
  ENTRIES FOUND" and lists the word only as a derived form: "— affluence
  /ˈæfluwəns/ noun [noncount]". In the API such a word is an **undefined
  run-on** of the parent entry — `uros[]`: "derived from or related to the
  headword, carries a functional label … but does not have any
  definitions" (JSON reference §2.18) — and `meta.stems` "lists all of the
  entry's headwords, variants, inflections, undefined entry words, and
  defined run-on phrases. Each stem string is a valid search term that
  should match this entry" (§2.1). MW therefore answers the query with the
  *affluent* entry, correctly. `normalizeMwLearnersEntry` (SIP-012) always
  read `body[0]` and labeled it with the looked-up word, never asking
  whether that word was the entry's headword — so the parent's `hwi.prs`,
  `fl` and senses were presented as *affluence*'s.
- **Evidence, and what was not verified:** the live API payload for
  "affluence" was **not recorded** — no key was available in this session
  (SBFP-015 had the user's). Three documented sources replace it: the
  report itself shows what `body[0]` carried (affluent's IPA, "adjective",
  definition, example); the vendor's web dictionary shows where *affluence*
  lives and how it is pronounced; the JSON reference
  (dictionaryapi.com/products/json §2.1, 2.3–2.8, 2.18, 2.19, 4.3)
  documents the `uros`/`ins`/`vrs`/`ahws`/`dros` shapes the fix reads. The
  affluence unit fixture is assembled from exactly those — documented
  shape, the vendor's web content — and its comment says so.
- **Fix:**
  - Entry selection: the entry whose `meta.id` is the word (ignoring the
    `:N` homograph suffix and `*` syllable dots), else one listing it in
    `meta.stems`, else the first.
  - A word that is not the headword is **reported, not relabeled**:
    `DictionaryEntry.formOf = { of, label, phonetic?, audio? }`. The
    entry-level `phonetic`/`audio` become the form's own (the run-on's /
    inflection's / variant's `prs`) or absent; the parent's pronunciation
    moves onto the note.
  - The label names how MW files the word: undefined run-on → "`<fl>
    [<gram>]` form of" ("noun [noncount] form of"); inflection → "`<il>`
    form of" ("plural form of"); variant or alternate headword → "variant
    of"; any other non-headword stem → "form of".
  - A defined run-on phrase (`dros`, with its own `def`) renders its own
    definition instead of the headword's.
  - Popover: a muted note line between the head row and the senses —
    "noun [noncount] form of **affluent** /ˈæfluwənt/ 🔊 US" — in the
    Learner's section and in the main card when the chain's MW tier
    answers.
  - Cache bumped v4 → v5: v4 holds MW entries labeled with a parent's
    content.
  - Result for the reported word: head row "affluence /ˈæfluwəns/" with
    affluence's own audio; the note; then *affluent*'s adjective sense.
- **Verification plan:** unit — the affluence case keeps its own
  pronunciation and names its parent with the parent's; the parent's own
  lookup is unchanged; a run-on without `prs` leaves the head row bare
  rather than borrowing; id wins over first-returned; stems fallback;
  inflection ("plural form of apple"), variant ("variant of kabbalah"),
  homograph id, defined run-on (product-page sample); the on-demand path
  answers and caches. Popover — note sits between the looked-up word and
  the parent's senses in the Learner's section, in the main card for a
  `mw`-sourced entry, and is absent for a plain headword. Gates green.
- **Risks / edge cases:**
  - Unrecorded payload: should the live `uros` differ from the documented
    shape (e.g. no `prs`), the note still renders and only the head row's
    pronunciation is absent; should *affluence* be filed as a defined
    run-on instead, it renders its own definition. Neither path can put
    affluent's pronunciation on the word affluence again.
  - A derived word shows its parent's definition — all the Learner's
    Dictionary offers for it. The run-on's own usage examples (`utxt`)
    are not shown yet (possible follow-up).
  - An inflection of a run-on word, or of a phrase, is treated as that
    run-on without a pronunciation; a stem of an unlisted kind gets the
    plain "form of".
  - Senses that are pure cross-references (`{dx}see {dxt|…}{/dx}`) still
    render as "see X" — pre-existing (SBFP-012 scope), now also reachable
    through defined run-ons.
  - Found against the product page's own sample while testing, **not fixed
    here** (outside this report; to be filed separately with the user's
    approval): closing markup leaves a space before punctuation —
    `{it}the apple of his eye{/it}.` renders "…his eye ." — because every
    `{…}` marker collapses to a space (the SBFP-012 rule).
  - The cache bump orphans every cached entry of every source once; they
    refill on demand.
- **Outcome:** fixed in PR-52 (`pr/52-mw-run-on-forms`). Gates: typecheck,
  unit 204/204 (13 new), e2e 42/42. Unlike SBFP-015, the tests are NOT
  built from a recorded payload: the affluence fixture combines the
  documented `uros` shape with the vendor's web entry, and recording the
  live response for "affluence" stays open until a key is at hand — a
  recorded payload should replace the fixture. Cache bumped v4 → v5 so
  mislabeled MW entries refresh on demand. Version NOT bumped — test zip
  at 1.0.4.
- **Addendum (2026-12-09):** the maintainer verified the fix on the live
  API with the `1.0.5-rc1` build — "I tested 1.0.5-rc1, it works" — and
  chose not to share the key ("so I don't need to give you the
  Merriam-Webster api key"). No recorded payload will therefore replace
  the fixture: it stays documented-shape + vendor-web content, now backed
  by the maintainer's live check. The "…his eye ." closing-markup artifact
  noted above remains unfiled — it waits for the maintainer's go-ahead.

---

## SBFP-017 — "+" on a phrase from the "Phrases with" row seemed to record the word, not the phrase

- **Reported:** 2026-12-21 (`bug-2026-12-21-001`, while testing the
  `1.0.6-rc1` candidate of SIP-020)
- **Symptom:** after tapping *shake up* in "Phrases with shake" and
  clicking "+", *shake* appears recorded — Unknown in the vocabulary,
  amber on the page — and nothing in the popover says the sentence went to
  the phrase.
- **Root cause (reproduced in the built rc in Chrome, with the report's
  own sentence, through the double-click path):** "+" is not at fault —
  the example is stored under **shake up**, and *shake* keeps none. Two
  other things produce the impression:
  1. **The lookup of the route word flags it.** `bumpLookup` gives a
     first-seen word `status: 'unknown'`, and the content script's storage
     listener treats that as a classification: *shake* joins the
     vocabulary as Unknown and every *shake*/*shook* on the page turns
     amber — the moment *shake* is opened, before the phrase is tapped.
     ADR-0003 calls `unknown` "the default when a candidate is first
     classified" and the PRD ties a tap-flag to Pass 1 ("tap a word that
     blocks understanding → flagged `unknown`"); the code applies it to
     every lookup. SIP-020's premise is the opposite case — a word the
     reader **knows**, opened only to reach a phrase — so in that flow the
     rule records the wrong item.
  2. **A recorded phrase is invisible in "Recently met".**
     `appendHighlighted` marks the tokens that are forms of the lemma;
     `isWordForm("shake up", token)` compares a single word and is never
     true, so the phrase's sentence shows with no mark, where a recorded
     word is highlighted.
- **Scope decision, taken without the maintainer's answer:** the choice was
  put to them on 2026-12-21 — change the lookup rule for every lookup,
  confine the fix to the phrase flow, or leave the rule — and no answer
  came back. The fix is confined to the reported flow, the least it
  changes beyond the report; the lookup rule itself is unchanged and
  stays open.
- **Fix:**
  - Recording a phrase that was opened from the "Phrases with" row — with
    "+" or a status button — does not record the word it was reached
    from. That word's **automatic** flag is removed: status `unknown`,
    never classified (`timesSeen === 0`) and with no recorded example. Its
    page tags are released and re-judged, and no session stat is counted.
    A word the learner classified themselves, or recorded with "+", is
    kept. Merely looking at a phrase changes nothing.
  - "Recently met" highlights a phrase: every token that is a form of any
    of its words ("shake … up", "shook … up") — the object may sit between
    them.
  - `VocabStore.remove`; `tagger.release(lemma)`; the storage listener
    treats a vanished entry as a removal rather than a classification.
- **Verification plan:** unit — the popover stores "+" under the phrase and
  drops an automatic route flag, keeps a classified one and one with an
  example, does the same on a status click, leaves everything alone
  without an explicit action, and shows no active status on the route
  word after ‹ Back; a phrase's example highlights its words' forms while
  a word's example is unchanged; `remove`; `release` unwraps one lemma
  and a rescan re-judges it. e2e — the SIP-020 flow through the seeded
  cache: before "+", the route word is Unknown on the page; after, the
  vocabulary holds the phrase with its example and not the word, the word
  is a candidate again, and the example shows its words marked. Gates
  green.
- **Risks / edge cases:**
  - A word flagged Unknown by lookups in earlier sessions is dropped too
    when a phrase of it is recorded — it was never confirmed. A word
    explicitly classified stays, and the UI has no way to un-classify it;
    the same flow on such a word will still show it.
  - Long idioms mark each of their words in the example ("the", "of" …).
  - Ordinary lookups are unchanged: opening a word still flags it Unknown,
    and a session summary still counts that automatic flag as a classified
    word (pre-existing, not touched here).
- **Outcome:** fixed in PR-57 (`pr/57-record-phrase-not-word`). Gates:
  typecheck, unit 241/241 (11 new), e2e 44/44 (1 new — the SIP-020 flow:
  the word is Unknown on the page once opened and a candidate again after
  "+" on the phrase; the vocabulary holds the phrase with its example and
  not the word; the example marks the phrase's words). Cut as `1.0.6-rc2`
  (`npm run package` writes `immerseword-1.0.6-rc2.zip`) — awaiting the
  maintainer's test; the final 1.0.6 bump is NOT done. The lookup rule —
  any opened word is flagged Unknown — is unchanged; see "Scope decision".
- **Addendum (2026-12-21):** the maintainer tested `1.0.6-rc3` ("it
  works") and asked for the store release — this fix ships in 1.0.6
  (PR-59, `pr/59-release-1-0-6`).

---

## SBFP-018 — "mingling" is looked up as "ming" instead of "mingle"

- **Reported:** 2026-12-21 (`bug-2026-12-21-002`)
- **Symptom:** in "After the pre-event mingling was over", looking up
  *mingling* opens the entry for *ming*.
- **Root cause (reproduced against the bundled data and the shipped code):**
  the lemmatizer's `-ing`/`-ed` candidate list ends with a **truncated
  stem**, `stem.slice(0, -1)` — a cut with no basis in English spelling
  (`edIngCandidates`, unchanged since PR-1). For *mingling* the candidates
  are *mingle* (e-drop), *mingl* (bare) and *ming* (truncated), and the
  first one present in the validating list wins. Both lists are too small
  to hold the base: *mingle* is in neither the 20k frequency list (the
  content script's validator) nor the core's 10,090 headwords (the
  service worker's), while *ming* is in both — rank 14,790, a WordNet
  proper noun. So the truncated form wins on every path:
  - content script — `resolveForm("mingling")` → *ming*: the tag's
    `data-lemma`, the vocabulary key, and what a click opens;
  - service worker — `lookup("mingling")` lemmatizes to *ming*, which has
    a core entry, and answers with it.
  It is a family, not a word: *kindling* → *kind*, *startling* → *start*,
  *rustling* → *rust*, *nestling* → *nest*, and the past tenses too
  (*mingled*, *kindled*). The bundled WordNet lexicon knows every base.
- **Fix:** `edIngCandidates` no longer offers the truncated stem. A
  surface whose base the validator lacks now falls through to the
  conservative rare-word fallback (unlisted surfaces only), which tries
  the same spelling variants in the same order and returns the base —
  *mingle*. A surface that is itself listed keeps itself, as before.
- **Deliberately not done:** letting the service worker adopt such a base
  for the online tiers (so that a double-click on *mingling* asks for
  *mingle* itself). Checked and rejected: the fallback cannot tell an
  inflection from a participial adjective, and it would turn *stilted* →
  *stilt*, *jaded* → *jade*, *sated* → *sat* in the lookup.
- **Verification plan:** unit — with a list holding the short words and
  not the bases: *mingling*, *mingled*, *kindling*, *startling*, *rustling*,
  *nestling* resolve to their bases; listed bases still win in the first
  pass (*handling* → *handle*, *sparkled* → *sparkle*); a listed surface
  keeps itself (*kindling* with *kindling* listed); the frequency index
  over the real bundled data resolves *mingling* → *mingle*. e2e — a
  fixture page with the reported sentence: *mingling* is tagged under
  *mingle* and clicking it opens *mingle* (offline through the seeded
  cache); `DICT_LOOKUP mingling` no longer answers with the core's *ming*.
  Gates green.
- **Risks / edge cases:**
  - Such words now classify as their base, which is beyond the 20k list,
    so under the quiet rule they become candidates (dotted) — the rule's
    own answer for words absent from the corpus (SIP-010), where before
    they hid behind the short word's rank.
  - A double-click (or the context menu) still looks the surface up, and
    the popover is headed *mingling*. The free API answers it with
    *mingle*'s verb senses and the noun "A mixture; a blending."
    (recorded 2026-12-21); with a Learner's key, Merriam-Webster's *mingle*
    entry is expected as a form of *mingle* (the reference's `stems`
    contract — not recorded, no key). The *mingle* entry alone carries the
    noun sense the reported sentence needs ("The act of informally meeting
    numerous people in a group"), which the tag click reaches.
  - A separate, older mis-lemma class is untouched: participial
    adjectives whose base is a listed word resolve to that base on the
    page today (*ragged* → *rag*, *jaded* → *jade*, *stilted* → *stilt*),
    as does the raw *dying* → *dy* (saved in practice by the rank
    comparison and the surface's own core entry). Not in this report.
- **Outcome:** fixed in PR-58 (`pr/58-lemmatizer-truncated-stem`). Gates:
  typecheck, unit 245/245 (4 new), e2e 46/46 (2 new — the reported
  sentence on a fixture page: *mingling* is tagged under *mingle* and a
  click opens *mingle*; `DICT_LOOKUP mingling` answers with the surface,
  not the core's *ming*). With only the lemmatizer change reverted, both
  new specs fail (44/46) — they detect this bug. Cut as `1.0.6-rc3`
  (`npm run package` writes `immerseword-1.0.6-rc3.zip`) — awaiting the
  maintainer's test; the final 1.0.6 bump is NOT done.
- **Addendum (2026-12-21):** the maintainer tested `1.0.6-rc3` ("it
  works") and asked for the store release — this fix ships in 1.0.6
  (PR-59, `pr/59-release-1-0-6`).
