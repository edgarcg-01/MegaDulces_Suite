import { escritasQueCuentan } from '@megadulces/contracts';
import type {
  AsientoPolizaDto, ClaseTicketSinFactura, ConfiguracionConversionDto, ConteoClaseDto, ConversionTicketDto, DiaSinFacturaDto, DiaTicketsSinFacturaDto,
  EnKeplerUd1201, EstadoConversionTicket, TicketSinFacturaDto, TicketsSinFacturaDto, ValidacionSeleccionSinFacturaDto,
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
  // [CSU.46] Sólo tickets de un cliente con nombre: lo que de otro modo se convertiría y le falta un dato del cliente en Kepler.
  sin_cliente: { label: 'Cliente sin ficha', causa: 'Su cliente no está una sola vez en el catálogo de clientes de la sucursal en Kepler: no hay a nombre de quién facturar. Se corrige en Kepler', sev: 'warn' },
  sin_cuenta: { label: 'Grupo sin cuenta', causa: 'El grupo de su cliente no dice a qué cuenta de ventas va la póliza en el catálogo de grupos de Kepler. Se corrige en Kepler', sev: 'warn' },
};

/**
 * `[CSU.35c]` La causa de UN ticket: la de su clase y, si le falta un costo, qué producto (Q.3: señalar dónde está, no
 * sólo que algo falta — es lo que alguien tiene que ir a corregir en la ficha de Kepler).
 */
export function causaDeTicket(t: Pick<TicketSinFacturaDto, 'clase' | 'sin_costo'> & Partial<Pick<TicketSinFacturaDto, 'cliente'>>): string {
  // [CSU.46] Revisión de diseño de C3: qué cliente o qué grupo se corrige, no sólo que falta algo del cliente (Q.3).
  if ((t.clase === 'sin_cliente' || t.clase === 'sin_cuenta') && t.cliente?.causa) return `${t.cliente.causa} Se corrige en Kepler`;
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

/**
 * `[CSU.47]` Una escrita, según lo que dice Kepler de su UD1201 (anexo TF §8g). La que no tiene dato de Kepler sigue
 * siendo «Escrita», y lo dice en gris. La dada de baja va neutra: no pide nada aquí, se da de baja en Kepler.
 */
export const EN_KEPLER: Record<EnKeplerUd1201, { label: string; sev: Severidad; nota: string | null }> = {
  viva: { label: 'Escrita', sev: 'success', nota: null },
  sin_ver: { label: 'Escrita', sev: 'success', nota: 'Sin dato de Kepler' },
  de_baja: { label: 'Dada de baja en Kepler', sev: 'secondary', nota: null },
  liga_rota: { label: 'Revisar en Kepler', sev: 'danger', nota: 'En Kepler ese folio es de otro ticket' },
};

/** `[CSU.47]` La etiqueta de una conversión: la de la bitácora, o la de Kepler si está escrita y se le preguntó. */
export function etiquetaDeConversion(c: Pick<ConversionTicketDto, 'estado' | 'en_kepler'>): { label: string; sev: Severidad; nota: string | null } {
  return c.estado === 'escrito' && c.en_kepler ? EN_KEPLER[c.en_kepler] : { ...ESTADO[c.estado], nota: null };
}

/** Lo que todavía no termina: lo que la pasada tiene por hacer. */
export const EN_CURSO: readonly EstadoConversionTicket[] = ['pendiente', 'escribiendo', 'en_duda', 'apagado'];

/** Lo que no se puede convertir y se revisa en Kepler (la cifra «Para revisar»). */
export const PARA_REVISAR: readonly ClaseTicketSinFactura[] = [
  'no_cuadra', 'sin_costo', 'parcial', 'sin_renglones', 'no_efectivo', 'pago_sin_confirmar', 'sin_corte', 'sin_cliente', 'sin_cuenta',
];

/** Cómo se dice cada clase de «Para revisar» al contarla: «2 no cuadran», «6 sin costo estándar». */
const DICHO_REVISAR: Record<string, [string, string]> = {
  no_cuadra: ['no cuadra', 'no cuadran'],
  sin_costo: ['sin costo estándar', 'sin costo estándar'],
  parcial: ['facturado en parte', 'facturados en parte'],
  sin_renglones: ['sin renglones', 'sin renglones'],
  no_efectivo: ['con otro medio de pago', 'con otro medio de pago'],
  pago_sin_confirmar: ['con pago por confirmar', 'con pago por confirmar'],
  sin_corte: ['sin corte confirmado', 'sin corte confirmado'],
  sin_cliente: ['con cliente sin ficha', 'con cliente sin ficha'],
  sin_cuenta: ['con grupo sin cuenta', 'con grupo sin cuenta'],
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
  /** `[CSU.47]` Sin las que Kepler dio de baja ni las de liga rota. */
  escritas: number;
  /** `[CSU.47]` Las que escribió la Suite y Kepler dio de baja. */
  deBaja: number;
  /** `[CSU.47]` Las que en Kepler tienen el folio de otro ticket. */
  ligaRota: number;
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
    escritas: d.dias.reduce((s, x) => s + escritasQueCuentan(x), 0),
    deBaja: d.dias.reduce((s, x) => s + (x.en_kepler?.de_baja ?? 0), 0),
    ligaRota: d.dias.reduce((s, x) => s + (x.en_kepler?.liga_rota ?? 0), 0),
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
  /** `[CSU.46]` De los que se pueden convertir, los de un cliente con nombre. `null` = ninguno. */
  conNombre: ConteoClaseDto | null;
}

export function renglonDia(d: DiaSinFacturaDto): RenglonDia {
  const n = (c: ClaseTicketSinFactura) => d.por_clase[c]?.tickets ?? 0;
  const noSe: string[] = [];
  if (n('ya_facturado')) noSe.push(plural(n('ya_facturado'), 'ya facturado', 'ya facturados'));
  const revisar = desgloseRevisar(d.por_clase);
  if (revisar) noSe.push(revisar);
  const c = (e: EstadoConversionTicket) => d.conversion[e] ?? 0;
  const conv: string[] = [];
  const escritas = escritasQueCuentan(d);
  if (escritas) conv.push(plural(escritas, 'escrita', 'escritas'));
  // [CSU.47] Lo que Kepler dio de baja ya no cuenta como escrita: se dice aparte.
  if (d.en_kepler?.de_baja) conv.push(plural(d.en_kepler.de_baja, 'dada de baja en Kepler', 'dadas de baja en Kepler'));
  if (d.en_kepler?.liga_rota) conv.push(plural(d.en_kepler.liga_rota, 'por revisar en Kepler', 'por revisar en Kepler'));
  const curso = EN_CURSO.reduce((s, e) => s + c(e), 0);
  if (curso) conv.push(`${curso.toLocaleString('es-MX')} en cola`);
  if (c('rechazado')) conv.push(plural(c('rechazado'), 'no se escribió', 'no se escribieron'));
  return {
    fecha: d.fecha,
    convertible: n('convertible') ? (d.por_clase.convertible as ConteoClaseDto) : null,
    noSe: noSe.join(' · '), conversion: conv.join(' · '), enCurso: curso > 0, conRechazo: c('rechazado') > 0,
    clases: new Set((Object.keys(d.por_clase) as ClaseTicketSinFactura[]).filter((k) => n(k) > 0)),
    conNombre: d.con_nombre?.tickets ? d.con_nombre : null,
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

/**
 * Lo que puede hacer la Suite en esa sucursal, en una frase para la gente. Los motivos técnicos van aparte. `[CSU.46]` Con
 * `conNombre` (la sucursal tiene el interruptor de tickets con nombre), una frase más con su escritura, que es aparte (D3).
 */
export function estadoDeLaEscritura(c: ConfiguracionConversionDto, sucursal: string, nombre: string, nombreV1: string,
  conNombre: ConfiguracionConversionDto | null = null): {
  tono: 'info' | 'aviso'; texto: string; tecnico: string[];
} {
  const base = escrituraDeContado(c, sucursal, nombre, nombreV1);
  if (!conNombre?.habilitada || !c.sucursales_v1.includes(sucursal)) return base;
  // Revisión de diseño de C3: los motivos del interruptor de los de nombre no se suman a «Para Sistemas» (nombraban la
  // sucursal por su número y repetían los de contado); la frase ya dice qué escritura espera.
  if (conNombre.encendida) {
    const tope = conNombre.tope_dia === null ? ''
      : `, con su propio tope: hasta ${plural(conNombre.tope_dia, 'factura', 'facturas')} al día, hoy van ${conNombre.escritas_hoy.toLocaleString('es-MX')}`;
    // Con la de contado apagada, su frase («la Suite todavía no escribe en Kepler») negaría la de los de nombre; y el
    // vocabulario pide el estado, no «la Suite todavía no…».
    if (!c.encendida) {
      return {
        ...base,
        texto: `La escritura en Kepler de los tickets de contado de ${nombre} está apagada: lo confirmado queda en cola hasta que se habilite. `
          + `Los de un cliente con nombre sí se escriben${tope}.`,
      };
    }
    return { ...base, texto: `${base.texto} Los tickets de un cliente con nombre también se escriben${tope}.` };
  }
  if (!c.encendida) return base;
  return {
    tono: 'aviso', tecnico: base.tecnico,
    texto: `${base.texto} Los tickets de un cliente con nombre se validan y quedan en cola hasta que se habilite su escritura.`,
  };
}

function escrituraDeContado(c: ConfiguracionConversionDto, sucursal: string, nombre: string, nombreV1: string): {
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
  kepler: { de_baja: number; liga_rota: number } = { de_baja: 0, liga_rota: 0 },
): string | null {
  if (!estados.length) return null;
  const n = (e: EstadoConversionTicket) => estados.filter((x) => x === e).length;
  const enCola = estados.filter((x) => EN_CURSO.includes(x)).length;
  // [CSU.47] Lo que Kepler dio de baja (o cuyo folio es de otro ticket) ya no cuenta como escrita: se dice aparte.
  const escritas = n('escrito') - kepler.de_baja - kepler.liga_rota;
  const partes = [
    escritas ? plural(escritas, 'escrita', 'escritas') : '',
    kepler.de_baja ? plural(kepler.de_baja, 'dada de baja en Kepler', 'dadas de baja en Kepler') : '',
    kepler.liga_rota ? `${kepler.liga_rota.toLocaleString('es-MX')} por revisar en Kepler` : '',
    enCola ? `${enCola.toLocaleString('es-MX')} en cola` : '',
    n('rechazado') ? plural(n('rechazado'), 'no se escribió', 'no se escribieron') : '',
  ].filter(Boolean);
  const espera = esperaDeLaCola(enCola, c);
  return `En la conversión: ${partes.join(' · ')}.${espera ? ` ${espera}` : ''}`;
}

/** Por qué espera lo que está en cola, con la escritura que le toca; `''` si nada lo detiene. */
function esperaDeLaCola(enCola: number, c: Pick<ConfiguracionConversionDto, 'encendida' | 'tope_dia' | 'escritas_hoy'>): string {
  if (enCola && !c.encendida) return 'Lo que está en cola espera a que se habilite la escritura en Kepler.';
  if (enCola && c.tope_dia !== null && c.escritas_hoy >= c.tope_dia) {
    return `Hoy ya se escribió el tope de ${plural(c.tope_dia, 'factura', 'facturas')} al día: lo que está en cola sigue mañana.`;
  }
  return '';
}

/**
 * `[CSU.46]` Por qué espera lo que está en cola de un cliente con nombre. Su tope nace en 1 (D3): «sigue mañana» sería falso
 * con cinco en cola (revisión de diseño de C3), así que se dice el ritmo, en el orden en que la pasada los toma.
 */
function esperaDeLaColaConNombre(enCola: number, c: Pick<ConfiguracionConversionDto, 'encendida' | 'tope_dia' | 'escritas_hoy'>): string {
  if (!enCola) return '';
  if (!c.encendida) return 'Lo que está en cola espera a que se habilite su escritura en Kepler.';
  if (c.tope_dia === null) return '';
  const caben = Math.max(0, c.tope_dia - c.escritas_hoy);
  if (enCola <= caben) return '';
  const ritmo = `Sale a ${plural(c.tope_dia, 'factura', 'facturas')} por día, del ticket más viejo al más nuevo`;
  if (caben) return `${ritmo}: hoy ${caben === 1 ? 'cabe 1 más' : `caben ${caben.toLocaleString('es-MX')} más`}.`;
  return `${ritmo}: ${c.tope_dia === 1 ? 'la de hoy ya salió' : 'las de hoy ya salieron'}.`;
}

/**
 * `[CSU.46]` El avance del día con los dos tipos de ticket: cada uno espera por su propia escritura (D3), así que el porqué
 * se dice por tipo. Sin tickets con nombre en cola es, letra por letra, el de siempre.
 */
export function avanceDelDia(
  d: Pick<DiaTicketsSinFacturaDto, 'tickets' | 'ya_convertidos' | 'configuracion' | 'configuracion_con_nombre'>,
): string | null {
  const filas = [
    ...d.tickets.map((t) => ({ c: t.conversion, conNombre: !!t.cliente })),
    ...d.ya_convertidos.map((x) => ({ c: x.conversion, conNombre: !!x.cliente })),
  ];
  const estados = filas.flatMap((x) => (x.c ? [x.c.estado] : []));
  const fuera = (k: EnKeplerUd1201) => filas.filter((x) => x.c?.estado === 'escrito' && x.c.en_kepler === k).length;
  const kepler = { de_baja: fuera('de_baja'), liga_rota: fuera('liga_rota') };
  const enCola = (conNombre: boolean) => filas.filter((x) => x.c && x.conNombre === conNombre && EN_CURSO.includes(x.c.estado)).length;
  const cn = d.configuracion_con_nombre;
  if (!cn?.habilitada || !enCola(true)) return avanceDeLaConversion(estados, d.configuracion, kepler);
  // Sólo el conteo: el porqué va por tipo.
  const linea = avanceDeLaConversion(estados, { encendida: true, tope_dia: null, escritas_hoy: 0 }, kepler) as string;
  const contado = esperaDeLaCola(enCola(false), d.configuracion);
  const conNombre = esperaDeLaColaConNombre(enCola(true), cn);
  return [linea, contado ? `De contado: ${minuscula(contado)}` : '', conNombre ? `De un cliente con nombre: ${minuscula(conNombre)}` : '']
    .filter(Boolean).join(' ');
}

const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * `[CSU.46]` La nota del ticket en la conversión. La que se guarda al confirmar dice «lo escribe la siguiente pasada», y es
 * falsa si la escritura de su tipo está apagada o ya llegó a su tope de hoy (revisión de diseño de C3): lo que espera se
 * dice con la escritura que le toca (la de un cliente con nombre o la de contado), con quién lo confirmó. El reintento de
 * algo pasajero conserva su motivo; lo escrito no lleva nota (su folio ya lo dice); lo demás, la nota guardada.
 */
export function notaDeLaConversion(
  t: Pick<TicketSinFacturaDto, 'conversion' | 'cliente'>,
  d: Pick<DiaTicketsSinFacturaDto, 'configuracion' | 'configuracion_con_nombre'>,
): string | null {
  const c = t.conversion;
  if (!c || c.estado === 'escrito') return null;
  if ((c.estado !== 'pendiente' && c.estado !== 'apagado') || c.requiere_confirmar_corte) return c.nota;
  const conf = t.cliente ? d.configuracion_con_nombre ?? null : d.configuracion;
  const quien = c.confirmado_por ? `Confirmó ${c.confirmado_por}. ` : '';
  const cuando = (s: string) => `${quien}${s}`;
  if (!conf?.encendida) return cuando('Espera a que se habilite su escritura en Kepler.');
  if (conf.tope_dia !== null && conf.escritas_hoy >= conf.tope_dia) {
    return cuando(`Hoy ya se escribió el tope de ${plural(conf.tope_dia, 'factura', 'facturas')} al día: sale en otro día, del ticket más viejo al más nuevo.`);
  }
  if (c.estado === 'pendiente' && c.intentos > 0) return c.nota;
  return cuando('La Suite lo escribe en su siguiente revisión de la cola (a lo más una hora).');
}

/**
 * `[CSU.46]` Las cuentas de venta que en este día sólo usan los tickets de un cliente con nombre (la de su grupo, D4). Las
 * que comparten con los de contado no entran: ahí la venta es de los dos.
 */
export function cuentasSoloConNombre(tickets: readonly Pick<TicketSinFacturaDto, 'cliente' | 'simulacion'>[]): Set<string> {
  const ventas = (conCliente: boolean) => new Set(tickets.filter((t) => !!t.cliente === conCliente)
    .flatMap((t) => (t.simulacion?.asientos ?? []).filter((a) => a.cargo_abono === 'A' && a.cuenta.startsWith('401')).map((a) => a.cuenta)));
  const contado = ventas(false);
  return new Set([...ventas(true)].filter((c) => !contado.has(c)));
}

/**
 * Qué es cada cuenta de la póliza: la base del importe, no el nombre contable (ése vive en Kepler). `[CSU.46]` La venta que
 * va a la cuenta del grupo de un cliente con nombre lo dice (con dos renglones de venta, decían lo mismo).
 */
export function queEsLaCuenta(a: AsientoPolizaDto, soloConNombre: ReadonlySet<string> = new Set()): string {
  if (a.cargo_abono === 'C') return 'El total de los tickets, con impuestos';
  if (a.cuenta.startsWith('205-001')) return 'El IVA';
  if (a.cuenta.startsWith('205-002')) return 'El IEPS';
  if (soloConNombre.has(a.cuenta)) return 'La venta de los tickets con nombre, sin impuestos (la cuenta de su grupo)';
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

/**
 * `[CSU.46]` Lo que pasa con las facturas de un cliente con nombre, en una frase (revisión de diseño de C3: confirmar y la
 * respuesta del día no lo decían). `''` si no hay.
 */
function fraseDeLosConNombre(n: number, cn: Pick<ConfiguracionConversionDto, 'encendida'> | null | undefined): string {
  if (!n) return '';
  const espera = !cn?.encendida;
  return n === 1
    ? `La de un cliente con nombre sale a su nombre${espera ? ' y queda en cola hasta que se habilite su escritura' : ''}.`
    : `Las de un cliente con nombre salen a su nombre${espera ? ' y quedan en cola hasta que se habilite su escritura' : ''}.`;
}

/**
 * `[CSU.43]` La pregunta de convertir: la de confirmar, más los marcados que no pasaron y no se mandan. `[CSU.46]` Con los
 * tickets del día, también cuántos de los listos van a nombre de un cliente y qué pasa con ellos.
 */
export function textoDeConvertir(d: { fecha: string; nombre: string; mes_contable: string; tabla_poliza: string; mes_pasado: boolean;
  tickets?: readonly Pick<TicketSinFacturaDto, 'documento' | 'cliente'>[]; configuracion_con_nombre?: ConfiguracionConversionDto },
  v: ValidacionHecha, dmy: (f: string) => string): string {
  const no = v.tickets.filter((t) => !t.listo).length;
  const conCliente = new Set((d.tickets ?? []).filter((t) => t.cliente).map((t) => t.documento));
  const conNombre = v.tickets.filter((t) => t.listo && conCliente.has(t.documento)).length;
  const frase = fraseDeLosConNombre(conNombre, d.configuracion_con_nombre);
  return textoDeConfirmar(d, v.listos.tickets, v.listos.importe, dmy)
    + (frase ? ` De ellos, ${plural(conNombre, 'va', 'van')} a nombre de un cliente. ${frase}` : '')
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
export function respuestaDelDia(
  d: Pick<DiaTicketsSinFacturaDto, 'tickets' | 'por_encolar' | 'mes_contable' | 'nombre' | 'sucursal' | 'configuracion' | 'configuracion_con_nombre'>,
): string {
  const conv = d.tickets.filter((t) => t.clase === 'convertible');
  const no = d.tickets.length - conv.length;
  const noTxt = no ? ` ${plural(no, 'ticket no se puede convertir', 'tickets no se pueden convertir')}: cada uno dice por qué.` : '';
  if (!d.configuracion.sucursales_v1.includes(d.sucursal)) {
    const imp = conv.reduce((s, t) => s + Math.round(t.total * 100), 0) / 100;
    return conv.length
      ? `${plural(conv.length, 'ticket no tiene', 'tickets no tienen')} factura (${money(imp)} con impuestos), pero en ${d.nombre} la conversión todavía no está disponible.${noTxt}`
      : `Ningún ticket de este día se puede convertir.${noTxt}`;
  }
  // [CSU.47] El que tiene su UD1201 dada de baja (o con el folio de otro ticket) no «está en la conversión»: se dice qué le pasó.
  const enKepler = (k: EnKeplerUd1201) => conv.filter((t) => t.conversion?.estado === 'escrito' && t.conversion.en_kepler === k).length;
  const baja = enKepler('de_baja');
  const rota = enKepler('liga_rota');
  const enConversion = conv.filter((t) => t.conversion && t.conversion.estado !== 'rechazado' && t.conversion.estado !== 'en_duda').length - baja - rota;
  const noSeEscribirian = conv.filter((t) => !!t.simulacion?.motivo).length;
  const otros = [
    enConversion ? `${plural(enConversion, 'ticket ya está', 'tickets ya están')} en la conversión` : '',
    baja ? `${plural(baja, 'ticket tiene', 'tickets tienen')} su factura dada de baja en Kepler y se ${baja === 1 ? 'revisa' : 'revisan'} con Contabilidad` : '',
    rota ? `${plural(rota, 'ticket tiene', 'tickets tienen')} en Kepler el folio de otro ticket y se ${rota === 1 ? 'revisa' : 'revisan'} en Kepler` : '',
    noSeEscribirian ? `${plural(noSeEscribirian, 'no se escribiría', 'no se escribirían')} (cada uno dice por qué)` : '',
  ].filter(Boolean);
  if (d.por_encolar.tickets) {
    // [CSU.46] Cuántos de ellos van a nombre de un cliente (la misma condición con que se marcan).
    const conNombre = d.tickets.filter((t) => t.cliente && seleccionable(t)).length;
    return `Se pueden convertir ${plural(d.por_encolar.tickets, 'ticket', 'tickets')}`
      + `${conNombre ? ` (${conNombre.toLocaleString('es-MX')} a nombre de un cliente)` : ''} por ${money(d.por_encolar.importe)} con impuestos: `
      + `una factura no fiscal por ticket, con la fecha del ticket, y su póliza en ${mesLargo(d.mes_contable)}.`
      + `${conNombre ? ` ${fraseDeLosConNombre(conNombre, d.configuracion_con_nombre)}` : ''}`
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
    // [CSU.46] La cajera llega con el nombre del cliente, su clave o su RFC; y «cliente» trae a todos los de nombre (lo que
    // dice la tira del día, «a nombre de un cliente», y la búsqueda lo ofrece).
    ...(t.cliente ? ['con nombre', 'a nombre de un cliente', t.cliente.clave, t.cliente.nombre ?? '', t.cliente.rfc ?? ''] : []),
  ];
}
