import { Module } from '@nestjs/common';
import { ScopeModule } from '@megadulces/platform-core';
import { PickingController } from './picking.controller';
import { PickingService } from './picking.service';
import { PickingConsolaController } from './picking-consola.controller';
import { PickingConsolaService } from './picking-consola.service';
import { PickingCapturaService } from './picking-captura.service';
import { ChecadoController } from './checado.controller';
import { ChecadoService } from './checado.service';
import { ChecadoKeplerService } from './checado-kepler.service';
import { KeplerPedidoChecadoAdapter } from './kepler-pedido-checado.adapter';
import { EmbarcadoKeplerService } from './embarcado-kepler.service';
import { KeplerPedidoEmbarcadoAdapter } from './kepler-pedido-embarcado.adapter';
import { SurtidoKeplerService } from './surtido-kepler.service';
import { KeplerPedidoSurtidoAdapter } from './kepler-pedido-surtido.adapter';
import { KeplerNoEscritoController } from './kepler-no-escrito.controller';
import { KeplerNoEscritoService } from './kepler-no-escrito.service';
import { KeplerPasadasService } from './kepler-pasadas-en-orden.service';
import { BultoContenidoController } from './bulto-contenido.controller';
import { BultoContenidoService } from './bulto-contenido.service';
import { EmbarqueRutaModule } from './embarque-ruta.module';
import { EmbarqueRutaService } from './embarque-ruta.service';
import { EmbarqueCargaController } from './embarque-carga.controller';
import { EMBARQUE_PARADAS, EmbarqueCargaService } from './embarque-carga.service';
import { DevolucionController } from './devolucion.controller';
import { DevolucionService } from './devolucion.service';

/**
 * Fase SU.2 — pool de pedidos por surtir y olas de surtido (ADR-067).
 * TenantKnexService/TenantContextService son globales.
 *
 * `[VEC.4]` `ScopeModule` va EXPLÍCITO aunque sea `@Global()`: la bandeja de avisos exige
 * `ScopeService` para recortar por sucursal y no es `@Optional()`. Sin el import Nest no
 * arranca — que es mejor que arrancar con el corte apagado y que cada sucursal vea los avisos
 * de las demás. Mismo criterio que `commercial-promo-sellout`.
 */
@Module({
  imports: [ScopeModule, EmbarqueRutaModule],
  // [GP.3c.2] La consola del coordinador va en su propio controlador y servicio: otro permiso
  // (ALMACEN_SURTIDO_COORDINAR) y otra persona que la del surtidor.
  controllers: [PickingController, PickingConsolaController, ChecadoController, EmbarqueCargaController, BultoContenidoController, KeplerNoEscritoController, DevolucionController],
  providers: [
    PickingService, PickingConsolaService, PickingCapturaService, ChecadoService,
    // [GP.12.4] El CHECADO hacia Kepler: la bandeja y su escritor (interruptor por sucursal, apagado al nacer).
    ChecadoKeplerService, KeplerPedidoChecadoAdapter,
    // [GP.12.5] La bandeja de EMBARCADO hacia Kepler (se llena al terminar la carga).
    EmbarcadoKeplerService, KeplerPedidoEmbarcadoAdapter,
    // [GP.12.1] [GP.12.2] La bandeja de SURTIDO hacia Kepler (se llena al cerrar la ola) · [GP.12.3] lo no escrito.
    SurtidoKeplerService, KeplerPedidoSurtidoAdapter, KeplerNoEscritoService, KeplerPasadasService,
    // [GP.ST.11] Qué lleva un bulto, escaneando su etiqueta.
    BultoContenidoService,
    // [GP.15] La carga por escaneo; la parada de cada pedido sale de embarque-ruta (GP.ST.10).
    EmbarqueCargaService, { provide: EMBARQUE_PARADAS, useExisting: EmbarqueRutaService },
    // [GP.16] La devolución de un pedido cancelado a medio camino («Por regresar»).
    DevolucionService,
  ],
  exports: [PickingService, EmbarqueCargaService],
})
export class CommercialPickingModule {}
