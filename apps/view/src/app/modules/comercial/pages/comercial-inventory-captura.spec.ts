import { readFileSync } from 'node:fs';
import { posicionDe, tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * `[IC.F7][IC.F8][IC.F9][IC.F14]` — **Frente E de la auditoría del inventario físico**
 * (`docs/MODULOS/inventario-fisico-SOLUCION.md`).
 *
 * ## Qué protege y qué NO afirma
 *
 * El comportamiento de F8 y F9 lo prueba de verdad
 * `shared/directives/cantidad-fisica.directive.spec.ts`, con su control y su prueba negativa. Acá
 * se protege lo otro, que es donde se rompe en silencio: **que el arreglo siga CONECTADO**. Una
 * directiva perfecta que alguien saca de un `imports` deja la pantalla exactamente como estaba, y
 * ninguna prueba de la directiva se entera.
 *
 * ⛔ Lee el fuente. **No monta las pantallas** —arrastran `@zxing/browser`, Capacitor y un socket—,
 * así que no afirma «la captura funciona»: afirma que el freno está puesto y en el orden correcto.
 */

const DIR = __dirname;

/**
 * ⚠️ **Se quita el retorno de carro.** Los componentes están guardados con CRLF, y un ancla
 * escrita acá con salto de línea no macha ni una vez: la prueba negativa sale VERDE porque la
 * mutación no aplicó, o sea sin probar nada. Ya pasó con el candado de `reconcile()`, y volvió a
 * pasar al escribir éste — lo atrapó su propio control, que es para lo que está.
 */
const RETORNO = String.fromCharCode(13);
const leer = (archivo: string): string =>
  readFileSync(join(DIR, archivo), 'utf8').split(RETORNO).join('');

const CONTEO = leer('comercial-inventory-count.component.ts');
const DETALLE = leer('comercial-inventory-session-detail.component.ts');
const leerComponente = (archivo: string): string =>
  readFileSync(join(DIR, '../components', archivo), 'utf8').split(RETORNO).join('');

/**
 * El cuerpo de `resolveCode()`: de su firma a la firma del método siguiente (dos espacios de
 * sangría + identificador + `(`).
 *
 * ⚠️ El fin era «hasta `onQtyKey(`». `[ICR.M49]` (314d3f155) metió entre los dos
 * `elegirProducto`, `saltarACantidad` y `hora`, y el bloque se comía esos tres métodos. Ahora
 * corta en la siguiente firma, sea cual sea.
 */
function ramaNoReconocido(src: string): string {
  const desde = src.indexOf('private resolveCode()');
  if (desde < 0) return '';
  const firma = /\n  (?:public |private |protected )?(?:async )?[A-Za-z_]\w*\s*\(/g;
  firma.lastIndex = desde + 1;
  const sig = firma.exec(src);
  if (!sig) return '';
  return src.slice(desde, sig.index);
}

describe('[IC.F7] tras un código no reconocido, el foco vuelve al código', () => {
  const rama = ramaNoReconocido(CONTEO);

  it('CONTROL — el bloque existe, no viene vacío y es UN método, no medio archivo', () => {
    expect(rama, 'no se encontró resolveCode()').not.toBe('');
    expect(rama).toContain('this.notFound.set(true);');
    expect(rama, 'el bloque se trajo el método siguiente').not.toContain('elegirProducto(c: CandidatoDeBusqueda)');
    expect(rama, 'el bloque se trajo otro método').not.toContain('onQtyKey(event');
    expect(rama.length, 'el bloque es sospechosamente grande: el ancla falló').toBeLessThan(4000);
  });

  /**
   * `[ICR.M49]` (314d3f155) agregó una rama ANTES: cuando casan varios productos
   * (`CODIGO_AMBIGUO`) se pregunta en la misma pantalla, y ahí también se devuelve el foco. Por
   * eso ya no basta con «la primera devolución del foco»: lo que se exige es que la rama del
   * no reconocido devuelva el foco JUSTO DESPUÉS de declararlo.
   */
  it('⛔ el foco se devuelve DESPUÉS de declarar que no se reconoció', () => {
    const posDeclara = rama.indexOf('this.notFound.set(true);');
    expect(posDeclara, 'falta la declaración').toBeGreaterThan(-1);
    const posFoco = rama.indexOf('this.devolverFocoAlCodigo();', posDeclara);
    expect(posFoco, 'el código no reconocido deja el foco en Cantidad: vuelve F7').toBeGreaterThan(-1);
    expect(
      rama,
      'entre declarar «no reconocido» y devolver el foco se coló otra cosa',
    ).toMatch(/this\.notFound\.set\(true\);\s*this\.devolverFocoAlCodigo\(\);/);
  });

  it('`[ICR.M49]` con varios candidatos también se devuelve el foco, después de mostrarlos', () => {
    const posAmbiguo = rama.indexOf("cuerpo['code'] === 'CODIGO_AMBIGUO'");
    expect(posAmbiguo, 'no se encontró la rama del código ambiguo').toBeGreaterThan(-1);
    const tramo = rama.slice(posAmbiguo, posicionDe(rama, 'return;', posAmbiguo));
    expect(tramo).toContain('this.candidatos.set(lista);');
    expect(tramo.indexOf('this.candidatos.set(lista);')).toBeLessThan(tramo.indexOf('this.devolverFocoAlCodigo();'));
  });

  it('⛔ SIN RED no se devuelve: ahí «no reconocido» significa «todavía no lo sé»', () => {
    const metodo = tramoDe(CONTEO, 'private devolverFocoAlCodigo()');
    const posRed = metodo.indexOf('if (!this.offline.online()) return;');
    const posFoco = metodo.indexOf('this.focusCode();');
    expect(posRed, 'falta el freno por red').toBeGreaterThan(-1);
    expect(posFoco).toBeGreaterThan(-1);
    expect(posRed).toBeLessThan(posFoco);
  });

  it('no le arrebata el foco a quien ya está tecleando una cantidad', () => {
    const metodo = tramoDe(CONTEO, 'private devolverFocoAlCodigo()');
    expect(metodo).toContain('if (this.qty() !== null && this.qty() !== undefined) return;');
    expect(metodo).toContain('document.activeElement !== campo');
  });

  it('PRUEBA NEGATIVA — sin la llamada, el candado se pone ROJO', () => {
    const mutante = rama.split('this.devolverFocoAlCodigo();').join('');
    expect(mutante, 'la mutación no aplicó: el candado no probaría nada').not.toBe(rama);
    expect(mutante).not.toContain('this.devolverFocoAlCodigo();');
  });

  it('PRUEBA NEGATIVA — quitarla SÓLO de la rama del no reconocido también pone el candado ROJO', () => {
    // Con la rama del ambiguo conservando la suya, «hay una devolución en el método» seguiría
    // en verde: por eso el candado de arriba pide la devolución pegada a la declaración.
    const mutante = rama.replace(
      /(this\.notFound\.set\(true\);)\s*this\.devolverFocoAlCodigo\(\);/,
      '$1',
    );
    expect(mutante, 'la mutación no aplicó').not.toBe(rama);
    expect(mutante).toContain('this.devolverFocoAlCodigo();'); // la del ambiguo sigue
    expect(mutante).not.toMatch(/this\.notFound\.set\(true\);\s*this\.devolverFocoAlCodigo\(\);/);
  });
});

describe('[IC.F8][IC.F9] el arreglo de la cantidad sigue CONECTADO en las dos pantallas', () => {
  // [ICR.R2b] El contador captura en la pieza de cantidad: campo de texto (sin flechas que cambien el número, F9) que
  // selecciona lo escrito al enfocar (F8). Importar sin declarar no hace nada: se exige también en `imports`.
  it('conteo (contador): la cantidad es la pieza, declarada, y la pieza selecciona al enfocar y no tiene flechas', () => {
    const PIEZA = leerComponente('cantidad-contada.component.ts');
    expect(CONTEO).toContain('<app-cantidad-contada');
    expect(CONTEO).toContain("from '../components/cantidad-contada.component'");
    expect(CONTEO).toContain('CantidadContadaComponent,');
    expect(PIEZA).toContain('<input #campo type="search"'); // [ICR.FL.E3] search tampoco tiene flechas, y Chrome no pone su franja sobre el teclado
    expect(PIEZA).not.toContain('type="number"');
    expect(PIEZA).toContain('(focus)="seleccionar()" (click)="seleccionar()"');
    expect(PIEZA).toContain('this.campo?.nativeElement.select();');
  });
  for (const [pantalla, src] of [['detalle (supervisor)', DETALLE]] as const) {
    it(`${pantalla}: el campo de cantidad lleva appCantidadFisica y la directiva está declarada`, () => {
      expect(src).toContain('appCantidadFisica');
      expect(src).toContain("from '../../../shared/directives/cantidad-fisica.directive'");
      // Importar sin declarar no hace nada: Angular ignora la directiva en silencio.
      expect(src).toContain('CantidadFisicaDirective,');
    });
  }
});

describe('[IC.F14] la misma cantidad se lee con UN solo formato', () => {
  it('el teórico ya no sale crudo de Postgres (5.000 se leía CINCO MIL)', () => {
    expect(DETALLE).not.toContain('{{ it.expected_qty }}');
    expect(DETALLE).toContain("{{ it.expected_qty | number: '1.0-3' }}");
  });

  it('y los tres conteos, el final y la varianza van con el mismo formato', () => {
    for (const campo of ['count_1', 'count_2', 'count_3', 'final_qty', 'variance']) {
      expect(DETALLE, `${campo} quedó con otro formato`).toContain(`${campo} | number: '1.0-3'`);
    }
  });
});

describe('[IC.F22] la pantalla vacía no afirma lo que no sabe', () => {
  /**
   * `/counts/mine` devuelve vacío por dos causas distintas —no hay folio abierto, o lo hay y no te
   * asignaron— y la pantalla **no puede distinguirlas**. Decía «No hay ningún folio de inventario
   * abierto para contar. Pedile a tu supervisor que abra uno.» con el folio vivo del otro lado: el
   * supervisor que recibía el reclamo veía el folio abierto y no entendía el pedido.
   */
  it('⛔ ya no declara que no hay folio abierto', () => {
    expect(CONTEO).not.toContain('No hay ningún folio de inventario abierto para contar');
    expect(CONTEO).not.toContain('Pedile a tu supervisor que abra uno');
  });

  it('dice lo que sí sabe y nombra la acción que corresponde', () => {
    expect(CONTEO).toContain('No tienes folios para contar.');
    // La misma salida que ya daba `ContarOAsignadoGuard`: a quien arma el equipo, no al supervisor.
    expect(CONTEO).toContain('pídele a quien arma el equipo que te agregue como contador');
  });
});

/**
 * La línea compacta del producto reconocido: la que viaja pegada junto al rack mientras se teclea la
 * cantidad. Desde la ronda 2 de la auditoría visual del PM (pm-41/42) es UNA sola línea
 * («Ferrero Rocher 24P · Caja de 24 piezas · Cambiar», `ic-prod-linea-texto`), sin la marca.
 * Se toma hasta el botón «Cambiar», que es lo que sigue en la misma fila.
 */
function lineasCompactas(src: string): string[] {
  return src.match(/<span class="ic-prod-linea-texto">[\s\S]*?class="ic-codigo-cambiar"/g) ?? [];
}

/** ¿La línea pinta ALGO de la categoría: su nombre, o el código crudo («341»)? */
function pintaCategoria(linea: string): boolean {
  return /categor/i.test(linea) || /\b341\b/.test(linea);
}

/**
 * `[IC.F13]` → `[ICR.M12]` **La categoría se queda FUERA de la línea compacta del producto.**
 *
 * F13 había cambiado el «341» (el código crudo que el servidor mandaba como marca: es la
 * categoría PROMOCIONES) por su nombre. Después `[ICR.M12]` sacó el nombre de esa línea para que
 * nombre + SKU + ubicación quepan pegados junto al rack con el teclado abierto. Decisión del PM
 * (2026-12-01): ese diseño se queda. La prueba anterior exigía el nombre y quedó roja contra el
 * código vigente; ésta fija lo que se decidió: en la línea no va ni el nombre ni el código.
 */
describe('[IC.F13][ICR.M12] la línea compacta del producto no pinta la categoría', () => {
  const lineas = lineasCompactas(CONTEO);

  it('CONTROL — la línea compacta existe y es la del producto reconocido', () => {
    // Sin esto, renombrar la clase dejaría la prueba de abajo en verde sin mirar nada.
    expect(lineas.length, 'no se encontró la línea del producto (ic-prod-linea-texto)').toBeGreaterThan(0);
    // [ICR.Z1.3] Contrato §2 fila 3 + auditoría visual ronda 2: nombre y presentación (sin SKU ni «ubicación»).
    expect(lineas.some((l) => l.includes('resolved()?.product_name')), 'la línea ya no es la del producto').toBe(true);
    expect(lineas.some((l) => l.includes('resolved()?.sku') || l.includes('resolved()?.location')), 'volvió el SKU o la ubicación a la tarjeta').toBe(false);
  });

  it('⛔ ni el nombre de la categoría ni el código crudo («341») van en la línea compacta', () => {
    for (const linea of lineas) {
      expect(pintaCategoria(linea), `la categoría volvió a la línea compacta: ${linea}`).toBe(false);
    }
  });

  it('PRUEBA NEGATIVA — volver a pintar el nombre de la categoría pone el candado ROJO', () => {
    const conNombre = CONTEO.replace(
      '<span class="ic-prod-name">{{ resolved()?.product_name }}</span>',
      '<span class="ic-prod-name">{{ resolved()?.product_name }} · {{ resolved()?.category_name }}</span>',
    );
    expect(conNombre, 'la mutación no aplicó: el candado no probaría nada').not.toBe(CONTEO);
    expect(lineasCompactas(conNombre).some(pintaCategoria)).toBe(true);
  });

  it('PRUEBA NEGATIVA — pintar el código crudo de la categoría también pone el candado ROJO', () => {
    const conCodigo = CONTEO.replace(
      '<span class="ic-prod-name">{{ resolved()?.product_name }}</span>',
      '<span class="ic-prod-name">{{ resolved()?.product_name }} · {{ resolved()?.categoria }}</span>',
    );
    expect(conCodigo, 'la mutación no aplicó').not.toBe(CONTEO);
    expect(lineasCompactas(conCodigo).some(pintaCategoria)).toBe(true);
  });
});
