import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseVersion, stampManifest, zipName } from '../../scripts/version.mjs';
import { displayVersion } from '../../src/shared/version';

// ADR-0009 / SIP-019: package.json carries the full label; Chrome accepts
// only dot-separated integers in the manifest's `version`, so a candidate's
// suffix travels in `version_name`, stamped by the build.
describe('release-candidate versions (SIP-019)', () => {
  it('a store release is the numeric version alone', () => {
    expect(parseVersion('1.0.4')).toEqual({ core: '1.0.4', rc: null });
    expect(parseVersion('1.0.0.1')).toEqual({ core: '1.0.0.1', rc: null }); // four parts are fine
  });

  it('a test build is X.Y.Z-rcN', () => {
    expect(parseVersion('1.0.4-rc1')).toEqual({ core: '1.0.4', rc: 1 });
    expect(parseVersion('1.0.4-rc12')).toEqual({ core: '1.0.4', rc: 12 });
  });

  it('nothing else is a version', () => {
    const rejected = ['1.0.4-beta', '1.0.4-RC1', 'v1.0.4', '1.0.4-rc', '1.0.4.5.6', '1.0.4-rc1.1', '', undefined];
    for (const bad of rejected) {
      expect(() => parseVersion(bad as string), String(bad)).toThrow(/Unsupported version/);
    }
  });

  it('a store build leaves the manifest untouched', () => {
    const manifest = { manifest_version: 3, version: '1.0.4', name: 'ImmerseWord' };
    expect(stampManifest(manifest, '1.0.4')).toBe(manifest);
  });

  it('a candidate is stamped right after version', () => {
    const stamped = stampManifest({ manifest_version: 3, version: '1.0.4', name: 'ImmerseWord' }, '1.0.4-rc1');
    expect(stamped).toEqual({ manifest_version: 3, version: '1.0.4', version_name: '1.0.4-rc1', name: 'ImmerseWord' });
    expect(Object.keys(stamped)[2]).toBe('version_name');
  });

  it('refuses a manifest whose version is not the numeric part of the label', () => {
    // Chrome never starts "version": "1.0.4-rc1" — the label can never live there.
    expect(() => stampManifest({ version: '1.0.4-rc1' }, '1.0.4-rc1')).toThrow(/Version mismatch/);
    expect(() => stampManifest({ version: '1.0.3' }, '1.0.4-rc1')).toThrow(/Version mismatch/);
    expect(() => stampManifest({ version: '1.0.5' }, '1.0.4')).toThrow(/Version mismatch/);
  });

  it('version_name belongs to the build, not to the manifest source', () => {
    expect(() => stampManifest({ version: '1.0.4', version_name: '1.0.4-rc1' }, '1.0.4')).toThrow(/version_name/);
    expect(() => stampManifest({ version: '1.0.4', version_name: 'x' }, '1.0.4-rc2')).toThrow(/version_name/);
  });

  it('the committed package.json and public/manifest.json agree', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as Record<string, unknown>;
    expect(() => stampManifest(manifest, version)).not.toThrow();
  });

  it('zips: immerseword-1.0.4-rc1.zip for a test build, immerseword-1.0.4.zip for the store', () => {
    expect(zipName({ version: '1.0.4', version_name: '1.0.4-rc1' })).toBe('immerseword-1.0.4-rc1.zip');
    expect(zipName({ version: '1.0.4' })).toBe('immerseword-1.0.4.zip');
  });

  it('the pages show the label: rc for a test build, version for a store build', () => {
    expect(displayVersion({ version: '1.0.4', version_name: '1.0.4-rc1' })).toBe('1.0.4-rc1');
    expect(displayVersion({ version: '1.0.4' })).toBe('1.0.4');
  });
});
