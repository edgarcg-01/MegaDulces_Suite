import { createHash } from 'node:crypto';

import type { DatosSolicitudKepler } from '../../expense-proofs/solicitud-kepler/solicitud-kepler.armador';
import type { OrigenDelDia, PlantillaComisiones } from './comisiones-kepler.armador';
import { cargoDeTarjeta, CONCEPTO_GASTO_COMISION } from './comisiones-kepler.armador';
import type { CargoPropuesta, DiaPropuesta } from './comisiones-kepler.query';

/**
 * `[CB.62.4]` C1 — **El día de comisiones, traducido a las TRES entregas que ya saben escribir en Kepler.**
 *
 * Plan: [`FASE_CB_CONCILIACION_BANCARIA.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_CONCILIACION_BANCARIA.md) §9.
 * Funciones puras: no tocan Kepler ni la Suite. Quien escribe (C2) lee lo vivo y le pasa aquí el día ya aprobado
 * por los tres candados; esto devuelve QUÉ se le entrega a cada escritor, o POR QUÉ no.
 *
 * ── Por qué NO se escribe con el plan del armador de CB.62 (ADR-056 / regla 16) ──────────────────────────────────
 * `armarComisionesKepler` arma `kdm1`, `kdxe`, `kdxf` y las pólizas a mano. **Medido en el ODS el 2026-11-26: los
 * 2,194 pagos `X-D-26` a un banco (`GB…`) de oct–nov llevan su renglón `kdm5`, y el plan de CB.62 no lo pone
 * (2,194 de 2,194).** Un escritor hecho con ese plan habría parido 2,194 pagos mancos. Los tres documentos que
 * necesitan las comisiones ya tienen escritor medido y probado contra el Kepler vivo:
 *
 * | Documento | Escritor | Lo que ya cerró con una captura real |
 * |---|---|---|
 * | Solicitud `X-A-15` | `KeplerSolicitudGastoSinkAdapter` (`[PGP.122]`) | `kdm1`, `kdm6`, el contador `KFXA1501.NN` |
 * | Gasto `X-A-10` | `KeplerGastoSinkAdapter` (`[PGP.123]`) | + `kdxe`, póliza D, `kdc126`, `kdcn26`, `kdxg`, y deja la solicitud en `F` saldo 0 |
 * | Pago `X-D-26` | `KeplerPagoSinkAdapter` (`[PGP.106]`) | + `kdm5`, póliza E, `kdxf`, `kdxg`, `kdc126` |
 *
 * Por eso CB.62.3 («cerrar la lista de tablas con una captura real») **ya está cerrada**: la cierran las tres
 * capturas de PGP, no una foto nueva. El armador de CB.62 se queda con lo que sí es suyo y nadie más sabe: QUÉ días
 * van, con qué cargos, de qué sucursal y de qué día de venta.
 *
 * ── Lo medido de la forma real (ODS, oct–nov 2026, 442 solicitudes de comisión vivas) ───────────────────────────
 *  - **nace en `A`, no en `F`**: 16 solicitudes recientes están en `A` con su saldo entero y 412 ya en `F` con saldo
 *    0 (385). La `F` es donde las DEJA su gasto, no donde nacen. Por eso la solicitud se entrega en `A` y es el
 *    escritor del gasto el que la aplica, igual que en PGP;
 *  - `kdm6`: 1,247 renglones `611-003` con concepto `199`, lado `C`. El concepto `199` resuelve a `611-003` en las
 *    **9 sucursales** (`kdco`), así que la cuenta no se escribe: la pone el catálogo del servidor;
 *  - `c7` «PESOS» (442 de 442) · `c30` «FINANZAS» (390) · `c25` vacío (439: la comisión no trae comprobante) ·
 *    `c12` vacío (442) · `c90` vacío (402).
 */

/** El concepto de Kepler de la comisión bancaria (`kdco.c1`): resuelve a `611-003` en las 9 sucursales. */
export const CONCEPTO_COMISION = CONCEPTO_GASTO_COMISION;

/** `c30` de la solicitud: el área que pide el gasto (390 de 442 lo traen así). */
export const AREA_COMISIONES = 'FINANZAS';

/** `c48` de la solicitud: quién la pide. No es una persona, es el proceso: que se vea en Kepler de dónde salió. */
export const SOLICITA_SUITE = 'SUITE_BANCOS';

/**
 * La marca de la Suite (`c26`) de un día de comisiones, con la MISMA forma que exige el armador de la solicitud
 * (`^SUITE SG-[0-9A-F]{8}$`). Determinista a partir de la llave del día (sucursal · día de venta · acreedor): el
 * mismo día pide siempre la misma marca, y el escritor la busca en el Kepler vivo antes de escribir. Dos días
 * distintos no la comparten (la llave entra entera en el hash).
 */
export function marcaDeComisiones(sucursal: string, diaVenta: string, acreedor: string, origen: OrigenDelDia = 'deposito'): string {
  return `SUITE SG-${createHash('sha256').update(`cb62|${llaveDelGrupo(sucursal, diaVenta, acreedor, origen)}`).digest('hex').slice(0, 8).toUpperCase()}`;
}

/**
 * `[CB.62.46]` **La llave de un GRUPO del día: el origen entra cuando es `terminal`.** Desde `[CB.62.45]` un mismo día
 * puede tener dos grupos de cargos (los que tienen su depósito capturado y los que ubica la terminal), cada uno con su
 * renglón en la bitácora — pero la marca de la solicitud se armaba sólo con sucursal, día y acreedor. Medido en prod el
 * 2026-12-07: en **7 de 7** días con los dos grupos, el grupo `terminal` encontró en Kepler la solicitud del grupo
 * `deposito` (misma marca), le tocó su gasto («ya estaba») e intentó pagar un gasto YA pagado: «la factura debe 0.00»,
 * 6 intentos y declarado — **≈ $1.7 mil** sin escribir, y la pantalla ofreciendo el botón que tampoco podía.
 * ⛔ El grupo `deposito` conserva la llave de siempre: sus solicitudes ya escritas llevan esa marca, y cambiarla haría
 * que el motor no las encontrara y escribiera otra.
 */
export function llaveDelGrupo(sucursal: string, diaVenta: string, acreedor: string, origen: OrigenDelDia = 'deposito'): string {
  const base = `${String(sucursal).trim()}|${String(diaVenta).trim()}|${String(acreedor).trim()}`;
  // `[CB.135]` El complemento lleva su propia llave —y con ella su propia marca—: si compartiera la del grupo
  // `deposito`, el escritor encontraría en Kepler la solicitud ya escrita y la daría por suya («ya estaba»).
  return origen === 'deposito' ? base : `${base}|${origen}`;
}

/** Lo que el día necesita de su cargo para armar el pago. */
export interface PagoDeCargo {
  /** `finance.bank_statement_lines.id`: a qué renglón del banco corresponde (la bitácora y la idempotencia). */
  cargoId: string;
  /** `YYYY-MM-DD`: la fecha del cargo en el banco (`kdm1.c9` del pago). */
  fecha: string;
  importe: number;
  /** `c11` del pago: «COMISIONES» o «IVA», como lo captura Finanzas. */
  referencia: string;
  /** La cuenta del cargo: `finance.bank_accounts.account_label`, que es `kdm1.c45` en Kepler. */
  cuenta: string;
  /** El banco por nombre, para que el escritor del pago resuelva su código de tesorería en `kdb1`. */
  banco: string;
}

/** Las tres entregas de un día, en el orden en que se escriben. El folio de cada paso lo pone C2. */
export interface EntregasDelDia {
  /** La llave del grupo, para el registro y el vale: `<sucursal>|<día de venta>|<acreedor>[|terminal]` (`llaveDelGrupo`). */
  llave: string;
  sucursal: string;
  /**
   * `[CB.62.45]` **De dónde salió el día, y por eso parte de su identidad.** El armador ya separa los
   * grupos por origen (`sucursal|día|acreedor|origen`) porque un día medido y uno derivado afirman cosas
   * distintas; la bitácora no lo sabía y el segundo grupo del mismo día se perdía en silencio.
   */
  origen: OrigenDelDia;
  /** Lo que se le entrega a `KeplerSolicitudGastoSinkAdapter` (le falta sólo `tope_dia`). */
  solicitud: DatosSolicitudKepler;
  /** Lo que el escritor del gasto necesita además del folio de la solicitud que acaba de nacer. */
  gasto: { fecha: string; esperado: { total: number; acreedor: string; fecha: string } };
  /** Un pago por cargo del banco, en el orden del banco. Se aplican todos al gasto. */
  pagos: PagoDeCargo[];
  /** El total con IVA (`c16`) y el IVA (`c14`), al centavo. */
  total: number;
  iva: number;
}

export type ResultadoEntregas = { ok: true; entregas: EntregasDelDia } | { ok: false; motivos: string[] };

const cent = (n: unknown): number => Math.round(Number(n) * 100);
const ddmmaaaa = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** `c11` del pago, como lo captura Finanzas: el IVA aparte de su comisión. */
/**
 * ¿El gasto que ya tiene este cargo es el que NOSOTROS escribimos? La propuesta publica el folio como
 * «gasto 0000116», así que se compara por contenido y no por igualdad exacta.
 * ⛔ Sin `gastoPropio` siempre es `false`: el candado sigue cerrado para todo lo demás.
 */
export function esNuestro(keplerGasto: string | null | undefined, gastoPropio?: string | null): boolean {
  const propio = String(gastoPropio ?? '').trim();
  if (!propio) return false;
  return String(keplerGasto ?? '').includes(propio);
}

/**
 * `[CB.62.25b]` ¿Este cargo es renglón de **la solicitud que el día está continuando**?
 *
 * ⛔⛔ **El defecto que esto cierra vivía en la FRONTERA entre dos piezas.** `[CB.62.25]` levantó el candado de
 * la propuesta (`candadosDelDia`) para que un día con solicitud abierta pudiera escribirse, y `entregasDelDia`
 * tiene **otro candado propio e independiente** —«la comisión X ya es renglón del gasto Y»— que seguía
 * rechazándolo. Medido en prod el 2026-12-04: el motor vio los 16 días, los dio por `lista` y escribió
 * **`0 de 16`**, porque los 16 morían acá, **antes** de llegar al código que sabe adoptarlos.
 *
 * ⭐ Levantar un candado en una pieza no lo levanta en la de al lado, y desde afuera las dos fallas se ven
 * idénticas: «no escribió». Por eso la exención es **explícita y acotada al folio que se continúa**, igual
 * que `esNuestro` lo es al gasto propio: cualquier OTRO documento sigue frenando el día entero.
 */
export function esLaQueSeContinua(keplerGasto: string | null | undefined, continuar?: { folio: string } | null): boolean {
  const folio = String(continuar?.folio ?? '').trim();
  if (!folio) return false;
  return String(keplerGasto ?? '').trim() === `solicitud ${folio}`;
}

export const referenciaDelCargo = (tipo: CargoPropuesta['tipo']): string => (tipo === 'iva' ? 'IVA' : 'COMISIONES');

/**
 * `[CB.62.8]` **El renglón del gasto dice de qué terminal es.** Firmado por Edgar el 2026-12-01.
 *
 * Hasta ahora los renglones salían todos con el mismo texto, «COMISIONES BANCARIAS POR VENTA», porque el escritor
 * de la solicitud copia `kdm6.c9` del catálogo (`kdco.c2`). Un gasto de cuatro comisiones se veía como cuatro
 * renglones idénticos de distinto importe: para saber cuál era cuál había que volver al estado de cuenta.
 *
 * La terminal y la clase de tarjeta **ya se conocen** — el armador las parsea del texto del banco para poder
 * formar el bloque (`cargoDeTarjeta`) — y se tiraban.
 *
 * ⛔ **30 caracteres, medidos, no supuestos.** `kdm6.c9` de Kepler nunca pasa de 30 (máximo observado en 32,120
 * renglones del ODS el 2026-11-30, y «COMISIONES BANCARIAS POR VENTA» son exactamente 30). Que el campo acepte
 * texto libre por renglón también está medido: 924 de 5,225 gastos multirrenglón llevan descripciones distintas
 * entre sus renglones. Si el texto completo no cabe, se suelta la fecha antes que la terminal: identificar el
 * renglón importa más que decir qué día lo cobró el banco (el día de venta ya va en la cabecera).
 */
/** Lo que Kepler pone hoy desde el catálogo: el texto que se conserva cuando no se sabe la terminal. */
export const TEXTO_RENGLON_GENERICO = 'COMISIONES BANCARIAS POR VENTA';

export const LARGO_TEXTO_RENGLON = 30;

/** `CREDITO` · `DEBITO` · `INTER` · `AMEX_NAL` · `AMEX_INTL` · `BTE`, como las nombra el armador. */
export function textoDelRenglon(clase: string | null | undefined, terminal: string | null | undefined, fechaCargo: string): string {
  const c = String(clase ?? '').trim().toUpperCase();
  const t = String(terminal ?? '').trim();
  // Sin terminal no se inventa una: queda el texto de siempre, que es lo que hay hoy.
  if (!t) return TEXTO_RENGLON_GENERICO;
  const dm = /^\d{4}-\d{2}-\d{2}$/.test(fechaCargo) ? `${fechaCargo.slice(8, 10)}/${fechaCargo.slice(5, 7)}` : '';
  const base = `COM ${c || 'TARJETA'} ${t}`.replace(/\s+/g, ' ').trim();
  const conFecha = dm ? `${base} ${dm}` : base;
  if (conFecha.length <= LARGO_TEXTO_RENGLON) return conFecha;
  if (base.length <= LARGO_TEXTO_RENGLON) return base;
  // ⛔ Lo que se recorta es la CLASE, nunca la terminal: una terminal a medias no identifica nada, y el renglón
  // existe para poder decir cuál es. Si ni así cabe (una terminal de más de 26 caracteres, que no existe en la
  // descarga), se recorta el conjunto antes que escribir algo más largo de lo que Kepler guarda.
  const sinClase = `COM ${t}`;
  if (sinClase.length <= LARGO_TEXTO_RENGLON) {
    const espacio = LARGO_TEXTO_RENGLON - sinClase.length - 1;
    return espacio > 0 ? `COM ${(c || 'TARJETA').slice(0, espacio)} ${t}` : sinClase;
  }
  return sinClase.slice(0, LARGO_TEXTO_RENGLON);
}


/**
 * Traduce un día `lista` a sus tres entregas, o dice por qué no. **Fail-closed: un motivo basta.** No repite los
 * candados contra duplicados (`candadosDelDia`, C2 los vuelve a correr sobre lo vivo): aquí se revisa que el día
 * tenga con qué escribirse.
 */
export function entregasDelDia(
  // `[CB.62.45]` `origen` es OBLIGATORIO acá a propósito: era opcional de hecho —el tipo no lo pedía— y
  // así llegaba `undefined` hasta la bitácora sin que nada se quejara. Un dato que forma parte de la
  // identidad del día no puede viajar como extra.
  d: Pick<DiaPropuesta, 'sucursal' | 'dia_venta' | 'acreedor' | 'banco' | 'cargos' | 'origen'> & Partial<Pick<DiaPropuesta, 'continuar'>>,
  p: PlantillaComisiones,
  capturadaEn: { fecha: string; hora: string },
  /**
   * ⭐ El folio del gasto que **nosotros ya escribimos** para este día, cuando se está TERMINANDO un día
   * a medias. Los candados de abajo frenan un cargo que ya es renglón de un gasto —correcto para escribir
   * desde cero— pero en un retome ese gasto es el propio, y frenarlo deja la CxP abierta para siempre.
   * ⛔ Sólo exime a ESE folio: un gasto de Finanzas sigue frenando el día entero.
   */
  gastoPropio?: string | null,
): ResultadoEntregas {
  const motivos: string[] = [];
  if (!/^\d{2}$/.test(String(d.sucursal))) motivos.push(`Sucursal Kepler inválida «${d.sucursal}»`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.dia_venta))) motivos.push(`Día de venta inválido «${d.dia_venta}»`);
  if (p.acreedor !== d.acreedor) motivos.push(`La plantilla es del acreedor ${p.acreedor} y el día es de ${d.acreedor}`);
  if (!/^GB/.test(String(p.acreedor ?? ''))) motivos.push(`El acreedor «${p.acreedor || '(vacío)'}» no es un banco (GB…)`);
  for (const k of ['proyecto', 'departamento'] as const) {
    if (!String(p[k] ?? '').trim()) motivos.push(`La plantilla no trae ${k}: no se copia de otra sucursal`);
  }

  const comisiones = d.cargos.filter((c) => c.tipo === 'comision');
  if (!comisiones.length) motivos.push('El día no tiene comisiones: un IVA solo no hace gasto');
  for (const c of d.cargos) {
    if (!(Number(c.importe) > 0)) motivos.push(`El cargo ${c.id} no tiene importe positivo`);
    if (!String(c.cuenta ?? '').trim()) motivos.push(`El cargo ${c.id} no trae cuenta de tesorería`);
    if (c.kepler_pago) motivos.push(`El cargo ${c.id} ya tiene su pago ${c.kepler_pago} en Kepler`);
    // `[CB.62.25b]` Dos exenciones, las dos acotadas a UN folio: el gasto que escribimos nosotros en un retome,
    // y la solicitud de Finanzas que ese día ya tiene. Cualquier otro documento sigue frenando el día entero.
    // ⭐ `[CB.62.36]`: desde D1/D2 la segunda exención **ya no sirve para adoptarla** —la Suite escribe la
    // suya— sino para que un documento ajeno no mate el día en el armado. El efecto es el mismo: el día pasa.
    if (c.tipo === 'comision' && c.kepler_gasto
        && !esNuestro(c.kepler_gasto, gastoPropio)
        && !esLaQueSeContinua(c.kepler_gasto, d.continuar)) {
      motivos.push(`La comisión ${c.id} ya es renglón del gasto ${c.kepler_gasto}`);
    }
  }
  if (motivos.length) return { ok: false, motivos };

  const base = comisiones.reduce((s, c) => s + cent(c.importe), 0);
  const ivaCent = d.cargos.filter((c) => c.tipo === 'iva').reduce((s, c) => s + cent(c.importe), 0);
  const total = (base + ivaCent) / 100;
  const iva = ivaCent / 100;

  const solicitud: DatosSolicitudKepler = {
    sucursal: d.sucursal,
    acreedor: p.acreedor,
    fechaSolicitud: d.dia_venta,
    fechaPago: d.dia_venta,
    renglones: comisiones.map((c) => {
      // [CB.62.8] La terminal y la clase salen del texto del banco, con el MISMO lector que forma el bloque
      // (`cargoDeTarjeta`): no se re-parsea a mano ni se guarda aparte. Si el texto no se deja leer, el renglón
      // conserva la descripción de siempre en vez de inventar una.
      const t = cargoDeTarjeta({ concepto: c.concepto, entra: 0, sale: Number(c.importe) });
      return {
        concepto: CONCEPTO_COMISION,
        proyecto: p.proyecto,
        departamento: p.departamento,
        importe: cent(c.importe) / 100,
        descripcion: textoDelRenglon(t?.clase, t?.terminal, c.fecha),
      };
    }),
    iva,
    // La comisión no trae comprobante: `c25` queda vacío (439 de 442) y `c11` lleva la referencia que esa
    // sucursal usa con ese banco, copiada de su último gasto (`PlantillaComisiones.referenciaGasto`).
    comprobante: { tipo: 'ticket', folio: p.referenciaGasto, fecha: null, uuid: null },
    // ⛔ Y se DECLARA, porque el armador de la solicitud exige la fecha del documento (DS15) y sin esto
    //    rechazaba el día entero: «Falta la fecha del documento que ampara el gasto». Lo encontró el
    //    canario del 2026-11-26. Medido ese día en el ODS, acreedor GB% desde septiembre: de 690 X-A-15 y
    //    653 X-A-10 de comisiones, CERO llevan renglón AMPARA. La regla DS15 es del flujo con ticket o
    //    CFDI y ahí sigue en pie; acá se declara que no hay papel que fechar.
    sinDocumentoQueAmpare: true,
    comentario: `COMISION TARJETA ${p.sucursalNombre} VTAS ${ddmmaaaa(d.dia_venta)}`,
    solicita: SOLICITA_SUITE,
    formaPago: null,
    // [CB.62.46] la marca es del GRUPO: el de la terminal no puede encontrar la solicitud del grupo del depósito.
    marca: marcaDeComisiones(d.sucursal, d.dia_venta, p.acreedor, d.origen),
    // ⭐ Nace AUTORIZADA, no aplicada: medido en el ODS (16 vivas en `A` con su saldo entero). La deja en `F`
    // con saldo 0 el escritor del gasto, como en PGP.
    estado: 'A',
    capturadaEn,
  };

  return {
    ok: true,
    entregas: {
      llave: llaveDelGrupo(d.sucursal, d.dia_venta, p.acreedor, d.origen),
      sucursal: d.sucursal,
      origen: d.origen,
      solicitud,
      gasto: { fecha: d.dia_venta, esperado: { total, acreedor: p.acreedor, fecha: d.dia_venta } },
      pagos: d.cargos.map((c) => ({
        cargoId: c.id,
        fecha: c.fecha,
        importe: cent(c.importe) / 100,
        referencia: referenciaDelCargo(c.tipo),
        cuenta: c.cuenta,
        banco: String(d.banco ?? ''),
      })),
      total,
      iva,
    },
  };
}
