import {
  DIAS_SEMANA_ISO, ETIQUETA_SITUACION_OFERTA_VISITA, TIPOS_REUNION,
  type HorarioOfrecido, type ListaVisitas, type OrigenVisita, type RangoVisitas, type SituacionOfertaVisita, type TipoReunion,
} from '@megadulces/contracts';
import { diaCorto } from './citas-proveedores';

/**
 * `[PQ.3.13]` Compras › Proveedores › Citas › Visitas por WhatsApp — lo que la pantalla dice y arma, sin Angular (se
 * prueba con vitest). Los huecos, la situación de cada oferta y el mensaje los calcula la API; aquí sólo se ponen en
 * palabras.
 */

/** El color acompaña a la etiqueta, nunca la sustituye. */
export const SEVERIDAD_OFERTA: Readonly<Record<SituacionOfertaVisita, 'info' | 'warn' | 'success' | 'secondary'>> = {
  esperando: 'info',
  vencida: 'warn',
  agendada: 'success',
  cancelada: 'secondary',
};

export const etiquetaOferta = (s: SituacionOfertaVisita) => ETIQUETA_SITUACION_OFERTA_VISITA[s];

const yLista = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

/** La respuesta de arriba (Q.1): cuántas esperan respuesta y cuántas ya se vencieron. */
export function respuestaVisitas(l: Pick<ListaVisitas, 'esperando'>): string {
  if (!l.esperando.length) return 'Ninguna visita espera respuesta del proveedor.';
  const vencidas = l.esperando.filter((o) => o.situacion === 'vencida').length;
  const vivas = l.esperando.length - vencidas;
  const frases: string[] = [];
  if (vivas) frases.push(vivas === 1 ? '1 visita espera respuesta del proveedor' : `${vivas} visitas esperan respuesta del proveedor`);
  if (vencidas) frases.push(vencidas === 1 ? '1 se venció: sus horarios pasaron sin respuesta' : `${vencidas} se vencieron: sus horarios pasaron sin respuesta`);
  const t = frases.join('; ');
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}.`;
}

/**
 * El horario de visitas en una línea, juntando los días con las mismas horas: «lunes, martes y jueves de 10:00 a 14:00
 * · viernes de 09:00 a 12:00». Sin rangos, `null` (la pantalla dice que falta declararlo).
 */
export function horarioEnPalabras(rangos: readonly RangoVisitas[]): string | null {
  if (!rangos.length) return null;
  const grupos = new Map<string, number[]>();
  for (const r of [...rangos].sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time))) {
    const k = `de ${r.start_time} a ${r.end_time}`;
    grupos.set(k, [...(grupos.get(k) ?? []), r.weekday]);
  }
  return [...grupos.entries()]
    .sort((a, b) => a[1][0] - b[1][0])
    .map(([horas, dias]) => `${yLista([...new Set(dias)].map((d) => DIAS_SEMANA_ISO[d - 1]))} ${horas}`)
    .join(' · ');
}

/** Un horario ofrecido, corto: «mar 8 dic · 10:00 a 11:00». */
export const horarioCorto = (h: Pick<HorarioOfrecido, 'date' | 'start_time' | 'end_time'>) => `${diaCorto(h.date)} · ${h.start_time} a ${h.end_time}`;

/** Lo que pide un enlace a Citas (`?vista=visitas&visita=pedir|ofrecer&proveedor=&nombre=&tipo=&acuerdo=&motivo=`). */
export interface PedidoDeVisita {
  readonly origin: OrigenVisita;
  readonly proveedor: { readonly code: string; readonly name: string | null } | null;
  readonly tipo: TipoReunion | null;
  readonly acuerdo: string | null;
  readonly motivo: string | null;
}

/**
 * El enlace «Pedir visita» desde otra pantalla (Revisión, un acuerdo): a Citas › Visitas con el proveedor, el tipo y el
 * motivo puestos. Lo que no llega no se manda.
 */
export function enlacePedirVisita(a: {
  readonly supplier_code: string; readonly nombre?: string | null; readonly tipo?: TipoReunion | null;
  readonly acuerdo?: string | null; readonly motivo?: string | null;
}): Record<string, string> {
  const q: Record<string, string> = { vista: 'visitas', visita: 'pedir', proveedor: a.supplier_code };
  if (a.nombre) q['nombre'] = a.nombre;
  if (a.tipo) q['tipo'] = a.tipo;
  if (a.acuerdo) q['acuerdo'] = a.acuerdo;
  if (a.motivo) q['motivo'] = a.motivo.slice(0, 500);
  return q;
}

/** Lee el enlace; sin `visita=pedir|ofrecer`, `null`. El servidor vuelve a validar todo al guardar. */
export function pedidoDeEnlace(get: (k: string) => string | null): PedidoDeVisita | null {
  const v = (get('visita') ?? '').trim();
  if (v !== 'pedir' && v !== 'ofrecer') return null;
  const code = (get('proveedor') ?? '').trim();
  const name = (get('nombre') ?? '').trim();
  const tipo = (get('tipo') ?? '').trim();
  return {
    origin: v === 'pedir' ? 'mega_dulces' : 'supplier',
    proveedor: code ? { code, name: name || null } : null,
    tipo: (TIPOS_REUNION as readonly string[]).includes(tipo) ? (tipo as TipoReunion) : null,
    acuerdo: (get('acuerdo') ?? '').trim() || null,
    motivo: (get('motivo') ?? '').trim().slice(0, 500) || null,
  };
}

/**
 * Lo que falta para poder ofrecer, en una frase (o `null`). Es un aviso ANTES de mandar: la API vuelve a revisar todo
 * y su mensaje es el que manda.
 */
export function faltaParaOfrecer(f: {
  readonly proveedor: string | null; readonly ejecutivo: string; readonly origin: OrigenVisita; readonly motivo: string;
  readonly tipo: TipoReunion; readonly anio: number | null; readonly huecos: number | null; readonly faltaHuecos: string | null;
}): string | null {
  if (!f.proveedor) return 'Elige el proveedor.';
  if (f.tipo === 'work_plan' && !f.anio) return 'Elige el año del plan de trabajo.';
  if (!f.ejecutivo.trim()) return 'Escribe el nombre del ejecutivo del proveedor.';
  if (f.origin === 'mega_dulces' && !f.motivo.trim()) return 'Escribe el motivo: para qué necesitamos que venga.';
  if (f.huecos === null) return 'Buscando los horarios libres…';
  if (!f.huecos) return f.faltaHuecos ?? 'No hay horarios libres que ofrecer.';
  return null;
}
