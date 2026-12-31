import * as webpush from 'web-push';
import { CommercialPushService } from './commercial-push.service';

vi.mock('web-push', () => ({ setVapidDetails: vi.fn(), sendNotification: vi.fn(async () => ({})) }));

/** `[PDV.DIS]` Lo que se agregó al aviso no cambia el de quien ya lo usa (vendedores de ruta y Portal). */
describe('CommercialPushService', () => {
  const tabla = { where: () => tabla, select: async () => [{ id: 1, endpoint: 'e', p256dh: 'p', auth: 'a' }], update: async () => 1 } as Record<string, unknown>;
  const servicio = () => {
    vi.stubEnv('VAPID_PUBLIC_KEY', 'pub'); vi.stubEnv('VAPID_PRIVATE_KEY', 'priv');
    return new CommercialPushService(Object.assign(() => tabla, { fn: { now: () => 'now' } }) as never, {} as never);
  };
  const ultimo = () => { const c = vi.mocked(webpush.sendNotification).mock.lastCall!; return { n: JSON.parse(String(c[1])).notification, opciones: c[2] }; };
  afterEach(() => vi.unstubAllEnvs());

  it('el de siempre sale igual: icono del Portal, sin abrir nada solo y sin vencimiento', async () => {
    expect(await servicio().sendToUser('u', { title: 'T', body: 'B', url: '/vendor/close-route', tag: 't' })).toEqual({ sent: 1, pruned: 0 });
    expect(ultimo()).toEqual({ n: { title: 'T', body: 'B', icon: '/assets/icons/icon-192.png', badge: '/assets/icons/icon-192.png', tag: 't', data: { url: '/vendor/close-route' } }, opciones: undefined });
  });

  it('el de la caja abre su pantalla y vence', async () => {
    await servicio().sendToUser('u', { title: 'T', body: 'B', url: '/tienda/solicitudes-caja', icon: '/i.png', abre: true, ttlS: 200 });
    expect(ultimo()).toMatchObject({ n: { icon: '/i.png', data: { onActionClick: { default: { operation: 'openWindow', url: '/tienda/solicitudes-caja' } } } }, opciones: { TTL: 200, urgency: 'high' } });
  });
});
