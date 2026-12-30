import type {
  CondicionDelSolicitanteHttp, CotizacionDePrestamoHttp, EstadoDelPrestamoHttp, ParaPedirPrestamoHttp,
  PersonaParaPrestamoHttp, PlazoParaPedirHttp, PrestamoHttp,
} from '@megadulces/contracts';
import { pesos } from './caja-de-ahorro-formato';
import { centavosDePesos } from './caja-de-ahorro-padron-formato';
import { fechaLarga, porciento } from './caja-de-ahorro-reglas-formato';

/**
 * `[CAH.1.4p]` Lo que la pantalla «Pedir préstamo» calcula sin red: quién puede pedir, qué plazos le
 * tocan, qué le falta a la solicitud y cómo se dice lo que costaría. El servidor revisa todo otra vez:
 * aquí se previene el error, no se decide.
 */

/** Lo que la persona tecleó o escogió. Todo en texto, como sale del formulario. */
export interface FormaDeSolicitud {
  readonly empleado: string;
  readonly importe: string;
  readonly semanas: number | null;
  readonly primerAbono: string;
  readonly aval: string;
  readonly firma: string | null;
}

/** Una persona en la lista de quién pide o quién avala, con la razón si no puede. */
export interface OpcionDePersona {
  readonly employeeCode: string;
  readonly etiqueta: string;
  readonly detalle: string;
  readonly noPuede: string | null;
}

export function condicionDe(p: PersonaParaPrestamoHttp | null | undefined): CondicionDelSolicitanteHttp | null {
  return p ? (p.socio ? 'socio' : 'no_socio') : null;
}

/** Por qué esa persona no puede pedir hoy, o `null` si puede. */
export function porQueNoPuedePedir(p: PersonaParaPrestamoHttp): string | null {
  if (p.prestamoVivo) return `Ya tiene el préstamo ${p.prestamoVivo} sin saldar`;
  if (p.suspendido) return 'Socio suspendido: su recibo no descuenta';
  return null;
}

/** Quién puede pedir: toda la nómina vigente; quien no puede sale en la lista con su razón, no se esconde. */
export function opcionesDeQuienPide(pp: ParaPedirPrestamoHttp | null): OpcionDePersona[] {
  if (!pp) return [];
  return [...pp.personas]
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    .map((p) => {
      const noPuede = porQueNoPuedePedir(p);
      return { employeeCode: p.employeeCode, etiqueta: p.nombre, noPuede,
        detalle: `${p.employeeCode} · ${noPuede ?? (p.socio ? 'Socio' : 'No es socio')}` };
    });
}

/** Quién puede avalar: cualquiera vigente en la nómina menos quien pide. */
export function opcionesDeAval(pp: ParaPedirPrestamoHttp | null, quienPide: string): OpcionDePersona[] {
  if (!pp) return [];
  return [...pp.personas]
    .filter((p) => p.employeeCode !== quienPide)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    .map((p) => ({ employeeCode: p.employeeCode, etiqueta: p.nombre, detalle: p.employeeCode, noPuede: null }));
}

/** Los plazos que hoy se ofrecen a esa condición, del más corto al más largo. */
export function plazosPara(pp: ParaPedirPrestamoHttp | null, condicion: CondicionDelSolicitanteHttp | null): PlazoParaPedirHttp[] {
  if (!pp || !condicion) return [];
  return pp.plazos.filter((x) => x.condicion === condicion).sort((a, b) => a.semanas - b.semanas);
}

export function plazoEnPalabras(x: PlazoParaPedirHttp): string {
  return `${x.semanas} semanas · ${porciento(x.tasaDelPlazoPct)}`;
}

export function esSabado(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.getUTCDay() === 6 && d.toISOString().slice(0, 10) === iso;
}

/**
 * Lo primero que le falta a la solicitud, en palabras; vacío si está completa. En el orden del
 * formulario, para que el aviso apunte al campo que sigue.
 */
export function queLeFaltaALaSolicitud(f: FormaDeSolicitud, pp: ParaPedirPrestamoHttp | null): string {
  if (!pp) return 'Cargando…';
  if (pp.faltaParaPedir.length) return 'Todavía no se puede pedir.';
  const persona = pp.personas.find((p) => p.employeeCode === f.empleado);
  if (!persona) return 'Escoge para quién es el préstamo.';
  const no = porQueNoPuedePedir(persona);
  if (no) return `${persona.nombre} no puede pedir: ${no.charAt(0).toLowerCase()}${no.slice(1)}.`;
  const importe = centavosDePesos(f.importe);
  if (!importe) return 'Escribe el importe del préstamo, en pesos.';
  if (pp.topeMinor !== null && BigInt(importe) > BigInt(pp.topeMinor)) return `Pasa del tope por persona: hasta ${pesos(pp.topeMinor)}.`;
  const plazos = plazosPara(pp, condicionDe(persona));
  if (!plazos.length) return persona.socio ? 'No hay plazos para socios.' : 'Hoy no se presta a quien no es socio.';
  if (f.semanas === null || !plazos.some((x) => x.semanas === f.semanas)) return 'Escoge el plazo.';
  if (!esSabado(f.primerAbono)) return 'El primer abono va en sábado.';
  if (f.primerAbono <= pp.hoy) return 'El primer abono va después de hoy.';
  if (!f.aval) return 'Escoge al aval.';
  if (f.aval === f.empleado) return 'El aval no puede ser quien recibe el préstamo.';
  if (!pp.personas.some((p) => p.employeeCode === f.aval)) return 'El aval tiene que estar vigente en la nómina.';
  if (!f.firma) return FALTA_FIRMA;
  return '';
}

/** Lo único que falta cuando todo lo demás está: se firma DESPUÉS de ver lo que costaría. */
export const FALTA_FIRMA = 'Falta la firma del aval.';

/** Qué tiene de malo el importe tecleado; vacío si está bien o si todavía no se escribe nada. */
export function errorDelImporte(texto: string): string {
  if (!texto.trim()) return '';
  return centavosDePesos(texto) ? '' : 'Escribe el importe con números, como 5000 o 5,000.00.';
}

/** Los sábados en que puede caer el primer abono: los próximos `n`, a partir de mañana. */
export function sabadosParaPrimerAbono(hoy: string, n = 6): { label: string; value: string }[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hoy)) return [];
  const [a, m, d] = hoy.split('-').map(Number);
  const base = Date.UTC(a, m - 1, d);
  const faltan = ((6 - new Date(base).getUTCDay() + 7) % 7) || 7;
  return Array.from({ length: n }, (_, i) => {
    const iso = new Date(base + (faltan + 7 * i) * 86_400_000).toISOString().slice(0, 10);
    return { label: fechaLarga(iso), value: iso };
  });
}

/** El sábado del último abono: el primero más una semana por cada abono que sigue. */
export function ultimoAbonoDe(primerAbono: string, semanas: number): string {
  const [a, m, d] = primerAbono.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + 7 * (semanas - 1))).toISOString().slice(0, 10);
}

/**
 * Los plazos que caben antes del cierre del ciclo con ese primer abono, y los que ya no. Así no se
 * escoge un plazo para descubrir después que no cabe. Sin primer abono o sin cierre, caben todos.
 */
export function plazosQueCaben(plazos: readonly PlazoParaPedirHttp[], primerAbono: string, cierre: string | null): { caben: PlazoParaPedirHttp[]; noCaben: PlazoParaPedirHttp[] } {
  if (!cierre || !esSabado(primerAbono)) return { caben: [...plazos], noCaben: [] };
  return {
    caben: plazos.filter((x) => ultimoAbonoDe(primerAbono, x.semanas) <= cierre),
    noCaben: plazos.filter((x) => ultimoAbonoDe(primerAbono, x.semanas) > cierre),
  };
}

/**
 * Lo que se manda a cotizar: sólo cuando ya hay con qué. Ni el aval ni su firma hacen falta para saber
 * cuánto cuesta: el costo se ve ANTES de buscar aval, y el aval firma sabiendo el total.
 */
export function solicitudParaCotizar(f: Omit<FormaDeSolicitud, 'firma'>): { empleado: string; aval: string | null; importeMinor: string; semanas: number; primerAbono: string } | null {
  const importe = centavosDePesos(f.importe);
  if (!f.empleado || !importe || f.semanas === null || !esSabado(f.primerAbono)) return null;
  return { empleado: f.empleado, aval: f.aval || null, importeMinor: importe, semanas: f.semanas, primerAbono: f.primerAbono };
}

/** «10 abonos de $520.00», o los dos montos si el total no se reparte parejo. */
export function abonosEnPalabras(c: { semanas: number; abonoMinor: string; abonosConCentavo: number }): string {
  const n = c.semanas;
  const k = c.abonosConCentavo;
  if (!k) return `${n} abonos de ${pesos(c.abonoMinor)}`;
  const mas = String(BigInt(c.abonoMinor) + 1n);
  return `${k} ${k === 1 ? 'abono' : 'abonos'} de ${pesos(mas)} y ${n - k} de ${pesos(c.abonoMinor)}`;
}

/** El cargo queda fijo al pedir: si no hay cargo, se dice «Sin cargo», no un cero. */
export function cargoEnPalabras(minor: string, fijado: boolean): string {
  return fijado && BigInt(minor || '0') > 0n ? pesos(minor) : 'Sin cargo';
}

/** La cotización en las filas que se muestran; `null` si no es una cotización buena. */
export function filasDeCotizacion(c: CotizacionDePrestamoHttp | null, cargoFijado: boolean): { que: string; cuanto: string; fuerte?: boolean }[] | null {
  if (!c || !c.ok) return null;
  return [
    { que: 'Se entrega', cuanto: pesos(c.importeMinor) },
    { que: `Interés (${porciento(c.tasaDelPlazoPct)} del plazo)`, cuanto: pesos(c.interesMinor) },
    { que: 'Cargo por préstamo', cuanto: cargoEnPalabras(c.cargoMinor, cargoFijado) },
    { que: 'Paga en total', cuanto: pesos(c.totalMinor), fuerte: true },
  ];
}

const ESTADOS: Record<EstadoDelPrestamoHttp, string> = {
  por_autorizar: 'Por autorizar', autorizado: 'Autorizado', entregado: 'Entregado',
  saldado: 'Saldado', cancelado: 'Cancelado', vencido: 'Autorización vencida',
};
export function estadoEnPalabras(e: EstadoDelPrestamoHttp): string {
  return ESTADOS[e] ?? e;
}

/** Cuántos préstamos esperan autorización, en una frase; vacío si ninguno. */
export function porAutorizarEnPalabras(lista: readonly PrestamoHttp[]): string {
  const n = lista.filter((p) => p.estado === 'por_autorizar').length;
  if (!n) return '';
  return n === 1 ? 'Hay 1 préstamo esperando autorización.' : `Hay ${n} préstamos esperando autorización.`;
}

/** La frase que firma el aval. Es lo que hace válido el descuento por nómina si el deudor se va debiendo. */
export function textoDelAval(deudor: string, aval: string, totalMinor: string | null): string {
  const cuanto = totalMinor ? ` de ${pesos(totalMinor)}` : '';
  return `Yo, ${aval || '(aval)'}, acepto ser aval del préstamo${cuanto} de ${deudor || '(quien pide)'}. Si deja la empresa debiendo y su ahorro y su finiquito no alcanzan, acepto que la diferencia se me descuente por nómina.`;
}

export { fechaLarga };
