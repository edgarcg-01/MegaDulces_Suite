import {
  warehouseName, type EstadoGlobalDeMas, type GlobalDeMasDto, type GlobalDeMasListaDto, type MesDeMasDto, type TasaDeMasDto, type TicketDeMasDto,
} from '@megadulces/contracts';
import { mesLargo, sumaImportes } from './tickets-sin-factura.shared';

/**
 * `[NCC.R1]` — Lo puro de **Devoluciones en la global** (`/finanzas/cortes-sucursales/devoluciones-en-global`).
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_NCC_NOTAS_CREDITO_CLIENTES.md` §3 (R1) y D3. Aquí no se cuenta dinero: el servidor ya
 * dio cada importe, su desglose por tasa, el grupo de notas que cita cada global y si alcanza. Aquí sólo se escoge qué se ve, se
 * suma lo visible en centavos y se arma la liga.
 */

/**
 * `pend` = falta compensar (ninguna nota la cita: va en la nota nueva) · `corta` = la citan notas que no alcanzan (no va en la
 * nota nueva por todo su importe: esas notas se completan o se rehacen) · `canc` = su CFDI está cancelado (ninguna nota puede
 * citarlo) · `comp` = compensadas.
 */
export type Vista = 'pend' | 'corta' | 'canc' | 'comp';
export const VISTAS: readonly Vista[] = ['pend', 'corta', 'canc', 'comp'];
export const ESTADO_DE_LA_VISTA: Record<Vista, EstadoGlobalDeMas> = { pend: 'falta', corta: 'no_alcanza', canc: 'cfdi_cancelado', comp: 'compensada' };
/** Lo que recorta «Falta compensar» desde la tira de cifras. */
export type Filtro = '' | 'repetidos' | 'sin_uuid';
export const FILTROS: readonly Filtro[] = ['repetidos', 'sin_uuid'];

/** Un renglón de la tabla por mes. */
export interface RenglonMes extends MesDeMasDto {
  id: string;
  nombre: string;
  /** «noviembre de 2026». */
  mes_largo: string;
}

/** Un renglón de la tabla de globales: la global con su sucursal por nombre y lo que se busca. */
export interface RenglonGlobal extends GlobalDeMasDto {
  id: string;
  nombre: string;
  /** Los tickets de esta global, sus facturas y sus devoluciones (como vienen y como se leen), para buscarlos. */
  buscable_tickets: string;
  /** Lo que esta global además repitió (no es devolución: va aparte), con impuestos. */
  repetido: number;
  /** Repitió algo de sus tickets: `repetido > 0`. */
  con_repetido: boolean;
}

export const idMes = (m: Pick<MesDeMasDto, 'sucursal' | 'mes' | 'estado'>): string => `${m.sucursal}|${m.mes}|${m.estado}`;
export const idGlobal = (g: Pick<GlobalDeMasDto, 'sucursal' | 'folio'>): string => `${g.sucursal}|${g.folio}`;

export function mesesDe(d: GlobalDeMasListaDto | null, vista: Vista, suc: string): RenglonMes[] {
  return (d?.meses ?? [])
    .filter((m) => m.estado === ESTADO_DE_LA_VISTA[vista] && (!suc || m.sucursal === suc))
    .map((m) => ({ ...m, id: idMes(m), nombre: warehouseName(m.sucursal), mes_largo: mesLargo(m.mes) }));
}

export function globalesDe(d: GlobalDeMasListaDto | null, vista: Vista, suc: string): RenglonGlobal[] {
  const tickets = d?.tickets ?? [];
  return (d?.globales ?? [])
    .filter((g) => g.estado === ESTADO_DE_LA_VISTA[vista] && (!suc || g.sucursal === suc))
    .map((g) => {
      const suyos = ticketsDe(tickets, g);
      const docs = suyos.flatMap((t) => [...t.facturas, ...t.notas]);
      const repetido = sumaImportes(suyos, (t) => t.importe_repetido);
      return {
        ...g, id: idGlobal(g), nombre: warehouseName(g.sucursal),
        buscable_tickets: [...suyos.map((t) => t.folio), ...docs, ...docs.map(documentoLegible)].join(' '), repetido, con_repetido: repetido > 0,
      };
    });
}

export function pasaFiltro(g: RenglonGlobal, f: Filtro): boolean {
  if (f === 'repetidos') return g.con_repetido;
  if (f === 'sin_uuid') return !g.uuid && !g.cfdi_cancelado;
  return true;
}

/** Los tickets que una global facturó de más. */
export function ticketsDe(tickets: readonly TicketDeMasDto[], g: Pick<GlobalDeMasDto, 'sucursal' | 'folio'>): TicketDeMasDto[] {
  return tickets.filter((t) => t.sucursal === g.sucursal && t.global === g.folio);
}

/** Cuántos tickets distintos hay detrás de unas globales: un ticket repartido entre dos globales cuenta una vez, como en «Por mes». */
export function ticketsDistintos(tickets: readonly TicketDeMasDto[], globales: readonly Pick<GlobalDeMasDto, 'sucursal' | 'folio'>[]): number {
  const llaves = new Set(globales.map(idGlobal));
  return new Set(tickets.filter((t) => llaves.has(idGlobal({ sucursal: t.sucursal, folio: t.global }))).map((t) => `${t.sucursal}|${t.caja}|${t.folio}`)).size;
}

/** Las globales de un renglón del mes (mismas sucursal, mes y estado). */
export function globalesDelMes(globales: readonly RenglonGlobal[], m: Pick<MesDeMasDto, 'sucursal' | 'mes' | 'estado'>): RenglonGlobal[] {
  return globales.filter((g) => g.sucursal === m.sucursal && g.fecha.slice(0, 7) === m.mes && g.estado === m.estado);
}

/**
 * Los folios fiscales para pegar en la nota, uno por renglón. Las globales cuyo CFDI no ha llegado a la Suite no van, y se
 * cuentan aparte (se toma de Kepler); las de CFDI cancelado no van ni se cuentan: tienen su propia vista.
 */
export function foliosFiscales(globales: readonly Pick<GlobalDeMasDto, 'uuid' | 'cfdi_cancelado'>[]): { texto: string; n: number; sinLlegar: number } {
  const uuids = globales.map((g) => g.uuid).filter((u): u is string => !!u);
  return { texto: uuids.join('\n'), n: uuids.length, sinLlegar: globales.filter((g) => !g.uuid && !g.cfdi_cancelado).length };
}

/**
 * Lo que les falta a las notas que no alcanzan, contando cada grupo una vez (notas y globales que se citan entre sí: una nota
 * por mes cita varias globales, y dos notas pueden citar la misma): es lo que tendría que llevar una nota que las complete.
 */
export function faltaDeLasNotas(globales: readonly Pick<GlobalDeMasDto, 'grupo'>[]): { grupos: number; notas: number; importe: number } {
  const porGrupo = new Map<string, { notas: number; falta: number }>();
  for (const { grupo } of globales) if (grupo && grupo.falta > 0) porGrupo.set(grupo.id, grupo);
  const xs = [...porGrupo.values()];
  return { grupos: xs.length, notas: xs.reduce((a, x) => a + x.notas, 0), importe: sumaImportes(xs, (x) => x.falta) };
}

/**
 * Lo que dice la tira de arriba y el control de vistas, de las cuatro vistas a la vez (las que no se ven también cuentan: son a
 * un clic). Lo de `falta` es sólo lo que va en una nota nueva; sus conteos son filtros de esa lista (`pasaFiltro`): la cifra y
 * lo que se abre cuentan lo mismo. De `corta` se cuenta lo que les falta a sus notas, no lo que llevan las globales.
 */
export function cifras(d: GlobalDeMasListaDto | null, suc: string): {
  falta: { globales: number; importe: number; meses: number; sinFolioFiscal: number; repetidos: number; repetido: number };
  corta: { globales: number; grupos: number; notas: number; importe: number };
  canceladas: { globales: number; importe: number };
  compensadas: { globales: number };
} {
  const falta = globalesDe(d, 'pend', suc);
  const corta = globalesDe(d, 'corta', suc);
  const canceladas = globalesDe(d, 'canc', suc);
  const conRepetido = falta.filter((g) => pasaFiltro(g, 'repetidos'));
  return {
    falta: {
      globales: falta.length, importe: sumaImportes(falta, (g) => g.importe), meses: mesesDe(d, 'pend', suc).length,
      sinFolioFiscal: falta.filter((g) => pasaFiltro(g, 'sin_uuid')).length, repetidos: conRepetido.length, repetido: sumaImportes(conRepetido, (g) => g.repetido),
    },
    corta: { globales: corta.length, ...faltaDeLasNotas(corta) },
    canceladas: { globales: canceladas.length, importe: sumaImportes(canceladas, (g) => g.importe) },
    compensadas: { globales: globalesDe(d, 'comp', suc).length },
  };
}

/** «IVA 16 %» o «IVA 16 % · IEPS 8 %»; la tasa que no es de la casa se dice, no se adivina. */
export function tasaEnPalabras(t: Pick<TasaDeMasDto, 'iva' | 'ieps'>): string {
  if (t.iva === null || t.ieps === null) return 'Tasa sin reconocer';
  return t.ieps ? `IVA ${t.iva} % · IEPS ${t.ieps} %` : `IVA ${t.iva} %`;
}

/** La suma del desglose, en centavos, para el pie. Con una tasa sin reconocer, la base y los impuestos no se suman. */
export function sumaTasas(xs: readonly TasaDeMasDto[]): { base: number | null; impuesto_ieps: number | null; impuesto_iva: number | null; total: number } {
  const sinTasa = xs.some((x) => x.base === null);
  return {
    base: sinTasa ? null : sumaImportes(xs, (x) => x.base),
    impuesto_ieps: sinTasa ? null : sumaImportes(xs, (x) => x.impuesto_ieps),
    impuesto_iva: sinTasa ? null : sumaImportes(xs, (x) => x.impuesto_iva),
    total: sumaImportes(xs, (x) => x.total),
  };
}

/**
 * Un documento de Kepler como lo escribe la gente: `UD1201-0000050` → «U-D-12 0000050 · caja 1». Lo que no tiene esa forma
 * se deja como llegó.
 */
export function documentoLegible(doc: string): string {
  const m = /^U([AD])(\d{2})(\d{2})-(.+)$/.exec(doc);
  return m ? `U-${m[1]}-${Number(m[2])} ${m[4]} · caja ${Number(m[3])}` : doc;
}

/** La siguiente global en el orden en que se ve la lista, o `null` si es la última o no está en ella. */
export function siguienteDe<T extends { id: string }>(lista: readonly T[], id: string): T | null {
  const i = lista.findIndex((x) => x.id === id);
  return i >= 0 && i + 1 < lista.length ? lista[i + 1] : null;
}

const DIA_MS = 86_400_000;
const sumarDias = (iso: string, n: number): string => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);

/** Lo más largo que deja escoger Factura global (`DIAS_MAXIMOS` de su servicio: menos de 31 días). */
const DIAS_FACTURA_GLOBAL = 30;

/**
 * La global en la pestaña Factura global, que cuenta por día de VENTA: sus timbradas, buscando su folio, desde el día en que se
 * vendió su ticket más viejo (ahí aparece como «de más»), o la semana que termina el día de la global si es más corta, hasta
 * ese día; nunca después de ayer, que es lo último que esa pestaña deja escoger, ni más de lo que deja escoger.
 */
export function ligaFacturaGlobal(g: Pick<GlobalDeMasDto, 'sucursal' | 'folio' | 'fecha'>, hoy: string, ventaMasVieja?: string): Record<string, string> {
  const ayer = sumarDias(hoy, -1);
  const hasta = g.fecha < ayer ? g.fecha : ayer;
  const semana = sumarDias(hasta, -6);
  const tope = sumarDias(hasta, -DIAS_FACTURA_GLOBAL);
  const desde = !ventaMasVieja || ventaMasVieja >= semana ? semana : ventaMasVieja > tope ? ventaMasVieja : tope;
  return { vista: 'hist', sucursal: g.sucursal, q: g.folio, desde, hasta };
}
