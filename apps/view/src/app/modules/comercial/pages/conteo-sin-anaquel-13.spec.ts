/**
 * ⛔ `[ICR.13+13.SIM]` Lo que destapó el simulacro del 13+13 (2026-12-08) en el teléfono del contador: quien llegó
 * cuando ya no quedaba anaquel leía «No quedó anaquel…» y, debajo, «Escanea un producto» DOS veces (la instrucción y
 * la etiqueta del campo). En un 13+13 sin anaquel no hay qué escanear: el campo y la instrucción se pliegan y queda el
 * motivo. Un error de red NO pliega: ahí sí se puede contar sin reparto.
 *
 * La pantalla arrastra `@zxing/browser` y Capacitor y no se monta en una prueba: la CONEXIÓN se lee de la fuente, como
 * `conteo-pausa.spec`. La prueba negativa rompe la fuente a propósito y la afirmación truena.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const RETORNO = String.fromCharCode(13);
const CONTEO = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8').split(RETORNO).join('');

function afirmarPliegue(fuente: string) {
  // `[ICR.13+13.E10]` También al recontador: la cola le dice que no cuenta anaqueles y debajo seguía «Escanea un producto».
  expect(fuente, 'falta el computed').toContain(
    "readonly sinTrabajo13 = computed(() => this.esTrece() && !this.rackActual() && !!this.colaAgotada() && (this.colaTermino() || this.colaEstado() === 'recontador'));",
  );
  expect(fuente, 'la cola no marca «terminado»').toContain("this.colaTermino.set(r.estado === 'terminado');");
  expect(fuente, 'la cola no guarda su estado').toContain('this.colaEstado.set(r.estado);');
  expect(fuente, 'un error de red tiene que desmarcarlo').toContain('this.pedirRackFallo.set(true);\n          this.colaTermino.set(false);\n          this.colaEstado.set(null);');
  // `[ICR.UI.18]` La plantilla pliega con `sinQueEscanear`, que incluye este caso (y el de esperar el corte del preconteo).
  expect(fuente, 'sinQueEscanear no incluye el 13+13 terminado').toContain('readonly sinQueEscanear = computed(() => this.sinTrabajo13() ||');
  expect(fuente, 'la instrucción no se pliega').toContain('@if (!resolved() && !sinNombre() && !sinQueEscanear()) {\n            <p class="ic-instruccion"');
  expect(fuente, 'la etiqueta no se pliega').toContain('<label class="ic-label" for="ic-code" [class.ic-plegado]="!!resolved() || sinNombre() || sinQueEscanear()">Escanea un producto</label>');
  expect(fuente, 'el campo no se pliega').toContain('<div class="ic-code-row" [class.ic-plegado]="!!resolved() || sinQueEscanear()">');
}

describe('⛔ [ICR.13+13.SIM] Contar: sin anaquel en un 13+13 no se pide escanear', () => {
  it('el campo y la instrucción se pliegan sólo cuando la cola dijo «terminado» en un 13+13', () => {
    afirmarPliegue(CONTEO);
  });

  it('PRUEBA NEGATIVA: si la etiqueta vuelve a mostrarse sin anaquel, la afirmación truena', () => {
    const roto = CONTEO.replace('[class.ic-plegado]="!!resolved() || sinNombre() || sinQueEscanear()">Escanea un producto', '[class.ic-plegado]="!!resolved()">Escanea un producto');
    expect(roto).not.toBe(CONTEO);
    expect(() => afirmarPliegue(roto)).toThrow();
  });

  it('PRUEBA NEGATIVA: si un error de red plegara el campo (sin desmarcar), la afirmación truena', () => {
    const roto = CONTEO.replace('this.pedirRackFallo.set(true);\n          this.colaTermino.set(false);', 'this.pedirRackFallo.set(true);');
    expect(roto).not.toBe(CONTEO);
    expect(() => afirmarPliegue(roto)).toThrow();
  });

  it('⛔ [ICR.13+13.E10] PRUEBA NEGATIVA: si el recontador vuelve a ver el campo de escaneo, la afirmación truena', () => {
    const roto = CONTEO.replace(" && (this.colaTermino() || this.colaEstado() === 'recontador'));", ' && this.colaTermino());');
    expect(roto).not.toBe(CONTEO);
    expect(() => afirmarPliegue(roto)).toThrow();
  });

  it('[ICR.13+13.E10] PRUEBA NEGATIVA: si un error de red dejara el estado «recontador» pegado, la afirmación truena', () => {
    const roto = CONTEO.replace('this.colaTermino.set(false);\n          this.colaEstado.set(null);', 'this.colaTermino.set(false);');
    expect(roto).not.toBe(CONTEO);
    expect(() => afirmarPliegue(roto)).toThrow();
  });
});
