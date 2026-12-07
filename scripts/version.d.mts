/** Type surface for the version policy (consumed by unit tests). */
export interface ParsedVersion {
  /** The manifest's numeric version, e.g. "1.0.4". */
  core: string;
  /** Candidate number; `null` for a store release. */
  rc: number | null;
}
export function parseVersion(version: string): ParsedVersion;
export function stampManifest(
  manifest: Record<string, unknown>,
  version: string,
): Record<string, unknown>;
export function zipName(manifest: { version: string; version_name?: string }): string;
