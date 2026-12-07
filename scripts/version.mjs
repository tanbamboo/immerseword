/**
 * Version policy (AGENTS.md "Releases & external APIs", ADR-0009, SIP-019).
 *
 * `package.json` carries the full version label: "X.Y.Z" for a Chrome Web
 * Store release, "X.Y.Z-rc1", "-rc2", … for a test build handed to the
 * maintainer. Chrome accepts only dot-separated integers in the manifest's
 * `version` (verified: it refuses to load "1.0.4-rc1"), so the manifest
 * keeps the numeric part and a candidate's label travels in `version_name`,
 * stamped into `dist/` by the build.
 */

const VERSION_RE = /^(\d+(?:\.\d+){0,3})(?:-rc(\d+))?$/;

/**
 * Splits a `package.json` version into its manifest `core` ("1.0.5") and
 * candidate number (`null` for a store release). Anything else throws.
 */
export function parseVersion(version) {
  const match = VERSION_RE.exec(String(version ?? '').trim());
  if (!match) {
    throw new Error(
      `Unsupported version ${JSON.stringify(version)} — expected "1.0.5" (store release) or "1.0.5-rc1" (test build)`,
    );
  }
  return { core: match[1], rc: match[2] === undefined ? null : Number(match[2]) };
}

/**
 * The manifest as built for a `package.json` version: the same object for a
 * store release, a copy with `version_name` set (right after `version`) for
 * a candidate. Throws when the manifest's numeric `version` disagrees with
 * the label, or when `version_name` was written by hand — the build owns it.
 */
export function stampManifest(manifest, version) {
  const label = String(version).trim();
  const { core, rc } = parseVersion(label);
  if (manifest.version !== core) {
    throw new Error(
      `Version mismatch: package.json is ${label} but the manifest's version is ${JSON.stringify(manifest.version)} — the manifest keeps the numeric part only`,
    );
  }
  if ('version_name' in manifest) {
    throw new Error(
      'version_name is stamped by the build from package.json — remove it from the manifest',
    );
  }
  if (rc === null) return manifest;
  const stamped = {};
  for (const [key, value] of Object.entries(manifest)) {
    stamped[key] = value;
    if (key === 'version') stamped.version_name = label;
  }
  return stamped;
}

/** File name of the packaged artifact: `immerseword-1.0.5-rc1.zip` (test build) or `immerseword-1.0.5.zip` (store). */
export function zipName(manifest) {
  return `immerseword-${manifest.version_name ?? manifest.version}.zip`;
}
