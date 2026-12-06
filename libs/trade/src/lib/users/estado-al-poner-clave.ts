/**
 * `[AU.46]` Ponerle contraseña a una cuenta `invited` es darle acceso: pasa a `active`.
 *
 * Sin esto la contraseña quedaba guardada y la persona NO podía entrar (el login filtra `activo`, y `invited` lo deja
 * en false por el trigger `sync_user_status_activo`). Se aplica SÓLO si el mismo pedido no dice nada del estado: si
 * quien edita manda `status` o `activo`, manda eso.
 *
 * @returns el estado que hay que escribir, o `undefined` si no se toca.
 */
export function estadoAlPonerClave(a: {
  password: unknown;
  status: unknown;
  activo: unknown;
  /** El estado que tiene hoy la cuenta (`identity.users.status`). */
  actual: string | null | undefined;
}): 'active' | undefined {
  if (!a.password) return undefined;
  if (a.status !== undefined || a.activo !== undefined) return undefined;
  return a.actual === 'invited' ? 'active' : undefined;
}
