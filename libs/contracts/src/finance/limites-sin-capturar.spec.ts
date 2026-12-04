import { universoSinLimite, veredictoSinLimite } from './limites-sin-capturar.contract';
import type { ResumenSinLimite } from './limites-sin-capturar.contract';

const r = (p: Partial<ResumenSinLimite> = {}): ResumenSinLimite => ({
  clientes: 52, pares: 53, pedidos_frenados: 120, de_contado_excluidos: 64, ...p,
});

describe('[GP.A.3.e] veredictoSinLimite', () => {
  it('dice cuántos clientes y cuántos pedidos quedaron frenados, no sólo el conteo', () => {
    expect(veredictoSinLimite(r())).toBe(
      '52 clientes de crédito no tienen límite en Kepler, así que 120 pedidos suyos de los últimos 30 días no pueden autorizarse solos.');
  });

  it('en singular no dice «1 clientes» ni «1 pedidos»', () => {
    const t = veredictoSinLimite(r({ clientes: 1, pares: 1, pedidos_frenados: 1 }));
    expect(t).toContain('Un cliente de crédito no tiene');
    expect(t).toContain('1 pedido suyo');
    expect(t).not.toContain('1 clientes');
    expect(t).not.toContain('1 pedidos');
  });

  it('cuando no falta ninguno lo dice en positivo, NO publica un cero suelto', () => {
    const t = veredictoSinLimite(r({ clientes: 0, pares: 0, pedidos_frenados: 0 }));
    expect(t).toBe('Todos los clientes de crédito con pedidos recientes tienen su límite capturado.');
    expect(t).not.toContain('0');
  });
});

describe('[GP.A.3.e] universoSinLimite — lo que quedó fuera se DECLARA (ADR-056)', () => {
  it('nombra a los de contado excluidos y por qué su cero es correcto', () => {
    const t = universoSinLimite(r());
    expect(t).toContain('64 clientes de contado');
    expect(t).toContain('correcto');
  });

  it('en singular concuerda', () => {
    expect(universoSinLimite(r({ de_contado_excluidos: 1 }))).toContain('1 cliente de contado');
  });

  it('si no hay nada que declarar devuelve vacío, no una frase con cero', () => {
    expect(universoSinLimite(r({ de_contado_excluidos: 0 }))).toBe('');
  });
});
