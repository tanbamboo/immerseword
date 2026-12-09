# ImmerseWord — Agent Instructions

## Branching & PR workflow

- `main` stays clean: never commit feature or bugfix work directly on `main`.
- Every feature or bugfix is implemented on its own branch, named `pr/NN-slug`
  (use the next free number: `git branch --list 'pr/*' | sort`).
- Deliver by pushing the branch, opening a PR against `main`, and merging the
  PR — never by committing or fast-forwarding `main` directly.
- Merge only with all gates green: `npm run typecheck`, `npm run test:unit`,
  `npm run test:e2e`.

## Feedback intake — any language (applies to both workflows below)

Users may write feedback in any language. When feedback (or any part of it)
is not in English:

1. **Translate** it into English. Preserve meaning, not wording.
2. **Record** the raw feedback as both parts combined: the original
   non-English text first, then its English translation below it (label the
   translation, e.g. `English translation:`). Never keep only one part.
3. **Classify and proceed**: determine the feedback type (bug or feature
   request) from the translated message, then follow the corresponding
   workflow below with the translated text — quote it wherever the workflow
   uses the feedback (raw log blockquote, SBFP/SIP analysis, PRD/ADR
   updates).

## Bug-report workflow

When the user reports a bug:

1. **Record** the raw report verbatim in `docs/user_feedback/bugs.md` with a
   timestamp and a stable ID (`bug-YYYY-MM-DD-NNN`); for non-English reports,
   apply the feedback-intake rule above (original + English translation).
   Never edit past entries.
2. **Analyze** it and write a structured bugfix proposal (SBFP) in
   `docs/sbfp_logs.md`: symptom, root cause, evidence, fix, verification,
   risks, outcome.
3. **Implement** the fix on its own `pr/NN-slug` branch and deliver via PR
   (per the branching rule above); append the outcome to the SBFP entry when
   the PR merges.

## Feature-request workflow

When the user requests a new feature:

1. **Record** the raw request verbatim in `docs/user_feedback/feats.md` with a
   timestamp and a stable ID (`feat-YYYY-MM-DD-NNN`); for non-English requests,
   apply the feedback-intake rule above (original + English translation).
   Never edit past entries.
2. **Analyze** it and write a structured improvement proposal (SIP) in
   `docs/sip_logs.md`: motivation, scope, UX sketch, technical approach,
   test plan, risks, outcome.
3. **Update docs**: extend `docs/PRD.md` and add or amend the related ADR in
   `docs/adr/` as part of the same PR as the implementation.
4. **Implement** on its own `pr/NN-slug` branch and deliver via PR (per the
   branching rule above); append the outcome to the SIP entry when the PR
   merges.

## Releases & external APIs

- **Test builds are release candidates**: a build handed to the maintainer
  for testing is versioned `X.Y.Z-rc1`, then `-rc2`, `-rc3`, … for every
  further test build (e.g. `1.0.6-rc1`) — never a final version number.
  `X.Y.Z` is the next unreleased version. The last row of the Version
  History is the latest store release. Reuse a version whose row is still
  **Pending upload**, continuing its `-rc` numbering (`git log --
  package.json` has the last one used); otherwise take the next patch
  unless the maintainer names the version. When the table does not settle
  whether a version is already in the store, ask. The PR whose result is
  to be tested sets the label in `package.json` and moves
  `public/manifest.json`'s `version` along when `X.Y.Z` changes.
- **`CHROMEWEBSTORE.md` tracks store releases only** — what end users
  get. Never add a test build (`-rcN`) to it; developers find those in
  git history. Its Version History is ordered oldest to newest: append a
  new version as the last row when its store zip is cut, and update that
  row's status as the maintainer reports (Pending upload → Submitted —
  pending review → Published).
- **Final bumps are manual**: the final `X.Y.Z` (e.g. `1.0.5`) and the
  Chrome Web Store zip cut from it come only after the maintainer confirms
  the test version is OK — their confirmation is the go-ahead. An `-rc`
  label is not a final version: never strip it on your own.
- **How the version is carried**: `package.json` holds the full label;
  `public/manifest.json` holds the numeric `version` only (Chrome refuses
  to load a suffix there). The build stamps an `-rc` label into the
  manifest's `version_name`, and `npm run package` writes
  `immerseword-<label>.zip`: `1.0.5-rc1` is a test build, `1.0.5` the
  store zip.
- **External-API details come from the vendor's own documentation** —
  endpoint URLs, hosts, and response fixtures are copied from the
  official product pages (or recorded live responses), never written
  from memory. Two shipped bugs (SBFP-012, SBFP-013) came from invented
  shapes and a wrong host that no test could catch because the fetcher
  was faked — pin the documented URL prefix in tests.
