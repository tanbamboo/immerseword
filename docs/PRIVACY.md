# ImmerseWord — Privacy Policy

*Effective: 2026-11-10*

ImmerseWord is a Chrome extension that helps English learners read web pages.
This policy explains what happens to your data when you use it.

## What stays on your device

Everything you do in ImmerseWord is stored **locally in your browser**:

- Your **vocabulary** — the words you marked as known, learning, unknown, or
  ignored, with dates and counts.
- Your **settings** — level, tagging preferences, reader theme and typography.
- Your **dictionary cache** — definitions for words you already looked up
  (so repeat lookups are instant and offline).
- Your **3-pass reading sessions** — kept only until you close the browser.

This data never leaves your device through ImmerseWord. If you have Chrome
Sync enabled, your settings may sync through your own Google account as part
of Chrome's standard extension-settings sync — we have no access to it.

## Pronunciation audio

When you tap a 🔊 pronunciation button, the audio file is fetched from
the dictionary that provided it: Merriam-Webster's media host
(`media.merriam-webster.com`, US recordings, optional API key) or the
Free Dictionary API's pronunciation CDN (`ssl.gstatic.com`). Only the
audio file is requested — no identifiers, nothing else.

## The optional learner's dictionary

If you paste a Merriam-Webster API key in Settings, lookups that both the
offline dictionary and the free dictionary fallback could not answer are
sent to `api.dictionaryapi.com` (the word or phrase and your key, nothing else).
The key is stored only on this device, never synced, and never included
in exported data. Remove it any time and this request never happens.

## The one network request we can make

ImmerseWord bundles an offline dictionary for the most frequent English
words. When you look up a word that is **not** in the offline dictionary and
online fallback is enabled, the extension sends that single word to the free
Dictionary API (`api.dictionaryapi.dev`) to fetch its definition. A phrase you
open from the "Phrases with this word" row goes the same way, as the few
dictionary words it is made of. Nothing
else is sent — no page content, no identifiers, no browsing data. You can
turn this off at any time in Settings ("Online dictionary fallback") for a
fully offline extension.

## What we never do

- No accounts, no sign-in.
- No analytics, telemetry, or tracking of any kind.
- No advertising.
- No selling or sharing of data.
- No reading or transmission of your browsing history or page content.

## Data deletion

Everything ImmerseWord stores lives in the extension's browser storage.
Delete it any time via the settings page ("Reset vocabulary", "Clear
dictionary cache"), or remove the extension entirely — which erases all of
its storage.

## Contact

Questions about this policy? Open an issue at
[github.com/tanbamboo/immerseword/issues](https://github.com/tanbamboo/immerseword/issues).
