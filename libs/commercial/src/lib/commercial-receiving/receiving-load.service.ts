import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  AbrirCargaRequest,
  CargaAbierta,
  CargaPorRecibir,
  CargaRequest,
  CargasPorRecibirResponse,
  CerrarCargaRequest,
  CierreDeCarga,
  ConteoDeCarga,
  CruceDeCarga,
  DeshacerEnCargaRequest,
  DiferenciaDeCarga,
  EmbarqueDeCarga,
  EmbarquePorRecibir,
  EmbarquesPorRecibirResponse,
  LecturaEnCarga,
  LeerEnCargaRequest,
  ProductoEnCarga,
  RecontarEnCargaRequest,
  ResultadoDeCarga,
} from '@megadulces/contracts';
import { diaMxDeInstante, llaveDeEtiquetasDeCarga, warehouseName } from '@megadulces/contracts';
import type { CaducidadEnCarga, EtiquetasParaLaPc, PorEtiquetarEnCarga } from '@megadulces/contracts';
import { esNumeroDeCaja } from '@megadulces/contracts/http/codigo-de-barras';
import type { Knex } from 'knex';
import type { KdiiFila } from '../shared/kdii-codigo';
import { kdiiPorCodigo } from '../shared/kdii-lectura';
import { factorDeLaLectura, renglonQueRecibe, type LecturaConFactor, type RenglonEmbarcado } from './escaneo-con-factor';
import { UX_LECTURAS_CLIENT_UUID, conLlave, esChoqueDe } from './receiving-idempotency';
import { acomodarCarga, crucesDeCarga, diferenciasDeCarga, valeLlego, type LecturaDeCarga, type RenglonContado, type ValeDeCarga } from './receiving-load';
import { ReceivingSessionService, type FilaEmbarque } from './receiving-session.service';
import { parseTransferRef, transferRef, transferVisible, type TransferKey } from './receiving-transfer';
import {
  abrirRenglonSobrante,
  insertarLectura,
  planDe,
  recalcularRenglon,
  renglonesDeEmbarques,
  guardarLoEscrito,
  type ContextoDeLectura,
  type FilaLectura,
  type PlanDeLectura,
} from './receiving-transfer-scan';
import { ReceivingBoxesService, cajaPorEtiqueta, mesPasado, type CajaLeida } from './receiving-boxes.service';
import { RecepcionEtiquetasGateway } from './recepcion-etiquetas.gateway';

/**
 * `[PQ.190]` R1 — **La carga de traspaso: contar junto lo que bajó junto** (anexo T §10.9, DT23–DT26).
 *
 * Una carga son los vales `erp_transfer` abiertos del mismo origen y el mismo destino. No es una tabla: la identifican
 * sus vales, que el equipo manda en cada llamada y aquí se vuelven a comprobar (que existan, que sean de un mismo origen
 * y destino y que el destino esté en el alcance de quien cuenta).
 *
 *  1. `abrir` — un vale por embarque que viene en el camión (DT29: los elige quien recibe), todos o ninguno.
 *  2. `leer` / `deshacer` / `recontar` — a ciegas (DT11): la respuesta dice qué se leyó y cuánto suma, nunca cuánto venía
 *     ni que sobra. La lectura queda en un vale provisional.
 *  3. `terminar` — dice de qué embarque es cada caja (`receiving-load.ts`), mueve lo que haga falta y destapa las
 *     diferencias con su `revision`. Quién y cuándo las vio por primera vez queda escrito en cada vale que llegó.
 *  4. `cerrar` — un cierre por vale que llegó, sólo si la revisión sigue siendo ésa. El que no llegó queda pendiente.
 *
 * **Candados:** contar toma los vales en modo compartido (dos personas cuentan a la vez) y terminar o cerrar, en
 * exclusivo: esperan a que entren las lecturas en vuelo y ninguna se cuela en medio. La pantalla del Andén toma los mismos
 * (`setLine` compartido; cerrar y cancelar, exclusivo). Siempre vale → renglón → lectura, y por id, para no trabarse.
 *
 * **Lo recibido antes a mano** en esos vales entra como lectura (`guardarLoEscrito`), fija en su vale.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** La carga más grande medida trae 23 embarques. */
const MAX_VALES = 60;
/** Más que esto no son «varias iguales»: es un código de barras que el lector escribió en la casilla de cantidad. */
const MAX_IGUALES = 9_999;
const MAX_A_MANO = 999_999;
/** DT26: queda escrito en el vale, a nombre de quien recibió. */
const MOTIVO_SIN_FECHAS = 'Traspaso: las fechas se capturan después, en «Por fechar» (DT26)';

type Alcance = Awaited<ReturnType<ScopeService['current']>>;

interface Almacen {
  id: string;
  code: string;
  name: string;
}

interface Vale {
  id: string;
  folio: string;
  status: string;
  ref: string;
  llave: TransferKey;
  /** Alguien ya vio lo embarcado de este vale («Terminé de contar»). */
  destapado: boolean;
}

interface Carga {
  /** Del más viejo al más nuevo. */
  vales: Vale[];
  origen: string;
  almacen: Almacen;
}

interface Renglon {
  id: string;
  session_id: string;
  expected_sku: string | null;
  expected_name: string | null;
  expected_qty: string;
  received_qty: string;
  product_id: string | null;
}

interface ValeAbierto {
  id: string;
  source_ref: string;
  contado: boolean;
  dia: string;
  origen_nombre: string | null;
}

type FilaDeCarga = FilaLectura & {
  session_id: string; client_uuid: string | null; part: number; created_by: string | null; nombre: string | null;
  /** `[PQ.199]` La caja de la etiqueta leída, si fue por etiqueta. */
  box_numero?: string | null; box_consecutivo?: number | string | null; box_caducidad?: string | null;
};

/** Una lectura entera, aunque esté en varias filas. */
interface LecturaJunta {
  id: string;
  filas: FilaDeCarga[];
  unidades: number;
}

interface Leido {
  codigo: string;
  qty: number;
  lineQty: number | null;
  lineUnit: string;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
/** `[PQ.199]` La caja de la lectura, junto a la lectura. La fecha como texto: sin corrimiento de zona. */
const columnasDeCaja = (trx: Knex.Transaction): Array<string | Knex.Raw> => [
  trx.raw('b.numero::text as box_numero'),
  'b.consecutivo as box_consecutivo',
  trx.raw("to_char(b.caducidad, 'YYYY-MM-DD') as box_caducidad"),
];
const igual = (s: string | null | undefined): string => String(s ?? '').trim().toUpperCase();
const porAntiguedad = (a: TransferKey, b: TransferKey): number => a.serie - b.serie || a.folio.localeCompare(b.folio);
/** Espera recibirse: Kepler no lo ha recibido y sigue dentro de la ventana del Andén. */
const porRecibir = (e: FilaEmbarque): boolean => !e.recibido_kepler && transferVisible({ fecha: e.fecha, hoy: e.hoy, recibidoKepler: null });
const origenDe = (ref: string): string | undefined => parseTransferRef(ref)?.origen;
/**
 * Los vales de una carga ya empezada: los que tienen algo contado y los que se abrieron el mismo día que ellos. Quien llega
 * a ayudar se suma a ésos, sin abrir lo que el primero dejó fuera. Un vale abierto que nadie contó no empieza una carga.
 */
const empezados = (vales: ValeAbierto[]): Set<string> => {
  const dias = new Set(vales.filter((v) => v.contado).map((v) => v.dia));
  return new Set(vales.filter((v) => v.contado || dias.has(v.dia)).map((v) => v.source_ref));
};
const embarqueDe = (v: Vale): EmbarqueDeCarga => ({ session_id: v.id, folio: v.folio, shipment: v.llave.folio });

@Injectable()
export class ReceivingLoadService {
  private readonly logger = new Logger(ReceivingLoadService.name);

  /** `[PQ.199]` La pieza de caja, compartida con la recepción contra la OC: numera, etiqueta y reimprime. */
  private readonly cajas: ReceivingBoxesService;

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly sessions: ReceivingSessionService,
    private readonly scope: ScopeService,
    @Optional() cajas?: ReceivingBoxesService,
    /** `[PQ.199]` El canal a la PC del andén (DR16). Sin él las etiquetas sólo van en la respuesta. */
    @Optional() private readonly aLaPc?: RecepcionEtiquetasGateway,
  ) {
    this.cajas = cajas ?? new ReceivingBoxesService(tk, tenantCtx, scope);
  }

  /** Las cargas que esperan recibirse en una sucursal, la más vieja primero. Sin importes, productos ni cantidades (DT11). */
  async pendientes(sucursal: string): Promise<CargasPorRecibirResponse> {
    const alcance = await this.scope.current();
    return this.tk.run(async (trx): Promise<CargasPorRecibirResponse> => {
      const almacen = await this.almacen(trx, sucursal, alcance);
      const embarques = (await this.sessions.embarques(trx, { ventana: true })).filter((e) => e.warehouse_id === almacen.id && porRecibir(e));
      const porRef = new Map(embarques.map((e) => [transferRef(e), e]));

      const cargas = new Map<string, CargaPorRecibir>();
      const sumar = (origen: string, nombre: string | null, desde: string, contando: boolean): void => {
        const c = cargas.get(origen) ?? { origin: origen, origin_name: nombre ?? origen, since: desde, counting: false };
        if (nombre && c.origin_name === origen) c.origin_name = nombre;
        if (desde < c.since) c.since = desde;
        c.counting ||= contando;
        cargas.set(origen, c);
      };
      for (const e of embarques) if (!e.abierto) sumar(e.origen, e.origen_nombre, e.fecha, false);
      for (const v of await this.valesAbiertos(trx, almacen.id)) {
        const e = porRef.get(v.source_ref);
        const llave = parseTransferRef(v.source_ref);
        if (llave && (e || v.contado)) sumar(llave.origen, e?.origen_nombre ?? v.origen_nombre, e?.fecha ?? v.dia, v.contado);
      }
      return {
        warehouse_code: almacen.code,
        warehouse_name: almacen.name,
        by_load: await this.esPiloto(trx, almacen),
        loads: [...cargas.values()].sort((a, b) => a.since.localeCompare(b.since) || a.origin_name.localeCompare(b.origin_name, 'es')),
      };
    });
  }

  /** Los embarques de un origen que esperan recibirse, para elegir cuáles vienen en el camión (DT29). Folio y día (DT11). */
  async embarquesPorRecibir(sucursal: string, origin: string): Promise<EmbarquesPorRecibirResponse> {
    const origen = this.origenValido(origin);
    const alcance = await this.scope.current();
    return this.tk.run(async (trx): Promise<EmbarquesPorRecibirResponse> => {
      const almacen = await this.almacen(trx, sucursal, alcance);
      const embarques = (await this.sessions.embarques(trx, { ventana: true })).filter(
        (e) => e.warehouse_id === almacen.id && e.origen === origen && porRecibir(e),
      );
      const abiertos = (await this.valesAbiertos(trx, almacen.id)).filter((v) => origenDe(v.source_ref) === origen);
      const enConteo = empezados(abiertos);
      // Sin vale, o con uno abierto: el que ya se cerró en la Suite no se vuelve a ofrecer.
      const conVale = new Set(abiertos.map((v) => v.source_ref));
      const dia = new Map(embarques.filter((e) => !e.abierto || conVale.has(transferRef(e))).map((e) => [transferRef(e), e.fecha]));
      for (const v of abiertos) if (v.contado && !dia.has(v.source_ref)) dia.set(v.source_ref, v.dia);
      return {
        warehouse_code: almacen.code,
        warehouse_name: almacen.name,
        origin: origen,
        origin_name: embarques.find((e) => e.origen_nombre)?.origen_nombre ?? abiertos[0]?.origen_nombre ?? origen,
        shipments: [...dia]
          .flatMap(([ref, day]) => {
            const llave = parseTransferRef(ref);
            return llave ? [{ llave, fila: { ref, shipment: llave.folio, day, counting: enConteo.has(ref) } satisfies EmbarquePorRecibir }] : [];
          })
          .sort((a, b) => a.fila.day.localeCompare(b.fila.day) || porAntiguedad(a.llave, b.llave))
          .map((x) => x.fila),
      };
    });
  }

  /**
   * Abre la carga: un vale por embarque de los que vienen en el camión (sin `shipments`, todos los pendientes de ese
   * origen), y los que ya estaban abiertos. Repetirlo, o abrirla dos personas a la vez, da los mismos vales. Un vale abierto
   * que nadie contó y cuyo embarque ya salió de la ventana queda fuera: está abandonado y ensuciaría la carga de hoy.
   */
  async abrir(dto: AbrirCargaRequest): Promise<CargaAbierta> {
    const origen = this.origenValido(dto?.origin);
    const elegidos = this.elegidos(dto?.shipments, origen);
    const vienen = (ref: string): boolean => !elegidos || elegidos.has(ref);
    const alcance = await this.scope.current();
    return this.tk.run(async (trx): Promise<CargaAbierta> => {
      const almacen = await this.almacen(trx, dto?.warehouse);
      this.exigirAlcance(alcance, almacen);
      await this.sessions.candadoDeTraspaso(trx, origen);
      const embarques = (await this.sessions.embarques(trx, { ventana: true })).filter(
        (e) => e.warehouse_id === almacen.id && e.origen === origen && porRecibir(e) && vienen(transferRef(e)),
      );
      await this.sessions.abrirValesDeTraspaso(trx, embarques.filter((e) => !e.abierto).sort(porAntiguedad));

      const vigentes = new Set(embarques.map((e) => transferRef(e)));
      const abiertos = (await this.valesAbiertos(trx, almacen.id)).filter(
        (v) => origenDe(v.source_ref) === origen && vienen(v.source_ref) && (v.contado || vigentes.has(v.source_ref)),
      );
      // Se eligió en una lista que ya cambió: no se abre a medias, se dice cuál y se vuelve a elegir.
      const sinVale = [...(elegidos ?? [])].find((ref) => !abiertos.some((v) => v.source_ref === ref));
      if (sinVale)
        throw new ConflictException({
          statusCode: 409,
          error: 'embarque_no_pendiente',
          message: `El embarque ${parseTransferRef(sinVale)?.folio} ya no está por recibir. Vuelve a elegir los que vienen.`,
        });
      if (!abiertos.length) throw new NotFoundException('No hay embarques de ese origen por recibir');
      const carga = await this.carga(trx, abiertos.map((v) => v.id), alcance, 'compartido');
      await this.recogerLoEscrito(trx, carga, await this.renglones(trx, carga));
      return {
        session_ids: carga.vales.map((v) => v.id),
        warehouse_code: almacen.code,
        warehouse_name: almacen.name,
        origin: origen,
        origin_name: embarques.find((e) => e.origen_nombre)?.origen_nombre ?? abiertos[0].origen_nombre ?? origen,
        ...(await this.conteo(trx, carga)),
      };
    });
  }

  /** Una lectura de la carga. Lanza sin escribir cuando no suma: código desconocido, ambiguo o que pide la cantidad a mano. */
  async leer(dto: LeerEnCargaRequest): Promise<LecturaEnCarga> {
    const codigo = String(dto?.barcode ?? '').trim();
    if (!codigo || codigo.length > 64) throw new BadRequestException('Falta el código leído');
    const qty = dto.qty == null ? 1 : Number(dto.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_IGUALES) throw new BadRequestException(`qty debe ser un entero de 1 a ${MAX_IGUALES}`);
    const lineQty = dto.line_qty == null ? null : r3(Number(dto.line_qty));
    if (lineQty != null && !(lineQty > 0 && lineQty <= MAX_A_MANO)) throw new BadRequestException(`line_qty debe ser mayor que 0 y hasta ${MAX_A_MANO}`);
    const lineUnit = igual(dto.line_unit);
    if (lineQty != null && !lineUnit) throw new BadRequestException('line_qty va con line_unit: la unidad que pidió contar_a_mano');
    if (!conLlave(dto.client_uuid)) throw new BadRequestException('Falta client_uuid, la llave de la lectura');
    const llave = dto.client_uuid;
    const alcance = await this.scope.current();
    try {
      return await this.tk.run((trx) => this.leerEnTx(trx, dto.session_ids, alcance, llave, { codigo, qty, lineQty, lineUnit }));
    } catch (e) {
      // Dos envíos de la MISMA lectura a la vez: al segundo se le contesta con la del primero, sin sumar otra vez (ley 6).
      if (!esChoqueDe(e, UX_LECTURAS_CLIENT_UUID)) throw e;
      const ya = await this.tk.run((trx) => this.lecturaDeLlave(trx, dto.session_ids, llave));
      if (ya) return { ...ya.lectura, repeated: true };
      throw new ConflictException('Esa lectura ya se guardó en otra carga');
    }
  }

  /** Deshace una lectura entera (DT24), aunque esté en varios embarques. Repetirlo no falla. */
  async deshacer(dto: DeshacerEnCargaRequest): Promise<LecturaEnCarga> {
    if (!conLlave(dto?.client_uuid)) throw new BadRequestException('Falta client_uuid, la llave de la lectura');
    const alcance = await this.scope.current();
    return this.tk.run(async (trx): Promise<LecturaEnCarga> => {
      const carga = await this.carga(trx, dto.session_ids, alcance, 'compartido', true);
      const l = await this.lecturaDeLlave(trx, carga.vales.map((v) => v.id), dto.client_uuid);
      if (!l) throw new NotFoundException('Esa lectura no es de esta carga');
      if (l.undone) return { ...l.lectura, repeated: true };
      this.exigirAbiertos(carga);
      const n = await this.deshacerFilas(trx, carga, (q) => q.where('s.client_uuid', dto.client_uuid));
      return { ...l.lectura, repeated: n === 0 };
    });
  }

  /** Borra lo contado de un producto para contarlo de cero (DT25). Las lecturas quedan marcadas, no se borran. */
  async recontar(dto: RecontarEnCargaRequest): Promise<ConteoDeCarga> {
    const sku = igual(dto?.sku);
    if (!sku) throw new BadRequestException('Falta el producto que se recuenta');
    const alcance = await this.scope.current();
    return this.tk.run(async (trx): Promise<ConteoDeCarga> => {
      const carga = await this.carga(trx, dto.session_ids, alcance, 'compartido');
      await this.recogerLoEscrito(trx, carga, await this.renglones(trx, carga, sku));
      await this.deshacerFilas(trx, carga, (q) => q.whereRaw('upper(btrim(s.sku)) = ?', [sku]));
      return this.conteo(trx, carga);
    });
  }

  /** Lo contado hasta ahora, sin lo esperado. */
  async contado(dto: CargaRequest): Promise<ConteoDeCarga> {
    const alcance = await this.scope.current();
    return this.tk.run(async (trx): Promise<ConteoDeCarga> => this.conteo(trx, await this.carga(trx, dto?.session_ids, alcance, null)));
  }

  /** «Terminé de contar»: dice de qué embarque es cada caja y destapa las diferencias. Repetirlo sin contar más no cambia nada. */
  async terminar(dto: CargaRequest): Promise<ResultadoDeCarga> {
    const alcance = await this.scope.current();
    return this.tk.run(async (trx): Promise<ResultadoDeCarga> => {
      const carga = await this.carga(trx, dto?.session_ids, alcance, 'exclusivo');
      await this.acomodar(trx, carga);
      const r = await this.resultado(trx, carga);
      // Sólo la primera vez y sólo los que llegaron: de los demás no se enseñó nada.
      await trx('commercial.receiving_sessions').whereIn('id', r.arrived.map((e) => e.session_id)).whereNull('expected_revealed_at')
        .update({ expected_revealed_at: trx.fn.now(), expected_revealed_by: this.tenantCtx.get()?.userId || null });
      return r;
    });
  }

  /**
   * Cierra los vales que llegaron, uno por uno: si uno falla, los demás quedan cerrados y se dice cuál no y por qué.
   * Repetirlo termina lo que faltó. No cierra nada si alguien contó después de ver las diferencias.
   */
  async cerrar(dto: CerrarCargaRequest): Promise<CierreDeCarga> {
    const revision = String(dto?.revision ?? '');
    const alcance = await this.scope.current();
    const hoy = diaMxDeInstante(new Date());
    if (!hoy) throw new Error('[PQ.199] no se pudo calcular el día de hoy en la Ciudad de México');
    const { ids, res, motivo, destino, etiqueta } = await this.tk.run(async (trx) => {
      const carga = await this.carga(trx, dto?.session_ids, alcance, null, true);
      const visto = await this.resultado(trx, carga);
      if (visto.revision !== revision) throw this.conteoCambio();
      return {
        ids: carga.vales.map((v) => v.id), res: visto, destino: carga.almacen.code, etiqueta: await this.etiquetaAlCerrar(trx, carga.almacen),
        motivo: (await this.esPiloto(trx, carga.almacen)) ? MOTIVO_SIN_FECHAS : null,
      };
    });
    // `[PQ.199]` DT41: lo que llegó en cajas sin etiqueta no cierra sin su caducidad. Se revisa antes de cerrar nada.
    const caducidades = caducidadesPedidas(dto?.expiries, res.to_label ?? [], hoy);
    const etiquetas: EtiquetasParaLaPc[] = [];

    const out: CierreDeCarga = {
      closed: [],
      failed: [],
      not_arrived: res.not_arrived,
      to_report: res.differences.filter((d) => d.kind === 'sobrante'),
      claimed: 0,
      not_stocked: [],
    };
    for (const emb of res.arrived) {
      try {
        await this.tk.run(async (trx): Promise<void> => {
          const ahora = await this.carga(trx, ids, alcance, 'exclusivo', true);
          if (ahora.vales.find((v) => v.id === emb.session_id)?.status === 'closed') return;
          if ((await this.revision(trx, ids)) !== revision) throw this.conteoCambio();
          await this.sessions.cerrarEnTx(trx, emb.session_id, motivo);
          // En el mismo acto que el cierre: un vale cerrado nunca queda sin las etiquetas de sus cajas (ley 6).
          if (etiqueta) etiquetas.push(...(await this.etiquetarVale(trx, emb.session_id, emb.folio, destino, caducidades, hoy)));
        });
        out.closed.push(emb);
      } catch (e) {
        if (!(e instanceof HttpException)) this.logger.error(`Vale ${emb.folio}: no cerró — ${e instanceof Error ? e.stack : String(e)}`);
        out.failed.push({ ...emb, reason: e instanceof HttpException ? e.message : 'No se pudo cerrar. Vuelve a intentarlo.' });
      }
    }
    // Un vale que ya estaba cerrado (un reintento) devuelve sus mismas etiquetas: la llave no deja numerar otras.
    const yaCerrados = etiqueta ? out.closed.filter((e) => !etiquetas.some((x) => x.request_key.startsWith(`pq199:${e.session_id}:`))) : [];
    for (const e of yaCerrados) {
      try {
        etiquetas.push(...(await this.tk.run((trx) => this.etiquetarVale(trx, e.session_id, e.folio, destino, caducidades, hoy))));
      } catch (err) {
        this.logger.warn(`[PQ.199] vale ${e.folio}: no se pudieron volver a leer sus etiquetas — ${(err as Error).message}`);
      }
    }
    const pcs = await this.mandarALaPc(etiquetas);
    return { ...out, ...(await this.loQueQuedo(out.closed.map((e) => e.session_id))), labels: etiquetas, pcs_printing: pcs };
  }

  /**
   * `[PQ.199]` Las cajas de un vale que se contaron por el código de su producto se numeran y se etiquetan, una vez en su
   * vida (DT41): en la sucursal que recibe, con la caducidad que se dio y el embarque en la etiqueta. La llave
   * `pq199:<vale>:<clave>` hace que repetirlo devuelva las mismas cajas.
   */
  private async etiquetarVale(
    trx: Knex.Transaction, sessionId: string, embarque: string, destino: string, caducidades: Map<string, string | null>, hoy: string,
  ): Promise<EtiquetasParaLaPc[]> {
    const porProducto: Array<{ sku: string; cajas: string }> = await trx('commercial.receiving_scans')
      .where({ session_id: sessionId, peldano: 'tres' }).whereNull('undone_at').whereNull('box_id')
      .groupBy('sku').orderBy('sku').select('sku').sum('qty_units as cajas');
    const out: EtiquetasParaLaPc[] = [];
    for (const p of porProducto) {
      const n = Math.floor(Number(p.cajas));
      if (n < 1) continue;
      const sku = igual(p.sku);
      const llave = llaveDeEtiquetasDeCarga(sessionId, sku);
      // Ya etiquetado (un reintento): se pide lo mismo que se registró, y la llave devuelve esas mismas cajas.
      const previas: Array<{ consecutivo: number; caducidad: string | null }> = await trx('commercial.receiving_boxes')
        .where({ tenant_id: this.tenantCtx.requireTenantId(), request_key: llave }).orderBy('consecutivo')
        .select('consecutivo', trx.raw("to_char(caducidad, 'YYYY-MM-DD') AS caducidad"));
      const caducidad = caducidades.has(sku) ? (caducidades.get(sku) ?? null) : null;
      const r = await this.cajas.registrarEn(trx, {
        tenantId: this.tenantCtx.requireTenantId(), quien: this.tenantCtx.get()?.username ?? null, dia: hoy,
        sucursal: destino, sku: p.sku.trim(), llave,
        pedidas: previas.length
          ? previas.map((x) => ({ consecutivo: Number(x.consecutivo), caducidad: x.caducidad ?? null }))
          : Array.from({ length: n }, (_, i) => ({ consecutivo: i + 1, caducidad })),
        oc_folio: null, vale_folio: embarque, receiving_session_id: sessionId, scan_line_id: null,
      });
      out.push({ request_key: llave, nombre: r.cajas[0]?.nombre || sku, etiquetas: r.etiquetas });
    }
    return out;
  }

  /**
   * `[PQ.199]` Las cajas de la carga: cuántas se contaron por su etiqueta y, si la sucursal etiqueta al cerrar (interruptor
   * `etiqueta_traspaso`, ley 15), cuáles llegaron sin etiqueta y la piden. Apagado, no se pide nada: se cierra como siempre.
   */
  private async cajasDeLaCarga(
    trx: Knex.Transaction, carga: Carga, vivas: FilaDeCarga[],
  ): Promise<{ to_label: PorEtiquetarEnCarga[]; labeled_boxes: number }> {
    const r = lasCajas(vivas, await this.llavesEtiquetadas(trx, carga.vales.map((v) => v.id)));
    return (await this.etiquetaAlCerrar(trx, carga.almacen)) ? r : { to_label: [], labeled_boxes: r.labeled_boxes };
  }

  /** `[PQ.199]` ¿La sucursal que recibe etiqueta al cerrar las cajas que llegaron sin etiqueta? Sin renglón, no (falla cerrada). */
  private async etiquetaAlCerrar(trx: Knex.Transaction, w: Almacen): Promise<boolean> {
    const fila = await trx('commercial.warehouses as w')
      .join('commercial.kepler_push_switch as k', function () {
        this.on('k.tenant_id', '=', 'w.tenant_id').andOn('k.sucursal', '=', trx.raw(`COALESCE(NULLIF(btrim(w.kepler_code), ''), w.code)`));
      })
      .where({ 'w.id': w.id, 'k.tipo': TIPO_ETIQUETA_AL_CERRAR, 'k.encendida': true })
      .first('k.sucursal');
    return !!fila;
  }

  /** `[PQ.199]` Las llaves de etiquetas que ya se registraron para estos vales (`pq199:<vale>:<clave>`). */
  private async llavesEtiquetadas(trx: Knex.Transaction, ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const filas: Array<{ k: string }> = await trx('commercial.receiving_boxes')
      .whereIn('receiving_session_id', ids).whereNotNull('request_key').where('request_key', 'like', 'pq199:%')
      .distinct('request_key as k');
    return new Set(filas.map((f) => f.k));
  }

  /** `[PQ.199]` Las etiquetas, a las PC del andén de quien cerró (DR16). Devuelve cuántas PC las recibieron. */
  private async mandarALaPc(etiquetas: EtiquetasParaLaPc[]): Promise<number> {
    if (!this.aLaPc || !etiquetas.length) return 0;
    const tenantId = this.tenantCtx.requireTenantId();
    const yo = this.tenantCtx.get()?.username ?? null;
    let pcs = 0;
    for (const e of etiquetas) pcs = Math.max(pcs, await this.aLaPc.enviar(tenantId, yo, e));
    return pcs;
  }

  /** Qué dejó el cierre, leído de lo guardado y no de lo que se iba a hacer: en un reintento también cuenta lo del anterior. */
  private async loQueQuedo(ids: string[]): Promise<Pick<CierreDeCarga, 'claimed' | 'not_stocked'>> {
    if (!ids.length) return { claimed: 0, not_stocked: [] };
    return this.tk.run(async (trx) => {
      const n = await trx('commercial.receiving_claims').whereIn('session_id', ids).where({ kind: 'faltante' }).count({ n: '*' }).first();
      const fuera: Array<{ sku: string; name: string | null }> = await trx('commercial.receiving_lines').whereIn('session_id', ids)
        .whereNull('product_id').where('received_qty', '>', 0)
        .groupBy('expected_sku').orderBy('expected_sku').select('expected_sku as sku').max('expected_name as name');
      return { claimed: Number(n?.n ?? 0), not_stocked: fuera };
    });
  }

  // ── La carga y su alcance ────────────────────────────────────────────────────────────────────────────────────────

  private conteoCambio(): ConflictException {
    return new ConflictException({
      statusCode: 409,
      error: 'conteo_cambio',
      message: 'Alguien contó algo después de que viste las diferencias. Vuelve a terminar el conteo para revisarlas.',
    });
  }

  private origenValido(origin: string | undefined): string {
    const origen = String(origin ?? '').trim();
    if (!/^\d{2}$/.test(origen)) throw new BadRequestException('origin debe ser la sucursal que embarcó (2 dígitos)');
    return origen;
  }

  /** Los embarques que vienen en el camión, o `null` si no se dijo cuáles. */
  private elegidos(shipments: string[] | undefined, origen: string): Set<string> | null {
    if (shipments == null) return null;
    if (!Array.isArray(shipments) || !shipments.length || shipments.length > MAX_VALES)
      throw new BadRequestException(`shipments: de 1 a ${MAX_VALES} embarques`);
    const refs = shipments.map((s) => {
      const llave = parseTransferRef(s);
      if (llave?.origen !== origen) throw new BadRequestException('shipments: cada uno es el `ref` de un embarque de ese origen');
      return transferRef(llave);
    });
    return new Set(refs);
  }

  /** La sucursal que recibe; con `alcance`, sólo si quien pregunta la alcanza. */
  private async almacen(trx: Knex.Transaction, sucursal: string | undefined, alcance?: Alcance): Promise<Almacen> {
    const code = String(sucursal ?? '').trim();
    if (!/^\d{2}$/.test(code)) throw new BadRequestException('Falta la sucursal que recibe (2 dígitos)');
    const w: Almacen | undefined = await trx('commercial.warehouses').where({ code }).whereNull('deleted_at').first('id', 'code', 'name');
    if (!w) throw new NotFoundException('No conozco esa sucursal');
    if (alcance && !this.scope.canRead(alcance, 'warehouse', w.code)) throw new ForbiddenException('Esa sucursal no está en tu alcance');
    return w;
  }

  private exigirAlcance(alcance: Alcance, w: Almacen): void {
    if (!this.scope.canWrite(alcance, 'warehouse', w.code)) throw new ForbiddenException('Esa sucursal no está en tu alcance');
  }

  /** Los vales de traspaso abiertos en un almacén, con si ya tienen algo recibido (leído o escrito a mano). */
  private async valesAbiertos(trx: Knex.Transaction, almacenId: string): Promise<ValeAbierto[]> {
    const { rows } = await trx.raw(
      `SELECT s.id, s.source_ref, to_char(s.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS dia,
              (SELECT w.name FROM commercial.warehouses w
                WHERE w.tenant_id = s.tenant_id AND w.code = split_part(s.source_ref, '/', 2) AND w.deleted_at IS NULL LIMIT 1) AS origen_nombre,
              EXISTS (SELECT 1 FROM commercial.receiving_lines l WHERE l.session_id = s.id AND l.received_qty > 0) AS contado
         FROM commercial.receiving_sessions s
        WHERE s.tenant_id = public.current_tenant_id() AND s.warehouse_id = ? AND s.source_kind = 'erp_transfer' AND s.status = 'open'
        ORDER BY s.id`,
      [almacenId],
    );
    return rows;
  }

  /** Los vales que mandó el equipo, comprobados y del más viejo al más nuevo. */
  private async carga(
    trx: Knex.Transaction, ids: string[] | undefined, alcance: Alcance, candado: 'compartido' | 'exclusivo' | null, conCerrados = false,
  ): Promise<Carga> {
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_VALES || ids.some((i) => !UUID.test(String(i))))
      throw new BadRequestException(`session_ids: de 1 a ${MAX_VALES} vales`);
    const unicos = [...new Set(ids.map((i) => i.toLowerCase()))];
    const q = trx('commercial.receiving_sessions').whereIn('id', unicos).orderBy('id')
      .select('id', 'folio', 'status', 'source_kind', 'source_ref', 'warehouse_id', 'expected_revealed_at');
    if (candado === 'compartido') q.forShare();
    if (candado === 'exclusivo') q.forUpdate();
    const filas: Array<{
      id: string; folio: string; status: string; source_kind: string; source_ref: string | null; warehouse_id: string; expected_revealed_at: Date | null;
    }> = await q;
    if (filas.length !== unicos.length) throw new NotFoundException('Uno de los vales de la carga no existe');

    const vales = filas.map((f): Vale => {
      const llave = f.source_kind === 'erp_transfer' ? parseTransferRef(f.source_ref) : null;
      if (!llave) throw new BadRequestException(`El vale ${f.folio} no es de un traspaso`);
      return { id: f.id, folio: f.folio, status: f.status, ref: transferRef(llave), llave, destapado: f.expected_revealed_at != null };
    });
    if (new Set(filas.map((f) => f.warehouse_id)).size !== 1 || new Set(vales.map((v) => v.llave.origen)).size !== 1)
      throw new BadRequestException('Los vales de una carga son del mismo origen y del mismo destino');
    const almacen: Almacen = await trx('commercial.warehouses').where({ id: filas[0].warehouse_id }).first('id', 'code', 'name');
    this.exigirAlcance(alcance, almacen);
    const carga: Carga = { vales: vales.sort((a, b) => porAntiguedad(a.llave, b.llave)), origen: vales[0].llave.origen, almacen };
    this.exigirAbiertos(carga, conCerrados);
    return carga;
  }

  private exigirAbiertos(carga: Carga, conCerrados = false): void {
    const fuera = carga.vales.find((v) => v.status !== 'open' && !(conCerrados && v.status === 'closed'));
    if (fuera)
      throw new ConflictException({
        statusCode: 409,
        error: 'carga_cerrada',
        message: `El vale ${fuera.folio} ya no está abierto. Vuelve a abrir la carga.`,
      });
  }

  /** El piloto: aquí los traspasos se reciben por carga y DT26 deja cerrar sin fechas. */
  private async esPiloto(trx: Knex.Transaction, w: Almacen): Promise<boolean> {
    return (await this.sessions.recibenPorCarga(trx)).has(w.id);
  }

  // ── Contar ───────────────────────────────────────────────────────────────────────────────────────────────────────

  private async leerEnTx(trx: Knex.Transaction, ids: string[], alcance: Alcance, llave: string, p: Leido): Promise<LecturaEnCarga> {
    // La llave, antes que el estado: si la respuesta se perdió y alguien cerró la carga, esa caja SÍ se contó.
    const carga = await this.carga(trx, ids, alcance, 'compartido', true);
    const ya = await this.lecturaDeLlave(trx, carga.vales.map((v) => v.id), llave);
    if (ya) return { ...ya.lectura, repeated: true };
    this.exigirAbiertos(carga);

    const ctx = this.sessions.contextoDeLectura(trx);
    // `[PQ.199]` DT40: la etiqueta de una caja se cuenta como ESA caja. Se resuelve como su producto en caja (`C`+clave),
    // con la misma regla de factor que cualquier caja, y la lectura guarda cuál fue.
    const caja = await this.cajaDeLaEtiqueta(trx, carga, p);
    const leido: Leido = caja ? { ...p, codigo: `C${caja.sku.trim()}` } : p;
    const embarcado = await renglonesDeEmbarques(trx, ctx.tenantId, carga.vales.map((v) => v.llave));
    const filas = await kdiiPorCodigo(trx, carga.origen, leido.codigo);
    const opciones = this.dondeCabe(carga, embarcado, filas, leido);
    const sku = opciones[0].plan.sku;

    // Provisional: el más viejo donde quepa una entera. Cuál es su embarque se decide al terminar, con todo contado.
    const renglones = await this.renglones(trx, carga, sku);
    await this.recogerLoEscrito(trx, carga, renglones);
    const falta = (r: Renglon): number => Number(r.expected_qty) - Number(r.received_qty);
    const o = opciones.find((x) => renglones.some((r) => r.session_id === x.vale.id && falta(r) >= x.plan.factor)) ?? opciones[0];
    const productId = renglones.find((r) => r.product_id)?.product_id ?? (await ctx.productoDe(sku));
    const nombre = filas.find((f) => f.sku.trim() === sku)?.nombre ?? null;
    const lineId =
      renglonQueRecibe(renglones.filter((r) => r.session_id === o.vale.id)) ??
      (await abrirRenglonSobrante(trx, o.vale.id, { sku, nombre, productId }));
    await insertarLectura(trx, {
      sesionId: o.vale.id, lineId, codigo: leido.codigo, plan: o.plan, clientUuid: llave, userId: ctx.userId, cajaId: caja?.id ?? null,
    });
    await recalcularRenglon(trx, lineId, ctx, { product_id: productId, barcode_scanned: p.codigo });
    const hecha = await this.lecturaDeLlave(trx, [o.vale.id], llave);
    if (!hecha) throw new Error('la lectura no quedó guardada');
    return hecha.lectura;
  }

  /**
   * `[PQ.199]` La caja de una etiqueta de la Suite, si lo leído es una (DT40). Se cuenta sólo si está vigente, en la sucursal
   * que embarca y sin otra lectura viva; cada caja tiene su número, así que «Varias iguales» no aplica. `null`: lo leído es
   * un código de producto.
   */
  private async cajaDeLaEtiqueta(trx: Knex.Transaction, carga: Carga, p: Leido): Promise<CajaLeida | null> {
    const caja = await cajaPorEtiqueta(trx, p.codigo);
    if (!caja) {
      if (!esNumeroDeCaja(p.codigo)) return null;
      throw new NotFoundException({
        statusCode: 404, error: 'caja_desconocida', numero: p.codigo,
        message: `La caja ${p.codigo} no está registrada en la Suite.`,
      });
    }
    const cual = `La caja ${caja.consecutivo} de ${caja.nombre || caja.sku}`;
    const rechazo = (error: string, message: string): ConflictException =>
      new ConflictException({ statusCode: 409, error, numero: caja.numero, sku: caja.sku, name: caja.nombre, message });
    if (caja.estado === 'anulada') throw rechazo('caja_anulada', `${cual} está anulada: su etiqueta ya no vale.`);
    if (caja.contada) throw rechazo('caja_ya_contada', `${cual} ya se contó.`);
    if (igual(caja.sucursal_actual) !== igual(carga.origen)) {
      const donde = warehouseName(caja.sucursal_actual) || caja.sucursal_actual;
      throw rechazo('caja_de_otra_sucursal', `${cual} está en ${donde}, no en ${warehouseName(carga.origen) || carga.origen}.`);
    }
    if (p.qty !== 1) {
      throw new BadRequestException({
        statusCode: 400, error: 'caja_una_por_una', numero: caja.numero,
        message: 'Cada caja tiene su número: escanéalas una por una.',
      });
    }
    return caja;
  }

  /**
   * En qué vales puede quedar la lectura, del más viejo al más nuevo, con lo que suma en cada uno. El código se resuelve
   * contra TODA la carga (si dos productos lo comparten y vienen los dos, no se adivina) y el factor, contra cada embarque.
   */
  private dondeCabe(carga: Carga, embarcado: Map<string, RenglonEmbarcado[]>, filas: KdiiFila[], p: Leido): Array<{ vale: Vale; plan: PlanDeLectura }> {
    const pedido = { barcode: p.codigo, qty: p.qty, lineQty: p.lineQty };
    const r = factorDeLaLectura(p.codigo, filas, carga.vales.flatMap((v) => embarcado.get(v.ref) ?? []));
    let porVale: Array<{ vale: Vale; r: LecturaConFactor }> = [{ vale: carga.vales[0], r }];
    if (r.tipo === 'suma' || r.tipo === 'a_mano') {
      const suyas = filas.filter((f) => f.sku.trim() === r.sku);
      porVale = carga.vales
        .filter((v) => (embarcado.get(v.ref) ?? []).some((x) => x.sku.trim() === r.sku))
        .map((vale) => ({ vale, r: factorDeLaLectura(p.codigo, suyas, embarcado.get(vale.ref) ?? []) }));
    }

    const opciones: Array<{ vale: Vale; plan: PlanDeLectura }> = [];
    let falla: unknown = null;
    for (const x of porVale) {
      try {
        const plan = planDe(x.r, pedido, carga.origen);
        // Lo escrito a mano va en la unidad que se pidió: si ese vale cuenta en otra, ahí no se pone.
        if (p.lineQty == null || igual(plan.lineUnit) === p.lineUnit) opciones.push({ vale: x.vale, plan });
        else
          falla ??= new ConflictException({
            statusCode: 409,
            error: 'contar_a_mano',
            motivo: 'otra_unidad',
            sku: plan.sku,
            unidad: p.lineUnit,
            unidad_del_renglon: plan.lineUnit,
            message: `${plan.sku} se cuenta en ${plan.lineUnit}: escribe la cantidad en ${plan.lineUnit}.`,
          });
      } catch (e) {
        falla ??= e;
      }
    }
    if (!opciones.length) throw this.conNombre(falla, filas);
    return opciones;
  }

  /** Al pedir la cantidad a mano se dice de qué producto: quien cuenta lee el nombre, no la clave. */
  private conNombre(falla: unknown, filas: KdiiFila[]): unknown {
    const cuerpo = falla instanceof ConflictException ? falla.getResponse() : null;
    if (!cuerpo || typeof cuerpo !== 'object' || !('sku' in cuerpo)) return falla;
    return new ConflictException({ ...cuerpo, name: filas.find((f) => f.sku.trim() === String(cuerpo.sku).trim())?.nombre ?? null });
  }

  /** Los renglones de la carga (o los de un producto), con su candado y en orden fijo. */
  private async renglones(trx: Knex.Transaction, carga: Carga, sku?: string): Promise<Renglon[]> {
    const q = trx('commercial.receiving_lines').whereIn('session_id', carga.vales.map((v) => v.id)).orderBy('id').forUpdate()
      .select('id', 'session_id', 'expected_sku', 'expected_name', 'expected_qty', 'received_qty', 'product_id');
    if (sku) q.whereRaw('upper(btrim(expected_sku)) = ?', [igual(sku)]);
    return q;
  }

  /** Lo que alguien ya había recibido escribiendo la cantidad en la pantalla del Andén, como lectura. `renglones`, con candado. */
  private async recogerLoEscrito(trx: Knex.Transaction, carga: Carga, renglones: Renglon[]): Promise<void> {
    const llave = new Map(carga.vales.map((v) => [v.id, v.llave]));
    await guardarLoEscrito(trx, this.tenantCtx.get()?.tenantId || null, renglones.flatMap((r) => {
      const k = llave.get(r.session_id);
      return k ? [{ ...r, llave: k }] : [];
    }));
  }

  /** Marca como deshechas las lecturas vivas que elija `filtro` y recalcula sus renglones. Devuelve cuántas filas fueron. */
  private async deshacerFilas(trx: Knex.Transaction, carga: Carga, filtro: (q: Knex.QueryBuilder) => Knex.QueryBuilder): Promise<number> {
    const ctx = this.sessions.contextoDeLectura(trx);
    const vivas = (): Knex.QueryBuilder =>
      filtro(trx('commercial.receiving_scans as s').whereIn('s.session_id', carga.vales.map((v) => v.id)).whereNull('s.undone_at'));
    const suyos: Array<{ line_id: string }> = await vivas().distinct('s.line_id');
    const renglones = suyos.map((x) => x.line_id).sort();
    if (!renglones.length) return 0;
    // Primero el renglón, luego la lectura: el mismo orden que al leer.
    await trx('commercial.receiving_lines').whereIn('id', renglones).orderBy('id').forUpdate().select('id');
    const ids: Array<{ id: string }> = await vivas().whereIn('s.line_id', renglones).select('s.id');
    const n: number = await trx('commercial.receiving_scans').whereIn('id', ids.map((x) => x.id)).whereNull('undone_at')
      .update({ undone_at: trx.fn.now(), undone_by: ctx.userId });
    for (const id of renglones) await recalcularRenglon(trx, id, ctx);
    return n;
  }

  /** Las lecturas vivas de la carga con el nombre de su producto, de la más vieja a la más nueva. */
  private async vivas(trx: Knex.Transaction, carga: Carga): Promise<FilaDeCarga[]> {
    return trx('commercial.receiving_scans as s')
      .join('commercial.receiving_lines as l', 'l.id', 's.line_id')
      .whereIn('s.session_id', carga.vales.map((v) => v.id))
      .whereNull('s.undone_at')
      .orderBy([{ column: 's.created_at' }, { column: 's.client_uuid' }, { column: 's.part' }, { column: 's.id' }])
      .leftJoin('commercial.receiving_boxes as b', 'b.id', 's.box_id')
      .select('s.*', 'l.expected_name as nombre', ...columnasDeCaja(trx));
  }

  /** Una lectura por su llave, entera. Si ya se deshizo, como estaba al deshacerla. `null` si no es de estos vales. */
  private async lecturaDeLlave(trx: Knex.Transaction, ids: string[], llave: string): Promise<{ lectura: LecturaEnCarga; undone: boolean } | null> {
    const filas: FilaDeCarga[] = await trx('commercial.receiving_scans as s')
      .join('commercial.receiving_lines as l', 'l.id', 's.line_id')
      .whereIn('s.session_id', ids)
      .where('s.client_uuid', llave)
      .orderBy('s.part')
      .leftJoin('commercial.receiving_boxes as b', 'b.id', 's.box_id')
      .select('s.*', 'l.expected_name as nombre', ...columnasDeCaja(trx));
    if (!filas.length) return null;
    const hasta = (f: FilaDeCarga): number => (f.undone_at ? new Date(f.undone_at).getTime() : Infinity);
    const ultima = Math.max(...filas.map(hasta));
    return { lectura: this.aLectura(filas.filter((f) => hasta(f) === ultima)), undone: ultima !== Infinity };
  }

  private aLectura(filas: FilaDeCarga[]): LecturaEnCarga {
    const f = filas[0];
    return {
      client_uuid: f.client_uuid,
      // `[PQ.199]` La de una caja dice su número, que es lo que se escaneó; el código guardado es su producto en caja.
      barcode: f.box_numero ?? f.code,
      sku: f.sku,
      name: filas.find((x) => x.nombre)?.nombre ?? null,
      qty: r3(filas.reduce((a, x) => a + Number(x.qty_units), 0)),
      unit: f.unidad,
      line_qty: r3(filas.reduce((a, x) => a + Number(x.qty_line), 0)),
      line_unit: f.line_unit,
      by_hand: f.origen === 'a_mano',
      repeated: false,
      box: f.box_numero ? { number: f.box_numero, consecutive: Number(f.box_consecutivo), expiry: f.box_caducidad ?? null } : null,
    };
  }

  private async conteo(trx: Knex.Transaction, carga: Carga): Promise<ConteoDeCarga> {
    const vivas = await this.vivas(trx, carga);
    const productos = new Map<string, ProductoEnCarga>();
    for (const f of vivas) {
      const k = `${igual(f.sku)}|${igual(f.line_unit)}`;
      const p: ProductoEnCarga = productos.get(k) ?? { sku: f.sku, name: null, by_unit: [], line_qty: 0, line_unit: f.line_unit, last_at: '' };
      p.name ??= f.nombre;
      p.line_qty = r3(p.line_qty + Number(f.qty_line));
      const u = p.by_unit.find((x) => x.unit === f.unidad);
      if (u) u.qty = r3(u.qty + Number(f.qty_units));
      else p.by_unit.push({ unit: f.unidad, qty: Number(f.qty_units) });
      p.last_at = new Date(f.created_at).toISOString();
      productos.set(k, p);
    }
    const userId = this.tenantCtx.get()?.userId || null;
    const mia = [...vivas].reverse().find((f) => f.client_uuid && f.created_by === userId);
    return {
      products: [...productos.values()].sort((a, b) => b.last_at.localeCompare(a.last_at)),
      last: mia ? this.aLectura(vivas.filter((f) => f.client_uuid === mia.client_uuid)) : null,
      revealed: carga.vales.some((v) => v.destapado),
    };
  }

  // ── Terminar: de qué embarque es cada caja ───────────────────────────────────────────────────────────────────────

  /** Pone cada lectura en el embarque que dice `acomodarCarga`. Sólo toca las que cambian: se deshace la fila y se guarda otra. */
  private async acomodar(trx: Knex.Transaction, carga: Carga): Promise<void> {
    const ctx = this.sessions.contextoDeLectura(trx);
    const renglones = await this.renglones(trx, carga);
    await this.recogerLoEscrito(trx, carga, renglones);
    const juntas = new Map<string, LecturaJunta>();
    for (const f of await this.vivas(trx, carga)) {
      const id = f.client_uuid ?? f.id;
      const l = juntas.get(id) ?? { id, filas: [], unidades: 0 };
      l.filas.push(f);
      l.unidades = r3(l.unidades + Number(f.qty_units));
      juntas.set(id, l);
    }
    if (!juntas.size) return;
    const lecturas = [...juntas.values()];

    const vales = carga.vales.map((v): ValeDeCarga => ({
      id: v.id,
      renglones: renglones
        .filter((r) => r.session_id === v.id)
        .map((r) => ({ id: r.id, sku: r.expected_sku ?? '', esperado: Number(r.expected_qty) })),
    }));
    const planes = await this.planesPorVale(trx, carga, vales, lecturas, ctx);
    const { partes } = acomodarCarga(vales, lecturas.map((l): LecturaDeCarga => ({
      id: l.id, sku: l.filas[0].sku, vale: l.filas[0].session_id, unidades: l.unidades,
      factorEn: (vale) => planes.get(`${l.id}|${vale}`)?.factor ?? null,
    })));

    const producto = new Map(renglones.map((r) => [r.id, r.product_id]));
    const tocados = new Set<string>();
    const quitar: string[] = [];
    const poner: Array<{ l: LecturaJunta; vale: string; lineId: string; unidades: number }> = [];
    for (const l of lecturas) {
      const sobran = [...l.filas];
      for (const p of partes.filter((x) => x.lectura === l.id)) {
        const lineId = p.renglon ?? (await this.renglonDeSobrante(trx, renglones, p.vale, l.filas[0]));
        const i = sobran.findIndex((f) => f.line_id === lineId && Number(f.qty_units) === p.unidades);
        if (i >= 0) sobran.splice(i, 1);
        else {
          poner.push({ l, vale: p.vale, lineId, unidades: p.unidades });
          tocados.add(lineId);
        }
      }
      for (const f of sobran) {
        quitar.push(f.id);
        tocados.add(f.line_id);
      }
    }
    if (!tocados.size) return;

    const parte = new Map<string, number>();
    const llaves = poner.flatMap((m) => m.l.filas[0].client_uuid ?? []);
    const maximas: Array<{ client_uuid: string; n: number }> = await trx('commercial.receiving_scans')
      .whereIn('client_uuid', llaves).groupBy('client_uuid').select('client_uuid').max('part as n');
    for (const x of maximas) parte.set(x.client_uuid, Number(x.n));
    await trx('commercial.receiving_scans').whereIn('id', quitar).update({ undone_at: trx.fn.now(), undone_by: ctx.userId });
    for (const m of poner) {
      const f = m.l.filas[0];
      const n = f.client_uuid ? (parte.get(f.client_uuid) ?? 0) + 1 : 1;
      if (f.client_uuid) parte.set(f.client_uuid, n);
      const plan = planes.get(`${m.l.id}|${m.vale}`) ?? this.planDeFila(f);
      await insertarLectura(trx, {
        sesionId: m.vale, lineId: m.lineId, codigo: f.code, plan: { ...plan, qtyUnits: m.unidades },
        clientUuid: f.client_uuid, userId: f.created_by, parte: n, enLugarDe: f.id, cajaId: f.box_id ?? null,
      });
    }
    for (const id of [...tocados].sort()) {
      const productId = producto.get(id) ?? renglones.find((r) => r.id === id)?.product_id;
      await recalcularRenglon(trx, id, ctx, productId ? { product_id: productId } : {});
    }
  }

  /** El renglón de un producto que el vale no trae: el que ya tiene, o uno nuevo con el nombre y el producto de donde viene. */
  private async renglonDeSobrante(trx: Knex.Transaction, renglones: Renglon[], vale: string, f: FilaDeCarga): Promise<string> {
    const suyo = renglones.find((r) => r.session_id === vale && igual(r.expected_sku) === igual(f.sku));
    if (suyo) return suyo.id;
    const productId = renglones.find((r) => r.id === f.line_id)?.product_id ?? null;
    const id = await abrirRenglonSobrante(trx, vale, { sku: f.sku, nombre: f.nombre, productId });
    renglones.push({ id, session_id: vale, expected_sku: f.sku, expected_name: f.nombre, expected_qty: '0', received_qty: '0', product_id: productId });
    return id;
  }

  private planDeFila(f: FilaDeCarga): PlanDeLectura {
    return {
      sku: f.sku, peldano: f.peldano, unidad: f.unidad, factor: Number(f.factor), origen: f.origen, qtyUnits: Number(f.qty_units),
      lineUnit: f.line_unit, discrepa: !!f.discrepa, sobrante: f.origen === 'sobrante',
    };
  }

  /**
   * Cuánto sumaría cada lectura en cada vale que trae su producto. En el vale donde ya está, lo que está guardado; en otro,
   * lo que diga SU embarque. Sólo se vuelve a leer la ficha de los productos que vienen en varios (0.5 % medido).
   */
  private async planesPorVale(
    trx: Knex.Transaction, carga: Carga, vales: ValeDeCarga[], lecturas: LecturaJunta[], ctx: ContextoDeLectura,
  ): Promise<Map<string, PlanDeLectura>> {
    const planes = new Map<string, PlanDeLectura>();
    const fichas = new Map<string, KdiiFila[]>();
    let embarcado: Map<string, RenglonEmbarcado[]> | null = null;
    for (const l of lecturas) {
      const f0 = l.filas[0];
      for (const f of l.filas) planes.set(`${l.id}|${f.session_id}`, this.planDeFila(f));
      if (!f0.client_uuid) continue; // la capturaron en ESE vale, no en la carga: no se cambia de embarque
      for (const v of carga.vales) {
        const loTrae = vales.find((x) => x.id === v.id)?.renglones.some((r) => r.esperado > 0 && igual(r.sku) === igual(f0.sku));
        if (!loTrae || planes.has(`${l.id}|${v.id}`)) continue;
        embarcado ??= await renglonesDeEmbarques(trx, ctx.tenantId, carga.vales.map((x) => x.llave));
        const suyos = (embarcado.get(v.ref) ?? []).filter((r) => igual(r.sku) === igual(f0.sku));
        if (f0.origen === 'a_mano') {
          if (suyos.length && suyos.every((r) => igual(r.unidad) === igual(f0.line_unit))) planes.set(`${l.id}|${v.id}`, this.planDeFila(f0));
          continue;
        }
        const filas = fichas.get(f0.code) ?? (await kdiiPorCodigo(trx, carga.origen, f0.code));
        fichas.set(f0.code, filas);
        const r = factorDeLaLectura(f0.code, filas.filter((x) => igual(x.sku) === igual(f0.sku)), suyos);
        if (r.tipo === 'suma') planes.set(`${l.id}|${v.id}`, planDe(r, { barcode: f0.code, qty: 1, lineQty: null }, carga.origen));
      }
    }
    return planes;
  }

  /** Las diferencias como están guardadas. No mueve nada. */
  private async resultado(trx: Knex.Transaction, carga: Carga): Promise<ResultadoDeCarga> {
    const ids = carga.vales.map((v) => v.id);
    const renglones: Renglon[] = await trx('commercial.receiving_lines').whereIn('session_id', ids)
      .select('id', 'session_id', 'expected_sku', 'expected_name', 'expected_qty', 'received_qty', 'product_id');
    const embarcado = await renglonesDeEmbarques(trx, this.tenantCtx.get()?.tenantId || null, carga.vales.map((v) => v.llave));
    const leido = new Map<string, { unidad: string | null; discrepa: boolean }>();
    const vivas = await this.vivas(trx, carga);
    for (const f of vivas)
      leido.set(f.line_id, { unidad: f.line_unit, discrepa: !!f.discrepa || !!leido.get(f.line_id)?.discrepa });

    const llego = new Set<string>();
    const contados: RenglonContado[] = [];
    for (const v of carga.vales) {
      const suyos = renglones.filter((r) => r.session_id === v.id);
      if (valeLlego(suyos.map((r) => ({ esperado: Number(r.expected_qty), recibido: Number(r.received_qty) })))) llego.add(v.id);
      for (const r of suyos) {
        const esperado = Number(r.expected_qty);
        // De un embarque que no llegó no se dice que falte cada producto: se dice que no llegó. Un sobrante sí se cuenta.
        if (!llego.has(v.id) && esperado > 0) continue;
        const delEmbarque = esperado > 0 ? (embarcado.get(v.ref) ?? []).filter((x) => igual(x.sku) === igual(r.expected_sku)) : [];
        const unidades = new Set(delEmbarque.map((x) => igual(x.unidad)).filter(Boolean));
        contados.push({
          sku: r.expected_sku ?? '',
          nombre: r.expected_name,
          unidad: leido.get(r.id)?.unidad ?? (unidades.size === 1 ? [...unidades][0] : null),
          esperado,
          recibido: Number(r.received_qty),
          empaques: delEmbarque.flatMap((x) => (x.presentacion && x.factor && x.factor > 0 ? [{ unidad: x.presentacion, factor: x.factor }] : [])),
          discrepa: !!leido.get(r.id)?.discrepa,
          embarque: v.llave.folio,
        });
      }
    }
    const { diferencias, iguales } = diferenciasDeCarga(contados);
    return {
      revision: await this.revision(trx, ids),
      matched: iguales,
      differences: diferencias.map((d): DiferenciaDeCarga => ({
        sku: d.sku,
        name: d.nombre,
        kind: d.tipo,
        unit: d.unidad,
        expected: d.esperado,
        counted: d.contado,
        pack: d.empaque ? { unit: d.empaque.unidad, factor: d.empaque.factor } : null,
        factor_mismatch: d.discrepa,
        shipments: d.embarques,
      })),
      crossed: crucesDeCarga(contados).map((c): CruceDeCarga => ({
        sku: c.sku,
        name: c.nombre,
        unit: c.unidad,
        shipments: c.embarques.map((e) => ({ shipment: e.embarque, expected: e.esperado, counted: e.contado })),
      })),
      arrived: carga.vales.filter((v) => llego.has(v.id)).map(embarqueDe),
      not_arrived: carga.vales.filter((v) => !llego.has(v.id)).map(embarqueDe),
      ...(await this.cajasDeLaCarga(trx, carga, vivas.filter((f) => llego.has(f.session_id)))),
    };
  }

  /** Cambia con cualquier lectura, deshecho o cantidad escrita en un renglón. Cerrar un vale no la cambia. */
  private async revision(trx: Knex.Transaction, ids: string[]): Promise<string> {
    const s = await trx('commercial.receiving_scans').whereIn('session_id', ids).first(trx.raw('count(*)::int AS n'), trx.raw('count(undone_at)::int AS d'));
    const l = await trx('commercial.receiving_lines').whereIn('session_id', ids)
      .first(trx.raw(`left(md5(coalesce(string_agg(id::text || '=' || received_qty::text, ',' ORDER BY id), '')), 12) AS q`));
    return `${s.n}.${s.d}.${l.q}`;
  }
}

/**
 * `[PQ.199]` De las lecturas vivas de los vales que llegaron: qué productos vinieron en cajas contadas por su código (se
 * etiquetan al cerrar, DT41) y cuántas cajas se contaron por su etiqueta (DT40). Sólo la caja (`peldano = 'tres'`) lleva
 * etiqueta de caja: lo que se contó en piezas o paquetes no (DT42).
 */
/** `[PQ.199]` El interruptor por sucursal de R2 (DT41): encendido, la carga etiqueta al cerrar las cajas sin etiqueta. */
export const TIPO_ETIQUETA_AL_CERRAR = 'etiqueta_traspaso';

export function lasCajas(
  vivas: Array<Pick<FilaDeCarga, 'session_id' | 'sku' | 'peldano' | 'qty_units' | 'box_id' | 'nombre'>>,
  yaEtiquetadas: ReadonlySet<string> = new Set(),
): { to_label: PorEtiquetarEnCarga[]; labeled_boxes: number } {
  const porSku = new Map<string, PorEtiquetarEnCarga>();
  let etiquetadas = 0;
  for (const f of vivas) {
    if (f.box_id) {
      etiquetadas += 1;
      continue;
    }
    if (f.peldano !== 'tres') continue;
    const sku = igual(f.sku);
    // Lo que ya se etiquetó al cerrar su vale no se vuelve a pedir (DT41: una vez en su vida).
    if (yaEtiquetadas.has(llaveDeEtiquetasDeCarga(f.session_id, sku))) continue;
    const p = porSku.get(sku) ?? { sku, name: null, boxes: 0 };
    p.name ??= f.nombre ?? null;
    p.boxes = r3(p.boxes + Number(f.qty_units));
    porSku.set(sku, p);
  }
  return { to_label: [...porSku.values()].filter((p) => p.boxes >= 1).sort((a, b) => a.sku.localeCompare(b.sku)), labeled_boxes: etiquetadas };
}

const DIA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `[PQ.199]` Las caducidades que mandó la pantalla, revisadas contra lo que hay que etiquetar: cada producto la trae (o
 * `null`, «no caduca»), con forma de día y sin mes ya pasado. Lo que sobre no estorba. La clave, normalizada.
 */
export function caducidadesPedidas(pedidas: CaducidadEnCarga[] | undefined, porEtiquetar: PorEtiquetarEnCarga[], hoy: string): Map<string, string | null> {
  const dadas = new Map<string, string | null>();
  for (const c of Array.isArray(pedidas) ? pedidas : []) {
    const sku = igual(c?.sku);
    if (!sku) continue;
    const v = c.expiry == null ? null : String(c.expiry).trim();
    if (v != null && (!DIA_ISO.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)))) throw new BadRequestException(`La caducidad de ${sku} no es una fecha: ${v}`);
    if (v != null && mesPasado(v, hoy)) throw new BadRequestException(`La caducidad de ${sku} ya pasó: no se etiqueta mercancía caducada.`);
    dadas.set(sku, v);
  }
  const faltan = porEtiquetar.filter((p) => !dadas.has(igual(p.sku)));
  if (faltan.length)
    throw new ConflictException({
      statusCode: 409, error: 'faltan_caducidades', skus: faltan.map((p) => p.sku),
      message: `Falta la caducidad de ${faltan.length === 1 ? (faltan[0].name || faltan[0].sku) : `${faltan.length} productos`}: dila antes de cerrar.`,
    });
  return dadas;
}
