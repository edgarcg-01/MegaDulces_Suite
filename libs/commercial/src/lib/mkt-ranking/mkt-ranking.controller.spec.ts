import { BadRequestException } from '@nestjs/common';
import { MktRankingController } from './mkt-ranking.controller';
import type { MktRankingService } from './mkt-ranking.service';

/**
 * `[MKT.51]` `GET venta?desde=&hasta=`: el controlador revisa la FORMA del rango (las dos fechas,
 * AAAA-MM-DD) y lo pasa al servicio; el significado (orden, futuro, máximo de días) lo revisa el
 * servicio (`resolverPeriodo`, probado en `mkt-ranking.logic.spec.ts`).
 */
function con() {
  const llamadas: unknown[][] = [];
  const svc = { venta: (...a: unknown[]) => { llamadas.push(a); return Promise.resolve({}); } } as unknown as MktRankingService;
  return { ctl: new MktRankingController(svc), llamadas };
}

describe('[MKT.51] controlador: el rango libre', () => {
  it('con las dos fechas, se las pasa al servicio como tercer argumento', async () => {
    const { ctl, llamadas } = con();
    await ctl.venta(undefined, undefined, undefined, undefined, '2026-11-09', '2026-11-18');
    expect(llamadas[0][2]).toEqual({ desde: '2026-11-09', hasta: '2026-11-18' });
  });

  it('sin rango, el servicio recibe la semana y nada de rango (como antes)', async () => {
    const { ctl, llamadas } = con();
    await ctl.venta('2026-11-16');
    expect(llamadas[0][0]).toBe('2026-11-16');
    expect(llamadas[0][2]).toBeUndefined();
  });

  it('[negativa] una sola fecha, o «hasta» vacío, es un 400', () => {
    const { ctl, llamadas } = con();
    expect(() => ctl.venta(undefined, undefined, undefined, undefined, '2026-11-09', undefined)).toThrow(BadRequestException);
    expect(() => ctl.venta(undefined, undefined, undefined, undefined, '2026-11-09', '')).toThrow('las dos fechas');
    expect(() => ctl.venta(undefined, undefined, undefined, undefined, undefined, '2026-11-18')).toThrow('las dos fechas');
    expect(llamadas).toHaveLength(0);
  });

  it('[negativa] una fecha sin forma AAAA-MM-DD es un 400 que dice cuál', () => {
    const { ctl } = con();
    expect(() => ctl.venta(undefined, undefined, undefined, undefined, '9/11/2026', '2026-11-18')).toThrow('«desde»');
    expect(() => ctl.venta(undefined, undefined, undefined, undefined, '2026-11-09', 'ayer')).toThrow('«hasta»');
  });
});
