import { anclarHistorico, type AnclaDelBanco, type GuardadoDelBanco } from './anclaje-del-historico';
import type { MovimientoBanco } from './lectores';

/**
 * `[CB.100]` El anclaje del histórico .xlsx de BBVA, con datos INVENTADOS (el repo es público). La forma del caso sale
 * de lo medido el 2026-12-04/05 con las descargas reales: lo anterior a la primera descarga .exp entra anclado; lo de
 * los días que ya cubre el .exp se reconoce; lo que el histórico omite (SPEI recientes) se declara. Las negativas no son
 * decoración: un archivo sin saldo por renglón no tiene otro control que éstos.
 */

let linea = 100;
const mov = (fecha: string, importe: number, saldo = 0): MovimientoBanco => ({
  linea: linea++, fecha, hora: null, concepto: `PRUEBA ${importe}`,
  cargo_centavos: importe < 0 ? -importe : 0, abono_centavos: importe > 0 ? importe : 0, saldo_centavos: saldo,
  referencia: null, clave_rastreo: null, contraparte_cuenta: null, contraparte_rfc: null, contraparte_nombre: null, texto_original: '',
});
const g = (fecha: string, importe: number): GuardadoDelBanco => ({ fecha, cargo_centavos: importe < 0 ? -importe : 0, abono_centavos: importe > 0 ? importe : 0 });

/** Una cadena relativa como la que entrega el lector: saldo de cada renglón desde un final arbitrario. */
function relativa(movs: MovimientoBanco[], final = 999_999): MovimientoBanco[] {
  let s = final;
  for (let k = movs.length - 1; k >= 0; k--) { movs[k].saldo_centavos = s; s = s - movs[k].abono_centavos + movs[k].cargo_centavos; }
  return movs;
}

// Octubre (no hay .exp) + noviembre (ya está el .exp). El .exp del 01-nov abre en $1,000.00.
const OCT = () => [mov('2026-10-30', 30_000), mov('2026-10-31', -5_000), mov('2026-10-31', 10_000)];
const NOV = () => [mov('2026-11-01', 2_000), mov('2026-11-02', -700)];
const ANCLA: AnclaDelBanco = { fecha: '2026-11-01', saldo_centavos: 100_000, archivo: 'PRUEBA.exp', cuadra: true };
const GUARDADO = [g('2026-11-01', 2_000), g('2026-11-02', -700), g('2026-11-02', -9_999)]; // el último: un SPEI que el histórico omite
// Antes de lo que entra: 1,000.00 − 100.00 + 50.00 − 300.00 = 650.00 (el cierre del 29-oct en el libro).
const TESTIGO = { fecha: '2026-10-29', saldo_centavos: 65_000 };

const base = (o: Partial<Parameters<typeof anclarHistorico>[0]> = {}) => anclarHistorico({
  movimientos: relativa([...OCT(), ...NOV()]), guardados: GUARDADO, ancla: ANCLA, ultimo_guardado: '2026-11-02', testigo: TESTIGO, ...o,
});

describe('[CB.100] anclar el histórico en la descarga del banco ya guardada', () => {
  it('entra sólo lo anterior al primer .exp, encadenado hacia atrás desde el saldo con que abre', () => {
    const r = base();
    expect(r.motivos).toEqual([]);
    expect(r.nuevos.map((m) => [m.fecha, m.saldo_centavos])).toEqual([['2026-10-30', 95_000], ['2026-10-31', 90_000], ['2026-10-31', 100_000]]);
    expect(r.abre_centavos).toBe(65_000);
    expect(r.cierra_centavos).toBe(ANCLA.saldo_centavos);
    expect(r.cuadra).toBe(true);
  });

  it('lo de los días ya cubiertos se reconoce, y lo que el histórico omite se DECLARA sin bloquear', () => {
    const r = base();
    expect(r.ya_cargados).toBe(2);
    expect(r.omitidos).toEqual({ renglones: 1, importe: 99.99 });
    expect(r.avisos.join(' ')).toMatch(/omite 1 movimiento/);
    expect(r.avisos.join(' ')).toMatch(/abre en el cierre del 29\/10/);
  });

  it('el nivel de la cadena del lector no importa: sólo sus diferencias', () => {
    expect(base({ movimientos: relativa([...OCT(), ...NOV()], -123_456_789) }).nuevos.map((m) => m.saldo_centavos))
      .toEqual(base().nuevos.map((m) => m.saldo_centavos));
  });

  it('⛔ NEGATIVA: sin ninguna descarga .exp guardada no hay ancla y no entra nada', () => {
    const r = base({ ancla: null, ultimo_guardado: null });
    expect(r.nuevos).toEqual([]);
    expect(r.motivos.join(' ')).toMatch(/no tiene ninguna descarga \.exp guardada/);
  });

  it('⛔ NEGATIVA: el ancla de un archivo que no cuadra no sirve de testigo', () => {
    const r = base({ ancla: { ...ANCLA, cuadra: false } });
    expect(r.cuadra).toBe(false);
    expect(r.motivos.join(' ')).toMatch(/no cuadra: no sirve de testigo/);
  });

  it('⛔ NEGATIVA: lo que entra no abre en el cierre del libro → al histórico le falta algo, se niega', () => {
    const r = base({ testigo: { fecha: '2026-10-29', saldo_centavos: 64_999 } });
    expect(r.cuadra).toBe(false);
    expect(r.motivos.join(' ')).toMatch(/le falta o le sobra algo/);
  });

  it('⛔ NEGATIVA: sin cierre anterior con qué comprobar, se niega (no hay otro control sin saldo por renglón)', () => {
    const r = base({ testigo: null });
    expect(r.cuadra).toBe(false);
    expect(r.motivos.join(' ')).toMatch(/no hay un cierre de la cuenta antes del 30\/10/);
  });

  it('⛔ NEGATIVA: un renglón en días ya cubiertos que el .exp no trae se niega y se nombra', () => {
    const extra = mov('2026-11-02', -4_200);
    const r = base({ movimientos: relativa([...OCT(), ...NOV(), extra]) });
    expect(r.motivos.join(' ')).toMatch(new RegExp(`1 movimiento\\(s\\) del archivo no están.*renglón ${extra.linea}: 02/11`));
  });

  it('⛔ NEGATIVA: días después de lo último cargado no entran (para eso está el .exp)', () => {
    const r = base({ movimientos: relativa([...OCT(), ...NOV(), mov('2026-11-03', 1_000)]) });
    expect(r.motivos.join(' ')).toMatch(/1 movimiento\(s\) después del 02\/11/);
  });

  it('⛔ NEGATIVA: si todo ya estaba, no entra nada y lo dice', () => {
    const r = base({ movimientos: relativa(NOV()) });
    expect(r.nuevos).toEqual([]);
    expect(r.motivos).toEqual(['no trae nada nuevo: del 01/11 al 02/11 ya está la descarga .exp']);
  });
});
