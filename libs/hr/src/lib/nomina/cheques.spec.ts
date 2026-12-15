/**
 * `[NE.3.3]` R1 — la lista semanal de cheques de nómina. Cifras y nombres inventados: este
 * repositorio es público.
 */
import {
  BAJA_DESDE,
  BAJA_HASTA,
  DIAS_ALTA_RECIENTE,
  armarSemanaDeCheques,
  porQueNoSeConfirma,
  type EntradaDeLaSemana,
} from './cheques';
import { diasEntreFechas as diasEntre } from '@megadulces/platform-core';

const PAGO = '2026-12-11';

const base = (over: Partial<EntradaDeLaSemana> = {}): EntradaDeLaSemana => ({
  pago: PAGO,
  recibos: [],
  padron: [],
  lista: [],
  decisiones: [],
  ...over,
});

const persona = (code: string, alta: string | null, baja: string | null = null) =>
  ({ employeeCode: code, nombre: `Persona ${code}`, alta, baja });
const recibo = (code: string, neto: number, doc = `doc-${code}`) =>
  ({ employeeCode: code, netoCentavos: neto, documento: doc });

describe('diasEntre', () => {
  it('cuenta días de calendario sin pasar por la zona horaria', () => {
    expect(diasEntre('2026-12-01', '2026-12-11')).toBe(10);
    expect(diasEntre('2026-12-11', '2026-12-05')).toBe(-6);
    expect(diasEntre('2026-03-07', '2026-03-09')).toBe(2); // cruza el cambio de horario de EE. UU.
  });
});

describe('las propuestas', () => {
  it('propone el alta reciente con su neto y los días desde el alta', () => {
    const s = armarSemanaDeCheques(base({
      padron: [persona('A1', '2026-12-01')],
      recibos: [recibo('A1', 150_000)],
    }));
    expect(s.renglones).toHaveLength(1);
    expect(s.renglones[0]).toMatchObject({ motivo: 'alta_reciente', estado: 'propuesta', netoCentavos: 150_000, dias: 10, bloqueo: null });
  });

  it('respeta los bordes del alta reciente (0 y DIAS_ALTA_RECIENTE entran; uno más no)', () => {
    const alta = (d: number) => new Date(Date.parse(`${PAGO}T00:00:00Z`) - d * 86_400_000).toISOString().slice(0, 10);
    const s = armarSemanaDeCheques(base({
      padron: [persona('B0', alta(0)), persona('B1', alta(DIAS_ALTA_RECIENTE)), persona('B2', alta(DIAS_ALTA_RECIENTE + 1)), persona('B3', '2026-12-20')],
      recibos: [recibo('B0', 1), recibo('B1', 1), recibo('B2', 1), recibo('B3', 1)],
    }));
    expect(s.renglones.map((r) => r.employeeCode).sort()).toEqual(['B0', 'B1']);
  });

  it('propone la baja dentro de su ventana, y la baja gana sobre el alta reciente', () => {
    const s = armarSemanaDeCheques(base({
      padron: [
        persona('C1', '2026-12-05', '2026-12-17'),        // alta reciente Y baja: manda la baja
        persona('C2', '2020-01-01', '2026-12-05'),        // BAJA_DESDE exacto
        persona('C3', '2020-01-01', '2026-12-25'),        // BAJA_HASTA exacto
        persona('C4', '2020-01-01', '2026-12-26'),        // uno más: fuera
        persona('C5', '2020-01-01', '2026-12-04'),        // uno menos: fuera
      ],
      recibos: ['C1', 'C2', 'C3', 'C4', 'C5'].map((c) => recibo(c, 100)),
    }));
    const por = new Map(s.renglones.map((r) => [r.employeeCode, r]));
    expect(por.get('C1')).toMatchObject({ motivo: 'baja', dias: 6 });
    expect(por.get('C2')).toMatchObject({ motivo: 'baja', dias: BAJA_DESDE });
    expect(por.get('C3')).toMatchObject({ motivo: 'baja', dias: BAJA_HASTA });
    expect(por.has('C4')).toBe(false);
    expect(por.has('C5')).toBe(false);
  });

  it('NO propone a quien no cobró esta semana, ni a quien no está en el padrón', () => {
    const s = armarSemanaDeCheques(base({
      padron: [persona('D1', '2026-12-05')],
      recibos: [recibo('D9', 100)],
    }));
    expect(s.renglones).toEqual([]);
  });

  it('un alta ya descartada en otra semana no se vuelve a proponer; la baja sí sale', () => {
    const s = armarSemanaDeCheques(base({
      padron: [persona('P1', '2026-12-01'), persona('P2', '2026-12-01'), persona('P3', '2026-12-01', '2026-12-15')],
      recibos: [recibo('P1', 1), recibo('P2', 1), recibo('P3', 1)],
      altasYaDescartadas: ['P1', 'P3'],
    }));
    expect(s.renglones.map((r) => [r.employeeCode, r.motivo])).toEqual([['P2', 'alta_reciente'], ['P3', 'baja']]);
  });

  it('control: una persona de antigüedad que cobra normal no aparece', () => {
    const s = armarSemanaDeCheques(base({ padron: [persona('E1', '2019-05-01')], recibos: [recibo('E1', 100)] }));
    expect(s.renglones).toEqual([]);
  });
});

describe('la lista de RH', () => {
  it('quien está en lista aparece aunque sea antiguo, y sin recibo queda bloqueado', () => {
    const s = armarSemanaDeCheques(base({
      padron: [persona('F1', '2019-05-01'), persona('F2', '2019-05-01')],
      recibos: [recibo('F1', 200_000)],
      lista: [
        { employeeCode: 'F1', motivo: 'permanente', desde: '2026-01-01', hasta: null },
        { employeeCode: 'F2', motivo: 'permanente', desde: '2026-01-01', hasta: null },
      ],
    }));
    const por = new Map(s.renglones.map((r) => [r.employeeCode, r]));
    expect(por.get('F1')).toMatchObject({ motivo: 'en_lista', motivoEnLista: 'permanente', netoCentavos: 200_000, bloqueo: null });
    expect(por.get('F2')).toMatchObject({ motivo: 'en_lista', bloqueo: 'sin_recibo', netoCentavos: null });
    expect(s.resumen.bloqueadas).toBe(1);
  });

  it('una vigencia cerrada antes del pago, o que empieza después, no cuenta', () => {
    const s = armarSemanaDeCheques(base({
      padron: [persona('G1', '2019-05-01'), persona('G2', '2019-05-01'), persona('G3', '2019-05-01')],
      recibos: [recibo('G1', 1), recibo('G2', 1), recibo('G3', 1)],
      lista: [
        { employeeCode: 'G1', motivo: 'alta_sin_cuenta', desde: '2026-11-01', hasta: '2026-12-10' },
        { employeeCode: 'G2', motivo: 'permanente', desde: '2026-12-12', hasta: null },
        { employeeCode: 'G3', motivo: 'permanente', desde: '2026-11-01', hasta: PAGO }, // el día de pago sí cuenta
      ],
    }));
    expect(s.renglones.map((r) => r.employeeCode)).toEqual(['G3']);
  });

  it('el alta reciente que ya está en lista sale como «en lista», no dos veces', () => {
    const s = armarSemanaDeCheques(base({
      padron: [persona('H1', '2026-12-05')],
      recibos: [recibo('H1', 100)],
      lista: [{ employeeCode: 'H1', motivo: 'alta_sin_cuenta', desde: '2026-12-11', hasta: null }],
    }));
    expect(s.renglones).toHaveLength(1);
    expect(s.renglones[0]).toMatchObject({ motivo: 'en_lista', motivoEnLista: 'alta_sin_cuenta' });
  });
});

describe('el importe', () => {
  it('un recibo repetido con el MISMO neto cuenta una vez (AUD-DAT.41) y el documento es estable', () => {
    const s = armarSemanaDeCheques(base({
      padron: [persona('I1', '2026-12-05')],
      recibos: [recibo('I1', 123_456, 'doc-z'), recibo('I1', 123_456, 'doc-a')],
    }));
    expect(s.renglones[0]).toMatchObject({ netoCentavos: 123_456, documento: 'doc-a', bloqueo: null });
  });

  it('dos recibos con netos DISTINTOS no se eligen: se bloquea', () => {
    const s = armarSemanaDeCheques(base({
      padron: [persona('J1', '2026-12-05')],
      recibos: [recibo('J1', 100), recibo('J1', 101)],
    }));
    expect(s.renglones[0]).toMatchObject({ netoCentavos: null, bloqueo: 'recibos_distintos' });
    expect(porQueNoSeConfirma(s.renglones[0])).toMatch(/netos distintos/);
  });
});

describe('las decisiones y el orden', () => {
  it('lo que espera decisión va primero; el total suma sólo lo confirmado', () => {
    const s = armarSemanaDeCheques(base({
      padron: [persona('K1', '2026-12-05'), persona('K2', '2026-12-06'), persona('K3', '2026-12-07')],
      recibos: [recibo('K1', 1_000), recibo('K2', 2_000), recibo('K3', 4_000)],
      decisiones: [{ employeeCode: 'K1', decision: 'confirmada' }, { employeeCode: 'K2', decision: 'descartada' }],
    }));
    expect(s.renglones.map((r) => r.estado)).toEqual(['propuesta', 'confirmada', 'descartada']);
    expect(s.resumen).toEqual({ propuestas: 1, confirmadas: 1, descartadas: 1, bloqueadas: 0, confirmadoCentavos: 1_000 });
  });

  it('una decisión de alguien que ya no saldría se sigue mostrando', () => {
    const s = armarSemanaDeCheques(base({
      padron: [persona('L1', '2019-01-01')],
      recibos: [recibo('L1', 500)],
      decisiones: [{ employeeCode: 'L1', decision: 'confirmada' }],
    }));
    expect(s.renglones).toHaveLength(1);
    expect(s.renglones[0]).toMatchObject({ estado: 'confirmada', netoCentavos: 500 });
  });

  it('es determinista: la misma entrada da la misma salida', () => {
    const e = base({
      padron: [persona('M2', '2026-12-05'), persona('M1', '2026-12-05')],
      recibos: [recibo('M2', 1), recibo('M1', 1)],
    });
    expect(armarSemanaDeCheques(e)).toEqual(armarSemanaDeCheques({ ...e, recibos: [...e.recibos].reverse() }));
  });

  it('rechaza una fecha de pago mal formada', () => {
    expect(() => armarSemanaDeCheques(base({ pago: '11/12/2026' }))).toThrow(/YYYY-MM-DD/);
  });
});

describe('porQueNoSeConfirma', () => {
  it('dice por qué, o null si se puede', () => {
    expect(porQueNoSeConfirma(undefined)).toMatch(/no está en la lista/);
    const ok = armarSemanaDeCheques(base({ padron: [persona('N1', '2026-12-05')], recibos: [recibo('N1', 1)] })).renglones[0];
    expect(porQueNoSeConfirma(ok)).toBeNull();
  });
});
