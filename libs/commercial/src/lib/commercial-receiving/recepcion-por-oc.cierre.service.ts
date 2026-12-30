import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  warehouseName,
  type CerrarRecepcionRequest,
  type CierreDeLaOcResponse,
  type CierreHecho,
  type EstadoDelCierre,
  type RenglonDelCierre,
} from '@megadulces/contracts';
import { AREA_RECEPCION } from './recepcion-por-oc.area';
import type { RenglonDelVale } from './kepler-orden-entrada';
import { leerFichas } from './receiving-boxes.service';
import { leerValeDeLaOc, mismoSku } from './vale-de-la-oc';
import { llaveDelCierre } from './recepcion-por-oc.service';
import { OrdenEntradaKeplerService } from './orden-entrada-kepler.service';
import { AvisoAComprasService } from './aviso-a-compras.service';
import { pasarDiferenciasACompras, type PasadoACompras } from './reclamos-de-la-oc';
import {
  caducidadMasProxima,
  cuadrarConElVale,
  recibidoPorProducto,
  TIPO_INTERRUPTOR,
  type RecibidoDelProducto,
  type RenglonRecibidoDeLaOc,
} from './orden-entrada-kepler.pasada';

const FOLIO = /^[0-9A-Za-z-]{1,20}$/;

interface Vistazo {
  recibido: RecibidoDelProducto[] | null;
  motivoSinRecibido: string | null;
  nombres: Map<string, { nombre: string | null; unidad_base: string }>;
  /** La caja de cada producto que la ficha confirma. */
  cajas: Map<string, { unidad: string; uxc: number }>;
  caducidad: string | null;
  vales: Array<{ serie: number; folio: string; estado: string }>;
  vale: { serie: number; folio: string; estado: string } | null;
  delVale: RenglonDelVale[];
  diferencias: string[];
  escribe: boolean;
}

/**
 * `[PQ.112.6]` **Cerrar la recepción de una OC** (E4c, anexo R §9b; DR29–DR31).
 *
 *  · `vista`: lo recibido por producto en unidad base contra el vale que Recepción capturó en Kepler (del ODS), con las
 *    diferencias renglón por renglón, antes de cerrar (DR29).
 *  · `cerrar`: UNA fila en `commercial.purchase_entry_kepler_writes`, con lo recibido congelado. Con diferencias exige
 *    que la persona las confirme. Repetirlo devuelve el mismo cierre (la OC es la llave). Después de cerrar ya no se
 *    registra ni se anula nada de esa OC (`RecepcionPorOcService.asegurarAbierta`).
 *  · Si el interruptor `orden_entrada` de la sucursal está apagado, se cierra en sombra (`a_mano`: Recepción captura la
 *    orden). Encendido, queda `pendiente` y la escribe la pasada (E4d), que vuelve a cuadrar contra el vale VIVO. Si el
 *    vale del ODS ya no cuadra, queda `a_mano` desde el cierre (DR31).
 *  · Lo que no cuadra con el vale pasa a Compras en la misma transacción, un renglón por producto (`[PQ.112.19]`, Edgar
 *    2026-12-29): si no se puede pasar, no se cierra. Sin vale todavía, se compara cuando Recepción lo capture
 *    (`OrdenEntradaKeplerService.compararCerradas`).
 *  · Alcance por sucursal con ScopeService; la RLS forzada aísla el tenant.
 */
@Injectable()
export class RecepcionPorOcCierreService {
  private readonly logger = new Logger(RecepcionPorOcCierreService.name);

  constructor(
    private readonly tenantKnex: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
    /** E4d. Opcional para la prueba contra base real, que no escribe en Kepler. */
    @Optional() private readonly orden?: OrdenEntradaKeplerService,
    @Optional() private readonly aviso?: AvisoAComprasService,
  ) {}

  /** `GET commercial/receiving/oc/:folio/closing?sucursal=` */
  async vista(folioRaw: string, sucursalRaw: string): Promise<CierreDeLaOcResponse> {
    const sucursal = this.sucursal(sucursalRaw);
    const folio = this.folio(folioRaw);
    await this.scope.assertCanRead('warehouse', sucursal, AREA_RECEPCION);
    return this.tenantKnex.run(async (trx) => this.respuesta(trx, sucursal, folio, await this.vistazo(trx, sucursal, folio)));
  }

  /** `POST commercial/receiving/oc/:folio/close` */
  async cerrar(folioRaw: string, body: CerrarRecepcionRequest): Promise<CierreDeLaOcResponse> {
    const sucursal = this.sucursal(body?.sucursal);
    const folio = this.folio(folioRaw);
    await this.scope.assertCanWrite('warehouse', sucursal, AREA_RECEPCION);
    const tenantId = this.tenantCtx.requireTenantId();
    const quien = this.tenantCtx.get()?.username ?? null;
    if (!quien) throw new BadRequestException('No se sabe quién cierra: vuelve a entrar.');

    let paraCompras: PasadoACompras | null = null;
    const res = await this.tenantKnex.run(async (trx) => {
      // Dos cierres a la vez de la misma OC (doble toque, dos personas): el segundo espera y ve el primero.
      // Exclusivo: espera a los registros y anulaciones en curso de esta OC (que lo toman compartido) y frena los nuevos.
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [llaveDelCierre(tenantId, sucursal, folio)]);
      if (await this.cierre(trx, sucursal, folio)) return this.respuesta(trx, sucursal, folio, await this.vistazo(trx, sucursal, folio));
      const v = await this.vistazo(trx, sucursal, folio);
      if (!v.recibido) throw new BadRequestException(v.motivoSinRecibido ?? 'No hay nada recibido en esta OC.');
      if (v.diferencias.length && body?.confirmo_diferencias !== true) {
        throw new ConflictException('Lo recibido no cuadra con el vale de Kepler. Revisa las diferencias y confirma para cerrar.');
      }
      const lugar = warehouseName(sucursal) || `la sucursal ${sucursal}`;
      const [estado, nota]: [EstadoDelCierre, string] = !v.escribe
        ? ['a_mano', `En sombra: la escritura de la orden de entrada a Kepler de ${lugar} está apagada; Recepción la captura`]
        : v.diferencias.length
          ? ['a_mano', `No cuadra con ${v.vale ? 'el vale ' + v.vale.folio : 'los vales de la OC'} (la Suite sólo escribe lo que cuadra): Recepción captura la orden. ${v.diferencias.join('; ')}`]
          : ['pendiente', v.vale ? `Cerrada: la siguiente pasada escribe la orden contra el vale ${v.vale.folio}` : 'Cerrada: la pasada escribe la orden cuando Recepción capture el vale'];
      const ahora = new Date().toISOString();
      const [fila] = await trx('commercial.purchase_entry_kepler_writes').insert({
        tenant_id: tenantId, sucursal, oc_folio: folio, received: JSON.stringify(v.recibido), nearest_expiry: v.caducidad,
        status: estado, note: nota, closed_by: quien, closed_at: ahora, created_by: quien, updated_by: quien,
        // Sin vale contra el que comparar (falta capturarlo, o hay varios) lo compara la pasada cuando se sepa cuál es.
        compared_at: v.vale ? ahora : null,
      }).returning('id');
      if (v.vale) {
        paraCompras = await pasarDiferenciasACompras(trx as Knex.Transaction, {
          tenantId, cierreId: fila.id, sucursal, ocFolio: folio, vale: v.vale, delVale: v.delVale, recibido: v.recibido, cerradaEn: ahora,
        }, { userId: this.tenantCtx.get()?.userId ?? null });
      }
      this.logger.log(`[PQ.112.6] OC ${folio} de ${sucursal} cerrada por ${quien}: ${v.recibido.length} producto(s), ${estado}`);
      return this.respuesta(trx, sucursal, folio, v);
    });
    if (paraCompras && this.aviso) void this.aviso.avisar(tenantId, paraCompras);
    // E4d: ya confirmado el cierre, la pasada lleva la orden a Kepler. Quien cierra no espera a Kepler: si falla, la fila
    // queda en la bandeja y la toma la siguiente pasada (el oyente del worker).
    if (res.cierre?.estado === 'pendiente' && this.orden) {
      void this.orden.pasada(tenantId)
        .catch((e: unknown) => this.logger.error(`[PQ.112.6] la pasada de la orden de entrada tras cerrar falló: ${(e as Error)?.message}`));
    }
    return res;
  }

  // ── Lectura ────────────────────────────────────────────────────────────────────────────────────────────────

  private async vistazo(trx: Knex, sucursal: string, folio: string): Promise<Vistazo> {
    const { rows: lineas } = await trx.raw(
      `SELECT s.sku, s.nombre, s.unidad_base, s.sueltas::text AS sueltas, s.kilos::text AS kilos,
              COALESCE((SELECT sum(b.uxc) FROM commercial.receiving_boxes b WHERE b.scan_line_id = s.id AND b.estado = 'vigente'), 0)::text AS piezas,
              (SELECT to_char(min(b.caducidad), 'YYYY-MM-DD') FROM commercial.receiving_boxes b WHERE b.scan_line_id = s.id AND b.estado = 'vigente') AS caducidad
         FROM commercial.receiving_scan_lines s
        WHERE s.sucursal = ? AND s.oc_folio = ? AND s.estado = 'vigente'`, [sucursal, folio]);
    type Linea = { sku: string; nombre: string | null; unidad_base: string; sueltas: string; kilos: string | null; piezas: string; caducidad: string | null };
    const ls = lineas as Linea[];
    const nombres = new Map<string, { nombre: string | null; unidad_base: string }>();
    for (const l of ls) if (!nombres.has(mismoSku(l.sku))) nombres.set(mismoSku(l.sku), { nombre: l.nombre, unidad_base: l.unidad_base });
    const entrada: RenglonRecibidoDeLaOc[] = ls.map((l) => ({ sku: l.sku, sueltas: l.sueltas, kilos: l.kilos, piezasEnCajas: l.piezas }));
    const rec = entrada.length ? recibidoPorProducto(entrada) : { ok: false as const, motivo: 'No hay nada recibido en esta OC.' };

    const { vales, vale, motivo, renglones: delVale } = await leerValeDeLaOc(trx, sucursal, folio);
    // Lo que el vale trae y no se recibió también dice su nombre y su unidad.
    const cajas = new Map<string, { unidad: string; uxc: number }>();
    for (const f of await leerFichas(trx, sucursal, [...new Set([...delVale, ...ls].map((r) => String(r.sku).trim()))])) {
      if (f.caja) cajas.set(mismoSku(f.sku), f.caja);
      if (!nombres.has(mismoSku(f.sku))) nombres.set(mismoSku(f.sku), { nombre: f.nombre, unidad_base: f.unidad_base });
    }
    const diferencias: string[] = [];
    if (motivo) diferencias.push(motivo);
    if (vale && rec.ok) {
      const c = cuadrarConElVale(delVale, rec.valor);
      if (!c.ok) diferencias.push(...c.diferencias);
    }
    const { rows: sw } = await trx.raw(
      `SELECT encendida FROM commercial.kepler_push_switch WHERE sucursal = ? AND tipo = ?`, [sucursal, TIPO_INTERRUPTOR]);
    return {
      recibido: rec.ok ? rec.valor : null,
      motivoSinRecibido: rec.ok ? null : rec.motivo,
      nombres,
      cajas,
      caducidad: caducidadMasProxima(ls.map((l) => l.caducidad)),
      vales,
      vale,
      delVale,
      diferencias,
      escribe: (sw as Array<{ encendida: boolean }>)[0]?.encendida === true,
    };
  }

  private async cierre(trx: Knex, sucursal: string, folio: string): Promise<CierreHecho | null> {
    const { rows } = await trx.raw(
      `SELECT status AS estado, note AS nota, closed_by AS cerrada_por, voucher_folio AS vale_folio, entry_folio AS orden_folio,
              to_char(closed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS cerrada_at
         FROM commercial.purchase_entry_kepler_writes WHERE sucursal = ? AND oc_folio = ?`, [sucursal, folio]);
    return (rows[0] as CierreHecho | undefined) ?? null;
  }

  private async respuesta(trx: Knex, sucursal: string, folio: string, v: Vistazo): Promise<CierreDeLaOcResponse> {
    const { rows } = await trx.raw(
      `SELECT 1 FROM analytics.erp_purchase_orders WHERE tenant_id = ? AND sucursal = ? AND folio = ? LIMIT 1`,
      [this.tenantCtx.requireTenantId(), sucursal, folio]);
    const { rows: enCompras } = await trx.raw(
      `SELECT count(*)::int AS n FROM commercial.receiving_claims c JOIN commercial.purchase_entry_kepler_writes w ON w.id = c.entry_write_id
        WHERE w.sucursal = ? AND w.oc_folio = ?`, [sucursal, folio]);
    if (!rows.length) throw new NotFoundException(`No hay una OC ${folio} en ${warehouseName(sucursal) || sucursal}.`);

    // Un producto en dos renglones del vale se compara por su suma, y se ve una sola vez.
    const porSku = new Map<string, { sku: string; cantidad: number }>();
    for (const r of v.delVale) porSku.set(mismoSku(r.sku), { sku: r.sku, cantidad: (porSku.get(mismoSku(r.sku))?.cantidad ?? 0) + r.cantidad });
    const renglones: RenglonDelCierre[] = (v.recibido ?? []).map((p) => {
      const enVale = porSku.get(mismoSku(p.sku));
      const n = v.nombres.get(mismoSku(p.sku));
      return {
        sku: p.sku, nombre: n?.nombre ?? null, recibido: p.cantidad, unidad_base: n?.unidad_base ?? '',
        en_vale: enVale ? enVale.cantidad : null, unidad_vale: enVale ? n?.unidad_base ?? null : null, caja: v.cajas.get(mismoSku(p.sku)) ?? null,
        cuadra: !!enVale && Math.abs(enVale.cantidad - p.cantidad) <= 1e-6,
      };
    });
    const recibidos = new Set(renglones.map((r) => mismoSku(r.sku)));
    for (const r of porSku.values()) {
      if (recibidos.has(mismoSku(r.sku))) continue;
      const n = v.nombres.get(mismoSku(r.sku));
      renglones.push({ sku: r.sku, nombre: n?.nombre ?? null, recibido: 0, unidad_base: n?.unidad_base ?? '', en_vale: r.cantidad, unidad_vale: n?.unidad_base ?? null, caja: v.cajas.get(mismoSku(r.sku)) ?? null, cuadra: false });
    }
    return {
      sucursal, folio,
      cierre: await this.cierre(trx, sucursal, folio),
      escribe_la_suite: v.escribe,
      vale: v.vale ? { folio: v.vale.folio, estado: v.vale.estado } : null,
      vales: v.vales.length,
      renglones,
      diferencias: v.diferencias,
      en_compras: Number((enCompras as Array<{ n: number }>)[0]?.n ?? 0),
      caducidad_mas_proxima: v.caducidad,
    };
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
}
