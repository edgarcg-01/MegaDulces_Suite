/**
 * `[CSU.GL.6.2]` El pedido por periodo (R6b), sin base: qué periodo se pide, cómo se reconoce la global por sus tickets y la ventana
 * con que la conversión busca la global. Lo esperado sale de la ficha firmada de R6 (anexo TF §8i: D15, D17, D21 y «Lo que la
 * crítica cambió») y de testigos de fechas del calendario 2027, no del código: el piloto es la semana del 4 al 10 de enero; la
 * primera semana partida, del 29 de marzo al 4 de abril; la `0000239` de Padre Hidalgo cubrió del 24 al 27 de diciembre con fecha
 * del 28. Contra Postgres real: `factura-global-periodo.base-real.spec.ts`.
 */
import type { ConsultaKepler } from '@megadulces/platform-core';

import { diasDelPeriodo } from './factura-global.bitacora';
import { concluirFacturaGlobal, globalesDelDia, llaveDeTicket, mismosTickets, type GlobalEnKepler } from './factura-global.escritor';
import {
  camposDeLaVerificacion, MINUTOS_PARA_DESCARTAR, motivoConCualquierPeriodicidad, motivoParaNoDescartar, pedidoDto, periodoAPedir, periodoDelPedido,
  type FilaPedidoGlobal,
} from './factura-global.pedido';
import { parametrosFacturasDeLosTickets, VENTANA_GLOBAL } from './tickets-sin-factura';

const AHORA = '2027-01-11T17:00:00.000Z';
const hace = (min: number): string => new Date(Date.parse(AHORA) - min * 60_000).toISOString();
const NUESTROS = [{ caja: '1', folio: '0000001', importe: 10 }, { caja: '3', folio: '0000002', importe: 5 }];
const global = (folio: string, llaves: string[]): GlobalEnKepler => ({ folio, total: '15.00', tickets: llaves.length, llaves });

describe('[CSU.GL.6.2] qué periodo se pide con la fecha de la pantalla', () => {
  it('la sucursal diaria pide el día; la semanal, la semana que cierra ese día (D15, D17)', () => {
    expect(periodoAPedir('2027-01-06', 'diaria', '04')).toEqual({ ok: true, periodo: { desde: '2027-01-06', hasta: '2027-01-06', periodicidad: 'diaria' } });
    expect(periodoAPedir('2027-01-10', 'semanal', '04')).toEqual({ ok: true, periodo: { desde: '2027-01-04', hasta: '2027-01-10', periodicidad: 'semanal' } });
    // La semana del 29 de marzo al 4 de abril son dos: cada pedazo se pide con su último día.
    expect(periodoAPedir('2027-03-31', 'semanal', '04')).toMatchObject({ ok: true, periodo: { desde: '2027-03-29', hasta: '2027-03-31' } });
    expect(periodoAPedir('2027-04-04', 'semanal', '04')).toMatchObject({ ok: true, periodo: { desde: '2027-04-01', hasta: '2027-04-04' } });
  });
  it('⛔ en una sucursal semanal, un día que no cierra su semana no se pide solo: se dice cuál es su semana, con el nombre de la sucursal', () => {
    expect(periodoAPedir('2027-01-06', 'semanal', '04')).toEqual({ ok: false, motivo: 'Yurécuaro pide su global por semana: la venta del 2027-01-06 va en la del 2027-01-04 al 2027-01-10' });
  });
  it('una fecha que ninguna periodicidad deja pedir hoy se niega sin leer la base; una que alguna deja, no', () => {
    expect(motivoConCualquierPeriodicidad('2026-01-05', '2027-01-11')).toMatch(/ya pasaron/);
    expect(motivoConCualquierPeriodicidad('2027-01-12', '2027-01-11')).toMatch(/todavía no llega/);
    expect(motivoConCualquierPeriodicidad('2027-01-10', '2027-01-11')).toBeNull();
    // El domingo 31 de enero, pedido el 1 de febrero: como día es de otro mes; como cierre de su semana, se puede.
    expect(motivoConCualquierPeriodicidad('2027-01-31', '2027-02-01')).toBeNull();
    // El miércoles 27 de enero pedido el 1 de febrero: ni como día ni como semana.
    expect(motivoConCualquierPeriodicidad('2027-01-27', '2027-02-01')).not.toBeNull();
  });
  it('el pedido de antes, sin primer día ni periodicidad, es de su día', () => {
    expect(periodoDelPedido({ sale_date: '2026-12-16' })).toEqual({ desde: '2026-12-16', hasta: '2026-12-16', periodicidad: 'diaria' });
    expect(periodoDelPedido({ sale_date: '2027-01-10', period_start: '2027-01-04', periodicity: 'semanal' })).toEqual({ desde: '2027-01-04', hasta: '2027-01-10', periodicidad: 'semanal' });
  });
  it('los candados de la semana son sus siete días, del primero al último; el del pedazo de fin de mes, los suyos', () => {
    expect(diasDelPeriodo({ desde: '2027-01-04', hasta: '2027-01-10' })).toEqual(['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10']);
    expect(diasDelPeriodo({ desde: '2027-03-29', hasta: '2027-03-31' })).toEqual(['2027-03-29', '2027-03-30', '2027-03-31']);
    expect(diasDelPeriodo({ desde: '2027-01-06', hasta: '2027-01-06' })).toEqual(['2027-01-06']);
  });
  it('la pantalla ve el primer día y la periodicidad sólo en el pedido de una semana; el de un día sale como antes', () => {
    const fila = (o: Partial<FilaPedidoGlobal>): FilaPedidoGlobal => ({
      id: 'a', sucursal: '04', sale_date: '2027-01-10', status: 'pendiente', tickets: 2, amount: 15, request: [], attempts: 0, kepler_folio: null, kepler_uuid: null,
      kepler_policy: null, kepler_total: null, note: null, requested_by_name: null, requested_at: hace(5), updated_at: hace(5), written_at: null, ...o,
    });
    expect(pedidoDto(fila({ period_start: '2027-01-04', periodicity: 'semanal' }))).toMatchObject({ fecha: '2027-01-10', desde: '2027-01-04', periodicidad: 'semanal' });
    const diaria = pedidoDto(fila({ period_start: '2027-01-10', periodicity: 'diaria' }));
    expect(Object.keys(diaria)).not.toContain('desde');
    expect(Object.keys(diaria)).not.toContain('periodicidad');
  });
});

describe('[CSU.GL.6.2] la global se reconoce por sus tickets, no por cuántos son', () => {
  it('un ticket se nombra por su caja como número y su folio sin espacios, como lo da Kepler', () => {
    expect(llaveDeTicket({ caja: '03', folio: ' 0000002 ' })).toBe('3|0000002');
    expect(mismosTickets({ llaves: ['3|0000002', '1|0000001'] }, NUESTROS)).toBe(true);
    expect(mismosTickets({ llaves: ['1|0000001'] }, NUESTROS)).toBe(false);
    expect(mismosTickets({ llaves: ['1|0000001', '3|0000002', '3|0000003'] }, NUESTROS)).toBe(false);
  });
  it('⛔ en duda: otra global con la misma cantidad de tickets, pero otros, no se le adjudica', () => {
    const otra = global('0000401', ['1|0000001', '3|0000009']);
    expect(camposDeLaVerificacion({ request: NUESTROS }, [otra], AHORA)).toBeNull();
    expect(motivoParaNoDescartar({ status: 'en_duda', request: NUESTROS, updated_at: hace(MINUTOS_PARA_DESCARTAR + 1) }, [otra], AHORA)).toBeNull();
  });
  it('en duda: la nuestra se reconoce aunque el periodo tenga otra; con dos iguales no se decide', () => {
    const nuestra = global('0000400', ['1|0000001', '3|0000002']);
    const otra = global('0000401', ['1|0000005', '3|0000009']);
    expect(camposDeLaVerificacion({ request: NUESTROS }, [otra, nuestra], AHORA)).toMatchObject({ status: 'escrito', kepler_folio: '0000400', kepler_total: 15 });
    expect(motivoParaNoDescartar({ status: 'en_duda', request: NUESTROS, updated_at: hace(MINUTOS_PARA_DESCARTAR + 1) }, [otra, nuestra], AHORA))
      .toBe('Kepler sí la tiene, con el folio 0000400: no se puede descartar');
    expect(camposDeLaVerificacion({ request: NUESTROS }, [nuestra, { ...nuestra, folio: '0000402' }], AHORA)).toBeNull();
  });
  it('⛔ sin respuesta del alta: la que está con la misma cantidad pero otros tickets la deja en duda; la nuestra, escrita', () => {
    const g = { peticion: { sucursal: '04', dia: '2027-01-10', semanaDesde: '2027-01-04', fuera: [], tickets: NUESTROS }, totales: { subtotal: 15, descuento: 0, neto: 15, ieps: 0, iva: 0, total: 15 } };
    const incierta = { estado: 'incierta' as const, motivo: 'Kepler no contestó si la hizo' };
    expect(concluirFacturaGlobal(g, incierta, [global('0000401', ['1|0000001', '3|0000009'])])).toMatchObject({ estado: 'en_duda', motivo: expect.stringMatching(/con otros tickets/) });
    expect(concluirFacturaGlobal(g, incierta, [global('0000401', ['1|0000005', '3|0000009']), global('0000400', ['1|0000001', '3|0000002'])]))
      .toMatchObject({ estado: 'escrita', folio: '0000400', uuid: null });
  });
});

describe('[CSU.GL.6.2] lo que se le pregunta a Kepler', () => {
  const consultas: { sql: string; params: unknown[] }[] = [];
  const kepler: ConsultaKepler = { query: async (sql: string, params: unknown[] = []) => { consultas.push({ sql, params }); return { rows: [], rowCount: 0 }; } } as ConsultaKepler;
  beforeEach(() => { consultas.length = 0; });

  it('⛔ las globales del periodo y las que ya tomaron alguno de sus tickets, aunque su cabecera sea de otro día', async () => {
    await globalesDelDia(kepler, '04', '2027-01-10', '2027-01-04', NUESTROS);
    const [c] = consultas;
    expect(c.params).toEqual(['04', '2027-01-10', '2027-01-04', ['1|0000001', '3|0000002'], 5, 15]);
    expect(c.sql).toMatch(/h\.c9::date BETWEEN \$3::date AND \$2::date OR t\.llaves && \$4::text\[\]/);
    expect(c.sql).toMatch(/BETWEEN \$3::date - \$5::int AND \$2::date \+ \$6::int/);
    expect(c.sql).toMatch(/btrim\(coalesce\(h\.c43, ''\)\) <> 'C'/);
  });
});

describe('[CSU.GL.6.2] una sola ventana: la conversión ve la global de la semana', () => {
  it('es la misma con que la factura global dice qué global tomó un ticket: 5 días antes y 15 después', () => {
    expect(VENTANA_GLOBAL).toEqual({ antes: 5, despues: 15 });
  });
  it('⛔ un ticket del lunes busca su global hasta el domingo de su semana y más allá (la 0000239 cubrió el 24 con fecha del 28)', () => {
    const [, dias] = parametrosFacturasDeLosTickets(['04'], [{ sucursal: '04', caja: 1, folio: '0000001', fecha: '2027-01-04' }]);
    expect(dias).toContain('2027-01-10'); // el domingo: la global de la semana
    expect(dias).toContain('2027-01-11'); // el lunes siguiente: la semana timbrada en Kepler con la fecha del día
    expect(dias).toContain('2026-12-30'); // 5 días antes
    expect(dias).toContain('2027-01-19'); // 15 después
    expect(dias).not.toContain('2027-01-20');
    expect(dias).not.toContain('2026-12-29');
    expect(dias).toHaveLength(21);
  });
});
