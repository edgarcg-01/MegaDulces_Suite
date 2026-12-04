import { BadRequestException, Injectable } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { sucursalesConPagoEnEfectivo } from '../payment-calendar/kepler-pago/pago-kepler.armador';
import {
  GASTOS_POR_PAGAR_DIAS, GASTOS_POR_PAGAR_DIAS_MAX, diaMxDeInstante, type GastosPorPagar,
} from '@megadulces/contracts';
import { armarCola, diasEntre, historialDeAcreedores, type GastoCrudo, type HistorialCrudo, type SaldadoCrudo } from './gastos-por-pagar.engine';
import { consultasGastosPorPagar, type GastoLigeroCrudo } from './gastos-por-pagar.query';
import { frescuraCaja } from '../caja/caja-relevo';

/**
 * ⭐ `[PGP.252]` **La cola «gasto aplicado, sin pago»**: lee (sólo lectura) y se la da al motor, que
 * decide. Todo sale del ODS; no hay tabla nueva ni importer.
 *
 * @see docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_GASTO_APLICADO_SIN_PAGO.md
 */
@Injectable()
export class GastosPorPagarService {
  constructor(private readonly tk: TenantKnexService, private readonly tenantCtx: TenantContextService) {}

  /**
   * `[PGP.254]` ¿El dial de escritura de esa sucursal está encendido? **Nace apagado** (GP4) y
   * hereda DEF5 del anexo EF: hasta que Contabilidad dé el OK al efectivo, ninguna sucursal lo tiene.
   */
  static sucursalesConEscritura(env: NodeJS.ProcessEnv = process.env): string[] {
    return sucursalesConPagoEnEfectivo(env);
  }

  async cola(q: { dias?: string | number } = {}): Promise<GastosPorPagar> {
    const tenantId = this.tenantCtx.requireTenantId();
    const pedido = Number(q.dias ?? GASTOS_POR_PAGAR_DIAS);
    if (!Number.isFinite(pedido) || pedido < 1) throw new BadRequestException('«Días» tiene que ser un número de días.');
    if (pedido > GASTOS_POR_PAGAR_DIAS_MAX) {
      throw new BadRequestException(`La ventana es de ${GASTOS_POR_PAGAR_DIAS_MAX} días como máximo.`);
    }
    const dias = Math.trunc(pedido);
    const hoy = diaMxDeInstante(new Date()) as string;

    return this.tk.run(async (trx) => {
      // 1 · Los gastos vivos de la ventana, ligeros (sin el join contable, que se paga al final).
      const vivos = (await consultasGastosPorPagar.gastosVivos(trx, dias)) as GastoLigeroCrudo[];
      const folios = [...new Set(vivos.map((g) => g.folio))];

      // 2 · Quién salda a quién, con la fecha del saldador (el ritmo de cada sucursal sale de ahí).
      const saldados = folios.length
        ? (await consultasGastosPorPagar.saldadores(trx, folios)) as SaldadoCrudo[] : [];
      const yaPagado = new Set(saldados.map((s) => `${s.sucursal}|${s.folio}`));
      const pendientes = vivos.filter((g) => !yaPagado.has(`${g.sucursal}|${g.folio}`));

      // 3 · El detalle SÓLO de los que siguen esperando.
      const foliosPendientes = [...new Set(pendientes.map((g) => g.folio))];
      const detalle = foliosPendientes.length
        ? (await consultasGastosPorPagar.detalle(trx, tenantId, dias, foliosPendientes)) as Array<{
          sucursal: string; folio: string; fecha: string; importe: string | number; iva: string | number;
          acreedor: string | null; solicitud_folio: string | null;
        }> : [];
      const porLlave = new Map(detalle.map((d) => [`${d.sucursal}|${d.folio}`, d]));

      // 4 · El historial de los acreedores en juego: el árbitro de «¿lo puede pagar la Suite?».
      //     Va en tres pasos ligeros por la misma razón que la resta (ver gastos-por-pagar.query.ts).
      const claves = [...new Set(pendientes.map((g) => g.acreedor_clave).filter((c): c is string => !!c))];
      let historial: HistorialCrudo[] = [];
      if (claves.length) {
        const suyos = (await consultasGastosPorPagar.gastosDeAcreedores(trx, dias, claves)) as Array<{
          sucursal: string; folio: string; acreedor_clave: string | null;
        }>;
        const susFolios = [...new Set(suyos.map((g) => g.folio))];
        const susSaldadores = susFolios.length
          ? (await consultasGastosPorPagar.saldadores(trx, susFolios)) as SaldadoCrudo[] : [];
        const pagos = [...new Set(susSaldadores.map((s) => s.pago).filter((p): p is string => !!p))];
        const cuentas = pagos.length
          ? (await consultasGastosPorPagar.cuentasDePagos(trx, tenantId, pagos)) as Array<{
            sucursal: string; folio: string; clave_banco: string | null;
          }> : [];
        historial = historialDeAcreedores(
          suyos,
          susSaldadores.map((s) => ({ sucursal: s.sucursal, folio: s.folio, pago: s.pago ?? null })),
          cuentas,
        );
      }

      const gastos: GastoCrudo[] = vivos.map((g) => {
        const d = porLlave.get(`${g.sucursal}|${g.folio}`);
        return {
          sucursal: g.sucursal,
          folio: g.folio,
          fecha: g.fecha,
          importe: Number(d?.importe ?? 0),
          iva: Number(d?.iva ?? 0),
          acreedor_clave: g.acreedor_clave,
          acreedor: d?.acreedor ?? null,
          solicitud_folio: d?.solicitud_folio ?? null,
        };
      });

      const sucursalesConocidas = (await trx('commercial.warehouses')
        .where('tenant_id', tenantId).whereNull('deleted_at').whereNotNull('code')
        .pluck('code')) as string[];

      const armada = armarCola({
        dias,
        desde: this.diaMenos(hoy, dias),
        hasta: hoy,
        gastos,
        saldados,
        historial,
        escrituraEncendida: GastosPorPagarService.sucursalesConEscritura(),
        sucursalesConocidas: [...new Set(sucursalesConocidas.map((c) => String(c).trim()))].filter(Boolean),
        hoy,
      });

      return { ...armada, datos_al: await frescuraCaja(trx, tenantId) };
    });
  }

  private diaMenos(dia: string, dias: number): string {
    const d = new Date(`${dia}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - dias);
    return d.toISOString().slice(0, 10);
  }
}

/** Reexportado para las pruebas del borde: la misma cuenta de días que usa el motor. */
export { diasEntre };
