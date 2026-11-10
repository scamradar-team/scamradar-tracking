import { domainToASCII } from 'node:url';

const NORMALIZED_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;
const FORBIDDEN_CHARACTERS = /[\s/\\:@?#[\]]/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const MAX_DOMAIN_LENGTH = 253;

/**
 * Normaliza un hostname según el contrato del BFF (scamradar-bff/contracts/README.md):
 * minúsculas, IDNA (punycode) y sin punto final. No elimina "www." ni acepta URLs.
 * Los vectores compartidos están en contracts/v1/examples/domain-normalization.vectors.json.
 * @param input hostname ingresado.
 * @returns el dominio normalizado, o null si incluye esquema, ruta, puerto, credenciales, es una IP
 *          o no es un hostname válido. No resuelve DNS ni visita el sitio.
 */
export function normalizeDomain(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0 || FORBIDDEN_CHARACTERS.test(trimmed)) return null;

  const withoutDot = trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed;
  const ascii = domainToASCII(withoutDot.toLowerCase());
  if (!ascii || ascii.length > MAX_DOMAIN_LENGTH) return null;
  if (IPV4.test(ascii) || !NORMALIZED_DOMAIN.test(ascii)) return null;
  return ascii;
}
