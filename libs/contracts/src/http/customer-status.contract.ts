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
  /**
   * **D26 (a)**: un acto, tres efectos — el libro (el registro, siempre), la ficha de la Suite (si
   * la clave tiene una) y Kepler (todavía pendiente). `null` = la clave vive sólo en Kepler y no
   * hay ficha que apagar, que no es lo mismo que no haberlo hecho.
   */
  efecto_en_la_suite: EfectoEnLaSuite | null;
}

/** Lo que el acto movió en la sombra de la Suite. Se cuenta, no se supone. */
export interface EfectoEnLaSuite {
  /** La ficha quedó apagada (o devuelta). `false` = ya estaba así; el acto no la volvió a tocar. */
  ficha_movida: boolean;
  /**
   * Cuántos accesos al portal B2B se apagaron. ⛔ En una **reactivación** siempre es `0`: devolver
   * la ficha no reabre el acceso — volver a dar una llave es otra decisión, y hacerlo en silencio
   * sería darla sin que nadie la pida.
   */
  accesos_apagados: number;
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
  /**
   * Lo que la Suite guarda de esa clave, cuando la tiene. `null` = **sólo vive en Kepler**, que no
   * es lo mismo que «sin ruta» ni «sin crédito»: la pantalla lo dice, no pinta ceros.
   */
  suite: FichaEnLaSuite | null;
  /**
   * Cuántas fichas **vivas** tiene esa clave en la Suite. Medido el 2026-12-11: **9 claves tienen
   * 2** y no hay índice único que lo impida. `suite` trae una (la más vieja); este número dice que
   * hay otra, en vez de esconderla.
   */
  fichas_en_la_suite: number;
}

/** Lo que la Suite sabe de una clave del maestro. Todo opcional: su ficha puede estar a medias. */
export interface FichaEnLaSuite {
  id: string;
  code: string | null;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  ruta: string | null;
  route_id: string | null;
  store_id: string | null;
  /** Límite de crédito **en pesos y sin impuestos**, como lo guarda la ficha. */
  credito_mxn: number | null;
  dias_plazo: number | null;
  activa: boolean;
  /** Usuario del portal B2B enlazado y **activo**. `null` = no tiene acceso abierto. */
  portal_usuario: string | null;
}

/**
 * `[AUD-UI.12]` — Por qué se mira el maestro. Cada vista es un trabajo distinto, no un adorno:
 * sin ellas, las claves que no cuadran sólo se encuentran recorriendo 128 páginas de 25.
 *
 * ⚠️ `no_coinciden` filtra por lo que la vista del maestro expone —**nombre o RFC**—, que no es
 * toda la divergencia: hay claves que difieren sólo en teléfono, dirección, correo o CP. El
 * universo completo vive en `/comercial/fichas-que-no-coinciden`, y la pantalla lo declara en vez
 * de dejar creer que éstas son todas. Unir la divergencia completa aquí costaba **854 ms por
 * página contra 335** (medido en prod el 2026-12-14), y la pagaba toda búsqueda.
 */
export type VistaDelMaestro = 'todas' | 'no_coinciden' | 'sin_ficha' | 'bajas';

/** Cuántas claves hay en cada vista, sobre el universo COMPLETO y no sobre la página. */
export interface ConteosDelMaestro {
  todas: number;
  /** Difieren en **nombre o RFC** entre las bases donde viven. */
  no_coinciden: number;
  /** Viven en Kepler y **no tienen ficha** en la Suite. */
  sin_ficha: number;
  /** Tienen una baja asentada en el libro de `[ALC.7.13]`. */
  bajas: number;
}

/** El resultado de buscar en el maestro. El total y la página se declaran: nada se corta en silencio. */
export interface BusquedaMaestro {
  items: FichaClienteMaestro[];
  /** Cuántas claves coinciden en total, no cuántas se devuelven. */
  total: number;
  pagina: number;
  por_pagina: number;
  /** `true` = hay más que las que se ven. La pantalla lo dice, no lo esconde. */
  hay_mas: boolean;
  /** La vista aplicada, dicha por el servidor: la pantalla no adivina cuál contestó. */
  vista: VistaDelMaestro;
  /** `[AUD-UI.12]` El tamaño de cada vista, para que su rótulo diga cuánto trabajo hay detrás. */
  conteos: ConteosDelMaestro;
}
