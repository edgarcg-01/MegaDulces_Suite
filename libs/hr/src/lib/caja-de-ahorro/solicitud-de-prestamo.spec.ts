import { cotizar } from './prestamo';
import type { CierreDelCiclo, TasaRegistrada, TopeRegistrado } from './reglas-del-prestamo';
import {
  PRESTAMOS_A_LA_VEZ, cicloAbierto, plazosVigentes, primerAbonoPropuesto, revisarSolicitud,
  type PersonaDeLaSolicitud,
} from './solicitud-de-prestamo';

/**
 * `[CAH.1.4p]` C1 — pedir un préstamo. Los importes esperados son cuentas a mano con la hoja PRESTAMO
 * del formato: interés = importe × (plazo × tasa semanal), total = importe + interés + cargo.
 * Calendario: 2027-01-02 es sábado; 2027-02-03 es miércoles.
 */
const HOY = '2027-02-03';
const tasa = (x: Partial<TasaRegistrada>): TasaRegistrada => ({
  id: 'T', condicion: 'socio', weeks: 10, ratePct: '0.4000', rateBasis: 'semanal', validFrom: '2027-01-01', validTo: null, ...x,
});
const TASAS: TasaRegistrada[] = [
  tasa({ id: 'S10' }), tasa({ id: 'S15', weeks: 15 }),
  tasa({ id: 'N10', condicion: 'no_socio', ratePct: '0.8000' }),
  tasa({ id: 'S20-cerrada', weeks: 20, validTo: '2027-01-31' }),
];
const TOPES: TopeRegistrado[] = [{ id: 'L1', maxAmountMinor: 1_000_000n, validFrom: '2027-01-01', validTo: null }];
const CIERRES: CierreDelCiclo[] = [
  { id: 'C26', year: 2026, lastDeductionOn: '2026-12-12' },
  { id: 'C27', year: 2027, lastDeductionOn: '2027-12-11' },
];
const persona = (x: Partial<PersonaDeLaSolicitud> = {}): PersonaDeLaSolicitud => ({
  employeeCode: '100', nombre: 'Ana', activaEnNomina: true, socio: { memberId: 'M1', suspendido: false }, ...x,
});
const AVAL = persona({ employeeCode: '200', nombre: 'Beto', socio: null });
const pedir = (x: Partial<Parameters<typeof revisarSolicitud>[0]> = {}, c: Partial<Parameters<typeof revisarSolicitud>[1]> = {}) =>
  revisarSolicitud(
    { deudor: persona(), aval: AVAL, prestamosVivosDelDeudor: 0, importeMinor: 1_000_000n, semanas: 10, primerAbono: '2027-02-13', hoy: HOY, ...x },
    { tasas: TASAS, topes: TOPES, cierres: CIERRES, cargoMinor: 0n, ...c },
  );
const motivo = (r: ReturnType<typeof pedir>) => (r.ok ? 'ok' : r.motivo);

describe('revisarSolicitud — lo que se puede pedir', () => {
  it('un socio pide $10,000 a 10 semanas: 4 % del plazo, $400 de interés, total $10,400', () => {
    const r = pedir();
    if (!r.ok) throw new Error(r.razon);
    expect(r.valor.condicion).toBe('socio');
    expect(r.valor.memberId).toBe('M1');
    expect(r.valor.terminoId).toBe('S10');
    expect(r.valor.topeId).toBe('L1');
    expect(r.valor.cierre.id).toBe('C27');
    expect(r.valor.cotizacion.interesMinor).toBe(40_000n);
    expect(r.valor.cotizacion.totalMinor).toBe(1_040_000n);
    expect(r.valor.cotizacion.ultimoAbono).toBe('2027-04-17');
    expect(r.valor.cotizacion.calendario[0].importeMinor).toBe(104_000n);
  });

  it('quien no es socio paga la tasa de no socio: 8 % a 10 semanas', () => {
    const r = pedir({ deudor: persona({ socio: null }) });
    if (!r.ok) throw new Error(r.razon);
    expect(r.valor.condicion).toBe('no_socio');
    expect(r.valor.memberId).toBeNull();
    expect(r.valor.terminoId).toBe('N10');
    expect(r.valor.cotizacion.interesMinor).toBe(80_000n);
  });

  it('el cargo por préstamo, si Tesorería lo fija, suma al total', () => {
    const r = pedir({}, { cargoMinor: 5_000n });
    if (!r.ok) throw new Error(r.razon);
    expect(r.valor.cotizacion.totalMinor).toBe(1_045_000n);
  });

  it('se puede pedir exactamente el tope, y un centavo más no', () => {
    expect(motivo(pedir({ importeMinor: 1_000_000n }))).toBe('ok');
    expect(motivo(pedir({ importeMinor: 1_000_001n }))).toBe('pasa_del_tope');
  });
});

describe('revisarSolicitud — lo que frena', () => {
  it.each([
    ['deudor fuera de la nómina', { deudor: persona({ activaEnNomina: false }) }, 'deudor_inactivo'],
    ['socio suspendido', { deudor: persona({ socio: { memberId: 'M1', suspendido: true } }) }, 'deudor_suspendido'],
    ['el aval es el deudor', { aval: persona({ employeeCode: ' 100 ' }) }, 'aval_es_deudor'],
    ['aval fuera de la nómina', { aval: { ...AVAL, activaEnNomina: false } }, 'aval_inactivo'],
    ['ya tiene un préstamo sin saldar', { prestamosVivosDelDeudor: PRESTAMOS_A_LA_VEZ }, 'ya_tiene_prestamo'],
    ['el recibo le sigue descontando un préstamo de fuera de la Suite', { pagaPrestamoDeFueraDesde: '2027-01-23' }, 'paga_prestamo_de_fuera'],
    ['plazo sin tasa vigente', { semanas: 20 }, 'sin_termino_vigente'],
    ['plazo no entero', { semanas: 10.5 }, 'plazo_invalido'],
    ['importe cero', { importeMinor: 0n }, 'importe_invalido'],
    ['primer abono en viernes', { primerAbono: '2027-02-12' }, 'primer_abono_no_es_sabado'],
    ['primer abono hoy o antes', { primerAbono: '2027-01-30' }, 'primer_abono_pasado'],
    ['el último abono pasa del cierre', { primerAbono: '2027-11-27' }, 'pasa_del_cierre'],
  ] as const)('%s', (_n, x, esperado) => {
    expect(motivo(pedir(x as Partial<Parameters<typeof revisarSolicitud>[0]>))).toBe(esperado);
  });

  it('sin aval se puede COTIZAR: el costo no depende de quién avala', () => {
    const r = pedir({ aval: null });
    if (!r.ok) throw new Error(r.razon);
    expect(r.valor.cotizacion.totalMinor).toBe(1_040_000n);
  });

  it('sin tope vigente no se presta', () => {
    expect(motivo(pedir({}, { topes: [] }))).toBe('sin_tope');
    expect(motivo(pedir({}, { topes: [{ ...TOPES[0], validFrom: '2027-03-01' }] }))).toBe('sin_tope');
  });

  it('sin cierre del ciclo no se presta', () => {
    expect(motivo(pedir({}, { cierres: [] }))).toBe('sin_cierre');
    expect(motivo(pedir({}, { cierres: [CIERRES[0]] }))).toBe('sin_cierre');
  });

  it('quien no es socio no pide si Dirección no dio de alta su tasa', () => {
    expect(motivo(pedir({ deudor: persona({ socio: null }) }, { tasas: TASAS.filter((t) => t.condicion === 'socio') }))).toBe('sin_termino_vigente');
  });
});

describe('las piezas', () => {
  it('el ciclo abierto es el de cierre más próximo que no ha pasado', () => {
    expect(cicloAbierto(CIERRES, '2026-12-01')?.id).toBe('C26');
    expect(cicloAbierto(CIERRES, '2026-12-12')?.id).toBe('C26');
    expect(cicloAbierto(CIERRES, '2026-12-13')?.id).toBe('C27');
    expect(cicloAbierto(CIERRES, '2027-12-12')).toBeNull();
  });

  it('el primer abono propuesto es un sábado entre 7 y 13 días después', () => {
    expect(primerAbonoPropuesto('2027-02-03')).toBe('2027-02-13'); // miércoles
    expect(primerAbonoPropuesto('2027-02-06')).toBe('2027-02-13'); // sábado
    expect(primerAbonoPropuesto('2027-02-05')).toBe('2027-02-13'); // viernes
    expect(primerAbonoPropuesto('2027-02-07')).toBe('2027-02-20'); // domingo
  });

  it('los plazos vigentes de una condición, sin los cerrados', () => {
    expect(plazosVigentes(TASAS, 'socio', HOY)).toEqual([10, 15]);
    expect(plazosVigentes(TASAS, 'no_socio', HOY)).toEqual([10]);
    expect(plazosVigentes(TASAS, 'socio', '2027-01-15')).toEqual([10, 15, 20]);
  });

  it('cotizar no revisa el fondo cuando no se le da (al pedir), y sí cuando se le da (al autorizar)', () => {
    const s = { condicion: 'socio' as const, weeks: 10, importeMinor: 1_000_000n, cobroChequeMinor: 0n, otorgadoEl: HOY, primerAbono: '2027-02-13' };
    expect(cotizar(s, { terminos: TASAS, cierreDelCiclo: '2027-12-11', disponibleMinor: null }).ok).toBe(true);
    const r = cotizar(s, { terminos: TASAS, cierreDelCiclo: '2027-12-11', disponibleMinor: 999_999n });
    expect(r.ok ? 'ok' : r.motivo).toBe('sin_fondo');
  });
});
