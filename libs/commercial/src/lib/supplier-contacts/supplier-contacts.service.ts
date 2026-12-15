import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { ContactosDelProveedor, GuardarContactoDto, GuardarEjecutivoDto } from '@megadulces/contracts';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { Quien } from '../supplier-meetings/supplier-meetings.repo';
import { ContactosError } from './supplier-contacts.domain';
import { agregarEjecutivo, corregirEjecutivo, guardarContacto, leerContactos } from './supplier-contacts.repo';

/** El error del dominio en el código HTTP que la pantalla sabe leer (con su mensaje en español). */
export function traducirContactos(e: unknown): never {
  if (e instanceof ContactosError) {
    if (e.tipo === 'no_encontrada') throw new NotFoundException(e.message);
    if (e.tipo === 'conflicto') throw new ConflictException(e.message);
    throw new BadRequestException(e.message);
  }
  throw e;
}

/**
 * `[PQ.3.32]` Los contactos del proveedor en su ficha (anexo C §10.27; DC65–DC67). Sin caché: se corrigen a mano y
 * Visitas, Citas y el aviso de pago los recuerdan. `[PQ.3.33]` Varios ejecutivos, cada uno con sus sucursales (§10.28).
 */
@Injectable()
export class SupplierContactsService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  leer(codigo: string): Promise<ContactosDelProveedor> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerContactos(trx, tenant, codigo)).catch(traducirContactos);
  }

  guardar(quien: Quien, codigo: string, papel: string, dto: GuardarContactoDto): Promise<ContactosDelProveedor> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => guardarContacto(trx, tenant, quien.userId, codigo, papel, dto ?? {})).catch(traducirContactos);
  }

  agregarEjecutivo(quien: Quien, codigo: string, dto: GuardarEjecutivoDto): Promise<ContactosDelProveedor> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => agregarEjecutivo(trx, tenant, quien.userId, codigo, dto ?? {})).catch(traducirContactos);
  }

  corregirEjecutivo(quien: Quien, codigo: string, id: string, dto: GuardarEjecutivoDto): Promise<ContactosDelProveedor> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => corregirEjecutivo(trx, tenant, quien.userId, codigo, id, dto ?? {})).catch(traducirContactos);
  }
}
