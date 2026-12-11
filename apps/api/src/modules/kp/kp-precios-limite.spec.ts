import 'reflect-metadata';
import { KpController } from './kp.controller';

/**
 * `[OPS.KP.1]` El catálogo público de precios tiene un tope PROPIO, en un tier que el servidor lee.
 *
 * `/api/kp/precios-todos` es `@Public()` y devuelve el catálogo entero (3.1 MB, 3.5 s). Con sólo el
 * tope general (200/min por IP) cualquiera podía descargarlo 200 veces por minuto.
 * Se lee la metadata que deja `@Throttle` en el método: `THROTTLER:LIMIT<tier>` y `THROTTLER:TTL<tier>`.
 */
const handler = KpController.prototype.getPreciosTodos;
const limite = (tier: string) => Reflect.getMetadata(`THROTTLER:LIMIT${tier}`, handler);
const ventana = (tier: string) => Reflect.getMetadata(`THROTTLER:TTL${tier}`, handler);

describe('[OPS.KP.1] tope de /kp/precios-todos', () => {
  it('20 descargas cada 10 minutos, en el tier long', () => {
    expect(limite('long')).toBe(20);
    expect(ventana('long')).toBe(600_000);
  });

  it('⛔ NEGATIVA: un tier que el servidor no configura no cuenta como tope', () => {
    // `default` no existe en LIMITADORES: un @Throttle({ default }) no limita nada.
    expect(limite('default')).toBeUndefined();
  });

  it('la consulta de UN precio (cada escaneo del kiosco) no lleva este tope', () => {
    expect(Reflect.getMetadata('THROTTLER:LIMITlong', KpController.prototype.getPrecio)).toBeUndefined();
  });
});
