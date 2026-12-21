import { createHash } from 'node:crypto';
import { Permission, PERMISSIONS_KEY, ANY_PERMISSIONS_KEY } from '@megadulces/platform-core';
import { textoHuellaCelular } from '@megadulces/contracts/pos/protocolo-caja';
import { PosClientesController, PosClientesService } from './pos-clientes.controller';
import { celularesDeCaja, type ClienteDeCaja } from './pos-clientes';

/**
 * F5 por celular — las huellas que baja la caja. La consulta se simula: lo que se prueba es a qué cliente de la caja se
 * liga cada teléfono y que el número no salga. Valores esperados escritos a mano: la huella de 3531234567 es SHA-256 de
 * «celular-v1:3531234567», calculada aquí con node, no con el código que se prueba.
 */
const T = '00000000-0000-0000-0000-00000000d01c';
const h = (cel: string) => createHash('sha256').update(`celular-v1:${cel}`, 'utf8').digest('hex');
const LISTA: ClienteDeCaja[] = [
  { id: 'alta-b-nueva', clave: '10002', nombre: 'BODEGA', nombre_comercial: null, rfc: 'BBB020202BB2' },
  { id: 'alta-espera', clave: null, nombre: 'ESPERA', nombre_comercial: null, rfc: 'XAXX010101000' },
];
const fila = (o: Record<string, string | null>) => ({ id: 'x', status: 'ligada', clave: null, t1: null, t2: null, t3: null, ...o });
const trxCon = (rows: unknown[]) => ({ raw: async () => ({ rows }) });

describe('F5 por celular: las huellas de la caja', () => {
  it('cada teléfono se liga al cliente de la caja que lo representa: el de su clave, o el alta que espera clave', async () => {
    const rows = [
      fila({ id: 'alta-b-vieja', clave: '10002', t1: '353 123 4567' }),                // alta vieja de la misma clave
      fila({ id: 'alta-b-nueva', clave: '10002', t2: '+52 1 353 765 4321' }),          // celular con +52 1
      fila({ id: 'alta-espera', status: 'lista_para_kepler', t1: '3510000000' }),
      fila({ id: 'alta-fuera', clave: '99999', t1: '3519999999' }),                    // su clave no está en la lista
      fila({ id: 'alta-espera-fuera', status: 'lista_para_kepler', t1: '3518888888' }), // no está en la lista
    ];
    const r = await celularesDeCaja(trxCon(rows) as never, T, LISTA);
    expect(r).toEqual([
      { huella: h('3531234567'), id: 'alta-b-nueva' },
      { huella: h('3537654321'), id: 'alta-b-nueva' },
      { huella: h('3510000000'), id: 'alta-espera' },
    ]);
  });

  it('el número nunca sale: sólo su huella; lo que no es un celular de 10 dígitos no se manda', async () => {
    const rows = [fila({ id: 'a', clave: '10002', t1: '3531234567', t2: '12345', t3: 'sin telefono' })];
    const r = await celularesDeCaja(trxCon(rows) as never, T, LISTA);
    expect(r).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain('3531234567');
    expect(r[0].huella).toBe(h('3531234567'));
    expect(textoHuellaCelular('3531234567')).toBe('celular-v1:3531234567');
  });

  it('el mismo celular repetido en el mismo cliente va una vez', async () => {
    const rows = [fila({ id: 'a', clave: '10002', t1: '3531234567', t2: '353-123-4567' }), fila({ id: 'b', clave: '10002', t1: '3531234567' })];
    expect(await celularesDeCaja(trxCon(rows) as never, T, LISTA)).toEqual([{ huella: h('3531234567'), id: 'alta-b-nueva' }]);
  });

  it('el endpoint pide sólo STORE_POS_LIBRO_SUBIR, como la lista', () => {
    const m = PosClientesController.prototype.celulares as object;
    expect(Reflect.getMetadata(PERMISSIONS_KEY, m)).toEqual([Permission.STORE_POS_LIBRO_SUBIR]);
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, m)).toBeUndefined();
  });

  it('NEGATIVA: sin tenant en la sesión no lee nada', async () => {
    const run = vi.fn();
    const ctx = { requireTenantId: () => { throw new Error('sin tenant'); } };
    await expect(new PosClientesService({ run } as never, ctx as never).celulares()).rejects.toThrow('sin tenant');
    expect(run).not.toHaveBeenCalled();
  });
});
