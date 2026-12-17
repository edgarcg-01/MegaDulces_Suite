import type {
  IdentityKeyGroup, IdentityPendingReason, IdentityProgress, IdentityProgressGroup, IdentityProgressKey,
} from '@megadulces/contracts';
import type { MetricStripItem } from '../../shared/components/metric-strip/metric-strip.component';

/**
 * `[ALC.10.4.1]` Lo que «Avance de clientes» dice, en palabras. Puro: entra lo que contestó el servidor y
 * salen los renglones, la tira y las listas. Toda cifra se cuenta de las claves que abre.
 */

export type Columna = Exclude<IdentityKeyGroup, 'other'> | 'total';
export type EstadoClave = IdentityPendingReason | 'kepler' | 'person';
/** Lo que se puede abrir: un renglón, un subtotal o lo que no entra a la meta. */
export type Grupo = EstadoClave | 'pending' | 'resolved' | 'all' | 'internal' | 'other';
export type Destino = 'repetidos' | 'fichas';

export interface FilaAvance {
  id: Grupo;
  titulo: string;
  nivel: 'subtotal' | 'detalle';
  C: number;
  numeric: number;
  total: number;
  destino: Destino | null;
}

const TITULO: Record<Grupo, string> = {
  pending: 'Pendientes',
  undecided: 'Comparten RFC y falta decidir',
  reopened: 'Entró otra clave: falta decidir otra vez',
  retired_still_selling: 'Se retiró, pero sigue vendiendo',
  divergent: 'La ficha no coincide entre sucursales',
  two_rfc: 'Dos RFC según la sucursal',
  resolved: 'Resueltas',
  kepler: 'Ya cuadraban en Kepler',
  person: 'Las decidió una persona',
  all: 'Vendieron en los últimos 90 días',
  internal: 'Cuentas internas',
  other: 'Claves de otra forma',
};
const DESTINO: Partial<Record<Grupo, Destino>> = {
  undecided: 'repetidos', reopened: 'repetidos', retired_still_selling: 'repetidos', divergent: 'fichas', two_rfc: 'fichas',
};
/** Los que casi siempre van en cero: se ven cuando hay alguno, para no llenar la tabla de ceros. */
const SOLO_SI_HAY: Grupo[] = ['reopened', 'retired_still_selling'];
const ORDEN: Grupo[] = ['pending', 'undecided', 'reopened', 'retired_still_selling', 'divergent', 'two_rfc', 'resolved', 'person', 'kepler'];
const COLUMNA: Record<Columna, string> = { C: 'con C', numeric: 'numéricas', total: 'todas' };

export const estadoDe = (k: IdentityProgressKey): EstadoClave | null =>
  (k.resolution === 'excluded' ? null : k.resolution === 'pending' ? k.reason : k.resolution);

/** Las claves que forman una cifra: la misma función la cuenta y la abre, así que no pueden decir cosas distintas. */
export function clavesDe(keys: readonly IdentityProgressKey[], grupo: Grupo, columna: Columna): IdentityProgressKey[] {
  if (grupo === 'internal') return keys.filter((k) => k.resolution === 'excluded');
  if (grupo === 'other') return keys.filter((k) => k.group === 'other' && k.resolution !== 'excluded');
  return keys.filter((k) => {
    if (k.resolution === 'excluded' || k.group === 'other' || (columna !== 'total' && k.group !== columna)) return false;
    if (grupo === 'all') return true;
    if (grupo === 'pending') return k.resolution === 'pending';
    if (grupo === 'resolved') return k.resolution !== 'pending';
    return estadoDe(k) === grupo;
  });
}

export function filasDe(keys: readonly IdentityProgressKey[]): FilaAvance[] {
  return ORDEN.map((id) => filaDe(keys, id)).filter((f) => f.total > 0 || !SOLO_SI_HAY.includes(f.id));
}

export function filaDe(keys: readonly IdentityProgressKey[], id: Grupo): FilaAvance {
  const n = (c: Columna) => clavesDe(keys, id, c).length;
  return {
    id, titulo: TITULO[id], nivel: id === 'pending' || id === 'resolved' || id === 'all' ? 'subtotal' : 'detalle',
    C: n('C'), numeric: n('numeric'), total: n('total'), destino: DESTINO[id] ?? null,
  };
}

const miles = (n: number): string => n.toLocaleString('es-MX');

/** Días completos entre dos fechas `YYYY-MM-DD`, sin zona: son días del calendario. */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

export const fechaLarga = (dia: string): string =>
  new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');

function metaDe(g: IdentityProgressGroup): MetricStripItem {
  const label = g.group === 'C' ? 'Faltan con C' : 'Faltan numéricas';
  const resueltas = g.by_kepler + g.by_person;
  if (!g.goal || g.missing === null) {
    return { label, value: '—', format: 'text', tone: 'muted', sub: `${miles(resueltas)} de ${miles(g.active)} resueltas · sin meta`, drill: g.group };
  }
  const pct = Number.isInteger(g.goal.target_pct) ? g.goal.target_pct : g.goal.target_pct.toFixed(1);
  return {
    label, value: g.missing, format: 'number', tone: g.missing ? 'default' : 'ok', drill: g.group,
    drillLabel: `${label}: ${g.missing}. Ver las pendientes`,
    sub: g.missing
      ? `${miles(resueltas)} de ${miles(g.active)} resueltas · la meta es ${miles(g.goal.target_codes)} (${pct} %)`
      : `Meta cumplida: ${miles(resueltas)} de ${miles(g.active)}`,
  };
}

/** La tira: cuánto falta por grupo, cuánto días quedan y cuánto ha movido una persona. */
export function tiraDe(p: IdentityProgress, hoy: string): MetricStripItem[] {
  const vence = p.groups.filter((g) => g.goal && g.missing).map((g) => g.goal?.due_date ?? '').sort()[0];
  const decididas = p.groups.reduce((a, g) => a + g.by_person, 0);
  const dias = vence ? diasEntre(hoy, vence) : null;
  return [
    ...p.groups.map(metaDe),
    ...(vence && dias !== null ? [{
      label: dias >= 0 ? 'Días para la meta' : 'Días de atraso', value: Math.abs(dias), format: 'number' as const,
      tone: dias < 0 ? 'bad' as const : 'default' as const, sub: `${dias >= 0 ? 'vence' : 'venció'} el ${fechaLarga(vence)}`,
    }] : []),
    { label: 'Decididas por una persona', value: decididas, format: 'number', sub: 'las demás ya cuadraban en Kepler', ...(decididas ? { drill: 'person' } : {}) },
  ];
}

/** Por qué está donde está, en el renglón de la lista. */
export function porQueDe(k: IdentityProgressKey): string {
  const con = k.shares_with.length ? `Comparte RFC con ${enLista(k.shares_with)}` : '';
  switch (estadoDe(k)) {
    case 'undecided': return con;
    case 'reopened': return `${con}; una entró después de decidir`;
    case 'retired_still_selling': return `${con}. Se decidió retirarla y sigue vendiendo`;
    case 'divergent': return `No coincide: ${k.divergent_labels ?? 'su ficha'}`;
    case 'two_rfc': return 'Tiene dos RFC según la sucursal';
    case 'person': return `${con}, ya decidido`;
    case 'kepler': return 'Su ficha cuadra';
    default: return 'Cuenta interna';
  }
}

export function destinoDe(k: IdentityProgressKey): Destino | null {
  const e = estadoDe(k);
  return e ? DESTINO[e] ?? null : null;
}

export function tituloLista(grupo: Grupo, columna: Columna): string {
  return grupo === 'internal' || grupo === 'other' || columna === 'total' ? TITULO[grupo] : `${TITULO[grupo]} · ${COLUMNA[columna]}`;
}

export const esGrupo = (v: string | null | undefined): v is Grupo => !!v && Object.prototype.hasOwnProperty.call(TITULO, v);
export const esColumna = (v: string | null | undefined): v is Columna => !!v && Object.prototype.hasOwnProperty.call(COLUMNA, v);

const enLista = (xs: readonly string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
