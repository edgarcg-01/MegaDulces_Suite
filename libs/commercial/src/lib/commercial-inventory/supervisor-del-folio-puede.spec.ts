import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { InventoryCountController } from './inventory-count.controller';
import { CONTADOR_PUEDE_KEY, SUPERVISOR_DEL_FOLIO_PUEDE_KEY } from './no-contador-del-folio.guard';
import { InventorySinNombreController } from './sin-nombre/sin-nombre.controller';

/**
 * `[ICR.8E.37]` **El supervisor de un 13+13 puede usar lo que su propio panel le ofrece.**
 *
 * `NoContadorDelFolioGuard` le niega toda ruta de su folio que no lleve `@SupervisorDelFolioPuede()`. Las de «productos sin
 * nombre» nunca la llevaron: el 2026-12-27 el servidor contestó 403 a 98 de 98 lecturas de los supervisores y los códigos sin
 * nombre llegaron al cierre. Lo encontró un ensayo con el papel de supervisor, no una prueba: las de esa pieza llaman al
 * servicio y no pasan por el guard.
 */
type Clase = { prototype: object };
const VERBO: Record<number, string> = { [RequestMethod.GET]: 'GET', [RequestMethod.POST]: 'POST', [RequestMethod.PUT]: 'PUT', [RequestMethod.PATCH]: 'PATCH', [RequestMethod.DELETE]: 'DELETE' };

/** «VERBO ruta» → la marca que lleva, leída de los metadatos que lee el guard (no del texto del archivo). */
function marcas(clase: Clase, llave: string): Map<string, boolean> {
  const fuera = new Map<string, boolean>();
  for (const nombre of Object.getOwnPropertyNames(clase.prototype)) {
    const metodo = Object.getOwnPropertyDescriptor(clase.prototype, nombre)?.value as object | undefined;
    if (nombre === 'constructor' || typeof metodo !== 'function') continue;
    const ruta = Reflect.getMetadata(PATH_METADATA, metodo) as string | undefined;
    if (ruta === undefined) continue;
    fuera.set(`${VERBO[Reflect.getMetadata(METHOD_METADATA, metodo) as number]} ${ruta}`, Reflect.getMetadata(llave, metodo) === true);
  }
  return fuera;
}

describe('[ICR.8E.37] el supervisor del folio 13+13 entra a lo que su panel le ofrece', () => {
  const sinNombre = marcas(InventorySinNombreController, SUPERVISOR_DEL_FOLIO_PUEDE_KEY);
  const folio = marcas(InventoryCountController, SUPERVISOR_DEL_FOLIO_PUEDE_KEY);

  it.each([
    'GET :id/sin-nombre',
    'GET :id/sin-nombre/buscar',
    'GET :id/sin-nombre/:pendienteId/sugerencias',
    'POST :id/sin-nombre/:pendienteId/nombre',
    'POST :id/sin-nombre/:pendienteId/descartar',
  ])('puede: %s', (ruta) => {
    expect(sinNombre.get(ruta)).toBe(true);
  });

  it.each(['GET :id/captain', 'POST :id/captain'])('puede: %s («Quién cuenta» no le dice «Sin capitán» al capitán)', (ruta) => {
    expect(folio.get(ruta)).toBe(true);
  });

  it('⛔ lo que enseña el teórico o las diferencias le sigue cerrado', () => {
    expect(sinNombre.get('GET :id/codigos-cruzados')).toBe(false);
    for (const ruta of ['GET :id/items', 'GET :id/progress', 'GET :id/kepler-export', 'POST :id/items/:itemId/resolve']) expect(folio.get(ruta)).toBe(false);
  });

  it('⛔ a quien CUENTA no se le abrió nada: ninguna de éstas es suya', () => {
    expect([...marcas(InventorySinNombreController, CONTADOR_PUEDE_KEY).values()]).not.toContain(true);
    const contador = marcas(InventoryCountController, CONTADOR_PUEDE_KEY);
    expect([contador.get('GET :id/captain'), contador.get('POST :id/captain')]).toEqual([false, false]);
  });
});
