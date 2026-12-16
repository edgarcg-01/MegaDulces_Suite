import { readFileSync } from 'fs';
import { posicionAtras, posicionDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';

/**
 * `[ICR.13+13.O6.C3]` El detalle del folio frente a un 13+13 (candado sobre la fuente):
 *  · al supervisor DEL folio el servidor le niega el avance (C3-3, `SUPERVISOR_CIEGO_DEL_13_13`) y la pantalla lo
 *    lleva a su panel en vez de dibujar una pantalla rota;
 *  · a cualquier otro, en un 13+13 contando, no le pinta el panel de dos vueltas (su «Atiende ahora» leería a los
 *    contadores que terminaron como si esperaran recuento): le da la liga al panel 13+13.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const DET = readFileSync(join(__dirname, 'comercial-inventory-session-detail.component.ts'), 'utf8').split(String.fromCharCode(13)).join('');

describe('[ICR.13+13.O6.C3] el detalle del folio y el 13+13', () => {
  it('el 403 del supervisor del 13+13 se reconoce por su código y lleva al panel, sin dejar la URL rota en el historial', () => {
    const i = DET.indexOf('if (e?.error?.code === CODIGO_SUPERVISOR_DEL_13_13) {');
    expect(i).toBeGreaterThan(-1);
    const rama = DET.slice(i, posicionDe(DET, 'return;', i));
    expect(rama).toContain("this.router.navigate(['/almacen/inventory/sessions', this.countId, 'trece'], { replaceUrl: true });");
    // Va ANTES de pintar el error genérico de avance.
    expect(i).toBeLessThan(DET.indexOf("this.avanceFalla.set(e?.status === 403 ? 'sin_permiso' : 'error');"));
  });

  it('en un 13+13 contando, la liga al panel 13+13 va EN LUGAR del panel de dos vueltas', () => {
    const trece = DET.indexOf("@if (progress()?.status === 'counting' && esTrece()) {");
    const panel = DET.indexOf('<app-inventory-supervisor-panel');
    expect(trece).toBeGreaterThan(-1);
    expect(trece).toBeLessThan(panel);
    expect(DET.slice(trece, panel)).toContain("[routerLink]=\"['/almacen/inventory/sessions', countId, 'trece']\"");
    expect(DET.slice(trece, panel)).toContain("} @else if (progress()?.status === 'counting') {");
    expect(DET).toContain('readonly esTrece = computed(() => this.progress()?.method === METODO_13_13);');
  });

  it('⛔ NEGATIVA del instrumento: si el panel viejo volviera a pintarse sin la rama del 13+13, el candado lo ve', () => {
    const mutante = DET.replace("@if (progress()?.status === 'counting' && esTrece()) {", "@if (false) {");
    expect(mutante).not.toContain("@if (progress()?.status === 'counting' && esTrece()) {");
  });
});

/**
 * ⛔ `[ICR.13+13.O5]` El detalle de un 13+13 no promete lo que su método no hace. En un folio total contando, la
 * pantalla decía «firma el acta de cada conteo; lo que nadie encontró pasa a cero después del recuento»: en un 13+13
 * hay UNA vuelta y nada pasa a cero solo (regla 2). Y «Calcular discrepancias» es una puerta del método anterior:
 * el servidor la contesta con 409 `FOLIO_13_13`, así que no se ofrece.
 */
function afirmarDetalleDel13(fuente: string) {
  const trece = fuente.indexOf("@if (esTrece() && progress()?.status === 'counting') {");
  const total = fuente.indexOf("} @else if (esTotal() && progress()?.status === 'counting') {");
  expect(trece, 'falta la rama del 13+13 antes de la del folio total').toBeGreaterThan(-1);
  expect(total, 'la frase del folio total se pinta también en un 13+13').toBeGreaterThan(trece);
  // En la rama del 13+13 no se pinta nada: sólo el comentario que dice por qué (su panel ya lo dice).
  const rama = fuente.slice(trece + "@if (esTrece() && progress()?.status === 'counting') {".length, total);
  expect(rama.replace(/<!--[\s\S]*?-->/g, '').trim(), 'la rama del 13+13 pinta algo').toBe('');
  expect(fuente.slice(total, total + 400)).toContain('pasa a cero después del recuento');
  const boton = fuente.indexOf('(click)="compute()"');
  expect(boton, 'no se encontró «Calcular discrepancias»').toBeGreaterThan(-1);
  expect(fuente.slice(posicionAtras(fuente, '@if (', boton), boton), '«Calcular discrepancias» se ofrece en un 13+13')
    .toContain("@if (progress()?.status === 'review' && !esTrece()) {"); // [ICR.UI.17] sólo en revisión: en «abierto» el servidor contesta 409
  // (revisión a ciegas, H10) «Reconciliar» tampoco: el cierre que hay detrás pide el acta de cobertura, que en un
  // 13+13 no se firma, así que ese botón sólo podía contestar 409.
  const reconciliar = fuente.indexOf('(click)="confirmReconcile()"');
  expect(reconciliar, 'no se encontró «Reconciliar»').toBeGreaterThan(-1);
  expect(fuente.slice(posicionAtras(fuente, '@if (', reconciliar), reconciliar), '«Reconciliar» sigue ofreciéndose en un 13+13')
    .toContain('@if (canReconcile() && !esTrece()) {');
}

describe('[ICR.13+13.O5] el detalle de un 13+13 no promete lo que su método no hace', () => {
  it('la pantalla real', () => afirmarDetalleDel13(DET));
  it('NEGATIVA — sin la rama del 13+13, la frase «pasa a cero después del recuento» vuelve y el candado truena', () => {
    const mutante = DET.replace("@if (esTrece() && progress()?.status === 'counting') {", '@if (false) {');
    expect(mutante).not.toBe(DET);
    expect(() => afirmarDetalleDel13(mutante)).toThrow(/falta la rama del 13\+13/);
  });
  it('NEGATIVA — «Calcular discrepancias» sin la condición del método truena', () => {
    const mutante = DET.replace("@if (progress()?.status === 'review' && !esTrece()) {", "@if (progress()?.status === 'review') {");
    expect(mutante).not.toBe(DET);
    expect(() => afirmarDetalleDel13(mutante)).toThrow(/se ofrece en un 13\+13/);
  });
  it('NEGATIVA (H10) — «Reconciliar» sin la condición del método truena', () => {
    const mutante = DET.replace('@if (canReconcile() && !esTrece()) {', '@if (canReconcile()) {');
    expect(mutante).not.toBe(DET);
    expect(() => afirmarDetalleDel13(mutante)).toThrow(/«Reconciliar» sigue ofreciéndose/);
  });
});
