import { Injectable, BadRequestException, Logger, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'crypto';
import type { Knex } from 'knex';
import { mecanicaDePromocion, type MecanicaPromocion } from '@megadulces/contracts';
import { TenantCacheService, TenantKnexService, TenantContextService, todayMx } from '@megadulces/platform-core';
import {
  Canal, CANALES, CANAL_TEXTO, Semana, Periodo, TipoIncentivo, Redondeo,
  esCanal, resolverSemana, resolverPeriodo, periodoDeSemana, factorObjetivo, MAX_DIAS_PERIODO, sumarDias, cubrimiento, puntaje, ordenarRanking, promedioGeneral,
  objetivoSugerido, unidadesDePago, textoRegla, lunesDe,
  identificarProductos, ProductosDePromo, MetodoProducto, CandidatoProducto,
} from './mkt-ranking.logic';
import { leerQuienTrabajaLasRutas, QuienTrabajaLasRutas, FuenteQuien } from '../rutas/quien-trabaja-la-ruta';
import {
  armarRankings, LineaVenta, ObjetivoParticipante, PromoVenta, RankingsVenta, SucursalInfo, VendedorVenta, FiltroVenta, SIN_ZONA,
  enFiltro, esPiso, PREFIJO_PISO, claveVendedorKepler, cajasDeProductos, CajasProducto,
} from './mkt-venta.logic';
import { leerPromosKepler, PromoKepler } from './mkt-promos-kepler';
import { clasificarCodigos, restarDias, VENTANA_LIBRE_DIAS, type CodigoLibreOcupado, type VentaReciente } from './mkt-codigos-libres.logic';
import { HISTORIA_DESDE as HISTORIA_KEPLER_DESDE } from '../commercial-promo-agreements/promo-agreements.codigo-kepler';
import { armarPlantilla, clavesDePuesto, puestosSinVenta, type PuestoDeRuta, type PuestoSinVenta, type VentaDeClave } from './mkt-plantilla-ruta.logic';

/**
 * `[MKT.46]` La venta VECINAL se registra dos veces en Kepler: el ticket (U-D-10) y su re-factura
 * (U-D-12, `es_refactura`). Medido en prod (2026-11-25, sólo lectura, 26-oct → 22-nov): de 162
 * líneas de re-factura con promoción, 159 (98 %) tienen su ticket gemelo (mismo cliente, producto y
 * cantidad, ≤3 días antes) contra 68 (42 %) del placebo con OTRO cliente; contar las dos inflaba la
 * venta vecinal de promociones 88 % (1,367 paquetes contra ~728). Toda lectura de la línea lo excluye.
 */
const SIN_REFACTURA = 'es_refactura IS NOT TRUE';

/**
 * `[MKT.29]` La venta de las CAMIONETAS de ruta directa. Kepler central no la tiene por ruta: cada
 * camioneta corre su propio Kepler y lo sube (push) a `analytics.v_route_sales_lines` — la misma fuente
 * que `/comercial/ventas-por-ruta` y el motor de comisiones de RD (contrastada contra el Excel de
 * comisiones: 312 celdas, razón 1.0001, `FASE_RD_INDICADORES_RUTA.md` §2.4a). La sucursal de cada
 * camioneta es la de su sucursal padre en `wincaja.branches` (21–28 → 01, 501–505 → 06), igual que
 * en Ventas por ruta. Medido en prod el 2026-11-18 (sólo lectura):
 *  · misma unidad que la línea de Kepler: precio unitario en la misma escala en 966 de 971 SKU;
 *  · NO duplica la clave `06:30001` de Kepler (venta capturada en la sucursal de Canindo): renglones
 *    gemelos 521 de 2,484 contra 418 del placebo (rutas de otra plaza) → venta distinta, se suma;
 *  · desde septiembre la ruta directa llega sólo por push (la fuente `wincaja` ya no trae);
 *  · 115 ms la semana, 198 ms cinco semanas; sin tenant en la sesión, 0 filas.
 * La clave del participante es `ruta:<número>` (no choca con las `sucursal:código` de Kepler).
 */
const CAMIONETAS_FROM = `analytics.v_route_sales_lines sl
  JOIN wincaja.branches b ON b.tenant_id = sl.tenant_id AND b.source_branch = sl.source_branch AND b.is_route
  JOIN wincaja.branches pb ON pb.tenant_id = b.tenant_id AND pb.source_branch = b.parent_branch`;
const CAMIONETAS_WHERE = `sl.tenant_id = public.current_tenant_id() AND sl.source = 'push' AND sl.sale_channel = 'ruta_venta'`;
const CAMIONETA_SUCURSAL = `COALESCE(pb.kepler_code, pb.warehouse_code)`;
const CAMIONETA_CLAVE = `'ruta:' || sl.source_branch`;
export const PREFIJO_CAMIONETA = 'ruta:';

/**
 * `[MKT.10]` — Ranking de promociones y sus incentivos, en vivo desde Kepler.
 *
 * ── De dónde sale cada número ─────────────────────────────────────────────────────────────────
 *  · VENTA: `analytics.v_kepler_sales_lines` (la línea de venta canónica: sin cancelados, sin la
 *    factura global U-D-6 que duplica tickets, cada documento en SU plaza). Se cuenta la CANTIDAD
 *    del código de promo = veces que se aplicó. Contrastado contra el Excel de la semana 45: 81 %
 *    exacto, 88 % con ±1; el resto son errores del Excel (ver la migración `[MKT.9]`).
 *  · EXISTENCIA del código (los regalos disponibles): `analytics.v_erp_stock_on_hand`, según
 *    Kepler — el Excel traía un conteo físico con unidades mezcladas.
 *  · CAJAS de un incentivo: cantidad base ÷ `analytics.v_kepler_unit_ladder.factor_caja`, la
 *    escalera de Kepler de ESA sucursal. Sin factor, la cantidad se declara sin resolver.
 *
 * Medido en prod (2026-11-11): la semana del ranking sobre la línea, 93 códigos, 0.43–0.58 s
 * (la línea trae la descripción con que se vendió: detecta un código reutilizado). Incentivos y
 * sugerido miran semanas o meses y leen `analytics.mv_kepler_sales_daily` (2 meses en 259 ms; sus
 * unidades base cuadraron con la línea en 21 de 21 cruces). El sugerido es una ACCIÓN, no carga.
 */

export interface PromoMkt {
  id: string;
  code: string;
  descripcion_kepler: string | null;
  mecanica: string;
  vigencia_desde: string;
  vigencia_hasta: string | null;
  canales: Canal[];
  warehouse_codes: string[] | null;
  activo: boolean;
  notas: string | null;
  objetivos: number;
  updated_at: string;
  updated_by_username: string | null;
  /** `[MKT.15]` Qué producto activa la promoción, derivado de los tickets (sólo en el listado). */
  productos?: ProductosDePromo;
  /**
   * `[MKT.24]` El proveedor: el que asignó Mercadotecnia o, si no asignó, el del PRODUCTO que activa
   * la promo (`proveedor_fuente`). NULL = ninguno de los dos.
   */
  proveedor?: ProveedorPromo | null;
  /** `[MKT.24]` De dónde salió el proveedor: `asignado` (Mercadotecnia) · `producto` (derivado) · NULL. */
  proveedor_fuente?: FuenteProveedor;
  /** `[MKT.58]` La última venta dentro de la ventana que se leyó (el periodo y sus 4 semanas previas). */
  ultima_venta?: string | null;
  /** `[MKT.58]` La misma, por canal × sucursal (la pantalla la filtra igual que clasifica). */
  ultimas?: Array<{ canal: Canal; warehouse_code: string; fecha: string }>;
}

/** `[MKT.24]` De dónde salió el proveedor de una promo. */
export type FuenteProveedor = 'asignado' | 'producto' | null;

/** `[MKT.24]` Un proveedor de `catalog.suppliers`, con su clave de Kepler. */
export interface ProveedorPromo { id: string; code: string; name: string }

/** `[MKT.24]` Valor del filtro «sin proveedor asignado». */
export const SIN_PROVEEDOR = 'sin';

/**
 * `[MKT.24]` El proveedor de una promo por su PRODUCTO: el de los productos que la activan
 * (`[MKT.15]`, ticket + nombre), sólo si TODOS tienen proveedor y es el MISMO. Si uno no tiene o
 * hay dos distintos, no se adivina: NULL. Medido en prod (2026-11-13, 108 promos de 5 semanas): 57
 * con un solo proveedor y nombre que lo confirma (VOLT → AJEMEX, Kisses → Hershey, Nutresa →
 * Tresmontes Lucchetti); 5 con varios; 46 sin producto identificado.
 */
export function proveedorDelProducto(deProductos: Array<ProveedorPromo | null | undefined>): ProveedorPromo | null {
  if (!deProductos.length || deProductos.some((p) => !p)) return null;
  const ids = new Set(deProductos.map((p) => p!.id));
  return ids.size === 1 ? deProductos[0]! : null;
}

/**
 * `[MKT.24]` Los proveedores de un conjunto de promos, con cuántas tiene cada uno: por nombre, y
 * «Sin proveedor asignado» al final — es lo que falta, se cuenta, no se esconde.
 */
export function listaProveedores(promos: Array<{ proveedor?: ProveedorPromo | null }>): RankingSemana['proveedores_lista'] {
  const de = new Map<string, { id: string; code: string; name: string; promos: number }>();
  let sin = 0;
  for (const p of promos) {
    if (!p.proveedor) { sin++; continue; }
    const a = de.get(p.proveedor.id) ?? { ...p.proveedor, promos: 0 };
    a.promos++;
    de.set(p.proveedor.id, a);
  }
  const lista: RankingSemana['proveedores_lista'] = [...de.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  if (sin) lista.push({ id: null, code: null, name: 'Sin proveedor asignado', promos: sin });
  return lista;
}

/** `[MKT.15]` La venta de la semana de un producto de la promoción, en el participante. */
export interface VentaProductoPromo {
  sku: string;
  nombre: string | null;
  /** Unidades base de Kepler (`qty` de la línea canónica). */
  unidades: number;
  /** unidades ÷ factor de caja de la ficha de ESA sucursal; NULL = sin factor (se declara). */
  cajas: number | null;
}

export interface PromoDto {
  code?: string;
  descripcion_kepler?: string | null;
  mecanica?: string;
  vigencia_desde?: string;
  vigencia_hasta?: string | null;
  canales?: string[];
  warehouse_codes?: string[] | null;
  activo?: boolean;
  notas?: string | null;
}

export interface ObjetivoDto {
  warehouse_code: string;
  canal: string;
  vendor_code?: string;
  objetivo_semanal: number | null;
  fuente?: 'sugerido' | 'manual';
}

/** `[MKT.17]` El objetivo dinámico de un participante en una promo, para una semana. */
export interface ObjetivoDinamico {
  promo_id: string; warehouse_code: string; canal: Canal; vendor_code: string; vendor_name: string;
  sugerido: number | null; semanas_historia: number;
}

export interface Quien { id?: string; username?: string }

export interface RenglonRanking {
  promo_id: string;
  code: string;
  mecanica: string;
  objetivo: number | null;
  /** `fijo` = lo fijó Marketing (gana) · `dinamico` = promedio de las 4 semanas previas, recalculado cada semana. */
  objetivo_fuente: 'fijo' | 'dinamico' | null;
  venta: number;
  cubrimiento: number | null;
  /** Existencia del código en Kepler (sólo canal mostrador). NULL = sin dato. */
  existencia: number | null;
  /** La descripción con la que se vendió no es la del alta: el código cambió de promo en Kepler. */
  descripcion_distinta: boolean;
  /** `[MKT.15]` El producto que activa la promoción y lo que se vendió de él en la semana. */
  productos: VentaProductoPromo[];
  productos_metodo: MetodoProducto;
  productos_nota: string;
}

export interface ParticipanteRanking {
  clave: string;
  warehouse_code: string;
  warehouse_name: string;
  vendor_code: string;
  nombre: string;
  lugar: number | null;
  puntaje: number | null;
  con_objetivo: number;
  sin_objetivo: number;
  cumplidas: number;
  sin_venta: number;
  promos: RenglonRanking[];
  /**
   * `[MKT.28]`/`[MKT.29]` Fuera de mostrador, de dónde sale `nombre` (`rutas/quien-trabaja-la-ruta.ts`):
   * `comision` = el chofer al que se le paga la comisión de la ruta; `asignacion` = la persona que la
   * Suite tiene asignada a la ruta; `kepler` = el nombre que trae Kepler (suele ser el de la ruta, no
   * el de quien vende); `sin_dato` = nadie, el nombre es «Ruta N». NULL en mostrador.
   */
  vendedor_fuente?: FuenteQuien | 'sin_dato' | null;
  /** `[MKT.28]` La clave de la ruta (Kepler `1V001`, camioneta `501`); NULL en mostrador. */
  ruta?: string | null;
  /** `[MKT.28]` Otras personas asignadas a la misma ruta en la Suite, además de `nombre`. */
  otros_vendedores?: string[];
}

export interface RankingSemana {
  semana: Semana;
  canal: Canal;
  canal_texto: string;
  promos_vigentes: number;
  /** `[MKT.16]` Todas las promos vigentes del canal, para el filtro (aunque se pida una sola). */
  promos_lista: Array<{ id: string; code: string; mecanica: string; proveedor_id: string | null }>;
  /** La promo pedida en el filtro; NULL = todas (o el id no es una promo vigente de este canal). */
  promo_filtrada: string | null;
  /**
   * `[MKT.24]` Los proveedores de las promos del canal, con cuántas tiene cada uno, para el filtro;
   * `id: null` = las que nadie ha asignado (siempre al final, si hay).
   */
  proveedores_lista: Array<{ id: string | null; code: string | null; name: string; promos: number }>;
  /** `[MKT.24]` El proveedor pedido (`id` o `'sin'`); NULL = todos. */
  proveedor_filtrado: string | null;
  promedio_general: number | null;
  participantes: ParticipanteRanking[];
  /** `[MKT.16]` El ranking de promociones: cada promo, con los participantes que la tienen. */
  promos_ranking: PromoEnRanking[];
  /** `[MKT.18]` Quién vendió en el mostrador (lo escriben las cajeras); NULL en los otros canales. */
  vendedoras: VendedorasSemana | null;
  /**
   * `[MKT.27]` Los códigos de barras de cada producto que activa una promo (`sku → códigos`), para
   * buscar con la pistola dentro del detalle. Una sola vez por respuesta, no por renglón. Sale de
   * `catalog.product_barcodes` (principal + secundarios, Kepler y Wincaja). NULL = no se pudo leer:
   * la pantalla lo declara, no lo pinta como «ninguna coincide».
   */
  codigos_barras: Record<string, string[]> | null;
  criterio: string;
  consultado_at: string;
}

/** `[MKT.18]` El ranking por vendedora del mostrador y qué tanto está capturado. */
export interface VendedorasSemana {
  /** Tickets de mostrador con alguna promo del ranking en la semana (Kepler). */
  tickets_con_promo: number;
  /** De ésos, cuántos tienen vendedora escrita por la cajera. */
  tickets_con_vendedora: number;
  personas: Array<{
    lugar: number; warehouse_code: string; warehouse_name: string; person_code: string; nombre: string;
    tickets: number; aplicaciones: number;
    promos: Array<{ code: string; mecanica: string; cantidad: number }>;
  }>;
  /** Por sucursal: tickets con promo y capturados (para decir dónde falta). */
  por_sucursal: Array<{ warehouse_code: string; tickets_con_promo: number; tickets_con_vendedora: number }>;
}

export interface PromoEnRanking {
  promo_id: string;
  code: string;
  nombre: string;
  /** `[MKT.24]` NULL = ni asignado ni derivable del producto. */
  proveedor: ProveedorPromo | null;
  proveedor_fuente: FuenteProveedor;
  productos: string[];
  productos_metodo: MetodoProducto;
  participantes: number;
  venta_total: number;
  objetivo_total: number;
  lugar: number | null;
  /** Promedio del cubrimiento con tope entre los participantes CON objetivo. */
  puntaje: number | null;
  con_objetivo: number;
  sin_objetivo: number;
  /** Participantes que llegaron a su objetivo. */
  cumplidas: number;
  sin_venta: number;
}

/** `[MKT.30]` Un vendedor del ranking de vendedores, con su nombre y de dónde sale. */
export interface VendedorVentaDto extends VendedorVenta {
  nombre: string;
  warehouse_name: string;
  /** Debajo del nombre: la ruta, la camioneta o cuántos tickets le asignó la cajera. */
  detalle: string;
  /**
   * De dónde sale el nombre: `cajera` (la asignó en su arqueo) · `comision` · `asignacion` (Suite) ·
   * `kepler` (el nombre que trae Kepler, suele ser el de la ruta) · `sin_dato` (camioneta sin chofer).
   */
  fuente: FuenteQuien | 'cajera' | 'kepler' | 'sin_dato' | 'piso';
}

/** `[MKT.58]` Una promoción que Kepler marca y que no vendió en el periodo ni en sus 4 semanas previas. */
export interface PromoNoActiva {
  code: string;
  nombre: string;
  /** La última venta en toda la historia del ODS; `null` = nunca vendida ahí (puede ser nueva o un código muerto). */
  ultima_venta: string | null;
  tipo_mecanica: MecanicaPromocion;
}

/** `[MKT.58]` Quien vendió algo (lo que sea) en el periodo: la base para listar también a quien no vendió promociones. */
export interface VendedorActividad {
  /** La misma llave que `VendedorVenta.clave` (`canal|sucursal|vendedor`): así se unen. */
  clave: string;
  canal: Canal;
  warehouse_code: string;
  warehouse_name: string;
  vendedor: string;
  nombre: string;
  detalle: string;
  fuente: VendedorVentaDto['fuente'];
  /** Tickets del periodo (todo producto). */
  tickets: number;
}

/** `[MKT.58]` Lo que la pantalla pide aparte del ranking. */
export interface VentaComplemento {
  semana: Periodo;
  no_activas: PromoNoActiva[];
  vendedores_actividad: VendedorActividad[];
  /**
   * Lo que Kepler marca como promoción y NO entra en ninguna vista, dicho: `desactivadas` = Mercadotecnia la sacó
   * del ranking; `otros_canales` = vendió en la ventana, pero sólo fuera de los 4 canales (p. ej. a crédito).
   */
  fuera: { desactivadas: number; otros_canales: number };
  /**
   * Los de la PLANTILLA de rutas (vecinal y camionetas) que no aparecen en la actividad de su canal: no vendieron
   * nada (`sin_venta`) o vendieron por otro canal (`otro_canal`). `null` = no se pudo leer la plantilla (no es «nadie»).
   * Telemarketing no tiene plantilla en la Suite.
   */
  vendedores_sin_venta: Array<PuestoSinVenta & { nombre: string; detalle: string; warehouse_name: string; fuente: VendedorVentaDto['fuente'] }> | null;
  /** Cuántos puestos tiene la plantilla (sin filtro): 0 = no hay plantilla, y la pantalla no puede decir «todos vendieron». */
  plantilla_rutas: { vecinal: number; camionetas: number } | null;
  consultado_at: string;
}

interface ActividadFila { canal: Canal; warehouse_code: string; vendor_code: string; vendor_name: string | null; tickets: number }

/**
 * `[MKT.30]` El objetivo de una promoción en Sucursales (mostrador), por sucursal y a la semana, para el
 * botón «Objetivos». `fijo` = el que fijó Mercadotecnia si es el MISMO en todas sus sucursales (`mixto`
 * = hay valores distintos: se cambian en Objetivos, por sucursal). `automatico` = el promedio de sus
 * sucursales del dinámico, hacia arriba. `sucursales` = dónde aplica (a las que se escribe al guardar).
 */
export interface ObjetivoSucursal { fijo: number | null; mixto: boolean; automatico: number | null; sucursales: string[] }

/** `[MKT.30]`/`[MKT.31]` Los dos rankings de la semana: promociones (toda la venta) y vendedores (lo cargado). */
export interface VentaSemana {
  /** `[MKT.51]` La semana o el rango libre (`rango: true`, `desde`…`domingo`, `dias`). */
  semana: Periodo;
  filtro: { canal: Canal | null; sucursal: string | null; zona: string | null };
  /** Las sucursales que vendieron alguna promoción en la semana (para el filtro), con su zona. */
  sucursales_lista: Array<{ code: string; nombre: string; zona: string }>;
  zonas_lista: string[];
  totales: RankingsVenta['totales'];
  sucursal_top: RankingsVenta['sucursal_top'];
  promos: Array<PromoVenta & {
    productos_nombres: string[];
    /** `[MKT.27]` Para buscar con la pistola: el código de barras se resuelve a estos SKU. */
    productos_skus: string[];
    productos_metodo: MetodoProducto;
    /** `[MKT.24]` El proveedor (asignado o del producto), para buscarlo; NULL = ninguno. */
    proveedor: string | null;
    objetivo_sucursal: ObjetivoSucursal;
    /** `[MKT.56]` Compra y te regalan, combo, 1 en N… derivada del nombre (no confundir con `mecanica`, que aquí es el TEXTO de la promo); `sin_clasificar` nunca se adivina. */
    tipo_mecanica: MecanicaPromocion;
    /** `[MKT.64]` Toda la venta, en cajas, del producto que la activa (no sólo con la promoción); NULL = sin producto identificado. */
    productos_cajas: CajasProducto | null;
  }>;
  /** `[MKT.27]` Códigos de barras de los productos (`sku → códigos`); NULL = no se pudieron leer. */
  codigos_barras: Record<string, string[]> | null;
  vendedores: VendedorVentaDto[];
  mostrador: RankingsVenta['mostrador'];
  /**
   * Si el dinero de cada canal ya se contrastó contra Kepler (`kdm1.c16`). Mostrador sí (semana 46:
   * 0.012 %, doc de fase §6k); Vecinal, Ruta directa y Telemarketing NO: la pantalla lo declara.
   */
  dinero_contrastado: Record<Canal, boolean>;
  criterio: string;
  consultado_at: string;
}

/** `[MKT.31]` Ver `VentaSemana.dinero_contrastado`. Cambiar a `true` sólo con la medición en el doc de fase. */
export const DINERO_CONTRASTADO: Record<Canal, boolean> = { mostrador: true, preventa: false, ruta: false, mayoreo: false };

const CRITERIO_VENTA =
  'Ranking de promociones: TODA la venta de la semana (lunes a domingo), se le haya cargado a un vendedor o no; '
  + 'paquetes = veces que se aplicó el código de la promoción en Kepler (en Ruta directa, también lo que sube cada camioneta). '
  + 'Dinero = lo que pagó el cliente, con impuestos, por los productos que activan la promoción en los tickets donde se aplicó; '
  + 'es un piso: una promoción de marca puede llevar más productos de la marca. Sin producto identificado no hay dinero («sin dato»). '
  + 'En los totales un producto que activa dos promociones se cuenta una vez. '
  + 'Objetivo = el que fijó Mercadotecnia o, si no fijó, el promedio de las 4 semanas anteriores. '
  + 'Zona = la de la sucursal donde se facturó; sin zona asignada, «Sin zona». '
  + 'Ranking de vendedores: sólo lo que se le cargó a cada uno. Sucursales: los tickets que la cajera le asignó en su arqueo; '
  + 'Ruta vecinal y Telemarketing: la ruta o clave del documento en Kepler y quien la tiene asignada; Ruta directa: la camioneta y su chofer. '
  + 'Precio = lo que pagó el cliente por un paquete, en promedio.';

/** `[MKT.68]` Códigos de promoción de Kepler, libres u ocupados para unas fechas. */
export interface CodigosLibres {
  hoy: string;
  /** Las fechas de la promoción que se arma; `hasta` nulo = hasta agotar. */
  ventana: { desde: string; hasta: string | null };
  ventana_dias: number;
  /** Desde qué día cuenta la venta reciente (línea de Kepler + camionetas). */
  desde_venta: string;
  /** Desde dónde llega la última venta histórica de Kepler. */
  historia_desde: string;
  libres: number;
  ocupados: number;
  codigos: CodigoLibreOcupado[];
  consultado_at: string;
}

export interface IncentivoDto {
  nombre?: string;
  tipo?: string;
  pago?: number;
  base_monto?: number | null;
  redondeo?: string;
  skus?: string[];
  vigencia_desde?: string;
  vigencia_hasta?: string | null;
  canales?: string[];
  warehouse_codes?: string[] | null;
  activo?: boolean;
  notas?: string | null;
}

export interface Incentivo {
  id: string;
  nombre: string;
  tipo: TipoIncentivo;
  regla: string;
  pago: number;
  base_monto: number | null;
  redondeo: Redondeo;
  skus: string[];
  productos: Array<{ sku: string; nombre: string | null }>;
  vigencia_desde: string;
  vigencia_hasta: string | null;
  canales: Canal[];
  warehouse_codes: string[] | null;
  activo: boolean;
  notas: string | null;
}

export interface ResultadoIncentivo {
  warehouse_code: string;
  warehouse_name: string;
  vendor_code: string;
  vendor_name: string;
  canal: Canal | null;
  semana_cantidad: number;
  acumulado_cantidad: number;
  acumulado_unidades: number;
  acumulado_pago: number;
  semana_pago: number;
  /** Cantidad que no se pudo convertir a cajas (sin factor en la ficha de Kepler). */
  sin_resolver: number;
}

export interface IncentivoConResultado extends Incentivo {
  resultados: ResultadoIncentivo[];
  total_semana: number;
  total_acumulado: number;
  medido: boolean;
  nota_medicion: string | null;
}

const TIPOS: readonly TipoIncentivo[] = ['por_caja', 'por_unidad', 'por_monto', 'por_cliente', 'por_captura'];
/** `[MKT.26]` Cuánto vive en caché el producto identificado de cada promo. */
const PRODUCTOS_TTL_MS = 10 * 60_000;
/** `[MKT.58]` La última venta histórica cambia despacio: 30 min. */
const ULTIMAS_VENTAS_TTL_MS = 30 * 60_000;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const CODIGO = /^[0-9A-Za-z]{1,20}$/;
/** `[MKT.22]` Una promo de Kepler sin renglón propio todavía: su id es el código con prefijo. */
export const ID_KEPLER = /^k-([0-9A-Za-z]{1,20})$/;
export const idKepler = (code: string): string => `k-${code}`;
/** El id de una promo: UUID de su renglón o `k-<código>`. */
export const esIdPromo = (id: string): boolean => ID_KEPLER.test(id) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

const n = (v: unknown): number => (v === null || v === undefined || v === '' ? 0 : Number(v));
const nOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
/** Una `date` de pg llega como Date en medianoche UTC: se formatea en UTC (GOTCHAS, Fase LC). */
const ymd = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));
const ymdOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : ymd(v));
/** Para comparar descripciones de Kepler sin que un espacio o una mayúscula las haga distintas. */
const normal = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toUpperCase();

@Injectable()
export class MktRankingService {
  private readonly logger = new Logger(MktRankingService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    // `[MKT.26]` Opcional, como en margin-engine: sin Redis (o en pruebas) se calcula sin caché.
    @Optional() private readonly cache?: TenantCacheService,
  ) {}

  /**
   * `[MKT.26]` `productosDePromos` con caché por tenant (Redis, 10 min). El producto se deduce de 4
   * semanas de tickets y casi no cambia; recalcularlo en cada cambio de filtro o de canal costaba
   * ~1.5 s (medido en prod). La llave son los códigos y sus ventanas: otra semana es otra llave.
   */
  private async productosConCache(
    trx: Knex.Transaction,
    pedidos: Array<{ code: string; descripcion: string | null; desde: string; hasta: string }>,
  ): Promise<Map<string, ProductosDePromo>> {
    if (!this.cache) return this.productosDePromos(trx, pedidos);
    const firma = [...pedidos].sort((a, b) => a.code.localeCompare(b.code) || a.desde.localeCompare(b.desde))
      .map((p) => `${p.code}|${p.desde}|${p.hasta}|${p.descripcion ?? ''}`).join('\n');
    const llave = 'mkt-ranking:productos:' + createHash('sha1').update(firma).digest('hex');
    const pares = await this.cache.getOrSet(llave, PRODUCTOS_TTL_MS, async () => [...(await this.productosDePromos(trx, pedidos)).entries()]);
    return new Map(pares);
  }

  /** `[MKT.45]` Los códigos de promoción según Kepler (`leerPromosKepler`, ~0.5 s en prod), en caché 10 min. */
  private async promosKepler(trx: Knex.Transaction): Promise<Map<string, PromoKepler>> {
    if (!this.cache) return leerPromosKepler(trx);
    const pares = await this.cache.getOrSet('mkt-ranking:promos-kepler', PRODUCTOS_TTL_MS, async () => [...(await leerPromosKepler(trx)).entries()]);
    return new Map(pares);
  }

  /**
   * `[MKT.45]`/`[MKT.46]` La historia (4 semanas antes de `s` y `s` misma) que la venta diaria
   * materializada NO puede dar bien, leída de la línea y sin re-facturas:
   *  · VECINAL (`preventa`) de todos los códigos: la matview cuenta también la re-factura U-D-12
   *    (medido: 1,367 paquetes contra 746 sin ella), e inflaba el objetivo dinámico al doble;
   *  · TODOS los canales de los códigos sin renglón vivo en el catálogo: la matview sólo une esos.
   * Recorrer cinco semanas de la línea cuesta ~1.4 s (medido en prod, sólo lectura): va en caché
   * 10 min por semana; la semana en curso se refresca a ese ritmo.
   */
  private async historiaLinea(trx: Knex.Transaction, s: Semana): Promise<Array<Record<string, unknown>>> {
    const promos = await this.promosKepler(trx);
    const codes = [...promos.keys()].sort();
    if (!codes.length) return [];
    const huerfanos = [...promos.values()].filter((p) => !p.en_catalogo).map((p) => p.code).sort();
    const desde = sumarDias(s.lunes, -28);
    const leer = async (): Promise<Array<Record<string, unknown>>> => (await trx.raw(
      `SELECT date_trunc('week', business_date)::date semana, canal, warehouse_code,
              CASE WHEN canal = 'mostrador' THEN '' ELSE vendor_code END vendor_code, max(vendor_name) vendor_name,
              sku, sum(qty) qty, min(business_date) primera, max(business_date) ultima
         FROM analytics.v_kepler_sales_lines
        WHERE business_date BETWEEN ? AND ? AND ${SIN_REFACTURA}
          AND ((canal = 'preventa' AND sku = ANY(?::text[])) OR (sku = ANY(?::text[]) AND canal = ANY(?::text[])))
        GROUP BY 1, 2, 3, 4, 6`,
      [desde, s.hasta, codes, huerfanos, [...CANALES]])).rows as Array<Record<string, unknown>>;
    if (!this.cache) return leer();
    const firma = createHash('sha1').update(`${codes.join(',')}#${huerfanos.join(',')}`).digest('hex');
    return this.cache.getOrSet(`mkt-ranking:historia-linea:${desde}|${s.hasta}|${firma}`, PRODUCTOS_TTL_MS, leer);
  }

  // ═════════════════════════════════ promociones (alta) ═════════════════════════════════

  /**
   * `[MKT.22]` La lista de Objetivos: las promociones de Kepler que vendieron en las últimas 5
   * semanas (para fijar la meta aunque esta semana todavía no venda). `todas` se conserva por
   * compatibilidad y ya no cambia nada: no hay alta, todo sale de Kepler.
   */
  async listarPromos(_opts: { todas?: boolean } = {}): Promise<PromoMkt[]> {
    return this.tk.run(async (trx) => {
      const semana = this.semana(undefined);
      const promos = await this.promosVigentes(trx, semana, undefined, { ventanaSemanas: 5 });
      // `[MKT.15]` El producto de cada promo, de los tickets de sus últimas 4 semanas.
      const hoy = todayMx();
      const productos = await this.productosConCache(trx, promos.map((p) => {
        const hace4 = sumarDias(hoy, -27);
        return { code: p.code, descripcion: p.descripcion_kepler ?? p.mecanica, desde: p.vigencia_desde > hace4 ? p.vigencia_desde : hace4, hasta: hoy };
      }));
      const conProv = await this.conProveedorDelProducto(trx, promos, productos);
      return conProv.map((p) => ({ ...p, productos: productos.get(p.code) }));
    });
  }

  /**
   * `[MKT.24]` A cada promo SIN proveedor asignado le pone el de su producto (`proveedorDelProducto`),
   * marcado `proveedor_fuente = 'producto'`. Sólo de productos identificados por ticket y nombre:
   * `mismo_codigo` es el propio código de la promo, cuyo proveedor en Kepler es la cubeta.
   */
  private async conProveedorDelProducto(trx: Knex.Transaction, promos: PromoMkt[], ident: Map<string, ProductosDePromo>): Promise<PromoMkt[]> {
    const deProducto = (p: PromoMkt) => { const x = ident.get(p.code); return x?.metodo === 'ticket_y_nombre' ? x.productos : []; };
    const skus = [...new Set(promos.filter((p) => !p.proveedor).flatMap((p) => deProducto(p).map((x) => x.sku)))];
    if (!skus.length) return promos;
    const r = await trx.raw(
      `SELECT DISTINCT ON (btrim(p.sku)) btrim(p.sku) sku, s.id, s.code, s.name
         FROM catalog.products p JOIN catalog.suppliers s ON s.id = p.supplier_id
        WHERE btrim(p.sku) = ANY(?::text[]) AND p.deleted_at IS NULL
        ORDER BY btrim(p.sku), p.activo DESC, p.updated_at DESC NULLS LAST`, [skus]);
    const de = new Map<string, ProveedorPromo>((r.rows as Array<Record<string, unknown>>).map((x) => [String(x['sku']),
      { id: String(x['id']), code: String(x['code'] ?? '').trim(), name: String(x['name'] ?? '').trim() }]));
    return promos.map((p) => {
      if (p.proveedor) return p;
      const prov = proveedorDelProducto(deProducto(p).map((x) => de.get(x.sku)));
      return prov ? { ...p, proveedor: prov, proveedor_fuente: 'producto' as const } : p;
    });
  }

  /**
   * `[MKT.15]` Qué producto activa cada código de promoción — Kepler no lo guarda (ver
   * `identificarProductos`). Se deriva de los tickets donde se aplicó el código, en su ventana.
   * Medido en prod (2026-11-11): con la forma de abajo, 3 códigos reales (09066, 00517, 27100) × 4 semanas en 2.0 s y 30 en lote en 1.8 s; unir la línea de venta con
   * `kdm2` por una llave armada (sin índice) tardaba 25 s — aquí se une por `ix_kdm2_venta_doc`.
   */
  private async productosDePromos(
    trx: Knex.Transaction,
    pedidos: Array<{ code: string; descripcion: string | null; desde: string; hasta: string }>,
  ): Promise<Map<string, ProductosDePromo>> {
    const out = new Map<string, ProductosDePromo>();
    // Un código repetido (dos altas del mismo código) se identifica una vez, con la ventana más amplia.
    const porCode = new Map<string, { code: string; descripcion: string | null; desde: string; hasta: string }>();
    for (const p of pedidos) {
      const a = porCode.get(p.code);
      porCode.set(p.code, a ? { ...a, desde: a.desde < p.desde ? a.desde : p.desde, hasta: a.hasta > p.hasta ? a.hasta : p.hasta } : p);
    }
    const lista = [...porCode.values()].filter((p) => p.desde <= p.hasta);
    if (!lista.length) {
      for (const p of porCode.values()) out.set(p.code, identificarProductos({ ...p, esSimbolico: true, tickets: 0, candidatos: [] }));
      return out;
    }
    const minDesde = lista.reduce((a, p) => (p.desde < a ? p.desde : a), lista[0].desde);
    const maxHasta = lista.reduce((a, p) => (p.hasta > a ? p.hasta : a), lista[0].hasta);
    const co = await trx.raw(
      `WITH p AS (SELECT * FROM unnest(?::text[], ?::date[], ?::date[]) AS p(code, desde, hasta)),
       -- La vista se filtra SÓLO con constantes; unida a «p» el planificador recorría los 104 mil
       -- encabezados del periodo una vez por código (5.7 s medido contra 2.0 s así).
       l AS MATERIALIZED (
         SELECT DISTINCT sku code, warehouse_code w, caja, folio, doc_tipo, business_date d
           FROM analytics.v_kepler_sales_lines
          WHERE sku = ANY(?::text[]) AND business_date BETWEEN ? AND ? AND ${SIN_REFACTURA}
       ),
       t AS MATERIALIZED (
         SELECT DISTINCT l.code, l.w, l.caja, l.folio, l.doc_tipo FROM l JOIN p ON p.code = l.code AND l.d BETWEEN p.desde AND p.hasta
       ),
       n AS (SELECT code, count(*)::int tickets FROM t GROUP BY 1),
       -- [MKT.26] MATERIALIZED: el planificador estimaba 1 fila (son ~27 mil) y la recalculaba UNA
       -- VEZ POR PROMOCIÓN (61 × 255 ms). Medido en prod (2026-11-13, sólo lectura): ranking 14.9 s →
       -- 1.4 s y Objetivos 27.3 s → 1.4 s, con el resultado idéntico fila por fila (948 y 1,203).
       co AS MATERIALIZED (
         SELECT t.code, btrim(d.c8) sku, count(DISTINCT (t.w, t.caja, t.folio))::int tk
           FROM t JOIN kepler_ods.kdm2 d
             ON btrim(d.sucursal) = t.w AND d.c2 = 'U' AND d.c3 = 'D' AND d.c4::int = t.doc_tipo
            AND d.c5::int = t.caja::int AND btrim(d.c6) = t.folio AND btrim(d.c1) = t.w
          WHERE btrim(d.c8) <> t.code
          GROUP BY 1, 2
       )
       SELECT n.code, n.tickets, co.sku, co.tk
         FROM n LEFT JOIN co ON co.code = n.code AND co.tk >= greatest(2, ceil(n.tickets * 0.1))`,
      [lista.map((p) => p.code), lista.map((p) => p.desde), lista.map((p) => p.hasta), lista.map((p) => p.code), minDesde, maxHasta],
    );
    const filas = co.rows as Array<{ code: string; tickets: number; sku: string | null; tk: number | null }>;
    const skus = [...new Set([...porCode.keys(), ...filas.map((f) => f.sku).filter((s): s is string => !!s)])];
    // Simbólico = «= GRATIS» en el nombre o $0.01 en TODAS las plazas (ERP_KEPLER §2.9). Un candidato
    // simbólico es otra promoción del mismo ticket, no un producto.
    const fichas = await trx.raw(
      `SELECT btrim(c1) sku, (array_agg(btrim(c2) ORDER BY sucursal))[1] nombre,
              (bool_or(c2 ~* '= *GRAT') OR bool_and(c90 = 0.01)) simbolico
         FROM kepler_ods.kdii WHERE btrim(c1) = ANY(?::text[]) GROUP BY 1`,
      [skus],
    );
    const ficha = new Map<string, { nombre: string | null; simbolico: boolean }>(
      (fichas.rows as Array<{ sku: string; nombre: string | null; simbolico: boolean }>).map((f) => [f.sku, { nombre: f.nombre, simbolico: f.simbolico === true }]));
    const tickets = new Map<string, number>();
    const cands = new Map<string, CandidatoProducto[]>();
    for (const f of filas) {
      tickets.set(f.code, n(f.tickets));
      if (!f.sku || ficha.get(f.sku)?.simbolico) continue;
      (cands.get(f.code) ?? cands.set(f.code, []).get(f.code)!).push({ sku: f.sku, nombre: ficha.get(f.sku)?.nombre ?? null, tickets: n(f.tk) });
    }
    for (const p of porCode.values()) {
      out.set(p.code, identificarProductos({
        code: p.code, descripcion: p.descripcion,
        // Sin ficha en kdii no se sabe: se trata como simbólico (se busca su producto, no se asume).
        esSimbolico: ficha.get(p.code)?.simbolico ?? true,
        tickets: tickets.get(p.code) ?? 0, candidatos: cands.get(p.code) ?? [],
      }));
    }
    return out;
  }

  private mapPromo(r: Record<string, unknown>): PromoMkt {
    return {
      id: String(r['id']),
      code: String(r['code']),
      descripcion_kepler: (r['descripcion_kepler'] as string) ?? null,
      mecanica: String(r['mecanica'] ?? ''),
      vigencia_desde: ymd(r['vigencia_desde']),
      vigencia_hasta: ymdOrNull(r['vigencia_hasta']),
      canales: ((r['canales'] as string[]) ?? []).filter(esCanal),
      warehouse_codes: (r['warehouse_codes'] as string[]) ?? null,
      activo: r['activo'] === true,
      notas: (r['notas'] as string) ?? null,
      objetivos: n(r['objetivos']),
      updated_at: r['updated_at'] instanceof Date ? (r['updated_at'] as Date).toISOString() : String(r['updated_at'] ?? ''),
      updated_by_username: (r['updated_by_username'] as string) ?? (r['created_by_username'] as string) ?? null,
    };
  }

  /** Valida y normaliza lo que llega de la pantalla. `parcial` = edición (sólo lo que viene). */
  validarPromo(dto: PromoDto, parcial: boolean): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (!parcial || dto.code !== undefined) {
      const code = String(dto.code ?? '').trim().toUpperCase().replace(/O/g, '0');
      if (!CODIGO.test(code)) throw new BadRequestException('El código de la promoción no es válido');
      out['code'] = code;
    }
    if (!parcial || dto.mecanica !== undefined) {
      const m = String(dto.mecanica ?? '').trim();
      if (m.length < 3) throw new BadRequestException('Describe la mecánica de la promoción');
      out['mecanica'] = m.slice(0, 500);
    }
    if (!parcial || dto.vigencia_desde !== undefined) {
      if (!FECHA.test(String(dto.vigencia_desde ?? ''))) throw new BadRequestException('Falta la fecha de inicio');
      out['vigencia_desde'] = dto.vigencia_desde;
    }
    if (dto.vigencia_hasta !== undefined) {
      if (dto.vigencia_hasta !== null && dto.vigencia_hasta !== '' && !FECHA.test(String(dto.vigencia_hasta))) {
        throw new BadRequestException('La fecha de fin no es válida');
      }
      out['vigencia_hasta'] = dto.vigencia_hasta || null;
    }
    const desde = (out['vigencia_desde'] as string | undefined) ?? undefined;
    const hasta = (out['vigencia_hasta'] as string | null | undefined) ?? undefined;
    if (desde && hasta && hasta < desde) throw new BadRequestException('La fecha de fin es anterior a la de inicio');
    if (!parcial || dto.canales !== undefined) {
      const c = [...new Set((dto.canales ?? ['mostrador']).filter(esCanal))];
      if (!c.length) throw new BadRequestException('Elige al menos un canal');
      out['canales'] = c;
    }
    if (dto.warehouse_codes !== undefined) {
      const w = (dto.warehouse_codes ?? []).map((x) => String(x).trim()).filter((x) => /^\d{2}$/.test(x));
      out['warehouse_codes'] = w.length ? [...new Set(w)] : null;
    }
    if (dto.descripcion_kepler !== undefined) out['descripcion_kepler'] = dto.descripcion_kepler ? String(dto.descripcion_kepler).slice(0, 300) : null;
    if (dto.activo !== undefined) out['activo'] = dto.activo === true;
    if (dto.notas !== undefined) out['notas'] = dto.notas ? String(dto.notas).slice(0, 1000) : null;
    return out;
  }

  async crearPromo(dto: PromoDto, quien: Quien): Promise<PromoMkt> {
    const datos = this.validarPromo(dto, false);
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      if (!datos['descripcion_kepler']) {
        datos['descripcion_kepler'] = await this.descripcionKepler(trx, String(datos['code']));
      }
      const [row] = await trx('commercial.mkt_ranking_promos')
        .insert({
          ...datos, tenant_id: tenantId,
          created_by: quien.id ?? null, created_by_username: quien.username ?? null,
          updated_by: quien.id ?? null, updated_by_username: quien.username ?? null,
        })
        .returning('*');
      return this.mapPromo({ ...row, objetivos: 0 });
    });
  }

  async editarPromo(id: string, dto: PromoDto, quien: Quien): Promise<PromoMkt> {
    const datos = this.validarPromo(dto, true);
    return this.tk.run(async (trx) => {
      const actual = await trx('commercial.mkt_ranking_promos').where({ id }).whereNull('deleted_at').first();
      if (!actual) throw new NotFoundException('Promoción no encontrada');
      const desde = (datos['vigencia_desde'] as string) ?? ymd(actual.vigencia_desde);
      const hasta = 'vigencia_hasta' in datos ? (datos['vigencia_hasta'] as string | null) : ymdOrNull(actual.vigencia_hasta);
      if (hasta && hasta < desde) throw new BadRequestException('La fecha de fin es anterior a la de inicio');
      const [row] = await trx('commercial.mkt_ranking_promos')
        .where({ id })
        .update({ ...datos, updated_by: quien.id ?? null, updated_by_username: quien.username ?? null, updated_at: trx.fn.now() })
        .returning('*');
      const objetivos = await trx('commercial.mkt_ranking_objectives').where({ promo_id: id }).count<{ c: string }[]>({ c: '*' });
      return this.mapPromo({ ...row, objetivos: n(objetivos[0]?.c) });
    });
  }

  /** Baja lógica: el historial de rankings pasados se queda como estaba. */
  async borrarPromo(id: string, quien: Quien): Promise<{ ok: true }> {
    return this.tk.run(async (trx) => {
      const k = await trx('commercial.mkt_ranking_promos').where({ id }).whereNull('deleted_at')
        .update({ deleted_at: trx.fn.now(), updated_by: quien.id ?? null, updated_by_username: quien.username ?? null });
      if (!k) throw new NotFoundException('Promoción no encontrada');
      return { ok: true as const };
    });
  }

  /** La descripción con la que Kepler tiene hoy el código (la más común entre sucursales). */
  private async descripcionKepler(trx: Knex.Transaction, code: string): Promise<string | null> {
    const r = await trx.raw(
      `SELECT btrim(c2) d, count(*) n FROM kepler_ods.kdii WHERE btrim(c1) = ? GROUP BY 1 ORDER BY 2 DESC LIMIT 1`, [code]);
    return (r.rows[0]?.d as string) ?? null;
  }

  /**
   * `[MKT.68]` Los códigos de promoción de Kepler, LIBRES u OCUPADOS para la promoción que se está armando
   * (reemplaza al listado de la alta vieja del ranking, sin consumidor ni uso en prod el 2026-12-04).
   * La regla vive en `clasificarCodigos` (`mkt-codigos-libres.logic.ts`); aquí sólo se leen los hechos:
   *  · el universo canónico (`leerPromosKepler`, `[MKT.45]`), en caché;
   *  · la venta de los últimos `VENTA_LIBRE_DIAS` días en la LÍNEA (todos los canales) y en las CAMIONETAS,
   *    porque la historia de Kepler no trae la ruta. Medido en prod (sólo lectura, 2026-12-04): 225 códigos,
   *    105 con venta en la línea (1.4 s), 33 en camionetas (0.2 s), 1 (`83775`) SÓLO en camioneta;
   *  · la última venta histórica de Kepler (`ultimasVentas`, `[MKT.58]`, en caché 30 min);
   *  · los códigos anotados en promociones de la Suite (no canceladas), para el cruce de fechas.
   */
  async codigosKepler(opts: { desde?: string; hasta?: string | null; excluir?: string | null } = {}): Promise<CodigosLibres> {
    const hoy = todayMx();
    const ventana = { desde: opts.desde ?? hoy, hasta: opts.hasta ?? null };
    const inicio = restarDias(hoy, VENTANA_LIBRE_DIAS);
    const kepler = await this.tk.run((t) => this.promosKepler(t));
    const codes = [...kepler.keys()].sort();
    type Filas = { rows: Array<Record<string, unknown>> };
    const leerRecientes = async (): Promise<Array<[string, string, string[]]>> => {
      if (!codes.length) return [];
      const [lin, cam] = await Promise.all([
        this.tk.run((t) => t.raw(
          `/* mkt:codigos-libres:linea */
           SELECT sku, max(business_date)::text ultima, array_agg(DISTINCT canal) canales
             FROM analytics.v_kepler_sales_lines
            WHERE business_date BETWEEN ? AND ? AND sku = ANY(?::text[])
            GROUP BY 1`, [inicio, hoy, codes]) as unknown as Promise<Filas>),
        this.tk.run((t) => t.raw(
          `/* mkt:codigos-libres:camionetas */
           SELECT btrim(sl.sku) sku, max(sl.business_date)::text ultima
             FROM ${CAMIONETAS_FROM}
            WHERE ${CAMIONETAS_WHERE} AND sl.business_date BETWEEN ? AND ? AND btrim(sl.sku) = ANY(?::text[])
            GROUP BY 1`, [inicio, hoy, codes]) as unknown as Promise<Filas>),
      ]);
      return [
        ...lin.rows.map((r): [string, string, string[]] => [String(r['sku']).trim(), String(r['ultima']), (r['canales'] as string[]) ?? []]),
        ...cam.rows.map((r): [string, string, string[]] => [String(r['sku']).trim(), String(r['ultima']), ['ruta']]),
      ];
    };
    const firma = createHash('sha1').update(codes.join(',')).digest('hex');
    const [filasRecientes, historicas, ligadosFilas] = await Promise.all([
      this.cache ? this.cache.getOrSet(`mkt-ranking:codigos-libres:${hoy}|${firma}`, PRODUCTOS_TTL_MS, leerRecientes) : leerRecientes(),
      codes.length ? this.tk.run((t) => this.ultimasVentas(t, codes, hoy)) : Promise.resolve(new Map<string, string>()),
      this.tk.run((t) => t.raw(
        `/* mkt:codigos-libres:suite */
         SELECT btrim(c.code) code, c.agreement_id::text agreement_id, a.folio,
                coalesce(c.vigencia_desde, a.vigencia_desde)::date::text vigencia_desde,
                coalesce(c.vigencia_hasta, a.vigencia_hasta)::date::text vigencia_hasta
           FROM commercial.promo_agreement_codes c
           JOIN commercial.promo_agreements a ON a.id = c.agreement_id AND a.tenant_id = c.tenant_id
          WHERE a.deleted_at IS NULL AND a.status <> 'cancelado'
            AND coalesce(c.vigencia_desde, a.vigencia_desde) IS NOT NULL`) as unknown as Promise<Filas>),
    ]);
    const recientes = new Map<string, VentaReciente>();
    for (const [code, ultima, canales] of filasRecientes) {
      const a = recientes.get(code);
      recientes.set(code, a
        ? { ultima: a.ultima > ultima ? a.ultima : ultima, canales: [...new Set([...a.canales, ...canales])] }
        : { ultima, canales: [...canales] });
    }
    const codigos = clasificarCodigos({
      universo: [...kepler.values()].map((p) => ({ code: p.code, nombre: p.nombre })),
      recientes, historicas,
      ligados: ligadosFilas.rows.map((r) => ({
        code: String(r['code']), agreement_id: String(r['agreement_id']), folio: r['folio'] == null ? null : String(r['folio']),
        vigencia_desde: String(r['vigencia_desde']), vigencia_hasta: r['vigencia_hasta'] == null ? null : String(r['vigencia_hasta']),
      })),
      ventana, excluir: opts.excluir ?? null, hoy,
    });
    return {
      hoy, ventana, ventana_dias: VENTANA_LIBRE_DIAS, desde_venta: inicio, historia_desde: HISTORIA_KEPLER_DESDE,
      libres: codigos.filter((c) => c.estado === 'libre').length,
      ocupados: codigos.filter((c) => c.estado === 'ocupado').length,
      codigos, consultado_at: new Date().toISOString(),
    };
  }

  // ═════════════════════════════════ proveedor (`[MKT.24]`) ═════════════════════════════════

  /**
   * `[MKT.24]` Los proveedores activos para asignar a una promo (1,026 en prod, medido 2026-11-13:
   * caben en una respuesta y se filtran en la pantalla por clave o nombre).
   */
  async proveedores(): Promise<ProveedorPromo[]> {
    return this.tk.run(async (trx) => {
      const rows = await trx('catalog.suppliers').whereNull('deleted_at').where('activo', true)
        .select('id', 'code', 'name').orderBy('name');
      return (rows as Array<Record<string, unknown>>).map((r) => ({ id: String(r['id']), code: String(r['code'] ?? '').trim(), name: String(r['name'] ?? '').trim() }));
    });
  }

  /**
   * `[MKT.24]` Asigna (o quita, con NULL) el proveedor de una promo. Una promo de Kepler sin renglón
   * lo crea aquí, como al fijar su primer objetivo; quitarle el proveedor a una que no tiene renglón
   * no crea nada. El proveedor tiene que existir y estar activo.
   */
  async asignarProveedor(promoId: string, supplierId: string | null | undefined, quien: Quien): Promise<{ proveedor: ProveedorPromo | null }> {
    const sid = supplierId ? String(supplierId).trim() : null;
    if (sid && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid)) throw new BadRequestException('El proveedor no es válido');
    return this.tk.run(async (trx) => {
      let proveedor: ProveedorPromo | null = null;
      if (sid) {
        const p = await trx('catalog.suppliers').where({ id: sid }).whereNull('deleted_at').where('activo', true).first('id', 'code', 'name');
        if (!p) throw new NotFoundException('Ese proveedor no existe o ya no está activo');
        proveedor = { id: String(p.id), code: String(p.code ?? '').trim(), name: String(p.name ?? '').trim() };
      }
      const id = await this.promoIdParaObjetivos(trx, promoId, !!sid, quien);
      if (!id) return { proveedor: null };
      try {
        await trx('commercial.mkt_ranking_promos').where({ id }).update({
          supplier_id: sid, updated_by: quien.id ?? null, updated_by_username: quien.username ?? null, updated_at: trx.fn.now(),
        });
      } catch (e) {
        // Código desplegado antes que su migración: se dice qué falta, no un 500 mudo.
        if (/supplier_id/.test(String((e as Error)?.message))) {
          throw new ServiceUnavailableException('Falta aplicar la migración del proveedor de promociones ([MKT.24]). Avísale a Sistemas.');
        }
        throw e;
      }
      return { proveedor };
    });
  }

  // ═════════════════════════════════ objetivos ═════════════════════════════════

  async objetivosDePromo(promoId: string): Promise<Array<ObjetivoDto & { fuente: 'sugerido' | 'manual'; updated_by_username: string | null }>> {
    return this.tk.run(async (trx) => {
      // `[MKT.22]` Una promo de Kepler sin renglón todavía no tiene objetivos fijos.
      const id = await this.promoIdParaObjetivos(trx, promoId, false);
      if (!id) return [];
      const rows = await trx('commercial.mkt_ranking_objectives').where({ promo_id: id })
        .orderBy(['canal', 'warehouse_code', 'vendor_code']);
      return rows.map((r: Record<string, unknown>) => ({
        warehouse_code: String(r['warehouse_code']),
        canal: String(r['canal']),
        vendor_code: String(r['vendor_code'] ?? ''),
        objetivo_semanal: nOrNull(r['objetivo_semanal']),
        fuente: (r['fuente'] as 'sugerido' | 'manual') ?? 'manual',
        updated_by_username: (r['updated_by_username'] as string) ?? null,
      }));
    });
  }

  /**
   * Guarda objetivos. `objetivo_semanal` NULL o 0 = quitarlo (vuelve a «sin objetivo», que no es
   * cero). Lo capturado a mano queda `manual`; el sugerido aceptado tal cual queda `sugerido`.
   */
  /**
   * `[MKT.71]` Guarda (o quita, con `null`) el objetivo GLOBAL de una promoción, en paquetes a la semana. Una promo de
   * Kepler sin renglón lo crea sólo si de verdad se fija un número (como `guardarObjetivos`). Quitarlo no crea nada.
   */
  async guardarObjetivoGlobal(promoId: string, valor: unknown, quien: Quien): Promise<{ promo_id: string | null; objetivo_global_semanal: number | null }> {
    const v = valor === null || valor === undefined || valor === '' ? null : Number(valor);
    if (v !== null && (!Number.isFinite(v) || v <= 0 || v > 1_000_000)) {
      throw new BadRequestException('El objetivo global debe ser un número mayor que 0 y hasta 1,000,000 (vacío = quitarlo)');
    }
    return this.tk.run(async (trx) => {
      const id = await this.promoIdParaObjetivos(trx, promoId, v !== null, quien);
      if (!id) return { promo_id: null, objetivo_global_semanal: null }; // promo de Kepler sin renglón y nada que fijar
      const guardado = v === null ? null : Math.round(v * 100) / 100;
      await trx('commercial.mkt_ranking_promos').where({ id }).whereNull('deleted_at').update({
        objetivo_global_semanal: guardado, updated_by: quien.id ?? null, updated_by_username: quien.username ?? null, updated_at: trx.fn.now(),
      });
      return { promo_id: id, objetivo_global_semanal: guardado };
    });
  }

  async guardarObjetivos(promoId: string, items: ObjetivoDto[], quien: Quien): Promise<{ guardados: number; quitados: number }> {
    if (!Array.isArray(items) || !items.length) throw new BadRequestException('No hay objetivos que guardar');
    if (items.length > 2000) throw new BadRequestException('Demasiados objetivos en una sola llamada');
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      // `[MKT.22]` Sólo se crea el renglón de una promo de Kepler si de verdad se fija algún objetivo.
      const fija = items.some((it) => it.objetivo_semanal !== null && it.objetivo_semanal !== undefined && Number(it.objetivo_semanal) > 0);
      const id = await this.promoIdParaObjetivos(trx, promoId, fija, quien);
      if (!id) return { guardados: 0, quitados: 0 };
      let guardados = 0, quitados = 0;
      for (const it of items) {
        const wh = String(it.warehouse_code ?? '').trim();
        if (!/^\d{2}$/.test(wh)) throw new BadRequestException(`Sucursal inválida: ${wh}`);
        if (!esCanal(it.canal)) throw new BadRequestException(`Canal inválido: ${it.canal}`);
        const vendor = it.canal === 'mostrador' ? '' : String(it.vendor_code ?? '').trim().slice(0, 40);
        const llave = { tenant_id: tenantId, promo_id: id, warehouse_code: wh, canal: it.canal, vendor_code: vendor };
        const v = it.objetivo_semanal === null || it.objetivo_semanal === undefined ? null : Number(it.objetivo_semanal);
        if (v === null || !(v > 0)) {
          quitados += await trx('commercial.mkt_ranking_objectives').where(llave).delete();
          continue;
        }
        if (!Number.isFinite(v) || v > 1_000_000) throw new BadRequestException('Objetivo fuera de rango');
        await trx('commercial.mkt_ranking_objectives')
          .insert({
            ...llave, objetivo_semanal: Math.round(v * 100) / 100, fuente: it.fuente === 'sugerido' ? 'sugerido' : 'manual',
            created_by: quien.id ?? null, created_by_username: quien.username ?? null,
            updated_by: quien.id ?? null, updated_by_username: quien.username ?? null,
          })
          .onConflict(['tenant_id', 'promo_id', 'warehouse_code', 'canal', 'vendor_code'])
          .merge(['objetivo_semanal', 'fuente', 'updated_by', 'updated_by_username', 'updated_at']);
        guardados++;
      }
      return { guardados, quitados };
    });
  }

  /**
   * El sugerido de cada participante de cada promo vigente en la semana: el promedio semanal de lo
   * vendido en las 4 semanas anteriores (sólo las que caen en la vigencia). Si `aplicar`, lo guarda
   * como `sugerido` SÓLO donde no hay objetivo — nunca pisa una captura.
   */
  async sugerirObjetivos(semanaPedida: string | undefined, canal: string | undefined, aplicar: boolean, quien: Quien): Promise<{
    semana: Semana; sugeridos: ObjetivoDinamico[];
    aplicados: number;
  }> {
    const semana = this.semana(semanaPedida);
    const canales: Canal[] = canal ? (esCanal(canal) ? [canal] : []) : [...CANALES];
    if (!canales.length) throw new BadRequestException('Canal inválido');
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const promos = await this.promosVigentes(trx, semana, undefined, { ventanaSemanas: 5 });
      const sugeridos = await this.objetivosDinamicos(trx, promos, semana, canales);
      let aplicados = 0;
      if (aplicar) {
        for (const s of sugeridos) {
          if (s.sugerido === null || ID_KEPLER.test(s.promo_id)) continue; // sin renglón: el dinámico ya cuenta solo
          const ins = await trx.raw(
            `INSERT INTO commercial.mkt_ranking_objectives
               (tenant_id, promo_id, warehouse_code, canal, vendor_code, objetivo_semanal, fuente,
                created_by, created_by_username, updated_by, updated_by_username)
             VALUES (?, ?, ?, ?, ?, ?, 'sugerido', ?, ?, ?, ?)
             ON CONFLICT (tenant_id, promo_id, warehouse_code, canal, vendor_code) DO NOTHING`,
            [tenantId, s.promo_id, s.warehouse_code, s.canal, s.vendor_code, s.sugerido,
              quien.id ?? null, quien.username ?? null, quien.id ?? null, quien.username ?? null],
          );
          aplicados += ins.rowCount ?? 0;
        }
      }
      return { semana, sugeridos, aplicados };
    });
  }

  /**
   * `[MKT.17]` El objetivo DINÁMICO de una semana para cada participante de cada promo: el promedio
   * de lo vendido en las 4 semanas anteriores que caen en la vigencia (`objetivoSugerido`: hacia
   * arriba, mínimo 1; sin historia, NULL). Lo usan el ranking (en vivo) y el editor de objetivos.
   */
  private async objetivosDinamicos(trx: Knex.Transaction, promos: PromoMkt[], semana: Semana, canales: Canal[]): Promise<ObjetivoDinamico[]> {
      const sugeridos: ObjetivoDinamico[] = [];
      const nombreVendedor = new Map<string, string>();
      if (!promos.length) return sugeridos;
      const desde = sumarDias(semana.lunes, -28);
      const hasta = sumarDias(semana.lunes, -1);
      const codes = [...new Set(promos.map((p) => p.code))];
      const r = await trx.raw(
        // La venta diaria materializada: mismas unidades base y mismo canal/vendedor que la línea
        // (21 de 21 cruces), en una fracción del tiempo.
        `SELECT date_trunc('week', business_date)::date semana, warehouse_code, channel canal,
                CASE WHEN channel = 'mostrador' THEN '' ELSE vendor_code END vendor_code, sku, sum(units) qty, max(vendor_name) vendor_name
           FROM analytics.mv_kepler_sales_daily
          WHERE business_date BETWEEN ? AND ? AND sku = ANY(?::text[]) AND channel = ANY(?::text[])
          GROUP BY 1, 2, 3, 4, 5`,
        [desde, hasta, codes, canales],
      );
      // `[MKT.45]`/`[MKT.46]` La matview cuenta la re-factura vecinal y no tiene los códigos sin renglón
      // en el catálogo: esas dos partes salen de la línea (`historiaLinea`, en caché) y se quitan de la matview.
      const kepler = await this.promosKepler(trx);
      const huerfanos = new Set([...kepler.values()].filter((p) => !p.en_catalogo).map((p) => p.code));
      const deLinea = (c: string, sku: string) => c === 'preventa' || huerfanos.has(sku);
      const necesitaLinea = canales.includes('preventa') || codes.some((c) => huerfanos.has(c));
      const linea = necesitaLinea
        ? (await this.historiaLinea(trx, semana)).filter((x) => {
          const sem = ymd(x['semana']);
          const c = String(x['canal']);
          return sem >= desde && sem <= hasta && canales.includes(c as Canal) && codes.includes(String(x['sku'])) && deLinea(c, String(x['sku']));
        })
        : [];
      const materializada = (r.rows as Array<Record<string, unknown>>).filter((x) => !deLinea(String(x['canal']), String(x['sku'])));
      // `[MKT.29]` Las camionetas no están en la matview (es de Kepler central): su historia sale del push.
      const camionetas = canales.includes('ruta')
        ? (await trx.raw(
          `SELECT date_trunc('week', sl.business_date)::date semana, ${CAMIONETA_SUCURSAL} warehouse_code, 'ruta' canal,
                  ${CAMIONETA_CLAVE} vendor_code, btrim(sl.sku) sku, sum(sl.qty) qty, 'Ruta ' || sl.source_branch vendor_name
             FROM ${CAMIONETAS_FROM}
            WHERE ${CAMIONETAS_WHERE} AND sl.business_date BETWEEN ? AND ? AND btrim(sl.sku) = ANY(?::text[])
            GROUP BY 1, 2, 4, 5, 7`,
          [desde, hasta, codes])).rows as Array<Record<string, unknown>>
        : [];
      // (promo, sucursal, canal, vendedor) -> { semana -> qty }
      const hist = new Map<string, Map<string, number>>();
      for (const row of [...materializada, ...linea, ...camionetas]) {
        const sem = ymd(row['semana']);
        for (const p of promos) {
          if (p.code !== row['sku']) continue;
          const c = String(row['canal']) as Canal;
          if (!p.canales.includes(c)) continue;
          if (p.warehouse_codes && !p.warehouse_codes.includes(String(row['warehouse_code']))) continue;
          if (sumarDias(sem, 6) < p.vigencia_desde) continue; // antes de la promo no cuenta
          const k = `${p.id}|${row['warehouse_code']}|${c}|${row['vendor_code']}`;
          const m = hist.get(k) ?? new Map<string, number>();
          m.set(sem, (m.get(sem) ?? 0) + n(row['qty']));
          if (row['vendor_name']) nombreVendedor.set(String(row['vendor_code']), String(row['vendor_name']));
          hist.set(k, m);
        }
      }
      for (const [k, m] of hist) {
        const [promo_id, warehouse_code, c, vendor_code] = k.split('|');
        if (!canales.includes(c as Canal)) continue;
        // Semanas de historia dentro de la vigencia (las que no vendieron cuentan como 0).
        const p = promos.find((x) => x.id === promo_id)!;
        const semanas: string[] = [];
        for (let s = desde; s <= hasta; s = sumarDias(s, 7)) if (sumarDias(s, 6) >= p.vigencia_desde) semanas.push(s);
        const ventas = semanas.map((s) => m.get(s) ?? 0);
        sugeridos.push({
          promo_id, warehouse_code, canal: c as Canal, vendor_code, vendor_name: nombreVendedor.get(vendor_code) ?? '',
          sugerido: objetivoSugerido(ventas), semanas_historia: semanas.length,
        });
      }
      return sugeridos;
  }

  // ═════════════════════════════════ ranking ═════════════════════════════════

  /** `[MKT.51]` El rango libre, con su error en palabras (un 400, nunca un ranking vacío que parezca real). */
  periodo(desde: string, hasta: string): Periodo {
    try {
      return resolverPeriodo(String(desde).trim(), String(hasta).trim(), todayMx());
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      throw new BadRequestException(
        m === 'rango_invertido' ? 'La fecha «desde» es posterior a «hasta»'
          : m === 'periodo_futuro' ? 'El rango no puede terminar después de hoy'
            : m === 'rango_largo' ? `El rango puede ser de ${MAX_DIAS_PERIODO} días como máximo`
              : 'Las fechas del rango no son válidas (AAAA-MM-DD)');
    }
  }

  semana(pedida: string | undefined): Semana {
    try {
      return resolverSemana(pedida, todayMx());
    } catch {
      throw new BadRequestException('Esa semana todavía no empieza');
    }
  }

  /**
   * `[MKT.18]` Por vendedora (mostrador): los tickets que la cajera atribuyó, con lo que Kepler dice
   * que llevaban de cada promo vigente. Lugar = más aplicaciones; no hay objetivo por persona (el
   * objetivo es de la sucursal). La captura es opcional: se DECLARA cuánto de la venta está atribuido.
   */
  private async vendedorasDeLaSemana(trx: Knex.Transaction, promos: PromoMkt[], semana: Semana, nombres: Map<string, string>): Promise<VendedorasSemana> {
    const codes = [...new Set(promos.map((p) => p.code))];
    const mecanica = new Map(promos.map((p) => [p.code, p.mecanica]));
    const [lineas, asignados] = await Promise.all([
      trx.raw(
        `SELECT warehouse_code, doc_tipo, caja, folio, sku, sum(qty) qty
           FROM analytics.v_kepler_sales_lines
          WHERE business_date BETWEEN ? AND ? AND canal = 'mostrador' AND sku = ANY(?::text[])
          GROUP BY 1, 2, 3, 4, 5`,
        [semana.lunes, semana.hasta, codes]),
      trx('commercial.mkt_promo_ticket_sellers').whereBetween('business_date', [semana.lunes, semana.hasta])
        .select('warehouse_code', 'doc_tipo', 'caja', 'folio', 'person_code', 'person_name'),
    ]);
    const k = (x: Record<string, unknown>) => `${x['warehouse_code']}|${Number(x['doc_tipo'])}|${String(x['caja']).trim()}|${String(x['folio']).trim()}`;
    const quien = new Map((asignados as Array<Record<string, unknown>>).map((a) => [k(a), { code: String(a['person_code']), nombre: String(a['person_name']) }]));
    const tickets = new Map<string, string>(); // ticket -> sucursal
    const conVendedora = new Set<string>();
    const porPersona = new Map<string, { warehouse_code: string; person_code: string; nombre: string; tickets: Set<string>; promos: Map<string, number> }>();
    for (const l of lineas.rows as Array<Record<string, unknown>>) {
      const t = k(l);
      tickets.set(t, String(l['warehouse_code']));
      const q = quien.get(t);
      if (!q) continue;
      conVendedora.add(t);
      const pk = `${l['warehouse_code']}|${q.code}`;
      const acc = porPersona.get(pk) ?? { warehouse_code: String(l['warehouse_code']), person_code: q.code, nombre: q.nombre, tickets: new Set<string>(), promos: new Map<string, number>() };
      acc.tickets.add(t);
      acc.promos.set(String(l['sku']), (acc.promos.get(String(l['sku'])) ?? 0) + n(l['qty']));
      porPersona.set(pk, acc);
    }
    const personas = [...porPersona.values()].map((p) => {
      const promosP = [...p.promos].map(([code, cantidad]) => ({ code, mecanica: mecanica.get(code) ?? code, cantidad }))
        .sort((a, b) => b.cantidad - a.cantidad);
      return {
        warehouse_code: p.warehouse_code, warehouse_name: nombres.get(p.warehouse_code) ?? `Sucursal ${p.warehouse_code}`,
        person_code: p.person_code, nombre: p.nombre, tickets: p.tickets.size,
        aplicaciones: promosP.reduce((a, x) => a + x.cantidad, 0), promos: promosP,
      };
    }).sort((a, b) => b.aplicaciones - a.aplicaciones || b.tickets - a.tickets || a.nombre.localeCompare(b.nombre, 'es'))
      .map((p, i) => ({ lugar: i + 1, ...p }));
    const suc = new Map<string, { t: number; c: number }>();
    for (const [t, w] of tickets) {
      const a = suc.get(w) ?? { t: 0, c: 0 };
      a.t++; if (conVendedora.has(t)) a.c++;
      suc.set(w, a);
    }
    return {
      tickets_con_promo: tickets.size, tickets_con_vendedora: conVendedora.size, personas,
      por_sucursal: [...suc].map(([w, a]) => ({ warehouse_code: w, tickets_con_promo: a.t, tickets_con_vendedora: a.c }))
        .sort((a, b) => a.warehouse_code.localeCompare(b.warehouse_code)),
    };
  }

  /**
   * `[MKT.22]` Las promociones de la semana salen de KEPLER: los códigos que Kepler marca como
   * promoción (`[MKT.45]`, `kdii` vía `leerPromosKepler`; antes `catalog.products.is_promo`, que perdía
   * los códigos reutilizados) y que están VIGENTES (`[MKT.47]`: vendieron en la semana o en las 4
   * anteriores; antes sólo las que vendieron en la semana, decisión A del 2026-11-13). Nadie las da
   * de alta; Mercadotecnia sólo ajusta objetivos. Medido en prod: 232 códigos; la lista de Kepler en
   * ~0.5 s (en caché); la semana sobre la línea en 357 ms; la historia sobre la matview en ~0.1 s.
   *
   *  · `canal`: sólo las vigentes en ese canal, y sus sucursales son las de ese canal.
   *  · `ventanaSemanas` (> 1): «vendió en la ventana» marca `en_semana` en la historia (la lista de
   *    Objetivos). Lee la matview (y la línea para los códigos sin renglón en el catálogo).
   *  · `warehouse_codes` = dónde vendió (la semana o las 4 previas): una sucursal que nunca la tuvo
   *    no sale «sin objetivo».
   *  · `vigencia_desde` = su primera venta dentro de las 4 semanas previas: antes no existía, y el
   *    dinámico no promedia ceros de cuando no había promoción.
   *  · El renglón de `mkt_ranking_promos` (si Mercadotecnia ya fijó un objetivo) pone el id —la llave
   *    de sus objetivos— y el nombre; `activo = false` la saca del ranking. Sin renglón, el id es
   *    `k-<código>` y el renglón se crea al guardar el primer objetivo (`promoIdParaObjetivos`).
   */
  private async promosVigentes(trx: Knex.Transaction, s: Semana, canal?: Canal, opts: { ventanaSemanas?: number } = {}): Promise<PromoMkt[]> {
    // `[MKT.45]` Qué es promoción y con qué nombre lo dice KEPLER, no el catálogo (ver `mkt-promos-kepler.ts`).
    const kepler = await this.promosKepler(trx);
    const nombreDe = new Map<string, string>([...kepler.values()].map((p) => [p.code, p.nombre]));
    if (!nombreDe.size) return [];
    const codes = [...nombreDe.keys()];
    const huerfanos = new Set([...kepler.values()].filter((p) => !p.en_catalogo).map((p) => p.code));
    const canales: Canal[] = canal ? [canal] : [...CANALES];
    const ventana = Math.max(1, Math.floor(opts.ventanaSemanas ?? 1));
    const desdeVenta = sumarDias(s.lunes, -7 * (ventana - 1));
    const desdeHist = sumarDias(s.lunes, -28);
    // `[MKT.29]` Las camionetas (push): una sola consulta da la primera venta y si vendió en la ventana.
    const camionetasP = canales.includes('ruta')
      ? trx.raw(
        `SELECT 'ruta' canal, btrim(sl.sku) sku, ${CAMIONETA_SUCURSAL} warehouse_code, min(sl.business_date) primera,
                max(sl.business_date) ultima, bool_or(sl.business_date >= ?) en_ventana
           FROM ${CAMIONETAS_FROM}
          WHERE ${CAMIONETAS_WHERE} AND sl.business_date BETWEEN ? AND ? AND btrim(sl.sku) = ANY(?::text[]) AND sl.qty > 0
          GROUP BY 2, 3`,
        [desdeVenta, desdeHist < desdeVenta ? desdeHist : desdeVenta, s.hasta, codes])
      : Promise.resolve({ rows: [] });
    // `[MKT.45]` Los códigos sin renglón vivo en el catálogo no están en la matview: su historia sale de la
    // línea (en caché). Sólo hace falta si hay alguno.
    const lineaP = huerfanos.size ? this.historiaLinea(trx, s) : Promise.resolve([] as Array<Record<string, unknown>>);
    const [semana, hist, registradas, camionetas, linea] = await Promise.all([
      ventana === 1
        ? trx.raw(
          `SELECT canal, sku, warehouse_code, min(business_date) primera, max(business_date) ultima
             FROM analytics.v_kepler_sales_lines
            WHERE business_date BETWEEN ? AND ? AND sku = ANY(?::text[]) AND canal = ANY(?::text[]) AND ${SIN_REFACTURA}
            GROUP BY 1, 2, 3`, [s.lunes, s.hasta, codes, canales])
        : Promise.resolve(null),
      trx.raw(
        `SELECT channel canal, sku, warehouse_code, min(business_date) primera, max(business_date) ultima, bool_or(business_date >= ?) en_ventana
           FROM analytics.mv_kepler_sales_daily
          WHERE business_date BETWEEN ? AND ? AND sku = ANY(?::text[]) AND channel = ANY(?::text[]) AND units > 0
          GROUP BY 1, 2, 3`, [desdeVenta, desdeHist < desdeVenta ? desdeHist : desdeVenta, s.hasta, codes, canales]),
      trx('commercial.mkt_ranking_promos as p').whereNull('p.deleted_at')
        .select('p.*')
        .select(trx.raw('(SELECT count(*) FROM commercial.mkt_ranking_objectives o WHERE o.promo_id = p.id)::int AS objetivos'))
        .orderBy('p.updated_at', 'desc'),
      camionetasP,
      lineaP,
    ]);
    // La historia por línea trae semanas: se queda la de los huérfanos, en los canales pedidos.
    const lineaHuerfanos = linea
      .filter((r) => huerfanos.has(String(r['sku'])) && canales.includes(String(r['canal']) as Canal))
      .map((r) => ({ canal: r['canal'], sku: r['sku'], warehouse_code: r['warehouse_code'], primera: r['primera'], ultima: r['ultima'], en_ventana: ymd(r['ultima']) >= desdeVenta }));
    const filas = [
      ...((semana?.rows ?? []) as Array<Record<string, unknown>>).map((r) => ({ ...r, en_semana: true })),
      ...(hist.rows as Array<Record<string, unknown>>).map((r) => ({ ...r, en_semana: ventana > 1 && r['en_ventana'] === true })),
      ...lineaHuerfanos.map((r) => ({ ...r, en_semana: ventana > 1 && r.en_ventana })),
      // Con ventana 1, `desdeVenta` es el lunes: «en la ventana» es «en la semana».
      ...((camionetas as { rows: Array<Record<string, unknown>> }).rows).map((r) => ({ ...r, en_semana: r['en_ventana'] === true })),
    ];
    // `[MKT.47]` VIGENTE = vendió en la semana o en las 4 anteriores (Kepler no guarda vigencia: el
    // código se reutiliza). La que vigente no vendió esta semana sale con venta 0 — es la que va mal y
    // antes desaparecía (caso `00041`). Sus canales y sucursales son donde vendió en esas 5 semanas.
    const porCode = new Map<string, { canales: Set<Canal>; sucs: Set<string>; primera: string; ultima: string; ultimas: Map<string, string> }>();
    for (const r of filas) {
      const code = String(r['sku']);
      const acc = porCode.get(code) ?? { canales: new Set<Canal>(), sucs: new Set<string>(), primera: '9999-12-31', ultima: '', ultimas: new Map<string, string>() };
      acc.canales.add(String(r['canal']) as Canal);
      acc.sucs.add(String(r['warehouse_code']));
      const p = ymd(r['primera']);
      if (p >= desdeHist && p < acc.primera) acc.primera = p;
      // `[MKT.58]` La última venta (para Vigentes). Una fila sin `ultima` no la mueve (ADR-056: no se inventa).
      const u = r['ultima'] ? ymd(r['ultima']) : '';
      if (u && u <= s.hasta && u > acc.ultima) acc.ultima = u;
      const k = `${r['canal']}|${r['warehouse_code']}`;
      if (u && u <= s.hasta && u > (acc.ultimas.get(k) ?? '')) acc.ultimas.set(k, u);
      porCode.set(code, acc);
    }
    const regDe = new Map<string, Record<string, unknown>>();
    for (const r of registradas as Array<Record<string, unknown>>) if (!regDe.has(String(r['code']))) regDe.set(String(r['code']), r);
    // `[MKT.24]` Antes de aplicar su migración la columna no viene en `p.*`: todas salen sin proveedor.
    const provIds = [...new Set([...regDe.values()].map((r) => r['supplier_id']).filter((x): x is string => typeof x === 'string' && !!x))];
    const provDe = new Map<string, ProveedorPromo>();
    if (provIds.length) {
      const ps = await trx('catalog.suppliers').whereIn('id', provIds).select('id', 'code', 'name');
      for (const p of ps as Array<Record<string, unknown>>) {
        provDe.set(String(p['id']), { id: String(p['id']), code: String(p['code'] ?? '').trim(), name: String(p['name'] ?? '').trim() });
      }
    }
    const out: PromoMkt[] = [];
    for (const [code, v] of porCode) {
      if (!v.canales.size) continue; // sin venta en ningún canal pedido
      const reg = regDe.get(code);
      if (reg && reg['activo'] === false) continue; // Mercadotecnia la sacó del ranking
      const nombre = nombreDe.get(code) ?? code;
      out.push({
        id: reg ? String(reg['id']) : idKepler(code),
        code,
        descripcion_kepler: nombre,
        mecanica: reg && String(reg['mecanica'] ?? '').trim() ? String(reg['mecanica']) : nombre,
        vigencia_desde: v.primera < s.lunes ? v.primera : s.lunes,
        vigencia_hasta: null,
        canales: CANALES.filter((c) => v.canales.has(c)),
        warehouse_codes: [...v.sucs].sort(),
        activo: true,
        notas: reg ? ((reg['notas'] as string) ?? null) : null,
        objetivos: reg ? n(reg['objetivos']) : 0,
        updated_at: reg && reg['updated_at'] instanceof Date ? (reg['updated_at'] as Date).toISOString() : '',
        updated_by_username: reg ? ((reg['updated_by_username'] as string) ?? null) : null,
        proveedor: reg && typeof reg['supplier_id'] === 'string' ? (provDe.get(reg['supplier_id']) ?? null) : null,
        proveedor_fuente: reg && typeof reg['supplier_id'] === 'string' && provDe.has(reg['supplier_id']) ? 'asignado' : null,
        ultima_venta: v.ultima || null,
        ultimas: [...v.ultimas.entries()].map(([k, fecha]) => {
          const [canal, warehouse_code] = k.split('|');
          return { canal: canal as Canal, warehouse_code, fecha };
        }),
      });
    }
    return out.sort((a, b) => a.mecanica.localeCompare(b.mecanica, 'es'));
  }

  /**
   * `[MKT.22]` El id de la promo cuyos objetivos se guardan. Un `k-<código>` (promo de Kepler que
   * nadie ha tocado) crea aquí su renglón: guarda la LLAVE de los objetivos, no una copia del
   * catálogo (el nombre se vuelve a leer de Kepler en cada consulta). Candado por código para que
   * dos personas guardando a la vez no creen dos renglones.
   */
  private async promoIdParaObjetivos(trx: Knex.Transaction, id: string, crear: boolean, quien?: Quien): Promise<string | null> {
    const k = ID_KEPLER.exec(id);
    if (!k) {
      const promo = await trx('commercial.mkt_ranking_promos').where({ id }).whereNull('deleted_at').first();
      if (!promo) throw new NotFoundException('Promoción no encontrada');
      return id;
    }
    const code = k[1];
    if (crear) await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`mkt_ranking_promo:${code}`]);
    const reg = await trx('commercial.mkt_ranking_promos').where({ code }).whereNull('deleted_at').orderBy('updated_at', 'desc').first();
    if (reg) return String(reg.id);
    if (!crear) return null;
    // `[MKT.45]` Que el código sea promoción, y su nombre, lo dice Kepler (no el catálogo).
    const nombre = (await this.promosKepler(trx)).get(code)?.nombre ?? null;
    if (!nombre) throw new NotFoundException('Ese código no es una promoción de Kepler');
    const [row] = await trx('commercial.mkt_ranking_promos').insert({
      tenant_id: this.tenantCtx.requireTenantId(), code, descripcion_kepler: nombre.slice(0, 300), mecanica: nombre.slice(0, 500),
      vigencia_desde: todayMx(), canales: [...CANALES], activo: true,
      created_by: quien?.id ?? null, created_by_username: quien?.username ?? null,
      updated_by: quien?.id ?? null, updated_by_username: quien?.username ?? null,
    }).returning('id');
    return String(row.id ?? row);
  }

  private async nombresSucursal(trx: Knex.Transaction): Promise<Map<string, string>> {
    const rows = await trx('commercial.warehouses').whereNull('deleted_at').whereNotNull('kepler_code')
      .select('kepler_code', 'name');
    return new Map(rows.map((r: { kepler_code: string; name: string }) => [String(r.kepler_code).trim(), r.name]));
  }

  /**
   * `[MKT.29]` La venta de la semana de las camionetas, con las mismas columnas que la consulta de la
   * línea de Kepler en el canal `ruta` (sucursal, `ruta:<número>`, sku, cantidad, descripciones).
   */
  /**
   * `[MKT.64]` TODA la venta del periodo de estos productos —con o sin promoción—, por canal y sucursal, con
   * el factor de caja de la ficha de Kepler de cada sucursal. Misma fuente, canales y refacturas que el ranking;
   * las camionetas con su sucursal madre (como en `venta()`).
   */
  private async ventaTotalProductos(desde: string, hasta: string, skus: string[]): Promise<{
    ventas: Array<{ canal: Canal; warehouse_code: string; sku: string; qty: number }>; factor: Map<string, number>;
  }> {
    const factor = new Map<string, number>();
    if (!skus.length) return { ventas: [], factor };
    type Filas = { rows: Array<Record<string, unknown>> };
    const [k, c, fx] = await Promise.all([
      this.tk.run((t) => t.raw(
        `SELECT canal, warehouse_code, sku, sum(qty) qty
           FROM analytics.v_kepler_sales_lines
          WHERE business_date BETWEEN ? AND ? AND canal = ANY(?::text[]) AND sku = ANY(?::text[]) AND ${SIN_REFACTURA}
          GROUP BY 1, 2, 3`,
        [desde, hasta, [...CANALES], skus]) as unknown as Promise<Filas>),
      this.tk.run((t) => this.ventaCamionetas(t, desde, hasta, skus)),
      this.tk.run((t) => t.raw(`SELECT sucursal, sku, factor_caja FROM analytics.v_kepler_unit_ladder WHERE sku = ANY(?::text[])`, [skus]) as unknown as Promise<Filas>),
    ]);
    for (const x of fx.rows) {
      const v = nOrNull(x['factor_caja']);
      if (v && v > 0) factor.set(`${String(x['sucursal']).trim()}|${String(x['sku']).trim()}`, v);
    }
    const ventas = [
      ...k.rows.map((r) => ({ canal: String(r['canal']) as Canal, warehouse_code: String(r['warehouse_code']).trim(), sku: String(r['sku']).trim(), qty: n(r['qty']) })),
      ...c.rows.map((r) => ({ canal: 'ruta' as Canal, warehouse_code: String(r['warehouse_code']).trim(), sku: String(r['sku']).trim(), qty: n(r['qty']) })),
    ];
    return { ventas, factor };
  }

  private ventaCamionetas(trx: Knex.Transaction, desde: string, hasta: string, skus: string[]): Promise<{ rows: Array<Record<string, unknown>> }> {
    if (!skus.length) return Promise.resolve({ rows: [] });
    return trx.raw(
      `SELECT ${CAMIONETA_SUCURSAL} warehouse_code, ${CAMIONETA_CLAVE} vendor_code, 'Ruta ' || sl.source_branch vendor_name,
              btrim(sl.sku) sku, sum(sl.qty) qty, array_agg(DISTINCT sl.producto) descripciones
         FROM ${CAMIONETAS_FROM}
        WHERE ${CAMIONETAS_WHERE} AND sl.business_date BETWEEN ? AND ? AND btrim(sl.sku) = ANY(?::text[])
        GROUP BY 1, 2, 3, 4`,
      [desde, hasta, skus]) as unknown as Promise<{ rows: Array<Record<string, unknown>> }>;
  }

  /**
   * `promoId` (`[MKT.16]`): el ranking de UNA promoción — el lugar se recalcula sólo con ella, con
   * la misma regla. La lista de promos del filtro (`promos_lista`) sale siempre completa.
   * `sucursales`: el ranking de PROMOCIONES se calcula sólo con los participantes de esas sucursales;
   * el de participantes no cambia (su lugar es el de toda la semana; la pantalla sólo filtra filas).
   */
  async ranking(semanaPedida: string | undefined, canalPedido: string | undefined, promoId?: string, sucursales?: string[], proveedor?: string): Promise<RankingSemana> {
    const canal: Canal = esCanal(canalPedido) ? canalPedido : 'mostrador';
    const semana = this.semana(semanaPedida);
    // `[MKT.26]` En TRAMOS cortos y en paralelo, sin anidar: ninguno retiene su conexión mientras espera a
    // otro (con un pool de 10, anidar podía trabar peticiones simultáneas). Antes era una sola transacción
    // y sus consultas iban en fila: medido en prod (sólo lectura), Sucursales 4.4 s → ver el doc de fase.
    {
      type Filas = { rows: Array<Record<string, unknown>> };
      // Las existencias (sólo mostrador) arrancan YA, para TODOS los códigos de promoción: no esperan a
      // saber cuáles vendieron. Medido en prod: 355 códigos como ARREGLO en 0.8 s (menos que 61: otro
      // plan); como subconsulta `ANY(ARRAY(SELECT …))` el plan empeora (~5 s el ranking). Por eso dos pasos.
      const existenciasP: Promise<Filas> = canal === 'mostrador'
        ? this.tk.run(async (t) => {
          const cods = [...(await this.promosKepler(t)).keys()]; // `[MKT.45]`
          return t.raw(`SELECT warehouse_code, sku, qty_stock_units FROM analytics.v_erp_stock_on_hand WHERE sku = ANY(?::text[])`, [cods]) as unknown as Promise<Filas>;
        })
        : Promise.resolve({ rows: [] });
      existenciasP.catch(() => undefined); // se espera abajo
      const [nombres, delCanal] = await this.tk.run(async (trx) => [
        await this.nombresSucursal(trx),
        (await this.promosVigentes(trx, semana, canal)).filter((p) => p.canales.includes(canal)),
      ] as const);
      // Lo que NO depende del proveedor sale ya, para todas las promos del canal; se filtra en memoria.
      const codesCanal = [...new Set(delCanal.map((p) => p.code))];
      const idsCanal = delCanal.map((p) => p.id).filter((id) => !ID_KEPLER.test(id)); // los k-… no tienen objetivos fijos
      const independientes: Promise<[Filas, Array<Record<string, unknown>>, ObjetivoDinamico[]] | null> = delCanal.length
        ? Promise.all([
          Promise.all([
            this.tk.run((t) => t.raw(
              `SELECT warehouse_code, CASE WHEN ? = 'mostrador' THEN '' ELSE vendor_code END vendor_code,
                      max(vendor_name) vendor_name, sku, sum(qty) qty, array_agg(DISTINCT producto) descripciones
                 FROM analytics.v_kepler_sales_lines
                WHERE business_date BETWEEN ? AND ? AND sku = ANY(?::text[]) AND canal = ? AND ${SIN_REFACTURA}
                GROUP BY 1, 2, 4`,
              [canal, semana.lunes, semana.hasta, codesCanal, canal]) as unknown as Promise<Filas>),
            // `[MKT.29]` En Rutas, además, cada camioneta (push): Kepler central sólo tiene `06:30001`.
            canal === 'ruta' ? this.tk.run((t) => this.ventaCamionetas(t, semana.lunes, semana.hasta, codesCanal)) : Promise.resolve({ rows: [] }),
          ]).then(([k, c]): Filas => ({ rows: [...k.rows, ...c.rows] })),
          this.tk.run((t) => t('commercial.mkt_ranking_objectives').whereIn('promo_id', idsCanal).where('canal', canal) as unknown as Promise<Array<Record<string, unknown>>>),
          // `[MKT.17]` El objetivo dinámico de ESTA semana (la matview, ~130 ms medido).
          this.tk.run((t) => this.objetivosDinamicos(t, delCanal, semana, [canal])),
        ])
        : Promise.resolve(null);
      independientes.catch(() => undefined); // se espera abajo; esto sólo evita un «rechazo sin manejar» entretanto
      // `[MKT.15]` El producto de cada promo (tickets de las 4 semanas que cierran ésta, sin salir de su
      // vigencia) se identifica ANTES de filtrar: de él sale el proveedor derivado (`[MKT.24]`), que filtra.
      const hace4 = sumarDias(semana.lunes, -21);
      const [identificados, todas] = await this.tk.run(async (trx) => {
        const ident = delCanal.length
          ? await this.productosConCache(trx, delCanal.map((p) => ({
            code: p.code, descripcion: p.descripcion_kepler ?? p.mecanica, desde: p.vigencia_desde > hace4 ? p.vigencia_desde : hace4, hasta: semana.hasta,
          })))
          : new Map<string, ProductosDePromo>();
        return [ident, await this.conProveedorDelProducto(trx, delCanal, ident)] as const;
      });
      // `[MKT.24]` El proveedor filtra como la promo: el lugar se recalcula sólo con las suyas.
      const delProveedor = (p: PromoMkt) => !proveedor || (proveedor === SIN_PROVEEDOR ? !p.proveedor : p.proveedor?.id === proveedor);
      const promos = todas.filter((p) => (!promoId || p.id === promoId) && delProveedor(p));
      const base: RankingSemana = {
        semana, canal, canal_texto: CANAL_TEXTO[canal], promos_vigentes: promos.length,
        promos_lista: todas.map((p) => ({ id: p.id, code: p.code, mecanica: p.mecanica, proveedor_id: p.proveedor?.id ?? null }))
          .sort((a, b) => a.mecanica.localeCompare(b.mecanica, 'es')),
        promo_filtrada: promoId ? (promos[0]?.id ?? null) : null,
        proveedores_lista: listaProveedores(todas),
        proveedor_filtrado: proveedor ?? null,
        promedio_general: null, participantes: [], promos_ranking: [], vendedoras: null, codigos_barras: {},
        criterio: 'Objetivo = el que fijó Mercadotecnia o, si no fijó, el DINÁMICO: el promedio de las 4 semanas anteriores '
          + 'dentro de la vigencia, recalculado cada semana. '
          + 'Cubrimiento = venta ÷ objetivo semanal, con tope de 100 % por promoción. El lugar es el promedio de '
          + 'las promociones CON objetivo; las que no tienen se cuentan aparte. Venta = veces que se aplicó el código de '
          + 'promoción en Kepler, de lunes a domingo, en piezas (en Kepler la caja de un código de promoción es de 1 '
          + 'pieza; las cajas son las del producto que la activa, cuando se identifica). Proveedor = el que asignó '
          + 'Mercadotecnia en Objetivos o, si no asignó, el del producto que activa la promoción (marcado «del '
          + 'producto», sólo si todos sus productos son de un mismo proveedor). Kepler registra el código de la '
          + 'promoción a nombre de «PROMOCIONES MKT». '
          + 'Vendedor (Vecinal, Rutas, Telemarketing): Kepler guarda la RUTA, no a la persona; el nombre es el chofer '
          + 'al que se le paga la comisión de la ruta o, si no tiene, quien la tiene asignada en la Suite; es el de HOY '
          + '(no hay historial: en semanas pasadas puede no ser quien vendió). Una ruta sin ligar muestra el nombre de '
          + 'Kepler. Rutas: cada camioneta de ruta directa con su propia venta (la que sube su Kepler), más la venta '
          + 'que Kepler registra en la sucursal a nombre de la ruta.',
        consultado_at: new Date().toISOString(),
      };
      if (!promos.length) { await Promise.all([independientes, existenciasP]); return base; }

      // Quién vendió (mostrador) también en paralelo con lo que sigue.
      const vendedorasP = canal === 'mostrador' ? this.tk.run((t) => this.vendedorasDeLaSemana(t, promos, semana, nombres)) : Promise.resolve(null);
      vendedorasP.catch(() => undefined);
      // `[MKT.28]`/`[MKT.29]` Fuera de mostrador, quién trabaja cada ruta (comisión → asignación → Kepler,
      // la misma respuesta que Ventas por ruta). Si no se puede leer, el ranking sale con el nombre de
      // Kepler o «Ruta N» (y lo dice `vendedor_fuente`), no se cae.
      const tenantId = this.tenantCtx.requireTenantId();
      const quienP: Promise<QuienTrabajaLasRutas | null> = canal === 'mostrador'
        ? Promise.resolve(null)
        : this.tk.run((t) => leerQuienTrabajaLasRutas(t, tenantId)).catch((e: unknown) => {
          this.logger.warn(`[MKT.29] quién trabaja las rutas, no leído: ${e instanceof Error ? e.message : String(e)}`);
          return null;
        });
      const [[ventasCanal, objetivosCanal, dinamicosCanal], existencias] = await Promise.all([independientes.then((x) => x!), existenciasP]);
      const codeSet = new Set(promos.map((p) => p.code));
      const idSet = new Set(promos.map((p) => p.id));
      const ventas = { rows: ventasCanal.rows.filter((v) => codeSet.has(String(v['sku']))) };
      const objetivos = objetivosCanal.filter((o) => idSet.has(String(o['promo_id'])));
      const dinamicos = dinamicosCanal.filter((d) => idSet.has(d.promo_id));

      const ventaDe = new Map<string, { qty: number; desc: string[]; vendor_name: string }>();
      for (const v of ventas.rows as Array<Record<string, unknown>>) {
        ventaDe.set(`${v['warehouse_code']}|${v['vendor_code']}|${v['sku']}`, {
          qty: n(v['qty']), desc: ((v['descripciones'] as string[]) ?? []).filter(Boolean), vendor_name: String(v['vendor_name'] ?? ''),
        });
      }
      // `[MKT.17]` Lo que Marketing FIJÓ gana; donde no fijó nada, el dinámico de esta semana.
      const objDe = new Map<string, { v: number; fuente: 'fijo' | 'dinamico' }>();
      for (const d of dinamicos) {
        if (d.sugerido !== null) objDe.set(`${d.promo_id}|${d.warehouse_code}|${d.vendor_code}`, { v: d.sugerido, fuente: 'dinamico' });
      }
      for (const o of objetivos as Array<Record<string, unknown>>) {
        objDe.set(`${o['promo_id']}|${o['warehouse_code']}|${o['vendor_code'] ?? ''}`, { v: n(o['objetivo_semanal']), fuente: 'fijo' });
      }
      const exDe = new Map<string, number>();
      for (const e of existencias.rows as Array<Record<string, unknown>>) exDe.set(`${e['warehouse_code']}|${e['sku']}`, n(e['qty_stock_units']));

      // `[MKT.15]` La venta de la semana de esos productos, en el mismo canal y participante. Se lee
      // la línea (no la matview: ésa pide el producto en el catálogo) y la caja sale de la ficha de
      // Kepler de cada sucursal, en consulta aparte (unirla dentro tardaba 31 s, ver incentivos).
      const skusProducto = [...new Set([...identificados.values()].flatMap((x) => x.productos.map((p) => p.sku)))];
      // `[MKT.27]` Sus códigos de barras, en paralelo y sin tumbar el ranking si fallan (NULL = no medido).
      const codigosP: Promise<Record<string, string[]> | null> = skusProducto.length
        ? this.tk.run((trx) => trx.raw(
          `SELECT sku, array_agg(DISTINCT btrim(barcode) ORDER BY btrim(barcode)) codigos
             FROM catalog.product_barcodes
            WHERE sku = ANY(?::text[]) AND deleted_at IS NULL AND btrim(barcode) <> ''
            GROUP BY sku`,
          [skusProducto]) as unknown as Promise<Filas>)
          .then((r) => Object.fromEntries((r.rows as Array<Record<string, unknown>>).map((x) => [String(x['sku']), (x['codigos'] as string[]) ?? []])))
          .catch((e: unknown) => { this.logger.warn(`[MKT.27] códigos de barras no leídos: ${e instanceof Error ? e.message : String(e)}`); return null; })
        : Promise.resolve({});
      const [ventaProd, factores] = skusProducto.length
        ? await Promise.all([
          Promise.all([
            this.tk.run((trx) => trx.raw(
              `SELECT warehouse_code, CASE WHEN ? = 'mostrador' THEN '' ELSE vendor_code END vendor_code, sku, sum(qty) qty
                 FROM analytics.v_kepler_sales_lines
                WHERE business_date BETWEEN ? AND ? AND sku = ANY(?::text[]) AND canal = ? AND ${SIN_REFACTURA}
                GROUP BY 1, 2, 3`,
              [canal, semana.lunes, semana.hasta, skusProducto, canal]) as unknown as Promise<Filas>),
            canal === 'ruta' ? this.tk.run((t) => this.ventaCamionetas(t, semana.lunes, semana.hasta, skusProducto)) : Promise.resolve({ rows: [] }),
          ]).then(([k, c]): Filas => ({ rows: [...k.rows, ...c.rows] })),
          this.tk.run((trx) => trx.raw(`SELECT sucursal, sku, factor_caja FROM analytics.v_kepler_unit_ladder WHERE sku = ANY(?::text[])`, [skusProducto]) as unknown as Promise<Filas>),
        ])
        : [{ rows: [] }, { rows: [] }];
      const prodDe = new Map<string, number>();
      for (const v of ventaProd.rows as Array<Record<string, unknown>>) prodDe.set(`${v['warehouse_code']}|${v['vendor_code']}|${v['sku']}`, n(v['qty']));
      const factorDe = new Map<string, number>();
      for (const f of factores.rows as Array<Record<string, unknown>>) {
        const v = nOrNull(f['factor_caja']);
        if (v && v > 0) factorDe.set(`${String(f['sucursal']).trim()}|${f['sku']}`, v);
      }

      // Participantes: en mostrador, cada sucursal donde aplica alguna promo; en los demás canales,
      // cada vendedor que vendió algún código o que tiene un objetivo.
      const part = new Map<string, { warehouse_code: string; vendor_code: string; vendor_name: string }>();
      const sucursalesDePromo = (p: PromoMkt) => p.warehouse_codes ?? [...nombres.keys()].filter((k) => k !== '00');
      if (canal === 'mostrador') {
        for (const p of promos) for (const w of sucursalesDePromo(p)) part.set(`${w}|`, { warehouse_code: w, vendor_code: '', vendor_name: '' });
      } else {
        for (const v of ventas.rows as Array<Record<string, unknown>>) {
          const k = `${v['warehouse_code']}|${v['vendor_code']}`;
          if (!part.has(k)) part.set(k, { warehouse_code: String(v['warehouse_code']), vendor_code: String(v['vendor_code']), vendor_name: String(v['vendor_name'] ?? '') });
        }
        for (const o of objetivos as Array<Record<string, unknown>>) {
          const k = `${o['warehouse_code']}|${o['vendor_code']}`;
          if (!part.has(k)) part.set(k, { warehouse_code: String(o['warehouse_code']), vendor_code: String(o['vendor_code']), vendor_name: '' });
        }
        // `[MKT.17]` Quien vendió en las semanas previas tiene objetivo dinámico: si esta semana no
        // vendió, entra con venta 0 (antes desaparecía del ranking sin que se notara).
        for (const d of dinamicos) {
          const k = `${d.warehouse_code}|${d.vendor_code}`;
          if (d.sugerido !== null && !part.has(k)) part.set(k, { warehouse_code: d.warehouse_code, vendor_code: d.vendor_code, vendor_name: d.vendor_name });
        }
      }

      const quienRuta = await quienP;
      const participantes = [...part.values()].map((pa) => {
        const promosDe = promos.filter((p) => !p.warehouse_codes || p.warehouse_codes.includes(pa.warehouse_code));
        const renglones: RenglonRanking[] = promosDe.map((p) => {
          const v = ventaDe.get(`${pa.warehouse_code}|${pa.vendor_code}|${p.code}`);
          const o = objDe.get(`${p.id}|${pa.warehouse_code}|${pa.vendor_code}`);
          const venta = v?.qty ?? 0;
          const alta = normal(p.descripcion_kepler);
          const ident = identificados.get(p.code);
          const productos: VentaProductoPromo[] = (ident?.productos ?? []).map((x) => {
            const unidades = prodDe.get(`${pa.warehouse_code}|${pa.vendor_code}|${x.sku}`) ?? 0;
            const f = factorDe.get(`${pa.warehouse_code}|${x.sku}`);
            return { sku: x.sku, nombre: x.nombre, unidades, cajas: f ? Math.round((unidades / f) * 100) / 100 : null };
          });
          return {
            productos,
            productos_metodo: ident?.metodo ?? 'sin_identificar',
            productos_nota: ident?.nota ?? 'Sin dato.',
            promo_id: p.id, code: p.code, mecanica: p.mecanica,
            objetivo: o?.v ?? null, objetivo_fuente: o?.fuente ?? null,
            venta, cubrimiento: cubrimiento(venta, o?.v ?? null),
            existencia: canal === 'mostrador' ? (exDe.get(`${pa.warehouse_code}|${p.code}`) ?? null) : null,
            descripcion_distinta: !!alta && !!v?.desc.length && v.desc.some((d) => normal(d) !== alta),
          };
        }).sort((a, b) => (b.cubrimiento ?? -1) - (a.cubrimiento ?? -1) || b.venta - a.venta);
        const pt = puntaje(renglones.map((r) => ({ promo_id: r.promo_id, objetivo: r.objetivo, venta: r.venta })));
        const wname = nombres.get(pa.warehouse_code) ?? `Sucursal ${pa.warehouse_code}`;
        // Un vendedor con objetivo y sin venta no trae nombre de la venta: se muestra su clave de Kepler.
        const vname = pa.vendor_name || pa.vendor_code.split(':').pop() || pa.vendor_code;
        // `[MKT.28]` Kepler guarda la RUTA, no a la persona: el nombre sale de quién trabaja esa ruta.
        const ruta = canal === 'mostrador' ? null : (pa.vendor_code.split(':').pop() || null);
        const camioneta = pa.vendor_code.startsWith(PREFIJO_CAMIONETA);
        const quien = ruta ? (quienRuta?.de(ruta, camioneta ? null : pa.warehouse_code) ?? null) : null;
        // Sin persona: la clave de Kepler trae su nombre de vendedor; la camioneta sólo su número.
        const fuente: ParticipanteRanking['vendedor_fuente'] = canal === 'mostrador' ? null : (quien ? quien.fuente : (camioneta ? 'sin_dato' : 'kepler'));
        return {
          clave: `${pa.warehouse_code}|${pa.vendor_code}`, warehouse_code: pa.warehouse_code, warehouse_name: wname,
          vendor_code: pa.vendor_code, nombre: canal === 'mostrador' ? wname : (quien?.nombre ?? vname),
          ...pt, promos: renglones,
          vendedor_fuente: fuente,
          ruta,
          otros_vendedores: quien?.otros ?? [],
        };
      });
      const ordenados = ordenarRanking(participantes);

      // `[MKT.16]` Ranking de PROMOCIONES: cada promo con los renglones de todos sus participantes,
      // con la MISMA regla (tope de 100 %, sólo los que tienen objetivo, sin lugar si nadie tiene).
      const promosRanking = ordenarRanking(promos.map((p) => {
        const filas = ordenados.filter((pa) => !sucursales?.length || sucursales.includes(pa.warehouse_code))
          .flatMap((pa) => pa.promos.filter((x) => x.promo_id === p.id));
        const pt = puntaje(filas.map((x) => ({ promo_id: p.id, objetivo: x.objetivo, venta: x.venta })));
        const ident = identificados.get(p.code);
        return {
          promo_id: p.id, code: p.code, nombre: p.mecanica, proveedor: p.proveedor ?? null, proveedor_fuente: p.proveedor_fuente ?? null,
          productos: (ident?.productos ?? []).map((x) => x.nombre ?? x.sku),
          productos_metodo: ident?.metodo ?? ('sin_identificar' as MetodoProducto),
          participantes: filas.length,
          venta_total: filas.reduce((a, x) => a + x.venta, 0),
          objetivo_total: filas.reduce((a, x) => a + (x.objetivo ?? 0), 0),
          ...pt,
        };
      }));
      const [vendedoras, codigos_barras] = await Promise.all([vendedorasP, codigosP]);
      return { ...base, participantes: ordenados, promedio_general: promedioGeneral(ordenados), promos_ranking: promosRanking, vendedoras, codigos_barras };
    }
  }

  // ═════════════════════════════════ venta: los dos rankings ═════════════════════════════════

  /**
   * `[MKT.30]`/`[MKT.31]` El ranking de PROMOCIONES (toda la venta de la semana, los 4 canales, más
   * vendida primero) y el de VENDEDORES (sólo lo que se le cargó a cada uno). Las reglas viven en
   * `mkt-venta.logic.ts`; aquí sólo se lee:
   *  · la línea de venta de Kepler (`v_kepler_sales_lines`) de los TICKETS con alguna promoción, sólo
   *    las líneas de los códigos de promo y de los productos que las activan (`[MKT.15]`);
   *  · las camionetas de ruta directa (push, `[MKT.29]`), con su folio como ticket;
   *  · quién vendió en mostrador: lo que asignó la cajera (`mkt_promo_ticket_sellers`, `[MKT.18]`);
   *  · objetivos fijados por Mercadotecnia o, donde no hay, el dinámico (`[MKT.17]`);
   *  · la zona de cada sucursal (`commercial.warehouses.zone_id` → `trade.zones`); sin zona = «Sin zona».
   * Sólo lectura. El tiempo en prod está NO MEDIDO (el servidor no respondía al escribir esto).
   */
  /** `[MKT.51]` Un rango libre reemplaza a la semana. Una sola regla para `venta` y `complemento`. */
  private periodoPedido(semanaPedida: string | undefined, rango?: { desde?: string; hasta?: string }): Periodo {
    return rango && (rango.desde || rango.hasta)
      ? this.periodo(rango.desde ?? '', rango.hasta ?? '')
      : periodoDeSemana(this.semana(semanaPedida));
  }

  /**
   * `[MKT.58]` Lo que la pantalla pide APARTE del ranking, porque cuesta más y el ranking no lo espera:
   *  · `no_activas`: lo que Kepler marca como promoción y no vendió en el periodo ni en sus 4 semanas
   *    previas, con su última venta histórica (`kdm2`→`kdm1`, ~3 s en prod; en caché 30 min).
   *  · `vendedores_actividad`: TODOS los que vendieron algo (lo que sea) en el periodo, con sus tickets,
   *    para que el ranking de vendedores muestre también a quien no vendió promociones (Kepler: 2.9 s la
   *    semana, 11.8 s 31 días, medido en prod 2026-12-01; en caché 10 min por periodo).
   * Sólo lectura. Los filtros canal · sucursal · zona valen para la actividad; las no activas no tienen
   * venta, así que no se filtran (la pantalla lo dice).
   */
  async complemento(semanaPedida: string | undefined, filtro: FiltroVenta, rango?: { desde?: string; hasta?: string }): Promise<VentaComplemento> {
    const semana = this.periodoPedido(semanaPedida, rango);
    const f: FiltroVenta = { canal: filtro.canal ?? null, sucursal: filtro.sucursal ?? null, zona: filtro.zona ?? null };
    const tenantId = this.tenantCtx.requireTenantId();
    const [sucursales, kepler, vigentes, desactivadasFilas] = await this.tk.run(async (trx) => [
      await this.sucursalesConZona(trx),
      await this.promosKepler(trx),
      await this.promosVigentes(trx, semana),
      // Las que Mercadotecnia sacó del ranking: `promosVigentes` no las devuelve aunque vendan; no son «no activas».
      // Se mira la fila MÁS RECIENTE de cada código (como `promosVigentes`): una fila vieja inactiva no manda.
      (await trx.raw(
        `/* mkt:desactivadas */
         SELECT code FROM (
           SELECT DISTINCT ON (btrim(code)) btrim(code) code, activo
             FROM commercial.mkt_ranking_promos
            WHERE deleted_at IS NULL
            ORDER BY btrim(code), updated_at DESC) x
          WHERE activo = false`)).rows as Array<Record<string, unknown>>,
    ] as const);
    const conActividad = new Set(vigentes.map((p) => p.code));
    const desactivadas = new Set(desactivadasFilas.map((r) => String(r['code']).trim()));
    const sinActividad = [...kepler.values()].filter((p) => !conActividad.has(p.code) && !desactivadas.has(p.code));
    const quienP: Promise<QuienTrabajaLasRutas | null> = this.tk.run((t) => leerQuienTrabajaLasRutas(t, tenantId)).catch((e: unknown) => {
      this.logger.warn(`[MKT.58] quién trabaja las rutas, no leído: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    });
    // La plantilla de rutas va en su propio tramo: si falla, el resto sigue y la lista dice «no se pudo leer» (null).
    const plantillaP: Promise<PuestoDeRuta[] | null> = this.tk.run((t) => this.plantillaRutas(t)).catch((e: unknown) => {
      this.logger.warn(`[MKT.58] plantilla de rutas, no leída: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    });
    const [ultimas, actividad, quienRuta, plantilla] = await Promise.all([
      sinActividad.length ? this.tk.run((t) => this.ultimasVentas(t, sinActividad.map((p) => p.code), semana.hasta)) : Promise.resolve(new Map<string, string>()),
      this.tk.run((t) => this.actividadVendedores(t, semana)),
      quienP,
      plantillaP,
    ]);
    // No activa = sin venta en el periodo NI en sus 4 semanas previas. La que sí vendió en esa ventana pero fuera
    // de los 4 canales del ranking (p. ej. a crédito) no es «no activa»: se cuenta aparte y la pantalla lo dice.
    const inicioVentana = sumarDias(semana.lunes, -28);
    const candidatas = sinActividad.map((p) => ({ code: p.code, nombre: p.nombre, ultima_venta: ultimas.get(p.code) ?? null, tipo_mecanica: mecanicaDePromocion(p.nombre) }));
    const no_activas: PromoNoActiva[] = candidatas.filter((p) => !p.ultima_venta || p.ultima_venta < inicioVentana)
      .sort((a, b) => (b.ultima_venta ?? '').localeCompare(a.ultima_venta ?? '') || a.code.localeCompare(b.code));

    const nombreSuc = (w: string) => sucursales.get(w)?.nombre ?? `Sucursal ${w}`;
    const nombreKepler = new Map<string, string>();
    for (const a of actividad) if (a.vendor_name) nombreKepler.set(a.canal === 'mostrador' ? PREFIJO_PISO + a.vendor_code : a.vendor_code, a.vendor_name);
    const porClave = new Map<string, VendedorActividad>();
    for (const a of actividad) {
      const clave0 = claveVendedorKepler(a.vendor_code);
      if (!enFiltro(f, a.canal, a.warehouse_code, sucursales) || !clave0) continue;
      const vendedor = a.canal === 'mostrador' ? PREFIJO_PISO + clave0 : clave0;
      const clave = `${a.canal}|${a.warehouse_code}|${vendedor}`;
      const previo = porClave.get(clave);
      if (previo) { previo.tickets += a.tickets; continue; }
      porClave.set(clave, {
        clave, canal: a.canal, warehouse_code: a.warehouse_code, vendedor, tickets: a.tickets,
        ...this.nombrarVendedor({ canal: a.canal, warehouse_code: a.warehouse_code, vendedor }, { nombreSuc, nombrePersona: new Map(), nombreKepler, quienRuta }),
      });
    }
    // Los tickets que la cajera asignó a una persona ya NO cuentan para el piso (la consulta los excluye por la llave
    // del ticket, así que salen del piso de SU clave de Kepler). El total de la persona no se sabe (Kepler no la
    // registra): no tiene fila de actividad y su % sale «sin dato».
    // Los de la plantilla que no salen en la actividad de su canal (misma llave y mismo filtro). Para ellos, y sólo
    // ellos, se busca su venta del periodo por la clave de Kepler en TODOS los canales: «sin venta» sólo si no hay ni un ticket.
    let vendedores_sin_venta: VentaComplemento['vendedores_sin_venta'] = null;
    if (plantilla) {
      const claves = new Set(porClave.keys());
      const candidatos = puestosSinVenta(plantilla, claves, [], f, sucursales);
      const ventaOtros: VentaDeClave[] | null = candidatos.length
        ? await this.tk.run((t) => this.ventaDeClaves(t, semana, candidatos.map((c) => clavesDePuesto(c).kepler))).catch((e: unknown) => {
          this.logger.warn(`[MKT.58] venta de la plantilla, no leída: ${e instanceof Error ? e.message : String(e)}`);
          return null;
        })
        : [];
      if (ventaOtros) {
        vendedores_sin_venta = puestosSinVenta(plantilla, claves, ventaOtros, f, sucursales).map((p) => ({
          ...p,
          ...this.nombrarVendedor({ canal: p.canal, warehouse_code: p.warehouse_code, vendedor: p.vendedor }, { nombreSuc, nombrePersona: new Map(), nombreKepler, quienRuta }),
        }));
      }
    }
    const plantilla_rutas = plantilla
      ? { vecinal: plantilla.filter((p) => p.canal === 'preventa').length, camionetas: plantilla.filter((p) => p.canal === 'ruta').length }
      : null;
    return {
      semana, no_activas, vendedores_sin_venta, plantilla_rutas,
      vendedores_actividad: [...porClave.values()].sort((a, b) => b.tickets - a.tickets || a.clave.localeCompare(b.clave)),
      fuera: { desactivadas: [...desactivadas].filter((c) => kepler.has(c)).length, otros_canales: candidatas.length - no_activas.length },
      consultado_at: new Date().toISOString(),
    };
  }

  /**
   * `[MKT.58]` La última venta (U-D-8/10/12, sin cancelados) de cada código HASTA el fin del periodo (viendo una
   * semana pasada no se cuela lo de después). Primero las líneas por el índice de SKU (`[MKT.55]`).
   */
  private async ultimasVentas(trx: Knex.Transaction, codes: string[], hasta: string): Promise<Map<string, string>> {
    const ordenados = [...new Set(codes)].sort();
    const leer = async (): Promise<Array<[string, string]>> => ((await trx.raw(
      `/* mkt:ultimas-ventas */
       WITH l AS MATERIALIZED (
         SELECT d.sucursal, d.c1, d.c2, d.c3, d.c4, d.c5, d.c6, btrim(d.c8) code
           FROM kepler_ods.kdm2 d
          WHERE btrim(d.c8) = ANY(?::text[]) AND d.c2 = 'U' AND d.c3 = 'D')
       SELECT l.code, max(h.c9::date)::text ultima
         FROM l
         JOIN kepler_ods.kdm1 h ON h.sucursal = l.sucursal AND h.c1 = l.c1 AND h.c2 = l.c2 AND h.c3 = l.c3
                               AND h.c4 = l.c4 AND h.c5 = l.c5 AND h.c6 = l.c6
        WHERE (h.c4)::integer IN (8, 10, 12) AND coalesce(nullif(btrim(h.c43), ''), '') <> 'C' AND h.c9::date <= ?::date
        GROUP BY 1`, [ordenados, hasta])).rows as Array<Record<string, unknown>>).map((r) => [String(r['code']), String(r['ultima'])]);
    if (!this.cache) return new Map(await leer());
    const firma = createHash('sha1').update(ordenados.join(',')).digest('hex');
    return new Map(await this.cache.getOrSet(`mkt-ranking:ultimas-ventas:${hasta}|${firma}`, ULTIMAS_VENTAS_TTL_MS, leer));
  }

  /**
   * `[MKT.58]` La plantilla de rutas: vecinal (catálogo «rutas» con persona asignada y clave de Kepler, como en
   * `leerQuienTrabajaLasRutas`) y camionetas (configuración de comisiones que son ruta en Wincaja, con la sucursal de
   * su padre, como el ranking). Cambia despacio: en caché 10 min.
   */
  private async plantillaRutas(trx: Knex.Transaction): Promise<PuestoDeRuta[]> {
    const leer = async (): Promise<PuestoDeRuta[]> => {
      const vecinal = (await trx.raw(
        `/* mkt:plantilla:vecinal */
         SELECT DISTINCT NULLIF(btrim(cat.erp_source_branch), '') suc, NULLIF(btrim(cat.erp_vendor_code), '') codigo
           FROM trade.catalogs cat
           JOIN public.daily_assignments da ON da.route_id = cat.id AND da.deleted_at IS NULL AND COALESCE(da.activo, true)
           JOIN public.users u ON u.id = da.user_id AND u.deleted_at IS NULL
          WHERE cat.catalog_id = 'rutas' AND cat.deleted_at IS NULL`)).rows as Array<{ suc: string | null; codigo: string | null }>;
      const camionetas = (await trx.raw(
        `/* mkt:plantilla:camionetas */
         SELECT DISTINCT btrim(c.route_code) codigo, ${CAMIONETA_SUCURSAL} suc
           FROM commercial.commission_route_config c
           JOIN wincaja.branches b ON b.tenant_id = c.tenant_id AND b.source_branch = btrim(c.route_code) AND b.is_route
           JOIN wincaja.branches pb ON pb.tenant_id = b.tenant_id AND pb.source_branch = b.parent_branch
          WHERE c.tenant_id = public.current_tenant_id() AND c.deleted_at IS NULL`)).rows as Array<{ suc: string | null; codigo: string | null }>;
      return armarPlantilla(vecinal, camionetas);
    };
    if (!this.cache) return leer();
    return this.cache.getOrSet('mkt-ranking:plantilla-rutas', PRODUCTOS_TTL_MS, leer);
  }

  /** `[MKT.58]` Tickets del periodo de unas claves de Kepler, en CUALQUIER canal (crédito incluido). Medido en prod: 0.15 s la semana. */
  private async ventaDeClaves(trx: Knex.Transaction, s: Periodo, claves: string[]): Promise<VentaDeClave[]> {
    if (!claves.length) return [];
    return ((await trx.raw(
      `/* mkt:plantilla:venta */
       SELECT warehouse_code, btrim(vendor_code) vendedor, canal, count(DISTINCT ticket_id)::int tickets
         FROM analytics.v_kepler_sales_lines
        WHERE business_date BETWEEN ? AND ? AND ${SIN_REFACTURA} AND btrim(vendor_code) = ANY(?::text[])
        GROUP BY 1, 2, 3`, [s.lunes, s.hasta, [...new Set(claves)]])).rows as Array<Record<string, unknown>>)
      .map((r) => ({ warehouse_code: String(r['warehouse_code']).trim(), vendedor: String(r['vendedor']), canal: String(r['canal']), tickets: Number(r['tickets']) || 0 }));
  }

  /** `[MKT.58]` Tickets de cada vendedor en el periodo (todo producto): Kepler por clave y las camionetas por número. */
  private async actividadVendedores(trx: Knex.Transaction, s: Periodo): Promise<ActividadFila[]> {
    const leer = async (): Promise<ActividadFila[]> => {
      const [k, c] = await Promise.all([
        trx.raw(
          // Misma llave de ticket que el ranking (sucursal · tipo · caja · folio): `ticket_id` no trae el tipo.
          // En mostrador, el ticket que la cajera asignó a una persona no es del piso (misma regla que `venta`).
          `SELECT l.canal, l.warehouse_code, btrim(l.vendor_code) vendor_code, max(btrim(l.vendor_name)) vendor_name,
                  count(DISTINCT (l.doc_tipo, l.caja, l.folio)) FILTER (WHERE l.canal <> 'mostrador' OR s.person_code IS NULL)::int tickets
             FROM analytics.v_kepler_sales_lines l
             LEFT JOIN commercial.mkt_promo_ticket_sellers s
               ON s.warehouse_code = l.warehouse_code AND s.doc_tipo = l.doc_tipo
              AND btrim(s.caja) = btrim(l.caja) AND btrim(s.folio) = btrim(l.folio) AND s.business_date = l.business_date
            WHERE l.business_date BETWEEN ? AND ? AND l.canal = ANY(?::text[]) AND l.${SIN_REFACTURA}
            GROUP BY 1, 2, 3`, [s.lunes, s.hasta, [...CANALES]]),
        trx.raw(
          `SELECT ${CAMIONETA_SUCURSAL} warehouse_code, ${CAMIONETA_CLAVE} vendor_code, count(DISTINCT sl.doc_ref)::int tickets
             FROM ${CAMIONETAS_FROM}
            WHERE ${CAMIONETAS_WHERE} AND sl.business_date BETWEEN ? AND ?
            GROUP BY 1, 2`, [s.lunes, s.hasta]),
      ]);
      return [
        ...(k.rows as Array<Record<string, unknown>>).filter((r) => esCanal(r['canal'])).map((r) => ({
          canal: r['canal'] as Canal, warehouse_code: String(r['warehouse_code']), vendor_code: String(r['vendor_code'] ?? ''),
          vendor_name: r['vendor_name'] ? String(r['vendor_name']) : null, tickets: n(r['tickets']),
        })),
        ...(c.rows as Array<Record<string, unknown>>).map((r) => ({
          canal: 'ruta' as Canal, warehouse_code: String(r['warehouse_code']), vendor_code: String(r['vendor_code']), vendor_name: null, tickets: n(r['tickets']),
        })),
      ];
    };
    if (!this.cache) return leer();
    return this.cache.getOrSet(`mkt-ranking:actividad:${s.lunes}|${s.hasta}`, PRODUCTOS_TTL_MS, leer);
  }

  async venta(semanaPedida: string | undefined, filtro: FiltroVenta, rango?: { desde?: string; hasta?: string }): Promise<VentaSemana> {
    // `[MKT.51]` Un rango libre reemplaza a la semana; el objetivo semanal se prorratea (días ÷ 7).
    const semana: Periodo = this.periodoPedido(semanaPedida, rango);
    // El automático es el promedio de las 4 semanas ANTERIORES a la semana en que empieza el periodo.
    const semanaBase = semana.rango ? this.semana(semana.desde) : semana;
    const factor = factorObjetivo(semana);
    const delPeriodo = (semanal: number) => (semana.rango ? Math.round(semanal * factor * 10) / 10 : semanal);
    type Filas = { rows: Array<Record<string, unknown>> };
    const f: FiltroVenta = { canal: filtro.canal ?? null, sucursal: filtro.sucursal ?? null, zona: filtro.zona ?? null };
    const [sucursales, promos] = await this.tk.run(async (trx) => [
      await this.sucursalesConZona(trx),
      await this.promosVigentes(trx, semana),
    ] as const);
    const vacio: VentaSemana = {
      semana, filtro: { canal: f.canal ?? null, sucursal: f.sucursal ?? null, zona: f.zona ?? null },
      sucursales_lista: [], zonas_lista: [], totales: { paquetes: 0, objetivo: null, dinero: 0, promos: 0, promos_sin_dato: 0, promos_con_venta: 0, paquetes_con_objetivo: 0, avance: null, semaforo: null },
      sucursal_top: null, promos: [], codigos_barras: {}, vendedores: [], mostrador: null, dinero_contrastado: DINERO_CONTRASTADO,
      criterio: CRITERIO_VENTA, consultado_at: new Date().toISOString(),
    };
    if (!promos.length) return vacio;
    const codes = [...new Set(promos.map((p) => p.code))];
    const tenantId = this.tenantCtx.requireTenantId();
    const hace4 = sumarDias(semana.lunes, -21);

    // Lo que no depende de nada más, en paralelo y en tramos cortos (ver `ranking`, `[MKT.26]`).
    const identP = this.tk.run((trx) => this.productosConCache(trx, promos.map((p) => ({
      code: p.code, descripcion: p.descripcion_kepler ?? p.mecanica, desde: p.vigencia_desde > hace4 ? p.vigencia_desde : hace4, hasta: semana.hasta,
    }))));
    const idsFijos = promos.map((p) => p.id).filter((id) => !ID_KEPLER.test(id));
    const fijosP = idsFijos.length
      ? this.tk.run((t) => t('commercial.mkt_ranking_objectives').whereIn('promo_id', idsFijos) as unknown as Promise<Array<Record<string, unknown>>>)
      : Promise.resolve([] as Array<Record<string, unknown>>);
    // `[MKT.71]` El objetivo global de cada promoción (sólo las que tienen renglón; las k-… no pueden tenerlo).
    const globalesP = idsFijos.length
      ? this.tk.run((t) => t('commercial.mkt_ranking_promos').whereIn('id', idsFijos).whereNull('deleted_at')
        .whereNotNull('objetivo_global_semanal').select('id', 'objetivo_global_semanal') as unknown as Promise<Array<Record<string, unknown>>>)
      : Promise.resolve([] as Array<Record<string, unknown>>);
    Promise.resolve(globalesP).catch(() => undefined); // se espera abajo (como los demás: un thenable no siempre trae .catch)
    const dinamicosP = this.tk.run((t) => this.objetivosDinamicos(t, promos, semanaBase, [...CANALES]));
    const asignadosP = this.tk.run((t) => t('commercial.mkt_promo_ticket_sellers').whereBetween('business_date', [semana.lunes, semana.hasta])
      .select('warehouse_code', 'doc_tipo', 'caja', 'folio', 'person_code', 'person_name') as unknown as Promise<Array<Record<string, unknown>>>);
    const quienP: Promise<QuienTrabajaLasRutas | null> = this.tk.run((t) => leerQuienTrabajaLasRutas(t, tenantId)).catch((e: unknown) => {
      this.logger.warn(`[MKT.30] quién trabaja las rutas, no leído: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    });
    for (const p of [fijosP, dinamicosP, asignadosP]) Promise.resolve(p).catch(() => undefined); // se esperan abajo

    const ident = await identP;
    const skusProducto = [...new Set([...ident.values()].flatMap((x) => x.productos.map((p) => p.sku)))];
    const skus = [...new Set([...codes, ...skusProducto])];
    // `[MKT.24]` El proveedor (para buscar) y `[MKT.27]` los códigos de barras (pistola): no tumban la pantalla si fallan.
    const conProvP = this.tk.run((t) => this.conProveedorDelProducto(t, promos, ident)).catch((e: unknown) => {
      this.logger.warn(`[MKT.30] proveedor no leído: ${e instanceof Error ? e.message : String(e)}`);
      return promos;
    });
    const codigosP: Promise<Record<string, string[]> | null> = skusProducto.length
      ? Promise.resolve(this.tk.run((t) => t.raw(
        `SELECT sku, array_agg(DISTINCT btrim(barcode) ORDER BY btrim(barcode)) codigos
           FROM catalog.product_barcodes
          WHERE sku = ANY(?::text[]) AND deleted_at IS NULL AND btrim(barcode) <> ''
          GROUP BY sku`, [skusProducto]) as unknown as Promise<Filas>))
        .then((r) => Object.fromEntries(r.rows.map((x) => [String(x['sku']), (x['codigos'] as string[]) ?? []])))
        .catch((e: unknown) => { this.logger.warn(`[MKT.30] códigos de barras no leídos: ${e instanceof Error ? e.message : String(e)}`); return null; })
      : Promise.resolve({});
    const [kepler, camionetas] = await Promise.all([
      this.tk.run((t) => t.raw(
        `WITH tk AS MATERIALIZED (
           SELECT DISTINCT warehouse_code, doc_tipo, caja, folio
             FROM analytics.v_kepler_sales_lines
            WHERE business_date BETWEEN ? AND ? AND canal = ANY(?::text[]) AND sku = ANY(?::text[]) AND ${SIN_REFACTURA})
         SELECT l.canal, l.warehouse_code, l.doc_tipo, l.caja, l.folio,
                l.vendor_code, max(l.vendor_name) vendor_name,
                l.sku, sum(l.qty) qty, sum(l.importe) importe
           FROM analytics.v_kepler_sales_lines l
           JOIN tk ON tk.warehouse_code = l.warehouse_code AND tk.doc_tipo = l.doc_tipo AND tk.caja = l.caja AND tk.folio = l.folio
          WHERE l.business_date BETWEEN ? AND ? AND l.canal = ANY(?::text[]) AND l.sku = ANY(?::text[]) AND l.${SIN_REFACTURA}
          GROUP BY 1, 2, 3, 4, 5, 6, 8`,
        [semana.lunes, semana.hasta, [...CANALES], codes, semana.lunes, semana.hasta, [...CANALES], skus]) as unknown as Promise<Filas>),
      this.tk.run((t) => t.raw(
        `WITH tk AS MATERIALIZED (
           SELECT DISTINCT sl.source_branch, sl.doc_ref
             FROM ${CAMIONETAS_FROM}
            WHERE ${CAMIONETAS_WHERE} AND sl.business_date BETWEEN ? AND ? AND btrim(sl.sku) = ANY(?::text[]))
         SELECT ${CAMIONETA_SUCURSAL} warehouse_code, ${CAMIONETA_CLAVE} vendor_code, sl.source_branch, sl.doc_ref,
                btrim(sl.sku) sku, sum(sl.qty) qty, sum(sl.importe) importe
           FROM ${CAMIONETAS_FROM}
           JOIN tk ON tk.source_branch = sl.source_branch AND tk.doc_ref = sl.doc_ref
          WHERE ${CAMIONETAS_WHERE} AND sl.business_date BETWEEN ? AND ? AND btrim(sl.sku) = ANY(?::text[])
          GROUP BY 1, 2, 3, 4, 5`,
        [semana.lunes, semana.hasta, codes, semana.lunes, semana.hasta, skus]) as unknown as Promise<Filas>),
    ]);
    const [fijos, dinamicos, asignados, quienRuta, conProv, codigos_barras] = await Promise.all([fijosP, dinamicosP, asignadosP, quienP, conProvP, codigosP]);
    // `[MKT.64]` La venta total de los productos (las líneas de arriba sólo traen los tickets con promoción).
    const ventaProductos = await this.ventaTotalProductos(semana.lunes, semana.hasta, skusProducto);
    const proveedorDe = new Map(conProv.map((p) => [p.id, p.proveedor ? p.proveedor.name : null]));

    // Mostrador: el ticket se le carga a quien eligió la cajera.
    const llaveTicket = (x: Record<string, unknown>) => `${x['warehouse_code']}|${Number(x['doc_tipo'])}|${String(x['caja']).trim()}|${String(x['folio']).trim()}`;
    const persona = new Map<string, { code: string; nombre: string }>();
    for (const a of asignados) persona.set(llaveTicket(a), { code: String(a['person_code']), nombre: String(a['person_name']) });
    const nombrePersona = new Map<string, string>();
    const nombreKepler = new Map<string, string>();
    const lineas: LineaVenta[] = [];
    for (const r of kepler.rows) {
      const canal = String(r['canal']) as Canal;
      const tk = llaveTicket(r);
      // `[MKT.58]` Sin clave (vacía o sólo la sucursal, `'01:'`) no hay vendedor ni piso que inventar.
      let vendedor: string | null = claveVendedorKepler(r['vendor_code']);
      if (canal === 'mostrador') {
        // `[MKT.58]` Lo que la cajera no asignó se carga al piso de la tienda (la clave de Kepler), no a nadie.
        const q = persona.get(tk);
        vendedor = q ? q.code : (vendedor ? PREFIJO_PISO + vendedor : null);
        if (q) nombrePersona.set(`${r['warehouse_code']}|${q.code}`, q.nombre);
        else if (vendedor && r['vendor_name']) nombreKepler.set(vendedor, String(r['vendor_name']));
      } else if (vendedor && r['vendor_name']) nombreKepler.set(vendedor, String(r['vendor_name']));
      lineas.push({ canal, warehouse_code: String(r['warehouse_code']), ticket: `k|${tk}`, sku: String(r['sku']), qty: n(r['qty']), importe: n(r['importe']), vendedor });
    }
    for (const r of camionetas.rows) {
      lineas.push({
        canal: 'ruta', warehouse_code: String(r['warehouse_code']), ticket: `c|${r['source_branch']}|${String(r['doc_ref']).trim()}`,
        sku: String(r['sku']), qty: n(r['qty']), importe: n(r['importe']), vendedor: String(r['vendor_code']),
      });
    }

    // Objetivos: lo fijado gana; donde no hay, el dinámico de la semana.
    const obj = new Map<string, ObjetivoParticipante>();
    for (const d of dinamicos) {
      if (d.sugerido !== null) {
        obj.set(`${d.promo_id}|${d.warehouse_code}|${d.canal}|${d.vendor_code}`, {
          promo_id: d.promo_id, canal: d.canal, warehouse_code: d.warehouse_code, vendor_code: d.vendor_code,
          objetivo: delPeriodo(d.sugerido), semanal: d.sugerido, fijo: false,
        });
      }
    }
    for (const o of fijos) {
      if (!esCanal(o['canal'])) continue;
      obj.set(`${o['promo_id']}|${o['warehouse_code']}|${o['canal']}|${o['vendor_code'] ?? ''}`,
        {
          promo_id: String(o['promo_id']), canal: o['canal'] as Canal, warehouse_code: String(o['warehouse_code']), vendor_code: String(o['vendor_code'] ?? ''),
          objetivo: delPeriodo(n(o['objetivo_semanal'])), semanal: n(o['objetivo_semanal']), fijo: true,
        });
    }

    // `[MKT.71]` El global, prorrateado como los renglones.
    const globales = new Map((await globalesP).map((g) => [String(g['id']), n(g['objetivo_global_semanal'])] as const).filter(([, v]) => v > 0));
    const r = armarRankings({
      lineas, objetivos: [...obj.values()], sucursales, filtro: f,
      promos: promos.map((p) => ({
        objetivo_global: globales.has(p.id) ? { semanal: globales.get(p.id)!, periodo: delPeriodo(globales.get(p.id)!) } : null,
        promo_id: p.id, code: p.code, nombre: p.mecanica, productos: (ident.get(p.code)?.productos ?? []).map((x) => x.sku),
        canales: p.canales, sucursales: p.warehouse_codes, // `[MKT.47]` la vigente sin venta sale con 0
        ultima_venta: p.ultima_venta ?? null, ultimas: p.ultimas, // `[MKT.58]` para la vista Vigentes (con el filtro)
      })),
    });

    const nombreSuc = (w: string) => sucursales.get(w)?.nombre ?? `Sucursal ${w}`;
    const vendedores: VendedorVentaDto[] = r.vendedores.map((v) => ({
      ...v, ...this.nombrarVendedor(v, { nombreSuc, nombrePersona, nombreKepler, quienRuta }),
    }));

    // `[MKT.30]` El objetivo por sucursal en mostrador de cada promo (botón «Objetivos»).
    const objSuc = new Map<string, { fijos: Map<string, number>; auto: number[]; sucs: Set<string> }>();
    const accObj = (promoId: string) => {
      const a = objSuc.get(promoId) ?? { fijos: new Map<string, number>(), auto: [] as number[], sucs: new Set<string>() };
      objSuc.set(promoId, a);
      return a;
    };
    const idDe = new Map(promos.map((p) => [p.code, p.id]));
    for (const l of lineas) if (l.canal === 'mostrador' && idDe.has(l.sku)) accObj(idDe.get(l.sku)!).sucs.add(l.warehouse_code);
    for (const d of dinamicos) {
      if (d.canal !== 'mostrador' || d.sugerido === null) continue;
      const a = accObj(d.promo_id); a.auto.push(d.sugerido); a.sucs.add(d.warehouse_code);
    }
    for (const o of fijos) {
      if (o['canal'] !== 'mostrador') continue;
      const a = accObj(String(o['promo_id'])); a.fijos.set(String(o['warehouse_code']), n(o['objetivo_semanal'])); a.sucs.add(String(o['warehouse_code']));
    }
    const objetivoSucursal = (promoId: string): ObjetivoSucursal => {
      const a = objSuc.get(promoId);
      if (!a) return { fijo: null, mixto: false, automatico: null, sucursales: [] };
      const valores = new Set(a.fijos.values());
      return {
        fijo: valores.size === 1 && a.fijos.size === a.sucs.size ? [...valores][0] : null,
        mixto: a.fijos.size > 0 && !(valores.size === 1 && a.fijos.size === a.sucs.size),
        automatico: a.auto.length ? Math.ceil(a.auto.reduce((x, y) => x + y, 0) / a.auto.length) : null,
        sucursales: [...a.sucs].sort(),
      };
    };

    const vistas = new Set(lineas.map((l) => l.warehouse_code));
    const sucursalesLista = [...vistas].sort().map((w) => ({ code: w, nombre: nombreSuc(w), zona: sucursales.get(w)?.zona || SIN_ZONA }));
    return {
      ...vacio,
      sucursales_lista: sucursalesLista,
      zonas_lista: [...new Set(sucursalesLista.map((s) => s.zona))].sort((a, b) => (a === SIN_ZONA ? 1 : b === SIN_ZONA ? -1 : a.localeCompare(b, 'es'))),
      totales: r.totales, sucursal_top: r.sucursal_top, mostrador: r.mostrador,
      promos: r.promos.map((p) => {
        const x = ident.get(p.code);
        return {
          ...p, productos_metodo: x?.metodo ?? 'sin_identificar', productos_nombres: (x?.productos ?? []).map((y) => y.nombre ?? y.sku),
          productos_skus: (x?.productos ?? []).map((y) => y.sku), proveedor: proveedorDe.get(p.promo_id) ?? null,
          objetivo_sucursal: objetivoSucursal(p.promo_id),
          // `[MKT.56]` La mecánica, derivada del nombre de Kepler (regla única en libs/contracts).
          tipo_mecanica: mecanicaDePromocion(p.nombre),
          productos_cajas: cajasDeProductos((x?.productos ?? []).map((y) => y.sku), ventaProductos.ventas, ventaProductos.factor, f, sucursales),
        };
      }),
      codigos_barras,
      vendedores,
    };
  }

  /**
   * `[MKT.30]`/`[MKT.58]` El nombre de quien vendió y de dónde sale. Una sola regla para el ranking de
   * vendedores (`venta`) y para la actividad de todos (`complemento`):
   *  · mostrador: la persona que asignó la cajera; si no, el PISO de la tienda (clave de Kepler, no es una persona);
   *  · ruta vecinal / telemarketing: quien trabaja la ruta (comisión › asignación › Kepler);
   *  · camioneta: su chofer, o «Ruta N» si no tiene.
   */
  private nombrarVendedor(
    v: { canal: Canal; warehouse_code: string; vendedor: string; tickets?: number },
    ctx: { nombreSuc: (w: string) => string; nombrePersona: Map<string, string>; nombreKepler: Map<string, string>; quienRuta: QuienTrabajaLasRutas | null },
  ): { nombre: string; warehouse_name: string; detalle: string; fuente: VendedorVentaDto['fuente'] } {
    const warehouse_name = ctx.nombreSuc(v.warehouse_code);
    if (v.canal === 'mostrador') {
      if (esPiso(v.vendedor)) {
        // La clave de Kepler del ticket no asignado: es el PISO si Kepler la llama así (o no tiene nombre); si es el
        // nombre de una persona (en prod hay mostradores con clave propia), sale con su nombre de Kepler.
        const nk = ctx.nombreKepler.get(v.vendedor)?.trim();
        if (nk && !/PISO/i.test(nk)) {
          return { warehouse_name, nombre: nk, fuente: 'kepler',
            detalle: `${warehouse_name} · lo registra Kepler a su nombre (la cajera no asignó vendedora)` };
        }
        return { warehouse_name, nombre: `${warehouse_name} · piso`, fuente: 'piso',
          detalle: `${warehouse_name} · Kepler lo registra a nombre del piso: sin vendedora asignada` };
      }
      const t = v.tickets ?? 0;
      return { warehouse_name, nombre: ctx.nombrePersona.get(`${v.warehouse_code}|${v.vendedor}`) ?? v.vendedor, fuente: 'cajera',
        detalle: `${warehouse_name} · le asignaron ${t} ${t === 1 ? 'ticket' : 'tickets'}` };
    }
    const camioneta = v.vendedor.startsWith(PREFIJO_CAMIONETA);
    const ruta = v.vendedor.split(':').pop() || v.vendedor;
    const q = ctx.quienRuta?.de(ruta, camioneta ? null : v.warehouse_code) ?? null;
    const nombre = q?.nombre ?? (camioneta ? `Ruta ${ruta}` : (ctx.nombreKepler.get(v.vendedor) ?? ruta));
    const otros = q?.otros?.length ? ` · apoyo: ${q.otros.join(', ')}` : '';
    return {
      warehouse_name, nombre, fuente: q ? q.fuente : (camioneta ? 'sin_dato' : 'kepler'),
      detalle: `${camioneta ? 'Camioneta' : 'Ruta'} ${ruta} · ${warehouse_name}${otros}`,
    };
  }

  /** `[MKT.30]` Nombre y zona de cada sucursal de Kepler. Sin zona asignada, `zona: null` (se dice «Sin zona»). */
  private async sucursalesConZona(trx: Knex.Transaction): Promise<Map<string, SucursalInfo>> {
    const r = await trx.raw(
      `SELECT btrim(w.kepler_code) code, w.name, btrim(z.name) zona
         FROM commercial.warehouses w
         LEFT JOIN trade.zones z ON z.tenant_id = w.tenant_id AND z.id = w.zone_id
        WHERE w.deleted_at IS NULL AND w.kepler_code IS NOT NULL`);
    return new Map((r.rows as Array<Record<string, unknown>>).map((x) => [String(x['code']), { nombre: String(x['name'] ?? ''), zona: (x['zona'] as string | null) || null }]));
  }

  // ═════════════════════════════════ incentivos ═════════════════════════════════

  validarIncentivo(dto: IncentivoDto, parcial: boolean): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (!parcial || dto.nombre !== undefined) {
      const v = String(dto.nombre ?? '').trim();
      if (v.length < 3) throw new BadRequestException('Ponle nombre al incentivo (producto o marca)');
      out['nombre'] = v.slice(0, 200);
    }
    if (!parcial || dto.tipo !== undefined) {
      if (!TIPOS.includes(dto.tipo as TipoIncentivo)) throw new BadRequestException('Tipo de incentivo inválido');
      out['tipo'] = dto.tipo;
    }
    if (!parcial || dto.pago !== undefined) {
      const p = Number(dto.pago);
      if (!(p > 0) || p > 100_000) throw new BadRequestException('El monto a pagar debe ser mayor a cero');
      out['pago'] = Math.round(p * 100) / 100;
    }
    if (dto.base_monto !== undefined) out['base_monto'] = dto.base_monto === null ? null : Number(dto.base_monto);
    const tipo = (out['tipo'] as string) ?? dto.tipo;
    if (tipo === 'por_monto' && (out['base_monto'] ?? dto.base_monto) !== undefined) {
      const b = Number(out['base_monto'] ?? dto.base_monto);
      if (!(b > 0)) throw new BadRequestException('Indica cada cuántos pesos se paga');
    }
    if (dto.redondeo !== undefined) {
      if (dto.redondeo !== 'proporcional' && dto.redondeo !== 'completo') throw new BadRequestException('Redondeo inválido');
      out['redondeo'] = dto.redondeo;
    }
    if (!parcial || dto.skus !== undefined) {
      const s = [...new Set((dto.skus ?? []).map((x) => String(x).trim().toUpperCase()).filter((x) => CODIGO.test(x)))];
      if (tipo !== 'por_captura' && !s.length) throw new BadRequestException('Elige al menos un producto');
      out['skus'] = s;
    }
    if (!parcial || dto.vigencia_desde !== undefined) {
      if (!FECHA.test(String(dto.vigencia_desde ?? ''))) throw new BadRequestException('Falta la fecha de inicio');
      out['vigencia_desde'] = dto.vigencia_desde;
    }
    if (dto.vigencia_hasta !== undefined) {
      if (dto.vigencia_hasta && !FECHA.test(dto.vigencia_hasta)) throw new BadRequestException('La fecha de fin no es válida');
      out['vigencia_hasta'] = dto.vigencia_hasta || null;
    }
    if (out['vigencia_desde'] && out['vigencia_hasta'] && String(out['vigencia_hasta']) < String(out['vigencia_desde'])) {
      throw new BadRequestException('La fecha de fin es anterior a la de inicio');
    }
    if (!parcial || dto.canales !== undefined) {
      const c = [...new Set((dto.canales ?? [...CANALES]).filter(esCanal))];
      if (!c.length) throw new BadRequestException('Elige al menos un canal');
      out['canales'] = c;
    }
    if (dto.warehouse_codes !== undefined) {
      const w = (dto.warehouse_codes ?? []).map((x) => String(x).trim()).filter((x) => /^\d{2}$/.test(x));
      out['warehouse_codes'] = w.length ? [...new Set(w)] : null;
    }
    if (dto.activo !== undefined) out['activo'] = dto.activo === true;
    if (dto.notas !== undefined) out['notas'] = dto.notas ? String(dto.notas).slice(0, 1000) : null;
    return out;
  }

  private mapIncentivo(r: Record<string, unknown>, nombres: Map<string, string | null>): Incentivo {
    const tipo = r['tipo'] as TipoIncentivo;
    const pago = n(r['pago']);
    const base_monto = nOrNull(r['base_monto']);
    const skus = (r['skus'] as string[]) ?? [];
    return {
      id: String(r['id']), nombre: String(r['nombre']), tipo, regla: textoRegla({ tipo, pago, base_monto }),
      pago, base_monto, redondeo: (r['redondeo'] as Redondeo) ?? 'proporcional', skus,
      productos: skus.map((s) => ({ sku: s, nombre: nombres.get(s) ?? null })),
      vigencia_desde: ymd(r['vigencia_desde']), vigencia_hasta: ymdOrNull(r['vigencia_hasta']),
      canales: ((r['canales'] as string[]) ?? []).filter(esCanal),
      warehouse_codes: (r['warehouse_codes'] as string[]) ?? null,
      activo: r['activo'] === true, notas: (r['notas'] as string) ?? null,
    };
  }

  private async nombresProducto(trx: Knex.Transaction, skus: string[]): Promise<Map<string, string | null>> {
    if (!skus.length) return new Map();
    const r = await trx.raw(
      `SELECT btrim(c1) sku, (array_agg(btrim(c2) ORDER BY sucursal))[1] nombre FROM kepler_ods.kdii WHERE btrim(c1) = ANY(?::text[]) GROUP BY 1`,
      [skus]);
    return new Map(r.rows.map((x: { sku: string; nombre: string }) => [x.sku, x.nombre]));
  }

  async crearIncentivo(dto: IncentivoDto, quien: Quien): Promise<Incentivo> {
    const datos = this.validarIncentivo(dto, false);
    if (datos['tipo'] === 'por_monto' && !(Number(datos['base_monto']) > 0)) throw new BadRequestException('Indica cada cuántos pesos se paga');
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const [row] = await trx('commercial.mkt_incentives').insert({
        ...datos, tenant_id: tenantId,
        created_by: quien.id ?? null, created_by_username: quien.username ?? null,
        updated_by: quien.id ?? null, updated_by_username: quien.username ?? null,
      }).returning('*');
      return this.mapIncentivo(row, await this.nombresProducto(trx, row.skus ?? []));
    });
  }

  async editarIncentivo(id: string, dto: IncentivoDto, quien: Quien): Promise<Incentivo> {
    const datos = this.validarIncentivo(dto, true);
    return this.tk.run(async (trx) => {
      const actual = await trx('commercial.mkt_incentives').where({ id }).whereNull('deleted_at').first();
      if (!actual) throw new NotFoundException('Incentivo no encontrado');
      const tipo = (datos['tipo'] as string) ?? actual.tipo;
      const base = 'base_monto' in datos ? datos['base_monto'] : actual.base_monto;
      if (tipo === 'por_monto' && !(Number(base) > 0)) throw new BadRequestException('Indica cada cuántos pesos se paga');
      const [row] = await trx('commercial.mkt_incentives').where({ id })
        .update({ ...datos, updated_by: quien.id ?? null, updated_by_username: quien.username ?? null, updated_at: trx.fn.now() })
        .returning('*');
      return this.mapIncentivo(row, await this.nombresProducto(trx, row.skus ?? []));
    });
  }

  async borrarIncentivo(id: string, quien: Quien): Promise<{ ok: true }> {
    return this.tk.run(async (trx) => {
      const k = await trx('commercial.mkt_incentives').where({ id }).whereNull('deleted_at')
        .update({ deleted_at: trx.fn.now(), updated_by: quien.id ?? null, updated_by_username: quien.username ?? null });
      if (!k) throw new NotFoundException('Incentivo no encontrado');
      return { ok: true as const };
    });
  }

  /** Capturas «por exhibidor colocado»: lo único que no sale de Kepler. */
  async guardarCapturas(id: string, semanaPedida: string, items: Array<{ warehouse_code: string; vendor_code: string; cantidad: number }>, quien: Quien): Promise<{ guardadas: number }> {
    if (!FECHA.test(String(semanaPedida ?? ''))) throw new BadRequestException('Falta la semana');
    const semana = lunesDe(semanaPedida);
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const inc = await trx('commercial.mkt_incentives').where({ id }).whereNull('deleted_at').first();
      if (!inc) throw new NotFoundException('Incentivo no encontrado');
      if (inc.tipo !== 'por_captura') throw new BadRequestException('Este incentivo se calcula de la venta; no lleva captura');
      let guardadas = 0;
      for (const it of items ?? []) {
        const wh = String(it.warehouse_code ?? '').trim();
        const vendor = String(it.vendor_code ?? '').trim().slice(0, 40);
        const c = Number(it.cantidad);
        if (!/^\d{2}$/.test(wh) || !vendor || !Number.isFinite(c) || c < 0) throw new BadRequestException('Captura inválida');
        await trx('commercial.mkt_incentive_captures').insert({
          tenant_id: tenantId, incentive_id: id, warehouse_code: wh, vendor_code: vendor, semana, cantidad: c,
          created_by: quien.id ?? null, created_by_username: quien.username ?? null,
          updated_by: quien.id ?? null, updated_by_username: quien.username ?? null,
        }).onConflict(['tenant_id', 'incentive_id', 'warehouse_code', 'vendor_code', 'semana'])
          .merge(['cantidad', 'updated_by', 'updated_by_username', 'updated_at']);
        guardadas++;
      }
      return { guardadas };
    });
  }

  /**
   * Los incentivos vigentes en la semana con lo que lleva cada vendedor: la cantidad de la semana
   * y la ACUMULADA desde el inicio del incentivo (el Excel llevaba las dos: VENTA y ACUM).
   */
  async incentivos(semanaPedida: string | undefined, opts: { todos?: boolean } = {}): Promise<{ semana: Semana; incentivos: IncentivoConResultado[]; consultado_at: string }> {
    const semana = this.semana(semanaPedida);
    return this.tk.run(async (trx) => {
      const q = trx('commercial.mkt_incentives').whereNull('deleted_at').orderBy([{ column: 'activo', order: 'desc' }, { column: 'vigencia_desde', order: 'desc' }]);
      if (!opts.todos) {
        q.where('activo', true).where('vigencia_desde', '<=', semana.domingo)
          .where((w) => w.whereNull('vigencia_hasta').orWhere('vigencia_hasta', '>=', semana.lunes));
      }
      const rows = (await q) as Array<Record<string, unknown>>;
      const nombresSuc = await this.nombresSucursal(trx);
      const nombresProd = await this.nombresProducto(trx, [...new Set(rows.flatMap((r) => (r['skus'] as string[]) ?? []))]);
      const out: IncentivoConResultado[] = [];
      for (const r of rows) {
        const inc = this.mapIncentivo(r, nombresProd);
        out.push({ ...inc, ...(await this.resultadoIncentivo(trx, inc, semana, nombresSuc)) });
      }
      return { semana, incentivos: out, consultado_at: new Date().toISOString() };
    });
  }

  private async resultadoIncentivo(trx: Knex.Transaction, inc: Incentivo, semana: Semana, nombres: Map<string, string>): Promise<Pick<IncentivoConResultado, 'resultados' | 'total_semana' | 'total_acumulado' | 'medido' | 'nota_medicion'>> {
    const desde = inc.vigencia_desde;
    const hasta = inc.vigencia_hasta && inc.vigencia_hasta < semana.hasta ? inc.vigencia_hasta : semana.hasta;
    const vacio = { resultados: [], total_semana: 0, total_acumulado: 0 };
    if (hasta < desde) return { ...vacio, medido: false, nota_medicion: 'El incentivo empieza después de esta semana.' };
    const lunes = semana.lunes > desde ? semana.lunes : desde;
    let rows: Array<Record<string, unknown>>;

    if (inc.tipo === 'por_captura') {
      const r = await trx.raw(
        `SELECT warehouse_code, vendor_code, NULL::text vendor_name, NULL::text canal,
                sum(cantidad) FILTER (WHERE semana = ?) sem, sum(cantidad) acum, 0 sin_resolver
           FROM commercial.mkt_incentive_captures
          WHERE incentive_id = ? AND semana BETWEEN ? AND ?
          GROUP BY 1, 2`,
        [semana.lunes, inc.id, lunesDe(desde), semana.lunes]);
      rows = r.rows;
    } else if (inc.tipo === 'por_cliente') {
      // El cliente sólo viaja en la LÍNEA de venta, y recorrerla meses tarda (8.7 s medido para
      // 2 meses): se mide la semana y se paga por semana. El acumulado se declara igual a la semana.
      const r = await trx.raw(
        `SELECT l.warehouse_code, l.vendor_code, max(l.vendor_name) vendor_name, min(l.canal) canal,
                count(DISTINCT l.cliente) FILTER (WHERE l.cliente IS NOT NULL) sem,
                count(DISTINCT l.cliente) FILTER (WHERE l.cliente IS NOT NULL) acum, 0 sin_resolver
           FROM analytics.v_kepler_sales_lines l
          WHERE l.business_date BETWEEN ? AND ?
            AND l.sku = ANY(?::text[])
            AND l.canal = ANY(?::text[])
            AND l.${SIN_REFACTURA}
            ${inc.warehouse_codes ? 'AND l.warehouse_code = ANY(?::text[])' : ''}
          GROUP BY 1, 2`,
        [lunes, hasta, inc.skus, inc.canales, ...(inc.warehouse_codes ? [inc.warehouse_codes] : [])]);
      rows = r.rows;
    } else {
      // Unidades y monto de la venta diaria materializada (2 meses: 259 ms medido; contra la línea,
      // 8.7 s). Sus unidades son las BASE de Kepler: cuadraron con `kdm2.c9` en 21 de 21 cruces
      // (sucursal × SKU, semana 45). Se agrupa por SKU para poder dividir entre SU factor de caja.
      const r = await trx.raw(
        `SELECT warehouse_code, vendor_code, sku, max(vendor_name) vendor_name, min(channel) canal,
                sum(units) FILTER (WHERE business_date >= ?) sem_u, sum(units) acum_u,
                sum(monto) FILTER (WHERE business_date >= ?) sem_m, sum(monto) acum_m
           FROM analytics.mv_kepler_sales_daily
          WHERE business_date BETWEEN ? AND ?
            AND sku = ANY(?::text[])
            AND channel = ANY(?::text[])
            ${inc.warehouse_codes ? 'AND warehouse_code = ANY(?::text[])' : ''}
          GROUP BY 1, 2, 3`,
        [lunes, lunes, desde, hasta, inc.skus, inc.canales, ...(inc.warehouse_codes ? [inc.warehouse_codes] : [])]);
      // El factor de caja de la ficha de Kepler de cada sucursal, sólo de estos SKUs (11 ms medido;
      // unirlo dentro de la consulta de venta tardaba 31 s).
      // `[MKT.48]` La venta materializada cuenta la RE-FACTURA de vecinal (U-D-12) además del ticket:
      // un incentivo de vecinal pagaba de más. Medido en prod (sólo lectura, 2026-11-26, semana 47,
      // 20 SKU, 103 llaves sucursal×vendedor×SKU): matview = línea sin re-factura + re-factura, al
      // centavo en unidades y en dinero. Se RESTA la re-factura leída de la línea (~100 ms); leer
      // toda la línea vecinal tardaba 3–5 s para 8 semanas.
      const refac = new Map<string, { sem_u: number; acum_u: number; sem_m: number; acum_m: number }>();
      if (inc.canales.includes('preventa')) {
        const rf = await trx.raw(
          `SELECT warehouse_code, vendor_code, sku,
                  sum(qty) FILTER (WHERE business_date >= ?) sem_u, sum(qty) acum_u,
                  sum(importe) FILTER (WHERE business_date >= ?) sem_m, sum(importe) acum_m
             FROM analytics.v_kepler_sales_lines
            WHERE business_date BETWEEN ? AND ?
              AND sku = ANY(?::text[])
              AND canal = 'preventa' AND es_refactura
              ${inc.warehouse_codes ? 'AND warehouse_code = ANY(?::text[])' : ''}
            GROUP BY 1, 2, 3`,
          [lunes, lunes, desde, hasta, inc.skus, ...(inc.warehouse_codes ? [inc.warehouse_codes] : [])]);
        for (const x of rf.rows as Array<Record<string, unknown>>) {
          refac.set(`${x['warehouse_code']}|${x['vendor_code'] ?? ''}|${x['sku']}`,
            { sem_u: n(x['sem_u']), acum_u: n(x['acum_u']), sem_m: n(x['sem_m']), acum_m: n(x['acum_m']) });
        }
      }
      const factor = new Map<string, number>();
      if (inc.tipo === 'por_caja') {
        const f = await trx.raw(
          `SELECT sucursal, sku, factor_caja FROM analytics.v_kepler_unit_ladder WHERE sku = ANY(?::text[])`, [inc.skus]);
        for (const x of f.rows as Array<Record<string, unknown>>) {
          const v = nOrNull(x['factor_caja']);
          if (v && v > 0) factor.set(`${x['sucursal']}|${x['sku']}`, v);
        }
      }
      const porVendedor = new Map<string, Record<string, unknown> & { sem: number; acum: number; sin_resolver: number }>();
      for (const x of r.rows as Array<Record<string, unknown>>) {
        const k = `${x['warehouse_code']}|${x['vendor_code']}`;
        const acc = porVendedor.get(k) ?? { warehouse_code: x['warehouse_code'], vendor_code: x['vendor_code'], vendor_name: x['vendor_name'], canal: x['canal'], sem: 0, acum: 0, sin_resolver: 0 };
        // La re-factura sólo existe en vecinal: en los demás canales la llave no aparece y resta 0.
        const rf = x['canal'] === 'preventa' ? refac.get(`${x['warehouse_code']}|${x['vendor_code'] ?? ''}|${x['sku']}`) : undefined;
        const semU = n(x['sem_u']) - (rf?.sem_u ?? 0), acumU = n(x['acum_u']) - (rf?.acum_u ?? 0);
        const semM = n(x['sem_m']) - (rf?.sem_m ?? 0), acumM = n(x['acum_m']) - (rf?.acum_m ?? 0);
        if (inc.tipo === 'por_monto') {
          acc.sem += semM; acc.acum += acumM;
        } else if (inc.tipo === 'por_unidad') {
          acc.sem += semU; acc.acum += acumU;
        } else {
          const f = factor.get(`${x['warehouse_code']}|${x['sku']}`);
          if (f) { acc.sem += semU / f; acc.acum += acumU / f; }
          else acc.sin_resolver += acumU;
        }
        porVendedor.set(k, acc);
      }
      rows = [...porVendedor.values()];
    }

    const base = inc.tipo === 'por_monto' ? (inc.base_monto ?? 0) : 1;
    const resultados: ResultadoIncentivo[] = rows.map((x) => {
      const semCant = n(x['sem']) / (base || 1);
      const acumCant = n(x['acum']) / (base || 1);
      const acumUnid = unidadesDePago(acumCant, inc.redondeo);
      // Lo de la semana es la diferencia de lo acumulado: con redondeo «completo», una caja que se
      // termina de juntar esta semana se paga esta semana, no antes.
      const previas = unidadesDePago(acumCant - semCant, inc.redondeo);
      const wh = String(x['warehouse_code']);
      return {
        warehouse_code: wh, warehouse_name: nombres.get(wh) ?? `Sucursal ${wh}`,
        vendor_code: String(x['vendor_code'] ?? ''),
        vendor_name: String(x['vendor_name'] ?? '') || String(x['vendor_code'] ?? '').split(':').pop() || 'Sin vendedor',
        canal: esCanal(x['canal']) ? (x['canal'] as Canal) : null,
        semana_cantidad: Math.round(semCant * 100) / 100,
        acumulado_cantidad: Math.round(acumCant * 100) / 100,
        acumulado_unidades: acumUnid,
        acumulado_pago: Math.round(acumUnid * inc.pago * 100) / 100,
        semana_pago: Math.round((acumUnid - previas) * inc.pago * 100) / 100,
        sin_resolver: n(x['sin_resolver']),
      };
    }).filter((x) => x.acumulado_cantidad > 0 || x.sin_resolver > 0)
      .sort((a, b) => b.acumulado_pago - a.acumulado_pago || a.vendor_name.localeCompare(b.vendor_name, 'es'));
    const sinFactor = resultados.reduce((a, x) => a + x.sin_resolver, 0);
    return {
      resultados,
      total_semana: Math.round(resultados.reduce((a, x) => a + x.semana_pago, 0) * 100) / 100,
      total_acumulado: Math.round(resultados.reduce((a, x) => a + x.acumulado_pago, 0) * 100) / 100,
      medido: true,
      nota_medicion: sinFactor > 0
        ? `${sinFactor} unidades vendidas no tienen factor de caja en la ficha de Kepler: no se pagan hasta corregir la ficha.`
        : inc.tipo === 'por_captura' ? 'Capturado por Marketing: Kepler no registra exhibidores colocados.'
          : inc.tipo === 'por_cliente' ? 'Se mide por semana: clientes distintos de la semana (el acumulado es el de la semana).' : null,
    };
  }
}
