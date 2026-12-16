/**
 * ⛔ `[ICR.R4a]` (ley 6) Una captura que llega por la red sin su identificador no se guarda.
 *
 * El identificador (`scan_uuid`) es lo que hace que reenviar una captura no la duplique: el servidor la reconoce y
 * contesta «ya estaba». Sin él, el servicio inventaba uno al azar y un reintento de la red contaba dos veces. Se
 * prueba en el controlador, que es la frontera: el servicio sigue aceptando llamadas internas sin él.
 */
import { BadRequestException } from '@nestjs/common';
import { InventoryCountController } from './inventory-count.controller';

/* eslint-disable @typescript-eslint/no-explicit-any */

describe('[ICR.R4a] POST :id/count exige el identificador de la captura', () => {
  const llamadas: any[] = [];
  const servicio = { submitCount: async (id: string, body: any) => (llamadas.push({ id, body }), { ok: true }) };
  const sinNombre = { anotarSiDesconocido: async (_id: string, _b: unknown, e: unknown) => Promise.reject(e) };
  const ctrl = new InventoryCountController(servicio as any, sinNombre as any);
  const FOLIO = '11111111-1111-4111-8111-111111111111';

  beforeEach(() => (llamadas.length = 0));

  async function codigoDe(x: () => unknown): Promise<string | undefined> {
    try {
      await x();
    } catch (e: any) {
      expect(e).toBeInstanceOf(BadRequestException);
      return e.getResponse()?.code;
    }
    throw new Error('Se esperaba un 400 y la llamada PASÓ.');
  }

  it.each([
    ['sin scan_uuid', {}],
    ['scan_uuid vacío', { scan_uuid: '' }],
    ['el respaldo viejo «hora-hex», que no es UUID', { scan_uuid: '1765830000000-9f3a2b' }],
  ])('⛔ %s → 400 CAPTURA_SIN_IDENTIFICADOR y el servicio no se llama', async (_c, extra) => {
    expect(await codigoDe(() => ctrl.submit(FOLIO, { barcode: '7501', quantity: 3, ...extra } as any))).toBe('CAPTURA_SIN_IDENTIFICADOR');
    expect(llamadas).toHaveLength(0);
  });

  it('CONTROL · con su UUID pasa al servicio tal cual', async () => {
    const body = { barcode: '7501', quantity: 3, scan_uuid: '0b6f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4' };
    await expect(ctrl.submit(FOLIO, body as any)).resolves.toEqual({ ok: true });
    expect(llamadas).toEqual([{ id: FOLIO, body }]);
  });
});
