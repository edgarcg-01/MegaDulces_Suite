import { RecepcionEtiquetasGateway, salaDePersona, salaDeSusPc } from './recepcion-etiquetas.gateway';

/**
 * `[PQ.112.13]` E2b — el canal entre el teléfono y la PC de UNA persona. Con dobles del servidor de sockets: lo que se
 * cuida es a quién le llega una etiqueta, no el transporte.
 */
const T = '00000000-0000-0000-0000-00000000d01c';
const ETQ = [{ numero: '4000000001' }] as never[];

function cliente(token: string | null) {
  return {
    handshake: { auth: token ? { token } : {}, headers: {} },
    data: undefined as unknown,
    rooms: new Set<string>(),
    emit: vi.fn(),
    disconnect: vi.fn(),
    join: vi.fn(async function (this: { rooms: Set<string> }, r: string) { this.rooms.add(r); }),
  };
}

function servidor(salas: Record<string, number>) {
  const emitidos: Array<{ sala: string; evento: string; datos: unknown }> = [];
  return {
    emitidos,
    in: (sala: string) => ({ fetchSockets: async () => Array.from({ length: salas[sala] ?? 0 }) }),
    to: (sala: string) => ({ emit: (evento: string, datos: unknown) => emitidos.push({ sala, evento, datos }) }),
  };
}

function gateway(payload: unknown) {
  const jwt = { verify: vi.fn(() => { if (payload instanceof Error) throw payload; return payload; }) };
  return new RecepcionEtiquetasGateway(jwt as never);
}

describe('[PQ.112.13] RecepcionEtiquetasGateway', () => {
  it('⛔ sin la llave de Entradas, o con un token inválido, se desconecta', () => {
    const sinLlave = cliente('x'.repeat(20));
    const g = gateway({ tenant_id: T, username: 'rafael_quirino', role_name: 'compras', permissions: {} });
    g.server = servidor({}) as never;
    g.handleConnection(sinLlave as never);
    expect(sinLlave.disconnect).toHaveBeenCalled();
    expect(sinLlave.emit).toHaveBeenCalledWith('auth_error', { reason: 'forbidden' });

    const malo = cliente('x'.repeat(20));
    const g2 = gateway(new Error('jwt expired'));
    g2.handleConnection(malo as never);
    expect(malo.disconnect).toHaveBeenCalled();
  });

  it('⭐ con la llave, el equipo entra a la sala de SU persona; la PC, además a la de sus PC', async () => {
    const c = cliente('x'.repeat(20));
    const g = gateway({ tenant_id: T, username: 'Rafael_Quirino', role_name: 'compras', permissions: { COMMERCIAL_INVENTORY_RECIBIR: true } });
    g.server = servidor({}) as never;
    g.handleConnection(c as never);
    expect(c.disconnect).not.toHaveBeenCalled();
    expect(c.rooms.has(salaDePersona(T, 'rafael_quirino'))).toBe(true);
    expect(await g.impresora(c as never)).toEqual({ ok: true });
    expect(c.rooms.has(salaDeSusPc(T, 'rafael_quirino'))).toBe(true);
  });

  it('⛔ las etiquetas van sólo a las PC de quien recibió, y dice a cuántas llegaron', async () => {
    const g = gateway({});
    const s = servidor({ [salaDeSusPc(T, 'rafael_quirino')]: 1, [salaDeSusPc(T, 'juan_elizarraras')]: 1 });
    g.server = s as never;
    const n = await g.enviar(T, 'rafael_quirino', { request_key: 'k1', nombre: 'Bombón', etiquetas: ETQ });
    expect(n).toBe(1);
    expect(s.emitidos).toEqual([{ sala: salaDeSusPc(T, 'rafael_quirino'), evento: 'etiquetas', datos: { request_key: 'k1', nombre: 'Bombón', etiquetas: ETQ } }]);
  });

  it('⛔ sin PC abierta no emite y responde 0; sin usuario o sin etiquetas, tampoco', async () => {
    const g = gateway({});
    const s = servidor({});
    g.server = s as never;
    expect(await g.enviar(T, 'rafael_quirino', { request_key: 'k1', nombre: 'Bombón', etiquetas: ETQ })).toBe(0);
    expect(await g.enviar(T, null, { request_key: 'k1', nombre: 'Bombón', etiquetas: ETQ })).toBe(0);
    expect(await g.enviar(T, 'rafael_quirino', { request_key: 'k1', nombre: 'Bombón', etiquetas: [] })).toBe(0);
    expect(s.emitidos).toEqual([]);
  });

  it('⛔ si el canal falla, no lanza: lo guardado no depende de la PC', async () => {
    const g = gateway({});
    g.server = { in: () => ({ fetchSockets: async () => { throw new Error('redis caído'); } }), to: () => ({ emit: vi.fn() }) } as never;
    await expect(g.enviar(T, 'rafael_quirino', { request_key: 'k1', nombre: 'Bombón', etiquetas: ETQ })).resolves.toBe(0);
  });
});
