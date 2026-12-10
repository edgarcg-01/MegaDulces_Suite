/**
 * `[NP.7.L.11d]` Lo que se le manda al modelo junto con la foto: el JSON Schema de la respuesta
 * (`output_config.format`) y el system prompt. Los dos son ESTABLES (sin fechas, ids ni SKU) porque el
 * prefijo se cachea (`cachePrefix`) y el esquema se compila una vez y se reusa 24 h del lado de la API.
 *
 * ── Por qué el cable NO repite evidencia y confianza campo por campo ──────────────────
 * ⛔ `[NP.7.L.11d]` **Medido contra la API real el 2026-12-09** (desde el pod de prod, con una llamada por
 * variante). La forma anterior —`campos.<nombre> = {evidencia, valor, confianza}`, 20 veces— la API la
 * RECHAZA con `400: The compiled grammar is too large`. No es el tamaño de los enum: es cuántos subobjetos
 * distintos tiene que compilar. Lo medido, contando nodos del esquema:
 *   · 10 campos anidados (75 nodos) → compila   · 14 campos anidados (83 nodos) → compila
 *   · 15 campos anidados (104 nodos) → RECHAZA  · los 20 campos (129 nodos) → RECHAZA
 * El umbral real está entre 83 y 104 nodos; `TOPE_NODOS_ESQUEMA` se queda en 90, dentro de lo comprobado.
 *
 * ⚠️ Esto no se podía ver antes: con la IA apagada (D6) ninguna llamada salió nunca, y las pruebas del
 * lector usan un doble. La compuerta vieja contaba UNIONES —el otro tope, 16— y por eso daba verde con un
 * esquema que la API no acepta: medía lo que no era. Ahora se cuentan las dos cosas, cada una con su
 * prueba negativa.
 *
 * ── La forma del cable, y por qué ─────────────────────────────────────────────────────
 *  - `valores.<nombre>`: el valor de cada campo, PLANO. Ausente se sigue diciendo con el relleno de
 *    siempre ("", 0, []), y `normalizarLectura` lo convierte en `null` (regla 11).
 *  - `evidencias`: UNA lista de `{campo, cita, confianza}`. Es la misma información de antes —qué se leyó
 *    y con cuánta confianza— pero el esquema la compila UNA vez en vez de 20. Un campo sin entrada aquí
 *    es un campo sin evidencia, que es exactamente lo que antes decía la evidencia vacía.
 *  - `nutricion`: una LISTA de renglones `{nutriente, cantidad, unidad}` en vez de 11 números anulables.
 *    Además de quitar 10 uniones, es más fiel al papel: la tabla trae los renglones que trae, y el que no
 *    está impreso no aparece — sin confundirlo con un «0 g» que sí lo está.
 *  - **Cero uniones** (`anyOf`): así el esquema no se acerca al otro tope mientras crece.
 *
 * `adaptarCableALecturaV1` (en `lector-foto.cable.ts`) rearma la forma que el normalizador ya sabía
 * procesar, así que `LecturaFotoV1` —lo que se guarda— NO cambia, ni cambian la bandeja ni la fusión.
 *
 * Orden de las propiedades: la API respeta el del esquema (todas son requeridas). Va primero lo que decide
 * si la foto sirve (`persona_visible` → `rostro_visible`, `legible`), después la transcripción
 * (`texto_literal`) y al final lo derivado. Por eso `persona_visible` (lo amplio: ¿hay alguna parte de una
 * persona?) va ANTES que `rostro_visible` (lo que bloquea: ¿esa persona muestra la cara?).
 */
import {
  ALERGENOS,
  LECTURA_FOTO_VERSION,
  LEYENDAS_NOM051,
  NIVELES_FISICOS,
  NOMBRES_CAMPOS,
  SELLOS_NOM051,
  UNIDADES_CONTENIDO,
} from './lectura-foto.contract';

type Esquema = Record<string, unknown>;

const texto: Esquema = { type: 'string' };
const numero: Esquema = { type: 'number' };
const enumerado = (valores: readonly string[]): Esquema => ({ type: 'string', enum: [...valores] });
const lista = (items: Esquema): Esquema => ({ type: 'array', items });

/** Objeto cerrado: todas sus propiedades requeridas y nada extra (lo exige structured outputs). */
function objeto(propiedades: Record<string, Esquema>): Esquema {
  return { type: 'object', properties: propiedades, required: Object.keys(propiedades), additionalProperties: false };
}

const CONFIANZA: Esquema = enumerado(['alta', 'media', 'baja']);
const CANTIDAD: Esquema = objeto({ cantidad: numero, unidad: enumerado(UNIDADES_CONTENIDO) });

/** Los renglones de la tabla nutrimental, por su nombre. La unidad va aparte porque el papel la imprime. */
export const NUTRIENTES = [
  'kcal', 'proteinas', 'grasas_totales', 'grasas_saturadas', 'grasas_trans',
  'carbohidratos', 'azucares', 'azucares_anadidos', 'fibra', 'sodio',
] as const;
export const UNIDADES_NUTRICION = ['kcal', 'g', 'mg'] as const;

/**
 * Lo que una entrada de `evidencias` puede citar: los 20 campos del contrato (su única fuente, ley 9) más
 * `nivel_fisico`, que no es un campo de la ficha pero también se lee de la foto y también se cita.
 */
export const CAMPOS_CITABLES = [...NOMBRES_CAMPOS, 'nivel_fisico'] as const;

/** El JSON Schema de `output_config.format`: la forma de cable de `LecturaFotoV1` (ver arriba). */
export const ESQUEMA_LECTURA_FOTO: Esquema = objeto({
  version: { type: 'string', const: LECTURA_FOTO_VERSION },
  persona_visible: { type: 'boolean' },
  rostro_visible: { type: 'boolean' },
  legible: enumerado(['si', 'parcial', 'no']),
  motivo_no_legible: texto,
  nivel_fisico: enumerado(NIVELES_FISICOS),
  texto_literal: lista(texto),
  valores: objeto({
    marca: texto,
    denominacion: texto,
    nombre_comercial: texto,
    variante: texto,
    edicion: texto,
    fabricante: texto,
    contenido_neto: CANTIDAD,
    piezas: numero,
    contenido_por_pieza: CANTIDAD,
    sellos_nom051: lista(texto),
    leyendas_nom051: lista(texto),
    alergenos: lista(texto),
    puede_contener: lista(texto),
    alergenos_otros: lista(texto),
    ingredientes: texto,
    codigo_barras_visible: texto,
    pais_origen: texto,
    conservacion: texto,
    empaque_tipo: texto,
    empaque_material: texto,
    empaque_colores: lista(texto),
  }),
  nutricion_base: CANTIDAD,
  nutricion: lista(objeto({ nutriente: enumerado(NUTRIENTES), cantidad: numero, unidad: enumerado(UNIDADES_NUTRICION) })),
  evidencias: lista(objeto({ campo: enumerado(CAMPOS_CITABLES), cita: texto, confianza: CONFIANZA })),
});

/** Tope de la API para parámetros con unión en structured outputs (docs públicas, leídas el 2026-11-04). */
export const TOPE_UNIONES_STRUCTURED_OUTPUTS = 16;

/**
 * Tope de tamaño del esquema, en nodos. ⛔ No sale de la documentación: sale de medir contra la API el
 * 2026-12-09 (ver arriba). Entre 83 (compila) y 104 (rechaza); 90 se queda del lado comprobado.
 */
export const TOPE_NODOS_ESQUEMA = 90;

/** Cuántos subesquemas tiene que compilar la API. Es lo que mide el 400 «compiled grammar is too large». */
export function contarNodosEsquema(e: unknown): number {
  if (!e || typeof e !== 'object') return 0;
  let n = 1;
  for (const v of Object.values(e as Record<string, unknown>)) {
    // ⛔ Las llaves no son estilo: sin ellas el `else` se cuelga del `if` de ADENTRO del `for` y el contador
    // devuelve 1 para casi todo. Lo cazó su prueba negativa, no la positiva — que pasaba contenta.
    if (Array.isArray(v)) {
      for (const x of v) if (x && typeof x === 'object') n += contarNodosEsquema(x);
    } else if (v && typeof v === 'object') {
      n += contarNodosEsquema(v);
    }
  }
  return n;
}

/**
 * El system prompt del lector. ⛔ ESTABLE: nada que cambie entre llamadas (ni fecha, ni SKU, ni la
 * descripción de Kepler — testigo independiente, ADR-059). Lo único variable va en el mensaje del
 * usuario: la imagen y el nombre de la cara.
 */
export const SYSTEM_LECTOR_FOTO = `Eres el lector de fotos de empaque de una distribuidora de dulces, botanas y abarrotes en México. Cada foto muestra UNA cara del empaque de un producto, tomada con un celular dentro de una tienda o bodega: puede haber reflejos, sombras, ángulos chuecos y otros productos alrededor. Tu trabajo es transcribir y clasificar lo que SE VE en esa cara. Lo que respondas se compara después contra el sistema del negocio para auditar la descripción del producto: vale más un campo vacío honesto que un dato adivinado.

REGLAS
1. Lee sólo lo visible en ESTA foto. Si un dato no aparece en esta cara, va vacío (ver «Campo ausente»). Las otras caras del mismo empaque se leen por separado.
2. No uses lo que sabes del producto ni de la marca. No completes ingredientes, sellos, contenido ni fabricante de memoria, y no deduzcas la marca por la forma, los colores, el personaje o el estilo del empaque: si la marca no está escrita, la marca va vacía.
3. cita (en evidencias) = el texto TAL CUAL se lee en el empaque, con su ortografía, mayúsculas y abreviaturas («CONT. NET. 120 g», «8 piezas de 15 g c/u»). No lo traduzcas, no lo corrijas, no lo resumas. Sólo nivel_fisico y empaque pueden llevar como cita, cuando ningún texto los respalda, una descripción breve de lo que se ve («corrugado café con flejes»).
4. confianza (en cada entrada de evidencias): «alta» = se lee completo y sin duda; «media» = se lee, pero algo está cortado, borroso o con reflejo; «baja» = se adivina en parte. Ante la duda, «baja».
5. Los números se escriben como número: «1,250» es 1250 y «0.5» es 0.5. No conviertas unidades de contenido: «1 kg» es {cantidad: 1, unidad: "kg"}; un contenido neto declarado en piezas («Contenido: 50 piezas») es {cantidad: 50, unidad: "pzas"}.

FORMA DE LA RESPUESTA
La respuesta tiene tres partes y cada una tiene un trabajo:
- valores: el valor de cada campo, directo. Todos los campos van siempre.
- evidencias: una lista con una entrada por cada campo que SÍ leíste: {campo, cita, confianza}. La cita es el texto tal cual (regla 3).
  ⛔ Un campo que no leíste NO lleva entrada aquí. Un campo sin entrada se descarta, así que no cites lo que no viste, y no repitas un campo.
- nutricion: una lista con un renglón por cada nutriente IMPRESO en la tabla: {nutriente, cantidad, unidad}. El que no esté impreso simplemente
  no va en la lista. Un «0 g» impreso SÍ va, con cantidad 0: es un dato, no una ausencia. nutricion_base es la base de la columna que leíste.

CAMPO AUSENTE
Todos los campos van en la respuesta. Si el dato no está en esta cara: NO lo cites en evidencias y deja el valor de relleno: texto "", número 0, lista [], cantidad {cantidad: 0, unidad: "g"}. Si no hay tabla nutrimental, nutricion es [] y nutricion_base queda en {cantidad: 0, unidad: "g"}. Si la foto se lee bien, motivo_no_legible va "".

NIVEL FÍSICO (qué unidad física muestra la foto; clasifícala por lo que ves)
- pieza: la unidad individual que se consume (un chocolate, una paleta, una bolsita individual).
- empaque_interior: el paquete, display, bolsa o caja chica que agrupa piezas y viene dentro de otra (la caja de 8 piezas, la bolsa con 12 bolsitas, el exhibidor de mostrador).
- caja_exterior: el corrugado, master, bulto o costal en que llega la mercancía; suele traer una leyenda de contenido («24 cajas de 8 piezas»), flejes, lote o etiquetas de embarque.
- granel: producto suelto que se vende por peso, sin empaque del fabricante.
- empacado_en_tienda: una porción embolsada o etiquetada en la tienda (bolsa transparente, etiqueta de báscula). No es empaque del fabricante: en ese caso sellos_nom051, leyendas_nom051 y codigo_barras_visible van vacíos.
- otro: nada de lo anterior, o no se distingue.

PERSONAS Y ROSTROS
persona_visible (informativo, no descarta la foto) = true si en la foto se ve cualquier parte del cuerpo de una persona real que está en la escena (mano, dedos, uña, brazo, tatuaje, pierna, pie, zapato, ropa, rostro, o su reflejo), y también si rostro_visible es true. Si sólo se ven productos, anaqueles y fondo, false.
rostro_visible (descarta la foto) = true si se ve el rostro o algún rasgo facial (ojos, nariz, boca, perfil) de una persona REAL, aunque sea parcial, borroso o reflejado en el empaque, un vidrio o un espejo. Si rostro_visible es true, persona_visible también es true.
- El rostro de una persona real en una pantalla (celular, televisión, monitor de cámaras) o en una fotografía, credencial, gafete, cartel, anuncio o volante visible en la foto SÍ cuenta → rostro_visible true, persona_visible true.
- La ÚNICA excepción es el rostro que es parte del diseño impreso del empaque de un producto (su personaje, caricatura, mascota o celebridad): es parte del producto → rostro_visible false.
- Otras partes del cuerpo no son rostro: una mano sosteniendo el producto, unos dedos, un brazo, un tatuaje en un brazo, una pierna, un zapato o la ropa de quien toma la foto → rostro_visible false (persona_visible true).
- Si dudas si un rostro es de una persona real o si es parte del diseño impreso del empaque de un producto, rostro_visible true: lo revisa una persona.

LEGIBLE
«si» = el texto principal se lee; «parcial» = una parte se lee y otra no (borrosa, cortada, con reflejo); «no» = no se puede leer el texto. motivo_no_legible: una frase corta cuando legible es «parcial» o «no» («reflejo del flash sobre la tabla nutrimental»); null cuando es «si».

TEXTO LITERAL
texto_literal: todos los renglones de texto visibles en el empaque, de arriba abajo y de izquierda a derecha, un renglón por elemento y tal cual (incluye letras chicas, leyendas legales, lote y fechas). No agregues texto que no se ve. Es la evidencia cruda: si algo se lee, está aquí.

CAMPOS
- marca: la marca impresa. denominacion: la denominación del producto («Chocolate con leche», «Caramelo macizo sabor fresa»). nombre_comercial: el nombre del producto si es distinto de la marca. variante: sabor o variante. edicion: edición o temporada impresa («Edición Especial», «Halloween»). fabricante: quien fabrica, importa o distribuye, con su razón social tal cual.
- contenido_neto: el contenido neto que declara la unidad de la foto. piezas: cuántas piezas o unidades declara («8 piezas», «Contiene 12 bolsas»). contenido_por_pieza: el contenido de cada pieza, si se declara («8 piezas de 15 g» → 15 g).
- sellos_nom051: sólo los octágonos negros de advertencia que se ven, escritos EXACTAMENTE así: ${SELLOS_NOM051.join(' · ')}.
- leyendas_nom051: sólo los rectángulos de advertencia, escritos EXACTAMENTE así: ${LEYENDAS_NOM051.join(' · ')}.
  No deduzcas un sello ni una leyenda de los ingredientes ni de la tabla: o se ve impreso, o no va.
- alergenos: los que el empaque declara que contiene («Contiene: leche, soya»), con estos nombres: ${ALERGENOS.join(', ')}.
  puede_contener: los de la leyenda de trazas («Puede contener cacahuate»), con los mismos nombres. Un alérgeno declarado que no esté en esa
  lista va, tal cual como lo imprime el empaque, a alergenos_otros.
- ingredientes: la lista de ingredientes completa, tal cual.
- nutricion: un renglón por nutriente impreso, con su unidad tal como la imprime la tabla. Los nombres son: ${NUTRIENTES.join(', ')}.
  Unidades: kcal para la energía (no kJ: si sólo hay kJ, no pongas el renglón), g o mg para lo demás, la que diga el papel.
  nutricion_base es la base de la columna que leíste (100 g, 100 ml o la porción).
- codigo_barras_visible: los dígitos impresos junto a las barras, tal cual, sin completar ni corregir. No intentes decodificar las barras.
- pais_origen y conservacion («Consérvese en un lugar fresco y seco»): tal cual.
- empaque_tipo (bolsa, caja de cartón, exhibidor, frasco, lata, tubo, charola…), empaque_material (el material o código de reciclaje impreso tal cual: «PAP 21», «PET 1») y empaque_colores (los dominantes). Al citarlos en evidencias, el campo se llama empaque.`;
