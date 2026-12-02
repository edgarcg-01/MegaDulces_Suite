/**
 * `[CB.93]` — **Los traspasos entre cuentas propias que el banco ya movió, y cuáles tiene Kepler.**
 *
 * Plan: [`FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md) §3.
 * Función pura: recibe los renglones de la descarga del banco, las cuentas y los `N-A-26` de Kepler, y devuelve cada
 * traspaso con su estado. No escribe nada: escribir el `N-A-26` es de `[CB.95]`, y sólo sobre lo que esto dice
 * `falta_en_kepler` con evidencia.
 *
 * ── Medido (noviembre de 2026, prod, sólo lectura) ───────────────────────────────────────────────────────────
 * Hoy los teclea a mano una sola persona en Kepler (`N-A-26` «Transferencia bancaria», sucursal `00`), de 3 a 11 días
 * después de que el banco los movió. Kepler no tiene NINGUNO de mayo (el banco movió 106) y le faltan 138 de junio.
 *
 * ── El orden ─────────────────────────────────────────────────────────────────────────────────────────────────
 *  1. **Qué entra.** Un renglón entra si cita una cuenta propia (CLABE o número) o si su concepto dice traspaso
 *     (`pareceTraspaso`). Así entran los SPEI entre bancos (que sólo se reconocen por la CLABE) sin meter los cientos
 *     de depósitos y pagos que coinciden en importe por azar.
 *  2. **Las devoluciones.** Un SPEI que el banco regresó el mismo día a la misma cuenta no es un traspaso: la salida y
 *     su devolución salen del juego, y se dicen.
 *  3. **El pareo** es `emparejarTraspasos` (el único, ADR-056), con la ventana de 1 día.
 *  4. **La liga con Kepler**: mismo origen, mismo destino, mismo importe al centavo y la fecha a ±3 días (Kepler pone la
 *     del banco: 67 de 67 en noviembre). Gana la fecha más cercana; cada documento se usa una vez.
 *
 * ⛔ Un par SIN evidencia (sólo importe y día) no se da por traspaso para escribirlo: se dice `por_confirmar`. El
 *    placebo de noviembre casa 14–23 pares así, por puro azar de los importes redondos.
 */
import { emparejarTraspasos, mismaLlave, type CuentaTraspaso, type PiernaTraspaso, type MotivoSinArmar } from '../../contpaqi/traspasos';
import { bancosCitados, citaCuentaAjena, cuentasCitadas, esDevolucion, etiquetasCitadas, llavesDelRenglon, tipoDeConcepto } from './citas';
import type { IdentidadCuenta } from './citas';
import {
  EVIDENCIA_PARA_ESCRIBIR, alcanzaParaEscribir,
  type Deteccion, type EstadoTraspasoEntreCuentas, type Evidencia, type MotivoSuelta, type PiernaDetectada, type PiernaSuelta,
  type TraspasoDetectado, type TraspasoKepler,
} from '@megadulces/contracts';

// Los tipos del traspaso viven en el contrato (`finance/traspasos-entre-cuentas.contract.ts`): los usa la API y la pantalla.
export { EVIDENCIA_PARA_ESCRIBIR, alcanzaParaEscribir };
export type { Deteccion, EstadoTraspasoEntreCuentas, Evidencia, MotivoSuelta, PiernaDetectada, PiernaSuelta, TraspasoDetectado, TraspasoKepler };

/**
 * Un renglón del banco: de la descarga (`finance.bank_statement_lines`) o, antes de que la cuenta tuviera descarga, del
 * libro de Tesorería (`finance.bank_movements`, el estado mensual).
 */
export interface RenglonBanco {
  id: string;
  cuenta_id: string;
  /** `YYYY-MM-DD`. */
  fecha: string;
  /** `HH:MM` o `null`: sólo algunos bancos la dan. */
  hora: string | null;
  concepto: string | null;
  entra: number;
  sale: number;
  referencia: string | null;
  rastreo: string | null;
  /** La cuenta de la contraparte que da el banco (Santander), o `null`. */
  contraparte: string | null;
  /** `[CB.99]` De dónde salió. Sin el campo, de la descarga. */
  fuente?: 'descarga' | 'libro';
  /**
   * `[CB.99]` Lo que Tesorería dijo del renglón en su libro: la marca `TE`/`TI` (`raw_type`) o la categoría
   * `traspaso_entre_cuentas`. Un renglón del libro así marcado SE DICE traspaso aunque su concepto no lo diga.
   */
  marcado_traspaso?: boolean;
}

/** Una cuenta de banco propia, con lo que hace falta para pararla, citarla y ligarla con Kepler. */
export interface CuentaPropia {
  id: string;
  /** `account_label`: «2169», «854». Es lo que ve la persona. */
  etiqueta: string;
  /** `[CB.99]` El banco (`finance.bank_accounts.bank`: «BBAJIO», «SANTANDER»…): lo que nombra «TRASPASO A BB». */
  banco?: string | null;
  /** `[CB.99]` `contpaqi_cuenta_nombre`, que trae el número completo: «A BB 201» nombra la cuenta que termina en 201. */
  nombre_contpaqi?: string | null;
  /** La clave de tesorería de Kepler (`kdb1.c1`): «2169», «5854». `null` = Kepler no la conoce. */
  clave_kepler: string | null;
  identidad: IdentidadCuenta;
  /** Hasta dónde llega la descarga de esta cuenta (`YYYY-MM-DD`), o `null` si nunca se subió. */
  descarga_desde: string | null;
  descarga_hasta: string | null;
  /**
   * `[CB.99]` Los meses (`YYYY-MM`) que el libro de Tesorería tiene de esta cuenta antes de su descarga. Hay huecos
   * medidos (la 2169 no tiene mayo; la 3660, abril, junio, septiembre y octubre): ahí la Suite no ve la cuenta.
   */
  meses_libro?: readonly string[];
}

/** A cuántos días de la fecha del banco se busca su `N-A-26`. Medido: 67 de 67 caen el mismo día. */
export const DIAS_LIGA_KEPLER = 3;
/** La ventana del pareo: la entrada al día siguiente de la salida (SPEI de la tarde). */
export const VENTANA_PAREO_DIAS = 1;

const cent = (n: number) => Math.round(Number(n || 0) * 100);
const dias = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const minutos = (h: string | null) => (h && /^\d{1,2}:\d{2}/.test(h) ? Number(h.split(':')[0]) * 60 + Number(h.split(':')[1]) : null);
/** ¿La Suite ve esa cuenta ese día? Por su descarga, o por el libro de ese mes. */
const cubre = (c: CuentaPropia | undefined, fecha: string) =>
  !!c && ((!!c.descarga_desde && !!c.descarga_hasta && c.descarga_desde <= fecha && fecha <= c.descarga_hasta)
    || (c.meses_libro ?? []).includes(fecha.slice(0, 7)));
const mediana = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Las devoluciones: cada renglón que entra y dice «devolución» se lleva la salida del mismo importe, de la misma
 * cuenta y del mismo día. Gana la que comparte una llave con la devolución (BBVA devuelve con la referencia de la
 * salida); si ninguna, la más cercana en hora y nunca una posterior. Devuelve los ids de los dos renglones.
 * ⚠️ Medido el 20-nov en BBVA 4176: dos SPEI de $340,000 a la misma cuenta, uno devuelto. Sin la llave, elegir por
 *    orden habría marcado como devuelto el que sí llegó.
 */
export function devolucionesDeSpei(renglones: readonly RenglonBanco[]): Map<string, string> {
  const pareja = new Map<string, string>();
  const salidas = renglones.filter((r) => cent(r.sale) > 0);
  const llaves = (r: RenglonBanco) => llavesDelRenglon([r.concepto, r.referencia, r.rastreo]);
  for (const d of renglones.filter((r) => cent(r.entra) > 0 && esDevolucion(r.concepto))) {
    const md = minutos(d.hora);
    const ld = llaves(d);
    const comparte = (s: RenglonBanco) => (llaves(s).some((x) => ld.some((y) => mismaLlave(x, y))) ? 0 : 1);
    const candidata = salidas
      .filter((s) => !pareja.has(s.id) && s.cuenta_id === d.cuenta_id && s.fecha === d.fecha && cent(s.sale) === cent(d.entra)
        && !(md != null && minutos(s.hora) != null && (minutos(s.hora) as number) > md))
      .sort((a, b) => comparte(a) - comparte(b)
        || Math.abs((minutos(a.hora) ?? 0) - (md ?? 0)) - Math.abs((minutos(b.hora) ?? 0) - (md ?? 0)) || (a.id < b.id ? -1 : 1))[0];
    if (candidata) { pareja.set(candidata.id, d.id); pareja.set(d.id, candidata.id); }
  }
  return pareja;
}

/** El resumen de una detección (o de un recorte de ella: la lectura reporta sólo el rango pedido). */
export function resumir(d: Pick<Deteccion, 'traspasos' | 'sueltas' | 'solo_en_kepler'>, renglonesLeidos: number, piernas: number,
  genericasSinPareja: number): Deteccion {
  const falta = d.traspasos.filter((t) => t.estado === 'falta_en_kepler');
  return {
    ...d,
    resumen: {
      renglones_leidos: renglonesLeidos,
      piernas,
      genericas_sin_pareja: genericasSinPareja,
      traspasos: d.traspasos.length,
      en_kepler: d.traspasos.filter((t) => t.estado === 'en_kepler').length,
      falta_en_kepler: falta.length,
      importe_falta_en_kepler: falta.reduce((s, t) => s + cent(t.importe), 0) / 100,
      por_confirmar: d.traspasos.filter((t) => t.estado === 'por_confirmar').length,
      kepler_con_otra_cuenta: d.traspasos.filter((t) => t.estado === 'kepler_con_otra_cuenta').length,
      sueltas: d.sueltas.filter((s) => s.motivo !== 'devuelta').length,
      devueltas: d.sueltas.filter((s) => s.motivo === 'devuelta').length,
      solo_en_kepler: d.solo_en_kepler.length,
      atraso_mediano: mediana(d.traspasos.map((t) => t.kepler?.dias_de_atraso).filter((x): x is number => x != null)),
    },
  };
}

export function detectarTraspasos(renglones: readonly RenglonBanco[], cuentas: readonly CuentaPropia[],
  kepler: readonly TraspasoKepler[]): Deteccion {
  const porId = new Map(cuentas.map((c) => [c.id, c]));
  const identidades = cuentas.map((c) => c.identidad);
  /** La cuenta por su clave de tesorería de Kepler (`kdb1.c1`). */
  const porClaveK = new Map(cuentas.filter((c) => c.clave_kepler).map((c) => [c.clave_kepler as string, c]));
  const devueltas = devolucionesDeSpei(renglones);
  const sueltas: PiernaSuelta[] = [];
  const piernas: PiernaTraspaso[] = [];
  const renglon = new Map(renglones.map((r) => [r.id, r]));
  const citasDe = new Map<string, string[]>();
  /** Los que entraron sólo por la forma genérica del banco: si quedan solos y Kepler no los explica, no se reportan. */
  const genericos = new Set<string>();
  let genericasSinPareja = 0;

  // Las cuentas como las conoce el emparejador: `contpaqi` es la propia cuenta (dos destinos distintos = dos documentos),
  // y la etiqueta y el número completo dejan leer «… 4166» o «… 201» al final del concepto, como en la póliza.
  const paraPareo: CuentaTraspaso[] = cuentas.map((c) => ({
    id: c.id, contpaqi: c.id, alias: c.etiqueta, etiqueta: c.etiqueta, nombre_contpaqi: c.nombre_contpaqi ?? null,
  }));
  /** `[CB.99]` Los renglones cuya cita es sólo el BANCO de la otra cuenta («TRASPASO A BB»): acota, no distingue. */
  const citaPorBanco = new Set<string>();
  /**
   * Las cuentas que nombra un renglón, de la cita más precisa a la menos: su CLABE o número; la etiqueta que Tesorería
   * teclea («TRASPASO A BB 4166»), sólo en un concepto que se dice traspaso; y si nada de eso, las cuentas del banco que
   * dice su «TRASPASO A/DE <banco>» (menos la propia).
   */
  const citar = (r: RenglonBanco): string[] => {
    const porCuenta = cuentasCitadas([r.concepto, r.contraparte], identidades, r.cuenta_id);
    if (porCuenta.length) return porCuenta;
    if (marcado(r) || tipoDeConcepto(r.concepto) === 'propio') {
      const porEtiqueta = etiquetasCitadas(r.concepto, paraPareo, r.cuenta_id);
      if (porEtiqueta.length) return porEtiqueta;
    }
    const bancos = bancosCitados(r.concepto);
    if (!bancos.length) return [];
    citaPorBanco.add(r.id);
    return cuentas.filter((c) => c.id !== r.cuenta_id && c.banco && bancos.includes(c.banco)).map((c) => c.id);
  };
  const marcado = (r: RenglonBanco) => r.fuente === 'libro' && !!r.marcado_traspaso;

  // 1ª pasada — los que se dicen traspaso: citan una cuenta propia, Tesorería los marcó en su libro, o su concepto lo
  // dice sin citar una cuenta ajena.
  const elegidos = new Map<string, RenglonBanco>();
  for (const r of renglones) {
    if (!porId.has(r.cuenta_id)) continue;
    const citadas = citar(r);
    const tipo = marcado(r) ? 'propio' : tipoDeConcepto(r.concepto);
    const porCuenta = citadas.length && !citaPorBanco.has(r.id);
    if (!porCuenta && (!tipo || citaCuentaAjena([r.concepto], identidades))) { citaPorBanco.delete(r.id); continue; }
    citasDe.set(r.id, citadas);
    if (!porCuenta && tipo === 'generico') genericos.add(r.id);
    elegidos.set(r.id, r);
  }
  // 2ª pasada — la pareja que no se dice: el SPEI que BBVA manda («SPEI ENVIADO SANTANDER/0037…») no cita a nadie, pero
  // quien lo recibe sí lo cita a él. Entra el renglón contrario, del mismo importe y a ±1 día, de la cuenta citada.
  const porCuentaImporte = new Map<string, RenglonBanco[]>();
  for (const r of renglones) {
    const k = `${r.cuenta_id}|${cent(r.sale) > 0 ? 's' : 'e'}|${cent(r.sale) || cent(r.entra)}`;
    porCuentaImporte.set(k, [...(porCuentaImporte.get(k) ?? []), r]);
  }
  for (const a of [...elegidos.values()]) {
    const sale = cent(a.sale) > 0;
    const importe = sale ? cent(a.sale) : cent(a.entra);
    for (const id of citasDe.get(a.id) ?? []) {
      for (const r of porCuentaImporte.get(`${id}|${sale ? 'e' : 's'}|${importe}`) ?? []) {
        if (elegidos.has(r.id) || Math.abs(dias(a.fecha, r.fecha)) > VENTANA_PAREO_DIAS) continue;
        const citadas = citar(r);
        citasDe.set(r.id, citadas);
        // No se dijo traspaso: si al final queda sola, era otro movimiento del mismo importe, no se reporta.
        if ((!citadas.length || citaPorBanco.has(r.id)) && !marcado(r) && tipoDeConcepto(r.concepto) !== 'propio') genericos.add(r.id);
        elegidos.set(r.id, r);
      }
    }
  }
  for (const r of elegidos.values()) {
    const citadas = citasDe.get(r.id) ?? [];
    if (devueltas.has(r.id)) {
      if (cent(r.sale) > 0) {
        sueltas.push(suelta(r, 'devuelta', `el banco la regresó el mismo día (renglón ${devueltas.get(r.id)})`, citadas));
      }
      continue;
    }
    piernas.push({
      id: r.id, fecha: r.fecha, cuenta_id: r.cuenta_id, concepto: r.concepto, entra: Number(r.entra) || 0,
      sale: Number(r.sale) || 0, citadas, llaves: llavesDelRenglon([r.concepto, r.referencia, r.rastreo]),
    });
  }

  const { traspasos: pares, sinArmar } = emparejarTraspasos(piernas, paraPareo, VENTANA_PAREO_DIAS);

  // ── La liga con Kepler ──────────────────────────────────────────────────────────────────────────────────────
  const usados = new Set<string>();
  const llaveK = (k: TraspasoKepler) => `${k.sucursal}|${k.folio}`;
  const buscar = (origen: string | null, destino: string | null, importe: number, fecha: string) => {
    if (!origen) return null;
    return kepler
      .filter((k) => !usados.has(llaveK(k)) && k.origen === origen && (destino == null || k.destino === destino)
        && cent(k.importe) === cent(importe) && Math.abs(dias(k.fecha, fecha)) <= DIAS_LIGA_KEPLER)
      .sort((a, b) => Math.abs(dias(a.fecha, fecha)) - Math.abs(dias(b.fecha, fecha)) || (a.folio < b.folio ? -1 : 1))[0] ?? null;
  };

  // Primero los pares con más evidencia: si dos compiten por el mismo documento, se lo queda el más seguro.
  const ordenados = [...pares].sort((a, b) => b.evidencia - a.evidencia || (a.salida.fecha < b.salida.fecha ? -1 : 1)
    || (a.salida.id < b.salida.id ? -1 : 1));
  const traspasos: TraspasoDetectado[] = [];
  for (const t of ordenados) {
    const o = porId.get(t.salida.cuenta_id) as CuentaPropia;
    const d = porId.get(t.entrada.cuenta_id) as CuentaPropia;
    // Sin las dos claves no hay documento posible: con el destino nulo, `buscar` casaría cualquier destino.
    const k = o.clave_kepler && d.clave_kepler ? buscar(o.clave_kepler, d.clave_kepler, t.importe, t.salida.fecha) : null;
    if (k) usados.add(llaveK(k));
    const ro = renglon.get(t.salida.id) as RenglonBanco;
    const rd = renglon.get(t.entrada.id) as RenglonBanco;
    const nombra = (de: RenglonBanco, a: CuentaPropia) => (citasDe.get(de.id) ?? []).includes(a.id);
    const evidencias: Evidencia[] = [];
    if (nombra(ro, d)) evidencias.push(citaPorBanco.has(ro.id) ? 'salida_nombra_banco' : 'salida_nombra_cuenta');
    if (nombra(rd, o)) evidencias.push(citaPorBanco.has(rd.id) ? 'entrada_nombra_banco' : 'entrada_nombra_cuenta');
    if (t.llave) evidencias.push('llave_compartida');
    if (marcado(ro) && marcado(rd)) evidencias.push('marcado_por_tesoreria');
    const fuentes = new Set([ro.fuente ?? 'descarga', rd.fuente ?? 'descarga']);
    traspasos.push({
      clave: `${t.salida.id}|${t.entrada.id}`, fecha: t.salida.fecha,
      origen: pierna(o, ro),
      destino: pierna(d, rd),
      importe: t.importe, dias: Math.abs(dias(t.salida.fecha, t.entrada.fecha)), evidencia: t.evidencia, llave: t.llave,
      evidencias, fuente: fuentes.size > 1 ? 'mixta' : [...fuentes][0],
      estado: k ? 'en_kepler' : !o.clave_kepler || !d.clave_kepler ? 'cuenta_sin_kepler'
        : alcanzaParaEscribir(evidencias) ? 'falta_en_kepler' : 'por_confirmar',
      kepler: k ? { sucursal: k.sucursal, folio: k.folio, fecha: k.fecha, capturado: k.capturado,
        dias_de_atraso: k.capturado ? dias(t.salida.fecha, k.capturado) : null } : null,
    });
  }
  traspasos.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) || (a.clave < b.clave ? -1 : 1));

  // ── Las piernas sin pareja ────────────────────────────────────────────────────────────────────────────────────
  for (const x of sinArmar) {
    const r = renglon.get(x.id);
    if (!r) continue;
    const citadas = citasDe.get(r.id) ?? [];
    // `cuenta_sin_mapear` lo pone sólo el armado de la póliza, nunca el pareo.
    let motivo: MotivoSuelta = x.motivo as Exclude<MotivoSinArmar, 'cuenta_sin_mapear'>;
    let detalle = x.detalle;
    // Sólo si NINGUNA de las cuentas que nombra se ve ese día: con una a la vista, la pareja debió aparecer.
    const sinDescarga = citadas.map((id) => porId.get(id)).filter((c) => c && !cubre(c, r.fecha)) as CuentaPropia[];
    if ((motivo === 'salida_sin_entrada' || motivo === 'entrada_sin_salida') && sinDescarga.length && sinDescarga.length === citadas.length) {
      motivo = 'otra_cuenta_sin_descarga';
      detalle = `nombra a ${sinDescarga.map((c) => c.etiqueta).join(', ')}, que no tiene${sinDescarga.length > 1 ? 'n' : ''} `
        + `movimientos en la Suite del ${r.fecha}`;
    }
    const s = suelta(r, motivo, detalle, citadas);
    // ¿Kepler la explica? Una salida: su origen es esta cuenta; una entrada: su destino.
    if (motivo !== 'ambigua') {
      const yo = porId.get(r.cuenta_id) as CuentaPropia;
      const otra = citadas.length === 1 ? porId.get(citadas[0])?.clave_kepler ?? null : null;
      const k = s.sentido === 'sale' ? buscar(yo.clave_kepler, otra, s.importe, r.fecha)
        : kepler.filter((k) => !usados.has(llaveK(k)) && k.destino === yo.clave_kepler && (otra == null || k.origen === otra)
          && cent(k.importe) === cent(s.importe) && Math.abs(dias(k.fecha, r.fecha)) <= DIAS_LIGA_KEPLER)
          .sort((a, b) => Math.abs(dias(a.fecha, r.fecha)) - Math.abs(dias(b.fecha, r.fecha)) || (a.folio < b.folio ? -1 : 1))[0] ?? null;
      if (k) {
        usados.add(llaveK(k));
        s.kepler = { sucursal: k.sucursal, folio: k.folio };
        // Kepler dice cuál es la otra cuenta: si esa no tiene descarga ese día, la pareja existe y la Suite no la ve.
        const otraK = porClaveK.get((s.sentido === 'sale' ? k.destino : k.origen) ?? '');
        if ((s.motivo === 'salida_sin_entrada' || s.motivo === 'entrada_sin_salida') && otraK && !cubre(otraK, r.fecha)) {
          s.motivo = 'otra_cuenta_sin_descarga';
          s.detalle = `Kepler lo registra con ${otraK.etiqueta}, que no tiene descarga del ${r.fecha}`;
        }
      }
    }
    // Una forma genérica sola, sin Kepler que la explique, es casi siempre un pago o un cobro: no se dice traspaso.
    if (genericos.has(r.id) && !s.kepler) { genericasSinPareja++; continue; }
    sueltas.push(s);
  }
  sueltas.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) || (a.renglon_id < b.renglon_id ? -1 : 1));

  // ── Kepler con otra cuenta: un N-A-26 suelto que se parece a uno por escribir ─────────────────────────────────
  for (const t of traspasos) {
    if (t.estado !== 'falta_en_kepler' && t.estado !== 'por_confirmar') continue;
    const k = kepler.filter((x) => !usados.has(llaveK(x)) && cent(x.importe) === cent(t.importe)
      && Math.abs(dias(x.fecha, t.fecha)) <= DIAS_LIGA_KEPLER
      && (x.origen === t.origen.clave_kepler) !== (x.destino === t.destino.clave_kepler))
      .sort((a, b) => Math.abs(dias(a.fecha, t.fecha)) - Math.abs(dias(b.fecha, t.fecha)) || (a.folio < b.folio ? -1 : 1))[0];
    if (!k) continue;
    usados.add(llaveK(k));
    t.estado = 'kepler_con_otra_cuenta';
    t.kepler_distinto = { sucursal: k.sucursal, folio: k.folio, fecha: k.fecha, origen: k.origen, destino: k.destino };
  }

  // ── Lo que Kepler tiene y el banco no explica ───────────────────────────────────────────────────────────────
  const soloEnKepler = kepler.filter((k) => !usados.has(llaveK(k))).map((k) => ({
    ...k,
    motivo: (!cubre(porClaveK.get(k.origen), k.fecha) || (k.destino != null && !cubre(porClaveK.get(k.destino), k.fecha))
      ? 'cuenta_sin_descarga' : 'sin_movimiento_en_el_banco') as 'cuenta_sin_descarga' | 'sin_movimiento_en_el_banco',
  }));

  return resumir({ traspasos, sueltas, solo_en_kepler: soloEnKepler }, renglones.length, piernas.length, genericasSinPareja);

  function pierna(c: CuentaPropia, r: RenglonBanco): PiernaDetectada {
    return {
      cuenta_id: c.id, etiqueta: c.etiqueta, clave_kepler: c.clave_kepler, renglon_id: r.id, concepto: r.concepto, hora: r.hora,
      fecha: r.fecha, referencia: r.referencia, rastreo: r.rastreo, contraparte: r.contraparte, fuente: r.fuente ?? 'descarga',
    };
  }

  function suelta(r: RenglonBanco, motivo: MotivoSuelta, detalle: string, citadas: string[]): PiernaSuelta {
    const c = porId.get(r.cuenta_id) as CuentaPropia;
    const sale = cent(r.sale) > 0;
    return {
      renglon_id: r.id, cuenta_id: r.cuenta_id, etiqueta: c.etiqueta, fecha: r.fecha,
      importe: (sale ? cent(r.sale) : cent(r.entra)) / 100, sentido: sale ? 'sale' : 'entra', concepto: r.concepto,
      motivo, detalle, nombra: citadas.map((id) => porId.get(id)?.etiqueta ?? id), kepler: null,
    };
  }
}
