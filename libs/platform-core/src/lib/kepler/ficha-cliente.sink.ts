/**
 * `[ALC.7.1]` — **Un solo primitivo para escribir la ficha de un cliente en Kepler** (ADR-056, ley 9).
 *
 * ── Por qué existe ────────────────────────────────────────────────────────────────────────────────
 * El mismo acto estaba **dos veces**, con dos formas distintas de hacer lo mismo:
 *  · `kepler-cliente-sink.adapter.ts` (`[ALC.2.7]`) **inserta** la ficha entera en 10 bases;
 *  · `kepler-telefono-cliente.adapter.ts` (`[CXC.48]`) **actualiza** UNA casilla en 9.
 * Un tercero (el **cambio**, `[ALC.7.2]`) cerraba mal la fase. Esto es el denominador: «escribí estas
 * casillas de esta clave en esta base», casilla por casilla, cada una con su renglón en `kdlogmov` y
 * su valor anterior — que es **exactamente como guarda la forma de clientes de Kepler**.
 *
 * ── Lo medido que manda el diseño ─────────────────────────────────────────────────────────────────
 *  · Kepler **no replica**: un cambio en una sucursal no llega a las otras (medido con el cliente
 *    30172 el 2026-11-20). Por eso se escribe en cada base donde la clave existe.
 *  · `kdlogmov` guarda **una fila por casilla** (usuario, fecha, hora, forma, columna, nuevo,
 *    anterior, tabla, clave). La Suite deja `SUITE` como usuario y como forma.
 *  · ⛔ `btrim()` a secas **no quita el retorno de carro**. Medido en el ODS el 2026-12-11 sobre las
 *    24,942 filas de `kdud`: la **clave `c2` no trae NINGUNO** (los dos `btrim` dan lo mismo), pero sí
 *    el nombre (36), el teléfono (233) y el RFC (209). Por eso la clave se busca con `btrim(c2)` —el
 *    SQL que `[CXC.48]` ya fijó— y los VALORES se comparan con `limpiar()`, que sí lo quita: si no,
 *    una ficha con `ABARROTES\r` guardado se reescribiría sola en cada pasada.
 *
 * ⛔ Este primitivo **no decide nada**: no mira interruptores, ni topes, ni permisos, ni abre
 * transacciones. Eso es de quien llama (ley 7: la capa que traduce no decide).
 */

// Ley 9: el capturista con el que la Suite firma en Kepler ya existe; no se inventa otro.
import { CAPTURISTA_SUITE } from './kepler-servidor';

/** Una casilla de `md.kdud` con el valor que debe quedar. `columna` se valida contra la lista blanca. */
export interface CasillaFicha {
  columna: string;
  valor: string;
}

/** Qué le pasó a UNA casilla. `ya_estaba` no es error: repetir el acto no duplica nada. */
export interface ResultadoCasilla {
  columna: string;
  estado: 'escrita' | 'ya_estaba';
  anterior: string;
  nuevo: string;
}

/**
 * `no_esta` = la clave no vive en esa base (no se da de alta a nadie desde aquí).
 * `ya_estaba` = ninguna casilla cambió. `parcial` = unas cambiaron y otras ya estaban.
 */
export type EstadoFichaEnBase = 'escrita' | 'parcial' | 'ya_estaba' | 'no_esta';

export interface ResultadoFichaEnBase {
  servidor: string;
  estado: EstadoFichaEnBase;
  casillas: ResultadoCasilla[];
}

/** Lo poco que este primitivo le pide a su cliente de Postgres (uno real o uno de prueba). */
export interface ClienteSqlKepler {
  query(sql: string, valores?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;
}

/**
 * Las casillas de `md.kdud` que la Suite puede escribir. ⛔ `c1` y `c2` **no están y no se agregan**:
 * `c2` es la clave —la identidad de la ficha— y cambiarla no es editar un cliente, es inventar otro.
 * El mapa de qué es cada una vive en `CASILLAS_KEPLER` (`alta-clientes.contract.ts`).
 */
export const CASILLAS_ESCRIBIBLES = new Set([
  'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11',
  'c12', 'c13', 'c14', 'c15', 'c16', 'c17', 'c27', 'c30',
]);


/**
 * `[ALC.7.2]` Las casillas que el **CAMBIO** de una ficha puede tocar: sólo **identidad** —quién es el
 * cliente y cómo se le encuentra—. Es un subconjunto a propósito, y tiene que coincidir letra por letra
 * con lo que concede `ops/prod/kepler-grants/alc72_cambio_ficha_cliente.sql`: si el código deja pasar una
 * casilla que el GRANT no concede, Kepler contesta un error de permisos crudo en vez de un aviso útil.
 *
 * ⛔ Fuera quedan `c12` vendedor, `c13` grupo, `c14` zona, `c15` límite de crédito, `c16` plazo y `c17`
 * descuento: mueven dinero o la relación comercial, y su divergencia entre sucursales puede ser legítima
 * (medido el 2026-12-11: el vendedor difiere en 351 de 2,802 claves, el límite en 222). Abrirlas es otra
 * decisión, con su propio GRANT y su propio permiso.
 *
 * ⚠️ `CASILLAS_ESCRIBIBLES` es más ancha porque el **alta** sí escribe la ficha entera. Quien decide qué
 * casillas manda es el acto, no el primitivo (ley 7: la capa que traduce no decide).
 */
export const CASILLAS_IDENTIDAD = new Set(['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'c27', 'c30']);

/** Igual que Kepler: sin espacios, sin tabuladores y **sin el retorno de carro** que `btrim()` deja. */
export function limpiar(v: unknown): string {
  return v == null ? '' : String(v).replace(/[\s\u00a0]+$/u, '').replace(/^[\s\u00a0]+/u, '');
}

/**
 * Valida el lote antes de tocar la base: una columna fuera de la lista blanca, repetida o con nombre
 * que no es `c<n>` **aborta todo**, porque el nombre se interpola en el SQL.
 */
export function revisarCasillas(casillas: CasillaFicha[]): { ok: true } | { ok: false; motivo: string } {
  if (!casillas.length) return { ok: false, motivo: 'No hay ninguna casilla que escribir.' };
  const vistas = new Set<string>();
  for (const { columna } of casillas) {
    if (!/^c\d{1,2}$/.test(columna)) return { ok: false, motivo: `Casilla con nombre inválido: ${columna}` };
    if (!CASILLAS_ESCRIBIBLES.has(columna)) return { ok: false, motivo: `La Suite no escribe ${columna} de kdud.` };
    if (vistas.has(columna)) return { ok: false, motivo: `La casilla ${columna} viene dos veces.` };
    vistas.add(columna);
  }
  return { ok: true };
}

/**
 * **La escritura en UNA base**, dentro de la transacción que ya abrió quien llama; no hace COMMIT.
 * Lee la fila con `FOR UPDATE`, escribe **sólo las casillas que de verdad cambian** y deja un renglón
 * de `kdlogmov` por cada una, con su valor anterior.
 *
 * @param comparar  cómo decidir si una casilla «ya estaba». Por omisión, texto limpio contra texto
 *                  limpio. El teléfono compara por dígitos: eso lo pasa quien llama, no se adivina acá.
 */
export async function escribirCasillasEnBase(
  c: ClienteSqlKepler,
  servidor: string,
  clave: string,
  casillas: CasillaFicha[],
  comparar: (anterior: string, nuevo: string, columna: string) => boolean = (a, b) => a === b,
): Promise<ResultadoFichaEnBase> {
  const revision = revisarCasillas(casillas);
  if (!revision.ok) throw new Error(`[ALC.7.1] ${revision.motivo}`);

  const columnas = casillas.map((x) => x.columna);
  const fila = (await c.query(
    `SELECT ${columnas.join(', ')} FROM md.kdud WHERE btrim(c2) = $1 FOR UPDATE`,
    [clave],
  )).rows[0];
  if (!fila) return { servidor, estado: 'no_esta', casillas: [] };

  const out: ResultadoCasilla[] = [];
  const cambian: CasillaFicha[] = [];
  for (const { columna, valor } of casillas) {
    const anterior = limpiar(fila[columna]);
    const nuevo = limpiar(valor);
    if (comparar(anterior, nuevo, columna)) out.push({ columna, estado: 'ya_estaba', anterior, nuevo });
    else {
      out.push({ columna, estado: 'escrita', anterior, nuevo });
      cambian.push({ columna, valor: nuevo });
    }
  }

  if (cambian.length) {
    // Un solo UPDATE: la fila ya está bloqueada y así no hay estados intermedios visibles.
    const sets = cambian.map((x, i) => `${x.columna} = $${i + 2}`).join(', ');
    await c.query(
      `UPDATE md.kdud SET ${sets} WHERE btrim(c2) = $1`,
      [clave, ...cambian.map((x) => x.valor)],
    );
    // Un renglón de bitácora POR CASILLA: es la forma en que la pantalla de Kepler lo guarda.
    for (const { columna } of cambian) {
      const r = out.find((x) => x.columna === columna) as ResultadoCasilla;
      // La columna va interpolada, no atada: ya pasó la lista blanca (`/^c\\d{1,2}$/`), y así el SQL
      // queda letra por letra como el que [CXC.48] fijó en su prueba.
      await c.query(
        `INSERT INTO md.kdlogmov (c1, c2, c3, c4, c5, c6, c7, c8, c9)
         VALUES ($1, (now() AT TIME ZONE 'America/Mexico_City')::date,
                 to_char(now() AT TIME ZONE 'America/Mexico_City', 'HH24:MI:SS'),
                 $1, '${columna.slice(1)}', $2, $3, 'kdud', $4)`,
        [CAPTURISTA_SUITE, r.nuevo, r.anterior, `'${clave}'`],
      );
    }
  }

  const escritas = out.filter((x) => x.estado === 'escrita').length;
  const estado: EstadoFichaEnBase =
    escritas === 0 ? 'ya_estaba' : escritas === out.length ? 'escrita' : 'parcial';
  return { servidor, estado, casillas: out };
}
