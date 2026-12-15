import {
  CAPTURISTA_SUITE, CUENTA_PROVEEDORES, LARGO_NOMBRE_POLIZA, type ProveedorKepler,
} from '../payment-calendar/kepler-pago/pago-kepler.armador';
import { columnaAbonoKdxg, movimientosKdc126, type MovimientoCuenta, type PolizaKepler } from '../shared/kepler-contable';

/**
 * `[ECA.11]` R0 — **La nota de crédito del SAT como `X-D-55` de Kepler, armada sin tocar Kepler.**
 *
 * Plan: [`FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md`](../../../../../docs/IMPLEMENTACION/FASES/FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md)
 * §8.7. Todo lo de aquí sale de descifrar las 380 `X-D-55` que Cuentas por pagar capturó a mano en la `00` desde el
 * 2026-08-01, y las 499 pólizas de esas notas de agosto a diciembre; cada regla trae su cifra.
 *
 * Es la capa C1, hermana de `pago-kepler.armador.ts` (el `X-D-26`), de la que toma el acreedor y las constantes: la
 * nota se escribe en las mismas tablas que el pago y con el mismo método (clonar una capturada por una persona y
 * pisar lo que cambia). Sin base de datos a propósito: quien escriba (el adapter de R1) lee lo vivo de Kepler y le pasa
 * aquí los datos; esto devuelve QUÉ escribir o POR QUÉ no se puede.
 *
 * ── Lo que escribe una nota (medido) ────────────────────────────────────────────────────────────────────────────
 *
 * | Tabla | Qué | Cómo |
 * |---|---|---|
 * | `md.kdm1` | el documento `X-D-55` (`c31 = 'Not'`) | se CLONA una `X-D-55` capturada y se pisan los campos de abajo |
 * | `md.kdxe` | su renglón de cuentas por pagar (`c3 = 'D'`) | igual que el pago, más IVA (`c13`) e IEPS (`c14`) |
 * | `md.kdxf` | una aplicación por factura (`c4 = 55`) | 296 de 380 a una factura, 84 a varias (hasta 15) |
 * | `md.kdxe` | ⛔ el SALDO de cada factura (`c20`) | **UPDATE** `c20 = c20 − aplicado`, como el pago |
 * | `md.kdm5` | un renglón por factura | igual que el pago |
 * | `md.kdm6` | — | la nota no lleva productos: 0 renglones en las 380 |
 * | `md.kdc2AAMM` | la póliza **D** | `201` cargo por factura · `122-001` abono IVA · `122-002` abono IEPS · `513` abono el resto |
 * | `md.kdxg` | el ABONO del acreedor en el mes de la FECHA DEL DOCUMENTO (`c35`–`c46`); sube `c4` y `c6` | medido 2026-12-13, abajo |
 * | `md.kdc126` | la póliza, en el mes de la póliza, por cuenta **y su mayor** (`122-002` → `122`) | medido 2026-12-13, abajo |
 *
 * ⭐ **Los acumulados, medidos en el ODS de la `00` (2026-12-13, anexo §8.15):** el abono de `kdxg` casa con la suma de
 * los documentos D del acreedor en el mes, CON las `X-D-55` por la fecha del documento, en 553 de 553 acreedor-mes
 * (sin las 55: 0; con las 55 corridas un mes, placebo: 3). La nota sube `c4` y `c6` de `kdxg` a su fecha (14 de 18
 * donde decide; las otras 4 las fija una factura posterior) y no toca `c7`, la fecha del último pago. En `kdc126`, cada
 * cuenta casa con la suma de TODAS las pólizas del mes, las de la nota incluidas (44 de 44 cuenta-mes; la `513` es
 * sólo de notas), y el mayor `122` es la suma de sus subcuentas (sep–nov).
 *
 * ⛔ Lo que esta pieza decide y por qué:
 *  - **La póliza es la forma A** (el IEPS como ABONO a `122-002`): ContPAQi abona el IEPS de la nota en 1,475 de
 *    1,477 notas de 2026 y no lo carga en ninguna. Kepler tiene además la forma B, que lo carga y lo compensa
 *    en `513`; la Suite no la escribe (§8.7 punto 4).
 *  - **El UUID no cabe en la referencia** (`kdm1.c11` es `varchar(20)`): la referencia lleva la serie y el folio de
 *    la nota del SAT y las observaciones (`c24`, `varchar(60)`) `UUID <uuid>`. Por ahí la busca la Suite antes y
 *    después de escribir (idempotencia), y por ahí la casará el motor de ECA.10.
 *  - **Sólo la relación `01`** (nota de crédito). La `03` (devolución) es otro documento en Kepler (`X-D-40`), R5.
 *  - **Se aplica completa**: la suma de lo aplicado es el total de la nota y ninguna factura recibe más que su saldo
 *    (D6). Lo que no cabe se reparte con `repartirNota` a la siguiente factura abierta (D5); si aun así sobra, la
 *    nota espera. Kepler casi nunca deja una nota sin aplicar: 3 de 1,425 en la `00` en 2026.
 */

/** `kdm1.c4` / `kdxf.c4` / `kdm5.c4` de la nota de crédito. */
export const TIPO_NOTA = 55;
/** `kdm1.c31` en las 380 de 380. */
export const FORMA_NOTA = 'Not';
/** La póliza de la nota: tipo `D` en 499 de 499 (el pago es `E`). */
export const TIPO_POLIZA_NOTA = 'D';
/** IVA acreditable: abono en 2 de 2 notas con IVA medidas (agosto–diciembre). */
export const CUENTA_IVA_ACREDITABLE = '122-001';
/** IEPS acreditable, hermana de `122-001`: abono en la forma A (281 pólizas). */
export const CUENTA_IEPS_ACREDITABLE = '122-002';
/** La contrapartida de la nota: abono por el total menos impuestos en las dos formas. */
export const CUENTA_CONTRAPARTIDA_NOTA = '513';
/** `kdm1.c11`, `kdxe.c16` y `kdm5.c14` son `varchar(20)`. */
export const LARGO_REFERENCIA = 20;
/** `kdm1.c24` es `varchar(60)`. */
export const LARGO_OBSERVACIONES_NOTA = 60;
/** Las únicas facturas a las que se aplica una nota medida: compra `20-1` (378 de 380) y gasto `10-1` (2). */
export const FACTURAS_QUE_ACEPTAN_NOTA: readonly string[] = ['20-1', '10-1'];
/**
 * La forma A de la póliza, la que ContPAQi confirma, tiene firma propia (agosto–diciembre, 213 pólizas, 962 renglones):
 * `c9 = 0` en 962 de 962 (la B y el pago lo traen igual a `c5`), `c23` vacío y `c40 = '0'` (la B al revés), y la
 * fecha es la de CAPTURA, `kdm1.c68` (213 de 213; la B usa la del documento). No se sabe qué significan `c9`, `c23` ni
 * `c40`: se escriben como los trae esa forma.
 */
export const POLIZA_FORMA_A = Object.freeze({ c9: 0, c23: '', c40: '0' });
/** Las fechas de `kdxg` que sube la nota: `c4` y `c6`, no `c7` (la del último pago). Medido 2026-12-13. */
export const FECHAS_KDXG_NOTA: readonly string[] = Object.freeze(['c4', 'c6']);

const UUID_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;
const UUID_EN_TEXTO = /UUID\s+([0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12})/i;
const CENTAVO = 0.005;
const cent = (v: number): number => Math.round(v * 100);
const r2 = (v: number): number => cent(v) / 100;

/** La nota como la timbró el proveedor: sale de `fiscal.cfdis` (recibidas, tipo `E`) y de su XML. */
export interface NotaDelSat {
  uuid: string;
  /** RFC del emisor (el proveedor). Gana sobre el de Kepler (`[PGP.31]`). */
  rfcEmisor: string;
  serie: string | null;
  folio: string | null;
  /** `TipoRelacion` del `CfdiRelacionados`: `01` nota de crédito, `03` devolución, … */
  tipoRelacion: string;
  /** Vigente en el SAT. Una nota cancelada no se aplica. */
  vigente: boolean;
  moneda: string;
  /** Con impuestos, como `kdm1.c16`. */
  total: number;
  /** IVA y IEPS trasladados del XML. */
  iva: number;
  ieps: number;
}

/** Una factura a la que la nota se aplica, con lo que Kepler tiene HOY de ella (lo lee el adapter en vivo). */
export interface FacturaANotar {
  /** `kdxe.c1`: el almacén. */
  almacen: string;
  /** `kdxe.c4` / `c5` / `c6` de la factura (`c3 = 'A'`). */
  tipo: number;
  subtipo: number;
  folio: string;
  /** `kdxe.c20`: el saldo vivo. */
  saldo: number;
  /** `kdxe.c16`: la referencia de la factura, que la nota repite en `kdm5.c14`. */
  referencia: string;
  /** Lo que esta nota le aplica. */
  aplicado: number;
  /**
   * `kdxe.c7`, `YYYY-MM-DD`: la fecha de la factura. La aplicación (`kdxf.c3`) lleva la MAYOR entre ella y la de la nota
   * (565 de 565 en la `00`; 22 son de una factura posterior a su nota, medido 2026-12-13). El adapter siempre la pasa;
   * sin ella, la de la nota.
   */
  fecha?: string | null;
}

export interface NotaKeplerEntrada {
  /** El servidor (`md_NN`). */
  sucursal: string;
  /** `YYYY-MM-DD`: la fecha del documento (`kdm1.c9`), la de `fechaDeLaNota` (D4). */
  fecha: string;
  /** `YYYY-MM-DD` y `HH:MM`, México: cuándo la escribe la Suite (`kdm1.c68` / `c69`). */
  capturado: string;
  hora: string;
  /** `kdm1.c12`: lo elige la persona que aprueba (D1); el SAT no lo dice. Sólo 118 de 380 llevan el de su factura. */
  concepto: string;
  nota: NotaDelSat;
  proveedor: ProveedorKepler;
  facturas: FacturaANotar[];
  /** D5: el folio de Kepler de la factura que la nota relaciona, si se aplica a otra. Va en las observaciones. */
  facturaOriginal?: string | null;
}

type Valor = string | number;

export interface PlanNotaKepler {
  tipo: typeof TIPO_NOTA;
  /** Columnas que se pisan en el clon de la `X-D-55` plantilla (el folio `c6` lo pone el adapter). */
  kdm1: Record<string, Valor>;
  /** Columnas que se pisan en el clon de su renglón `kdxe` (sin `c6`). */
  kdxe: Record<string, Valor>;
  /** Las aplicaciones `kdxf`, completas salvo `c6` (el folio de la nota). */
  kdxf: Record<string, Valor>[];
  /** Cuánto baja el saldo (`kdxe.c20`) de cada factura. El adapter exige `c20 >= menos` en el mismo UPDATE. */
  saldos: { almacen: string; acreedor: string; tipo: number; subtipo: number; folio: string; menos: number }[];
  /** Un renglón `kdm5` por factura, completos salvo `c6`. */
  kdm5: Record<string, Valor>[];
  /** La póliza D, forma A. Cuadra por construcción: cargos = abonos = total. */
  poliza: PolizaKepler;
  /**
   * Lo que la nota suma a los acumulados (medido, ver arriba). `anio`/`mes` son los de la póliza (`kdc126`); el abono
   * del acreedor va en el mes de la FECHA DEL DOCUMENTO (`kdxg`), que el armador obliga a ser el mismo.
   */
  acumulados: {
    anio: number; mes: number; acreedor: string; abonoAcreedor: number;
    /** Por fila de `kdc126`: la cuenta y, si es subcuenta, su mayor (`movimientosKdc126`). */
    cuentas: MovimientoCuenta[];
    /** `kdxg`: la columna del abono del mes del documento y las fechas que sube la nota. */
    kdxg: { columna: string; fecha: string; fechas: readonly string[] };
  };
  /** Lo que el ensayo le tiene que mostrar a la persona antes de escribir: lo que no está medido. */
  avisos: string[];
}

export type ResultadoNota = { ok: true; plan: PlanNotaKepler } | { ok: false; motivos: string[] };

/**
 * La referencia de la nota (`kdm1.c11`): la serie y el folio del SAT, en 20 letras. Si no caben, el folio solo; si
 * tampoco, sus últimas 20 (el final del folio es lo que distingue una nota de la siguiente).
 */
export function referenciaDeNota(serie: string | null | undefined, folio: string | null | undefined): string {
  const s = (serie ?? '').trim(), f = (folio ?? '').trim();
  const junta = `${s}${f}`;
  if (junta.length <= LARGO_REFERENCIA) return junta;
  return f.length <= LARGO_REFERENCIA ? f : f.slice(-LARGO_REFERENCIA);
}

/** Las observaciones (`kdm1.c24`): `UUID <uuid>` (41 letras) y, si se aplica a otra factura (D5), ` FAC <folio>`. */
export function observacionesDeNota(uuid: string, facturaOriginal?: string | null): string {
  const base = `UUID ${uuid.trim().toUpperCase()}`;
  const fac = (facturaOriginal ?? '').trim();
  return (fac ? `${base} FAC ${fac}` : base).slice(0, LARGO_OBSERVACIONES_NOTA);
}

/** El UUID que una nota de la Suite lleva en sus observaciones, o `null`. Es la llave de la idempotencia. */
export function uuidDeObservaciones(c24: string | null | undefined): string | null {
  const m = UUID_EN_TEXTO.exec(c24 ?? '');
  return m ? m[1].toUpperCase() : null;
}

/**
 * D4: la fecha del documento es la del timbrado si su periodo sigue abierto en Kepler; si no, la de hoy. Una
 * fecha de timbrado futura o un periodo desconocido (`null`) dan hoy: hoy siempre se puede escribir.
 * Medido: las personas ya ponen la fecha de la nota (`c9` es la de captura sólo en 117 de 380).
 *
 * ⚠️ «Abierto» es, además, **el mes de hoy**: la póliza de la forma A lleva la fecha de captura, y en las 213 medidas
 * el documento y su póliza caen en el mismo mes. Una nota timbrada el mes pasado lleva la fecha de hoy aunque ese
 * mes siga abierto: si no, la Suite escribiría una nota con su póliza en otro mes, algo que ninguna persona hizo.
 */
export function fechaDeLaNota(timbrado: string, hoy: string, primerDiaAbierto: string | null): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(timbrado ?? '') || !primerDiaAbierto) return hoy;
  if (timbrado > hoy || timbrado.slice(0, 7) !== hoy.slice(0, 7)) return hoy;
  return timbrado >= primerDiaAbierto ? timbrado : hoy;
}

/**
 * D6 y D5: reparte el total de la nota sobre las facturas EN EL ORDEN DADO (la que la nota relaciona primero y luego
 * las abiertas del mismo proveedor en la misma sucursal), cada una hasta su saldo. A centavos. Lo que no cabe es el
 * `sobrante`: con sobrante, la nota no se escribe (nunca se sobreaplica).
 */
export function repartirNota<F extends { saldo: number }>(total: number, facturas: F[]): { aplicaciones: (F & { aplicado: number })[]; sobrante: number } {
  let resto = cent(total);
  const aplicaciones: (F & { aplicado: number })[] = [];
  for (const f of facturas) {
    if (resto <= 0) break;
    const a = Math.min(resto, Math.max(0, cent(f.saldo)));
    if (a > 0) { aplicaciones.push({ ...f, aplicado: a / 100 }); resto -= a; }
  }
  return { aplicaciones, sobrante: resto / 100 };
}

/** Arma la nota o dice, con todas sus letras, por qué no se puede. Fail-closed: un motivo basta. */
export function armarNotaKepler(e: NotaKeplerEntrada): ResultadoNota {
  const motivos: string[] = [];
  const prov = e.proveedor;
  const n = e.nota;

  if (!/^\d{2}$/.test(e.sucursal)) motivos.push(`Sucursal Kepler inválida «${e.sucursal}»`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha)) motivos.push(`Fecha inválida «${e.fecha}»`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.capturado)) motivos.push(`Fecha de captura inválida «${e.capturado}»`);
  if (!/^\d{2}:\d{2}$/.test(e.hora)) motivos.push(`Hora inválida «${e.hora}»`);
  if (e.fecha.slice(0, 7) !== e.capturado.slice(0, 7)) motivos.push(`La nota lleva fecha ${e.fecha} y se captura en ${e.capturado}: su póliza (forma A, fecha de captura) quedaría en otro mes; usa la fecha de hoy (fechaDeLaNota)`);
  if (!/^C/.test(prov.codigo ?? '')) motivos.push(`El acreedor ${prov.codigo || '(vacío)'} no es un proveedor de compra (C…): las notas medidas son de proveedores`);

  // La nota del SAT.
  if (!UUID_RE.test((n.uuid ?? '').trim())) motivos.push(`El UUID de la nota no es válido («${n.uuid}»)`);
  if (!n.vigente) motivos.push('La nota está cancelada en el SAT: no se aplica');
  if ((n.tipoRelacion ?? '').trim() !== '01') {
    motivos.push((n.tipoRelacion ?? '').trim() === '03'
      ? 'Es una devolución (relación 03): en Kepler es una X-D-40 y se liga a mano (R5), no una X-D-55'
      : `La relación del CFDI es «${n.tipoRelacion || '(vacía)'}»: sólo se escribe la nota de crédito (01)`);
  }
  if ((n.moneda ?? '').trim().toUpperCase() !== 'MXN') motivos.push(`La nota es en ${n.moneda || '(sin moneda)'}: no se midió cómo captura Kepler una nota en otra moneda`);
  const rfcSat = (n.rfcEmisor ?? '').trim().toUpperCase(), rfcKepler = (prov.rfc ?? '').trim().toUpperCase();
  if (!rfcSat) motivos.push('La nota no trae el RFC del emisor');
  else if (rfcKepler && rfcKepler !== rfcSat) motivos.push(`El acreedor ${prov.codigo} tiene en Kepler el RFC ${rfcKepler} y la nota es de ${rfcSat}`);
  const total = r2(n.total), iva = r2(n.iva), ieps = r2(n.ieps);
  if (!(total > 0)) motivos.push(`El total de la nota no es positivo (${n.total})`);
  if (iva < 0 || ieps < 0) motivos.push('El IVA o el IEPS de la nota es negativo');
  else if (total > 0 && cent(iva) + cent(ieps) >= cent(total)) motivos.push(`Los impuestos de la nota (${(iva + ieps).toFixed(2)}) no caben en su total (${total.toFixed(2)})`);

  const concepto = (e.concepto ?? '').trim();
  if (!concepto) motivos.push('Sin concepto (kdm1.c12): la persona que aprueba lo elige; el SAT no lo dice');

  // Las facturas.
  if (!e.facturas.length) motivos.push('La nota no se aplica a ninguna factura');
  const vistas = new Set<string>();
  for (const f of e.facturas) {
    const id = `${f.tipo}-${f.subtipo}-${f.folio}`;
    if (vistas.has(`${f.almacen}|${id}`)) motivos.push(`La factura ${id} viene dos veces`);
    vistas.add(`${f.almacen}|${id}`);
    if (!FACTURAS_QUE_ACEPTAN_NOTA.includes(`${f.tipo}-${f.subtipo}`)) motivos.push(`${id} no es una factura de compra (20-1) ni de gasto (10-1)`);
    if (f.almacen !== e.sucursal) motivos.push(`La factura ${id} es del almacén ${f.almacen} y la nota se escribe en el servidor ${e.sucursal}`);
    if (!(f.aplicado > 0)) motivos.push(`La factura ${id} no recibe nada de esta nota`);
    if (f.aplicado > f.saldo + CENTAVO) motivos.push(`La factura ${id} debe ${f.saldo.toFixed(2)} en Kepler y la nota le aplica ${f.aplicado.toFixed(2)} (D6: hasta el saldo)`);
  }
  const suma = e.facturas.reduce((s, f) => s + cent(f.aplicado), 0);
  if (total > 0 && suma !== cent(total)) motivos.push(`Lo aplicado (${(suma / 100).toFixed(2)}) no es el total de la nota (${total.toFixed(2)}): lo que no cabe espera (D5)`);

  if (motivos.length) return { ok: false, motivos };

  const referencia = referenciaDeNota(n.serie, n.folio);
  // La póliza: el nombre del acreedor en 40 letras (`[PGP.179]`) y la referencia de la nota en cada renglón (707 de
  // 718). Si la nota va sin referencia, el cargo `201` lleva la de su factura y los abonos van vacíos (las 25 sin
  // referencia de la forma A).
  const asiento = (c10: number, c3: string, c4: 'C' | 'A', monto: number, c7: string): Record<string, Valor> =>
    ({ c10, c3, c4, c5: monto, c6: prov.nombre.slice(0, LARGO_NOMBRE_POLIZA), c7, c14: e.sucursal, ...POLIZA_FORMA_A });
  const abonos: [string, number][] = [
    [CUENTA_IVA_ACREDITABLE, iva],
    [CUENTA_IEPS_ACREDITABLE, ieps],
    [CUENTA_CONTRAPARTIDA_NOTA, (cent(total) - cent(iva) - cent(ieps)) / 100],
  ];
  const cargos = e.facturas.map((f, i) => asiento(i + 1, CUENTA_PROVEEDORES, 'C', r2(f.aplicado), referencia || (f.referencia ?? '').trim()));
  const poliza: PolizaKepler = {
    tipo: TIPO_POLIZA_NOTA, fecha: e.capturado,
    renglones: [
      ...cargos,
      ...abonos.filter(([, m]) => m > 0).map(([cuenta, m], i) => asiento(cargos.length + i + 1, cuenta, 'A', m, referencia)),
    ],
  };

  const avisos: string[] = [];
  if (ieps === 0) avisos.push('Nota sin IEPS: ninguna de las capturadas en forma A lo es; las cuentas son las de las 114 sin IEPS de la forma B');
  if (iva > 0) avisos.push('Nota con IVA: sólo 2 notas medidas lo traen (abono a 122-001); las personas capturan el IVA en cero');

  return {
    ok: true,
    plan: {
      tipo: TIPO_NOTA,
      kdm1: {
        c9: e.fecha, c68: e.capturado, c69: e.hora, c67: CAPTURISTA_SUITE,
        c10: prov.codigo, c22: rfcSat, c32: prov.nombre,
        c33: prov.domicilio[0], c34: prov.domicilio[1], c35: prov.domicilio[2],
        c11: referencia, c12: concepto, c48: '',
        c16: total, c42: total, c14: iva, c15: ieps, c43: 'N', c45: '', c31: FORMA_NOTA,
        ...(prov.dias == null ? {} : { c17: prov.dias }),
        // `c81` y `c84` van VACÍOS (son texto) en 385 de 385: el ensayo en la copia (2026-12-13) lo encontró, el armador
        // escribía 0 y la comparación contra las 380 leía «» como cero. `c82` es el IVA sin redondear en las 2 notas con
        // IVA («0» en las otras 383).
        c81: '', c82: Math.round(n.iva * 1e10) / 1e10, c84: '', c85: '', c86: '',
        // `c25` y `c26` son el 2º y el 3er renglón de observaciones, texto libre de quien captura (vacíos en 358 y 379 de
        // 385): la Suite no hereda el de la plantilla (el ensayo copiaba «unchdark F:1131» de la plantilla).
        c25: '', c26: '',
        c24: observacionesDeNota(n.uuid, e.facturaOriginal),
      },
      kdxe: {
        c2: prov.codigo, c7: e.fecha, c11: total, c17: total, c13: iva, c14: ieps, c16: referencia, c18: concepto, c20: 0, c22: '',
        // `kdxe.c9` lleva los días de crédito, igual que `kdm1.c17`, en 385 de 385 (el ensayo copiaba los de la plantilla).
        ...(prov.dias == null ? {} : { c9: prov.dias }),
      },
      kdxf: e.facturas.map((f) => ({
        c1: e.sucursal, c2: prov.codigo, c3: /^\d{4}-\d{2}-\d{2}$/.test(f.fecha ?? '') && (f.fecha as string) > e.fecha ? (f.fecha as string) : e.fecha, c4: TIPO_NOTA, c5: 1,
        c7: f.tipo, c8: f.subtipo, c9: f.folio, c10: r2(f.aplicado), c11: r2(f.aplicado),
      })),
      saldos: e.facturas.map((f) => ({ almacen: f.almacen, acreedor: prov.codigo, tipo: f.tipo, subtipo: f.subtipo, folio: f.folio, menos: r2(f.aplicado) })),
      kdm5: e.facturas.map((f, i) => ({
        c1: e.sucursal, c2: 'X', c3: 'D', c4: TIPO_NOTA, c5: 1, c7: i + 1,
        c8: 'A', c9: f.tipo, c10: f.subtipo, c11: f.folio, c12: r2(f.aplicado), c13: r2(f.aplicado), c14: (f.referencia ?? '').trim(),
      })),
      poliza,
      acumulados: {
        anio: Number(poliza.fecha.slice(0, 4)), mes: Number(poliza.fecha.slice(5, 7)),
        acreedor: prov.codigo, abonoAcreedor: total, cuentas: movimientosKdc126(poliza),
        kdxg: { columna: columnaAbonoKdxg(Number(e.fecha.slice(5, 7))), fecha: e.fecha, fechas: FECHAS_KDXG_NOTA },
      },
      avisos,
    },
  };
}
