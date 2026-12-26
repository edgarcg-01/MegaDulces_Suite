import { BadRequestException, ConflictException, ForbiddenException, HttpException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  ESTIBAS_MAX,
  POSICION_EMBARQUE_MAX,
  codigoDePosicion,
  folioDeEtiqueta,
  leerCodigoBulto,
  leerCodigoPosicion,
  type ConsolaSurtidoAlmacen,
  type EmbarqueAbrirCargaDto,
  type EmbarqueAcomodarDto,
  type EmbarqueAcomodoResponse,
  type EmbarqueAltaPosicionesDto,
  type EmbarqueAltaPosicionesResult,
  type EmbarqueAlmacenRef,
  type EmbarqueAsignarDto,
  type EmbarqueBultoTipo,
  type EmbarqueCarga,
  type EmbarqueCargaCompleta,
  type EmbarqueCargaPedido,
  type EmbarqueEscanearDto,
  type EmbarqueEscaneoResponse,
  type EmbarqueEstibasDto,
  type EmbarquePedidosSinUnidadResponse,
  type EmbarquePosicion,
  type EmbarquePosicionesResponse,
  type EmbarqueUnidad,
  type EmbarqueUnidadesResponse,
  type ParadaDePedido,
} from '@megadulces/contracts';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { PickingConsolaService } from './picking-consola.service';
import { etiquetasCJ } from './checado.service';
import { EmbarcadoKeplerService } from './embarcado-kepler.service';
import { KeplerPasadasService } from './kepler-pasadas-en-orden.service';
import {
  bultosDelPedido,
  decidirAcomodo,
  decidirAsignar,
  decidirEscaneo,
  decidirQuitar,
  decidirTerminar,
  llaveBulto,
  ordenDeCarga,
  resumenCarga,
  type BultoEsperado,
  type CandidatoAcomodo,
  type PedidoEnCarga,
  type PedidoFuera,
} from './embarque-carga.reglas';
import { decidirSinCancelados } from './devolucion.reglas';
import { checadosCancelados, hayTablaDeDevoluciones, sinDevolucionSql } from './devolucion.sql';

/**
 * `[GP.ST.10]` La fuente de la unidad y la parada de cada pedido (la construye otra pieza: `embarque-ruta`). Va
 * detrás de un token para no depender de que exista: sin ella, la pantalla dice «Parada —» y nunca la inventa.
 * Cuando exista, el módulo la registra con `{ provide: EMBARQUE_PARADAS, useExisting: <su servicio> }`.
 */
export const EMBARQUE_PARADAS = Symbol('EMBARQUE_PARADAS');
export interface FuenteDeParadas {
  paradasDePedidos(orderCodes: string[]): Promise<ParadaDePedido[]>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Los checados sin unidad que se ofrecen: los de los últimos N días (la respuesta lo dice). */
const DIAS_SIN_UNIDAD = 7;
/** Hasta dónde atrás se busca el pedido de una etiqueta (la etiqueta no trae fecha). */
const DIAS_ETIQUETA = 60;
const RECIENTES = 8;

const iso = (v: Date | string | null | undefined): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const sinCeros = (s: string | null | undefined): string => String(s ?? '').trim().toUpperCase().replace(/^0+/, '');

interface CargaFila {
  id: string;
  status: 'abierta' | 'terminada' | 'cancelada';
  warehouse_id: string;
  vehicle_id: string;
  vehicle_label: string;
  opened_by_name: string;
  opened_at: Date | string;
  finished_at: Date | string | null;
  finished_by: string | null;
  finished_by_name: string | null;
  estibas: number | null;
  kepler_code: string | null;
}

interface PedidoFila {
  load_order_id: string;
  check_id: string;
  order_id: string;
  order_code: string;
  destino_nombre: string | null;
  kepler_sucursal: string | null;
  loaded_at: Date | string | null;
}

/**
 * `[GP.14]` `[GP.15]` `[GP.ST.6]` **La carga del camión por escaneo** (FASE_GP §6 E4; anexo Telemarketing §3).
 *
 *  · GP.14.1/14.2: posiciones de embarque `E01…` (familia `espera` del catálogo) y qué bulto espera en cada una.
 *  · GP.15.1: cuántas estibas tiene la unidad (`logistics.vehicles.estibas`).
 *  · GP.15.2: el pedido checado se asigna a la carga de una unidad ANTES de cargar (D19).
 *  · GP.15.3 / GP.ST.6 / GP.5: se escanea cada bulto sobre su estiba; sólo sube lo checado y asignado; al subir el
 *    último bulto de un pedido se libera su carreta (D22); «Terminar carga» sólo con todo arriba.
 *  · `cargaCompleta`: lo que necesita quien escribe EMBARCADO en Kepler (GP.12.5, otra pieza). Aquí NADA escribe en
 *    Kepler.
 * Las reglas viven en `embarque-carga.reglas.ts`; aquí se leen los hechos y se escribe en UNA transacción.
 */
@Injectable()
export class EmbarqueCargaService {
  private readonly logger = new Logger(EmbarqueCargaService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
    private readonly consola: PickingConsolaService,
    @Optional() @Inject(EMBARQUE_PARADAS) private readonly paradas?: FuenteDeParadas,
    /** [GP.12.5] La bandeja de EMBARCADO hacia Kepler. Opcional: sin ella, terminar la carga no pide nada a Kepler. */
    @Optional() private readonly keplerEmbarcado?: EmbarcadoKeplerService,
    /** [GP.12.6] Las tres pasadas en orden tras cada acto. Opcional: sin él, sólo la de embarcado, como antes. */
    @Optional() private readonly keplerPasadas?: KeplerPasadasService,
  ) {}

  /** Las sucursales donde puede cargar quien consulta (su alcance). */
  almacenes(): Promise<ConsolaSurtidoAlmacen[]> {
    return this.consola.almacenes();
  }

  // ── Unidades ───────────────────────────────────────────────────────────────────────────────

  async unidades(warehouseIdRaw: string): Promise<EmbarqueUnidadesResponse> {
    const wh = await this.almacen(warehouseIdRaw, false);
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT v.id, v.plate, v.economic_number, v.kepler_code, v.estibas,
                l.id AS load_id, l.opened_by_name, l.opened_at
           FROM logistics.vehicles v
           LEFT JOIN commercial.vehicle_loads l ON l.vehicle_id = v.id AND l.status = 'abierta' AND l.warehouse_id = ?
          WHERE v.deleted_at IS NULL AND v.active = true AND v.status <> 'baja'
          ORDER BY (l.id IS NULL), coalesce(nullif(btrim(v.economic_number), ''), v.plate), v.plate`,
        [wh.id],
      );
      type F = { id: string; plate: string; economic_number: string | null; kepler_code: string | null; estibas: number | null; load_id: string | null; opened_by_name: string | null; opened_at: Date | string | null };
      const filas = rows as F[];
      const abiertas = filas.filter((f) => f.load_id).map((f) => f.load_id as string);
      const conteo = new Map<string, { pedidos: number; total: number; cargados: number }>();
      for (const id of abiertas) {
        const pedidos = await this.pedidosDe(trx, id);
        const bultos = await this.bultosDe(trx, pedidos.map((p) => ({ check_id: p.check_id, order_code: p.order_code })));
        const arriba = await this.arribaDe(trx, pedidos.map((p) => p.check_id));
        const total = pedidos.reduce((s, p) => s + (bultos.get(p.check_id)?.length ?? 0), 0);
        const cargados = pedidos.reduce((s, p) => s + (arriba.get(p.check_id)?.size ?? 0), 0);
        conteo.set(id, { pedidos: pedidos.length, total, cargados });
      }
      const unidades: EmbarqueUnidad[] = filas.map((f) => ({
        id: f.id,
        etiqueta: etiquetaUnidad(f.economic_number, f.plate),
        placa: f.plate,
        economico: f.economic_number,
        kepler_code: f.kepler_code,
        estibas: f.estibas == null ? null : Number(f.estibas),
        carga_abierta: f.load_id
          ? {
              id: f.load_id,
              pedidos: conteo.get(f.load_id)?.pedidos ?? 0,
              total_bultos: conteo.get(f.load_id)?.total ?? 0,
              cargados: conteo.get(f.load_id)?.cargados ?? 0,
              abierta_por: f.opened_by_name ?? '',
              abierta_at: iso(f.opened_at) ?? '',
            }
          : null,
      }));
      return { warehouse: wh, unidades };
    });
  }

  /** `[GP.15.1]` Cuántas estibas tiene la unidad (D24: el catálogo lo genera la Suite). */
  async definirEstibas(vehicleIdRaw: string, dto: EmbarqueEstibasDto): Promise<{ id: string; estibas: number }> {
    const vehicleId = this.uuid(vehicleIdRaw, 'Unidad');
    const estibas = Number(dto?.estibas);
    if (!Number.isInteger(estibas) || estibas < 1 || estibas > ESTIBAS_MAX) {
      throw new BadRequestException(`Las estibas van de 1 a ${ESTIBAS_MAX}.`);
    }
    const userId = this.usuario();
    return this.tk.run(async (trx) => {
      const n = await trx('logistics.vehicles').where({ id: vehicleId }).whereNull('deleted_at')
        .update({ estibas, updated_at: trx.fn.now(), updated_by: userId });
      if (!n) throw new NotFoundException('Unidad no encontrada.');
      this.logger.log(`[GP.15.1] unidad ${vehicleId}: ${estibas} estibas`);
      return { id: vehicleId, estibas };
    });
  }

  // ── La carga ───────────────────────────────────────────────────────────────────────────────

  /** Abre la carga de una unidad; si ya tiene una abierta en esta sucursal, devuelve ésa (dos toques no abren dos). */
  async abrirCarga(dto: EmbarqueAbrirCargaDto): Promise<EmbarqueCarga> {
    const wh = await this.almacen(dto?.warehouse_id, true);
    const vehicleId = this.uuid(dto?.vehicle_id, 'Unidad');
    const { userId, nombre } = await this.quien();
    const id = await this.tk.run(async (trx) => {
      const v = await trx('logistics.vehicles').where({ id: vehicleId }).whereNull('deleted_at').forUpdate()
        .first('id', 'plate', 'economic_number', 'active', 'status');
      if (!v || !v.active || v.status === 'baja') throw new NotFoundException('Unidad no encontrada.');
      const abierta = await trx('commercial.vehicle_loads').where({ vehicle_id: vehicleId, status: 'abierta' }).first('id', 'warehouse_id');
      if (abierta) {
        if (abierta.warehouse_id !== wh.id) throw new ConflictException('Esa unidad se está cargando en otra sucursal.');
        return abierta.id as string;
      }
      const [nueva] = await trx('commercial.vehicle_loads')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'), warehouse_id: wh.id, vehicle_id: vehicleId,
          vehicle_label: etiquetaUnidad(v.economic_number, v.plate).slice(0, 80),
          opened_by: userId, opened_by_name: nombre, created_by: userId, updated_by: userId,
        })
        .returning('id');
      this.logger.log(`[GP.15] carga abierta ${(nueva as { id: string }).id} · unidad ${v.plate} · ${wh.code}`);
      return (nueva as { id: string }).id;
    });
    return this.carga(id);
  }

  async carga(loadIdRaw: string): Promise<EmbarqueCarga> {
    const loadId = this.uuid(loadIdRaw, 'Carga');
    const base = await this.tk.run((trx) => this.armar(trx, loadId));
    await this.almacen(base.warehouse_id, false);
    return this.conParadas(base);
  }

  /** `[GP.15.2]` Los pedidos checados de la sucursal que todavía no van en ninguna unidad. */
  async pedidosSinUnidad(loadIdRaw: string): Promise<EmbarquePedidosSinUnidadResponse> {
    const loadId = this.uuid(loadIdRaw, 'Carga');
    const whId = await this.tk.run((trx) => this.cargaFila(trx, loadId, false).then((c) => c.warehouse_id));
    await this.almacen(whId, false);
    const { filas, keplerCode } = await this.tk.run(async (trx) => {
      const c = await this.cargaFila(trx, loadId, false);
      const { rows } = await trx.raw(
        `SELECT oc.id AS check_id, oc.order_code, oc.destino_nombre, oc.finished_at, oc.kepler_sucursal
           FROM commercial.order_checks oc
          WHERE oc.warehouse_id = ? AND oc.status = 'checado'
            AND oc.finished_at >= now() - (? || ' days')::interval
            AND NOT EXISTS (SELECT 1 FROM commercial.vehicle_load_orders x WHERE x.check_id = oc.id AND x.removed_at IS NULL)
            -- [GP.16] Lo que está en devolución se regresa, no se ofrece para cargar.
            AND ${sinDevolucionSql('oc.order_id', await hayTablaDeDevoluciones(trx))}
          ORDER BY oc.finished_at, oc.order_code`,
        [c.warehouse_id, DIAS_SIN_UNIDAD],
      );
      type F = { check_id: string; order_code: string; destino_nombre: string | null; finished_at: Date | string; kepler_sucursal: string | null };
      const fs = rows as F[];
      const bultos = await this.bultosDe(trx, fs);
      return { filas: fs.map((f) => ({ ...f, bultos: bultos.get(f.check_id)?.length ?? 0 })), keplerCode: c.kepler_code };
    });
    const paradas = await this.paradasDe(filas.map((f) => ({ order_code: f.order_code, sucursal: f.kepler_sucursal })));
    return {
      dias: DIAS_SIN_UNIDAD,
      parada_fuente: paradas.medido ? 'medido' : 'no_medido',
      pedidos: filas.map((f) => {
        const p = paradas.de(f.order_code, f.kepler_sucursal);
        return {
          check_id: f.check_id, order_code: f.order_code, destino: f.destino_nombre, checado_at: iso(f.finished_at) ?? '',
          bultos: f.bultos, unidad_kepler: p?.unidad ?? null, parada: p?.parada ?? null,
          sugerido: !!(p?.unidad && keplerCode && sinCeros(p.unidad) === sinCeros(keplerCode)),
        };
      }).sort((a, b) => Number(b.sugerido) - Number(a.sugerido)),
    };
  }

  /** `[GP.15.2]` (D19) Asigna un pedido checado a la carga, antes de subirlo. Repetirlo no duplica. */
  async asignar(loadIdRaw: string, dto: EmbarqueAsignarDto): Promise<EmbarqueCarga> {
    const loadId = this.uuid(loadIdRaw, 'Carga');
    const checkId = this.uuid(dto?.check_id, 'Pedido');
    const { userId, nombre } = await this.quien();
    const whId = await this.tk.run((trx) => this.cargaFila(trx, loadId, false).then((c) => c.warehouse_id));
    await this.almacen(whId, true);
    const base = await this.tk.run(async (trx) => {
      const c = await this.cargaFila(trx, loadId, true);
      const chk = await trx('commercial.order_checks').where({ id: checkId }).forUpdate().first('id', 'status', 'order_code', 'order_id', 'warehouse_id');
      const viva = await trx('commercial.vehicle_load_orders as o').join('commercial.vehicle_loads as l', 'l.id', 'o.load_id')
        .where('o.check_id', checkId).whereNull('o.removed_at').first('o.load_id', 'l.vehicle_label');
      const d = decidirAsignar({
        cargaAbierta: c.status === 'abierta', loadId,
        checado: chk ? { status: chk.status, order_code: chk.order_code, mismo_almacen: chk.warehouse_id === c.warehouse_id } : null,
        enCarga: viva ? { load_id: viva.load_id, unidad: viva.vehicle_label } : null,
      });
      if (!d.ok) throw new HttpException(d.motivo, d.status);
      if (d.accion === 'asignar') {
        // [GP.16] Un pedido cancelado en Kepler (o en devolución) no se asigna a una unidad: va a «Por regresar».
        const dc = decidirSinCancelados(await checadosCancelados(trx, [checkId]));
        if (!dc.ok) throw new HttpException(dc.motivo, dc.status);
        await trx('commercial.vehicle_load_orders')
          .insert({
            tenant_id: trx.raw('public.current_tenant_id()'), load_id: loadId, check_id: checkId, order_id: chk.order_id, order_code: chk.order_code,
            assigned_by: userId, assigned_by_name: nombre, created_by: userId, updated_by: userId,
          })
          .catch((e: { code?: string }) => {
            if (e?.code === '23505') throw new ConflictException(`${chk.order_code} lo acaba de asignar otra persona a otra unidad.`);
            throw e;
          });
        this.logger.log(`[GP.15.2] ${chk.order_code} → carga ${loadId} (${c.vehicle_label})`);
      }
      return this.armar(trx, loadId);
    });
    return this.conParadas(base);
  }

  /** Quita un pedido de la carga (se equivocaron de unidad). Sólo sin bultos arriba; no se borra: se cierra. */
  async quitar(loadIdRaw: string, loadOrderIdRaw: string): Promise<EmbarqueCarga> {
    const loadId = this.uuid(loadIdRaw, 'Carga');
    const loadOrderId = this.uuid(loadOrderIdRaw, 'Pedido');
    const { userId, nombre } = await this.quien();
    const whId = await this.tk.run((trx) => this.cargaFila(trx, loadId, false).then((c) => c.warehouse_id));
    await this.almacen(whId, true);
    const base = await this.tk.run(async (trx) => {
      const c = await this.cargaFila(trx, loadId, true);
      const o = await trx('commercial.vehicle_load_orders').where({ id: loadOrderId, load_id: loadId }).whereNull('removed_at').forUpdate().first('id', 'order_code');
      if (!o) throw new NotFoundException('Ese pedido no está en esta carga.');
      const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.vehicle_load_scans WHERE load_order_id = ? AND undone_at IS NULL`, [o.id]);
      const d = decidirQuitar(c.status === 'abierta', Number(rows[0].n), o.order_code);
      if (!d.ok) throw new HttpException(d.motivo, d.status);
      await trx('commercial.vehicle_load_orders').where({ id: o.id }).update({
        removed_at: trx.fn.now(), removed_by: userId, removed_by_name: nombre, updated_at: trx.fn.now(), updated_by: userId,
      });
      return this.armar(trx, loadId);
    });
    return this.conParadas(base);
  }

  /**
   * `[GP.15.3]` `[GP.ST.6]` Un bulto escaneado sobre una estiba. Sólo sube lo checado y asignado a esta unidad;
   * escanearlo otra vez no lo cuenta dos veces (índice único). Al subir el último bulto de un pedido se libera su
   * carreta (D22). Todo en una transacción: o queda el bulto, su posición cerrada y la carreta libre, o nada.
   */
  async escanear(loadIdRaw: string, dto: EmbarqueEscanearDto): Promise<EmbarqueEscaneoResponse> {
    const loadId = this.uuid(loadIdRaw, 'Carga');
    const { userId, nombre } = await this.quien();
    const whId = await this.tk.run((trx) => this.cargaFila(trx, loadId, false).then((c) => c.warehouse_id));
    await this.almacen(whId, true);
    const lectura = leerCodigoBulto(dto?.codigo);
    const r = await this.tk.run(async (trx) => {
      const c = await this.cargaFila(trx, loadId, true);
      if (c.status !== 'abierta') throw new ConflictException('Esta carga ya se terminó.');
      let enEstaCarga: PedidoEnCarga[] = [];
      let fuera: PedidoFuera[] = [];
      const pedidos = await this.pedidosDe(trx, loadId);
      if (lectura.ok) {
        const mios = pedidos.filter((p) => folioDeEtiqueta(p.order_code) === lectura.folio);
        const bultos = await this.bultosDe(trx, mios);
        const arriba = await this.arribaDe(trx, mios.map((p) => p.check_id));
        enEstaCarga = mios.map((p) => ({ check_id: p.check_id, order_code: p.order_code, bultos: bultos.get(p.check_id) ?? [], arriba: arriba.get(p.check_id) ?? new Map() }));
        if (!mios.length) fuera = await this.fueraDeLaCarga(trx, c.warehouse_id, lectura.folio, loadId);
      }
      const d = decidirEscaneo({ lectura, estiba: dto?.estiba, estibasUnidad: c.estibas, enEstaCarga, fuera });
      let pedidoCompleto: string | null = null;
      let liberadas: string[] = [];
      let resultado = d.resultado;
      let mensaje = d.mensaje;
      if (d.resultado === 'cargado') {
        const p = pedidos.find((x) => x.check_id === d.check_id)!;
        const ins = await trx.raw(
          `INSERT INTO commercial.vehicle_load_scans
             (load_id, load_order_id, check_id, bulto_tipo, bulto_numero, codigo, estiba, scanned_by, scanned_by_name)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, check_id, bulto_tipo, bulto_numero) WHERE undone_at IS NULL DO NOTHING
           RETURNING id`,
          [loadId, p.load_order_id, p.check_id, d.bulto.tipo, d.bulto.numero, d.bulto.codigo, d.estiba, userId, nombre],
        );
        if (!ins.rows.length) {
          // Otro escáner lo subió en este instante: no se cuenta dos veces.
          resultado = 'ya_cargado';
          mensaje = `${d.bulto.etiqueta} de ${p.order_code} ya estaba arriba. No se cuenta otra vez.`;
        } else {
          // Subió: deja de esperar en su posición de embarque.
          await trx('commercial.staging_placements')
            .where({ check_id: p.check_id, bulto_tipo: d.bulto.tipo, bulto_numero: d.bulto.numero }).whereNull('moved_at')
            .update({ moved_at: trx.fn.now(), moved_reason: 'cargado', updated_at: trx.fn.now(), updated_by: userId });
          const total = enEstaCarga.find((x) => x.check_id === p.check_id)?.bultos.length ?? 0;
          const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.vehicle_load_scans WHERE load_order_id = ? AND undone_at IS NULL`, [p.load_order_id]);
          if (total > 0 && Number(rows[0].n) >= total && !p.loaded_at) {
            pedidoCompleto = p.order_code;
            await trx('commercial.vehicle_load_orders').where({ id: p.load_order_id }).update({ loaded_at: trx.fn.now(), updated_at: trx.fn.now(), updated_by: userId });
            liberadas = await this.liberarCarretas(trx, p.order_id, userId, nombre);
            mensaje = `${mensaje} ${p.order_code} completo${liberadas.length ? `: ${liberadas.join(', ')} ${liberadas.length === 1 ? 'quedó libre' : 'quedaron libres'}` : ''}.`;
          }
        }
      }
      return { resultado, mensaje, pedidoCompleto, liberadas, base: await this.armar(trx, loadId) };
    });
    return {
      resultado: r.resultado,
      mensaje: r.mensaje,
      pedido_completo: r.pedidoCompleto,
      carretas_liberadas: r.liberadas,
      carga: await this.conParadas(r.base),
    };
  }

  /** Baja un bulto que se subió por error. Sólo con la carga abierta; no se borra: se cierra. */
  async deshacer(loadIdRaw: string, scanIdRaw: string): Promise<EmbarqueCarga> {
    const loadId = this.uuid(loadIdRaw, 'Carga');
    const scanId = this.uuid(scanIdRaw, 'Escaneo');
    const userId = this.usuario();
    const whId = await this.tk.run((trx) => this.cargaFila(trx, loadId, false).then((c) => c.warehouse_id));
    await this.almacen(whId, true);
    const base = await this.tk.run(async (trx) => {
      const c = await this.cargaFila(trx, loadId, true);
      if (c.status !== 'abierta') throw new ConflictException('Esta carga ya se terminó.');
      const s = await trx('commercial.vehicle_load_scans').where({ id: scanId, load_id: loadId }).whereNull('undone_at').forUpdate().first('id', 'load_order_id');
      if (!s) throw new NotFoundException('Ese escaneo no está en esta carga.');
      await trx('commercial.vehicle_load_scans').where({ id: s.id }).update({ undone_at: trx.fn.now(), undone_by: userId });
      // El pedido ya no está completo. La carreta que se liberó NO vuelve a ocuparse: ya está vacía en el andén.
      await trx('commercial.vehicle_load_orders').where({ id: s.load_order_id }).update({ loaded_at: null, updated_at: trx.fn.now(), updated_by: userId });
      return this.armar(trx, loadId);
    });
    return this.conParadas(base);
  }

  /** `[GP.ST.6]` «Terminar carga»: sólo con todos los bultos de todos sus pedidos arriba; si no, dice cuáles faltan. */
  async terminar(loadIdRaw: string): Promise<EmbarqueCarga> {
    const loadId = this.uuid(loadIdRaw, 'Carga');
    const { userId, nombre } = await this.quien();
    const whId = await this.tk.run((trx) => this.cargaFila(trx, loadId, false).then((c) => c.warehouse_id));
    await this.almacen(whId, true);
    let aKepler = 0;
    const base = await this.tk.run(async (trx) => {
      const c = await this.cargaFila(trx, loadId, true);
      const antes = await this.armar(trx, loadId);
      const d = decidirTerminar(c.status === 'abierta', resumenCarga(antes.pedidos));
      if (!d.ok) throw new HttpException(d.motivo, d.status);
      // [GP.16] La carga no se termina con un bulto de un pedido cancelado en Kepler o en devolución.
      const dc = decidirSinCancelados(await checadosCancelados(trx, antes.pedidos.map((p) => p.check_id)));
      if (!dc.ok) throw new HttpException(dc.motivo, dc.status);
      await trx('commercial.vehicle_loads').where({ id: loadId }).update({
        status: 'terminada', finished_at: trx.fn.now(), finished_by: userId, finished_by_name: nombre, updated_at: trx.fn.now(), updated_by: userId,
      });
      // [GP.12.5] Cada pedido cuyo CHECADO escribió la Suite queda pedido EMBARCADO en Kepler, en ESTA transacción (ley 6).
      if (this.keplerEmbarcado) aKepler = await this.keplerEmbarcado.encolar(trx, this.tenantCtx.requireTenantId(), loadId, userId);
      this.logger.log(`[GP.15] carga terminada ${loadId} · ${c.vehicle_label} · ${antes.pedidos.length} pedido(s), ${antes.total_bultos} bulto(s)`);
      return this.armar(trx, loadId);
    });
    // Ya con la carga guardada: la pasada lleva a Kepler lo encolado; si falla, queda pendiente para la siguiente.
    // [GP.12.6] Las tres pasadas, haya entrado algo o no: lo pendiente de cualquier etapa se reintenta con este acto.
    if (this.keplerPasadas) {
      void this.keplerPasadas.correr(this.tenantCtx.requireTenantId(), 'terminar una carga');
    } else if (aKepler > 0 && this.keplerEmbarcado) {
      const tenantId = this.tenantCtx.requireTenantId();
      void this.keplerEmbarcado.pasada(tenantId)
        .catch((e: unknown) => this.logger.error(`[GP.12.5] la pasada de embarcado → Kepler falló: ${(e as Error)?.message}`));
    }
    return this.conParadas(base);
  }

  /**
   * `[GP.12.5]` **Unidad cargada completa**: lo que necesita quien escribe EMBARCADO en Kepler (otra pieza). Sólo
   * lee; sólo responde con la carga TERMINADA (todos los bultos arriba). Llamarla dos veces da lo mismo.
   */
  async cargaCompleta(loadIdRaw: string): Promise<EmbarqueCargaCompleta> {
    const loadId = this.uuid(loadIdRaw, 'Carga');
    return this.tk.run(async (trx) => {
      const c = await this.cargaFila(trx, loadId, false);
      if (c.status !== 'terminada') throw new ConflictException('La carga no está terminada: todavía no se puede embarcar.');
      const { rows } = await trx.raw(
        `SELECT o.check_id, o.order_id, o.order_code, oc.kepler_sucursal, oc.kepler_serie, oc.kepler_folio,
                (SELECT count(*)::int FROM commercial.vehicle_load_scans s WHERE s.load_order_id = o.id AND s.undone_at IS NULL) AS bultos,
                (SELECT coalesce(array_agg(DISTINCT s.estiba ORDER BY s.estiba), '{}') FROM commercial.vehicle_load_scans s
                  WHERE s.load_order_id = o.id AND s.undone_at IS NULL) AS estibas,
                (SELECT coalesce(array_agg(DISTINCT b.code ORDER BY b.code), '{}') FROM commercial.staging_placements p
                   JOIN commercial.warehouse_bins b ON b.id = p.bin_id
                  WHERE p.check_id = o.check_id AND (p.moved_at IS NULL OR p.moved_reason = 'cargado')) AS posiciones
           FROM commercial.vehicle_load_orders o
           JOIN commercial.order_checks oc ON oc.id = o.check_id
          WHERE o.load_id = ? AND o.removed_at IS NULL
          ORDER BY o.order_code`,
        [loadId],
      );
      type F = { check_id: string; order_id: string; order_code: string; kepler_sucursal: string | null; kepler_serie: number | null; kepler_folio: string | null; bultos: number; estibas: number[]; posiciones: string[] };
      return {
        load_id: loadId,
        warehouse_id: c.warehouse_id,
        unidad: { vehicle_id: c.vehicle_id, etiqueta: c.vehicle_label, kepler_code: c.kepler_code },
        terminada_at: iso(c.finished_at) ?? '',
        terminada_por: { id: c.finished_by ?? '', nombre: c.finished_by_name ?? '' },
        pedidos: (rows as F[]).map((f) => ({
          check_id: f.check_id, order_id: f.order_id, order_code: f.order_code,
          kepler_sucursal: f.kepler_sucursal, kepler_serie: f.kepler_serie == null ? null : Number(f.kepler_serie), kepler_folio: f.kepler_folio,
          bultos: Number(f.bultos), estibas: (f.estibas ?? []).map(Number), posiciones: f.posiciones ?? [],
        })),
      };
    });
  }

  // ── Posiciones de embarque (GP.14) ─────────────────────────────────────────────────────────

  async posiciones(warehouseIdRaw: string): Promise<EmbarquePosicionesResponse> {
    const wh = await this.almacen(warehouseIdRaw, false);
    return this.tk.run(async (trx) => ({ warehouse: wh, posiciones: await this.posicionesDe(trx, wh.id) }));
  }

  /** `[GP.14.1]` Alta por rango («E01 a E12»). Lo que ya existe no se toca y se dice. */
  async altaPosiciones(dto: EmbarqueAltaPosicionesDto): Promise<EmbarqueAltaPosicionesResult> {
    const wh = await this.almacen(dto?.warehouse_id, true);
    const desde = Number(dto?.desde);
    const hasta = Number(dto?.hasta);
    if (!(Number.isInteger(desde) && Number.isInteger(hasta) && desde >= 1 && hasta <= POSICION_EMBARQUE_MAX && desde <= hasta)) {
      throw new BadRequestException(`Los números van del 1 al ${POSICION_EMBARQUE_MAX} y el inicial no puede pasar al final.`);
    }
    const userId = this.usuario();
    return this.tk.run(async (trx) => {
      const codigos = Array.from({ length: hasta - desde + 1 }, (_, i) => codigoDePosicion(desde + i));
      const existentes = new Set<string>(
        (await trx('commercial.warehouse_bins').where({ warehouse_id: wh.id }).whereIn(trx.raw('upper(code)') as never, codigos).select('code'))
          .map((r: { code: string }) => String(r.code).toUpperCase()),
      );
      const nuevos = codigos.filter((c) => !existentes.has(c));
      if (nuevos.length) {
        await trx('commercial.warehouse_bins')
          .insert(nuevos.map((code) => ({
            tenant_id: trx.raw('public.current_tenant_id()'), warehouse_id: wh.id, code, familia: 'espera', tipo: null,
            estado: 'activa', created_by: userId, updated_by: userId,
          })))
          .catch((e: { code?: string }) => {
            if (e?.code === '23505') throw new ConflictException('Mientras tanto alguien dio de alta alguna de esas posiciones. Vuelve a intentarlo.');
            throw e;
          });
      }
      this.logger.log(`[GP.14.1] posiciones ${wh.code}: ${nuevos.length} nuevas, ${existentes.size} ya existían`);
      return { creadas: nuevos, ya_existian: codigos.filter((c) => existentes.has(c)) };
    });
  }

  /** `[GP.14.2]` Deja un bulto checado en una posición de embarque (escaneando posición y bulto). Varios pedidos por posición. */
  async acomodar(dto: EmbarqueAcomodarDto): Promise<EmbarqueAcomodoResponse> {
    const wh = await this.almacen(dto?.warehouse_id, true);
    const posicion = leerCodigoPosicion(dto?.posicion);
    if (!posicion) throw new BadRequestException('Escanea primero la posición (E01, E02…).');
    const lectura = leerCodigoBulto(dto?.codigo);
    const { userId, nombre } = await this.quien();
    return this.tk.run(async (trx) => {
      const bin = await trx('commercial.warehouse_bins').where({ warehouse_id: wh.id, familia: 'espera' }).whereRaw('upper(code) = ?', [posicion]).first('id', 'estado');
      if (!bin) throw new NotFoundException(`${posicion} no está dada de alta en ${wh.nombre}.`);
      if (bin.estado !== 'activa') throw new ConflictException(`${posicion} no está activa.`);
      const candidatos = lectura.ok ? await this.candidatosAcomodo(trx, wh.id, lectura.folio, lectura.tipo, lectura.numero) : [];
      const d = decidirAcomodo(lectura, posicion, candidatos);
      if (d.resultado === 'acomodado' || d.resultado === 'movido') {
        await trx('commercial.staging_placements')
          .where({ check_id: d.check_id, bulto_tipo: d.bulto.tipo, bulto_numero: d.bulto.numero }).whereNull('moved_at')
          .update({ moved_at: trx.fn.now(), moved_reason: 'movido', updated_at: trx.fn.now(), updated_by: userId });
        await trx('commercial.staging_placements')
          .insert({
            tenant_id: trx.raw('public.current_tenant_id()'), warehouse_id: wh.id, bin_id: bin.id, check_id: d.check_id, order_code: d.order_code,
            bulto_tipo: d.bulto.tipo, bulto_numero: d.bulto.numero, codigo: d.bulto.codigo,
            placed_by: userId, placed_by_name: nombre, created_by: userId, updated_by: userId,
          })
          .catch((e: { code?: string }) => {
            if (e?.code === '23505') throw new ConflictException('Alguien acaba de acomodar ese bulto: vuelve a escanearlo.');
            throw e;
          });
      }
      const [pos] = (await this.posicionesDe(trx, wh.id)).filter((p) => p.id === bin.id);
      return { resultado: d.resultado, mensaje: d.mensaje, posicion: pos ?? null };
    });
  }

  // ── Internos ───────────────────────────────────────────────────────────────────────────────

  private usuario(): string {
    const id = this.tenantCtx.get()?.userId;
    if (!id) throw new ForbiddenException('Sin usuario.');
    return id;
  }

  private async quien(): Promise<{ userId: string; nombre: string }> {
    const userId = this.usuario();
    const u = await this.tk.run((trx) => trx('identity.users').where({ id: userId }).first('nombre', 'username'));
    const nombre = String(u?.nombre ?? '').trim() || String(u?.username ?? '').trim() || 'Almacén';
    return { userId, nombre: nombre.slice(0, 160) };
  }

  private uuid(v: unknown, que: string): string {
    const s = String(v ?? '');
    if (!UUID_RE.test(s)) throw new BadRequestException(`${que} inválida.`);
    return s;
  }

  /** La sucursal, si está en el alcance de quien llama (y, para escribir, si puede escribir ahí). */
  private async almacen(warehouseIdRaw: unknown, escribir: boolean): Promise<EmbarqueAlmacenRef> {
    const warehouseId = this.uuid(warehouseIdRaw, 'Sucursal');
    const w: { id: string; code: string | null; name: string | null } | undefined = await this.tk.run((trx) =>
      trx('commercial.warehouses').where({ id: warehouseId }).whereNull('deleted_at').first('id', 'code', 'name'),
    );
    const code = String(w?.code ?? '').trim();
    if (!w || !/^\d{2}$/.test(code)) throw new NotFoundException('Sucursal no encontrada.');
    const visibles = this.scope.intersect(await this.scope.current('almacen'), 'warehouse', null);
    if (visibles !== null && ![...visibles].includes(code)) throw new NotFoundException('Sucursal no encontrada.');
    if (escribir) await this.scope.assertCanWrite('warehouse', code, 'almacen');
    return { id: w.id, code, nombre: String(w.name ?? '').trim() || code };
  }

  private async cargaFila(trx: Knex.Transaction, loadId: string, bloquear: boolean): Promise<CargaFila> {
    const q = trx('commercial.vehicle_loads as l')
      .join('logistics.vehicles as v', 'v.id', 'l.vehicle_id')
      .where('l.id', loadId)
      .first('l.id', 'l.status', 'l.warehouse_id', 'l.vehicle_id', 'l.vehicle_label', 'l.opened_by_name', 'l.opened_at',
        'l.finished_at', 'l.finished_by', 'l.finished_by_name', 'v.estibas', 'v.kepler_code');
    const c = (await (bloquear ? q.forUpdate('l') : q)) as CargaFila | undefined;
    if (!c) throw new NotFoundException('Carga no encontrada.');
    return { ...c, estibas: c.estibas == null ? null : Number(c.estibas) };
  }

  private async pedidosDe(trx: Knex.Transaction, loadId: string): Promise<PedidoFila[]> {
    return trx('commercial.vehicle_load_orders as o')
      .join('commercial.order_checks as oc', 'oc.id', 'o.check_id')
      .where('o.load_id', loadId).whereNull('o.removed_at')
      .orderBy('o.assigned_at')
      .select('o.id as load_order_id', 'o.check_id', 'o.order_id', 'o.order_code', 'oc.destino_nombre', 'oc.kepler_sucursal', 'o.loaded_at');
  }

  /** Los bultos de cada checado, numerados como sus etiquetas (cerradas con `etiquetasCJ`, luego cajas P cerradas). */
  private async bultosDe(trx: Knex.Transaction, pedidos: ReadonlyArray<{ check_id: string; order_code: string }>): Promise<Map<string, BultoEsperado[]>> {
    const out = new Map<string, BultoEsperado[]>();
    if (!pedidos.length) return out;
    const ids = pedidos.map((p) => p.check_id);
    const { rows: mayores } = await trx.raw(
      `SELECT s.check_id, l.sku, l.product_name, s.unidad, sum(s.qty_units) AS cajas
         FROM commercial.check_scans s
         JOIN commercial.order_check_lines l ON l.id = s.line_id
        WHERE s.check_id = ANY(?::uuid[]) AND s.kind = 'mayor' AND s.undone_at IS NULL
        GROUP BY s.check_id, l.sku, l.product_name, s.unidad`,
      [ids],
    );
    const { rows: cajas } = await trx.raw(
      `SELECT check_id, numero FROM commercial.check_packages WHERE check_id = ANY(?::uuid[]) AND status = 'cerrada'`,
      [ids],
    );
    for (const p of pedidos) {
      const m = (mayores as Array<{ check_id: string; sku: string | null; product_name: string | null; unidad: string | null; cajas: string }>)
        .filter((r) => r.check_id === p.check_id)
        .map((r) => ({ sku: r.sku, producto: r.product_name, unidad: r.unidad, cajas: Number(r.cajas) }));
      const ps = (cajas as Array<{ check_id: string; numero: number }>).filter((r) => r.check_id === p.check_id).map((r) => Number(r.numero));
      out.set(p.check_id, bultosDelPedido(p.order_code, etiquetasCJ(m, ps.length).length, ps));
    }
    return out;
  }

  /** Lo que ya subió de cada checado: `C:3` → estiba. */
  private async arribaDe(trx: Knex.Transaction, checkIds: string[]): Promise<Map<string, Map<string, number>>> {
    const out = new Map<string, Map<string, number>>();
    if (!checkIds.length) return out;
    const filas: Array<{ check_id: string; bulto_tipo: EmbarqueBultoTipo; bulto_numero: number; estiba: number }> = await trx('commercial.vehicle_load_scans')
      .whereIn('check_id', checkIds).whereNull('undone_at').select('check_id', 'bulto_tipo', 'bulto_numero', 'estiba');
    for (const f of filas) {
      const m = out.get(f.check_id) ?? new Map<string, number>();
      m.set(llaveBulto(f.bulto_tipo, Number(f.bulto_numero)), Number(f.estiba));
      out.set(f.check_id, m);
    }
    return out;
  }

  /** Los checados de la sucursal con ese folio que NO están en esta carga (para decir por qué no suben). */
  private async fueraDeLaCarga(trx: Knex.Transaction, warehouseId: string, folio: string, loadId: string): Promise<PedidoFuera[]> {
    const { rows } = await trx.raw(
      `SELECT oc.order_code, oc.status, l.vehicle_label
         FROM commercial.order_checks oc
         LEFT JOIN commercial.vehicle_load_orders o ON o.check_id = oc.id AND o.removed_at IS NULL
         LEFT JOIN commercial.vehicle_loads l ON l.id = o.load_id
        WHERE oc.warehouse_id = ? AND oc.status <> 'cancelado'
          AND oc.started_at >= now() - (? || ' days')::interval
          AND oc.order_code LIKE ?
          AND (l.id IS NULL OR l.id <> ?)`,
      [warehouseId, DIAS_ETIQUETA, `%${folio.replace(/^0+/, '')}`, loadId],
    );
    return (rows as Array<{ order_code: string; status: string; vehicle_label: string | null }>)
      .filter((r) => folioDeEtiqueta(r.order_code) === folio)
      .map((r) => ({ order_code: r.order_code, checado: r.status === 'checado', otra_unidad: r.vehicle_label }));
  }

  private async candidatosAcomodo(trx: Knex.Transaction, warehouseId: string, folio: string, tipo: EmbarqueBultoTipo, numero: number): Promise<CandidatoAcomodo[]> {
    const { rows } = await trx.raw(
      `SELECT oc.id AS check_id, oc.order_code, oc.status
         FROM commercial.order_checks oc
        WHERE oc.warehouse_id = ? AND oc.status <> 'cancelado'
          AND oc.started_at >= now() - (? || ' days')::interval
          AND oc.order_code LIKE ?
          -- [GP.16] Lo que está en devolución ya no se acomoda para embarcar.
          AND ${sinDevolucionSql('oc.order_id', await hayTablaDeDevoluciones(trx))}`,
      [warehouseId, DIAS_ETIQUETA, `%${folio.replace(/^0+/, '')}`],
    );
    const fs =(rows as Array<{ check_id: string; order_code: string; status: string }>).filter((r) => folioDeEtiqueta(r.order_code) === folio);
    const checados = fs.filter((f) => f.status === 'checado');
    const bultos = await this.bultosDe(trx, checados);
    const out: CandidatoAcomodo[] = [];
    for (const f of fs) {
      const pos = await trx('commercial.staging_placements as p').join('commercial.warehouse_bins as b', 'b.id', 'p.bin_id')
        .where({ 'p.check_id': f.check_id, 'p.bulto_tipo': tipo, 'p.bulto_numero': numero }).whereNull('p.moved_at').first('b.code');
      const subido = await trx('commercial.vehicle_load_scans as s').join('commercial.vehicle_loads as l', 'l.id', 's.load_id')
        .where({ 's.check_id': f.check_id, 's.bulto_tipo': tipo, 's.bulto_numero': numero }).whereNull('s.undone_at').first('l.vehicle_label');
      out.push({
        check_id: f.check_id, order_code: f.order_code, checado: f.status === 'checado', bultos: bultos.get(f.check_id) ?? [],
        posicionActual: pos?.code ?? null, subidoA: subido?.vehicle_label ?? null,
      });
    }
    return out;
  }

  private async posicionesDe(trx: Knex.Transaction, warehouseId: string): Promise<EmbarquePosicion[]> {
    const { rows } = await trx.raw(
      `SELECT b.id, b.code, b.estado,
              count(p.id)::int AS bultos,
              coalesce(array_agg(DISTINCT p.order_code) FILTER (WHERE p.id IS NOT NULL), '{}') AS pedidos
         FROM commercial.warehouse_bins b
         LEFT JOIN commercial.staging_placements p ON p.bin_id = b.id AND p.moved_at IS NULL
        WHERE b.warehouse_id = ? AND b.familia = 'espera'
        GROUP BY b.id, b.code, b.estado
        ORDER BY b.code`,
      [warehouseId],
    );
    return (rows as Array<{ id: string; code: string; estado: EmbarquePosicion['estado']; bultos: number; pedidos: string[] }>)
      .map((r) => ({ id: r.id, code: r.code, estado: r.estado, bultos: Number(r.bultos), pedidos: r.pedidos ?? [] }));
  }

  /** D22: al subir el último bulto de un pedido, sus carretas se liberan solas con motivo `cargado`. */
  private async liberarCarretas(trx: Knex.Transaction, orderId: string, userId: string, nombre: string): Promise<string[]> {
    const { rows } = await trx.raw(
      `UPDATE commercial.cart_occupations o
          SET released_at = now(), released_by = ?, released_by_name = ?, release_reason = 'cargado', updated_at = now(), updated_by = ?
         FROM commercial.warehouse_bins b
        WHERE o.order_id = ? AND o.released_at IS NULL AND b.id = o.bin_id
        RETURNING b.code`,
      [userId, nombre, userId, orderId],
    );
    return (rows as Array<{ code: string }>).map((r) => r.code).sort();
  }

  /** La carga como la ve la pantalla (sin la parada: la pone `conParadas`, fuera de la transacción). */
  private async armar(trx: Knex.Transaction, loadId: string): Promise<EmbarqueCarga & { _sucursales: Map<string, string | null> }> {
    const c = await this.cargaFila(trx, loadId, false);
    const pedidos = await this.pedidosDe(trx, loadId);
    const bultos = await this.bultosDe(trx, pedidos);
    const arriba = await this.arribaDe(trx, pedidos.map((p) => p.check_id));
    const ids = pedidos.map((p) => p.check_id);
    const posiciones: Array<{ check_id: string; bulto_tipo: EmbarqueBultoTipo; bulto_numero: number; code: string }> = ids.length
      ? await trx('commercial.staging_placements as p').join('commercial.warehouse_bins as b', 'b.id', 'p.bin_id')
          .whereIn('p.check_id', ids).whereNull('p.moved_at').select('p.check_id', 'p.bulto_tipo', 'p.bulto_numero', 'b.code')
      : [];
    const sucursales = new Map<string, string | null>();
    const lista: EmbarqueCargaPedido[] = pedidos.map((p) => {
      sucursales.set(p.order_code, p.kepler_sucursal);
      const arr = arriba.get(p.check_id) ?? new Map<string, number>();
      const bs = (bultos.get(p.check_id) ?? []).map((b) => {
        const estiba = arr.get(llaveBulto(b.tipo, b.numero));
        const pos = posiciones.find((x) => x.check_id === p.check_id && x.bulto_tipo === b.tipo && Number(x.bulto_numero) === b.numero);
        return { ...b, cargado: estiba != null, estiba: estiba ?? null, posicion: pos?.code ?? null };
      });
      const cargados = bs.filter((b) => b.cargado).length;
      return {
        load_order_id: p.load_order_id, check_id: p.check_id, order_code: p.order_code, destino: p.destino_nombre,
        parada: null, ruta: null, parada_fuente: 'no_medido',
        bultos: bs, cargados, total: bs.length, completo: bs.length > 0 && cargados === bs.length, cargado_at: iso(p.loaded_at),
      };
    });
    const resumen = resumenCarga(lista);
    const recientes = await trx('commercial.vehicle_load_scans as s')
      .join('commercial.vehicle_load_orders as o', 'o.id', 's.load_order_id')
      .where('s.load_id', loadId).whereNull('s.undone_at')
      .orderBy('s.scanned_at', 'desc').limit(RECIENTES)
      .select('s.id', 'o.order_code', 's.check_id', 's.bulto_tipo', 's.bulto_numero', 's.estiba', 's.scanned_at', 's.scanned_by_name');
    return {
      id: c.id,
      status: c.status,
      warehouse_id: c.warehouse_id,
      unidad: { id: c.vehicle_id, etiqueta: c.vehicle_label, estibas: c.estibas, kepler_code: c.kepler_code },
      abierta_por: c.opened_by_name,
      abierta_at: iso(c.opened_at) ?? '',
      terminada_at: iso(c.finished_at),
      pedidos: lista,
      total_bultos: resumen.total,
      cargados: resumen.cargados,
      puede_terminar: c.status === 'abierta' && resumen.puede_terminar,
      faltan: resumen.faltan,
      recientes: (recientes as Array<{ id: string; order_code: string; check_id: string; bulto_tipo: EmbarqueBultoTipo; bulto_numero: number; estiba: number; scanned_at: Date | string; scanned_by_name: string }>)
        .map((r) => ({
          id: r.id, order_code: r.order_code,
          etiqueta: (bultos.get(r.check_id) ?? []).find((b) => b.tipo === r.bulto_tipo && b.numero === Number(r.bulto_numero))?.etiqueta ?? `${r.bulto_tipo}${r.bulto_numero}`,
          estiba: Number(r.estiba), scanned_at: iso(r.scanned_at) ?? '', scanned_by_name: r.scanned_by_name,
        })),
      _sucursales: sucursales,
    };
  }

  /** Pone la parada de cada pedido (si hay fuente) y los ordena como se cargan. Sin fuente: «Parada —». */
  private async conParadas(base: EmbarqueCarga & { _sucursales: Map<string, string | null> }): Promise<EmbarqueCarga> {
    const { _sucursales, ...carga } = base;
    const paradas = await this.paradasDe(carga.pedidos.map((p) => ({ order_code: p.order_code, sucursal: _sucursales.get(p.order_code) ?? null })));
    const pedidos = carga.pedidos.map((p) => {
      const x = paradas.de(p.order_code, _sucursales.get(p.order_code) ?? null);
      return x ? { ...p, parada: x.parada, ruta: x.ruta, parada_fuente: x.fuente === 'kepler_pedido' ? ('medido' as const) : ('no_medido' as const) } : p;
    });
    return { ...carga, pedidos: ordenDeCarga(pedidos) };
  }

  /** La fuente de paradas, si existe. Un error de esa fuente no tumba la carga: la parada queda «no medida» y se registra. */
  private async paradasDe(pedidos: Array<{ order_code: string; sucursal: string | null }>): Promise<{ medido: boolean; de: (code: string, suc: string | null) => ParadaDePedido | undefined }> {
    const vacio = { medido: false, de: () => undefined };
    if (!this.paradas || !pedidos.length) return vacio;
    try {
      const lista = await this.paradas.paradasDePedidos([...new Set(pedidos.map((p) => p.order_code))]);
      return {
        medido: true,
        de: (code, suc) => lista.find((p) => p.order_code === code && (!suc || !p.sucursal || p.sucursal === String(suc).trim())),
      };
    } catch (e) {
      this.logger.warn(`[GP.ST.10] sin paradas (queda NO MEDIDO): ${(e as Error)?.message ?? e}`);
      return vacio;
    }
  }
}

/** «12 · ABC1234» (económico · placa), o sólo la placa. */
export function etiquetaUnidad(economico: string | null | undefined, placa: string): string {
  const eco = String(economico ?? '').trim();
  return eco ? `${eco} · ${placa}` : placa;
}
