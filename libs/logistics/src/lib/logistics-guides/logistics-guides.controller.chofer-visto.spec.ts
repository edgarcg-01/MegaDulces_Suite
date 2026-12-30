import 'reflect-metadata';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { LogisticsGuidesController } from './logistics-guides.controller';
import type { LogisticsGuidesService } from './logistics-guides.service';

/**
 * [EMB.SIN-TRIPULACION] Los dos POST que guardan la guía leen de la query el chofer que la pantalla mostró
 * (`?seen_driver_id=`) y se lo pasan al servicio. Si el controller no lo pasa, la comparación del servicio no
 * corre y nadie lo nota: el servidor se porta como antes, sin error.
 */
describe('[EMB.SIN-TRIPULACION] el controller pasa al servicio el chofer que vio la pantalla', () => {
  for (const metodo of ['complete', 'guardarTripulacion'] as const) {
    it(`${metodo}: lee ?seen_driver_id= de la query y lo pasa tal cual`, async () => {
      const args = (Reflect.getMetadata(ROUTE_ARGS_METADATA, LogisticsGuidesController, metodo) ?? {}) as Record<string, { index: number; data?: unknown }>;
      const query = Object.entries(args).filter(([clave]) => clave.startsWith(`${RouteParamtypes.QUERY}:`)).map(([, a]) => a);
      expect(query).toEqual([expect.objectContaining({ index: 2, data: 'seen_driver_id' })]);

      const service = { [metodo]: vi.fn().mockResolvedValue({}) } as unknown as LogisticsGuidesService;
      const controller = new LogisticsGuidesController(service);
      const body = { helper1_id: null, helper2_id: null };
      await controller[metodo]('guia-inventada', body as never, 'chofer-visto-inventado');
      expect(service[metodo]).toHaveBeenCalledWith('guia-inventada', body, 'chofer-visto-inventado');
    });
  }
});
