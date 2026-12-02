import { Module } from '@nestjs/common';
import { KEPLER_INVENTORY_ADJUSTMENT_SINK_PORT } from '@megadulces/contracts';
import { NoContadorDelFolioGuard } from '../no-contador-del-folio.guard';
import { KeplerInventarioSinkAdapter } from '../kepler-inventario-sink.adapter';
import { AjusteKeplerController } from './ajuste-kepler.controller';
import { AjusteKeplerService } from './ajuste-kepler.service';

/**
 * `[ICR.Z7]` Ajuste y exportación del inventario total, con el escritor directo a Kepler REGISTRADO
 * (antes no lo registraba ningún módulo) pero APAGADO: `AjusteKeplerService.escribirEnKepler` exige
 * la fila `kepler_push_switch` (tipo `inventario_fisico`) encendida Y `KEPLER_INVENTARIO_ESCRITURA=encendida`.
 * Sin `KEPLER_PUSH_URL_NN` el adapter ni siquiera tiene servidor al que conectarse.
 */
@Module({
  controllers: [AjusteKeplerController],
  providers: [
    NoContadorDelFolioGuard,
    AjusteKeplerService,
    { provide: KEPLER_INVENTORY_ADJUSTMENT_SINK_PORT, useClass: KeplerInventarioSinkAdapter },
  ],
  exports: [AjusteKeplerService],
})
export class InventoryAjusteKeplerModule {}
