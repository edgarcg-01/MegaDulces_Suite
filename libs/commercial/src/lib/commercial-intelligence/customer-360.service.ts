import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { TenantKnexService, TenantContextService } from '@megadulces/platform-core';
import { Customer360 } from './customer-360.types';
import { customer360UpsertSql } from './customer-360-upsert.sql';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STALE_MS = 24 * 60 * 60 * 1000;

/**
 * Feature store por customer (Fase M, Sprint M.0).
 *
 * Deriva métricas de commercial.orders (confirmed/fulfilled) y las persiste en
 * commercial.customer_360 (UPSERT). Determinista, sin ML, NO toca dinero.
 *
 * - cadence_days = mediana de días entre pedidos (percentile_cont 0.5). null si <3 pedidos.
 * - lifecycle_stage: reglas sobre recency vs cadencia.
 *   reactivated queda reservado (necesita estado previo) — no se emite en v1.
 */
@Injectable()
export class Customer360Service {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  /** Recomputa TODO el tenant actual (un solo UPSERT batch). Usado por el cron. */
  async computeForTenant(): Promise<{ customers: number }> {
    return this.tk.run(async (trx) => {
      const result = await this.runUpsert(trx);
      return { customers: result.rowCount ?? 0 };
    });
  }

  /** Recomputa un solo customer (on-demand cuando está stale). */
  async computeForCustomer(customerId: string): Promise<Customer360> {
    if (!UUID_REGEX.test(customerId))
      throw new BadRequestException('customer_id inválido');

    return this.tk.run(async (trx) => {
      const exists = await trx('commercial.customers')
        .where({ id: customerId })
        .whereNull('deleted_at')
        .first();
      if (!exists)
        throw new NotFoundException(`Customer ${customerId} no existe`);

      await this.runUpsert(trx, customerId);
      const row = await trx('commercial.customer_360')
        .where({ customer_id: customerId })
        .first();
      return this.mapRow(row);
    });
  }

  /** Lee el perfil; si falta o está stale (>24h) recomputa y devuelve fresco. */
  async getForCustomer(customerId: string): Promise<Customer360> {
    if (!UUID_REGEX.test(customerId))
      throw new BadRequestException('customer_id inválido');

    const row = await this.tk.run(async (trx) =>
      trx('commercial.customer_360').where({ customer_id: customerId }).first(),
    );

    const isStale =
      !row || Date.now() - new Date(row.computed_at).getTime() > STALE_MS;
    if (isStale) return this.computeForCustomer(customerId);

    return this.mapRow(row);
  }

  /** Perfil del customer del JWT actual (Portal B2B). */
  async getForMyCustomer(): Promise<Customer360> {
    const userId = this.tenantCtx.get()?.userId;
    if (!userId) throw new BadRequestException('Usuario no identificado');

    const customerId = await this.tk.run(async (trx) => {
      const r = await trx('public.users')
        .where({ id: userId })
        .select('customer_id')
        .first();
      return r?.customer_id;
    });
    if (!customerId)
      throw new BadRequestException(
        'Usuario sin customer_id linkeado — no es customer_b2b',
      );
    return this.getForCustomer(customerId);
  }

  /**
   * `[AUTHZ-HARD.1]` Ownership para las rutas `:customer_id` (360/NBA/basket/message). Son "para
   * vendor/admin" pero quedaban gateadas por `COMMERCIAL_CUSTOMERS_VER`, que `customer_b2b` tiene:
   * un cliente leía el 360, la NBA y la canasta de CUALQUIER otro cliente pasando su id. Para un
   * `customer_b2b` exigimos que el id sea el suyo (su ruta propia es `/customer-360/my`); los
   * internos pasan sin restricción. Centralizado acá y llamado desde el controller.
   */
  async assertCustomerAccess(customerId: string): Promise<void> {
    const ctx = this.tenantCtx.get();
    if (ctx?.roleName !== 'customer_b2b') return;
    const userId = ctx.userId;
    const mine = await this.tk.run(async (trx) => {
      const r = await trx('public.users').where({ id: userId }).select('customer_id').first();
      return r?.customer_id ?? null;
    });
    if (!mine || mine !== customerId) {
      throw new ForbiddenException('No tienes acceso a la información de este cliente.');
    }
  }

  /**
   * UPSERT batch. Si `customerId` se pasa, recomputa solo ese customer.
   * tenant_id se setea via public.current_tenant_id() y RLS WITH CHECK lo valida.
   */
  private async runUpsert(trx: any, customerId?: string): Promise<any> {
    const bindings = customerId ? [customerId, customerId] : [];
    return trx.raw(customer360UpsertSql(!!customerId), bindings);
  }

  private mapRow(row: any): Customer360 {
    return {
      customer_id: row.customer_id,
      orders_count: Number(row.orders_count),
      first_order_at: row.first_order_at
        ? new Date(row.first_order_at).toISOString()
        : null,
      last_order_at: row.last_order_at
        ? new Date(row.last_order_at).toISOString()
        : null,
      recency_days: row.recency_days === null ? null : Number(row.recency_days),
      frequency_90d: Number(row.frequency_90d),
      monetary_90d: Number(row.monetary_90d),
      aov: Number(row.aov),
      cadence_days: row.cadence_days === null ? null : Number(row.cadence_days),
      next_order_estimate: row.next_order_estimate
        ? typeof row.next_order_estimate === 'string'
          ? row.next_order_estimate
          : new Date(row.next_order_estimate).toISOString().slice(0, 10)
        : null,
      lifecycle_stage: row.lifecycle_stage,
      computed_at: row.computed_at
        ? new Date(row.computed_at).toISOString()
        : new Date().toISOString(),
    };
  }
}
