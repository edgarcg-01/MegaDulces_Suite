/**
 * ⭐ `[ICR.8E.18]` Teclear el SKU: el quinto número mete el producto solo, y el lector sigue llegando completo.
 *
 * La regla se prueba con el reloj; la CONEXIÓN se lee de la fuente, como `conteo-niveles.pantalla.spec` (la pantalla
 * arrastra `@zxing/browser` y Capacitor y no se monta). Cada candado de la conexión tiene su NEGATIVA.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAUSA_CONOCIDO_MS, PAUSA_DESCONOCIDO_MS, SkuTecleado } from './conteo-sku';

describe('[ICR.8E.18] el quinto número entra solo', () => {
  let entro: number;
  let campo: string;
  let sku: SkuTecleado;
  /** Una tecla cada `ms`, como llegan al campo. */
  const teclear = (texto: string, ms: number, conTeclado = true) => {
    for (const c of texto) { campo += c; sku.cambio(campo, conTeclado); vi.advanceTimersByTime(ms); }
  };
  beforeEach(() => {
    vi.useFakeTimers();
    entro = 0; campo = '';
    sku = new SkuTecleado((s) => s === '10245' || s === '75010', () => { entro++; });
  });
  afterEach(() => vi.useRealTimers());

  it('⭐ a mano, con el botón «SKU»: entra una vez, sin otra tecla', () => {
    teclear('10245', 200);
    expect(entro).toBe(0);
    vi.advanceTimersByTime(PAUSA_CONOCIDO_MS);
    expect(entro).toBe(1);
    vi.advanceTimersByTime(5_000);
    expect(entro).toBe(1);
  });

  it('cuatro números todavía no son un SKU', () => {
    teclear('1024', 200);
    vi.advanceTimersByTime(5_000);
    expect(entro).toBe(0);
  });

  it('⛔ el lector con el botón encendido: el código empieza con un SKU que existe y NO entra a la mitad', () => {
    teclear('7501011123588', 20);
    vi.advanceTimersByTime(5_000);
    expect(entro).toBe(0);
  });

  it('⛔ sin el botón (lector o buscar por nombre) nada entra solo', () => {
    teclear('10245', 200, false);
    vi.advanceTimersByTime(5_000);
    expect(entro).toBe(0);
  });

  it('un SKU que el teléfono no conoce espera más, y también entra', () => {
    teclear('99999', 200);
    vi.advanceTimersByTime(PAUSA_CONOCIDO_MS);
    expect(entro).toBe(0);
    vi.advanceTimersByTime(PAUSA_DESCONOCIDO_MS);
    expect(entro).toBe(1);
  });

  it('corregir antes de la pausa, o vaciar el campo, lo detiene', () => {
    teclear('10245', 0);
    campo = '1024'; sku.cambio(campo, true);
    vi.advanceTimersByTime(5_000);
    expect(entro).toBe(0);
    teclear('5', 0);
    sku.soltar();
    vi.advanceTimersByTime(5_000);
    expect(entro).toBe(0);
  });
});

const CONTEO = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8').split(String.fromCharCode(13)).join('');
function metodo(f: string, desde: string): string {
  const i = f.indexOf(desde);
  expect(i, 'no está ' + desde).toBeGreaterThan(-1);
  const fin = f.indexOf('\n  }\n', i);
  expect(fin, 'el recorte no halló el cierre').toBeGreaterThan(i);
  return f.slice(i, fin);
}

function afirmarConexion(f: string) {
  expect(f, 'cada tecla del campo llega a la regla').toContain('(input)="skuTecleado.cambio(codeInput.value, tecladoNumerico())"');
  // El botón «SKU» se ofrece en toda fase: no va dentro de una condición de la precaptura.
  expect(f, 'el botón «SKU» volvió a ser sólo de la precaptura').not.toMatch(/@if \(precapturando\(\)\) \{\s*<button[^>]*\s[^>]*abrirTecladoNumerico/);
  expect(f).toContain('(click)="abrirTecladoNumerico()"');
  expect(metodo(f, '  onCodeEnter() {'), 'el Enter del lector deja viva la espera: el producto entraría dos veces').toContain('this.skuTecleado.soltar();');
  expect(f, 'tras la pausa entra algo que ya no está escrito').toContain('!this.resolved() && this.code().trim() === sku) this.onCodeEnter();');
  // La unidad: sólo un código escaneado trae la suya.
  expect(metodo(f, '  private reconocerEnElTelefono(codigo: string): boolean {'), '⛔ el SKU volvió a marcar la unidad de una etiqueta cualquiera')
    .toContain('this.unidad.set((porCodigo ? e.unit : null) || this.unidadPorDefecto(p) || null);');
}

describe('[ICR.8E.18] la pantalla de Contar', () => {
  it('la pantalla real', () => afirmarConexion(CONTEO));
  it('NEGATIVA: cada pieza que se quite truena', () => {
    for (const [a, b] of [
      ['(input)="skuTecleado.cambio(codeInput.value, tecladoNumerico())"', ''],
      ['  onCodeEnter() {\n    this.skuTecleado.soltar();\n', '  onCodeEnter() {\n'],
      ['(porCodigo ? e.unit : null)', 'e.unit'],
      [' && this.code().trim() === sku) this.onCodeEnter();', ') this.onCodeEnter();'],
    ]) {
      expect(CONTEO, a).toContain(a);
      expect(() => afirmarConexion(CONTEO.replace(a, b)), a).toThrow();
    }
  });

  it('⭐ con el teclado abierto «Anotar» se queda a la vista en cuanto hay cantidad', () => {
    const i = CONTEO.indexOf('[ICR.8E.18] CON EL TECLADO ABIERTO');
    expect(i, 'no está el bloque').toBeGreaterThan(-1);
    const fin = CONTEO.indexOf('/* [ICR.8E.18] Sin el teclado', i);
    expect(fin, 'el recorte no halló el cierre').toBeGreaterThan(i);
    const bloque = CONTEO.slice(i, fin);
    expect(bloque).toContain('@media (max-height: 30rem) {');
    expect(bloque).toContain('.ic-submit:not(:disabled) { position: sticky; bottom: var(--sp-2, .5rem); z-index: 2; }');
    // Sin cantidad no se pega: taparía «No hay», que es justo lo que se puede tocar entonces.
    expect(bloque).not.toMatch(/\.ic-submit \{/);
  });
});
