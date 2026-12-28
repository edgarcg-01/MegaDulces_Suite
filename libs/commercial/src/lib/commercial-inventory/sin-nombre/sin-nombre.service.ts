import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { InventoryCountService, type SubmitCountDto } from '../inventory-count.service';
import {
  CODIGO_DESCONOCIDO,
  SIN_NOMBRE_SIN_MIGRACION,
  YA_TIENE_NOMBRE,
  evidenciaDeCapturas,
  mensajeNombrePuesto,
  ordenarSugerencias,
  prefijoDeFabricante,
  textoTambien,
  type CandidatoDeNombre,
  type SugerenciaDeNombre,
  type CodigoCruzado,
  type CodigosCruzados,
  type NombrePuesto,
  type PendienteSinNombre,
  type SinNombreDelFolio,
} from './sin-nombre';
import { CAPTURA_DESCARTADA, mensajeDescartada, seGuardaRechazada, type EstadoDeMiCaptura } from './sin-nombre';
import { SQL_PENDIENTE_SIN_NOMBRE, TABLA_SIN_NOMBRE, leerCapturasDeCodigos, leerSugerencias } from './sin-nombre.sql';
import { zonaDelSupervisorSql } from '../supervisor/zona-del-supervisor';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABLA = TABLA_SIN_NOMBRE;
const SQL_PENDIENTE = SQL_PENDIENTE_SIN_NOMBRE;

interface Alcance {
  rol: 'capitan' | 'supervisor';
  zonas: string[] | null;
}

interface FilaPendiente {
  id: string;
  scan_uuid: string;
  barcode: string | null;
  /** `[ICR.8E.1]` Lo que se guarda de una captura rechazada. Sin la migración llegan en `null`. */
  product_id: string | null;
  product_sku: string | null;
  product_name: string | null;
  reason_code: string | null;
  reason: string | null;
  partes: { unidad: string; cantidad: number }[] | null;
  none_found: string | boolean | null;
  discarded_at: string | null;
  quantity: string | number;
  unit: string | null;
  unit_factor: string | number | null;
  capture_kind: string | null;
  capture_pass: number | null;
  aisle_id: string | null;
  anaquel: string | null;
  zona: string | null;
  bin_id: string | null;
  nivel_codigo: string | null;
  nivel: number | string | null;
  counted_by: string;
  contado_por_nombre: string | null;
  client_captured_at: string | Date | null;
  created_at: string | Date;
}

/**
 * ⭐⭐ `[ICR.Z1.17]` Los productos sin nombre del folio: se anotan solos al rechazarse el código, el
 * supervisor los ve y les pone nombre, y la lectura de códigos cruzados para el informe final.
 *
 * ⛔ La regla «supervisor asignado o capitán» y la zona son COPIA de `InventorySupervisorLecturaService`
 * (que a su vez copia la de la compuerta): deuda con nombre, ADR-056 — debe vivir en una sola pieza.
 */
@Injectable()
export class InventorySinNombreService {
  private readonly logger = new Logger(InventorySinNombreService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    @Inject(InventoryCountService) private readonly conteo: InventoryCountService,
  ) {}

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // Anotar (lo llama POST counts/:id/count cuando el código no casa con nada)
  // ═════════════════════════════════════════════════════════════════════════════════════════

  /**
   * Si `e` es el 404 `CODIGO_DESCONOCIDO` de una captura con `scan_uuid`, la guarda como pendiente
   * por identificar. SIEMPRE relanza `e`: el teléfono sigue recibiendo el mismo 404 de antes.
   * Si guardarla falla, se registra y se relanza el error original (nunca se cambia la respuesta).
   *
   * ⭐ `[ICR.8E.1]` Y cualquier OTRA captura rechazada también se guarda completa, con su motivo: en 8 Esquinas 69
   * quedaron sólo en los teléfonos y el servidor no sabía ni de qué producto eran. El error lleva `guardada: true`
   * para que el teléfono diga que ya está en el servidor.
   */
  async anotarSiDesconocido(countId: string, dto: SubmitCountDto, e: unknown): Promise<unknown> {
    try {
      const code = e instanceof HttpException ? cuerpoDe(e)?.['code'] : null;
      if (dto?.undo_of && (code === 'CAPTURA_NO_ENCONTRADA' || code === 'YA_NO_CUENTAS_AQUI') && (await this.deshacerPendiente(countId, String(dto.undo_of))))
        return { ok: true, undone: true, undoes_scan_uuid: dto.undo_of };
      if (esCodigoDesconocido(e) && UUID.test(String(countId)) && dto?.barcode && dto.scan_uuid && UUID.test(dto.scan_uuid)) {
        await this.anotar(countId, dto);
      } else if (e instanceof HttpException && UUID.test(String(countId)) && seGuardaRechazada(dto, e.getStatus()) && cuerpoDe(e)?.['code'] !== CAPTURA_DESCARTADA) {
        if (await this.anotar(countId, dto, e)) {
          const cuerpo = cuerpoDe(e);
          if (cuerpo) cuerpo['guardada'] = true;
        }
      }
    } catch (err) {
      this.logger.warn(`[ICR.Z1.17] no se pudo guardar el escaneo sin nombre ${dto?.scan_uuid}: ${(err as Error)?.message}`);
    }
    throw e;
  }

  /**
   * `[ICR.8E.1]` Quien la anotó deshace una captura que sólo estaba pendiente: ya no se le ofrece al supervisor. Sin esto
   * podía entrar al folio algo que la persona ya había deshecho. `true` = quedó deshecha (también si ya lo estaba).
   */
  private async deshacerPendiente(countId: string, scanUuid: string): Promise<boolean> {
    const uid = this.uid();
    if (!UUID.test(String(countId)) || !UUID.test(scanUuid)) return false;
    return this.tk.run(async (trx) => {
      if (!(await this.hayColumna(trx, TABLA, 'discarded_at'))) return false;
      // El mismo candado que toma la captura: que el supervisor la acepte a la vez no puede pasar.
      await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first('id');
      const suya = () => trx(TABLA).where({ count_id: countId, scan_uuid: scanUuid, counted_by: uid });
      if (await suya().where({ discarded_by: uid }).first('id')) return true;
      return !!(await suya()
        .whereNull('discarded_at').whereNull('resolved_at')
        .whereNotExists(trx('commercial.inventory_count_scan_log').where({ count_id: countId, scan_uuid: scanUuid }).select(trx.raw('1')))
        .update({ discarded_at: trx.fn.now(), discarded_by: uid, discard_reason: 'la deshizo quien la anotó', updated_at: trx.fn.now(), updated_by: uid }));
    });
  }

  /** `rechazo` ausente = código desconocido. Devuelve `true` si quedó guardada. */
  private async anotar(countId: string, dto: SubmitCountDto, rechazo?: HttpException): Promise<boolean> {
    const uid = this.tenantCtx.get()?.userId;
    if (!uid) return false;
    const cantidad = Number(dto.quantity);
    if (!Number.isFinite(cantidad) || cantidad < 0) return false;
    return this.tk.run(async (trx) => {
      const { rows } = (await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [TABLA])) as { rows: { ok: boolean }[] };
      if (!rows[0]?.ok) return false;
      // `[ICR.8E.1]` Sin su migración, una rechazada sigue como antes: sólo en el teléfono, con su motivo en la bitácora.
      if (rechazo && !(await this.hayColumna(trx, TABLA, 'reason_code'))) return false;
      const telefono = horaValida(dto.captured_at);
      const codigo = String(dto.barcode ?? dto.scanned_barcode ?? '').trim().slice(0, 64) || null;
      const producto = dto.product_id && UUID.test(dto.product_id) ? dto.product_id : null;
      const motivo = rechazo ? motivoDe(rechazo) : null;
      const insercion = trx(TABLA)
        .insert({
          ...(motivo ? {
            product_id: producto, reason_code: motivo.code, reason: motivo.texto,
            partes: dto.partes?.length ? JSON.stringify(dto.partes) : null, none_found: dto.none_found ? true : null,
          } : {}),
          tenant_id: trx.raw('public.current_tenant_id()'),
          count_id: countId,
          scan_uuid: dto.scan_uuid,
          barcode: codigo,
          quantity: cantidad,
          unit: dto.unit ? String(dto.unit).trim().toUpperCase().slice(0, 16) : null,
          unit_factor: Number(dto.unit_factor) > 0 ? Number(dto.unit_factor) : null,
          capture_kind: dto.capture_kind === 'add' || dto.capture_kind === 'replace' ? dto.capture_kind : null,
          capture_pass: dto.capture_pass === 1 || dto.capture_pass === 2 || dto.capture_pass === 3 ? dto.capture_pass : null,
          aisle_id: dto.aisle_id && UUID.test(dto.aisle_id) ? dto.aisle_id : null,
          bin_id: dto.bin_id && UUID.test(dto.bin_id) ? dto.bin_id : null,
          counted_by: uid,
          client_captured_at: telefono,
          created_by: uid,
          updated_by: uid,
        })
        .onConflict(['tenant_id', 'count_id', 'scan_uuid']);
      // Lo primero que se supo se queda; sólo se agrega el producto que la persona eligió después y su nuevo motivo.
      if (motivo && producto)
        await insercion
          .merge({ product_id: producto, reason_code: motivo.code, reason: motivo.texto, updated_at: trx.fn.now(), updated_by: uid })
          .whereRaw(`${TABLA}.discarded_at IS NULL`);
      else await insercion.ignore();
      return true;
    });
  }

  /**
   * ⭐ `[ICR.8E.2]` «¿Qué pasó con mi captura?» SIN volver a mandarla. En 8 Esquinas el teléfono reenviaba la captura
   * cada 30 s para saber si ya tenía nombre: 3,701 de los 3,967 rechazos del día. Sólo contesta de las propias.
   */
  async consultar(countId: string, scanUuid: string): Promise<EstadoDeMiCaptura> {
    const uid = this.uid();
    if (!UUID.test(String(countId)) || !UUID.test(String(scanUuid ?? ''))) throw new BadRequestException('captura inválida');
    return this.tk.run(async (trx) => {
      const dentro = (await trx('commercial.inventory_count_scan_log as l')
        .join('commercial.inventory_count_items as i', 'i.id', 'l.item_id')
        .leftJoin('public.products as p', 'p.id', 'i.product_id')
        .where({ 'l.count_id': countId, 'l.scan_uuid': scanUuid, 'l.applied_by': uid })
        .first('i.product_id', 'p.nombre as product_name')) as { product_id: string | null; product_name: string | null } | undefined;
      if (dentro) return { scan_uuid: scanUuid, duplicate: true, estado: 'entro', ...dentro };
      const nada: EstadoDeMiCaptura = { scan_uuid: scanUuid, duplicate: false, estado: 'no_esta' };
      if (!(await this.existe(trx, TABLA))) return nada;
      const { rows } = (await trx.raw(
        `SELECT to_jsonb(u)->>'discarded_at' AS descartada, to_jsonb(u)->>'discard_reason' AS por, to_jsonb(u)->>'reason' AS motivo
           FROM ${TABLA} u WHERE u.count_id = ?::uuid AND u.scan_uuid = ?::uuid AND u.counted_by = ?::uuid`,
        [countId, scanUuid, uid],
      )) as { rows: { descartada: string | null; por: string | null; motivo: string | null }[] };
      const f = rows[0];
      if (!f) return nada;
      return f.descartada ? { ...nada, estado: 'descartada', motivo: f.por } : { ...nada, estado: 'pendiente', motivo: f.motivo };
    });
  }

  /** `[ICR.8E.1]` Lo que traía alguien que ya no está en el equipo: si ya había entrado se dice; si no, queda pendiente. */
  async recibirDeQuienYaNoEsta(countId: string, dto: SubmitCountDto): Promise<unknown> {
    const e = await this.consultar(countId, String(dto.scan_uuid));
    if (e.estado === 'entro') return e;
    if (e.estado === 'descartada')
      throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CAPTURA_DESCARTADA, message: `Esta captura se descartó: ${e.motivo ?? 'sin motivo'}` });
    return this.anotarSiDesconocido(countId, dto, new ForbiddenException({
      statusCode: 403, error: 'Forbidden', code: 'YA_NO_CUENTAS_AQUI', message: 'Ya no estás asignado a este conteo. Lo que anotaste lo revisa el supervisor.',
    }));
  }

  /** `[ICR.8E.1]` El supervisor descarta una captura que no debe entrar, con motivo. No se borra: queda quién y por qué. */
  async descartar(countId: string, pendienteId: string, motivo: unknown): Promise<{ ok: true; mensaje: string }> {
    const sup = this.uid();
    if (!UUID.test(String(pendienteId ?? ''))) throw new BadRequestException('pendiente inválido');
    const por = String(motivo ?? '').trim().replace(/\s+/g, ' ').slice(0, 300);
    if (por.length < 3) throw new BadRequestException('Escribe por qué se descarta.');
    return this.tk.run(async (trx) => {
      await this.folio(trx, countId);
      const alcance = await this.alcance(trx, countId, sup);
      if (!(await this.hayColumna(trx, TABLA, 'discarded_at')))
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: SIN_NOMBRE_SIN_MIGRACION, message: 'Falta la migración de capturas rechazadas (ICR.8E.1).' });
      const f = (await this.leer(trx, countId, pendienteId))[0];
      if (!f) throw new ConflictException({ statusCode: 409, error: 'Conflict', code: YA_TIENE_NOMBRE, message: 'Esa captura ya se resolvió.' });
      if (alcance.zonas && f.aisle_id != null && !alcance.zonas.includes(f.zona ?? '-'))
        throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'FUERA_DE_TU_ZONA', message: 'Ese anaquel no es de tu zona.' });
      // El mismo candado que toma la captura: descartarla y que entre a la vez no puede pasar.
      await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first('id');
      const n = (await trx(TABLA)
        .where({ id: f.id }).whereNull('discarded_at').whereNull('resolved_at')
        .whereNotExists(trx('commercial.inventory_count_scan_log').where({ count_id: countId, scan_uuid: f.scan_uuid }).select(trx.raw('1')))
        .update({ discarded_at: trx.fn.now(), discarded_by: sup, discard_reason: por, updated_at: trx.fn.now(), updated_by: sup })) as number;
      if (!n) throw new ConflictException({ statusCode: 409, error: 'Conflict', code: YA_TIENE_NOMBRE, message: 'Esa captura ya se resolvió.' });
      return { ok: true as const, mensaje: mensajeDescartada(aPendiente(f)) };
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET counts/:id/sin-nombre
  // ═════════════════════════════════════════════════════════════════════════════════════════

  async pendientes(countId: string): Promise<SinNombreDelFolio> {
    const uid = this.uid();
    return this.tk.run(async (trx) => {
      await this.folio(trx, countId);
      const alcance = await this.alcance(trx, countId, uid);
      if (!(await this.existe(trx, TABLA))) return { medido: false, motivo: 'Falta la migración de productos sin nombre (ICR.Z1.17).' };
      const filas = await this.leer(trx, countId, null);
      const todos = filas.map(aPendiente);
      const visibles = alcance.zonas
        ? todos.filter((p) => p.aisle_id == null || alcance.zonas!.includes(p.zona ?? '-'))
        : todos;
      // ⭐ `[ICR.Z1.31]` Lo que el folio ya sabe de cada código (evidencia de capturas, nunca adivinanza).
      const capturas = await leerCapturasDeCodigos(trx, countId, [...new Set(visibles.flatMap((p) => (p.barcode && !p.motivo_codigo ? [p.barcode] : [])))]);
      const conEvidencia = visibles.map((p) => ({ ...p, ya_se_sabe: p.motivo_codigo ? null : evidenciaDeCapturas(capturas.filter((c) => c.barcode === p.barcode)) }));
      return { medido: true, total_folio: todos.length, pendientes: conEvidencia, alcance };
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET counts/:id/sin-nombre/buscar?q=
  // ═════════════════════════════════════════════════════════════════════════════════════════

  /** La búsqueda por nombre de ICR.M49 (los productos DEL FOLIO), reusada: un resultado, varios o ninguno. */
  async buscar(countId: string, q: string): Promise<CandidatoDeNombre[]> {
    const uid = this.uid();
    const texto = String(q ?? '').trim();
    if (texto.length < 3) throw new BadRequestException('Escribe al menos 3 letras del nombre.');
    await this.tk.run(async (trx) => {
      await this.folio(trx, countId);
      await this.alcance(trx, countId, uid);
    });
    try {
      const p = await this.conteo.resolveProduct(texto, undefined, countId);
      return p.product_id ? [{ product_id: p.product_id, sku: p.sku, product_name: p.product_name, barcode: p.barcode ?? null }] : [];
    } catch (e) {
      const cuerpo = cuerpoDe(e);
      if (cuerpo?.code === 'CODIGO_AMBIGUO' && Array.isArray(cuerpo.candidates)) {
        return (cuerpo.candidates as CandidatoDeNombre[]).filter((c) => !!c.product_id);
      }
      if (e instanceof HttpException && e.getStatus() === 404) return [];
      throw e;
    }
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // POST counts/:id/sin-nombre/:pendienteId/nombre
  // ═════════════════════════════════════════════════════════════════════════════════════════

  /**
   * ⭐ El supervisor le pone nombre a un escaneo pendiente y entra al folio.
   *
   * Reusa la MISMA captura de siempre (`submitCount`) con el `scan_uuid` del teléfono y **a nombre
   * de quien contó** (la captura es suya: segregación, rack y vuelta se validan igual). Si después
   * el teléfono reenvía ese escaneo, el servidor lo toma como repetido (idempotente por `scan_uuid`).
   * Quién le puso nombre queda en `resolved_by`/`resolved_at`.
   */
  async ponerNombre(countId: string, pendienteId: string, body: { product_id?: string; unit?: string }): Promise<NombrePuesto> {
    const sup = this.uid();
    if (!UUID.test(String(pendienteId ?? ''))) throw new BadRequestException('pendiente inválido');
    let productId = String(body?.product_id ?? '').trim();
    if (productId && !UUID.test(productId)) throw new BadRequestException('Elige el producto (product_id).');

    const p = await this.tk.run(async (trx) => {
      await this.folio(trx, countId);
      const alcance = await this.alcance(trx, countId, sup);
      if (!(await this.existe(trx, TABLA)))
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: SIN_NOMBRE_SIN_MIGRACION, message: 'Falta la migración de productos sin nombre.' });
      const filas = await this.leer(trx, countId, pendienteId, true);
      const f = filas[0];
      if (!f) throw new NotFoundException('Ese escaneo sin nombre no es de este folio.');
      const yaEntro = await trx('commercial.inventory_count_scan_log').where({ count_id: countId, scan_uuid: f.scan_uuid }).first('scan_uuid');
      if (yaEntro)
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: YA_TIENE_NOMBRE, message: 'Ese escaneo ya tiene nombre: ya entró al folio.' });
      if (f.discarded_at)
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CAPTURA_DESCARTADA, message: 'Esa captura ya se descartó.' });
      // `[ICR.8E.1]` «Que entre»: sin producto en la petición vale el que eligió quien contó.
      productId = productId || (f.product_id ?? '');
      if (!productId) throw new BadRequestException('Elige el producto (product_id).');
      const pend = aPendiente(f);
      if (alcance.zonas && pend.aisle_id != null && !alcance.zonas.includes(pend.zona ?? '-'))
        throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'FUERA_DE_TU_ZONA', message: `El anaquel ${pend.anaquel} no es de tu zona.` });
      const prod = (await trx('public.products').where({ id: productId }).first('id', 'nombre')) as { id: string; nombre: string | null } | undefined;
      if (!prod) throw new NotFoundException('Ese producto no existe en el catálogo.');
      return { fila: f, pend, nombre: prod.nombre };
    });

    const unidad = String(body?.unit ?? '').trim().toUpperCase() || p.fila.unit || undefined;
    await this.entrarAlFolio(countId, p.fila, productId, unidad, sup);

    /*
      ⭐⭐ `[ICR.Z1.31]` Edgar, inventario de Yurécuaro 2-dic: «hay que tratar de automatizar esa tarea».
      **Nombrar uno nombra a todos los iguales**: los otros pendientes de ESTE folio con el MISMO código
      entran con el mismo producto (cada uno con SU cantidad, SU unidad y a nombre de quien lo contó). Sólo
      los de la zona de quien nombra (el capitán: todos). Si alguno falla (vuelta cerrada, segregación) se
      queda pendiente y se dice en el log; no tumba el que se pidió.
    */
    const iguales = await this.tk.run(async (trx) => {
      const alcance = await this.alcance(trx, countId, sup);
      // `[ICR.8E.1]` Sólo entre códigos desconocidos: un código de varios productos no dice cuál es el otro.
      if (!p.fila.barcode || p.fila.reason_code) return [];
      return (await this.leer(trx, countId, null))
        .filter((o) => o.id !== p.fila.id && o.barcode === p.fila.barcode && !o.reason_code)
        .filter((o) => !alcance.zonas || o.aisle_id == null || alcance.zonas.includes(o.zona ?? '-'));
    });
    let tambien = 0;
    for (const o of iguales) {
      try {
        await this.entrarAlFolio(countId, o, productId, o.unit ?? undefined, sup);
        tambien++;
      } catch (e) {
        this.logger.warn(`[ICR.Z1.31] ${o.scan_uuid} (código ${o.barcode}) no entró con el producto elegido: ${(e as Error)?.message}`);
      }
    }

    const r = {
      cantidad: p.pend.cantidad,
      unit: unidad ?? null,
      product_name: p.nombre,
      anaquel: p.pend.anaquel,
      nivel: p.pend.nivel,
    };
    return {
      ok: true,
      pendiente_id: p.fila.id,
      scan_uuid: p.fila.scan_uuid,
      product_id: productId,
      ...r,
      mensaje: mensajeNombrePuesto(r) + textoTambien(tambien),
      tambien,
    };
  }

  /** Un pendiente entra al folio como la captura de siempre, a nombre de quien contó, y queda resuelto. */
  private async entrarAlFolio(countId: string, fila: FilaPendiente, productId: string, unidad: string | undefined, sup: string): Promise<void> {
    const dto: SubmitCountDto = {
      product_id: productId,
      quantity: Number(fila.quantity),
      scan_uuid: fila.scan_uuid,
      ...(unidad ? { unit: unidad } : {}),
      ...(fila.unit_factor != null && unidad === fila.unit ? { unit_factor: Number(fila.unit_factor) } : {}),
      ...(fila.reason_code === 'SOLO_SUMA_EN_13_13' ? { capture_kind: 'add' as const }
        : fila.capture_kind === 'add' || fila.capture_kind === 'replace' ? { capture_kind: fila.capture_kind } : {}),
      ...(fila.partes?.length && unidad === (fila.unit ?? undefined) ? { partes: fila.partes } : {}),
      ...(String(fila.none_found) === 'true' ? { none_found: true } : {}),
      ...(fila.capture_pass ? { capture_pass: Number(fila.capture_pass) } : {}),
      ...(fila.aisle_id ? { aisle_id: fila.aisle_id } : {}),
      ...(fila.bin_id ? { bin_id: fila.bin_id } : {}),
      ...(fila.client_captured_at ? { captured_at: new Date(fila.client_captured_at).toISOString() } : {}),
      ...(fila.barcode ? { scanned_barcode: fila.barcode } : {}),
    } as SubmitCountDto;
    // La captura es de quien contó: se registra a su nombre, con todas las reglas de siempre.
    const ctx = this.tenantCtx.get()!;
    await this.tenantCtx.run({ ...ctx, userId: fila.counted_by }, () => this.conteo.submitCount(countId, dto, { porSupervisor: true }));
    await this.tk.run(async (trx) => {
      await trx(TABLA)
        .where({ id: fila.id })
        .whereNull('resolved_at')
        .update({ resolved_product_id: productId, resolved_by: sup, resolved_at: trx.fn.now(), updated_at: trx.fn.now(), updated_by: sup });
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET counts/:id/sin-nombre/:pendienteId/sugerencias  (`[ICR.Z1.31]`)
  // ═════════════════════════════════════════════════════════════════════════════════════════

  /** Hasta 5 candidatos para un pendiente: en ese nivel sin captura, y de la misma marca (GS1). Sólo lectura. */
  async sugerencias(countId: string, pendienteId: string): Promise<SugerenciaDeNombre[]> {
    const sup = this.uid();
    if (!UUID.test(String(pendienteId ?? ''))) throw new BadRequestException('pendiente inválido');
    return this.tk.run(async (trx) => {
      await this.folio(trx, countId);
      const alcance = await this.alcance(trx, countId, sup);
      if (!(await this.existe(trx, TABLA))) return [];
      const f = (await this.leer(trx, countId, pendienteId, true))[0];
      if (!f) throw new NotFoundException('Ese escaneo sin nombre no es de este folio.');
      if (alcance.zonas && f.aisle_id != null && !alcance.zonas.includes(f.zona ?? '-'))
        throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'FUERA_DE_TU_ZONA', message: 'Ese anaquel no es de tu zona.' });
      const w = (await trx('commercial.inventory_counts').where({ id: countId }).first('warehouse_id')) as { warehouse_id: string } | undefined;
      if (!w) return [];
      const filas = await leerSugerencias(trx, { countId, warehouseId: w.warehouse_id, binId: f.bin_id, prefijo: prefijoDeFabricante(f.barcode) });
      return ordenarSugerencias(
        filas.map((x): SugerenciaDeNombre => {
          const por: SugerenciaDeNombre['por'] = [];
          if (x.por_nivel) por.push('nivel');
          if (x.por_marca) por.push('marca');
          return { product_id: x.product_id, sku: x.sku, product_name: x.product_name, por };
        }),
      );
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET counts/:id/codigos-cruzados (lo consume el informe final, agente K)
  // ═════════════════════════════════════════════════════════════════════════════════════════

  /**
   * Capturas cuyo código escaneado el catálogo reconoce como OTRO producto del anotado (`cruzado`),
   * más los códigos sin ficha a los que alguien les puso nombre (`sin_ficha`). Consulta derivada:
   * `scan_log.scanned_barcode` + `public.products` / `catalog.product_barcodes`; no crea tabla.
   */
  async codigosCruzados(countId: string): Promise<CodigosCruzados> {
    const uid = this.uid();
    return this.tk.run(async (trx) => {
      await this.folio(trx, countId);
      await this.alcance(trx, countId, uid);
      return leerCodigosCruzados(trx, countId);
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // Piezas
  // ═════════════════════════════════════════════════════════════════════════════════════════

  private async leer(trx: Knex.Transaction, countId: string, id: string | null, incluirResueltos = false): Promise<FilaPendiente[]> {
    const { rows } = (await trx.raw(
      `SELECT u.id, u.scan_uuid, u.barcode, u.quantity, u.unit, u.unit_factor, u.capture_kind, u.capture_pass,
              u.aisle_id, COALESCE(vr.code, r.code) AS anaquel, ${zonaDelSupervisorSql('r')} AS zona, u.bin_id, b.code AS nivel_codigo, b.nivel,
              u.counted_by, COALESCE(us.nombre, us.username) AS contado_por_nombre,
              u.client_captured_at, u.created_at,
              pr.id AS product_id, pr.sku AS product_sku, pr.nombre AS product_name,
              to_jsonb(u)->>'reason_code' AS reason_code, to_jsonb(u)->>'reason' AS reason, to_jsonb(u)->'partes' AS partes,
              to_jsonb(u)->>'none_found' AS none_found, to_jsonb(u)->>'discarded_at' AS discarded_at
         FROM ${TABLA} u
         LEFT JOIN public.products pr ON pr.id = (to_jsonb(u)->>'product_id')::uuid
         LEFT JOIN commercial.warehouse_bins r ON r.id = u.aisle_id
         LEFT JOIN commercial.v_warehouse_racks vr ON vr.id = u.aisle_id
         LEFT JOIN commercial.warehouse_bins b ON b.id = u.bin_id
         LEFT JOIN identity.users us ON us.id = u.counted_by
        WHERE u.count_id = ?::uuid
          ${id ? 'AND u.id = ?::uuid' : ''}
          ${incluirResueltos ? '' : `AND ${SQL_PENDIENTE}`}
        ORDER BY COALESCE(u.client_captured_at, u.created_at)`,
      id ? [countId, id] : [countId],
    )) as { rows: FilaPendiente[] };
    return rows;
  }

  private uid(): string {
    const uid = this.tenantCtx.get()?.userId;
    if (!uid) throw new ForbiddenException('Sesión sin usuario: la supervisión habla de una persona.');
    return uid;
  }

  private async folio(trx: Knex.Transaction, countId: string): Promise<void> {
    if (!UUID.test(String(countId ?? ''))) throw new BadRequestException('count_id inválido');
    const f = await trx('commercial.inventory_counts').where({ id: countId }).first('id');
    if (!f) throw new NotFoundException('Folio no encontrado');
  }

  /** ⛔ Copia de `InventorySupervisorLecturaService.alcance` (ver cabecera). */
  private async alcance(trx: Knex.Transaction, countId: string, uid: string): Promise<Alcance> {
    if (await this.hayColumna(trx, 'commercial.inventory_counts', 'captain_user_id')) {
      const c = (await trx('commercial.inventory_counts').where({ id: countId }).first('captain_user_id')) as { captain_user_id: string | null } | undefined;
      if (c?.captain_user_id === uid) return { rol: 'capitan', zonas: null };
    }
    const sups = (await trx('commercial.inventory_count_assignments').where({ count_id: countId, assignment_role: 'supervisor' }).pluck('user_id')) as string[];
    if (!sups.includes(uid)) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'NO_ERES_SUPERVISOR_DEL_FOLIO',
        message: sups.length ? 'No eres supervisor de este folio.' : 'Este folio no tiene supervisor asignado. Asígnalo en «Asignar».',
      });
    }
    if (!(await this.existe(trx, 'commercial.inventory_count_supervisor_zones'))) return { rol: 'supervisor', zonas: null };
    const zonas = ((await trx('commercial.inventory_count_supervisor_zones').where({ count_id: countId, user_id: uid }).pluck('zona')) as string[]).sort();
    return { rol: 'supervisor', zonas: zonas.length ? zonas : null };
  }

  private async hayColumna(trx: Knex.Transaction, rel: string, col: string): Promise<boolean> {
    const { rows } = (await trx.raw(
      `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass(?) AND attname = ? AND NOT attisdropped) AS ok`,
      [rel, col],
    )) as { rows: { ok: boolean }[] };
    return !!rows[0]?.ok;
  }

  private async existe(trx: Knex.Transaction, rel: string): Promise<boolean> {
    const { rows } = (await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [rel])) as { rows: { ok: boolean }[] };
    return !!rows[0]?.ok;
  }
}

/** La lectura de códigos cruzados, exportada para que el informe final (K) la llame sin pasar por HTTP. */
export async function leerCodigosCruzados(trx: Knex | Knex.Transaction, countId: string): Promise<CodigosCruzados> {
  const { rows: cols } = (await trx.raw(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_scan_log') AND attname = 'scanned_barcode' AND NOT attisdropped) AS con_codigo,
            EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_scan_log') AND attname = 'capture_kind' AND NOT attisdropped) AS con_tipo,
            to_regclass('${TABLA}') IS NOT NULL AS con_tabla`,
  )) as { rows: { con_codigo: boolean; con_tipo: boolean; con_tabla: boolean }[] };
  const c = cols[0];
  if (!c?.con_codigo || !c?.con_tabla) return { medido: false, motivo: 'Falta la migración de productos sin nombre (ICR.Z1.17).' };
  const sinDeshacer = c.con_tipo ? `AND COALESCE(l.capture_kind, '') <> 'undo'` : '';
  const { rows } = (await trx.raw(
    `WITH cap AS (
       SELECT l.scanned_barcode AS barcode, i.product_id, l.applied_by, count(*)::int AS veces
         FROM commercial.inventory_count_scan_log l
         JOIN commercial.inventory_count_items i ON i.id = l.item_id
        WHERE l.count_id = ?::uuid AND l.scanned_barcode IS NOT NULL AND i.product_id IS NOT NULL ${sinDeshacer}
        GROUP BY 1, 2, 3
     ),
     cat AS (
       SELECT DISTINCT x.barcode, p.id AS product_id, p.sku, p.nombre
         FROM (SELECT DISTINCT barcode FROM cap) x
         JOIN LATERAL (
           SELECT p.id, p.sku, p.nombre FROM public.products p WHERE p.barcode = x.barcode
           UNION
           SELECT p.id, p.sku, p.nombre
             FROM catalog.product_barcodes b JOIN public.products p ON p.id = b.product_id
            WHERE b.barcode = x.barcode AND b.deleted_at IS NULL
         ) p ON true
     )
     SELECT cap.barcode, cap.product_id, pr.sku, pr.nombre,
            CASE WHEN EXISTS (SELECT 1 FROM cat WHERE cat.barcode = cap.barcode) THEN 'cruzado' ELSE 'sin_ficha' END AS tipo,
            COALESCE((SELECT json_agg(json_build_object('product_id', cat.product_id, 'sku', cat.sku, 'nombre', cat.nombre) ORDER BY cat.nombre)
                        FROM cat WHERE cat.barcode = cap.barcode), '[]'::json) AS el_catalogo_dice,
            json_agg(json_build_object('user_id', cap.applied_by, 'nombre', COALESCE(us.nombre, us.username, cap.applied_by::text), 'veces', cap.veces)) AS quienes,
            sum(cap.veces)::int AS veces
       FROM cap
       JOIN public.products pr ON pr.id = cap.product_id
       LEFT JOIN identity.users us ON us.id = cap.applied_by
      WHERE NOT EXISTS (SELECT 1 FROM cat WHERE cat.barcode = cap.barcode AND cat.product_id = cap.product_id)
      GROUP BY cap.barcode, cap.product_id, pr.sku, pr.nombre
      ORDER BY sum(cap.veces) DESC, cap.barcode`,
    [countId],
  )) as {
    rows: {
      barcode: string;
      product_id: string;
      sku: string | null;
      nombre: string | null;
      tipo: 'cruzado' | 'sin_ficha';
      el_catalogo_dice: CodigoCruzado['el_catalogo_dice'];
      quienes: CodigoCruzado['quienes'];
      veces: number;
    }[];
  };
  const { rows: alguno } = (await trx.raw(
    `SELECT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log WHERE count_id = ?::uuid AND scanned_barcode IS NOT NULL) AS hay`,
    [countId],
  )) as { rows: { hay: boolean }[] };
  return {
    medido: true,
    sin_codigo_escaneado: !alguno[0]?.hay,
    codigos: rows.map((r) => ({
      barcode: r.barcode,
      tipo: r.tipo,
      el_catalogo_dice: r.el_catalogo_dice ?? [],
      era: { product_id: r.product_id, sku: r.sku, nombre: r.nombre },
      quienes: r.quienes ?? [],
      veces: Number(r.veces),
    })),
  };
}

function aPendiente(f: FilaPendiente): PendienteSinNombre {
  const cuando = f.client_captured_at ?? f.created_at;
  return {
    id: f.id,
    scan_uuid: f.scan_uuid,
    barcode: f.barcode,
    motivo: f.reason_code || f.reason ? (f.reason ?? 'El servidor no la aceptó.') : null,
    motivo_codigo: f.reason_code ?? (f.reason ? 'SIN_CODIGO' : null),
    producto: f.product_id ? { product_id: f.product_id, sku: f.product_sku, product_name: f.product_name } : null,
    cantidad: Number(f.quantity),
    unit: f.unit,
    vuelta: f.capture_pass == null ? null : Number(f.capture_pass),
    aisle_id: f.aisle_id,
    anaquel: f.aisle_id ? (f.anaquel ?? 'Anaquel sin código') : 'Sin rack',
    zona: f.zona,
    bin_id: f.bin_id,
    nivel_codigo: f.nivel_codigo,
    nivel: f.nivel == null ? null : Number(f.nivel),
    contado_por: f.counted_by,
    contado_por_nombre: f.contado_por_nombre ?? 'Alguien sin nombre',
    cuando: new Date(cuando).toISOString(),
  };
}

function cuerpoDe(e: unknown): Record<string, unknown> | null {
  if (!(e instanceof HttpException)) return null;
  const r = e.getResponse();
  return r && typeof r === 'object' ? (r as Record<string, unknown>) : null;
}

/** `[ICR.8E.1]` Código y texto del rechazo, a la medida de sus columnas. Siempre hay código: es lo que la distingue. */
function motivoDe(e: HttpException): { code: string; texto: string } {
  const c = cuerpoDe(e);
  const m = Array.isArray(c?.['message']) ? (c['message'] as unknown[]).join(' · ') : c?.['message'] ?? e.message;
  return { code: (typeof c?.['code'] === 'string' && c['code'] ? c['code'] : `HTTP_${e.getStatus()}`).slice(0, 64), texto: String(m || 'El servidor no la aceptó.').slice(0, 300) };
}

export function esCodigoDesconocido(e: unknown): boolean {
  if (!(e instanceof HttpException) || e.getStatus() !== 404) return false;
  return cuerpoDe(e)?.code === CODIGO_DESCONOCIDO;
}

function horaValida(v: unknown): string | null {
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return null;
  const ahora = Date.now();
  if (t < ahora - 30 * 86_400_000 || t > ahora + 86_400_000) return null;
  return new Date(t).toISOString();
}
