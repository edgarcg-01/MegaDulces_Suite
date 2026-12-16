/**
 * ⭐ `[ICR.R5b]` (D41, Edgar 2026-12-16) — **El cambio de anaquel y de nivel se oye.**
 *
 * Medido en main: la ventana del anaquel nuevo se abría en silencio (sin sonido ni vibración), y cambiar de nivel
 * tocando la tira era el único cambio de nivel sin señal (escanear la etiqueta sí suena). Con el teléfono en la bolsa
 * o la vista en el anaquel, la persona seguía escaneando sin saber que ya le tocaba otro.
 *
 * La pantalla arrastra `@zxing/browser` y Capacitor y no se monta en una prueba: la CONEXIÓN se lee de la fuente, como
 * `conteo-niveles.pantalla.spec`, y cada afirmación tiene su NEGATIVA (la fuente rota a propósito truena).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SENALES } from './conteo-senal';

const RETORNO = String.fromCharCode(13);
const CONTEO = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8').split(RETORNO).join('');
const metodoDe = (fuente: string, desde: string, hasta: string): string => {
  const i = fuente.indexOf(desde);
  const j = fuente.indexOf(hasta, i + 1);
  return i >= 0 && j > i ? fuente.slice(i, j) : '';
};

function afirmarQueSeOye(fuente: string) {
  // 1. El anaquel nuevo: dentro del bloque que abre la ventana, la señal de pregunta.
  const aplicar = metodoDe(fuente, '  private aplicarRespuestaDeLaCola(', '  confirmarAnaquel(');
  expect(aplicar, 'no se encontró aplicarRespuestaDeLaCola()').not.toBe('');
  const abre = metodoDe(aplicar, 'this.anaquelPorConfirmar.set(r.rack);', 'setTimeout(');
  expect(abre, 'no se encontró dónde se abre la ventana del anaquel').not.toBe('');
  expect(abre, 'la ventana del anaquel nuevo se abre en silencio').toContain("this.senal('pregunta');");
  // Sólo con un anaquel DISTINTO: el mismo anaquel refrescado (cada 10 min, al volver la señal) no suena.
  const bloque = metodoDe(aplicar, '      if (otro) {\n        this.confirmandoVacio.set(false);', '      // `[ICR.T0]`');
  expect(bloque, 'la señal del anaquel salió del bloque «otro anaquel»: sonaría con cada refresco').toContain("this.senal('pregunta');");

  // 2. El nivel tocado en la tira: la misma señal que escanear su etiqueta.
  const elegir = metodoDe(fuente, '  elegirNivel(n: NivelDeLaTira) {', '\n  }\n');
  expect(elegir, 'no se encontró elegirNivel()').not.toBe('');
  expect(elegir, 'tocar un nivel en la tira cambia de nivel en silencio').toContain("this.senal('reconocido');");
  // La señal va DESPUÉS del aviso de «ese nivel lo cuenta otro» (que ya suena a error y no cambia de nivel).
  expect(elegir.indexOf("this.senal('reconocido');"), 'suena «reconocido» antes de saber si el nivel es de otro')
    .toBeGreaterThan(elegir.indexOf('this.avisarNivelDeOtro(deOtro); return;'));
  const etiqueta = metodoDe(fuente, '  private atenderEtiqueta(raw: string): boolean {', '    this.focusCode();');
  expect(etiqueta, 'no se encontró atenderEtiqueta()').not.toBe('');
  expect(etiqueta, 'la etiqueta del nivel dejó de sonar «reconocido»: la tira ya no suena igual').toContain("this.senal('reconocido');");
}

describe('[ICR.R5b] el cambio de anaquel y de nivel suena y vibra (D41)', () => {
  it('CONTROL: las dos señales existen y son distintas (la pregunta vibra más largo que «reconocido»)', () => {
    expect(SENALES.pregunta).toBeTruthy();
    expect(SENALES.reconocido).toBeTruthy();
    expect(SENALES.pregunta).not.toEqual(SENALES.reconocido);
  });

  it('la pantalla real', () => afirmarQueSeOye(CONTEO));

  it('NEGATIVA — si la ventana del anaquel vuelve a abrirse en silencio, truena', () => {
    const mutante = CONTEO.replace(/(this\.anaquelPorConfirmar\.set\(r\.rack\);[\s\S]*?)this\.senal\('pregunta'\);/, '$1');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarQueSeOye(mutante)).toThrow();
  });

  it('NEGATIVA — si tocar el nivel en la tira vuelve a ser silencioso, truena', () => {
    const m = metodoDe(CONTEO, '  elegirNivel(n: NivelDeLaTira) {', '\n  }\n');
    const mutante = CONTEO.replace(m, () => m.replace("this.senal('reconocido');", ''));
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarQueSeOye(mutante)).toThrow();
  });

  it('NEGATIVA — si la señal del nivel suena antes de mirar si es de otro, truena', () => {
    const m = metodoDe(CONTEO, '  elegirNivel(n: NivelDeLaTira) {', '\n  }\n');
    const sinSenal = m.replace(/\n\s*\/\/ ⭐ `\[ICR\.R5b\]`[^\n]*\n[^\n]*\n\s*this\.senal\('reconocido'\);/, '');
    const mutante = CONTEO.replace(m, () => sinSenal.replace('    const deOtro = this.deOtro(n);', "    this.senal('reconocido');\n    const deOtro = this.deOtro(n);"));
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarQueSeOye(mutante)).toThrow();
  });
});
