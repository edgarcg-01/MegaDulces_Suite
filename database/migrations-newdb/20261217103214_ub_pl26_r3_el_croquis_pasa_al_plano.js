'use strict';
/**
 * `[UB.PL.26]` R3 — **El croquis pasa de la rejilla al plano en cuadros.** Hasta aquí `fila` y
 * `columna` de una cara decían en qué CELDA de la rejilla estaba su mueble (un renglón por mueble, un
 * corredor fijo entre renglones). Desde R3 dicen su primer CUADRO en el plano libre, donde un rack
 * ocupa un cuadro y el corredor es el espacio vacío. Esta migración traduce las caras ya colocadas
 * con la MISMA regla que `deLaRejillaAlPlano` (libs/contracts/src/http/warehouse-plano.contract.ts),
 * y `warehouse-plano.migracion.spec.ts` compara las dos sobre los mismos planos.
 *
 * La regla: cada renglón de la rejilla pasa a medir lo que mide su cara más larga que corre a lo
 * alto (uno si todas corren a lo ancho), cada lugar lo que mide su cara más larga a lo ancho, y entre
 * dos renglones o dos lugares queda un cuadro libre: el corredor.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-17) ────────────────────────────────────────
 *  · 35 caras vivas; 6 colocadas, todas en Padre Hidalgo (zona T), renglones 1 a 4, lugar 1.
 *    Pasan a los renglones 1, 3, 5 y 7 y siguen en el lugar 1.
 *  · El croquis de consulta sólo usa el ORDEN de fila y columna, así que se dibuja igual.
 *
 * ⛔ Idempotente por marca, no por forma: un plano ya convertido no se distingue de una rejilla con
 * renglones vacíos, y convertirlo dos veces lo separaría otra vez. La marca es el comentario de la
 * columna `fila`: si ya dice que es del plano, no se toca nada.
 *
 * ⚠️ Sólo hace UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO y frena hasta que se
 *    aplique. Se aplica cuando el código de R3 ya está sellado, para que el croquis desplegado no
 *    rotule los corredores a medias más que unos minutos.
 *
 * @param { import("knex").Knex } knex
 */

const MARCA = '[UB.PL.26] primer cuadro de la cara en el plano libre en cuadros (un rack, un cuadro)';
const PLANO_CUADROS_MAX = 120;

/** Los racks que lleva una cara: la misma regla que `racksDeLaCara` del contrato. */
function racksDeLaCara(cara, racksDeLaPieza) {
  if (cara.racks_modo === 'ninguno') return [];
  const todos = Array.from({ length: Math.max(0, racksDeLaPieza) }, (_, i) => i + 1);
  const desde = cara.rack_desde == null ? null : Number(cara.rack_desde);
  const hasta = cara.rack_hasta == null ? null : Number(cara.rack_hasta);
  const enTramo = (r) => (desde == null || r >= desde) && (hasta == null || r <= hasta);
  if (cara.racks_modo === 'nones') return todos.filter((r) => r % 2 === 1 && enTramo(r));
  if (cara.racks_modo === 'pares') return todos.filter((r) => r % 2 === 0 && enTramo(r));
  if (cara.racks_modo === 'rango') {
    const d = desde ?? 1;
    const h = hasta ?? racksDeLaPieza;
    return todos.filter((r) => r >= d && r <= h);
  }
  return todos;
}

const correALoAncho = (mira) => mira === 'arriba' || mira === 'abajo';

/**
 * Las caras colocadas de UN almacén y UNA zona, de la rejilla al plano. Devuelve sólo las que
 * cambian: `{ id, fila, columna }`. `racks` es el número de racks de la pieza de cada cara.
 */
function deLaRejillaAlPlano(caras) {
  const puestas = caras.filter((c) => c.fila != null && c.columna != null && c.mira != null);
  if (!puestas.length) return [];
  const filas = Math.max(...puestas.map((c) => Number(c.fila)));
  const columnas = Math.max(...puestas.map((c) => Number(c.columna)));
  const alto = Array.from({ length: filas + 1 }, () => 1);
  const ancho = Array.from({ length: columnas + 1 }, () => 1);
  for (const c of puestas) {
    const largo = Math.max(1, racksDeLaCara(c, Number(c.racks) || 0).length);
    if (correALoAncho(c.mira)) ancho[c.columna] = Math.max(ancho[c.columna], largo);
    else alto[c.fila] = Math.max(alto[c.fila], largo);
  }
  const inicioFila = (f) => 1 + alto.slice(1, f).reduce((s, h) => s + h + 1, 0);
  const inicioColumna = (k) => 1 + ancho.slice(1, k).reduce((s, w) => s + w + 1, 0);
  return puestas
    .map((c) => ({ id: c.id, antes: [Number(c.fila), Number(c.columna)], fila: inicioFila(Number(c.fila)), columna: inicioColumna(Number(c.columna)) }))
    .filter((x) => x.antes[0] !== x.fila || x.antes[1] !== x.columna)
    .map(({ id, fila, columna }) => ({ id, fila, columna }));
}

async function yaEsDelPlano(knex) {
  const r = await knex.raw(`
    SELECT col_description('commercial.warehouse_fixture_faces'::regclass, a.attnum) AS d
      FROM pg_attribute a
     WHERE a.attrelid = 'commercial.warehouse_fixture_faces'::regclass AND a.attname = 'fila'`);
  return String(r.rows?.[0]?.d ?? '').startsWith('[UB.PL.26]');
}

async function carasColocadas(knex) {
  const r = await knex.raw(`
    SELECT c.id, c.warehouse_id, c.zona, c.racks_modo, c.rack_desde, c.rack_hasta, c.fila, c.columna, c.mira, f.racks
      FROM commercial.warehouse_fixture_faces c
      JOIN commercial.warehouse_fixtures f ON f.id = c.fixture_id
     WHERE c.deleted_at IS NULL AND c.fila IS NOT NULL
     ORDER BY c.warehouse_id, c.zona, c.fila, c.columna, c.id`);
  const grupos = new Map();
  for (const c of r.rows) {
    const k = `${c.warehouse_id}|${c.zona}`;
    grupos.set(k, [...(grupos.get(k) ?? []), c]);
  }
  return grupos;
}

/**
 * Escribe los lugares en dos pasadas, para que un lugar a medio cambiar no choque con el índice único.
 * La primera saca de la planta a las que se mueven —fila, columna y mira juntas, porque la base no
 * admite una cara a medio colocar— y la segunda las pone con la mira que ya tenían.
 */
async function escribir(knex, cambios) {
  if (!cambios.length) return;
  await knex('commercial.warehouse_fixture_faces').whereIn('id', cambios.map((c) => c.id)).update({ fila: null, columna: null, mira: null });
  for (const c of cambios) {
    await knex('commercial.warehouse_fixture_faces').where({ id: c.id }).update({ fila: c.fila, columna: c.columna, mira: c.mira });
  }
}

const conSuMira = (caras, cambios) => cambios.map((c) => ({ ...c, mira: caras.find((x) => x.id === c.id).mira }));

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (await yaEsDelPlano(knex)) {
    console.log('[UB.PL.26] R3 — el croquis ya estaba en el plano en cuadros: no se toca nada.');
    return;
  }
  const grupos = await carasColocadas(knex);
  let colocadas = 0;
  const todos = [];
  for (const caras of grupos.values()) {
    colocadas += caras.length;
    const cambios = deLaRejillaAlPlano(caras);
    const fuera = cambios.find((c) => c.fila > PLANO_CUADROS_MAX || c.columna > PLANO_CUADROS_MAX);
    if (fuera) throw new Error(`[UB.PL.26] R3 — una cara quedaría fuera del plano (${fuera.fila}, ${fuera.columna}): no se convierte nada.`);
    todos.push(...conSuMira(caras, cambios));
  }
  await escribir(knex, todos);
  await knex.raw(`COMMENT ON COLUMN commercial.warehouse_fixture_faces.fila IS '${MARCA}'`);

  // ── Testigos: lo escrito es lo calculado, y ninguna cara quedó sin lugar ──
  const despues = await carasColocadas(knex);
  let n = 0;
  for (const caras of despues.values()) n += caras.length;
  if (n !== colocadas) throw new Error(`[UB.PL.26] R3 — había ${colocadas} caras colocadas y quedaron ${n}.`);
  const porId = new Map([...despues.values()].flat().map((c) => [c.id, c]));
  for (const c of todos) {
    const d = porId.get(c.id);
    if (!d || Number(d.fila) !== c.fila || Number(d.columna) !== c.columna) throw new Error(`[UB.PL.26] R3 — la cara ${c.id} no quedó donde se calculó.`);
  }
  console.log(`[UB.PL.26] R3 OK — ${colocadas} cara(s) colocada(s); ${todos.length} cambian de lugar al pasar al plano en cuadros.`);
};

/**
 * De vuelta a la rejilla: cada cara queda en el renglón y el lugar que le toca por ORDEN (el primer
 * renglón con caras es el 1, el siguiente el 2…). Recién convertido, eso es exactamente lo que había;
 * si alguien ya acomodó en el plano, conserva qué va arriba de qué y a la izquierda de qué, que es lo
 * único que la rejilla sabe decir.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await yaEsDelPlano(knex))) return;
  const grupos = await carasColocadas(knex);
  const todos = [];
  for (const caras of grupos.values()) {
    const filas = [...new Set(caras.map((c) => Number(c.fila)))].sort((a, b) => a - b);
    const columnas = [...new Set(caras.map((c) => Number(c.columna)))].sort((a, b) => a - b);
    for (const c of caras) {
      const fila = filas.indexOf(Number(c.fila)) + 1;
      const columna = columnas.indexOf(Number(c.columna)) + 1;
      if (fila !== Number(c.fila) || columna !== Number(c.columna)) todos.push({ id: c.id, fila, columna, mira: c.mira });
    }
  }
  await escribir(knex, todos);
  await knex.raw(`COMMENT ON COLUMN commercial.warehouse_fixture_faces.fila IS NULL`);
  console.log(`[UB.PL.26] R3 down — ${todos.length} cara(s) vuelven a la rejilla.`);
};

exports.deLaRejillaAlPlano = deLaRejillaAlPlano;
