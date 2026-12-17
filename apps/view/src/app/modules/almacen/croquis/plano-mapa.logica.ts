/**
 * `[UB.PL.26]` R4 — **El croquis del Mapa, a escala.**
 *
 * Hasta R3 el Mapa dibujaba por vecindad (`plantaOcupada`): quitaba los cuadros vacíos y alineaba
 * cada renglón a la izquierda. Con el editor del plano eso dice tres cosas falsas: una cara de lado
 * sale acostada, un mueble de la columna 30 sale debajo del de la columna 1, y lo que está en medio
 * de un corredor sale pegado a sus vecinos. Aquí cada cara va **donde está**.
 *
 * ── Cómo se vuelve una rejilla de CSS ───────────────────────────────────────────────────────
 * Cada cuadro del plano son **tres** pistas por eje: una orilla, el centro y la otra orilla. Una cara
 * que mira arriba va en la orilla de arriba de su fila y corre de centro a centro de sus cuadros; la
 * que mira abajo, en la orilla de abajo; las de lado, en la orilla izquierda o derecha de su columna,
 * de centro a centro de sus filas. Así:
 *  - dos caras espalda con espalda se dibujan **una junto a la otra, cada una con su tira entera**,
 *    no a media celda: el Mapa se toca con el dedo para abrir un rack, y 22 px no se alcanzan;
 *  - una isla con sus cuatro caras en el mismo cuadro, o dos caras que se tocan en una esquina, no se
 *    enciman: cada una tiene su orilla.
 * Ésa es la única licencia de escala, y es a propósito.
 *
 * El corredor es el espacio vacío: no se dibuja como casillas. Sólo lleva su rótulo («pasillo B»)
 * entre dos caras que se miran. Un hueco de más de `HUECO_MAX` cuadros seguidos se dibuja de
 * `HUECO_MAX` con una marca de corte: a 44 px por cuadro, cien cuadros vacíos son 4,400 px de nada en
 * un teléfono de 390.
 *
 * ⛔ Lo que el dominio permite y el dibujo no puede resolver —dos caras que se **cruzan** a media
 * tira— se devuelve en `encimadas` para que la pantalla lo diga, en vez de tapar una con la otra.
 *
 * ⭐ Pura y sin Angular: es lo que se puede equivocar en silencio (una cara en el lugar de otra se ve
 * «bien» en una captura), así que vive aparte y con pruebas.
 */

import {
  FIXTURE_KINDS,
  carasConAcomodoPropuesto,
  largoDeCara,
  miraOpuesta,
  racksPorPieza,
  revisarPlano,
  type FixtureFace,
  type MiraHacia,
  type WarehouseFixture,
} from '@megadulces/contracts';

/** Un hueco de más cuadros vacíos seguidos se dibuja de éstos, con su marca de corte. */
export const HUECO_MAX = 3;

/** Lo que el dibujo necesita de una cara puesta. `largo` = cuántos racks dibuja, uno por cuadro. */
export interface CaraEnElMapa {
  id: string;
  fila: number;
  columna: number;
  mira: MiraHacia;
  largo: number;
  /** La letra del pasillo de su mueble, para rotular el corredor. `null` si no tiene. */
  pasillo: string | null;
}

/** Dónde va una cara en la rejilla de CSS: líneas de inicio (desde 1) y cuántas pistas abarca. */
export interface LugarEnElDibujo {
  id: string;
  fila: number;
  filas: number;
  columna: number;
  columnas: number;
  mira: MiraHacia;
  /** Mira a la izquierda o a la derecha: sus racks corren de arriba abajo. */
  deLado: boolean;
  /** Comparte cuadros con otra cara que mira al lado contrario: es un mueble de dos caras. */
  espalda: boolean;
}

export interface RotuloDeCorredor {
  fila: number;
  filas: number;
  columna: number;
  columnas: number;
  texto: string;
  /** El corredor corre de arriba abajo (entre dos caras de lado). */
  deLado: boolean;
}

/** Un hueco comprimido: se dibuja una marca a lo largo de todo el otro eje. */
export interface CorteDelHueco {
  eje: 'fila' | 'columna';
  linea: number;
}

export interface PlanoDelMapa {
  /** Cuántas pistas tiene la rejilla en cada eje (tres por cuadro). */
  filas: number;
  columnas: number;
  /** Las caras en orden de lectura: de arriba abajo y de izquierda a derecha. Es el orden del teclado. */
  caras: LugarEnElDibujo[];
  corredores: RotuloDeCorredor[];
  cortes: CorteDelHueco[];
  /** Parejas de caras que se cruzan en el plano y por eso se dibujan una sobre otra. */
  encimadas: Array<[string, string]>;
}

const PASO: Record<MiraHacia, [number, number]> = { arriba: [-1, 0], abajo: [1, 0], izquierda: [0, -1], derecha: [0, 1] };

export const deLado = (m: MiraHacia): boolean => m === 'izquierda' || m === 'derecha';

/** Los cuadros que pisa una cara en el dibujo, en el orden de sus racks. */
function cuadros(c: CaraEnElMapa): Array<{ fila: number; columna: number }> {
  const n = Math.max(1, c.largo);
  return Array.from({ length: n }, (_, i) =>
    deLado(c.mira) ? { fila: c.fila + i, columna: c.columna } : { fila: c.fila, columna: c.columna + i },
  );
}

const llave = (f: number, k: number) => `${f}:${k}`;

/**
 * De la coordenada del plano a la posición del dibujo (desde 0), comprimiendo los huecos largos.
 * Devuelve también dónde quedó cada corte.
 */
function comprimir(ocupadas: ReadonlySet<number>, desde: number, hasta: number): { pos: Map<number, number>; cortes: number[]; total: number } {
  const pos = new Map<number, number>();
  const cortes: number[] = [];
  let i = 0;
  for (let v = desde; v <= hasta; ) {
    if (ocupadas.has(v)) {
      pos.set(v, i++);
      v++;
      continue;
    }
    let fin = v;
    while (fin <= hasta && !ocupadas.has(fin)) fin++;
    const n = fin - v;
    const queda = Math.min(n, HUECO_MAX);
    for (let j = 0; j < n; j++) pos.set(v + j, i + Math.min(j, queda - 1));
    if (n > HUECO_MAX) cortes.push(i + Math.floor(queda / 2));
    i += queda;
    v = fin;
  }
  return { pos, cortes, total: i };
}

/**
 * El plano recortado a lo que está ocupado, como rejilla de CSS. Sin margen: en el Mapa no se pone
 * nada, así que el aire alrededor de la tienda sólo empujaría el dibujo fuera de la pantalla.
 */
export function planoDelMapa(caras: readonly CaraEnElMapa[]): PlanoDelMapa {
  if (!caras.length) return { filas: 0, columnas: 0, caras: [], corredores: [], cortes: [], encimadas: [] };
  const huellas = new Map(caras.map((c) => [c.id, cuadros(c)]));
  const todas = [...huellas.values()].flat();
  const filasOcupadas = new Set(todas.map((q) => q.fila));
  const columnasOcupadas = new Set(todas.map((q) => q.columna));
  const pf = comprimir(filasOcupadas, Math.min(...filasOcupadas), Math.max(...filasOcupadas));
  const pk = comprimir(columnasOcupadas, Math.min(...columnasOcupadas), Math.max(...columnasOcupadas));
  // Líneas de la rejilla: orilla de inicio, centro y orilla de fin de cada cuadro.
  const fS = (f: number) => 3 * (pf.pos.get(f) as number) + 1;
  const kS = (k: number) => 3 * (pk.pos.get(k) as number) + 1;

  const ocupado = new Map<string, CaraEnElMapa[]>();
  for (const c of caras) {
    for (const q of huellas.get(c.id) ?? []) {
      const k = llave(q.fila, q.columna);
      ocupado.set(k, [...(ocupado.get(k) ?? []), c]);
    }
  }

  const lugares: LugarEnElDibujo[] = caras.map((c) => {
    const n = Math.max(1, c.largo);
    const vuelta = miraOpuesta(c.mira);
    const espalda = (huellas.get(c.id) ?? []).some((q) =>
      (ocupado.get(llave(q.fila, q.columna)) ?? []).some((o) => o.id !== c.id && o.mira === vuelta),
    );
    if (deLado(c.mira)) {
      const ini = fS(c.fila) + 1;
      return {
        id: c.id, mira: c.mira, deLado: true, espalda,
        fila: ini, filas: fS(c.fila + n - 1) + 1 - ini + 1,
        columna: kS(c.columna) + (c.mira === 'derecha' ? 2 : 0), columnas: 1,
      };
    }
    const ini = kS(c.columna) + 1;
    return {
      id: c.id, mira: c.mira, deLado: false, espalda,
      fila: fS(c.fila) + (c.mira === 'abajo' ? 2 : 0), filas: 1,
      columna: ini, columnas: kS(c.columna + n - 1) + 1 - ini + 1,
    };
  });
  lugares.sort((a, b) => a.fila - b.fila || a.columna - b.columna || a.id.localeCompare(b.id));

  const encimadas: Array<[string, string]> = [];
  const cruza = (i0: number, n0: number, i1: number, n1: number) => i0 < i1 + n1 && i1 < i0 + n0;
  lugares.forEach((a, i) =>
    lugares.slice(i + 1).forEach((b) => {
      if (cruza(a.fila, a.filas, b.fila, b.filas) && cruza(a.columna, a.columnas, b.columna, b.columnas)) encimadas.push([a.id, b.id]);
    }),
  );

  return {
    filas: 3 * pf.total,
    columnas: 3 * pk.total,
    caras: lugares,
    corredores: rotulos(caras, huellas, ocupado, fS, kS),
    cortes: [
      ...pf.cortes.map((i): CorteDelHueco => ({ eje: 'fila', linea: 3 * i + 2 })),
      ...pk.cortes.map((i): CorteDelHueco => ({ eje: 'columna', linea: 3 * i + 2 })),
    ],
    encimadas,
  };
}

/**
 * Los rótulos de los corredores. Desde cada cuadro de una cara que mira abajo (o a la derecha) se
 * camina por el aire hasta el primer cuadro ocupado: si ahí hay una cara mirando de regreso, entre
 * las dos hay un corredor. Se rotula una vez por pareja, a lo largo de los cuadros que se enfrentan
 * seguidos. Un corredor de ancho cero (dos caras pegadas) no tiene dónde rotularse.
 */
function rotulos(
  caras: readonly CaraEnElMapa[],
  huellas: ReadonlyMap<string, Array<{ fila: number; columna: number }>>,
  ocupado: ReadonlyMap<string, CaraEnElMapa[]>,
  fS: (f: number) => number,
  kS: (k: number) => number,
): RotuloDeCorredor[] {
  const filas = [...ocupado.keys()].map((k) => Number(k.split(':')[0]));
  const columnas = [...ocupado.keys()].map((k) => Number(k.split(':')[1]));
  const fMax = Math.max(...filas);
  const kMax = Math.max(...columnas);
  const out: RotuloDeCorredor[] = [];
  for (const a of caras) {
    if (a.mira !== 'abajo' && a.mira !== 'derecha') continue;
    const [df, dk] = PASO[a.mira];
    // Por cada cara de enfrente: en qué posiciones a lo largo de `a` la alcanza, y a qué distancia.
    const tramos = new Map<string, { b: CaraEnElMapa; d: number; pos: number[] }>();
    for (const q of huellas.get(a.id) ?? []) {
      for (let d = 1; q.fila + df * d <= fMax && q.columna + dk * d <= kMax; d++) {
        const aqui = ocupado.get(llave(q.fila + df * d, q.columna + dk * d));
        if (!aqui) continue;
        const b = aqui.find((o) => o.mira === miraOpuesta(a.mira) && o.id !== a.id);
        if (b && d > 1) {
          const t = tramos.get(b.id) ?? { b, d, pos: [] };
          t.pos.push(a.mira === 'abajo' ? q.columna : q.fila);
          tramos.set(b.id, t);
        }
        break;
      }
    }
    for (const { b, d, pos } of tramos.values()) {
      const [desde, hasta] = corridaMasLarga(pos);
      const letras = [...new Set([a.pasillo, b.pasillo].filter((p): p is string => !!p))].sort();
      const texto = letras.length ? `pasillo ${letras.join(' · ')}` : 'corredor';
      if (a.mira === 'abajo') {
        const f0 = fS(a.fila + 1);
        const k0 = kS(desde) + 1;
        out.push({ fila: f0, filas: fS(a.fila + d - 1) + 2 - f0 + 1, columna: k0, columnas: kS(hasta) + 1 - k0 + 1, texto, deLado: false });
      } else {
        const k0 = kS(a.columna + 1);
        const f0 = fS(desde) + 1;
        out.push({ fila: f0, filas: fS(hasta) + 1 - f0 + 1, columna: k0, columnas: kS(a.columna + d - 1) + 2 - k0 + 1, texto, deLado: true });
      }
    }
  }
  return out.sort((x, y) => x.fila - y.fila || x.columna - y.columna);
}

/** La corrida de números seguidos más larga de una lista. */
function corridaMasLarga(pos: number[]): [number, number] {
  const s = [...new Set(pos)].sort((x, y) => x - y);
  let mejor: [number, number] = [s[0], s[0]];
  let ini = s[0];
  for (let i = 1; i <= s.length; i++) {
    if (i < s.length && s[i] === s[i - 1] + 1) continue;
    const fin = s[i - 1];
    if (fin - ini > mejor[1] - mejor[0]) mejor = [ini, fin];
    ini = s[i];
  }
  return mejor;
}

/**
 * Las caras con el lugar en que se dibujan: el que alguien acomodó o, si nadie acomodó, la propuesta.
 *
 * ⛔ La propuesta sale de la rejilla vieja (`acomodoPropuesto`), donde un pasillo de 22 racks cabía en
 * una celda y lo de una cara iba en «la columna 2». A escala eso se encima, y pasarla con
 * `deLaRejillaAlPlano` ensancha cada corredor al largo de la cabecera de al lado. Aquí se arma en el
 * plano: los anaqueles uno debajo del otro, con un corredor de un cuadro, en el orden de la propuesta;
 * lo de una cara, de pie en su propia columna, a un cuadro del anaquel más largo. Si aun así no
 * cuadra, **no** se dibuja una propuesta encimada: las caras quedan sin lugar y la pantalla lo dice.
 *
 * `largo` es cuántos cuadros dibuja cada cara (puede ser más que los racks de su mueble, si hay
 * ubicaciones más allá): con eso se separa, para que nada se toque.
 */
export function carasDelDibujo(
  piezas: readonly WarehouseFixture[],
  caras: readonly FixtureFace[],
  largo: (c: FixtureFace) => number = () => 1,
): { caras: FixtureFace[]; propuesto: boolean } {
  const d = carasConAcomodoPropuesto(piezas, caras);
  if (!d.propuesto) return d;
  const racks = racksPorPieza(piezas);
  const tipo = new Map(piezas.map((p) => [p.id, p.tipo]));
  const medida = (c: FixtureFace) => Math.max(largoDeCara(c, racks.get(c.fixture_id) ?? 0), largo(c));
  const conCorredor = d.caras.filter((c) => c.fila != null && FIXTURE_KINDS[tipo.get(c.fixture_id) ?? 'anaquel']?.dosFrentes);
  const sueltas = d.caras.filter((c) => c.fila != null && !FIXTURE_KINDS[tipo.get(c.fixture_id) ?? 'anaquel']?.dosFrentes);
  const ancho = Math.max(0, ...conCorredor.map(medida));
  const lugar = new Map<string, Pick<FixtureFace, 'fila' | 'columna' | 'mira'>>();
  // En la rejilla los renglones de anaqueles son 1, 2, 3…: en el plano, con un cuadro de corredor entre medio.
  for (const c of conCorredor) lugar.set(c.id, { fila: 2 * (c.fila as number) - 1, columna: 1, mira: c.mira });
  let fila = 1;
  for (const c of sueltas.slice().sort((a, b) => (a.fila as number) - (b.fila as number))) {
    lugar.set(c.id, { fila, columna: ancho + 2, mira: 'derecha' });
    fila += medida(c) + 1;
  }
  const puestas = d.caras.map((c) => ({ ...c, ...(lugar.get(c.id) ?? {}) }));
  if (!revisarPlano(puestas, racks).ok) return { caras: caras.map((c) => ({ ...c, fila: null, columna: null, mira: null })), propuesto: false };
  return { caras: puestas, propuesto: true };
}

/**
 * En una cara de lado, los racks corren de arriba abajo: arriba y abajo recorren sus racks, y los
 * lados pasan a la cara anterior o siguiente. Se traduce la tecla y la navegación de siempre
 * (`moverFoco`) hace el resto.
 */
export function teclaEnLaCara(tecla: string, caraDeLado: boolean): string {
  if (!caraDeLado) return tecla;
  const cambio: Record<string, string> = { ArrowUp: 'ArrowLeft', ArrowDown: 'ArrowRight', ArrowLeft: 'ArrowUp', ArrowRight: 'ArrowDown' };
  return cambio[tecla] ?? tecla;
}
