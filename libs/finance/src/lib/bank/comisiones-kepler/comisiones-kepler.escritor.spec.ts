import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PlantillaComisiones } from './comisiones-kepler.armador';
import { AREA_COMISIONES, CONCEPTO_COMISION, entregasDelDia, esLaQueSeContinua, esNuestro, LARGO_TEXTO_RENGLON, llaveDelGrupo, marcaDeComisiones, referenciaDelCargo, TEXTO_RENGLON_GENERICO, textoDelRenglon } from './comisiones-kepler.escritor';
import type { CargoPropuesta, DiaPropuesta } from './comisiones-kepler.query';

/**
 * `[CB.62.4]` El traductor del día de comisiones a las tres entregas de PGP. El control es el caso real de
 * Morelia Madero medido en el ODS (gasto `0000063`: $771.09 con IVA $106.35) y la forma medida el 2026-11-26
 * sobre las 442 solicitudes de comisión vivas de oct–nov.
 */

const PLANTILLA: PlantillaComisiones = {
  acreedor: 'GB004',
  nombre: 'BBVA MEXICO SA',
  domicilio: ['AV PASEO DE LA REFORMA 510', 'JUAREZ', 'CIUDAD DE MEXICO'],
  referenciaGasto: '42',
  areaGasto: AREA_COMISIONES,
  proyecto: '1',
  departamento: '1-02-32-00',
  conceptoPago: '018',
  sucursalTexto: 'MORELIA MADERO',
  sucursalNombre: 'M.M.',
  cuentaAcreedor: '201',
};

const CAPTURA = { fecha: '2026-11-26', hora: '09:30' };

const cargo = (x: Partial<CargoPropuesta> = {}): CargoPropuesta => ({
  id: 'l1', cuenta: '4885', concepto: 'APLI TASA DE DES CREDITO/175096809', fecha: '2026-11-20',
  importe: 664.73, tipo: 'comision', kepler_pago: null, kepler_sucursal: null, kepler_ajuste_centavos: null,
  kepler_gasto: null, terminal: null, clase: null, conciliado_con: null, conciliado_con_su_pago: null,
  movimiento_id: null, ...x,
});

const dia = (cargos: CargoPropuesta[]): Pick<DiaPropuesta, 'sucursal' | 'dia_venta' | 'acreedor' | 'banco' | 'cargos' | 'origen'> =>
  ({ sucursal: '04', dia_venta: '2026-11-19', acreedor: 'GB004', banco: 'BBVA', origen: 'deposito', cargos });

/** El día real: una comisión de $664.73 y su IVA de $106.36 (la suma del caso de Madero). */
const DIA_BUENO = dia([cargo(), cargo({ id: 'l2', importe: 106.36, tipo: 'iva', concepto: 'IVA TASA DE DESC CREDITO/175096809' })]);

const ok = (r: ReturnType<typeof entregasDelDia>) => {
  if (!r.ok) throw new Error(`se esperaba ok, motivos: ${r.motivos.join(' · ')}`);
  return r.entregas;
};

describe('[CB.62.4] entregasDelDia', () => {
  it('⭐ la solicitud nace AUTORIZADA (A), no aplicada: la deja en F su gasto (medido: 16 vivas en A con su saldo entero)', () => {
    expect(ok(entregasDelDia(DIA_BUENO, PLANTILLA, CAPTURA)).solicitud.estado).toBe('A');
  });

  it('un renglón por COMISIÓN y el IVA aparte en c14: el IVA no hace renglón', () => {
    const e = ok(entregasDelDia(DIA_BUENO, PLANTILLA, CAPTURA));
    expect(e.solicitud.renglones).toHaveLength(1);
    expect(e.solicitud.renglones[0].importe).toBe(664.73);
    expect(e.solicitud.iva).toBe(106.36);
    expect(e.total).toBe(771.09);
  });

  it('el renglón lleva el concepto 199 y NO la cuenta: 611-003 la pone el catálogo del servidor (kdco, 9 de 9)', () => {
    const r = ok(entregasDelDia(DIA_BUENO, PLANTILLA, CAPTURA)).solicitud.renglones[0] as Record<string, unknown>;
    expect(r['concepto']).toBe(CONCEPTO_COMISION);
    expect(r['concepto']).toBe('199');
    expect(r['cuenta']).toBeUndefined();
  });

  it('un pago por CARGO del banco —la comisión y su IVA aparte— con su referencia y su cuenta', () => {
    const e = ok(entregasDelDia(DIA_BUENO, PLANTILLA, CAPTURA));
    expect(e.pagos.map((p) => [p.referencia, p.importe, p.cuenta])).toEqual([['COMISIONES', 664.73, '4885'], ['IVA', 106.36, '4885']]);
    expect(referenciaDelCargo('iva')).toBe('IVA');
  });

  it('el gasto se entrega con lo esperado (total, acreedor y fecha): el escritor no arma a ciegas', () => {
    const e = ok(entregasDelDia(DIA_BUENO, PLANTILLA, CAPTURA));
    expect(e.gasto).toEqual({ fecha: '2026-11-19', esperado: { total: 771.09, acreedor: 'GB004', fecha: '2026-11-19' } });
  });

  it('la solicitud no trae comprobante: c25 queda vacío (439 de 442) y c11 lleva la referencia de la plantilla', () => {
    const c = ok(entregasDelDia(DIA_BUENO, PLANTILLA, CAPTURA)).solicitud.comprobante;
    expect(c.fecha).toBeNull();
    expect(c.folio).toBe('42');
  });
});

describe('[CB.62.4] la marca del día', () => {
  it('cumple la forma que exige el armador de la solicitud y es determinista', () => {
    const m = marcaDeComisiones('04', '2026-11-19', 'GB004');
    expect(m).toMatch(/^SUITE SG-[0-9A-F]{8}$/);
    expect(marcaDeComisiones('04', '2026-11-19', 'GB004')).toBe(m);
  });

  it('dos días, dos sucursales o dos bancos distintos no comparten marca', () => {
    const m = marcaDeComisiones('04', '2026-11-19', 'GB004');
    expect(marcaDeComisiones('04', '2026-11-20', 'GB004')).not.toBe(m);
    expect(marcaDeComisiones('05', '2026-11-19', 'GB004')).not.toBe(m);
    expect(marcaDeComisiones('04', '2026-11-19', 'GB006')).not.toBe(m);
  });

  // [CB.62.46] Medido en prod el 2026-12-07: en 7 de 7 días con los dos grupos, el de la terminal encontraba la
  // solicitud del grupo del depósito (misma marca) e intentaba pagar un gasto ya pagado. ≈ $1.7 mil sin escribir.
  it('[CB.62.46] los dos grupos del mismo día NO comparten marca: el de la terminal lleva su origen', () => {
    expect(marcaDeComisiones('04', '2026-11-19', 'GB004', 'terminal')).not.toBe(marcaDeComisiones('04', '2026-11-19', 'GB004', 'deposito'));
    expect(marcaDeComisiones('04', '2026-11-19', 'GB004', 'terminal')).toMatch(/^SUITE SG-[0-9A-F]{8}$/);
    expect(llaveDelGrupo('04', '2026-11-19', 'GB004', 'terminal')).toBe('04|2026-11-19|GB004|terminal');
  });

  it('[CB.62.46] CONTROL: la marca del grupo del depósito es la de SIEMPRE (las solicitudes ya escritas la llevan)', () => {
    // La fórmula anterior, escrita aparte: si cambiara, el motor dejaría de encontrar lo que ya escribió y escribiría otra.
    const antes = `SUITE SG-${createHash('sha256').update('cb62|04|2026-11-19|GB004').digest('hex').slice(0, 8).toUpperCase()}`;
    expect(marcaDeComisiones('04', '2026-11-19', 'GB004', 'deposito')).toBe(antes);
    expect(marcaDeComisiones('04', '2026-11-19', 'GB004')).toBe(antes);
    expect(llaveDelGrupo('04', '2026-11-19', 'GB004', 'deposito')).toBe('04|2026-11-19|GB004');
  });
});

describe('[CB.62.4] fail-closed: un motivo basta', () => {
  const motivos = (r: ReturnType<typeof entregasDelDia>): string[] => (r.ok ? [] : r.motivos);

  it('⛔ un cargo que ya tiene su pago en Kepler frena el día entero', () => {
    const r = entregasDelDia(dia([cargo({ kepler_pago: '0000232' }), cargo({ id: 'l2', importe: 106.36, tipo: 'iva' })]), PLANTILLA, CAPTURA);
    expect(r.ok).toBe(false);
    expect(motivos(r).join(' ')).toContain('0000232');
  });

  it('⛔ una comisión que ya es renglón de un gasto de Finanzas frena el día', () => {
    const r = entregasDelDia(dia([cargo({ kepler_gasto: '0000321' }), cargo({ id: 'l2', importe: 106.36, tipo: 'iva' })]), PLANTILLA, CAPTURA);
    expect(r.ok).toBe(false);
    expect(motivos(r).join(' ')).toContain('0000321');
  });

  it('⛔ una plantilla sin departamento no se completa con la de otra sucursal', () => {
    expect(motivos(entregasDelDia(DIA_BUENO, { ...PLANTILLA, departamento: '  ' }, CAPTURA)).join(' ')).toContain('departamento');
  });

  it('⛔ un acreedor que no es un banco (GB…) no escribe comisiones', () => {
    const r = entregasDelDia({ ...DIA_BUENO, acreedor: 'GP010' }, { ...PLANTILLA, acreedor: 'GP010' }, CAPTURA);
    expect(r.ok).toBe(false);
    expect(motivos(r).join(' ')).toContain('no es un banco');
  });

  it('⛔ un día de puro IVA no hace gasto', () => {
    const r = entregasDelDia(dia([cargo({ importe: 106.36, tipo: 'iva' })]), PLANTILLA, CAPTURA);
    expect(r.ok).toBe(false);
    expect(motivos(r).join(' ')).toContain('un IVA solo no hace gasto');
  });

  it('⛔ un cargo sin cuenta de tesorería no se escribe (el pago no sabría de qué cuenta salió)', () => {
    const r = entregasDelDia(dia([cargo({ cuenta: '' }), cargo({ id: 'l2', importe: 106.36, tipo: 'iva' })]), PLANTILLA, CAPTURA);
    expect(r.ok).toBe(false);
    expect(motivos(r).join(' ')).toContain('cuenta de tesorería');
  });
});

/**
 * `[CB.62.4]` La referencia del pago (`c11`) tiene que CABER. Cuarto defecto del canario del
 * 2026-11-26: el servicio mandaba `«COMISIONES 05|2026-11-15|GB004»` —30 caracteres contra un
 * varchar(20)— y el pago reventaba DESPUÉS de que la solicitud y el gasto ya estaban escritos en
 * Kepler, dejando una CxP abierta (gasto 0000116 de la 05).
 *
 * Medido ese día, X-D-26 a acreedor GB% desde septiembre: 1,761 dicen «IVA», 1,713 «COMISIONES», y
 * de los 3,658 el c11 más largo mide 20.
 */
describe('[CB.62.4] la referencia del pago cabe en el c11 de Kepler', () => {
  const LARGO_C11 = 20;
  it('es exactamente lo que capturan los pagos reales', () => {
    expect(referenciaDelCargo('comision')).toBe('COMISIONES');
    expect(referenciaDelCargo('iva')).toBe('IVA');
  });
  it(`y las dos caben en varchar(${LARGO_C11})`, () => {
    for (const t of ['comision', 'iva'] as const) {
      expect(referenciaDelCargo(t).length).toBeLessThanOrEqual(LARGO_C11);
    }
  });
  it('⛔ la llave del día NO cabe: por eso no se le concatena', () => {
    expect(`${referenciaDelCargo('comision')} 05|2026-11-15|GB004`.length).toBeGreaterThan(LARGO_C11);
  });
});

/**
 * `[CB.62.4]` **El candado del gasto, acotado al gasto PROPIO.** Séptimo hallazgo del canario.
 *
 * Un cargo que ya es renglón de un gasto frena el día — correcto para escribir desde cero. Pero al
 * TERMINAR un día a medias, ese gasto es el que escribimos nosotros (0000116 de la 05), y frenarlo
 * dejaba la CxP abierta para siempre. El candado sólo exime a ESE folio.
 */
describe('[CB.62.4] esNuestro — el candado sólo se abre para el gasto que escribimos', () => {
  it('reconoce el folio propio dentro de como lo publica la propuesta', () => {
    expect(esNuestro('gasto 0000116', '0000116')).toBe(true);
  });
  it('⛔ otro gasto NO es nuestro: sería escribir encima de Finanzas', () => {
    expect(esNuestro('gasto 0000999', '0000116')).toBe(false);
  });
  it('⛔ sin gasto propio declarado, el candado queda CERRADO para todo', () => {
    expect(esNuestro('gasto 0000116', null)).toBe(false);
    expect(esNuestro('gasto 0000116', undefined)).toBe(false);
    expect(esNuestro('gasto 0000116', '')).toBe(false);
  });
  it('y un cargo sin gasto no se confunde con uno propio', () => {
    expect(esNuestro(null, '0000116')).toBe(false);
  });
});

/**
 * `[CB.62.25b]` **El candado de la pieza de al lado.** Medido en prod el 2026-12-04: `[CB.62.25]` levantó el
 * candado de la propuesta, el motor dio los 16 días por `lista`… y escribió **`0 de 16`**, porque `entregasDelDia`
 * tiene su PROPIO candado y los mataba antes. ⭐ Levantar un candado en una pieza no lo levanta en la vecina, y
 * desde afuera las dos fallas se ven igual: «no escribió». Los negativos son lo que importa: la exención tiene
 * que quedar acotada **a ese folio**.
 */
describe('[CB.62.25b] esLaQueSeContinua — la exención se acota al folio que se continúa', () => {
  it('reconoce la solicitud que el día continúa, como la publica la propuesta', () => {
    expect(esLaQueSeContinua('solicitud 0000208', { folio: '0000208' })).toBe(true);
  });
  it('⛔ OTRA solicitud no se exime: sería escribir sobre un documento ajeno', () => {
    expect(esLaQueSeContinua('solicitud 0000999', { folio: '0000208' })).toBe(false);
  });
  it('⛔⛔ un GASTO con ese mismo número NO se exime: ya consumió su solicitud', () => {
    expect(esLaQueSeContinua('gasto 0000208', { folio: '0000208' })).toBe(false);
  });
  it('⛔ sin día que continuar, el candado queda CERRADO para todo', () => {
    expect(esLaQueSeContinua('solicitud 0000208', null)).toBe(false);
    expect(esLaQueSeContinua('solicitud 0000208', undefined)).toBe(false);
    expect(esLaQueSeContinua('solicitud 0000208', { folio: '   ' })).toBe(false);
  });
  it('⛔ no se exime por parecido: el folio se compara ENTERO, no por «contiene»', () => {
    expect(esLaQueSeContinua('solicitud 00002081', { folio: '0000208' })).toBe(false);
  });
  it('y un cargo sin documento no se confunde con el que se continúa', () => {
    expect(esLaQueSeContinua(null, { folio: '0000208' })).toBe(false);
  });
});

/**
 * `[CB.62.8]` El renglón del gasto dice de qué terminal es. Firmado por Edgar el 2026-12-01: hasta aquí los
 * cuatro renglones de un gasto salían con el mismo texto y sólo se distinguían por su importe.
 */
describe('[CB.62.8] textoDelRenglon — cada renglón dice su terminal', () => {
  it('dice la clase, la terminal y el día en que el banco lo cobró', () => {
    expect(textoDelRenglon('CREDITO', '5096838', '2026-11-17')).toBe('COM CREDITO 5096838 17/11');
  });

  it('⛔ nunca pasa de los 30 caracteres que acepta kdm6.c9', () => {
    for (const [clase, term] of [['CREDITO', '5096838'], ['DEBITO', '5096865'], ['AMEX_INTL', '5096809'],
                                 ['INTER', '5096852'], ['BTE', '08991964C'], ['OTRA', '999999999999999']] as const) {
      expect(textoDelRenglon(clase, term, '2026-11-17').length).toBeLessThanOrEqual(LARGO_TEXTO_RENGLON);
    }
  });

  it('cuando no cabe entero suelta la FECHA, no la terminal: identificar el renglón importa más', () => {
    const t = textoDelRenglon('CLASEMUYLARGADETARJETA', '08991964C', '2026-11-17');
    expect(t).toContain('08991964C');
    expect(t).not.toContain('17/11');
    expect(t.length).toBeLessThanOrEqual(LARGO_TEXTO_RENGLON);
  });

  it('sin terminal conserva el texto de siempre en vez de inventar uno', () => {
    expect(textoDelRenglon('CREDITO', '', '2026-11-17')).toBe(TEXTO_RENGLON_GENERICO);
    expect(textoDelRenglon(null, null, '2026-11-17')).toBe(TEXTO_RENGLON_GENERICO);
  });

  it('con una fecha ilegible dice la terminal igual, sin el día', () => {
    expect(textoDelRenglon('DEBITO', '5096865', 'no-es-fecha')).toBe('COM DEBITO 5096865');
  });

  it('el renglón de la solicitud lleva la terminal que trae el texto del banco', () => {
    const e = ok(entregasDelDia(DIA_BUENO, PLANTILLA, CAPTURA));
    expect(e.solicitud.renglones.map((r) => r.descripcion)).toEqual(['COM CREDITO 5096809 20/11']);
  });

  it('un cargo cuyo texto del banco no se deja leer conserva la descripción genérica', () => {
    const d = dia([cargo({ concepto: 'CARGO RARO SIN TERMINAL' }),
                   cargo({ id: 'l2', importe: 106.36, tipo: 'iva', concepto: 'IVA TASA DE DESC CREDITO/175096809' })]);
    const e = ok(entregasDelDia(d, PLANTILLA, CAPTURA));
    expect(e.solicitud.renglones[0].descripcion).toBe(TEXTO_RENGLON_GENERICO);
  });

  it('el IVA no hace renglón: sólo las comisiones llevan descripción', () => {
    const e = ok(entregasDelDia(DIA_BUENO, PLANTILLA, CAPTURA));
    expect(e.solicitud.renglones).toHaveLength(1);
  });
});

/**
 * ⛔⛔ `[CB.62.45]` **El día perdía su ORIGEN entre el armador y la bitácora, y con él se perdía el día.**
 *
 * El armador agrupa con la llave `sucursal|día|acreedor|origen` —a propósito: un día medido por su
 * depósito y uno derivado de su terminal **afirman cosas distintas**, y un solo gasto no podría decir la
 * verdad por los dos—. La bitácora tenía `PRIMARY KEY (tenant_id, sucursal, dia_venta, acreedor)`, sin
 * origen, y el escritor insertaba con `onConflict(...).ignore()`. Cuando un mismo día producía los dos
 * grupos, **el segundo se ignoraba en silencio**: sin renglón, sin reintento, sin aparecer como detenido.
 *
 * *Cifra (2026-12-05): de los $16,273.96 de comisión que nadie escribió, **$13,325.50 en 178 cargos**
 * tienen su `U-A-5` capturado y cuadrando al centavo — el dato estaba completo. El caso que lo destapó:
 * Morelia Abastos, cargos del 17-nov, terminal 5096838, tres bloques cuyo `U-A-5` dice sólo «TARJETAS» y
 * por eso salen por el camino de la terminal, contra un día que ya existía resuelto por depósito.*
 *
 * ⬜ Lo que estas pruebas NO cubren: el insert contra una base real. El origen viaja; que la llave lo
 * respete es el tramo 2 (la PK de cinco), y eso se mide contra Postgres, no acá.
 */
describe('[CB.62.45] el origen del día llega hasta la bitácora', () => {
  it('⭐ las entregas llevan el origen del día que las produjo', () => {
    // Valor CONCRETO, no DIA_BUENO.origen: comparar el resultado con la entrada deja pasar el caso
    // en que las dos son undefined, que es justo el defecto que esta prueba tiene que cazar.
    expect(ok(entregasDelDia(DIA_BUENO, PLANTILLA, CAPTURA)).origen).toBe('deposito');
  });

  it('⭐ y un día DERIVADO de su terminal viaja como «terminal», no como «deposito»', () => {
    const derivado = { ...DIA_BUENO, origen: 'terminal' as const };
    expect(ok(entregasDelDia(derivado, PLANTILLA, CAPTURA)).origen).toBe('terminal');
  });

  it('[CB.62.46] ⛔ los dos grupos del mismo día piden solicitudes DISTINTAS (marca y llave del grupo)', () => {
    const deposito = ok(entregasDelDia(DIA_BUENO, PLANTILLA, CAPTURA));
    const terminal = ok(entregasDelDia({ ...DIA_BUENO, origen: 'terminal' as const }, PLANTILLA, CAPTURA));
    expect(terminal.solicitud.marca).not.toBe(deposito.solicitud.marca);
    expect(terminal.solicitud.marca).toBe(marcaDeComisiones(DIA_BUENO.sucursal, DIA_BUENO.dia_venta, DIA_BUENO.acreedor, 'terminal'));
    expect(deposito.solicitud.marca).toBe(marcaDeComisiones(DIA_BUENO.sucursal, DIA_BUENO.dia_venta, DIA_BUENO.acreedor));
    expect(terminal.llave).not.toBe(deposito.llave);
  });

  it('⛔ el servicio GUARDA el origen en la bitácora: sin el dato escrito, la llave de cinco no tendría qué separar', () => {
    const src = readFileSync(join(__dirname, 'comisiones-kepler.escritor.service.ts'), 'utf8');
    expect(src).toMatch(/origen: d\.origen/);
    expect(src).toMatch(/origen: e\.origen/);
  });

  it('⛔ y NO nombra columnas en el conflicto: nombrarlas ata el código a una llave que está cambiando', () => {
    const src = readFileSync(join(__dirname, 'comisiones-kepler.escritor.service.ts'), 'utf8');
    expect(src).not.toContain("onConflict(['tenant_id', 'sucursal', 'dia_venta', 'acreedor'])");
    expect(src.match(/onConflict\(\)\.ignore\(\)/g) ?? []).toHaveLength(2);
  });
});
