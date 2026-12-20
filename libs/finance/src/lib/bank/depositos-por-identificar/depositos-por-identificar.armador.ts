import {
  COLAS_DE_DEPOSITO,
  type ColaDeDeposito, type CuentaAtrasadaDto, type DepositoDelBancoDto, type DepositoIdentificadoDto, type DepositoPorIdentificarDto, type DestinoDelDeposito, type EstadoEnKepler,
  type HuecoDelEstadoDeCuentaDto, type RespuestaRecienteDto,
} from '@megadulces/contracts';

import type { DocumentoDeKepler, HechosDelRango, HuecoDeCuenta, RenglonDelBanco, RespuestaGuardada } from './depositos-por-identificar.query';
import { esHabilBancario } from '../depositos-terminal/detector';
import { coinciden, leerDeposito, type HechosDelDeposito, type LecturaDelDeposito, type LoDeKepler, type LoDeLaPersona } from './identificacion';
import { nombreDelBanco, textoDelDeposito } from './texto-del-deposito';

/**
 * `[CSU.51]` R1 — **De lo leído a lo que se pinta.** Puro: cada depósito pasa por el motor (`leerDeposito`) y sale en la
 * lista de quien le toca, o en «Depósitos identificados» con lo que dice Kepler al lado.
 */
export interface DepositoLeido {
  renglon: RenglonDelBanco;
  /** Con todo: Kepler, la persona y lo que la Suite resuelve sola. */
  lectura: LecturaDelDeposito;
  /** Lo que se sabe SIN Kepler: lo que dijo una persona o resuelve el banco. Es lo que se compara contra Kepler. */
  aqui: LecturaDelDeposito;
  kepler: LoDeKepler | null;
  persona: (LoDeLaPersona & { act_id: string }) | null;
  turno: RespuestaGuardada | null;
}

const masDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const esTraspaso = (doc: string): boolean => /^N-[A-Z]-26$/.test(doc) || doc === 'X-A-45';

/** Lo que dice Kepler con uno o más documentos. Con varios que no son todos de tienda, dice que tiene documento y nada más. */
export function loDeKepler(docs: readonly DocumentoDeKepler[] | undefined, importe: number): LoDeKepler | null {
  if (!docs?.length) return null;
  const base = { documento: docs[0].documento, folio: docs.map((d) => d.folio).join(', ') };
  if (docs.every((d) => d.documento === 'U-A-5' && d.sucursal)) {
    const suma = new Map<string, { sucursal: string; dia_venta: string | null; importe: number }>();
    for (const d of docs) {
      const dias = d.dias.length ? d.dias : [{ dia_venta: null, importe: d.importe }];
      for (const x of dias) {
        const k = `${d.sucursal}|${x.dia_venta}`;
        const g = suma.get(k);
        if (g) g.importe += x.importe;
        else suma.set(k, { sucursal: d.sucursal, dia_venta: x.dia_venta, importe: x.importe });
      }
    }
    const partes = [...suma.values()];
    // Una sola parte es el depósito entero: lo aplicado al corte puede traer centavos de más o de menos.
    if (partes.length === 1) partes[0].importe = importe;
    return { ...base, destino: { tipo: 'tienda', partes, dias_posibles: [] } };
  }
  const clientes = new Map(docs.map((d) => [`${d.sucursal}|${d.cliente}`, d]));
  if (docs.every((d) => d.documento === 'U-A-7' && d.cliente) && clientes.size === 1) {
    return { ...base, destino: { tipo: 'cliente', sucursal: docs[0].sucursal, cliente: docs[0].cliente as string } };
  }
  if (docs.every((d) => esTraspaso(d.documento))) return { ...base, destino: { tipo: 'no_es_venta', categoria: 'traspaso_entre_cuentas' } };
  return { ...base, destino: null };
}

/** Las partes guardadas de UNA respuesta, como destino. `null` si no hay respuesta (o sólo hay un turno). */
export function destinoGuardado(filas: readonly RespuestaGuardada[]): DestinoDelDeposito | null {
  const [f] = filas;
  if (!f || f.kind === 'turno') return null;
  if (f.kind === 'cliente') return { tipo: 'cliente', sucursal: f.branch as string, cliente: f.customer_code as string };
  if (f.kind === 'no_es_venta') return { tipo: 'no_es_venta', categoria: f.category_code as string };
  return {
    tipo: 'tienda', dias_posibles: [],
    partes: [...filas].sort((a, b) => a.part_no - b.part_no).map((x) => ({ sucursal: x.branch as string, dia_venta: x.sale_date, importe: Number(x.amount) })),
  };
}

export function loDeLaPersona(filas: readonly RespuestaGuardada[] | undefined): DepositoLeido['persona'] {
  const dichas = (filas ?? []).filter((f) => f.kind !== 'turno');
  const destino = destinoGuardado(dichas);
  return destino && { destino, por: dichas[0].created_by_name, en: dichas[0].created_at, act_id: dichas[0].act_id };
}

export function leerTodos(h: HechosDelRango): DepositoLeido[] {
  return h.renglones.map((renglon) => {
    const filas = h.respuestas.get(renglon.id);
    const kepler = loDeKepler(renglon.movimiento ? h.kepler.get(renglon.movimiento) : undefined, renglon.importe);
    const persona = loDeLaPersona(filas);
    const turno = filas?.find((f) => f.kind === 'turno') ?? null;
    const hechos: HechosDelDeposito = {
      line_key: renglon.line_key, cuenta: renglon.cuenta, fecha: renglon.fecha, importe: renglon.importe, concepto: renglon.concepto,
      referencia: renglon.referencia, rfc_ordenante: renglon.rfc, kepler, persona, turnado_a: turno?.queue ?? null,
    };
    const lectura = leerDeposito(hechos, h.contexto);
    return { renglon, lectura, aqui: kepler ? leerDeposito({ ...hechos, kepler: null }, h.contexto) : lectura, kepler, persona, turno };
  });
}

/**
 * En qué lista se ve: la de lo que se sabe AQUÍ; si aquí no se sabe, la de lo que dice Kepler. Con ésta se muestra, se cuenta y
 * se decide quién puede contestarlo: si fueran distintas, alguien vería un depósito que no puede corregir.
 */
export const colaVisible = (d: DepositoLeido): ColaDeDeposito => (d.aqui.destino ? d.aqui : d.lectura).cola;

/**
 * Las cuentas que le tocan a esas listas: las que reciben sus depósitos según lo ya capturado, las de sus terminales y las de
 * los depósitos que está viendo. Tesorería, todas: lo que nadie sabe de quién es, es suyo.
 */
function cuentasDe(colas: readonly ColaDeDeposito[], h: HechosDelRango, todos: readonly DepositoLeido[]): (cuenta: string) => boolean {
  if (colas.includes('tesoreria')) return () => true;
  const suyas = new Set(todos.filter((d) => colas.includes(colaVisible(d))).map((d) => d.renglon.cuenta));
  for (const [k, r] of h.contexto.colas) if (r.mixta || colas.includes(r.cola)) suyas.add(k.split('|')[0]);
  if (colas.includes('tiendas')) for (const k of h.contexto.terminales.keys()) suyas.add(k.split('|')[0]);
  return (cuenta) => suyas.has(cuenta);
}

/** El último día hábil del banco hasta ese día, inclusive. Sin calendario declarado, de lunes a viernes. */
function ultimoHabil(dia: string, h: HechosDelRango): string {
  const cal = h.contexto.calendario ?? { desde: dia, hasta: dia, inhabiles: new Set<string>(), fuente: '' };
  let d = dia;
  for (let i = 0; i < 10 && !esHabilBancario(d, cal); i++) d = masDias(d, -1);
  return d;
}

/**
 * Hasta dónde se puede afirmar algo de esas listas, y qué cuentas se quedaron atrás. ⛔ No sale del depósito más nuevo: con una
 * cuenta al día y otra parada en noviembre, «no te falta ninguno» sería falso. El banco entrega el día siguiente, así que una
 * cuenta va atrasada si no cubre el último día hábil anterior a hoy (o el último del rango, si el rango termina antes).
 */
export function hastaDonde(colas: readonly ColaDeDeposito[], h: HechosDelRango, todos: readonly DepositoLeido[]): { descarga_hasta: string | null; atrasadas: CuentaAtrasadaDto[] } {
  const esSuya = cuentasDe(colas, h, todos);
  const suyas = h.cobertura.filter((c) => esSuya(c.cuenta));
  const ayer = masDias(h.hoy, -1);
  const debe = ultimoHabil(h.hasta < ayer ? h.hasta : ayer, h);
  return {
    descarga_hasta: suyas.reduce<string | null>((m, c) => (c.en_rango && (!m || c.en_rango > m) ? c.en_rango : m), null),
    atrasadas: suyas.filter((c) => !c.hasta || c.hasta < debe).map((c) => ({ banco: nombreDelBanco(c.banco) ?? '', cuenta: c.cuenta, hasta: c.hasta }))
      .sort((a, b) => (a.hasta ?? '').localeCompare(b.hasta ?? '') || a.cuenta.localeCompare(b.cuenta)),
  };
}

/**
 * `[CSU.51]` R1.1 — Los días en medio en que les faltan movimientos a las cuentas de esa lista (las mismas cuentas que
 * `hastaDonde`). Con uno de ellos, «no te falta ninguno» sería falso: sus depósitos de esos días no están aquí.
 */
export function huecosDe(colas: readonly ColaDeDeposito[], h: HechosDelRango, todos: readonly DepositoLeido[], huecos: readonly HuecoDeCuenta[]): HuecoDelEstadoDeCuentaDto[] {
  const esSuya = cuentasDe(colas, h, todos);
  return huecos.filter((x) => esSuya(x.cuenta)).map((x) => ({ banco: nombreDelBanco(x.banco) ?? '', cuenta: x.cuenta, desde: x.desde, hasta: x.hasta }))
    .sort((a, b) => a.desde.localeCompare(b.desde) || a.cuenta.localeCompare(b.cuenta));
}

const nombreDe = (h: HechosDelRango, d: DestinoDelDeposito | null | undefined): string | null =>
  (d?.tipo === 'cliente' ? h.nombres.get(`${d.sucursal}|${d.cliente}`) ?? null : null);

function loDelBanco(r: RenglonDelBanco): DepositoDelBancoDto {
  return {
    id: r.id, banco: nombreDelBanco(r.banco) ?? '', cuenta: r.cuenta, fecha: r.fecha, importe: r.importe,
    ...textoDelDeposito(r.concepto, r.referencia, r.contraparte), texto: r.concepto,
  };
}

export function porIdentificar(d: DepositoLeido, h: HechosDelRango): DepositoPorIdentificarDto {
  const { pista } = d.lectura;
  return {
    ...loDelBanco(d.renglon), cola: colaVisible(d), puede_ser_de_otro: d.lectura.puede_ser_de_otro,
    pista: pista && { texto: pista.texto, clientes: pista.clientes.map((c) => ({ ...c, nombre: h.nombres.get(`${c.sucursal}|${c.cliente}`) ?? null })) },
    pasado: d.turno && { por: d.turno.created_by_name, en: d.turno.created_at, nota: d.turno.note },
  };
}

export function enKepler(d: DepositoLeido): EstadoEnKepler {
  // Sin su renglón en el libro nadie ha buscado su documento en Kepler: no se sabe si falta.
  if (!d.kepler) return d.renglon.movimiento ? 'falta' : 'sin_dato';
  if (!d.kepler.destino || !d.aqui.destino) return 'capturado';
  return coinciden(d.aqui.destino, d.kepler.destino) ? 'coincide' : 'distinto';
}

export function identificado(d: DepositoLeido, h: HechosDelRango): DepositoIdentificadoDto {
  // Lo de aquí manda en «De quién es» y «Cómo se supo»; si sólo lo sabe Kepler, es lo de Kepler.
  const r = d.aqui.destino ? d.aqui : d.lectura;
  // El calendario no siempre prueba el día de la tarjeta; si Kepler dice la misma tienda y sí trae el día, es ése.
  const deKepler = d.kepler?.destino;
  const completa = r.destino?.tipo === 'tienda' && r.destino.partes.some((p) => !p.dia_venta) && deKepler?.tipo === 'tienda' && coinciden(r.destino, deKepler);
  const destino = completa ? deKepler : r.destino;
  return {
    ...loDelBanco(d.renglon), cola: colaVisible(d), destino, cliente_nombre: nombreDe(h, destino),
    fuente: r.fuente ?? 'kepler', evidencia: r.evidencia,
    persona: d.persona && { act_id: d.persona.act_id, por: d.persona.por, en: d.persona.en },
    en_kepler: enKepler(d),
    kepler: d.kepler && { documento: d.kepler.documento, folio: d.kepler.folio, destino: d.kepler.destino, cliente_nombre: nombreDe(h, d.kepler.destino) },
    dia_imposible: d.lectura.dia_imposible,
  };
}

/** La lista en la que se ve la respuesta de una persona: la de lo que contestó. */
export const COLA_DE_LA_RESPUESTA = { tienda: 'tiendas', cliente: 'telemarketing', no_es_venta: 'tesoreria' } as const satisfies Record<DestinoDelDeposito['tipo'], ColaDeDeposito>;

/** Los renglones de varios clics, juntos por clic. El importe es el de los depósitos completos. */
export function porClic(filas: readonly RespuestaGuardada[], nombres: ReadonlyMap<string, string | null>): RespuestaRecienteDto[] {
  const clics = new Map<string, RespuestaGuardada[]>();
  for (const f of filas) clics.set(f.act_id, [...(clics.get(f.act_id) ?? []), f]);
  return [...clics].map(([act_id, fs]) => {
    const ids = [...new Set(fs.map((f) => f.statement_line_id))];
    const destino = destinoGuardado(fs.filter((f) => f.statement_line_id === ids[0]));
    const importe = Math.round(fs.reduce((s, f) => s + Number(f.amount ?? 0), 0) * 100) / 100;
    return {
      act_id, ids, importe, destino, pasado_a: fs[0].kind === 'turno' ? fs[0].queue : null, en: fs[0].created_at,
      cliente_nombre: destino?.tipo === 'cliente' ? nombres.get(`${destino.sucursal}|${destino.cliente}`) ?? null : null,
    };
  });
}

// ── Quién puede qué (D10) ─────────────────────────────────────────────────────────────────────────────────────────

/** Las listas de quien pregunta. Tesorería ve las tres: cubre a quien falte. */
export function colasDe(permisos: { tiendas: boolean; clientes: boolean; resto: boolean }): ColaDeDeposito[] {
  return COLAS_DE_DEPOSITO.filter((c) => permisos.resto || (c === 'tiendas' && permisos.tiendas) || (c === 'telemarketing' && permisos.clientes));
}

/**
 * ¿Puede contestar esto de este depósito? Cada quien contesta lo de su lista; además, quien lleva a los clientes puede tomar
 * uno que nadie ha identificado de la lista de las sucursales (lo encontró por su importe exacto: la cuenta recibe de los dos).
 */
export function puedeContestar(colas: readonly ColaDeDeposito[], tipo: DestinoDelDeposito['tipo'], cola: ColaDeDeposito, yaIdentificado: boolean): boolean {
  if (colas.includes('tesoreria')) return true;
  if (tipo === 'no_es_venta' || !colas.includes(COLA_DE_LA_RESPUESTA[tipo])) return false;
  return colas.includes(cola) || (tipo === 'cliente' && cola === 'tiendas' && !yaIdentificado);
}
