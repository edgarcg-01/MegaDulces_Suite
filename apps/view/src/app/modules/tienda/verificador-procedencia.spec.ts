import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { posicionAtras, posicionDe, tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';

/**
 * `[TDA.2]` — El mostrador dice DE DÓNDE salió el precio, y ya no publica una fila arbitraria.
 *
 * ── El defecto que se corrigió ──────────────────────────────────────────────
 * `kepler_ods.kdii` trae UNA FILA POR SUCURSAL. `/api/kp/precio` hacía `ORDER BY c1 LIMIT 1` sin
 * filtrar por plaza, así que se quedaba con la primera fila que Postgres devolviera — en orden
 * **arbitrario**. El número del mostrador podía cambiar solo cada vez que una sucursal se
 * re-sincronizaba, y podía ser el de **CEDIS** (`sucursal='00'`), que es exactamente la fila que la
 * etiquetera excluye a propósito.
 *
 * **Medido en prod el 2026-09-09: 712 de 9,348 códigos (7.6 %)** tienen más de un precio base
 * entre plazas. El comentario que vivía en `kp.service.ts` decía 385: la cifra había envejecido y
 * el defecto afectaba a casi el doble de productos de lo que el propio código declaraba.
 *
 * Y la otra mitad: la etiquetera respeta `source='manual'` (un precio corregido a mano, que el
 * importer nunca pisa) mientras el mostrador leía el ERP crudo. **Medido: hoy hay CERO filas
 * `manual` en prod**, así que ese defecto estaba latente, no activo — se arregla porque el día que
 * alguien use el override no puede ser el día en que se descubra que el mostrador lo ignora.
 * ⛔ **Retirado el 2026-11-19 (`[VAC.D3]`, firmado por 0Sistemas):** la etiquetera dejó de imprimir
 * el override y seguía en 0 filas (0 de 80,036), así que el mostrador lo aplicaba con una nota que
 * podía mentir. Hoy hay una sola verdad: el precio del ERP. El candado de abajo vigila que no vuelva.
 *
 * Lo que este candado NO cubre —y hay que decirlo— es la pregunta de fondo: la etiquetera imprime
 * la MODA DE LA RED (excluyendo CEDIS) y el mostrador contesta por plaza. Son dos preguntas
 * distintas y cuál corresponde a la etiqueta del anaquel es una decisión de negocio, no de código.
 * Queda declarada como deuda, no resuelta por omisión.
 */

const SVC = readFileSync(join(__dirname, '..', '..', '..', '..', '..', '..', 'apps', 'api', 'src', 'modules', 'kp', 'kp.service.ts'), 'utf8');
const CTRL = readFileSync(join(__dirname, '..', '..', '..', '..', '..', '..', 'apps', 'api', 'src', 'modules', 'kp', 'kp.controller.ts'), 'utf8');
const FRONT = readFileSync(join(__dirname, 'verificador.service.ts'), 'utf8');
const PAGE = readFileSync(join(__dirname, 'pages', 'tienda-verificador.component.ts'), 'utf8');
/**
 * `[TDA.6]` La directiva COMPARTIDA de count-up. Se lee el archivo real y no una copia: el
 * formato con centavos (`money2`) se agregó ahí porque los tres formatos de dinero que había
 * redondean, y un ahorro de $25.77 se publicaba como $26 — otro número que el de la fuente.
 * Si alguien lo saca, este candado se pone rojo desde el consumidor.
 */
const DIRECTIVA = readFileSync(
  join(__dirname, '..', '..', 'shared', 'directives', 'count-up.directive.ts'), 'utf8');

describe('verificador · de qué plaza salió el precio', () => {
  it('el endpoint acepta sucursal', () => {
    // [VAC.L6] La consulta ya no llega suelta: la valida el pipe con el esquema del contrato.
    expect(CTRL).toMatch(/getPrecio\(@Query\(new ZodValidationPipe\(VerificadorPrecioQuery\)\) query: PrecioQuery\)/);
    // ⛔ El tipo del parametro NO puede ser el NOMBRE DEL ESQUEMA: ese nombre tambien es un VALOR,
    //    y emitDecoratorMetadata lo emite en design:paramtypes, donde Swagger lo introspecciona
    //    como clase y MATA EL ARRANQUE de la API (medido en prod el 2026-10-15). Por eso es un
    //    alias solo-tipo. Quien lo vigila de verdad es kp.controller.spec.ts, que lee la metadata:
    //    este regex sobre la fuente NO vio el defecto mientras estuvo vivo, lo daba por bueno.
    expect(CTRL).toMatch(/this\.kpService\.getPrecio\(query\.q \?\? '', query\.sucursal\)/);
    // [VAC.L1] Y la respuesta lleva el tipo del contrato, no `any`.
    expect(SVC).toMatch(/async getPrecio\(q: string, sucursal\?: string\): Promise<VerificadorPrecioResponse>/);
  });

  // LA NEGATIVA DEL DEFECTO: si volviera el `LIMIT 1` sin orden por plaza, volvería el número
  // inestable. Se exige que el orden mande CEDIS al final y que no quede un LIMIT 1 arbitrario.
  it('ya NO se queda con una fila arbitraria', () => {
    const fn = /async getPrecio\([\s\S]*?\n  \}/.exec(SVC)![0];
    expect(fn).not.toMatch(/ORDER BY c1\s*\n\s*LIMIT 1/);
    expect(fn).toMatch(/ORDER BY \(TRIM\(sucursal::text\) = '00'\)/);
  });

  it('con sucursal contesta esa plaza; sin ella lo DECLARA', () => {
    const fn = /async getPrecio\([\s\S]*?\n  \}/.exec(SVC)![0];
    expect(fn).toMatch(/rows\.find\(\(x: any\) => x\.sucursal === suc\)/);
    // `precio_ambiguo` es el tercer estado: no es "está bien" ni "está mal", es "varía y no pude
    // acotarlo". Sin él la pantalla publicaría un número inestable como si fuera el único.
    expect(fn).toMatch(/const ambiguo = !suc && distintos\.size > 1/);
    expect(fn).toMatch(/precio_ambiguo: ambiguo/);
    // Y una plaza sin el producto no es un "no encontrado": el producto existe, no ahí.
    expect(fn).toMatch(/plaza_pedida_sin_dato/);
  });

  it('[VAC.D3] ya no hay corrección manual: el precio es el de Kepler, y la etiqueta se lee con el tenant puesto', () => {
    // Firmado por 0Sistemas el 2026-11-19 (0 de 80,036 filas eran manuales): ninguna fila de la
    // etiqueta pisa el precio del ERP. Si alguien devuelve la rama, este candado se pone rojo.
    expect(SVC).not.toMatch(/l\.source,/);
    expect(SVC).not.toMatch(/r\.source === .manual./);
    expect(SVC).not.toMatch(/override_manual/);
    // RLS FORCE + endpoint @Public(): sin el tenant en la MISMA tx la lectura vuelve vacía EN
    // SILENCIO si el rol es app_runtime, o sea el mayoreo desaparecería sin un solo error.
    // [TDA.4] El metodo pasa a llamarse `datosDeEtiqueta`: la misma lectura trae ahora tambien
    // los tiers de mayoreo, porque salen de la misma fila. La garantia vigilada es la misma.
    // El lookahead importa: sin él el regex paraba en el `}` del tipo de retorno multilínea y
    // el bloque examinado se quedaba en la firma, sin cuerpo — o sea el test miraba nada.
    const fn = /private async datosDeEtiqueta\([\s\S]*?\n  \}(?=\r?\n)/.exec(SVC)![0];
    expect(fn).toMatch(/SET LOCAL app\.tenant_id/);
    expect(fn).toMatch(/this\.db\.transaction/);
    // Es un refinamiento del precio, no el precio: si falla, el mostrador sigue contestando.
    // [TDA.4] El neutro ahora es `vacio` (mayoreo [] y lo demás null), no `null` pelado: la
    // misma lectura trae dos cosas. Lo que se vigila sigue siendo que el catch NO relance.
    expect(fn).toMatch(/catch[\s\S]*return vacio/);
  });

  it('el front manda la sucursal al live, no sólo al respaldo', () => {
    expect(FRONT).toMatch(/if \(sucursal\) params\['sucursal'\] = sucursal/);
    expect(FRONT).toMatch(/\{ params \}/);
  });

  // LA NEGATIVA QUE MÁS DUELE SI SE ROMPE: la procedencia tiene que resetearse en CADA resultado.
  // Pegada del producto anterior, la pantalla diría «varía entre plazas» sobre uno que no varía
  // — y eso es peor que no decir nada, porque suena a confirmación.
  it('la procedencia se resetea en cada resultado', () => {
    // `[VAC.HIS.1]` `aplicar` recibe además de dónde salió la consulta: la firma admite más parámetros.
    const fn = /private aplicar\(r: ResultadoBusqueda[^)]*\): void \{[\s\S]*?\n {2}\}/.exec(PAGE)![0];
    for (const s of ['precioAmbiguo.set', 'plazasDistintas.set', 'plazaSinDato.set']) {
      expect(fn).toContain(s);
    }
    // Con `=== true`: un campo ausente (el camino del respaldo no los trae) cae al valor
    // neutro, nunca a `undefined` colándose como verdadero.
    expect(fn).toMatch(/r\.precioAmbiguo === true/);
  });

  it('la pantalla lo dice, no lo esconde', () => {
    // [VAC.D3] Y ya no dice «corregido a mano»: esa rama se retiró con su dato.
    expect(PAGE).not.toMatch(/corregido a mano/i);
    expect(PAGE).toMatch(/precioAmbiguo\(\)/);
    expect(PAGE).toMatch(/plazaSinDato\(\)/);
  });
});

/**
 * `[TDA.3]` — El precio grande responde al código que se escaneó.
 *
 * Antes el número grande era **siempre `unidades[0]`**, o sea la unidad base: escanear el código
 * de la CAJA mostraba el precio de la PIEZA. Si el producto tenía base PZA y se escaneaba la pieza,
 * acertaba por coincidencia.
 *
 * El decode verificado (`services/feeds-ingest/barcode-compute.js`, contrastado contra la pantalla
 * del POS) dice que cada unidad tiene su casilla: base `c7`+`c93`, U2 `c82`+`c95`, U3 **`c85`**.
 * Este módulo se portó con `c7, c82, c93, c95, c96` — sin `c85` y con `c96`, que trae códigos
 * internos (`CB2383139`…), no EANs.
 *
 * Techo medido y dicho: **10,771 de 11,506 SKUs (93.6 %) tienen UNA sola unidad registrada**, así
 * que en 9 de cada 10 escaneos esto devuelve la única que hay. Por eso la pantalla calla ahí.
 */
describe('verificador · el precio grande sigue al barcode escaneado', () => {
  it('busca en el slot de la tercera unidad, que faltaba', () => {
    const fn = /async getPrecio\([\s\S]*?\n  \}/.exec(SVC)![0];
    // `[VAC.P1]` Las 7 columnas van en UN arreglo con `@>` (lo sirve el índice GIN), no en 7 `OR`.
    // Lo que esta prueba cuida es que `c85` —y ninguna otra— se caiga de la búsqueda.
    const arreglo = /ARRAY\[([^\]]*)\]\s*@>\s*ARRAY\[\$1::text\]/.exec(fn);
    expect(arreglo).not.toBeNull();
    for (const col of ['c1', 'c7', 'c82', 'c93', 'c95', 'c96', 'c85']) {
      expect(arreglo![1]).toMatch(new RegExp(`btrim\\(${col}::text\\)`));
    }
  });

  // `[VAC.COD.1]` El mapa casilla → presentación ya no se copia acá: sale de
  // `KDII_CASILLAS_POR_PRESENTACION` (platform-core), el decode de ERP_KEPLER §3.y.4. Lo que hace con
  // casos reales (06001, 33252, 89036, c102) lo prueba `kp.service.spec.ts`; esto vigila que no vuelva
  // una copia a mano.
  it('resuelve la unidad con el decode compartido, exacto antes que sin ceros', () => {
    const fn = /private unidadDelCodigo\([\s\S]*?\n  \}/.exec(SVC)![0];
    expect(fn).toMatch(/this\.presentacionesDeFila\(r\)/);
    expect(fn).toMatch(/\[exacto, porNucleo\]/);
    expect(fn).not.toMatch(/r\.bc[0-9]/); // ninguna casilla cableada a mano
    const fila = /private presentacionesDeFila\([\s\S]*?\n {2}\}/.exec(SVC)![0];
    expect(fila).toMatch(/r\.u1\)[\s\S]*KDII_CASILLAS_POR_PRESENTACION\.base/);
    expect(fila).toMatch(/r\.u2\)[\s\S]*KDII_CASILLAS_POR_PRESENTACION\.dos/);
    expect(fila).toMatch(/r\.u3\)[\s\S]*KDII_CASILLAS_POR_PRESENTACION\.tres/);
  });

  // ⛔ Este candado decía lo CONTRARIO hasta el 2026-12-02: «c96 trae códigos internos, no puede decir una
  // unidad». ERP_KEPLER §3.y.4 lo corrigió el 2026-10-06 contra la pantalla de Kepler: c96 es la tercera
  // casilla de la presentación dos (`7502271917412` en el paquete del 06001). Lo «interno» que traía
  // (`CB2383139`…) es el relleno que Kepler escribe solo, y ése ya no se muestra (`esRellenoDeKepler`).
  it('c96 es de la presentación dos (ERP_KEPLER §3.y.4)', () => {
    expect(SVC).toMatch(/c96: 'bc5'/);
    expect(SVC).toMatch(/TRIM\(c96::text\) AS bc5/);
  });

  it('sólo afirma la unidad si además tiene precio', () => {
    // Decir "escaneaste CJA" sin poder mostrar el precio de CJA es peor que no decir nada.
    expect(SVC).toMatch(/unidad_escaneada: uEscaneada && unidades\.some\(\(x\) => x\.u === uEscaneada\)/);
    expect(FRONT).toMatch(/unidadEscaneada: uEsc && unidades\.some\(\(x\) => x\.u === uEsc\)/);
  });

  it('el snapshot offline lleva la unidad de cada barcode', () => {
    // Sin esto el kiosco SIN RED contestaba distinto que el kiosco con red: siempre la base.
    expect(SVC).toMatch(/bu: bus/);
    expect(FRONT).toMatch(/indiceUnidad/);
    // Y un respaldo viejo (sin `bu`) degrada al comportamiento anterior, no a una unidad inventada.
    // [VAC.L1] La forma del renglón vive ahora en el contrato (una sola definición), no en el front.
    const CONTRATO_SNAP = readFileSync(join(__dirname, '..', '..', '..', '..', '..', '..', 'libs', 'contracts', 'src', 'http', 'store.contract.ts'), 'utf8');
    expect(CONTRATO_SNAP).toMatch(/bu\?: \(string \| null\)\[\]/);
    expect(FRONT).toMatch(/type SnapshotItem = VerificadorSnapshotItem/);
  });

  // LA NEGATIVA CENTRAL: si el hero volviera a ser `unidades[0]` fijo, volvería el defecto.
  it('el precio grande NO es unidades[0] fijo', () => {
    expect(PAGE).not.toMatch(/precioPrincipal = computed\(\(\) => this\.producto\(\)\?\.unidades\?\.\[0\]/);
    expect(PAGE).toMatch(/unidadHero = computed/);
    expect(PAGE).toMatch(/esc && us\.find\(\(x\) => x\.u === esc\)\) \|\| us\[0\]/);
  });

  // El arreglo NO se reordena: los `factor` significan "cuántas unidades base entran acá", así que
  // poner otra unidad primero volveria falsa la leyenda de las demas ("1 CJA" para una pieza).
  it('la lista de abajo excluye la del hero y el factor se refiere a la BASE', () => {
    expect(PAGE).not.toMatch(/p\.unidades\.slice\(1\)/);
    expect(PAGE).toMatch(/otrasUnidades = computed/);
    expect(PAGE).toMatch(/u\.factor > 1 && unidadBase\(\)/);
    expect(PAGE).toMatch(/\{\{ u\.factor \}\} \{\{ unidadBase\(\) \}\}/);
  });

  it('calla cuando el producto tiene una sola unidad (el 93.6%)', () => {
    expect(PAGE).toMatch(/vaAclararUnidad = computed\(\s*\n?\s*\(\) => \(this\.producto\(\)\?\.unidades\?\.length \?\? 0\) > 1 && !!this\.unidadEscaneada\(\)/);
  });

  it('la unidad escaneada se resetea en cada resultado', () => {
    const fn = /private aplicar\(r: ResultadoBusqueda[^)]*\): void \{[\s\S]*?\n {2}\}/.exec(PAGE)![0];
    expect(fn).toMatch(/unidadEscaneada\.set\(r\.unidadEscaneada \?\? null\)/);
  });

  // La equivalencia ("20 KG") se DERIVA de unidades[0], no del campo nuevo de la respuesta.
  // Depender del campo la hacía desaparecer con un respaldo viejo o un backend sin redeployar —
  // lo cazó `tienda-verificador.component.spec.ts`, que ya exigía ver el factor.
  it('la unidad base se deriva del arreglo, no del campo de la respuesta', () => {
    expect(PAGE).toMatch(/unidadBase = computed\(\(\) => this\.producto\(\)\?\.unidades\?\.\[0\]\?\.u \?\? null\)/);
    expect(PAGE).not.toMatch(/unidadBase\.set\(/);
  });
});

/**
 * `[TDA.4]` — El mayoreo: cuánto sale llevando más, y desde cuántas unidades.
 *
 * ── Por qué esto es el caso normal y no un extra ────────────────────────────
 * Medido en prod (2026-09-09): **8,481 de 9,020 productos (94 %) tienen mayoreo real** — 7,538 por
 * paquete, 1,563 por pieza. Aplicando las guardas sobre datos reales quedan **7,978 (88.8 %)** con
 * al menos un tier. El verificador no mostraba ninguno: leía UNA columna de la tabla de etiquetas
 * y sólo para el override manual.
 *
 * ── Las reglas NO se reinventan: se heredan de la etiquetera ────────────────
 * Cada una salió de un defecto real en producción. La que más importa es que **sin umbral real no
 * se muestra**: *"un mayoreo cuya condición de cantidad no se conoce fabrica una discusión en el
 * mostrador"*. Medido: 17 productos tienen precio de mayoreo de paquete sin umbral.
 */
describe('verificador · el mayoreo', () => {
  it('las cuatro guardas viven UNA vez, en tiersDeFila', () => {
    const fn = /private tiersDeFila\([\s\S]*?\n  \}(?=\r?\n)/.exec(SVC)![0];
    // 1. precio > 0 · 2. umbral > 1 · 3. más barato que el unitario · 4. tiene que haber unitario
    expect(fn).toMatch(/!Number\.isFinite\(p\) \|\| p <= 0/);
    expect(fn).toMatch(/!Number\.isFinite\(n\) \|\| n <= 1/);
    expect(fn).toMatch(/o\.base > 0\) \|\| p >= o\.base/);
  });

  /**
   * `[TDA.7]` LA BASE DE CADA ESCALÓN. Es una compuerta de dinero, no de estilo.
   *
   * `wholesale_pack_price` trae DOS unidades en la misma columna. Medido en prod el 2026-09-10
   * prestándole un precio conocido a cada conjunto:
   *  · base PAQ/CJA (6,462) -> `w / piece_price` mediana **0.92**: el paquete ES la base.
   *  · base pieza CON paquete registrado (380) -> `w / pack_price` mediana **0.93**, y
   *    `w / piece_price` = **8.99** (≈ `pack_size`). Comparar contra la pieza daba un
   *    "descuento" de **−798 %**: 376 de 380 escalones se caían por la guarda de "más barato" y
   *    los 4 que pasaban publicaban un ahorro que mezclaba paquete con pieza.
   *
   * Si alguien vuelve a usar una sola base para los dos escalones, esto se pone rojo.
   */
  it('el mayoreo de paquete se compara contra el precio del PAQUETE, no contra la pieza', () => {
    const fn = /private tiersDeFila\([\s\S]*?\n  \}(?=\r?\n)/.exec(SVC)![0];
    // La base agrupada se decide igual que en la etiquetera: sólo PAQ/CJA.
    expect(fn).toMatch(/baseAgrupada = ub === 'PAQ' \|\| ub === 'CJA'/);
    // Y hay un "paquete real" que exige las DOS columnas, no una.
    expect(fn).toMatch(/paqueteReal = !baseAgrupada && packPrice > 0 && packSize > 0/);
    // El escalón de paquete elige base según eso. Una sola base para ambos = rojo.
    expect(fn).toMatch(/base: paqueteReal \? packPrice : precioBase/);
    // Un producto que se vende por paquete no tiene "pieza suelta" que mayorear.
    expect(fn).toMatch(/baseAgrupada \? null : tier\(\{/);
    // Y las columnas TIENEN que venir en las dos consultas: sin ellas el arreglo es un no-op
    // silencioso (`undefined` -> paqueteReal false -> camino viejo). Es el defecto del freno que
    // pregunta por un campo que nadie trajo.
    // `[VAC.D1]` (2026-11-25) Las lecturas son de la vista viva (alias `v`) y son TRES: la de un
    // producto y las dos ramas del lote (con plaza y sin plaza).
    const selects = SVC.match(/v\.pack_price,\s+v\.pack_size/g) || [];
    expect(selects.length).toBe(3);
    expect(SVC).not.toMatch(/l\.pack_price,\s+l\.pack_size/);
  });

  /** `[TDA.7]` La unidad del monto viaja con el escalón; estaba cableada a `c/u`. */
  it('la unidad del monto la declara el escalón, no la plantilla', () => {
    expect(PAGE).toMatch(/class="vf-may-cu">\{\{ t\.unidad_monto \}\}/);
    expect(PAGE).not.toMatch(/class="vf-may-cu">c\/u</);
    const fn = /private tiersDeFila\([\s\S]*?\n  \}(?=\r?\n)/.exec(SVC)![0];
    expect(fn).toMatch(/unidad_monto: paqueteReal \? 'por paquete' : 'c\/u'/);
  });

  // LA NEGATIVA QUE MÁS DUELE: un umbral inventado. La etiquetera ponía "desde 3" por default y
  // afirmaba una condición que la caja no iba a respetar.
  it('NUNCA inventa un umbral', () => {
    const fn = /private tiersDeFila\([\s\S]*?\n  \}(?=\r?\n)/.exec(SVC)![0];
    expect(fn).not.toMatch(/\|\| 3/);
    expect(fn).not.toMatch(/desde: 3/);
    // Sin umbral el tier no se construye: devuelve null y se filtra.
    expect(fn).toMatch(/\.filter\(\(x\): x is MayoreoTier => x !== null\)/);
  });

  // El realce separa el DATO de la SEÑAL: 366 tiers tienen menos de 1 % de descuento y pintarlos
  // como oferta sería mentir con el color.
  it('el realce es umbral aparte, no el mismo que mostrar', () => {
    expect(SVC).toMatch(/const MAYOREO_MIN_DESC = 0\.01/);
    expect(SVC).toMatch(/realza: desc >= MAYOREO_MIN_DESC/);
    // Y la pantalla lo respeta: el ahorro en verde SÓLO si realza. `[TDA.7]` suma la segunda
    // condición — y sólo en el escalón de la unidad leída, para no poner dos ahorros grandes
    // compitiendo, uno de ellos en otra unidad.
    expect(PAGE).toMatch(/@if \(t\.realza && x\.destacado\) \{/);
  });

  it('una definición para los dos modos: en vivo y sin red', () => {
    // `tiersDeFila` lo usan la consulta de UN producto y el lote del snapshot. Si la regla del 1 %
    // viviera dos veces, el kiosco sin red contestaría distinto que el kiosco con red.
    expect(SVC).toMatch(/this\.tiersDeFila\(r\)/);
    const lote = /private async mayoreoDeTodos\([\s\S]*?\n  \}(?=\r?\n)/.exec(SVC)![0];
    expect(lote).toMatch(/this\.tiersDeFila\(r\)/);
  });

  it('el snapshot va compacto, y su inversa vive junto a la compresora', () => {
    // Con nombres largos el snapshot crecía 1,386 KB crudos: los nombres eran el 51 % de los bytes.
    // `[VAC.PAQ.1]` Lo que se comprime es el mayoreo YA filtrado (sin el paquete que Kepler no tiene),
    // el mismo que contesta el modo en línea.
    expect(SVC).toMatch(/mayoreoPublicable = this\.sinPaqueteInexistente\(et\?\.mayoreo \?\? \[\], unidades\)/);
    expect(SVC).toMatch(/mayoreoPublicable\.map\(compactarTier\)/);
    expect(FRONT).toMatch(/\(item\.m \|\| \[\]\)\.map\(expandirTier\)/);
    const CONTRATO = readFileSync(join(__dirname, '..', '..', '..', '..', '..', '..', 'libs', 'contracts', 'src', 'http', 'store.contract.ts'), 'utf8');
    expect(CONTRATO).toMatch(/export function compactarTier/);
    expect(CONTRATO).toMatch(/export function expandirTier/);
  });

  it('la pantalla pinta, no decide', () => {
    // El computed no re-filtra: si lo hiciera, la condición del mayoreo viviría en dos lugares.
    expect(PAGE).toMatch(/mayoreo = computed\(\(\) => this\.producto\(\)\?\.mayoreo \?\? \[\]\)/);
  });

  it('el ahorro se muestra, que es lo que cierra la venta', () => {
    expect(SVC).toMatch(/ahorro_en_el_minimo: redondea\(\(o\.base - p\) \* nn\)/);
    // [VAC.H2] La cifra principal es el ahorro POR UNIDAD; el total del mínimo va de apoyo.
    expect(SVC).toMatch(/ahorro_por_unidad: redondea\(o\.base - p\)/);
    expect(PAGE).toMatch(/Ahorras/);
    expect(PAGE).toMatch(/class="vf-may-total"/);
  });

  // [VAC.U4/U5/U7/U9] Candados del bloque de interfaz: ninguno vuelve sin ponerse rojo.
  it('sin plomería inline: ni onerror ni style= ni confirm() nativo ni versión escrita a mano', () => {
    expect(PAGE).not.toMatch(/onerror=/);
    expect(PAGE).not.toMatch(/\sstyle="/);
    expect(PAGE).not.toMatch(/[^.\w]confirm\(/);
    expect(PAGE).not.toMatch(/\bv1\.0\b/);
  });

  it('los controles del operador llegan a 44px en táctil y el Alto Contraste conserva el borde', () => {
    expect(ESTILOS).toMatch(/@media \(pointer: coarse\)[^]*\.vf-icon-btn \{ min-width: 44px; min-height: 44px; \}/);
    expect(ESTILOS).toMatch(/@media \(forced-colors: active\)/);
    expect(ESTILOS).toMatch(/\.vf-mayoreo \{ border: 2px solid Highlight; \}/);
  });

  it('el esqueleto no usa animación en bucle (techo de movimiento) y el nombre largo se parte', () => {
    const skel = /\.vf-skel \{([^}]*)\}/.exec(ESTILOS)?.[1] ?? '';
    expect(skel).not.toMatch(/infinite/);
    expect(ESTILOS).toMatch(/\.vf-nombre \{[^}]*overflow-wrap: anywhere/);
  });

  // [VAC.H4] La unidad se lee a 1-2 m: el rótulo de la cifra grande no puede volver a ser chico ni
  // atenuado (era --fs-h3 en --text-muted: invisible a la distancia real de un kiosco).
  it('el rótulo de unidad de la cifra grande es grande y de contraste pleno', () => {
    const regla = /\.vf-unidad-lbl \{([^}]*)\}/.exec(PAGE)?.[1] ?? '';
    // Token de la escala (--fs-h1 = 30px): el anterior era --fs-h3 (16px).
    expect(regla).toMatch(/font-size:\s*var\(--fs-h1\)/);
    expect(regla).toMatch(/color:\s*var\(--text-main\)/);
    expect(regla).not.toMatch(/--text-muted/);
    const cu = /\.vf-may-cu \{([^}]*)\}/.exec(PAGE)?.[1] ?? '';
    expect(cu).toMatch(/color:\s*var\(--text-main\)/);
  });

  // [VAC.H3] El mínimo del escalón de paquete en la unidad base se calcula UNA vez, en el servidor.
  it('la equivalencia en piezas del escalón de paquete la calcula el servidor, una vez', () => {
    expect(SVC).toMatch(/equivale_a:/);
    expect(SVC).toMatch(/en_base: paqueteReal/);
    const CONTRATO = readFileSync(join(__dirname, '..', '..', '..', '..', '..', '..', 'libs', 'contracts', 'src', 'http', 'store.contract.ts'), 'utf8');
    expect(CONTRATO).toMatch(/equivale_a\?: string \| null/);
    expect(PAGE).toMatch(/t\.equivale_a/);
    // La pantalla pinta lo que llega: no multiplica nada.
    expect(PAGE).not.toMatch(/t\.desde\s*\*/);
  });

  // [VAC.U11/U12] Sin piel propia (decisión 0Sistemas, 2026-10-14). Hasta hoy este bloque
  // vigilaba que el mayoreo reusara la paleta cruda `--vf-*` de la excepción de DESIGN.md §O.3;
  // esa excepción se retiró. Ahora se vigila lo contrario: que los estilos de la pantalla NO
  // traigan colores crudos, tipografía propia ni fondo propio, y por lo tanto sigan el tema
  // claro/oscuro de la Suite como cualquier otra pantalla.
  // El recorte revienta nombrando el ancla que falte: a nivel de módulo no hay `expect`, y un
  // `slice` sobre un −1 devolvería el resto del archivo con todas las aserciones midiendo otra cosa.
  const ESTILOS = tramoDe(PAGE, posicionDe(PAGE, 'styles: [`'), posicionAtras(PAGE, '`],'));

  it('los estilos no traen la paleta --vf-* ni colores hex crudos: siguen el tema', () => {
    expect(ESTILOS.length).toBeGreaterThan(1000); // el recorte encontró el bloque de verdad
    expect(ESTILOS).not.toMatch(/--vf-(naranja|verde|amarillo|oscuro|rojo|gris)/);
    // #fff / #000 se permiten (DESIGN 12b: correctos en los dos temas, p. ej. texto sobre el velo
    // negro de la cámara). Cualquier otro hex fijaría un color que no flipea en oscuro.
    const hex = (ESTILOS.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).filter((h) => !/^#(fff|ffffff|000|000000)$/i.test(h));
    expect(hex).toEqual([]);
  });

  it('la tipografía es la del estándar: Hanken (texto) y Geist Mono (cifras), sin Sniglet ni Impact', () => {
    expect(ESTILOS).not.toMatch(/Sniglet|Impact|Comic Sans/);
    expect(ESTILOS).toMatch(/:host \{[^}]*font-family:\s*var\(--font-body\)/);
    expect(ESTILOS).toMatch(/\.vf-precio \{[^}]*font-family:\s*var\(--font-mono\)/);
    expect(ESTILOS).toMatch(/\.vf-precio \{[^}]*font-variant-numeric:\s*tabular-nums/);
    // Toda familia declarada sale de un token: ninguna lista de fuentes escrita a mano.
    expect(ESTILOS.match(/font-family:(?!\s*var\(--font-)[^;]+;/g) ?? []).toEqual([]);
  });

  it('sin fondo propio: ni patrón, ni degradado, y la tarjeta y el kiosco usan superficies del tema', () => {
    expect(PAGE).not.toMatch(/vfDulces|class="vf-bg"|class="vf-top"/);
    expect(ESTILOS).not.toMatch(/linear-gradient/);
    expect(ESTILOS).toMatch(/\.vf-card \{[^}]*background:\s*var\(--card-bg\)/);
    // En kiosco la pantalla sale del flujo (position: fixed) y ya no hereda el fondo del layout:
    // sin superficie propia quedaría transparente sobre la app.
    expect(ESTILOS).toMatch(/\.vf-page\.is-kiosco \{[^}]*background:\s*var\(--surface-ground\)/);
  });

  // Movimiento (tokens.css BINDING): sólo transform+opacity, con TOKEN de duración, y nunca sobre
  // la cifra — en un mostrador el precio tiene que ser legible de inmediato, no al final de una
  // transición. Por eso tampoco hay count-up.
  /**
   * `[TDA.6]` Esta aserción estaba clavada al STRING de la implementación
   * (`vpEntra` + `translateY(4px)`), así que se rompía con cualquier rediseño y **no** cazaba
   * lo único que el contrato prohíbe: una duración sobre el techo, una propiedad que hace
   * reflow, o una librería. Ahora afirma el INVARIANTE.
   *
   * Y suma el que faltaba y es de cobro, no de estilo: el techo de 350 ms **contando el
   * retardo**. Un escalonado se sale del presupuesto sumando delays, no duraciones, y nada
   * lo miraba.
   */
  /**
   * `[CV.25-look]` La animación pasa de un fade escalonado con tokens de duración a un "pop"
   * único de `.18s ease`, calcado del `verificador.html` original (`@keyframes pop`) — es la
   * excepción aprobada a DESIGN.md §Motion, no un olvido, así que la escala de duración ya NO
   * se vigila acá. Lo que SÍ sigue siendo el mismo invariante de `[TDA.6]`: la tarjeta es el
   * MISMO nodo del DOM entre escaneos, así que sin alternar el `animation-name` entre DOS
   * keyframes idénticos, la entrada corre una sola vez por turno.
   */
  it('el mecanismo de reinicio sigue vivo: dos keyframes + la clase que alterna, sólo transform/opacity', () => {
    expect(PAGE).toMatch(/@keyframes vfPopA/);
    expect(PAGE).toMatch(/@keyframes vfPopB/);
    expect(PAGE).toMatch(/\[class\.is-pase-b\]="pase\(\) % 2 === 1"/);

    // Los keyframes de esta pantalla sólo mueven transform/opacity: nada de width/height/
    // margin/padding/box-shadow, que hacen reflow (DESIGN.md §Motion — esto SÍ sigue rigiendo).
    const kfs = [...PAGE.matchAll(/@keyframes\s+vfPop[A-Za-z]+\s*\{([^@]*?)\}\s*\n/g)];
    expect(kfs.length).toBeGreaterThanOrEqual(2); // piso: si el regex deja de casar, no se pone verde en vacío
    for (const kf of kfs) {
      const props = [...kf[1].matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect(props.length).toBeGreaterThan(0);
      for (const p of props) expect(['opacity', 'transform']).toContain(p);
    }

    // Nada de librería de animación en esta pantalla (§U las nombra: anime.js/framer no entran).
    expect(PAGE).not.toMatch(/from 'gsap'|import\('gsap'\)|animejs|from 'motion'/);
  });

  /**
   * `[TDA.6]` El count-up: PERMITIDO en el ahorro, PROHIBIDO en los precios.
   *
   * Esta aserción decía `not.toMatch(/appCountUp|CountUpDirective/)` — prohibido en toda la
   * pantalla. El motivo escrito era bueno («en un mostrador el precio tiene que ser legible
   * de inmediato») pero la regla era más ancha que su motivo: aplica a las cifras que se le
   * leen en voz alta a una clienta, no al ahorro, que es la invitación.
   *
   * Lo que se afirma ahora es la distinción, no la ausencia: si alguien le pone count-up al
   * precio unitario o al de mayoreo, esto se pone rojo.
   */
  it('el count-up sólo toca el ahorro, nunca un precio', () => {
    // Está, y usa la directiva COMPARTIDA (no una copia local).
    expect(PAGE).toMatch(/\[appCountUp\]="t\.ahorro_por_unidad"/);
    expect(PAGE).toMatch(/from '\.\.\/\.\.\/\.\.\/shared\/directives\/count-up\.directive'/);
    // Con centavos: los otros formatos de dinero de la directiva redondean, y $25.77 saldría
    // $26 — otro número que el de la fuente.
    expect(PAGE).toMatch(/countUpFormat="money2"/);
    expect(DIRECTIVA).toMatch(/case 'money2'/);
    expect(DIRECTIVA).toMatch(/minimumFractionDigits:\s*2/);
    // Live: sin esto la directiva anima UNA vez en la vida del nodo y el 2º escaneo del turno
    // no contaría (la tarjeta no se recrea).
    expect(PAGE).toMatch(/\[appCountUpLive\]="true"/);

    // Y la línea que no se cruza: ninguna cifra de PRECIO se anima por dentro.
    const enHero = /class="vf-precio"[^>]*appCountUp|appCountUp[^>]*class="vf-precio"/;
    const enMayoreo = /class="vf-may-monto"[^>]*appCountUp|appCountUp[^>]*class="vf-may-monto"/;
    expect(PAGE).not.toMatch(enHero);
    expect(PAGE).not.toMatch(enMayoreo);
    // Los dos precios siguen siendo interpolación directa: visibles en el primer fotograma.
    // [VAC.U12] El hero separa el "$" (`.vf-peso`) y los centavos (`.vf-cent`) del entero grande,
    // y las dos partes salen de `precioPartes()` — sigue siendo interpolación directa, no una
    // directiva de conteo.
    expect(PAGE).toMatch(/class="vf-precio"><span class="vf-peso">\$<\/span>\{\{ precioPartes\(\)\.entero \}\}/);
    expect(PAGE).toMatch(/<span class="vf-cent">.*\{\{ precioPartes\(\)\.centavos \}\}<\/span>/);
    // El mayoreo y las otras unidades parten su precio igual que el principal (entero grande,
    // centavos chicos): una sola funcion, `partesPrecio`, para los tres.
    expect(PAGE).toMatch(/class="vf-may-monto"><span class="vf-peso">\$<\/span>\{\{ pm\.entero \}\}/);
    expect(PAGE).toMatch(/class="vf-u-precio"><span class="vf-peso">\$<\/span>\{\{ pu\.entero \}\}/);
    expect(PAGE).toMatch(/@let pm = partes\(t\.precio_con_iva\)/);
    expect(PAGE).toMatch(/@let pu = partes\(u\.precio_con_iva\)/);
  });

  /**
   * `[TDA.7]` RETIRO LA MITAD DE ESTA COMPUERTA QUE ERA MI OPINIÓN.
   *
   * Afirmaba `hero.max > may.max` y `hero.min > may.min`: el precio unitario tenía que ser
   * SIEMPRE la cifra más grande. Se apoyaba en §O.3 —*"el TOTAL y las acciones de cobro dominan
   * sobre cualquier otra métrica"*— y esa cita **no aplica acá**: esta pantalla no tiene TOTAL,
   * es una consulta de precio, no un carrito. O sea que la regla no contestaba la pregunta y el
   * test la estaba contestando por su cuenta.
   *
   * El costo era real: 0Sistemas pidió énfasis en el mayoreo, y este candado hacía **fallar el
   * build** si alguien se lo daba. Un test que vuelve rojo lo que pide el negocio, con una cita
   * que no viene al caso, no es una compuerta: es una opinión con disfraz.
   *
   * Lo que SÍ protege del cobro mal se queda, y es lo de abajo: la condición ("llevando 3 o
   * más") nunca en letra chica, y la cifra grande es la de la unidad que se ESCANEÓ — que es la
   * regla que dictó 0Sistemas y la que de verdad cierra el hueco, porque quien lleva una pieza
   * ve en grande el precio de la pieza.
   */
  it('la condición no se susurra, y los clamp respetan el techo de zoom', () => {
    const clampDe = (clase: string) => {
      const bloque = tramoDe(PAGE, `.${clase} {`);
      const m = bloque.match(/font-size:\s*clamp\(([^)]+)\)/);
      expect(m).not.toBeNull();
      const partes = m![1].split(',').map((s) => s.trim());
      return { min: parseFloat(partes[0]), max: parseFloat(partes[2]) };
    };
    // Regla de clamp de DESIGN.md 9: el máximo no puede pasar 2.5x el mínimo (revienta el zoom
    // al 200 %, WCAG 1.4.4). Esta sí es una regla del sistema, no un criterio mío.
    for (const clase of ['vf-precio', 'vf-may-monto']) {
      const c = clampDe(clase);
      expect(c.max / c.min).toBeLessThanOrEqual(2.5);
    }

    // La condición viaja a un tamaño igual o mayor que la letra chica del monto (.vf-may-cu),
    // no por debajo: si el monto de mayoreo crece y la condición se susurra, alguien que lleva
    // UNA pieza lee el precio de tres.
    //
    // [CV.25-look] decía "ya no hay token --fs-* acá (paleta cruda del clon)" y medía SOLO el
    // px literal. Eso era cierto cuando se escribió y dejó de serlo: el barrido [DS.6] tokenizó
    // las 12 reglas de font-size del clon. La sustitución fue EXACTA y verificada contra la
    // escala (14px -> --fs-body, 13px -> --fs-sm, 18px -> --fs-lg, 11px -> --fs-micro), o sea
    // que la pantalla NO cambió de tamaño.
    //
    // ⛔ Pero el test medía la FORMA, no el VALOR, y eso lo rompía de las dos maneras: se caía
    //    ante una tokenización que no rompe nada, y —peor— se quedaba MUDO el día que el valor
    //    sí cambiara, porque pxDe devolvía 0 para los dos y "0 >= 0" pasa en verde. Un test que
    //    afirma una desigualdad entre dos ceros no está midiendo nada.
    //
    // Ahora resuelve el token contra la escala REAL (tokens.css), no contra una copia a mano
    // acá: dos definiciones de la misma escala divergen, y la que se olvide es la que va a
    // dejar pasar el error.
    const ESCALA = readFileSync(
      join(__dirname, '..', '..', '..', '..', '..', '..', 'libs', 'design-tokens', 'tokens.css'), 'utf8');
    // La escala se lee ENTERA de una vez, con un literal de regex y no con `new RegExp(...)`:
    // el patrón armado por concatenación obliga a escribir los escapes a mano ('\\s', '\\d') y
    // basta que uno se pierda para que el patrón quede válido pero MUDO -- deja de matchear y
    // devuelve 0, que acá se lee igual que "no hay valor". Ya pasó en esta misma sesión.
    const ESCALA_PX = new Map<string, number>();
    for (const m of ESCALA.matchAll(/--([a-z0-9-]+):\s*([\d.]+)(rem|px)\s*;/g)) {
      ESCALA_PX.set(m[1], m[3] === 'rem' ? parseFloat(m[2]) * 16 : parseFloat(m[2]));
    }
    const pxDeToken = (nombre: string): number => ESCALA_PX.get(nombre) ?? 0;
    const bloque = (clase: string) => {
      const ini = posicionDe(PAGE, `.${clase} {`);
      return PAGE.slice(ini, ini + 220);
    };
    const pxDe = (bloqueCss: string): number => {
      const lit = bloqueCss.match(/font-size:\s*([\d.]+)px/);
      if (lit) return parseFloat(lit[1]);
      const tok = bloqueCss.match(/font-size:\s*var\(--([a-z0-9-]+)/);
      return tok ? pxDeToken(tok[1]) : 0;
    };
    const condPx = pxDe(bloque('vf-may-cond'));
    const cuPx = pxDe(bloque('vf-may-cu'));
    // Las dos tienen que RESOLVERSE: un 0 acá significa "no pude medir", y de ese lado la
    // desigualdad de abajo se vuelve vacua. Es la diferencia entre no-hay-problema y no-medí.
    expect(condPx).toBeGreaterThan(0);
    expect(cuPx).toBeGreaterThan(0);
    expect(condPx).toBeGreaterThanOrEqual(cuPx);
  });

  /**
   * `[TDA.7]` La jerarquía la decide el CÓDIGO DE BARRAS que se leyó.
   *
   * El comportamiento se prueba renderizando, en `tienda-verificador.component.spec.ts`. Acá se
   * afirma lo que un test de render no ve: que la decisión reusa el mecanismo de `[TDA.3]`
   * (`unidadHero`) en vez de inventar una segunda resolución de unidad, y que el escalón que no
   * corresponde se ATENÚA en vez de competir.
   */
  it('el escalón destacado sale de la unidad escaneada, reusando unidadHero', () => {
    expect(PAGE).toMatch(/mayoreoConFoco = computed/);
    expect(PAGE).toMatch(/this\.unidadHero\(\)\?\.u === this\.unidadBase\(\)/);
    // El backend dice a qué unidad pertenece cada escalón; la pantalla sólo compara.
    expect(PAGE).toMatch(/\(t\.aplica_a \?\? 'base'\) === quiere/);
    // Y el que no está en foco pierde tamaño: su monto puede estar en otra unidad que el hero.
    expect(PAGE).toMatch(/\.vf-may-row:not\(\.is-foco\) \.vf-may-monto/);
  });

  /**
   * `[TDA.7]` La compuerta on-view no puede decidir si el número es correcto.
   *
   * La directiva compartida escribía `0` y esperaba al `IntersectionObserver`: si la pastilla no
   * llegaba a estar en viewport, el ahorro se quedaba en **`$0.00`** — y `prefers-reduced-motion`
   * no rescataba, porque la compuerta de visibilidad corre antes que la del movimiento. Es
   * dibujar un cero por no haber podido medir, lo que ADR-056 prohíbe por nombre.
   */
  it('el count-up no gatea la CORRECTEZA del importe en la intersección', () => {
    // En modo live (dato autoritativo) no se espera intersección.
    // [PGP.15] La directiva ganó `countUpOff` (apaga la animación) delante; la regla es la misma.
    expect(DIRECTIVA).toMatch(/if \((?:this\.countUpOff \|\| )?this\.appCountUpLive \|\| typeof IntersectionObserver === 'undefined'\)/);
    // Y `maybeStart` ya no exige el observador, que era lo que congelaba el valor inicial.
    expect(DIRECTIVA).not.toMatch(/if \(this\.done \|\| !this\.visible \|\| !this\.io\) return;/);
    expect(DIRECTIVA).toMatch(/if \(this\.done \|\| !this\.visible\) return;/);
  });

  /**
   * `[TDA.7]` La curva: `--ease-spring` está acotada por DESIGN.md §Motion a "sólo gestos
   * drag-to-dismiss". La defendí con "ya existe en tokens.css" — existir no es estar permitido.
   *
   * `[CV.25-look]` La entrada deja de usar `--ease-decelerate` de tokens.css: pasa a un `ease`
   * fijo de `.18s`, calcado literal del `verificador.html` original (excepción aprobada a
   * DESIGN.md §Motion). Lo que sigue prohibido, con o sin excepción, es la curva de GESTO
   * (`--ease-spring`) en una animación de entrada — esa prohibición no depende de qué surface
   * o paleta use la pantalla.
   */
  it('no reintroduce --ease-spring (acotada a gestos drag-to-dismiss) en la entrada', () => {
    expect(PAGE).not.toMatch(/--ease-spring/);
    expect(PAGE).toMatch(/animation:\s*var\(--vf-pop\)\s*\.18s\s+ease\s+both/);
  });
});
