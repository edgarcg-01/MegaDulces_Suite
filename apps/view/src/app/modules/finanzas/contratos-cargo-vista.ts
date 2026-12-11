import {
  CONCEPTOS_RENGLON_CARGO, NOMBRE_TIPO_CONTRATO_CARGO, TIPOS_CON_DOCUMENTO, WAREHOUSE_DISPLAY_ORDER, problemasDeEncabezado, problemasDeRenglon,
  exigeDocumentoParaConfirmar, problemasParaConfirmar,
  type CadenciaContratoCargo, type ConceptoRenglonCargo, type ContratoCargo, type CrearContratoCargoBody, type EditarContratoCargoBody,
  type EncabezadoContratoCargoBody, type EstadoContratoCargo, type FilaTablaContratoCargo, type OrigenContratoCargo, type ReglaImporteCargo,
  type RenglonContratoCargoBody, type TipoContratoCargo,
} from '@megadulces/contracts';

/**
 * `[PGP.214]` Lo que la pantalla de contratos hace con un contrato SIN tocar la red: el borrador que se edita, qué le falta
 * para guardarse o confirmarse (las mismas reglas que la API, de `@megadulces/contracts`), los cuerpos que se mandan y la
 * tabla de amortización pegada desde Excel. Aparte del componente para probarlo sin montar nada.
 */

export const NOMBRE_CONCEPTO: Record<ConceptoRenglonCargo, string> = {
  renta: 'Renta', capital: 'Capital', interes: 'Interés', iva: 'IVA', seguro: 'Seguro', comision: 'Comisión', otro: 'Otro',
};
export const NOMBRE_REGLA: Record<ReglaImporteCargo, string> = {
  fijo: 'Importe fijo', tabla: 'Por tabla de amortización', estimado: 'Estimado (lo último que cobró el banco)',
};
export const NOMBRE_ESTADO = { propuesto: 'Por confirmar', confirmado: 'Vigente', terminado: 'Terminado', cancelado: 'Rechazado' } as const;

/** Los tipos que se pueden elegir (por clasificar no: es lo que la persona viene a decir). */
export const TIPOS_ELEGIBLES = (Object.keys(NOMBRE_TIPO_CONTRATO_CARGO) as TipoContratoCargo[])
  .filter((t) => t !== 'por_clasificar')
  .map((t) => ({ label: NOMBRE_TIPO_CONTRATO_CARGO[t], value: t }));
export const CONCEPTOS_ELEGIBLES = CONCEPTOS_RENGLON_CARGO.map((c) => ({ label: NOMBRE_CONCEPTO[c], value: c }));
export const REGLAS_ELEGIBLES = (['fijo', 'tabla', 'estimado'] as const).map((r) => ({ label: NOMBRE_REGLA[r], value: r }));

/** Las sucursales por NOMBRE (`[SUC.1]`), guardando el código de Kepler de dos dígitos que pide la base. */
export const SUCURSALES_ELEGIBLES = WAREHOUSE_DISPLAY_ORDER
  .map((g) => ({ label: g.name, value: g.codes.find((c) => /^0\d$/.test(c)) ?? null }))
  .filter((o): o is { label: string; value: string } => !!o.value);

export interface RenglonBorrador {
  /** `null` = un concepto nuevo (se agrega al final; ninguno se borra). */
  id: string | null;
  concepto: ConceptoRenglonCargo;
  descripcion: string;
  regla_importe: ReglaImporteCargo;
  importe_fijo: number | null;
  cargos_por_periodo: number;
  tasa_referencia: string;
  tasa_puntos: number | null;
  base_dias: 360 | 365 | null;
  tabla: FilaTablaContratoCargo[];
  /** La serie del banco que lo originó: es su evidencia, no se edita. */
  series_key: string | null;
}

export interface BorradorContrato {
  tipo: TipoContratoCargo;
  acreedor: string;
  referencia: string;
  cuenta_id: string | null;
  cadencia: CadenciaContratoCargo;
  dia_desde: number | null;
  dia_hasta: number | null;
  inicio: string | null;
  fin: string | null;
  kepler_acreedor: string;
  sucursal: string | null;
  notas: string;
  renglones: RenglonBorrador[];
}

const texto = (v: string | null | undefined) => (v ?? '').trim();
const textoONull = (v: string | null | undefined) => (texto(v) ? texto(v) : null);

export function renglonDe(r: ContratoCargo['renglones'][number]): RenglonBorrador {
  return {
    id: r.id, concepto: r.concepto, descripcion: r.descripcion, regla_importe: r.regla_importe, importe_fijo: r.importe_fijo,
    cargos_por_periodo: r.cargos_por_periodo || 1, tasa_referencia: r.tasa_referencia ?? '', tasa_puntos: r.tasa_puntos,
    base_dias: r.base_dias === 360 || r.base_dias === 365 ? r.base_dias : null, tabla: r.tabla.map((f) => ({ ...f })), series_key: r.series_key,
  };
}

export function borradorDe(c: ContratoCargo): BorradorContrato {
  return {
    tipo: c.tipo, acreedor: c.acreedor, referencia: c.referencia ?? '', cuenta_id: c.cuenta.id, cadencia: c.cadencia,
    dia_desde: c.dia_desde, dia_hasta: c.dia_hasta, inicio: c.inicio, fin: c.fin, kepler_acreedor: c.kepler_acreedor ?? '',
    sucursal: c.sucursal, notas: c.notas ?? '', renglones: c.renglones.map(renglonDe),
  };
}

export function renglonNuevo(o: Partial<RenglonBorrador> = {}): RenglonBorrador {
  return {
    id: null, concepto: 'otro', descripcion: '', regla_importe: 'fijo', importe_fijo: null, cargos_por_periodo: 1, tasa_referencia: '',
    tasa_puntos: null, base_dias: null, tabla: [], series_key: null, ...o,
  };
}

/** Un contrato nuevo, opcionalmente prellenado con un cargo del banco que no tiene contrato. */
export function borradorNuevo(desde?: { cuenta_id: string; fecha: string; importe: number; cabeza: string | null; concepto: string | null }): BorradorContrato {
  const dia = desde ? Number(desde.fecha.slice(8, 10)) : null;
  const nombre = texto(desde?.cabeza) || texto(desde?.concepto).slice(0, 60);
  return {
    tipo: 'arrendamiento', acreedor: '', referencia: '', cuenta_id: desde?.cuenta_id ?? null, cadencia: 'mensual',
    dia_desde: dia, dia_hasta: dia, inicio: desde ? `${desde.fecha.slice(0, 8)}01` : null, fin: null, kepler_acreedor: '', sucursal: null,
    notas: '',
    renglones: [renglonNuevo(desde ? { descripcion: nombre, importe_fijo: Math.round(desde.importe * 100) / 100 } : {})],
  };
}

const renglonIgual = (a: RenglonBorrador, b: RenglonBorrador) => JSON.stringify(cuerpoDeRenglon(a)) === JSON.stringify(cuerpoDeRenglon(b));

/** Lo que se perdería al cerrar: el borrador ya no es lo que dice la base. */
export function estaSucio(original: BorradorContrato, b: BorradorContrato): boolean {
  return JSON.stringify(cuerpoDeEncabezado(original)) !== JSON.stringify(cuerpoDeEncabezado(b))
    || original.renglones.length !== b.renglones.length
    || b.renglones.some((r, i) => !renglonIgual(r, original.renglones[i]));
}

function cuerpoDeEncabezado(b: BorradorContrato): EncabezadoContratoCargoBody {
  return {
    tipo: b.tipo, acreedor: texto(b.acreedor), referencia: textoONull(b.referencia), cadencia: b.cadencia,
    dia_desde: b.dia_desde ?? undefined, dia_hasta: b.dia_hasta ?? undefined, inicio: b.inicio, fin: b.fin,
    kepler_acreedor: textoONull(b.kepler_acreedor), sucursal: b.sucursal, notas: textoONull(b.notas),
  };
}

/** El renglón como lo pide la API: el importe sólo en un fijo, la tasa sólo en un interés que la trae (los CHECK). */
export function cuerpoDeRenglon(r: RenglonBorrador): RenglonContratoCargoBody {
  const conTasa = r.concepto === 'interes' && !!texto(r.tasa_referencia);
  return {
    concepto: r.concepto, descripcion: texto(r.descripcion), regla_importe: r.regla_importe,
    importe_fijo: r.regla_importe === 'fijo' ? r.importe_fijo : null, cargos_por_periodo: r.cargos_por_periodo || 1,
    tasa_referencia: conTasa ? texto(r.tasa_referencia) : null, tasa_puntos: conTasa ? r.tasa_puntos : null,
    base_dias: conTasa ? r.base_dias : null,
    ...(r.regla_importe === 'tabla' ? { tabla: r.tabla } : {}),
  };
}

/**
 * `PATCH` de una propuesta: el encabezado completo y SÓLO los renglones que cambiaron (con su `id`) o son nuevos (sin `id`).
 * Un renglón que no cambió no viaja: la API lo deja como está.
 */
export function cuerpoDeEdicion(original: BorradorContrato, b: BorradorContrato): EditarContratoCargoBody {
  const renglones = b.renglones
    .map((r) => ({ r, antes: r.id ? original.renglones.find((o) => o.id === r.id) : undefined }))
    .filter(({ r, antes }) => !r.id || !antes || !renglonIgual(r, antes))
    .map(({ r }) => (r.id ? { ...cuerpoDeRenglon(r), id: r.id } : cuerpoDeRenglon(r)));
  return { ...cuerpoDeEncabezado(b), ...(renglones.length ? { renglones } : {}) };
}

export function cuerpoDeAlta(b: BorradorContrato): CrearContratoCargoBody {
  const h = cuerpoDeEncabezado(b);
  return {
    tipo: b.tipo, acreedor: texto(b.acreedor), referencia: h.referencia ?? null, cuenta_id: b.cuenta_id ?? '', cadencia: b.cadencia,
    dia_desde: b.dia_desde ?? 0, dia_hasta: b.dia_hasta ?? 0, inicio: b.inicio, fin: b.fin, kepler_acreedor: h.kepler_acreedor ?? null,
    sucursal: b.sucursal, notas: h.notas ?? null, renglones: b.renglones.map(cuerpoDeRenglon),
  };
}

/**
 * Lo que impide GUARDAR el borrador (las reglas de la API = los CHECK de la base) y, si `paraConfirmar`, lo que además le
 * falta para confirmarse (`problemasParaConfirmar`: tipo, PDF, conceptos con importe). Vacío = se puede. El PDF sólo lo
 * pide un alta a mano (`[PGP.258]`, DCR14): lo que vino de los cargos del banco se confirma sin él.
 */
export function problemasDelBorrador(
  b: BorradorContrato, o: { paraConfirmar: boolean; tieneDocumento: boolean; origen: OrigenContratoCargo; esAlta?: boolean },
): string[] {
  const p: string[] = [];
  if (o.esAlta && !b.cuenta_id) p.push('Falta la cuenta de la que cobra el banco.');
  if (b.dia_desde === null || b.dia_hasta === null) p.push('Faltan los días de cobro.');
  p.push(...problemasDeEncabezado({ ...cuerpoDeEncabezado(b), acreedor: b.acreedor }));
  b.renglones.forEach((r, i) => p.push(...problemasDeRenglon(cuerpoDeRenglon(r), i + 1)));
  if (o.paraConfirmar) {
    p.push(...problemasParaConfirmar(
      { tipo: b.tipo, origen: o.origen, acreedor: b.acreedor, cadencia: b.cadencia, dia_desde: b.dia_desde ?? 0, dia_hasta: b.dia_hasta ?? 0, inicio: b.inicio, fin: b.fin, tiene_documento: o.tieneDocumento },
      b.renglones.map((r) => ({ descripcion: texto(r.descripcion) || 'Sin descripción', regla_importe: r.regla_importe, importe_fijo: r.importe_fijo, filas_de_tabla: r.tabla.length })),
    ));
  }
  return [...new Set(p)];
}

/** El tipo lleva el PDF de su contrato (DCR11): si no lo tiene, se marca «Sin PDF». Frenar la confirmación es otra regla. */
export const pideDocumento = (tipo: TipoContratoCargo) => TIPOS_CON_DOCUMENTO.includes(tipo);

/**
 * `[PGP.258]` La línea de un contrato sin PDF: si frena la confirmación (alta a mano, DCR14) o si sólo está pendiente (lo
 * que vino de los cargos del banco). Una línea de estado, no una explicación.
 */
export function textoSinDocumento(tipo: TipoContratoCargo, origen: OrigenContratoCargo, estado: EstadoContratoCargo): string {
  if (!pideDocumento(tipo)) return 'Sin PDF (para este tipo es opcional).';
  if (estado === 'propuesto' && exigeDocumentoParaConfirmar(tipo, origen)) return 'Sin PDF. Un alta a mano de este tipo lo lleva para confirmarse.';
  return estado === 'propuesto' ? 'Sin PDF. Se puede confirmar así; súbelo cuando lo tengas.' : 'Sin PDF. Súbelo cuando lo tengas.';
}

// ─── La tabla de amortización pegada desde Excel (Postel: liberal con la FORMA, nunca con el significado) ────────────

const MESES: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, oct: 10, nov: 11, dic: 12 };

/** `AAAA-MM-DD`, `DD/MM/AAAA` o `DD-mmm-AAAA` (el formato de México). Lo que no es una fecha real → `null`. */
export function leerFecha(t: string): string | null {
  const s = t.trim().toLowerCase();
  let a: number, m: number, d: number;
  let x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (x) { a = +x[1]; m = +x[2]; d = +x[3]; } else if ((x = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) { d = +x[1]; m = +x[2]; a = +x[3]; } else if ((x = /^(\d{1,2})[-/ ]([a-zé]{3})[a-zé]*[-/ ](\d{4})$/.exec(s))) {
    d = +x[1]; m = MESES[x[2].replace('é', 'e')] ?? 0; a = +x[3];
  } else return null;
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Un importe con o sin `$`, espacios y comas de miles (en grupos de 3, como se escribe en México). Lo que no es número —o
 * se puede leer de dos maneras, como `1.250,50`— → `null`: se dice, no se adivina.
 */
export function leerImporte(t: string): number | null {
  const s = t.replace(/[$\s]/g, '');
  if (!/^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s.replace(/,/g, '')) * 100) / 100;
}

/**
 * Las filas de una tabla pegada: una por renglón, con tabulador (Excel), `;` o `|` entre columnas: **fecha, importe y,
 * opcional, el saldo**. Un renglón de encabezado (sin fecha) se ignora; uno con fecha y algo que no se entiende se DICE.
 */
export function leerTablaPegada(texto: string): { filas: FilaTablaContratoCargo[]; errores: string[] } {
  const filas: FilaTablaContratoCargo[] = [];
  const errores: string[] = [];
  texto.split(/\r?\n/).forEach((linea, i) => {
    if (!linea.trim()) return;
    const cols = linea.split(/\t|;|\|/).map((c) => c.trim()).filter((c) => c !== '');
    const fecha = cols[0] ? leerFecha(cols[0]) : null;
    if (!fecha) {
      if (filas.length === 0 && errores.length === 0 && !/\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{1,2}-\d{1,2}/.test(linea)) return; // encabezado
      errores.push(`Renglón ${i + 1}: «${cols[0] ?? ''}» no es una fecha (AAAA-MM-DD o DD/MM/AAAA).`);
      return;
    }
    const importe = cols[1] !== undefined ? leerImporte(cols[1]) : null;
    if (importe === null || importe <= 0) { errores.push(`Renglón ${i + 1}: el importe «${cols[1] ?? ''}» no es un número mayor que cero.`); return; }
    let saldo: number | null = null;
    if (cols[2] !== undefined) {
      saldo = leerImporte(cols[2]);
      if (saldo === null || saldo < 0) { errores.push(`Renglón ${i + 1}: el saldo «${cols[2]}» no es un número.`); return; }
    }
    if (filas.some((f) => f.fecha === fecha)) { errores.push(`Renglón ${i + 1}: la fecha ${fecha} ya está en otro renglón.`); return; }
    filas.push({ fecha, importe, saldo });
  });
  filas.sort((x, y) => x.fecha.localeCompare(y.fecha));
  return { filas, errores };
}

// ─── Las fechas del p-datepicker (Date local) ↔ AAAA-MM-DD, sin pasar por UTC ─────────────────────────────────────

export function aFecha(ymd: string | null): Date | null {
  if (!ymd) return null;
  const [a, m, d] = ymd.split('-').map(Number);
  return new Date(a, m - 1, d);
}
export function deFecha(d: Date | null | undefined): string | null {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
