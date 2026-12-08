import { createHash } from 'node:crypto';
import type { Resolucion } from '@megadulces/platform-core';
import { diaDeVentaDelTexto } from '../bank/comisiones-kepler/comisiones-kepler.armador';
import { movimientosKdc126, type MovimientoCuenta } from '../shared/kepler-contable';

/**
 * `[CC.33]` **Qué escribe un COBRO `U-A-7` en Kepler, decidido sin tocar la base.**
 *
 * Hermano de `ajuste-abono.armador.ts`, y nace igual: la decisión vive aquí, pura y probada sin Postgres; el
 * adaptador sólo ejecuta. Lo que arma salió de **escribir un cobro de verdad** (`CC.25`: `06/U-A-7/0000900`,
 * 2026-11-27) clonando la fila de un cobro real, no de leer un manual.
 *
 * ── Las tres diferencias con el Ajuste Abono, que son las que importan ──────────────────────────────────────────
 *  1. ⭐ **Un cobro lleva PÓLIZA** (`kdc2AAMM`): **cargo a bancos (`102`)** por el total y **un abono a clientes
 *     (`115`) por cada documento que paga**, tipo `I` de ingresos. El Ajuste Abono no tiene ninguna.
 *  2. ⭐ **La fecha es la del DEPÓSITO, no la de hoy.** El complemento de pago declara *cuándo se pagó*; fecharlo
 *     el día de la captura sería declarar mal ante el SAT.
 *  3. ⛔⛔ **La caja (`kdm1.c12`) NO se inventa**: sale del cobro anterior del mismo cliente. Es un código por
 *     sucursal (la 06 usa `30003`/`30004`; la 08, `20003`-`20006`) y si el cliente no tiene uno previo, esto se
 *     **niega** en vez de elegir. Por eso entra como dato, no como constante.
 *
 * ⛔⛔ **Y lo que NO hace, declarado donde se arma: NO TIMBRA.** El complemento lo emite el programa `FE4Cobro` de
 * Kepler llamando al PAC con el CSD (`CC.26`), y escribir las tablas no lo dispara. Un cobro escrito por la Suite
 * nace **sin complemento**, igual que los **6 que el propio Kepler dejó así** el 22 y 23 de septiembre en Canindo
 * (`CC.32`). Quien use esto tiene que cerrar el timbre por el camino de Kepler.
 *
 * ── `[CB.102.1]` El mismo armador, para el cobro de la venta con tarjeta (`U-A-5`) ───────────────────────────────
 * El depósito de terminal se cobra en Kepler con un `U-A-5` («Cobro PUE») al cliente `CONTADO`, aplicado a los cortes
 * de caja `D-23-1` del día (anexo DT §2.1). No se escribe un armador nuevo (ADR-056): éste acepta `tipo: 5`, y lo que
 * cambia está medido sobre los 695 cobros de terminal de noviembre y los 1,974 `U-A-5` del mes:
 *  - **los documentos son cortes** (`D-23-1`) y `kdm5.c14` lleva **la referencia del corte** («Caja k-f»), no la del
 *    cobro (3,826 de 3,826 aplicaciones a cortes);
 *  - **`kdm1.c45` y `kdue.c22` llevan la cuenta de tesorería** de la terminal, y `kdue.c18` la caja: salen del cobro
 *    anterior de la misma terminal (una sola caja y una sola cuenta por terminal, en las 10), no se inventan;
 *  - **`kdm1.c24` dice «VTA DEL dd-mm-aa»** con el día de venta que probó el detector (`[CB.102]`): es lo que `[CB.62]`
 *    lee para fechar la comisión, y el armador lo comprueba con el mismo lector antes de aceptarlo;
 *  - en la póliza, `c7` es la referencia del cobro en **todos** los renglones (1,876 de 1,964 cargos) y `c23` su
 *    primera letra (4,409 de 4,519 renglones `U-A-5`); el `U-A-7` deja `c23` vacío y pone el folio en el `c7` de sus
 *    abonos (1,756 de 1,800);
 *  - **ningún CFDI**: 0 de 695 tienen ficha (`[CB.101.3]`).
 *
 * ── Lo que corrigió, para los DOS tipos ─────────────────────────────────────────────────────────────────────────
 *  - `[CC.37]` **Un abono `115` por documento, no uno por el total.** Medido en noviembre: el multiconjunto de abonos
 *    `115` iguala al de `kdm5.c12` en 1,023 de 1,023 `U-A-7` (405 con varias facturas, ninguno con un solo abono) y en
 *    1,876 de 1,876 `U-A-5`. Y el cargo `102` lleva en `c7` la referencia del cobro (1,023 de 1,023), no la del cobro
 *    plantilla que el escritor clonaba.
 *  - `[CC.36]` **Los movimientos de `kdc126`** que Kepler suma de la póliza: el escritor de `[CC.33]` no los
 *    escribía. La `102` y la `115` van a **los dos juegos** (Σ de la póliza = juego 1 = juego 2 en las 9 sucursales,
 *    noviembre, `U-A-7` incluido).
 *  - `[CB.103]` **El renglón (`c10`) y el importe repetido (`c9`)** de cada renglón de la póliza: los abonos son los
 *    renglones 1…n en el orden de `kdm5` y el cargo el n+1, y `c9 = c5` (100 % de noviembre, los dos tipos). El
 *    escritor de `[CC.33]` clonaba los dos de la plantilla.
 *  Los aplica el escritor (`kepler-cobro-sink.adapter.ts`, `[CB.103]`), ensayado en `ROLLBACK` contra el Kepler vivo.
 *  `KEPLER_COBRO_ESCRITURA` sigue apagado.
 */

/** El capturista con el que la Suite firma en Kepler. El mismo del Ajuste Abono y del pago. */
export const CAPTURISTA_SUITE = 'SUITE';
/** Tipo y serie del cobro en Kepler: `U-A-7` serie 1. */
export const TIPO_COBRO = 7;
export const SERIE_COBRO = 1;
/** `[CB.102.1]` El cobro de la venta con tarjeta: `U-A-5` serie 1, «Cobro PUE». */
export const TIPO_COBRO_TERMINAL = 5;
/** `[CB.102.1]` El corte de caja del POS al que se aplica: `U-D-23` serie 1 (695 de 695 en noviembre). */
export const TIPO_CORTE = 23;
export const SERIE_CORTE = 1;
/** `md.kdm1.c11` es `varchar(20)`. */
export const REFERENCIA_MAX = 20;
/** `kdm1.c43`: `N` normal, `C` cancelado (medido: 870 `N` contra 28 `C` en la 06 desde septiembre). */
export const ESTATUS_NORMAL = 'N';
/** `kdue.c29`: el renglón del cobro es un ABONO en la cartera. */
export const ABONO = 'A';
/** Las dos cuentas de la póliza de un cobro, medidas sobre cobros reales. */
export const CUENTA_BANCOS = '102';
export const CUENTA_CLIENTES = '115';
/** `kdc2AAMM.c8`: `I` de ingresos. */
export const POLIZA_INGRESOS = 'I';
/** El concepto de la póliza va cortito; se mide en el renglón real. */
export const CONCEPTO_MAX = 40;

/**
 * Un documento al que este cobro se aplica: una factura en el `U-A-7`, un corte de caja en el `U-A-5`. `monto` en
 * pesos: lo que se le abona.
 */
export interface FacturaDelCobro {
  tipo: number;
  serie: number;
  folio: string;
  monto: number;
  /** Lo que el documento debe HOY en Kepler, releído por el adaptador. Nunca viene de la pantalla. */
  saldo: number;
  /**
   * `[CB.102.1]` La referencia del corte («Caja 2-314», su `kdm1.c11`), que va a `kdm5.c14`. Obligatoria en el
   * `U-A-5`; en el `U-A-7` no se usa (ahí `c14` es la referencia del cobro).
   */
  referencia?: string;
}

export interface PeticionCobro {
  /** `7` (de omisión) el cobro a cliente; `5` el de la venta con tarjeta (`[CB.102.1]`). */
  tipo?: typeof TIPO_COBRO | typeof TIPO_COBRO_TERMINAL;
  sucursal: string;
  /** `kdud.c2`. En el `U-A-5`, el cliente `CONTADO` del cobro anterior de la terminal. */
  cliente: string;
  /** El nombre del cliente, para el concepto de la póliza. Se lee de `kdud`, no se teclea. */
  nombre: string;
  /** La llave de idempotencia de la Suite, que va a `kdm1.c11`. */
  referencia: string;
  /** ⭐ La fecha del DEPÓSITO (`YYYY-MM-DD`), no la de captura. */
  fecha: string;
  /** `HH:MM` de captura, como lo guarda `kdm1.c69`. */
  hora: string;
  /** El día de captura (`kdm1.c68`), si no es el del depósito. De omisión, la fecha del depósito. */
  capturado?: string;
  /** La caja del cobro anterior del mismo cliente (o terminal). Vacía = el adaptador ya debió negarse. */
  caja: string;
  /**
   * `[CB.102.1]` Sólo `U-A-5`: la cuenta de tesorería de la terminal (`kdm1.c45`, `kdue.c22`), del cobro anterior de
   * la misma terminal. No se inventa.
   */
  cuenta?: string;
  /**
   * `[CB.102.1]` Sólo `U-A-5`: el día de venta (`YYYY-MM-DD`) que probó el detector (`[CB.102]`). Va al concepto
   * («VTA DEL dd-mm-aa»), que es de donde `[CB.62]` fecha la comisión.
   */
  diaVenta?: string;
  facturas: FacturaDelCobro[];
  /**
   * `[CC.35]` Si el cliente tiene una ficha de CFDI previa que clonar. Sin ella no se escribe la quinta
   * tabla: los datos fiscales del receptor (RFC, nombre, régimen) **no se inventan ni se traen de otro
   * cliente**. El adaptador la busca y dice si la hay. En el `U-A-5` no aplica: no deja CFDI.
   */
  hayFichaPrevia?: boolean;
}

/**
 * `[CC.35]` **La quinta tabla: la ficha del CFDI (`kdfe33m1`) tal como Kepler la deja ANTES de timbrar.**
 *
 * Medido el 2026-11-27 sobre las 892 fichas de cobro de la 06:
 *  · `c3` (folio del CFDI) **= `c13`** (folio del cobro) en **892 de 892**: no hay contador aparte.
 *  · `c2` (serie) = sucursal + código de documento (`06UA0701`) en **892 de 892**.
 *  · Sin timbrar, `c4/c5` = **`1/0`** (21 casos). Timbrada, `4/1` (864); `3/0` son 7 (cancelaciones).
 *  · `c15` = `4.0`, la versión que la pantalla de Kepler exige y que a nuestro cobro le faltaba.
 *
 * ⛔⛔ **Lo que queda VACÍO y no se escribe nunca:** los dos sellos, las rutas del `.key` y del `.cer`, la
 * ruta del XML, el **folio fiscal (UUID)**, el sello del SAT y el nombre del programa. Eso lo pone el PAC a
 * través de Kepler. Escribir cualquiera de esos campos sería **falsificar un comprobante fiscal**.
 */
export const CFDI_VERSION = '4.0';
/** `c4`/`c5` de una ficha **creada y sin timbrar**. */
export const CFDI_CREADA = { c4: 1, c5: 0 } as const;
/**
 * Las columnas que el PAC llena al timbrar. Se **vacían** al clonar: si la plantilla venía timbrada, su
 * UUID y sus sellos son de OTRO documento y copiarlos sería inventar un comprobante.
 */
export const CFDI_DEL_PAC = [
  'c46', 'c47', 'c48', 'c49', 'c50', 'c51', 'c52', 'c53', 'c54', 'c55', 'c56', 'c57', 'c58', 'c59',
  'c60', 'c61', 'c62', 'c65', 'c66',
] as const;

/** Un renglón de la póliza. `cuenta` elige cuál de la plantilla se clona. */
export interface RenglonPolizaCobro {
  cuenta: string;
  campos: Record<string, unknown>;
  /**
   * `[CC.37]` Qué va en `c7`: la referencia del cobro (`kdm1.c11`) o el folio que reserva el escritor. El cargo `102`
   * lleva la referencia en los dos tipos; los abonos `115`, el folio en el `U-A-7` y la referencia en el `U-A-5`.
   */
  c7: 'referencia' | 'folio';
}

/** Sólo las columnas DECIDIDAS: las demás salen de la plantilla clonada. */
export interface PlanCobro {
  /** `[CB.102.1]` `U-A-7` o `U-A-5`. */
  tipo: typeof TIPO_COBRO | typeof TIPO_COBRO_TERMINAL;
  kdm1: Record<string, unknown>;
  kdue: Record<string, unknown>;
  kdm5: Record<string, unknown>[];
  /**
   * Un abono `115` por documento (`[CC.37]`) y el cargo `102` por el total, ya cuadrados, **en el orden de los renglones
   * de Kepler** (`c10`: los abonos 1…n, el cargo n+1; `[CB.103]`).
   */
  poliza: RenglonPolizaCobro[];
  /**
   * `[CC.36]` Lo que la póliza suma a `kdc126` (la `102` y la `115`), en las columnas del mes de la fecha y en los dos
   * juegos (`columnasKdc126(mes)`). ⛔ Kepler no tiene disparadores: si el escritor no lo suma, nadie lo hace.
   */
  kdc126: { mes: number; movimientos: MovimientoCuenta[] };
  /**
   * `[CC.35]` La ficha del CFDI, sin timbrar. `vaciar` son las columnas del PAC que se limpian al clonar.
   * ⛔ `null` cuando no se va a escribir (el cliente no tiene una ficha previa que clonar, o es un `U-A-5`).
   */
  cfdi: { campos: Record<string, unknown>; vaciar: readonly string[] } | null;
  /** `kdc2AAMM` de la fecha del depósito: una tabla por mes. */
  tablaPoliza: string;
  total: number;
  facturas: number;
  /** ⛔ Siempre `false`: escribir las tablas no timbra (`CC.26`). Va en el plan para que nadie lo olvide. */
  timbra: false;
}

const r2 = (n: number): number => Math.round(n * 100) / 100;
const ES_FECHA = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const ES_HORA = /^[0-9]{2}:[0-9]{2}$/;

/** `kdc2AAMM` de una fecha `YYYY-MM-DD`: el cobro vive en la póliza de SU mes, no del mes de captura. */
export function tablaDePoliza(fecha: string): string {
  return `kdc2${fecha.slice(2, 4)}${fecha.slice(5, 7)}`;
}

/**
 * `[CB.102.1]` El concepto del `U-A-5` (`kdm1.c24`): «VTA DEL dd-mm-aa». Una forma que las tiendas ya usan y que
 * `diaDeVentaDelTexto` de `[CB.62]` lee; uniforme, con el día que probó el detector.
 */
export function conceptoDeTerminal(diaVenta: string): string {
  return `VTA DEL ${diaVenta.slice(8, 10)}-${diaVenta.slice(5, 7)}-${diaVenta.slice(2, 4)}`;
}

/**
 * `[CB.103]` La referencia del `U-A-5` que escribe la Suite (`kdm1.c11`, 20 caracteres): sale del renglón del banco, no
 * del reloj, para que un reintento encuentre lo ya escrito. `SUITE-DT-` + 11 hexadecimales de su huella: 44 bits, sin
 * choque práctico entre los ~9 mil depósitos de terminal de un año. ⚠️ Si el banco se vuelve a descargar con otro id,
 * la referencia cambia: por eso el escritor tiene además el candado por importe y fecha (`[CB.102.2]`), que también ve
 * los cobros de la Suite.
 */
export function referenciaDeCobroTerminal(depositoId: string): string {
  return `SUITE-DT-${createHash('sha1').update(String(depositoId)).digest('hex').slice(0, 11)}`;
}

/**
 * Arma el cobro, o dice por qué no. ⛔ Cada negativa de abajo es una que ya costó algo: la referencia que no cabe,
 * la factura que se cobraría de más, la caja que no se puede adivinar.
 */
export function armarCobro(p: PeticionCobro): Resolucion<PlanCobro> {
  const tipo = p.tipo ?? TIPO_COBRO;
  if (tipo !== TIPO_COBRO && tipo !== TIPO_COBRO_TERMINAL) {
    return { ok: false, motivo: `El cobro U-A-${tipo} no se sabe armar: sólo U-A-${TIPO_COBRO} y U-A-${TIPO_COBRO_TERMINAL}.` };
  }
  const terminal = tipo === TIPO_COBRO_TERMINAL;
  const ref = (p.referencia ?? '').trim();
  if (!ref) return { ok: false, motivo: 'El cobro necesita una referencia: es su llave de idempotencia en Kepler.' };
  if (ref.length > REFERENCIA_MAX) {
    return { ok: false, motivo: `La referencia ${ref} tiene ${ref.length} caracteres y kdm1.c11 admite ${REFERENCIA_MAX}.` };
  }
  if (!ES_FECHA.test(p.fecha ?? '')) {
    return { ok: false, motivo: `La fecha del depósito ${p.fecha} no es YYYY-MM-DD: el complemento declara cuándo se pagó.` };
  }
  if (!ES_HORA.test(p.hora ?? '')) return { ok: false, motivo: `La hora ${p.hora} no es HH:MM.` };
  const capturado = p.capturado ?? p.fecha;
  if (!ES_FECHA.test(capturado)) return { ok: false, motivo: `El día de captura ${p.capturado} no es YYYY-MM-DD.` };
  // `[CB.103]` `kdc126` acumula el año EN CURSO: un cobro de otro año movería las columnas del mes equivocado.
  if (capturado.slice(0, 4) !== p.fecha.slice(0, 4)) {
    return {
      ok: false,
      motivo: `El cobro es del ${p.fecha} y se captura en ${capturado.slice(0, 4)}: kdc126 acumula sólo el año en curso, y un cobro de otro año no se escribe desde aquí.`,
    };
  }
  const caja = (p.caja ?? '').trim();
  if (!caja) {
    return { ok: false, motivo: `No se sabe por qué caja entra el cobro del cliente ${p.cliente}: sin un cobro anterior suyo no se inventa.` };
  }
  const cliente = (p.cliente ?? '').trim();
  if (!cliente) return { ok: false, motivo: 'El cobro necesita el cliente.' };

  // ── `[CB.102.1]` Lo que sólo pide el U-A-5 ───────────────────────────────────────────────────────────────
  const cuenta = (p.cuenta ?? '').trim();
  let concepto24 = '';
  if (terminal) {
    if (!cuenta) {
      return { ok: false, motivo: 'No se sabe a qué cuenta de tesorería entra el depósito de terminal: sin el cobro anterior de la terminal no se inventa.' };
    }
    if (!ES_FECHA.test(p.diaVenta ?? '')) {
      return { ok: false, motivo: `El día de venta ${p.diaVenta} no es YYYY-MM-DD: sin él, el cobro no dice de qué día es la venta.` };
    }
    concepto24 = conceptoDeTerminal(p.diaVenta as string);
    // ⛔ La frontera con `[CB.62]`: lo que escribimos lo tiene que leer la comisión, con SU lector y SU ventana.
    if (diaDeVentaDelTexto(concepto24, p.fecha) !== p.diaVenta) {
      return {
        ok: false,
        motivo: `El día de venta ${p.diaVenta} no cabe en la ventana de 1 a 7 días antes del depósito del ${p.fecha}: la comisión no lo leería.`,
      };
    }
    if (p.hayFichaPrevia) {
      return { ok: false, motivo: 'Un cobro de terminal (U-A-5) no lleva CFDI: 0 de 695 tienen ficha. No se clona una.' };
    }
  }

  const fs = p.facturas ?? [];
  if (!fs.length) return { ok: false, motivo: 'Un cobro se aplica a por lo menos una factura.' };
  const vistas = new Set<string>();
  for (const f of fs) {
    const id = `${f.tipo}-${f.serie}-${f.folio}`;
    if (vistas.has(id)) return { ok: false, motivo: `La factura ${id} viene dos veces: se le abonaría doble.` };
    vistas.add(id);
    if (terminal) {
      if (Number(f.tipo) !== TIPO_CORTE || Number(f.serie) !== SERIE_CORTE) {
        return { ok: false, motivo: `Un cobro de terminal se aplica a cortes D-${TIPO_CORTE}-${SERIE_CORTE}, no al documento ${id}.` };
      }
      const rc = (f.referencia ?? '').trim();
      if (!rc) return { ok: false, motivo: `El corte ${id} no trae su referencia («Caja k-f»): kdm5.c14 la lleva.` };
      if (rc.length > REFERENCIA_MAX) {
        return { ok: false, motivo: `La referencia del corte ${id} tiene ${rc.length} caracteres y kdm5.c14 admite ${REFERENCIA_MAX}.` };
      }
    }
    if (!Number.isFinite(f.monto) || f.monto <= 0) {
      return { ok: false, motivo: `A la factura ${id} se le aplicaría ${f.monto}: un abono es mayor que cero.` };
    }
    // ⛔ El control que impide cobrar de más: nunca se abona arriba de lo que la factura debe HOY.
    if (!Number.isFinite(f.saldo) || r2(f.monto) > r2(f.saldo) + 0.005) {
      return {
        ok: false,
        motivo: `La factura ${id} debe ${Number(f.saldo).toFixed(2)} y se le aplicarían ${f.monto.toFixed(2)}: un cobro no deja saldo a favor.`,
      };
    }
  }

  const total = r2(fs.reduce((s, f) => s + Number(f.monto), 0));
  if (total <= 0) return { ok: false, motivo: 'El cobro suma cero.' };
  const concepto = (p.nombre ?? '').trim().slice(0, CONCEPTO_MAX);
  // `[CB.102.1]` En el U-A-5, `c23` de cada renglón es la primera letra de su `c7` (4,409 de 4,519); el U-A-7 lo deja
  // como venga de su plantilla (vacío en 2,855 de 2,855).
  const c23 = terminal ? { c23: ref.slice(0, 1) } : {};

  // ⭐ Cuadra por construcción: cada documento a clientes con lo que se le aplica (`[CC.37]`) y el total a bancos.
  // `[CB.103]` En el orden y con la numeración de Kepler: los abonos `115` son los renglones 1…n, en el orden de
  // `kdm5` (el renglón k es la aplicación k), y el cargo `102` el último (n+1) — 100 % de los cobros de noviembre,
  // `U-A-5` y `U-A-7`. Y `c9` repite el importe de `c5` (4,519 de 4,519 renglones `U-A-5`; 2,855 de 2,855 `U-A-7`):
  // clonado sin fijarlo, cada renglón llevaría el importe del renglón plantilla.
  const poliza: RenglonPolizaCobro[] = [
    ...fs.map((f, i): RenglonPolizaCobro => ({
      cuenta: CUENTA_CLIENTES,
      campos: { c5: r2(f.monto), c9: r2(f.monto), c4: 'A', c6: concepto, c10: i + 1, ...c23 },
      c7: terminal ? 'referencia' : 'folio',
    })),
    { cuenta: CUENTA_BANCOS, campos: { c5: total, c9: total, c4: 'C', c6: concepto, c10: fs.length + 1, ...c23 }, c7: 'referencia' },
  ];
  const kdc126 = {
    mes: Number(p.fecha.slice(5, 7)),
    movimientos: movimientosKdc126({
      tipo: POLIZA_INGRESOS, fecha: p.fecha,
      renglones: poliza.map((r) => ({ c3: r.cuenta, c4: String(r.campos['c4']), c5: Number(r.campos['c5']) })),
    }),
  };

  return {
    ok: true,
    valor: {
      tipo,
      kdm1: {
        c9: p.fecha, c68: capturado, c69: p.hora, c10: cliente, c11: ref,
        c12: caja, c16: total, c42: total, c43: ESTATUS_NORMAL, c67: CAPTURISTA_SUITE,
        ...(terminal ? { c24: concepto24, c45: cuenta } : {}),
      },
      kdue: {
        c2: cliente, c7: p.fecha, c11: total, c16: ref, c17: total, c29: ABONO,
        ...(terminal ? { c18: caja, c22: cuenta } : {}),
      },
      kdm5: fs.map((f, i) => ({
        c7: i + 1, c9: f.tipo, c10: f.serie, c11: f.folio, c12: r2(f.monto), c13: r2(f.monto),
        c14: terminal ? (f.referencia ?? '').trim() : ref,
      })),
      poliza,
      kdc126,
      // `[CC.35]` La ficha del CFDI, en el estado «creada, sin timbrar». Sólo si hay una previa del MISMO
      // cliente que clonar: los datos fiscales del receptor no se inventan.
      cfdi: p.hayFichaPrevia && !terminal
        ? {
            campos: {
              c3: '', c13: '', c6: p.fecha, c7: `${p.fecha}T${p.hora}:00`,
              c15: CFDI_VERSION, ...CFDI_CREADA,
            },
            vaciar: CFDI_DEL_PAC,
          }
        : null,
      tablaPoliza: tablaDePoliza(p.fecha),
      total,
      facturas: fs.length,
      timbra: false,
    },
  };
}
