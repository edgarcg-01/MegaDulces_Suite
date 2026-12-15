import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Candados del **menú de sucursales** del Andén (WMS-REC.11).
 *
 * El paso 0 deja de ser "tecleá el folio" y pasa a ser "¿a qué sucursal entra la
 * mercancía?". Lo que se protege acá es lo que ya costó, o lo que costaría caro:
 *
 *  1. **El día es el de MÉXICO.** La regla de "sólo hoy" la decidió Edgar; el
 *     AT TIME ZONE lo obliga la base, que corre en Etc/UTC: a las 7 de la noche,
 *     CURRENT_DATE pelado ya devuelve mañana. Medido ese día: con hora de México,
 *     0 vales; con CURRENT_DATE a las 7 PM, 4 — y eran los del día siguiente.
 *  2. **`[WMS-REC.18]` Hoy primero, lo atrasado APARTE y con límite.** El 2026-10-07 la
 *     regla se amplió a pedido de quien recibe: lo que ayer quedó sin hacer sigue a la
 *     vista. Pero sólo hacia atrás, hasta `DIAS_PENDIENTES_ANDEN`, y nunca a futuro
 *     (el motivo de fondo de la regla de Edgar: Kepler adelanta documentos).
 *  3. **El alcance sale del alcance**, no de contar filas: un usuario asignado a
 *     tres plazas vería el aviso de "no tenés sucursal asignada" y sería falso.
 *  4. **Sin acentos graves dentro de los template literals.** Ya rompió el build
 *     cinco veces en este repo — la quinta fue en este mismo componente.
 */
const DIR = join(__dirname, 'components');
const SUCURSALES = readFileSync(join(DIR, 'anden-sucursales.component.ts'), 'utf8');
const VALES = readFileSync(join(DIR, 'anden-vales.component.ts'), 'utf8');
const EN_CURSO = readFileSync(join(DIR, 'anden-en-curso.component.ts'), 'utf8');
const SERVICIO = readFileSync(
  join(__dirname, '../../../../../../../libs/commercial/src/lib/commercial-receiving/receiving-session.service.ts'),
  'utf8',
);
/**
 * ⛔ Se le quita el retorno de carro ANTES de recortar nada. En Windows el archivo está en CRLF
 * (`core.autocrlf`), y entonces un `indexOf('\n  }\n')` da −1 y el `slice` que lo usa devuelve de
 * MÁS. Medido el 2026-12-15 acá mismo: el recorte del cuerpo de `cambiarDeCamion` devolvía 4,817
 * caracteres donde el método tiene 368 — 13 veces de más, el resto del archivo. Pasaba en verde
 * sólo porque en esos 4,449 caracteres de sobra no había un `.cancel(`: el día que alguien
 * agregue uno en cualquier otro método, esta prueba acusa a `cambiarDeCamion`.
 */
const ORQUESTADOR = readFileSync(join(__dirname, 'anden.component.ts'), 'utf8')
  .split(String.fromCharCode(13))
  .join('');

/** El acento grave, escrito así para no meterlo literal en este archivo. */
const BT = String.fromCharCode(96);

/**
 * El cuerpo del template y de los estilos, cortado por su CIERRE REAL.
 *
 * La primera versión de esto cortaba en el próximo acento grave, y así no podía
 * ver el único defecto que viene a buscar: el acento grave de más terminaba el
 * bloque y el candado pasaba en verde con el archivo roto. Se vio al romperlo a
 * propósito. Ahora corta en el cierre del decorador, que no es un acento grave.
 */
function literales(fuente: string): string[] {
  const out: string[] = [];
  for (const [marca, cierre] of [
    ['template: ', ','],
    ['styles: [', '],'],
  ] as const) {
    const abre = fuente.indexOf(marca + BT);
    if (abre < 0) continue;
    const desde = abre + marca.length + 1;
    const fin = fuente.indexOf('\n  ' + BT + cierre, desde);
    out.push(fuente.slice(desde, fin < 0 ? fuente.length : fin));
  }
  return out;
}

describe('Andén · el menú de sucursales', () => {
  it('el día se filtra en hora de México, no con CURRENT_DATE pelado', () => {
    // El backend vive en otro proyecto; se lee su fuente a propósito, porque la
    // regla es de negocio y este candado es el único lugar que la nombra entera.
    const svc = readFileSync(
      join(__dirname, '../../../../../../../libs/commercial/src/lib/commercial-receiving/receiving-session.service.ts'),
      'utf8',
    );
    const i = svc.indexOf('const HOY_MX');
    expect(i).toBeGreaterThan(-1);
    const bloque = svc.slice(i, i + 200);
    expect(bloque).toContain("AT TIME ZONE 'America/Mexico_City'");
    // Un CURRENT_DATE suelto en el filtro del día es justo el bug de las 7 PM.
    expect(bloque).not.toMatch(/=\s*CURRENT_DATE/);
  });

  /**
   * `[WMS-REC.18]` Reemplaza al candado de "ninguna puerta para ampliar el día": la regla
   * cambió a propósito. Lo que se cuida ahora es que la ventana viva en UN lugar, que tenga
   * límite y que no mire al futuro.
   */
  it('la ventana es hoy y los últimos N días, definida en un solo lugar y sin futuro', () => {
    const i = SERVICIO.indexOf('const VENTANA_MX');
    expect(i).toBeGreaterThan(-1);
    const bloque = SERVICIO.slice(i, i + 260);
    expect(bloque).toContain('DIAS_PENDIENTES_ANDEN');
    expect(bloque).toContain("AT TIME ZONE 'America/Mexico_City'");
    // El tope es HOY: nada fechado a futuro entra a la lista.
    expect(bloque).toMatch(/AND \(now\(\) AT TIME ZONE 'America\/Mexico_City'\)::date`/);
    // Las tres consultas (menú, vales de una sucursal y `[WMS-REC.22]` Llegadas al andén) usan la
    // misma ventana, no cada una la suya.
    expect(SERVICIO.split('.whereRaw(VENTANA_MX)').length - 1).toBe(3);
    // Y la pantalla no pide una ventana propia: la decide el servidor.
    expect(ORQUESTADOR).not.toMatch(/pendingErpBranches\([^)]+\)/);
    expect(ORQUESTADOR).not.toMatch(/pendingErpOrders\([^,)]+,/);
  });

  it('el día vacío se explica y ofrece el folio, en vez de quedar mudo', () => {
    expect(SUCURSALES).toContain('No hay vales por recibir');
    expect(SUCURSALES).toMatch(/verFolio\.emit\(\)/);
  });

  it('un error NO se pinta como "hoy no hay vales"', () => {
    // Son cosas distintas: confundirlas manda al bodeguero a buscar un camión
    // que sí llegó. El componente tiene una rama propia para el error.
    expect(SUCURSALES).toMatch(/@else if \(error\(\)\)/);
    expect(ORQUESTADOR).toContain('errorMenu');
  });

  it('el aviso del alcance sale del ALCANCE, no de contar sucursales', () => {
    expect(SUCURSALES).toContain('alcanceAbierto');
    expect(ORQUESTADOR).toMatch(/alcance === 'all'/);
  });

  it('una sucursal sin almacén no se puede tocar: abrirla daría 400', () => {
    expect(SUCURSALES).toMatch(/\[disabled\]="b\.sin_almacen"/);
    expect(ORQUESTADOR).toMatch(/if \(!b \|\| b\.sin_almacen\) return;/);
  });

  it('el folio a mano sigue existiendo como respaldo', () => {
    expect(ORQUESTADOR).toContain("modo() === 'vales'");
    expect(ORQUESTADOR).toContain('app-anden-folio');
    expect(ORQUESTADOR).toMatch(/'inicio' \| 'alta' \| 'vales' \| 'folio'/);
  });

  /**
   * `[WMS-REC.17]` Un vale CANCELADO no puede seguir tapando a su documento: `open()` deja
   * reabrirlo sin `force`, y el menú lo escondía para siempre. Son dos consultas (el menú y
   * los vales de una sucursal) y las dos tienen que saberlo.
   */
  it('un vale cancelado no esconde su documento del menú', () => {
    const veces = SERVICIO.split(".andWhereNot('s.status', 'cancelled')").length - 1;
    expect(veces).toBeGreaterThanOrEqual(2);
  });

  /**
   * `[WMS-REC.17]` La regla de sólo-hoy es de las COMPRAS. Un traspaso tiene la suya
   * (salió hoy o sigue en camino) y vive en UNA función, que es la que el menú aplica.
   */
  it('los traspasos usan su propia regla de día, una sola vez definida', () => {
    expect(SERVICIO).toContain('transferVisible(');
    expect(SERVICIO).not.toMatch(/function transferVisible/);
  });

  it('desde el menú se puede volver a un vale que quedó a medias', () => {
    expect(ORQUESTADOR).toContain('app-anden-en-curso');
    expect(ORQUESTADOR).toContain('Cambiar de camión');
    // Cambiar de camión NO cancela el vale: sale al menú y lo deja en curso.
    const i = ORQUESTADOR.indexOf('cambiarDeCamion(): void');
    expect(i).toBeGreaterThan(-1);
    const fin = ORQUESTADOR.indexOf('\n  }\n', i);
    // ⭐ CONTROL DEL PROPIO RECORTE: con un −1 acá, el slice devuelve el resto del archivo y esta
    // prueba pasa a acusar a `cambiarDeCamion` por lo que haga cualquier otro método.
    expect(fin, 'el recorte no halló el cierre del método: mediría el resto del archivo').toBeGreaterThan(i);
    const cuerpo = ORQUESTADOR.slice(i, fin);
    expect(cuerpo.length, 'el recorte se llevó más que el método').toBeLessThan(1000);
    expect(cuerpo).not.toMatch(/\.cancel\(/);
  });

  it('el extractor de literales encuentra de verdad el bloque, no una cadena vacía', () => {
    // Sin esto, un helper roto haría pasar el candado de abajo sobre la nada —
    // que es exactamente como falló su primera versión.
    for (const fuente of [SUCURSALES, VALES, EN_CURSO]) {
      const bloques = literales(fuente);
      expect(bloques.length).toBe(2);
      for (const b of bloques) expect(b.length).toBeGreaterThan(400);
    }
  });

  it('ningún acento grave dentro de los template literals', () => {
    // Quinta vez en este repo. Un backtick en un comentario del template cierra
    // la cadena y el error que sale habla de comas, no de comentarios.
    for (const [nombre, fuente] of [
      ['sucursales', SUCURSALES],
      ['vales', VALES],
      ['en-curso', EN_CURSO],
    ] as const) {
      for (const bloque of literales(fuente)) {
        expect([nombre, bloque.includes(BT)]).toEqual([nombre, false]);
      }
    }
  });
});
