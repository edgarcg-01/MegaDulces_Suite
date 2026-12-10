import type {
  AsientoPolizaDto, ClaseTicketSinFactura, ConfiguracionConversionDto, ConteoClaseDto, DiaSinFacturaDto, DiaTicketsSinFacturaDto, EstadoConversionTicket,
  TicketSinFacturaDto, TicketsSinFacturaDto, ValidacionSeleccionSinFacturaDto,
} from '@megadulces/contracts';
import { money } from './finanzas-format';

/**
 * `[CSU.42]` — **Las reglas de la pestaña «Tickets sin factura», puras** (anexo TF §8b). Qué dice cada clase y cada
 * estado de la conversión, el orden de los días, el resumen de arriba y lo que dice la confirmación. El componente sólo
 * pinta lo que esto decide.
 */

export type Severidad = 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast';

/** Qué es un ticket, con su causa en llano (la etiqueta de la clase de CSU.35). */
export const CLASE: Record<ClaseTicketSinFactura, { label: string; causa: string; sev: Severidad }> = {
  convertible: { label: 'Se puede convertir', causa: 'Ninguna factura viva lo cubre y cuadra: es lo que Kepler ofrece en «Docto previo»', sev: 'info' },
  // [CSU.45] Ya no hay espera de 3 días: el límite es el corte cerrado. Sólo queda aparte un ticket con fecha posterior a hoy.
  reciente: { label: 'Fecha posterior a hoy', causa: 'Kepler le puso una fecha posterior a hoy: se revisa en Kepler', sev: 'warn' },
  ya_facturado: { label: 'Ya facturado', causa: 'Una factura viva ya lo cubre; el saldo que Kepler sigue mostrando no es real', sev: 'secondary' },
  parcial: { label: 'Facturado en parte', causa: 'Una factura cubre unos renglones y otros no: se revisa en Kepler', sev: 'warn' },
  no_cuadra: { label: 'No cuadra', causa: 'Sus renglones no suman su total, o Kepler dice que ya se facturó y ninguna factura lo cubre: se revisa en Kepler', sev: 'warn' },
  sin_renglones: { label: 'Sin renglones', causa: 'La réplica no trae sus renglones: no se puede saber si se facturó (no medido)', sev: 'warn' },
  // [CSU.35c] Antes salía «Se puede convertir» y, ya confirmado, «No se escribió» por el escritor.
  sin_costo: { label: 'Sin costo estándar', causa: 'Un producto no tiene costo estándar en la ficha de la sucursal en Kepler: la factura llevaría un costo inventado. Se convierte cuando la ficha lo tenga', sev: 'warn' },
  no_efectivo: { label: 'Otro medio de pago', causa: 'El ticket se pagó total o parcialmente con un medio distinto del efectivo', sev: 'secondary' },
  pago_sin_confirmar: { label: 'Pago por confirmar', causa: 'El desglose de pagos de Kepler no comprueba cómo se cubrió el total', sev: 'warn' },
  sin_corte: { label: 'Corte por confirmar', causa: 'Su corte de caja todavía no está cerrado en Kepler, o no se identificó uno solo', sev: 'warn' },
};

/**
 * `[CSU.35c]` La causa de UN ticket: la de su clase y, si le falta un costo, qué producto (Q.3: señalar dónde está, no
 * sólo que algo falta — es lo que alguien tiene que ir a corregir en la ficha de Kepler).
 */
export function causaDeTicket(t: Pick<TicketSinFacturaDto, 'clase' | 'sin_costo'>): string {
  if (t.clase !== 'sin_costo' || !t.sin_costo?.length) return CLASE[t.clase].causa;
  const n = t.sin_costo.length;
  return `Kepler no tiene costo estándar ${n === 1 ? 'del producto' : 'de los productos'} ${t.sin_costo.join(', ')} en la ficha de esta sucursal: `
    + 'la factura llevaría un costo inventado. Se convierte cuando la ficha lo tenga';
}

/** El estado de un ticket en la conversión, para la gente. */
export const ESTADO: Record<EstadoConversionTicket, { label: string; sev: Severidad }> = {
  pendiente: { label: 'En cola', sev: 'info' },
  escribiendo: { label: 'Escribiendo', sev: 'info' },
  escrito: { label: 'Escrita', sev: 'success' },
  rechazado: { label: 'No se escribió', sev: 'danger' },
  en_duda: { label: 'Por confirmar en Kepler', sev: 'warn' },
  apagado: { label: 'Espera el encendido', sev: 'secondary' },
};

/** Lo que todavía no termina: lo que la pasada tiene por hacer. */
export const EN_CURSO: readonly EstadoConversionTicket[] = ['pendiente', 'escribiendo', 'en_duda', 'apagado'];

/** Lo que no se puede convertir y se revisa en Kepler (la cifra «Para revisar»). */
export const PARA_REVISAR: readonly ClaseTicketSinFactura[] = ['no_cuadra', 'sin_costo', 'parcial', 'sin_renglones', 'no_efectivo', 'pago_sin_confirmar', 'sin_corte'];

/** Cómo se dice cada clase de «Para revisar» al contarla: «2 no cuadran», «6 sin costo estándar». */
const DICHO_REVISAR: Record<string, [string, string]> = {
  no_cuadra: ['no cuadra', 'no cuadran'],
  sin_costo: ['sin costo estándar', 'sin costo estándar'],
  parcial: ['facturado en parte', 'facturados en parte'],
  sin_renglones: ['sin renglones', 'sin renglones'],
  no_efectivo: ['con otro medio de pago', 'con otro medio de pago'],
  pago_sin_confirmar: ['con pago por confirmar', 'con pago por confirmar'],
  sin_corte: ['sin corte confirmado', 'sin corte confirmado'],
};

/**
 * `[CSU.35c]` De qué se compone «Para revisar», en el orden de `PARA_REVISAR`: «5 no cuadran · 6 sin costo estándar».
 * Antes la cifra decía siempre «no cuadran», aunque juntara clases con remedios distintos (Q.2: explicar el número).
 */
export function desgloseRevisar(por: Partial<Record<ClaseTicketSinFactura, ConteoClaseDto>>): string {
  return PARA_REVISAR.filter((c) => (por[c]?.tickets ?? 0) > 0)
    .map((c) => plural(por[c]?.tickets ?? 0, DICHO_REVISAR[c][0], DICHO_REVISAR[c][1])).join(' · ');
}

export type FiltroDias = 'todos' | 'convertible' | 'ya_facturado' | 'revisar';

const NOMBRES_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** `2026-04` → «abril de 2026». */
export function mesLargo(mes: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(mes ?? '');
  return m ? `${NOMBRES_MES[Number(m[2]) - 1] ?? m[2]} de ${m[1]}` : String(mes ?? '');
}

export const plural = (n: number, uno: string, varios: string): string => `${n.toLocaleString('es-MX')} ${n === 1 ? uno : varios}`;

const sumaConteos = (xs: (ConteoClaseDto | undefined)[]): ConteoClaseDto => ({
  tickets: xs.reduce((s, x) => s + (x?.tickets ?? 0), 0),
  importe: xs.reduce((s, x) => s + Math.round((x?.importe ?? 0) * 100), 0) / 100,
});

/** Lo de arriba de la pantalla: cuánto se puede convertir, cuánto ya está facturado, qué se revisa y qué escribió la Suite. */
export interface ResumenTickets {
  convertible: ConteoClaseDto;
  diasConvertibles: number;
  yaFacturado: ConteoClaseDto;
  revisar: ConteoClaseDto;
  reciente: ConteoClaseDto;
  escritas: number;
  enCurso: number;
  noSeEscribieron: number;
}

export function resumenTickets(d: Pick<TicketsSinFacturaDto, 'por_clase' | 'dias'>): ResumenTickets {
  const conv = (e: EstadoConversionTicket) => d.dias.reduce((s, x) => s + (x.conversion[e] ?? 0), 0);
  return {
    convertible: sumaConteos([d.por_clase.convertible]),
    diasConvertibles: d.dias.filter((x) => (x.por_clase.convertible?.tickets ?? 0) > 0).length,
    yaFacturado: sumaConteos([d.por_clase.ya_facturado]),
    revisar: sumaConteos(PARA_REVISAR.map((c) => d.por_clase[c])),
    reciente: sumaConteos([d.por_clase.reciente]),
    escritas: conv('escrito'),
    enCurso: EN_CURSO.reduce((s, e) => s + conv(e), 0),
    noSeEscribieron: conv('rechazado'),
  };
}

/** Un renglón de la tabla de días, ya dicho. */
export interface RenglonDia {
  fecha: string;
  convertible: ConteoClaseDto | null;
  /** Lo que no se convierte, con su causa: «657 ya facturados · 2 no cuadran». Vacío = nada. */
  noSe: string;
  /** Lo que va de la conversión: «594 escritas · 1 no se escribió». Vacío = nada en la bitácora. */
  conversion: string;
  /** Hay algo que la pasada todavía tiene que hacer. */
  enCurso: boolean;
  /** Hubo algo que no se escribió. */
  conRechazo: boolean;
  clases: Set<ClaseTicketSinFactura>;
}

export function renglonDia(d: DiaSinFacturaDto): RenglonDia {
  const n = (c: ClaseTicketSinFactura) => d.por_clase[c]?.tickets ?? 0;
  const noSe: string[] = [];
  if (n('ya_facturado')) noSe.push(plural(n('ya_facturado'), 'ya facturado', 'ya facturados'));
  const revisar = desgloseRevisar(d.por_clase);
  if (revisar) noSe.push(revisar);
  const c = (e: EstadoConversionTicket) => d.conversion[e] ?? 0;
  const conv: string[] = [];
  if (c('escrito')) conv.push(plural(c('escrito'), 'escrita', 'escritas'));
  const curso = EN_CURSO.reduce((s, e) => s + c(e), 0);
  if (curso) conv.push(`${curso.toLocaleString('es-MX')} en cola`);
  if (c('rechazado')) conv.push(plural(c('rechazado'), 'no se escribió', 'no se escribieron'));
  return {
    fecha: d.fecha,
    convertible: n('convertible') ? (d.por_clase.convertible as ConteoClaseDto) : null,
    noSe: noSe.join(' · '), conversion: conv.join(' · '), enCurso: curso > 0, conRechazo: c('rechazado') > 0,
    clases: new Set((Object.keys(d.por_clase) as ClaseTicketSinFactura[]).filter((k) => n(k) > 0)),
  };
}

/**
 * El orden de los días: primero los que tienen algo que convertir (lo que se viene a hacer), del más viejo al más nuevo
 * (el rezago más viejo es el de la póliza del mes más viejo); después los demás, también del más viejo al más nuevo.
 */
export function ordenarDias(rs: RenglonDia[]): RenglonDia[] {
  return [...rs].sort((a, b) => Number(!!b.convertible) - Number(!!a.convertible) || a.fecha.localeCompare(b.fecha));
}

export function cumpleFiltro(r: RenglonDia, f: FiltroDias): boolean {
  if (f === 'todos') return true;
  if (f === 'convertible') return !!r.convertible;
  if (f === 'ya_facturado') return r.clases.has('ya_facturado');
  return PARA_REVISAR.some((c) => r.clases.has(c));
}

/** Lo que puede hacer la Suite en esa sucursal, en una frase para la gente. Los motivos técnicos van aparte. */
export function estadoDeLaEscritura(c: ConfiguracionConversionDto, sucursal: string, nombre: string, nombreV1: string): {
  tono: 'info' | 'aviso'; texto: string; tecnico: string[];
} {
  if (!c.sucursales_v1.includes(sucursal)) {
    return {
      tono: 'aviso', tecnico: [],
      texto: `En ${nombre} la conversión no está disponible: sólo se convierten los tickets de mostrador de ${nombreV1}. Aquí sólo se ve.`,
    };
  }
  const tecnico = c.motivos.filter((m) => !m.startsWith('La v1'));
  if (!c.encendida) {
    return {
      tono: 'aviso', tecnico,
      // [CSU.43] El acto ya no es «confirmar el día»: se marcan los tickets, se validan y se convierten.
      texto: `La Suite todavía no escribe en Kepler de ${nombre}. Puedes validar los tickets de efectivo de un corte. Lo confirmado queda en cola hasta que se habilite la escritura.`,
    };
  }
  const tope = c.tope_dia === null ? '' : ` Hasta ${plural(c.tope_dia, 'factura', 'facturas')} al día: hoy van ${c.escritas_hoy.toLocaleString('es-MX')}.`;
  return { tono: 'info', tecnico: [], texto: `La Suite escribe en Kepler de ${nombre} lo que se convierte, un ticket a la vez.${tope}` };
}

/**
 * `[CSU.40]` Lo que va de la conversión del día, y **por qué espera lo que espera**. Medido el 2026-12-07: con tope 1 se
 * confirmaron 278 tickets, salió uno y los otros 277 decían sólo «en cola»; el alto por tope estaba en la bitácora del
 * worker. `null` = nada de ese día entró a la conversión.
 */
export function avanceDeLaConversion(
  estados: readonly EstadoConversionTicket[], c: Pick<ConfiguracionConversionDto, 'encendida' | 'tope_dia' | 'escritas_hoy'>,
): string | null {
  if (!estados.length) return null;
  const n = (e: EstadoConversionTicket) => estados.filter((x) => x === e).length;
  const enCola = estados.filter((x) => EN_CURSO.includes(x)).length;
  const partes = [
    n('escrito') ? plural(n('escrito'), 'escrita', 'escritas') : '',
    enCola ? `${enCola.toLocaleString('es-MX')} en cola` : '',
    n('rechazado') ? plural(n('rechazado'), 'no se escribió', 'no se escribieron') : '',
  ].filter(Boolean);
  let espera = '';
  if (enCola && !c.encendida) espera = ' Lo que está en cola espera a que se habilite la escritura en Kepler.';
  else if (enCola && c.tope_dia !== null && c.escritas_hoy >= c.tope_dia) {
    espera = ` Hoy ya se escribió el tope de ${plural(c.tope_dia, 'factura', 'facturas')} al día: lo que está en cola sigue mañana.`;
  }
  return `En la conversión: ${partes.join(' · ')}.${espera}`;
}

/** Qué es cada cuenta de la póliza: la base del importe, no el nombre contable (ése vive en Kepler). */
export function queEsLaCuenta(a: AsientoPolizaDto): string {
  if (a.cargo_abono === 'C') return 'El total de los tickets, con impuestos';
  if (a.cuenta.startsWith('205-001')) return 'El IVA';
  if (a.cuenta.startsWith('205-002')) return 'El IEPS';
  if (a.cuenta.startsWith('401')) return 'La venta, sin impuestos';
  return 'Abono';
}

/** La pregunta de confirmar, con todo lo que cambia: cuántos, cuánto, a qué mes va la póliza y si ya pasó. */
export function textoDeConfirmar(d: { fecha: string; nombre: string; mes_contable: string; tabla_poliza: string; mes_pasado: boolean },
  n: number, importe: number, dmy: (f: string) => string): string {
  return `Se ponen en cola ${plural(n, 'ticket', 'tickets')} del ${dmy(d.fecha)} de ${d.nombre}, por ${money(importe)} con impuestos. `
    + `La Suite escribirá en Kepler una factura no fiscal por ticket, con la fecha del ticket, y su póliza quedará en ${mesLargo(d.mes_contable)} (${d.tabla_poliza})`
    + `${d.mes_pasado ? ', un mes que ya pasó: Contabilidad la verá en «Pólizas escritas»' : ''}. Una factura escrita se da de baja en Kepler.`;
}

// ── [CSU.43] Marcar, validar y convertir ─────────────────────────────────────────────────────────────────────────

/** Una validación que contestó (la de `ok: false` sólo trae su motivo). */
export type ValidacionHecha = Extract<ValidacionSeleccionSinFacturaDto, { ok: true }>;

/**
 * `[CSU.43]` ¿Se puede marcar este ticket? La misma condición con que el servidor lo convertiría (`evaluarSeleccion`):
 * convertible, la simulación no lo rechaza, y no está en la conversión (o no se escribió y se vuelve a intentar). Lo que
 * no pasa no lleva casilla: no se ofrece lo que el servidor no convertiría.
 */
export function seleccionable(t: Pick<TicketSinFacturaDto, 'clase' | 'simulacion' | 'conversion'>): boolean {
  return t.clase === 'convertible' && !!t.simulacion && t.simulacion.motivo === null
    && (!t.conversion || t.conversion.estado === 'rechazado' || t.conversion.estado === 'en_duda' || t.conversion.requiere_confirmar_corte === true);
}

/** `[CSU.43]` El botón que marca (o desmarca) todo lo que se puede convertir del día. */
export function textoMarcarTodos(n: number, todosMarcados: boolean): string {
  if (todosMarcados) return 'Quitar las marcas';
  return n === 1 ? 'Marcar el que se puede convertir' : `Marcar los ${n.toLocaleString('es-MX')} que se pueden convertir`;
}

/** `[CSU.43]` La identidad de una selección: sus documentos, sin repetir y ordenados. Una validación vale sólo para ésta. */
export function claveSeleccion(ts: readonly Pick<TicketSinFacturaDto, 'documento'>[]): string {
  return [...new Set(ts.map((t) => t.documento))].sort().join(',');
}

/** Cuántos y cuánto (con impuestos), sumado a centavos. */
export function sumaTickets(ts: readonly { total: number | null }[]): ConteoClaseDto {
  return { tickets: ts.length, importe: ts.reduce((s, t) => s + Math.round((t.total ?? 0) * 100), 0) / 100 };
}

/**
 * `[CSU.43]` La línea bajo los botones: qué falta para convertir, o qué dijo la validación de ESTA selección. Convertir
 * sólo se enciende con una validación vigente con algo listo (`puedeConvertirSeleccion`).
 */
export function lineaDeValidacion(marcados: number, v: ValidacionSeleccionSinFacturaDto | null, vigente: boolean, hora: (iso: string) => string):
  { tono: 'info' | 'ok' | 'aviso'; texto: string } {
  if (!marcados) return { tono: 'info', texto: 'Marca los tickets que vas a convertir y valídalos: la Suite revisa cada uno con lo que hay ahora, sin escribir nada.' };
  if (!v) return { tono: 'info', texto: 'Valida los marcados antes de convertir: la Suite revisa cada uno con lo que hay ahora, sin escribir nada.' };
  if (!vigente) return { tono: 'aviso', texto: 'Cambiaste los marcados después de validar: vuelve a validar.' };
  if (!v.ok) return { tono: 'aviso', texto: `No se puede convertir: ${v.motivo}.` };
  const no = v.tickets.filter((t) => !t.listo).length;
  const noTxt = no ? ` · ${plural(no, 'no pasa', 'no pasan')} (cada uno dice por qué en su renglón)` : '';
  if (!v.listos.tickets) return { tono: 'aviso', texto: `Validado a las ${hora(v.validado_en)}: ninguno de los marcados se puede convertir ahora${noTxt}.` };
  return { tono: no ? 'aviso' : 'ok', texto: `Validado a las ${hora(v.validado_en)}: ${plural(v.listos.tickets, 'listo', 'listos')} para convertir · ${money(v.listos.importe)} con impuestos${noTxt}.` };
}

/** `[CSU.43]` Convertir se enciende sólo con la validación de la selección actual, y con algo listo. */
export function puedeConvertirSeleccion(v: ValidacionSeleccionSinFacturaDto | null, vigente: boolean): v is ValidacionHecha {
  return !!v && vigente && v.ok && v.listos.tickets > 0;
}

/** `[CSU.43]` La pregunta de convertir: la de confirmar, más los marcados que no pasaron y no se mandan. */
export function textoDeConvertir(d: { fecha: string; nombre: string; mes_contable: string; tabla_poliza: string; mes_pasado: boolean },
  v: ValidacionHecha, dmy: (f: string) => string): string {
  const no = v.tickets.filter((t) => !t.listo).length;
  return textoDeConfirmar(d, v.listos.tickets, v.listos.importe, dmy)
    + (no ? ` ${plural(no, 'marcado no pasó la validación y no se manda', 'marcados no pasaron la validación y no se mandan')}.` : '');
}

/**
 * Los tickets de un día: primero los que NO se pueden convertir (son los que piden una explicación: Q.3, «señalar dónde
 * está la diferencia»; en un día de 596 el que no cuadra quedaba enterrado), después los demás; dentro, por caja y folio.
 */
export function ordenarTickets(ts: TicketSinFacturaDto[]): TicketSinFacturaDto[] {
  return [...ts].sort((a, b) => Number(a.clase === 'convertible') - Number(b.clase === 'convertible') || a.caja - b.caja || a.folio.localeCompare(b.folio));
}

/**
 * La respuesta de un día (Q.1), sin afirmar de más (revisión de CSU.42): cuánto se puede convertir; qué ya está en la
 * conversión; qué no se escribiría (la simulación lo rechazó, con su motivo); y fuera de la v1, que ahí no se convierte.
 */
export function respuestaDelDia(d: Pick<DiaTicketsSinFacturaDto, 'tickets' | 'por_encolar' | 'mes_contable' | 'nombre' | 'sucursal' | 'configuracion'>): string {
  const conv = d.tickets.filter((t) => t.clase === 'convertible');
  const no = d.tickets.length - conv.length;
  const noTxt = no ? ` ${plural(no, 'ticket no se puede convertir', 'tickets no se pueden convertir')}: cada uno dice por qué.` : '';
  if (!d.configuracion.sucursales_v1.includes(d.sucursal)) {
    const imp = conv.reduce((s, t) => s + Math.round(t.total * 100), 0) / 100;
    return conv.length
      ? `${plural(conv.length, 'ticket no tiene', 'tickets no tienen')} factura (${money(imp)} con impuestos), pero en ${d.nombre} la conversión todavía no está disponible.${noTxt}`
      : `Ningún ticket de este día se puede convertir.${noTxt}`;
  }
  const enConversion = conv.filter((t) => t.conversion && t.conversion.estado !== 'rechazado' && t.conversion.estado !== 'en_duda').length;
  const noSeEscribirian = conv.filter((t) => !!t.simulacion?.motivo).length;
  const otros = [
    enConversion ? `${plural(enConversion, 'ticket ya está', 'tickets ya están')} en la conversión` : '',
    noSeEscribirian ? `${plural(noSeEscribirian, 'no se escribiría', 'no se escribirían')} (cada uno dice por qué)` : '',
  ].filter(Boolean);
  if (d.por_encolar.tickets) {
    return `Se pueden convertir ${plural(d.por_encolar.tickets, 'ticket', 'tickets')} por ${money(d.por_encolar.importe)} con impuestos: `
      + `una factura no fiscal por ticket, con la fecha del ticket, y su póliza en ${mesLargo(d.mes_contable)}.`
      + `${otros.length ? ` Además: ${otros.join('; ')}.` : ''}${noTxt}`;
  }
  if (otros.length) return `Nada por convertir: ${otros.join('; ')}.${noTxt}`;
  return no ? `Ningún ticket de este día se puede convertir: ${plural(no, 'ticket', 'tickets')} con su causa abajo.` : 'Este día ya no tiene tickets sin factura.';
}

/** Lo que se puede buscar de un ticket en el día: su documento, su folio sin ceros, su importe, su clase y su conversión. */
export function camposBuscablesDeTicket(t: TicketSinFacturaDto): string[] {
  return [
    t.documento, t.folio, String(Number(t.folio)), `${t.caja}-${Number(t.folio)}`, money(t.total), String(t.total),
    CLASE[t.clase].label, t.conversion ? ESTADO[t.conversion.estado].label : '', t.conversion?.folio ? `UD1201-${t.conversion.folio}` : '',
    // [CSU.35c] Quien corrige la ficha llega con la clave del producto.
    ...(t.sin_costo ?? []),
  ];
}
