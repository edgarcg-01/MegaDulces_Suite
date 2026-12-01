import { Global, Injectable, Module, NotFoundException } from '@nestjs/common';
import { SUPPLIER_BALANCE_PORT, type SaldoDelProveedor, type SupplierBalancePort } from '@megadulces/contracts';
import { CreditorStatementsService, FinanceCreditorStatementsModule } from '@megadulces/finance';

/**
 * `[PQ.3.9]` — Composition root del puerto de SALDO del proveedor (anexo C §10.21, DC49).
 *
 * La ficha de la revisión de negocio (`libs/commercial`, Compras › Proveedores › Revisión) muestra la cartera con el
 * proveedor, y commercial no puede importar finance por frontera. Aquí, único lugar que conoce los dos lados, el puerto
 * se contesta con el estado de cuenta de acreedores que ya existe (ECA, `CreditorStatementsService.estadoCuenta`, sólo
 * pendientes): los MISMOS totales que ve Tesorería, sin una segunda consulta de la deuda (ADR-056).
 *
 * Sólo totales: el detalle por factura y pago sigue en Finanzas con su llave (DC49).
 */
@Injectable()
export class SupplierBalanceAdapter implements SupplierBalancePort {
  constructor(private readonly eca: CreditorStatementsService) {}

  async saldoDelProveedor(codigo: string): Promise<SaldoDelProveedor | null> {
    try {
      const e = await this.eca.estadoCuenta(codigo, { pendientes: true });
      return {
        pendiente: e.totales.pendiente,
        vencido: e.totales.vencido,
        pagos_sin_aplicar: e.totales.pagos_sin_aplicar,
        saldo: e.totales.saldo,
        programado: e.calendario.medido ? e.calendario.programado : null,
        documentos_pendientes: e.documentos.length,
        al: e.al,
      };
    } catch (err) {
      // «No hay acreedor X en Kepler»: no se le debe nada; cualquier otro error sube y la ficha lo declara.
      if (err instanceof NotFoundException) return null;
      throw err;
    }
  }
}

@Global()
@Module({
  imports: [FinanceCreditorStatementsModule],
  providers: [SupplierBalanceAdapter, { provide: SUPPLIER_BALANCE_PORT, useExisting: SupplierBalanceAdapter }],
  exports: [SUPPLIER_BALANCE_PORT],
})
export class SupplierBalanceBindingModule {}
