/**
 * What the options page and the side panel print after "v" (ADR-0009,
 * SIP-019). A release candidate carries its label in `version_name`
 * ("1.0.4-rc1"), so the maintainer can tell test builds apart; a store
 * build has no `version_name` and shows its version.
 */
export function displayVersion(manifest: { version: string; version_name?: string }): string {
  return manifest.version_name ?? manifest.version;
}
