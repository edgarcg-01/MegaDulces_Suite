import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ACTOS_AUTORIZABLES } from './autorizacion-caja';
import { ACTOS_A_DISTANCIA, seAutorizaADistancia } from './autorizacion-a-distancia';

/** `[PDV.DIS]` Lo que se pide a distancia es una lista cerrada: un acto nuevo de la caja no entra solo. */
const DIR = join(__dirname, '../../../../database/migrations-newdb');

describe('[PDV.DIS] qué se puede autorizar a distancia', () => {
  it('es la misma lista que acepta la base', () => {
    const f = readdirSync(DIR).find((x) => x.endsWith('_pdv_dis_autorizar_a_distancia.js'));
    const lista = /const ACTOS = `([^`]+)`/.exec(readFileSync(join(DIR, f ?? ''), 'utf8'))?.[1] ?? '';
    const enLaBase = [...lista.matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
    expect(enLaBase).toHaveLength(6);
    expect([...ACTOS_A_DISTANCIA].sort()).toEqual([...enLaBase].sort());
  });

  it('ni el retiro ni lo que firma la caja de ruta', () => {
    expect(ACTOS_AUTORIZABLES.filter((a) => !seAutorizaADistancia(a)).sort()).toEqual(['carga', 'regreso', 'retiro']);
  });
});
