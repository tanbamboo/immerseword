# Structured Improvement Proposal (SIP) Log

One proposal per analyzed feature request
([raw records](user_feedback/feats.md)). Write the proposal — and the PRD /
ADR updates it calls for — before implementing; append the outcome after the
PR merges. Append-only — never rewrite a merged proposal.

---

## SIP-001 — links untouched; configurable tag underline style

- **Requested:** 2026-11-11 (`feat-2026-11-11-001`)
- **Motivation:** words inside links are wrapped in tag spans, so tag
  underlines collide with link styling — "misleading to visualize links as
  a tagged word" — and clicking a tagged word inside a link hijacks
  navigation (the delegation preventDefaults). The reporter wants a
  subtler default option (first-character underline) and a settings
  choice.
- **Scope:**
  1. Links are never tagged: `a` joins the tagger's skip selector — no
     spans inside links, no visual change, no click hijack. Lookups on
     linked words remain available via selection + context menu.
  2. New setting `tagStyle: 'underline' | 'firstChar' | 'none'`
     (default `'underline'`, current behavior) in sync settings, exposed
     as a select on the options page, applied live via
     `<html data-iw-tag-style>` — no retag needed (pure CSS switch).
- **UX sketch:**
  - underline (default) — whole word underlined, as today
  - firstChar — only the first character carries the mark (the tagger
    wraps it in `<span class="iw-f">` at tag time; CSS moves the
    decoration); rest of the word renders untouched
  - none — no decoration at all; tags stay functional (click/popover)
- **Technical approach:**
  - Tag CSS refactor: per-status/pass rules now set decoration custom
    properties (`--iw-decor-*`) on `.iw-word`; placement rules apply
    them to the whole span (default) or to `.iw-f` only
    (`firstChar`/`none`). Kills the styles × statuses × passes rule
    explosion; custom properties inherit into `.iw-f` naturally.
    `::first-letter` was considered and rejected: unreliable on inline
    elements; the explicit inner span is deterministic.
  - `wrapNode` always wraps the first character (`serendipity` →
    `<span class=iw-word><span class=iw-f>s</span>erendipity</span>`), so
    switching styles is CSS-only. `untag()` already restores arbitrary
    children.
  - Reader: same styles re-declared in its shadow root via the existing
    `:host-context(html)` pattern.
- **Test plan:** unit — link subtree not tagged; `.iw-f` structure
  (first char only, span text unchanged); settings default. e2e —
  injected link paragraph has zero tag spans and intact text; switching
  `tagStyle` via storage flips `data-iw-tag-style` and computed
  decorations (span ↔ `.iw-f`) live on the page; existing gates green.
- **Risks:** one extra inline span per tagged word (DOM cost only);
  pages styling `a span` generically could restyle our mark — rare, and
  strictly better than today (we no longer touch links at all).
- **Docs:** PRD F1 rendering + settings rows; ADR-0004 amended (link
  skip + style modes).
- **Outcome:** implemented in PR-17 (`pr/17-link-untouched-tag-style`).
  Gates: typecheck, unit 105/105, e2e 31/31 (reader spec looped 6×
  stable). Two issues found and fixed during implementation: (1) the
  shadow-root pass/tag-style rules used `:host-context(html)[attr]`,
  which matches the host — never the page `<html>` — so reader pass
  styling had been silently dead (now `:host-context(html[attr])`);
  (2) Readability strips class attributes, so cloned tags reached the
  reader as classless spans and the new `.iw-f` split words into
  fragments re-tagged as broken lemmas ("erendipity") — extract() now
  unwraps our markup in the clone so the reader presents the pristine
  article.

## SIP-002 — Learning words capture the sentence where they were met

- **Requested:** 2026-11-12 (`feat-2026-11-12-001`)
- **Motivation:** the sentence a learner actually met a word in is the
  most personal example they can keep — it carries the context, the
  topic, and the memory of the encounter. Today `VocabEntry` keeps only
  counters/timestamps and that context is lost: "I want it to record
  the surrounding sentence around the word as an example in my personal
  language lifecycle".
- **Scope:**
  1. When the user classifies a word as **Learning** from the popover,
     the sentence containing the clicked occurrence is captured into
     the word's vocab entry (confirmation from the reporter: capture
     happens only at the Learning click itself, not on later lookups —
     re-clicking Learning on later encounters accumulates sentences).
  2. The popover gains a **"Recently met"** section listing the ≤3
     most recent captured sentences (newest first, source page +
     date), shown for both the definition and no-definition states.
  3. Captured examples survive export/import with the vocabulary.
- **UX sketch:**
  - click tagged word → popover → "Learning" → the sentence is saved
    and the "Recently met" section appears immediately in the open
    popover (no reopen needed)
  - section sits between the dictionary senses and the status buttons;
    each item is the sentence in quotes (dictionary-example styling)
    with a small `hostname · date` source line; hidden while empty
- **Technical approach:**
  - `VocabEntry.examples?: VocabExample[]` (`{ text, url, capturedAt }`,
    `url` = origin + pathname, query/hash stripped for privacy);
    optional field → no migration, all readers tolerate `undefined`
  - new `VocabStore.addExample(lemma, { text, url })`: unshift newest,
    dedupe on exact text (re-encounter moves it to the front and
    refreshes `capturedAt`), cap at `MAX_WORD_EXAMPLES = 3` (write-time
    trim, same idea as the dictionary LRU cache); `setStatus`/
    `bumpLookup` rebuilt entries field-by-field and now preserve
    `examples`
  - new `src/content/sentence.ts` `extractSentence(anchor)`: resolve the
    popover anchor (tag span or selection Range) to a (node, offset),
    locate the enclosing block (`p, li, h1–h6, blockquote, td, …`,
    `div` fallback), compute the anchor's char offset in the block's
    textContent with a TreeWalker, then cut at the nearest sentence
    boundaries (`.!?…` + closing quotes/brackets + whitespace);
    whitespace-normalized, capped at 300 chars around the word
  - capture lives in `popover.onStatus` (the only place with both the
    lemma and the DOM anchor); side-panel classification has no page
    DOM and simply doesn't capture
  - export payload version bumps 1 → 2 (additive field, import accepts
    both; examples validated item-by-item like the other fields)
- **Test plan:** unit — sentence extraction (nested inline markup,
  multi-sentence blocks, Range anchors, truncation, detached anchor);
  `addExample` cap/dedupe/preserve; popover renders the section and
  captures on the Learning click; dataio round-trip preserves examples
  and v1 imports still work. e2e — Learning click on a fixture page
  captures the sentence into storage and shows it in the popover; a
  second Learning click on another occurrence adds a second item,
  newest first; existing gates green.
- **Risks:** naive segmentation splits on abbreviations ("Mr.", "e.g.")
  — acceptable v1; capture is best-effort (detached anchor → skipped);
  storage growth bounded (≤3 × ~300 chars per learning word); examples
  never leave the device (PRD §8 unchanged in substance).
- **Docs:** PRD F2 (popover section) + F5 (data model + capture rule) +
  §8 privacy note; ADR-0003 amended (personal examples in the vocab
  layer).
- **Outcome:** implemented in PR-18 (`pr/18-learning-example-sentences`).
  Gates: typecheck, unit 124/124, e2e 33/33. One e2e test needed a
  fix during development: the fixture article already mentions
  "gossamer", so the new spec clicks the span inside its own injected
  paragraph instead of the first page-wide match (the capture itself
  worked on the first run).

## SIP-003 — "+" records exposures on demand; wider popover; highlighted word in examples

- **Requested:** 2026-11-12 (`feat-2026-11-12-002`)
- **Motivation:** SIP-002 records a sentence only at the Learning click
  — and a word is marked Learning exactly once, so later encounters
  have no way to grow the list: "user can only click Learning button
  once". Sentences also render cramped at 320 px, and the met word
  doesn't stand out inside its own example.
- **Scope:**
  1. A **"+" button** after the word in the popover head records the
     current encounter (sentence + source) into the word's examples on
     demand — visible whenever the popover has a page anchor, in both
     the definition and no-definition states. It reuses SIP-002's
     capture path (dedupe, cap 3, newest first) and briefly shows "✓".
     The Learning click keeps recording the first exposure (unchanged).
  2. Popover card width **320 px → 380 px** (responsive `max-width`
     unchanged) so example sentences read comfortably.
  3. In "Recently met" sentences, every form of the word (inflections
     resolved by the shared lemmatizer) is **highlighted**.
- **UX sketch:**
  - `serendipity [+] /sɜːrəpənˈɪti/                ✕`
  - click `+` → sentence captured → "Recently met" section updates in
    place, `+` flashes `✓` (a duplicate just refreshes its recency)
- **Technical approach:**
  - `PopoverDeps` gains optional `isWordForm(lemma, token)`; the
    content script wires it to the existing `createLemmatizer` instance
    (hoisted out of the frequency-index callback), so `observed`/
    `observing` highlight for lemma `observe`. Without the dep the
    highlight falls back to exact case-insensitive matches.
  - `metSection` builds each sentence by tokenizing
    `/[A-Za-z][A-Za-z'’-]*/g` and wrapping hits in
    `<mark class="met-hit">` — text-node assembly, no innerHTML.
  - The `+` button shares `captureExample()` with the Learning path;
    no storage or schema change (SIP-002's `addExample` already
    creates a missing entry, so `+` on an unclassified word starts
    tracking it — "record the word and context exposure").
- **Test plan:** unit — `+` renders with an anchor, records on click
  (flash ✓), stays absent without an anchor; marks wrap matched forms
  via `isWordForm` and exact fallback. e2e — an already-learning word:
  `+` (not Learning again) records the new sentence with the word
  marked; card computes 380 px wide; existing gates green.
- **Risks:** lemmatizer false positives could highlight a look-alike
  token (e.g. "saw" for lemma "see") — acceptable, matching is exactly
  what tagging already relies on; wider card on small screens still
  clamps to `100vw - 24px`.
- **Docs:** PRD F2 (+ button, width, highlight); ADR-0003 amendment
  extended (exposure capture is on-demand via `+`, display-side lemma
  matching only).
- **Outcome:** implemented in PR-19 (`pr/19-example-plus-button`).
  Gates: typecheck, unit 128/128, e2e 34/34. Design note: the
  no-definition state gained the same head row (word + `+` + close)
  so the recorder lives in one predictable place; highlighting is
  display-side only, so examples recorded before this change highlight
  too.

## SIP-004 — configurable popover width (320/480/640, default 480); "+" after the IPA

- **Requested:** 2026-11-12 (`feat-2026-11-12-003`)
- **Motivation:** SIP-003's 380 px card still feels "not wide enough"
  for example sentences, and different screens/reading habits want
  different sizes — the reporter suggests both a bigger default and a
  user choice. Also, the "+" recorder sits between the word and its
  IPA, splitting the headword pair; it should follow the IPA when one
  is shown.
- **Scope:**
  1. New setting `popoverWidth: 320 | 480 | 640` (default **480**,
     up from 380) as a select on the options page, applied live via
     `chrome.storage.onChanged` — same recipe as `tagStyle` (SIP-001).
  2. Head order: `word · IPA · [+] · ✕` (the `+` moves after the IPA
     when available; unchanged `word · [+] · ✕` otherwise).
- **UX sketch:**
  - options → Appearance: "Popover width — Compact 320 px /
    Default 480 px / Wide 640 px"
  - `serendipity /sɜːrəpənˈɪti/ [+]                     ✕`
- **Technical approach:**
  - `IwSettings.popoverWidth` in `src/shared/types.ts` with default
    480; select row in `public/options/options.html`; read/write in
    `src/options/main.ts` (`refresh`/`bindSettings`).
  - `createPopover` returns `setWidth(px)` setting an inline
    `card.style.width` (overrides the stylesheet default), so the
    content script applies the setting at init and on sync-storage
    changes; the responsive `max-width: calc(100vw - 24px)` clamp is
    untouched.
  - `headRow` appends the `+` button after the phonetic span.
- **Test plan:** unit — defaults carry 480; head child order is
  lemma → phon → add (and lemma → add without IPA); `setWidth`
  changes the card's inline width. e2e — default card computes
  480 px; switching the setting to 640 via storage updates the next
  popover without a reload; existing gates green.
- **Risks:** 640 px on small viewports still clamps (max-width);
  inline width survives popover re-renders because the card element
  itself is never replaced.
- **Docs:** PRD F2 width bullet (configurable, default 480) + F6
  settings row; ADR-0001 amendment (popover appearance configurable).
- **Outcome:** implemented in PR-20 (`pr/20-popover-width-setting`).
  Gates: typecheck, unit 131/131, e2e 35/35. The SIP-001 tag-style
  e2e's hand-built settings payload was extended with the new field so
  it keeps writing a complete settings object.

---

## SIP-005 — synonyms in the popover (offline WordNet synsets + API)

- **Requested:** 2026-11-16 (`feat-2026-11-16-001`)
- **Motivation:** after seeing a definition, the natural learner question is
  "what else could I say here?" — a thesaurus row turns each lookup into a
  small word-family exploration, still monolingual (English→English), still
  offline-first. WordNet is organized as synonym sets, so the data is
  already inside the pipeline; the API fallback also returns synonyms.
- **Scope:**
  1. `dict-core.json` gains a per-lemma synonym list: the union of the
     member lemmas of the same synsets the entry already shows (first
     sense per POS — same offsets the definitions come from), deduped,
     headword excluded, single-word lowercase lemmas only (no
     multi-word/proper), capped at 8.
  2. `DictionaryEntry.synonyms?: string[]` (≤8); API normalization
     collects `meanings[].synonyms` + per-definition synonyms the same
     way.
  3. Popover renders a "Synonyms" section between the senses and the
     status row — compact chips; clicking a chip looks that word up
     (popover re-opens for it) — lightweight thesaurus browsing.
- **UX sketch:**
  ```
  │ happy  /ˈhæpi/  +  ✕        │
  │ ADJ enjoying or showing joy  │
  │ Synonyms: [glad] [felicitous]│
  │ ──────────────────────────── │
  │ [Known][Learning][Unknown][Ignore] │
  ```
- **Technical approach:** `build-data.mjs` parses synset member lemmas from
  the WordNet data-file record head (fields after `w_cnt`; hex count,
  single-digit sense markers dropped); `dict-core.json` value shape becomes
  `{ s: <senses>, syn?: [words] }` (reader updated in the same PR — the
  file is regenerated and bundled atomically). `dictionary.ts` maps `syn`
  into `DictionaryEntry.synonyms` and extends API normalization with the
  same dedupe/cap rules. `popover.ts` renders chips that call the existing
  `openFor` lookup path; vocab keying for a clicked synonym defaults to the
  word itself (WordNet members are base forms).
- **Test plan:** unit — data builder extracts lemmas from a synset head
  line (markers/multiword filtered, cap applied); dictionary service maps
  core `syn` and API synonyms; popover renders the section, hides it when
  empty, and a chip click re-opens with the clicked word. e2e — popover
  for a bundled word shows its synonym chips and clicking one shows the
  synonym's own definition.
- **Risks / edge cases:** synset-mate synonyms are sense-scoped (first
  senses only) — polysemous words show synonyms of the common senses,
  which matches the definitions shown right above; data size grows
  (measured before/after in the PR); antonyms exist in WordNet pointers
  but are out of scope (candidate future SIP); shape change of
  dict-core.json is internal to the bundle (single reader, regenerated in
  the same PR).
- **Docs:** PRD F2 synonyms bullet; ADR-0002 amendment (synonyms sourced
  from the same synsets).
- **Outcome:** implemented in PR-28 (`pr/28-synonyms`). Gates: typecheck,
  unit 149/149, e2e 38/38 (new case: observe's chips render and tapping
  "discover" re-opens its entry, asserted in real Chrome). Data:
  dict-core.json 1.20 → 1.54 MB, 6,797/10,090 entries carry synonyms;
  full-set junk scan clean. The first synset parse attempt misread hex
  lex_ids ("get c") and pointer POS letters ("n", "v") as lemmas — the
  real data-file dump (begin's synsets) grounded the fix: word/lex-id
  pairs strictly alternate, and the regression fixture is the actual
  WordNet line.

---

## SIP-006 — synonyms restyled: inline words, underline on hover (SIP-005 follow-up)

- **Requested:** 2026-11-16 (`feat-2026-11-16-002`)
- **Motivation:** SIP-005 shipped synonyms as pill-shaped chips; the
  reporter finds the tag look visually loud ("the display of synonyms is
  bad") and asks for plain words with a hover affordance instead.
- **Scope:** presentation-only change in `popover.ts` — same data, same
  `.syn-w` click-to-look-up behavior and class contract (tests keep
  working). No PRD/ADR impact (F2's "shown as chips" wording is updated
  to "inline words").
- **UX sketch:**
  ```
  Synonyms
  detect, find, discover, notice — each word plain indigo text;
  hover underlines it; a tap looks it up.
  ```
- **Technical approach:** reset the chip style (no border/background/
  radius/padding), inline flow, comma separators via `::after` on all
  but the last word; hover = underline (not bold — bold reflows text
  width mid-hover, underline is layout-stable). Buttons remain buttons
  (keyboard focus + click) with `cursor: pointer` and the existing
  indigo accent signaling interactivity.
- **Test plan:** existing SIP-005 unit/e2e tests already assert class,
  contents, and click behavior — they must stay green unchanged; no new
  assertions beyond style intent (house rule: don't unit-test CSS).
- **Risks / edge cases:** none functional — pure stylesheet change;
  `::after` separators are not part of `textContent`, so lookup-by-text
  in e2e is unaffected.
- **Outcome:** implemented in PR-29 (`pr/29-synonym-style`). Gates:
  typecheck, unit 149/149, e2e 38/38 — the SIP-005 assertions passed
  unchanged, as expected for a stylesheet-only change.

---

## SIP-007 — tappable words inside definitions (chain lookups)

- **Requested:** 2026-11-17 (`feat-2026-11-17-001`)
- **Motivation:** WordNet glosses are sometimes circular for derived
  forms — the reporter looked up "copiously" and got "in a copious
  manner", which only helps if "copious" is itself one tap away. Word
  chaining turns each lookup into a guided walk from unknown to known.
- **Scope:** in the popover's sense definitions and sense examples,
  words that are **rarer than the user's level** (the same unknown-word
  model the tagger uses, ADR-0003) render as tappable: dotted underline,
  hover solid; a tap re-opens the popover for that word. Words inside
  your level, marked known/ignored, or forms of the headword itself stay
  plain. Synonym words (SIP-006) and "Recently met" sentences unchanged.
- **UX sketch:**
  ```
  copiously  /ˈkoʊpiəsli/  ✕
  adverb  In a ·copious· manner      ← dotted = tappable
  ```
- **Technical approach:** new optional popover dep
  `isLinkable?: (token) => boolean`, wired in `content/index.ts` from the
  frequency index (`resolveForm` + `isRarerThan(level)`) minus vocab
  known/ignored statuses; the popover itself excludes headword forms via
  the existing `isWordForm` dep and tokenizes with the shared word regex.
  Click reuses `openFor(currentAnchor, word)` — identical to synonym
  chips. Pure presentation + one predicate; no data or service changes.
- **Test plan:** unit — popover links tokens only when the predicate
  says so (the exact "copiously → copious" repro with a stubbed
  predicate); headword forms never link; taps trigger lookup; unlinked
  text renders verbatim. e2e — set level 2k via sync storage (existing
  pattern), open "observe", its definition's "existence" (rank ~2.4k)
  must be tappable and its tap must swap the popover to that word;
  restore the level afterwards.
- **Risks / edge cases:** link density depends on the user's level — at
  20k almost no definition word qualifies (calm), at 2k many do
  (guided); rank-0 unlisted words in glosses count as rarer than every
  band (consistent with the tagger); definitions come from our own data
  (WordNet glosses / API), so token quality is controlled; multiword
  phrases link per-word, acceptable for v1.
- **Docs:** PRD F2 bullet; ADR-0003 amendment (the rarity model now also
  drives in-popover linkable words).
- **Outcome:** implemented in PR-30 (`pr/30-definition-links`). Gates:
  typecheck, unit 152/152, e2e 39/39 (new case: at level 2k observe's
  gloss links discover/existence; tapping existence swaps the popover —
  asserted in real Chrome). Two e2e lessons folded into the spec: the
  level-change retag races the click (barrier: 2k-only stable-lemma words
  quiet/moment must be wrapped first — evening/even is NOT a valid
  sentinel because resolveForm keys it under lemma "even", rank 253), and
  waitForFunction's default rAF polling starves on the backgrounded tab
  behind the panel page — interval polling (500 ms) instead.

---

## SIP-008 — restrictive definition-link rules; popover word dblclick; stacked navigation with Back

- **Requested:** 2026-11-17 (`feat-2026-11-17-002`)
- **Motivation:** SIP-007 linked "A"/"O" inside definitions — silly. Root
  cause: the frequency list excludes single-letter words, so a/o resolve
  to rank 0 = "rarer than every band". The reporter wants (1) a
  restrictive candidate rule, (2) dblclick-any-word on the popover as the
  always-available escape hatch, (3) chained lookups to open a NEW
  popover floating over the original with a Back button.
- **Scope:**
  1. Lexical guard in the popover before the rarity predicate: a
     definition word links only if it is ≥3 chars, pure lowercase a–z.
     This never links "A"/"O", acronyms/ALL-CAPS, brand-like CamelCase,
     apostrophe forms, or capitalized words — restrictive by design.
  2. `dblclick` on the popover card looks up the selected word (the
     browser selects the word under the cursor on dblclick) — any word,
     no guards beyond tokenization, because it is explicit user intent.
  3. Stacked navigation: in-popover lookups (definition links, synonym
     words, dblclick) push the current entry onto a stack and render the
     new one in place, with a "‹ Back" head button while the stack is
     non-empty; Back re-renders the previous entry from the stack
     (instant, no re-lookup). Root lookups (page clicks) reset the stack.
- **UX sketch:**
  ```
  ‹ Back   copious  ✕          ← deep entry, floats over…
  adjective  large in quantity  │ …the original (observe) behind
  ```
- **Technical approach:** `popover.ts` gains a `NavState` stack
  (`{lemma, vocabKey, entry, source, vocabEntry}`); `openFor` resets it,
  in-popover navigation pushes, `back()` pops and re-renders from the
  stored state (lookup sequence guard cancels superseded loads).
  dblclick handler reads the native selection (empty on button dblclicks
  → no-op). Lexical guard lives in `appendWithDefinitionLinks` before
  `deps.isLinkable`, so every consumer inherits it.
- **Test plan:** unit — "A"/"O"/"don't"/capitalized/CamelCase never link
  even when the predicate accepts everything; dblclick dispatch with a
  set selection navigates; Back appears after deep navigation, restores
  the previous lemma without a second lookup, hides at root; synonyms
  still navigate (now stacked). e2e — extend the SIP-007 case: after
  tapping "existence", Back is visible and returns to "observe"; a
  simulated dblclick over a common word in the definition opens its
  entry stacked, Back returns.
- **Risks / edge cases:** Back re-renders a snapshot — if the user
  classified the deep word, the parent's status display could be stale;
  acceptable (statuses render per word; the parent snapshot is refreshed
  on its next open). Dblclick on buttons is ignored (no selection).
  Escape/outside-click closes the whole stack (one popover, per ADR-0001).
- **Docs:** PRD F2 — restrictive link rule + stacked navigation bullets.
- **Outcome:** implemented in PR-31 (`pr/31-link-rules-popover-stack`).
  Gates: typecheck, unit 155/155, e2e 39/39 (extended SIP-007 case:
  tapping "existence" stacks over "observe", Back returns instantly and
  hides at root; a simulated in-card dblclick on "determine" — rank 1888,
  never a recommended link — opens it stacked). Root cause of the "A"/"O"
  links recorded in the proposal: the frequency list excludes
  single-letter words, so they rank 0 = rarer-than-every-band.

---

## SIP-009 — larger popover headword (SIP-008 follow-up)

- **Requested:** 2026-11-18 (`feat-2026-11-18-001`)
- **Motivation:** with stacked navigation (SIP-008) the headword carries
  more weight — it is the answer to "where am I now?" — and at 17px it
  reads barely larger than the 13px body definitions.
- **Scope:** presentation-only: `.lemma` font-size 17px → 20px (the
  stacked "‹ Back" control and phonetics stay as they are).
- **Test plan:** no new assertions (house rule from SIP-006: don't
  unit-test CSS); existing suite must stay green.
- **Risks:** none — one stylesheet value; the head row is flex with
  baseline alignment, so taller glyphs reflow cleanly.
- **Outcome:** implemented in PR-32 (`pr/32-lemma-size`). Gates:
  typecheck, unit 155/155, e2e 39/39 — unchanged, as expected for a
  one-value stylesheet change.

---

## SIP-010 — quiet tagging: steady-state pages mark only what truly needs attention

- **Requested:** 2026-11-18 (`feat-2026-11-18-002`); direction confirmed
  with the reporter (quiet default + Pass-2 elevation + legacy setting).
- **Motivation:** days of real use showed ADR-0003's rule — candidate =
  rarer-than-band — over-tags: band-edge words are usually guessable,
  the user's professional jargon ranks rare in a general corpus, and
  dozens of dots per page desensitize and exhaust classification. Since
  SIP-008, tagging is a recommendation, not the only entry (dblclick
  reaches any word), so marks should be spent only where they earn
  attention.
- **Scope:**
  1. New setting `tagDensity: 'quiet' | 'full'` (default **quiet**,
    legacy behavior available via 'full').
  2. Quiet candidate rule: tag `learning`/`unknown` statuses (unchanged,
    always) plus **rank-0 words only** (absent from the 20k list — the
    "really complex" tier). Band-edge words are no longer tagged in
    steady state.
  3. **Pass 2 elevation**: while a 3-pass session is in the Study pass,
    candidates use the user's full level band (study time is exactly
    when marks help); Passes 1/3 and done stay quiet.
  4. The level setting keeps its non-page roles: popover definition
    links (SIP-007), coverage stats, side-panel analysis.
- **UX sketch:**
  - regular browsing (quiet): `petrichor`·tagged, `gossamer`·untagged
    (both rare; only the beyond-list one marks), Learning words blue.
  - Pass 2: same page, full band marks return for the study pass.
- **Technical approach:** `tagger.classify` computes the effective
  candidate rule from `settings.tagDensity` plus a `studyMode` flag set
  by the content script when the session pass is 2; retag on density
  changes and on study-mode transitions (existing untag+scan path);
  options page + side-panel quick settings expose the choice.
- **Test plan:** unit — quiet/full/study-mode matrix against the real
  fixture ranks (petrichor rank 0 tagged; gossamer/observe untagged in
  quiet; full restores band behavior; statuses override in all modes);
  defaults updated. e2e — existing specs migrated to declare the
  density they assume (full for popover/reader flows that click tagged
  band words), plus a dedicated quiet-mode spec asserting the new
  steady state and dblclick reachability.
- **Risks / edge cases:** existing users' pages get dramatically quieter
  after update (intended, but noticeable — release-note worthy); Pass-2
  elevation makes sessions tag MORE than steady state (by design);
  coverage stats keep using the band so "within level" numbers don't
  change meaning; import/export gains the new field (dataio whitelist
  extended).
- **Docs:** PRD F1 (candidate rule), F3 (pass table), F6 (setting);
  ADR-0003 amendment.
- **Outcome:** implemented in PR-33 (`pr/33-quiet-tagging`). Gates:
  typecheck, unit 157/157, e2e 40/40. New default verified end-to-end:
  quiet pages tag only the six beyond-corpus fixture words (faint/observe/
  reveal stay calm), the Study pass elevates observe into view, Pass 3
  quiets again; popover/reader/passes specs migrated to declare the full
  density they assume via a `setSyncSettings` harness helper (set before
  load — no retag race). One mid-spec footgun found by the run: hand-built
  settings payloads must now include tagDensity or the merge-over-defaults
  silently flips the page to quiet (SIP-004 spec fixed).

---

## SIP-012 — Merriam-Webster Learner's Dictionary as an opt-in third tier

- **Requested:** 2026-11-24 (`feat-2026-11-24-002`)
- **Motivation:** WordNet glosses are telegraphic and sometimes circular;
  dictionaryapi.dev is Wiktionary-derived and uneven — neither is written
  for learners. Learner's dictionaries define in full sentences with a
  small defining vocabulary: exactly what a B1–B2 reader needs.
- **Survey:** Oxford Learner's — enterprise-priced, no practical free
  tier; Cambridge — keys gated behind sales; unofficial Oxford scrapers
  — ToS-violating, rejected. Merriam-Webster Learner's
  (dictionaryapi.com) — free non-commercial tier, 1,000 queries/day,
  self-service key. Chosen.
- **Scope (reporter-confirmed chain order):**
  `bundled core → dictionaryapi.dev (when online fallback on) →
  Merriam-Webster Learner's (when a key is configured) → none`.
  Learner's is appended LAST: existing behavior is unchanged unless the
  user opts in by pasting a key.
- **Design:**
  - The key is a credential, not a setting: stored in
    `chrome.storage.local` under `iw:mwKey` (never synced, never included
    in export/import payloads). Presence of a non-empty key = enabled.
  - `normalizeMwLearnersEntry` maps the MW v3 learners JSON (hwi.prs
    phonetics, fl part of speech, def[].senses[].dt text + vis examples)
    to `DictionaryEntry`, ≤3 senses; results enter the existing LRU
    cache; source badge "Merriam-Webster Learner's".
  - Auth failures (401/403) are not negative-cached (the key may be
    fixed later); 404s cache negatively like the other tiers.
- **Test plan:** unit — MW normalizer against a recorded fixture; service
  chain (core miss + dev miss + key → MW called and cached; no key → MW
  never called; MW 404 → none); popover badge. e2e — options-page key
  save/mask/clear round-trips storage.local (no network in tests).
- **Risks / edge cases:** MW-last means learner's definitions surface only
  when both existing tiers miss (the reporter's explicit choice — the
  one-line flip to learner's-first is a settings question for a future
  SIP if desired); key quota (1,000/day) is per-user, cached results
  don't consume it; new disclosed endpoint only when enabled (privacy
  docs updated); no account is created — the user brings their own key.
- **Docs:** PRD F2 (chain) + F6 (key field); PRIVACY.md; CHROMEWEBSTORE
  data-use table.
- **Outcome:** implemented in PR-38 (`pr/38-learners-dictionary`). Gates:
  typecheck, unit 167/167, e2e 41/41 (key save/mask/clear round-trips
  storage.local; no network in tests). v1.0.3 packaged. Default behavior
  byte-identical for users without a key — the tier only activates when
  `iw:mwKey` is set.

---

## SIP-013 — on-demand Learner's section in the popover ("I still don't understand")

- **Requested:** 2026-11-25 (`feat-2026-11-25-001`)
- **Motivation:** SIP-012 appended Merriam-Webster Learner's last in the
  chain (reporter's chosen order), so it never fires for words the other
  tiers already answer — which is precisely the reporter's real case:
  definitions that exist but don't enlighten. The reporter prefers an
  explicit in-popover action over reordering the chain.
- **Scope:** when a MW key is configured and the current entry did not
  come from the learner's tier, the popover shows a full-width button —
  "Still don't understand? Show the Learner's dictionary definition" —
  below the senses/synonyms. Tapping it fetches (or recalls from a
  namespaced cache) the MW Learner's entry and renders it as a new
  section under the original definition: headword, phonetics, ≤3 senses
  with examples, styled like the other popover sections. The original
  definition stays on top; nothing about the automatic chain changes.
- **Technical approach:** dictionary service gains
  `lookupLearners(lemma)` — straight to the MW tier, cached under
  `mw:<lemma>` in the existing LRU (separate namespace: the automatic
  chain never sees these entries; quota-friendly on repeat taps) — with
  a result reason (`notfound` / `rejected` / `nokey`) so the section can
  say "no entry" vs "key rejected — check the options page". New
  `DICT_LOOKUP_LEARNERS` message through the SW router; popover dep
  `lookupLearners`; per-render state — Back snapshots don't carry the
  fetched section (it is one tap away again).
- **Test plan:** unit — service (namespaced cache hit makes no fetch,
  404 → notfound, 403 → rejected, no key → nokey without fetching);
  popover (button hidden without dep / when source is already 'mw' /
  when there is no entry; click renders the section with senses;
  notfound/rejected messages). e2e — without a key the button is absent;
  with a key stored the button appears (no network call in tests — the
  click path is covered by unit tests with injected deps).
- **Risks / edge cases:** one extra network round-trip per word, only on
  explicit request; per-render state means re-tapping after Back —
  cache makes it instant; quota consumption bounded by user curiosity.
- **Docs:** PRD F2 bullet; version history row.
- **Outcome:** implemented in PR-39 (`pr/39-learners-button`). Gates:
  typecheck, unit 175/175, e2e 42/42. The e2e caught a real flaw before
  ship: the button originally rendered with no key configured (a dead
  button) — now gated on key presence, tracked live via storage.onChanged.
  v1.0.4 packaged (964 KB).

---

## SIP-014 — learner's block moves under the definitions; "More ⌄" affordance

- **Requested:** 2026-11-25 (`feat-2026-11-25-004`)
- **Motivation:** the full-width "Still don't understand? …" button was
  visually loud, and the expanded section rendered below the synonyms
  row — the reporter wants the learner's content directly attached to
  the definition block it clarifies, before "Recently met".
- **Scope:** presentation-only ordering/restyle in the popover —
  - the affordance becomes a small right-aligned "More ⌄" text button
    at the bottom-right of the definition block (tooltip keeps the full
    intent: "Show the Learner's dictionary definition");
  - the expanded Learner's section renders directly below the
    definitions — above the synonyms row and "Recently met";
  - no behavior, chain, or data changes.
- **Test plan:** existing popover unit tests updated for the new label
  and the new ordering (learners section before the synonyms row);
  gates green; no new e2e (CSS/order only).
- **Risks:** none — same data and click semantics.
- **Outcome:** implemented in PR-42 (`pr/42-learners-placement`).
  Gates: typecheck, unit 176/176, e2e 42/42. Version intentionally NOT
  bumped (maintainer-directed); test zip rebuilt at 1.0.5.

---

## SIP-015 — simultaneous dictionary sources (Apple-Dictionary style)

- **Requested:** 2026-11-25 (`feat-2026-11-25-005`)
- **Motivation:** two things. (a) SIP-014's placement never took effect:
  the insertion used `node.before(section) ?? card.append(section)`, and
  since `.before()` returns undefined, the fallback appended a DUPLICATE
  at the card bottom — the reporter kept seeing the misplaced copy.
  (b) The reporter proposes the better model, per Apple's Dictionary
  app: show all sources for a word at once, stacked — no extra click.
- **Scope:** when a Learner's key is configured and the shown entry is
  not already the learner's answer, the popover mounts a
  "Learner's dictionary · Merriam-Webster" section **directly below the
  definitions** (above synonyms / "Recently met") at render time, in a
  "Looking up…" state; it fills from the (namespaced, cached) lookup
  when that resolves and removes itself on a miss or network failure —
  key-rejected stays visible (actionable). The "More ⌄" button flow is
  removed entirely: no click, sources simply coexist.
- **UX sketch (Apple-like, stacked in one card):**
  ```
  observe /əbˈzɜːrv/  ✕
  [definitions — offline core / dictionaryapi.dev]
  Learner's dictionary · Merriam-Webster
    verb  to watch and listen carefully …
  Synonyms …
  Recently met …
  ```
- **Technical approach:** the section mounts during renderEntry (right
  after the sense loop — natural DOM order, no querySelector insertion,
  so the `.before() ?? append` bug class disappears); async fill is
  guarded by the lookup sequence counter; one cached MW request per
  distinct word while a key is set (quota-bounded by the user's own
  curiosity, as before).
- **Test plan:** unit — section mounts and fills after openFor (waitFor);
  miss/network → section removes itself; rejected → message stays; no
  key → no section and no fetch; source 'mw' → no duplicate section.
  e2e — no key → no section; with a stored key → section header appears
  (placeholder state; no network assertions in tests).
- **Risks:** first-ever lookup per word adds a network round-trip before
  the learner's senses appear (the main definition renders instantly —
  the section streams in); quota consumption equals one request per
  distinct word per cache lifetime.
- **Docs:** PRD F2 bullet rewritten (SIP-013/014 history noted).
- **Outcome:** implemented in PR-43 (`pr/43-simultaneous-sources`).
  Gates: typecheck, unit 176/176, e2e 42/42. The `.before() ?? append`
  duplicate-insertion bug is gone with the code path itself — the
  section now mounts in natural DOM order. Version intentionally NOT
  bumped; test zip rebuilt at 1.0.5.

---

## SIP-016 — popover layout: compact sense mode + viewport-bounded scrolling

- **Requested:** 2026-12-01 (`feat-2026-12-01-001`)
- **Motivation:** simultaneous dictionary sources (SIP-015) can stack
  3 core senses + 3 learner's senses + synonyms + up to 3 "Recently
  met" sentences — the card outgrows short viewports with no way to
  cope.
- **Scope:**
  1. **Always on (no option)**: the card gets `max-height:
     calc(100vh - 24px)` with internal vertical scrolling — a popover
     may never exceed the viewport (position() already clamps).
  2. **New setting `popoverLayout: 'cozy' | 'compact'`** (default
     'cozy' = today's rendering). Compact combines, per sense: the POS
     chip inline before the definition on one line, and the example
     appended to the same paragraph after an em dash; tighter sense
     margins. Applies to the main definition block AND the Learner's
     section. Options-page select next to the width setting; applies to
     the next popover (same semantics as popoverWidth).
- **UX sketch (compact):**
  ```
  observe /əbˈzɜːrv/ ✕
  [verb] to watch carefully — "Observe what happens."
  [verb] discover or determine…
  LEARNER'S · MERRIAM-WEBSTER
  [verb] to watch and listen carefully — "Observe what happens."
  Synonyms …
  ```
- **Technical approach:** shared `renderSenseBlock(container, sense,
  {compact})` used by renderEntry and the learners fill; `setLayout()`
  stores the mode, applied at render; `.card` max-height/overflow in
  CSS (light scrollbar styling); dataio whitelist + options select +
  sync-settings listener wiring (like popoverWidth).
- **Test plan:** unit — compact: POS chip inside the definition
  paragraph, example joined with " — ", cozy unchanged; both blocks
  (main + learners) honor it; setLayout affects the next render. e2e —
  flip the options select → storage round-trip. CSS itself untested per
  the SIP-006 house rule.
- **Risks / edge cases:** long definitions make compact lines wrap
  anyway (fine — still saves the example line); scrolling shifts the
  anchor math in position() — it already measures the rendered box, so
  clamping holds.
- **Docs:** PRD F2 + F6 rows.
- **Outcome:** implemented in PR-45 (`pr/45-popover-layout`). Gates:
  typecheck, unit 180/180, e2e 42/42. The sense-rendering refactor also
  brought definition-word links (SIP-007) into the Learner's section,
  which previously rendered plain text. Version intentionally NOT
  bumped; test zip rebuilt at 1.0.3.

---

## SIP-017 — compact separator "." ; popover themes (light/sepia/dark/system)

- **Requested:** 2026-12-01 (`feat-2026-12-01-002`)
- **Motivation:** em dash read as a range/apposition rather than a full
  stop; and the fixed cream card clashes with dark-mode pages.
- **Scope:**
  1. Compact sense separator becomes a period: `definition. "example"`.
     Trailing `;`/`,` from WordNet glosses is normalized first so no
     ";." appears; a period is added only when the definition lacks
     terminal punctuation.
  2. New setting `popoverTheme: 'light' | 'sepia' | 'dark' | 'system'`
     (default 'light' = current colors). The card's palette moves to
     CSS custom properties; 'system' follows `prefers-color-scheme` via
     a media query inside the shadow stylesheet. Options-page select;
     applies LIVE to an open card (attribute flip, no re-render).
- **Technical approach:** `--iw-*` variables on `.card` with
  `[data-theme]` variants (+ dark duplicated under the media query for
  'system'); `setTheme()` sets `card.dataset.theme`; status-chip tints
  and the amber example-highlight stay constant (self-contained chips
  legible on every palette). Compact separator logic in
  `renderSenseBlock`.
- **Test plan:** unit — separator ("." added after bare definitions,
  not after sentences, ";" normalized); setTheme flips the attribute
  immediately incl. on an open card; dataio round-trip carries
  popoverTheme. Gates green. (Palette CSS untested per house rule.)
- **Risks / edge cases:** definitions ending in "?" keep their mark;
  'system' changes only on OS theme flip (media query re-evaluates
  live); no contrast regressions — muted/border values chosen as pairs.
- **Docs:** PRD F2 + F6.
- **Outcome:** implemented in PR-46 (`pr/46-separator-themes`). Gates:
  typecheck, unit 183/183, e2e 42/42. Version intentionally NOT bumped;
  test zip rebuilt at 1.0.3.

---

## SIP-018 — pronunciation audio in the popover (US/UK buttons)

- **Requested:** 2026-12-01 (`feat-2026-12-01-003`)
- **Survey (vendor-verified, per the AGENTS.md documentation rule):**
  - **Merriam-Webster Learner's**: native-speaker US recordings; the
    JSON docs define the audio URL construction —
    `https://media.merriam-webster.com/soundc11/<subdir>/<file>.wav`
    where subdir = first letter of the audio filename, except names
    starting with "bix" → `bix`, "gg" → `gg`, digit/punctuation →
    `number`; filenames may contain spaces (URL-encoded).
  - **dictionaryapi.dev**: entries carry direct `phonetics[].audio`
    URLs (CDN mp3s; often US and UK variants across entries).
  - **WordNet offline core**: no audio.
- **Scope:** `DictionaryEntry.audio?: string[]`; both online normalizers
  collect URLs (MW builds them per the documented rule; dev gathers
  `phonetics[].audio` across ALL entries, not just the first); the
  popover renders a small 🔊 button per URL (≤2) beside the headword —
  labeled **US / UK** when the URL or source implies the accent — and
  in the Learner's section head; clicking plays via a media element
  (no extra permissions or CORS needed for playback). Cache version
  bumped (dictCache2 → dictCache3) so pre-audio cached entries regain
  audio. Privacy docs disclose the two media hosts.
- **Test plan:** unit — MW URL construction (first-letter, bix, gg,
  number, space-encoding) from doc-verified fixtures; dev collection
  across entries; popover buttons + accent labels + no-audio hidden;
  playback via stubbed Audio. e2e — no new case (network); gates green.
- **Risks / edge cases:** audio availability tracks the online tiers
  (offline-only users see no buttons — correct); a failed play is
  silent (network); MW audio is US-only (the free API supplies UK when
  available — labels say so honestly); hotlinking MW media is the
  documented client pattern for API users.
- **Docs:** PRD F2 bullet; PRIVACY.md media hosts; data-use table.
- **Outcome:** implemented in PR-48 (`pr/48-pronounce-audio`). Gates:
  typecheck, unit 187/187, e2e 42/42 (one known-flaky spec re-run
  clean). Version NOT bumped — test zip at 1.0.4; if 1.0.4 is already
  uploaded to the store, say the word and this ships as 1.0.5.

---

## SIP-019 — release-candidate versions for test builds (X.Y.Z-rcN)

- **Requested:** 2026-12-07 (`feat-2026-12-07-001`)
- **Motivation:** test builds were handed over under a final version number
  ("test zip at 1.0.4") — indistinguishable from the store artifact and
  from the previous test build, and every fix log ended with "version NOT
  bumped". The maintainer wants the distinction explicit: a test build is a
  release candidate (`1.0.4-rc1` in the request's example), and the final
  version is cut only after their confirmation. Also written into AGENTS.md
  ("Releases & external APIs"), where the earlier "produce the zip at the
  current version" rule is replaced.
- **Constraint (verified in Chrome itself):** the manifest's `version`
  accepts dot-separated integers only. Three throwaway extensions were
  loaded through the e2e harness's launcher: `"version": "1.0.4-rc1"` —
  Chrome never started it; `"version": "1.0.4"` plus `"version_name":
  "1.0.4-rc1"` — loaded, and `getManifest()` returned both; plain
  `"version": "1.0.4"` — loaded. developer.chrome.com was unreachable from
  this network, so this is established empirically, not quoted.
- **Scope:**
  1. `package.json` carries the full label: `X.Y.Z` is a store release,
     `X.Y.Z-rc1`, `-rc2`, … are test builds. No other form parses.
  2. `public/manifest.json` keeps the numeric `version`. The build fails if
     it is not the label's numeric part, or if it carries a hand-written
     `version_name` — the build owns that key.
  3. The build stamps `version_name` into `dist/manifest.json` for a
     release candidate (a store build stays a byte-identical copy of
     `public/`); `npm run package` writes `immerseword-<label>.zip` and
     announces a test build as "NOT for the Chrome Web Store".
  4. Options page and side panel show the label (`vX.Y.Z-rc1`) so the
     maintainer can tell which build is loaded; a store build shows
     `vX.Y.Z` exactly as before.
  5. This PR cuts the first candidate, `1.0.5-rc1`. It was first cut as
     `1.0.4-rc1`, reusing that number because CHROMEWEBSTORE.md listed 1.0.4
     as "Pending upload"; before the PR merged the maintainer reported 1.0.4
     live in the store, and the candidate was re-cut.
- **Technical approach:** `scripts/version.mjs` — pure `parseVersion`,
  `stampManifest` and `zipName`, shared by `build.mjs` and `package.mjs`;
  `displayVersion()` in `src/shared/version.ts` for the two pages.
- **Test plan:** unit — final vs candidate parsing; rejected shapes; a
  store build leaves the manifest untouched; a candidate is stamped right
  after `version`; a mismatched numeric version and a hand-written
  `version_name` are refused; the committed pair (`package.json`,
  `public/manifest.json`) is consistent; zip names; the UI label. e2e —
  the options page shows exactly the built manifest's label. Gates green.
- **Risks / edge cases:** every candidate of a release shares the numeric
  `version`, so nothing in Chrome distinguishes rc1 from rc2 — the label on
  the options page is what tells the builds apart. `-rcN` is the only
  accepted suffix (no `-beta`). A candidate's base number depends on the
  store's real state, which only the maintainer knows: a stale Version
  History sent the first cut to the wrong number (scope 5), so AGENTS.md now
  says to ask when the table does not settle it.
- **Docs:** AGENTS.md "Releases"; ADR-0009 (new) and a pointer in
  ADR-0008; PRD §9; CHROMEWEBSTORE.md; README.
- **Outcome:** implemented in PR-53 (`pr/53-release-candidates`). Gates,
  re-run at the re-cut version: typecheck, unit 214/214 (10 new), e2e
  42/42 — the e2e build was itself the candidate, so the options page was
  asserted to show `v1.0.5-rc1`. Guards exercised by hand: a stale
  `dist/`, a mismatched manifest `version` and a hand-written
  `version_name` are each refused; the final path builds a manifest
  byte-identical to `public/` and packages as "store zip". Cut
  `1.0.5-rc1` (`immerseword-1.0.5-rc1.zip`) — awaiting the maintainer's
  confirmation; the final 1.0.5 bump is NOT done.
- **Released (2026-12-09):** the maintainer confirmed the candidate ("I
  tested 1.0.5-rc1, it works") — the go-ahead the rule defines. Final
  `1.0.5` cut in PR-54 (`pr/54-release-1-0-5`): `package.json` → `1.0.5`,
  store zip `immerseword-1.0.5.zip`, and the Version History row carrying
  the release note. The upload itself stays with the maintainer.
- **Addendum (2026-12-09) — the Version History is for store releases
  only.** The maintainer directed: "in the `CHROMEWEBSTORE.md` file, please
  ONLY add release versions into it(end user cares), NEVER for rcN test
  versions(only developer cares, they can find out from git log). and sort
  from oldest to newest, newest always append at the last." PR-55
  (`pr/55-version-history-releases-only`) removes the `1.0.5-rc1` row the
  outcome above had added, orders the table 1.0.0 → 1.0.5, and moves the
  convention into AGENTS.md "Releases" (the last `-rcN` of a version is
  now looked up in `git log -- package.json`). The same message reported
  "version 1.0.5 has been submitted to chrome web store, and is pending
  review" — the 1.0.5 row reads **Submitted — pending review** until the
  maintainer reports publication.

---

## SIP-020 — "Phrases with this word" row on a word's card

- **Requested:** 2026-12-21 (`feat-2026-12-21-001`)
- **Motivation:** the question that opened the session — "is it a good
  idea to support phrase in ImmerseWord? … 'shake something up'" — exposed
  a blind spot of the per-word model. In "maybe I needed to shake
  something up in my life" nothing is tagged at the defaults (*shake* is
  rank 8,124, inside the 5k band; the quiet rule marks only words beyond
  the 20k list), the right-click menu offers `Look up "shake something
  up"` but sends the first word (*shake* — "building material used as
  siding or roofing"), and neither *shake* nor *up* leads to the meaning
  ("to make many changes in something"). A learner cannot flag a phrase
  they do not recognise; they can only discover it from a word they do
  know. The Learner's Dictionary already answers that: its entry for
  *shake* defines *shake down*, *shake out*, *shake up*, *shake a leg*,
  *fair shake* … as "defined run-on phrases", and one response carries
  all of them. This SIP builds the discovery path proposed at the end of
  that analysis — a row on a word's card listing those phrases, each one
  tap from its definition. Phrase *tagging* and phrase *selection* lookup
  are deliberately out of scope (scope item 5).
- **Sources (vendor-verified, per the AGENTS.md documentation rule; all
  read 2026-12-21):**
  - JSON structure reference (dictionaryapi.com/products/json): §2.1
    `meta.id` "consists of the headword, and in homograph entries, an
    appended colon and homograph number"; `meta.stems` "lists all of the
    entry's headwords, variants, inflections, undefined entry words, and
    defined run-on phrases. Each stem string is a valid search term that
    should match this entry" (the "battle:2" sample lists "battle it
    out", "battled it out" …); §2.19 `dros` — "A defined run-on phrase is
    an expression or phrasal verb formed from the headword", members
    `drp` + required `def`; §4.7 phrasal verbs, whose sample prints a
    phrase with a slash alternative: `"drp": "act on\/upon"`.
  - The same dictionary on the web (britannica.com/dictionary/shake):
    under the verb, "shake down", "shake out" and "shake up" — "shake
    (something) up or shake up (something): to make many changes in
    (something, such as a company or organization)", "The coach shook
    things up by hiring new assistants."; under the noun, "fair shake",
    "in two shakes", "no great shakes". britannica.com/dictionary/observe
    has none (hence the seeded row in the e2e spec).
  - dictionaryapi.dev, recorded live: `shake up` answers four verb
    senses under one "verb" meaning ("To agitate by shaking." … "To
    reorganize, to make reforms in.").
  - **Not verified — no key (SBFP-016 precedent):** the live response to
    a multi-word query. The reference makes a run-on phrase a valid
    search term, and the FAQ page (dictionaryapi.com/info/
    frequently-asked-questions) documents no encoding for spaces, so the
    request keeps the `encodeURIComponent` the tier already applies (a
    space becomes `%20`). The maintainer's test of the candidate is the
    live check.
- **Scope:**
  1. `DictionaryEntry.phrases?: string[]` — the defined run-on phrases of
     the headword's own entries, every homograph included ("shake" the
     verb and "shake:2" the noun), in dictionary order, deduped, ≤8. Only
     phrases that answer with a sense of their own are listed, so each
     one can be tapped.
  2. Popover: a **"Phrases with shake"** row — plain inline words like
     the synonyms row (SIP-006) — at the end of the Learner's section. A
     tap opens the phrase over the current entry (stacked, ‹ Back —
     SIP-008), where the Learner's section shows that phrase's own
     definition. When the chain itself answered from Merriam-Webster
     (no Learner's section), the row sits on the main card after the
     senses. For a word that is a form of another ("affluence" →
     "affluent", SBFP-016) the row names the parent.
  3. A tapped phrase is a lookup term like any word: the automatic chain
     fills the main card (dictionaryapi.dev), the Learner's section
     answers from the run-on's `def`. Two service changes make that work:
     (a) a slash phrase ("act on/upon") is matched by either alternative
     and tapped as the first; (b) the dev normalizer, which keeps one
     definition per part of speech, keeps definitions up to the
     three-sense cap for a phrase — a phrasal verb files every sense
     under one POS.
  4. Cache bumped v5 → v6: v5 entries predate the row and never gain it.
  5. Not in scope, deliberately: **tagging** phrases (the tagger wraps
     single tokens; vocabulary is keyed by one lemma; no phrase
     frequency list exists for the candidate rule; marking every "look
     at" would break SIP-010), **selecting** a phrase for lookup (the
     context menu still sends the first word — a separate request if
     wanted), and idioms the Learner's Dictionary does not file as
     run-ons. No key configured → no row, as for the Learner's section.
- **UX sketch** (illustrative; core senses and synonyms are the bundled
  data, the Learner's text is the vendor's web entry):

  ```
  shake   +   ✕
  NOUN   building material used as siding or roofing
  VERB   move or cause to move back and forth
         “The chemist shook the flask vigorously”
  ─ Learner's dictionary · Merriam-Webster ──────────────────
  shake  /ˈʃeɪk/  🔊 US
  verb   to move sometimes violently back and forth …
  PHRASES WITH SHAKE
  shake down, shake out, shake up, shake a leg, fair shake
  Synonyms
  shingle, milkshake, trill, agitate, …
  [ Known ] [ Learning ] [ Unknown ] [ Ignore ]
  ```

  Tapping **shake up**:

  ```
  ‹ Back   shake up   +   ✕
  VERB   To agitate by shaking.
         “If you shake up a can of cola and then open, you get an explosion.”
  VERB   To restore to its original shape by shaking.
  VERB   To upset or distress (a person).
  ─ Learner's dictionary · Merriam-Webster ──────────────────
  shake up
  to upset (someone); to shock or frighten (someone)
  “The accident shook up both drivers.”
  to make many changes in (something, such as a company or organization)
  “The coach shook things up by hiring new assistants.”
  ```
- **Technical approach:** `src/shared/phrase.ts` — `phraseForms`, the
  searchable forms of a displayed phrase ("act on/upon" → "act on", "act
  upon"), shared by the service (run-on matching) and the popover (what a
  tap sends). `normalizeMwLearnersEntry` collects the phrases from every
  returned entry whose id is the headword (with or without its `:N`) and
  returns a phrase's own entry without a row. `normalizeApiEntry` keeps
  up to three definitions per meaning for a multi-word lemma. The
  popover's synonyms row is generalised into `wordRow(kind, heading,
  words)`, used for both rows.
- **Test plan:** unit — `phraseForms` (plain, slash, multi-word); a shake
  fixture in the documented shape with the vendor's web content: the row
  lists the verb's and the noun's run-ons in dictionary order, skips an
  entry that is not the headword, skips a run-on without plain-text
  senses, dedupes, caps at 8; a form of a headword carries the
  headword's phrases; looking a phrase up returns its own entry with no
  row; "act on" and "act upon" both match "act on/upon"; a phrase
  reaches both online tiers intact (request URLs pinned, `%20` for the
  space); the recorded live "shake up" body yields three verb senses
  while a single word keeps one per POS. Popover — the row inside the Learner's section with its header; a tap
  navigates to the phrase and Back restores the row; a slash phrase
  displays as printed and taps as its first form; form-of names the
  parent; no row without phrases or without a key; a main-card row for a
  `mw`-sourced entry. e2e — the cache seeded (a key, a Learner's entry
  carrying phrases, answers for the phrase): the row renders, a tap
  opens the phrase with ‹ Back, Back returns to the word. Gates green.
- **Risks / edge cases:**
  - **Unrecorded payload.** No live response to a multi-word query could
    be recorded (no key). Should the API not answer a `%20` query, a tap
    degrades to today's behaviour for an unknown term — the main card
    from dictionaryapi.dev when it has the phrase, otherwise "no
    definition found", and no Learner's section. An SBFP carrying the
    recorded response then fixes the encoding.
  - `phraseForms` does not anticipate a `drp` printed with a placeholder
    in parentheses or a slash inside a multi-word alternative ("be/get
    tired of"); none is documented. Such a phrase would list, and tap to
    a miss.
  - The row is only as good as the Learner's Dictionary's run-ons: a
    word without any ("observe") shows no row; an idiom filed as its own
    headword ("shake-up", "piece of cake") is not a run-on and does not
    appear.
  - The dev tier caps a phrase at three senses in dictionary order ("To
    reorganize, to make reforms in." is the fourth of "shake up") — the
    PRD's "up to 3 senses" rule; the Learner's section carries the sense
    the reader needs.
  - A phrase is saved under itself as a vocabulary key ("shake up"): it
    appears in the vocabulary browser and the export, and is never
    tagged on a page (the tagger is per-token).
  - The cache bump orphans every cached entry once; they refill on
    demand.
- **Docs:** PRD F2 bullet; ADR-0002 amendment; PRIVACY.md and the store
  listing's data-use table (a lookup term may now be a phrase).
- **Release candidate:** `1.0.6-rc1` — 1.0.5 is "Submitted — pending
  review" in CHROMEWEBSTORE.md, so the next patch is the unreleased
  version (AGENTS.md "Releases").
- **Outcome:** implemented in PR-56 (`pr/56-phrases-with-this-word`). Gates:
  typecheck, unit 230/230 (16 new), e2e 43/43 (1 new — the row, a tap and
  ‹ Back, offline through the seeded cache). The candidate is cut as
  `1.0.6-rc1` (`npm run package` writes `immerseword-1.0.6-rc1.zip`) —
  awaiting the maintainer's test, which is also the live check of the
  multi-word Merriam-Webster query ("Not verified" above); the final 1.0.6
  bump is NOT done.
- **Addendum (2026-12-21) — the maintainer tested `1.0.6-rc1`:** "it
  works" — the row lists a headword's phrases (so the live response
  carries `dros`) and a tap opens the phrase's card. The follow-up report
  about "+" on that card is bug-2026-12-21-001 / SBFP-017. The report does
  not say whether the Learner's section filled for the tapped phrase, so
  the multi-word query itself stays recorded as not verified.
- **Released (2026-12-21):** the maintainer confirmed the candidate ("it
  works") on `1.0.6-rc3` and asked for the store release — the go-ahead
  the rule defines. Final `1.0.6` cut in PR-59 (`pr/59-release-1-0-6`):
  `package.json` → `1.0.6`, store zip `immerseword-1.0.6.zip`, and the
  Version History row carrying the release note (with the SBFP-017 and
  SBFP-018 fixes). The upload itself stays with the maintainer.
