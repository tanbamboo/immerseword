# User-Reported Bugs — Raw Records

Immutable, append-only log of bug reports exactly as received, with a
timestamp and a stable ID (`bug-YYYY-MM-DD-NNN`). Never edit past entries.
Analysis and fixes live in [../sbfp_logs.md](../sbfp_logs.md).

---

## bug-2026-11-11-001 — e2e failure: reader article not tagged

**Recorded:** 2026-11-11 09:26 +0800
**Source:** user report (ZCode session)
**Status:** fixed — PR-8 (`pr/08-reader-e2e-flake`, PR #1)

**Raw report:**

> some e2e test failed when run `npm run test:e2e`, the logs:
>   ✗ launcher opens the reader with the extracted, tagged article
>     AssertionError [ERR_ASSERTION]: serendipity should be tagged in the reader
>     at file:///D:/Coding/immerseword/tests/e2e/reader.e2e.mjs:47:18
>     at async withHarness (file:///D:/Coding/immerseword/tests/e2e/harness.mjs:155:12)
>     at async Object.run (file:///D:/Coding/immerseword/tests/e2e/reader.e2e.mjs:19:7)

*(Entry recorded retroactively when this log was created; timestamp is the
report's arrival time in session.)*

---

## bug-2026-11-11-002 — context-menu lookup and double-click show no popover

**Recorded:** 2026-11-11 13:46 +0800
**Source:** user report (ZCode session)
**Status:** fixed — PR-12 (`pr/12-lookup-any-word`); see SBFP-002

**Raw report:**

> when I use the extension, it doesn't work when right click the selected
> word and select "Look up xxxx from ImmerseWord" from the right menu, there
> aren't any popup window displayed; and double clicking the word also
> doesn't work.

---

## bug-2026-11-11-003 — wrong lemmas: possessives, ing/ed forms, -ly adverbs

**Recorded:** 2026-11-11 14:10 +0800
**Source:** user report (ZCode session)
**Status:** fixed — PR-13 (`pr/13-lemma-quality`); see SBFP-003

**Raw report:**

> when I use the extension, I found it doesn't work correctly when there are
> something like "market's", "vendor's", and not work properly for
> "shaping"(should show the definition of shape, as it's the ing form of
> shape), "roughly"(should not show the definition of rough), "embedding"
> (should show definition of embedding or embed, but show it can't find the
> definition of embedd), and some mistakes likes:
> overstated -> overstat
> disgruntled -> disgruntl
> shaping -> shap

---

## bug-2026-11-11-004 — brands and domain names tagged as unknown words

**Recorded:** 2026-11-11 14:43 +0800
**Source:** user report (ZCode session)
**Status:** fixed — PR-14 (`pr/14-brand-domain-tagging`); see SBFP-004

**Raw report:**

> when I use the extension, I found it doesn't work correctly when process
> sentence like " hashes, external IPs, domains and URLs (VirusTotal,
> abuse.ch, AbuseIPDB, GreyNoise, urlscan.io)", it shouldn't tag
> VirusTotal, AbuseIPDB, GreyNoise, urlscan(contain in urlscan.io) as
> word, these are some product names, brands or domain names.

---

## bug-2026-11-11-005 — contractions tagged as unknown words

**Recorded:** 2026-11-11 15:04 +0800
**Source:** user report (ZCode session)
**Status:** fixed — PR-15 (`pr/15-contractions`); see SBFP-005

**Raw report:**

> and it still doesn't work correctly for "you're", "I'm", "you'll", I
> can't recognize them all

---

## bug-2026-11-11-006 — "core dictionary failed to load: Failed to fetch" on reload

**Recorded:** 2026-11-11 15:15 +0800
**Source:** user report (ZCode session, screenshot transcribed)
**Status:** fixed — PR-16 (`pr/16-core-load-retry`); see SBFP-006

**Raw report:**

> when I reload the extension, Google Chrome tell some errors, after click
> I got this, get a snapshot for the errors

**Error dialog (transcribed from the user's screenshot):**

> [ImmerseWord] core dictionary failed to load: TypeError: Failed to fetch
> `background/service-worker.js` (anonymous function) — 1 error

## bug-2026-11-12-001 — classifying a double-clicked common word never tags it

**Recorded:** 2026-11-12 17:06 +0800
**Source:** user report (ZCode session)
**Status:** fixed — PR-22 (`pr/22-tag-classified-common-words`); see SBFP-007

**Raw report:**

> after I double click to query the definition of a word which is not a
> candidate, the word is not been tagged, no matter I choose "Learning" or
> "Unknown". it should be tagged and underlined.

---

## bug-2026-11-16-001 — Pass 1 "faint candidate marks" setting never renders

**Recorded:** 2026-11-16 08:51 +0800
**Source:** code analysis finding (ZCode session); user approved filing it
**Status:** fixed — PR-23 (`pr/23-pass1-marks-selector`); see SBFP-008

**Raw report:**

> Project analysis found a stray bracket in the Pass 1 selector of
> `public/content/content.css`: `html[data-iw-pass="1"][data-iw-p1-marks]]`
> (extra `]` before ` span.iw-word`). The invalid selector is silently
> dropped by the browser, so the optional "faint candidate marks in Pass 1"
> setting (F6: Pass 1 behavior — hide tags vs. faint marks) never renders.
> *(Verification during fix traced the stray bracket to the generator
> itself — see SBFP-008: both the light DOM and the reader's shadow DOM
> were affected.)*

---

## bug-2026-11-16-002 — store upload rejected: "key field is not allowed in manifest"

**Recorded:** 2026-11-16 13:17 +0800
**Source:** user report (ZCode session — Chrome Web Store Developer Dashboard)
**Status:** fixed — PR-26 (`pr/26-package-without-key`); see SBFP-009

**Raw report:**

> when I upload the zip file to developer dashboard, I got this:
>
> There was a problem uploading your file. Please try again.
> key field is not allowed in manifest.

---

## bug-2026-11-16-003 — store icon upload fails; icon PNGs are 3.125× their declared size

**Recorded:** 2026-11-16 13:33 +0800
**Source:** user report (ZCode session — Chrome Web Store Developer Dashboard)
**Status:** fixed — PR-27 (`pr/27-store-icon`); see SBFP-010

**Raw report:**

> when I upload the 128x128 icon in dashboard, it failed. please create a
> new store icon following image guildlines at:
> https://developer.chrome.com/webstore/images#icons



---

## bug-2026-11-24-001 — non-English words tagged as candidates

**Recorded:** 2026-11-24 14:14 +0800
**Source:** user report (ZCode session)
**Status:** fixed — PR-37 (`pr/37-english-validation`); see SBFP-011

**Raw report:**

> when I use the extension, even the latest 1.0.1 version, there are too
> much none English words been tagged. are there any full validated and
> offline English dictionary to determine if an English word? such as
> Oxford English Dictionary(OED)?

---

## bug-2026-11-25-002 — Learner's button always says "no entry" for real words

**Recorded:** 2026-11-25 09:56 +0800
**Source:** user report (ZCode session)
**Status:** fixed — PR-40 (`pr/40-mw-shape`); see SBFP-012

**Raw report:**

> there must be something wrong, I always got "The Learner's dictionary
> has no entry for this word." after click the button for several words.

---

## bug-2026-11-25-003 — Learner's lookups still failing: wrong API host

**Recorded:** 2026-11-25 10:42 +0800
**Source:** user report (ZCode session — after testing the SBFP-012 build; official doc linked)
**Status:** fixed — PR-41 (`pr/41-mw-host`); see SBFP-013

**Raw report:**

> still doesn't working, please refer official document at:
> https://www.dictionaryapi.com/products/api-learners-dictionary.
> and never automatically bump version number. I will tell you to bump
> version number manually after I tested the zip.

---

## bug-2026-12-01-004 — dictionaryapi.dev audio never plays; accent labels inconsistent

**Recorded:** 2026-12-01 14:58 +0800
**Source:** user report (ZCode session — MW audio confirmed working)
**Status:** fixed — PR-49 (`pr/49-dev-audio-dead`); see SBFP-014

**Raw report:**

> audio from Merriam-Webster Learner's Dictionary works, but from
> dictionaryapi.dev doesn't work. and please always show the pronounce
> accent US or UK in the button.

---

## bug-2026-12-02-001 — Learner's definitions fused: MW's {bc} separator dropped

**Recorded:** 2026-12-02 09:53 +0800
**Source:** user report (ZCode session — verified; source identified as the Learner's section)
**Status:** fixed — PR-51 (`pr/51-mw-bc-separator`); see SBFP-015

**Raw report:**

> when there are multi definitions, there should have ";" between these
> definitions. for example, for word "colleague", the definition
> displayed is "a person who works with you a fellow worker", I'm very
> sure it's the combined of 2 definitions, and should be "a person who
> works with you; a fellow worker". please verify it.
>
> (follow-up, identifying the source) it's from the "Learner's
> dictionary · Merriam-Webster"

---

## bug-2026-12-04-001 — Learner's section shows a parent word's entry for "affluence"

**Recorded:** 2026-12-04 14:16 +0800
**Source:** user report (ZCode session — cause confirmed against Merriam-Webster's own dictionary)
**Status:** fixed — PR-52 (`pr/52-mw-run-on-forms`); see SBFP-016

**Raw report:**

> when I lookup the word "affluence", there is some strange things happened:
> in the "Learner's dictionary · Merriam-Webster" section, it shows "affluence
> /ˈæfluwənt/", and adjective having a large amount of money and owning many
> expensive things. “an affluent country”. it seems it shows the definition of
> "affluent"

---

## bug-2026-12-21-001 — "+" on a phrase opened from "Phrases with shake" seems to record the word, not the phrase

**Recorded:** 2026-12-21 10:46 +0800
**Source:** user report (ZCode session — while testing the 1.0.6-rc1 candidate of SIP-020)
**Status:** fixed — PR-57 (`pr/57-record-phrase-not-word`); see SBFP-017

**Raw report:**

> it works, but after click "shark up" from "Phrases with shake" section,
> click the button "+" in that popover window should record this phrase but
> not word "shake"

---

## bug-2026-12-21-002 — "mingling" is looked up as "ming" instead of "mingle"

**Recorded:** 2026-12-21 11:53 +0800
**Source:** user report (ZCode session — sentence quoted; a second report on the `1.0.6-rc` builds)
**Status:** fixed — PR-58 (`pr/58-lemmatizer-truncated-stem`); see SBFP-018

**Raw report:**

> it still failed to process word "mingling" in "After the pre-event mingling
> was over", it look up for the word "ming" but "mingle"
