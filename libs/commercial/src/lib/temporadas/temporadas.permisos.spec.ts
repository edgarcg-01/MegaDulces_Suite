import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ANY_PERMISSIONS_KEY, Permission, PERMISSIONS_KEY } from '@megadulces/platform-core';
import { TemporadasController } from './temporadas.controller';

/**
 * `[PQ.99.2]` «Proponer el año» escribe: sólo con «gestionar temporadas» (ficha D1). Quien sólo VE el calendario
 * recibe 403 del guard de permisos, que lee exactamente estos metadatos.
 *
 * El control positivo es el calendario: ése sí se abre con VER o con GESTIONAR (`RequireAnyPermission`). Si
 * «proponer» heredara esa forma, quien sólo ve podría crear fechas.
 */
const meta = (clave: string, metodo: keyof TemporadasController) =>
  Reflect.getMetadata(clave, TemporadasController.prototype[metodo] as object);

describe('Temporadas · quién puede proponer un año', () => {
  it('POST /compras/temporadas/proponer pide GESTIONAR, y nada más', () => {
    expect(meta(PATH_METADATA, 'proponer')).toBe('proponer');
    expect(meta(METHOD_METADATA, 'proponer')).toBe(RequestMethod.POST);
    expect(meta(PERMISSIONS_KEY, 'proponer')).toEqual([Permission.COMPRAS_TEMPORADAS_GESTIONAR]);
    expect(meta(ANY_PERMISSIONS_KEY, 'proponer')).toBeUndefined();
  });

  it('control: el calendario se abre con VER o con GESTIONAR (la prueba distingue las dos formas)', () => {
    expect(meta(ANY_PERMISSIONS_KEY, 'temporadas')).toEqual(
      expect.arrayContaining([Permission.COMPRAS_TEMPORADAS_VER, Permission.COMPRAS_TEMPORADAS_GESTIONAR]),
    );
    expect(meta(PERMISSIONS_KEY, 'temporadas')).toBeUndefined();
  });
});
