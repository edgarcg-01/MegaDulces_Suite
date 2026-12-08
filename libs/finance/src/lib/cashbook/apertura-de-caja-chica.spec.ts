/**
 * `[LE.E3]` — La primera cuenta de una caja chica la **abre**. Cada caso lleva su negativa, porque
 * una regla que no se puede poner en rojo no mide nada.
 *
 * ⚠️ Lo que NO prueban: el asiento contra la base. `apertura` es de los eventos que **siempre**
 * autoriza otra persona, así que el camino real pasa por `create_request` + `authorize_request`, y
 * eso pide base real con el payload de la pantalla (regla 13). Declarado, no simulado.
 */
import { centavos } from '@megadulces/contracts';
import { ReglaInvalida, aperturaDeCajaChica, esSinRegla, type Contexto } from './reglas';

const ctx: Contexto = { actor: { kind: 'servicio', service: 'le-e3-apertura' }, valueAt: '2026-12-07' };

const conteo = (p: Partial<Parameters<typeof aperturaDeCajaChica>[0]> = {}) => ({
  sucursal: '06', nombreSucursal: 'Sucursal Canindo',
  contadoEnPesos: '8450.50', fecha: '2026-12-07', contadoPor: 'tesoreria.lupita',
  piezas: { '500': 16, '200': 2, '50': 1, '0.50': 1 }, ...p,
});

function propuesta(r: ReturnType<typeof aperturaDeCajaChica>) {
  if (esSinRegla(r)) throw new Error(`se esperaba un asiento y salió sin regla: ${r.motivo}`);
  return r;
}

describe('[LE.E3] la primera cuenta de una caja chica la ABRE', () => {
  it('abre la caja con lo contado, contra Apertura, y cuadra', () => {
    const { asiento, cuentas } = propuesta(aperturaDeCajaChica(conteo(), ctx));
    expect(asiento.event_kind).toBe('apertura');
    const porCuenta = Object.fromEntries(asiento.lines.map((l) => [l.account, l.amount_minor]));
    expect(porCuenta['CAJA_CHICA:06']).toBe('845050');
    expect(porCuenta['APERTURA_MXN']).toBe('-845050');
    expect(asiento.lines.reduce((s, l) => s + centavos(l.amount_minor), 0n)).toBe(0n);
    expect(cuentas.map((c) => c.code).sort()).toEqual(['APERTURA_MXN', 'CAJA_CHICA:06']);
  });

  it('⛔ NO es un sobrante ni una diferencia de nadie, y el asiento lo dice', () => {
    const { asiento } = propuesta(aperturaDeCajaChica(conteo(), ctx));
    expect(asiento.meta?.que).toMatch(/ABRE el fondo/);
    expect(asiento.meta?.que).toMatch(/No es un sobrante/);
    expect(asiento.lines.map((l) => l.account).join(' ')).not.toMatch(/SOBRANTE|FALTANTE/);
  });

  it('la llave impide abrir dos veces la misma caja el mismo día', () => {
    const { asiento } = propuesta(aperturaDeCajaChica(conteo(), ctx));
    expect(asiento.event_ref).toBe('apertura:CAJA_CHICA:06:2026-12-07');
  });

  it('NEGATIVA: dos sucursales distintas NO comparten la llave', () => {
    const a = propuesta(aperturaDeCajaChica(conteo({ sucursal: '06' }), ctx)).asiento.event_ref;
    const b = propuesta(aperturaDeCajaChica(conteo({ sucursal: '07' }), ctx)).asiento.event_ref;
    expect(a).not.toBe(b);
  });

  it('el valor del asiento es el día del conteo, no el de quien lo corre', () => {
    const { asiento } = propuesta(aperturaDeCajaChica(conteo({ fecha: '2026-11-30' }), ctx));
    expect(asiento.value_at).toBe('2026-11-30');
  });

  // ── El desglose: se guarda, y su ausencia se declara ────────────────────────────────────────
  it('el desglose contado viaja en el meta aunque la cuenta no lleve piezas', () => {
    const { asiento } = propuesta(aperturaDeCajaChica(conteo(), ctx));
    expect(asiento.meta?.piezas).toContain('500×16');
    for (const l of asiento.lines) expect(l.pieces).toBeUndefined();
  });

  it('⛔ sin desglose se DECLARA, no se finge que se contó por denominación', () => {
    const { asiento } = propuesta(aperturaDeCajaChica(conteo({ piezas: undefined }), ctx));
    expect(asiento.meta?.piezas).toMatch(/NO MEDIDO/);
  });

  it('NEGATIVA: una denominación en cero no ensucia el desglose', () => {
    const { asiento } = propuesta(aperturaDeCajaChica(conteo({ piezas: { '500': 2, '100': 0 } }), ctx));
    expect(asiento.meta?.piezas).toBe('500×2');
  });

  // ── Contar cero ────────────────────────────────────────────────────────────────────────────
  it('⛔ contar CERO es legítimo y no produce asiento, y la diferencia con «nunca contada» se dice', () => {
    const r = aperturaDeCajaChica(conteo({ contadoEnPesos: '0.00' }), ctx);
    expect(esSinRegla(r)).toBe(true);
    if (!esSinRegla(r)) throw new Error('inalcanzable');
    expect(r.motivo).toMatch(/se contó en cero/);
    expect(r.motivo).toMatch(/se registra en el conteo/);
  });

  it('NEGATIVA: un centavo YA produce asiento — el cero no es un umbral', () => {
    const { asiento } = propuesta(aperturaDeCajaChica(conteo({ contadoEnPesos: '0.01' }), ctx));
    expect(asiento.lines.find((l) => l.account === 'CAJA_CHICA:06')?.amount_minor).toBe('1');
  });

  // ── Formas inválidas ───────────────────────────────────────────────────────────────────────
  it('NEGATIVA: un conteo negativo se rechaza — una caja no tiene menos que nada', () => {
    expect(() => aperturaDeCajaChica(conteo({ contadoEnPesos: '-100.00' }), ctx)).toThrow(/negativo/);
  });

  it('NEGATIVA: un conteo sin quién lo contó no es un conteo', () => {
    expect(() => aperturaDeCajaChica(conteo({ contadoPor: '   ' }), ctx)).toThrow(ReglaInvalida);
    expect(() => aperturaDeCajaChica(conteo({ contadoPor: '' }), ctx)).toThrow(/quién lo contó/);
  });

  it('NEGATIVA: una fecha que no es YYYY-MM-DD se rechaza antes de armar nada', () => {
    expect(() => aperturaDeCajaChica(conteo({ fecha: '07/12/2026' }), ctx)).toThrow(/YYYY-MM-DD/);
  });

  it('⛔ el monto NO se multiplica a mano: 8450.50 son 845050 centavos, ni uno más', () => {
    const { asiento } = propuesta(aperturaDeCajaChica(conteo({ contadoEnPesos: '8450.50' }), ctx));
    expect(asiento.lines.find((l) => l.account === 'CAJA_CHICA:06')?.amount_minor).toBe('845050');
  });

  it('⛔ un tercer decimal se RECHAZA, no se redondea en silencio: el efectivo no tiene milésimas', () => {
    expect(() => aperturaDeCajaChica(conteo({ contadoEnPesos: '8450.505' }), ctx)).toThrow(/dos decimales/);
  });
});
