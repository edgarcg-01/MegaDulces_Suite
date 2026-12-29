import { InjectionToken } from '@angular/core';
import { AlmacenDexie, type AlmacenLibro } from '@megadulces/ui-web/caja';

/** Dónde guarda la caja su libro. En las pruebas es la memoria. */
export const ALMACEN_DE_LA_CAJA = new InjectionToken<AlmacenLibro>('ALMACEN_DE_LA_CAJA', { factory: () => new AlmacenDexie() });
