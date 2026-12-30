import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { TenantContextService, TenantKnexService, branchName, diasEntreFechas, todayMx } from '@megadulces/platform-core';
import { WAREHOUSE_DISPLAY_ORDER } from '@megadulces/contracts';
import type { CortesAlcance, DiaFacturaGlobalDetalleDto, FacturaGlobalDto } from '@megadulces/contracts';

import { CortesSucursalesService } from './cortes-sucursales.service';
import {
  armarCajas, armarDias, diasDeLaSemana, lecturasPorPeriodo, parametrosFacturaGlobal, parametrosGlobales, periodoDelDia, ticketFacturaGlobal, tocaElRango,
  type GlobalCruda, type HechosFacturaGlobal, type HechosTicketFacturaGlobal, type PorPeriodo, type VigenciaPeriodicidad,
} from './factura-global';
import { leerVigencias } from './factura-global.bitacora';
import { SQL_GLOBALES, SQL_GRUPOS_FACTURA_GLOBAL, SQL_TICKETS_FACTURA_GLOBAL, SQL_XML_DEL_PEDIDO, SQL_XML_GLOBAL } from './factura-global.sql';

const SUCURSAL = /^0[1-9]$/;
/** El folio fiscal, como lo guarda `fiscal.cfdis`: en mayúsculas. */
const FOLIO_FISCAL = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fechaReal = (f: string): boolean => FECHA.test(f) && !Number.isNaN(Date.parse(`${f}T12:00:00Z`))
  && new Date(`${f}T12:00:00Z`).toISOString().slice(0, 10) === f;
const restarDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** `[CSU.GL.6.3]` Cómo junta la lista los días de cada sucursal: por su periodicidad en ese día. */
const porPeriodo = (vigencias: readonly VigenciaPeriodicidad[], hoy: string): PorPeriodo => ({ periodo: (s, f) => periodoDelDia(vigencias, s, f), hoy });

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

  /**
   * `[CSU.GL.6.3]` Por periodo: la sucursal que timbra por semana sale con un renglón por semana, leída completa aunque el rango
   * empiece o acabe a media semana (`lecturasPorPeriodo`). Las demás, como antes: una consulta para todas.
   */
  async lista(q: { from?: string; to?: string }): Promise<FacturaGlobalDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const periodo = this.periodo(q);
    const alcance = await this.cortes.alcance();
    const sucursales = this.visibles(alcance);
    if (!sucursales.length) return { alcance, periodo, dias: [] };
    const hoy = todayMx();
    const dias = await this.tk.run(tenantId, async (trx) => {
      const vigencias = await leerVigencias(trx, sucursales);
      const grupos: HechosFacturaGlobal[] = [];
      const globales: GlobalCruda[] = [];
      for (const l of lecturasPorPeriodo(sucursales, periodo.from, periodo.to, vigencias, restarDias(hoy, 1))) {
        grupos.push(...(await trx.raw(SQL_GRUPOS_FACTURA_GLOBAL, parametrosFacturaGlobal(l.sucursales, l.desde, l.hasta) as never)).rows as HechosFacturaGlobal[]);
        globales.push(...(await trx.raw(SQL_GLOBALES, parametrosGlobales(l.sucursales, l.desde, l.hasta) as never)).rows as GlobalCruda[]);
      }
      return armarDias(grupos, globales, porPeriodo(vigencias, hoy)).filter((d) => tocaElRango(d, periodo.from, periodo.to));
    });
    return { alcance, periodo, dias };
  }

  async sucursalesVisibles(): Promise<string[]> {
    return this.visibles(await this.cortes.alcance());
  }

  /** La sucursal y el día que se piden: que existan, que el día haya terminado y que estén en el alcance de quien pregunta. */
  async diaPermitido(suc: string | undefined, dia: string | undefined): Promise<{ sucursal: string; fecha: string }> {
    const sucursal = String(suc ?? '').trim();
    const fecha = String(dia ?? '').trim();
    if (!SUCURSALES.includes(sucursal)) throw new BadRequestException('Esa sucursal no tiene caja de contado.');
    if (!fechaReal(fecha)) throw new BadRequestException('La fecha no es válida (AAAA-MM-DD).');
    this.yaTermino(fecha);
    if (!(await this.sucursalesVisibles()).includes(sucursal)) throw new ForbiddenException('Esa sucursal no está en tu alcance.');
    return { sucursal, fecha };
  }

  /** `[CSU.GL.6.3]` En una sucursal que timbra por semana, la semana de ese día, hasta ayer, con sus días. */
  async dia(q: { sucursal?: string; fecha?: string }): Promise<DiaFacturaGlobalDetalleDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const { sucursal: s, fecha } = await this.diaPermitido(q.sucursal, q.fecha);
    const hoy = todayMx();
    const ayer = restarDias(hoy, 1);
    return this.tk.run(tenantId, async (trx) => {
      const vigencias = await leerVigencias(trx, [s]);
      const p = periodoDelDia(vigencias, s, fecha);
      const semana = p.periodicidad === 'semanal';
      const hasta = p.hasta < ayer ? p.hasta : ayer;
      const tickets = (await trx.raw(SQL_TICKETS_FACTURA_GLOBAL, parametrosFacturaGlobal([s], p.desde, hasta) as never)).rows as HechosTicketFacturaGlobal[];
      const globales = (await trx.raw(SQL_GLOBALES, parametrosGlobales([s], p.desde, hasta) as never)).rows as GlobalCruda[];
      const dia = armarDias(tickets, globales, porPeriodo(vigencias, hoy))[0] ?? null;
      const hayGlobal = !!dia && dia.tomados.tickets > 0;
      return {
        nombre: branchName(s), dia, cajas: armarCajas(tickets, semana), tickets: tickets.map((t) => ticketFacturaGlobal(t, hayGlobal, semana)),
        ...(semana ? { dias: diasDeLaSemana(tickets, p, ayer) } : {}),
      };
    });
  }

  /**
   * `[CSU.GL.5]` R5a — El XML de una factura global, para verla, imprimirla y bajarla con el permiso de la pestaña (D8, Edgar,
   * 2026-12-17). Sólo de una global (`SQL_XML_GLOBAL`) y de una sucursal en el alcance de quien pregunta. 404 si no es una
   * global o si su XML todavía no llega; 403 si la sucursal no está en su alcance. `[CSU.GL.5.2]` Si no ha llegado por ContPAQi,
   * el que se guardó en su pedido al timbrarla desde la Suite (`SQL_XML_DEL_PEDIDO`), con el mismo alcance.
   */
  async xml(uuid: string | undefined): Promise<{ nombre: string; xml: string }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const id = String(uuid ?? '').trim().toUpperCase();
    if (!FOLIO_FISCAL.test(id)) throw new BadRequestException('El folio fiscal no es válido.');
    type FilaXml = { sucursal: string; serie: string; folio: string; xml: string | null };
    const leer = (sql: string): Promise<FilaXml | undefined> => this.tk.run(tenantId, async (trx) => ((await trx.raw(sql, [id] as never)).rows as FilaXml[])[0]);
    const visibles = async (f: FilaXml): Promise<void> => {
      if (!(await this.sucursalesVisibles()).includes(f.sucursal)) throw new ForbiddenException('Esa sucursal no está en tu alcance.');
    };
    const fila = await leer(SQL_XML_GLOBAL);
    if (fila) await visibles(fila);
    if (fila?.xml) return { nombre: `${fila.serie}-${fila.folio}.xml`, xml: fila.xml };
    // `[CSU.GL.5.2]` Mientras el de ContPAQi no llega: el que se guardó en su pedido al timbrarla desde la Suite.
    const delPedido = await leer(SQL_XML_DEL_PEDIDO);
    if (delPedido) await visibles(delPedido);
    if (delPedido?.xml) return { nombre: `${delPedido.serie}-${delPedido.folio}.xml`, xml: delPedido.xml };
    if (!fila && !delPedido) throw new NotFoundException('Esa factura no es una global de contado.');
    throw new NotFoundException('El XML de esta factura todavía no llega a la Suite.');
  }
}
