import { Permission, PERMISSIONS_KEY, ANY_PERMISSIONS_KEY } from '@megadulces/platform-core';
import { PosClientesController, PosClientesService } from './pos-clientes.controller';
import { clientesDeCaja } from './pos-clientes';

/**
 * `[PDV.CLI]` — La lista de clientes de la caja la abre la llave de la caja, no la de Alta de clientes (que abre la
 * bandeja entera, con dirección, teléfono y crédito). Lo que la consulta hace con la base lo prueba
 * `pos-clientes.it.spec.ts` contra Postgres real.
 */
vi.mock('./pos-clientes', () => ({ clientesDeCaja: vi.fn() }));

const T = '00000000-0000-0000-0000-00000000d01c';

describe('[PDV.CLI] clientes de la caja', () => {
  it('pide sólo STORE_POS_LIBRO_SUBIR', () => {
    const m = PosClientesController.prototype.listar as object;
    expect(Reflect.getMetadata(PERMISSIONS_KEY, m)).toEqual([Permission.STORE_POS_LIBRO_SUBIR]);
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, m)).toBeUndefined();
  });

  it('lee con el tenant de la sesión y dice cuándo se generó', async () => {
    const usados: string[] = [];
    const tk = { run: async (t: string, f: (trx: unknown) => unknown) => { usados.push(t); return f({}); } };
    const ctx = { requireTenantId: () => T };
    vi.mocked(clientesDeCaja).mockResolvedValue([{ id: '7b1c0e2a-0000-4000-8000-000000000001', clave: '10001', nombre: 'X', nombre_comercial: null, rfc: 'XAXX010101000', sucursales: [], otra_persona: [] }]);
    const r = await new PosClientesService(tk as never, ctx as never).listar();
    expect(usados).toEqual([T]);
    expect(vi.mocked(clientesDeCaja).mock.calls[0][1]).toBe(T);
    expect(r.clientes).toHaveLength(1);
    expect(Number.isNaN(Date.parse(r.generated_at))).toBe(false);
    // [PDV.AUT] AUT.4: la lista sale de la Suite; la frescura ya no habla de las fichas de Kepler.
    expect(JSON.stringify(r.freshness)).not.toMatch(/kepler/i);
    expect(JSON.stringify(r.freshness)).toContain('customer_onboarding_requests');
  });

  it('NEGATIVA: sin tenant en la sesión no lee nada', async () => {
    vi.mocked(clientesDeCaja).mockClear();
    const ctx = { requireTenantId: () => { throw new Error('sin tenant'); } };
    await expect(new PosClientesService({ run: vi.fn() } as never, ctx as never).listar()).rejects.toThrow('sin tenant');
    expect(clientesDeCaja).not.toHaveBeenCalled();
  });
});
