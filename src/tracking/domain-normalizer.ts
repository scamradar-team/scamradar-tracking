import { domainToASCII } from 'node:url';

const NORMALIZED_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;
const MAX_DOMAIN_LENGTH = 253;

/**
 * Normaliza un dominio o URL ingresada por el usuario según contracts/README.md.
 * Ejemplo: "https://www.Ofertas-Ejemplo.cl/promo" -> "ofertas-ejemplo.cl".
 * No resuelve DNS ni visita el sitio.
 * @param input dominio o URL.
 * @returns el dominio normalizado, o null si no es un dominio válido (incluye direcciones IP).
 */
export function normalizeDomain(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let hostname: string;
  try {
    hostname = new URL(withScheme).hostname;
  } catch {
    return null;
  }

  let host = domainToASCII(hostname).toLowerCase().replace(/\.$/, '');
  if (host.startsWith('www.')) host = host.slice(4);

  if (host.length === 0 || host.length > MAX_DOMAIN_LENGTH) return null;
  if (!NORMALIZED_DOMAIN.test(host)) return null;
  if (/^[0-9.]+$/.test(host)) return null;
  return host;
}
