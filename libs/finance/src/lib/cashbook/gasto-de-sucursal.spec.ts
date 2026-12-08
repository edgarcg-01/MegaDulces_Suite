/**
 * `[LE.E3]` — Las pruebas de la regla del gasto de sucursal. Cada decisión del docblock tiene su
 * caso, y **cada caso tiene su negativa**: una regla que no se puede poner en rojo no mide nada.
 *
 * ⚠️ Lo que estas pruebas NO prueban, y se declara: el asiento contra la BASE. Un gasto no está
 * probado hasta que se escribió contra Postgres real con el payload de la pantalla (regla 13), y
 * eso hoy **no puede correr**: `CAJA:<sucursal>` es física, no admite negativo, y las nueve nacieron
 * sin fondo. Hasta que Tesorería entregue el fondo, el primer asiento rompe la base a propósito.
 */
import { CUENTA, centavos } from '@megadulces/contracts';
import { ReglaInvalida, esSinRegla, type Contexto } from './reglas';
import { esNombreUtil, gastoDeSucursal, origenRefDeSalida, type Calendario, type SalidaDeCaja } from './gasto-de-sucursal';

const ctx: Contexto = { actor: { kind: 'servicio', service: 'le-e3-gasto-de-sucursal' }, valueAt: '2026-12-06' };
const cal: Calendario = { jornadaAbierta: '2026-10-27', hoy: '2026-12-06' };

const salida = (p: Partial<SalidaDeCaja> = {}): SalidaDeCaja => ({
  sucursal: '06', nombreSucursal: 'Sucursal Canindo',
  docTipo: 'X-D-26', folio: '0000123', fechaValor: '2026-12-05',
  importeEnPesos: '1250.75', concepto: 'MANTENIMIENTO', conComprobante: true, ...p,
});

/** El asiento, o el fallo con su nombre: una prueba que acepta las dos cosas no mide. */
function propuesta(r: ReturnType<typeof gastoDeSucursal>) {
  if (esSinRegla(r)) throw new Error(`se esperaba un asiento y salió sin regla: ${r.motivo}`);
  return r;
}

describe('[LE.E3] el gasto de la sucursal entra a su caja', () => {
  it('asienta EGRESO contra CAJA:<sucursal>, cuadrado y en centavos', () => {
    const { asiento, cuentas } = propuesta(gastoDeSucursal(salida(), cal, ctx));
    expect(asiento.event_kind).toBe('gasto');
    expect(asiento.lines).toHaveLength(2);
    const porCuenta = Object.fromEntries(asiento.lines.map((l) => [l.account, l.amount_minor]));
    expect(porCuenta['EGRESO:MANTENIMIENTO']).toBe('125075');
    expect(porCuenta['CAJA_CHICA:06']).toBe('-125075');
    expect(asiento.lines.reduce((s, l) => s + centavos(l.amount_minor), 0n)).toBe(0n);
    expect(cuentas.map((c) => c.code).sort()).toEqual(['CAJA_CHICA:06', 'EGRESO:MANTENIMIENTO']);
  });

  it('la unidad se CONVIERTE con el primitivo: pesos de Kepler → centavos del libro', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ importeEnPesos: '0.07' }), cal, ctx));
    expect(asiento.lines.find((l) => l.account === 'CAJA_CHICA:06')?.amount_minor).toBe('-7');
  });

  it('NEGATIVA: el importe NO se multiplica por cien a mano en ningún lado', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ importeEnPesos: '1250.75' }), cal, ctx));
    // 1250.75 * 100 = 125075; un `Math.round(x * 100)` sobre 1250.755 daría 125076 y esto lo caza.
    expect(asiento.lines.find((l) => l.account === 'CAJA_CHICA:06')?.amount_minor).not.toBe('125075.00');
  });

  it('la llave es la MISMA que usa la reposición: sucursal|doc|folio|0011', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida(), cal, ctx));
    expect(asiento.event_ref).toBe('06|X-D-26|0000123|0011');
    expect(origenRefDeSalida({ sucursal: '06', docTipo: 'X-D-26', folio: '0000123' })).toBe(asiento.event_ref);
  });

  it('el valor del asiento es la fecha de Kepler, no la de quien lo corre', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ fechaValor: '2026-11-03' }), cal, ctx));
    expect(asiento.value_at).toBe('2026-11-03');
  });

  // ── Decisión 1 · sin centro, Suspenso ───────────────────────────────────────────────────────
  it('una salida SIN centro va a Suspenso y lo DICE: nadie adivina la contraparte', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ concepto: null }), cal, ctx));
    expect(asiento.lines.map((l) => l.account)).toContain('SUSPENSO_MXN');
    expect(asiento.meta?.por_clasificar).toMatch(/no trae centro/);
  });

  it('NEGATIVA: un centro en blanco NO cuenta como centro', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ concepto: '   ' }), cal, ctx));
    expect(asiento.lines.map((l) => l.account)).toContain('SUSPENSO_MXN');
  });

  it('⛔ un nombre SIN LETRAS (un punto) tampoco es un nombre: 15 salidas reales así, $152,678.64', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ concepto: '.' }), cal, ctx));
    expect(asiento.lines.map((l) => l.account)).toContain('SUSPENSO_MXN');
    expect(asiento.lines.map((l) => l.account)).not.toContain('EGRESO:.');
  });

  it('un nombre con acentos SÍ es un nombre', () => {
    expect(esNombreUtil('DEVOLUCIÓN A PROVEEDOR')).toBe(true);
    expect(esNombreUtil('.')).toBe(false);
    expect(esNombreUtil('  ')).toBe(false);
    expect(esNombreUtil(null)).toBe(false);
  });

  it('NEGATIVA: con centro NO se va a Suspenso ni se marca por clasificar', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ concepto: 'FLETES' }), cal, ctx));
    expect(asiento.lines.map((l) => l.account)).not.toContain('SUSPENSO_MXN');
    expect(asiento.meta?.por_clasificar).toBeUndefined();
  });

  // ── Decisión 3 · fecha futura ───────────────────────────────────────────────────────────────
  it('⛔ un gasto con fecha FUTURA no entra al libro, y el motivo se escribe', () => {
    const r = gastoDeSucursal(salida({ fechaValor: '2026-12-10' }), cal, ctx);
    expect(esSinRegla(r)).toBe(true);
    if (!esSinRegla(r)) throw new Error('inalcanzable');
    expect(r.motivo).toMatch(/fecha futura/);
    expect(r.event_ref).toBe('06|X-D-26|0000123|0011');
  });

  it('el borde exacto de HOY sí entra: hoy no es futuro', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ fechaValor: cal.hoy }), cal, ctx));
    expect(asiento.value_at).toBe(cal.hoy);
  });

  // ── Decisión 4 · extemporáneo ───────────────────────────────────────────────────────────────
  it('lo anterior a la jornada viva entra con su fecha real y se declara extemporáneo', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ fechaValor: '2026-10-02' }), cal, ctx));
    expect(asiento.value_at).toBe('2026-10-02');
    expect(asiento.meta?.extemporaneo).toMatch(/2026-10-27/);
  });

  it('NEGATIVA: el día de la jornada NO es extemporáneo', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ fechaValor: cal.jornadaAbierta }), cal, ctx));
    expect(asiento.meta?.extemporaneo).toBeUndefined();
  });

  // ── Decisión 5 · comprobante ────────────────────────────────────────────────────────────────
  it('sin comprobante entra MARCADO, porque ocultarlo sería peor', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ conComprobante: false }), cal, ctx));
    expect(asiento.meta?.sin_comprobante).toMatch(/no se repone/);
  });

  it('NEGATIVA: con comprobante no se marca', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida({ conComprobante: true }), cal, ctx));
    expect(asiento.meta?.sin_comprobante).toBeUndefined();
  });

  it('⛔ por omisión se asume que NO hay comprobante: el silencio no vale como prueba', () => {
    const s = salida();
    delete (s as { conComprobante?: boolean }).conComprobante;
    const { asiento } = propuesta(gastoDeSucursal(s, cal, ctx));
    expect(asiento.meta?.sin_comprobante).toBeDefined();
  });

  // ── Todo monto dice si lleva impuestos ──────────────────────────────────────────────────────
  it('el asiento DICE que el importe lleva impuestos', () => {
    const { asiento } = propuesta(gastoDeSucursal(salida(), cal, ctx));
    expect(asiento.meta?.impuestos).toMatch(/con impuestos/);
  });

  // ── Formas inválidas ────────────────────────────────────────────────────────────────────────
  it('NEGATIVA: un importe en cero o negativo se rechaza con su nombre', () => {
    expect(() => gastoDeSucursal(salida({ importeEnPesos: '0.00' }), cal, ctx)).toThrow(ReglaInvalida);
    expect(() => gastoDeSucursal(salida({ importeEnPesos: '-10.00' }), cal, ctx)).toThrow(/positivo/);
  });

  it('NEGATIVA: una fecha que no es YYYY-MM-DD se rechaza antes de tocar nada', () => {
    expect(() => gastoDeSucursal(salida({ fechaValor: '05/12/2026' }), cal, ctx)).toThrow(/YYYY-MM-DD/);
    expect(() => gastoDeSucursal(salida(), { ...cal, hoy: 'hoy' }, ctx)).toThrow(/YYYY-MM-DD/);
  });

  it('NEGATIVA: una salida sin sucursal no tiene caja a la cual cargarse', () => {
    expect(() => gastoDeSucursal(salida({ sucursal: '  ' }), cal, ctx)).toThrow(/de qué sucursal/);
  });

  // ── La forma de la cuenta ───────────────────────────────────────────────────────────────────
  it('la caja que la regla abre tiene la MISMA forma que sembró la migración de E2', () => {
    const c = CUENTA.cajaSucursal('06', 'Sucursal Canindo');
    expect(c).toMatchObject({
      code: 'CAJA_CHICA:06', name: 'Caja chica · Sucursal Canindo', class: 'fisica', currency: 'MXN',
      allows_negative: false, holder_kind: 'sucursal', holder_ref: '06', witness: 'arqueo ciego',
    });
  });

  it('⛔ la caja de sucursal NO lleva piezas: el gasto de Kepler no trae desglose y no se inventa', () => {
    expect(CUENTA.cajaSucursal('06', 'Sucursal Canindo').tracks_pieces).toBe(false);
    const { asiento } = propuesta(gastoDeSucursal(salida(), cal, ctx));
    for (const l of asiento.lines) expect(l.pieces).toBeUndefined();
  });
});
