import { MktRankingController } from './mkt-ranking.controller';
import type { MktRankingService } from './mkt-ranking.service';
import { PromoAgreementsController } from '../commercial-promo-agreements/promo-agreements.controller';
import type { PromoAgreementsService } from '../commercial-promo-agreements/promo-agreements.service';

/**
 * `[MKT.59]` Quién firma lo que se guarda en Mercadotecnia. El token de sesión (`JwtPayloadSesion`,
 * platform-core/auth/login-core.ts) trae el id de la persona en `sub`, NO en `id`: los dos controladores
 * leían `req.user.id`, siempre `undefined`, y todo acuerdo u objetivo guardado desde la pantalla quedaba
 * con `created_by`/`updated_by` vacío (medido en la base local el 2026-12-02: el alta de prueba sin autor).
 */
const SESION = { user: { sub: 'u-123', username: 'jefe_mkt', tenant_id: 't', role_name: 'jefe_marketing' } };

function espia<T>(metodos: string[]) {
  const llamadas: Record<string, unknown[]> = {};
  const svc = Object.fromEntries(metodos.map((m) => [m, (...a: unknown[]) => { llamadas[m] = a; return Promise.resolve({}); }])) as unknown as T;
  return { svc, llamadas };
}

describe('[MKT.59] quién firma: el id sale de `sub` del token', () => {
  it('⭐ el alta de un acuerdo (MKTN001) y su autorización llevan el id de la sesión', async () => {
    const { svc, llamadas } = espia<PromoAgreementsService>(['crear', 'autorizar']);
    const ctl = new PromoAgreementsController(svc);
    await ctl.crear(SESION as never, {} as never);
    await ctl.autorizar(SESION as never, 'a-1');
    expect(llamadas['crear'][1]).toEqual({ id: 'u-123', username: 'jefe_mkt' });
    expect(llamadas['autorizar'][1]).toEqual({ id: 'u-123', username: 'jefe_mkt' });
  });

  it('⭐ las escrituras del ranking (alta de promo, objetivos) también', async () => {
    const { svc, llamadas } = espia<MktRankingService>(['crearPromo', 'guardarObjetivos']);
    const ctl = new MktRankingController(svc);
    await ctl.crearPromo({} as never, SESION as never);
    await ctl.guardarObjetivos('k-62253', { items: [] }, SESION as never);
    expect(llamadas['crearPromo'][1]).toEqual({ id: 'u-123', username: 'jefe_mkt' });
    expect(llamadas['guardarObjetivos'][2]).toEqual({ id: 'u-123', username: 'jefe_mkt' });
  });

  it('[negativa] sin `sub` (y sin `id`) no se inventa un autor: va vacío, no el de otro', async () => {
    const { svc, llamadas } = espia<PromoAgreementsService>(['crear']);
    await new PromoAgreementsController(svc).crear({ user: { username: 'x' } } as never, {} as never);
    expect(llamadas['crear'][1]).toEqual({ id: undefined, username: 'x' });
  });
});
