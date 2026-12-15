import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import type {
  FiscalDeshacerReclamoRepDto, FiscalReclamarRepDto, FiscalReclamoHechoDto, FiscalReclamoRepDto, FiscalRepPorReclamarDto,
} from '@megadulces/contracts';
import { SQL_RECLAMOS_VIVOS, sqlRepPorReclamar, armarRepPorReclamar, type FilaSinRep, type ReclamoVivo } from './rep-por-reclamar';

const RFC = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;
const MAX_FACTURAS = 500;

/**
 * `[PGP.259]` **REP por reclamar**: la lista (lee) y el reclamo a cada proveedor (escribe en `fiscal.rep_claims`).
 * Lo reclama Contabilidad (Edgar, 2026-12-14). Leer pide `FISCAL_CONCILIACION_VER`; marcar y deshacer,
 * `FISCAL_REP_RECLAMAR` (el controlador).
 */
@Injectable()
export class RepPorReclamarService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  /** `desde` (YYYY-MM-DD) por omisión es el 1 de enero del año en curso. */
  async lista(desde?: string): Promise<FiscalRepPorReclamarDto> {
    return this.tk.run((trx) => this.leer(trx, desde));
  }

  /**
   * `[CPAG.3]` La misma lista para un tenant dado, sin petición de por medio: la usa el barrido nocturno de Maat
   * (`ConciliacionService.scanForTenant`), para que Maat marque exactamente las vencidas que ve la pantalla.
   */
  async listaDelTenant(tenantId: string, desde?: string): Promise<FiscalRepPorReclamarDto> {
    return this.tk.run(tenantId, (trx) => this.leer(trx, desde));
  }

  private async leer(trx: Knex | Knex.Transaction, desde?: string): Promise<FiscalRepPorReclamarDto> {
    const hoy = todayMx();
    const d = desde && /^\d{4}-\d{2}-\d{2}$/.test(desde) ? desde : `${hoy.slice(0, 4)}-01-01`;
    // Sin alguna de las fuentes (dev, CI) no se mide nada: decir «0 por reclamar» sería pintar lo no medido.
    const { rows: [f] } = await trx.raw(`SELECT array_remove(ARRAY[
        CASE WHEN to_regclass('analytics.v_rep_de_factura') IS NULL THEN 'analytics.v_rep_de_factura' END,
        CASE WHEN to_regclass('contpaqi_ods.add_pagos_doc_rel') IS NULL THEN 'contpaqi_ods.add_pagos_doc_rel' END,
        CASE WHEN to_regclass('analytics.mv_supplier_invoice_application') IS NULL THEN 'analytics.mv_supplier_invoice_application' END,
        CASE WHEN to_regclass('kepler_ods.kdxf') IS NULL THEN 'kepler_ods.kdxf' END,
        CASE WHEN to_regclass('fiscal.rep_claims') IS NULL THEN 'fiscal.rep_claims' END], NULL) AS faltan`);
    if (f?.faltan?.length) throw new ServiceUnavailableException(`No se puede medir: falta ${f.faltan.join(', ')} en esta base.`);
    const { rows: [h] } = await trx.raw(`
      SELECT (SELECT to_char(max(_synced_at) AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') FROM contpaqi_ods.add_pagos_doc_rel) AS replica,
             (SELECT to_char(max(created_at) AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') FROM fiscal.cfdi_payment_links) AS sat,
             to_regclass('analytics.v_contpaqi_cfdi_poliza') IS NOT NULL AS egresos`);
    const filas = (await trx.raw(sqlRepPorReclamar(!!h?.egresos), [d])).rows as FilaSinRep[];
    const reclamos = (await trx.raw(SQL_RECLAMOS_VIVOS)).rows as ReclamoVivo[];
    return armarRepPorReclamar(filas, {
      desde: d, hoy, reclamos,
      fuentes: { replica_contpaqi_hasta: h?.replica ?? null, descarga_sat_hasta: h?.sat ?? null, egresos_contpaqi: !!h?.egresos },
    });
  }

  /**
   * Marca a un proveedor como reclamado hoy con las facturas que se le pidieron. Repetirlo el mismo día no duplica:
   * devuelve el reclamo que ya existía. Cada UUID tiene que ser una factura recibida de ese proveedor.
   */
  async reclamar(dto: FiscalReclamarRepDto): Promise<FiscalReclamoHechoDto> {
    const quien = this.quien();
    const rfc = String(dto?.emisor_rfc ?? '').trim().toUpperCase();
    if (!RFC.test(rfc)) throw new BadRequestException('El RFC del proveedor no es válido.');
    const uuids = [...new Set((Array.isArray(dto?.uuids) ? dto.uuids : []).map((u) => String(u ?? '').trim().toUpperCase()).filter(Boolean))];
    if (!uuids.length) throw new BadRequestException('Indica al menos una factura.');
    if (uuids.length > MAX_FACTURAS) throw new BadRequestException(`Son más de ${MAX_FACTURAS} facturas: divide el reclamo.`);
    const nota = dto?.note ? String(dto.note).trim().slice(0, 500) || null : null;
    const hoy = todayMx();

    return this.tk.run(async (trx) => {
      const { rows: suyas } = await trx.raw(
        `SELECT DISTINCT upper(c.uuid::text) AS uk FROM fiscal.cfdis c
          WHERE c.rol = 'recibidas' AND upper(btrim(c.emisor_rfc)) = ? AND upper(c.uuid::text) = ANY(?::text[])`,
        [rfc, uuids],
      );
      if (suyas.length !== uuids.length) {
        const ok = new Set((suyas as { uk: string }[]).map((r) => r.uk));
        const ajenas = uuids.filter((u) => !ok.has(u));
        throw new BadRequestException(`${ajenas.length} factura(s) no son de ${rfc}: vuelve a cargar la lista.`);
      }
      const { rows: [nuevo] } = await trx.raw(
        `INSERT INTO fiscal.rep_claims (tenant_id, emisor_rfc, invoice_uuids, claimed_on, note, claimed_by, created_by, updated_by)
         VALUES (current_tenant_id(), ?, ?::text[], ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, emisor_rfc, claimed_on) WHERE reversed_at IS NULL AND deleted_at IS NULL DO NOTHING
         RETURNING id::text AS id`,
        [rfc, uuids, hoy, nota, quien, quien, quien],
      );
      const reclamo = await this.leerReclamo(trx, nuevo?.id ?? null, rfc, hoy);
      if (!reclamo) throw new ServiceUnavailableException('No se pudo leer el reclamo recién hecho: vuelve a cargar la lista.');
      return { reclamo, ya_existia: !nuevo };
    });
  }

  /** Deshace un reclamo: no lo borra, lo marca revertido con quién, cuándo y por qué. Repetirlo no falla. */
  async deshacer(dto: FiscalDeshacerReclamoRepDto): Promise<{ id: string; revertido: true }> {
    const quien = this.quien();
    const id = String(dto?.id ?? '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new BadRequestException('Reclamo no válido.');
    const nota = String(dto?.note ?? '').trim();
    if (nota.length < 4) throw new BadRequestException('Escribe por qué se deshace el reclamo.');
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `UPDATE fiscal.rep_claims SET reversed_at = now(), reversed_by = ?, reverse_note = ?, updated_at = now(), updated_by = ?
          WHERE id = ? AND reversed_at IS NULL AND deleted_at IS NULL RETURNING id`,
        [quien, nota.slice(0, 500), quien, id],
      );
      if (!rows.length) {
        const { rows: [ya] } = await trx.raw(`SELECT reversed_at IS NOT NULL AS revertido FROM fiscal.rep_claims WHERE id = ?`, [id]);
        if (!ya) throw new NotFoundException('Ese reclamo no existe.');
      }
      return { id, revertido: true as const };
    });
  }

  private quien(): string {
    const u = this.tenantCtx.get()?.userId;
    if (!u) throw new ForbiddenException('Sin usuario en la sesión: vuelve a entrar.');
    return u;
  }

  private async leerReclamo(
    trx: Knex | Knex.Transaction, id: string | null, rfc: string, hoy: string,
  ): Promise<FiscalReclamoRepDto | null> {
    const { rows: [r] } = await trx.raw(
      `SELECT r.id::text AS id, to_char(r.claimed_on, 'YYYY-MM-DD') AS claimed_on, cardinality(r.invoice_uuids)::int AS facturas,
              COALESCE(NULLIF(btrim(u.nombre), ''), u.username) AS claimed_by
         FROM fiscal.rep_claims r LEFT JOIN identity.users u ON u.id = r.claimed_by AND u.tenant_id = r.tenant_id
        WHERE ${id ? 'r.id = ?' : 'r.emisor_rfc = ? AND r.claimed_on = ? AND r.reversed_at IS NULL AND r.deleted_at IS NULL'}`,
      id ? [id] : [rfc, hoy],
    );
    return r ? { id: r.id, claimed_on: r.claimed_on, claimed_by: r.claimed_by ?? null, facturas: Number(r.facturas) } : null;
  }
}
