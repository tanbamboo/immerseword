# User-Requested Features — Raw Records

Immutable, append-only log of feature requests exactly as received, with a
timestamp and a stable ID (`feat-YYYY-MM-DD-NNN`). Never edit past entries.
Analysis and implementation live in [../sip_logs.md](../sip_logs.md).

---

## feat-2026-11-11-001 — don't tag inside links; configurable tag underline style

**Recorded:** 2026-11-11 15:36 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-17 (`pr/17-link-untouched-tag-style`); see SIP-001

**Raw request:**

> when I use the extension, I found it doesn't work correctly when it
> process links, it shouldn't change anything for the links. It's
> misleading to visualize links as a tagged word. Maybe only underlining
> the first charactor of the tagged word is better. please give user a
> choice in extension settings.

## feat-2026-11-12-001 — record the sentence where a Learning word was met; show recent ones

**Recorded:** 2026-11-12 15:07 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-18 (`pr/18-learning-example-sentences`); see SIP-002

**Raw request:**

> when I use the extension, after I exposed to a new word(Learning
> status), I want it to record the surrounding sentence around the word
> as an example in my personal language lifecycle. And I also want to
> show the sentences one by one(maybe limit to 3 recently) which I met
> before.

## feat-2026-11-12-002 — "+" button to record exposures; wider popover; highlighted word in examples

**Recorded:** 2026-11-12 15:42 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-19 (`pr/19-example-plus-button`); see SIP-003

**Raw request:**

> as user can only click "Learning" button once, please add another "+"
> button after the word in the popover window to record the word and
> context exposure. and the width of the popover window should be
> increased to display example sentences. and in the example sentences,
> the word should be highlighted.

## feat-2026-11-12-003 — popover width: 480 px default and a settings choice; "+" after the IPA

**Recorded:** 2026-11-12 16:14 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-20 (`pr/20-popover-width-setting`); see SIP-004

**Raw request:**

> popover window is still not wide enough, maybe increase to 480 px? or we
> can let user make the choice in settings, such as 3 options(320px, 480px,
> 640px)? and the "+" button should after the IPA when it's availble.

---

## feat-2026-11-16-001 — show synonyms in the popover, like an English thesaurus

**Recorded:** 2026-11-16 14:51 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-28 (`pr/28-synonyms`); see SIP-005

**Raw request:**

> when I use the extension, can it also display the synonyms of the word?
> like 'English Thesaurus' dictionary


---

## feat-2026-11-16-002 — synonyms as plain words, not tag-style chips

**Recorded:** 2026-11-16 16:05 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-29 (`pr/29-synonym-style`); see SIP-006

**Raw request:**

> the display of synonyms is bad, maybe bold or underline when hover
> over, just not display them as tags.

---

## feat-2026-11-17-001 — tap words inside definitions to chain lookups

**Recorded:** 2026-11-17 09:37 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-30 (`pr/30-definition-links`); see SIP-007

**Raw request:**

> when I lookup the word "copiously", I got "adverb, In a copious
> manner", but I still can't comprehend the meaning. maybe should let me
> click on the "copious" to lookup the definition of it.

---

## feat-2026-11-17-002 — restrictive link rules; dblclick any popover word; stacked popover with Back

**Recorded:** 2026-11-17 10:38 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-31 (`pr/31-link-rules-popover-stack`); see SIP-008

**Raw request:**

> never create links for "A" or "O", it's silly. there should be
> restrictive rules to recommend a candidate. and user can always double
> click a word to lookup the definition. and when click a candidate word
> or double click any word on the popover window, the new popover window
> should float over the original, and there should be a "back" button,
> click it can "back" to the original one.

---

## feat-2026-11-18-001 — larger lookup word in the popover

**Recorded:** 2026-11-18 08:59 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-32 (`pr/32-lemma-size`); see SIP-009

**Raw request:**

> in the popover window, please increase the font size of the lookup
> word.

---

## feat-2026-11-18-002 — quiet tagging: candidates only when really needed

**Recorded:** 2026-11-18 09:32 +0800
**Source:** user request (ZCode session — design discussion, direction confirmed)
**Status:** implemented — PR-33 (`pr/33-quiet-tagging`); see SIP-010

**Raw request:**

> after using the extension for a few days, I am thinking a foundational
> problem: which words should be tagged as candidate? for the immersive
> and fluent reading and browsing, it should only tag really needed words
> as less as possible, like Learning status words and really complex and
> above user's vocabulary. even the extension didn't tag a word, users
> still can double click to lookup the definition if they want. but if
> tagged too much, it will distract the attention of user

---

## feat-2026-11-24-002 — learner's-dictionary definitions (Merriam-Webster)

**Recorded:** 2026-11-24 16:56 +0800
**Source:** user request (ZCode session — direction confirmed: MW Learner's, appended last in the chain)
**Status:** implemented — PR-38 (`pr/38-learners-dictionary`); see SIP-012

**Raw request:**

> for the word definition, now we support wordNet and dictionaryapi.dev,
> but sometime I still can't find out the meaning from the definition,
> even with drill down. is it possible to support some Learner's
> dictionary, such as Oxford Leaner's dictionary, Cambridge Leaner's
> dictionary, etc?

---

## feat-2026-11-25-001 — "I still don't understand" button for the Learner's dictionary

**Recorded:** 2026-11-25 09:06 +0800
**Source:** user request (ZCode session — after testing SIP-012; supersedes the chain-flip question)
**Status:** implemented — PR-39 (`pr/39-learners-button`); see SIP-013

**Raw request:**

> (answering "flip the lookup order?") I prefer a button named like
> "I still don't understand, show me the definition from Learner's
> dictionary" in the popover window, and then a new section to display
> the definition from Learner's dictionary.

---

## feat-2026-11-25-004 — Learner's section placement + "More ⌄" button restyle

**Recorded:** 2026-11-25 14:08 +0800
**Source:** user request (ZCode session — after confirming SBFP-013 works)
**Status:** implemented — PR-42 (`pr/42-learners-placement`); see SIP-014

**Raw request:**

> it works now, but there are something to improve: 1, the
> Merriam-Webster Leaner's dictionary section should just below Offline
> WordNet and dictionaryapi.dev, and before "Recently met" section. 2,
> the button "still don't understand ..." is too ugly, change to
> "More >>(arrow toward down)", at the bottom right of the "definition
> section" of popover window.

---

## feat-2026-11-25-005 — Apple-Dictionary-style simultaneous sources display

**Recorded:** 2026-11-25 14:34 +0800
**Source:** user request (ZCode session — with Apple Dictionary app screenshot)
**Status:** implemented — PR-43 (`pr/43-simultaneous-sources`); see SIP-015

**Raw request:**

> but the "Learner's dictionary · Merriam-Webster" section is still in
> the bottom. maybe you can display multi dictionary in the same time,
> like Apple Dictionary App snapshot

---

## feat-2026-12-01-001 — popover layout options: compact senses + scrolling

**Recorded:** 2026-12-01 10:27 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-45 (`pr/45-popover-layout`); see SIP-016

**Raw request:**

> as now it support multi dictionaries, the popover window doesn't have
> enough space. maybe we should give user more options about the popover
> window layout, such as combine verb/noun tags with definition, or
> combine definition with example sentence, or scroll bar when needed,
> etc.

---

## feat-2026-12-01-002 — period separator in compact senses; popover themes

**Recorded:** 2026-12-01 13:34 +0800
**Source:** user request (ZCode session — after testing SIP-016)
**Status:** implemented — PR-46 (`pr/46-separator-themes`); see SIP-017

**Raw request:**

> seems good. but between definition and sample sentence, maybe "." is
> better than "-". and maybe should also let popover window support
> dark/light/sepia/system theme styles, user can make their choice in
> settings.

---

## feat-2026-12-01-003 — pronunciation audio (US/UK) in the popover

**Recorded:** 2026-12-01 14:17 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-48 (`pr/48-pronounce-audio`); see SIP-018

**Raw request:**

> does any of the dictionaries we used support word pronounce audio,
> especially UK/US native speaker pronounce audio? that's a really
> great feature for user.

---

## feat-2026-12-07-001 — release-candidate version numbers for test builds

**Recorded:** 2026-12-07 13:46 +0800
**Source:** user request (ZCode session — process rule, also recorded in AGENTS.md "Releases")
**Status:** implemented — PR-53 (`pr/53-release-candidates`); see SIP-019

**Raw request:**

> add a new rule: when release test versions, please release in version
> number like 1.0.4-rc1. after I confirmed the test versions is OK, then
> bump version number and then release for chrome web store like 1.0.4.

---

## feat-2026-12-21-001 — "phrases with this word" row on a word's card

**Recorded:** 2026-12-21 10:02 +0800
**Source:** user request (ZCode session)
**Status:** implemented — PR-56 (`pr/56-phrases-with-this-word`); see SIP-020

**Raw request:**

> "phrases with this word" seems a good idea, let's try it

**Context — the question that opened the same session (verbatim), which
the request answers by picking the "phrases with this word" option:**

> is it a good idea to support phrase  in ImmerseWord? such as when I
> read the sentence "maybe I needed to shake something up in my life.",
> i want to know the meaning of the phrase "shake something up".
