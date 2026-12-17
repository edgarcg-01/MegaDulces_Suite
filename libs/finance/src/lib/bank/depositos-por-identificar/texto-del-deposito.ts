import { depositoDeTarjeta } from '../comisiones-kepler/comisiones-kepler.armador';
import { senalDelBanco } from '../estado-de-cuenta/origen-del-renglon';
import { referenciaDelDepositante } from '../estado-de-cuenta/referencia-del-depositante';

/**
 * `[CSU.51]` R1 — **El renglón del banco, dicho como lo busca una persona**: cómo entró, el folio que trae la ficha o el
 * comprobante, y lo que escribió quien depositó. Pura. ⛔ No decide de quién es: eso es `identificacion.ts`.
 *
 * Cada banco escribe distinto y casi todos pegan su folio a lo que tecleó la persona. Las formas salen de los depósitos del
 * 1-nov al 15-dic de 2026: éstas leen 95 de cada 100 de los que no son de tarjeta. Lo que no se reconoce sale con el texto
 * completo del banco: nunca se inventa un folio.
 */
export interface TextoDelDeposito {
  como_entro: string;
  referencia: string | null;
  dice: string | null;
}

const limpio = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim();
const oNulo = (v: string | null | undefined): string | null => limpio(v) || null;

/** Los bancos que vienen en mayúsculas o con su razón social, como los dice la gente. */
const BANCOS: readonly [RegExp, string][] = [
  [/BBVA/i, 'BBVA'], [/SANTANDER/i, 'Santander'], [/BANORTE/i, 'Banorte'], [/BANAMEX|CITI/i, 'Banamex'], [/BAJIO/i, 'BanBajío'],
  [/MERCADO ?PAGO/i, 'Mercado Pago'], [/COPPEL/i, 'BanCoppel'], [/AZTECA/i, 'Banco Azteca'], [/HSBC/i, 'HSBC'], [/SCOTIA/i, 'Scotiabank'],
  [/OXXO/i, 'Spin by OXXO'], [/INBURSA/i, 'Inbursa'], [/\bSTP\b|^STP/i, 'STP'], [/NU ?MEXICO|^NU\b/i, 'Nu'],
];
export function nombreDelBanco(crudo: string | null | undefined): string | null {
  const c = limpio(crudo);
  if (!c) return null;
  return BANCOS.find(([re]) => re.test(c))?.[1] ?? c.toLowerCase().replace(/(^|\s)\S/g, (l) => l.toUpperCase());
}

const deBanco = (que: string, banco: string | null): string => (banco ? `${que} de ${banco}` : que);

interface Forma { re: RegExp; lee: (m: RegExpExecArray) => { como: string; ref?: string | null; dice?: string | null } }

/** En orden: la primera que casa gana. */
const FORMAS: readonly Forma[] = [
  // BBVA
  { re: /^DEPOSITO EN EFECTIVO\/(\d{7})/i, lee: (m) => ({ como: 'Efectivo en ventanilla', ref: m[1] }) },
  { re: /^DEPOSITO EFECTIVO PRACTIC\/\**\d* ?(.*?) ?FOLIO:(\d+)/i, lee: (m) => ({ como: 'Efectivo en cajero', ref: m[2], dice: m[1].replace(/^(?:[A-Z]{3}\d{1,2} \d{1,2}:\d{2} )?PRAC (?:[A-Z]?\d+)$/i, '').replace(/ [A-Z]?\d{3,4}$/, '') }) },
  { re: /^SPEI (RECIBIDO|DEVUELTO)\s*([^/]+)\/(\d{10}) \d{3} \d{7}(.*)$/i, lee: (m) => ({ como: deBanco(/DEV/i.test(m[1]) ? 'SPEI devuelto' : 'Transferencia', nombreDelBanco(m[2])), ref: m[3], dice: m[4] }) },
  { re: /^PAGO CUENTA DE TERCERO\/ ?(\d+) BNET \d+(.*)$/i, lee: (m) => ({ como: 'Transferencia de BBVA', ref: m[1], dice: m[2] }) },
  { re: /^TRASPASO CUENTAS PROPIAS\/ ?(\d+) CUENTA: (\d+)/i, lee: (m) => ({ como: 'Traspaso entre cuentas', ref: m[1], dice: `Cuenta ${m[2]}` }) },
  { re: /^DEPOSITO CHEQUE BBVA\/(\d+)|^DEP\.CHEQUES DE OTRO BANCO\/(\d+)/i, lee: (m) => ({ como: 'Cheque', ref: m[1] ?? m[2] }) },
  { re: /^DEPOSITO DE TERCERO\/REF(\w+) ?(.*?)(?: BMRCASH)?$/i, lee: (m) => ({ como: 'Transferencia de BBVA', ref: m[1], dice: m[2] }) },
  // Banorte
  { re: /^DEP\.?EFECTIVO REF(\d*) NSC\d{8}0*(\d+)/i, lee: (m) => ({ como: 'Efectivo en ventanilla', ref: m[2], dice: m[1].replace(/^0+/, '') }) },
  { re: /^DEPOSITO DE CUENTA PROPIA (\d+) ?, DE LA CUENTA:? (\d+) ?(.*)$/i, lee: (m) => ({ como: 'Traspaso entre cuentas', ref: m[1], dice: m[3] || `Cuenta ${m[2]}` }) },
  { re: /^DEPOSITO DE CUENTA DE TERCEROS ?0*(\d+) DE LA CUENTA:? (\d+) ?(.*)$/i, lee: (m) => ({ como: 'Transferencia de Banorte', ref: m[1], dice: m[3] || `Cuenta ${m[2]}` }) },
  { re: /^TRASPASO (\d+) ?, DE LA CUENTA:? (\d+) ?(.*)$/i, lee: (m) => ({ como: 'Transferencia de Banorte', ref: m[1], dice: m[3] || `Cuenta ${m[2]}` }) },
  { re: /^(\S*?) ?SPEI RECIBIDO, BCO:\d+ (.+?) HR LIQ: [\d:]+ DEL CLIENTE (.+?)(?: DE LA CLABE| DE LA CUENTA|,|$)(?:.*?CONCEPTO:? (.+?)(?:,| REFERENCIA|$))?/i, lee: (m) => ({ como: deBanco('Transferencia', nombreDelBanco(m[2])), ref: m[1], dice: m[4] || m[3] }) },
  // BanBajío
  { re: /^DEP.SITO EN EFECTIVO POR [\d,.]+ MXN ?(.*?) ?\| RECIBO # ?(\d+)/i, lee: (m) => ({ como: 'Efectivo', ref: m[2], dice: m[1] }) },
  { re: /^ENTREGA DE RECURSOS POR [\d,.]+ MXN DE LA CUENTA \d+ (.*?) ?\| ?ORDENANTE (.*?) ?\|.*RECIBO # ?(\d+)/i, lee: (m) => ({ como: 'Transferencia de BanBajío', ref: m[3], dice: m[1].replace(/^\S+ SUC\. \S+ ?/i, '') || m[2] }) },
  { re: /^SPEI RECIBIDO: ?\| ?INSTITUCION CONTRAPARTE: (.+?) ORDENANTE: (.+?) CUENTA ORDENANTE:.*?CONCEPTO DEL PAGO: ?(.*?) ?\| ?RECIBO # ?(\d+)/i, lee: (m) => ({ como: deBanco('Transferencia', nombreDelBanco(m[1])), ref: m[4], dice: m[3] || m[2] }) },
  // Banamex
  { re: /^DEP.SITO DE EFECTIVO SUCURSAL: \d+ .*?ALFAN.MERICA: ?(.*?) ?AUTORIZACI.N: ?(\d+)/i, lee: (m) => ({ como: 'Efectivo en ventanilla', ref: m[2], dice: m[1] }) },
  { re: /^ABONO POR COBRANZA SUCURSAL: \d+ .*?ALFAN.MERICA: ?(.*?) ?AUTORIZACI.N: ?(\d+)/i, lee: (m) => ({ como: 'Efectivo en ventanilla', ref: m[2], dice: m[1] }) },
  { re: /^ABONO INTERBANCARIO SUCURSAL: \d+ .*?ALFAN.MERICA: ?(.*?) ?AUTORIZACI.N: ?(\d+)/i, lee: (m) => ({ como: 'Transferencia', ref: m[2], dice: m[1] }) },
  // Los que sólo dicen qué son
  { re: /^DEPOSITO EN EFECTIVO ATM$/i, lee: () => ({ como: 'Efectivo en cajero' }) },
  { re: /EFECTIVO EN CAJERO/i, lee: () => ({ como: 'Efectivo en cajero' }) },
  { re: /^DEPOSITO EN EFECTIVO$|^DEP\.?EFECTIVO$/i, lee: () => ({ como: 'Efectivo en ventanilla' }) },
  { re: /^ABONO TRANSFERENCIA ENLACE$/i, lee: () => ({ como: 'Transferencia de Santander' }) },
  { re: /^ABONO TRANSFERENCIA SPEI$/i, lee: () => ({ como: 'Transferencia' }) },
];

const POR_SENAL: Readonly<Record<ReturnType<typeof senalDelBanco>, string>> = {
  terminal: 'Tarjeta', efectivo: 'Efectivo', transferencia: 'Transferencia', prestamo: 'Préstamo', devolucion: 'Devolución', otro: 'Otro abono',
};

/**
 * @param referencia la columna de referencia de la descarga, si el banco la trae aparte (Santander). Ceros = nada.
 * @param contraparte quién ordenó la transferencia, si el banco lo dice: sólo se usa si nadie escribió un concepto.
 */
export function textoDelDeposito(concepto: string | null | undefined, referencia?: string | null, contraparte?: string | null): TextoDelDeposito {
  const c = limpio(concepto);
  const aparte = limpio(referencia).replace(/^0+$/, '');
  const tarjeta = depositoDeTarjeta({ concepto: c, entra: 1, sale: 0 });
  if (tarjeta) return { como_entro: 'Tarjeta', referencia: oNulo(aparte), dice: `Terminal ${tarjeta.terminal}` };
  for (const f of FORMAS) {
    const m = f.re.exec(c);
    if (!m) continue;
    const r = f.lee(m);
    return {
      como_entro: r.como, referencia: oNulo(r.ref) ?? oNulo(aparte),
      dice: oNulo(referenciaDelDepositante(c)?.texto) ?? oNulo(r.dice) ?? oNulo(contraparte),
    };
  }
  return { como_entro: POR_SENAL[senalDelBanco(c)], referencia: oNulo(aparte), dice: oNulo(c) };
}
