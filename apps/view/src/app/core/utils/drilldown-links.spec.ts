import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * `[MT.1]` — los drill-downs abren en otra pestaña.
 *
 * Qué invariante cuida: **el salto de una lista a su detalle es un `<a routerLink>`,
 * no un `(click)` sobre un `<tr>` o un `<button>`.** Sólo un ancla con `href` real
 * acepta Ctrl+clic, clic central, "Abrir en pestaña nueva" y preview de la URL al
 * pasar el mouse — que es lo único que hace posible trabajar con dos ventanas
 * (ADR-078). El clic de fila se conserva; el ancla es lo que se agrega.
 *
 * ⚠️ **Lo que esto NO prueba.** Es una compuerta sobre el FUENTE, del mismo tipo
 * que `landing-guards.spec.ts`: verifica la forma, no el comportamiento. Que el
 * ancla resuelva a la URL correcta, que `RouterLink` esté en los `imports` del
 * componente y que la expresión tipe, lo comprueba el **compilador de plantillas
 * de Angular en `nx build view`** — un componente standalone con `routerLink` sin
 * importar `RouterLink` no compila. Las dos mitades juntas son la cobertura; esta
 * sola no alcanza y por eso se dice.
 *
 * Existe porque el defecto se re-introduce sin querer: la forma cómoda de agregar
 * una lista es `<tr (click)="abrir(r)">`, y se ve idéntica en pantalla.
 */

const SRC = join(__dirname, '../../modules');

/** Los saltos convertidos, con la ruta que cada uno abre. */
/**
 * `variable`: cuando la pantalla arma la ruta en una función (porque depende de la fila) y el ancla la
 * recibe en una variable (`enlaceDetalle(ruta)`), en vez del arreglo escrito en la plantilla. Entonces se
 * exige las dos cosas: que el ancla pase esa variable por `enlaceDetalle()`, y que el arreglo con la
 * ruta siga escrito en el archivo.
 */
const DRILLDOWNS: ReadonlyArray<{ archivo: string; ruta: string; que: string; variable?: string }> = [
  // lista → detalle
  { archivo: 'compras/pages/compras-ordenes.component.ts', ruta: "'/compras/ordenes', r.id", que: 'orden de compra' },
  { archivo: 'compras/pages/compras-requisiciones.component.ts', ruta: "'/compras/requisiciones', r.id", que: 'requisición' },
  { archivo: 'comercial/pages/comercial-orders.component.ts', ruta: "'/comercial/orders', o.id", que: 'pedido' },
  // `[ICR.13+13]` La ruta depende del folio (un 13+13 en curso abre su tablero, `…/trece`): la arma `enlaceDe(c)`.
  { archivo: 'comercial/pages/comercial-inventory-sessions.component.ts', ruta: "'/almacen/inventory/sessions', c.id", que: 'sesión de inventario', variable: 'ruta' },
  { archivo: 'logistica/pages/logistica-shipments.component.ts', ruta: "'/logistica/shipments', s.id", que: 'embarque' },
  { archivo: 'comercial/pages/comercial-expiry-reviews.component.ts', ruta: "'/almacen/inventory/caducidades', r.id", que: 'revisión de caducidad' },
  // entre módulos: lo que se abre al lado para cotejar
  { archivo: 'finanzas/pages/finanzas-cartera.component.ts', ruta: "'/telemarketing/documentos'", que: 'documento desde cartera' },
  { archivo: 'compras/pages/compras-costo-neto.component.ts', ruta: "'/compras/descuentos'", que: 'descuentos desde costo neto' },
  { archivo: 'finanzas/pages/finanzas-pagos-comprobantes.component.ts', ruta: "'/compras/descuentos'", que: 'descuentos desde pagos' },
  { archivo: 'finanzas/pages/finanzas-solicitudes.component.ts', ruta: "'/finanzas/egresos/detalle'", que: 'gasto desde solicitudes' },
  { archivo: 'logistica/pages/logistica-auditoria-ruta.component.ts', ruta: "'/dashboard/routes'", que: 'historial de ruta' },
];

/** Los "Volver" de las pantallas de detalle: con clic central abren la lista al lado. */
const VOLVER: ReadonlyArray<{ archivo: string; ruta: string }> = [
  { archivo: 'compras/pages/compras-orden-detalle.component.ts', ruta: 'routerLink="/compras/ordenes"' },
  // `[MT.6]`: este usa la forma ENLAZADA porque necesita mandar `?tab=` para volver a la pestana
  // de la que saliste (Proveedor o Traspaso), y `queryParams` no se puede combinar con la forma
  // estatica. Sigue siendo un ancla con routerLink, que es lo que esta compuerta vigila. El cambio
  // de forma lo marco este mismo test, y eso es que funcione: obliga a que alguien confirme que lo
  // nuevo sigue siendo un enlace y no un boton.
  // (Si algun dia se envuelve en `multitarea.enlaceDetalle()`, el `?tab=` se pierde EN SILENCIO:
  //  RouterLink ignora queryParams cuando su entrada ya es un UrlTree.)
  { archivo: 'compras/pages/compras-requisicion-detalle.component.ts', ruta: `[routerLink]="['/compras/requisiciones']"` },
  { archivo: 'comercial/pages/comercial-egreso-detalle.component.ts', ruta: 'routerLink="/finanzas/egresos"' },
  { archivo: 'comercial/pages/comercial-expiry-review-detail.component.ts', ruta: 'routerLink=".."' },
];

const leer = (archivo: string) => readFileSync(join(SRC, archivo), 'utf8');

/** ¿Hay un `<a …[routerLink]…>` que apunte a esta ruta? */
function hayAnclaA(fuente: string, ruta: string, variable?: string): boolean {
  return new RegExp(
    `<a\\b[^>]*\\[routerLink\\]="multitarea\\.enlaceDetalle\\(${argumento(fuente, ruta, variable)}\\)"`,
  ).test(fuente);
}

/** Lo que va dentro de `enlaceDetalle(…)`: el arreglo escrito, o la variable si el arreglo se arma en el código. */
function argumento(fuente: string, ruta: string, variable?: string): string {
  if (!variable) return `\\[${escapar(ruta)}\\]`;
  // Sin el arreglo en el archivo, la variable podría llevar a cualquier lado: que no pase.
  return fuente.includes(`[${ruta}`) ? escapar(variable) : '(?!)';
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * ¿Ese mismo ancla respeta el MODO del header?
 *
 * Son las dos mitades: `enlaceDetalle()` decide entre reemplazar la pantalla y
 * abrir en el panel (`[MT.5]`), y `target` decide si además va a otra ventana
 * (`[MT.3]`). Un ancla con una y sin la otra obedece a medias.
 */
function respetaPreferencia(fuente: string, ruta: string, variable?: string): boolean {
  return new RegExp(
    `<a\\b[^>]*\\[routerLink\\]="multitarea\\.enlaceDetalle\\(${argumento(fuente, ruta, variable)}\\)"[^>]*\\[target\\]="multitarea\\.target\\(\\)"`,
  ).test(fuente);
}

describe('[MT.1] los drill-downs son enlaces de verdad', () => {
  describe('lista → detalle y saltos entre módulos', () => {
    for (const d of DRILLDOWNS) {
      it(`${d.que}: abre con <a routerLink>, no con un click suelto`, () => {
        expect(hayAnclaA(leer(d.archivo), d.ruta, d.variable)).toBe(true);
      });
    }
  });

  /**
   * `[MT.3]` La preferencia vale para TODOS los detalles, o para ninguno.
   *
   * Si un drill-down nuevo se agrega sin `[target]`, la preferencia se aplica a
   * unos sí y a otros no — y eso es peor que no tenerla: el usuario prende
   * "abrir siempre los detalles aparte", ve que a veces pasa y a veces no, y
   * deja de confiar en el interruptor. El defecto es INVISIBLE en pantalla y no
   * lo atrapa ni el compilador ni la prueba renderizada (que monta una sola).
   */
  describe('[MT.3]+[MT.5] todos respetan el modo del header', () => {
    for (const d of DRILLDOWNS) {
      it(`${d.que}: pasa por enlaceDetalle() y lleva [target]`, () => {
        expect(respetaPreferencia(leer(d.archivo), d.ruta, d.variable)).toBe(true);
      });
    }

    it('NEGATIVA: quitarle el [target] a uno lo pone rojo', () => {
      const real = leer('compras/pages/compras-ordenes.component.ts');
      const ruta = "'/compras/ordenes', r.id";
      expect(respetaPreferencia(real, ruta)).toBe(true);
      const sinTarget = real.replace(' [target]="multitarea.target()"', '');
      expect(sinTarget).not.toBe(real); // el sabotaje se aplicó
      // Sigue siendo un ancla (la otra compuerta no lo nota)...
      expect(hayAnclaA(sinTarget, ruta)).toBe(true);
      // ...pero ya no respeta la preferencia.
      expect(respetaPreferencia(sinTarget, ruta)).toBe(false);
    });
  });

  describe('los "Volver" de las pantallas de detalle', () => {
    for (const v of VOLVER) {
      it(`${v.archivo.split('/').pop()}: vuelve con un ancla`, () => {
        expect(new RegExp(`<a\\b[^>]*${escapar(v.ruta)}`).test(leer(v.archivo))).toBe(true);
      });
    }
  });

  /**
   * NEGATIVA — que la compuerta sepa ponerse roja.
   *
   * Sin esto, `hayAnclaA` podría estar mal escrita (un `.test()` que siempre da
   * true, una ruta que matchea de más) y las 15 de arriba se pondrían verdes sin
   * mirar nada. Se le da el fuente REAL con el ancla revertida a `<button>` —
   * exactamente la regresión que la compuerta existe para atrapar — y tiene que
   * fallar.
   */
  it('NEGATIVA: revertir un ancla a <button> pone la compuerta en rojo', () => {
    const real = leer('compras/pages/compras-ordenes.component.ts');
    expect(hayAnclaA(real, "'/compras/ordenes', r.id")).toBe(true);

    const revertido = real.replace(
      /<a class="surf-cell-link"([^>]*)>/,
      '<button type="button"$1>',
    );
    expect(revertido).not.toBe(real); // el sabotaje se aplicó de verdad
    expect(hayAnclaA(revertido, "'/compras/ordenes', r.id")).toBe(false);
  });

  /**
   * El ancla vive DENTRO de una fila que también navega, así que su clic tiene
   * que frenarse: sin `stopPropagation` el manejador de la fila corre igual y se
   * navega dos veces (y con `pSelectableRow`, además se selecciona).
   */
  it('el ancla dentro de una fila clickeable frena la propagación', () => {
    const conFila = [
      'compras/pages/compras-ordenes.component.ts',
      'compras/pages/compras-requisiciones.component.ts',
      'comercial/pages/comercial-orders.component.ts',
      'comercial/pages/comercial-inventory-sessions.component.ts',
      'logistica/pages/logistica-shipments.component.ts',
      'comercial/pages/comercial-expiry-reviews.component.ts',
      'compras/pages/compras-costo-neto.component.ts',
    ];
    const sinFreno = conFila.filter((f) => !/<a class="surf-cell-link"[^>]*\$event\.stopPropagation\(\)/.test(leer(f)));
    expect(sinFreno).toEqual([]);
  });
});
