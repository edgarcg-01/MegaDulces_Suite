import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import type {
  AgendaCitas, AgendarReunionDto, DetalleReunion, MotivoInvitacion, OpcionesCitas, ProveedoresCitas, ResultadoInvitacion, ReunionGuardada,
} from '@megadulces/contracts';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { CitasError } from './supplier-meetings.domain';
import { SupplierMeetingInvitationsService } from './supplier-meetings.invitacion.service';
import { agendar, buscarProveedores, cancelar, confirmar, editar, escribirMinuta, leerAgenda, leerDetalle, leerOpciones, type Quien } from './supplier-meetings.repo';

/** El error del dominio, en el código HTTP que la pantalla sabe leer (con su mensaje en español). */
export function traducir(e: unknown): never {
  if (e instanceof CitasError) {
    if (e.tipo === 'no_encontrada') throw new NotFoundException(e.message);
    if (e.tipo === 'conflicto') throw new ConflictException(e.message);
    throw new BadRequestException(e.message);
  }
  throw e;
}

/**
 * `[PQ.3.8]` Compras › Proveedores › Citas (anexo C §9.1, §10.15). Una sola agenda para Compras, Mercadotecnia y
 * Tesorería (DC9, DC41): sin alcance por sucursal, porque la reunión es con el proveedor, no con una tienda. Sin caché:
 * las reuniones cambian a mano.
 *
 * `[PQ.3.12]` Después de agendar, cambiar, confirmar o cancelar, la invitación por correo (DC64), en otra transacción:
 * la reunión ya quedó guardada y la invitación nunca la frena.
 */
@Injectable()
export class SupplierMeetingsService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    // Opcional: Nest siempre la inyecta (está en el módulo). Un servicio armado a mano (las pruebas contra Postgres de
    // Citas, Acuerdos y Visitas) guarda la reunión sin invitación, que nunca frena la reunión.
    @Optional() private readonly invitaciones?: SupplierMeetingInvitationsService,
  ) {}

  /** La invitación después de guardar (DC64); sin el servicio, ninguna. */
  private invitar(quien: Quien, id: string, motivo: MotivoInvitacion): Promise<ResultadoInvitacion | null> {
    return this.invitaciones ? this.invitaciones.despues(quien, id, motivo) : Promise.resolve(null);
  }

  private get inv(): SupplierMeetingInvitationsService {
    if (!this.invitaciones) throw new Error('[PQ.3.12] Falta el servicio de invitación de Citas.');
    return this.invitaciones;
  }

  agenda(semana?: string | null): Promise<AgendaCitas> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerAgenda(trx, tenant, semana)).catch(traducir);
  }

  detalle(id: string): Promise<DetalleReunion> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerDetalle(trx, tenant, id)).catch(traducir);
  }

  opciones(): Promise<OpcionesCitas> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerOpciones(trx, tenant));
  }

  proveedores(q?: string | null): Promise<ProveedoresCitas> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => buscarProveedores(trx, tenant, q));
  }

  async agendar(quien: Quien, dto: AgendarReunionDto): Promise<ReunionGuardada> {
    const tenant = this.tenantCtx.requireTenantId();
    const r = await this.tk.run((trx: Knex.Transaction) => agendar(trx, tenant, quien, dto)).catch(traducir);
    return { ...r, invitacion: await this.invitar(quien, r.id, 'agendada') };
  }

  async editar(quien: Quien, id: string, dto: AgendarReunionDto): Promise<ReunionGuardada> {
    const tenant = this.tenantCtx.requireTenantId();
    const r = await this.tk.run((trx: Knex.Transaction) => editar(trx, tenant, quien, id, dto)).catch(traducir);
    return { ...r, invitacion: await this.invitar(quien, r.id, 'reprogramada') };
  }

  async confirmar(quien: Quien, id: string): Promise<{ id: string; invitacion: ResultadoInvitacion | null }> {
    const tenant = this.tenantCtx.requireTenantId();
    const r = await this.tk.run((trx: Knex.Transaction) => confirmar(trx, tenant, quien, id)).catch(traducir);
    return { ...r, invitacion: await this.invitar(quien, r.id, 'confirmada') };
  }

  minuta(quien: Quien, id: string, dto: unknown): Promise<{ id: string }> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => escribirMinuta(trx, tenant, quien, id, dto)).catch(traducir);
  }

  async cancelar(quien: Quien, id: string, dto: unknown): Promise<{ id: string; invitacion: ResultadoInvitacion | null }> {
    const tenant = this.tenantCtx.requireTenantId();
    const r = await this.tk.run((trx: Knex.Transaction) => cancelar(trx, tenant, quien, id, dto)).catch(traducir);
    return { ...r, invitacion: await this.invitar(quien, r.id, 'cancelada') };
  }

  /** `[PQ.3.12]` Mandar la invitación otra vez (DC64). */
  reenviar(quien: Quien, id: string): Promise<ResultadoInvitacion> {
    return this.inv.reenviar(quien, id).catch(traducir);
  }

  /** `[PQ.3.12]` La cita como `.ics` para «agregar a mi calendario» (DC61). */
  calendario(id: string): Promise<{ nombre: string; ics: string }> {
    return this.inv.calendario(id).catch(traducir);
  }
}
