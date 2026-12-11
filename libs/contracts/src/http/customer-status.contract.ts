import type { GravedadHallazgo } from './alta-clientes.contract';

/**
 * `[ALC.7.13]` — **La baja de un cliente del maestro, y su reactivación.** Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_ALC_ANEXO_CONCENTRADOR_2026-12-03.md` §7.12, decisión **D25 (a)**.
 *
 * El acto se llavea por la **clave de Kepler** (`kdud.c2`), no por el `id` de la Suite: así alcanza
 * a las 3,176 claves del maestro y no al 48.6 % que hoy tiene fila en `commercial.customers`.
 *
 * ⚠️ **D23 sigue abierta** (qué impide dar de baja: deber dinero, pedidos sin surtir, o nada). Hasta
 * que se decida, nada de eso **bloquea**: se devuelve como `aviso` y quien da de baja tiene que
 * reconocerlo (`confirmar_avisos`). Así ningún aviso se ignora en silencio y la decisión queda donde
 * va, en una persona, no escondida en el código.
 */

/** Lo que le pasa a una ficha. No hay un tercer verbo: una baja se revierte, no se corrige (ley 3). */
export type AccionEstadoCliente = 'baja' | 'reactivacion';

/** Cómo quedó el efecto en Kepler. `pendiente` es lo que nace hoy: el GRANT de `UPDATE` no existe. */
export type EstadoKeplerBaja = 'pendiente' | 'aplicado' | 'parcial' | 'omitido' | 'rechazado';

export interface HallazgoEstadoCliente {
  campo: string;
  gravedad: GravedadHallazgo;
  mensaje: string;
}

/** Lo que la pantalla manda para asentar el acto. */
export interface CambioEstadoClienteBody {
  /** `kdud.c2`. Se normaliza antes de usarse: recorte y mayúsculas. */
  erp_customer_code: string;
  motivo: string;
  /** Reconoce los avisos que devolvió la revisión. Sin esto, un acto con avisos no se asienta. */
  confirmar_avisos?: boolean;
}

/** El estado vigente de una clave: el último evento de su libro. */
export interface EstadoClienteVigente {
  erp_customer_code: string;
  /** `activo` también es lo que devuelve una clave **sin un solo evento**: ésa es la lectura correcta. */
  status: 'activo' | 'baja';
  ultima_accion: AccionEstadoCliente | null;
  motivo: string | null;
  desde: string | null;
  por: string | null;
  kepler_status: EstadoKeplerBaja | null;
  kepler_aplicado_el: string | null;
  kepler_nota: string | null;
  /** En cuántas bases de Kepler vive esa clave. `null` = no se pudo medir, no cero. */
  bases_kepler: number | null;
}

/** Lo que contesta el servidor al asentar (o al negarse a asentar). */
export interface ResultadoCambioEstadoCliente {
  /** `asentado` escribió una fila; `ya_estaba` no escribió nada y no es un error (repetir no duplica). */
  resultado: 'asentado' | 'ya_estaba' | 'rechazado';
  evento_id: string | null;
  estado: EstadoClienteVigente;
  hallazgos: HallazgoEstadoCliente[];
  /**
   * ⚠️ Siempre verdadero por ahora: el efecto en Kepler no se aplica (falta el GRANT de `UPDATE`
   * sobre `md.kdud`). Se declara en vez de pintarse de verde.
   */
  kepler_pendiente: boolean;
}

// ── `[ALC.7.14]` La ficha de cualquier cliente del maestro ──────────────────────────────────
//
// Hasta esta rebanada no existía forma de llegar a una clave del maestro: la bandeja de
// divergencia sólo tiene las que difieren y la de duplicados sólo las que comparten RFC. Sin
// esto, la **R** del ciclo sólo se alcanza por el problema y la **D** no tiene puerta.

/** Una clave del maestro, como la ve `commercial.v_cliente_maestro`. */
export interface FichaClienteMaestro {
  /** La clave de Kepler, que es la llave del maestro (`kdud.c2`). */
  clave: string;
  /** El nombre de la sucursal más baja. ⚠️ Si `nombres_distintos > 1`, las bases NO coinciden. */
  nombre: string | null;
  rfc: string | null;
  telefono: string | null;
  /** En cuántas de las nueve bases vive la ficha. */
  bases: number;
  sucursales: string[];
  /** Cuántos nombres distintos tienen las bases para esta clave. `1` = todas dicen lo mismo. */
  nombres_distintos: number;
  rfcs_distintos: number;
  /** Derivado del libro de `[ALC.7.13]`: una clave sin ningún evento está **activa**. */
  estado: 'activo' | 'baja';
  motivo: string | null;
  desde: string | null;
  kepler_estado: EstadoKeplerBaja | null;
  /** `null` = la ficha vive sólo en Kepler y no tiene espejo en la Suite. */
  customer_id: string | null;
}

/** El resultado de buscar en el maestro. El tope se declara: una lista que se corta lo dice. */
export interface BusquedaMaestro {
  items: FichaClienteMaestro[];
  /** Cuántas claves coinciden en total, no cuántas se devuelven. */
  total: number;
  /** Cuántas se devuelven como mucho. */
  tope: number;
  /** `true` = hay más que las que se ven. La pantalla lo dice, no lo esconde. */
  hay_mas: boolean;
}
