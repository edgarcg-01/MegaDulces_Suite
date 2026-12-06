import { warehouseName, type NotaSatClase, type NotaSatGrupo, type NotaSatRevisionEstado } from '@megadulces/contracts';

/**
 * `[ECA.10.5]` Lo que las dos pantallas de las notas del SAT dicen igual: la pestaña «Notas del SAT» y el estado de cuenta
 * del acreedor. Sale de `finanzas-notas-sat.component.ts` (ECA.10.3) para que el estado de cuenta no tenga una segunda
 * copia de los textos, de la llave del documento ni de la cuenta de lo que falta (ADR-056).
 *
 * ⛔ Todo importe es con impuestos (el total del CFDI y el `kdxe.c11` de Kepler, que es el mismo total).
 */

export type SevSat = 'warn' | 'danger' | 'info' | 'secondary' | 'success';

export const NOTA_SAT_CLASE: Record<NotaSatClase, { txt: string; sev: SevSat }> = {
  C1: { txt: 'Sigue debiendo la nota', sev: 'warn' },
  C2: { txt: 'Se pagó completa', sev: 'danger' },
  C3: { txt: 'Una parte ya se pagó', sev: 'warn' },
  C4: { txt: 'Anula la factura y se pagó', sev: 'danger' },
  B: { txt: 'Probablemente en Kepler', sev: 'info' },
  D0: { txt: 'El proveedor no está en Kepler con ese RFC', sev: 'secondary' },
  D1: { txt: 'La nota no dice qué factura rebaja', sev: 'secondary' },
  D2: { txt: 'Relaciona algo que no es una factura', sev: 'secondary' },
  D3: { txt: 'No tenemos el CFDI de su factura', sev: 'secondary' },
  D4: { txt: 'Su factura no tiene pareja en Kepler', sev: 'secondary' },
  A1: { txt: 'Aplicada en Kepler', sev: 'success' },
  A2: { txt: 'Kepler capturó la factura por el neto', sev: 'success' },
  A3: { txt: 'En Kepler (nota y neto)', sev: 'success' },
  N: { txt: 'Anula una factura que Kepler no registró', sev: 'success' },
  E: { txt: 'Kepler rebajó más', sev: 'success' },
};

export const NOTA_SAT_ESTADO: Record<NotaSatRevisionEstado, string> = {
  capturada_en_kepler: 'Capturada en Kepler',
  reclamada_al_proveedor: 'Reclamada al proveedor',
  no_aplica: 'No aplica',
};

export const NOTA_SAT_FORMA: Record<string, string> = {
  total: 'casó por importe',
  neto: 'casó por el neto (Kepler ya la descontó al capturarla)',
  folio: 'casó por el folio en la referencia',
  factor: 'casó por el factor con que Kepler captura a este proveedor',
};

export const esFaltanteSat = (c: NotaSatClase): boolean => c === 'C1' || c === 'C2' || c === 'C3' || c === 'C4';
export const claseSatTxt = (c: NotaSatClase): string => NOTA_SAT_CLASE[c]?.txt ?? c;
export const claseSatSev = (c: NotaSatClase): SevSat => NOTA_SAT_CLASE[c]?.sev ?? 'secondary';
export const estadoSatTxt = (e: NotaSatRevisionEstado | undefined | null): string => (e ? NOTA_SAT_ESTADO[e] : '');
export const formaSatTxt = (f: string): string => NOTA_SAT_FORMA[f] ?? f;
export const folioSat = (x: { serie: string | null; folio: string | null }): string => `${x.serie ?? ''}${x.folio ?? ''}` || 'sin folio';
export const docKeplerSat = (tipo: number): string => (tipo === 10 ? 'gasto' : 'entrada');

/** «sucursal:tipo-folio» de la nota suelta de Kepler (clase B), en palabras. */
export function notaKeplerSat(ref: string | null): string {
  if (!ref) return '—';
  const [suc, doc] = ref.split(':');
  const [tipo, folio] = (doc ?? '').split('-');
  return `${warehouseName(suc)} · ${tipo === '40' ? 'devolución' : 'nota de crédito'} ${folio ?? ''}`;
}

/** «20-nov» (con el año si no es el actual). */
export function fechaSat(ymd: string | null): string {
  if (!ymd) return 'sin fecha';
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  const mes = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][m - 1];
  return `${d}-${mes}${y !== new Date().getFullYear() ? `-${y}` : ''}`;
}
export function fechaHoraSat(iso: string): string {
  return new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export function moneySat(v: number | string | null | undefined): string {
  return Number(v ?? 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
}
export function moneySat2(v: number | string | null | undefined): string {
  return Number(v ?? 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Cuántas notas del grupo tienen marca. */
export const marcadasSat = (g: NotaSatGrupo): number => g.notas.filter((n) => n.revision).length;
/** Todas las notas del grupo marcadas «no aplica»: el grupo no se resta de nada. */
export const todasNoAplica = (g: NotaSatGrupo): boolean => g.notas.length > 0 && g.notas.every((n) => n.revision?.estado === 'no_aplica');
/** Todas marcadas: su estado si es el mismo; si no, «Marcadas» (el detalle dice cuál es cuál). */
export function marcaSatTxt(g: NotaSatGrupo): string {
  const es = new Set(g.notas.map((n) => n.revision?.estado));
  return es.size === 1 ? estadoSatTxt(g.notas[0].revision?.estado) : 'Marcadas';
}
/** «en ContPAQi» / «1 de 2 en ContPAQi» / «no está en ContPAQi». */
export function contpaqiSat(g: NotaSatGrupo): string {
  const n = g.notas.filter((x) => x.en_contpaqi).length;
  if (n === g.notas.length) return 'en ContPAQi';
  return n ? `${n} de ${g.notas.length} en ContPAQi` : 'no está en ContPAQi';
}

/** Lo que pasó con el grupo, en una oración: la primera línea del detalle. */
export function explicacionSat(g: NotaSatGrupo): string {
  const sat = moneySat2(g.notas_sat);
  const kep = moneySat2(g.notas_kepler);
  const menos = g.capturado_de_menos > 0.005 ? ` y capturó sus facturas ${moneySat2(g.capturado_de_menos)} por debajo del CFDI` : '';
  switch (g.clase) {
    case 'C1': return `El SAT rebajó ${sat}; Kepler rebajó ${kep}${menos}. Faltan ${moneySat2(g.falta)} y la factura todavía los debe: se pueden descontar antes de pagarla.`;
    case 'C3': return `El SAT rebajó ${sat}; Kepler rebajó ${kep}${menos}. Faltan ${moneySat2(g.falta)}: ${moneySat2(g.en_saldo_abierto)} siguen en la factura y el resto ya se pagó.`;
    case 'C2': return `El SAT rebajó ${sat}; Kepler rebajó ${kep}${menos}. Faltan ${moneySat2(g.falta)} y la factura ya se pagó completa: se cobran al proveedor o se aplican en la siguiente.`;
    case 'C4': return `La nota anula la factura completa (${sat}) y Kepler la pagó con dinero. Confirmar si el proveedor timbró otra factura en su lugar; si no, se le pagó una factura anulada.`;
    case 'B': return `Kepler no la aplicó a su factura, pero tiene una nota suelta del mismo importe (${sat}). Probablemente es la misma: confírmala en el estado de cuenta.`;
    case 'D0': return `El RFC ${g.rfc} no es de ningún acreedor en Kepler, así que no se puede buscar la factura. Revisar el RFC del proveedor en el catálogo de Kepler.`;
    case 'D1': return 'La nota no dice qué factura rebaja (no trae CFDI relacionado), así que no se puede comparar con Kepler.';
    case 'D2': return 'La nota relaciona un CFDI que no es una factura de ingreso, así que no se puede comparar con Kepler.';
    case 'D3': return 'La nota relaciona una factura cuyo CFDI no está entre los que la Suite recibió del SAT (por ContPAQi o la descarga), así que no se puede buscar en Kepler.';
    case 'D4': return 'Su factura (o alguna de ellas) no tiene pareja en Kepler: ninguna factura del proveedor con ese importe o folio cerca de esa fecha.';
    default: return claseSatTxt(g.clase);
  }
}

/**
 * `[ECA.10.5]` La llave de un documento de Kepler en el estado de cuenta: sucursal, tipo, subtipo y folio — la misma
 * que `clave()` del motor del estado de cuenta (`creditor-statements.engine.ts`). Medido 2026-12-05: las 33 facturas
 * abiertas con una nota del SAT sin descontar casan 33 de 33 por esta llave, y con el mismo saldo.
 */
export const llaveDocKepler = (sucursal: string, tipo: number | string, sub: number | string, folio: string): string =>
  `${sucursal}|${Number(tipo)}|${Number(sub)}|${String(folio ?? '').trim()}`;

/**
 * `[ECA.10.5]` Los grupos que Kepler no tiene (`C*`), por documento del acreedor `codigo`. Sólo las facturas de ESA
 * clave: con un RFC de dos claves, la nota se le dice a quien tiene la factura.
 */
export function gruposSatPorDocumento(grupos: readonly NotaSatGrupo[], codigo: string): Map<string, NotaSatGrupo[]> {
  const m = new Map<string, NotaSatGrupo[]>();
  for (const g of grupos) {
    if (!esFaltanteSat(g.clase)) continue;
    for (const k of g.facturas_kepler) {
      if (k.acreedor !== codigo) continue;
      const llave = llaveDocKepler(k.sucursal, k.tipo, k.sub, k.folio);
      const l = m.get(llave) ?? [];
      if (!l.includes(g)) l.push(g);
      m.set(llave, l);
    }
  }
  return m;
}

export interface ResumenNotasSat {
  /** Grupos `C*` y sus notas. */
  grupos: number;
  notas: number;
  marcadas: number;
  /** Lo que el SAT rebajó y Kepler no (con impuestos). Igual que en la pestaña: con todo, marcado o no. */
  falta: number;
  /** Lo que alguien marcó «no aplica» en todas sus notas: no se resta ni se cobra. */
  no_aplica: number;
  /** Lo de facturas que Kepler movió DESPUÉS de leer las notas (la lectura se guarda 3 min): no se sabe, no se resta. */
  cambiaron: number;
  /** De lo vigente (sin «no aplica» ni lo que cambió), lo que sigue en facturas abiertas: se descuenta antes de pagar. */
  abierto: number;
  /** De lo vigente, lo que ya se pagó: se cobra al proveedor. */
  pagado: number;
  /** Lo que Kepler ya rebajó de más en OTRAS facturas del proveedor (puede ser la misma nota en la factura equivocada). */
  rebajado: number;
  /** Lo que se resta del saldo para decir «si Kepler las descontara»: `abierto + pagado − rebajado` (el neto de la pestaña). */
  a_restar: number;
}

export interface OpcionesResumenSat {
  /** El grupo cambió en Kepler después de la lectura de las notas (lo decide la pantalla con el saldo vivo). */
  cambio?: (g: NotaSatGrupo) => boolean;
  /** `NotaSatProveedor.rebajado_de_mas` de este acreedor. */
  rebajado?: number;
}

/**
 * `[ECA.10.5]` Lo que falta de un acreedor, contado sobre sus grupos `C*` con la marca VIVA (por eso en la vista: al marcar,
 * cambia sin volver a pedir). `falta` es la cifra de la pestaña. Lo que se RESTA para «si Kepler las descontara» deja
 * fuera lo marcado «no aplica», lo que Kepler movió después de la lectura (restarlo sería contarlo dos veces si ya la
 * capturó) y lo que Kepler ya rebajó de más en otras facturas (el neto de la pestaña): la revisión del PR lo encontró, y
 * medido el 2026-12-05 son 28 de 41 proveedores con algo rebajado de más.
 */
export function resumenNotasSat(grupos: readonly NotaSatGrupo[], op: OpcionesResumenSat = {}): ResumenNotasSat {
  const r: ResumenNotasSat = { grupos: 0, notas: 0, marcadas: 0, falta: 0, no_aplica: 0, cambiaron: 0, abierto: 0, pagado: 0, rebajado: 0, a_restar: 0 };
  let vigente = 0;
  for (const g of grupos) {
    if (!esFaltanteSat(g.clase)) continue;
    const falta = g.falta ?? 0;
    r.grupos++;
    r.notas += g.notas.length;
    r.marcadas += marcadasSat(g);
    r.falta += falta;
    if (todasNoAplica(g)) { r.no_aplica += falta; continue; }
    if (op.cambio?.(g)) { r.cambiaron += falta; continue; }
    vigente += falta;
    r.abierto += Math.min(g.en_saldo_abierto ?? 0, falta);
  }
  const c2 = (n: number) => Math.round(n * 100) / 100;
  r.falta = c2(r.falta);
  r.no_aplica = c2(r.no_aplica);
  r.cambiaron = c2(r.cambiaron);
  r.abierto = c2(r.abierto);
  r.pagado = c2(vigente - r.abierto);
  r.rebajado = c2(Math.min(Math.max(op.rebajado ?? 0, 0), vigente));
  r.a_restar = c2(vigente - r.rebajado);
  return r;
}
