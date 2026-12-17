/**
 * `[ALC.10.4.1]` **Cuánto falta para que el catálogo de clientes quede ordenado**, contra su meta.
 *
 * Una clave de Kepler está resuelta cuando la ficha ya cuadra en Kepler (`kepler`) o cuando una
 * persona decidió su grupo repetido (`person`, D-g). Lo demás está pendiente y dice por qué.
 * ⛔ El RFC no viaja: es un dato fiscal y no hace falta para decidir a dónde ir.
 */

/** Con qué empieza la clave: las que llevan C son las de crédito. La meta es distinta para cada una. */
export type IdentityKeyGroup = 'C' | 'numeric' | 'other';

export type IdentityResolution =
  /** La ficha ya cuadra en Kepler. */
  | 'kepler'
  /** Una persona decidió el grupo repetido y con eso quedó resuelta. */
  | 'person'
  | 'pending'
  /** Cuenta interna: no entra a la meta. */
  | 'excluded';

export type IdentityPendingReason =
  /** Comparte RFC con otra clave y nadie ha decidido. */
  | 'undecided'
  /** Se decidió, y después entró otra clave al mismo RFC. */
  | 'reopened'
  /** «Es el mismo», pero la clave retirada sigue vendiendo. */
  | 'retired_still_selling'
  /** Su ficha dice cosas distintas según la sucursal. */
  | 'divergent'
  /** La misma clave tiene dos RFC propios según la sucursal. */
  | 'two_rfc';

export interface IdentityProgressKey {
  code: string;
  name: string | null;
  group: IdentityKeyGroup;
  resolution: IdentityResolution;
  reason: IdentityPendingReason | null;
  /** Qué datos no coinciden entre sucursales («Nombre, RFC»), si alguno. */
  divergent_labels: string | null;
  /** Las demás claves de su grupo repetido; vacío si no comparte RFC. */
  shares_with: string[];
}

export interface IdentityGoal {
  target_pct: number;
  /** El porcentaje en claves, redondeado hacia arriba: con 96 % de 1,869 hacen falta 1,795. */
  target_codes: number;
  /** `YYYY-MM-DD`. */
  due_date: string;
  owner_area: string;
}

export interface IdentityProgressGroup {
  group: Exclude<IdentityKeyGroup, 'other'>;
  /** Claves que vendieron en la ventana y no son cuentas internas: el denominador de la meta. */
  active: number;
  by_kepler: number;
  by_person: number;
  pending: number;
  pending_by_reason: Record<IdentityPendingReason, number>;
  /** `null` si no hay una meta vigente: no se inventa una. */
  goal: IdentityGoal | null;
  /** Cuántas faltan para la meta (nunca negativo); `null` sin meta. */
  missing: number | null;
}

/** `GET /commercial/customer-identity/progress` */
export interface IdentityProgress {
  groups: IdentityProgressGroup[];
  /** Activas que no cuentan para ninguna meta. Se dicen para que la suma cuadre. */
  outside_goal: { internal: number; other: number };
  /** Todas las claves activas: de aquí se abre cada cifra. */
  keys: IdentityProgressKey[];
  /** Días de venta con los que una clave se considera activa. */
  window_days: number;
  /** Último cambio que llegó del maestro de clientes de Kepler; `null` si no se sabe. */
  kepler_as_of: string | null;
}
