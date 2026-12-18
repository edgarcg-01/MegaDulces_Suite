/**
 * `[UB.PL.26]` **El plano libre en cuadros.** Lo pidió Edgar el 2026-12-17: *«que todo se pueda
 * mover a toda posición, partir pasillos, poner cabeceras entre pasillos»*, y eligió esta forma
 * («plano libre en cuadros») sobre la rejilla mejorada.
 *
 * ── Qué cambia contra la rejilla de `[UB.PL.11]` ─────────────────────────────────────────────
 * En la rejilla, una celda era un mueble entero y el corredor era lo que quedaba entre dos
 * renglones: no se podía poner nada en medio de un corredor, ni arriba del renglón 1, ni partir un
 * pasillo. En el plano:
 *
 *  1. el piso es una cuadrícula de **cuadros**, y **un rack ocupa un cuadro**. Así el largo de cada
 *     cara sale de sus racks y nadie tiene que medir metros;
 *  2. una cara se coloca con su **primer cuadro** (`fila`, `columna`) y hacia dónde **mira**. Si
 *     mira arriba o abajo corre a lo ancho (sus racks de izquierda a derecha); si mira a un lado,
 *     corre a lo alto (de arriba abajo);
 *  3. el **corredor es el espacio vacío** entre muebles: lo que se pone ahí —una cabecera, una
 *     isla— se pone, sin inventar nada;
 *  4. en un cuadro puede haber varias caras, pero **nunca dos mirando al mismo lado**: es la misma
 *     física que la celda de antes, ahora cuadro por cuadro. Dos caras espalda con espalda en los
 *     mismos cuadros son un mueble entre dos pasillos.
 *
 * ⚠️ Lo que **todavía no** dice: el sentido de los racks a lo largo del mueble sigue la convención
 *    (izquierda a derecha, arriba abajo). Una tienda que numere al revés lo verá al revés hasta que
 *    se decida si se guarda el sentido.
 *
 * ⭐ Este archivo es sólo el dominio, sin efectos. La API lo usa en R2 y la pantalla en R3; hasta
 *    entonces el editor de la rejilla sigue igual.
 */

import {
  MIRAS,
  miraOpuesta,
  racksDeLaCara,
  type CaraAcomodada,
  type CeldaDeLaPlanta,
  type FixtureFace,
  type MiraHacia,
  type RacksDeCara,
  type SoltarCara,
  type WarehouseFixture,
} from './warehouse-fixtures.contract';
import type { LocationZone } from './warehouse-locations.contract';

/** El plano mide 120 × 120 cuadros. Mismo porqué que el tope de la rejilla: frenar un dedo trabado. */
export const PLANO_CUADROS_MAX = 120;

/** Hasta cuántas caras admite un mueble. Partir un anaquel de dos frentes en tres ya lleva seis. */
export const CARAS_POR_MUEBLE_MAX = 16;

/** Lo que el plano necesita saber de una cara. */
export type CaraDelPlano = Pick<FixtureFace, 'id' | 'fixture_id' | 'racks_modo' | 'rack_desde' | 'rack_hasta' | 'fila' | 'columna' | 'mira'>;

/** Cuántos racks tiene la pieza de cada cara: `fixture_id` → racks. */
export type RacksPorPieza = ReadonlyMap<string, number>;

/** Los racks de cada pieza, como los pide el plano. */
export function racksPorPieza(piezas: readonly Pick<WarehouseFixture, 'id' | 'racks'>[]): Map<string, number> {
  return new Map(piezas.map((p) => [p.id, Number(p.racks) || 0]));
}

// ── `[UB.PL.26]` R2: lo que viaja por la API ─────────────────────────────────────────────────

/** Cuántas caras puede mover un solo gesto. Un mueble partido en varios tramos cabe de sobra. */
export const GESTOS_POR_ACOMODO_MAX = 64;

/**
 * Soltar en el plano: una o varias caras, con su cuadro y hacia dónde miran. Mover o girar el
 * mueble entero se calcula en la pantalla con `moverMueble` / `girarMueble` y viaja aquí como sus
 * gestos; el servidor vuelve a revisar el plano entero con lo que hay en la base.
 */
export interface AcomodoPlanoBody {
  warehouse_id: string;
  zona: LocationZone;
  gestos: SoltarCara[];
}

/** Partir una cara: desde este rack en adelante pasa a ser una cara nueva del mismo mueble. */
export interface PartirCaraBody {
  en_rack: number;
}

/** Unir dos tramos del mismo mueble en una sola cara. */
export interface UnirCarasBody {
  cara_a: string;
  cara_b: string;
}

/** Lo que contestan los tres: cuántas caras cambiaron y todas las del plano, para redibujarlo. */
export interface PlanoResponse {
  movidas: number;
  caras: FixtureFace[];
}

export interface Cuadro {
  fila: number;
  columna: number;
}

export type ResultadoDelPlano =
  | { ok: true; cambios: CaraAcomodada[] }
  | { ok: false; motivo: string };

const enRango = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= PLANO_CUADROS_MAX;

/** Si la cara corre a lo ancho (mira arriba o abajo) o a lo alto (mira a un lado). */
export function correALoAncho(mira: MiraHacia): boolean {
  return mira === 'arriba' || mira === 'abajo';
}

/**
 * Cuántos cuadros ocupa una cara: **uno por rack**, y uno si no guarda nada (un refrigerador, una
 * caja: están en el piso aunque no tengan código).
 */
export function largoDeCara(cara: Pick<FixtureFace, 'racks_modo' | 'rack_desde' | 'rack_hasta'>, racksDeLaPieza: number): number {
  return Math.max(1, racksDeLaCara(cara, racksDeLaPieza).length);
}

/** Los cuadros que pisa una cara colocada, en el orden de sus racks. Vacío si no está colocada. */
export function huellaDeCara(cara: Pick<FixtureFace, 'fila' | 'columna' | 'mira'>, largo: number): Cuadro[] {
  if (cara.fila == null || cara.columna == null || cara.mira == null) return [];
  const ancho = correALoAncho(cara.mira);
  return Array.from({ length: largo }, (_, i) =>
    ancho ? { fila: cara.fila as number, columna: (cara.columna as number) + i } : { fila: (cara.fila as number) + i, columna: cara.columna as number },
  );
}

const llave = (c: Cuadro) => `${c.fila}:${c.columna}`;

function racksDe(racks: RacksPorPieza, cara: CaraDelPlano): number {
  return racks.get(cara.fixture_id) ?? 0;
}

function huella(racks: RacksPorPieza, cara: CaraDelPlano): Cuadro[] {
  return huellaDeCara(cara, largoDeCara(cara, racksDe(racks, cara)));
}

/** Quién pisa cada cuadro, y mirando hacia dónde. */
function ocupacion(caras: readonly CaraDelPlano[], racks: RacksPorPieza): Map<string, { id: string; mira: MiraHacia }[]> {
  const m = new Map<string, { id: string; mira: MiraHacia }[]>();
  for (const c of caras) {
    for (const q of huella(racks, c)) {
      const k = llave(q);
      const lista = m.get(k) ?? [];
      lista.push({ id: c.id, mira: c.mira as MiraHacia });
      m.set(k, lista);
    }
  }
  return m;
}

/**
 * Las reglas del plano sobre un conjunto de caras. Si se pasa `soloEstas`, sólo cuentan los choques
 * en que participa alguna de ellas: un plano que ya traía un defecto no le impide a nadie mover
 * OTRA cosa.
 */
export function revisarPlano(
  caras: readonly CaraDelPlano[],
  racks: RacksPorPieza,
  soloEstas?: ReadonlySet<string>,
): { ok: true } | { ok: false; motivo: string } {
  const importa = (id: string) => !soloEstas || soloEstas.has(id);
  for (const c of caras) {
    if (!importa(c.id) || c.fila == null) continue;
    const h = huella(racks, c);
    const fuera = h.find((q) => !enRango(q.fila) || !enRango(q.columna));
    if (fuera) {
      return { ok: false, motivo: `No cabe: el plano va del cuadro 1 al ${PLANO_CUADROS_MAX} en cada sentido, y esta cara llegaría al ${Math.max(fuera.fila, fuera.columna)}.` };
    }
  }
  for (const [, quienes] of ocupacion(caras, racks)) {
    for (let i = 0; i < quienes.length; i++) {
      for (let j = i + 1; j < quienes.length; j++) {
        const a = quienes[i];
        const b = quienes[j];
        if (a.mira === b.mira && (importa(a.id) || importa(b.id))) {
          return { ok: false, motivo: 'Ahí ya hay una cara mirando para ese lado: un mueble tiene un frente por lado.' };
        }
      }
    }
  }
  return { ok: true };
}

/**
 * `[UB.PL.26]` **Soltar en el plano.** Un arrastre puede mover varias caras a la vez —el mueble
 * entero, o un mueble girado— y se aplica **todo o nada**: o el plano queda bien con todos los
 * movimientos juntos, o no se mueve ninguna. Devuelve sólo lo que cambió, para que un gesto sea una
 * petición.
 */
export function acomodarEnElPlano(
  caras: readonly CaraDelPlano[],
  racks: RacksPorPieza,
  gestos: readonly SoltarCara[],
): ResultadoDelPlano {
  if (!gestos.length) return { ok: true, cambios: [] };
  const ids = new Set<string>();
  for (const g of gestos) {
    if (ids.has(g.id)) return { ok: false, motivo: 'Una misma cara no puede ir a dos lugares en el mismo movimiento.' };
    ids.add(g.id);
    if (!caras.some((c) => c.id === g.id)) return { ok: false, motivo: 'Esa cara no es de este plano.' };
    if (g.fila == null && g.columna == null) continue;
    if (!enRango(g.fila) || !enRango(g.columna)) {
      return { ok: false, motivo: `El plano va del cuadro 1 al ${PLANO_CUADROS_MAX} en cada sentido.` };
    }
    if (!g.mira || !MIRAS.includes(g.mira)) return { ok: false, motivo: 'Falta decir hacia qué lado mira la cara.' };
  }

  const porId = new Map(gestos.map((g) => [g.id, g]));
  const despues: CaraDelPlano[] = caras.map((c) => {
    const g = porId.get(c.id);
    if (!g) return c;
    return g.fila == null ? { ...c, fila: null, columna: null, mira: null } : { ...c, fila: g.fila, columna: g.columna, mira: g.mira };
  });

  const revision = revisarPlano(despues, racks, ids);
  if (!revision.ok) return revision;

  const cambios: CaraAcomodada[] = [];
  for (const c of despues) {
    if (!ids.has(c.id)) continue;
    const antes = caras.find((x) => x.id === c.id) as CaraDelPlano;
    if (antes.fila !== c.fila || antes.columna !== c.columna || antes.mira !== c.mira) {
      cambios.push({ id: c.id, fila: c.fila, columna: c.columna, mira: c.mira });
    }
  }
  return { ok: true, cambios };
}

/**
 * **El mueble de una cara**: ella y todas las que comparten algún cuadro con ella, una tras otra.
 * Un anaquel entre dos pasillos son dos caras espalda con espalda; una isla, hasta cuatro.
 * Es lo que se mueve junto cuando alguien arrastra «el mueble» y no una cara.
 */
export function elMuebleDe(caras: readonly CaraDelPlano[], racks: RacksPorPieza, id: string): string[] {
  const inicio = caras.find((c) => c.id === id);
  if (!inicio) return [];
  if (inicio.fila == null) return [id];
  const huellas = new Map(caras.filter((c) => c.fila != null).map((c) => [c.id, new Set(huella(racks, c).map(llave))]));
  const visto = new Set<string>([id]);
  const cola = [id];
  while (cola.length) {
    const actual = huellas.get(cola.shift() as string) as Set<string>;
    for (const [otro, suyos] of huellas) {
      if (visto.has(otro)) continue;
      for (const k of suyos) {
        if (actual.has(k)) {
          visto.add(otro);
          cola.push(otro);
          break;
        }
      }
    }
  }
  return caras.filter((c) => visto.has(c.id)).map((c) => c.id);
}

/** **Mover el mueble entero** tantos cuadros abajo y a la derecha (negativo: arriba, a la izquierda). */
export function moverMueble(caras: readonly CaraDelPlano[], racks: RacksPorPieza, id: string, filas: number, columnas: number): ResultadoDelPlano {
  if (!Number.isInteger(filas) || !Number.isInteger(columnas)) return { ok: false, motivo: 'Un mueble se mueve por cuadros enteros.' };
  const mueble = elMuebleDe(caras, racks, id);
  const colocadas = caras.filter((c) => mueble.includes(c.id) && c.fila != null);
  if (!colocadas.length) return { ok: false, motivo: 'Ese mueble no está en el plano todavía: primero se suelta en un lugar.' };
  return acomodarEnElPlano(
    caras,
    racks,
    colocadas.map((c) => ({ id: c.id, fila: (c.fila as number) + filas, columna: (c.columna as number) + columnas, mira: c.mira })),
  );
}

/** El lado que queda después de un cuarto de vuelta a la derecha. */
export function miraGirada(m: MiraHacia): MiraHacia {
  return MIRAS[(MIRAS.indexOf(m) + 1) % MIRAS.length];
}

/**
 * **Girar el mueble entero** un cuarto de vuelta a la derecha, sobre la esquina de arriba a la
 * izquierda del espacio que ocupa. Cada cara gira con él y pasa a mirar al lado siguiente.
 */
export function girarMueble(caras: readonly CaraDelPlano[], racks: RacksPorPieza, id: string): ResultadoDelPlano {
  const mueble = elMuebleDe(caras, racks, id);
  const colocadas = caras.filter((c) => mueble.includes(c.id) && c.fila != null);
  if (!colocadas.length) return { ok: false, motivo: 'Ese mueble no está en el plano todavía: primero se suelta en un lugar.' };
  const todos = colocadas.flatMap((c) => huella(racks, c));
  const f0 = Math.min(...todos.map((q) => q.fila));
  const c0 = Math.min(...todos.map((q) => q.columna));
  const alto = Math.max(...todos.map((q) => q.fila)) - f0 + 1;
  const gira = (q: Cuadro): Cuadro => ({ fila: f0 + (q.columna - c0), columna: c0 + (alto - 1) - (q.fila - f0) });
  return acomodarEnElPlano(
    caras,
    racks,
    colocadas.map((c) => {
      const nueva = huella(racks, c).map(gira);
      // El primer cuadro de la cara girada es su esquina de arriba a la izquierda: desde ahí corren
      // sus racks, como cualquier otra cara del plano.
      return {
        id: c.id,
        fila: Math.min(...nueva.map((q) => q.fila)),
        columna: Math.min(...nueva.map((q) => q.columna)),
        mira: miraGirada(c.mira as MiraHacia),
      };
    }),
  );
}

/** Una cara que queda enfrente, al otro lado del corredor, y en cuántos racks se enfrentan. */
export interface Enfrente {
  id: string;
  /** Cuántos cuadros de esta cara dan a esa otra. */
  racks: number;
  /** El ancho del corredor entre las dos, en cuadros. */
  corredor: number;
}

/**
 * `[UB.PL.26]` **Qué tiene enfrente una cara, leído del plano.** Desde cada uno de sus cuadros se
 * camina hacia donde mira, por el corredor vacío, hasta topar con el primer cuadro ocupado: si ahí
 * hay una cara mirando de regreso, ésa es la de enfrente. Si lo primero que se topa es la espalda
 * de un mueble, enfrente no hay nada que surtir.
 *
 * Puede haber varias (un pasillo partido tiene dos tramos enfrente): van de la que más racks
 * enfrenta a la que menos.
 */
export function queTieneEnfrenteEnElPlano(caras: readonly CaraDelPlano[], racks: RacksPorPieza, id: string): Enfrente[] {
  const c = caras.find((x) => x.id === id);
  if (!c || c.fila == null || c.mira == null) return [];
  const ocupado = ocupacion(caras, racks);
  const paso = { arriba: [-1, 0], abajo: [1, 0], izquierda: [0, -1], derecha: [0, 1] }[c.mira];
  const vuelta = miraOpuesta(c.mira);
  const cuenta = new Map<string, Enfrente>();
  for (const q of huella(racks, c)) {
    for (let d = 1; ; d++) {
      const f = q.fila + paso[0] * d;
      const k = q.columna + paso[1] * d;
      if (!enRango(f) || !enRango(k)) break;
      const aqui = ocupado.get(llave({ fila: f, columna: k }));
      if (!aqui) continue;
      const frente = aqui.find((o) => o.mira === vuelta && o.id !== id);
      if (frente) {
        const e = cuenta.get(frente.id) ?? { id: frente.id, racks: 0, corredor: d - 1 };
        e.racks += 1;
        e.corredor = Math.min(e.corredor, d - 1);
        cuenta.set(frente.id, e);
      }
      break;
    }
  }
  return [...cuenta.values()].sort((a, b) => b.racks - a.racks || a.corredor - b.corredor || a.id.localeCompare(b.id));
}

/**
 * `[UB.PL.24]` Qué tiene enfrente **un rack**, leído del plano. Antes el Mapa lo deducía del número
 * (el 01 enfrente del 02), y eso es falso en una cabecera, que tiene una sola cara, en un pasillo
 * partido o con algo en medio del corredor, y en un rack que no está en el plano.
 *
 *  - `fuera`: ninguna cara colocada de esa pieza lleva ese rack. No se sabe qué tiene enfrente.
 *  - `nada`: desde su cuadro, hacia donde mira, lo primero que se topa no es un frente que mire de
 *    regreso (la espalda de un mueble, o la orilla del plano).
 *  - `frente`: la cara de enfrente y el rack de esa cara que cae en el cuadro que se topó; `null` si
 *    ese cuadro de la cara no lleva rack (una pieza que no guarda nada).
 *
 * Es la caminata de `queTieneEnfrenteEnElPlano`, por un solo cuadro.
 */
export type EnfrenteDeUnRack =
  | { donde: 'fuera' }
  | { donde: 'nada' }
  | { donde: 'frente'; id: string; rack: number | null; corredor: number };

export function rackDeEnfrenteEnElPlano(
  caras: readonly CaraDelPlano[],
  racks: RacksPorPieza,
  fixtureId: string,
  rack: number,
): EnfrenteDeUnRack {
  for (const c of caras) {
    if (c.fixture_id !== fixtureId || c.fila == null || c.mira == null) continue;
    const i = racksDeLaCara(c, racksDe(racks, c)).indexOf(rack);
    if (i < 0) continue;
    const q = huella(racks, c)[i];
    const paso = { arriba: [-1, 0], abajo: [1, 0], izquierda: [0, -1], derecha: [0, 1] }[c.mira];
    const vuelta = miraOpuesta(c.mira);
    const ocupado = ocupacion(caras, racks);
    for (let d = 1; ; d++) {
      const f = q.fila + paso[0] * d;
      const k = q.columna + paso[1] * d;
      if (!enRango(f) || !enRango(k)) return { donde: 'nada' };
      const aqui = ocupado.get(llave({ fila: f, columna: k }));
      if (!aqui) continue;
      const frente = aqui.find((o) => o.mira === vuelta && o.id !== c.id);
      if (!frente) return { donde: 'nada' };
      const otra = caras.find((o) => o.id === frente.id) as CaraDelPlano;
      const j = huella(racks, otra).findIndex((x) => x.fila === f && x.columna === k);
      return { donde: 'frente', id: otra.id, rack: racksDeLaCara(otra, racksDe(racks, otra))[j] ?? null, corredor: d - 1 };
    }
  }
  return { donde: 'fuera' };
}

/** Las caras con las que comparte cuadros mirando al lado contrario: las del otro lado del mismo mueble. */
export function laOtraCaraEnElPlano(caras: readonly CaraDelPlano[], racks: RacksPorPieza, id: string): string[] {
  const c = caras.find((x) => x.id === id);
  if (!c || c.fila == null || c.mira == null) return [];
  const mios = new Set(huella(racks, c).map(llave));
  const vuelta = miraOpuesta(c.mira);
  return caras
    .filter((o) => o.id !== id && o.mira === vuelta && huella(racks, o).some((q) => mios.has(llave(q))))
    .map((o) => o.id);
}

// ── Partir y unir un pasillo ─────────────────────────────────────────────────────────────────

/** Lo que una cara lleva: su modo y, si es un tramo, sus extremos. */
export interface RacksDeUnaCara {
  racks_modo: RacksDeCara;
  rack_desde: number | null;
  rack_hasta: number | null;
}

/** El modo con extremos, o sin ellos si el tramo es la corrida entera de ese modo. */
function tramo(modo: 'nones' | 'pares' | 'todos', racks: number[], racksDeLaPieza: number): RacksDeUnaCara {
  const entera = racksDeLaCara({ racks_modo: modo, rack_desde: null, rack_hasta: null }, racksDeLaPieza);
  if (racks.length === entera.length && racks.every((r, i) => r === entera[i])) return { racks_modo: modo, rack_desde: null, rack_hasta: null };
  const desde = racks[0];
  const hasta = racks[racks.length - 1];
  // Un tramo de «todos» se llama `rango`: `todos` con extremos sería otra forma de decir lo mismo.
  return { racks_modo: modo === 'todos' ? 'rango' : modo, rack_desde: desde, rack_hasta: hasta };
}

/** La familia de un modo: `rango` es un tramo de `todos`. */
function familia(modo: RacksDeCara): 'nones' | 'pares' | 'todos' | null {
  if (modo === 'nones' || modo === 'pares') return modo;
  if (modo === 'todos' || modo === 'rango') return 'todos';
  return null;
}

export type Particion =
  | { ok: true; queda: RacksDeUnaCara; nueva: RacksDeUnaCara & Pick<FixtureFace, 'fila' | 'columna' | 'mira'> }
  | { ok: false; motivo: string };

/**
 * `[UB.PL.26]` **Partir un pasillo**: la cara se corta en el rack que se dice, y desde ese rack en
 * adelante pasa a ser una cara nueva del mismo mueble. Si estaba en el plano, la nueva queda
 * **exactamente donde ya estaban esos racks** —partir no mueve nada— y desde ahí cada tramo se
 * arrastra por su lado.
 */
export function partirCara(cara: CaraDelPlano, racksDeLaPieza: number, enRack: number): Particion {
  const fam = familia(cara.racks_modo);
  if (!fam) return { ok: false, motivo: 'Una cara que no guarda nada no tiene racks por dónde partirse.' };
  const racks = racksDeLaCara(cara, racksDeLaPieza);
  if (!racks.includes(enRack)) return { ok: false, motivo: `El rack ${String(enRack).padStart(2, '0')} no es de esta cara.` };
  if (enRack === racks[0]) return { ok: false, motivo: 'Se parte en un rack de en medio: el primero dejaría un tramo vacío.' };
  const antes = racks.filter((r) => r < enRack);
  const despues = racks.filter((r) => r >= enRack);
  const colocada = cara.fila != null && cara.columna != null && cara.mira != null;
  const lugar = colocada
    ? correALoAncho(cara.mira as MiraHacia)
      ? { fila: cara.fila, columna: (cara.columna as number) + antes.length, mira: cara.mira }
      : { fila: (cara.fila as number) + antes.length, columna: cara.columna, mira: cara.mira }
    : { fila: null, columna: null, mira: null };
  return { ok: true, queda: tramo(fam, antes, racksDeLaPieza), nueva: { ...tramo(fam, despues, racksDeLaPieza), ...lugar } };
}

export type Union =
  | { ok: true; queda: string; retira: string; racks: RacksDeUnaCara }
  | { ok: false; motivo: string };

/**
 * `[UB.PL.26]` **Unir dos tramos** de vuelta en una cara. Sólo si son del mismo mueble, del mismo
 * modo y seguidos (sin un rack de en medio que no sea de ninguna). Se queda la cara del tramo que
 * empieza antes, en su lugar; la otra se retira.
 */
export function unirCaras(a: CaraDelPlano, b: CaraDelPlano, racksDeLaPieza: number): Union {
  if (a.id === b.id) return { ok: false, motivo: 'Una cara no se une consigo misma.' };
  if (a.fixture_id !== b.fixture_id) return { ok: false, motivo: 'Sólo se unen tramos del mismo mueble.' };
  const fam = familia(a.racks_modo);
  if (!fam || fam !== familia(b.racks_modo)) return { ok: false, motivo: 'Sólo se unen tramos del mismo tipo: nones con nones, pares con pares.' };
  const ra = racksDeLaCara(a, racksDeLaPieza);
  const rb = racksDeLaCara(b, racksDeLaPieza);
  if (!ra.length || !rb.length) return { ok: false, motivo: 'Uno de los dos tramos no tiene racks.' };
  if (ra.some((r) => rb.includes(r))) return { ok: false, motivo: 'Los dos tramos comparten racks: un rack va en una sola cara.' };
  const juntos = [...ra, ...rb].sort((x, y) => x - y);
  const seguidos = racksDeLaCara({ racks_modo: fam, rack_desde: null, rack_hasta: null }, racksDeLaPieza).filter(
    (r) => r >= juntos[0] && r <= juntos[juntos.length - 1],
  );
  if (seguidos.length !== juntos.length) return { ok: false, motivo: 'Entre los dos tramos hay racks que no son de ninguno: no están seguidos.' };
  const [primera, segunda] = ra[0] < rb[0] ? [a, b] : [b, a];
  return { ok: true, queda: primera.id, retira: segunda.id, racks: tramo(fam, juntos, racksDeLaPieza) };
}

// ── De la rejilla al plano ───────────────────────────────────────────────────────────────────

/**
 * `[UB.PL.26]` **Pasar un croquis de la rejilla al plano sin cambiar lo que dice.** En la rejilla un
 * renglón era una fila de muebles con un corredor debajo; aquí cada renglón se vuelve tan alto como
 * su cara más alta, con un cuadro de corredor entre renglón y renglón, y cada columna tan ancha
 * como su cara más ancha, con un cuadro de paso entre columna y columna. Así lo que estaba enfrente
 * sigue enfrente y lo que estaba espalda con espalda sigue siendo el mismo mueble.
 *
 * Se usa una vez, cuando la pantalla cambie al plano (R3). No adivina nada: si algo no cabe, lo dice.
 */
export function deLaRejillaAlPlano(caras: readonly CaraDelPlano[], racks: RacksPorPieza): ResultadoDelPlano {
  const puestas = caras.filter((c) => c.fila != null && c.columna != null && c.mira != null);
  if (!puestas.length) return { ok: true, cambios: [] };
  const filas = Math.max(...puestas.map((c) => c.fila as number));
  const columnas = Math.max(...puestas.map((c) => c.columna as number));
  const alto = Array.from({ length: filas + 1 }, () => 1);
  const ancho = Array.from({ length: columnas + 1 }, () => 1);
  for (const c of puestas) {
    const largo = largoDeCara(c, racksDe(racks, c));
    if (correALoAncho(c.mira as MiraHacia)) ancho[c.columna as number] = Math.max(ancho[c.columna as number], largo);
    else alto[c.fila as number] = Math.max(alto[c.fila as number], largo);
  }
  const inicioFila = (f: number) => 1 + alto.slice(1, f).reduce((s, h) => s + h + 1, 0);
  const inicioColumna = (k: number) => 1 + ancho.slice(1, k).reduce((s, w) => s + w + 1, 0);
  const gestos: SoltarCara[] = puestas.map((c) => ({
    id: c.id,
    fila: inicioFila(c.fila as number),
    columna: inicioColumna(c.columna as number),
    mira: c.mira,
  }));
  // Se revisa contra el plano YA convertido entero, no cara por cara: a medio camino las caras
  // viejas y las nuevas se pisarían sin que eso diga nada.
  const despues = caras.map((c) => {
    const g = gestos.find((x) => x.id === c.id);
    return g ? { ...c, fila: g.fila, columna: g.columna, mira: g.mira } : c;
  });
  const revision = revisarPlano(despues, racks);
  if (!revision.ok) return revision;
  return {
    ok: true,
    cambios: gestos
      .filter((g) => {
        const antes = caras.find((c) => c.id === g.id) as CaraDelPlano;
        return antes.fila !== g.fila || antes.columna !== g.columna;
      })
      .map((g) => ({ id: g.id, fila: g.fila, columna: g.columna, mira: g.mira })),
  };
}

/**
 * `[UB.PL.26]` R3 — **La planta para dibujar el croquis de consulta**: sólo los renglones y lugares
 * que tienen alguna cara, en orden. El croquis del Mapa dibuja por vecindad (qué va arriba de qué),
 * no a escala, así que el aire del plano entre dos muebles no se dibuja.
 *
 * ⛔ No usar `plantaDeCaras` para esto: recorre todos los renglones por todos los lugares hasta la
 * última cara, con lo que una sola cara al fondo del plano (120 × 120) arma 14,400 celdas en cada
 * redibujo. Y como sus renglones vacíos quedan entre dos muebles, «el renglón de arriba» deja de ser
 * el mueble de arriba y el corredor pierde la letra que lo nombra.
 */
export function plantaOcupada(caras: readonly FixtureFace[]): CeldaDeLaPlanta[][] {
  const porFila = new Map<number, Map<number, FixtureFace[]>>();
  for (const c of caras) {
    if (c.fila == null || c.columna == null || c.mira == null) continue;
    const fila = porFila.get(c.fila) ?? new Map<number, FixtureFace[]>();
    fila.set(c.columna, [...(fila.get(c.columna) ?? []), c]);
    porFila.set(c.fila, fila);
  }
  return [...porFila.keys()]
    .sort((a, b) => a - b)
    .map((f) => {
      const lugares = porFila.get(f) as Map<number, FixtureFace[]>;
      return [...lugares.keys()]
        .sort((a, b) => a - b)
        .map((columna) => {
          const aqui = lugares.get(columna) as FixtureFace[];
          const porLado: Partial<Record<MiraHacia, FixtureFace>> = {};
          for (const c of aqui) porLado[c.mira as MiraHacia] = c;
          return { fila: f, columna, caras: porLado, cuantas: aqui.length };
        });
    });
}
