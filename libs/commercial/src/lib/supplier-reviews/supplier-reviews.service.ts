import { BadRequestException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  SUPPLIER_BALANCE_PORT,
  type BloqueNoMedido, type CarteraDeLaFicha, type FichaDeVenta, type FichaRevision, type ListaRevision, type PeriodicidadGuardada,
  type SupplierBalancePort,
} from '@megadulces/contracts';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { Quien } from '../supplier-meetings/supplier-meetings.repo';
import { RevisionError } from './supplier-reviews.domain';
import { fijarPeriodicidad, leerFicha, leerLista, leerVenta } from './supplier-reviews.repo';

/** El error del dominio, en el código HTTP que la pantalla sabe leer (con su mensaje en español). */
export function traducir(e: unknown): never {
  if (e instanceof RevisionError) {
    if (e.tipo === 'no_encontrada') throw new NotFoundException(e.message);
    throw new BadRequestException(e.message);
  }
  throw e;
}

/**
 * `[PQ.3.9]` Compras › Proveedores › Revisión (anexo C §10.21, DC10, DC47, DC49). Una sola lista para Compras,
 * Mercadotecnia y Finanzas, como Citas: sin alcance por sucursal. La cartera llega de Finanzas por el puerto
 * `SUPPLIER_BALANCE_PORT` (la frontera no deja a commercial importar finance), fuera de la transacción de la ficha;
 * sin el puerto, o si falla, se DECLARA no medida.
 */
@Injectable()
export class SupplierReviewsService {
  private readonly logger = new Logger(SupplierReviewsService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    @Optional() @Inject(SUPPLIER_BALANCE_PORT) private readonly saldos?: SupplierBalancePort,
  ) {}

  lista(): Promise<ListaRevision> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerLista(trx, tenant));
  }

  async ficha(codigo: string): Promise<FichaRevision> {
    const tenant = this.tenantCtx.requireTenantId();
    const base = await this.tk.run((trx: Knex.Transaction) => leerFicha(trx, tenant, codigo)).catch(traducir);
    return { ...base, cartera: await this.cartera(base.proveedor.supplier_code, base.hoy) };
  }

  /** `[PQ.3.30]` La ficha del lado venta (DC51, DC52): aparte de la ficha porque tarda 1–4 s. */
  venta(codigo: string): Promise<FichaDeVenta> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerVenta(trx, tenant, codigo)).catch(traducir);
  }

  fijar(quien: Quien, codigo: string, dto: unknown): Promise<PeriodicidadGuardada> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => fijarPeriodicidad(trx, tenant, quien, codigo, dto)).catch(traducir);
  }

  /** Sólo los totales (DC49). `null` del puerto = no es acreedor: no se le debe nada, y se dice así. */
  private async cartera(code: string, hoy: string): Promise<CarteraDeLaFicha | BloqueNoMedido> {
    if (!this.saldos) return { measured: false, note: 'La cartera viene de Finanzas y en este servidor no está conectada.' };
    try {
      const s = await this.saldos.saldoDelProveedor(code);
      if (!s) {
        return {
          measured: true, base: 'con_impuestos', es_acreedor: false, pendiente: 0, vencido: 0, pagos_sin_aplicar: 0, saldo: 0,
          programado: 0, documentos_pendientes: 0, al: hoy,
        };
      }
      return { measured: true, base: 'con_impuestos', es_acreedor: true, ...s };
    } catch (e) {
      // El crudo va al registro: el puerto puede traer el error de la base (SQL, tablas) y eso no se le pinta a nadie.
      this.logger.warn(`cartera ${code}: no se pudo leer el estado de cuenta (${(e as Error).message})`);
      return { measured: false, note: 'No se pudo leer el estado de cuenta del proveedor. El detalle quedó en el registro del servidor.' };
    }
  }
}
