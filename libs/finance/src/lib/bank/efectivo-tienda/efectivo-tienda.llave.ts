import type { CanalEfectivoDto, LlaveEfectivoDto } from '@megadulces/contracts';

import { referenciaDelDepositante } from '../estado-de-cuenta/referencia-del-depositante';

/**
 * `[CB.132.1]` — **La llave del efectivo de tienda: leerla de un renglón del banco.** Puro, sin base.
 *
 * DEF1 (a), firmada por Edgar el 2026-12-10, y **D7, firmada el 2026-12-26**: la tienda deposita el efectivo de su venta
 * con la referencia de **siete** dígitos `SSMMDDV` —clave de sucursal, mes y día **de la venta**, y un dígito verificador
 * (Luhn de los seis anteriores)—. Anexo CB-EF §5, §7 y §9.4.
 *
 * ⛔ **Por qué es tan estricto.** Los renglones del banco ya traen números que no son llave (la referencia del propio
 * banco en Banorte, folios de Practicaja, el `Recibo #` de BanBajío). La llave vale sólo si los siete dígitos van solos
 * (sin otro dígito pegado), **el verificador cuadra**, la sucursal existe, la fecha existe y cae de 0 a
 * `VENTANA_LLAVE_DIAS` días antes del depósito. Si un renglón trae dos llaves distintas, no se elige ninguna.
 *
 * ⭐ **Qué agrega el verificador, medido el 2026-12-26 (§9.4).** No el falso positivo: contra los 2,555 renglones de
 * ingreso de diciembre, seis dígitos y siete dan **cero** llaves por casualidad (1,290 cadenas de 6 y 1,187 de 7). Lo
 * que ataja es el **dedazo de quien deposita**: con seis, teclear `061212` en vez de `061211` es otra llave perfectamente
 * válida que aplica el dinero al corte del día siguiente —el error silencioso de `[CB.62.45]`—. Con el verificador, los
 * 54 errores de un dígito y las 4 transposiciones de vecinos dejan de ser llave, y el depósito queda visible como «sin
 * referencia», que es la falla barata.
 */

/**
 * D2, firmada por Edgar el 2026-12-10: el día de venta va de 0 a 7 días antes del depósito. Medido en noviembre: el
 * depósito llega de 1 a 4 días después de la venta.
 */
export const VENTANA_LLAVE_DIAS = 7;

const SIETE_DIGITOS = /(?<!\d)(\d{7})(?!\d)/g;

/**
 * El dígito verificador de los seis de la llave: **Luhn**, el mismo de las tarjetas. Se eligió porque atrapa el 100 % de
 * los errores de un dígito y todas las transposiciones de vecinos, y se calcula a mano en una libreta si hace falta.
 */
export function digitoVerificador(seis: string): number {
  let suma = 0;
  let doble = true; // el dígito más a la derecha de los seis es el primero que se dobla
  for (let i = seis.length - 1; i >= 0; i--) {
    let d = Number(seis[i]);
    if (doble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    suma += d;
    doble = !doble;
  }
  return (10 - (suma % 10)) % 10;
}

/**
 * La referencia que la tienda teclea al depositar: `SSMMDDV`. Una sola pieza la arma y la lee (ley 9), así que el
 * cartel de la tienda, la pantalla y el lector no pueden decir cosas distintas.
 *
 * @param sucursal clave de dos dígitos de la tienda · @param diaVenta `YYYY-MM-DD` del día que se vendió
 */
export function referenciaDeTienda(sucursal: string, diaVenta: string): string {
  const seis = `${sucursal}${diaVenta.slice(5, 7)}${diaVenta.slice(8, 10)}`;
  return `${seis}${digitoVerificador(seis)}`;
}

const diasEntre = (a: string, b: string): number =>
  Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);

/** El día de venta de `MMDD` respecto a la fecha del depósito: su mismo año, o el anterior si cae después (dic → ene). */
function diaDeVenta(mm: number, dd: number, fechaDeposito: string): string | null {
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const anio = Number(fechaDeposito.slice(0, 4));
  const md = `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  for (const y of [anio, anio - 1]) {
    const dia = `${y}-${md}`;
    const real = new Date(`${dia}T12:00:00Z`);
    if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== dia) return null; // 31 de noviembre, 29 de febrero
    if (diasEntre(fechaDeposito, dia) >= 0) return dia;
  }
  return null;
}

/**
 * La llave de un renglón. `textos` = el concepto y la referencia del renglón (la descarga pone lo tecleado en uno u otro,
 * según el banco). `sucursales` = las claves que existen. `null` si no hay una sola llave válida.
 */
export function leerLlave(textos: readonly (string | null | undefined)[], fechaDeposito: string, sucursales: ReadonlySet<string>): LlaveEfectivoDto | null {
  const halladas = new Map<string, LlaveEfectivoDto>();
  for (const texto of textos) {
    for (const m of String(texto ?? '').matchAll(SIETE_DIGITOS)) {
      const siete = m[1];
      const seis = siete.slice(0, 6);
      if (Number(siete[6]) !== digitoVerificador(seis)) continue; // un dedazo no es llave
      const sucursal = seis.slice(0, 2);
      if (!sucursales.has(sucursal)) continue;
      const dia = diaDeVenta(Number(seis.slice(2, 4)), Number(seis.slice(4, 6)), fechaDeposito);
      if (!dia) continue;
      const atras = diasEntre(fechaDeposito, dia);
      if (atras < 0 || atras > VENTANA_LLAVE_DIAS) continue;
      halladas.set(`${sucursal}|${dia}`, { sucursal, dia_venta: dia, texto: siete });
    }
  }
  return halladas.size === 1 ? [...halladas.values()][0] : null;
}

/**
 * `[CB.132.5]` Los siete dígitos que BBVA pegó a su folio en la ventanilla, y la clave de cliente que también podrían ser.
 * El campo mide ocho, así que la llave de siete lleva UN cero: `0021314` + `00812032` es la llave `0812032`.
 */
export function llavePegadaAlFolio(concepto: string | null | undefined): { siete: string; clave: string } | null {
  const r = referenciaDelDepositante(concepto);
  const siete = r && /^0(\d{7})$/.exec(r.campo)?.[1];
  return r && siete ? { siete, clave: r.texto } : null;
}

/**
 * `[CB.132.5]` **La llave de un renglón de la descarga, venga sola o pegada al folio.** La usan «Efectivo de tienda» y
 * «Depósitos por identificar»: una sola lectura, para que no digan cosas distintas del mismo depósito (ley 9).
 *
 * `esClaveDeCliente`: `00701102` es la tienda 07 el 10 de enero y también el cliente 701102. Con dos lecturas no se elige.
 */
export function llaveDelRenglon(
  r: { concepto: string; referencia?: string | null; fecha: string },
  sucursales: ReadonlySet<string>,
  esClaveDeCliente: (clave: string) => boolean,
): LlaveEfectivoDto | null {
  const p = llavePegadaAlFolio(r.concepto);
  return leerLlave([r.concepto, r.referencia, p && !esClaveDeCliente(p.clave) ? p.siete : null], r.fecha, sucursales);
}

/** ¿El renglón es un depósito en efectivo? Por su concepto; el sobrante y la devolución no son la venta de una tienda. */
export function esDepositoDeEfectivo(concepto: string | null | undefined): boolean {
  const u = String(concepto ?? '').toUpperCase();
  return /EFECTIVO|EFVO|PRACTIC/.test(u) && !/SOBRANTE|\bDEV[.\s]/.test(u);
}

/** Por dónde entró el efectivo: Practicaja, cajero o ventanilla. */
export function canalDelDeposito(concepto: string | null | undefined): CanalEfectivoDto {
  const u = String(concepto ?? '').toUpperCase();
  if (/PRACTIC/.test(u)) return 'practicaja';
  if (/\bATM\b|CAJERO/.test(u)) return 'cajero';
  return 'ventanilla';
}
