/**
 * `[OBS.0.3]` — **De qué buzón sale un correo de la Suite.** La parte pura: sin base, sin Nest.
 *
 * Nace porque Edgar pidió (2026-12-03) que los correos salieran «desde el correo administrativo de cada
 * usuario», y al medir el directorio resultó que **ese correo no es de cada usuario**: de las 50 cuentas del
 * dominio, 37 son buzones de función (áreas y las ocho sucursales) y sólo 13 llevan el nombre de una persona.
 * El correo de la empresa está organizado **por puesto y por plaza**.
 *
 * ⭐ Vive en `libs/` y no dentro de Mesa de Servicio (ADR-056) porque lo necesitan al menos tres frentes:
 * los avisos de Mesa de Servicio, las invitaciones de Citas (`[PQ.3.12]`) y las alarmas de Salud BD. Cada
 * uno resolviendo «de quién sale esto» por su cuenta es exactamente cómo ocho fases inventaron su propia
 * bandeja de hallazgos.
 */

/** Una fila de `identity.outbound_mailboxes`. */
export interface BuzonRemitente {
  scope: 'user' | 'department' | 'warehouse';
  scope_key: string;
  email: string;
  display_name: string;
}

/** Lo que se sabe de quien provoca el aviso. Los tres pueden faltar: 88 de 279 internos no tienen área. */
export interface QuienActua {
  id?: string | null;
  department_code?: string | null;
  warehouse_code?: string | null;
}

/** Lo que el enviador necesita saber. `null` = no hay buzón y se usa el remitente general. */
export interface Remitente {
  email: string;
  display_name: string;
  /** Por cuál de los tres alcances se resolvió. Se registra: sin esto, «salió del buzón equivocado» no se puede diagnosticar. */
  por: 'user' | 'department' | 'warehouse';
}

/**
 * ⭐ **De lo más específico a lo más general: `user` → `department` → `warehouse`.**
 *
 * Ese orden no es caprichoso y conviene no invertirlo:
 *  · quien es de Contabilidad manda **desde Contabilidad aunque esté sentado en una sucursal**;
 *  · quien es de `tienda` o `cajas` —que no tienen buzón de área— **cae a su sucursal**, que es lo correcto;
 *  · una asignación individual gana sobre las dos, porque se pone justamente para hacer una excepción.
 *
 * Devuelve `null` cuando no hay ninguno, y eso **no es un error**: medido el 2026-12-03, es el caso de unas
 * 153 de 279 personas (rutas, telemarketing, almacén y los 88 sin área), que no tienen buzón porque la
 * empresa no se lo dio. El llamador usa el remitente general y sigue.
 */
export function remitenteDe(quien: QuienActua, buzones: readonly BuzonRemitente[]): Remitente | null {
  const limpia = (v: unknown) => String(v ?? '').trim();
  const busca = (scope: Remitente['por'], key: string): Remitente | null => {
    if (!key) return null;
    const f = buzones.find(
      (b) => b.scope === scope && limpia(b.scope_key).toLowerCase() === key.toLowerCase()
    );
    if (!f || !limpia(f.email)) return null;
    return { email: limpia(f.email), display_name: limpia(f.display_name), por: scope };
  };

  return (
    busca('user', limpia(quien.id)) ??
    busca('department', limpia(quien.department_code)) ??
    busca('warehouse', limpia(quien.warehouse_code)) ??
    null
  );
}

/**
 * El nombre que ve quien recibe. Con buzón, el del área; sin buzón, el general.
 *
 * ⚠️ Se limpian `"`, `<`, `>` y los saltos de línea: son los separadores de la cabecera `From`, y uno
 * colado la parte en dos. Es la misma familia que una inyección de SQL, sólo que en correo, y la
 * consecuencia es un mensaje que dice venir de alguien que no lo mandó.
 */
export function nombreVisible(r: Remitente | null, general: string): string {
  const crudo = r ? r.display_name : general;
  return String(crudo ?? '').replace(/["<>\r\n]/g, '').trim();
}

/** Lo que una asignación de buzón tiene que cumplir ANTES de tocar la base. */
export interface AsignacionPedida {
  scope?: string;
  scope_key?: string;
  email?: string;
  display_name?: string;
}

/**
 * `[OBS.0.5]` — Valida una asignación. Devuelve el motivo del rechazo en llano, o `null` si pasa.
 *
 * ⭐ Vive acá, puro, **porque es lo único de `asignar()` que se puede probar sin Postgres**. La
 * escritura en sí exige una base real (regla 13) y se declara NO MEDIDA mientras no haya una.
 * Separarlo no es elegancia: es la diferencia entre tener prueba y no tenerla.
 *
 * ⛔ La forma del correo se exige acá y no al mandarlo: un correo mal tecleado no falla al
 * guardarse, falla horas después cuando un aviso no llega, y para entonces nadie lo liga con
 * el momento en que alguien escribió mal una letra.
 */
export function motivoParaRechazar(p: AsignacionPedida): string | null {
  const limpia = (v: unknown) => String(v ?? '').trim();
  if (!['user', 'department', 'warehouse'].includes(limpia(p?.scope))) return 'Alcance no válido.';
  if (!limpia(p?.scope_key)) return 'Falta a quién se le asigna.';
  const email = limpia(p?.email).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return `«${email}» no tiene forma de correo.`;
  if (!limpia(p?.display_name)) return 'Falta el nombre que verá quien recibe el correo.';
  return null;
}
