/**
 * `[UB.PL.3]`–`[UB.PL.5]` **La pieza del croquis**: el mueble real del almacén, con su forma y su
 * lugar. Es lo que permite que el catálogo describa la tienda que existe en vez de una rejilla.
 *
 * ── El problema que resuelve (Edgar, 2026-11-26) ────────────────────────────────────────────
 * La captura masiva sólo sabía generar el producto cartesiano `pasillos × racks × niveles`, así que
 * **todo lo que no era un pasillo tenía que robarse una letra de pasillo**. Medido ese día en Padre
 * Hidalgo: **60 de 315 ubicaciones (19 %)** eran cabeceras dadas de alta como «pasillos D a H», y
 * el mapa las dibujaba como pasillos porque eso decían los datos. El dibujo no mentía: el dato no
 * podía decir la verdad.
 *
 * ⭐ **El código de ubicación NO cambia de FORMA** (D1 del anexo): sigue siendo
 * `[TB][A-Z][01-99][nivel]` en 5 caracteres, con el mismo `normalizeBinCode` del escáner y el mismo
 * ancho de CODE128. Lo único que se movió es el tope del nivel, de 6 a 9 (`[UB.NV.1]`, 2026-11-26).
 * Lo que la pieza agrega vive **al lado** del código, igual que el frente par/non de `[UB.RF.18]`.
 *
 * ⭐ El croquis es **topológico, no a escala**: `fila` y `columna` dicen qué está junto a qué, no
 * cuántos metros mide. Una tienda se recorre por vecindad, no por coordenadas.
 */

import { LOCATION_LEVEL_MAX, LOCATION_RACK_MAX, type LocationCodeParts, type LocationZone } from './warehouse-locations.contract';

/** Lo que una pieza puede ser. Agregar una es agregar un renglón acá: no pide migración. */
export type FixtureKind = 'anaquel' | 'cabecera' | 'isla' | 'caja' | 'mostrador';

export interface FixtureShape {
  /** Cómo se llama en la pantalla, en palabras de la tienda. */
  label: string;
  /** Qué es, en una línea, para quien configura el croquis. */
  ayuda: string;
  /** Máximo de racks (posiciones a lo largo) que admite la pieza. */
  racksMax: number;
  /** Máximo de niveles (entrepaños) que admite. */
  nivelesMax: number;
  /**
   * Si la pieza tiene **dos frentes enfrentados** (`[UB.RF.18]`): un anaquel de pasillo sí — los
   * nones de un lado y los pares del otro. Una cabecera NO: es un mueble de una cara, y por eso
   * dibujarla con corredor en medio es dibujar algo que no existe.
   */
  dosFrentes: boolean;
  /** Si genera ubicaciones con código. Un mostrador puede estar en el croquis y no tener códigos. */
  generaCodigos: boolean;
}

export const FIXTURE_KINDS: Readonly<Record<FixtureKind, FixtureShape>> = {
  anaquel: {
    label: 'Anaquel de pasillo',
    ayuda: 'El mueble largo que forma un pasillo. Tiene dos frentes: los racks nones de un lado y los pares del otro.',
    racksMax: LOCATION_RACK_MAX,
    nivelesMax: LOCATION_LEVEL_MAX,
    dosFrentes: true,
    generaCodigos: true,
  },
  cabecera: {
    label: 'Cabecera',
    ayuda: 'La punta de un anaquel, donde va la exhibición. Es de una sola cara y suele tener pocos racks.',
    racksMax: 4,
    nivelesMax: LOCATION_LEVEL_MAX,
    dosFrentes: false,
    generaCodigos: true,
  },
  isla: {
    label: 'Isla',
    ayuda: 'Un mueble suelto en medio del piso, sin pasillo. Se rodea por los cuatro lados.',
    racksMax: 8,
    nivelesMax: LOCATION_LEVEL_MAX,
    dosFrentes: false,
    generaCodigos: true,
  },
  caja: {
    label: 'Caja',
    ayuda: 'El punto de cobro. Va en el croquis para ubicarse, y no guarda mercancía con código.',
    racksMax: 1,
    nivelesMax: 1,
    dosFrentes: false,
    generaCodigos: false,
  },
  mostrador: {
    label: 'Mostrador',
    ayuda: 'Atención o despacho. Va en el croquis como referencia; no guarda mercancía con código.',
    racksMax: 1,
    nivelesMax: 1,
    dosFrentes: false,
    generaCodigos: false,
  },
};

export interface WarehouseFixture {
  id: string;
  warehouse_id: string;
  zona: LocationZone;
  tipo: FixtureKind;
  /** La letra que la pieza usa en el código de sus ubicaciones; `null` si no genera códigos. */
  pasillo: string | null;
  racks: number;
  niveles: number;
  /** Dónde cae en el croquis. `null` mientras nadie la haya acomodado. */
  fila: number | null;
  columna: number | null;
  orden: number | null;
  label: string | null;
}

export type FixtureSpec = Pick<WarehouseFixture, 'zona' | 'tipo' | 'pasillo' | 'racks' | 'niveles'>;

/** Lo que la pantalla manda para agregar una pieza. */
export interface CrearPiezaBody extends FixtureSpec {
  warehouse_id: string;
  /**
   * `[UB.PL.20]` La llave del alta: un uuid que la pantalla genera al abrir la ventana y que el mueble
   * toma como su `id`. Si la misma petición llega dos veces (el doble clic, un reintento de la red), la
   * segunda devuelve el mueble que ya nació y no crea nada (ley 6). Opcional para no romper a quien ya
   * llamaba sin ella.
   */
  id?: string | null;
  fila?: number | null;
  columna?: number | null;
  label?: string | null;
}

/**
 * `[UB.PL.20]` Lo que devuelve agregar un mueble: el mueble y qué pasó con sus códigos. `repetida` dice
 * que la llave ya había llegado antes: entonces no se creó ni se colgó nada en esta llamada.
 */
export interface AltaDePiezaResult extends WarehouseFixture {
  ubicaciones_nuevas: number;
  ubicaciones_que_ya_existian: number;
  repetida: boolean;
}

/**
 * `[UB.PL.20]` Lo que PASARÍA al agregar un mueble, sin escribir nada: la línea «se crean 8 ubicaciones
 * nuevas; 2 ya existían y sólo se cuelgan de este mueble» que la ventana muestra antes de guardar. Si
 * no se puede (una letra repetida, más racks de los que caben), `ok` es `false` y `motivo` dice por qué.
 */
export interface SimularAltaResult {
  ok: boolean;
  motivo: string | null;
  total: number;
  nuevas: number;
  ya_existian: number;
  /** De las que ya existían, cuántas están dadas de baja: se suman al mueble y siguen de baja. */
  de_baja: number;
  /** Ubicaciones de esa letra sin mueble que NO caen en los racks y niveles pedidos: se quedan sin mueble. */
  quedan_fuera: number;
}

/** Mover una pieza en el croquis o renombrarla. No toca ninguna ubicación. */
export interface MoverPiezaBody {
  fila?: number | null;
  columna?: number | null;
  label?: string | null;
}

export interface CroquisResponse {
  warehouse: { id: string; code: string; name: string };
  zona: LocationZone;
  piezas: WarehouseFixture[];
  /** `[UB.PL.11]` Las caras de esas piezas: lo que de verdad se acomoda en la planta. */
  caras: FixtureFace[];

  /** Ubicaciones de la zona que todavía NO cuelgan de ninguna pieza: el hueco, dicho (ADR-056). */
  sin_pieza: number;

  /**
   * `[UB.PL.13]` Las letras de esas ubicaciones, para que el hueco se pueda **verificar sin abrir
   * la base**: «I, J y K» le dice a quien capturó ayer exactamente qué quedó fuera, y «110» no.
   */
  sin_pieza_letras: string[];
}

/**
 * `[UB.VN.5]` Lo que devuelve retirar una pieza del croquis. ⭐ **Se retira (`deleted_at`), no se
 * borra**, igual que una cara: la pieza y sus caras son trabajo de alguien y conviene poder saber
 * que existieron.
 *
 * ⛔ Sólo se retira una pieza **sin ubicaciones vivas colgando**: los códigos son etiquetas pegadas
 * en el piso. Medido en prod el 2026-12-07: hay **22 piezas** y ninguna se podía quitar, así que una
 * isla capturada por error quedaba en el croquis para siempre.
 */
export interface RetirarPiezaResult {
  id: string;
  /** Cómo se llamaba, para que el aviso de la pantalla pueda nombrarla después de retirada. */
  nombre: string;
  /** Cuántas caras se retiraron con ella. */
  caras: number;
  /** Ubicaciones **dadas de baja** que colgaban de ella. Se descuelgan igual que las activas. */
  ubicaciones_de_baja: number;
  /**
   * `[UB.PL.20]` Ubicaciones ACTIVAS que se quedan sin mueble (D-R6.2): sus códigos y sus etiquetas no
   * cambian, y vuelven a salir en «Recoger las que faltan». Opcional sólo para el tipo: el servidor
   * siempre lo manda desde `[UB.PL.20]`.
   */
  ubicaciones_sin_mueble?: number;
}

export interface DerivarPiezasResult {
  piezas: number;
  ubicaciones: number;
  ya_tenian: number;
  /**
   * `[UB.PL.13]` Piezas que ya existían y quedaron al día: la captura les agregó racks o niveles
   * después de armarlas. Medido en Padre Hidalgo el 2026-11-27: la pieza del pasillo B decía **17
   * racks** y sus ubicaciones llegaban al **22**, así que los racks 18 a 22 no caían en ninguna cara.
   */
  actualizadas: number;
}

/**
 * `[UB.PL.13]` Qué le falta a una pieza para describir las ubicaciones que ya cuelgan de ella.
 * Devuelve `null` cuando no le falta nada.
 *
 * ⭐ **Sólo SUBE, nunca baja**, y la asimetría es deliberada: una ubicación dada de alta es un
 * hecho, y un mueble con menos racks que sus códigos es un mueble que no puede contener lo que
 * contiene. Al revés no: un anaquel de 22 racks con sólo 17 codificados es perfectamente normal
 * —los otros cinco todavía no se capturaron— y bajarlo a 17 pisaría lo que alguien escribió a mano.
 */
export function piezaAlDia(
  pieza: { racks: number; niveles: number },
  segunSusUbicaciones: { racks: number; niveles: number },
): { racks: number; niveles: number } | null {
  const racks = Math.max(pieza.racks || 0, segunSusUbicaciones.racks || 0);
  const niveles = Math.max(pieza.niveles || 0, segunSusUbicaciones.niveles || 0);
  if (racks === pieza.racks && niveles === pieza.niveles) return null;
  return { racks, niveles };
}

export type FixtureExpand =
  | { ok: true; total: number; partes: LocationCodeParts[] }
  | { ok: false; motivo: string };

/**
 * `[UB.PL.4]` Los códigos que produce **una pieza**. Reemplaza al rango cartesiano como forma de
 * crear ubicaciones: antes se pedían «pasillos A–H × racks 1–17 × niveles 1–5» y una cabecera tenía
 * que entrar como si fuera un pasillo; ahora cada pieza dice qué es y genera lo suyo.
 *
 * El rango sigue existiendo para el caso en que de verdad son varios anaqueles iguales: eso es
 * repetir esta función por pieza, no al revés.
 */
export function expandFixture(f: FixtureSpec): FixtureExpand {
  const forma = FIXTURE_KINDS[f.tipo];
  if (!forma) return { ok: false, motivo: `No conozco una pieza de tipo «${String(f.tipo)}».` };
  if (f.zona !== 'T' && f.zona !== 'B') return { ok: false, motivo: 'Elige la zona: T (tienda) o B (bodega).' };

  if (!forma.generaCodigos) {
    // Una caja o un mostrador existen en el croquis y no guardan mercancía: cero códigos NO es un
    // error, y decirlo así evita que alguien «arregle» el cero inventándole ubicaciones.
    if (f.pasillo) return { ok: false, motivo: `${forma.label} no lleva letra de pasillo: no guarda mercancía con código.` };
    return { ok: true, total: 0, partes: [] };
  }

  const pasillo = String(f.pasillo ?? '').trim().toUpperCase();
  if (!/^[A-Z]$/.test(pasillo)) return { ok: false, motivo: 'La pieza necesita una letra de la A a la Z (una sola, sin Ñ).' };

  const entero = (v: unknown) => (Number.isInteger(Number(v)) ? Number(v) : NaN);
  const racks = entero(f.racks);
  const niveles = entero(f.niveles);
  if (!(racks >= 1 && racks <= forma.racksMax)) {
    return { ok: false, motivo: `${forma.label}: de 1 a ${forma.racksMax} racks. Pediste ${f.racks}.` };
  }
  if (!(niveles >= 1 && niveles <= forma.nivelesMax)) {
    return { ok: false, motivo: `${forma.label}: de 1 a ${forma.nivelesMax} niveles. Pediste ${f.niveles}.` };
  }

  const partes: LocationCodeParts[] = [];
  for (let rack = 1; rack <= racks; rack++) {
    for (let nivel = 1; nivel <= niveles; nivel++) partes.push({ zona: f.zona, pasillo, rack, nivel });
  }
  return { ok: true, total: partes.length, partes };
}

export type FixtureChoque =
  | { ok: true }
  | { ok: false; motivo: string };

/**
 * `[UB.PL.5]` Si una pieza puede entrar al croquis sin pisar a otra. Dos reglas, y las dos existen
 * por lo mismo: **que dos piezas no generen el mismo código y que el croquis no dibuje dos muebles
 * en el mismo lugar.**
 *
 * La letra es la que manda sobre los códigos: si dos piezas de la misma zona comparten letra,
 * producen `TA011` las dos. La celda es la del dibujo. Las dos están además como índices únicos en
 * la base, para que no dependa de que alguien llame a esta función.
 */
export function cabeEnElCroquis(nueva: Partial<WarehouseFixture>, existentes: readonly WarehouseFixture[]): FixtureChoque {
  const mismaZona = existentes.filter((e) => e.zona === nueva.zona && e.id !== nueva.id);
  if (nueva.pasillo) {
    const choca = mismaZona.find((e) => e.pasillo === nueva.pasillo);
    if (choca) {
      return { ok: false, motivo: `La letra ${nueva.pasillo} ya es de ${nombrePieza(choca)}: dos piezas con la misma letra producen los mismos códigos.` };
    }
  }
  if (nueva.fila != null && nueva.columna != null) {
    const choca = mismaZona.find((e) => e.fila === nueva.fila && e.columna === nueva.columna);
    if (choca) return { ok: false, motivo: `Ahí ya está ${nombrePieza(choca)}. Muévela a otro lugar del croquis.` };
  }
  return { ok: true };
}

export function nombrePieza(f: Pick<WarehouseFixture, 'tipo' | 'pasillo' | 'label'>): string {
  if (f.label) return f.label;
  const forma = FIXTURE_KINDS[f.tipo];
  const base = forma ? forma.label : f.tipo;
  return f.pasillo ? `${base} ${f.pasillo}` : base;
}

/**
 * `[UB.PL.2]` Las piezas que se deducen de un catálogo que ya existe, para no recapturar nada. Cada
 * grupo de ubicaciones que comparte **zona, letra y tipo** es una pieza; sus racks y niveles salen
 * de lo que hay. El tipo de ubicación se traduce al de pieza: lo que estaba marcado como cabecera
 * de tienda **deja de ser un pasillo** y pasa a ser una cabecera.
 *
 * Es lo que permite que Padre Hidalgo quede configurado sin que nadie vuelva a capturar sus 315
 * ubicaciones ni se toque una sola de sus 51 asignaciones.
 */
export function piezasDerivadas(
  ubicaciones: ReadonlyArray<{ zona: LocationZone | null; pasillo: string | null; rack: number | null; nivel: number | null; tipo: string | null; familia: string }>,
): FixtureSpec[] {
  const porLlave = new Map<string, { zona: LocationZone; pasillo: string; tipo: FixtureKind; racks: number; niveles: number }>();
  for (const u of ubicaciones) {
    if (u.familia !== 'ubicacion' || !u.zona || !u.pasillo) continue;
    const tipo = tipoDePieza(u.tipo);
    const llave = `${u.zona}|${u.pasillo}`;
    const ya = porLlave.get(llave);
    const racks = Math.max(ya?.racks ?? 0, u.rack ?? 0);
    const niveles = Math.max(ya?.niveles ?? 0, u.nivel ?? 0);
    // El tipo de la pieza es el de sus ubicaciones; si están mezcladas, gana el que no es anaquel,
    // porque «cabecera» es una afirmación y «anaquel» es el supuesto por defecto.
    const tipoFinal = ya && ya.tipo !== 'anaquel' ? ya.tipo : tipo;
    porLlave.set(llave, { zona: u.zona, pasillo: u.pasillo, tipo: tipoFinal, racks, niveles });
  }
  return [...porLlave.values()].sort((a, b) => (a.zona === b.zona ? a.pasillo.localeCompare(b.pasillo) : a.zona.localeCompare(b.zona)));
}

/** Del tipo de USO de una ubicación (para qué sirve) al tipo de PIEZA (qué mueble es). */
export function tipoDePieza(tipoUbicacion: string | null | undefined): FixtureKind {
  return tipoUbicacion === 'tienda_cabecera' ? 'cabecera' : 'anaquel';
}

// ── `[UB.PL.8]` Acomodar: decir DÓNDE está cada mueble ───────────────────────────────────────

/**
 * Cuántos renglones admite una planta. No es una restricción física: es el freno a un dedo que se
 * queda apretado. Una tienda de Mega Dulces no pasa de una docena de corridas de anaquel.
 */
export const CROQUIS_FILAS_MAX = 40;

/** Dónde se suelta una pieza. Es el gesto completo: qué se mueve, a qué renglón y en qué orden. */
export interface SoltarPieza {
  /** La pieza que se arrastra. */
  id: string;
  /** El renglón de destino. `null` la saca del croquis y la devuelve a la bandeja. */
  fila: number | null;
  /** Cae **antes** de esta pieza. `null` o ausente = al final del renglón. */
  antes_de?: string | null;
}

/** El lugar nuevo de una pieza. Sólo viajan las que de verdad se movieron. */
export interface PiezaAcomodada {
  id: string;
  fila: number | null;
  columna: number | null;
}

/** Lo que la pantalla manda al soltar: un gesto, una petición. */
export interface AcomodoBody {
  warehouse_id: string;
  zona: LocationZone;
  piezas: PiezaAcomodada[];
}

export type Acomodo =
  | { ok: true; cambios: PiezaAcomodada[] }
  | { ok: false; motivo: string };

/** El orden de un renglón: por columna, y a igualdad, por el orden en que llegaron. */
function enOrden(piezas: readonly WarehouseFixture[]): WarehouseFixture[] {
  return [...piezas].sort((a, b) => (a.columna ?? 0) - (b.columna ?? 0) || (a.orden ?? 0) - (b.orden ?? 0) || a.id.localeCompare(b.id));
}

/**
 * `[UB.PL.8]` **Soltar una pieza en el croquis.** Devuelve SÓLO las piezas cuyo lugar cambió, para
 * que un arrastre sea **una** petición y no una por mueble.
 *
 * El renglón de destino se renumera de 1 a n; el de origen se deja con su hueco a propósito —
 * las columnas sólo tienen que estar ORDENADAS, no ser consecutivas, y renumerar el origen
 * escribiría filas que nadie movió.
 *
 * ⭐ El croquis es topológico: dos piezas no «chocan» nunca, porque una columna no es un metro.
 * Por eso esto no puede fallar por ocupación — sólo por un renglón imposible.
 */
export function acomodar(
  piezas: readonly WarehouseFixture[],
  gesto: SoltarPieza,
): Acomodo {
  const movida = piezas.find((p) => p.id === gesto.id);
  if (!movida) return { ok: false, motivo: 'Esa pieza no está en el croquis de esta zona.' };

  if (gesto.fila != null && !(Number.isInteger(gesto.fila) && gesto.fila >= 1 && gesto.fila <= CROQUIS_FILAS_MAX)) {
    return { ok: false, motivo: `Los renglones van del 1 al ${CROQUIS_FILAS_MAX}.` };
  }
  if (gesto.antes_de && gesto.antes_de === gesto.id) {
    return { ok: false, motivo: 'Una pieza no se puede soltar sobre sí misma.' };
  }

  // Sacarla del croquis: se va a la bandeja y nadie más se mueve.
  if (gesto.fila == null) {
    if (movida.fila == null && movida.columna == null) return { ok: true, cambios: [] };
    return { ok: true, cambios: [{ id: movida.id, fila: null, columna: null }] };
  }

  const destino = enOrden(piezas.filter((p) => p.fila === gesto.fila && p.id !== gesto.id));
  const antes = gesto.antes_de ? destino.findIndex((p) => p.id === gesto.antes_de) : -1;
  if (gesto.antes_de && antes < 0) {
    return { ok: false, motivo: 'La pieza de referencia ya no está en ese renglón.' };
  }
  const nuevo = [...destino];
  nuevo.splice(antes < 0 ? nuevo.length : antes, 0, movida);

  const cambios: PiezaAcomodada[] = [];
  nuevo.forEach((p, i) => {
    const columna = i + 1;
    if (p.fila !== gesto.fila || p.columna !== columna) cambios.push({ id: p.id, fila: gesto.fila, columna });
  });
  return { ok: true, cambios };
}
// ── `[UB.PL.11]` La planta se arma con CARAS, no con corredores ──────────────────────────────

/** Cuántos lugares admite un renglón. Mismo porqué que `CROQUIS_FILAS_MAX`: frenar un dedo trabado. */
export const CROQUIS_COLUMNAS_MAX = 60;

/**
 * `[UB.PL.11]` **Lo que se acomoda es una CARA, y cada cara dice hacia dónde mira.**
 *
 * Hasta `[UB.PL.8]` lo que se colocaba era la pieza entera, con sus dos frentes ya pegados uno
 * enfrente del otro. Eso decidía por el usuario: daba por hecho que una letra es un **corredor**
 * con dos frentes enfrentados, y entonces un anaquel que vive **entre** dos pasillos no se podía
 * decir — sus dos caras pertenecen a letras distintas.
 *
 * *Lo planteó Edgar el 2026-11-26: «¿y si los anaqueles están entre pasillos?», y al ofrecerle
 * elegir entre los dos modelos contestó que no: «que todo pueda ser configurable, un sistema más
 * libre acomodar».*
 *
 * El modelo libre, en tres reglas:
 *
 *  1. la planta es una rejilla de **celdas** (`fila`, `columna`); una celda es **un mueble**;
 *  2. cada cara se coloca en una celda y dice si **mira arriba o abajo** — o sea, a cuál de los dos
 *     corredores que tocan esa fila le sirve;
 *  3. **dos caras en la misma celda mirando a lados opuestos son el mismo mueble**, espalda con
 *     espalda. El anaquel entre pasillos queda dicho por el acto de ponerlas juntas, sin inventar
 *     un concepto aparte.
 *
 * ⭐ El **corredor no se acomoda**: es lo que queda entre dos filas, y «es el pasillo A» porque las
 * caras que lo tocan son de A. Por eso «qué tengo enfrente» deja de ser una suposición de la regla
 * par/non y pasa a **leerse del dibujo** (`queTieneEnfrente`).
 */
export type MiraHacia = 'arriba' | 'abajo' | 'izquierda' | 'derecha';

/** Las cuatro, en orden de reloj. Un corredor VERTICAL se sirve con 'izquierda' y 'derecha'. */
export const MIRAS: readonly MiraHacia[] = ['arriba', 'derecha', 'abajo', 'izquierda'];

/**
 * La celda de enfrente, según hacia dónde mira la cara: un paso en esa dirección. El croquis es
 * topológico, así que "un paso" es la celda vecina y no una distancia.
 */
export function celdaDeEnfrente(c: { fila: number; columna: number }, mira: MiraHacia): { fila: number; columna: number } {
  if (mira === 'arriba') return { fila: c.fila - 1, columna: c.columna };
  if (mira === 'abajo') return { fila: c.fila + 1, columna: c.columna };
  if (mira === 'izquierda') return { fila: c.fila, columna: c.columna - 1 };
  return { fila: c.fila, columna: c.columna + 1 };
}

/** Las caras que tiene una pieza: dos si es de pasillo, una si es cabecera, caja o mostrador. */
export type CaraDePieza = 'nones' | 'pares' | 'unica';

export interface FixtureFace {
  id: string;
  fixture_id: string;
  /** Identidad de la cara dentro de su pieza: 1 a 4. */
  slot: number;
  /** [UB.PL.12] Qué racks lleva: nones, pares, todos, un rango, o ninguno. */
  racks_modo: RacksDeCara;
  rack_desde: number | null;
  rack_hasta: number | null;
  /** Nombre propio de la cara, si alguien se lo puso. */
  label: string | null;
  /** Dónde cae en la planta. `null` mientras nadie la haya colocado. */
  fila: number | null;
  columna: number | null;
  mira: MiraHacia | null;
}

/**
 * `[UB.PL.12]` Con qué caras NACE una pieza, según su tipo. Es sólo el punto de partida al
 * derivarla: desde la pantalla se le agregan, se le quitan y se les cambia qué racks llevan.
 */
export function carasPorOmision(tipo: FixtureKind): RacksDeCara[] {
  return FIXTURE_KINDS[tipo]?.dosFrentes ? ['nones', 'pares'] : ['todos'];
}

/**
 * `[UB.PL.2]` **Qué tipo manda al pedirle sus caras a una pieza que YA existe: el suyo, nunca el que
 * la derivación supone.**
 *
 * ⛔ Derivar supone `anaquel` para todo —«cabecera» es una afirmación que alguien hace después, y
 * `piezasDerivadas` lo dice con todas sus letras—, así que volver a derivar sobre una cabecera le
 * pedía las caras de un anaquel: el `slot` 1 (`nones`) chocaba con la que ya tenía y el `ON CONFLICT`
 * lo ignoraba, pero el `slot` 2 (`pares`) **entraba como cara nueva**. El árbitro es por `slot`, así
 * que no podía verlo: la fila era legítimamente distinta.
 *
 * — *Medido en prod el 2026-12-17: apretar «Recoger las que faltan» en Padre Hidalgo le agregó una
 * segunda cara a sus **cinco** cabeceras (D, E, F, G y H), que son muebles de UNA sola cara. El
 * testigo fue Yurécuaro, sin tocar: ahí cada cabecera tiene una. Y `created_at` lo confirmó —las
 * legítimas, del 26-nov; las de más, de ese día a las 15:59.*
 *
 * ⭐ Un tipo guardado que ya no se conoce **no manda**: cae al derivado en vez de romper el alta.
 */
export function tipoDeLasCaras(
  tipoGuardado: FixtureKind | string | null | undefined,
  tipoDerivado: FixtureKind,
): FixtureKind {
  const guardado = tipoGuardado as FixtureKind | null | undefined;
  return guardado && FIXTURE_KINDS[guardado] ? guardado : tipoDerivado;
}

/** Una cara está colocada cuando tiene celda **y** dirección: sin las tres no se puede dibujar. */
export function caraColocada(c: Pick<FixtureFace, 'fila' | 'columna' | 'mira'>): boolean {
  return c.fila != null && c.columna != null && c.mira != null;
}

/** El lado contrario. Lo usan tanto la validación como el dibujo. */
export function miraOpuesta(m: MiraHacia): MiraHacia {
  if (m === 'arriba') return 'abajo';
  if (m === 'abajo') return 'arriba';
  if (m === 'izquierda') return 'derecha';
  return 'izquierda';
}

/**
 * La **otra cara del mismo mueble**: la que comparte celda mirando al lado contrario. `null` si el
 * mueble es de una sola cara (contra una pared, o una cabecera).
 */
export function laOtraCaraDelMueble(caras: readonly FixtureFace[], id: string): FixtureFace | null {
  const c = caras.find((x) => x.id === id);
  if (!c || !caraColocada(c)) return null;
  return caras.find((o) => o.id !== id && o.fila === c.fila && o.columna === c.columna && o.mira === miraOpuesta(c.mira as MiraHacia)) ?? null;
}

/**
 * `[UB.PL.11]` **Qué hay enfrente, leído del croquis.** Dos caras están enfrentadas cuando comparten
 * columna y se miran a través del corredor que separa sus filas: la de arriba mirando `abajo` y la
 * de abajo mirando `arriba`. ⭐ Esto **reemplaza a la suposición** de que el rack 01 está siempre
 * enfrente del 02 (`[UB.RF.18]`), que sólo es cierta si la letra es un corredor.
 */
export function queTieneEnfrente(caras: readonly FixtureFace[], id: string): FixtureFace | null {
  const c = caras.find((x) => x.id === id);
  if (!c || !caraColocada(c)) return null;
  const d = celdaDeEnfrente({ fila: c.fila as number, columna: c.columna as number }, c.mira as MiraHacia);
  return caras.find((o) => o.fila === d.fila && o.columna === d.columna && o.mira === miraOpuesta(c.mira as MiraHacia)) ?? null;
}

// ── `[UB.CR.1.5]` El acomodo PROPUESTO: un croquis que se dibuja antes de que nadie lo acomode ──

/** Dónde propone el sistema que vaya una cara. No se guarda: se dibuja y se puede corregir. */
export interface LugarPropuesto {
  cara_id: string;
  fila: number;
  columna: number;
  mira: MiraHacia;
}

/**
 * `[UB.CR.1.5]` **El croquis que se dibuja solo mientras nadie lo acomoda.**
 *
 * ⛔ El problema, medido en prod el 2026-12-07 sobre las **22 piezas y 34 caras** que existen en
 * toda la empresa: **sólo 6 caras están acomodadas**, las tres anaquelerías de la tienda de Padre
 * Hidalgo. Las otras 28 —entre ellas **las 9 cabeceras, todas**— no tienen `fila`, `columna` ni
 * `mira`, y sin las tres `caraColocada` es falso, `hayCroquis()` es falso y **el croquis no se
 * dibuja**. O sea: de los 8 almacenes con piezas, el croquis existe en **uno**. La Piedad Abastos
 * —el piloto— tiene 4 caras y **ninguna** acomodada: ahí la pantalla nunca lo mostró.
 *
 * ⭐ La salida es la que decidió el anexo del croquis: **derivar primero, la captura corrige.** Las
 * letras de pasillo ya dicen el orden, y `[UB.RF.18]` ya dice que un pasillo es un corredor con dos
 * frentes. Con eso alcanza para proponer una planta entera sin preguntar nada:
 *
 *  - cada anaquel ocupa **dos renglones**: sus nones arriba mirando al corredor de abajo, sus pares
 *    abajo mirando al de arriba. Entre los dos queda el corredor, que **es** su pasillo;
 *  - dos anaqueles seguidos **comparten renglón**, espalda con espalda, que es como está armada una
 *    tienda de verdad —y es exactamente lo que una persona acomodó a mano en Padre Hidalgo: ahí la
 *    fila 2 lleva los pares de C y los nones de B;
 *  - lo de una sola cara (cabecera, isla, caja, mostrador) va en la **columna de al lado**, en el
 *    orden de su letra, mirando hacia afuera.
 *
 * ⛔⛔ **Esto es una PROPUESTA y la pantalla lo dice.** El orden de los pasillos dentro de la tienda
 * no está en ningún dato: Padre Hidalgo lo tiene al revés del alfabeto porque alguien lo arrastró
 * así. Un croquis derivado que se presentara como el real sería dibujar una afirmación que nadie
 * hizo (ADR-056). Por eso se usa **sólo cuando no hay NI UNA cara acomodada**: donde alguien ya
 * acomodó, manda lo que acomodó.
 */
export function acomodoPropuesto(
  piezas: readonly WarehouseFixture[],
  caras: readonly FixtureFace[],
): LugarPropuesto[] {
  const orden = (p: WarehouseFixture) => `${p.pasillo ?? 'zz'}${p.label ?? ''}`;
  const carasDe = (p: WarehouseFixture) => caras.filter((c) => c.fixture_id === p.id).slice().sort((a, b) => a.slot - b.slot);
  const conCorredor = piezas.filter((p) => FIXTURE_KINDS[p.tipo]?.dosFrentes).slice().sort((a, b) => orden(a).localeCompare(orden(b)));
  const sueltas = piezas.filter((p) => !FIXTURE_KINDS[p.tipo]?.dosFrentes).slice().sort((a, b) => orden(a).localeCompare(orden(b)));

  const out: LugarPropuesto[] = [];
  conCorredor.forEach((p, i) => {
    for (const c of carasDe(p)) {
      // Los pares se van al renglón de abajo y miran hacia arriba: el corredor queda en medio.
      const abajo = c.racks_modo === 'pares';
      out.push({ cara_id: c.id, fila: i + 1 + (abajo ? 1 : 0), columna: 1, mira: abajo ? 'arriba' : 'abajo' });
    }
  });
  // Una cara más de las dos esperadas (un anaquel con 3 o 4 caras) no se propone: no hay dónde
  // ponerla sin inventar. Se queda sin lugar y la pantalla la nombra, como hoy.
  const propuestas = new Set(out.map((o) => o.cara_id));
  let fila = 0;
  for (const p of sueltas) {
    const primera = carasDe(p)[0];
    if (!primera) continue;
    fila += 1;
    out.push({ cara_id: primera.id, fila, columna: 2, mira: 'derecha' });
    propuestas.add(primera.id);
  }
  return out.filter((o, i, all) => all.findIndex((x) => x.cara_id === o.cara_id) === i);
}

/**
 * `[UB.CR.1.5]` Las caras con su lugar propuesto puesto encima, listas para dibujar. Devuelve las
 * caras **tal cual** —sin tocar nada— cuando ya hay al menos una acomodada.
 */
export function carasConAcomodoPropuesto(
  piezas: readonly WarehouseFixture[],
  caras: readonly FixtureFace[],
): { caras: FixtureFace[]; propuesto: boolean } {
  if (!caras.length || caras.some(caraColocada)) return { caras: caras.slice(), propuesto: false };
  const lugar = new Map(acomodoPropuesto(piezas, caras).map((l) => [l.cara_id, l]));
  const puestas = caras.map((c) => {
    const l = lugar.get(c.id);
    return l ? { ...c, fila: l.fila, columna: l.columna, mira: l.mira } : c;
  });
  return { caras: puestas, propuesto: puestas.some(caraColocada) };
}

/** El gesto: a qué celda va una cara y hacia dónde mira. `fila: null` la saca de la planta. */
export interface SoltarCara {
  id: string;
  fila: number | null;
  columna: number | null;
  mira: MiraHacia | null;
}

export type CaraAcomodada = Pick<FixtureFace, 'id' | 'fila' | 'columna' | 'mira'>;

export type AcomodoDeCara =
  | { ok: true; cambios: CaraAcomodada[] }
  | { ok: false; motivo: string };

/**
 * `[UB.PL.11]` Soltar una cara en una celda. Devuelve **sólo lo que cambió** —una cara, o ninguna
 * si ya estaba ahí—, porque un arrastre tiene que ser una petición y no una por mueble.
 *
 * ⛔ Lo único que se rechaza es lo imposible: dos caras **mirando al mismo lado** en la misma celda.
 * Eso no es una preferencia de diseño, es que no existe: un mueble tiene un frente por lado.
 */
export function acomodarCara(caras: readonly FixtureFace[], gesto: SoltarCara): AcomodoDeCara {
  const movida = caras.find((c) => c.id === gesto.id);
  if (!movida) return { ok: false, motivo: 'Esa cara no es de este croquis.' };

  if (gesto.fila == null) {
    if (!caraColocada(movida)) return { ok: true, cambios: [] };
    return { ok: true, cambios: [{ id: movida.id, fila: null, columna: null, mira: null }] };
  }

  if (!Number.isInteger(gesto.fila) || gesto.fila < 1 || gesto.fila > CROQUIS_FILAS_MAX) {
    return { ok: false, motivo: `Los renglones van del 1 al ${CROQUIS_FILAS_MAX}.` };
  }
  if (!Number.isInteger(gesto.columna) || (gesto.columna as number) < 1 || (gesto.columna as number) > CROQUIS_COLUMNAS_MAX) {
    return { ok: false, motivo: `Los lugares de un renglón van del 1 al ${CROQUIS_COLUMNAS_MAX}.` };
  }
  if (!gesto.mira || !MIRAS.includes(gesto.mira)) {
    return { ok: false, motivo: 'Falta decir hacia qué lado mira la cara.' };
  }

  const ocupa = caras.find((c) => c.id !== gesto.id && c.fila === gesto.fila && c.columna === gesto.columna && c.mira === gesto.mira);
  if (ocupa) {
    return { ok: false, motivo: 'Ya hay una cara mirando para ese lado en ese lugar: un mueble tiene un frente por lado.' };
  }

  if (movida.fila === gesto.fila && movida.columna === gesto.columna && movida.mira === gesto.mira) {
    return { ok: true, cambios: [] };
  }
  return { ok: true, cambios: [{ id: movida.id, fila: gesto.fila, columna: gesto.columna, mira: gesto.mira }] };
}

/** Una celda de la planta: el mueble que vive ahí, con la cara que da a cada lado. */
export interface CeldaDeLaPlanta {
  fila: number;
  columna: number;
  /** La cara que mira hacia cada lado. Hasta cuatro: una isla se ve de los cuatro costados. */
  caras: Partial<Record<MiraHacia, FixtureFace>>;
  /** Cuántas caras tiene de verdad: 0 celda libre, 1 contra pared, 2 el mueble entre pasillos. */
  cuantas: number;
}

/**
 * `[UB.PL.11]` La planta dibujable: los renglones que ya tienen muebles **más uno libre al final**,
 * y cada uno con sus celdas **más una libre al final**. Así siempre hay dónde seguir poniendo sin
 * tener que buscar un botón de «agregar».
 */
export function plantaDeCaras(caras: readonly FixtureFace[]): CeldaDeLaPlanta[][] {
  const puestas = caras.filter(caraColocada);
  const filas = Math.min(CROQUIS_FILAS_MAX, Math.max(0, ...puestas.map((c) => c.fila as number)) + 1);
  const columnas = Math.min(CROQUIS_COLUMNAS_MAX, Math.max(0, ...puestas.map((c) => c.columna as number)) + 1);
  const planta: CeldaDeLaPlanta[][] = [];
  for (let fila = 1; fila <= filas; fila++) {
    const renglon: CeldaDeLaPlanta[] = [];
    for (let columna = 1; columna <= columnas; columna++) {
      const aqui = puestas.filter((c) => c.fila === fila && c.columna === columna);
      const porLado: Partial<Record<MiraHacia, FixtureFace>> = {};
      for (const c of aqui) porLado[c.mira as MiraHacia] = c;
      renglon.push({ fila, columna, caras: porLado, cuantas: aqui.length });
    }
    planta.push(renglon);
  }
  return planta;
}

/** `[UB.PL.11]` Lo que la pantalla manda al soltar una cara: un gesto, una petición. */
export interface AcomodoCarasBody {
  warehouse_id: string;
  zona: LocationZone;
  gesto: SoltarCara;
}

/**
 * `[UB.PL.11]` El nombre de una CARA en palabras de la tienda: «Anaquel de pasillo A · nones».
 * Una pieza de una sola cara se llama como la pieza, sin sufijo: decir «Cabecera D · única» sería
 * ruido sobre algo que no tiene alternativa.
 */
export function nombreDeCara(f: Pick<WarehouseFixture, 'tipo' | 'pasillo' | 'label'>, cara: Pick<FixtureFace, 'racks_modo' | 'label'>): string {
  if (cara.label) return cara.label;
  const base = nombrePieza(f);
  const modo = RACKS_DE_CARA.find((m) => m.modo === cara.racks_modo);
  // Una cara que se lleva TODO el mueble, o que no guarda nada, se llama como la pieza y ya: decir
  // «Cabecera D · todos los racks» es ruido sobre algo que no tiene alternativa.
  if (cara.racks_modo === 'todos' || cara.racks_modo === 'ninguno') return base;
  return `${base} · ${modo ? modo.label.replace('Racks ', '') : cara.racks_modo}`;
}

// ── `[UB.PL.12]` La cara se CONFIGURA: cuántas hay y qué racks lleva cada una ─────────────────

/**
 * `[UB.PL.12]` **Qué racks lleva una cara.** Hasta aquí lo decidía el código: un anaquel tenía dos
 * caras y se repartían por par/non, porque así es Padre Hidalgo. Pero eso es **una** forma de armar
 * un pasillo, no la única — y decidirlo desde acá obliga a cada tienda a parecerse a aquélla.
 *
 * *Edgar, 2026-11-26: «que sea 100% libre de acomodar el croquis a gustos, si un pasillo tiene
 * pares y nones, si una cabecera tiene una frente a ella, todas las preguntas que me hiciste que se
 * puedan resolver desde interfaz».*
 *
 * Los cinco modos cubren lo que se ve en una tienda:
 *  · `nones` y `pares` — el pasillo clásico, un frente a cada lado del corredor;
 *  · `todos` — un mueble de una sola cara: contra la pared, o una cabecera entera;
 *  · `rango` — la corrida se parte por tramos y no por paridad (01–10 de un lado, 11–20 del otro);
 *  · `ninguno` — la cara existe y **no guarda códigos**: un refrigerador, una caja, una columna.
 */
export type RacksDeCara = 'nones' | 'pares' | 'todos' | 'rango' | 'ninguno';

export const RACKS_DE_CARA: { readonly modo: RacksDeCara; readonly label: string; readonly ayuda: string }[] = [
  { modo: 'nones', label: 'Racks nones', ayuda: '01, 03, 05… Un frente del pasillo.' },
  { modo: 'pares', label: 'Racks pares', ayuda: '02, 04, 06… El frente de enfrente.' },
  { modo: 'todos', label: 'Todos los racks', ayuda: 'Un mueble de una sola cara: contra la pared, o una cabecera entera.' },
  { modo: 'rango', label: 'Un tramo', ayuda: 'Del rack X al Y, cuando la corrida se parte por tramos y no por paridad.' },
  { modo: 'ninguno', label: 'No guarda nada', ayuda: 'Un refrigerador, una caja, una columna: va en el croquis para ubicarse.' },
];

/** Los racks que le tocan a una cara, dentro de los que tiene su pieza. */
export function racksDeLaCara(
  cara: Pick<FixtureFace, 'racks_modo' | 'rack_desde' | 'rack_hasta'>,
  racksDeLaPieza: number,
): number[] {
  if (cara.racks_modo === 'ninguno') return [];
  const todos = Array.from({ length: Math.max(0, racksDeLaPieza) }, (_, i) => i + 1);
  // `[UB.PL.26]` Un tramo de nones o de pares: «los nones del 1 al 9». Sin extremos, la corrida entera.
  const enTramo = (r: number) =>
    (cara.rack_desde == null || r >= cara.rack_desde) && (cara.rack_hasta == null || r <= cara.rack_hasta);
  if (cara.racks_modo === 'nones') return todos.filter((r) => r % 2 === 1 && enTramo(r));
  if (cara.racks_modo === 'pares') return todos.filter((r) => r % 2 === 0 && enTramo(r));
  if (cara.racks_modo === 'rango') {
    const d = cara.rack_desde ?? 1;
    const h = cara.rack_hasta ?? racksDeLaPieza;
    return todos.filter((r) => r >= d && r <= h);
  }
  return todos;
}

export type CarasDeLaPieza =
  | { ok: true }
  | { ok: false; motivo: string };

/**
 * `[UB.PL.12]` **Las caras de una pieza no pueden pisarse.** Un rack está de un lado del mueble o
 * del otro, nunca en los dos: si dos caras reclaman el mismo, una de las dos miente y la etiqueta
 * terminaría pegada donde no va.
 *
 * ⭐ Lo que **no** se valida a propósito: que las caras cubran TODOS los racks. Una corrida puede
 * tener un tramo sin frente (una esquina, un hueco de paso), y exigir la cobertura completa
 * obligaría a inventar una cara para taparlo.
 */
export function carasCoherentes(
  caras: readonly Pick<FixtureFace, 'id' | 'racks_modo' | 'rack_desde' | 'rack_hasta'>[],
  racksDeLaPieza: number,
  /**
   * `[UB.PL.26]` Cuántas caras admite. Por omisión cuatro, los costados de un mueble; en el plano
   * en cuadros un pasillo partido lleva más (`CARAS_POR_MUEBLE_MAX`), y quien lo valida lo dice.
   */
  tope = 4,
): CarasDeLaPieza {
  if (caras.length > tope) {
    return { ok: false, motivo: tope === 4 ? 'Un mueble tiene cuatro costados como mucho.' : `Un mueble admite hasta ${tope} caras.` };
  }
  const visto = new Map<number, string>();
  for (const c of caras) {
    for (const r of racksDeLaCara(c, racksDeLaPieza)) {
      if (visto.has(r)) {
        return { ok: false, motivo: `El rack ${String(r).padStart(2, '0')} ya está en otra cara de este mueble: un rack va de un lado o del otro, no en los dos.` };
      }
      visto.set(r, c.id);
    }
  }
  return { ok: true };
}

/** `[UB.PL.12]` Lo que se manda para agregar, cambiar o quitar una cara. */
export interface CaraBody {
  fixture_id: string;
  racks_modo: RacksDeCara;
  rack_desde?: number | null;
  rack_hasta?: number | null;
  label?: string | null;
}

/** `[UB.PL.12]` Lo que se manda para renombrar una pieza o cambiarle el tipo. */
export interface PiezaBody {
  tipo?: FixtureKind;
  label?: string | null;
  racks?: number;
  niveles?: number;
}

/* ════════════════════════════════════════════════════════════════════════════════════════════
 * `[UB.CR.4]` **El piso dice cómo le va**: cuánto se trabaja cada mueble.
 * ════════════════════════════════════════════════════════════════════════════════════════════
 *
 * ⛔⛔ **La cifra NO es «unidades vendidas», y eso no es una simplificación: es la única forma de
 * que no mienta.** Medido en prod el 2026-12-08, la venta de 90 días trae PZA (3.4 M), PAQ (2.8 M),
 * KG (457 mil), CJA, CUB y 11,226 renglones con la unidad sucia. Sumar «unidades» por mueble suma
 * piezas con kilos. El árbitro son las TRES unidades de `VERDAD_ABSOLUTA.md` §31, y ninguna de las
 * tres sirve para agregar productos distintos.
 *
 * ⭐ Entonces el mueble se mide por **visitas**: cuántas veces se vendió algo que vive ahí. No tiene
 * unidad que mezclar, suma limpio, y es además lo que decide un acomodo — un mueble que se toca
 * sesenta veces al día no va al fondo de la bodega.
 */
export interface FixtureActivity {
  /** El código del mueble, igual que la etiqueta del piso: zona + pasillo + rack a dos dígitos. */
  mueble: string;
  zona: LocationZone;
  pasillo: string;
  rack: number;
  /** Cuántos productos tiene ubicados. */
  productos: number;
  /**
   * ⚠️ De esos, cuántos viven **también en otro mueble** de este almacén. Sus visitas se cuentan en
   * los dos, porque nadie sabe de cuál se tomaron. Medido en La Piedad Abastos: **923 de 2,642**.
   * Se declara (ADR-056) en vez de repartirse a ojo, que inventaría una precisión que no hay.
   */
  productos_compartidos: number;
  /** De esos, cuántos no se vendieron ni una vez en la ventana. */
  productos_sin_venta_90d: number;
  /** Veces que se vendió algo ubicado aquí, en 90 días corridos. */
  visitas_90d: number;
  /** En cuántos días distintos de esos 90 hubo venta. Separa «vende seguido» de «vendió un día». */
  dias_con_venta_90d: number;
  /** La última, o `null` si nunca. */
  ultima_venta: string | null;
}

export interface ActividadResponse {
  warehouse: { id: string; code: string; name: string };
  zona: LocationZone;
  /** La ventana, dicha, para que la pantalla no la suponga. */
  dias: number;
  muebles: FixtureActivity[];
  /**
   * ⛔ Los muebles que el croquis dibuja y de los que **no se sabe nada** porque no tienen ningún
   * producto ubicado. No son muebles sin venta: son muebles sin medir, y se pintan distinto.
   */
  sin_medir: number;
}

/**
 * Los tramos con los que se pinta el piso. **Son visitas por DÍA**, no por ventana: así el mismo
 * color significa lo mismo en una sucursal y en otra, y el día que alguien mire 30 días en vez de
 * 90 la leyenda sigue valiendo.
 *
 * ── Los cortes salen de la distribución real (prod, 2026-12-08), no de números redondos ────────
 *  · La Piedad Abastos: mínimo 0.4 · p25 8.2 · mediana 12.6 · p75 20.3 · p90 32.8 · máximo 65.8
 *  · Yurécuaro:         mínimo 1.4 · p25 5.6 · mediana  7.7 · p75 11.6 · p90 25.3 · máximo 35.7
 *
 * Seis tramos, elegidos para que ninguno se quede vacío en ninguna de las dos y para que el corte
 * de arriba caiga cerca del p90 de las dos (32.8 y 25.3).
 */
export const TRAMOS_DE_ACTIVIDAD = [
  { desde: 30, label: '30 o más al día' },
  { desde: 15, label: '15 a 29' },
  { desde: 8, label: '8 a 14' },
  { desde: 3, label: '3 a 7' },
  { desde: 1, label: '1 a 2' },
  { desde: 0, label: 'menos de 1' },
] as const;

/**
 * En qué tramo cae un mueble, de 0 (el más movido) a 5 (el que casi no se toca), o `null` cuando
 * **no se midió** — que no es lo mismo que cero y no se pinta igual (ADR-056).
 */
export function tramoDeActividad(visitas: number, dias: number, productos: number): number | null {
  if (!Number.isFinite(dias) || dias <= 0) return null;
  if (!Number.isFinite(productos) || productos <= 0) return null;
  if (!Number.isFinite(visitas) || visitas < 0) return null;
  const porDia = visitas / dias;
  const i = TRAMOS_DE_ACTIVIDAD.findIndex((t) => porDia >= t.desde);
  return i < 0 ? TRAMOS_DE_ACTIVIDAD.length - 1 : i;
}

/**
 * Qué tanto se puede creer la cifra de un mueble. Es la honestidad del dato puesta en palabras,
 * para que la pantalla no tenga que inventarlas.
 */
export function confianzaDeMueble(m: Pick<FixtureActivity, 'productos' | 'productos_compartidos'>): {
  nivel: 'suya' | 'mezclada' | 'sin_medir';
  dice: string;
} {
  if (!m.productos) return { nivel: 'sin_medir', dice: 'Sin productos ubicados: no se midió.' };
  if (!m.productos_compartidos) return { nivel: 'suya', dice: 'Toda la venta de sus productos es de este mueble.' };
  const pct = Math.round((m.productos_compartidos / m.productos) * 100);
  return {
    nivel: 'mezclada',
    dice: `${m.productos_compartidos} de sus ${m.productos} productos están también en otro mueble (${pct}%): esa venta se cuenta en los dos.`,
  };
}
