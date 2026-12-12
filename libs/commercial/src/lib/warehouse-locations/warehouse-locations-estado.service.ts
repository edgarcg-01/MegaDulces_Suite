import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  LOCATION_ESTADO_BATCH_MAX,
  LOCATION_MOTIVO_MAX,
  LOCATION_MOTIVO_MIN,
  LOCATION_AISLE_RE,
  LOCATION_RACK_RE,
  isLocationEstado,
  normalizeLocationCode,
  type LocationEstado,
  type SetLocationEstadoBody,
  type SetLocationEstadoResult,
} from '@megadulces/contracts';
import { existenciaDeProductos } from './warehouse-locations-existencia';
import { almacenDeUbicaciones } from './warehouse-locations-scope';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Fila {
  id: string;
  code: string;
  estado: LocationEstado;
  motivo_estado: string | null;
  rack_code: string;
  pasillo_code: string;
}

function conflicto(code: string, message: string, extra: Record<string, unknown> = {}): ConflictException {
  return new ConflictException({ code, message, ...extra });
}

/**
 * `[UB.VN.3]` `[UB.VN.4]` El ciclo completo de una ubicación: darla de baja, bloquearla y volver
 * a darla de alta, **desde el sistema**.
 *
 * Nace el 2026-12-12 porque no existía: de **1,115 ubicaciones en prod, cero se habían dado de
 * baja nunca desde el sistema**. La única escritura de `estado='baja'` vivía dentro de una
 * revisión de mapa, y en prod **nunca se abrió una revisión**. Las bajas y las altas de Padre
 * Hidalgo se hicieron por SQL contra la base.
 *
 * Esto NO reemplaza a la revisión del mapa, que es el recorrido rack por rack del piso. Es la
 * acción suelta: corregir un alta equivocada, bloquear un anaquel en obra, devolver al mapa lo
 * que se bajó de más.
 */
@Injectable()
export class WarehouseLocationsEstadoService {
  private readonly logger = new Logger(WarehouseLocationsEstadoService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  private uid(): string {
    const u = this.tenantCtx.get()?.userId;
    if (!u) throw new BadRequestException('No se sabe quién eres: vuelve a iniciar sesión.');
    return u;
  }

  /**
   * La existencia de unos productos en el almacén. `protected` **a propósito**: es la costura que
   * deja a la prueba de integración poner una existencia conocida —o hacerla fallar— sin sembrar
   * Kepler. Sin esta costura, la negativa «no se da de baja con existencia» no se puede ejercer.
   */
  protected async existencia(trx: Knex, warehouseId: string, productIds: string[]): Promise<Map<string, number>> {
    return existenciaDeProductos(trx, warehouseId, productIds);
  }

  async setEstado(body: SetLocationEstadoBody): Promise<SetLocationEstadoResult> {
    this.tenantCtx.requireTenantId();
    if (!body || !UUID.test(String(body.warehouse_id ?? ''))) throw new BadRequestException('warehouse_id inválido');
    const warehouseId = String(body.warehouse_id).toLowerCase();
    if (!isLocationEstado(body.estado)) throw new BadRequestException(`Estado desconocido: ${String(body.estado)}`);
    const estado: LocationEstado = body.estado;

    // El motivo lo exige `ck_wh_bins_motivo`: sin él la base rechaza la fila, no el servidor.
    const motivo = String(body.motivo ?? '').trim();
    if (estado !== 'activa') {
      if (motivo.length < LOCATION_MOTIVO_MIN) {
        throw new BadRequestException(
          `Escribe por qué ${estado === 'baja' ? 'se dan de baja' : 'se bloquean'} (al menos ${LOCATION_MOTIVO_MIN} caracteres).`,
        );
      }
      if (motivo.length > LOCATION_MOTIVO_MAX) {
        throw new BadRequestException(`El motivo no puede pasar de ${LOCATION_MOTIVO_MAX} caracteres.`);
      }
    }
    // Dar de baja es lo único que saca ubicaciones del mapa: se confirma.
    if (estado === 'baja' && body.confirmo !== true) {
      throw new BadRequestException({
        code: 'CONFIRMACION_REQUERIDA',
        message: 'Confirma que estas ubicaciones no existen en el piso para darlas de baja.',
      });
    }

    if (body.pasillos != null && !Array.isArray(body.pasillos)) throw new BadRequestException('pasillos debe ser una lista de códigos de pasillo (TA).');
    if (body.racks != null && !Array.isArray(body.racks)) throw new BadRequestException('racks debe ser una lista de códigos de rack (TA01).');
    if (body.bin_ids != null && !Array.isArray(body.bin_ids)) throw new BadRequestException('bin_ids debe ser una lista.');
    const pasillos = [...new Set((body.pasillos ?? []).map((x) => normalizeLocationCode(x)))];
    const malosP = pasillos.filter((x) => !LOCATION_AISLE_RE.test(x));
    if (malosP.length) throw new BadRequestException(`No son códigos de pasillo (zona y letra, como TA): ${malosP.slice(0, 5).join(', ')}`);
    const racks = [...new Set((body.racks ?? []).map((x) => normalizeLocationCode(x)))];
    const malos = racks.filter((x) => !LOCATION_RACK_RE.test(x));
    if (malos.length) throw new BadRequestException(`No son códigos de rack (zona, pasillo y 2 dígitos, como TA01): ${malos.slice(0, 5).join(', ')}`);
    const binIds = [...new Set((body.bin_ids ?? []).map((x) => String(x).toLowerCase()))];
    if (binIds.some((x) => !UUID.test(x))) throw new BadRequestException('bin_ids trae un id inválido.');
    if (!pasillos.length && !racks.length && !binIds.length) throw new BadRequestException('Elige al menos un pasillo, un rack o una ubicación.');

    const ctx = {
      visibles: await this.scope.warehouseIds({}, 'warehouse/locations', 'almacen'),
      resuelto: await this.scope.current('almacen'),
    };
    const uid = this.uid();

    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, warehouseId, true);

      // ⛔ A diferencia del cambio de tipo, aquí NO se filtra `estado <> 'baja'`: dar de alta
      // tiene que poder encontrar justamente las que están de baja.
      const filas = (await trx.raw(
        `SELECT b.id, b.code, b.estado, b.motivo_estado,
                COALESCE(b.zona, chr(63)) || COALESCE(b.pasillo, chr(63)) AS pasillo_code,
                COALESCE(b.zona, chr(63)) || COALESCE(b.pasillo, chr(63)) || lpad(COALESCE(b.rack, 0)::text, 2, '0') AS rack_code
           FROM commercial.warehouse_bins b
          WHERE b.warehouse_id = ? AND b.familia = 'ubicacion'
            AND (b.id = ANY(?::uuid[])
                 OR (b.rack IS NOT NULL
                     AND COALESCE(b.zona, chr(63)) || COALESCE(b.pasillo, chr(63)) || lpad(COALESCE(b.rack, 0)::text, 2, '0') = ANY(?::text[]))
                 OR (b.zona IS NOT NULL AND b.pasillo IS NOT NULL
                     AND COALESCE(b.zona, chr(63)) || COALESCE(b.pasillo, chr(63)) = ANY(?::text[])))
          ORDER BY b.pick_sequence NULLS LAST, b.code
          FOR UPDATE`,
        [wh.id, binIds, racks, pasillos],
      )).rows as Fila[];

      const faltanBins = binIds.filter((id) => !filas.some((f) => f.id === id));
      const faltanRacks = racks.filter((rc) => !filas.some((f) => f.rack_code === rc));
      const faltanPasillos = pasillos.filter((pc) => !filas.some((f) => f.pasillo_code === pc));
      if (faltanBins.length || faltanRacks.length || faltanPasillos.length) {
        const que = [
          faltanPasillos.length ? `pasillo${faltanPasillos.length === 1 ? '' : 's'} ${faltanPasillos.slice(0, 5).join(', ')}` : '',
          faltanRacks.length ? `rack${faltanRacks.length === 1 ? '' : 's'} ${faltanRacks.slice(0, 5).join(', ')}` : '',
          faltanBins.length ? `${faltanBins.length} ubicaci${faltanBins.length === 1 ? 'ón' : 'ones'}` : '',
        ].filter(Boolean).join(' y ');
        throw new NotFoundException(`No existen en ${wh.name}: ${que}.`);
      }
      if (filas.length > LOCATION_ESTADO_BATCH_MAX) {
        throw new BadRequestException(`Son ${filas.length} ubicaciones; el tope por cambio es ${LOCATION_ESTADO_BATCH_MAX}.`);
      }

      const porCambiar = filas.filter((f) => f.estado !== estado);
      const yaEstaban = filas.length - porCambiar.length;
      let quitadas = 0;

      if (estado === 'baja' && porCambiar.length) {
        quitadas = await this.quitarAsignaciones(trx, wh, porCambiar, uid);
      }

      if (porCambiar.length) {
        await trx('commercial.warehouse_bins')
          .whereIn('id', porCambiar.map((f) => f.id))
          .update({
            estado,
            // `ck_wh_bins_estado_active`: la bandera y el estado se mueven JUNTOS o la base rechaza.
            active: estado !== 'baja',
            // `ck_wh_bins_motivo`: sólo `activa` admite motivo nulo.
            motivo_estado: estado === 'activa' ? null : motivo,
            updated_by: uid,
            updated_at: trx.fn.now(),
          });
      }

      this.logger.log(
        `[UB.VN.3] ${wh.code}: ${porCambiar.length} ubicaciones a «${estado}» (${yaEstaban} ya estaban, ${quitadas} asignaciones quitadas).`,
      );

      return {
        estado,
        cambiadas: porCambiar.length,
        ya_estaban: yaEstaban,
        asignaciones_quitadas: quitadas,
        ubicaciones: filas.map((f) => ({
          id: f.id,
          code: f.code,
          estado: f.estado === estado ? f.estado : estado,
          motivo_estado: f.estado === estado ? f.motivo_estado : estado === 'activa' ? null : motivo,
        })),
      };
    });
  }

  /**
   * Quita las asignaciones de las ubicaciones que se dan de baja — y **se niega si alguna tiene
   * existencia**. El sistema no borra un lugar donde hay mercancía: primero se mueve.
   *
   * ⛔ Si no se puede medir la existencia, se frena con `EXISTENCIA_NO_MEDIDA`. No medido no es
   * cero (ADR-056).
   */
  private async quitarAsignaciones(
    trx: Knex,
    wh: { id: string; name: string },
    filas: Fila[],
    uid: string,
  ): Promise<number> {
    const binIds = filas.map((f) => f.id);
    const asign = (await trx('commercial.bin_assignments as a')
      .leftJoin('catalog.products as p', 'p.id', 'a.product_id')
      .whereIn('a.bin_id', binIds)
      .whereNull('a.deleted_at')
      .select('a.id', 'a.bin_id', 'a.product_id', 'p.nombre', 'p.sku')) as Array<{
      id: string;
      bin_id: string;
      product_id: string;
      nombre: string | null;
      sku: string | null;
    }>;
    if (!asign.length) return 0;

    const productos = [...new Set(asign.map((a) => a.product_id))];
    let ex: Map<string, number>;
    try {
      ex = await this.existencia(trx, wh.id, productos);
    } catch (e) {
      this.logger.warn(`[UB.VN.3] existencia no medida al dar de baja en ${wh.name}: ${(e as Error).message}`);
      throw conflicto(
        'EXISTENCIA_NO_MEDIDA',
        'No se pudo leer la existencia de los productos asignados; no se da de baja sin saberlo. Intenta en un momento.',
        { con_existencia: [] },
      );
    }

    const conEx = asign.filter((a) => (ex.get(a.product_id) ?? 0) > 0);
    if (conEx.length) {
      const porId = new Map(filas.map((f) => [f.id, f.code]));
      const nombres = [...new Set(conEx.map((a) => a.nombre ?? a.sku ?? a.product_id))];
      throw conflicto(
        'UBICACION_CON_EXISTENCIA',
        `No se dan de baja: ${nombres.length} ${nombres.length === 1 ? 'producto asignado ahí tiene' : 'productos asignados ahí tienen'} existencia (${nombres.slice(0, 3).join(', ')}${nombres.length > 3 ? '…' : ''}). Búscalos y cámbialos de lugar primero.`,
        {
          con_existencia: conEx.slice(0, 50).map((a) => ({
            code: porId.get(a.bin_id) ?? a.bin_id,
            product_id: a.product_id,
            sku: a.sku,
            existencia: ex.get(a.product_id) ?? 0,
          })),
        },
      );
    }

    // `ck_bin_assignments_deleted`: `deleted_at` y `deleted_by` van juntos o la base rechaza.
    return Number(
      await trx('commercial.bin_assignments')
        .whereIn('id', asign.map((a) => a.id))
        .update({ deleted_at: trx.fn.now(), deleted_by: uid, updated_by: uid, updated_at: trx.fn.now() }),
    );
  }
}
