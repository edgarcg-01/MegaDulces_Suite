import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import type {
  ContactoVisita, CrearOfertaVisitaDto, HorarioVisitas, HuecosVisita, ListaVisitas, OfertaVisita, ReunionGuardada,
} from '@megadulces/contracts';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { CitasError } from '../supplier-meetings/supplier-meetings.domain';
import type { Quien } from '../supplier-meetings/supplier-meetings.repo';
import { VisitasError } from './supplier-visits.domain';
import { cancelar, crearOferta, elegir, guardarHorario, leerContacto, leerHorario, leerHuecos, leerLista } from './supplier-visits.repo';

/**
 * El error del dominio en el código HTTP que la pantalla sabe leer (con su mensaje en español). Elegir agenda con Citas:
 * su error también se traduce aquí.
 */
export function traducir(e: unknown): never {
  const tipo = e instanceof VisitasError ? e.tipo : e instanceof CitasError ? e.tipo : null;
  if (tipo) {
    const m = (e as Error).message;
    if (tipo === 'no_encontrada') throw new NotFoundException(m);
    if (tipo === 'conflicto') throw new ConflictException(m);
    throw new BadRequestException(m);
  }
  throw e;
}

/**
 * `[PQ.3.13]` Compras › Proveedores › Citas › Visitas por WhatsApp (anexo C §10.25; DC20, DC21, DC57–DC60). Sin caché:
 * las ofertas y los horarios cambian a mano.
 */
@Injectable()
export class SupplierVisitsService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  lista(quien: Quien): Promise<ListaVisitas> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerLista(trx, tenant, quien)).catch(traducir);
  }

  horario(quien: Quien, userId?: string | null): Promise<HorarioVisitas> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerHorario(trx, tenant, userId || quien.userId)).catch(traducir);
  }

  guardarHorario(quien: Quien, dto: unknown): Promise<HorarioVisitas> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => guardarHorario(trx, tenant, quien, dto)).catch(traducir);
  }

  huecos(quien: Quien, host: unknown, kind: unknown): Promise<HuecosVisita> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerHuecos(trx, tenant, quien, host, kind)).catch(traducir);
  }

  contacto(codigo: string): Promise<ContactoVisita> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerContacto(trx, tenant, codigo)).catch(traducir);
  }

  ofrecer(quien: Quien, dto: CrearOfertaVisitaDto): Promise<OfertaVisita> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => crearOferta(trx, tenant, quien, dto)).catch(traducir);
  }

  elegir(quien: Quien, id: string, dto: unknown): Promise<ReunionGuardada & { oferta: OfertaVisita }> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => elegir(trx, tenant, quien, id, dto)).catch(traducir);
  }

  cancelar(quien: Quien, id: string, dto: unknown): Promise<OfertaVisita> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => cancelar(trx, tenant, quien, id, dto)).catch(traducir);
  }
}
