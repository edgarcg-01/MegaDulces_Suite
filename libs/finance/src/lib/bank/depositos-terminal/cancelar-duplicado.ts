import { referenciaDeCorte } from './detector';
import type { CobroDobleTerminal, HechosDepositosTerminal, VigiaCobrosDobles } from './depositos-terminal.query';

/**
 * `[CB.103.5]` — **El duplicado de la tienda se cancela solo** (Edgar, 2026-12-08: *«encendámoslos y borramos los
 * duplicados que escriban las tiendas»*, que reemplaza a DDT1). Puro: decide QUÉ se cancela y comprueba, sobre lo que
 * se releyó del Kepler vivo, que cancelarlo deja todo como estaba antes de que la tienda tecleara.
 *
 * ── Qué se cancela sola, y qué no ────────────────────────────────────────────────────────────────────────────
 * Sólo el caso en que el `U-A-5` de la tienda ES ese depósito y nada más: regla `mismo_importe` del vigía
 * (`[CB.103.3]`), UN cobro de la tienda, de la misma sucursal, y que ningún otro depósito de la Suite reclama. Los
 * cobros `sumado` y `rotulo_en_el_corte` cubren más que este depósito —cancelarlos borraría lo que sí le tocaba a la
 * tienda— y siguen en la lista del vigía para una persona.
 *
 * ── Cómo cancela Kepler un `U-A-5`, medido (anexo DT, bitácora del 2026-12-08) ───────────────────────────────
 * En 180 días las personas cancelaron 666; comparando uno cancelado con su vecino vigente: `kdm1` queda en `C` con
 * `c16` y `c42` en 0 y sin referencia (`c11`), y `c67`/`c68`/`c69` pasan a quien canceló y cuándo; `kdue` queda con
 * `c11` y `c17` en 0 y sin referencia (`c16`); su `kdm5` desaparece (el saldo del corte se deriva de ahí: vuelve
 * solo) y su póliza también. En noviembre, en las 9 sucursales y con 90 cancelaciones, `kdc126` es exactamente la suma
 * de la póliza del mes en los dos juegos: Kepler resta al cancelar. El cancelador hace eso mismo, y en la referencia
 * deja de quién era el duplicado (`DUP SUITE <folio>`), para que en el ODS se lea quién canceló y por qué.
 */

/** Lo que se cancela: el cobro de la tienda que repite un depósito que la Suite ya cobró. */
export interface DuplicadoACancelar {
  sucursal: string;
  folioTienda: string;
  folioSuite: string;
  deposito: { id: string; fecha: string; importe: number };
  diaVenta: string;
  /** Los folios de los cortes (`U-D-23`) del día de venta en esa sucursal: el de la tienda tiene que caer ahí. */
  cortesDelDia: string[];
}

/** `[CB.103.5]` Los folios de los cortes del día de venta en una sucursal, desde el arqueo (las cajas del día). */
export function cortesDelDia(h: Pick<HechosDepositosTerminal, 'turnos' | 'cortes'>, sucursal: string, dia: string): string[] {
  const porReferencia = new Map(h.cortes.filter((c) => c.sucursal === sucursal).map((c) => [c.referencia, c.folio]));
  return [...new Set(h.turnos
    .filter((t) => t.sucursal === sucursal && t.dia === dia)
    .map((t) => porReferencia.get(referenciaDeCorte(t.caja, t.folio)))
    .filter((f): f is string => !!f))].sort();
}

/**
 * `[CB.103.5]` Del vigía, lo que se cancela solo y lo que sigue esperando a una persona. Un cobro de la tienda que dos
 * depósitos de la Suite reclaman no se cancela: no se sabe de cuál es.
 *
 * `[CB.103.8]` **El pareo al centavo** (Edgar, 2026-12-12). Con la regla `rotulo_en_el_corte` el vigía lista TODOS los
 * cobros rotulados «tarjeta» del día, y cada depósito de la Suite los reclama a todos: medido en la 05, dos depósitos
 * de la Suite y dos cobros de la tienda, cada uno por exactamente lo mismo que uno de la Suite. Se cancela el cobro de
 * la tienda que vale al centavo lo que un depósito de la Suite, cuando es el ÚNICO así para ese depósito y ningún otro
 * depósito lo parea. `sumado` no se parea (cubre varios depósitos). Lo demás lo sigue comprobando `planDeCancelacion`
 * contra el Kepler vivo: su total, que sólo esté aplicado a cortes de ese día, y su póliza.
 */
export function duplicadosQueSeCancelan(
  v: Pick<VigiaCobrosDobles, 'dobles'>, h: Pick<HechosDepositosTerminal, 'turnos' | 'cortes'>,
): { cancelar: DuplicadoACancelar[]; aMano: CobroDobleTerminal[] } {
  const reclamos = new Map<string, number>();
  for (const x of v.dobles) for (const c of x.cobrosTienda) reclamos.set(`${c.sucursal}|${c.folio}`, (reclamos.get(`${c.sucursal}|${c.folio}`) ?? 0) + 1);
  // `[CB.103.8]` El pareo al centavo: el cobro rotulado de la tienda que vale EXACTAMENTE lo que un depósito de la Suite.
  const exactos = (x: CobroDobleTerminal) => x.regla === 'rotulo_en_el_corte'
    ? x.cobrosTienda.filter((c) => c.sucursal === x.sucursal && cent(c.importe) === cent(x.deposito.importe)) : [];
  const pareos = new Map<string, number>();
  for (const x of v.dobles) for (const c of exactos(x)) pareos.set(`${c.sucursal}|${c.folio}`, (pareos.get(`${c.sucursal}|${c.folio}`) ?? 0) + 1);
  const cancelar: DuplicadoACancelar[] = [];
  const aMano: CobroDobleTerminal[] = [];
  for (const x of v.dobles) {
    const t0 = x.cobrosTienda[0];
    const solo = x.regla === 'mismo_importe' && x.cobrosTienda.length === 1 && t0.sucursal === x.sucursal
      && reclamos.get(`${t0.sucursal}|${t0.folio}`) === 1;
    const par = exactos(x);
    const pareado = !solo && par.length === 1 && pareos.get(`${par[0].sucursal}|${par[0].folio}`) === 1;
    if (!solo && !pareado) { aMano.push(x); continue; }
    const t = solo ? t0 : par[0];
    cancelar.push({
      sucursal: x.sucursal, folioTienda: t.folio, folioSuite: x.folioSuite, diaVenta: x.diaVenta,
      deposito: { id: x.deposito.id, fecha: x.deposito.fecha, importe: x.deposito.importe },
      cortesDelDia: cortesDelDia(h, x.sucursal, x.diaVenta),
    });
  }
  return { cancelar, aMano };
}

/**
 * `[CB.103.9]` Los cobros dobles que siguen abiertos después de cancelar: se quita el doble cuyo duplicado de la tienda
 * ya quedó cancelado. Por el depósito de la Suite (`folioSuite`), no sólo cuando el doble lista un único cobro: en el
 * pareo al centavo (`CB.103.8`) cada doble lista TODOS los rotulados del día, y el aviso seguía diciendo «cobro doble»
 * de lo que la misma pasada acababa de cancelar (medido en la 05 el 2026-12-12).
 */
export function doblesQueSiguenAbiertos(
  dobles: readonly CobroDobleTerminal[], resueltos: readonly Pick<DuplicadoACancelar, 'sucursal' | 'folioSuite' | 'folioTienda'>[],
): CobroDobleTerminal[] {
  const porSuite = new Set(resueltos.map((x) => `${x.sucursal}|${x.folioSuite}`));
  const porTienda = new Set(resueltos.map((x) => `${x.sucursal}|${x.folioTienda}`));
  return dobles.filter((x) => !porSuite.has(`${x.sucursal}|${x.folioSuite}`)
    && !(x.cobrosTienda.length === 1 && porTienda.has(`${x.cobrosTienda[0].sucursal}|${x.cobrosTienda[0].folio}`)));
}

/** El `U-A-5` de la tienda tal como se releyó del Kepler vivo, dentro de la transacción y con candado. */
export interface CobroDeTiendaVivo {
  /** `kdm1.c43`. */
  estatus: string;
  /** `kdm1.c67`. */
  capturista: string;
  /** `kdm1.c16`. */
  total: number;
  /** Las aplicaciones (`kdm5`): a qué documento (`c8-c9-c10-c11`) y cuánto (`c12`). */
  aplicaciones: { c8: string; c9: number; c10: number; c11: string; c12: number }[];
  /** Sus renglones de póliza, de las tablas del mes donde se buscaron. */
  poliza: { tabla: string; poliza: number; cuenta: string; ca: string; importe: number }[];
  /** Cuántos renglones tiene en `kdue` (la cartera): uno. */
  kdue: number;
}

export interface PlanCancelacion {
  tabla: string;
  poliza: number;
  /** El mes de la póliza (1–12): de él salen las columnas de `kdc126`. */
  mes: number;
  /** Lo que se resta de `kdc126`, por cuenta. */
  kdc126: { cuenta: string; cargo: number; abono: number }[];
  /** Los cortes que recuperan su saldo, y cuánto. */
  cortes: { serie: number; folio: string; aplicado: number }[];
  total: number;
  renglonesPoliza: number;
}

export type ResultadoPlan =
  | { ok: true; plan: PlanCancelacion }
  | { ok: false; yaCancelado: boolean; motivo: string };

const TIPO_CORTE = 23;
const cent = (n: number): number => Math.round(n * 100);
/** El mismo margen del candado (`TOLERANCIA_CANDADO`): la tienda teclea el depósito con hasta $1 de diferencia. */
export const TOLERANCIA_DUPLICADO = 1;

/**
 * `[CB.103.5]` ¿Cancelar este cobro de la tienda deja todo como antes de que lo tecleara? Si algo no es como lo deja
 * Kepler al capturar un cobro de terminal (un documento, sólo cortes del día, la póliza 102/115 cuadrada), no se
 * cancela: se dice por qué y lo ve una persona.
 */
export function planDeCancelacion(
  v: CobroDeTiendaVivo, e: { importeDeposito: number; cortesDelDia: readonly string[]; folio: string; /** `YYYY-MM-DD` de hoy: `kdc126` es del año en curso. */ hoy: string },
): ResultadoPlan {
  const no = (motivo: string): ResultadoPlan => ({ ok: false, yaCancelado: false, motivo: `El U-A-5 ${e.folio} de la tienda no se cancela: ${motivo}` });
  if (v.estatus === 'C') return { ok: false, yaCancelado: true, motivo: `El U-A-5 ${e.folio} ya está cancelado en Kepler.` };
  if (v.estatus !== 'N') return no(`su estado en Kepler es «${v.estatus}», no vigente.`);
  if (v.capturista === 'SUITE') return no('lo escribió la Suite, no la tienda.');
  if (Math.abs(v.total - e.importeDeposito) > TOLERANCIA_DUPLICADO) {
    return no(`es por ${v.total.toFixed(2)} y el depósito por ${e.importeDeposito.toFixed(2)}.`);
  }
  if (v.kdue !== 1) return no(`tiene ${v.kdue} renglones en la cartera (kdue) y se esperaba uno.`);
  if (!v.aplicaciones.length) return no('no está aplicado a ningún corte.');
  const ajenas = v.aplicaciones.filter((a) => a.c8 !== 'D' || Number(a.c9) !== TIPO_CORTE);
  if (ajenas.length) return no(`está aplicado a un documento que no es un corte (${ajenas.map((a) => `${a.c8}-${a.c9}-${a.c11}`).join(', ')}).`);
  const dia = new Set(e.cortesDelDia);
  const otroDia = v.aplicaciones.filter((a) => !dia.has(String(a.c11).trim()));
  if (otroDia.length) return no(`está aplicado a cortes que no son del día de venta que probó la Suite (${otroDia.map((a) => String(a.c11).trim()).join(', ')}).`);
  const aplicado = v.aplicaciones.reduce((s, a) => s + cent(Number(a.c12)), 0);
  if (aplicado !== cent(v.total)) return no(`aplica ${(aplicado / 100).toFixed(2)} y su total es ${v.total.toFixed(2)}.`);

  const tablas = [...new Set(v.poliza.map((p) => `${p.tabla}|${p.poliza}`))];
  if (tablas.length !== 1) return no(tablas.length ? `su póliza aparece en ${tablas.length} lugares (${tablas.join(', ')}).` : 'no se encontró su póliza.');
  const ctas = new Set(v.poliza.map((p) => `${p.cuenta}${p.ca}`));
  if ([...ctas].some((x) => x !== '102C' && x !== '115A')) return no(`su póliza trae cuentas que no son 102 cargo y 115 abono (${[...ctas].join(', ')}).`);
  const cargo = v.poliza.filter((p) => p.ca === 'C').reduce((s, p) => s + cent(p.importe), 0);
  const abono = v.poliza.filter((p) => p.ca === 'A').reduce((s, p) => s + cent(p.importe), 0);
  if (cargo !== cent(v.total) || abono !== cent(v.total)) return no(`su póliza carga ${(cargo / 100).toFixed(2)} y abona ${(abono / 100).toFixed(2)} contra un total de ${v.total.toFixed(2)}.`);
  const [tabla, pol] = tablas[0].split('|');
  const m = /^kdc2(\d{2})(\d{2})$/.exec(tabla);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return no(`la tabla de su póliza «${tabla}» no dice el mes.`);
  // kdc126 acumula el año en curso: una póliza de otro año no se resta de ahí (la cancela una persona en Kepler).
  if (m[1] !== e.hoy.slice(2, 4)) return no(`su póliza es de otro año (${tabla}).`);

  const porCorte = new Map<string, number>();
  for (const a of v.aplicaciones) porCorte.set(`${Number(a.c10)}|${String(a.c11).trim()}`, (porCorte.get(`${Number(a.c10)}|${String(a.c11).trim()}`) ?? 0) + cent(Number(a.c12)));
  return {
    ok: true,
    plan: {
      tabla, poliza: Number(pol), mes: Number(m[2]), total: v.total, renglonesPoliza: v.poliza.length,
      kdc126: [{ cuenta: '102', cargo: cargo / 100, abono: 0 }, { cuenta: '115', cargo: 0, abono: abono / 100 }],
      cortes: [...porCorte].map(([k, c]) => ({ serie: Number(k.split('|')[0]), folio: k.split('|')[1], aplicado: c / 100 })),
    },
  };
}

/** `[CB.103.5]` La referencia que deja el cancelador en el cobro de la tienda: de quién era el duplicado. */
export function referenciaDeCancelacion(folioSuite: string): string {
  return `DUP SUITE ${folioSuite}`;
}
