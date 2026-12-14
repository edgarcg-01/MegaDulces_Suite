import type { FiscalFacturaSinRepDto, FiscalProveedorRepDto } from '@megadulces/contracts';

/**
 * `[PGP.259]` — Lo que la vista «REP por reclamar» dice y copia, fuera del componente.
 *
 * Funciones puras porque son lo único de la vista que puede estar mal sin que se vea: un correo al
 * proveedor con una factura de menos, un IVA que suma también lo de otra moneda, o una cifra de arriba
 * que cuenta un universo distinto del de la tabla. Se prueban en `rep-por-reclamar-formato.spec.ts`.
 *
 * ⛔ `apps/view` sólo importa TIPOS de `@megadulces/contracts`: aquí no entra ningún valor de allá.
 */

/** Lo que dice la tira de cifras y el renglón de total: el mismo universo que muestra la tabla. */
export interface ResumenRep {
  proveedores: number;
  facturas: number;
  /** Suma de `total` de cada proveedor (sólo MXN, como lo manda el servidor). */
  total: number;
  iva: number;
  ieps: number;
  sinDesglose: number;
  fueraDeSuma: number;
}

/** Suma lo que llega por proveedor. No recalcula desde las facturas: el servidor ya dejó fuera lo que no es MXN. */
export function resumenRep(lista: readonly FiscalProveedorRepDto[]): ResumenRep {
  const r: ResumenRep = { proveedores: 0, facturas: 0, total: 0, iva: 0, ieps: 0, sinDesglose: 0, fueraDeSuma: 0 };
  for (const p of lista) {
    r.proveedores += 1;
    r.facturas += p.facturas.length;
    r.total += num(p.total);
    r.iva += num(p.iva);
    r.ieps += num(p.ieps);
    r.sinDesglose += num(p.sin_desglose);
    r.fueraDeSuma += num(p.fuera_de_suma);
  }
  r.total = redondear(r.total);
  r.iva = redondear(r.iva);
  r.ieps = redondear(r.ieps);
  return r;
}

/** Lo que falta en la suma de un proveedor, en pocas palabras; `null` si no falta nada. */
export function avisoDeProveedor(p: Pick<FiscalProveedorRepDto, 'sin_desglose' | 'fuera_de_suma'>): string | null {
  const partes: string[] = [];
  const sd = num(p.sin_desglose);
  const fs = num(p.fuera_de_suma);
  if (sd > 0) partes.push(`${sd} sin desglose de impuestos`);
  if (fs > 0) partes.push(`${fs} en otra moneda, fuera de la suma`);
  return partes.length ? partes.join(' · ') : null;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * `AAAA-MM-DD` → «12 jul 2026». Se parte a mano: `new Date('2026-07-12')` en un equipo en México cae
 * en el día 11. `null` o algo que no es fecha → «—».
 */
export function fechaCorta(fecha: string | null | undefined): string {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}/.test(fecha)) return '—';
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number);
  if (m < 1 || m > 12) return '—';
  return `${d} ${MESES[m - 1]} ${a}`;
}

/** Dinero con centavos, con su moneda si no es MXN: identifica la factura ante el proveedor. */
export function dineroExacto(v: number | string | null | undefined, moneda = 'MXN'): string {
  const n = num(v);
  const t = n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return moneda && moneda !== 'MXN' ? `${t} ${moneda}` : `$${t}`;
}

/** «Último REP recibido: 3 jul 2026» o «nunca». */
export function ultimoRepEnPalabras(fecha: string | null | undefined): string {
  return fecha ? fechaCorta(fecha) : 'nunca';
}

/** Una línea del correo por factura: UUID, serie-folio, fecha y total con impuestos. */
export function lineaDeFactura(f: Pick<FiscalFacturaSinRepDto, 'uuid' | 'serie_folio' | 'fecha' | 'total' | 'moneda'>): string {
  const folio = f.serie_folio?.trim() ? f.serie_folio.trim() : 'sin serie-folio';
  return `- ${f.uuid} · ${folio} · ${fechaCorta(f.fecha)} · ${dineroExacto(f.total, f.moneda)} con impuestos`;
}

/**
 * El texto que Contabilidad pega en el correo al proveedor: saludo corto, una línea por factura y el
 * cierre. Van TODAS las facturas del proveedor, en el orden en que llegan (la más vieja primero).
 */
export function textoCorreo(p: Pick<FiscalProveedorRepDto, 'emisor_nombre' | 'emisor_rfc' | 'facturas'>): string {
  const quien = p.emisor_nombre?.trim() || p.emisor_rfc;
  const n = p.facturas.length;
  const cuales = n === 1 ? 'la siguiente factura' : `las siguientes ${n} facturas`;
  const pide = n === 1 ? 'su complemento de pago (REP)' : 'sus complementos de pago (REP)';
  return [
    `Buen día, ${quien} (RFC ${p.emisor_rfc}):`,
    '',
    `Ya pagamos ${cuales} y no hemos recibido ${pide}. ¿Nos ayudan a emitirlo${n === 1 ? '' : 's'} y enviarlo${n === 1 ? '' : 's'}?`,
    '',
    ...p.facturas.map(lineaDeFactura),
    '',
    'Gracias, quedamos atentos.',
    'Contabilidad',
  ].join('\n');
}

function num(v: number | string | null | undefined): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function redondear(n: number): number {
  return Math.round(n * 100) / 100;
}
