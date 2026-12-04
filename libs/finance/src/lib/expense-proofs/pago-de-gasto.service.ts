import { Injectable, Logger } from '@nestjs/common';
import {
  GASTOS_POR_PAGAR_DIAS, type GastoPorPagar, type PagoDeGastoPedido, type PagoDeGastoResultado,
} from '@megadulces/contracts';
import { KeplerPagoSinkAdapter, type EntregaPagoKepler } from '../payment-calendar/kepler-pago/kepler-pago-sink.adapter';
import { GastosPorPagarService } from './gastos-por-pagar.service';

/** `kdxe.c4` / `c5` del gasto `X-A-10`: lo que el pago salda. */
export const TIPO_GASTO = 10;
export const SUBTIPO_GASTO = 1;

/**
 * La referencia (`kdm1.c11`) con la que la Suite escribe el pago de un gasto. **Determinista a propósito**:
 * es lo que hace que un segundo intento ENCUENTRE el pago anterior en vez de escribir otro
 * (`foliosConReferencia` filtra por `c67='SUITE'`, así que no choca con lo que teclea la gente —medido el
 * 2026-12-04: la referencia de los pagos en efectivo es texto libre y en 7 de 15 viene vacía).
 */
export function referenciaDelGasto(folio: string): string {
  return `GASTO ${String(folio ?? '').trim()}`;
}

/** `NN|XA1001|folio` → sus partes. `null` si no tiene esa forma. */
export function partesDeRef(ref: string): { sucursal: string; folio: string } | null {
  const m = /^(\d{2})\|XA1001\|(\S+)$/.exec(String(ref ?? '').trim());
  return m ? { sucursal: m[1], folio: m[2] } : null;
}

/** El motivo, en palabras, de un gasto que la Suite no puede pagar. */
export function motivoDeNoPagable(g: GastoPorPagar): string {
  switch (g.pagable) {
    case 'apagada':
      return `La escritura del pago en efectivo está apagada para la sucursal ${g.sucursal}: espera el dictamen de Contabilidad sobre la deducibilidad del efectivo`;
    case 'no_es_de_efectivo':
      return `A ${g.acreedor ?? g.acreedor_clave} no siempre se le paga de la caja (${g.historial.efectivo} de ${g.historial.pagos} pagos): este pago lo decide el Calendario`;
    case 'sin_historial':
      return `${g.acreedor ?? g.acreedor_clave} tiene ${g.historial.pagos} pagos medidos en ${g.sucursal}: no alcanzan para afirmar que se le paga en efectivo`;
    default:
      return 'El gasto no se puede pagar desde la Suite';
  }
}

/**
 * ⭐ `[PGP.254]` **La Suite escribe el `X-D-26` del gasto de caja chica**, contra la cuenta `0011`
 * (CAJA GENERAL), uno por gasto.
 *
 * No hay escritor nuevo: reusa `KeplerPagoSinkAdapter` (`[PGP.106]`), el mismo que ya escribe el pago a
 * proveedor y las comisiones del banco, con sus ocho escrituras en una transacción. Lo único propio de
 * acá es QUÉ pago se arma y, sobre todo, **cuándo NO se arma**.
 *
 * ── Qué decide, y qué no ───────────────────────────────────────────────────────────────────────
 * El veredicto `pagable` **no se re-deriva acá**: lo da el motor de la cola (`[PGP.251]`). Una segunda
 * implementación de la misma regla es como se enciende algo que estaba apagado.
 *
 * ── Los cinco candados, todos cerrados por default ─────────────────────────────────────────────
 *  1. `KEPLER_PAGO_ESCRITURA=encendida` · 2. `KEPLER_PAGO_EFECTIVO_SUCURSALES` incluye esa sucursal
 *  3. `KEPLER_PUSH_URL_NN` · 4. `KEPLER_PAGO_TEMPLATE_FOLIO_NN` · 5. los `GRANT` en Kepler.
 *
 * ── Por qué no puede pagar dos veces ───────────────────────────────────────────────────────────
 *  a. **Antes** de escribir pregunta a Kepler si ya hay un `X-D-26` de la Suite con esta referencia.
 *  b. Y aunque esa pregunta fallara: el armador rechaza aplicar más de lo que `kdxe.c20` debe HOY, y un
 *     gasto ya pagado debe cero. ⭐ El candado de verdad es el saldo vivo, no la bandera.
 *
 * @see docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_GASTO_APLICADO_SIN_PAGO.md
 */
@Injectable()
export class PagoDeGastoEnEfectivoService {
  private readonly logger = new Logger(PagoDeGastoEnEfectivoService.name);

  constructor(private readonly cola: GastosPorPagarService, private readonly kepler: KeplerPagoSinkAdapter) {}

  async pagar(pedido: PagoDeGastoPedido): Promise<PagoDeGastoResultado> {
    const partes = partesDeRef(pedido.ref);
    if (!partes) return { estado: 'rechazado', motivo: `«${pedido.ref}» no es la referencia de un gasto (NN|XA1001|folio)` };

    // 1 · El gasto, tal como lo ve la cola: misma consulta, mismo motor, mismo veredicto.
    const cola = await this.cola.cola({ dias: pedido.dias ?? GASTOS_POR_PAGAR_DIAS });
    const g = cola.gastos.find((x) => x.ref === pedido.ref);
    if (!g) {
      return {
        estado: 'rechazado',
        motivo: `El gasto ${partes.folio} de la sucursal ${partes.sucursal} ya no está esperando pago en los últimos ${cola.dias} días: o alguien lo pagó, o es más viejo que la ventana`,
      };
    }
    if (g.pagable !== 'si') return { estado: 'rechazado', motivo: motivoDeNoPagable(g) };
    if (!g.acreedor_clave) return { estado: 'rechazado', motivo: `El gasto ${g.folio} no dice a qué acreedor se le debe (kdm1.c10 vacío)` };
    if (!(g.importe > 0)) return { estado: 'rechazado', motivo: `El gasto ${g.folio} vale ${g.importe}: no hay nada que pagar` };

    const referencia = referenciaDelGasto(g.folio);
    const entrega: EntregaPagoKepler = {
      sucursal: g.sucursal,
      // GP5: el pago lleva **el día del gasto**, no el de hoy. El dinero salió de la caja ese día; fecharlo
      // hoy movería el saldo de caja de un día en que no pasó nada.
      fecha: g.fecha,
      hora: '00:00',
      referencia,
      acreedor: g.acreedor_clave,
      importe: g.importe,
      // El efectivo no sale de una cuenta bancaria: la cuenta de tesorería la pone el adapter (`0011`).
      origen: { bank: '', account_label: '' },
      efectivo: true,
      destino: null,
      facturas: [{ tipo: TIPO_GASTO, subtipo: SUBTIPO_GASTO, folio: g.folio, aplicado: g.importe }],
    };

    // 2 · ¿Un intento anterior ya llegó? (un COMMIT cuya respuesta se perdió sale como «rechazado»).
    const antes = await this.kepler.foliosConReferencia(g.sucursal, referencia);
    if (antes === null) {
      return { estado: 'rechazado', motivo: `No se pudo preguntar a Kepler ${g.sucursal} si el pago ya existe: no se escribe a ciegas` };
    }
    if (antes.length) {
      this.logger.log(`Gasto ${g.ref}: el pago ya estaba en Kepler (${antes.join(', ')}); no se escribe otro`);
      return { estado: 'escrito', sucursal: g.sucursal, folios: antes, gasto: g.folio, importe: g.importe };
    }

    // 3 · Escribir.
    const r = await this.kepler.entregar(entrega);
    if (r.estado === 'escrito') {
      this.logger.log(`Gasto ${g.ref} pagado en efectivo: Kepler ${r.kepler.sucursal}/X-D-${r.kepler.tipo}/${r.kepler.folios.join(', ')} por ${g.importe}`);
      return { estado: 'escrito', sucursal: r.kepler.sucursal, folios: r.kepler.folios, gasto: g.folio, importe: g.importe };
    }

    // 4 · Un «rechazado» puede ser un COMMIT que llegó: se vuelve a preguntar antes de dar el no.
    const despues = await this.kepler.foliosConReferencia(g.sucursal, referencia);
    if (despues && despues.length) {
      this.logger.warn(`Gasto ${g.ref}: Kepler respondió «${r.motivo}» pero el pago SÍ está (${despues.join(', ')})`);
      return { estado: 'escrito', sucursal: g.sucursal, folios: despues, gasto: g.folio, importe: g.importe };
    }
    if (despues === null) {
      this.logger.error(`Gasto ${g.ref}: Kepler incierto (${r.motivo}) y no se pudo confirmar si escribió`);
      return { estado: 'rechazado', motivo: `Kepler respondió «${r.motivo}» y no se pudo confirmar si el pago quedó escrito: revisarlo en Kepler antes de reintentar` };
    }
    return { estado: 'rechazado', motivo: r.motivo };
  }
}
