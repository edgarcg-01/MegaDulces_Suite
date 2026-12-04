/**
 * `[AU.40]` El filtro de estado del padrón (`GET /users?status=`).
 *
 * Acepta uno o varios estados separados por coma: «active,invited» son las cuentas VIGENTES,
 * que es lo que la pantalla de Personas muestra por defecto. Medido en prod el 2026-12-03:
 * sin filtro, el padrón sumaba 548 cuentas dadas de baja a las cifras («1,065 sin puesto»).
 *
 * Lo que no es un estado del ciclo de vida se descarta. Si no queda ninguno, no se filtra:
 * es lo que pasaba antes con el parámetro vacío.
 */
export const ESTADOS_DE_CUENTA = ['invited', 'active', 'suspended', 'terminated'] as const;
export type EstadoDeCuenta = (typeof ESTADOS_DE_CUENTA)[number];

export function estadosDelFiltro(raw: string | null | undefined): EstadoDeCuenta[] {
  if (!raw) return [];
  const vistos = new Set<EstadoDeCuenta>();
  for (const parte of raw.split(',')) {
    const s = parte.trim().toLowerCase();
    if ((ESTADOS_DE_CUENTA as readonly string[]).includes(s)) vistos.add(s as EstadoDeCuenta);
  }
  return [...vistos];
}
