import type { CommercialPushService, PushPayload } from '../commercial-push/commercial-push.service';
import { PosADistanciaAvisos } from './pos-a-distancia-avisos';
import type { AvisoPendiente } from './pos-a-distancia';

/** `[PDV.DIS]` El timbre: a quién, cuándo y cuántas veces suena. A quién le toca lo decide la base (`…it.spec.ts`). */
const aviso = (edad_s: number, ids: string[]): AvisoPendiente => ({ warehouse_code: '08', acto: 'cancelar', edad_s, ids });

describe('[PDV.DIS] el aviso al teléfono', () => {
  let mandados: [string, PushPayload][], falla: boolean, a: PosADistanciaAvisos;
  beforeEach(() => {
    vi.useFakeTimers(); mandados = []; falla = false;
    a = new PosADistanciaAvisos({ sendToUser: async (u: string, p: PushPayload) => { if (falla) throw new Error('sin red'); mandados.push([u, p]); return { sent: 1, pruned: 0 }; } } as unknown as CommercialPushService);
  });
  afterEach(() => vi.useRealTimers());

  it('avisa al pedir y otra vez al minuto, a cada quien una sola vez', async () => {
    expect(a.toca('s1')).toBe(true);
    await a.mandar('s1', aviso(0, ['zona']));
    vi.advanceTimersByTime(59_000); expect(a.toca('s1')).toBe(false); // las preguntas de cada dos segundos no avisan
    vi.advanceTimersByTime(1000); expect(a.toca('s1')).toBe(true);
    await a.mandar('s1', aviso(60, ['zona', 'direccion']));
    expect(mandados.map(([u]) => u)).toEqual(['zona', 'direccion']);
    vi.advanceTimersByTime(100_000); expect(a.toca('s1')).toBe(false);
  });

  it('si la base todavía no cumple el minuto, se vuelve a mirar', async () => {
    await a.mandar('s1', aviso(0, ['zona'])); vi.advanceTimersByTime(60_000);
    await a.mandar('s1', aviso(59.8, ['zona'])); expect(a.toca('s1')).toBe(true);
  });

  it('dice la sucursal por su nombre y qué se pide, sin importe; vence con la solicitud y abre la pantalla', async () => {
    await a.mandar('s1', aviso(100, ['zona']));
    const p = mandados[0][1];
    expect(p).toMatchObject({ url: '/tienda/solicitudes-caja', tag: 'caja-s1', abre: true, ttlS: 200 });
    expect(p.body).toContain('cancelar un ticket'); expect(p.body).not.toContain('08'); expect(p.body).not.toMatch(/\$/);
  });

  it('NEGATIVA: si el aviso falla, no revienta nada', async () => {
    falla = true;
    await expect(a.mandar('s1', aviso(0, ['zona']))).resolves.toBeUndefined();
    await expect(a.otroTelefono('u', 'iPhone')).resolves.toBeUndefined();
  });
});
