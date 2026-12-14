import { Injectable } from '@nestjs/common';
import { TenantKnexService } from '@megadulces/platform-core';
import type {
  BusquedaMaestro,
  ConteosDelMaestro,
  FichaClienteMaestro,
  FichaEnLaSuite,
  VistaDelMaestro,
} from '@megadulces/contracts';
import { normalizarClave } from './customer-status.rules';

/** Lo poco que este servicio le pide a Knex. Tipado a mano para no pasar `any`. */
type Fila = Record<string, unknown>;
interface Crudo {
  raw(sql: string, valores?: unknown[]): Promise<{ rows: Fila[] }>;
}

const texto = (x: unknown): string | null =>
  x === null || x === undefined || x === '' ? null : String(x);

/** Los `numeric` de Postgres llegan como **string** por JSON: sin esto el dinero se pinta mal. */
const numero = (x: unknown): number | null =>
  x === null || x === undefined || x === '' ? null : Number(x);

/** Lo que la Suite guarda de la clave. `null` cuando no tiene ficha: no es «sin ruta», es sin ficha. */
function aSuite(f: Fila): FichaEnLaSuite | null {
  const id = texto(f['s_id']);
  if (!id) return null;
  return {
    id,
    code: texto(f['s_code']),
    nombre: texto(f['s_nombre']),
    email: texto(f['s_email']),
    telefono: texto(f['s_telefono']),
    ruta: texto(f['s_ruta']),
    route_id: texto(f['s_route_id']),
    store_id: texto(f['s_store_id']),
    credito_mxn: numero(f['s_credito']),
    dias_plazo: numero(f['s_dias']),
    activa: f['s_activa'] === true,
    portal_usuario: texto(f['s_portal']),
  };
}
/**
 * La vista deja el estado en `NULL` cuando la clave no tiene ningún evento en el libro. Eso **no es
 * «no medido»**: es la regla del dominio —sin evento, el cliente está activo— y la misma que ya
 * aplica `customer-status.rules.ts`. Por eso acá se resuelve a `'activo'` y no a un guion.
 */
function aFicha(f: Fila): FichaClienteMaestro {
  return {
    clave: String(f['clave']),
    nombre: texto(f['nombre']),
    rfc: texto(f['rfc']),
    telefono: texto(f['telefono']),
    bases: Number(f['bases'] ?? 0),
    sucursales: Array.isArray(f['sucursales']) ? (f['sucursales'] as string[]) : [],
    nombres_distintos: Number(f['nombres_distintos'] ?? 0),
    rfcs_distintos: Number(f['rfcs_distintos'] ?? 0),
    estado: f['estado'] === 'baja' ? 'baja' : 'activo',
    motivo: texto(f['motivo']),
    desde: f['desde'] ? new Date(f['desde'] as string).toISOString() : null,
    kepler_estado: (texto(f['kepler_estado']) as FichaClienteMaestro['kepler_estado']) ?? null,
    customer_id: texto(f['customer_id']),
    fichas_en_la_suite: Number(f['fichas_en_la_suite'] ?? 0),
    suite: aSuite(f),
  };
}

/**
 * La vista del maestro **más** lo que la Suite guarda de esa clave, cuando la tiene. El join vive
 * acá y no en la vista a propósito: la vista es C0 (el maestro del ODS, 3,177 claves) y mezclarle
 * las columnas de la Suite la volvería dos cosas. `LATERAL` toma **un** usuario de portal activo,
 * no multiplica la fila si hubiera dos.
 */
const FUENTE = `
      SELECT m.*,
             c.id                   AS s_id,
             c.code                 AS s_code,
             c.name                 AS s_nombre,
             c.email                AS s_email,
             c.phone                AS s_telefono,
             c.sales_route          AS s_ruta,
             c.route_id             AS s_route_id,
             c.store_id             AS s_store_id,
             c.credit_limit         AS s_credito,
             c.payment_terms_days   AS s_dias,
             c.active               AS s_activa,
             u.username             AS s_portal
        FROM commercial.v_cliente_maestro m
        LEFT JOIN commercial.customers c
               ON c.id = m.customer_id
        LEFT JOIN LATERAL (
               SELECT x.username FROM identity.users x
                WHERE x.customer_id = c.id AND x.activo
                ORDER BY x.username LIMIT 1
             ) u ON TRUE
`;

/**
 * `[AUD-UI.12]` — El predicado de cada vista, en un solo lugar. La pantalla manda un **nombre**, no
 * un SQL: así el rótulo que lee la persona y las filas que recibe salen de la MISMA definición, y
 * el conteo de la pestaña no puede decir una cosa y la lista otra.
 *
 * ⚠️ `no_coinciden` es **nombre o RFC**, que es lo que `v_cliente_maestro` sabe. No es toda la
 * divergencia: `v_cliente_divergencia_kepler` ve también teléfono, dirección, correo y CP, y da
 * **324 claves contra 243** (medido en prod el 2026-12-14). Unirla acá costaba **854 ms por página
 * contra 335**, y la pagaba toda búsqueda aunque nadie usara el filtro: la pantalla **declara** la
 * diferencia y ofrece el camino a `/comercial/fichas-que-no-coinciden`, en vez de dejar creer que
 * éstas son todas (ley 12).
 */
const PREDICADO: Record<VistaDelMaestro, string> = {
  todas: 'TRUE',
  no_coinciden: '(nombres_distintos > 1 OR rfcs_distintos > 1)',
  sin_ficha: 'customer_id IS NULL',
  bajas: "estado = 'baja'",
};

/** Las vistas que existen. Una vista inventada en la URL cae a `todas`, nunca a una lista vacía. */
export const VISTAS_DEL_MAESTRO = Object.keys(PREDICADO) as VistaDelMaestro[];

/** Traduce lo que llega de afuera a una vista real. Sin esto, un typo devolvería cero filas. */
export const normalizarVista = (v: unknown): VistaDelMaestro =>
  VISTAS_DEL_MAESTRO.includes(v as VistaDelMaestro) ? (v as VistaDelMaestro) : 'todas';

/**
 * `[ALC.7.14]` — **Encontrar un cliente cualquiera del maestro, y ver su ficha.**
 *
 * Plan: §7.13 del anexo del concentrador. Lee `commercial.v_cliente_maestro`, que deriva del ODS
 * las **3,177** claves de `kepler_ods.kdud` — no las 1,542 que alcanza `commercial.customers`, que
 * es el 48.6 % y una sombra que no llega a Kepler.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────
 * ⛔ **CORRECCIÓN del 2026-12-11, el mismo día.** Primero escribí acá que «ninguna pantalla dejaba
 * llegar a una clave del maestro» y que la **D** «no tenía puerta». **Las dos cosas son falsas**, y
 * el error fue mío: busqué los archivos de pantalla por la palabra «cliente» y el archivo se llama
 * `comercial-customers.component.ts`, en inglés. Lo que hay, medido:
 *
 * `/comercial/customers` («Clientes B2B», 978 líneas, viva) es un ciclo completo sobre
 * `commercial.customers`: crear, buscar, editar, **desactivar** con su confirmación, y el acceso al
 * portal. O sea que la **D** sí tiene puerta — **sobre la sombra, no sobre el maestro**.
 *
 * Lo que esa pantalla NO alcanza, y por eso esta vista existe igual:
 *   · **1,643 de las 3,177 claves del maestro quedan fuera** (llega a 1,539);
 *   · no dice en cuántas bases de Kepler vive una ficha ni si difieren entre sí;
 *   · su «desactivar» escribe `deleted_at` en la Suite y **no llega a Kepler**.
 *
 * Y lo que sí se sostuvo de la medición anterior, ahora con mejor instrumento: **el ciclo de esa
 * pantalla nunca lo ejerció una persona**. En los 72 días que cubre `analytics.ui_usage`, esos dos
 * endpoints tienen **7,043 llamadas y las 7,043 son `GET`**: cero `POST`, cero `PATCH`, cero
 * `DELETE`. Se mira, no se escribe.
 *
 * ⛔ **No elige por nadie.** Cuando las bases no coinciden en el nombre o el RFC, publica
 * `nombres_distintos` / `rfcs_distintos` y deja que la pantalla lo diga; el detalle casilla por
 * casilla ya vive en la bandeja de divergencia. Elegir un valor en silencio sería dibujar una
 * verdad que no hay (ley 12).
 */
@Injectable()
export class CustomerMaestroService {
  /** Cuántas filas trae una página si nadie pide otra cosa. El tope duro es 200. */
  static readonly POR_PAGINA = 50;

  constructor(private readonly tk: TenantKnexService) {}

  /**
   * Busca por clave, nombre o RFC. Sin texto devuelve las primeras por clave, **no una lista
   * vacía**: una lista que sólo aparece al buscar no existe para quien entra por primera vez.
   *
   * `[AUD-UI.12]` Los **cuatro conteos** salen de la misma consulta que el total y llevan el filtro
   * de texto aplicado, pero **no** el de la vista: así cada pestaña dice cuánto hay *dentro de lo
   * que se está buscando*, y el total de la vista actual es su propio conteo —no hay forma de que
   * el rótulo diga 243 y la lista traiga otra cosa. Cuesta **+41 ms** sobre los 153 del `count(*)`
   * de antes (medido en prod el 2026-12-14): una consulta menos que pedirlos por separado.
   */
  async buscar(
    busqueda: string | undefined,
    vista: VistaDelMaestro = 'todas',
    pagina = 1,
    porPagina = CustomerMaestroService.POR_PAGINA,
  ): Promise<BusquedaMaestro> {
    const q = (busqueda ?? '').trim();
    const v = normalizarVista(vista);
    const pag = Math.max(1, Math.trunc(Number(pagina) || 1));
    const tam = Math.min(200, Math.max(1, Math.trunc(Number(porPagina) || CustomerMaestroService.POR_PAGINA)));
    const salto = (pag - 1) * tam;
    return this.tk.run(async (trxKnex) => {
      const trx = trxKnex as unknown as Crudo;
      const filtros: string[] = [];
      const valores: unknown[] = [];
      if (q) {
        const like = `%${q}%`;
        filtros.push('(clave ILIKE ? OR nombre ILIKE ? OR rfc ILIKE ? OR clave = ?)');
        valores.push(like, like, like, normalizarClave(q));
      }
      /** El texto, sin la vista: es el universo sobre el que se cuentan las cuatro pestañas. */
      const dondeTexto = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';
      const dondeVista = filtros.concat(PREDICADO[v] === 'TRUE' ? [] : [PREDICADO[v]]);
      const donde = dondeVista.length ? `WHERE ${dondeVista.join(' AND ')}` : '';

      const cuenta = await trx.raw(
        `SELECT count(*) FILTER (WHERE ${PREDICADO['todas']})::int        AS todas,
                count(*) FILTER (WHERE ${PREDICADO['no_coinciden']})::int AS no_coinciden,
                count(*) FILTER (WHERE ${PREDICADO['sin_ficha']})::int    AS sin_ficha,
                count(*) FILTER (WHERE ${PREDICADO['bajas']})::int        AS bajas
           FROM (${FUENTE}) q ${dondeTexto}`,
        valores,
      );
      const filas = await trx.raw(
        `SELECT * FROM (${FUENTE}) q ${donde}
          ORDER BY (estado = 'baja') DESC, clave ASC
          LIMIT ${tam} OFFSET ${salto}`,
        valores,
      );
      const c = cuenta.rows[0] ?? {};
      const conteos: ConteosDelMaestro = {
        todas: Number(c['todas'] ?? 0),
        no_coinciden: Number(c['no_coinciden'] ?? 0),
        sin_ficha: Number(c['sin_ficha'] ?? 0),
        bajas: Number(c['bajas'] ?? 0),
      };
      const n = conteos[v];
      return {
        items: filas.rows.map(aFicha),
        total: n,
        pagina: pag,
        por_pagina: tam,
        hay_mas: n > salto + filas.rows.length,
        vista: v,
        conteos,
      };
    });
  }

  /** Una ficha. `null` si la clave no existe en ninguna base: no se inventa una vacía. */
  async ficha(codigo: string): Promise<FichaClienteMaestro | null> {
    const clave = normalizarClave(codigo);
    return this.tk.run(async (trxKnex) => {
      const trx = trxKnex as unknown as Crudo;
      const r = await trx.raw(`SELECT * FROM (${FUENTE}) q WHERE clave = ?`, [clave]);
      return r.rows[0] ? aFicha(r.rows[0]) : null;
    });
  }
}
