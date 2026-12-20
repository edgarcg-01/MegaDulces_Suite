import type {
  FechasPropuestas, FechasTemporada, PlanDePropuesta, ProponerAnioTemporadasRespuesta, PropuestaPlaneada, TemporadaResumen,
} from '@megadulces/contracts';

/**
 * `[PQ.99.2]` Reglas puras de «Proponer el año» en Compras › Temporadas (sin Angular, para probarlas solas).
 * Las fechas que se proponen las calcula el contrato (`planDePropuesta`), el mismo cálculo que guarda la API:
 * aquí sólo se decide cómo se dicen.
 */

type Dia = (s: string | null | undefined) => string;

/** «Falta proponer 2027 en 7 temporadas.» */
export function textoFaltaProponer(plan: PlanDePropuesta): string {
  const n = plan.temporadas.length;
  return `Falta proponer ${plan.year} en ${n} ${n === 1 ? 'temporada' : 'temporadas'}.`;
}

/** Las que el diálogo sí puede proponer (las demás dicen por qué no). */
export function proponibles(plan: PlanDePropuesta | null): readonly PropuestaPlaneada[] {
  return (plan?.temporadas ?? []).filter((p) => p.fechas !== null);
}

/** El botón del diálogo: verbo y objeto, con cuántas. */
export function etiquetaProponer(n: number): string {
  return n === 1 ? 'Proponer 1 temporada' : `Proponer las ${n}`;
}

/** «5 ene al 14 feb · remate 15 feb», más la compra y el corte si el año anterior los traía (D3). */
export function lineaDeFechas(f: FechasPropuestas, dia: Dia): string {
  const partes = [`${dia(f.sale_from)} al ${dia(f.sale_to)}`];
  if (f.buy_by) partes.push(`comprar antes del ${dia(f.buy_by)}`);
  if (f.cutoff) partes.push(`corte ${dia(f.cutoff)}`);
  if (f.clearance_from) partes.push(`remate ${dia(f.clearance_from)}`);
  return partes.join(' · ');
}

/**
 * La línea de respuesta después de proponer. Separa lo creado, lo que ya tenía el año y lo que no se pudo
 * (con su motivo), y nombra la primera que empieza: es la que hay que confirmar antes.
 */
export function textoPropuesta(r: ProponerAnioTemporadasRespuesta, dia: Dia): string {
  const creadas = r.temporadas.filter((t) => t.resultado === 'creada');
  const ya = r.temporadas.filter((t) => t.resultado === 'ya_existia').length;
  const no = r.temporadas.filter((t) => t.resultado === 'sin_anio_anterior' || t.resultado === 'invalida');
  const partes: string[] = [];
  if (creadas.length) {
    partes.push(`Quedaron propuestas ${creadas.length} ${creadas.length === 1 ? 'temporada' : 'temporadas'} de ${r.year}.`);
    const conFechas = creadas.flatMap((t) => (t.fechas ? [{ temporada: t.temporada, desde: t.fechas.sale_from }] : []));
    const primera = conFechas.sort((x, y) => x.desde.localeCompare(y.desde))[0];
    if (primera) partes.push(`La primera en empezar es ${primera.temporada}, el ${dia(primera.desde)}: confirma sus fechas antes.`);
  } else if (!no.length) {
    partes.push(`Todas las temporadas ya tenían ${r.year}: no se creó nada.`);
  } else {
    partes.push(`No se propuso ninguna temporada de ${r.year}.`);
  }
  if (ya && (creadas.length || no.length)) partes.push(`${ya} ya ${ya === 1 ? 'tenía' : 'tenían'} ${r.year}.`);
  if (no.length) {
    const cuales = no.map((t) => `${t.temporada} (${(t.motivo ?? 'sin motivo').replace(/\.$/, '')})`).join(', ');
    partes.push(`${no.length} no se ${no.length === 1 ? 'pudo' : 'pudieron'} proponer: ${cuales}.`);
  }
  return partes.join(' ');
}

/**
 * La propuesta de OTRO año que la fila del calendario no muestra: la fila enseña la temporada en venta (Navidad
 * 2026 hasta el 24-dic), y la de 2027 propuesta necesita su propia línea y su botón para confirmarse antes.
 */
export function otraPropuesta(fechas: readonly FechasTemporada[], relevante: FechasTemporada | null): FechasTemporada | null {
  return fechas
    .filter((f) => f.id !== relevante?.id && f.status === 'propuesta' && f.momento === 'por_iniciar')
    .sort((a, b) => a.sale_from.localeCompare(b.sale_from))[0] ?? null;
}

/**
 * De dónde salen las fechas propuestas que se ven, agrupadas por su origen. Con la siembra era UNA para todas;
 * con «Proponer» la fecha fija y la móvil dicen cosas distintas, y una sola línea mentiría para la otra. La línea
 * del otro año de una fila («2027 · propuesta» bajo Navidad 2026) también se ve, así que también dice de dónde sale.
 */
export function fuentesDePropuesta(
  filas: readonly { readonly t: TemporadaResumen; readonly f: FechasTemporada | null; readonly otra?: FechasTemporada | null }[],
): readonly { readonly fuente: string; readonly temporadas: readonly string[] }[] {
  const grupos = new Map<string, string[]>();
  const agregar = (x: FechasTemporada | null | undefined, nombre: string) => {
    if (x?.status !== 'propuesta' || !x.proposal_source) return;
    const g = grupos.get(x.proposal_source) ?? [];
    g.push(nombre);
    grupos.set(x.proposal_source, g);
  };
  for (const { t, f, otra } of filas) {
    agregar(f, t.name);
    if (otra) agregar(otra, `${t.name} ${otra.year}`);
  }
  return [...grupos].map(([fuente, temporadas]) => ({ fuente, temporadas }));
}

const ORDINALES = ['primer', 'segundo', 'tercer', 'cuarto', 'quinto'];
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** La fecha móvil en llano, sobre la fecha propuesta: «la venta termina el tercer domingo de junio». */
export function textoMovil(saleTo: string): string {
  const [y, m, d] = saleTo.split('-').map(Number);
  const semana = DIAS_SEMANA[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `la venta termina el ${ORDINALES[Math.ceil(d / 7) - 1]} ${semana} de ${MESES_LARGOS[m - 1]}`;
}
