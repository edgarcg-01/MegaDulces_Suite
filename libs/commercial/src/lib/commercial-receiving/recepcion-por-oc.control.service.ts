import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService, toMxDateKey, todayMx } from '@megadulces/platform-core';
import {
  DIAS_DEL_CONTROL,
  ESTADOS_DE_LA_ORDEN,
  mesCorto,
  warehouseName,
  type CajasConFecha,
  type CoincidenciaDeLaOrden,
  type ClaseDeDocumento,
  type ContraLoPedido,
  type DiferenciaConLoPedido,
  type DocumentoDeLaCompra,
  type EstadoDeLaOrden,
  type OcParaRecibir,
  type OcsParaRecibirResponse,
  type OrdenDeEntradaDetalle,
  type ProductoDeLaEntrada,
} from '@megadulces/contracts';
import { esNumeroDeCaja, pareceCodigoDeBarras } from '@megadulces/contracts/http/codigo-de-barras';
import { kdiiPorCodigo } from '../shared/kdii-lectura';
import { contraLoPedido, pistaDeLaOrden } from './avance-de-la-orden';
import { comoSeLlaman, leerContraLoPedido, llegoDistinta, loQueLlego } from './contra-lo-pedido';
import { leerDocumento } from './documento-de-la-compra';
import { avisadasACompras } from './avisos-de-la-orden';
import { coincideTodo, cuentaPorEstado, dentroDeLosDias, sinAcentos } from './estado-de-la-orden';
import { leerDelVale, leerPedido, type Fichas } from './lo-que-se-espera';
import { entradasDe, leerOrdenes, leTocaA, type Orden } from './ordenes-de-la-sucursal';
import { AREA_RECEPCION, areaDe } from './recepcion-por-oc.area';
import { leerFichas } from './receiving-boxes.service';
import { mismoSku, porContar } from './vale-de-la-oc';
import { leerLoQueEntro } from './ya-entro-con-otra';

/** La última recepción que cerró hoy esta persona. */
function ultimaCerradaHoy(todas: readonly Orden[], yo: string | null): OcsParaRecibirResponse['ultima_cerrada'] {
  const [u] = todas
    .filter((o) => yo && o.closed_by === yo && o.closed_at && toMxDateKey(new Date(o.closed_at)) === todayMx())
    .sort((a, b) => String(b.closed_at).localeCompare(String(a.closed_at)));
  return u ? { folio: u.folio, proveedor_nombre: u.proveedor_nombre, at: String(u.closed_at) } : null;
}

/** Cuántas órdenes se mandan por página. */
export const MAX_ORDENES = 50;
const MAX_BUSCADO = 60;
const FOLIO = /^[0-9A-Za-z-]{1,20}$/;
const OC_DOCTYPE = 'XA3501';
const CLASES_DE_DOCUMENTO: readonly ClaseDeDocumento[] = ['compra', 'vale', 'entrada'];
/** Sin escoger estado se ven las que faltan de terminar; al buscar, todas. Primero lo que está detenido (DR46). */
const ORDEN_DE_LA_LISTA: readonly EstadoDeLaOrden[] = ['detenida', 'recibiendo', 'por_llegar', 'completada', 'cancelada'];
const SIN_TERMINAR: ReadonlySet<EstadoDeLaOrden> = new Set(['detenida', 'recibiendo', 'por_llegar']);

export interface QueOrdenes {
  estado?: string | null;
  q?: string | null;
  desde?: string | number | null;
  /** De las completadas, sólo las que llegaron distintas a lo pedido. */
  distintas?: boolean;
}

/**
 * `[PQ.112.23]` **El control de las órdenes dentro de «Recibir compra»** (DR45, Edgar 2026-12-30): todas las compras de la
 * sucursal de los últimos `DIAS_DEL_CONTROL` días, en qué va cada una y a quién le toca (`leerOrdenes`), y el detalle de las ya
 * hechas, contra lo que se pidió (DR46). Sólo lee: del ODS lo que pasó en Kepler y de la Suite lo que se escaneó y cerró. No
 * enseña precios.
 */
@Injectable()
export class RecepcionPorOcControlService {
  constructor(
    private readonly tenantKnex: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  /** `GET commercial/receiving/oc?sucursal=&state=&q=&offset=` */
  async ordenes(sucursalRaw: string, que: QueOrdenes = {}): Promise<OcsParaRecibirResponse> {
    const sucursal = this.sucursal(sucursalRaw);
    const estado = this.estado(que.estado);
    const q = String(que.q ?? '').trim().slice(0, MAX_BUSCADO);
    const desde = Math.max(0, Math.trunc(Number(que.desde) || 0));
    await this.scope.assertCanRead('warehouse', sucursal, AREA_RECEPCION);
    return this.tenantKnex.run(async (trx) => {
      const tenantId = this.tenantCtx.requireTenantId();
      const yo = this.tenantCtx.get()?.username ?? null;
      const fichas: Fichas = new Map();
      const todas = await leerOrdenes(trx, tenantId, sucursal, fichas);
      let vistas: Array<{ o: Orden; coincide: CoincidenciaDeLaOrden | null }>;
      if (q) {
        const halladas = await this.buscar(trx, sucursal, todas, q);
        vistas = todas.filter((o) => halladas.has(o.folio)).map((o) => ({ o, coincide: halladas.get(o.folio) ?? null }));
      } else {
        vistas = todas
          .filter((o) => (estado ? o.estado === estado : SIN_TERMINAR.has(o.estado)) && dentroDeLosDias(o))
          .map((o) => ({ o, coincide: null }));
      }
      let contra = new Map<string, ContraLoPedido>();
      if (que.distintas && estado === 'completada' && !q) {
        contra = await leerContraLoPedido(trx, tenantId, sucursal, vistas.map((x) => x.o), fichas);
        vistas = vistas.filter((x) => llegoDistinta(contra.get(x.o.folio)));
      }
      const juntas = masNuevaDelProveedor(vistas.map((x) => x.o));
      const mia = (o: Orden): number => (o.estado === 'recibiendo' && leTocaA(o, yo)?.a === 'tu' ? 0 : 1);
      vistas.sort((a, b) => ORDEN_DE_LA_LISTA.indexOf(a.o.estado) - ORDEN_DE_LA_LISTA.indexOf(b.o.estado) || mia(a.o) - mia(b.o)
        || (a.o.estado === 'por_llegar' ? juntas(a.o, b.o) : 0) || masReciente(a.o, b.o));
      const pagina = vistas.slice(desde, desde + MAX_ORDENES);
      const deLaPagina = pagina.map((x) => x.o);
      const productos = await this.cuantosProductos(trx, sucursal, deLaPagina);
      if (!que.distintas) contra = await leerContraLoPedido(trx, tenantId, sucursal, deLaPagina.filter((o) => o.estado === 'completada'), fichas);
      const pistas = await this.pistas(trx, tenantId, sucursal, deLaPagina, todas, fichas);
      const avisadas = await avisadasACompras(trx, sucursal, deLaPagina);
      return {
        sucursal,
        ocs: pagina.map(({ o, coincide }): OcParaRecibir => ({
          folio: o.folio, doc_date: o.doc_date, proveedor_nombre: o.proveedor_nombre, productos: productos.get(o.folio) ?? 0, recibidos: o.recibidos,
          estado: o.estado, motivo: o.motivo, dias: o.dias, vale: o.vales?.at(-1) ?? null, entrada: entradasDe(o).at(-1) ?? null, entradas: entradasDe(o).length,
          ultimo: o.ultimo_dia, coincide,
          proveedor_code: o.proveedor_code, avance: o.avance, le_toca: leTocaA(o, yo), desde: o.desde, con: o.con, avisada: avisadas.has(o.folio),
          contra_lo_pedido: contra.get(o.folio) ?? null, pista: pistas.get(o.folio) ?? null,
        })),
        tope: MAX_ORDENES,
        has_more: vistas.length > desde + MAX_ORDENES,
        cuenta: cuentaPorEstado(todas),
        ultima_cerrada: ultimaCerradaHoy(todas, yo),
      };
    });
  }

  /** `GET commercial/receiving/oc/:folio/entry?sucursal=` — lo que entró de una compra, para verla. */
  async entrada(folioRaw: string, sucursalRaw: string, pide?: { decide: boolean }): Promise<OrdenDeEntradaDetalle> {
    const sucursal = this.sucursal(sucursalRaw);
    const folio = String(folioRaw ?? '').trim();
    if (!FOLIO.test(folio)) throw new BadRequestException('El folio de la OC no es válido.');
    await this.scope.assertCanRead('warehouse', sucursal, areaDe(pide));
    return this.tenantKnex.run(async (trx) => {
      const tenantId = this.tenantCtx.requireTenantId();
      const fichas: Fichas = new Map();
      const todas = await leerOrdenes(trx, tenantId, sucursal, fichas);
      const o = todas.find((x) => x.folio === folio);
      if (!o) throw new NotFoundException(`No hay una OC ${folio} de los últimos ${DIAS_DEL_CONTROL} días en ${warehouseName(sucursal) || sucursal}.`);
      const { rows: gente } = await trx.raw(
        `SELECT DISTINCT created_by FROM commercial.receiving_scan_lines WHERE sucursal = ? AND oc_folio = ? AND estado = 'vigente' ORDER BY 1`, [sucursal, folio]);
      const escanearon = (gente as Array<{ created_by: string }>).map((g) => g.created_by);
      const seLlama = await comoSeLlaman(trx, [...escanearon, o.closed_by]);
      return {
        sucursal, folio, doc_date: o.doc_date, proveedor_nombre: o.proveedor_nombre, estado: o.estado,
        vales: o.vales ?? [],
        entradas: entradasDe(o),
        recibio: escanearon.map(seLlama),
        cerrada: o.closed_by && o.closed_at ? { por: seLlama(o.closed_by), at: o.closed_at } : null,
        productos: await this.productos(trx, sucursal, o),
        ...(o.estado === 'completada' ? await this.diferencias(trx, tenantId, sucursal, o, fichas) : {}),
        ...(o.estado === 'cancelada' ? await this.siEstaCancelada(trx, tenantId, sucursal, o, todas, fichas) : {}),
        avisada: (await avisadasACompras(trx, sucursal, [o])).has(o.folio),
      };
    });
  }

  /** `GET commercial/receiving/oc/:folio/document?sucursal=&kind=&document=` — un documento de la compra, para verlo. */
  async documento(folioRaw: string, sucursalRaw: string, claseRaw: string, documentoRaw: string, pide?: { decide: boolean }): Promise<DocumentoDeLaCompra> {
    const sucursal = this.sucursal(sucursalRaw);
    const [folio, documento] = [folioRaw, documentoRaw].map((f) => String(f ?? '').trim());
    if (!FOLIO.test(folio) || !FOLIO.test(documento)) throw new BadRequestException('El folio no es válido.');
    if (!(CLASES_DE_DOCUMENTO as readonly string[]).includes(claseRaw)) throw new BadRequestException('Ese documento no existe: compra, vale o entrada.');
    await this.scope.assertCanRead('warehouse', sucursal, areaDe(pide));
    const d = await this.tenantKnex.run((trx) => leerDocumento(trx, sucursal, folio, claseRaw as ClaseDeDocumento, documento));
    if (!d) throw new NotFoundException(`Kepler no tiene ese documento en la OC ${folio} de ${warehouseName(sucursal) || sucursal}.`);
    return d;
  }

  // ── Lectura ────────────────────────────────────────────────────────────

  /** Renglón por renglón, lo que llegó de menos y de más. */
  private async diferencias(
    trx: Knex, tenantId: string, sucursal: string, o: Orden, fichas: Fichas,
  ): Promise<{ contra_lo_pedido: ContraLoPedido | null; de_menos: DiferenciaConLoPedido[]; de_mas: DiferenciaConLoPedido[] }> {
    const pedido = (await leerPedido(trx, tenantId, sucursal, [o.folio], fichas)).get(o.folio);
    // En Kepler no dice qué pide: no hay contra qué comparar.
    if (!pedido) return { contra_lo_pedido: null, de_menos: [], de_mas: [] };
    const llego = (await loQueLlego(trx, sucursal, [o])).get(o.folio) ?? new Map<string, number>();
    const vale = (await leerDelVale(trx, sucursal, [o.folio])).get(o.folio);
    const { rows: nombres } = await trx.raw(
      `SELECT DISTINCT ON (upper(btrim(d.c8))) upper(btrim(d.c8)) AS clave, btrim(d.c8) AS sku, NULLIF(btrim(d.c10), '') AS nombre ${LO_QUE_ENTRO} AND v.c39 = ?`, [sucursal, sucursal, o.folio]);
    const deKepler = new Map((nombres as Array<{ clave: string; sku: string; nombre: string | null }>).map((n) => [n.clave, n]));
    for (const f of await leerFichas(trx, sucursal, [...llego.keys()].filter((k) => !fichas.has(k)).map((k) => deKepler.get(k)?.sku ?? k))) fichas.set(mismoSku(f.sku), f);
    const de_menos: DiferenciaConLoPedido[] = [];
    const de_mas: DiferenciaConLoPedido[] = [];
    for (const clave of new Set([...pedido.keys(), ...llego.keys()])) {
      const p = pedido.get(clave);
      const n = llego.get(clave) ?? 0;
      if (p && p.base == null) continue;
      const base = p?.base ?? 0;
      if (Math.abs(n - base) < 0.0005) continue;
      const ficha = fichas.get(clave);
      (n < base ? de_menos : de_mas).push({
        sku: p?.sku ?? deKepler.get(clave)?.sku ?? clave, nombre: p?.nombre ?? ficha?.nombre ?? deKepler.get(clave)?.nombre ?? null, unidad_base: ficha?.unidad_base ?? null,
        pedido: base, llego: n, pedido_en: ficha ? porContar(base, ficha) : null, llego_en: ficha ? porContar(n, ficha) : null, en_vale: vale?.get(clave) ?? null,
      });
    }
    return { contra_lo_pedido: contraLoPedido(new Map([...pedido].map(([k, p]) => [k, p.base])), llego), de_menos, de_mas };
  }

  /** De una cancelada: cuándo, y qué otras órdenes vivas tiene ese proveedor, por si el camión ya está enfrente. */
  private async siEstaCancelada(
    trx: Knex, tenantId: string, sucursal: string, o: Orden, todas: readonly Orden[], fichas: Fichas,
  ): Promise<{ cancelada_at: string | null; otras_del_proveedor: OrdenDeEntradaDetalle['otras_del_proveedor'] }> {
    const { rows } = await trx.raw(
      `SELECT to_char(c68, 'YYYY-MM-DD') AS dia, btrim(c69) AS hora FROM kepler_ods.kdm1
        WHERE sucursal = ? AND c1 = ? AND c2 = 'X' AND c3 = 'A' AND c4 = 35 AND c6 = ? AND btrim(c43) = 'C' LIMIT 1`, [sucursal, sucursal, o.folio]);
    const c = (rows as Array<{ dia: string | null; hora: string | null }>)[0];
    const otras = todas
      .filter((x) => o.proveedor_code && x.proveedor_code === o.proveedor_code && x.folio !== o.folio && SIN_TERMINAR.has(x.estado))
      .sort((a, b) => ORDEN_DE_LA_LISTA.indexOf(a.estado) - ORDEN_DE_LA_LISTA.indexOf(b.estado) || masReciente(a, b));
    const pedido = await leerPedido(trx, tenantId, sucursal, otras.map((x) => x.folio), fichas);
    return {
      cancelada_at: c?.dia ? `${c.dia}${/^\d{2}:\d{2}/.test(c.hora ?? '') ? ` ${c.hora!.slice(0, 5)}` : ''}` : null,
      otras_del_proveedor: otras.map((x) => {
        const p = [...(pedido.get(x.folio)?.values() ?? [])];
        return { folio: x.folio, estado: x.estado, dias: x.dias, productos: p.length, avance: x.avance, motivo: x.motivo, con: x.con, trae: p.slice(0, 2).map((y) => y.nombre ?? y.sku) };
      }),
    };
  }

  /** En qué se distinguen las que faltan por llegar, si su proveedor tiene varias o ya trajo algo de ésta con otra. */
  private async pistas(trx: Knex, tenantId: string, sucursal: string, pagina: readonly Orden[], todas: readonly Orden[], fichas: Fichas): Promise<Map<string, string>> {
    const m = new Map<string, string>();
    const suyas = pagina.filter((o) => o.estado === 'por_llegar' && o.proveedor_code);
    if (!suyas.length) return m;
    const proveedores = new Set(suyas.map((o) => o.proveedor_code));
    const porLlegar = todas.filter((o) => o.estado === 'por_llegar' && proveedores.has(o.proveedor_code));
    const pedido = await leerPedido(trx, tenantId, sucursal, porLlegar.map((o) => o.folio), fichas);
    const entraron = await leerLoQueEntro(trx, sucursal, todas.filter((o) => o.entrada_viva && proveedores.has(o.proveedor_code)).map((o) => o.folio));
    const deQuien = new Map(todas.map((o) => [o.folio, o.proveedor_code]));
    const productos = (folio: string) => ({ folio, productos: new Map([...(pedido.get(folio) ?? [])].map(([k, p]) => [k, p.nombre])) });
    for (const o of suyas) {
      const pide = productos(o.folio);
      const despues = new Map<string, Set<string>>();
      for (const e of entraron) {
        if (deQuien.get(e.oc) !== o.proveedor_code || e.fecha < o.doc_date || !pide.productos.has(e.sku)) continue;
        despues.set(e.oc, (despues.get(e.oc) ?? new Set()).add(e.sku));
      }
      const mejor = [...despues].sort((a, b) => b[1].size - a[1].size || b[0].localeCompare(a[0]))[0];
      const pista = pistaDeLaOrden(pide, porLlegar.filter((x) => x.proveedor_code === o.proveedor_code && x.folio !== o.folio).map((x) => productos(x.folio)),
        mejor ? { oc: mejor[0], productos: mejor[1].size } : null);
      if (pista) m.set(o.folio, pista);
    }
    return m;
  }

  /**
   * Las órdenes que coinciden con lo escrito o lo escaneado, y qué encontró cada una (`null`: su proveedor).
   * Un número de caja lleva sólo a la compra donde llegó esa caja.
   */
  private async buscar(trx: Knex, sucursal: string, ordenes: readonly Orden[], q: string): Promise<Map<string, CoincidenciaDeLaOrden | null>> {
    const halladas = new Map<string, CoincidenciaDeLaOrden | null>();
    if (esNumeroDeCaja(q)) {
      const { rows } = await trx.raw(
        `SELECT oc_folio, sku, nombre, to_char(caducidad, 'YYYY-MM-DD') AS caducidad, estado
           FROM commercial.receiving_boxes WHERE numero = ?::bigint AND sucursal = ? AND oc_folio IS NOT NULL`, [q, sucursal]);
      for (const b of rows as Array<{ oc_folio: string; sku: string; nombre: string | null; caducidad: string | null; estado: string }>) {
        const mes = mesCorto(b.caducidad)?.split(' ');
        // Con el año completo: «ABR 30», como va en la etiqueta, en un renglón se lee como 30 de abril.
        const fecha = mes ? `, caduca ${mes[0].toLowerCase()} 20${mes[1]}` : '';
        halladas.set(b.oc_folio, { con: 'caja', texto: `Caja ${q}: ${b.nombre ?? b.sku}${fecha}${b.estado === 'anulada' ? ' (anulada)' : ''}` });
      }
      return halladas;
    }
    for (const o of ordenes) {
      const vale = (o.vales ?? []).find((d) => coincideTodo(q, [d.folio]));
      const entrada = entradasDe(o).find((d) => coincideTodo(q, [d.folio]));
      if (coincideTodo(q, [o.folio])) halladas.set(o.folio, { con: 'compra', texto: `Orden de compra ${o.folio}`, folio: o.folio });
      else if (coincideTodo(q, [o.folio, o.proveedor_nombre])) halladas.set(o.folio, null);
      else if (entrada) halladas.set(o.folio, { con: 'entrada', texto: `Orden de entrada ${entrada.folio}`, folio: entrada.folio });
      else if (vale) halladas.set(o.folio, { con: 'vale', texto: `Vale ${vale.folio}`, folio: vale.folio });
    }
    if (q.length < 3) return halladas;
    const delCodigo = pareceCodigoDeBarras(q) ? (await kdiiPorCodigo(trx, sucursal, q, { tresCompleta: true })).map((f) => mismoSku(f.sku)) : [];
    const palabras = sinAcentos(q).split(/\s+/).filter(Boolean).map((p) => `%${p.replace(/[\\%_]/g, '\\$&')}%`);
    const { rows } = await trx.raw(
      `SELECT DISTINCT ON (folio) folio, btrim(sku) AS sku, NULLIF(btrim(nombre), '') AS nombre
         FROM analytics.erp_purchase_doc_lines
        WHERE tenant_id = ? AND doctype = ? AND sucursal = ? AND folio = ANY (?::text[])
          AND (upper(btrim(sku)) = ANY (?::text[]) OR public.f_unaccent(lower(nombre)) LIKE ALL (?::text[]))
        ORDER BY folio, btrim(sku)`,
      [this.tenantCtx.requireTenantId(), OC_DOCTYPE, sucursal, ordenes.map((o) => o.folio), [mismoSku(q), ...delCodigo], palabras],
    );
    for (const r of rows as Array<{ folio: string; sku: string; nombre: string | null }>) {
      if (!halladas.has(r.folio)) halladas.set(r.folio, { con: 'producto', texto: `Trae ${r.nombre ?? r.sku}` });
    }
    return halladas;
  }

  /** De una completada, los que entraron; de las demás, los que se pidieron. */
  private async cuantosProductos(trx: Knex, sucursal: string, ordenes: readonly Orden[]): Promise<Map<string, number>> {
    const entro = (o: Orden): boolean => o.estado === 'completada';
    const pedidos = await this.cuantosSePidieron(trx, sucursal, ordenes.filter((o) => !entro(o)).map((o) => o.folio));
    const enKepler = ordenes.filter((o) => entro(o) && o.entrada_viva).map((o) => o.folio);
    if (enKepler.length) {
      const { rows } = await trx.raw(
        `SELECT folio, count(*)::int AS n FROM (SELECT v.c39 AS folio ${LO_QUE_ENTRO} AND v.c39 = ANY (?::text[]) GROUP BY v.c39, btrim(d.c8) HAVING sum(d.c9) <> 0) x GROUP BY folio`,
        [sucursal, sucursal, enKepler]);
      for (const r of rows as Array<{ folio: string; n: number }>) pedidos.set(r.folio, Number(r.n));
    }
    // Recién escrita por la Suite: lo que se cerró.
    for (const o of ordenes) if (entro(o) && !o.entrada_viva) pedidos.set(o.folio, o.received?.length ?? 0);
    return pedidos;
  }

  private async cuantosSePidieron(trx: Knex, sucursal: string, folios: string[]): Promise<Map<string, number>> {
    if (!folios.length) return new Map();
    const { rows } = await trx.raw(
      `SELECT folio, count(DISTINCT btrim(sku))::int AS n FROM analytics.erp_purchase_doc_lines
        WHERE tenant_id = ? AND doctype = ? AND sucursal = ? AND folio = ANY (?::text[]) AND btrim(COALESCE(sku, '')) <> ''
        GROUP BY folio`,
      [this.tenantCtx.requireTenantId(), OC_DOCTYPE, sucursal, folios]);
    return new Map((rows as Array<{ folio: string; n: number }>).map((r) => [r.folio, Number(r.n)]));
  }

  /**
   * Lo que entró por producto, de los renglones de sus órdenes de entrada, o de lo que cerró la Suite si Kepler aún no la
   * regresa. ⛔ La cantidad de la orden de entrada va en la unidad base; la del vale no siempre: en la 08, 18 vales de 25
   * días se capturaron en cajas (50 en el vale, 500 en su entrada), así que aquí no se lee el vale.
   */
  private async productos(trx: Knex, sucursal: string, o: Orden): Promise<ProductoDeLaEntrada[]> {
    let renglones: Array<{ sku: string; nombre: string | null; base: number | null }>;
    if (o.estado === 'completada' && o.entrada_viva) {
      const { rows } = await trx.raw(
        `SELECT btrim(d.c8) AS sku, max(NULLIF(btrim(d.c10), '')) AS nombre, sum(d.c9)::float8 AS base ${LO_QUE_ENTRO} AND v.c39 = ?
          GROUP BY btrim(d.c8) HAVING sum(d.c9) <> 0 ORDER BY min(d.c7), btrim(d.c8)`, [sucursal, sucursal, o.folio]);
      renglones = (rows as typeof renglones).map((r) => ({ ...r, base: Number(r.base) }));
    } else if (o.estado === 'completada') {
      renglones = (o.received ?? []).map((r) => ({ sku: String(r.sku), nombre: null, base: Number(r.cantidad) }));
    } else {
      const { rows } = await trx.raw(
        `SELECT btrim(sku) AS sku, max(NULLIF(btrim(nombre), '')) AS nombre, NULL::float8 AS base FROM analytics.erp_purchase_doc_lines
          WHERE tenant_id = ? AND doctype = ? AND sucursal = ? AND folio = ? AND btrim(COALESCE(sku, '')) <> '' GROUP BY btrim(sku) ORDER BY 1`,
        [this.tenantCtx.requireTenantId(), OC_DOCTYPE, sucursal, o.folio]);
      renglones = rows as typeof renglones;
    }
    const fichas = new Map((await leerFichas(trx, sucursal, renglones.map((r) => r.sku))).map((f) => [mismoSku(f.sku), f]));
    const { rows: cajas } = await trx.raw(
      `SELECT upper(btrim(b.sku)) AS sku, to_char(b.caducidad, 'YYYY-MM-DD') AS caducidad, count(*)::int AS cajas
         FROM commercial.receiving_boxes b WHERE b.sucursal = ? AND b.oc_folio = ? AND b.estado = 'vigente'
        GROUP BY 1, b.caducidad ORDER BY 1, b.caducidad NULLS LAST`, [sucursal, o.folio]);
    const fechas = new Map<string, CajasConFecha[]>();
    for (const c of cajas as Array<{ sku: string; caducidad: string | null; cajas: number }>) {
      fechas.set(c.sku, [...(fechas.get(c.sku) ?? []), { caducidad: c.caducidad, cajas: Number(c.cajas) }]);
    }
    return renglones.map((r) => {
      const ficha = fichas.get(mismoSku(r.sku));
      return {
        sku: r.sku, nombre: ficha?.nombre ?? r.nombre, base: r.base, unidad_base: ficha?.unidad_base ?? null,
        cantidad: ficha && r.base != null ? porContar(r.base, ficha) : null, caducidades: fechas.get(mismoSku(r.sku)) ?? [],
      };
    });
  }

  // ── Lo que llega de la pantalla ────────────────────────────────────────

  private sucursal(s: string | null | undefined): string {
    const v = String(s ?? '').trim();
    if (!/^[0-9]{2}$/.test(v)) throw new BadRequestException('Falta la sucursal.');
    return v;
  }

  private estado(e: string | null | undefined): EstadoDeLaOrden | null {
    const v = String(e ?? '').trim();
    if (!v) return null;
    if (!(ESTADOS_DE_LA_ORDEN as readonly string[]).includes(v)) throw new BadRequestException('Ese estado de la orden no existe.');
    return v as EstadoDeLaOrden;
  }
}

/** Los renglones de las órdenes de entrada vivas de una compra: la lista los cuenta y el detalle los suma, del mismo lugar. */
const LO_QUE_ENTRO = `
           FROM kepler_ods.kdm1 v
           JOIN kepler_ods.kdm1 e ON e.sucursal = v.sucursal AND e.c1 = v.c1 AND e.c2 = 'X' AND e.c3 = 'A' AND e.c4 = 40 AND e.c37 = 37 AND e.c39 = v.c6 AND btrim(e.c43) <> 'C'
           JOIN kepler_ods.kdm2 d ON d.sucursal = e.sucursal AND d.c1 = e.c1 AND d.c2 = 'X' AND d.c3 = 'A' AND d.c4 = 40 AND d.c5 = e.c5 AND d.c6 = e.c6
          WHERE v.sucursal = ? AND v.c1 = ? AND v.c2 = 'X' AND v.c3 = 'A' AND v.c4 = 37 AND v.c37 = 35 AND btrim(COALESCE(d.c8, '')) <> ''`;

/** Las de un mismo proveedor van juntas, en el lugar de la más nueva: así se ve cuál de sus órdenes llegó. */
function masNuevaDelProveedor(ordenes: readonly Orden[]): (a: Orden, b: Orden) => number {
  const nueva = new Map<string, string>();
  const de = (o: Orden): string => o.proveedor_code ?? `sin:${o.folio}`;
  for (const o of ordenes) {
    const k = `${o.doc_date} ${o.folio}`;
    if (o.estado === 'por_llegar' && k > (nueva.get(de(o)) ?? '')) nueva.set(de(o), k);
  }
  return (a, b) => (nueva.get(de(b)) ?? '').localeCompare(nueva.get(de(a)) ?? '') || de(a).localeCompare(de(b));
}

/** Lo último que pasó con cada orden, primero. */
function masReciente(a: Orden, b: Orden): number {
  const clave = (o: Orden): string => {
    if (o.estado === 'completada') { const e = entradasDe(o).at(-1); return `${e?.fecha ?? o.doc_date} ${e?.folio ?? ''}`; }
    if (o.estado === 'recibiendo') return o.ultimo ?? o.vales?.at(-1)?.fecha ?? o.doc_date;
    return `${o.doc_date} ${o.folio}`;
  };
  return clave(b).localeCompare(clave(a));
}
