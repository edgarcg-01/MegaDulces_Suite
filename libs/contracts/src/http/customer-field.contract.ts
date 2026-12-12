import type { GravedadHallazgo } from './alta-clientes.contract';

/**
 * `[ALC.7.2]` — **Corregir la ficha de un cliente** (la U del ciclo). Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_ALC_ANEXO_CONCENTRADOR_2026-12-03.md` §7.4 (el acto **U**) y
 * **D27**, firmada por Edgar el 2026-12-11: **sólo identidad**.
 *
 * Como la baja, el acto se llavea por la **clave de Kepler** (`kdud.c2`) y no por el `id` de la
 * Suite: así alcanza a las 3,176 claves del maestro y no al 48.6 % que tiene fila en
 * `commercial.customers`.
 *
 * ⚠️ **El valor anterior no es uno**: es el de cada base. Medido el 2026-12-11 sobre las 2,802
 * claves que viven en dos o más bases, difieren el nombre en 202, la dirección en 178, el RFC en
 * 244 y el teléfono en 101. Por eso el resultado del acto viene **por sucursal**.
 */

/** Las once casillas de identidad de `md.kdud` que se pueden corregir (D27). */
export type CasillaFichaCliente =
  | 'c3'   // nombre
  | 'c4'   // dirección, primer renglón
  | 'c5'   // dirección, segundo renglón
  | 'c6'   // estado
  | 'c7'   // teléfono 1
  | 'c8'   // teléfono 2
  | 'c9'   // teléfono 3
  | 'c10'  // RFC
  | 'c11'  // email
  | 'c27'  // código postal
  | 'c30'; // CURP

/** El rótulo de cada casilla, para que ninguna pantalla invente el suyo (ley 12). */
export const ROTULO_CASILLA: Readonly<Record<CasillaFichaCliente, string>> = Object.freeze({
  c3: 'Nombre',
  c4: 'Calle y número',
  c5: 'Colonia',
  c6: 'Estado',
  c7: 'Teléfono 1',
  c8: 'Teléfono 2',
  c9: 'Teléfono 3',
  c10: 'RFC',
  c11: 'Correo',
  c27: 'Código postal',
  c30: 'CURP',
});

/** Cómo quedó el efecto en Kepler. `pendiente` es lo que nace hoy: el GRANT `alc72` no se ha corrido. */
export type EstadoKeplerCambio =
  | 'pendiente'
  | 'aplicado'
  | 'ya_estaba'
  | 'no_esta'
  | 'omitido'
  | 'rechazado';

export interface HallazgoCambioFicha {
  /** La casilla que lo provoca, o `''` cuando es del acto entero. */
  campo: string;
  gravedad: GravedadHallazgo;
  mensaje: string;
}

/** Una casilla y lo que debe decir. El valor llega crudo; se normaliza en un solo lugar. */
export interface CasillaPedida {
  campo: CasillaFichaCliente;
  valor: string;
}

/** Lo que la pantalla manda para corregir una ficha. */
export interface CambioFichaClienteBody {
  /** `kdud.c2`. Se normaliza antes de usarse: recorte y mayúsculas. */
  erp_customer_code: string;
  cambios: CasillaPedida[];
  motivo: string;
  /** Reconoce los avisos que devolvió la revisión. Sin esto, un acto con avisos no se asienta. */
  confirmar_avisos?: boolean;
}

/** Lo que una casilla dice HOY en una base, antes de tocarla. */
export interface CasillaEnSucursal {
  /** El código de dos dígitos. La pantalla lo muestra **por nombre** (ley 17). */
  branch: string;
  /** `null` = no se pudo leer. Vacío = la casilla está vacía. Nunca se dibuja un cero. */
  valor: string | null;
}

/** Qué dice cada base de una casilla, y si discrepan entre ellas. */
export interface CasillaAntesDelCambio {
  campo: CasillaFichaCliente;
  rotulo: string;
  sucursales: CasillaEnSucursal[];
  /** `true` cuando dos bases dicen cosas distintas: igualarlas es parte del acto. */
  divergente: boolean;
}

/** Cómo quedó una casilla en una base después del acto. */
export interface ResultadoCasillaSucursal {
  branch: string;
  campo: CasillaFichaCliente;
  anterior: string | null;
  nuevo: string;
  estado: EstadoKeplerCambio;
  nota: string | null;
}

/** La respuesta del acto. `rechazado` cuando un hallazgo bloquea o falta reconocer los avisos. */
export interface ResultadoCambioFicha {
  resultado: 'asentado' | 'rechazado';
  request_id: string | null;
  erp_customer_code: string;
  hallazgos: HallazgoCambioFicha[];
  /** Lo asentado en el libro, una entrada por casilla y por base. */
  resultados: ResultadoCasillaSucursal[];
  /**
   * ⚠️ `true` mientras el efecto en Kepler no se aplique: la ficha allá sigue diciendo lo de antes.
   * La pantalla lo dice con todas sus letras en vez de pintarlo de verde (ley 12).
   */
  kepler_pendiente: boolean;
}
