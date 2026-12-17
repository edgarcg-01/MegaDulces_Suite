/**
 * `[UB.PL.26]` R3 — La lógica del editor del **plano libre en cuadros**, sin Angular y sin red.
 *
 * Todo lo que decide si un gesto se puede hacer vive en el dominio (`warehouse-plano.contract.ts`) y
 * el servidor lo vuelve a revisar con lo que hay en la base. Aquí sólo se traduce lo que hace la
 * persona —arrastrar, una tecla, deshacer— a los gestos que entiende la API, y se calcula qué parte
 * del plano se dibuja.
 */
import {
  PLANO_CUADROS_MAX,
  acomodarEnElPlano,
  correALoAncho,
  girarMueble,
  huellaDeCara,
  largoDeCara,
  miraGirada,
  moverMueble,
  racksDeLaCara,
  unirCaras,
  type CaraAcomodada,
  type CaraDelPlano,
  type Cuadro,
  type MiraHacia,
  type RacksPorPieza,
  type ResultadoDelPlano,
  type SoltarCara,
} from '@megadulces/contracts';

/** Cuadros vacíos que se dibujan más allá de lo ocupado, para tener dónde seguir poniendo. */
export const MARGEN_DEL_PLANO = 4;
/** Lo mínimo que se dibuja aunque el plano esté vacío: una tienda chica cabe sin crecer. */
export const PLANO_MINIMO = { filas: 16, columnas: 24 } as const;

/** El rectángulo que ocupa una cara en la rejilla de dibujo, en cuadros, empezando en 1. */
export interface Rect {
  fila: number;
  columna: number;
  filas: number;
  columnas: number;
}

const racksDe = (racks: RacksPorPieza, c: CaraDelPlano) => racks.get(c.fixture_id) ?? 0;

export function colocada(c: Pick<CaraDelPlano, 'fila' | 'columna' | 'mira'>): boolean {
  return c.fila != null && c.columna != null && c.mira != null;
}

/** Dónde se dibuja una cara, o `null` si está en la bandeja de sin lugar. */
export function rectDeCara(c: CaraDelPlano, racks: RacksPorPieza): Rect | null {
  if (!colocada(c)) return null;
  const largo = largoDeCara(c, racksDe(racks, c));
  const ancho = correALoAncho(c.mira as MiraHacia);
  return { fila: c.fila as number, columna: c.columna as number, filas: ancho ? 1 : largo, columnas: ancho ? largo : 1 };
}

/**
 * Cuánto plano se dibuja: lo ocupado más un margen, nunca menos que `PLANO_MINIMO` ni más que el
 * plano entero. El plano crece solo cuando una cara se acerca al borde: no hay botón de «agregar».
 */
export function ventanaDelPlano(caras: readonly CaraDelPlano[], racks: RacksPorPieza): { filas: number; columnas: number } {
  let filas = 0;
  let columnas = 0;
  for (const c of caras) {
    const r = rectDeCara(c, racks);
    if (!r) continue;
    filas = Math.max(filas, r.fila + r.filas - 1);
    columnas = Math.max(columnas, r.columna + r.columnas - 1);
  }
  return {
    filas: Math.min(PLANO_CUADROS_MAX, Math.max(PLANO_MINIMO.filas, filas + MARGEN_DEL_PLANO)),
    columnas: Math.min(PLANO_CUADROS_MAX, Math.max(PLANO_MINIMO.columnas, columnas + MARGEN_DEL_PLANO)),
  };
}

/**
 * El cuadro bajo el puntero, a partir de su posición dentro del plano (en píxeles, desde la esquina
 * de arriba a la izquierda) y del tamaño de un cuadro. Fuera del plano dibujado, `null`.
 */
export function cuadroBajo(x: number, y: number, cuadroPx: number, ventana: { filas: number; columnas: number }): Cuadro | null {
  if (!(cuadroPx > 0) || x < 0 || y < 0) return null;
  const columna = Math.floor(x / cuadroPx) + 1;
  const fila = Math.floor(y / cuadroPx) + 1;
  if (fila > ventana.filas || columna > ventana.columnas) return null;
  return { fila, columna };
}

/**
 * Soltar una cara con su primer cuadro en `cuadro`. Si no dice hacia dónde mira, conserva la que
 * tenía; una cara que viene de la bandeja nace mirando abajo, que es como se lee un pasillo.
 */
export function soltarEn(
  caras: readonly CaraDelPlano[],
  racks: RacksPorPieza,
  id: string,
  cuadro: Cuadro,
  mira?: MiraHacia,
): ResultadoDelPlano {
  const c = caras.find((x) => x.id === id);
  if (!c) return { ok: false, motivo: 'Esa cara no es de este plano.' };
  return acomodarEnElPlano(caras, racks, [{ id, fila: cuadro.fila, columna: cuadro.columna, mira: mira ?? c.mira ?? 'abajo' }]);
}

/** Lo que la persona apretó: la tecla y si venía con Shift. */
export interface Tecla {
  key: string;
  shift: boolean;
}

const PASO: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/**
 * El gesto de una tecla sobre la cara que se tiene en la mano: flechas mueven la cara un cuadro,
 * Shift + flechas el mueble entero; R gira la cara sobre su primer cuadro, Shift + R el mueble.
 * Devuelve `null` si la tecla no es del editor, para que el navegador haga lo suyo.
 */
export function gestoDeTecla(caras: readonly CaraDelPlano[], racks: RacksPorPieza, id: string, t: Tecla): ResultadoDelPlano | null {
  const c = caras.find((x) => x.id === id);
  if (!c) return null;
  const paso = PASO[t.key];
  const esGiro = t.key === 'r' || t.key === 'R';
  if (!paso && !esGiro) return null;
  // Una cara fuera del plano no tiene desde dónde dar un paso: la flecha la pone en el primer
  // cuadro libre, y de ahí se mueve. Así el teclado también saca caras de la bandeja.
  if (!colocada(c)) return paso ? primerCuadroLibre(caras, racks, id) : { ok: false, motivo: 'Primero ponla en el plano.' };
  if (paso) {
    if (t.shift) return moverMueble(caras, racks, id, paso[0], paso[1]);
    return acomodarEnElPlano(caras, racks, [{ id, fila: (c.fila as number) + paso[0], columna: (c.columna as number) + paso[1], mira: c.mira }]);
  }
  if (t.shift) return girarMueble(caras, racks, id);
  return acomodarEnElPlano(caras, racks, [{ id, fila: c.fila, columna: c.columna, mira: miraGirada(c.mira as MiraHacia) }]);
}

/**
 * Lo que se guarda para poder deshacer. Mover se deshace con los lugares de antes; partir, uniendo
 * los dos tramos; unir, partiendo otra vez en el mismo rack.
 */
export type Deshacer =
  | { tipo: 'mover'; gestos: SoltarCara[] }
  | { tipo: 'partir'; queda: string; nueva: string }
  | { tipo: 'unir'; queda: string; enRack: number };

/** Los gestos que regresan a su lugar las caras que un movimiento cambió. */
export function deshacerMover(antes: readonly CaraDelPlano[], cambios: readonly CaraAcomodada[]): Deshacer {
  return {
    tipo: 'mover',
    gestos: cambios.map((x) => {
      const a = antes.find((c) => c.id === x.id) as CaraDelPlano;
      return { id: x.id, fila: a.fila, columna: a.columna, mira: a.mira };
    }),
  };
}

/** Las caras de `despues` que no estaban en `antes`: la que nace al partir. */
export function laQueNacio(antes: readonly { id: string }[], despues: readonly { id: string }[]): string | null {
  const ya = new Set(antes.map((c) => c.id));
  return despues.find((c) => !ya.has(c.id))?.id ?? null;
}

/**
 * Para deshacer una unión: en qué rack empezaba el tramo que se retiró. Se calcula ANTES de unir,
 * con las dos caras como estaban.
 */
export function rackDondeSeUnio(a: CaraDelPlano, b: CaraDelPlano, racksDeLaPieza: number): number | null {
  const ra = racksDeLaCara(a, racksDeLaPieza);
  const rb = racksDeLaCara(b, racksDeLaPieza);
  if (!ra.length || !rb.length) return null;
  return ra[0] < rb[0] ? rb[0] : ra[0];
}

/**
 * Los tramos que se pueden unir **porque se tocan**: del mismo mueble, mirando al mismo lado, y el
 * segundo empieza en el cuadro que sigue al último del primero. La unión de dos tramos separados
 * la permite el dominio, pero el editor no la ofrece: quien acomoda ve dos piezas pegadas y entiende
 * que pueden ser una.
 */
export function tramosQueSeTocan(caras: readonly CaraDelPlano[], racks: RacksPorPieza): { a: string; b: string }[] {
  const puestas = caras.filter(colocada);
  const out: { a: string; b: string }[] = [];
  for (const a of puestas) {
    const ha = huellaDeCara(a, largoDeCara(a, racksDe(racks, a)));
    const ultimo = ha[ha.length - 1];
    const ancho = correALoAncho(a.mira as MiraHacia);
    const siguiente: Cuadro = ancho ? { fila: ultimo.fila, columna: ultimo.columna + 1 } : { fila: ultimo.fila + 1, columna: ultimo.columna };
    for (const b of puestas) {
      if (b.id === a.id || b.fixture_id !== a.fixture_id || b.mira !== a.mira) continue;
      if (b.fila !== siguiente.fila || b.columna !== siguiente.columna) continue;
      if (unirCaras(a, b, racksDe(racks, a)).ok) out.push({ a: a.id, b: b.id });
    }
  }
  return out;
}

/** La cara puesta en el primer cuadro donde cabe, recorriendo el plano visible fila por fila. */
export function primerCuadroLibre(caras: readonly CaraDelPlano[], racks: RacksPorPieza, id: string): ResultadoDelPlano {
  const v = ventanaDelPlano(caras, racks);
  for (let fila = 1; fila <= v.filas; fila++) {
    for (let columna = 1; columna <= v.columnas; columna++) {
      const r = soltarEn(caras, racks, id, { fila, columna });
      if (r.ok) return r;
    }
  }
  return { ok: false, motivo: 'No queda un cuadro libre donde quepa.' };
}

const PALABRA_MIRA: Record<MiraHacia, string> = { arriba: 'arriba', abajo: 'abajo', izquierda: 'a la izquierda', derecha: 'a la derecha' };

/** El lugar de una cara en palabras, para la línea de estado y el lector de pantalla. */
export function lugarEnPalabras(c: Pick<CaraDelPlano, 'fila' | 'columna' | 'mira'>): string {
  if (!colocada(c)) return 'fuera del plano';
  return `fila ${c.fila}, columna ${c.columna}, mira ${PALABRA_MIRA[c.mira as MiraHacia]}`;
}

/** Aplica localmente lo que el servidor ya aceptó, para redibujar sin esperar otra lectura. */
export function aplicarCambios<T extends CaraDelPlano>(caras: readonly T[], cambios: readonly CaraAcomodada[]): T[] {
  const porId = new Map(cambios.map((c) => [c.id, c]));
  return caras.map((c) => {
    const x = porId.get(c.id);
    return x ? { ...c, fila: x.fila, columna: x.columna, mira: x.mira } : c;
  });
}
