import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InventoryOfflineService, type CapturaEnCola } from './inventory-offline.service';
import { OfflineDatabaseService } from './offline-database.service';

/**
 * `[ICR.8E.1]` `[ICR.8E.2]` **Lo que el servidor rechaza también queda allá**, y el teléfono pregunta sin reenviar.
 * De dónde sale lo esperado: 8 Esquinas (2026-12-27), 69 capturas sólo en los teléfonos y 3,701 rechazos que eran
 * el teléfono volviendo a mandar la misma captura para saber si ya tenía nombre.
 */
function doble(filas: CapturaEnCola[]) {
  const tabla = new Map(filas.map((f) => [f.scan_uuid, { ...f }]));
  const inventoryScans = {
    toArray: async () => [...tabla.values()].map((f) => ({ ...f })),
    get: async (k: string) => (tabla.has(k) ? { ...tabla.get(k)! } : undefined),
    update: async (k: string, c: Partial<CapturaEnCola>) => { if (!tabla.has(k)) return 0; tabla.set(k, { ...tabla.get(k)!, ...c }); return 1; },
    delete: async (k: string) => { tabla.delete(k); },
    where: () => ({ equals: (v: string) => ({ toArray: async () => [...tabla.values()].filter((f) => f.count_id === v) }) }),
  };
  const inventoryCatalog = { where: () => ({ equals: () => ({ toArray: async () => [] }) }) };
  return { tabla, db: { inventoryScans, inventoryCatalog, transaction: async <T>(_m: string, _t: unknown, fn: () => Promise<T>) => fn() } };
}
const captura = (scan_uuid: string, extra: Partial<CapturaEnCola> = {}): CapturaEnCola => ({
  scan_uuid, count_id: 'f', product_id: 'p1', barcode: null, quantity: 8, capture_pass: 1, client_ts: '2026-12-27T20:00:00Z',
  sincronizado: false, intentos_fallidos: 0, ultimo_intento: '', estado: 'pendiente', ...extra,
} as CapturaEnCola);
const falla = (status: number, cuerpo: Record<string, unknown>) => ({ status, error: { statusCode: status, ...cuerpo } });

describe('[ICR.8E.1] la captura rechazada que el servidor guardó', () => {
  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  function montar(filas: CapturaEnCola[], contesta: (b: Record<string, unknown>) => unknown) {
    const d = doble(filas);
    const post = vi.fn((_u: string, b: Record<string, unknown>) => {
      const r = contesta(b) as { status?: number };
      return r?.status ? throwError(() => r) : of(r);
    });
    TestBed.configureTestingModule({ providers: [{ provide: OfflineDatabaseService, useValue: d.db }, { provide: HttpClient, useValue: { post } }] });
    return { ...d, post, svc: TestBed.inject(InventoryOfflineService), cuerpos: () => post.mock.calls.map((c) => c[1]) };
  }

  it('se marca como guardada, no cuenta como «no la aceptó» y «Deshacer» no la borra sólo de aquí', async () => {
    const m = montar([captura('a')], () => falla(409, { code: 'RACK_NO_ES_TUYO', message: 'Ese anaquel no lo tienes tú.', guardada: true }));
    await m.svc.flush();
    expect(m.tabla.get('a')).toMatchObject({ estado: 'rechazado', guardada_para_supervisor: true });
    expect(await m.svc.resumenDelFolio('f')).toMatchObject({ total: 1, enServidor: 1, rechazadas: 0, pendientes: 0 });
    expect(await m.svc.quitarSiNoSubio('a')).toBe(false);
  });

  it('NEGATIVA · sin `guardada` (servidor sin la migración) sigue siendo una rechazada de siempre', async () => {
    const m = montar([captura('a')], () => falla(409, { code: 'RACK_NO_ES_TUYO', message: 'Ese anaquel no lo tienes tú.' }));
    await m.svc.flush();
    expect(m.tabla.get('a')?.guardada_para_supervisor).toBeUndefined();
    expect(await m.svc.resumenDelFolio('f')).toMatchObject({ rechazadas: 1 });
    expect(await m.svc.quitarSiNoSubio('a')).toBe(true);
  });

  it('[ICR.8E.2] pregunta sin volver a mandarla, y sale de la bandeja cuando el supervisor la acepta', async () => {
    const m = montar([captura('a', { estado: 'rechazado', guardada_para_supervisor: true, proximo_intento: '2099-01-01T00:00:00Z' })],
      () => ({ scan_uuid: 'a', duplicate: true, estado: 'entro', product_name: 'Paleta' }));
    expect(await m.svc.consultarNombradasPorElSupervisor('f')).toBe(1);
    expect(m.cuerpos()).toMatchObject([{ solo_consulta: true, scan_uuid: 'a' }]);
    expect(m.tabla.get('a')).toMatchObject({ sincronizado: true, estado: 'pendiente' });
  });

  it('descartada por el supervisor: sale con su motivo y no se vuelve a mandar', async () => {
    const m = montar([captura('a', { estado: 'rechazado', guardada_para_supervisor: true, proximo_intento: '2099-01-01T00:00:00Z' })],
      () => ({ scan_uuid: 'a', duplicate: false, estado: 'descartada', motivo: 'ya está anotada en otro nivel' }));
    await m.svc.consultarNombradasPorElSupervisor('f');
    expect(m.tabla.get('a')).toMatchObject({ estado: 'descartado', descartada_por_supervisor: true, motivo_descarte: 'ya está anotada en otro nivel' });
    m.post.mockClear();
    await m.svc.flush();
    await m.svc.consultarNombradasPorElSupervisor('f');
    expect(m.post).not.toHaveBeenCalled();
  });

  it('si el reenvío se entera antes que la pregunta, también queda como descartada', async () => {
    const m = montar([captura('a')], () => falla(409, { code: 'CAPTURA_DESCARTADA', message: 'Esta captura se descartó: repetida' }));
    await m.svc.flush();
    expect(m.tabla.get('a')).toMatchObject({ estado: 'descartado', descartada_por_supervisor: true, motivo_descarte: 'Esta captura se descartó: repetida' });
  });

  it('una sin nombre que el servidor no tiene se manda completa UNA vez, no cada 30 segundos', async () => {
    const m = montar([captura('a', { estado: 'ambiguo', candidatos: [], barcode: '999', product_id: null })],
      (b) => (b['solo_consulta'] ? { estado: 'no_esta', duplicate: false } : falla(404, { code: 'CODIGO_DESCONOCIDO', message: 'Sin producto para el código 999' })));
    const reloj = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await m.svc.consultarNombradasPorElSupervisor('f');
    expect(m.tabla.get('a')).toMatchObject({ estado: 'pendiente' });
    await m.svc.flush();
    expect(m.tabla.get('a')).toMatchObject({ estado: 'ambiguo' });
    reloj.mockReturnValue(2_000_000);
    await m.svc.consultarNombradasPorElSupervisor('f');
    expect(m.tabla.get('a')).toMatchObject({ estado: 'ambiguo' });
  });
});
