import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cuantos } from './cuantos';

const PLURAL_A_MEDIAS = /[a-záéíóú]\((s|es|n|en)\)[ .,;:<·`'—]/i;
/** Las líneas de comentario no las ve nadie en la pantalla, y `foo(s)` en una llamada no es texto. */
const texto = (linea: string): boolean => !/^\s*(\/\/|\*|\/\*|<!--)/.test(linea) && /(\}\}|\})[^{}]*[a-záéíóú]\((s|es)\)/i.test(linea);

describe('[ICR.8E.36] las cuentas del conteo se dicen completas', () => {
  it('uno y varios', () => {
    expect([0, 1, 2, 1500].map((n) => cuantos(n, 'captura', 'capturas'))).toEqual(['0 capturas', '1 captura', '2 capturas', '1,500 capturas']);
  });

  const malas = (contenido: string): string[] => contenido.split('\n').filter((l) => texto(l) && PLURAL_A_MEDIAS.test(l)).map((l) => l.trim().slice(0, 120));

  it('⛔ ninguna pantalla del conteo escribe «captura(s)»', () => {
    const aqui = __dirname;
    const pantallas = readdirSync(aqui).filter((f) => /^comercial-inventory-(count|recuento|trece|sessions|ajuste-kepler)\.component\.ts$/.test(f));
    expect(pantallas).toHaveLength(5);
    expect(pantallas.flatMap((f) => malas(readFileSync(join(aqui, f), 'utf8')).map((l) => `${f}: ${l}`))).toEqual([]);
  });

  it('CONTROL · la prueba sí ve una', () => {
    expect(malas('<b>{{ n }}</b> captura(s) guardadas')).toHaveLength(1);
    expect(malas('  // {{ n }} captura(s) guardadas')).toHaveLength(0);
  });
});
