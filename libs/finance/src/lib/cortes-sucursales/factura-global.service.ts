import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { TenantContextService, TenantKnexService, branchName, diasEntreFechas, todayMx } from '@megadulces/platform-core';
import { WAREHOUSE_DISPLAY_ORDER } from '@megadulces/contracts';
import type { CortesAlcance, DiaFacturaGlobalDetalleDto, FacturaGlobalDto } from '@megadulces/contracts';

import { CortesSucursalesService } from './cortes-sucursales.service';
import {
  armarCajas, armarDias, parametrosFacturaGlobal, parametrosGlobales, ticketFacturaGlobal, type GlobalCruda, type HechosFacturaGlobal,
  type HechosTicketFacturaGlobal,
} from './factura-global';
import { SQL_GLOBALES, SQL_GRUPOS_FACTURA_GLOBAL, SQL_TICKETS_FACTURA_GLOBAL } from './factura-global.sql';

const SUCURSAL = /^0[1-9]$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fechaReal = (f: string): boolean => FECHA.test(f) && !Number.isNaN(Date.parse(`${f}T12:00:00Z`))
  && new Date(`${f}T12:00:00Z`).toISOString().slice(0, 10) === f;
const restarDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** Un mes de las 8 sucursales son 14 s de lectura (medido el 2026-12-15): de ahí no pasa. */
export const DIAS_MAXIMOS = 31;
const DIAS_POR_DEFECTO = 7;

/** Las sucursales con caja (código de dos dígitos, sin el CEDIS), en el orden canónico. */
const SUCURSALES = WAREHOUSE_DISPLAY_ORDER.map((g) => g.codes.find((c) => SUCURSAL.test(c))).filter((c): c is string => !!c);

/**
 * `[CSU.GL.1]` C2 — **La factura global de contado, en sólo lectura** (anexo TF §8i). La regla es `factura-global.ts`; esto
 * valida, acota al alcance de quien pregunta y lee. ⛔ No timbra ni escribe en ningún lado: eso es `[CSU.GL.3]`.
 */
@Injectable()
export class FacturaGlobalService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly cortes: CortesSucursalesService,
  ) {}

  /** Sin rango: los 7 días que terminan AYER. La global se timbra al día siguiente (D3), así que hoy no espera nada. */
  periodo(q: { from?: string; to?: string }): { from: string; to: string } {
    const to = q.to || restarDias(todayMx(), 1);
    if (!fechaReal(to)) throw new BadRequestException('La fecha final no es válida (AAAA-MM-DD).');
    const from = q.from || restarDias(to, DIAS_POR_DEFECTO - 1);
    if (!fechaReal(from)) throw new BadRequestException('La fecha inicial no es válida (AAAA-MM-DD).');
    if (from > to) throw new BadRequestException('La fecha inicial es posterior a la final.');
    this.yaTermino(to);
    if (diasEntreFechas(from, to) >= DIAS_MAXIMOS) throw new BadRequestException(`El periodo es de ${DIAS_MAXIMOS} días o menos.`);
    return { from, to };
  }

  /** El día de hoy sigue vendiendo: con los turnos de la mañana cerrados parecería listo para timbrar (D3). */
  private yaTermino(f: string): void {
    if (f >= todayMx()) throw new BadRequestException('La global se timbra al día siguiente: escoge días hasta ayer.');
  }

  private visibles(a: CortesAlcance): string[] {
    return a.todas ? [...SUCURSALES] : a.sucursales.map((s) => s.codigo).filter((c) => SUCURSALES.includes(c));
  }

  async lista(q: { from?: string; to?: string }): Promise<FacturaGlobalDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const periodo = this.periodo(q);
    const alcance = await this.cortes.alcance();
    const sucursales = this.visibles(alcance);
    if (!sucursales.length) return { alcance, periodo, dias: [] };
    const dias = await this.tk.run(tenantId, async (trx) => armarDias(
      (await trx.raw(SQL_GRUPOS_FACTURA_GLOBAL, parametrosFacturaGlobal(sucursales, periodo.from, periodo.to) as never)).rows as HechosFacturaGlobal[],
      (await trx.raw(SQL_GLOBALES, parametrosGlobales(sucursales, periodo.from, periodo.to) as never)).rows as GlobalCruda[],
    ));
    return { alcance, periodo, dias };
  }

  async dia(q: { sucursal?: string; fecha?: string }): Promise<DiaFacturaGlobalDetalleDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const s = String(q.sucursal ?? '').trim();
    const fecha = String(q.fecha ?? '').trim();
    if (!SUCURSALES.includes(s)) throw new BadRequestException('Esa sucursal no tiene caja de contado.');
    if (!fechaReal(fecha)) throw new BadRequestException('La fecha no es válida (AAAA-MM-DD).');
    this.yaTermino(fecha);
    if (!this.visibles(await this.cortes.alcance()).includes(s)) throw new ForbiddenException('Esa sucursal no está en tu alcance.');
    return this.tk.run(tenantId, async (trx) => {
      const tickets = (await trx.raw(SQL_TICKETS_FACTURA_GLOBAL, parametrosFacturaGlobal([s], fecha, fecha) as never)).rows as HechosTicketFacturaGlobal[];
      const globales = (await trx.raw(SQL_GLOBALES, parametrosGlobales([s], fecha, fecha) as never)).rows as GlobalCruda[];
      const dia = armarDias(tickets, globales)[0] ?? null;
      const hayGlobal = !!dia && dia.tomados.tickets > 0;
      return { nombre: branchName(s), dia, cajas: armarCajas(tickets), tickets: tickets.map((t) => ticketFacturaGlobal(t, hayGlobal)) };
    });
  }
}
