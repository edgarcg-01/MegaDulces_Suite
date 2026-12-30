/**
 * `[RD.CAJA.6]` `[RD.CAJA.8]` Lo que la caja de ruta y la oficina comparten del camión: de qué ruta es un equipo, qué se cargó,
 * qué regresó y cómo cerró el día. Funciones PURAS: las usan el handheld, el servidor y la pantalla de la oficina.
 *
 * ⛔ Las cantidades nunca se suman entre unidades: el mismo producto sube en paquete y se vende en pieza, y restar una de la
 * otra inventa un faltante. La llave siempre es (producto, unidad).
 */
import type { EventoCaja } from './protocolo-caja';

/**
 * La ruta de un equipo es su nombre en la central: «Ruta 21», o «Ruta 21 (2)» si la ruta tiene otro. La pone quien registra
 * el equipo; no sale de quien vende, porque ningún camión tiene vendedor ligado (medido el 2026-12-28).
 */
export const rutaDelEquipo = (label: string | null | undefined): string | null => /^Ruta (\d{1,4})(?: \(\d+\))?$/.exec((label ?? '').trim())?.[1] ?? null;

/** El nombre que sigue para otro equipo de esa ruta. Los dados de baja también cuentan: un nombre no se repite. */
export function nombreDeEquipo(ruta: string, existentes: readonly string[]): string {
  const n = existentes.filter((x) => rutaDelEquipo(x) === ruta).map((x) => Number(/\((\d+)\)$/.exec(x.trim())?.[1] ?? 1));
  return 'Ruta ' + ruta + (n.length ? ' (' + (Math.max(...n) + 1) + ')' : '');
}

export interface RenglonEmbarque { sku: string; producto: string; unidad: string; cantidad: number }
/**
 * Un traspaso de Kepler (`U-D-41`) de la sucursal a la ruta que nadie ha recibido en su equipo. `nota` es lo que escribió quien
 * lo capturó; `ajuste`, que esa nota dice que corrige el inventario de la ruta y no que subió mercancía. Los dos son opcionales
 * porque hay equipos instalados con una versión que no los conoce.
 */
export interface EmbarqueDeRuta { serie: string; folio: string; fecha: string; renglones: RenglonEmbarque[]; nota?: string | null; ajuste?: boolean }

/**
 * `[RD.CAJA.12]` ¿Este traspaso corrige el inventario de la ruta? La sucursal captura con el mismo documento la carga del día y
 * el sobrante o faltante de un conteo; sólo la nota los distingue (medido en diciembre de 2026: 12 de 137 en Canindo).
 * Es una lectura de texto libre: por eso el ajuste se aparta y se explica, nunca se esconde.
 */
export const esAjusteDeInventario = (nota: string | null | undefined): boolean =>
  /\b(SOBRANTE|FALTANTE)S?\b.*\bINVE[NM]TARIO\b/i.test(nota ?? '') || /^\s*DIF(ERENCIA)?S?\.?\s+DEL?\s+EMB/i.test(nota ?? '');
/** `data_as_of`: hasta cuándo está copiado Kepler. Un traspaso más nuevo todavía no sale aquí. `null` = no se pudo medir. */
export interface EmbarquesDeRuta { ruta: string; embarques: EmbarqueDeRuta[]; generated_at: string; data_as_of: string | null }

/** Cuántos días hacia atrás se ofrece un traspaso sin recibir, y vale una carga contada antes: cubre un domingo y un festivo. */
export const DIAS_EMBARQUE = 4;

export interface RenglonContado extends RenglonEmbarque { subio: number }
export const MOTIVOS_REGRESO = ['No se vendió', 'Dañado', 'Caducado', 'Lo devolvió un cliente'] as const;
export interface RenglonRegreso { sku: string; producto: string; unidad: string; cantidad: number; motivo: string }

/** Quién recibió: el usuario, o por qué no hay nombre. */
export interface Recibio { quien: string | null; sin_comprobar: boolean }
export interface CargaDelDia extends Recibio { at: string; folio: string; renglones: number; no_coinciden: number }
/** La carga que se contó un día anterior, después de la última venta: con ésa salió hoy. */
export interface CargaPrevia { at: string; folio: string; renglones: number }
export interface RegresoDelDia extends Recibio { at: string; renglones: number; danado: number }
export interface CorteDelDia extends Recibio { at: string; contado: number; diferencia: number | null }
/** Lo que se movió de un producto en una unidad. `cambio` = subió − vendió − regresó: lo que el camión ganó o perdió en el día. */
export interface ProductoDelDia { sku: string; producto: string; unidad: string; embarque: number; subio: number; vendio: number; regreso: number; cambio: number }

export interface DiaDeRuta {
  device_id: string; ruta: string | null; warehouse_code: string;
  vendedor: string | null; practica: boolean;
  abierto_at: string | null; ultimo_recibido: string | null;
  tickets: number; vendido_con_impuestos: number;
  devueltos: number; devuelto_con_impuestos: number; devueltos_sin_mercancia: number;
  quitados: number; cancelados: number;
  cargas: CargaDelDia[]; regresos: RegresoDelDia[]; cortes: CorteDelDia[];
  carga_previa: CargaPrevia | null;
  productos: ProductoDelDia[];
  /** Lo que pide que alguien lo mire, en palabras. Vacío no quiere decir «cuadra»: sólo que nada de esto pasó. */
  por_revisar: string[];
}
/** `data_as_of`: el último movimiento que llegó de algún equipo ese día. `null` = no ha llegado ninguno. */
export interface DiasDeRutaRespuesta { fecha: string; dias: DiaDeRuta[]; generated_at: string; data_as_of: string | null }

export type EventoDeRuta = Pick<EventoCaja, 'device_id' | 'seq' | 'kind' | 'occurred_at' | 'warehouse_code' | 'actor' | 'authorized_by' | 'payload'> & { received_at?: string | null };

/** Los actos que arman el día. Lo demás del libro (renglones agregados, impresiones) no cambia ninguna cifra. */
export const ACTOS_DEL_DIA = ['turno_abierto', 'ticket_cerrado', 'ticket_devuelto', 'ticket_cancelado', 'renglon_quitado', 'carga_recibida', 'mercancia_regresada', 'corte'] as const;

const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const txt = (v: unknown): string => (typeof v === 'string' ? v : '');
const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const r3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;
const lista = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const recibio = (e: EventoDeRuta): Recibio => ({ quien: e.authorized_by, sin_comprobar: (e.payload as { autorizacion?: unknown }).autorizacion === 'pin_sin_validar' });
const cuantos = (n: number, uno: string, varios: string): string => n + ' ' + (n === 1 ? uno : varios);

/** El día de UN equipo, con sus actos en cualquier orden. `previa`: la carga que ya traía contada de un día anterior. */
export function diaDeRuta(eventos: readonly EventoDeRuta[], label: string | null, previa: CargaPrevia | null = null): DiaDeRuta {
  const es = [...eventos].sort((a, b) => a.seq - b.seq);
  const productos = new Map<string, ProductoDelDia>();
  const mover = (sku: unknown, producto: unknown, unidad: unknown, que: 'embarque' | 'subio' | 'vendio' | 'regreso', n: number) => {
    const u = txt(unidad).toUpperCase(), k = txt(sku) + '|' + u;
    const p = productos.get(k) ?? { sku: txt(sku), producto: txt(producto) || txt(sku), unidad: u, embarque: 0, subio: 0, vendio: 0, regreso: 0, cambio: 0 };
    p[que] = r3(p[que] + n);
    productos.set(k, p);
  };
  const d: DiaDeRuta = {
    device_id: es[0]?.device_id ?? '', ruta: rutaDelEquipo(label), warehouse_code: es[0]?.warehouse_code.trim() ?? '', vendedor: null, practica: false,
    abierto_at: null, ultimo_recibido: null, tickets: 0, vendido_con_impuestos: 0, devueltos: 0, devuelto_con_impuestos: 0, devueltos_sin_mercancia: 0,
    quitados: 0, cancelados: 0, cargas: [], regresos: [], cortes: [], carga_previa: previa, productos: [], por_revisar: [],
  };
  // ¿Hubo alguna carga antes de su última venta? La que se cuenta ya de regreso es para el día siguiente.
  let cargadoAlVender = true;
  const vendidos = new Map<string, Record<string, unknown>[]>();
  const noVistas = new Set<string>();
  for (const e of es) {
    const p = e.payload as Record<string, unknown>;
    if (p['practica'] === true) d.practica = true;
    if (e.received_at && (!d.ultimo_recibido || Date.parse(e.received_at) > Date.parse(d.ultimo_recibido))) d.ultimo_recibido = e.received_at;
    switch (e.kind) {
      case 'turno_abierto': d.abierto_at ??= e.occurred_at; d.vendedor = e.actor; break;
      case 'ticket_cerrado': {
        const rs = lista(p['renglones']).filter((r) => !r['quitado']);
        d.vendedor ??= e.actor;
        cargadoAlVender = !!previa || d.cargas.length > 0;
        d.tickets++; d.vendido_con_impuestos = r2(d.vendido_con_impuestos + num(p['total_con_impuestos']));
        vendidos.set(txt(p['ticket_id']), rs);
        for (const r of rs) mover(r['codigo'], r['nombre'], r['unidad'], 'vendio', num(r['cantidad']));
        break;
      }
      case 'ticket_devuelto': {
        d.devueltos++; d.devuelto_con_impuestos = r2(d.devuelto_con_impuestos + num(p['total_con_impuestos']));
        noVistas.add(txt(p['ticket_id']));
        // La mercancía devuelta vuelve al camión: deja de estar vendida.
        for (const r of vendidos.get(txt(p['ticket_id'])) ?? []) mover(r['codigo'], r['nombre'], r['unidad'], 'vendio', -num(r['cantidad']));
        break;
      }
      case 'ticket_cancelado': d.cancelados++; break;
      case 'renglon_quitado': if (p['autorizacion'] !== 'correccion_inmediata') d.quitados++; break;
      case 'carga_recibida': {
        const rs = lista(p['renglones']);
        d.cargas.push({ at: e.occurred_at, folio: txt(p['folio']), renglones: rs.length, no_coinciden: rs.filter((r) => num(r['embarque']) !== num(r['subio'])).length, ...recibio(e) });
        for (const r of rs) { mover(r['sku'], r['producto'], r['unidad'], 'embarque', num(r['embarque'])); mover(r['sku'], r['producto'], r['unidad'], 'subio', num(r['subio'])); }
        break;
      }
      case 'mercancia_regresada': {
        const rs = lista(p['renglones']);
        d.regresos.push({ at: e.occurred_at, renglones: rs.length, danado: rs.filter((r) => r['motivo'] === 'Dañado' || r['motivo'] === 'Caducado').length, ...recibio(e) });
        for (const r of rs) mover(r['sku'], r['producto'], r['unidad'], 'regreso', num(r['cantidad']));
        break;
      }
      case 'corte': {
        d.cortes.push({ at: e.occurred_at, contado: r2(num(p['contado'])), diferencia: p['diferencia'] == null ? null : r2(num(p['diferencia'])), ...recibio(e) });
        for (const x of lista(p['devoluciones'])) if (x['recibida'] === true) noVistas.delete(txt(x['ticket_id']));
        break;
      }
    }
  }
  d.devueltos_sin_mercancia = noVistas.size;
  d.productos = [...productos.values()].map((p) => ({ ...p, cambio: r3(p.subio - p.vendio - p.regreso) }))
    .sort((a, b) => a.producto.localeCompare(b.producto, 'es') || a.unidad.localeCompare(b.unidad));
  d.por_revisar = porRevisar(d, cargadoAlVender);
  return d;
}

function porRevisar(d: DiaDeRuta, cargadoAlVender: boolean): string[] {
  const x: string[] = [];
  const pesos = (n: number) => '$' + Math.abs(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  for (const c of d.cortes) {
    if (c.diferencia === null) x.push('El corte no dice cuánto debía traer');
    else if (c.diferencia) x.push((c.diferencia < 0 ? 'Faltan ' : 'Sobran ') + pesos(c.diferencia) + ' en el corte');
    if (!c.quien) x.push(c.sin_comprobar ? 'El PIN de quien recibió el corte no se comprobó' : 'Nadie recibió el corte');
  }
  for (const c of d.cargas) {
    if (c.no_coinciden) x.push(cuantos(c.no_coinciden, 'producto no coincide', 'productos no coinciden') + ' con el traspaso ' + c.folio);
    if (!c.quien) x.push(c.sin_comprobar ? 'El PIN de quien firmó la carga ' + c.folio + ' no se comprobó' : 'Nadie firmó la carga ' + c.folio);
  }
  const folios = d.cargas.map((c) => c.folio);
  for (const f of new Set(folios.filter((f, i) => folios.indexOf(f) !== i))) x.push('El traspaso ' + f + ' se recibió más de una vez');
  if (!cargadoAlVender) x.push(d.cargas.length ? 'Vendió antes de recibir carga' : 'Vendió sin recibir carga');
  for (const c of d.regresos) if (!c.quien) x.push(c.sin_comprobar ? 'El PIN de quien recibió el regreso no se comprobó' : 'Nadie recibió la mercancía que regresó');
  if (d.devueltos_sin_mercancia) x.push(cuantos(d.devueltos_sin_mercancia, 'ticket devuelto', 'tickets devueltos') + ' sin la mercancía a la vista');
  return x;
}
