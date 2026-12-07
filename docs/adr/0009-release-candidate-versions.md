# ADR-0009: Release-candidate versions — label in `package.json`, numeric manifest `version`, `version_name` stamped at build

**Status:** Accepted · **Date:** 2026-12-07

## Context

Test builds used to be handed over at the current version number ("test zip at
1.0.4"), so a test build, the previous test build and the store artifact could
all carry the same version. The maintainer asked for explicit release candidates:
a test build is `X.Y.Z-rcN` (their example: `1.0.4-rc1`), and the final `X.Y.Z`
exists only after their confirmation (SIP-019; the rule lives in AGENTS.md,
"Releases & external APIs").

The manifest's `version` is constrained by Chrome: dot-separated integers only.
Verified by loading throwaway extensions through the e2e launcher —
`"version": "1.0.4-rc1"` is never started by Chrome, while `"version": "1.0.4"`
with `"version_name": "1.0.4-rc1"` loads and `getManifest()` returns both.

## Decision

1. **One source of truth.** `package.json` → `version` holds the full label:
   `X.Y.Z` for a store release, `X.Y.Z-rcN` for a test build. No other suffix
   parses.
2. **`public/manifest.json` stays numeric.** Its `version` must equal the
   label's numeric part; the build fails otherwise, and fails on a hand-written
   `version_name` — the build owns that key.
3. **The build stamps the candidate label.** `scripts/build.mjs` copies
   `public/` verbatim (ADR-0008) and then, for a candidate only, writes
   `version_name` into `dist/manifest.json`. A store build's manifest is
   byte-identical to `public/manifest.json`.
4. **The artifact is named by the label.** `scripts/package.mjs` writes
   `immerseword-X.Y.Z-rcN.zip` for a candidate and announces it as a test
   build; `immerseword-X.Y.Z.zip` is the store zip.
5. **The UI shows the label.** Options page and side panel print
   `version_name ?? version`, so the maintainer can tell which candidate is
   loaded.

## Consequences

- A test build can no longer be mistaken for a store artifact — by file name,
  on the options page, or in the tool output that produced it.
- All candidates of one release share the numeric `version`, so nothing in
  Chrome distinguishes rc1 from rc2; the label on the options page does.
- Bumping to the final version is a one-line change in `package.json` (drop
  the suffix). Apart from that line and the absent `version_name`, the store
  build is the last candidate.
- A candidate's base number `X.Y.Z` depends on the store's actual state, not
  on the repository: the first candidate under this scheme was initially cut
  as `1.0.4-rc1` on the strength of a stale "Pending upload" row in
  CHROMEWEBSTORE.md, and re-cut as `1.0.5-rc1` when the maintainer reported
  1.0.4 live. AGENTS.md therefore says to ask when the Version History does
  not settle it.
- `parseVersion`, `stampManifest` and `zipName` live in `scripts/version.mjs`
  as pure functions, unit-tested like the packaging helpers.

## Alternatives considered

- **Suffix inside the manifest's `version`** (`"1.0.4-rc1"`): the literal
  reading of the request — Chrome refuses to load it. Rejected (verified).
- **A fourth numeric part** (`1.0.4.1` for candidates): hides the label —
  nothing reads as "rc" — and makes the store's `1.0.4` numerically lower than
  an installed candidate. Rejected.
- **Keep `package.json` at the final version and pass the label when
  packaging** (`npm run package -- --rc 1`): the candidate counter would live
  outside git and could repeat or skip. Rejected.
- **Name only the zip `-rc1`**: nothing inside the extension would say which
  candidate is loaded. Rejected.
