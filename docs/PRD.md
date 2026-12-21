# ImmerseWord — Product Requirements Document

| | |
|---|---|
| **Product** | ImmerseWord — Chrome extension for immersive English reading |
| **Version** | 1.0.0 (PRD v1) |
| **Date** | 2026-11-10 |
| **Status** | Approved |

---

## 1. Vision

**ImmerseWord turns any English web page into a structured language-learning session.**

Intermediate English learners stall between textbook exercises and real reading: real pages
are full of unknown words, bilingual translation becomes a crutch, and "look everything up"
destroys the flow that builds fluency. ImmerseWord packages three proven practices into one
distraction-free environment:

1. **Unknown-word tagging** — the page itself shows which words you probably don't know.
2. **Monolingual dictionary** — English definitions only, so meaning is acquired in English.
3. **The 3-pass reading method** — read for gist, study the vocabulary, then reread for fluency.

> One-sentence pitch: *Read the web in English three times — first for flow, then for words,
> then for fluency — with the page itself as your tutor.*

## 2. Personas

### P1 — "Mei", intermediate learner (B1–B2)
Reads English news/blogs for work. Knows roughly the most common 5,000 words. Wants to
graduate from translating every unknown word to tolerating ambiguity and acquiring vocabulary
in context. Primary user of all features.

### P2 — "Arjun", advanced learner (C1)
Reads long-form articles comfortably but wants to systematically close gaps at the 10k–20k
frequency band and keep a personal vocabulary notebook. Uses higher frequency bands, the
vocabulary browser, and export.

### P3 — "Sofia", tutor
Recommends tools to students. Evaluates whether ImmerseWord enforces good reading habits
(3-pass) rather than a translate-everything crutch. Cares about default settings being
pedagogically sound.

## 3. User stories

| # | Story | Priority |
|---|-------|----------|
| U1 | As a learner, I open any English page and words beyond my level are visually tagged, so I instantly see my vocabulary gaps. | P0 |
| U2 | As a learner, I click a tagged word and get an **English-only** definition with pronunciation and an example sentence. | P0 |
| U3 | As a learner, I classify each lookup (known / learning / ignored) and the page updates instantly, building my personal known-words list. | P0 |
| U4 | As a learner, I follow a guided **3-pass flow**: gist read → study pass → fluent reread, with per-pass behavior changes and completion stats. | P0 |
| U5 | As a learner, I switch the page into an **immersive reader view** (clean typography, themes, width/size controls, progress) and the tagging and passes follow me there. | P0 |
| U6 | As a learner, I review/manage my vocabulary in a side panel (per-page words + global search, filter by status) and export it as JSON. | P1 |
| U7 | As a learner, I set my level (2k/5k/10k/20k) and highlight styles once; the extension remembers and syncs my settings. | P1 |
| U8 | As a learner, I can look up any word via right-click even when tagging is off. | P2 |
| U9 | As a learner, everything works offline for the most frequent words; rare-word lookups use the network only when needed. | P1 |

## 4. Feature specifications

### F1 — Unknown-word tagging (U1)

- On page load (and on DOM changes), the content script walks text nodes, tokenizes words,
  lemmatizes them, and classifies each against:
  1. the **personal vocabulary list** (explicit statuses override everything), and
  2. the **candidate rule** (SIP-010): in the default *quiet* density, only words
     **absent from the 20k corpus** ("really complex") are candidates; the *full*
     density restores the original rarer-than-level rule; during the 3-pass Study
     pass, candidates always use the full level band. Words absent from the corpus
     must additionally be **validated English** against the bundled WordNet lemma
     lexicon (SBFP-011) — non-English tokens are never tagged. Rationale: tagging is a
     recommendation, not the only entry (dblclick reaches any word), so marks are
     spent only where they earn attention — over-tagging distracts from fluent
     reading.
- Rendering (defaults, user-configurable style/ intensity):
  | Status | Meaning | Visual (Pass 2 default) |
  |---|---|---|
  | *potentially unknown* (not in vocab list, rarer than band) | candidate | soft amber dotted underline |
  | `unknown` | user marked it unknown | amber underline |
  | `learning` | user is acquiring it | blue underline |
  | `known` / common word | no highlight | — |
  | `ignored` | never show (names, brand terms…) | — |
- Skipped entirely: `script`, `style`, `code`, `pre`, `textarea`, `input`, `contenteditable`,
  ARIA-hidden subtrees, already-tagged nodes, and **links** (`a`) — links are never modified:
  tag underlines over link styling mislead and tagged-word clicks would hijack navigation;
  lookups on linked words still work via selection + right-click.
- Tag mark style (setting): **whole-word underline** (default), **first-character mark**
  (only the first letter carries the decoration), or **no visible mark** — tags stay
  clickable in every mode; switching restyles open pages instantly without retagging.
- Performance budget: scanning and wrapping are batched (rAF + scheduler.yield), pages with
  >5,000 candidate words are processed in chunks; no long tasks >50 ms attributable to the
  extension during steady-state reading.
- SPA-safe: MutationObserver rescans only added/changed subtrees, debounced 250 ms.

### F2 — Monolingual dictionary (U2, U8, U9)

- Click (or double-click any word, or select + right-click → "Look up with ImmerseWord") opens a popover:
  - headword, phonetic IPA (when available), part of speech
  - **pronunciation audio** (SIP-018, SBFP-014): 🔊 US / 🔊 UK buttons
    beside the headword when the answering source carries working audio —
    native Merriam-Webster US recordings, plus the free API's documented
    gstatic pronunciations (often UK and US); the API's dead self-hosted
    media URLs are filtered (404s recorded 2026-12-01)
  - **"+" button** beside the headword records the current sentence as a personal
    example on demand (also recorded automatically at the Learning click)
  - numbered monolingual senses (up to 3), each with one example sentence when available
  - **tappable words inside definitions** (SIP-007): words in a definition
    or example that are rarer than the user's level render with a dotted
    underline; tapping one looks it up — circular glosses
    ("copiously — in a copious manner") become a guided chain. Restrictive
    candidate rule (SIP-008): only pure lowercase words of ≥3 letters are
    ever recommended — never single letters ("A"/"O"), capitalized words,
    acronyms, or apostrophe forms
  - **stacked navigation** (SIP-008): in-popover lookups (tapped
    candidates, synonym words, or a double-click on any word in the card)
    open the new entry over the original; "‹ Back" returns instantly to
    the entry underneath
  - **simultaneous dictionary sources** (SIP-013→015): when a Learner's
    dictionary key is configured and the shown entry is not already the
    learner's answer, a "Learner's dictionary · Merriam-Webster" section
    mounts **directly below the definitions** (above synonyms /
    "Recently met") and fills automatically from the cached lookup —
    Apple-Dictionary-style stacked sources, no click needed. Misses and
    network hiccups hide the section; a rejected key stays visible with
    its message
  - **Synonyms row** (SIP-005): up to 8 same-synset words from the bundled
    WordNet data (or the API fallback), shown as plain inline words —
    hover underlines; tapping a word looks it up — English-only thesaurus
    browsing (SIP-006: plain words, not tag-style chips)
  - **"Phrases with this word" row** (SIP-020): the phrases the Learner's
    dictionary defines at the shown headword (*shake down*, *shake up*,
    *fair shake* at *shake*), listed at the end of the Learner's section
    as plain words in dictionary order (up to 8); tapping one opens it
    over the current entry with its own learner definition — the way to
    reach a phrase whose every word is known but whose meaning is not.
    Absent without a Learner's key, for a headword without phrases, and
    on a phrase's own card; phrases are never tagged on the page.
    Recording such a phrase — with "+" or a status button — does not
    record the word it was reached from: that word's lookup-made Unknown
    flag is dropped, unless the learner classified the word themselves or
    recorded an example on it (SBFP-017)
  - status buttons: **Known / Learning / Unknown / Ignore**
  - "Recently met" section: the ≤3 most recent sentences in which the learner met the
    word (each with source page and date), newest first, with every form of the word
    highlighted — for a phrase, every form of each of its words
  - popover width configurable — Compact 320 / Default 480 / Wide 640 px (F6), responsive
    clamp on narrow viewports
  - popover layout configurable (SIP-016/017): **Comfortable** (POS and
    example on their own lines, default) or **Compact** (POS inline before
    the definition, example joined after a period: `definition.
    "example"`) — applies to the main and Learner's sections; the card
    never exceeds the viewport and scrolls internally when taller
  - popover theme configurable (SIP-017): **Light** (default) / Sepia /
    Dark / **Match system** (`prefers-color-scheme`); applies live
- Lookup chain: **bundled offline core** (top-frequency lemmas with WordNet glosses) →
  **Free Dictionary API** (dictionaryapi.dev, when online fallback is on) →
  **Merriam-Webster Learner's Dictionary** (opt-in third tier, only when the user
  pastes an API key — full-sentence learner definitions; SIP-012) → graceful
  "no definition found" state. The key lives in `chrome.storage.local`, is never
  synced, and is excluded from export/import.
  A word that dictionary files under a parent headword (derived forms such as
  *affluence* → *affluent*) is shown with **its own pronunciation** and a
  "noun form of affluent" note above the parent's definition — never relabeled
  as the looked-up word (SBFP-016).
- API responses are cached in `chrome.storage.local` (LRU, capped ≈ 2 MB / 2,000 entries).
- No translations are ever shown. This is a product principle, not a limitation.

### F3 — 3-pass reading mode (U4)

Per-page/tab session state machine. A floating **pass pill** (bottom-right, dismissible)
shows progress and triggers transitions; the side panel mirrors the same controls.

| | Pass 1 — Gist | Pass 2 — Study | Pass 3 — Fluency |
|---|---|---|---|
| Goal | Overall meaning; tolerate ambiguity | Vocabulary acquisition | Flow, consolidation, enjoyment |
| Tagging | Quiet rule (SIP-010) | **Elevated to the full level band** — all rare words marked | Quiet rule again |
| Lookups | Allowed (tap a word that blocks understanding → flagged `unknown`) | Central: popover + classification | Discouraged but available |
| UI hints | "Read for the gist. Don't stop for words." | "Tap words you don't know. Classify honestly." | "Reread at full speed. Enjoy it." |
| Exit | "Start Pass 2 →" | "Start Pass 3 →" (nags if zero lookups: gentle) | "Finish" → session summary |

- Session summary (also mirrored in side panel): time per pass, unique words seen, lookups,
  words classified `known`/`learning` during the session, estimated coverage
  (known + within-level tokens ÷ total tokens).
- Sessions are per tab + URL; closing the tab or explicit "Reset session" ends them. State
  lives in `chrome.storage.session` (survives service-worker restarts, cleared on browser close).

### F4 — Immersive reader mode (U5)

- Toolbar action "Immerse" (content-script pill + side panel button + context menu) replaces
  the page with a full-viewport reading overlay:
  - article extracted with Readability (title, byline, content only)
  - typography: font family (serif/sans), size, line height, measure (line width)
  - themes: light / sepia / dark
  - reading progress bar; Esc or ✕ returns to the original page (original DOM untouched)
- Word tagging, popovers, pass mode, and the pass pill all work inside the reader.
- Reader preferences persist (synced) and pre-seed from options.

### F5 — Vocabulary manager (U3, U6)

- Data model: `lemma → { status, firstSeen, lastSeen, timesSeen, lookupCount, definition?, examples? }`.
  `examples` holds up to 3 sentences captured at the moment the word was marked
  **Learning** from the popover (newest first, deduped; each with source page and date),
  shown back in the popover's "Recently met" section (F2).
- Surfaces:
  - popover status buttons (per word, instantly re-renders all occurrences on the page)
  - side panel "This page" list (grouped by status) and global "Vocabulary" browser
    (search, filter by status, edit status, delete)
- Import/export the full vocabulary + settings as a single JSON file (options page).

### F6 — Settings (U7)

Options page + side panel quick settings:

- Level band: 2k / 5k / 10k / 20k (default **5k**)
- Tag density (SIP-010): **Quiet** (default — learning/unknown + unlisted words only) /
  Full (legacy rarer-than-level marking); the Study pass elevates regardless
- Tagging: on/off; highlight intensity (subtle/normal/vivid); show candidates on/off
- Popover width: 320 / 480 / 640 px (default **480**); popover layout: Comfortable / Compact (default **Comfortable**); popover theme: Light / Sepia / Dark / Match system (default **Light**) — SIP-016/017
- Pass 1 behavior: hide tags entirely vs. faint marks
- Reader defaults: theme, font, size, width, line height
- Dictionary: online fallback on/off (offline-only mode); Learner's-dictionary
  API key (Merriam-Webster) — presence enables the tier
- Data: import/export, clear dictionary cache, reset vocabulary

## 5. UX flows

### 5.1 First run
1. Install → side panel opens automatically once (onboarding card): pick level, see the
   3-pass concept in three sentences, "Try it on this page".
2. Defaults apply (level 5k, subtle highlights, Pass 1 hint pill after first navigation).

### 5.2 Core loop (the 3-pass session)
1. Learner opens an article. Tagging appears (or is deferred if session starts in Pass 1).
2. Learner clicks the extension icon → side panel → "Start 3-pass session".
3. **Pass 1** — clean page, gentle timer-free reading; tapping a blocking word flags it.
4. **→ Pass 2** — tags appear; learner works through popovers, classifying words.
5. **→ Pass 3** — page quiets down; learner rereads at speed.
6. **Finish** — session summary card; vocabulary persists for the next page.

### 5.3 Drive-by lookup (no session)
Tagging on, click any rare word → popover → classify or dismiss. Vocabulary accrues across
pages; frequency + personal list make every next page smarter.

## 6. Non-goals (v1)

- ❌ Translation / bilingual dictionaries (product principle).
- ❌ Languages other than English.
- ❌ Spaced-repetition review games, flashcards.
- ❌ Accounts, cloud sync of vocabulary (settings sync only), analytics telemetry.
- ❌ PDF / EPUB rendering inside the reader.
- ❌ Automated "known-words" assessment tests.

## 7. Success metrics (product-level, measured locally only)

- A session completes all 3 passes with ≥5 words classified in Pass 2 (qualitative goal:
  encourages honest study pass).
- Time-to-first-definition < 100 ms for bundled words, < 1.5 s p95 for API lookups.
- Zero perceptible page-jank attributable to tagging on a 2,000-word article.
- Vocabulary list grows across sessions and subsequent pages show fewer candidate tags
  on previously-read topics (personalization loop working).

## 8. Privacy

- All learning data (vocabulary — including captured example sentences — sessions, cache)
  stays in `chrome.storage.local`/`session` on the device. Settings sync via the user's own
  Chrome sync. Example sentences store only the page's origin + path, never query strings.
- The only network request the extension ever makes is to `api.dictionaryapi.dev` for words
  missing from the bundled dictionary (can be disabled in settings).
- No analytics, no accounts, no page-content transmission anywhere else.

## 9. Release

- Manifest V3, Chrome stable ≥ 120 (verified against current stable in E2E).
- Distributed via Chrome Web Store — v1.0.0 published 2026-11-19:
  https://chrome.google.com/webstore/detail/ndfeogobbcfkmegldedocacdkkpoipgl
  (see `CHROMEWEBSTORE.md`); unpacked load supported for
  development.
- Test builds are release candidates — `X.Y.Z-rc1`, `-rc2`, … — never a
  final version number; the options page and side panel show that label.
  The Chrome Web Store zip (`X.Y.Z`) is cut only after the maintainer
  confirms the candidate (SIP-019, ADR-0009).
