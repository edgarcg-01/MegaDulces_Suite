import { Injectable } from '@nestjs/common';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';

import { sqlDiaDelCfdi } from '../../shared/dia-del-cfdi.sql';
import {
  confirmar, escrituraAutomaticaDeCompras, escrituraDeComprasEncendida, leerEstado, leerFacturaRecibida,
  type ConfirmarCompraBody, type DependenciasCompras, type EstadoComprasTarjeta, type ResultadoConfirmar,
} from './compras-tarjeta.motor';
import { leerComprasTarjeta } from './compras-tarjeta.query';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const masDias = (fecha: string, n: number): string => new Date(Date.parse(`${fecha}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** La ventana por omisión de la pantalla: cinco semanas, lo que tarda en llegar la factura de casi todas (§2 del anexo). */
export const DIAS_DE_LA_VENTANA = 35;
/** El rango más largo que se acepta: la lectura arrastra 120 días de historia y tarda ≈ 6 s en caliente. */
export const DIAS_MAXIMOS = 92;

/** `HH:MM` en México, para `c69`. */
export function horaMx(d = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

/**
 * `[CB.112]` La lectura y la confirmación de las compras con tarjeta. Pide sólo los dos globales de platform-core (el
 * candado de arranque lo cuenta, #414): **no escribe en Kepler**. Lo que escribe es `ComprasTarjetaEscritorService`,
 * y sólo lo que aquí quedó confirmado.
 */
@Injectable()
export class ComprasTarjetaService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  /** Las variables de entorno en un getter, no en el constructor (#414). */
  protected get env(): Readonly<Record<string, string | undefined>> { return process.env; }

  /** Las dependencias del motor, atadas al tenant de quien llama. */
  dependencias(tenantId: string): DependenciasCompras {
    return {
      tenantId,
      run: (fn) => this.tk.run(tenantId, fn),
      leerCompras: (trx, desde, hasta, confirmaciones) => leerComprasTarjeta(trx, tenantId, desde, hasta, confirmaciones),
      // La norma fiscal se decide con el día de HOY (el día en que se registra el gasto), como en las solicitudes de PGP.
      leerFactura: (trx, uuid, usos) => leerFacturaRecibida(trx, tenantId, uuid, sqlDiaDelCfdi('c'), todayMx(), usos),
    };
  }

  /** `GET` — la propuesta, la bitácora y los diales. Sólo lee. */
  async estado(desde?: string, hasta?: string, hoy = todayMx()): Promise<EstadoComprasTarjeta> {
    const h = hasta && FECHA.test(hasta) ? hasta : hoy;
    const d = desde && FECHA.test(desde) ? desde : masDias(h, -DIAS_DE_LA_VENTANA);
    const recortado = d < masDias(h, -DIAS_MAXIMOS) ? masDias(h, -DIAS_MAXIMOS) : d;
    if (recortado > h) return this.estado(h, h, hoy);
    const tenantId = this.tenantCtx.requireTenantId();
    return leerEstado({ ...this.dependencias(tenantId), encendida: escrituraDeComprasEncendida(this.env), automatico: escrituraAutomaticaDeCompras(this.env) }, recortado, h, hoy);
  }

  /** `POST confirmar` — una persona confirma (o corrige) el reparto. La escribe la pasada, no este método. */
  confirmar(body: Partial<ConfirmarCompraBody>, quien: { id: string | null; nombre: string }): Promise<ResultadoConfirmar> {
    const tenantId = this.tenantCtx.requireTenantId();
    return confirmar(this.dependencias(tenantId), body, quien, todayMx(), horaMx());
  }
}
