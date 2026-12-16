import { limpiarRastroDeSesion } from '@megadulces/ui-web';
import { guardarAnotadoDelTelefono, leerAnotadoDelTelefono } from './conteo-anotado-del-telefono';
import type { CapturaPropia } from './conteo-anaquel';
import { InventoryOfflineService } from '../../../core/services/inventory-offline.service';

/**
 * `[ICR.R4a]` «Nada se pierde», en el teléfono.
 *
 * 1. Lo anotado en un folio sobrevive a que el token venza a media vuelta (401 → `logout({ involuntario: true })`
 *    → `limpiarRastroDeSesion({ conservarTrabajoSinEnviar: true })`). Antes el prefijo `ic-anotado:` no estaba en
 *    la lista de trabajo sin enviar y la limpieza lo borraba con el resto del rastro.
 * 2. Cada captura sale con un UUID de verdad, también sin `crypto.randomUUID` (la Suite por `http://` en la LAN):
 *    la columna del servidor es `uuid` y el servidor rechaza la captura sin uno.
 */
const cap = (n: number): CapturaPropia => ({
  scan_uuid: `s${n}`, count_id: 'F1', product_id: 'p', barcode: null, sku: '1', nombre: 'Ferrero', aisle_id: 'a',
  capture_pass: 1, cantidad: 2, unit: 'PAQ', tipo: 'add' as CapturaPropia['tipo'], deshecha: false, ts: n,
});

describe('[ICR.R4a] lo anotado sobrevive a la sesión vencida', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('⭐ token vencido (cierre que la persona no pidió): lo anotado sigue ahí al volver a entrar', async () => {
    guardarAnotadoDelTelefono('F1', 'u1', [cap(1), cap(2)]);
    await limpiarRastroDeSesion({ conservarTrabajoSinEnviar: true });
    expect(leerAnotadoDelTelefono('F1', 'u1').map((c) => c.scan_uuid)).toEqual(['s1', 's2']);
  });

  it('⭐ NEGATIVA: el cierre voluntario lo borra, como todo lo de la persona', async () => {
    guardarAnotadoDelTelefono('F1', 'u1', [cap(1)]);
    await limpiarRastroDeSesion();
    expect(leerAnotadoDelTelefono('F1', 'u1')).toEqual([]);
  });
});

describe('[ICR.R4a] el identificador de cada captura', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  // `newScanUuid` no usa nada del servicio: se llama sin construirlo (el constructor pide inyección).
  const nuevo = (): string => InventoryOfflineService.prototype.newScanUuid.call({});
  let randomUuidOriginal: (() => string) | undefined;

  beforeEach(() => {
    randomUuidOriginal = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  });
  afterEach(() => {
    if (randomUuidOriginal) Object.defineProperty(globalThis.crypto, 'randomUUID', { value: randomUuidOriginal, configurable: true });
  });

  it('es un UUID v4 y no se repite', () => {
    const a = nuevo();
    const b = nuevo();
    expect(a).toMatch(UUID);
    expect(b).toMatch(UUID);
    expect(a).not.toBe(b);
  });

  it('⭐ NEGATIVA: sin crypto.randomUUID (la Suite por http:// en la LAN) sigue siendo un UUID, no «hora-hex»', () => {
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true });
    const a = nuevo();
    expect(a).toMatch(UUID);
  });
});
