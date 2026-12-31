import { BadRequestException } from '@nestjs/common';
import { MOTIVO_MAX, RIESGO_ALTO, riesgoAlto, type ResultadoAutorizacion } from '@megadulces/contracts';
import { motivoAlAutorizar, validarDecision } from './autorizacion-decision.service';

/**
 * `[CAU.8.4]` D25 (autorizar sin motivo; el servidor guarda las razones, Edgar, 2026-12-26) y D-H3 (riesgo alto pide
 * motivo sólo con más de 120 días de vencido; reemplaza a D27; Edgar, 2026-12-29). El umbral esperado sale de la firma
 * (120 días), no del código.
 */
const numeros = (o: Partial<ResultadoAutorizacion['numeros']> = {}): ResultadoAutorizacion['numeros'] => ({
  limite: 10_000, comprometido: 10_500, excedente: 500, vencido_fuera_de_gracia: 0, dias_vencido_max: null,
  resto_ignorado: 0, dias_sin_movimiento: 3, ...o,
});
const pedido = (o: Partial<ResultadoAutorizacion['numeros']> = {}, motivos = [{ condicion: 2 as const, texto: 'excede $500.00 su límite' }]) =>
  ({ resultado: { decision: 'bandeja', bloqueado: false, motivos, numeros: numeros(o), cubierto_por_saldo_a_favor: false } as ResultadoAutorizacion });

describe('[CAU.8.4] D25 · autorizar sin motivo', () => {
  it('autorizar sin motivo es válido; el motivo llega vacío y lo arma el servidor', () => {
    expect(validarDecision('08', 1, '0002067', { accion: 'autorizar' }).motivo).toBe('');
    expect(validarDecision('08', 1, '0002067', { accion: 'autorizar', motivo: '   ' }).motivo).toBe('');
  });

  it.each(['regresar', 'rechazar', 'escalar'] as const)('%s sin motivo sigue dando 400', (accion) => {
    expect(() => validarDecision('08', 1, '0002067', { accion })).toThrow(BadRequestException);
  });

  it('el motivo guardado dice las razones de la regla en palabras', () => {
    expect(motivoAlAutorizar(pedido(), '')).toBe('Autorizado por Crédito aunque excede $500.00 su límite.');
  });

  it('si la persona escribe algo, se guarda tal cual (las razones ya van en la foto de la regla)', () => {
    expect(motivoAlAutorizar(pedido(), ' paga los viernes ')).toBe('paga los viernes');
  });

  it('nunca pasa del tope de la columna', () => {
    const largas = Array.from({ length: 30 }, (_, i) => ({ condicion: 2 as const, texto: `razón larga número ${i} `.repeat(3) }));
    expect(motivoAlAutorizar(pedido({}, largas), '').length).toBe(MOTIVO_MAX);
  });
});

describe('[CAU.8.4] D-H3 · riesgo alto pide motivo', () => {
  it('el umbral es el firmado: más de 120 días, y nada por veces el límite', () => {
    expect(RIESGO_ALTO).toEqual({ vencidoDias: 120 });
  });

  it('más de 120 días de vencido, sin motivo: 400; con motivo: se autoriza y lo dice', () => {
    const p = pedido({ vencido_fuera_de_gracia: 1_200, dias_vencido_max: 121 });
    expect(() => motivoAlAutorizar(p, '')).toThrow(BadRequestException);
    expect(motivoAlAutorizar(p, 'abonó ayer')).toBe('abonó ayer');
    expect(riesgoAlto(p.resultado)).toEqual(['vencido desde hace 121 días (más de 120)']);
  });

  it('D27 ya no vale: 91 días de vencido o 4 veces el límite se autorizan sin motivo', () => {
    expect(motivoAlAutorizar(pedido({ vencido_fuera_de_gracia: 1_200, dias_vencido_max: 91 }), '')).toContain('Autorizado por Crédito');
    expect(motivoAlAutorizar(pedido({ limite: 1_000, comprometido: 4_000 }), '')).toContain('Autorizado por Crédito');
  });

  it('el borde no es riesgo alto: 120 días exactos', () => {
    expect(riesgoAlto(pedido({ vencido_fuera_de_gracia: 500, dias_vencido_max: 120 }).resultado)).toEqual([]);
  });

  it('días viejos sin nada vencido no son riesgo (sólo restos de centavos)', () => {
    expect(riesgoAlto(pedido({ vencido_fuera_de_gracia: 0, dias_vencido_max: 200 }).resultado)).toEqual([]);
  });

  it('sin límite en Kepler tampoco es riesgo alto por sí solo', () => {
    expect(riesgoAlto(pedido({ limite: null, comprometido: 50_000 }).resultado)).toEqual([]);
    expect(riesgoAlto(pedido({ limite: 0, comprometido: 50_000 }).resultado)).toEqual([]);
  });
});
