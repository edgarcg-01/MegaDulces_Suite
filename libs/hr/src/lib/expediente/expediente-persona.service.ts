import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ObjectStorageService, TenantContextService, TenantKnexService, sanitizarNombre, validarAdjunto } from '@megadulces/platform-core';
import type { HrDocumentoDto, HrDocumentoNuevo, HrExpedientePersonaDto } from '@megadulces/contracts';
import { DOCUMENTOS_EXPEDIENTE, MAX_DOCUMENTO_BYTES, esCasillero } from '../talent/logic/expediente';

/** Lo que dura una URL firmada de descarga (la misma vida que en Reclutamiento). */
const VIDA_URL_S = 600;
const T = 'hr.person_documents';
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Fila {
  id: string; slot: string; filename: string; mime_type: string; storage_key: string;
  created_at: Date | string; created_by_name: string | null;
  retired_at: Date | string | null; retired_by_name: string | null; retire_reason: string | null;
}

/** Los obligatorios que le faltan, contra los documentos VIGENTES (los retirados no cuentan). Pura, para probarla. */
export function faltantesDePersona(slotsVigentes: readonly string[]): string[] {
  const hay = new Set(slotsVigentes);
  return DOCUMENTOS_EXPEDIENTE.filter((d) => d.obligatorio && !hay.has(d.key)).map((d) => d.key);
}

/**
 * `[AU.45]` El expediente de una persona de la Suite (identity.users): sus documentos en `hr.person_documents` y el
 * archivo en el bucket privado. El mismo catálogo de 12 casilleros que Reclutamiento (`DOCUMENTOS_EXPEDIENTE`) y las
 * mismas validaciones de archivo (PDF o imagen, máx. 10 MB). Retirar no borra: deja de contar, con motivo.
 * ⛔ Datos personales: el controlador lo gatea con `HR_EXPEDIENTE_VER` / `HR_EXPEDIENTE_GESTIONAR`.
 */
@Injectable()
export class HrExpedientePersonaService {
  private readonly logger = new Logger(HrExpedientePersonaService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly storage: ObjectStorageService,
  ) {}

  private run<R>(fn: (trx: Knex.Transaction) => Promise<R>): Promise<R> {
    return this.tk.run(this.tenantCtx.requireTenantId(), fn);
  }

  private quien(): { id: string | null; nombre: string | null } {
    const c = this.tenantCtx.get();
    return { id: c?.userId ?? null, nombre: c?.username ?? null };
  }

  /** La persona existe en ESTE tenant (RLS) y es una persona, no un dispositivo ni un cliente. */
  private async exigirPersona(trx: Knex.Transaction, userId: string): Promise<void> {
    if (!RE_UUID.test(userId)) throw new NotFoundException('Persona no encontrada.');
    const u = await trx('identity.users').where({ id: userId }).whereNull('deleted_at').whereIn('kind', ['interno', 'externo']).first('id');
    if (!u) throw new NotFoundException('Persona no encontrada.');
  }

  async expediente(userId: string): Promise<HrExpedientePersonaDto> {
    const filas = await this.run(async (trx) => {
      await this.exigirPersona(trx, userId);
      const rows: Fila[] = await trx(T).where({ user_id: userId }).orderBy('created_at', 'desc')
        .select('id', 'slot', 'filename', 'mime_type', 'storage_key', 'created_at', 'created_by_name', 'retired_at', 'retired_by_name', 'retire_reason');
      return rows;
    });
    const iso = (d: Date | string | null) => (d == null ? null : new Date(d).toISOString());
    const documentos: HrDocumentoDto[] = await Promise.all(filas.map(async (f) => ({
      llave: f.id, slot: f.slot, file_name: f.filename, content_type: f.mime_type,
      // Sólo los vigentes se pueden abrir: un documento retirado (equivocado, de otra persona) no se reparte.
      url: f.retired_at ? null : ((await this.storage.signedUrl(f.storage_key, VIDA_URL_S)) || null),
      en_bucket: true, origen: 'suite', recibido_en: iso(f.created_at), subido_por_nombre: f.created_by_name,
      vigente: !f.retired_at, retired_at: iso(f.retired_at), retired_by_name: f.retired_by_name, retire_reason: f.retire_reason,
    })));
    return {
      user_id: userId,
      casilleros: DOCUMENTOS_EXPEDIENTE.map((d) => ({ key: d.key, label: d.label, obligatorio: d.obligatorio })),
      documentos,
      faltantes: faltantesDePersona(filas.filter((f) => !f.retired_at).map((f) => f.slot)),
    };
  }

  async subir(userId: string, b: HrDocumentoNuevo): Promise<HrExpedientePersonaDto> {
    if (!esCasillero(b?.slot)) throw new BadRequestException(`slot: ${DOCUMENTOS_EXPEDIENTE.map((d) => d.key).join(', ')} u otro.`);
    const v = validarAdjunto(String(b?.file_base64 ?? ''), MAX_DOCUMENTO_BYTES);
    if (!v.ok) throw new BadRequestException(v.detalle);
    await this.run((trx) => this.exigirPersona(trx, userId));
    const nombre = sanitizarNombre(b.file_name, v.adjunto.contentType);
    // El archivo sube FUERA de la transacción (como en Reclutamiento); si el renglón falla, se borra del bucket.
    const { key } = await this.storage.putBuffer(v.adjunto.buffer, v.adjunto.contentType,
      `personas/${this.tenantCtx.requireTenantId()}/${userId}`, nombre);
    try {
      await this.run(async (trx) => {
        const q = this.quien();
        await trx(T).insert({
          tenant_id: this.tenantCtx.requireTenantId(), user_id: userId, slot: b.slot, filename: nombre,
          mime_type: v.adjunto.contentType, size_bytes: v.adjunto.sizeBytes, storage_key: key,
          created_by: q.id, created_by_name: q.nombre, updated_by: q.id,
        });
        await trx('identity.user_events').insert({
          tenant_id: this.tenantCtx.requireTenantId(), user_id: userId, event: 'expediente_documento_subido',
          detalle: JSON.stringify({ slot: b.slot, archivo: nombre }), actor_user_id: q.id, actor_username: q.nombre,
        });
      });
    } catch (e) {
      try { await this.storage.remove(key); } catch (err) {
        this.logger.warn(`[AU.45] no se pudo borrar ${key} del bucket tras un fallo: ${err instanceof Error ? err.message : String(err)}`);
      }
      throw e;
    }
    return this.expediente(userId);
  }

  async retirar(userId: string, b: { llave?: string; reason?: string }): Promise<HrExpedientePersonaDto> {
    const motivo = String(b?.reason ?? '').replace(/\s+/g, ' ').trim();
    if (motivo.length < 5) throw new BadRequestException('Escribe por qué se retira el documento (al menos 5 letras).');
    if (!b?.llave || !RE_UUID.test(b.llave)) throw new BadRequestException('Falta la llave del documento.');
    await this.run(async (trx) => {
      await this.exigirPersona(trx, userId);
      const q = this.quien();
      const n = await trx(T).where({ id: b.llave, user_id: userId }).whereNull('retired_at')
        .update({ retired_at: trx.fn.now(), retired_by: q.id, retired_by_name: q.nombre, retire_reason: motivo.slice(0, 300), updated_at: trx.fn.now(), updated_by: q.id });
      if (!n) throw new NotFoundException('Ese documento no está vigente en este expediente.');
      await trx('identity.user_events').insert({
        tenant_id: this.tenantCtx.requireTenantId(), user_id: userId, event: 'expediente_documento_retirado',
        detalle: JSON.stringify({ documento: b.llave, motivo: motivo.slice(0, 300) }), actor_user_id: q.id, actor_username: q.nombre,
      });
    });
    return this.expediente(userId);
  }
}
