import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  DIAS_DEL_CONTROL,
  MAX_PROVEEDOR_DEL_AVISO,
  warehouseName,
  type AvisarCamionSinOrdenRequest,
  type MismaMercanciaRequest,
  type MismaMercanciaResponse,
  type OrdenDetenidaDetalle,
  type ProductoQueYaEntro,
  type VieneDespuesRequest,
} from '@megadulces/contracts';
import { AvisoAComprasService } from './aviso-a-compras.service';
import { anotarEvento, avisadasACompras, EVENTOS, lasOc } from './avisos-de-la-orden';
import { comoSeLlaman } from './contra-lo-pedido';
import { leerPedido, type Fichas } from './lo-que-se-espera';
import { OrdenEntradaKeplerService } from './orden-entrada-kepler.service';
import { leerOrdenes, leTocaA, type Orden } from './ordenes-de-la-sucursal';
import { AREA_RECEPCION, areaDe } from './recepcion-por-oc.area';
import { llaveDelCierre } from './recepcion-por-oc.service';
import { mismoSku } from './vale-de-la-oc';
import { conCuales } from './ya-entro-con-otra';

const FOLIO = /^[0-9A-Za-z-]{1,20}$/;
const LLAVE = /^[0-9A-Za-z-]{8,64}$/;
/** Un cierre que se está escribiendo, o ya se escribió en Kepler, no se anula desde aquí. */
const NO_SE_ANULAN = ['escribiendo', 'escrito', 'anulado'];

/** Lo que quien pregunta puede hacer, de sus permisos frescos. */
export interface QuienContesta {
  recibe: boolean;
  supervisa: boolean;
  /** `COMPRAS_COSTO_DECIDIR`: decide sobre una recepción ya cerrada. */
  decide: boolean;
}

/**
 * `[PQ.112.23]` **Una orden que no avanza: qué pasó y quién lo contesta** (DR46, Edgar 2026-12-31).
 *
 *  · `detalle`: con qué órdenes entró ya lo escaneado, producto por producto.
 *  · `mercancia`: ¿es la misma? De una recepción cerrada contesta Compras; de una abierta, quien la escaneó o quien supervisa.
 *    «Sí»: lo escaneado y sus cajas pasan a la orden con la que entró, lo que ya estaba ahí se anula por repetido, el cierre se
 *    anula y la orden vuelve a Por llegar. «No»: sigue su camino y no se vuelve a señalar.
 *  · `vieneDespues` y `avisarCamion` dejan constancia; el segundo avisa a Compras.
 *
 * ⛔ Nada escribe en Kepler. Todo es una sola transacción, con el mismo candado que registrar y cerrar, y repetir la llave
 * devuelve lo mismo.
 */
@Injectable()
export class OrdenDetenidaService {
  private readonly logger = new Logger(OrdenDetenidaService.name);

  constructor(
    private readonly tenantKnex: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
    @Optional() private readonly orden?: OrdenEntradaKeplerService,
    @Optional() private readonly aviso?: AvisoAComprasService,
  ) {}

  /** `GET commercial/receiving/oc/:folio/stopped?sucursal=` */
  async detalle(folioRaw: string, sucursalRaw: string, pide: QuienContesta): Promise<OrdenDetenidaDetalle> {
    const sucursal = this.sucursal(sucursalRaw);
    const folio = this.folio(folioRaw);
    await this.scope.assertCanRead('warehouse', sucursal, areaDe(pide));
    const yo = this.tenantCtx.get()?.username ?? null;
    return this.tenantKnex.run(async (trx) => {
      const tenantId = this.tenantCtx.requireTenantId();
      const fichas: Fichas = new Map();
      const o = await this.leer(trx, tenantId, sucursal, folio, fichas);
      const seLlama = await comoSeLlaman(trx, [o.closed_by]);
      const pedido = [...(o.pedido ?? (await leerPedido(trx, tenantId, sucursal, [folio], fichas)).get(folio) ?? new Map()).entries()];
      const aqui = o.escaneado?.productos ?? new Map();
      const faltan = pedido.filter(([k]) => !aqui.has(k)).map(([, p]) => ({ sku: p.sku, nombre: p.nombre }));
      return {
        sucursal, folio, doc_date: o.doc_date, proveedor_nombre: o.proveedor_nombre, estado: o.estado, motivo: o.motivo, desde: o.desde, le_toca: leTocaA(o, yo),
        avisada: (await avisadasACompras(trx, sucursal, [o])).has(folio), vale: o.vales?.at(-1) ?? null,
        cerrada: o.closed_by && o.closed_at ? { por: seLlama(o.closed_by), at: o.closed_at } : null, avance: o.avance,
        con: o.entro ? conCuales(o.entro) : [], ya_entraron: yaEntraron(o, fichas),
        pide: { total: pedido.length, escaneados: pedido.length - faltan.length, faltan },
        puede_contestar: await this.puedeContestar(trx, sucursal, o, pide, yo),
      };
    });
  }

  /** `POST commercial/receiving/oc/:folio/same-goods` */
  async mercancia(folioRaw: string, body: MismaMercanciaRequest, pide: QuienContesta): Promise<MismaMercanciaResponse> {
    const sucursal = this.sucursal(body?.sucursal);
    const folio = this.folio(folioRaw);
    if (body.respuesta !== 'misma' && body.respuesta !== 'aparte') throw new BadRequestException('Di si es la misma mercancía o llegó aparte.');
    const llave = `goods:${sucursal}:${folio}:${this.llave(body.request_key)}`;
    await this.scope.assertCanWrite('warehouse', sucursal, areaDe(pide));
    const tenantId = this.tenantCtx.requireTenantId();
    const quien = this.quien();

    const r = await this.tenantKnex.run(async (trx) => {
      const ya = await this.contestada(trx, llave);
      if (ya) return { res: ya, escribir: false };
      // Los candados se toman en orden: dos respuestas cruzadas no se esperan una a la otra.
      const antes = await this.leer(trx, tenantId, sucursal, folio);
      for (const f of [folio, ...(antes.entro ? conCuales(antes.entro).map((c) => c.oc) : [])].sort()) {
        await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [llaveDelCierre(tenantId, sucursal, f)]);
      }
      const repetida = await this.contestada(trx, llave);
      if (repetida) return { res: repetida, escribir: false };
      const o = await this.leer(trx, tenantId, sucursal, folio);
      if (!o.entro || !o.escaneado) throw new ConflictException('Esta orden ya se contestó o cambió en Kepler. Actualiza para ver cómo va.');
      if (!(await this.puedeContestar(trx, sucursal, o, pide, quien))) {
        throw new ForbiddenException(o.cierre ? 'Esta recepción ya se cerró: lo decide Compras.' : 'Lo escaneó otra persona: lo cambia ella o quien supervisa la recepción.');
      }
      const res = body.respuesta === 'aparte' ? { respuesta: 'aparte' as const, a: [], repetidos: 0 } : await this.pasar(trx, tenantId, sucursal, o, quien);
      await anotarEvento(trx, {
        tenantId, sucursal, ocFolio: folio, clase: body.respuesta === 'aparte' ? 'separate_goods' : o.cierre ? 'same_goods' : 'moved', llave, quien,
        detalle: { respuesta: res, con: conCuales(o.entro), cierre: o.cierre_id },
      });
      return { res, escribir: body.respuesta === 'aparte' && o.cierre === 'pendiente' };
    });
    this.logger.log(`[PQ.112.23] OC ${folio} de ${sucursal}: ${quien} contestó «${r.res.respuesta}»; ${r.res.a.map((x) => `${x.productos} a la ${x.oc}`).join(', ') || 'nada cambió de orden'}`);
    // Ya no está detenida por esto: si su vale está capturado, la pasada la lleva a Kepler.
    if (r.escribir && this.orden) {
      void this.orden.pasada(tenantId).catch((e: unknown) => this.logger.error(`[PQ.112.23] la pasada tras contestar falló: ${(e as Error)?.message}`));
    }
    return r.res;
  }

  /** `POST commercial/receiving/oc/:folio/later` — lo que falta viene otro día. La orden sigue abierta. */
  async vieneDespues(folioRaw: string, body: VieneDespuesRequest): Promise<{ ok: true }> {
    const sucursal = this.sucursal(body?.sucursal);
    const folio = this.folio(folioRaw);
    const llave = `later:${sucursal}:${folio}:${this.llave(body.request_key)}`;
    await this.scope.assertCanWrite('warehouse', sucursal, AREA_RECEPCION);
    const tenantId = this.tenantCtx.requireTenantId();
    const quien = this.quien();
    await this.tenantKnex.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT (SELECT count(*) FROM commercial.receiving_scan_lines WHERE sucursal = ? AND oc_folio = ? AND estado = 'vigente')::int AS renglones,
                EXISTS (SELECT 1 FROM commercial.purchase_entry_kepler_writes WHERE sucursal = ? AND oc_folio = ? AND status <> 'anulado') AS cerrada`, [sucursal, folio, sucursal, folio]);
      if (rows[0].cerrada) throw new ConflictException('Esta recepción ya se cerró.');
      if (!rows[0].renglones) throw new BadRequestException('Todavía no hay nada escaneado en esta orden.');
      await anotarEvento(trx, { tenantId, sucursal, ocFolio: folio, clase: 'rest_later', llave, quien });
    });
    return { ok: true };
  }

  /** `POST commercial/receiving/oc/notices` — llegó un camión y su orden no está: Compras tiene que hacerla. */
  async avisarCamion(body: AvisarCamionSinOrdenRequest): Promise<{ ok: true }> {
    const sucursal = this.sucursal(body?.sucursal);
    const proveedor = String(body?.proveedor ?? '').trim().replace(/\s+/g, ' ');
    if (!proveedor) throw new BadRequestException('Escribe de qué proveedor es el camión.');
    if (proveedor.length > MAX_PROVEEDOR_DEL_AVISO) throw new BadRequestException(`El nombre pasa de ${MAX_PROVEEDOR_DEL_AVISO} letras.`);
    const llave = `truck:${sucursal}:${this.llave(body.request_key)}`;
    await this.scope.assertCanWrite('warehouse', sucursal, AREA_RECEPCION);
    const tenantId = this.tenantCtx.requireTenantId();
    const quien = this.quien();
    const nuevo = await this.tenantKnex.run((trx) => anotarEvento(trx, {
      tenantId, sucursal, ocFolio: null, clase: 'truck_without_order', llave, quien, detalle: { proveedor, texto: 'Llegó un camión y no está su orden. Hazla en Kepler para que se pueda recibir.' },
    }));
    if (nuevo && this.aviso) {
      void this.aviso.avisarCaso(tenantId, { sucursal, ocFolio: null, titulo: 'llegó un camión sin orden', mensaje: `Es de ${proveedor}. Haz su orden en Kepler para que se pueda recibir.` });
    }
    return { ok: true };
  }

  // ── Es la misma mercancía ────────────────────────────────────────────────────────────────────────────────────

  private async pasar(trx: Knex, tenantId: string, sucursal: string, o: Orden, quien: string): Promise<MismaMercanciaResponse> {
    const entro = o.entro!;
    const { rows } = await trx.raw(
      `SELECT id, sku FROM commercial.receiving_scan_lines WHERE sucursal = ? AND oc_folio = ? AND estado = 'vigente' FOR UPDATE`, [sucursal, o.folio]);
    const lineas = (rows as Array<{ id: string; sku: string }>).map((l) => ({ ...l, a: entro.get(mismoSku(l.sku)) }));
    if (!lineas.length || lineas.some((l) => !l.a)) throw new ConflictException('Lo escaneado cambió mientras contestabas. Actualiza para ver cómo va.');

    const cierre = o.cierre_id;
    if (cierre) {
      const motivo = `Anulado: es la misma mercancía que entró con ${lasOc(o.con)}. Lo dijo ${quien}`;
      const anulados = await trx('commercial.purchase_entry_kepler_writes').where({ id: cierre }).whereNotIn('status', NO_SE_ANULAN)
        .update({ status: 'anulado', note: motivo, updated_at: trx.fn.now(), updated_by: quien });
      if (anulados !== 1) throw new ConflictException('La Suite está escribiendo esta orden en Kepler. Espera un minuto y actualiza.');
      await trx('commercial.receiving_claims').where({ entry_write_id: cierre, status: 'open' })
        .update({ status: 'discarded', resolution_note: motivo.slice(0, 500), resolved_at: trx.fn.now(), resolved_by_username: quien, updated_at: trx.fn.now() });
    }

    // Lo que ya estaba escaneado en una de esas órdenes no se cuenta dos veces: se queda el de allá.
    const repetidas = lineas.filter((l) => l.a!.repetido_en);
    for (const [oc, ls] of agrupar(repetidas, (l) => l.a!.repetido_en!)) await this.quitarRepetidas(trx, tenantId, ls.map((l) => l.id), `Repetido: ya está en la OC ${oc}`, quien);

    // Y si el de allá está en una orden y entró con otra, también pasa a la suya: si no, a una le sobraría y a la otra le faltaría.
    const mudan = lineas.filter((l) => !l.a!.repetido_en).map((l) => ({ ...l, de: o.folio }));
    const abiertas = new Set<string>();
    for (const [oc, ls] of agrupar(repetidas.filter((l) => l.a!.repetido_en !== l.a!.oc), (l) => l.a!.repetido_en!)) {
      const { rows: otras } = await trx.raw(
        `SELECT s.id, s.sku FROM commercial.receiving_scan_lines s
          WHERE s.sucursal = ? AND s.oc_folio = ? AND s.estado = 'vigente' AND upper(btrim(s.sku)) = ANY (?::text[])
            AND NOT EXISTS (SELECT 1 FROM commercial.purchase_entry_kepler_writes w WHERE w.sucursal = s.sucursal AND w.oc_folio = s.oc_folio AND w.status <> 'anulado')
          FOR UPDATE`, [sucursal, oc, [...new Set(ls.map((l) => mismoSku(l.sku)))]]);
      if (otras.length) abiertas.add(oc);
      for (const l of otras as Array<{ id: string; sku: string }>) mudan.push({ ...l, a: entro.get(mismoSku(l.sku)), de: oc });
    }
    if (abiertas.size) this.logger.log(`[PQ.112.23] OC ${o.folio}: también se movió lo repetido en ${lasOc([...abiertas])}`);
    const pide = await leerPedido(trx, tenantId, sucursal, [...new Set(mudan.map((l) => l.a!.oc))], new Map());
    const a: MismaMercanciaResponse['a'] = [];
    for (const [oc, ls] of agrupar(mudan, (l) => l.a!.oc)) {
      for (const fuera of [false, true]) {
        const ids = ls.filter((l) => !pide.get(oc)?.has(mismoSku(l.sku)) === fuera).map((l) => l.id);
        if (ids.length) await trx('commercial.receiving_scan_lines').whereIn('id', ids).update({ oc_folio: oc, fuera_de_oc: fuera, updated_by: quien, updated_at: trx.fn.now() });
      }
      const { rows: cajas } = await trx.raw(
        `UPDATE commercial.receiving_boxes SET oc_folio = ?, updated_by = ?, updated_at = now() WHERE scan_line_id = ANY (?::uuid[]) AND estado = 'vigente' RETURNING id, scan_line_id`, [oc, quien, ls.map((l) => l.id)]);
      if (cajas.length) {
        const venia = new Map(ls.map((l) => [l.id, l.de]));
        await trx('commercial.receiving_box_events').insert((cajas as Array<{ id: string; scan_line_id: string }>).map((c) => ({
          tenant_id: tenantId, box_id: c.id, evento: 'cambio_de_orden', antes: JSON.stringify({ oc_folio: venia.get(c.scan_line_id) }), despues: JSON.stringify({ oc_folio: oc }), motivo: 'Es la mercancía que entró con esa orden', created_by: quien,
        })));
      }
      const skus = [...new Set(ls.map((l) => mismoSku(l.sku)))];
      a.push({ oc, productos: skus.length, por_contar: skus.filter((k) => Math.abs((o.escaneado!.productos.get(k)?.base ?? 0) - entro.get(k)!.base) >= 0.0005).length });
    }
    return { respuesta: 'misma', a, repetidos: new Set(repetidas.map((l) => mismoSku(l.sku))).size };
  }

  private async quitarRepetidas(trx: Knex, tenantId: string, ids: string[], motivo: string, quien: string): Promise<void> {
    const anulada = { estado: 'anulada', anulada_at: trx.fn.now(), anulada_by: quien, anulada_motivo: motivo, updated_by: quien, updated_at: trx.fn.now() };
    await trx('commercial.receiving_scan_lines').whereIn('id', ids).update(anulada);
    const cajas: Array<{ id: string }> = await trx('commercial.receiving_boxes').whereIn('scan_line_id', ids).where({ estado: 'vigente' }).update(anulada).returning('id');
    if (cajas.length) await trx('commercial.receiving_box_events').insert(cajas.map((c) => ({ tenant_id: tenantId, box_id: c.id, evento: 'anulada', motivo, created_by: quien })));
  }

  // ── Lectura ──────────────────────────────────────────────────────────────────────────────────────────────────

  private async leer(trx: Knex, tenantId: string, sucursal: string, folio: string, fichas?: Fichas): Promise<Orden> {
    const o = (await leerOrdenes(trx, tenantId, sucursal, fichas)).find((x) => x.folio === folio);
    if (!o) throw new NotFoundException(`No hay una OC ${folio} de los últimos ${DIAS_DEL_CONTROL} días en ${warehouseName(sucursal) || sucursal}.`);
    return o;
  }

  private async contestada(trx: Knex, llave: string): Promise<MismaMercanciaResponse | null> {
    const e = await trx(EVENTOS).where({ request_key: llave }).first('detail');
    return (e?.detail as { respuesta?: MismaMercanciaResponse } | undefined)?.respuesta ?? null;
  }

  private async puedeContestar(trx: Knex, sucursal: string, o: Orden, pide: QuienContesta, yo: string | null): Promise<boolean> {
    if (!o.entro || !o.escaneado) return false;
    if (o.cierre) return pide.decide;
    if (pide.supervisa) return true;
    if (!pide.recibe || !yo) return false;
    const { rows } = await trx.raw(
      `SELECT count(*)::int AS n FROM commercial.receiving_scan_lines WHERE sucursal = ? AND oc_folio = ? AND estado = 'vigente' AND created_by <> ?`, [sucursal, o.folio, yo]);
    return rows[0].n === 0;
  }

  // ── Lo que llega de la pantalla ──────────────────────────────────────────────────────────────────────────────

  private quien(): string {
    const q = this.tenantCtx.get()?.username;
    if (!q) throw new BadRequestException('No se sabe quién contesta: vuelve a entrar.');
    return q;
  }

  private sucursal(s: string | null | undefined): string {
    const v = String(s ?? '').trim();
    if (!/^[0-9]{2}$/.test(v)) throw new BadRequestException('Falta la sucursal.');
    return v;
  }

  private folio(f: string): string {
    const v = String(f ?? '').trim();
    if (!FOLIO.test(v)) throw new BadRequestException('El folio de la OC no es válido.');
    return v;
  }

  private llave(k: string | null | undefined): string {
    const v = String(k ?? '').trim().toLowerCase();
    if (!LLAVE.test(v)) throw new BadRequestException('Falta la llave del envío: actualiza la pantalla.');
    return v;
  }
}

function agrupar<L>(lineas: readonly L[], de: (l: L) => string): Map<string, L[]> {
  const m = new Map<string, L[]>();
  for (const l of lineas) m.set(de(l), [...(m.get(de(l)) ?? []), l]);
  return m;
}

/** Primero los que no tienen la cantidad de Kepler, luego los escaneados dos veces y al final los iguales. */
function yaEntraron(o: Orden, fichas: Fichas): ProductoQueYaEntro[] {
  if (!o.entro) return [];
  const lista = [...o.entro].map(([sku, e]): ProductoQueYaEntro => {
    const x = o.escaneado?.productos.get(sku);
    return {
      sku: x?.sku ?? sku, nombre: x?.nombre ?? fichas.get(sku)?.nombre ?? o.pedido?.get(sku)?.nombre ?? null, unidad_base: fichas.get(sku)?.unidad_base ?? null,
      escaneado: x ? { base: x.base, cajas: x.cajas, por_caja: x.por_caja, sueltas: x.sueltas } : null,
      en_kepler: e.base, oc: e.oc, entrada: e.entrada, repetido_en: x ? e.repetido_en ?? null : null, fuera_de_oc: x ? x.fuera_de_oc : false,
    };
  });
  const orden = (p: ProductoQueYaEntro): number => (p.escaneado && Math.abs(p.escaneado.base - p.en_kepler) >= 0.0005 ? 0 : p.repetido_en ? 1 : 2);
  return lista.sort((a, b) => orden(a) - orden(b) || (a.nombre ?? a.sku).localeCompare(b.nombre ?? b.sku));
}
