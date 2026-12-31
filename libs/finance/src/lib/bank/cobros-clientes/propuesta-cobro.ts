import { validarRfc } from '@megadulces/platform-core';
import { referenciaDePagoDeCliente } from '@megadulces/contracts';
import { elegirFacturasQueCuadran, type FacturaQueCuadra } from '../../collection-deposits/facturas-que-cuadran';

/**
 * `[CAU.1.2]` **¿De qué cliente y de qué factura es este depósito?** — la decisión, pura, sin tocar la base.
 *
 * Es la propuesta que la bandeja «Cobros de clientes» de `[CC.38]` muestra en sombra y que, con el interruptor de la
 * sucursal encendido, la Suite manda a Kepler por su propia alta (`[CC.40]`, `DocNew`). Por eso es estricta: **sólo
 * se propone lo que no admite otra lectura**, y todo lo demás va «a mano» con su motivo (D2 de CAU y de CC.38).
 *
 * ── El cliente ───────────────────────────────────────────────────────────────────────────────────────────────────
 *  1. **El código que tecleó el cliente** en el concepto o la referencia: `C1234`, o con su sucursal adelante,
 *     `06C1234` / `06-C1234` (D2 de CAU: el maestro de clientes no está sincronizado entre bases, y la misma clave
 *     puede ser dos clientes distintos según la sucursal). Medido en noviembre-diciembre, así lo dejan la
 *     practicaja, la ventanilla, el SPEI y la transferencia entre cuentas de terceros.
 *  2. **El RFC del ordenante**, si el banco lo trae (hoy sólo BBAJIO) y si identifica: el genérico es de todos y uno
 *     mal formado identifica a quien no es (`validarRfc`).
 *  ⛔ **Nunca por la historia de referencias** («esta referencia ya la usó tal cliente»): apuntó al cliente
 *     equivocado 12 de 74 veces (`[CC.38]`, medido el 2026-12-10).
 *
 * ── La factura ───────────────────────────────────────────────────────────────────────────────────────────────────
 * Sólo el cuadre `exacta` de `[CC.31]`: **una** factura viva cuyo saldo es el importe, al centavo. Un empate, una
 * combinación o un pago parcial los decide la persona (D3 de CAU: el reparto entre varias facturas es la rebanada
 * R4, con su propia regla firmada).
 *
 * ── Cuando el mismo código existe en varias sucursales ───────────────────────────────────────────────────────────
 * Se propone sólo si **una sola** de esas cuentas tiene una factura exacta. Si dos la tienen, va a mano: elegir
 * entre dos clientes por el importe es adivinar.
 *
 * ── La factura tiene que ser fiscal ──────────────────────────────────────────────────────────────────────────────
 * `[CAU.1.3]` El cobro que la Suite da de alta es el CFDI (`U-A-7`), y Kepler sólo lo aplica a la factura fiscal
 * `U-D-8`: 8,357 de 8,357 aplicaciones, en seis sucursales (medido el 2026-12-15). Las facturas no fiscales (`U-D-12`
 * de contado y `U-D-13` de crédito) se cobran con `U-A-5`, sin complemento, y `GetDatosCliente` no las ofrece. El
 * cuadre se hace con todas las facturas (un empate con una no fiscal sigue siendo empate) y, si la exacta no es
 * fiscal, el depósito va a mano.
 */

/** `[CAU.1.3]` La clase de factura que salda el cobro CFDI de Kepler: `U-D-8` (`UD08` + el número de serie). */
export const esFacturaFiscal = (docCode: string | null | undefined): boolean => /^UD08\d{2}$/.test(String(docCode ?? '').trim());

/** Un renglón de depósito de la descarga del banco (`finance.bank_statement_lines`), lo que esta decisión lee. */
export interface RenglonDeposito {
  /** La llave del renglón: la de idempotencia de todo lo que se escriba por él (`'banco:' || line_key`). */
  line_key: string;
  /** Lo que el banco dejó escrito: concepto y referencia, en el orden en que se buscan. */
  textos: Array<string | null | undefined>;
  /** El importe que entró, con impuestos (es lo que pagó el cliente). */
  importe: number;
  /** El RFC del ordenante, si el banco lo trae. */
  rfc_ordenante?: string | null;
}

/** Un cliente de Kepler (`kdud` de UNA sucursal): su código y su RFC tal como están en esa base. */
export interface ClienteDeSucursal {
  sucursal: string;
  codigo: string;
  rfc?: string | null;
  /** `kdud.c3`: sólo para mostrar; la propuesta no lo usa. */
  nombre?: string | null;
}

/** Cómo se reconoció al cliente. `[CAU.8.12]` `persona`: el depósito no lo decía y lo asignó Crédito. */
export type ReconocidoPor = 'codigo' | 'rfc' | 'persona';

/** Por qué un depósito no sale solo. Cada motivo es una pregunta distinta que contesta una persona. */
export type MotivoAMano =
  /** Ni código ni RFC que identifique. */
  | 'sin_referencia'
  /** El texto trae dos códigos distintos: ¿de quién es? */
  | 'varios_codigos'
  /** El código no existe en ninguna sucursal (o no en la que dice su prefijo). */
  | 'codigo_desconocido'
  /** El RFC del ordenante es de varios clientes, o de ninguno. */
  | 'rfc_no_identifica'
  /** Cliente claro, pero ninguna factura suya cuadra sola: pago parcial o de varias facturas (R4). */
  | 'sin_factura_exacta'
  /** Cliente claro, pero dos facturas suyas cuadran al centavo: elige la persona. */
  | 'varias_facturas_exactas'
  /** El mismo código (o RFC) tiene factura exacta en más de una sucursal. */
  | 'varias_cuentas'
  /** Cliente y factura claros, pero el banco no dice si fue efectivo o transferencia: el complemento lo declara. */
  | 'forma_de_pago_desconocida'
  /** `[CAU.1.3]` La factura exacta no es fiscal (`U-D-12`/`U-D-13`): su cobro no es CFDI, lo registra la persona. */
  | 'factura_no_fiscal'
  /** Importe no positivo o no numérico. */
  | 'importe_invalido';

/**
 * La forma de pago del complemento, clave del SAT: `01` efectivo, `03` transferencia electrónica. Sale del texto del
 * banco, no del cliente ni del cobro anterior: el complemento **declara** cómo se pagó (medido el 2026-12-12: el
 * primer alta de la Suite, `08/U-A-7/0000671`, fue un depósito en efectivo y su complemento dice `01`).
 */
export type FormaDePago = '01' | '03';

/**
 * Lee la forma de pago de lo que escribió el banco. Sólo las formas medidas en la descarga de noviembre-diciembre;
 * cualquier otra (cheque, lo que no se reconozca) devuelve `null` y el depósito va a mano.
 * «Abono Interbancario» es una transferencia entre bancos, `03` (2026-12-15: el único con cobro en Kepler desde
 * septiembre, `01/U-A-7/0001557`, la persona lo capturó `03`).
 * «Abono por cobranza» (ventanilla con referencia) es `01`: decisión de Edgar del 2026-12-15, porque Crédito lo capturó
 * `01` en 15 de 15 cobros desde septiembre. En ventanilla también entra un cheque; el banco no lo distingue.
 */
export function formaDePagoDelRenglon(textos: Array<string | null | undefined>): FormaDePago | null {
  const s = textos.map((t) => String(t ?? '')).join(' | ').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  const efectivo = /DEPOSITO (EN )?EFECTIVO|EFECTIVO PRACTIC|ABONO POR COBRANZA/.test(s);
  const transferencia = /SPEI RECIBIDO|PAGO CUENTA DE TERCERO|TRANSFERENCIA|ABONO INTERBANCARIO/.test(s);
  if (efectivo === transferencia) return null; // ninguna, o las dos: no se adivina
  return efectivo ? '01' : '03';
}

export type PropuestaCobro =
  | {
      estado: 'lista';
      line_key: string;
      sucursal: string;
      cliente: string;
      por: ReconocidoPor;
      /** El texto que lo identificó: el código como lo leyó, o el RFC. Va a la pantalla como el «por qué». */
      evidencia: string;
      importe: number;
      /** La factura que salda (con `reparto`, la primera del reparto). */
      factura: FacturaQueCuadra;
      forma_pago: FormaDePago;
      /**
       * `[CAU.4.5]` Sólo cuando la persona repartió el depósito: cada factura con lo que le toca. La suma es el importe al
       * centavo. Sin `reparto`, el cobro salda `factura` completa por `importe`.
       */
      reparto?: Array<{ factura: FacturaQueCuadra; monto: number }>;
    }
  | {
      estado: 'a_mano';
      line_key: string;
      motivo: MotivoAMano;
      /** Las cuentas candidatas, si las hay: lo que sí se sabe, para que la persona no empiece de cero. */
      cuentas: Array<{ sucursal: string; cliente: string }>;
      por: ReconocidoPor | null;
      evidencia: string | null;
      importe: number;
    };

/** Un código leído del texto: el código de cliente y, si la traía pegada, la sucursal. */
export interface CodigoLeido {
  codigo: string;
  sucursal: string | null;
  texto: string;
}

/**
 * `C1234`, `C-1234`, `C 1234`, y con la sucursal pegada adelante (`06C1234`, `06-C1234`). Ni una letra ni un dígito
 * antes (para no leerlo dentro de `ABC1234` ni de una clave de rastreo `CPO…`), ni un dígito después (`C12345` no
 * es `C1234`).
 */
const CODIGO = /(?<![A-Z0-9])(?:(\d{2})-?)?C[ -]?(\d{4})(?!\d)/g;

/**
 * `[CAU.3.2]` D11 (Edgar, 2026-12-12): `MD` + sucursal + código, pegados (`MD06C1001`, `MD0825025`). La marca `MD`
 * es lo que deja leer un código NUMÉRICO del texto del banco, que trae folios, recibos y cuentas: un número suelto
 * nunca se lee como cliente. Admite un espacio o un guion entre las partes, que la practicaja a veces mete.
 */
const REFERENCIA_MD = /(?<![A-Z0-9])MD[ -]?(\d{2})[ -]?([A-Z]{0,2}\d{2,6})(?![A-Z0-9])/g;

/**
 * `[CAU.3.2]` La referencia que se le pide al cliente al depositar (D2, D11): `MD` + sucursal + código. Es la forma
 * que `leerCodigosDeCliente` lee con su sucursal: lo que la Suite imprime, la Suite lo lee. `null` si la sucursal o
 * el código no caben (entonces ese cliente no tiene referencia y su depósito va a mano).
 */
export function referenciaDePago(sucursal: string, codigo: string): string | null {
  // `[CAU.3.7]` Vive en contracts: el WhatsApp y el PDF imprimen con la misma regla con la que aquí se lee.
  return referenciaDePagoDeCliente(sucursal, codigo);
}

/** Lee los códigos de cliente del texto, sin repetir (el mismo código dos veces es UN código). */
export function leerCodigosDeCliente(textos: Array<string | null | undefined>): CodigoLeido[] {
  const vistos = new Map<string, CodigoLeido>();
  for (const t of textos) {
    const s = String(t ?? '').toUpperCase();
    for (const m of s.matchAll(REFERENCIA_MD)) {
      const llave = `${m[1]}|${m[2]}`;
      if (!vistos.has(llave)) vistos.set(llave, { codigo: m[2], sucursal: m[1], texto: m[0] });
    }
    for (const m of s.matchAll(CODIGO)) {
      const codigo = `C${m[2]}`;
      const sucursal = m[1] ?? null;
      const llave = `${sucursal ?? '*'}|${codigo}`;
      if (!vistos.has(llave)) vistos.set(llave, { codigo, sucursal, texto: m[0] });
    }
  }
  // `06C1234` y `C1234` en el mismo renglón son el mismo cliente: gana el que dice su sucursal.
  const conSucursal = new Set([...vistos.values()].filter((c) => c.sucursal).map((c) => c.codigo));
  return [...vistos.values()].filter((c) => c.sucursal || !conSucursal.has(c.codigo));
}

/** El RFC del ordenante, sólo si puede servir de identidad: bien formado y no genérico. */
export function rfcQueIdentifica(raw: string | null | undefined): string | null {
  const r = validarRfc(raw);
  return r.ok && !r.generico ? r.rfc : null;
}

const cuentaDe = (c: ClienteDeSucursal) => ({ sucursal: c.sucursal, cliente: c.codigo });

/**
 * La propuesta para UN renglón. `clientes` es el maestro de las sucursales en juego; `facturasDe(sucursal, cliente)`
 * devuelve las facturas vivas de esa cuenta (saldo con impuestos, como lo ve la cartera).
 */
export function proponerCobro(
  renglon: RenglonDeposito,
  clientes: ClienteDeSucursal[],
  facturasDe: (sucursal: string, cliente: string) => FacturaQueCuadra[],
): PropuestaCobro {
  const importe = Number(renglon.importe);
  const base = { line_key: renglon.line_key, importe };
  const aMano = (motivo: MotivoAMano, cuentas: ClienteDeSucursal[] = [], por: ReconocidoPor | null = null, evidencia: string | null = null): PropuestaCobro =>
    ({ estado: 'a_mano', ...base, motivo, cuentas: cuentas.map(cuentaDe), por, evidencia });

  if (!Number.isFinite(importe) || importe <= 0) return aMano('importe_invalido');

  // ── 1. El cliente ─────────────────────────────────────────────────────────────────────────────────────────────
  let candidatos: ClienteDeSucursal[];
  let por: ReconocidoPor;
  let evidencia: string;

  const codigos = leerCodigosDeCliente(renglon.textos);
  if (codigos.length > 1) return aMano('varios_codigos', [], 'codigo', codigos.map((c) => c.texto).join(', '));
  if (codigos.length === 1) {
    const [c] = codigos;
    candidatos = clientes.filter((k) => k.codigo.trim().toUpperCase() === c.codigo && (!c.sucursal || k.sucursal === c.sucursal));
    por = 'codigo';
    evidencia = c.texto;
    if (!candidatos.length) return aMano('codigo_desconocido', [], por, evidencia);
  } else {
    const rfc = rfcQueIdentifica(renglon.rfc_ordenante);
    if (!rfc) return aMano('sin_referencia');
    candidatos = clientes.filter((k) => rfcQueIdentifica(k.rfc) === rfc);
    por = 'rfc';
    evidencia = rfc;
    // Un RFC con varias cuentas en la MISMA sucursal no dice cuál: eso no lo arregla el importe.
    const porSucursal = new Map<string, number>();
    for (const k of candidatos) porSucursal.set(k.sucursal, (porSucursal.get(k.sucursal) ?? 0) + 1);
    if (!candidatos.length || [...porSucursal.values()].some((n) => n > 1)) return aMano('rfc_no_identifica', candidatos, por, evidencia);
  }

  // ── 2. La factura, en cada cuenta candidata ───────────────────────────────────────────────────────────────────
  const exactas: Array<{ cuenta: ClienteDeSucursal; factura: FacturaQueCuadra }> = [];
  let empate: ClienteDeSucursal | null = null;
  for (const cuenta of candidatos) {
    const r = elegirFacturasQueCuadran(importe, facturasDe(cuenta.sucursal, cuenta.codigo) ?? []);
    if (r.modo === 'exacta') exactas.push({ cuenta, factura: r.facturas[0] });
    else if (r.modo === 'una_de_varias') empate = cuenta;
  }

  if (exactas.length > 1 || (exactas.length === 1 && empate)) return aMano('varias_cuentas', candidatos, por, evidencia);
  if (exactas.length === 1) {
    const { cuenta, factura } = exactas[0];
    if (!esFacturaFiscal(factura.doc_code)) return aMano('factura_no_fiscal', [cuenta], por, evidencia);
    const forma_pago = formaDePagoDelRenglon(renglon.textos);
    if (!forma_pago) return aMano('forma_de_pago_desconocida', [cuenta], por, evidencia);
    return { estado: 'lista', ...base, sucursal: cuenta.sucursal, cliente: cuenta.codigo, por, evidencia, factura, forma_pago };
  }
  if (empate) return aMano('varias_facturas_exactas', [empate], por, evidencia);
  return aMano('sin_factura_exacta', candidatos, por, evidencia);
}

/**
 * `[CAU.4.5]` Los motivos «a mano» en los que el cliente está claro y sólo falta decidir **qué facturas** paga: eso lo
 * escoge la persona (D3). Los demás no se reparten: sin cliente claro, con una factura no fiscal o sin forma de pago,
 * repartir no arregla nada.
 */
export const MOTIVOS_QUE_REPARTE_LA_PERSONA: ReadonlySet<MotivoAMano> = new Set<MotivoAMano>(['sin_factura_exacta', 'varias_facturas_exactas', 'varias_cuentas']);

/** El tope de facturas en un cobro: más de las que Crédito aplicó en uno solo en el último mes (8). */
export const FACTURAS_MAXIMAS_POR_COBRO = 30;

/** `[CAU.4.5]` Lo que escogió la persona: la cuenta y, por factura (`doc_code-folio`), cuánto le toca. */
export interface EleccionDeReparto {
  sucursal: string;
  cliente: string;
  facturas: Array<{ docto: string; monto: number }>;
}

export type ResultadoReparto = { ok: true; propuesta: PropuestaCobro & { estado: 'lista' } } | { ok: false; motivo: string };

const centavos = (x: number): number => Math.round(Number(x) * 100);
export const doctoDe = (f: Pick<FacturaQueCuadra, 'doc_code' | 'folio'>): string => `${String(f.doc_code).trim()}-${String(f.folio).trim()}`;

/**
 * `[CAU.4.5]` **El reparto que escogió la persona, convertido en propuesta «lista»** — puro. La pantalla sólo propone;
 * el servidor rehace aquí todo lo que importa y niega lo que no cuadra, antes de abrir Kepler:
 *  - el depósito tiene cliente claro y uno de `MOTIVOS_QUE_REPARTE_LA_PERSONA`, y la cuenta es una de sus candidatas;
 *  - cada factura es de ESA cuenta, fiscal (`U-D-8`), viva, sin repetirse, y su monto no pasa de su saldo;
 *  - la suma es el depósito **al centavo**: lo que sobra no se automatiza (D3) y lo que falta no es este depósito;
 *  - la forma de pago la dice el banco, como en la propuesta automática.
 * Kepler vuelve a revisar cada saldo al armar el alta (`armarDocNewCobro`).
 */
export function repartirCobro(
  base: PropuestaCobro,
  textos: Array<string | null | undefined>,
  eleccion: EleccionDeReparto,
  facturasDeLaCuenta: readonly FacturaQueCuadra[],
): ResultadoReparto {
  const no = (motivo: string): ResultadoReparto => ({ ok: false, motivo });
  if (base.estado !== 'a_mano') return no('Este depósito ya tiene su factura exacta: se registra sin repartir');
  if (!MOTIVOS_QUE_REPARTE_LA_PERSONA.has(base.motivo)) return no('Este depósito no se puede repartir: falta saber de qué cliente es, o su factura no es fiscal');
  const sucursal = String(eleccion?.sucursal ?? '').trim();
  const cliente = String(eleccion?.cliente ?? '').trim().toUpperCase();
  const cuenta = base.cuentas.find((c) => c.sucursal === sucursal && c.cliente.trim().toUpperCase() === cliente);
  if (!cuenta) return no('Ese cliente no es uno de los que identifica el depósito');

  const pedidas = Array.isArray(eleccion.facturas) ? eleccion.facturas : [];
  if (!pedidas.length) return no('Escoge al menos una factura');
  if (pedidas.length > FACTURAS_MAXIMAS_POR_COBRO) return no(`Un cobro lleva hasta ${FACTURAS_MAXIMAS_POR_COBRO} facturas`);

  const porDocto = new Map(facturasDeLaCuenta.map((f) => [doctoDe(f), f]));
  const vistas = new Set<string>();
  const reparto: Array<{ factura: FacturaQueCuadra; monto: number }> = [];
  for (const p of pedidas) {
    const docto = String(p?.docto ?? '').trim();
    const f = porDocto.get(docto);
    if (!f) return no(`La factura ${docto || '(vacía)'} no está viva en la cartera de este cliente`);
    if (vistas.has(docto)) return no(`La factura ${docto} viene dos veces`);
    vistas.add(docto);
    if (!esFacturaFiscal(f.doc_code)) return no(`La factura ${docto} no es fiscal: su cobro no es CFDI`);
    // Kepler no acepta en el cobro CFDI una factura PUE ni una sin timbre (medido el 2026-12-18: rechazó el primer
    // reparto por una PUE). Se dice aquí, antes de escribir, y no se adivina si no se leyó.
    if (f.metodo_pago !== undefined && f.metodo_pago !== 'PPD') {
      return no(`La factura ${docto} ${f.metodo_pago ? `se timbró ${f.metodo_pago}` : 'no tiene timbre'}: no lleva complemento de pago. Se cobra en Kepler`);
    }
    const monto = Number(p.monto);
    if (!Number.isFinite(monto) || centavos(monto) <= 0) return no(`El monto de la factura ${docto} no es válido`);
    if (centavos(monto) > centavos(f.saldo)) return no(`A la factura ${docto} le quedan ${Number(f.saldo).toFixed(2)}: no se le puede aplicar ${monto.toFixed(2)}`);
    reparto.push({ factura: f, monto: centavos(monto) / 100 });
  }
  const suma = reparto.reduce((t, r) => t + centavos(r.monto), 0);
  const falta = centavos(base.importe) - suma;
  if (falta > 0) return no(`Faltan ${(falta / 100).toFixed(2)} por repartir`);
  if (falta < 0) return no(`Sobran ${(-falta / 100).toFixed(2)}: el reparto pasa del depósito`);

  const forma_pago = formaDePagoDelRenglon(textos);
  if (!forma_pago) return no('El banco no dice si fue efectivo o transferencia: va a mano');

  return {
    ok: true,
    propuesta: {
      estado: 'lista', line_key: base.line_key, importe: base.importe, sucursal: cuenta.sucursal, cliente: cuenta.cliente,
      por: base.por ?? 'codigo', evidencia: base.evidencia ?? '', factura: reparto[0].factura, forma_pago, reparto,
    },
  };
}
