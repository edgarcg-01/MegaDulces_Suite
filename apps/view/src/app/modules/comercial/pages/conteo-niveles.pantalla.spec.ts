/**
 * `[ICR.Z1.3]` La pantalla del contador: las reglas del nivel siguen CONECTADAS (la pantalla arrastra
 * `@zxing/browser` y Capacitor y no se monta en una prueba: se lee su fuente, como `conteo-anaquel.spec`).
 * Cada afirmación tiene su prueba NEGATIVA: se rompe la fuente a propósito y la afirmación truena.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const RETORNO = String.fromCharCode(13);
const CONTEO = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8').split(RETORNO).join('');
const plantillaDe = (fuente: string): string => {
  const desde = fuente.indexOf('template: ');
  const hasta = fuente.indexOf('  styles: [');
  const t = desde >= 0 && hasta > desde ? fuente.slice(desde, hasta) : '';
  return t.replace(/<!--[\s\S]*?-->/g, '');
};
const metodoDe = (fuente: string, desde: string, hasta: string): string => {
  const i = fuente.indexOf(desde);
  const j = fuente.indexOf(hasta, i + 1);
  return i >= 0 && j > i ? fuente.slice(i, j) : '';
};

/** ⛔ La etiqueta de un nivel cambia de nivel y NUNCA se toma como producto, por las tres puertas. */
function afirmarEtiquetaNoEsProducto(fuente: string) {
  const enter = metodoDe(fuente, '  onCodeEnter() {', '  private resolveCode() {');
  expect(enter, 'no se encontró onCodeEnter()').not.toBe('');
  const i = enter.indexOf('this.atenderEtiqueta(this.code())');
  expect(i, 'el Enter del código no intercepta la etiqueta').toBeGreaterThan(-1);
  expect(i, 'la etiqueta se busca como producto ANTES de interceptarla').toBeLessThan(enter.indexOf('this.resolveCode()'));
  const camara = metodoDe(fuente, '  private onScanned(raw: string) {', '  stopScan() {');
  expect(camara.indexOf('this.atenderEtiqueta(raw)'), 'la cámara toma la etiqueta como producto').toBeGreaterThan(-1);
  expect(camara.indexOf('this.atenderEtiqueta(raw)')).toBeLessThan(camara.indexOf('this.resolveCode()'));
  const submit = metodoDe(fuente, '  async submit() {', '  private focusCode()');
  const g = submit.indexOf('this.atenderEtiqueta(barcode)');
  expect(g, 'registrar guarda una etiqueta como producto').toBeGreaterThan(-1);
  expect(g).toBeLessThan(submit.indexOf('await this.offline.queueScan('));
  // Y la captura viaja con su nivel.
  expect(submit).toContain('bin_id: binId,');
}

describe('[ICR.Z1.3] escanear la etiqueta del nivel cambia de nivel sin tomarla como producto', () => {
  it('la pantalla real', () => afirmarEtiquetaNoEsProducto(CONTEO));
  it('NEGATIVA — sin la intercepción en el Enter del código, truena', () => {
    expect(() => afirmarEtiquetaNoEsProducto(CONTEO.replace('if (this.atenderEtiqueta(this.code())) return;', ''))).toThrow();
  });
  it('NEGATIVA — sin el nivel en la captura, truena', () => {
    expect(() => afirmarEtiquetaNoEsProducto(CONTEO.split('bin_id: binId,').join(''))).toThrow();
  });
});

/** La tira de niveles arriba, con estado por icono y texto (no sólo color) y el fallback de un toque. */
function afirmarTira(fuente: string) {
  const p = plantillaDe(fuente);
  expect(p).toContain('@for (n of tira(); track n.bin_id)');
  expect(p).toContain('(click)="elegirNivel(n)"');
  expect(p).toContain('[attr.aria-label]="textoNivel(n)"');
  expect(p).toContain('[attr.aria-pressed]="n.actual"');
  expect(p, 'el nivel no se ve junto al anaquel').toContain('@if (rotuloNivel(); as rn)');
  expect(p, 'falta la instrucción de una línea').toContain('{{ instruccion() }}');
}

describe('[ICR.Z1.3] la tira de niveles y «qué hacer ahora»', () => {
  it('la pantalla real', () => afirmarTira(CONTEO));
  it('NEGATIVA — sin el toque de respaldo, truena', () => {
    expect(() => afirmarTira(CONTEO.replace('(click)="elegirNivel(n)"', ''))).toThrow();
  });
});

/** «Terminé» con niveles sin contar abre UNA ventana; con todos vacíos cierra mandando la lista. */
function afirmarVentanaDeNiveles(fuente: string) {
  const terminar = metodoDe(fuente, '  async terminarRack() {', '  private abrirPreguntaNiveles(');
  expect(terminar, 'no se encontró terminarRack()').not.toBe('');
  // `[ICR.Z1.16]` Con el anaquel compartido se preguntan sólo MIS niveles (`tiraMia` = la tira sin los ajenos).
  expect(terminar).toContain('nivelesSinVisitar(this.tiraMia())');
  expect(terminar).toContain('this.abrirPreguntaNiveles(preguntar)');
  expect(terminar, 'se cierra sin decirle al servidor que cuenta por nivel').toContain('this.enviarCierre(vaciosSolos)');
  expect(terminar, 'un nivel escaneado sin captura se vuelve a preguntar').toContain('repartirSinVisitar(sinVisitar, this.nivelesEscaneados())');
  const p = plantillaDe(fuente);
  expect(p).toContain('<dialog #nivelesDialog');
  expect(p).toContain("(click)=\"responderNivel(n, 'vacio')\"");
  expect(p).toContain("(click)=\"responderNivel(n, 'falta')\"");
  expect(p).toContain('Todos están vacíos');
  expect(fuente, 'el 409 NIVELES_SIN_DECLARAR no vuelve a preguntar').toContain("cuerpo?.code === 'NIVELES_SIN_DECLARAR'");
}

describe('[ICR.Z1.3] la ventana de niveles sin contar', () => {
  it('la pantalla real', () => afirmarVentanaDeNiveles(CONTEO));
  it('NEGATIVA — cerrar sin preguntar truena', () => {
    expect(() => afirmarVentanaDeNiveles(CONTEO.replace('this.abrirPreguntaNiveles(preguntar)', 'void 0'))).toThrow();
  });
});

/** Auditoría: el Enter del lector no confirma una cantidad, y la cantidad no se recorta al máximo. */
function afirmarCantidadSegura(fuente: string) {
  const p = plantillaDe(fuente);
  expect(p, 'p-inputnumber con [max] recorta un código a 1,000,000 y lo deja entrar').not.toContain('[max]="TOPE_CANTIDAD"');
  const tecla = metodoDe(fuente, '  onQtyKey(event: KeyboardEvent) {', '  /**');
  expect(tecla).toContain('pareceEscaneoEnCantidad(this.teclasEnCantidad, this.qty())');
  expect(tecla.indexOf('this.codigoEnCantidad()')).toBeLessThan(tecla.indexOf('this.submit()'));
  // Con lector, el teclado en pantalla no se abre sobre el escaneo.
  expect(p).toContain("[attr.inputmode]=\"tecladoEnCodigo() ? 'text' : 'none'\"");
}

describe('[ICR.Z1.3] criterios de Edgar: lector, cantidad y teclado', () => {
  it('la pantalla real', () => afirmarCantidadSegura(CONTEO));
  it('NEGATIVA — volver a poner [max] truena', () => {
    expect(() => afirmarCantidadSegura(CONTEO.replace('inputStyleClass="ic-input ic-input-qty"', '[max]="TOPE_CANTIDAD"\n inputStyleClass="ic-input ic-input-qty"'))).toThrow();
  });
});

/** Auditoría: la pregunta del doble toque es modal y un escaneo no la contesta. */
function afirmarDobleToque(fuente: string) {
  const p = plantillaDe(fuente);
  expect(p).toContain('<dialog #dobleDialog');
  expect(p).toContain('(keydown.enter)="alEscanearEnDoble()"');
  const escaneo = metodoDe(fuente, '  alEscanearEnDoble() {', '  /** «Sumar»');
  expect(escaneo).toContain("this.senal('error')");
  expect(escaneo, 'un escaneo contesta la pregunta').not.toContain('sumarDobleToque');
  expect(fuente).toContain("this.senal('anotado')");
}

describe('[ICR.Z1.3] el doble toque es modal y no se contesta escaneando', () => {
  it('la pantalla real', () => afirmarDobleToque(CONTEO));
  it('NEGATIVA — si el escaneo suma, truena', () => {
    expect(() => afirmarDobleToque(CONTEO.replace("this.senal('error');\n    this.dobleEscaneo", "this.sumarDobleToque();\n    this.dobleEscaneo"))).toThrow();
  });
});

/** Contrato §2 filas 5, 9, 11 y 12 y §1 (tableta), y la auditoría del PM. */
function afirmarContrato(fuente: string) {
  const p = plantillaDe(fuente);
  // Fila 5: la unidad como botones (radiogroup), «Otra» abre el selector completo.
  expect(p).toContain('role="radiogroup" aria-label="¿En qué contaste?"');
  expect(p).toContain('(click)="tocarUnidad(b.unit)"');
  expect(p).toContain('@if (otraUnidadAbierta()) {');
  // Fila 9: la tira se oculta con producto en curso (el teclado abierto no la necesita).
  expect(p).toContain('@if (tira().length && !resolved()) {');
  // Fila 11: un solo chip; los avisos detrás de él.
  expect(p).toContain('Falta que hagas algo ({{ faltaAlgo() }})');
  expect(p.split('@if (verFalta()) {').length - 1, 'los avisos volvieron a apilarse fuera del chip').toBe(2);
  // Fila 12: los últimos 5 de ESTE anaquel, sin etiquetas de color.
  expect(p).toContain('@for (e of feedDelAnaquel(); track e.base.scan_uuid)');
  expect(fuente).toContain('return filas.slice(0, 5);');
  expect(p, 'volvieron las etiquetas de color de la vuelta').not.toContain('<p-tag');
  // Fila 3: presentación, sin SKU.
  expect(p).toContain('@if (presentacion(); as pr)');
  // §1: en vertical una columna; el costado sólo en horizontal.
  expect(fuente).toContain('@media (min-width: 56.25rem) and (orientation: landscape)');
}

describe('[ICR.Z1.3] contrato de pantalla: unidad en botones, un chip, lo anotado aquí y tableta', () => {
  it('la pantalla real', () => afirmarContrato(CONTEO));
  it('NEGATIVA — la tira con producto en curso truena', () => {
    expect(() => afirmarContrato(CONTEO.replace('@if (tira().length && !resolved()) {', '@if (tira().length) {'))).toThrow();
  });
  it('NEGATIVA — volver a mostrar todo lo anotado truena', () => {
    expect(() => afirmarContrato(CONTEO.replace('return filas.slice(0, 5);', 'return filas;'))).toThrow();
  });
  it('NEGATIVA — el costado en vertical truena', () => {
    expect(() => afirmarContrato(CONTEO.replace(' and (orientation: landscape)', ''))).toThrow();
  });
});
