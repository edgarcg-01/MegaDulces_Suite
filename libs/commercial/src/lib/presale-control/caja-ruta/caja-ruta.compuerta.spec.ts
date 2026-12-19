import type { PresaleRegisterOpenRequest } from '@megadulces/contracts';

import {
  estadoDeLaCaja, filaDeApertura, motivosDeLaCaptura, motivosParaAbrir,
  type AperturaNueva, type CajaEnKepler, type EstadoParaAbrir, type TurnoKepler,
} from './caja-ruta.compuerta';

/** `[MCP.71]` Qué frena la apertura y qué renglón se escribe. La forma del renglón es la de las 385 aperturas medidas. */
const HOY = '2026-12-17';
const turno = (mas: Partial<TurnoKepler> = {}): TurnoKepler =>
  ({ numero: 152, abierto: false, dia: '2026-12-16', hora: '07:02:11', abrio: 'GER1', cajera: 'CAJ1', turno: '01', aviso: 50000, maximo: 60000, ...mas });
const kepler = (...abiertos: TurnoKepler[]): CajaEnKepler => ({ ultimo: abiertos[0] ?? turno(), abiertos, recientes: ['CAJ1'] });
const sw = { encendida: true, tope: 2, abiertasHoy: 0, fondo: 500 };
const base: EstadoParaAbrir = {
  sucursal: '01', caja: 4, hoy: HOY, kepler: kepler(), quienAbre: 'GER1', interruptor: sw, configuracion: { encendida: true, motivos: [] },
};

describe('[MCP.71] el estado de la caja en Kepler', () => {
  it.each<[string, number | null, CajaEnKepler | null]>([
    ['sin_caja', null, kepler()],
    ['sin_respuesta', 4, null],
    ['cerrada', 4, kepler()],
    ['abierta_hoy', 4, kepler(turno({ dia: HOY }))],
    ['abierta_otro_dia', 4, kepler(turno())],
    ['abierta_otro_dia', 4, kepler(turno({ dia: HOY }), turno({ numero: 90, dia: '2026-09-03' }))],
  ])('%s', (esperado, caja, k) => { expect(estadoDeLaCaja(caja, k, HOY)).toBe(esperado); });
});

describe('[MCP.71] cuándo se puede abrir', () => {
  it('con todo en orden, sí', () => { expect(motivosParaAbrir(base)).toEqual([]); });

  it('apagada o sin renglón: un solo motivo, y dice que se abre en Kepler', () => {
    for (const interruptor of [null, { ...sw, encendida: false }]) {
      const m = motivosParaAbrir({ ...base, interruptor, kepler: null, quienAbre: null });
      expect(m).toHaveLength(1);
      expect(m[0]).toBe('En Padre Hidalgo la caja se abre en Kepler, como siempre');
    }
  });

  it.each<[string, Partial<EstadoParaAbrir>, RegExp]>([
    ['sin caja registrada', { caja: null }, /no tiene registrada la caja/],
    ['Kepler no contesta: no se supone cerrada', { kepler: null }, /Padre Hidalgo no contestó/],
    ['ya abierta hoy', { kepler: kepler(turno({ dia: HOY })) }, /ya está abierta hoy con la apertura 152/],
    ['la de ayer sin corte (D-71.6)', { kepler: kepler(turno()) }, /sin corte la apertura 152 del 16\/12\/2026/],
    ['usuario sin clave de encargado (D-71.1)', { quienAbre: null }, /no está ligado/],
    ['sin fondo', { interruptor: { ...sw, fondo: null } }, /fondo/],
    ['tope del día', { interruptor: { ...sw, abiertasHoy: 2 } }, /tope del día/],
    ['sin conexión configurada', { configuracion: { encendida: false, motivos: ['falta X'] } }, /falta X/],
  ])('%s: no', (_n, mas, dice) => {
    const m = motivosParaAbrir({ ...base, ...mas });
    expect(m).toHaveLength(1);
    expect(m[0]).toMatch(dice);
  });

  it('una caja sin historia se dice antes de capturar nada', () => {
    expect(motivosParaAbrir({ ...base, kepler: { ultimo: null, abiertos: [], recientes: [] } })).toEqual([expect.stringContaining('haz la primera en Kepler')]);
  });

  it('dice TODO lo que falta', () => { expect(motivosParaAbrir({ ...base, caja: null, quienAbre: null })).toHaveLength(2); });
  it('el segundo turno del mismo día sí se puede (D-71.5)', () => {
    expect(motivosParaAbrir({ ...base, interruptor: { ...sw, abiertasHoy: 1 } })).toEqual([]);
  });
});

describe('[MCP.71] lo que eligió quien abre', () => {
  const p: PresaleRegisterOpenRequest = {
    branch: '01', request_id: 'x', register: 4, fund: 500, cashier_code: 'CAJ1', shift: '01', cash_warn: 50000, cash_max: 60000,
  };
  const hoy = { caja: 4, fondo: 500, cajeras: new Set(['CAJ1']) };

  it('se acepta, también con los límites en cero (66 de 385 así)', () => {
    expect(motivosDeLaCaptura(p, hoy)).toEqual([]);
    expect(motivosDeLaCaptura({ ...p, cash_warn: 0, cash_max: 0 }, hoy)).toEqual([]);
  });

  it.each<[string, Partial<PresaleRegisterOpenRequest>]>([
    ['cambió la caja', { register: 5 }], ['cambió el fondo', { fund: 300 }], ['cajera fuera del catálogo', { cashier_code: 'SUITE' }],
    ['turno 03', { shift: '03' }], ['negativo', { cash_warn: -1 }], ['tres decimales', { cash_max: 60000.001 }],
    ['texto', { cash_max: '60000' as never }], ['sin número', { cash_warn: undefined as never }],
    ['dedazo', { cash_max: 60_000_000 }], ['aviso mayor que el máximo', { cash_warn: 70000 }],
  ])('%s: no', (_n, mas) => { expect(motivosDeLaCaptura({ ...p, ...mas }, hoy)).toHaveLength(1); });
});

describe('[MCP.71] el renglón de kdpv_folio_caja', () => {
  const a: AperturaNueva = {
    sucursal: '01', caja: 4, numero: 153, dia: HOY, hora: '07:01:09', abre: 'GER1', cajera: 'CAJ1', turno: '01', aviso: 50000, maximo: 60000,
  };

  it('lleva las 11 columnas que Kepler llena y ninguna más: el fondo NO va en c9 (D-71.3)', () => {
    expect(filaDeApertura(a)).toEqual({
      c1: '01', c2: '4', c3: 153, c4: 1, c5: HOY, c6: '07:01:09', c7: 'GER1', c8: 'CAJ1', c13: '01', c46: 50000, c47: 60000,
    });
  });

  it.each<[string, Partial<AperturaNueva>]>([
    ['abre SUITE', { abre: 'SUITE' }], ['cobra SUITE', { cajera: 'SUITE' }], ['sin cajera', { cajera: '' }], ['minúsculas', { cajera: 'caj1' }],
    ['sucursal', { sucursal: '1' }], ['caja', { caja: 0 }], ['número', { numero: 0 }], ['día', { dia: '17/12/2026' }], ['hora', { hora: '7:01' }],
    ['turno', { turno: '3' }], ['límites', { aviso: 70000 }],
  ])('%s inválido: lanza', (_n, mas) => { expect(() => filaDeApertura({ ...a, ...mas })).toThrow(); });
});
