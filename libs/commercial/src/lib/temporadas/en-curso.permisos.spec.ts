import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ANY_PERMISSIONS_KEY, Permission, PERMISSIONS_KEY } from '@megadulces/platform-core';
import { TemporadasController } from './temporadas.controller';

/**
 * `[PQ.97]` C2 — «En curso» sólo lee: se abre con VER o con GESTIONAR Temporadas (ficha, rebanada R1 API), como el
 * calendario. Quien no tiene ninguno de los dos recibe 403 del guard de permisos, que lee exactamente estos metadatos.
 * El control negativo es «proponer», que escribe: ése pide GESTIONAR y nada más, y la prueba distingue las dos formas.
 */
const meta = (clave: string, metodo: keyof TemporadasController) =>
  Reflect.getMetadata(clave, TemporadasController.prototype[metodo] as object);

describe('Temporadas · quién abre «En curso»', () => {
  it('GET /compras/temporadas/fechas/:id/en-curso se abre con VER o con GESTIONAR, y sólo con ésos', () => {
    expect(meta(PATH_METADATA, 'enCurso')).toBe('fechas/:id/en-curso');
    expect(meta(METHOD_METADATA, 'enCurso')).toBe(RequestMethod.GET);
    const any = meta(ANY_PERMISSIONS_KEY, 'enCurso') as string[];
    expect([...any].sort()).toEqual([Permission.COMPRAS_TEMPORADAS_GESTIONAR, Permission.COMPRAS_TEMPORADAS_VER].sort());
    expect(meta(PERMISSIONS_KEY, 'enCurso')).toBeUndefined();
  });

  it('control: lo que escribe (proponer) no se abre con VER', () => {
    expect(meta(ANY_PERMISSIONS_KEY, 'proponer')).toBeUndefined();
    expect(meta(PERMISSIONS_KEY, 'proponer')).toEqual([Permission.COMPRAS_TEMPORADAS_GESTIONAR]);
  });
});
