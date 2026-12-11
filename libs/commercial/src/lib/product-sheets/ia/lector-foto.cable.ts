/**
 * `[NP.7.L.11d]` La frontera entre lo que la API puede compilar y lo que el normalizador sabe limpiar.
 *
 * El cable cambió el 2026-12-09 porque la forma anterior —`campos.<nombre> = {evidencia, valor, confianza}`,
 * 20 veces— la API la rechaza con `400: The compiled grammar is too large` (la medición, en
 * `lector-foto.schema.ts`). Ahora el modelo responde los valores PLANOS más una sola lista de evidencias,
 * y esta pieza rearma la forma que `normalizarLectura` ya sabía procesar. Así `LecturaFotoV1` —lo que se
 * guarda— no cambia, y la limpieza (listas cerradas, marcadores vacíos, 0 de relleno) sigue en un solo lugar.
 *
 * Es una función PURA: no valida ni decide si la lectura sirve. Lo único que «decide» es lo que el cable
 * dejó de decir explícitamente:
 *  - **Un campo sin entrada en `evidencias` queda con evidencia vacía**, que es exactamente lo que el cable
 *    viejo mandaba para un campo ausente. `normalizarLectura` lo convierte en `null` (regla 11).
 *  - **Un campo citado dos veces se queda con la PRIMERA cita**: repetir no agrega evidencia.
 *  - **La confianza que no viene, o que no es alta/media/baja, se deja como la mandó el modelo**: cerrarla
 *    es trabajo del normalizador, que ya la baja a `baja` ante la duda (NP.7.L.11b).
 *  - **La tabla nutrimental vuelve a sus nombres con unidad** (`grasas_trans_mg`, `sodio_mg`, …). Si el
 *    renglón llegó en otra unidad de masa, se convierte aquí (g ↔ mg) porque el nombre destino la fija; si
 *    llegó en una unidad que ese renglón no admite (kcal en un campo de masa), se descarta y queda `null`:
 *    un renglón que no se entiende no es un 0.
 *  - Un nutriente que no viene en la lista queda `null`: el papel no lo imprimió. Un `0` impreso SÍ llega
 *    como 0 y se respeta, que es la razón de que la nutrición admita 0 donde los demás campos no.
 */

/** Nombre del renglón en el cable → nombre en `LecturaFotoV1` y la unidad que ese nombre fija. */
const NUTRIENTE_A_CAMPO: Record<string, { campo: string; unidad: 'kcal' | 'g' | 'mg' }> = {
  kcal: { campo: 'kcal', unidad: 'kcal' },
  proteinas: { campo: 'proteinas_g', unidad: 'g' },
  grasas_totales: { campo: 'grasas_totales_g', unidad: 'g' },
  grasas_saturadas: { campo: 'grasas_saturadas_g', unidad: 'g' },
  grasas_trans: { campo: 'grasas_trans_mg', unidad: 'mg' },
  carbohidratos: { campo: 'carbohidratos_g', unidad: 'g' },
  azucares: { campo: 'azucares_g', unidad: 'g' },
  azucares_anadidos: { campo: 'azucares_anadidos_g', unidad: 'g' },
  fibra: { campo: 'fibra_g', unidad: 'g' },
  sodio: { campo: 'sodio_mg', unidad: 'mg' },
};

/** Los renglones de `LecturaFotoV1.nutricion`, en su orden, sin `base`. */
const RENGLONES_NUTRICION = Object.values(NUTRIENTE_A_CAMPO).map((n) => n.campo);

import { NOMBRES_CAMPOS } from './lectura-foto.contract';

type Obj = Record<string, unknown>;
const esObjeto = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const comoLista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Convierte entre g y mg cuando el nombre destino fija otra unidad. `null` si no se puede convertir. */
function aUnidad(valor: number, desde: unknown, hacia: 'kcal' | 'g' | 'mg'): number | null {
  const u = typeof desde === 'string' ? desde.trim().toLowerCase() : '';
  if (u === hacia) return valor;
  if (u === 'g' && hacia === 'mg') return valor * 1000;
  if (u === 'mg' && hacia === 'g') return valor / 1000;
  return null;
}

/**
 * Del cable nuevo a la forma que come `normalizarLectura`. Lo que no reconoce lo deja pasar tal cual:
 * decidir que una lectura no sirve es trabajo del normalizador, no de esta frontera.
 */
export function adaptarCableALecturaV1(bruto: unknown): unknown {
  if (!esObjeto(bruto) || !esObjeto(bruto['valores'])) return bruto;
  const valores = bruto['valores'] as Obj;

  // Primera cita por campo: repetir no agrega evidencia.
  const citas = new Map<string, { evidencia: unknown; confianza: unknown }>();
  for (const e of comoLista(bruto['evidencias'])) {
    if (!esObjeto(e)) continue;
    const campo = typeof e['campo'] === 'string' ? e['campo'] : '';
    if (!campo || citas.has(campo)) continue;
    citas.set(campo, { evidencia: e['cita'], confianza: e['confianza'] });
  }
  const conCita = (nombre: string, valor: unknown): Obj => {
    const c = citas.get(nombre);
    return { evidencia: c ? c.evidencia : '', valor, confianza: c ? c.confianza : 'baja' };
  };

  // La tabla nutrimental vuelve a sus nombres con unidad.
  const nutricion: Obj = { base: bruto['nutricion_base'] };
  for (const campo of RENGLONES_NUTRICION) nutricion[campo] = null;
  for (const r of comoLista(bruto['nutricion'])) {
    if (!esObjeto(r)) continue;
    const destino = NUTRIENTE_A_CAMPO[typeof r['nutriente'] === 'string' ? r['nutriente'] : ''];
    if (!destino) continue;
    const n = typeof r['cantidad'] === 'number' && Number.isFinite(r['cantidad']) ? r['cantidad'] : null;
    if (n === null) continue;
    const convertido = aUnidad(n, r['unidad'], destino.unidad);
    if (convertido !== null) nutricion[destino.campo] = convertido;
  }

  // Los 20 campos del contrato, en su orden. `nutricion` y `empaque` se rearman; los demás van directo.
  const campos: Obj = {};
  for (const nombre of NOMBRES_CAMPOS) {
    if (nombre === 'nutricion') campos[nombre] = conCita(nombre, nutricion);
    else if (nombre === 'empaque') {
      campos[nombre] = conCita(nombre, {
        tipo: valores['empaque_tipo'] ?? null,
        material: valores['empaque_material'] ?? null,
        colores: valores['empaque_colores'] ?? [],
      });
    } else campos[nombre] = conCita(nombre, valores[nombre]);
  }

  return {
    version: bruto['version'],
    persona_visible: bruto['persona_visible'],
    rostro_visible: bruto['rostro_visible'],
    legible: bruto['legible'],
    motivo_no_legible: bruto['motivo_no_legible'],
    texto_literal: bruto['texto_literal'],
    nivel_fisico: conCita('nivel_fisico', bruto['nivel_fisico']),
    campos,
  };
}
