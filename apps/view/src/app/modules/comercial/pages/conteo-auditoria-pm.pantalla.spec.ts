/**
 * Auditoría visual del PM sobre la pantalla del contador (Playwright, capturas pm-01…pm-12, 2-dic) y la
 * ayuda por niveles `[ICR.Z1.16]`: cada arreglo queda CONECTADO en la fuente (la pantalla arrastra
 * `@zxing/browser` y Capacitor y no se monta en una prueba; se lee su fuente, como
 * `conteo-niveles.pantalla.spec`). Cada afirmación tiene su NEGATIVA: se rompe la fuente y truena.
 */
import { readFileSync } from 'node:fs';
import { posicionDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loContasteEnElPrimero, textoNoSeAnoto, type CapturaPropiaMin } from './conteo-no-anotado';

const RETORNO = String.fromCharCode(13);
const CONTEO = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8').split(RETORNO).join('');
const PIEZA = readFileSync(join(__dirname, '../components/cantidad-contada.component.ts'), 'utf8').split(RETORNO).join('');
const plantillaDe = (f: string): string => {
  const desde = f.indexOf('template: ');
  const hasta = f.indexOf('  styles: [');
  return (desde >= 0 && hasta > desde ? f.slice(desde, hasta) : '').replace(/<!--[\s\S]*?-->/g, '');
};
const estilosDe = (f: string): string => {
  const desde = f.indexOf('  styles: [');
  return (desde >= 0 ? f.slice(desde, posicionDe(f, '})', desde)) : '').replace(/\/\*[\s\S]*?\*\//g, '');
};
const tramo = (f: string, desde: string, hasta: string): string => {
  const i = f.indexOf(desde);
  const j = f.indexOf(hasta, i + 1);
  return i >= 0 && j > i ? f.slice(i, j) : '';
};

/** 🔴1 (pm-05) Con el teclado abierto caben la cantidad, la unidad en una fila y «Anotar». */
function afirmarTecladoAbierto(f: string) {
  const p = plantillaDe(f);
  const s = estilosDe(f);
  const i = p.indexOf('@if (puedeAnotar()) {');
  expect(i, 'la cantidad sale antes de reconocer el producto').toBeGreaterThan(-1);
  expect(p.indexOf('class="ic-cantidad-fila"'), 'la cantidad no está dentro del @if').toBeGreaterThan(i);
  expect(p.indexOf('class="ic-submit"'), '«Anotar» no está dentro del @if').toBeGreaterThan(i);
  // Ronda 2 (pm-41/42): el producto UNA sola vez y en UNA línea, con «Cambiar»; el ancla en una línea.
  expect(p, 'el producto no va en una línea con «Cambiar»').toContain('<div class="ic-prod ic-prod-ok ic-prod-linea"');
  expect(p, 'el producto sale dos veces').not.toContain('class="ic-codigo-plegado"');
  expect(p, 'el ancla no se compacta con producto en curso').toContain('[class.ic-anaquel--compacto]="!!resolved()"');
  expect(s).toContain('.ic-anaquel--compacto { flex-direction: row;');
  // [ICR.13+13.SIM] También se pliega sin anaquel en un 13+13 (conteo-sin-anaquel-13.spec).
  expect(p).toContain('[class.ic-plegado]="!!resolved() || sinQueEscanear()"');
  expect(s).toContain('.ic-code-row.ic-plegado, .ic-label.ic-plegado { display: none; }');
  expect(s, 'la unidad vuelve a ir al lado de la cantidad').toContain('.ic-cantidad-fila { flex-direction: column; }');
  // [ICR.R2b] La fila de unidades es la de la pieza de cantidad.
  expect(p).toContain('<app-cantidad-contada');
  expect(PIEZA, 'la unidad no va en una sola fila').toContain('.cc-unidades { display: flex; flex-wrap: nowrap;');
  expect(p, 'la cantidad trae un 0 de antemano').not.toContain('placeholder="0"');
}

/** 🔴2 (pm-11) «Lo cuenta otro» nunca dice «Anotado», no usa aviso efímero y no tacha la captura. */
function afirmarLoCuentaOtro(f: string) {
  const submit = tramo(f, '  async submit() {', '  private focusCode()');
  const c = submit.indexOf('loContasteEnElPrimero(this.capturasPropias()');
  expect(c, 'el teléfono no revisa el primer conteo antes de anotar').toBeGreaterThan(-1);
  expect(c, 'se anota antes de revisarlo').toBeLessThan(submit.indexOf('this.capturasPropias.update((cs) => [...cs, {'));
  expect(submit).toContain('this.noAnotado.set(textoNoSeAnoto(');
  const efecto = tramo(f, 'private readonly atenderLoCuentaOtro = effect(', '  /** [ICR.Z1.3] Contrato §3');
  expect(efecto, 'no se encontró el efecto de «lo cuenta otro»').not.toBe('');
  expect(efecto, 'vuelve el aviso efímero').not.toContain('this.toast.add(');
  expect(efecto, 'la captura se tacha en vez de salir').toContain('cs.filter((c) => !ids.has(c.scan_uuid))');
  expect(efecto).toContain('this.noAnotado.set(textoNoSeAnoto(');
  expect(plantillaDe(f)).toContain('@if (noAnotado(); as na) {');
}

/** 🔴3 (pm-10) El código desconocido es UN texto corrido. */
function afirmarCodigoDesconocido(f: string) {
  // [ICR.Z1.29] Sigue siendo UN span; el texto ahora manda primero a buscar por nombre.
  expect(plantillaDe(f)).toContain('<span class="ic-prod-texto">{{ textoDesconocido().texto }} <small>({{ codigoCruzado() || code() }})</small></span>');
  expect(plantillaDe(f)).toContain('Buscar el producto por nombre');
}

/** `[ICR.Z1.16]` La ayuda por niveles está conectada en la pantalla. */
function afirmarAyuda(f: string) {
  const p = plantillaDe(f);
  expect(p, 'falta el aviso a la dueña').toContain('<dialog #ayudaDialog');
  expect(p, 'el aviso a la dueña no acepta el lector').toContain('(keydown.enter)="entendiAviso()"');
  expect(p, 'la ventana de cambio no dice la ayuda').toContain('@if (textoAyuda(); as ta)');
  expect(p, 'la tira no marca los niveles ajenos').toContain('[class.ic-nivel--otro]="!!deOtro(n)"');
  const terminar = tramo(f, '  async terminarRack() {', '  private abrirPreguntaNiveles(');
  expect(terminar, '«Terminé» pregunta por niveles ajenos').toContain('nivelesSinVisitar(this.tiraMia())');
  const etiqueta = tramo(f, '  private atenderEtiqueta(raw: string): boolean {', '  /** «Nivel 4: ¿vacío?»');
  expect(etiqueta, 'escanear el nivel de otro lo vuelve el mío').toContain('this.avisarNivelDeOtro(deOtro);');
  expect(f).toContain("if (r.estado === 'ayuda' && r.ayuda) {");
}

describe('Auditoría visual del PM: la pantalla del contador', () => {
  it('🔴1 teclado abierto: escaneo plegado, cantidad a lo ancho, unidad en una fila, «Anotar» visible', () => afirmarTecladoAbierto(CONTEO));
  it('🔴1 NEGATIVA — la unidad al lado de la cantidad otra vez, truena', () => {
    expect(() => afirmarTecladoAbierto(CONTEO.replace('.ic-cantidad-fila { flex-direction: column; }', ''))).toThrow();
  });
  it('🔴1 NEGATIVA — la cantidad antes del producto, truena', () => {
    expect(() => afirmarTecladoAbierto(CONTEO.replace('@if (puedeAnotar()) {', '@if (true) {'))).toThrow();
  });
  it('🔴2 «lo cuenta otro» dice «No se anotó», sin aviso efímero ni tachado', () => afirmarLoCuentaOtro(CONTEO));
  it('🔴2 NEGATIVA — sin la revisión previa, truena', () => {
    expect(() => afirmarLoCuentaOtro(CONTEO.replace('loContasteEnElPrimero(this.capturasPropias()', 'false && (this.capturasPropias()'))).toThrow();
  });
  it('🔴2 NEGATIVA — con el aviso efímero de vuelta, truena', () => {
    expect(() => afirmarLoCuentaOtro(CONTEO.replace('for (const x of lista) this.offline.quitarLoCuentaOtro(x.scan_uuid);', 'for (const x of lista) { this.toast.add({ summary: x.mensaje }); this.offline.quitarLoCuentaOtro(x.scan_uuid); }'))).toThrow();
  });
  it('🔴3 el código desconocido es un texto corrido', () => afirmarCodigoDesconocido(CONTEO));
  it('🔴3 NEGATIVA — el texto suelto dentro del flex, truena', () => {
    expect(() => afirmarCodigoDesconocido(CONTEO.replace('<span class="ic-prod-texto">{{ textoDesconocido().texto }}', '{{ textoDesconocido().texto }}'))).toThrow();
  });
  it('[ICR.Z1.16] la ayuda por niveles está conectada', () => afirmarAyuda(CONTEO));
  it('[ICR.Z1.16] NEGATIVA — «Terminé» con la tira entera, truena', () => {
    expect(() => afirmarAyuda(CONTEO.replace('nivelesSinVisitar(this.tiraMia())', 'nivelesSinVisitar(this.tira())'))).toThrow();
  });
});

describe('«Lo cuenta otro» (regla pura)', () => {
  const c = (o: Partial<CapturaPropiaMin>): CapturaPropiaMin => ({ count_id: 'F', product_id: 'P', barcode: null, capture_pass: 1, deshecha: false, ...o });
  it('segundo conteo de un producto que contaste en el primero: no se anota', () => {
    expect(loContasteEnElPrimero([c({})], { count_id: 'F', product_id: 'P', barcode: null, capture_pass: 2 })).toBe(true);
    expect(loContasteEnElPrimero([c({ product_id: null, barcode: '750' })], { count_id: 'F', product_id: null, barcode: '750', capture_pass: 2 })).toBe(true);
  });
  it('⛔ CONTROL: primer conteo, otro producto, otro folio o una captura deshecha: sí se anota', () => {
    expect(loContasteEnElPrimero([c({})], { count_id: 'F', product_id: 'P', barcode: null, capture_pass: 1 })).toBe(false);
    expect(loContasteEnElPrimero([c({})], { count_id: 'F', product_id: 'Q', barcode: null, capture_pass: 2 })).toBe(false);
    expect(loContasteEnElPrimero([c({})], { count_id: 'G', product_id: 'P', barcode: null, capture_pass: 2 })).toBe(false);
    expect(loContasteEnElPrimero([c({ deshecha: true })], { count_id: 'F', product_id: 'P', barcode: null, capture_pass: 2 })).toBe(false);
  });
  it('el texto de la tarjeta, literal', () => {
    expect(textoNoSeAnoto('Japonés 800 g granel')).toBe('No se anotó: Japonés 800 g granel — lo contaste en el primer conteo; déjalo, lo cuenta otra persona');
  });
});

/** 🟠/🟡 de la auditoría visual: cada uno conectado. */
function afirmarNaranjas(f: string) {
  const p = plantillaDe(f);
  const s = estilosDe(f);
  // 4 «Terminé» secundario con contorno, DEBAJO de la tira de niveles.
  const tira = p.indexOf('@for (n of tira(); track n.bin_id)');
  const terminar = p.indexOf('class="ic-rack-listo"');
  expect(terminar, '«Terminé» va arriba de la tira').toBeGreaterThan(tira);
  expect(p).toContain('<button pButton size="small" severity="secondary" [outlined]="true" class="ic-rack-listo"');
  // 6 Sin la fila «Llevas 9 PZA de … · Deshacer».
  expect(p, 'volvió la fila «Llevas…»').not.toContain('@if (ultimaFila(); as f)');
  // 7 Doble escaneo: mismo peso y la unidad en palabras.
  expect(p).toContain('<button pButton severity="secondary" [outlined]="true" (click)="sumarDobleToque()">');
  expect(p).toContain('Ya anotaste {{ q.cantidad }} {{ palabraDeUnidad(q.previa.unit, q.cantidad) }} aquí hace');
  // 8 Qué está vacío: el anaquel.
  expect(p).toContain('El anaquel {{ r.code }} está vacío');
  // 9 Inicio en palabras del piso.
  expect(p).toContain('Cuenta lo que hay; no verás cuánto dice el sistema.');
  expect(p).toContain('hasta que toques <b>Salir del conteo</b>');
  // 12 La cámara con contorno neutro.
  expect(p).toContain('severity="secondary" [outlined]="true" class="ic-scan-btn"');
  // 13 Plural correcto.
  // `[EA.1.5]` (EA-C4) El plural vive en `textoDeLlevas` (conteo-llevas.spec.ts).
  expect(p).toContain('{{ textoLlevas() }}');
  // 10 Rótulos en oración (sin mayúsculas chicas) en la captura y en «lo anotado».
  expect(s).toContain('.ic-label { font-size: var(--fs-body, 1rem); font-weight: var(--fw-bold, 700); color: var(--text-main, #09090B); text-transform: none;');
  expect(s, 'el título de «lo anotado» sigue en mayúsculas').toContain('.ic-feed h3 { font-size: var(--fs-body, 1rem);');
  // 15 «Deshacer esta captura» con el texto de la tarjeta (≥ 4.5:1 en los dos temas, medido en Chrome: 6.49 y 12.51).
  expect(s).toContain('.ic-anotado-deshacer .p-button-label { color: var(--ok-soft-fg, #166534);');
}

describe('Auditoría visual del PM: 🟠 y 🟡', () => {
  it('todos conectados', () => afirmarNaranjas(CONTEO));
  it('NEGATIVA — «Terminé» con el relleno de acción, truena', () => {
    expect(() => afirmarNaranjas(CONTEO.replace('<button pButton size="small" severity="secondary" [outlined]="true" class="ic-rack-listo"', '<button pButton size="small" class="ic-rack-listo"'))).toThrow();
  });
  it('NEGATIVA — «Sumar» más pesado que «Era el mismo», truena', () => {
    expect(() => afirmarNaranjas(CONTEO.replace('<button pButton severity="secondary" [outlined]="true" (click)="sumarDobleToque()">', '<button pButton (click)="sumarDobleToque()">'))).toThrow();
  });
});
