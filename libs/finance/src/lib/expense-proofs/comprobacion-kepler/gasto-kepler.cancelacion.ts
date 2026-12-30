import {
  CAPTURISTA_SUITE, columnaCargoKdxg, columnaCargoSinIvaKdxg, columnasKdc126, movimientosKdc126, movimientosKdcn26,
  tablaCentrosDe, tablaCuentasDe, tablaPolizaDelMes, type PolizaKepler,
} from '@megadulces/platform-core';

import { polizaCuadra } from '../../shared/gasto-kepler.armador';
import { esMarcaDeLaSuite, sentenciasCancelacionSolicitud, type SentenciaKepler } from '../solicitud-kepler/solicitud-kepler.cancelacion';

/**
 * `[PGP.265]` R1 C1 — **Cancelar desde la Suite el gasto `X-A-10` que escribió la Suite, igual que lo cancela Kepler, y
 * después su solicitud.** Hermano de la F3 (`solicitud-kepler.cancelacion.ts`): la REGLA y las SENTENCIAS son puras y se
 * prueban solas; el adaptador (C2) lee lo vivo con `FOR UPDATE` y corre todo en UNA transacción.
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_CANCELACION_DE_GASTO.md` §5, «El plan de R1». Decisiones firmadas por
 * Edgar: F y D1–D7 el 2026-12-22; D8 y D8b el 2026-12-23.
 *
 * ── Lo medido (R0, Edgar, `X-A-10` `0010428` de la 00 cancelado a mano el 2026-12-22; anexo §3, puntos 9 y 10) ──────
 *  · El gasto (`kdm1`): `c43` N → C · `c16` y `c42` → 0 · `c67`/`c68`/`c69` quién y cuándo. Nada más.
 *  · Sus renglones (`kdm6`): se BORRAN.
 *  · La cuenta por pagar (`kdxe`): la fila queda, con `c11`, `c17` y `c20` en 0. `kdxf` no cambia.
 *  · La póliza NO se borra: sus renglones quedan con `c5` y `c9` en 0, `c6 = 'BAJA - XA10001-<folio>'` y `c19` vacío.
 *  · `kdc126`, `kdcn26` y `kdxg` restan exactamente lo que el gasto les sumó (las mismas celdas que G.7). En `kdxg`,
 *    Kepler resta además los cargos SIN IVA del mes (`c10 + mes`), que el escritor de la Suite nunca sumó (`AUD-DAT.48`):
 *    por D8, aquí se restan sólo si este gasto los sumó.
 *  · El contador (`sqliov`) no se mueve.
 *  · La solicitud revive (GOTCHAS §94.2: de `F` a `A` con su saldo) y después se cancela con la F3 tal cual (D1).
 *
 * ── Lo que se niega a hacer (fail-closed: un motivo basta) ────────────────────────────────────────────────────────────
 *  · Un gasto que no escribió la Suite, o que no es el que guarda el vale (D3).
 *  · Uno de un mes anterior: no se midió qué hace Kepler con la póliza de otro mes (D3).
 *  · Uno con cualquier pago: abono en la CxP, aplicación en `kdxf`, Caja General, transferencia, Calendario o anticipo (D4).
 *  · Que lo autorice el dueño del vale (D2).
 *  · Una póliza que no cuadra contra el total, o una solicitud que no quedó como la dejó G.7.
 */

const LLAVE_XA10 = `c2 = 'X' AND c3 = 'A' AND c4 = 10 AND c5 = 1`;
const LLAVE_XA15 = `c2 = 'X' AND c3 = 'A' AND c4 = 15 AND c5 = 1`;
const TABLA_POLIZA = /^kdc2(\d{2})(\d{2})$/;
const SUCURSAL = /^\d{2}$/;
const FOLIO = /^\d{7}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;

const txt = (v: unknown): string => String(v ?? '').trim();
const cent = (v: unknown): number => Math.round(Number(v) * 100);
const pesos = (c: number): string => (c / 100).toFixed(2);
/** `10428` o ` 0010428 ` → `0010428`; vacío si no es un folio. */
const folio7 = (v: unknown): string => {
  const s = txt(v);
  return /^\d{1,7}$/.test(s) ? s.padStart(7, '0') : '';
};

/** El texto que Kepler deja en los renglones de la póliza de un gasto cancelado (medido en R0 y en el ODS, 23-dic). */
export function textoBajaPoliza(folio: string): string {
  return `BAJA - XA10001-${folio}`;
}

/** Un renglón de la póliza del gasto, tal como se lee del Kepler vivo (`kdc2AAMM`). */
export interface RenglonPolizaLeido {
  /** La fecha de la póliza, `YYYY-MM-DD`. */
  c2: string;
  /** Cuenta, naturaleza (`C`/`A`) e importe. */
  c3: string;
  c4: string;
  c5: string | number;
  /** Departamento, concepto y proyecto: las celdas de `kdcn26`. */
  c13?: string | null;
  c20?: string | null;
  c21?: string | null;
}

/** Lo que se lee del Kepler vivo, con candado, y lo que la Suite sabe, antes de decidir. */
export interface EntradaCancelacionGasto {
  sucursal: string;
  /** Hoy, `YYYY-MM-DD`, hora de México (D3: sólo del mes en curso). */
  hoy: string;
  /** Lo que guarda el vale del gasto que escribió la Suite (G.7). */
  vale: {
    /** El folio del `X-A-10`. Sin él, la Suite no escribió ese gasto. */
    folio: string | null;
    /** El folio de la `X-A-15`. */
    solicitud: string | null;
    tablaPoliza: string | null;
    poliza: number | null;
    /** `kepler_request_mark`, si la solicitud la escribió la Suite. */
    marca: string | null;
    /** Quién es el dueño del vale (D2). */
    dueno: string | null;
  };
  /** Quién autoriza la cancelación (D2). */
  autoriza: string | null;
  /** Cuántos `X-A-10` hay con ese folio en la sucursal. */
  coincidencias: number;
  gasto: {
    folio: string;
    estado: string;
    /** `c67`: quién lo capturó. La Suite escribe `SUITE`. */
    capturista: string;
    /** `c36`, `c37`, `c38`: el documento de origen. G.7 escribe `A`, `15`, `1`. */
    origen: string;
    /** `c39`: el folio de la solicitud de origen. */
    solicitud: string;
    /** `c10`. */
    acreedor: string;
    /** `c16` y `c42`, como texto exacto. */
    total: string;
    saldo: string;
    /** `c9`, `YYYY-MM-DD`. */
    fecha: string;
    /** Cuántos renglones (`kdm6`) se leyeron. */
    renglones: number;
  } | null;
  /** Las filas de `kdxe` de ese gasto (debe ser una). */
  cargos: ReadonlyArray<{ c11: string | number; c13: string | number; c17: string | number; c20: string | number }>;
  /** Cuántas aplicaciones (`kdxf`) tiene el gasto. */
  aplicaciones: number;
  /** D4: lo que la Suite encontró pagado o reservado contra este gasto, en llano. Vacío = nada. */
  pagosEnLaSuite: readonly string[];
  /** Los renglones de la póliza del vale (`c1` = su número, `c15`–`c19` = este gasto). */
  poliza: ReadonlyArray<RenglonPolizaLeido>;
  solicitud: { folio: string; estado: string; total: string; saldo: string; marca: string } | null;
  /** Los otros `X-A-10` vivos de esa solicitud (sin contar éste). */
  otrosGastosVivos: readonly string[];
  /** Cuántas filas propias tiene el acreedor en `kdxg`. */
  filasAcreedor: number;
  /** D8: lo que el vale dice que este gasto sumó a los cargos sin IVA del acreedor. `null` o ausente = no los sumó. */
  sinIva?: number | null;
}

export type DecisionCancelacionGasto = { ok: true } | { ok: false; motivo: string; yaCancelado?: boolean };

const ESTADO_GASTO: Record<string, string> = { N: 'vivo', C: 'cancelado', F: 'aplicado' };

/** ¿Se puede cancelar desde la Suite? Niega por defecto: cada candado tiene que pasar. */
export function decidirCancelacionGasto(e: EntradaCancelacionGasto): DecisionCancelacionGasto {
  const no = (motivo: string): DecisionCancelacionGasto => ({ ok: false, motivo });
  const folio = folio7(e.vale?.folio);
  // D3: sin folio en el vale, la Suite no escribió ese gasto: se cancela en Kepler, como hoy.
  if (!folio) return no('El vale no guarda el folio de un gasto escrito por la Suite: ese gasto se cancela en Kepler');
  const g = e.gasto;
  if (!g || e.coincidencias === 0) return no(`Kepler no tiene el gasto X-A-10 ${folio} en la sucursal ${e.sucursal}`);
  if (e.coincidencias > 1) return no(`Kepler tiene ${e.coincidencias} gastos con el folio ${folio} en la sucursal: no se sabe cuál cancelar`);
  if (txt(g.estado) === 'C') return { ok: false, motivo: `El gasto ${folio} ya está cancelado en Kepler`, yaCancelado: true };

  // D2: quien tiene el permiso, nunca sobre su propio gasto.
  const autoriza = txt(e.autoriza);
  const dueno = txt(e.vale.dueno);
  if (!autoriza || !dueno) return no('No se sabe quién autoriza o de quién es el vale: no se cancela a ciegas');
  if (autoriza === dueno) return no('Nadie autoriza la cancelación de su propio gasto: la autoriza otra persona con el permiso (D2)');

  // D3: el que escribió la Suite y el que guarda este vale.
  if (folio7(g.folio) !== folio) return no(`Kepler devolvió el gasto ${txt(g.folio)} y el vale guarda el ${folio}`);
  if (txt(g.capturista) !== CAPTURISTA_SUITE) {
    return no(`El gasto ${folio} no lo capturó la Suite (lo tiene «${txt(g.capturista) || 'vacío'}»): se cancela en Kepler`);
  }
  const solicitudVale = folio7(e.vale.solicitud);
  if (txt(g.origen) !== 'A-15-1' || folio7(g.solicitud) !== solicitudVale || !solicitudVale) {
    return no(`El gasto ${folio} no viene de la solicitud ${solicitudVale || '(sin folio)'} del vale: no se cancela un documento ajeno`);
  }
  if (txt(g.estado) !== 'N') {
    return no(`El gasto ${folio} está ${ESTADO_GASTO[txt(g.estado)] ?? `en estado ${txt(g.estado)}`}: sólo se cancela uno vivo`);
  }

  // D3: sólo del mes en curso (no se midió qué hace Kepler con la póliza de un mes anterior).
  if (!FECHA.test(txt(g.fecha)) || !FECHA.test(txt(e.hoy))) return no('Falta la fecha del gasto o la de hoy');
  if (txt(g.fecha).slice(0, 7) !== txt(e.hoy).slice(0, 7)) {
    return no(`El gasto ${folio} es de ${txt(g.fecha).slice(0, 7)} y sólo se cancelan desde la Suite los del mes en curso: se cancela en Kepler`);
  }
  if (txt(e.vale.tablaPoliza) !== tablaPolizaDelMes(txt(g.fecha))) {
    return no(`La póliza que guarda el vale (${txt(e.vale.tablaPoliza) || 'ninguna'}) no es la del mes del gasto`);
  }

  // D4: ningún pago, de ninguna clase.
  if (e.pagosEnLaSuite?.length) return no(`El gasto ${folio} ya tiene un pago en la Suite (${e.pagosEnLaSuite.join(' · ')}): no se cancela`);
  const total = cent(g.total);
  if (!(total > 0)) return no(`El gasto ${folio} no tiene total en Kepler («${txt(g.total)}»)`);
  if (cent(g.saldo) !== total) return no(`El gasto ${folio} tiene saldo ${pesos(cent(g.saldo))} de ${pesos(total)}: ya tiene un pago aplicado`);
  if (e.cargos?.length !== 1) return no(`El gasto ${folio} trae ${e.cargos?.length ?? 0} cuentas por pagar en Kepler: se esperaba una`);
  const k = e.cargos[0];
  if (cent(k.c11) !== total || cent(k.c17) !== total || cent(k.c20) !== total) {
    return no(`La cuenta por pagar del gasto ${folio} no está entera (cargo ${pesos(cent(k.c11))}, saldo ${pesos(cent(k.c20))}): ya tiene un pago aplicado`);
  }
  // D8: se resta lo que el gasto sumó. Si el vale y la cuenta por pagar no dicen lo mismo, alguien tocó uno de los dos.
  if (e.sinIva !== null && e.sinIva !== undefined && cent(e.sinIva) !== cent(k.c11) - cent(k.c13)) {
    return no(`El vale dice que el gasto ${folio} sumó ${pesos(cent(e.sinIva))} sin IVA y su cuenta por pagar dice ${pesos(cent(k.c11) - cent(k.c13))}: no se cancela a ciegas`);
  }
  if (e.aplicaciones !== 0) return no(`El gasto ${folio} tiene ${e.aplicaciones} pago(s) aplicado(s) en Kepler: no se cancela`);

  // La póliza: la del vale, entera y cuadrada.
  if (!Number.isInteger(e.vale.poliza) || Number(e.vale.poliza) <= 0) return no('El vale no guarda el número de la póliza del gasto');
  if (!e.poliza?.length) return no(`Kepler no tiene la póliza D ${e.vale.poliza} del gasto ${folio} en ${txt(e.vale.tablaPoliza)}`);
  if (e.poliza.some((r) => txt(r.c2).slice(0, 10) !== txt(g.fecha))) return no(`La póliza del gasto ${folio} no tiene la fecha del gasto`);
  if (!polizaCuadra(polizaLeida(e.poliza, txt(g.fecha)), total / 100)) {
    return no(`La póliza del gasto ${folio} no cuadra contra su total (${pesos(total)}): alguien la tocó en Kepler`);
  }

  // La solicitud: como la dejó G.7 (aplicada, sin saldo, con el mismo total) y sin otro gasto vivo.
  const s = e.solicitud;
  if (!s || folio7(s.folio) !== solicitudVale) return no(`Kepler no tiene la solicitud ${solicitudVale} del gasto`);
  if (txt(s.estado) !== 'F' || cent(s.saldo) !== 0) {
    return no(`La solicitud ${solicitudVale} no está aplicada sin saldo (estado ${txt(s.estado) || 'vacío'}, saldo ${pesos(cent(s.saldo))})`);
  }
  if (cent(s.total) !== total) return no(`La solicitud ${solicitudVale} es de ${pesos(cent(s.total))} y el gasto de ${pesos(total)}`);
  if (esMarcaDeLaSuite(s.marca) && txt(s.marca) !== txt(e.vale.marca)) {
    return no(`La solicitud ${solicitudVale} lleva la marca de otro vale (${txt(s.marca)}): no se cancela un documento ajeno`);
  }
  if (e.otrosGastosVivos?.length) return no(`La solicitud ${solicitudVale} tiene otro gasto vivo (${e.otrosGastosVivos.slice(0, 3).join(', ')})`);

  if (e.filasAcreedor !== 1) return no(`El acreedor ${txt(g.acreedor)} trae ${e.filasAcreedor} filas de acumulado (kdxg) en la sucursal: se esperaba una`);
  if (!Number.isInteger(g.renglones) || g.renglones < 1) return no(`El gasto ${folio} no trae renglones en Kepler`);
  return { ok: true };
}

/**
 * Los renglones leídos, como la póliza que suma G.7 (mismas funciones: lo que se resta es lo que se sumó). La usa también
 * la revisión del ensayo (`kepler-gasto-cancelacion.revision.ts`), para comprobar que cada acumulado bajó eso.
 */
export function polizaLeida(renglones: ReadonlyArray<RenglonPolizaLeido>, fecha: string): PolizaKepler {
  return {
    tipo: 'D',
    fecha,
    renglones: renglones.map((r) => ({
      c3: txt(r.c3), c4: txt(r.c4), c5: Number(r.c5), c13: txt(r.c13), c20: txt(r.c20), c21: txt(r.c21),
    })),
  };
}

/** Lo que se va a escribir. Lo leído va en cada `WHERE` como candado: si alguien lo tocó, 0 filas y se deshace todo. */
export interface PlanCancelacionGasto {
  sucursal: string;
  folio: string;
  solicitud: string;
  acreedor: string;
  /** `c16` y `c42` del gasto LEÍDOS (texto exacto). Sin pagos, son iguales (D4). */
  total: string;
  saldo: string;
  /** Cuántos renglones (`kdm6`) del gasto se leyeron con candado. */
  renglones: number;
  tablaPoliza: string;
  poliza: number;
  /** Los renglones de la póliza leídos con candado: de ellos sale lo que se resta. */
  polizaLeida: ReadonlyArray<RenglonPolizaLeido>;
  /** Las claves de `kdc3` del servidor (los departamentos padre de `kdcn26`). */
  departamentos: ReadonlySet<string>;
  /**
   * D8: lo que este gasto sumó a los cargos sin IVA del acreedor (`kdxe.c11 − c13`). `null` = no los sumó (todo gasto
   * escrito antes del arreglo de D8): entonces no se restan.
   */
  sinIva: number | null;
  /** La F3: la marca de la solicitud (o `null` si se capturó en Kepler: el candado es el total) y sus renglones. */
  solicitudCancelacion: { marca: string | null; renglones: number };
  /** `c67`, `c68` (`YYYY-MM-DD`) y `c69` (`HH:MM`), hora de México. */
  capturista: string;
  fecha: string;
  hora: string;
}

/** Las 9 escrituras del plan de R1, en su orden. Revalida el plan: un plan mal armado no llega a SQL. */
export function sentenciasCancelacionGasto(p: PlanCancelacionGasto): SentenciaKepler[] {
  const mal = (que: string): never => { throw new Error(`[PGP.265] ${que}: la regla debió rechazarlo antes`); };
  if (!SUCURSAL.test(txt(p.sucursal))) mal(`sucursal inválida «${p.sucursal}»`);
  if (!FOLIO.test(p.folio) || !FOLIO.test(p.solicitud)) mal(`folio inválido (gasto «${p.folio}», solicitud «${p.solicitud}»)`);
  if (!txt(p.acreedor)) mal('sin acreedor');
  const t = TABLA_POLIZA.exec(p.tablaPoliza ?? '');
  if (!t) return mal(`tabla de pólizas inválida «${p.tablaPoliza}»`);
  const mes = Number(t[2]);
  if (mes < 1 || mes > 12) mal(`mes inválido en ${p.tablaPoliza}`);
  if (!Number.isInteger(p.poliza) || p.poliza <= 0) mal(`número de póliza inválido (${p.poliza})`);
  if (!Number.isInteger(p.renglones) || p.renglones < 1) mal(`renglones del gasto inválidos (${p.renglones})`);
  const total = cent(p.total);
  if (!(total > 0)) mal(`total inválido «${p.total}»`);
  if (cent(p.saldo) !== total) mal(`el saldo (${p.saldo}) no es el total (${p.total}): tiene un pago`);
  if (!p.polizaLeida?.length) mal('sin renglones de póliza');
  const poliza = polizaLeida(p.polizaLeida, `20${t[1]}-${t[2]}-01`);
  if (!polizaCuadra(poliza, total / 100)) mal('la póliza leída no cuadra contra el total');
  const sinIva = p.sinIva === null ? null : cent(p.sinIva);
  if (sinIva !== null && !(sinIva > 0 && sinIva <= total)) mal(`el subtotal sin IVA (${p.sinIva}) no cabe en el total (${p.total})`);
  if (!txt(p.capturista) || !FECHA.test(p.fecha ?? '') || !HORA.test(p.hora ?? '')) mal('falta quién y cuándo cancela');

  const suc = txt(p.sucursal);
  const acreedor = txt(p.acreedor);
  const totalTexto = txt(p.total);
  const s: SentenciaKepler[] = [];

  // 1 · El gasto: C, total y saldo en 0, quién y cuándo (R0). El WHERE repite todo lo leído.
  s.push({
    que: 'cabecera del gasto',
    sql: `UPDATE md.kdm1 SET c43 = 'C', c16 = 0, c42 = 0, c67 = $6, c68 = $7, c69 = $8
           WHERE c1 = $1 AND ${LLAVE_XA10} AND btrim(c6) = $2 AND btrim(c43) = 'N' AND btrim(c67) = $9
             AND btrim(c36) = 'A' AND c37 = 15 AND c38 = 1 AND btrim(c39) = $3
             AND c16 = $4::numeric AND c42 = $5::numeric`,
    params: [suc, p.folio, p.solicitud, totalTexto, txt(p.saldo), p.capturista, p.fecha, p.hora, CAPTURISTA_SUITE],
    esperadas: 1,
  });
  // 2 · Sus renglones: Kepler los borra. Exactamente los leídos.
  s.push({
    que: 'renglones del gasto',
    sql: `DELETE FROM md.kdm6 WHERE c1 = $1 AND ${LLAVE_XA10} AND btrim(c6) = $2`,
    params: [suc, p.folio],
    esperadas: p.renglones,
  });
  // 3 · La cuenta por pagar: queda en 0. Candado D4: entera (sin abonos) y sin aplicaciones en kdxf.
  s.push({
    que: 'cuenta por pagar del gasto',
    sql: `UPDATE md.kdxe SET c11 = 0, c17 = 0, c20 = 0
           WHERE btrim(c1) = $1 AND btrim(c2) = $3 AND btrim(c3) = 'A' AND c4 = 10 AND c5 = 1 AND btrim(c6) = $2
             AND c11 = $4::numeric AND c17 = $4::numeric AND c20 = $4::numeric
             AND NOT EXISTS (SELECT 1 FROM md.kdxf f
                              WHERE btrim(f.c1) = $1 AND btrim(f.c2) = $3 AND f.c7 = 10 AND f.c8 = 1
                                AND ltrim(btrim(f.c9), '0') = ltrim($2, '0'))`,
    params: [suc, p.folio, acreedor, totalTexto],
    esperadas: 1,
  });
  // 4 · La póliza: no se borra; queda en BAJA y en ceros (R0 y el ODS).
  s.push({
    que: 'póliza del gasto',
    sql: `UPDATE md.${p.tablaPoliza} SET c5 = 0, c9 = 0, c6 = $3, c19 = ''
           WHERE btrim(c8) = 'D' AND c1 = $1 AND btrim(c15) = 'X' AND btrim(c16) = 'A' AND c17 = 10 AND c18 = 1
             AND btrim(c19) = $2`,
    params: [p.poliza, p.folio, textoBajaPoliza(p.folio)],
    esperadas: p.polizaLeida.length,
  });
  // 5 · kdc126: lo que la póliza leída sumó, por cuenta y mayor, en los dos juegos. Ninguna columna queda negativa.
  const tablaCuentas = tablaCuentasDe(p.tablaPoliza);
  const tablaCentros = tablaCentrosDe(p.tablaPoliza);
  const k = columnasKdc126(mes);
  for (const m of movimientosKdc126(poliza)) {
    if (!m.cargo && !m.abono) continue;
    s.push({
      que: `acumulado de la cuenta ${m.cuenta} (${tablaCuentas})`,
      sql: `UPDATE md.${tablaCuentas} SET ${k.cargo[0]} = ${k.cargo[0]} - $1, ${k.cargo[1]} = ${k.cargo[1]} - $1,
                                ${k.abono[0]} = ${k.abono[0]} - $2, ${k.abono[1]} = ${k.abono[1]} - $2
             WHERE btrim(c1) = $3 AND ${k.cargo[0]} >= $1 AND ${k.cargo[1]} >= $1 AND ${k.abono[0]} >= $2 AND ${k.abono[1]} >= $2`,
      params: [m.cargo, m.abono, m.cuenta],
      esperadas: 1,
    });
  }
  // 6 · kdcn26: lo que la póliza leída movió en cada celda (con las del concepto vacío, que van con el signo contrario).
  for (const m of movimientosKdcn26(poliza, p.departamentos ?? new Set())) {
    if (!m.importe) continue;
    s.push({
      que: `ejercido ${m.concepto || '(sin concepto)'}/${m.departamento || '(sin departamento)'}/${m.proyecto || '(sin proyecto)'} (${tablaCentros})`,
      sql: `UPDATE md.${tablaCentros} SET c7 = c7 - $1 WHERE btrim(c1) = $2 AND btrim(c2) = $3 AND btrim(c3) = $4 AND btrim(c4) = $5`,
      params: [m.importe, m.concepto, m.departamento, m.proyecto, m.periodo],
      esperadas: 1,
    });
  }
  // 7 · kdxg: el cargo del mes; y el cargo sin IVA, sólo si este gasto lo sumó (D8). Ninguna queda negativa.
  const cc = columnaCargoKdxg(mes);
  const cs = columnaCargoSinIvaKdxg(mes);
  s.push({
    que: `acumulado del acreedor ${acreedor} (kdxg)`,
    sql: sinIva === null
      ? `UPDATE md.kdxg SET ${cc} = ${cc} - $1
           WHERE btrim(c1) = 'PESOS' AND btrim(c2) = $2 AND btrim(c3) = $3 AND ${cc} >= $1`
      : `UPDATE md.kdxg SET ${cc} = ${cc} - $1, ${cs} = ${cs} - $4
           WHERE btrim(c1) = 'PESOS' AND btrim(c2) = $2 AND btrim(c3) = $3 AND ${cc} >= $1 AND ${cs} >= $4`,
    params: sinIva === null ? [total / 100, suc, acreedor] : [total / 100, suc, acreedor, sinIva / 100],
    esperadas: 1,
  });
  // 8 · La solicitud revive como en Kepler (GOTCHAS §94.2): de F a A con su saldo. Lo inverso de G.7.
  s.push({
    que: 'la solicitud revive (F → A)',
    sql: `UPDATE md.kdm1 SET c42 = $3::numeric, c43 = 'A'
           WHERE c1 = $1 AND ${LLAVE_XA15} AND btrim(c6) = $2 AND btrim(c43) = 'F' AND c42 = 0 AND c16 = $3::numeric`,
    params: [suc, p.solicitud, totalTexto],
    esperadas: 1,
  });
  // 9 · La F3, tal cual: cancela la solicitud (ya en A y sin gasto vivo) y borra sus renglones.
  const marca = p.solicitudCancelacion?.marca ?? null;
  s.push(...sentenciasCancelacionSolicitud({
    sucursal: suc, folio: p.solicitud, estado: 'A', marca, total: marca === null ? totalTexto : null,
    renglones: p.solicitudCancelacion?.renglones ?? Number.NaN, capturista: p.capturista, fecha: p.fecha, hora: p.hora,
  }));
  return s;
}
