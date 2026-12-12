import { llaveDeTerminal } from '../comisiones-kepler/comisiones-kepler.armador';
import { calendarioBancarioDe } from './depositos-terminal.query';
import {
  depositosConDiaProbado, diaDeVentaPorCalendario, referenciaDeCorte,
  type CalendarioBancario, type CorteKepler, type DepositoTerminal, type EntradaDepositosTerminal, type TurnoArqueo,
} from './detector';

/**
 * `[CB.102.3]` La regla de calendario del detector: el depósito de un día hábil cuyo día anterior también fue hábil es
 * de la venta de ese día anterior. Pura: sin base.
 *
 * ⭐ El CONTROL POSITIVO es un día que la combinación NO prueba (la tarjeta del POS no iguala los depósitos) y el
 * calendario sí; su par negativo es el mismo día sin el calendario. ⛔ Cuentas, terminales e importes: de MENTIRA (el
 * repo es público). Las fechas son de noviembre de 2026: el 16 (lunes) es feriado bancario.
 */
const terminales = new Map([
  [llaveDeTerminal('9001', '1111111'), { sucursal: '01' }],
  [llaveDeTerminal('9003', '3333333'), { sucursal: '02' }],
]);
let n = 0;
const dep = (fecha: string, importe: number, clase = 'CREDITO', cuenta = '9001', terminal = '1111111'): DepositoTerminal =>
  ({ id: `c${String(++n).padStart(3, '0')}`, cuenta, terminal, clase, fecha, importe });
const turno = (dia: string, caja: number, folio: number, tarjeta: number, sucursal = '01', cerrado = true): TurnoArqueo =>
  ({ sucursal, dia, caja: String(caja), folio: String(folio), tarjeta, cerrado });
const corte = (caja: number, folio: number, saldo: number, sucursal = '01', conTarjeta = false): CorteKepler =>
  ({ sucursal, folio: `F${caja}-${folio}`, referencia: referenciaDeCorte(caja, folio), saldo, conTarjeta });
const CAL: CalendarioBancario = { desde: '2026-10-11', hasta: '2026-12-31', inhabiles: new Set(['2026-11-02', '2026-11-16']), fuente: 'prueba' };
const entrada = (p: Partial<EntradaDepositosTerminal>, sucursales: string[] | null = ['01']): EntradaDepositosTerminal => ({
  depositos: [], terminales, turnos: [], cortes: [], cobrados: new Set(),
  descargaHasta: new Map([['9001', '2026-11-30'], ['9003', '2026-11-30']]),
  calendario: sucursales ? { bancario: CAL, sucursales: new Set(sucursales) } : null,
  ...p,
});
const suma = (xs: readonly { importe: number }[]): number => Math.round(xs.reduce((s, x) => s + x.importe, 0) * 100) / 100;

describe('[CB.102.3] diaDeVentaPorCalendario', () => {
  it('martes a viernes, con el día anterior hábil: la venta es del día anterior', () => {
    expect(diaDeVentaPorCalendario('2026-11-11', CAL)).toBe('2026-11-10'); // miércoles → martes
    expect(diaDeVentaPorCalendario('2026-11-10', CAL)).toBe('2026-11-09'); // martes → lunes
    expect(diaDeVentaPorCalendario('2026-11-13', CAL)).toBe('2026-11-12'); // viernes → jueves
  });
  it('el lunes junta el fin de semana: no se decide por calendario', () => {
    expect(diaDeVentaPorCalendario('2026-11-09', CAL)).toBeNull();
  });
  it('el día siguiente a un feriado junta varios días: no se decide', () => {
    expect(diaDeVentaPorCalendario('2026-11-17', CAL)).toBeNull(); // martes tras el lunes 16 feriado
    expect(diaDeVentaPorCalendario('2026-11-03', CAL)).toBeNull(); // martes tras el lunes 2 feriado
  });
  it('un depósito en sábado, domingo o feriado no se decide', () => {
    expect(diaDeVentaPorCalendario('2026-11-14', CAL)).toBeNull();
    expect(diaDeVentaPorCalendario('2026-11-15', CAL)).toBeNull();
    expect(diaDeVentaPorCalendario('2026-11-16', CAL)).toBeNull();
  });
  it('fuera de la vigencia del calendario no se sabe qué día fue inhábil: no se decide', () => {
    expect(diaDeVentaPorCalendario('2027-01-06', CAL)).toBeNull();
    expect(diaDeVentaPorCalendario('2026-10-12', CAL)).toBeNull(); // su día anterior (11-oct) cae fuera
  });
});

describe('[CB.102.3] el detector con la regla de calendario', () => {
  /** Martes 10-nov: el POS dice 1,000 de tarjeta; el banco abonó el miércoles 950 + 70 = 1,020. Ninguna combinación iguala. */
  function diaQueNoCuadra() {
    const a = dep('2026-11-11', 950, 'CREDITO');
    const b = dep('2026-11-11', 70, 'DEBITO');
    const turnos = [turno('2026-11-10', 1, 50, 600), turno('2026-11-10', 2, 51, 400)];
    const cortes = [corte(1, 50, 3000), corte(2, 51, 2000)];
    return { a, b, turnos, cortes };
  }

  it('CONTROL: el día que la combinación no prueba, el calendario sí, y cada depósito se aplica completo', () => {
    const { a, b, turnos, cortes } = diaQueNoCuadra();
    const r = depositosConDiaProbado(entrada({ depositos: [a, b], turnos, cortes }));
    expect(r.detenidos).toEqual([]);
    expect(r.cobros.map((c) => [c.deposito.id, c.diaVenta, c.prueba])).toEqual([
      [a.id, '2026-11-10', 'calendario'],
      [b.id, '2026-11-10', 'calendario'],
    ]);
    for (const c of r.cobros) expect(suma(c.aplicaciones)).toBe(c.deposito.importe);
    // la tarjeta de cada caja primero (600 y 400), y lo que el POS no registró va a los cortes del mismo día
    const porCorte = new Map<string, number>();
    for (const c of r.cobros) for (const x of c.aplicaciones) porCorte.set(x.referencia, suma([{ importe: porCorte.get(x.referencia) ?? 0 }, x]));
    expect(Object.fromEntries(porCorte)).toEqual({ 'Caja 1-50': 620, 'Caja 2-51': 400 });
  });

  it('NEGATIVO: el mismo día sin el calendario queda «sin combinación», como antes', () => {
    const { a, b, turnos, cortes } = diaQueNoCuadra();
    const r = depositosConDiaProbado(entrada({ depositos: [a, b], turnos, cortes }, null));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['sin_combinacion']);
  });

  it('en una sucursal sin la regla encendida no se aplica', () => {
    const a = dep('2026-11-11', 950, 'CREDITO', '9003', '3333333');
    const r = depositosConDiaProbado(entrada({ depositos: [a], turnos: [turno('2026-11-10', 1, 50, 1000, '02')], cortes: [corte(1, 50, 3000, '02')] }, ['01']));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => [d.sucursal, d.motivo])).toEqual([['02', 'sin_combinacion']]);
  });

  it('lo que asigna el calendario sale de las candidatas del fin de semana: la combinación del sábado queda única', () => {
    // Sábado 7: el POS dice 300. Llegan 300 el lunes 9 (del fin de semana) y 300 el martes 10, que es del lunes 9.
    const lunes = dep('2026-11-09', 300, 'CREDITO');
    const martes = dep('2026-11-10', 300, 'CREDITO');
    const turnos = [turno('2026-11-07', 1, 40, 300), turno('2026-11-09', 1, 41, 300)];
    const cortes = [corte(1, 40, 1000), corte(1, 41, 1000)];
    const con = depositosConDiaProbado(entrada({ depositos: [lunes, martes], turnos, cortes }));
    expect(con.detenidos).toEqual([]);
    expect(con.cobros.map((c) => [c.deposito.id, c.diaVenta, c.prueba])).toEqual([
      [lunes.id, '2026-11-07', 'combinacion'],
      [martes.id, '2026-11-09', 'calendario'],
    ]);
    // sin el calendario, los dos depósitos cuadran con el sábado: no se sabe cuál es, y el del lunes no se escribe
    const sin = depositosConDiaProbado(entrada({ depositos: [lunes, martes], turnos, cortes }, null));
    expect(sin.detenidos.map((d) => [d.dia, d.motivo])).toContainEqual(['2026-11-07', 'varias_combinaciones']);
    expect(sin.cobros.map((c) => c.deposito.id)).not.toContain(lunes.id);
  });

  it('⛔ si la tienda ya tecleó un depósito del día, el día cede entero, también por calendario', () => {
    const { a, b, turnos, cortes } = diaQueNoCuadra();
    const r = depositosConDiaProbado(entrada({ depositos: [a, b], turnos, cortes, cobrados: new Set([a.id]) }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['la_tienda_ya_lo_tecleo']);
  });

  it('⛔ si un corte del día ya recibió un cobro de tarjeta de la tienda, el día cede', () => {
    const { a, b, turnos } = diaQueNoCuadra();
    const r = depositosConDiaProbado(entrada({ depositos: [a, b], turnos, cortes: [corte(1, 50, 3000, '01', true), corte(2, 51, 2000)] }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['la_tienda_ya_lo_tecleo']);
  });

  it('⛔ si los cortes del día deben menos que los depósitos, no se escribe', () => {
    const { a, b, turnos } = diaQueNoCuadra();
    const r = depositosConDiaProbado(entrada({ depositos: [a, b], turnos, cortes: [corte(1, 50, 500), corte(2, 51, 400)] }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['corte_debe_menos']);
  });

  it('⛔ con una caja del día sin cerrar, no se escribe', () => {
    const { a, b, cortes } = diaQueNoCuadra();
    const turnos = [turno('2026-11-10', 1, 50, 600), turno('2026-11-10', 2, 51, 400, '01', false)];
    const r = depositosConDiaProbado(entrada({ depositos: [a, b], turnos, cortes }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['cajas_abiertas']);
  });

  it('⛔ si el arqueo no tiene turnos de ese día, se detiene y lo dice (no se pierde en silencio)', () => {
    const a = dep('2026-11-11', 950, 'CREDITO');
    const r = depositosConDiaProbado(entrada({ depositos: [a] }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => [d.motivo, d.dia, d.depositos])).toEqual([['corte_no_existe', '2026-11-10', [a.id]]]);
  });
});

describe('[CB.102.3] calendarioBancarioDe', () => {
  const version = (parametros: Record<string, unknown>) => ({
    id: 'v1', nombre: 'Estimado de prueba', desde: '2026-10-11', hasta: '2026-12-31', metodo: 'x', parametros, created_at: '2026-10-14T00:00:00Z', created_by: null,
  });
  it('toma los inhábiles y la vigencia de la versión', () => {
    const c = calendarioBancarioDe(version({ inhabiles: ['2026-11-16', 'basura', 5] }));
    expect(c && { ...c, inhabiles: [...c.inhabiles] }).toEqual({ desde: '2026-10-11', hasta: '2026-12-31', inhabiles: ['2026-11-16'], fuente: 'Estimado de prueba' });
  });
  it('⛔ una versión que no declara la lista no es «ningún feriado»: no hay calendario', () => {
    expect(calendarioBancarioDe(version({}))).toBeNull();
    expect(calendarioBancarioDe(null)).toBeNull();
  });
});
