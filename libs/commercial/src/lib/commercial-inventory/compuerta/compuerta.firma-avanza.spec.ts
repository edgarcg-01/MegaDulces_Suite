import 'reflect-metadata';
import { ConflictException } from '@nestjs/common';
import { CommercialInventoryModule } from '../commercial-inventory.module';
import { InventoryCountService } from '../inventory-count.service';
import { InventoryGateController } from './compuerta.controller';
import { InventoryGateService, type FirmaDeActaRespuesta } from './compuerta.service';

/**
 * ⭐⭐ `[ICR.Z1.26]` Firmar el acta de la ÚLTIMA vuelta pasa el folio a revisión en la misma acción
 * (Edgar, 2-dic: «agilicemos el proceso»). La firma nunca se pierde si el avance falla.
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];

const firma = (vuelta: number, ultima: boolean): FirmaDeActaRespuesta =>
  ({ ok: true, firmado_por: 'Claudia', firmado_en: '2026-12-02T20:00:00Z', compuerta: {} as FirmaDeActaRespuesta['compuerta'], vuelta, es_ultima_vuelta: ultima });

function armar(f: FirmaDeActaRespuesta, avanzar: () => Promise<{ current_pass: number; status: string; next: string }>) {
  const llamadas: unknown[] = [];
  const gate = { sign: async () => f } as unknown as InventoryGateService;
  const counts = { advancePass: async (...a: unknown[]) => { llamadas.push(a); return avanzar(); } } as unknown as InventoryCountService;
  return { ctl: new InventoryGateController(gate, counts), llamadas };
}

describe('[ICR.Z1.26] firmar la última vuelta = pasar a revisión', () => {
  it('última vuelta: avanza a revisión desde ESA vuelta y lo dice', async () => {
    const { ctl, llamadas } = armar(firma(2, true), async () => ({ current_pass: 2, status: 'review', next: 'review' }));
    const r = await ctl.sign('f');
    expect(llamadas).toEqual([['f', { desde_fase: 2 }]]);
    expect(r).toMatchObject({ ok: true, avanzo_a_revision: true, status: 'review', motivo_sin_avanzar: null });
  });

  it('⛔ NEGATIVA: la vuelta 1 de un doble ciego NO avanza (sigue «Empezar el 2.º conteo»)', async () => {
    const { ctl, llamadas } = armar(firma(1, false), async () => { throw new Error('no debía llamarse'); });
    const r = await ctl.sign('f');
    expect(llamadas).toEqual([]);
    expect(r).toMatchObject({ ok: true, avanzo_a_revision: false });
  });

  it('⛔ si el avance falla, la firma queda hecha y se dice por qué', async () => {
    const { ctl } = armar(firma(2, true), async () => { throw new ConflictException({ message: 'Vuelta 2: faltan 1 anaquel(es) por cerrar: TA05.' }); });
    const r = await ctl.sign('f');
    expect(r.ok).toBe(true);
    expect(r.firmado_por).toBe('Claudia');
    expect(r.avanzo_a_revision).toBe(false);
    expect(r.motivo_sin_avanzar).toContain('TA05');
  });

  it('arranque (#414): controlador y los dos servicios viven en el MISMO módulo; el controlador pide 2', () => {
    expect(meta<unknown>('controllers', CommercialInventoryModule)).toContain(InventoryGateController);
    const provs = meta<unknown>('providers', CommercialInventoryModule);
    expect(provs).toContain(InventoryGateService);
    expect(provs).toContain(InventoryCountService);
    expect(InventoryGateController.length).toBe(2);
  });
});
