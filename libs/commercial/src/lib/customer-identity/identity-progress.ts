import type {
  IdentityGoal, IdentityKeyGroup, IdentityPendingReason, IdentityProgress, IdentityProgressGroup, IdentityProgressKey,
  IdentityResolution,
} from '@megadulces/contracts';

/** Una fila de `commercial.v_customer_identity_resolution`, sólo con lo que el avance usa. */
export interface FilaResolucion {
  kepler_code: string;
  key_group: IdentityKeyGroup;
  name: string | null;
  resolution: IdentityResolution | null;
  pending_reason: IdentityPendingReason | null;
  divergent_labels: string | null;
  group_codes: string[] | null;
}

/** Una fila vigente de `commercial.customer_identity_goals` (los `numeric` de Postgres llegan como texto). */
export interface FilaMeta {
  key_group: string;
  target_pct: string | number;
  due_date: string;
  owner_area: string;
}

const GRUPOS: IdentityProgressGroup['group'][] = ['C', 'numeric'];
const MOTIVOS: IdentityPendingReason[] = ['undecided', 'reopened', 'retired_still_selling', 'divergent', 'two_rfc'];

/** Cuántas claves pide la meta. Hacia arriba: 96 % de 1,869 son 1,794.24, y con 1,794 no se llega. */
export function clavesDeLaMeta(activas: number, pct: number): number {
  return Math.max(0, Math.ceil((activas * pct) / 100 - 1e-9));
}

/**
 * `[ALC.10.4.1]` El avance contra la meta, contado de las filas que se publican: ninguna cifra sale de
 * otra consulta, así que cada una se abre a sus claves y las partes suman el total.
 *
 * ⛔ Una fila sin medir (`resolution` NULL, la vista lo da cuando no ve las decisiones) no se reparte:
 * contarla como pendiente o como resuelta sería inventar. El llamador la rechaza con `sinMedir`.
 */
export function resumirAvance(filas: readonly FilaResolucion[], metas: readonly FilaMeta[]): Pick<IdentityProgress, 'groups' | 'outside_goal' | 'keys'> {
  const keys: IdentityProgressKey[] = filas
    .filter((f): f is FilaResolucion & { resolution: IdentityResolution } => f.resolution !== null)
    .map((f) => ({
      code: f.kepler_code,
      name: f.name,
      group: f.key_group,
      resolution: f.resolution,
      reason: f.pending_reason,
      divergent_labels: f.divergent_labels,
      shares_with: (f.group_codes ?? []).filter((c) => c !== f.kepler_code),
    }));

  const groups = GRUPOS.map((group): IdentityProgressGroup => {
    const suyas = keys.filter((k) => k.group === group && k.resolution !== 'excluded');
    const by_kepler = suyas.filter((k) => k.resolution === 'kepler').length;
    const by_person = suyas.filter((k) => k.resolution === 'person').length;
    const pendientes = suyas.filter((k) => k.resolution === 'pending');
    const m = metas.find((x) => x.key_group === group);
    const goal: IdentityGoal | null = m
      ? {
          target_pct: Number(m.target_pct),
          target_codes: clavesDeLaMeta(suyas.length, Number(m.target_pct)),
          due_date: m.due_date,
          owner_area: m.owner_area,
        }
      : null;
    return {
      group,
      active: suyas.length,
      by_kepler,
      by_person,
      pending: pendientes.length,
      pending_by_reason: Object.fromEntries(
        MOTIVOS.map((r) => [r, pendientes.filter((k) => k.reason === r).length]),
      ) as Record<IdentityPendingReason, number>,
      goal,
      missing: goal ? Math.max(0, goal.target_codes - by_kepler - by_person) : null,
    };
  });

  return {
    groups,
    outside_goal: {
      internal: keys.filter((k) => k.resolution === 'excluded').length,
      other: keys.filter((k) => k.group === 'other' && k.resolution !== 'excluded').length,
    },
    keys,
  };
}

export const sinMedir = (filas: readonly FilaResolucion[]): number => filas.filter((f) => f.resolution === null).length;
