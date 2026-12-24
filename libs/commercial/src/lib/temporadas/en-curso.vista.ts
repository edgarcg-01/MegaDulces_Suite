/**
 * `[PQ.97]` C2 — De lo que calcula «En curso» (`en-curso.repo.ts` → `en-curso.ts` → `luces.ts`) a lo que contesta la
 * API (`EnCursoTemporada` de `@megadulces/contracts`), y la llave con que se guarda. Pura: se prueba con renglones a mano.
 */
import type {
  EnCursoTemporada, LuzEnCurso, LuzSucursalEnCurso, TotalesEnCurso, VentanaEnCurso,
} from '@megadulces/contracts';
import type { ProductoEnCurso } from './en-curso';
import type { CabeceraEnCurso, ResultadoEnCurso } from './en-curso.repo';
import type { LuzSucursal, TotalesTemporada, Ventana } from './luces';

export interface ExtrasDeLaVista {
  /** sku → nombre en el catálogo de la Suite. */
  readonly nombres: ReadonlyMap<string, string>;
  /** season_date_id → nombre y año, para «se cuenta en» (D12). */
  readonly temporadas: ReadonlyMap<string, { readonly temporada: string; readonly year: number }>;
  readonly calculadoAt: string;
  readonly calculoMs: number;
}

/**
 * La llave de lo guardado: la empresa, la temporada-año, el día (el corte se mueve con él), las fechas de este año y
 * del anterior (la cola sale de ellas) y la huella del calendario y las decisiones. Con todo eso en la llave, corregir
 * una fecha o decidir un producto da otra llave en las dos réplicas: lo viejo ya no coincide con nadie.
 */
export function llaveEnCurso(tenant: string, cab: CabeceraEnCurso, huella: string): string {
  const e = cab.este;
  const a = cab.anterior;
  return [
    tenant, cab.season_date_id, cab.hoy,
    e.sale_from, e.sale_to, e.clearance_from ?? '-', e.colaHasta,
    a?.sale_from ?? '-', a?.sale_to ?? '-', a?.colaHasta ?? '-',
    huella,
  ].join(':');
}

/** El grupo de la temporada-año: al guardar una llave nueva, se borran las viejas del mismo grupo. */
export const grupoEnCurso = (tenant: string, seasonDateId: string): string => `${tenant}:${seasonDateId}:`;

const ventana = (w: Ventana): VentanaEnCurso => ({ desde: w.desde, hasta: w.hasta });

function sucursal(s: LuzSucursal): LuzSucursalEnCurso {
  return {
    almacen: s.almacen, tipo: s.tipo, existencia: s.existencia, en_camino: s.enCamino, demanda_resto: s.demandaResto,
    falta: s.falta, sobra: s.sobra, remate: s.remate, envia: s.envia, recibe: s.recibe, del_cedis: s.delCedis,
    falta_dinero: s.faltaDinero, sobra_dinero: s.sobraDinero, remate_dinero: s.remateDinero, envia_dinero: s.enviaDinero,
  };
}

function producto(p: ProductoEnCurso, x: ExtrasDeLaVista): LuzEnCurso {
  const l = p.luz;
  const otra = p.seCuentaEn ? x.temporadas.get(p.seCuentaEn) : undefined;
  return {
    sku: l.sku, nombre: x.nombres.get(l.sku) ?? '', grupo: l.grupo, medido: l.medido, motivo: l.motivo,
    existencia: l.existencia, en_camino: l.enCamino, venta_u14: l.ventaU14,
    demanda_resto: l.demandaResto, demanda_cola: l.demandaCola, precio: l.precio, costo: l.costo,
    costo_de_lo_que_viene: l.costoDeLoQueViene,
    falta: l.falta, sobra: l.sobra, remate: l.remate, movible: l.movible,
    falta_dinero: l.faltaDinero, sobra_dinero: l.sobraDinero, remate_dinero: l.remateDinero,
    movible_dinero: l.movibleDinero, existencia_dinero: l.existenciaDinero,
    // Si la otra temporada no se encontró, se dice igual que se cuenta allá (con su id): nunca se suma aquí.
    se_cuenta_en: p.seCuentaEn ? { season_date_id: p.seCuentaEn, temporada: otra?.temporada ?? '', year: otra?.year ?? null } : null,
    unidad_mezclada: p.unidadMezclada,
    unidad: p.unidad,
    sucursales: l.sucursales.map(sucursal),
  };
}

function totales(t: TotalesTemporada): TotalesEnCurso {
  return {
    confirmados: t.confirmados, no_medidos: t.noMedidos, falta_dinero: t.faltaDinero,
    falta_dinero_desde_una_pieza: t.faltaDineroDesdeUnaPieza, sobra_dinero: t.sobraDinero,
    remate_dinero: t.remateDinero, movible_dinero: t.movibleDinero, sin_costo: t.sinCosto,
    por_decidir: t.porDecidir, por_decidir_existencia_dinero: t.porDecidirExistenciaDinero,
    por_decidir_sin_valor: t.porDecidirSinValor,
  };
}

/** La respuesta de la API para una temporada-año que existe (la que no, la API la contesta con 404). */
export function vistaEnCurso(r: Exclude<ResultadoEnCurso, { estado: 'no_encontrada' }>, x: ExtrasDeLaVista): EnCursoTemporada {
  const c = r.cabecera;
  const base = {
    season_date_id: c.season_date_id, season_id: c.season_id, temporada: c.temporada, year: c.year, hoy: c.hoy,
    sale_from: c.este.sale_from, sale_to: c.este.sale_to, clearance_from: c.este.clearance_from,
    cola_hasta: c.este.colaHasta, con_anterior: c.anterior !== null,
    calculado_at: x.calculadoAt, calculo_ms: x.calculoMs,
  };
  if (r.estado !== 'listo') {
    return {
      ...base, estado: r.estado, corte: r.estado === 'terminada' ? r.corte : null, corte_lo_fija: null,
      factores: { resto: null, cola: null }, ventanas: null, mismas_sucursales: [], totales: null, productos: [],
    };
  }
  const e = r.enCurso;
  return {
    ...base,
    estado: 'listo', corte: e.corte, corte_lo_fija: r.quienDetiene || null, con_anterior: e.conAnterior,
    factores: { resto: e.factores.resto, cola: e.factores.cola },
    ventanas: {
      u14: ventana(e.ventanas.u14), u14_anterior: ventana(e.ventanas.u14Anterior),
      resto_anterior: e.ventanas.restoAnterior ? ventana(e.ventanas.restoAnterior) : null,
      cola_anterior: e.ventanas.colaAnterior ? ventana(e.ventanas.colaAnterior) : null,
    },
    mismas_sucursales: [...e.mismas],
    totales: totales(e.totales),
    productos: e.productos.map((p) => producto(p, x)).sort((a, b) => a.sku.localeCompare(b.sku)),
  };
}

/** Los skus y las otras temporadas que la vista necesita nombrar. */
export function porNombrar(r: ResultadoEnCurso): { readonly skus: string[]; readonly temporadas: string[] } {
  if (r.estado !== 'listo') return { skus: [], temporadas: [] };
  const ps = r.enCurso.productos;
  return {
    skus: [...new Set(ps.map((p) => p.luz.sku))],
    temporadas: [...new Set(ps.map((p) => p.seCuentaEn).filter((s): s is string => s !== null))],
  };
}
