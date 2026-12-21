import { describe, expect, it } from 'vitest';
import { phraseForms } from '../../src/shared/phrase';

describe('phraseForms (SIP-020)', () => {
  it('a plain phrase is its own only form, lowercase and whitespace-collapsed', () => {
    expect(phraseForms('shake up')).toEqual(['shake up']);
    expect(phraseForms('  The Apple  of someone’s eye ')).toEqual(['the apple of someone’s eye']);
  });

  it('a slash names alternatives for that word alone (JSON reference §4.7: "act on/upon")', () => {
    expect(phraseForms('act on/upon')).toEqual(['act on', 'act upon']);
    expect(phraseForms('come and/or go')).toEqual(['come and go', 'come or go']);
  });

  it('never runs out of forms for a printable phrase', () => {
    expect(phraseForms('shake /')).toEqual(['shake']);
    expect(phraseForms('')).toEqual(['']);
  });
});
