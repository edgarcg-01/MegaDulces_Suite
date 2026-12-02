/**
 * `[CB.92]` — **Qué cuenta propia nombra un renglón del banco, y qué llave comparte con su pareja.**
 *
 * Plan: [`FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md) §2.
 * Funciones puras: no leen la base. Alimentan a `emparejarTraspasos` (`contpaqi/traspasos.ts`, el emparejador único).
 *
 * ── Lo que cada banco escribe, MEDIDO en la descarga de noviembre de 2026 (`finance.bank_statement_lines`) ──────
 * Todos los bancos nombran la OTRA cuenta del traspaso, pero cada uno a su manera:
 *
 * | Banco · lado | Cómo nombra la otra cuenta | La llave que repite la otra pierna |
 * |---|---|---|
 * | Santander, entra | `counterparty_account`: la CLABE (SPEI) o su número interno con el de la cuenta adentro (Enlace) | `tracking_key` (SPEI) · `reference` igual en las dos (Enlace) |
 * | Santander, sale (Enlace) | — | `reference` igual en las dos |
 * | BanBajío, sale (SPEI) | «Cuenta Beneficiario: <CLABE>» | «Clave de Rastreo: BB…» = el `tracking_key` de quien recibe |
 * | BanBajío, entra (SPEI) | «Cuenta Ordenante: <CLABE>» | «Clave de Rastreo: …» = la de quien manda |
 * | BanBajío ↔ BanBajío | «para deposito en la cuenta <número>» / «de la cuenta <número>» | — (los recibos son consecutivos, no iguales) |
 * | Banorte, sale (SPEI) | «CTA/CLABE: <CLABE>» | «CVE RASTREO: …» |
 * | Banorte ↔ Banorte | «A LA CUENTA <número>» / «DE LA CUENTA <número>» | el folio del día («0027112026»), compartido por los del día |
 * | BBVA ↔ BBVA | «CUENTA: <número>» | el folio («TRASPASO CUENTAS PROPIAS/ 0061110006») |
 * | BBVA, sale (SPEI) | — | el folio, que quien recibe trae al final de su clave de rastreo |
 *
 * ⚠️ La CLABE que cita el banco NO siempre es la registrada: Banorte y BanBajío mandan a la 2169 con la plaza `535` y
 * Kepler la tiene con la `496`. Lo que no cambia es el banco (dígitos 1–3) y el número de cuenta (dígitos 7–17). Por
 * eso se compara por esas dos partes, no la CLABE entera.
 *
 * ⛔ Nada de esto se escribe a mano en el código: las CLABE salen de Kepler (`kdb1.c3`) y los números de cuenta del
 *    nombre que la cuenta tiene en ContPAQi (`finance.bank_accounts.contpaqi_cuenta_nombre`). El repositorio es
 *    público: ni CLABE, ni RFC, ni nombres aquí ni en sus pruebas.
 */
import { cuentasQueNombra, type CuentaTraspaso } from '../../contpaqi/traspasos';

/** Lo que se sabe de una cuenta de banco propia para reconocerla cuando otro renglón la nombra. */
export interface IdentidadCuenta {
  /** `finance.bank_accounts.id`. */
  id: string;
  /** La CLABE de 18 dígitos (`kdb1.c3`), o `null` si Kepler no la tiene. */
  clabe: string | null;
  /** Los números de cuenta conocidos (8 dígitos o más): del nombre en ContPAQi y de `kdb1.c3` cuando no es CLABE. */
  numeros: readonly string[];
}

/** Lo mínimo de un número de cuenta para buscarlo dentro de otro: con menos, los folios y las fechas lo encuentran por azar. */
export const DIGITOS_MINIMOS_CUENTA = 8;

const corridasDeDigitos = (texto: string | null | undefined, minimo: number): string[] =>
  (String(texto ?? '').match(/\d+/g) ?? []).filter((d) => d.length >= minimo);

/**
 * La identidad de una cuenta a partir de lo que la Suite y Kepler guardan de ella. `clabeKepler` es `kdb1.c3` tal cual:
 * trae la CLABE en las cuentas de banco, a veces el número interno (BanBajío) y en las cajas la palabra «EFECTIVO».
 */
export function identidadDeCuenta(id: string, nombreContpaqi: string | null, clabeKepler: string | null): IdentidadCuenta {
  const kepler = String(clabeKepler ?? '').replace(/\D/g, '');
  const clabe = kepler.length === 18 ? kepler : null;
  const numeros = new Set(corridasDeDigitos(nombreContpaqi, DIGITOS_MINIMOS_CUENTA));
  if (!clabe && kepler.length >= DIGITOS_MINIMOS_CUENTA) numeros.add(kepler);
  // El número de cuenta dentro de la CLABE (dígitos 7–17): así lo escriben Banorte («A LA CUENTA …») y Santander.
  if (clabe) numeros.add(clabe.slice(6, 17));
  return { id, clabe, numeros: [...numeros] };
}

/** ¿Este token de 18 dígitos es la CLABE de la cuenta? Mismo banco y mismo número de cuenta; la plaza puede variar. */
const esSuClabe = (token: string, clabe: string | null): boolean =>
  !!clabe && token.length === 18 && token.slice(0, 3) === clabe.slice(0, 3) && token.slice(6, 17) === clabe.slice(6, 17);

/**
 * ¿Este token contiene el número de cuenta (o el número contiene al token)? El más corto con 8 dígitos o más.
 * ⛔ Un token de 18 dígitos es una CLABE y se compara como CLABE (`esSuClabe`): «por contener», otro banco con el
 *    mismo número de cuenta pasaría por la nuestra.
 */
const contieneNumero = (token: string, numero: string): boolean => {
  if (token.length === 18) return false;
  const [corto, largo] = token.length <= numero.length ? [token, numero] : [numero, token];
  return corto.length >= DIGITOS_MINIMOS_CUENTA && largo.includes(corto);
};
const esPropia = (token: string, c: IdentidadCuenta): boolean => esSuClabe(token, c.clabe) || c.numeros.some((n) => contieneNumero(token, n));

/**
 * Las cuentas propias que nombran los textos de un renglón (concepto, cuenta de la contraparte), sin la propia.
 * Una cita que no es de ninguna cuenta de la Suite no aparece: no informa.
 */
export function cuentasCitadas(textos: readonly (string | null | undefined)[], cuentas: readonly IdentidadCuenta[],
  propia: string): string[] {
  const tokens = textos.flatMap((t) => corridasDeDigitos(t, DIGITOS_MINIMOS_CUENTA));
  if (!tokens.length) return [];
  const out: string[] = [];
  for (const c of cuentas) {
    if (c.id === propia) continue;
    if (tokens.some((t) => esPropia(t, c))) out.push(c.id);
  }
  return out;
}

/** RFC de persona moral o física: se repite en cientos de renglones de la misma empresa, no distingue nada. */
const RFC = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;
/** Dígitos mínimos de una llave: «INSTITUCION» o «BENEFICIARIO» tienen 10 letras y aparecen en todos los SPEI. */
const DIGITOS_MINIMOS_LLAVE = 6;
const LARGO_MINIMO = 10;

/**
 * Las llaves de un renglón: lo que el banco repite en la otra pierna del mismo traspaso (clave de rastreo, folio,
 * referencia). Tokens alfanuméricos de 10 o más caracteres con 6 dígitos o más, en mayúsculas. Fuera: las CLABE (18
 * dígitos: son citas, no llaves), los RFC, los rellenos («000000000000») y lo pegado a una palabra: BBVA escribe
 * «0231126TRASPASO» (la fecha y el concepto sin espacio), que se repite en todos los SPEI del día.
 */
export function llavesDelRenglon(textos: readonly (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const t of textos) {
    for (const tok of String(t ?? '').toUpperCase().match(/[A-Z0-9]+/g) ?? []) {
      if (tok.length < LARGO_MINIMO) continue;
      if ((tok.match(/\d/g) ?? []).length < DIGITOS_MINIMOS_LLAVE) continue;
      if (/^\d{18}$/.test(tok) || RFC.test(tok) || /^(.)\1+$/.test(tok) || /[A-Z]{3,}$/.test(tok)) continue;
      out.add(tok);
    }
  }
  return [...out];
}

/**
 * ¿Qué dice el concepto del renglón? Es la puerta de entrada de los renglones que NO citan una cuenta propia.
 *  · `propio`   — lo dice con todas las letras: «TRASPASO ENTRE CTAS», «TRASPASO A BB», «CUENTAS PROPIAS», «A CUENTA
 *                 PROPIA», «DEPOSITO DE CUENTA PROPIA».
 *  · `generico` — la forma del banco para CUALQUIER transferencia: «TRANSFERENCIA ENLACE» (Santander), «RETIRO / ENTREGA
 *                 DE RECURSOS» (BanBajío a BanBajío), un «TRASPASO <folio>» de Banorte. Medido en noviembre: con esa
 *                 forma llegan también los pagos de clientes y a proveedores del mismo banco.
 *  · `null`     — nada que diga traspaso.
 * ⛔ «A CUENTA DE TERCEROS» nunca.
 */
export type TipoDeConcepto = 'propio' | 'generico' | null;
export function tipoDeConcepto(concepto: string | null | undefined): TipoDeConcepto {
  const c = String(concepto ?? '').toUpperCase().replace(/\s+/g, ' ');
  if (/TERCERO/.test(c)) return null;
  if (/CUENTAS? PROPIAS?|TRASPASO (ENTRE|A |DE )/.test(c)) return 'propio';
  if (/TRASPASO|RETIRO DE RECURSOS|ENTREGA DE RECURSOS|TRANSFERENCIA ENLACE/.test(c)) return 'generico';
  return null;
}

/**
 * Un número de cuenta escrito después de «CUENTA», «CTA» o «CLABE»: «DE LA CUENTA: 0434…», «Cuenta Ordenante: 072…».
 * ⛔ «CUENTA PROPIA 0027112026» no: ahí Banorte pone el folio del día, no una cuenta.
 */
const CUENTA_ESCRITA = /(?:CUENTA|CTA|CLABE)\b(?!S?\s*PROPIA)[^0-9|,]{0,24}?(\d{6,20})/gi;

/**
 * ¿El renglón dice que el dinero fue a (o vino de) una cuenta que NO es de la Suite? Medido en noviembre: Banorte
 * escribe «TRASPASO 0000261107 , DE LA CUENTA: <la del cliente>» y BanBajío «Entrega de Recursos … de la cuenta
 * <la del cliente>» para los pagos de clientes del mismo banco. Esos no son traspasos entre cuentas propias.
 * ⚠️ Una CLABE propia que Kepler no tiene registrada también cuenta como ajena; la recupera la pareja que sí la cita.
 */
export function citaCuentaAjena(textos: readonly (string | null | undefined)[], cuentas: readonly IdentidadCuenta[]): boolean {
  for (const t of textos) {
    for (const m of String(t ?? '').matchAll(CUENTA_ESCRITA)) {
      if (!cuentas.some((c) => esPropia(m[1], c))) return true;
    }
  }
  return false;
}

/**
 * `[CB.99]` Un número suelto de 3 o 4 dígitos: la etiqueta con que Tesorería nombra la cuenta en su libro («TRASPASO A
 * BB 4166», «TRASPASO ENTRE CTAS 4166 POLIZA 0022», «ENTRE CTAS 366» por la 3660, «A BB 201» por el final del número
 * de la 4166). Ni pegado a otros dígitos, ni parte de un importe («1,506.00»), ni de una fecha o una hora.
 */
const NUMERO_SUELTO = /(?<![\d.,/:$-])\d{3,4}(?![\d.,/:-])/g;

/**
 * `[CB.99]` Las cuentas que un concepto nombra por su etiqueta, con la regla que la póliza de ContPAQi ya mide sobre este
 * mismo libro (`cuentasQueNombra`: la etiqueta, la etiqueta truncada o el final del número). Sólo se llama sobre un
 * concepto que se dice traspaso: en cualquier otro, un 3 o 4 dígitos sueltos es un folio o una sucursal.
 * Medido el 2026-12-01 (junio): sin esto, «TRASPASO ENTRE CTAS 4166 POLIZA 0022» de la 3041 se emparejó con una entrada
 * de la 7744; Kepler lo tiene 3041 → 4166.
 */
export function etiquetasCitadas(concepto: string | null | undefined, cuentas: readonly CuentaTraspaso[], propia: string): string[] {
  const out = new Set<string>();
  for (const m of String(concepto ?? '').matchAll(NUMERO_SUELTO)) {
    for (const id of cuentasQueNombra(m[0], cuentas as CuentaTraspaso[])) if (id !== propia) out.add(id);
  }
  return [...out];
}

/**
 * `[CB.99]` Los bancos que nombra un «TRASPASO A <banco>» / «TRASPASO DE <banco>», como lo escribe Tesorería en su libro
 * («TRASPASO A BB», «TRASPASO DE BTE», «TRASPASO A SNTDR») y BBVA al final de su SPEI («…TRASPASO A BB»). Nombra el
 * BANCO de la otra cuenta, no la cuenta: acota, no decide. Devuelve el código de `finance.bank_accounts.bank`.
 * Tolera las erratas medidas en el libro y en Kepler («TRSAPASO», «TRASAPASO», «TRASPSAO»).
 */
const BANCO_DEL_TRASPASO = /\bTR[A-Z]{5,8}\s+(?:A|DE)\s+(BB|BAJIO|BBAJIO|BANBAJIO|BTE|BANORTE|BBVA|BANCOMER|SNTDR|STDR|SANTANDER|BNMX|BANAMEX)\b/g;
const CODIGO_DE_BANCO: Record<string, string> = {
  BB: 'BBAJIO', BAJIO: 'BBAJIO', BBAJIO: 'BBAJIO', BANBAJIO: 'BBAJIO', BTE: 'BANORTE', BANORTE: 'BANORTE', BBVA: 'BBVA',
  BANCOMER: 'BBVA', SNTDR: 'SANTANDER', STDR: 'SANTANDER', SANTANDER: 'SANTANDER', BNMX: 'BANAMEX', BANAMEX: 'BANAMEX',
};
export function bancosCitados(concepto: string | null | undefined): string[] {
  const c = String(concepto ?? '').toUpperCase().replace(/(\d)(TR[A-Z])/g, '$1 $2');
  return [...new Set([...c.matchAll(BANCO_DEL_TRASPASO)].map((m) => CODIGO_DE_BANCO[m[1]]))];
}

/**
 * ¿El renglón es la devolución de un SPEI que esa misma cuenta mandó? BanBajío escribe «Devolución de SPEI», BBVA «SPEI
 * DEVUELTO» (pegado al banco: «SPEI DEVUELTOSANTANDER/0031110005») con la misma referencia de la salida.
 */
export const esDevolucion = (concepto: string | null | undefined): boolean =>
  /DEVOLUCI[OÓ]N|DEVUELT[OA]/i.test(String(concepto ?? ''));
