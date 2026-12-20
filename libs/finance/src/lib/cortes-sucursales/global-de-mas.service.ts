import { BadRequestException, Injectable } from '@nestjs/common';
import { TenantContextService, TenantKnexService, diasEntreFechas, todayMx } from '@megadulces/platform-core';
import type { GlobalDeMasListaDto } from '@megadulces/contracts';

import { CortesSucursalesService } from './cortes-sucursales.service';
import { FacturaGlobalService } from './factura-global.service';
import {
  armarListaDeMas, documentoFiscal, parametrosGlobalDeMas, parametrosNotasDeGlobales, partesDeMas, type NotaDeGlobalCruda,
  type TicketDevueltoCrudo,
} from './global-de-mas';
import { SQL_COMPROBANTES_AL, SQL_NOTAS_DE_LAS_GLOBALES, SQL_TICKETS_DEVUELTOS } from './global-de-mas.sql';

/**
 * Un trimestre de globales, para que quepa un cierre de octubre a diciembre. Lo que cuesta es una búsqueda por ticket devuelto
 * (unos 400 al mes), con el índice de la migración `20261217224429`.
 */
export const DIAS_MAXIMOS_DE_MAS = 92;

/** `AAAA-MM-DD` que existe en el calendario (`Date.parse('2026-02-30')` no falla: se corre al 2 de marzo). */
const fechaReal = (f: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(`${f}T12:00:00Z`))
  && new Date(`${f}T12:00:00Z`).toISOString().slice(0, 10) === f;

/**
 * El primero del mes de hace dos meses: con el mes en curso son tres meses de calendario, lo que cabe en un periodo (de 89 a 91
 * días) y lo que Contabilidad puede tener abierto al cerrar. Un mes sin compensar no se esconde por no ser el anterior.
 */
export const primeroDeHaceDosMeses = (hoy: string): string => {
  const [a, m] = hoy.split('-').map(Number);
  const k = a * 12 + (m - 1) - 2;
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-01`;
};

/**
 * `[NCC.R1]` C2 — **Lo que la global facturó de más por piezas devueltas, en sólo lectura**, para que Contabilidad haga las
 * notas de compensación en Kepler (D3). La regla es `global-de-mas.ts`; esto valida, acota al alcance de quien pregunta (el de
 * la pestaña Factura global) y lee. ⛔ No escribe en ningún lado.
 */
@Injectable()
export class GlobalDeMasService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly cortes: CortesSucursalesService,
    private readonly facturaGlobal: FacturaGlobalService,
  ) {}

  /** Días de la GLOBAL. Sin rango: los tres meses de calendario hasta hoy. */
  periodo(q: { from?: string; to?: string }): { from: string; to: string } {
    const hoy = todayMx();
    const to = q.to || hoy;
    if (!fechaReal(to)) throw new BadRequestException('La fecha final no es válida (AAAA-MM-DD).');
    const from = q.from || primeroDeHaceDosMeses(to);
    if (!fechaReal(from)) throw new BadRequestException('La fecha inicial no es válida (AAAA-MM-DD).');
    if (from > to) throw new BadRequestException('La fecha inicial es posterior a la final.');
    if (to > hoy) throw new BadRequestException('La fecha final no puede ser posterior a hoy.');
    if (diasEntreFechas(from, to) >= DIAS_MAXIMOS_DE_MAS) throw new BadRequestException(`El periodo es de ${DIAS_MAXIMOS_DE_MAS} días o menos.`);
    return { from, to };
  }

  async lista(q: { from?: string; to?: string }): Promise<GlobalDeMasListaDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const periodo = this.periodo(q);
    const alcance = await this.cortes.alcance();
    const sucursales = await this.facturaGlobal.sucursalesVisibles();
    if (!sucursales.length) return { alcance, sucursales: [], periodo, comprobantes_al: null, meses: [], globales: [], tickets: [] };
    return this.tk.run(tenantId, async (trx) => {
      const crudos = (await trx.raw(SQL_TICKETS_DEVUELTOS, parametrosGlobalDeMas(sucursales, periodo.from, periodo.to) as never)).rows as TicketDevueltoCrudo[];
      const partes = partesDeMas(crudos, periodo.from, periodo.to);
      const documentos = [...new Set(partes.map((p) => documentoFiscal(p.ticket.sucursal, p.global)))];
      const notas = documentos.length
        ? ((await trx.raw(SQL_NOTAS_DE_LAS_GLOBALES, parametrosNotasDeGlobales(documentos, periodo.from, periodo.to) as never)).rows as NotaDeGlobalCruda[])
        : [];
      const al = (await trx.raw(SQL_COMPROBANTES_AL)).rows[0]?.al as Date | string | null | undefined;
      const comprobantes_al = al ? new Date(al).toISOString() : null;
      return { alcance, sucursales: [...sucursales], periodo, comprobantes_al, ...armarListaDeMas(partes, notas) };
    });
  }
}
