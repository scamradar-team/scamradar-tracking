import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTRACTS_DIR } from '../../src/messaging/contract-validator';
import { normalizeDomain } from '../../src/tracking/domain-normalizer';

const vectors = JSON.parse(readFileSync(join(CONTRACTS_DIR, 'examples', 'domain-normalization.vectors.json'), 'utf8')) as {
  valid: [string, string][];
  invalid: string[];
};

describe('normalizeDomain (vectores compartidos)', () => {
  it.each(vectors.valid)('normaliza %p como %p', (input, expected) => {
    expect(normalizeDomain(input)).toBe(expected);
  });

  it.each(vectors.invalid)('rechaza %p', (input) => {
    expect(normalizeDomain(input)).toBeNull();
  });

  it('rechaza dominios demasiado largos', () => {
    expect(normalizeDomain(`${'a'.repeat(60)}.`.repeat(5) + 'cl')).toBeNull();
  });
});
