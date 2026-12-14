import { ivaProporcional } from '../../payment-calendar/kepler-pago/pago-kepler.armador';
import type { PolizaKepler } from '../../shared/kepler-contable';

/**
 * `[CB.62]` — **Las comisiones de la terminal, de la descarga del banco al idioma de Kepler, sin tocar Kepler.**
 *
 * Plan: [`FASE_CB_CONCILIACION_BANCARIA.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_CONCILIACION_BANCARIA.md)
 * §9. Capa C1: funciones puras. Quien escribe (C2) lee lo vivo —la plantilla, el depósito en Kepler— y le
 * pasa aquí los datos; esto devuelve QUÉ documentos van o POR QUÉ no.
 *
 * ── Lo que Finanzas captura hoy a mano (medido en `kepler_ods`, octubre 2026) ─────────────────────────
 * Por cada sucursal, banco y **día de venta**:
 *   · una solicitud `X-A-15` y su gasto `X-A-10` (`c37/c38/c39` → la solicitud), con un renglón `kdm6` por
 *     COMISIÓN (`611-003`, concepto `199`) y el IVA de todas en la cabecera (`c14`); `c16` = total con IVA;
 *   · un pago `X-D-26` por CADA cargo del banco —la comisión y su IVA, aparte— aplicado a ese gasto, con la
 *     fecha y la cuenta del cargo, y su IVA proporcional (`c81`/`c82`, la misma regla que el pago a proveedor).
 * 273 gastos en octubre: 257 con una sola fecha de cargo, 265 pagados al centavo por sus pagos. Los 1,408 pagos
 * casan 1,357 con un cargo del banco (misma cuenta, importe exacto, ±3 días); placebo contra otra cuenta: 40.
 *
 * ⭐ El gasto va por DÍA DE VENTA, no por día de cargo: los cargos del lunes se reparten en los gastos de
 * viernes, sábado y domingo. El banco no dice el día; lo dice el depósito al que pertenece la comisión (el
 * renglón anterior de la misma terminal), que la sucursal captura en Kepler como `U-A-5` con «VTA DEL 02-11-26».
 *
 * ⛔ Fuera de este armador (se declaran, no se adivinan):
 *  - las cuotas fijas sin depósito (renta de terminal, cuota de afiliación de Santander): otra forma de gasto;
 *  - el cargo cuya terminal no tiene depósito abierto en la descarga: queda «huérfano», por revisar;
 *  - los ACUMULADOS que Kepler mueve además (`kdxg` del acreedor, `kdc126` por cuenta, `kdcn26` por centro de
 *    costo) y los números de folio y de póliza: los resuelve C2, y la lista se cierra con una captura real
 *    (foto de contadores antes y después). La póliza, `kdxe` y `kdxf` sí están aquí, medidos en el ODS.
 */

/** Quién capturó (`kdm1.c67`): la Suite, como en el pago a proveedor. */
export const CAPTURISTA_SUITE = 'SUITE';
/** El renglón del gasto, igual en las 9 sucursales (734 de 734 renglones de octubre). */
export const CUENTA_COMISION = '611-003';
export const TEXTO_COMISION = 'COMISIONES BANCARIAS POR VENTA';
export const CONCEPTO_GASTO_COMISION = '199';
/** El IVA del gasto en la póliza (272 de 272 gastos de octubre). */
export const CUENTA_IVA_ACREDITABLE = '122-001';

export type TipoCargo = 'comision' | 'iva';

/** Un renglón de la descarga del banco (`finance.bank_statement_lines`). */
export interface RenglonDescarga {
  id: string;
  /** `finance.bank_accounts.account_label` = `kdm1.c45` del pago en Kepler. */
  cuenta: string;
  /** `YYYY-MM-DD`. */
  fecha: string;
  /** El orden cronológico del lector (`seq`). */
  seq: number;
  concepto: string;
  entra: number;
  sale: number;
}

/** La tarjeta que identifica el bloque: la terminal y la clase de venta. */
export interface Tarjeta { terminal: string; clase: string }

// BBVA: el depósito dice `/145096809` y su comisión `/175096809`: la terminal es lo que sigue a los 2 primeros.
const BBVA_CLASE: [RegExp, string][] = [[/CREDITO/, 'CREDITO'], [/DEBITO/, 'DEBITO'], [/TDC INTER/, 'INTER'], [/NAL\.? AMEX/, 'AMEX_NAL'], [/INTL\.? AMEX/, 'AMEX_INTL']];
const BBVA_DEPOSITO = /^VENTAS? (CREDITO|DEBITO|TDC INTER|NAL\.? AMEX|INTL\.? AMEX)\/\d{2}(\d{5,})/;
const BBVA_COMISION = /^(APLI TASA DE DES (CREDITO|DEBITO)|COM\.? VTAS? TDC INTER|COM\.? VTA\.? (NAL|INTL)\.? AMEX)\/\d{2}(\d{5,})/;
const BBVA_IVA = /^IVA (TASA DE DESC (CREDITO|DEBITO)|COM\.? VTAS? TDC INTER|COM\.? VTA\.? (NAL|INTL)\.? AMEX)\/\d{2}(\d{5,})/;
// Banorte: la afiliación con su letra (C crédito, D débito) va pegada en los tres renglones del bloque.
const BTE_COMISION = /^COMISION (\d{6,}[CD])APLICACION DE TASAS/;
const BTE_IVA = /^I\.?\s?V\.?\s?A\.? COMISION (\d{6,}[CD])\b/;
const BTE_DEPOSITO = /\b(\d{8}[CD])\s*$/;

const claseBbva = (s: string): string => BBVA_CLASE.find(([re]) => re.test(s))?.[1] ?? 'OTRA';
const limpio = (s: string): string => String(s ?? '').trim().toUpperCase().replace(/\s+/g, ' ');

/** La comisión o el IVA de una venta con tarjeta, con su terminal. `null` si el renglón no es eso. */
export function cargoDeTarjeta(r: Pick<RenglonDescarga, 'concepto' | 'entra' | 'sale'>): (Tarjeta & { tipo: TipoCargo }) | null {
  if (!(r.sale > 0) || r.entra > 0) return null;
  const c = limpio(r.concepto);
  let m = BBVA_IVA.exec(c);
  if (m) return { tipo: 'iva', terminal: m[4], clase: claseBbva(m[1]) };
  m = BBVA_COMISION.exec(c);
  if (m) return { tipo: 'comision', terminal: m[4], clase: claseBbva(m[1]) };
  m = BTE_IVA.exec(c);
  if (m) return { tipo: 'iva', terminal: m[1], clase: 'BTE' };
  m = BTE_COMISION.exec(c);
  if (m) return { tipo: 'comision', terminal: m[1], clase: 'BTE' };
  return null;
}

/** El depósito de la venta con tarjeta, con su terminal. `null` si el renglón no es eso. */
export function depositoDeTarjeta(r: Pick<RenglonDescarga, 'concepto' | 'entra' | 'sale'>): Tarjeta | null {
  if (!(r.entra > 0) || r.sale > 0) return null;
  const c = limpio(r.concepto);
  const m = BBVA_DEPOSITO.exec(c);
  if (m) return { terminal: m[2], clase: claseBbva(m[1]) };
  const b = BTE_DEPOSITO.exec(c);
  if (b && !/^(COMISION|IVA|I\.V\.A)/.test(c)) return { terminal: b[1], clase: 'BTE' };
  return null;
}

export interface CargoTarjeta {
  id: string;
  cuenta: string;
  fecha: string;
  seq: number;
  importe: number;
  tipo: TipoCargo;
}

export interface BloqueTarjeta {
  /** El depósito que abre el bloque: el que la sucursal captura en Kepler (`U-A-5`). */
  deposito: { id: string; cuenta: string; fecha: string; importe: number; terminal: string; clase: string };
  cargos: CargoTarjeta[];
}

export interface Bloques {
  bloques: BloqueTarjeta[];
  /** Cargos de tarjeta sin depósito abierto de su terminal antes de ellos, en la misma cuenta y día. */
  huerfanos: CargoTarjeta[];
}

/**
 * Parte la descarga en bloques «depósito → su comisión → su IVA». Medido en la descarga de BBVA 4885 y
 * Banorte 7744 (31-oct al 3-nov): los tres renglones van seguidos y el depósito primero. Un bloque no recibe
 * dos comisiones ni dos IVA: el segundo abre la duda y va a huérfanos, no se suma al de otro día.
 */
export function bloquesDeTarjeta(renglones: readonly RenglonDescarga[]): Bloques {
  const orden = [...renglones].sort((a, b) => (a.cuenta < b.cuenta ? -1 : a.cuenta > b.cuenta ? 1 : a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.seq - b.seq));
  const bloques: BloqueTarjeta[] = [];
  const huerfanos: CargoTarjeta[] = [];
  const abierto = new Map<string, BloqueTarjeta>();
  let dia = '';
  for (const r of orden) {
    if (`${r.cuenta}|${r.fecha}` !== dia) { abierto.clear(); dia = `${r.cuenta}|${r.fecha}`; }
    const d = depositoDeTarjeta(r);
    if (d) {
      const b: BloqueTarjeta = { deposito: { id: r.id, cuenta: r.cuenta, fecha: r.fecha, importe: r.entra, ...d }, cargos: [] };
      bloques.push(b);
      abierto.set(`${d.terminal}|${d.clase}`, b);
      continue;
    }
    const c = cargoDeTarjeta(r);
    if (!c) continue;
    const cargo: CargoTarjeta = { id: r.id, cuenta: r.cuenta, fecha: r.fecha, seq: r.seq, importe: r.sale, tipo: c.tipo };
    const b = abierto.get(`${c.terminal}|${c.clase}`);
    if (!b || b.cargos.some((x) => x.tipo === c.tipo)) { huerfanos.push(cargo); continue; }
    b.cargos.push(cargo);
  }
  return { bloques, huerfanos };
}

/**
 * El día de venta, del texto con que la sucursal capturó el depósito en Kepler (`U-A-5.c12`): «VTA DEL
 * 02-11-26», «VENTA DEL 30-10-26 EN TERMINAL», «VTA 31-10-26», «01/10/2026». Sólo se acepta un día ANTERIOR
 * al del banco y a no más de 7 días: lo demás es un dedazo y se devuelve `null` (por revisar). Medido en la
 * sombra del 3-nov: los dos depósitos que decían «VENTAS 3/11/2026» —el mismo día que el banco los abonó— los
 * puso Finanzas en el gasto del 1-nov y del 31-oct; la terminal liquida al día siguiente.
 */
export function diaDeVentaDelTexto(texto: string | null | undefined, fechaBanco: string): string | null {
  const s = String(texto ?? '');
  const banco = Date.parse(`${fechaBanco}T00:00:00Z`);
  if (!Number.isFinite(banco)) return null;
  const anioBanco = Number(fechaBanco.slice(0, 4));
  const candidatos: string[] = [];
  const arma = (d: string, m: string, a: number): number => candidatos.push(`${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`);
  // `[CB.62.33]` `dd/mm/aaaa`, `dd-mm-aa` y los dos accidentes medidos el 2026-12-04 entre los 35 depósitos cuyo
  // texto no se leía: el año tecleado de tres dígitos («VENTAS 3/11/026») y el concepto que el ODS corta a la
  // mitad del año («DEPOSITO TARJETAS BBVA 4176 M.A VTA 11/11/202»). Los dos dan DOS candidatos y decide la
  // ventana — lo que se afloja es el FORMATO, no el criterio.
  //
  // ⛔ La ventana sigue siendo de 1 a 7 días, a propósito. Un texto que nombra **el mismo día** del abono es un
  // dedazo (la terminal liquida al día siguiente) y ya tenía su prueba; aceptarlo habría fechado el gasto con
  // un día de venta que el propio proyecto midió como falso. Esos bloques se escriben igual, por el camino de
  // abajo y con la fecha del cargo, que no afirma de qué día fue la venta.
  for (const m of s.matchAll(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?!\d)/g)) {
    if (m[3].length === 4) arma(m[1], m[2], Number(m[3]));
    else if (m[3].length === 2) arma(m[1], m[2], 2000 + Number(m[3]));
    else { arma(m[1], m[2], 2000 + (Number(m[3]) % 100)); arma(m[1], m[2], anioBanco); }
  }
  // `dd/mm` sin año («BAUCHER 06/11»): el año lo pone el depósito, y el anterior para el cruce de enero.
  for (const m of s.matchAll(/(?:^|[^\d/.-])(\d{1,2})[-/.](\d{1,2})(?![-/.\d])/g)) {
    arma(m[1], m[2], anioBanco);
    arma(m[1], m[2], anioBanco - 1);
  }
  for (const dia of candidatos) {
    const t = Date.parse(`${dia}T00:00:00Z`);
    if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== dia) continue;
    const dias = (banco - t) / 86_400_000;
    if (dias >= 1 && dias <= 7) return dia;
  }
  return null;
}

/**
 * Lo que Kepler ya tiene de esa sucursal y banco, de su último gasto de comisiones capturado a mano. Lo lee
 * C2 en vivo; aquí no se inventa ninguno de estos valores.
 */
export interface PlantillaComisiones {
  /** `kdm1.c10`: el banco como acreedor (`GB004` BBVA…). */
  acreedor: string;
  /** `kdm1.c32`–`c35`: nombre y domicilio, como los trae su último pago. */
  nombre: string;
  domicilio: [string, string, string];
  /** `kdm1.c11` de la solicitud y el gasto. */
  referenciaGasto: string;
  /** `kdm1.c30`. */
  areaGasto: string;
  /** `kdm6.c13` (proyecto) y `c16` (departamento de la sucursal: `1-02-32-00` en Madero). */
  proyecto: string;
  departamento: string;
  /** `kdm1.c12` del pago (catálogo `kdxv`). */
  conceptoPago: string;
  /** `kdm1.c48` del pago: la sucursal en texto. */
  sucursalTexto: string;
  /** Para el texto de la cabecera (`c24`). */
  sucursalNombre: string;
  /**
   * El abono del acreedor en la póliza del gasto, como lo trae su último gasto: `201` en las sucursales de TPV;
   * CEDIS asienta sus cuotas de banco a `203` (acreedores diversos) y `702-002`, fuera de este armador.
   */
  cuentaAcreedor: string;
}

export interface GrupoComisiones {
  /** El servidor (`md_NN`) donde se captura: la sucursal del depósito en Kepler. */
  sucursal: string;
  /** `YYYY-MM-DD`: el día de venta. */
  diaVenta: string;
  /** `kdm1.c10`: el banco como acreedor. La sucursal 08 lleva un gasto de BBVA y otro de Banorte el mismo día. */
  acreedor: string;
  /** Los cargos de todos los bloques de ese día (comisiones e IVA), en el orden del banco. */
  cargos: CargoTarjeta[];
  /** `[CB.62.33]` Con qué se supo la fecha: el depósito de la sucursal (día de venta) o su terminal (día del cargo). */
  origen: OrigenDelDia;
}

type Valor = string | number;

/**
 * La póliza `kdc2AAMM` vive en `shared/kepler-contable.ts` (un modelo para el pago a proveedor y las comisiones).
 * Medido en octubre: los 1,408 pagos traen UNA póliza `E` de dos renglones (cargo 201, abono 102, su fecha y su
 * referencia en `c7`); 272 de 273 gastos traen UNA póliza `D` con su fecha y referencia, el IVA en 122-001 (272 de
 * 272) y un 611-003 por renglón. La solicitud no hace póliza.
 */
export type { PolizaKepler };

export interface PlanComisionesKepler {
  /** La solicitud `X-A-15`: cabecera y renglones (`c6` folio lo pone C2, `MAX+1`). */
  solicitud: { kdm1: Record<string, Valor>; kdm6: Record<string, Valor>[] };
  /** El gasto `X-A-10`: igual a la solicitud y apuntándola (`c39` = folio de la solicitud, lo pone C2). */
  gasto: { kdm1: Record<string, Valor>; kdm6: Record<string, Valor>[]; kdxe: Record<string, Valor>; poliza: PolizaKepler };
  /**
   * Un `X-D-26` por cargo del banco, aplicado al gasto (`kdxf`: C2 pone `c6`, el folio del pago, y `c9`, el del
   * gasto). Como todos se escriben con el gasto, su saldo (`kdxe.c20`) queda en 0: el de los 7 gastos idénticos
   * de la sombra lo está.
   */
  pagos: { cargo: string; kdm1: Record<string, Valor>; kdxe: Record<string, Valor>; kdxf: Record<string, Valor>; poliza: PolizaKepler }[];
  total: number;
  iva: number;
}

export type ResultadoComisiones = { ok: true; plan: PlanComisionesKepler } | { ok: false; motivos: string[] };

const cent = (n: number): number => Math.round(Number(n) * 100);
const TASA_IVA = 0.16;
/**
 * Cuánto se aleja el IVA del banco del 16 % de SU comisión. Medido en 272 bloques de la descarga (1–10 nov):
 * BBVA, 260 de 261 al centavo exacto y uno a +1; Banorte, hasta ±4 centavos (calcula el IVA sobre otra base).
 * Un IVA faltante, por chico que sea, lo detecta antes la revisión del bloque (`revisarBloque`).
 */
export const HOLGURA_IVA_CENTAVOS = 5;

const ddmmaaaa = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Arma solicitud, gasto y pagos de un día de venta, o dice por qué no. Fail-closed: un motivo basta. */
export function armarComisionesKepler(g: GrupoComisiones, p: PlantillaComisiones): ResultadoComisiones {
  const motivos: string[] = [];
  if (!/^\d{2}$/.test(g.sucursal)) motivos.push(`Sucursal Kepler inválida «${g.sucursal}»`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(g.diaVenta)) motivos.push(`Día de venta inválido «${g.diaVenta}»`);
  if (p.acreedor !== g.acreedor) motivos.push(`La plantilla es del acreedor ${p.acreedor} y el día es de ${g.acreedor}`);
  if (!/^GB/.test(p.acreedor ?? '')) motivos.push(`El acreedor «${p.acreedor || '(vacío)'}» no es un banco (GB…)`);
  for (const k of ['proyecto', 'departamento', 'conceptoPago'] as const) {
    if (!String(p[k] ?? '').trim()) motivos.push(`La plantilla no trae ${k}: no se copia de otra sucursal`);
  }
  if (!['201', '203'].includes(String(p.cuentaAcreedor ?? '').trim())) motivos.push(`La cuenta del acreedor «${p.cuentaAcreedor || '(vacía)'}» no es 201 ni 203`);
  const comisiones = g.cargos.filter((c) => c.tipo === 'comision');
  if (!comisiones.length) motivos.push('El día no tiene comisiones: un IVA solo no hace gasto');
  for (const c of g.cargos) {
    if (!(c.importe > 0)) motivos.push(`El cargo ${c.id} no tiene importe positivo`);
    if (!String(c.cuenta ?? '').trim()) motivos.push(`El cargo ${c.id} no trae cuenta de tesorería`);
    if (g.diaVenta && c.fecha < g.diaVenta) motivos.push(`El cargo ${c.id} (${c.fecha}) es anterior al día de venta ${g.diaVenta}`);
  }
  const base = comisiones.reduce((s, c) => s + cent(c.importe), 0);
  const iva = g.cargos.filter((c) => c.tipo === 'iva').reduce((s, c) => s + cent(c.importe), 0);
  if (comisiones.length && Math.abs(iva - Math.round(base * TASA_IVA)) > HOLGURA_IVA_CENTAVOS * comisiones.length) {
    motivos.push(`El IVA del día (${(iva / 100).toFixed(2)}) no es el 16 % de las comisiones (${(base / 100).toFixed(2)}): falta o sobra un cargo`);
  }
  if (motivos.length) return { ok: false, motivos };

  const total = (base + iva) / 100;
  const ivaTotal = iva / 100;
  const cabecera: Record<string, Valor> = {
    c9: g.diaVenta, c18: g.diaVenta, c7: 'PESOS', c10: p.acreedor, c11: p.referenciaGasto, c14: ivaTotal, c16: total,
    // `[CB.62.33]` El comentario dice CON QUÉ se fechó: «VTA» sólo cuando el día salió del depósito de la
    // sucursal. Si lo decidió la terminal, la fecha es la del cargo en el banco y el documento dice «CARGO» —
    // nada afirma lo que no es, ni siquiera un comentario de 30 caracteres.
    c24: `COMISIONES ${p.sucursalNombre} ${g.origen === 'terminal' ? 'CARGO' : 'VTA'} ${ddmmaaaa(g.diaVenta)}`, c30: p.areaGasto, c32: p.nombre, c67: CAPTURISTA_SUITE,
  };
  const renglones = comisiones.map((c, i) => ({
    c7: i + 1, c8: CUENTA_COMISION, c9: TEXTO_COMISION, c10: 'C', c11: cent(c.importe) / 100,
    c12: CONCEPTO_GASTO_COMISION, c13: p.proyecto, c16: p.departamento,
  }));
  // La póliza repite el importe en `c5` y en `c9` (este con 4 decimales en Kepler).
  const asiento = (c3: string, c4: 'C' | 'A', importe: number, c6: string, c7: string, extra: Record<string, Valor> = {}): Record<string, Valor> =>
    ({ c3, c4, c5: importe, c9: importe, c6, c7, ...extra });
  const polizaGasto: PolizaKepler = {
    tipo: 'D', fecha: g.diaVenta,
    renglones: [
      asiento(p.cuentaAcreedor.trim(), 'A', total, p.nombre, p.referenciaGasto),
      ...(iva > 0 ? [asiento(CUENTA_IVA_ACREDITABLE, 'C', ivaTotal, p.nombre, p.referenciaGasto)] : []),
      ...renglones.map((r) => asiento(CUENTA_COMISION, 'C', Number(r.c11), TEXTO_COMISION, p.referenciaGasto, { c13: p.departamento, c20: CONCEPTO_GASTO_COMISION, c21: p.proyecto })),
    ].map((r, i) => ({ c10: i + 1, ...r })),
  };
  const pagos = g.cargos.map((c) => {
    const importe = cent(c.importe) / 100;
    const ref = c.tipo === 'iva' ? 'IVA' : 'COMISIONES';
    const { c81, c82 } = ivaProporcional([{ aplicado: importe, iva: ivaTotal, ieps: 0, total }]);
    return {
      cargo: c.id,
      kdm1: {
        c9: c.fecha, c7: 'PESOS', c10: p.acreedor, c11: ref, c12: p.conceptoPago,
        c16: importe, c42: importe, c43: 'N', c31: 'Tra', c45: c.cuenta, c48: p.sucursalTexto,
        c32: p.nombre, c33: p.domicilio[0], c34: p.domicilio[1], c35: p.domicilio[2], c67: CAPTURISTA_SUITE, c81, c82,
      } as Record<string, Valor>,
      kdxe: { c2: p.acreedor, c3: 'D', c4: 26, c5: 1, c7: c.fecha, c8: 'PESOS', c11: importe, c16: ref, c17: importe, c18: p.conceptoPago, c20: 0, c22: c.cuenta, c28: 'X', c29: 'C' } as Record<string, Valor>,
      kdxf: { c1: g.sucursal, c2: p.acreedor, c3: c.fecha, c4: 26, c5: 1, c7: 10, c8: 1, c10: importe, c11: importe } as Record<string, Valor>,
      poliza: {
        tipo: 'E' as const, fecha: c.fecha,
        renglones: [asiento('201', 'C', importe, p.nombre, ref), asiento('102', 'A', importe, p.nombre, ref)].map((r, i) => ({ c10: i + 1, ...r })),
      },
    };
  });
  return {
    ok: true,
    plan: {
      solicitud: { kdm1: { ...cabecera, c31: 'Sol', c43: 'F' }, kdm6: renglones },
      gasto: {
        kdm1: { ...cabecera, c31: 'Gas', c36: 'A', c37: 15, c38: 1, c42: total, c43: 'N', c90: '01' },
        kdm6: renglones.map((r) => ({ ...r })),
        kdxe: { c2: p.acreedor, c3: 'A', c4: 10, c5: 1, c7: g.diaVenta, c8: 'PESOS', c10: g.diaVenta, c11: total, c13: ivaTotal, c16: p.referenciaGasto, c17: total, c20: 0, c28: 'X', c29: 'A' },
        poliza: polizaGasto,
      },
      pagos,
      total,
      iva: ivaTotal,
    },
  };
}

/**
 * Un bloque completo trae UNA comisión y SU IVA, y el IVA es el 16 % de la comisión (±5 centavos). Medido: 272
 * de 272 bloques de la descarga del 1 al 10-nov vienen así. Lo que no, se revisa: un IVA que falta, aunque sea
 * de $0.14, se ve aquí y no se pierde en la suma del día. `null` = completo.
 */
export function revisarBloque(b: BloqueTarjeta): string | null {
  const com = b.cargos.filter((c) => c.tipo === 'comision');
  const iva = b.cargos.filter((c) => c.tipo === 'iva');
  if (com.length !== 1 || iva.length !== 1) return `el bloque trae ${com.length} comisión(es) y ${iva.length} IVA: se esperaba una de cada una`;
  const dif = Math.round(iva[0].importe * 100) - Math.round(com[0].importe * 100 * 0.16);
  return Math.abs(dif) > HOLGURA_IVA_CENTAVOS ? `el IVA (${iva[0].importe.toFixed(2)}) no es el 16 % de su comisión (${com[0].importe.toFixed(2)})` : null;
}

/** El bloque cuyo depósito la sucursal todavía no captura en Kepler: sin él no hay sucursal ni día de venta. */
export const MOTIVO_SIN_DEPOSITO = 'el depósito no está en Kepler (U-A-5)';

/** Un depósito de tesorería capturado por la sucursal en Kepler (`U-A-5`), con su texto. */
export interface DepositoKepler { sucursal: string; folio: string; cuenta: string; importe: number; fecha: string; concepto: string }

/**
 * `[CB.62.33]` **De dónde salió la fecha del gasto**, y por lo tanto qué puede afirmar su comentario.
 *
 * - `deposito`: del `U-A-5` que capturó la sucursal — **es el día de venta**, y el gasto lo dice («VTA»).
 * - `terminal`: la sucursal la dijo la terminal del depósito y la fecha es **la del cargo en el banco**. No se
 *   sabe de qué día fue la venta, así que el gasto **no lo afirma**: dice «CARGO». Es la diferencia entre
 *   registrar con lo que se sabe y dibujar un día de venta que nadie midió.
 */
/**
 * `[CB.135]` `complemento`: los cargos de un día `deposito` que la Suite ya escribió y que se ubicaron después (ver
 * `cargosDelComplemento`). Sólo sale de un día `deposito`, así que su gasto se rotula «VTA» como el de su día.
 */
export type OrigenDelDia = 'deposito' | 'terminal' | 'complemento';

/** Un bloque resuelto: dónde se captura, con qué fecha, a qué acreedor, y con qué se supo. */
export interface BloqueResuelto { sucursal: string; diaVenta: string; acreedor: string; origen: OrigenDelDia }

/** Lo que una terminal dice de su sucursal, y con cuánta evidencia lo dice. */
export interface TerminalConocida { sucursal: string; evidencia: number }

/** La llave de una terminal: la cuenta de tesorería y el número que el banco imprime en el depósito. */
export const llaveDeTerminal = (cuenta: string, terminal: string): string => `${String(cuenta).trim()}|${String(terminal).trim()}`;

/**
 * ⛔ Cuántos bloques ya resueltos hacen falta para creerle a una terminal. Medido el 2026-12-04 sobre 120 días:
 * **10 terminales, cada una con UNA sola sucursal** y entre 19 y 121 bloques de evidencia, así que el mínimo no
 * descarta ninguna; está para que una terminal nueva —o un cambio de plaza— no decida con dos casos.
 */
export const EVIDENCIA_MINIMA_TERMINAL = 10;

/**
 * `[CB.62.33]` **Qué sucursal es cada terminal, derivado de los bloques que su propio depósito ya resolvió.**
 *
 * Exige **unanimidad** y el mínimo de evidencia: una terminal que aparece con dos sucursales no decide nada —el
 * empate es la señal, no el puntaje—.
 *
 * *Control (2026-12-04, 120 días, 662 bloques resueltos): dejando fuera el bloque que se juzga, acierta **662 y
 * yerra 0**; la MISMA regla con la terminal de al lado acierta **14.5 %**, que es lo que descarta que el acierto
 * venga de que casi todo sea la misma sucursal.*
 */
export function terminalesConocidas(
  resueltos: readonly { cuenta: string; terminal: string; sucursal: string }[],
  minimo: number = EVIDENCIA_MINIMA_TERMINAL,
): Map<string, TerminalConocida> {
  const votos = new Map<string, Map<string, number>>();
  for (const r of resueltos) {
    const k = llaveDeTerminal(r.cuenta, r.terminal);
    const m = votos.get(k) ?? votos.set(k, new Map()).get(k)!;
    m.set(r.sucursal, (m.get(r.sucursal) ?? 0) + 1);
  }
  const out = new Map<string, TerminalConocida>();
  for (const [k, m] of votos) {
    if (m.size !== 1) continue;
    const [sucursal, evidencia] = [...m.entries()][0];
    if (evidencia >= minimo) out.set(k, { sucursal, evidencia });
  }
  return out;
}

const DIA = 86_400_000;
const lejos = (a: string, b: string): number => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`));

/**
 * `[CB.62.45]` **Cuántos centavos puede diferir el depósito del banco de su `U-A-5`, y por qué ésos.**
 *
 * Hasta hoy la tolerancia era medio centavo, escrita a mano en la comparación. Un bloque cuyo depósito
 * difería por redondeo quedaba como «el depósito no está en Kepler» —o sea, **esperando a la sucursal**—
 * cuando la sucursal ya lo había capturado. *Caso medido el 2026-12-05: el `U-A-5 0000479` de Morelia
 * Abastos vale **$39,374.30** en Kepler y el banco depositó **$39,374.20**; sus dos cargos, **$917.98**,
 * llevaban tres semanas sin escribirse por diez centavos.*
 *
 * ⭐ **El número sale de medir la distribución entera, no de elegir un margen cómodo.** Sobre los 743
 * depósitos de terminal desde el corte: **644 cuadran al centavo**, **11 más caen dentro de 10 centavos**
 * y **ninguno de esos 11 tiene un segundo `U-A-5` candidato** ni siquiera abriendo a un peso. A **un peso**
 * entrarían 17, pero ahí aparece **el primer caso con dos candidatos** — y dos candidatos es peor que
 * ninguno: el bloque se escribiría contra el depósito equivocado, que es un error silencioso, mientras que
 * no encontrarlo deja el día visible esperando.
 *
 * ⛔ Por eso NO se sube más: el techo lo fija la ambigüedad medida, no la comodidad.
 */
export const CENTAVOS_DE_DEPOSITO = 10;

/** La tolerancia en pesos, con el medio centavo de holgura que evita que el propio redondeo la muerda. */
export const HOLGURA_DEPOSITO = (CENTAVOS_DE_DEPOSITO + 0.5) / 100;

/** Cuánto pueden diferir un depósito y su `U-A-5`: centavos de importe y días de fecha. */
export interface ToleranciaDeposito { centavos: number; dias: number }

/** `[CB.62.45]` La de la comisión: 10 centavos y ±3 días (el techo lo fija el primer caso con dos candidatos). */
export const TOLERANCIA_COMISION: ToleranciaDeposito = { centavos: CENTAVOS_DE_DEPOSITO, dias: 3 };

/**
 * `[CB.102.2]` **¿Este `U-A-5` es el cobro de ese depósito?** Un solo predicado (ADR-056): misma cuenta, importe y
 * fecha dentro de una tolerancia. La usan la comisión (`resolverBloque`, con `TOLERANCIA_COMISION`) y el candado del
 * cobro de terminal (`depositos-terminal/detector.ts`, con la suya).
 *
 * ⭐ Son dos calibraciones y no una porque **sus errores cuestan al revés**: a la comisión, dos candidatos le escriben
 * el gasto contra el depósito equivocado (por eso se queda en 10 ¢); al candado, un cobro de la tienda que no ve le
 * hace escribir el cobro dos veces y sobrecobrar el corte. Cada una sale de su propia medición.
 */
export function esSuDeposito(
  u: Pick<DepositoKepler, 'cuenta' | 'importe' | 'fecha'>, d: { cuenta: string; importe: number; fecha: string },
  t: ToleranciaDeposito = TOLERANCIA_COMISION,
): boolean {
  return u.cuenta === d.cuenta && Math.abs(u.importe - d.importe) < (t.centavos + 0.5) / 100 && lejos(u.fecha, d.fecha) <= t.dias * DIA;
}

/**
 * El bloque, resuelto con su depósito en Kepler: misma cuenta, importe dentro de `CENTAVOS_DE_DEPOSITO`
 * (10 ¢, medidos), ±3 días. Sin depósito, con
 * dos depósitos distintos del mismo importe, sin acreedor para la cuenta o sin día de venta legible: motivo, y
 * el bloque queda por revisar. Lo usan el servicio y la sombra (una sola regla).
 */
export function resolverBloque(
  b: BloqueTarjeta, depositos: readonly DepositoKepler[], acreedorDe: ReadonlyMap<string, string>,
  terminales: ReadonlyMap<string, TerminalConocida> = new Map(),
): BloqueResuelto | { motivo: string } {
  const acreedorDeLaCuenta = acreedorDe.get(b.deposito.cuenta);
  const m = depositos.filter((u) => esSuDeposito(u, b.deposito));
  if (!m.length) return porSuTerminal(b, acreedorDeLaCuenta, terminales, MOTIVO_SIN_DEPOSITO);
  if (new Set(m.map((u) => `${u.sucursal}|${u.concepto}`)).size > 1) return { motivo: 'dos U-A-5 con el mismo importe' };
  if (!acreedorDeLaCuenta) return { motivo: 'la cuenta no tiene acreedor GB en Kepler' };
  const dia = diaDeVentaDelTexto(m[0].concepto, b.deposito.fecha);
  if (dia) return { sucursal: m[0].sucursal, diaVenta: dia, acreedor: acreedorDeLaCuenta, origen: 'deposito' };
  return porSuTerminal(b, acreedorDeLaCuenta, terminales, `el U-A-5 no dice el día de venta («${m[0].concepto}»)`, m[0].sucursal);
}

/**
 * `[CB.62.33]` **El bloque que no puede esperar a que alguien capture su depósito.** Devuelve el día derivado,
 * o el motivo de siempre si la terminal no alcanza para decidir: la espera no desaparece por decreto, se
 * reemplaza por un hecho o se declara.
 */
function porSuTerminal(
  b: BloqueTarjeta, acreedor: string | undefined, terminales: ReadonlyMap<string, TerminalConocida>,
  motivo: string, sucursalDelDeposito?: string,
): BloqueResuelto | { motivo: string } {
  if (!acreedor) return { motivo: 'la cuenta no tiene acreedor GB en Kepler' };
  const sucursal = sucursalDelDeposito ?? terminales.get(llaveDeTerminal(b.deposito.cuenta, b.deposito.terminal))?.sucursal;
  if (!sucursal) return { motivo };
  return { sucursal, diaVenta: b.deposito.fecha, acreedor, origen: 'terminal' };
}

/** Un `X-D-26` que Finanzas ya capturó a un banco (`GB…`). */
export interface PagoKeplerCapturado { sucursal: string; folio: string; cuenta: string; importe: number; fecha: string }
/** El pago de Finanzas que corresponde a un cargo, y cuántos centavos lo ajustó Finanzas (pago − banco; 0 = exacto). */
export type PagoCruzado = PagoKeplerCapturado & { ajusteCentavos: number };
/** Hasta cuántos centavos se reconoce un pago de Finanzas como el de un cargo (medido: ±1; control: 0 a 5). */
export const CENTAVOS_DE_AJUSTE = 2;

/**
 * ⛔ **El candado contra duplicados.** Mientras Finanzas siga capturando a mano (D3: el cambio de manos es
 * cuenta por cuenta), un cargo cuyo pago ya está en Kepler NO se escribe. Pareo uno a uno: misma cuenta,
 * importe exacto, ±3 días; entre iguales, la sucursal del cargo y luego el día más cercano. Medido: 1,357 de
 * 1,408 pagos de octubre casan así con un cargo del banco; contra otra cuenta del mismo banco, 40.
 * Un falso pareo hace que un cargo NO se escriba (queda en revisión): el lado seguro.
 *
 * ⭐ **Los centavos de Finanzas.** Finanzas calcula el IVA del gasto como 16 % de la base y ajusta un pago para que
 * le cuadre: captura $55.29 donde el banco cobró $55.30. Sin una segunda pasada, ese cargo salía «sin pago» y la
 * vista afirmaba que faltaba un pago que sí existe. Medido el 2026-11-11 sobre los 399 cargos sin pago exacto: 3
 * casan con un pago libre de Finanzas a 1 centavo (misma cuenta, ±3 días), los tres aplicados a su gasto; control
 * con el importe movido $1.00: 0, a 1, 2 y 5 centavos. La Suite escribe igual al banco (CB.62.2); esto sólo
 * reconoce lo que Finanzas ya capturó, y lo dice (`ajusteCentavos`).
 */
export function cruzarConKepler(
  cargos: readonly (CargoTarjeta & { sucursal?: string })[], pagos: readonly PagoKeplerCapturado[],
): Map<string, PagoCruzado> {
  const usados = new Set<number>();
  const out = new Map<string, PagoCruzado>();
  const cent = (n: number): number => Math.round(n * 100);
  // Dos pasadas: primero el importe exacto (todas), y sólo con lo que quede, el pago que Finanzas capturó a unos
  // centavos. Así un ajuste nunca le gana un pago exacto a otro cargo.
  for (const tope of [0, CENTAVOS_DE_AJUSTE]) {
    for (const c of cargos) {
      if (out.has(c.id)) continue;
      let mejor = -1;
      for (let j = 0; j < pagos.length; j++) {
        const k = pagos[j];
        if (usados.has(j) || k.cuenta !== c.cuenta || Math.abs(cent(k.importe) - cent(c.importe)) > tope || lejos(k.fecha, c.fecha) > 3 * DIA) continue;
        if (mejor < 0) { mejor = j; continue; }
        const a = pagos[mejor];
        const mejorPorSucursal = Number(k.sucursal === c.sucursal) - Number(a.sucursal === c.sucursal);
        const masCerca = Math.abs(cent(k.importe) - cent(c.importe)) - Math.abs(cent(a.importe) - cent(c.importe));
        if (mejorPorSucursal > 0 || (mejorPorSucursal === 0 && (masCerca < 0 || (masCerca === 0 && lejos(k.fecha, c.fecha) < lejos(a.fecha, c.fecha))))) mejor = j;
      }
      if (mejor >= 0) { usados.add(mejor); out.set(c.id, { ...pagos[mejor], ajusteCentavos: cent(pagos[mejor].importe) - cent(c.importe) }); }
    }
  }
  return out;
}

/** Un renglón 611-003 de un gasto `X-A-10` que Finanzas ya capturó a un banco (`GB…`). */
export interface RenglonGastoCapturado {
  sucursal: string; folio: string; fecha: string; importe: number;
  /**
   * `[CB.62.48]` **Quién escribió el gasto**: `true` la Suite (marca `SUITE SG-` en `kdm1.c26`),
   * `false` Finanzas. ⛔ Sin esto el candado 2 no podía decir la verdad y llamaba «de Finanzas» a documentos
   * NUESTROS. *Medido en prod el 2026-12-07: de los 13 días que la pantalla mostraba frenados, **5 lo estaban por
   * un gasto de la propia Suite** —Canindo y Morelia Madero—, y el motivo se los atribuía a Finanzas.*
   */
  propio: boolean;
}

/**
 * ⛔ **El segundo candado: el gasto ya capturado sin sus pagos.** Finanzas captura primero el gasto y días después
 * sus pagos (medido el 2026-11-10: de los días que la propuesta daba por «listos», el 31-oct de Padre Hidalgo, el
 * 3 y 4-nov de Morelia Madero y casi toda Morelia Abastos ya tenían su gasto en Kepler y ningún pago). Buscar sólo
 * el pago duplicaría esos gastos.
 *
 * Se busca cada COMISIÓN como renglón 611-003 de un gasto de la misma sucursal: importe exacto, ±7 días de su día
 * de venta, uno a uno. No se mira el acreedor que puso Finanzas (en la `08` registró a Banorte un gasto de cargos
 * BBVA) ni cómo agrupó los días (juntó un fin de semana en el gasto del viernes). Un falso pareo deja la comisión
 * sin escribir: el lado seguro.
 */
export function cruzarConGastos(
  comisiones: readonly { id: string; importe: number; sucursal: string; diaVenta: string }[], renglones: readonly RenglonGastoCapturado[],
  /**
   * ⭐⭐ `[CB.62.50]` **Lo que la Suite ya escribió, por IDENTIDAD del cargo** (`id` de la línea del banco →
   * folio del gasto), tomado de su propia bitácora. ⛔ **Sin esto la Suite re-adivinaba por importe documentos que
   * ella misma había anotado**, y el pareo se los daba al grupo equivocado del mismo día: medido en prod el
   * 2026-12-07, **5 de los 13 días frenados** eran grupos `terminal` bloqueados por el gasto que la Suite había
   * escrito para el grupo `deposito` de ese día. En toda la ventana existía **un solo** cargo de ese importe,
   * así que el renglón tenía un dueño cierto y el cruce se lo estaba dando a otro.
   */
  yaEscritos: ReadonlyMap<string, string> = new Map(),
): Map<string, RenglonGastoCapturado> {
  const usados = new Set<number>();
  const out = new Map<string, RenglonGastoCapturado>();
  // 1 · Por IDENTIDAD. Consume su renglón para que nadie más pueda tomarlo.
  for (const c of comisiones) {
    const folio = yaEscritos.get(c.id);
    if (!folio) continue;
    const j = renglones.findIndex((r, k) => !usados.has(k) && r.sucursal === c.sucursal
      && r.folio === `gasto ${folio}` && Math.abs(r.importe - c.importe) < 0.005);
    if (j >= 0) { usados.add(j); out.set(c.id, renglones[j]); }
  }
  // 2 · El resto, como siempre: importe exacto, ±7 días, el más cercano, uno a uno.
  for (const c of comisiones) {
    if (out.has(c.id)) continue;
    let mejor = -1;
    for (let j = 0; j < renglones.length; j++) {
      const r = renglones[j];
      if (usados.has(j) || r.sucursal !== c.sucursal || Math.abs(r.importe - c.importe) >= 0.005 || lejos(r.fecha, c.diaVenta) > 7 * DIA) continue;
      if (mejor < 0 || lejos(r.fecha, c.diaVenta) < lejos(renglones[mejor].fecha, c.diaVenta)) mejor = j;
    }
    if (mejor >= 0) { usados.add(mejor); out.set(c.id, renglones[mejor]); }
  }
  return out;
}

/**
 * Junta los bloques en días de venta por sucursal. `donde` resuelve cada bloque con su depósito en Kepler
 * (sucursal y día de venta); el bloque que no se resuelve se devuelve aparte, con su porqué, y no entra a
 * ningún día: un cargo puesto en el día equivocado cambia el mes del gasto.
 */
export function gruposPorDiaDeVenta(
  bloques: readonly BloqueTarjeta[],
  donde: (b: BloqueTarjeta) => BloqueResuelto | { motivo: string },
): { grupos: GrupoComisiones[]; sinResolver: { bloque: BloqueTarjeta; motivo: string }[] } {
  const grupos = new Map<string, GrupoComisiones>();
  const sinResolver: { bloque: BloqueTarjeta; motivo: string }[] = [];
  for (const b of bloques) {
    if (!b.cargos.length) continue;
    const incompleto = revisarBloque(b);
    if (incompleto) { sinResolver.push({ bloque: b, motivo: incompleto }); continue; }
    const r = donde(b);
    if ('motivo' in r) { sinResolver.push({ bloque: b, motivo: r.motivo }); continue; }
    // ⛔ El origen va en la llave: un día medido y un día derivado no se mezclan en un solo gasto, porque su
    // comentario afirma cosas distintas y uno solo no podría decir la verdad por los dos.
    const k = `${r.sucursal}|${r.diaVenta}|${r.acreedor}|${r.origen}`;
    const g = grupos.get(k) ?? { sucursal: r.sucursal, diaVenta: r.diaVenta, acreedor: r.acreedor, origen: r.origen, cargos: [] };
    g.cargos.push(...b.cargos);
    grupos.set(k, g);
  }
  for (const g of grupos.values()) g.cargos.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.seq - b.seq));
  return { grupos: [...grupos.values()].sort((a, b) => (a.sucursal + a.diaVenta + a.acreedor < b.sucursal + b.diaVenta + b.acreedor ? -1 : 1)), sinResolver };
}
