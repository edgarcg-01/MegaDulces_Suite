import * as ExcelJS from 'exceljs';

/**
 * `[CB.57]` El estado de cuenta tal como lo descarga Tesorería de la banca en línea → movimientos.
 *
 * Reemplaza la captura del libro «CUENTAS» (FASE_CB §8). Los formatos NO se supusieron: salen de
 * las muestras reales del 2026-11-05 (una por banco, guardadas fuera del repo porque es público):
 *
 *   Santander  CSV con coma, valores con apóstrofo, trae la cuenta, hora, referencia, rastreo, RFC.
 *   Banorte    CSV Latin-1 con fin de línea SÓLO CR, «$» en importes, fecha «31/Oct./2026»;
 *              rastreo, CLABE, RFC y referencia vienen DENTRO del concepto. No trae la cuenta.
 *   BBVA       `.exp` de texto con tabuladores, Latin-1, fecha «03-11-2026», del más nuevo al
 *              más viejo. No trae la cuenta.
 *   BBVA .xlsx `[CB.100]` el HISTÓRICO («BBVA Histórico movimientos.xlsx», muestras del 2026-12-04):
 *              trae la cuenta y un importe con signo, pero NO el saldo de cada renglón (ver
 *              `leerBbvaHistorico`): su saldo se ancla al guardarlo (`anclaje-del-historico.ts`).
 *   BanBajío   `.xlsx` con 9 filas de encabezado y TOTALES DECLARADOS (n, cargos, abonos), del
 *              más nuevo al más viejo. Trae el número de cliente, no la cuenta.
 *   Banamex    CSV Latin-1 (muestra del 2026-11-10) con un resumen arriba: la cuenta, saldo inicial
 *              y final, y cuántos depósitos y retiros por cuánto. Del más nuevo al más viejo, y el
 *              SALDO SÓLO EN UN RENGLÓN POR DÍA (el cierre del día); «-» en la columna vacía.
 *
 * El control de que no falta nada es el SALDO del propio banco: saldo anterior + abono − cargo =
 * saldo del renglón. El orden no es fijo entre bancos, así que se prueban los dos y se queda el
 * que encadena. ⛔ Un renglón que no se entiende se REPORTA en `no_leidos`; nunca se tira en
 * silencio (el lector del libro tiró ~82 movimientos así, CB.23).
 *
 * Importes en CENTAVOS enteros: sumar flotantes de pesos rompe el cuadre al centavo.
 */

export type Banco = 'santander' | 'banorte' | 'bbva' | 'banbajio' | 'banamex';

export interface MovimientoBanco {
  /** Renglón del archivo (1 = primera línea), para poder señalarlo en pantalla. */
  linea: number;
  /** YYYY-MM-DD. */
  fecha: string;
  /** HH:MM, si el banco la da. */
  hora: string | null;
  concepto: string;
  cargo_centavos: number;
  abono_centavos: number;
  saldo_centavos: number;
  referencia: string | null;
  clave_rastreo: string | null;
  contraparte_cuenta: string | null;
  contraparte_rfc: string | null;
  contraparte_nombre: string | null;
  /** El renglón tal como venía en el archivo: evidencia, no se interpreta. */
  texto_original: string;
}

export interface RenglonNoLeido {
  linea: number;
  motivo: string;
  texto: string;
}

/**
 * `[CB.83]` El bloqueo dice QUÉ renglón y POR QUÉ. «1 renglón(es) no se pudieron leer» no deja hacer
 * nada: quien sube no sabe dónde mirar y quien lo arregla no puede reproducirlo sin el archivo
 * (2026-11-18, STDR 2169, descarga del 17/11). `linea` es el renglón del archivo contando el
 * encabezado: el mismo número que muestra Excel al abrirlo. Se nombran hasta 3; el resto, contado.
 */
export function describirNoLeidos(no: { linea: number; motivo: string }[]): string | null {
  if (!no.length) return null;
  const uno = (x: { linea: number; motivo: string }) => (x.linea > 0 ? `renglón ${x.linea}: ${x.motivo}` : x.motivo);
  const nombrados = no.slice(0, 3).map(uno).join('; ');
  const resto = no.length > 3 ? `; y ${no.length - 3} más` : '';
  return `${no.length === 1 ? '1 renglón del archivo no se pudo leer' : `${no.length} renglones del archivo no se pudieron leer`} (${nombrados}${resto})`;
}

export interface ControlDeSaldo {
  /** Orden en que venía el archivo; `movimientos` siempre sale del más viejo al más nuevo. */
  orden_original: 'viejo_a_nuevo' | 'nuevo_a_viejo';
  saldo_inicial_centavos: number;
  saldo_final_centavos: number;
  cargos_centavos: number;
  abonos_centavos: number;
  /** Renglones cuyo saldo no es el anterior ± su importe (líneas del archivo). */
  eslabones_rotos: number[];
  cuadra: boolean;
}

export interface TotalesDeclarados {
  movimientos: number | null;
  cargos_centavos: number | null;
  abonos_centavos: number | null;
  /** null = el archivo no declara totales; true/false = coinciden o no con lo leído. */
  coinciden: boolean | null;
  /**
   * `[CB.105]` BanBajío numera sus renglones en la columna «#». Si la numeración es continua del 1 al N, N; si no (o el
   * banco no numera), null. Es el segundo testigo del conteo cuando el encabezado se equivoca.
   */
  numeracion_hasta?: number | null;
  /** `[CB.105]` Lo que se aceptó a pesar de una discrepancia del banco, en llano (va a los avisos de la revisión). */
  nota?: string | null;
}

export interface EstadoDeCuentaLeido {
  banco: Banco;
  /** Número de cuenta si el archivo lo trae; si no, la cuenta se elige al subir. */
  cuenta: string | null;
  /** BanBajío trae el número de cliente en lugar de la cuenta. */
  cliente: string | null;
  movimientos: MovimientoBanco[];
  no_leidos: RenglonNoLeido[];
  /**
   * Renglones que el banco imprime y NO son movimientos (Banamex desglosa el efectivo de un abono
   * en un renglón de $0.00 con la misma autorización). Se declaran; los totales del banco no los cuentan.
   */
  informativos?: RenglonNoLeido[];
  control: ControlDeSaldo | null;
  declarado: TotalesDeclarados | null;
  /**
   * `[CB.100]` El archivo NO imprime el saldo de cada renglón (el histórico .xlsx de BBVA). El `saldo_centavos` de cada
   * movimiento es una cadena RELATIVA, calculada hacia atrás desde el saldo que el banco declara al bajarlo: sus
   * diferencias sirven, su nivel no (medido: ese saldo incluye lo que el histórico deja fuera). Por eso `control` va
   * `null` — una cadena calculada encadena siempre y no prueba nada — y quien guarda la ancla en un saldo impreso por
   * el banco (`anclarHistorico`).
   */
  saldo_calculado?: { saldo_declarado_centavos: number | null; corte: string | null };
}

const MESES: Readonly<Record<string, string>> = {
  ENE: '01', FEB: '02', MAR: '03', ABR: '04', MAY: '05', JUN: '06',
  JUL: '07', AGO: '08', SEP: '09', SEPT: '09', OCT: '10', NOV: '11', DIC: '12',
};

/** «$1,234.56», «1,234.56», «'520.00», 1234.56 → centavos. null si no es un importe. */
export function aCentavos(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  const t = String(v).replace(/[$,'"\s]/g, '');
  if (t === '') return 0;
  if (!/^[-+]?\d+(\.\d+)?$/.test(t)) return null; // Banamex: «$ +445,755.39»
  return Math.round(Number(t) * 100);
}

/** Santander encierra valores en apóstrofos (`'03112026'`, `'0144…047  '`): se quitan de los dos lados. */
const limpio = (s: unknown) => String(s ?? '').trim().replace(/^'+|'+$/g, '').replace(/\s+/g, ' ').trim();
const oNulo = (s: string) => (s === '' ? null : s);

/** UTF-8 si se decodifica limpio; si no, Latin-1 (Banorte y BBVA vienen en Latin-1). */
function aTexto(buf: Buffer): string {
  const utf8 = buf.toString('utf8');
  // Un CSV guardado desde Excel arranca con BOM: sin quitarlo, «Cuenta,Fecha…» no empieza con «CUENTA».
  return (utf8.includes('�') ? buf.toString('latin1') : utf8).replace(/^﻿/, '');
}

/**
 * Para el mensaje de «formato no reconocido»: qué ES el archivo, en palabras, para que quien lo subió
 * (y quien tenga que escribir el lector) sepa cuál es sin pedirlo por otro lado.
 */
export function describirArchivo(buf: Buffer): string {
  if (buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) return 'es un Excel viejo (.xls)';
  if (buf.length >= 4 && buf.subarray(0, 4).toString('latin1') === '%PDF') return 'es un PDF';
  if (esZip(buf)) return 'es un Excel (.xlsx) que no es la consulta de BanBajío ni el histórico de BBVA';
  const primera = (lineas(aTexto(buf)).find((l) => l.trim() !== '') ?? '').replace(/[^\x20-\x7EÀ-ÿ]/g, ' ').trim();
  // La misma consulta de BanBajío bajada en .txt NO se lee a propósito (2026-11-10): escribe los
  // importes del concepto sin comas de miles («(3175.35)» contra «(3,175.35)» del .xlsx), así que
  // subir los dos formatos metería dos veces cada movimiento de $1,000 o más (119 de 185 en la muestra).
  if (primera.toUpperCase().includes(',CONECTA BANBAJIO,')) return 'es la consulta de BanBajío en .txt: bájala en Excel (.xlsx), que es la que se lee';
  // Banamex en .txt con «|» (MDAD): los mismos movimientos SIN descripción ni saldo por renglón; no se
  // puede clasificar ni atestiguar, y su llave nunca coincidiría con la del CSV (entraría todo doble).
  if (/^\d{4}\/MDAD\b/i.test(primera)) return 'es la consulta de Banamex en .txt (sin descripción ni saldo): bájala en CSV, que es la que se lee';
  return primera ? `empieza con «${primera.slice(0, 70)}»` : 'está vacío';
}

const lineas = (texto: string) => texto.split(/\r\n|\r|\n/);

/** Coma con comillas dobles (Banorte; Santander cuando el texto trae comas). */
function partirCsv(linea: string): string[] {
  const out: string[] = [];
  let cur = '';
  let comillas = false;
  for (const ch of linea) {
    if (ch === '"') comillas = !comillas;
    else if (ch === ',' && !comillas) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/** zip = .xlsx: BanBajío o el histórico de BBVA. Cuál, sólo lo dice el contenido: hay que abrir el libro (`leerExcel`). */
const esZip = (buf: Buffer) => buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b;

/**
 * Reconoce el banco de un archivo de TEXTO por el contenido, no por el nombre (el de BBVA se llama `3TI51PYJ.exp`).
 * Un .xlsx no se reconoce por sus primeros bytes: aquí da `null` y lo resuelve `leerExcel` abriéndolo.
 */
export function detectarBanco(buf: Buffer): Banco | null {
  if (esZip(buf)) return null;
  const primera = lineas(aTexto(buf)).find((l) => l.trim() !== '') ?? '';
  const u = primera.toUpperCase();
  if (u.startsWith('CUENTA,FECHA,HORA') && u.includes('CLAVE DE RASTREO')) return 'santander';
  if (u.includes('"MOVIMIENTO"') && u.includes('"RETIROS"') && u.includes('"SALDOS"')) return 'banorte';
  if (u.includes('\t') && u.includes('CONCEPTO / REFERENCIA') && u.includes('SALDO')) return 'bbva';
  if (u.startsWith('MOVIMIENTO DE CUENTA') && aTexto(buf).toUpperCase().includes('DETALLE DE MOVIMIENTOS')) return 'banamex';
  return null;
}

/**
 * Santander no pone comillas: una coma dentro de un texto parte su columna en dos. Pero rellena cada
 * columna de texto a ANCHO FIJO (medido en la muestra real: Concepto 90, nombres 40, rastreo 30…; sólo
 * Importe y Saldo varían). Se vuelven a juntar los pedazos hasta que miden exactamente el ancho que esa
 * columna tiene en los renglones sanos del mismo archivo. Si no cuadra exacto, `null`: el renglón se
 * reporta, no se adivina. (2026-11-10, STDR 2169: «0,000,000.00» en la referencia de dos domiciliaciones
 * y «LUIS FRANCISCO,L…» en un nombre ordenante.)
 */
function reacomodarPorAncho(pedazos: string[], ancho: (number | null)[]): string[] | null {
  const out: string[] = [];
  let p = 0;
  for (const w of ancho) {
    if (p >= pedazos.length) return null;
    let s = pedazos[p++];
    if (w !== null) {
      while (s.length < w && p < pedazos.length) s += ',' + pedazos[p++];
      if (s.length !== w) return null;
    }
    out.push(s);
  }
  return p === pedazos.length ? out : null;
}

function leerSantander(buf: Buffer): Omit<EstadoDeCuentaLeido, 'control'> {
  const L = lineas(aTexto(buf));
  const enc = L[0].split(',').map((h) => limpio(h).toUpperCase());
  const col = (nombre: string) => enc.indexOf(nombre);
  const c = {
    cuenta: col('CUENTA'), fecha: col('FECHA'), hora: col('HORA'), desc: col('DESCRIPCION'),
    signo: col('CARGO/ABONO'), importe: col('IMPORTE'), saldo: col('SALDO'), ref: col('REFERENCIA'),
    concepto: col('CONCEPTO'), clabe: col('CLABE BENEFICIARIO'), nomBen: col('NOMBRE BENEFICIARIO'),
    ctaOrd: col('CTA ORDENANTE'), nomOrd: col('NOMBRE ORDENANTE'), rfcBen: col('RFC BENEFICIARIO'),
    rfcOrd: col('RFC ORDENANTE'), rastreo: col('CLAVE DE RASTREO'), larga: col('DESCRIPCION LARGA'),
  };
  const movimientos: MovimientoBanco[] = [];
  const no_leidos: RenglonNoLeido[] = [];
  let cuenta: string | null = null;
  // Ancho de cada columna en los renglones sanos; `null` si varía (Importe, Saldo) o no hay sanos.
  const sanas = L.slice(1).filter((t) => t.trim() !== '').map((t) => t.split(',')).filter((v) => v.length === enc.length);
  const ancho = enc.map((_, j) => {
    const w = new Set(sanas.map((v) => v[j].length));
    return w.size === 1 ? [...w][0] : null;
  });
  for (let i = 1; i < L.length; i++) {
    const texto = L[i];
    if (texto.trim() === '') continue;
    // [CB.84] A veces Santander SÍ encierra en comillas dobles el texto que trae comas, y ese campo ya
    // no viene relleno a su ancho (STDR 2169, 17-nov: el concepto «"'0171126 … 0,000,000.00A3394 …"»
    // de una domiciliación). Si partir respetando las comillas da justo las columnas del encabezado,
    // ésa es la lectura; si no (una comilla suelta), sigue el camino sin comillas de abajo.
    const conComillas = texto.includes('"') ? partirCsv(texto) : null;
    let v = conComillas?.length === enc.length ? conComillas : texto.split(',');
    // Sin comillas: una coma dentro de un texto corre todas las columnas. Se reacomoda por ancho
    // (arriba); si el ancho no lo explica exacto, se reporta, no se adivina.
    if (v.length > enc.length) v = reacomodarPorAncho(v, ancho) ?? v;
    if (v.length !== enc.length) { no_leidos.push({ linea: i + 1, motivo: `trae ${v.length} columnas y el encabezado ${enc.length}`, texto }); continue; }
    const f = limpio(v[c.fecha]);
    const imp = aCentavos(v[c.importe]);
    const saldo = aCentavos(v[c.saldo]);
    const signo = limpio(v[c.signo]);
    if (!/^\d{8}$/.test(f) || imp === null || saldo === null || (signo !== '+' && signo !== '-')) {
      no_leidos.push({ linea: i + 1, motivo: 'fecha, importe, saldo o signo ilegible', texto }); continue;
    }
    cuenta ??= oNulo(limpio(v[c.cuenta]));
    const abono = signo === '+';
    movimientos.push({
      linea: i + 1,
      fecha: `${f.slice(4, 8)}-${f.slice(2, 4)}-${f.slice(0, 2)}`,
      hora: oNulo(limpio(v[c.hora])),
      concepto: limpio(v[c.larga]) || limpio(v[c.desc]),
      cargo_centavos: abono ? 0 : imp,
      abono_centavos: abono ? imp : 0,
      saldo_centavos: saldo,
      referencia: oNulo(limpio(v[c.ref])),
      clave_rastreo: oNulo(limpio(v[c.rastreo])),
      // En un abono la contraparte es quien ordena; en un cargo, el beneficiario.
      contraparte_cuenta: oNulo(limpio(v[abono ? c.ctaOrd : c.clabe])),
      contraparte_rfc: oNulo(limpio(v[abono ? c.rfcOrd : c.rfcBen])),
      contraparte_nombre: oNulo(limpio(v[abono ? c.nomOrd : c.nomBen])),
      texto_original: texto,
    });
  }
  return { banco: 'santander', cuenta, cliente: null, movimientos, no_leidos, declarado: null };
}

function leerBanorte(buf: Buffer): Omit<EstadoDeCuentaLeido, 'control'> {
  const L = lineas(aTexto(buf));
  const movimientos: MovimientoBanco[] = [];
  const no_leidos: RenglonNoLeido[] = [];
  for (let i = 1; i < L.length; i++) {
    const texto = L[i];
    if (texto.trim() === '') continue;
    const v = partirCsv(texto);
    const m = limpio(v[0]).match(/^(\d{1,2})\/([A-Za-z]{3,4})\.?\/(\d{4})$/);
    const mes = m ? MESES[m[2].toUpperCase()] : undefined;
    const cargo = aCentavos(v[4]);
    const abono = aCentavos(v[5]);
    const saldo = aCentavos(v[6]);
    if (v.length < 7 || !m || !mes || cargo === null || abono === null || saldo === null) {
      no_leidos.push({ linea: i + 1, motivo: 'fecha, importe o saldo ilegible', texto }); continue;
    }
    const concepto = limpio(v[3]);
    const pesca = (re: RegExp) => oNulo((concepto.match(re)?.[1] ?? '').trim());
    movimientos.push({
      linea: i + 1,
      fecha: `${m[3]}-${mes}-${m[1].padStart(2, '0')}`,
      hora: pesca(/HR LIQ:\s*(\d{2}:\d{2})/),
      concepto,
      cargo_centavos: cargo,
      abono_centavos: abono,
      saldo_centavos: saldo,
      referencia: pesca(/REFERENCIA:\s*(\S+)/) ?? oNulo(limpio(v[1])),
      clave_rastreo: pesca(/CVE RAST:\s*(\S+)/),
      contraparte_cuenta: pesca(/CLABE\s+(\d{18})/),
      contraparte_rfc: pesca(/RFC\s+([A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3})/),
      contraparte_nombre: pesca(/DEL CLIENTE\s+(.+?)\s+DE LA CLABE/),
      texto_original: texto,
    });
  }
  return { banco: 'banorte', cuenta: null, cliente: null, movimientos, no_leidos, declarado: null };
}

function leerBbva(buf: Buffer): Omit<EstadoDeCuentaLeido, 'control'> {
  const L = lineas(aTexto(buf));
  const movimientos: MovimientoBanco[] = [];
  const no_leidos: RenglonNoLeido[] = [];
  for (let i = 1; i < L.length; i++) {
    const texto = L[i];
    if (texto.trim() === '') continue;
    const v = texto.split('\t');
    const m = limpio(v[0]).match(/^(\d{2})-(\d{2})-(\d{4})$/);
    const cargo = aCentavos(v[2]);
    const abono = aCentavos(v[3]);
    const saldo = aCentavos(v[4]);
    if (v.length < 5 || !m || cargo === null || abono === null || saldo === null) {
      no_leidos.push({ linea: i + 1, motivo: 'fecha, importe o saldo ilegible', texto }); continue;
    }
    const concepto = limpio(v[1]);
    movimientos.push({
      linea: i + 1, fecha: `${m[3]}-${m[2]}-${m[1]}`, hora: null, concepto,
      cargo_centavos: cargo, abono_centavos: abono, saldo_centavos: saldo,
      referencia: oNulo((concepto.match(/\/(\S+)/)?.[1] ?? '')),
      clave_rastreo: null, contraparte_cuenta: null, contraparte_rfc: null, contraparte_nombre: null,
      texto_original: texto,
    });
  }
  return { banco: 'bbva', cuenta: null, cliente: null, movimientos, no_leidos, declarado: null };
}

/** El texto CRUDO de una celda de ExcelJS (texto enriquecido incluido), sin recortar: hay columnas de ancho fijo. */
const crudo = (x: any): string => (x && typeof x === 'object' && 'richText' in x ? x.richText.map((t: any) => t.text).join('') : x instanceof Date ? x.toISOString() : String(x ?? ''));

/**
 * `[CB.100]` El concepto del histórico, armado como lo escribe el `.exp` del mismo banco: «TEXTO/REFERENCIA CONCEPTO».
 * «Descripción» es de ancho fijo (25 de texto + la referencia, que conserva su espacio inicial: «PAGO CUENTA DE
 * TERCERO/ 0058327756») y «Concepto» termina en un código de 3 que el `.exp` no escribe («… VENTA            V44»;
 * sólo el código, «C02», cuando no hay texto). Medido con las tres descargas del 2026-12-04 contra sus `.exp`
 * guardados: 1,996 de 1,998 renglones casados dan el mismo texto; los otros 2 traen en el `.exp` algo que el
 * histórico no tiene («…COMP SPEI 7875APR…», y una coma que el histórico cambió por espacio).
 */
export function conceptoBbvaHistorico(concepto: string, descripcion: string): string {
  const d = descripcion.replace(/\s+$/, '');
  const c = concepto.replace(/\s+$/, '');
  const resto = c.length > 3 ? c.slice(0, -3) : '';
  return limpio(`${d.slice(0, 25).trimEnd()}/${d.slice(25)}${resto.trim() ? ` ${resto}` : ''}`);
}

const DDMMYYYY = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/** La fila del encabezado del histórico de BBVA en esa hoja, o 0 si la hoja no lo es. */
function encabezadoBbvaHistorico(ws: ExcelJS.Worksheet): number {
  let esBbva = false;
  for (let r = 1; r <= Math.min(30, ws.rowCount); r++) {
    const u = (ws.getRow(r).values as any[]).slice(1).map((x) => limpio(crudo(x)).toUpperCase());
    const b = u.indexOf('BANCO');
    if (b >= 0 && u.slice(b + 1).some((x) => x.includes('BBVA'))) esBbva = true;
    if (esBbva && (u.includes('FECHA DE OPERACIÓN') || u.includes('FECHA DE OPERACION')) && u.includes('IMPORTE')) return r;
  }
  return 0;
}

/**
 * `[CB.100]` El HISTÓRICO de BBVA en Excel (hoja «Historico»; muestras reales del 2026-12-04, tres cuentas, del 20-oct
 * al 02-dic). Arriba, etiqueta y valor: Titular, **Cuenta** (18 dígitos: plaza + los 10 de la cuenta, que terminan en
 * el `account_label`), Divisa, Banco, **Saldo final contable** («40938.29 MXN», al momento de bajarlo), Periodo y la
 * fecha y hora de la consulta. Después «Fecha de operación · Concepto · Descripción · Importe», del más nuevo al más
 * viejo, todo como texto: «02/12/2026», importe con signo y moneda («-1029.73 MXN»).
 *
 * ⛔ NO trae el saldo de cada renglón. Medido contra los `.exp` guardados de las mismas cuentas: hasta el 24-nov el
 * histórico casa con ellos renglón por renglón; **desde el 25-nov deja fuera SPEI** (15, 23 y 2 por cuenta), y su
 * saldo final contable incluye esos y lo posterior a su último renglón. Encadenar hacia atrás desde
 * ese saldo erraba por millones en BBVA 5712. Por eso el saldo sale como cadena relativa y se declara
 * (`saldo_calculado`); el nivel lo pone quien guarda, anclándolo en el banco.
 */
function leerBbvaHistorico(ws: ExcelJS.Worksheet, hRow: number): Omit<EstadoDeCuentaLeido, 'control'> {
  const filaDe = (r: number) => (ws.getRow(r).values as any[]).slice(1);
  // El valor de una etiqueta de arriba está en la siguiente celda con contenido.
  const etiqueta = (nombre: string): string | null => {
    for (let r = 1; r < hRow; r++) {
      const f = filaDe(r);
      const i = f.findIndex((x) => limpio(crudo(x)).toUpperCase() === nombre);
      if (i >= 0) {
        const v = f.slice(i + 1).find((x) => limpio(crudo(x)) !== '');
        return v === undefined ? null : limpio(crudo(v));
      }
    }
    return null;
  };
  const conMoneda = (x: unknown): number | null => (typeof x === 'number' ? aCentavos(x) : aCentavos(crudo(x).replace(/\s*MXN\s*/i, '')));
  const cuenta = oNulo((etiqueta('CUENTA') ?? '').replace(/\D/g, ''));
  const saldoTxt = etiqueta('SALDO FINAL CONTABLE');
  const declarado = saldoTxt === null ? null : conMoneda(saldoTxt);
  const corte = etiqueta('FECHA');

  const enc = filaDe(hRow).map((x) => limpio(crudo(x)).toUpperCase());
  const col = (...nombres: string[]) => nombres.map((n) => enc.indexOf(n)).find((i) => i >= 0) ?? -1;
  const c = { fecha: col('FECHA DE OPERACIÓN', 'FECHA DE OPERACION'), concepto: col('CONCEPTO'), desc: col('DESCRIPCIÓN', 'DESCRIPCION'), importe: col('IMPORTE') };

  const delArchivo: MovimientoBanco[] = [];
  const no_leidos: RenglonNoLeido[] = [];
  const informativos: RenglonNoLeido[] = [];
  for (let r = hRow + 1; r <= ws.rowCount; r++) {
    const f = filaDe(r);
    if (f.every((x) => limpio(crudo(x)) === '')) continue;
    const texto = [c.fecha, c.concepto, c.desc, c.importe].map((i) => limpio(crudo(f[i]))).join(' | ');
    const fe = f[c.fecha];
    const m = fe instanceof Date ? null : limpio(crudo(fe)).match(DDMMYYYY);
    const fecha = fe instanceof Date ? fe.toISOString().slice(0, 10) : m ? `${m[3]}-${m[2]}-${m[1]}` : null;
    const imp = conMoneda(f[c.importe]);
    if (!fecha || imp === null) { no_leidos.push({ linea: r, motivo: 'fecha o importe ilegible', texto }); continue; }
    if (imp === 0) { informativos.push({ linea: r, motivo: 'renglón de $0.00', texto }); continue; }
    const concepto = conceptoBbvaHistorico(crudo(f[c.concepto]), crudo(f[c.desc]));
    delArchivo.push({
      linea: r, fecha, hora: null, concepto,
      cargo_centavos: imp < 0 ? -imp : 0, abono_centavos: imp > 0 ? imp : 0, saldo_centavos: 0,
      // La misma referencia que saca el lector del `.exp`, del mismo texto.
      referencia: oNulo((concepto.match(/\/(\S+)/)?.[1] ?? '')),
      clave_rastreo: null, contraparte_cuenta: null, contraparte_rfc: null, contraparte_nombre: null,
      texto_original: texto,
    });
  }
  // Del más nuevo al más viejo (así viene; si viniera al revés lo dicen las fechas). Dentro del día, el orden del archivo.
  const nuevoAViejo = delArchivo.length < 2 || delArchivo[0].fecha >= delArchivo[delArchivo.length - 1].fecha;
  const cronologico = nuevoAViejo ? [...delArchivo].reverse() : delArchivo;
  let saldo = declarado ?? 0;
  for (let k = cronologico.length - 1; k >= 0; k--) {
    cronologico[k].saldo_centavos = saldo;
    saldo = saldo - cronologico[k].abono_centavos + cronologico[k].cargo_centavos;
  }
  return {
    banco: 'bbva', cuenta, cliente: null, movimientos: cronologico, no_leidos, informativos, declarado: null,
    saldo_calculado: { saldo_declarado_centavos: declarado, corte },
  };
}

/** Un .xlsx: el histórico de BBVA si alguna hoja lo es; si no, la consulta de BanBajío (que reporta lo que no entienda). */
async function leerExcel(buf: Buffer): Promise<Omit<EstadoDeCuentaLeido, 'control'>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  for (const ws of wb.worksheets) {
    const h = encabezadoBbvaHistorico(ws);
    if (h) return leerBbvaHistorico(ws, h);
  }
  return leerBanBajio(wb);
}

function leerBanBajio(wb: ExcelJS.Workbook): Omit<EstadoDeCuentaLeido, 'control'> {
  const ws = wb.worksheets[0];
  const texto = (x: any): string => limpio(x && typeof x === 'object' && 'richText' in x ? x.richText.map((t: any) => t.text).join('') : x);
  const valores = (r: number) => (ws.getRow(r).values as any[]).slice(1);
  // El valor de una etiqueta del encabezado está en la siguiente celda con contenido.
  const junto = (fila: any[], etiqueta: string) => {
    const i = fila.findIndex((x) => texto(x).toUpperCase() === etiqueta);
    if (i < 0) return undefined;
    return fila.slice(i + 1).find((x) => x !== null && x !== undefined && texto(x) !== '');
  };
  let hRow = 0;
  let cliente: string | null = null;
  const declarado: TotalesDeclarados = { movimientos: null, cargos_centavos: null, abonos_centavos: null, coinciden: null };
  for (let r = 1; r <= Math.min(20, ws.rowCount); r++) {
    const f = valores(r);
    const u = f.map((x) => texto(x).toUpperCase());
    if (u.includes('FECHA MOVIMIENTO')) { hRow = r; break; }
    const cli = junto(f, 'NÚMERO CLIENTE') ?? junto(f, 'NUMERO CLIENTE');
    if (cli !== undefined) cliente = texto(cli);
    const n = junto(f, 'NO. DE MOVIMIENTOS');
    if (n !== undefined) declarado.movimientos = Number(texto(n));
    const cg = junto(f, 'CARGOS TOTALES');
    if (cg !== undefined) declarado.cargos_centavos = Math.abs(aCentavos(typeof cg === 'number' ? cg : texto(cg)) ?? 0);
    const ab = junto(f, 'ABONOS TOTALES');
    if (ab !== undefined) declarado.abonos_centavos = Math.abs(aCentavos(typeof ab === 'number' ? ab : texto(ab)) ?? 0);
  }
  const movimientos: MovimientoBanco[] = [];
  const no_leidos: RenglonNoLeido[] = [];
  if (!hRow) {
    no_leidos.push({ linea: 0, motivo: 'no se encontró el encabezado «Fecha Movimiento»', texto: ws.name });
    return { banco: 'banbajio', cuenta: null, cliente, movimientos, no_leidos, declarado };
  }
  const enc = valores(hRow).map((x) => texto(x).toUpperCase());
  const c = {
    fecha: enc.indexOf('FECHA MOVIMIENTO'), hora: enc.indexOf('HORA'), recibo: enc.indexOf('RECIBO'),
    desc: enc.indexOf('DESCRIPCIÓN') >= 0 ? enc.indexOf('DESCRIPCIÓN') : enc.indexOf('DESCRIPCION'),
    cargo: enc.indexOf('CARGOS'), abono: enc.indexOf('ABONOS'), saldo: enc.indexOf('SALDO'), num: enc.indexOf('#'),
  };
  const numeros: number[] = [];
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const hm = (d: Date) => d.toISOString().slice(11, 16);
  for (let r = hRow + 1; r <= ws.rowCount; r++) {
    const f = valores(r);
    if (f.every((x) => x === null || x === undefined || texto(x) === '')) continue;
    // La nota al pie del banco («La información contenida en este archivo…») no tiene fecha ni
    // número: es texto, no un movimiento. Lo que sí trae números y no se entiende, se reporta.
    if (!f.some((x) => x instanceof Date || typeof x === 'number')) continue;
    const fe = f[c.fecha];
    const cargo = aCentavos(f[c.cargo] ?? 0);
    const abono = aCentavos(f[c.abono] ?? 0);
    const saldo = aCentavos(f[c.saldo]);
    if (!(fe instanceof Date) || cargo === null || abono === null || saldo === null) {
      no_leidos.push({ linea: r, motivo: 'fecha, importe o saldo ilegible', texto: f.map(texto).join(' | ') }); continue;
    }
    const concepto = texto(f[c.desc]);
    const ho = f[c.hora];
    if (c.num >= 0 && typeof f[c.num] === 'number') numeros.push(f[c.num] as number);
    movimientos.push({
      linea: r, fecha: ymd(fe), hora: ho instanceof Date ? hm(ho) : oNulo(texto(ho)), concepto,
      cargo_centavos: Math.abs(cargo), abono_centavos: Math.abs(abono), saldo_centavos: saldo,
      referencia: oNulo(texto(f[c.recibo])), clave_rastreo: null, contraparte_cuenta: null,
      contraparte_rfc: oNulo(concepto.match(/RFC\s+([A-ZÑ&]{3,4}\s?\d{6}[A-Z0-9]{3})/)?.[1]?.replace(/\s/g, '') ?? ''),
      contraparte_nombre: null,
      texto_original: f.map(texto).join(' | '),
    });
  }
  // [CB.105] La numeración del banco: continua del 1 al N, uno por renglón leído (ni huecos ni repetidos).
  const vistos = new Set(numeros);
  declarado.numeracion_hasta = numeros.length && numeros.length === movimientos.length && vistos.size === numeros.length
    && Math.min(...numeros) === 1 && Math.max(...numeros) === numeros.length ? numeros.length : null;
  return { banco: 'banbajio', cuenta: null, cliente, movimientos, no_leidos, declarado };
}

/**
 * Banamex. El banco sólo atestigua el saldo al CIERRE de cada día (un renglón por día) y el saldo
 * inicial y final del resumen. El saldo de los demás renglones se calcula desde el saldo inicial,
 * en el orden del archivo invertido (del más viejo al más nuevo, igual que los días); ⚠️ el orden
 * DENTRO de un día es supuesto, sólo el cierre es del banco. Si el cálculo no llega al cierre que
 * imprime el banco, ese renglón lleva el saldo IMPRESO: la cadena se rompe ahí y `controlarSaldo` lo
 * marca (nunca se ajusta el cálculo para que cuadre).
 */
function leerBanamex(buf: Buffer): Omit<EstadoDeCuentaLeido, 'control'> {
  const L = lineas(aTexto(buf));
  const no_leidos: RenglonNoLeido[] = [];
  const informativos: RenglonNoLeido[] = [];
  const declarado: TotalesDeclarados = { movimientos: null, cargos_centavos: null, abonos_centavos: null, coinciden: null };
  let cuenta: string | null = null;
  let inicial: number | null = null;
  let final: number | null = null;
  let lineaResumen = 0;
  let hRow = -1;
  for (let i = 0; i < L.length; i++) {
    const v = partirCsv(L[i]).map(limpio);
    const u = v.map((x) => x.toUpperCase());
    if (u[0] === 'FECHA' && u.length >= 5) { hRow = i; break; }
    if (u[0] === 'CUENTA') cuenta = oNulo(v[1].replace(/\D/g, ''));
    if (u[0] === 'SALDO INICIAL') { inicial = aCentavos(v[1]); final = aCentavos(v[4]); lineaResumen = i + 1; }
    const n = u[0].match(/^(DEP[OÓ]SITOS|RETIROS) \((\d+)\)$/);
    if (n) {
      declarado.movimientos = (declarado.movimientos ?? 0) + Number(n[2]);
      if (n[1] === 'RETIROS') declarado.cargos_centavos = aCentavos(v[1]); else declarado.abonos_centavos = aCentavos(v[1]);
    }
  }
  const vacio = { banco: 'banamex' as const, cuenta, cliente: null, movimientos: [] as MovimientoBanco[], no_leidos, informativos, declarado };
  if (hRow < 0 || inicial === null) {
    no_leidos.push({ linea: 0, motivo: 'no se encontró el resumen (saldo inicial) o el encabezado «Fecha»', texto: L.slice(0, 3).join(' ') });
    return vacio;
  }
  const importe = (s: string) => (s === '-' ? 0 : aCentavos(s));
  type Renglon = MovimientoBanco & { cierre: number | null };
  const delArchivo: Renglon[] = [];
  for (let i = hRow + 1; i < L.length; i++) {
    const texto = L[i];
    if (texto.trim() === '') continue;
    const v = partirCsv(texto).map(limpio);
    const m = (v[0] ?? '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const abono = importe(v[2] ?? '');
    const cargo = importe(v[3] ?? '');
    const cierre = (v[4] ?? '') === '' ? null : aCentavos(v[4]);
    if (v.length < 5 || !m || abono === null || cargo === null || (v[4] !== '' && cierre === null)) {
      no_leidos.push({ linea: i + 1, motivo: 'fecha, importe o saldo ilegible', texto }); continue;
    }
    if (abono === 0 && cargo === 0) { informativos.push({ linea: i + 1, motivo: 'renglón de $0.00: desglose de otro movimiento', texto }); continue; }
    const concepto = v[1];
    const pesca = (re: RegExp) => oNulo((concepto.match(re)?.[1] ?? '').trim());
    delArchivo.push({
      linea: i + 1, fecha: `${m[3]}-${m[2]}-${m[1]}`, hora: null, concepto,
      cargo_centavos: cargo, abono_centavos: abono, saldo_centavos: 0, cierre,
      referencia: pesca(/Autorizaci\S*n:\s*(\d+)/i), clave_rastreo: null, contraparte_cuenta: null, contraparte_rfc: null,
      contraparte_nombre: null, texto_original: texto,
    });
  }
  // Del más viejo al más nuevo: el saldo corre desde el inicial; al cerrar cada día se compara con el impreso.
  const cronologico = [...delArchivo].reverse();
  let saldo = inicial;
  cronologico.forEach((r, k) => {
    saldo += r.abono_centavos - r.cargo_centavos;
    const ultimoDelDia = k === cronologico.length - 1 || cronologico[k + 1].fecha !== r.fecha;
    const impreso = ultimoDelDia ? cronologico.filter((x) => x.fecha === r.fecha).find((x) => x.cierre !== null)?.cierre ?? null : null;
    if (impreso !== null && impreso !== saldo) saldo = impreso; // la cadena se rompe aquí, a la vista
    r.saldo_centavos = saldo;
  });
  // El primer renglón no tiene anterior con quien romper la cadena: el saldo inicial del resumen se
  // compara aparte con el que deja el primer cierre impreso.
  const primero = cronologico[0];
  if (primero && primero.saldo_centavos - primero.abono_centavos + primero.cargo_centavos !== inicial) {
    no_leidos.push({ linea: lineaResumen, motivo: 'el saldo inicial del resumen no lleva al cierre que imprime el banco', texto: L[lineaResumen - 1] ?? '' });
  }
  if (final !== null && cronologico.length && saldo !== final) {
    no_leidos.push({ linea: lineaResumen, motivo: 'el saldo final del resumen no es el del último movimiento', texto: L[lineaResumen - 1] ?? '' });
  }
  const movimientos = delArchivo.map(({ cierre: _c, ...mov }) => mov);
  return { ...vacio, movimientos };
}

/** Líneas cuyo saldo no encadena con el renglón anterior, en el orden dado. */
function eslabonesRotos(m: MovimientoBanco[]): number[] {
  const rotos: number[] = [];
  for (let i = 1; i < m.length; i++) {
    if (m[i - 1].saldo_centavos + m[i].abono_centavos - m[i].cargo_centavos !== m[i].saldo_centavos) rotos.push(m[i].linea);
  }
  return rotos;
}

/** Ordena del más viejo al más nuevo (el que encadena) y cuadra saldo inicial + movimientos = final. */
export function controlarSaldo(movimientos: MovimientoBanco[]): { movimientos: MovimientoBanco[]; control: ControlDeSaldo | null } {
  if (movimientos.length === 0) return { movimientos, control: null };
  const tal = eslabonesRotos(movimientos);
  const inverso = [...movimientos].reverse();
  const rotosInv = eslabonesRotos(inverso);
  // Empate (p. ej. un solo renglón): se respeta el orden del archivo.
  const alReves = rotosInv.length < tal.length;
  const orden = alReves ? inverso : movimientos;
  const rotos = alReves ? rotosInv : tal;
  const primero = orden[0];
  const cargos = orden.reduce((s, x) => s + x.cargo_centavos, 0);
  const abonos = orden.reduce((s, x) => s + x.abono_centavos, 0);
  const inicial = primero.saldo_centavos - primero.abono_centavos + primero.cargo_centavos;
  const final = orden[orden.length - 1].saldo_centavos;
  return {
    movimientos: orden,
    control: {
      orden_original: alReves ? 'nuevo_a_viejo' : 'viejo_a_nuevo',
      saldo_inicial_centavos: inicial, saldo_final_centavos: final,
      cargos_centavos: cargos, abonos_centavos: abonos,
      eslabones_rotos: rotos,
      cuadra: rotos.length === 0 && inicial + abonos - cargos === final,
    },
  };
}

/** Los lectores de archivos de texto; los .xlsx van por `leerExcel`. */
const LECTOR_DE_TEXTO: Partial<Record<Banco, (buf: Buffer) => Omit<EstadoDeCuentaLeido, 'control'>>> = {
  santander: leerSantander, banorte: leerBanorte, bbva: leerBbva, banamex: leerBanamex,
};

/**
 * Lee un estado de cuenta descargado de la banca. `null` si el formato no es de ningún banco
 * conocido: quien sube recibe «formato no reconocido», nunca un estado de cuenta vacío.
 */
export async function leerEstadoDeCuenta(buf: Buffer): Promise<EstadoDeCuentaLeido | null> {
  let leido: Omit<EstadoDeCuentaLeido, 'control'>;
  if (esZip(buf)) leido = await leerExcel(buf);
  else {
    const banco = detectarBanco(buf);
    const lector = banco ? LECTOR_DE_TEXTO[banco] : undefined;
    if (!lector) return null;
    leido = lector(buf);
  }
  // [CB.100] Sin saldo impreso por renglón no hay control del archivo: una cadena calculada encadena siempre.
  if (leido.saldo_calculado) return { ...leido, control: null };
  const { movimientos, control } = controlarSaldo(leido.movimientos);
  const declarado = leido.declarado;
  if (declarado && control && (declarado.movimientos !== null || declarado.cargos_centavos !== null || declarado.abonos_centavos !== null)) {
    const dinero =
      (declarado.cargos_centavos === null || declarado.cargos_centavos === control.cargos_centavos) &&
      (declarado.abonos_centavos === null || declarado.abonos_centavos === control.abonos_centavos);
    const conteo = declarado.movimientos === null || declarado.movimientos === movimientos.length;
    // [CB.105] El encabezado de BanBajío a veces cuenta uno de menos (medido el 2026-12-07: declara 144 y él mismo
    // numera del 1 al 145; las descargas anteriores con renglones de $0 sí los contaban). Si el dinero cuadra al
    // centavo —los DOS totales declarados—, el saldo encadena y la numeración del banco llega exacto a lo leído, el
    // conteo lo atestigua el banco por otra vía: se acepta y se dice. Con el dinero cuadrado, un renglón de más o de
    // menos sólo puede ser de $0: no esconde dinero.
    const porNumeracion = !conteo && dinero && control.cuadra && declarado.cargos_centavos !== null && declarado.abonos_centavos !== null
      && declarado.numeracion_hasta === movimientos.length;
    declarado.coinciden = dinero && (conteo || porNumeracion);
    if (porNumeracion) {
      declarado.nota = `El banco declara ${declarado.movimientos} movimientos en el encabezado, pero él mismo los numera del 1 al ${movimientos.length}; `
        + 'los cargos y abonos coinciden al centavo y el saldo encadena: se toman los del archivo.';
    }
  }
  return { ...leido, movimientos, control, declarado };
}
