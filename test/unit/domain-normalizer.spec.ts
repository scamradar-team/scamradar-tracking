import { normalizeDomain } from '../../src/tracking/domain-normalizer';

describe('normalizeDomain', () => {
  it.each([
    ['https://www.Ofertas-Ejemplo.cl/promo?id=1', 'ofertas-ejemplo.cl'],
    ['OFERTAS-ejemplo.cl', 'ofertas-ejemplo.cl'],
    ['http://user:pass@tienda.example.com:8080/a', 'tienda.example.com'],
    ['tienda.example.com.', 'tienda.example.com'],
    ['  sub.dominio.cl  ', 'sub.dominio.cl'],
    ['https://tiendañandú.cl', 'xn--tiendaand-q6a6h.cl'],
  ])('normaliza %s', (input, expected) => {
    expect(normalizeDomain(input)).toBe(expected);
  });

  it.each(['', '   ', 'localhost', '192.168.1.10', 'http://', 'no es un dominio', 'a..b.cl'])('rechaza %p', (input) => {
    expect(normalizeDomain(input)).toBeNull();
  });

  it('rechaza dominios demasiado largos', () => {
    expect(normalizeDomain(`${'a'.repeat(60)}.`.repeat(5) + 'cl')).toBeNull();
  });
});
