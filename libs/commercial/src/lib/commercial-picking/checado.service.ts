import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import type {
  ChecadoCajaP,
  ChecadoCerrarCajaResponse,
  ChecadoEscanearDto,
  ChecadoEscaneoResponse,
  ChecadoEtiquetaCJ,
  ChecadoEtiquetaP,
  ChecadoEtiquetasResponse,
  ChecadoPedido,
  ChecadoRenglon,
  ChecadoRevisarCambioDto,
  ChecadoSiguienteDto,
  ChecadoTerminarDto,
  ChecadoTerminarResponse,
  ChecadoTomarResponse,
  ConsolaSurtidoAlmacen,
} from '@megadulces/contracts';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { PickingCapturaService } from './picking-captura.service';
import { cabeceraVigenteSql } from './kepler-origen';
import { hayTablaDeDevoluciones, sinDevolucionSql } from './devolucion.sql';
import { PickingConsolaService } from './picking-consola.service';
import { ChecadoKeplerService } from './checado-kepler.service';
import { KeplerPasadasService } from './kepler-pasadas-en-orden.service';
import { errorDeRevision, hayRevisiones, leerCambios, noCuadran, sinConfirmar, type ReglasDeCantidad } from './checado-cambios';
import { esCerrada, resolverCodigo, unidadMayor } from '../shared/kdii-codigo';
import { kdiiPorCodigo, kdiiPorSku } from '../shared/kdii-lectura';

/** `[GP.CK.1]` Un id de checado bien formado (el de «Soltar y tomar otro»). */
const UUID_SKIP = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Ventana de surtidos que se ofrecen para checar (igual que la bandeja de Facturación). */
const DIAS = 30;
/** Cuántos pedidos listos se evalúan a fondo por toque (el orden ya viene de la consulta). */
const LOTE = 60;
const TOL = 0.001;
/** En kilos la báscula y Kepler no coinciden al gramo: medio por ciento de holgura. */
const TOL_PESO = 0.005;
const ORIGENES = new Set(['TELEMARK', 'SUCURSAL']);

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

/** ¿Lo checado cuadra con lo esperado? En kilos con holgura relativa; en piezas exacto. */
export function cuadraChecado(esperado: number, checado: number, sePesa: boolean): boolean {
  const tol = sePesa ? Math.max(TOL, TOL_PESO * Math.max(esperado, checado)) : TOL;
  return Math.abs(checado - esperado) <= tol;
}

/** Estado de un renglón para la pantalla. */
export function estadoRenglon(esperado: number, checado: number, sePesa: boolean): ChecadoRenglon['estado'] {
  if (cuadraChecado(esperado, checado, sePesa)) return 'completo';
  if (checado <= TOL) return 'pendiente';
  return checado < esperado ? 'falta' : 'sobra';
}

/** ¿Este escaneo pasaría de lo esperado? Entonces NO se registra: lo que sobra se regresa. */
export function excede(esperado: number, checadoAntes: number, agrega: number, sePesa: boolean): boolean {
  const nuevo = checadoAntes + agrega;
  return nuevo > esperado && !cuadraChecado(esperado, nuevo, sePesa);
}

/**
 * Las etiquetas de unidad cerrada, numeradas sobre TODO el pedido: "1/7 … 7/7" (decisión de
 * Francisco, 2026-10-08). Una por caja escaneada; "3 cajas sin etiqueta" da tres.
 *
 * `[GP.ST.14]` (2026-12-14, «sí» de Edgar): el total cuenta TODOS los bultos, también las cajas P
 * (`cajasP`), que van numeradas al final con `etiquetasPEnPedido`: 10 cajas y 2 cajas P dan «1/12 … 12/12».
 */
export function etiquetasCJ(cajas: Array<{ sku: string | null; producto: string | null; unidad: string | null; cajas: number }>, cajasP = 0): ChecadoEtiquetaCJ[] {
  const total = cajas.reduce((s, c) => s + Math.max(0, Math.round(c.cajas)), 0) + Math.max(0, Math.trunc(cajasP));
  const out: ChecadoEtiquetaCJ[] = [];
  let n = 0;
  for (const c of cajas) {
    for (let i = 0; i < Math.max(0, Math.round(c.cajas)); i++) {
      n += 1;
      out.push({ n, total, sku: c.sku, producto: c.producto, unidad: c.unidad });
    }
  }
  return out;
}

/**
 * `[GP.ST.14]` Las cajas P cerradas con su lugar entre todos los bultos: van después de lo cerrado
 * (`cerradas` = cuántas unidades cerradas lleva el pedido), en el orden de su número (P1, P2…).
 */
export function etiquetasPEnPedido(cajas: readonly ChecadoEtiquetaP[], cerradas: number): ChecadoEtiquetaP[] {
  const base = Math.max(0, Math.trunc(cerradas));
  const total = base + cajas.length;
  return [...cajas].sort((a, b) => a.numero - b.numero).map((c, i) => ({ ...c, n: base + i + 1, total }));
}

/**
 * `[GP.ST.15]` (2026-12-14, «sí» de Edgar) En qué unidad cuenta una lectura. Lo que se leyó ya cerrado (el código
 * de la caja) cuenta como se leyó. Si se leyó otra cosa (la pieza, el paquete) y el renglón se PIDIÓ en una unidad
 * cerrada (CJA, BTO, CUB), cuenta como cajas del pedido mientras falten cajas completas: las cajas sin código propio
 * ya no dependen de que la checadora marque nada. Lo que no completa una caja va suelto a la caja P, y «Esta va
 * suelta» (`sueltas`) lo fuerza. Un pedido en piezas que justo completa cajas sigue suelto (D-T19 a): manda la unidad
 * del pedido, no la cantidad.
 */
export function unidadDeLectura(
  leida: { unidad: string | null; factor: number },
  linea: { unidad_pedida: string | null; factor_pedida: number | null },
  cantidad: number,
  restante: number,
  sueltas: boolean,
): { unidad: string | null; factor: number; por_pedido: boolean } {
  const tal = { unidad: leida.unidad, factor: leida.factor, por_pedido: false };
  if (sueltas || esCerrada(leida.unidad) || !esCerrada(linea.unidad_pedida)) return tal;
  const fp = linea.factor_pedida == null ? NaN : Number(linea.factor_pedida);
  if (!Number.isFinite(fp) || fp <= leida.factor) return tal;
  if (restante + 1e-9 < cantidad * fp) return tal;
  return { unidad: linea.unidad_pedida, factor: fp, por_pedido: true };
}

/** `[GP.13.2]` El código de una carreta como lo imprime su etiqueta (`C012`); `null` si no parece uno. */
export function normalizarCarreta(raw: unknown): string | null {
  const c = String(raw ?? '').trim().toUpperCase();
  return /^[A-Z0-9-]{1,20}$/.test(c) ? c : null;
}

/** `[GP.13.2]` Por qué no se abrió el pedido de la carreta escaneada, en palabras del piso. */
export type CarretaSinPedido =
  | { tipo: 'no_existe' }
  | { tipo: 'vacia' }
  | { tipo: 'preventa' }
  | { tipo: 'en_checado'; por: string | null }
  | { tipo: 'ya_checado' }
  | { tipo: 'no_disponible' }
  | { tipo: 'estatus'; estatus: string | null }
  | { tipo: 'sin_cuadrar' };

export function motivoCarreta(code: string, pedido: string | null, s: CarretaSinPedido): string {
  const el = pedido ? `El pedido ${pedido} (carreta ${code})` : `El pedido de la carreta ${code}`;
  switch (s.tipo) {
    case 'no_existe': return `No hay una carreta ${code} en este almacén.`;
    case 'vacia': return `La carreta ${code} no trae pedido: se le asigna al empezar a surtir.`;
    case 'preventa': return `La carreta ${code} trae un pedido de preventa: ése no se checa aquí.`;
    case 'en_checado': return `${el} ya lo está checando ${s.por ?? 'otra persona'}.`;
    case 'ya_checado': return `${el} ya se checó.`;
    case 'no_disponible': return `${el} no te toca: o no se terminó de surtir en este almacén, o lo surtiste tú (lo checa otra persona).`;
    case 'sin_cuadrar': return `${el} está en SURTIDO en Kepler, pero no cuadra con lo surtido: Facturación tiene que corregirlo.`;
    case 'estatus':
      if (s.estatus === 'AUTORIZADO' || s.estatus === 'CREADO') return `${el} todavía no está en SURTIDO en Kepler: Facturación tiene que pasarlo.`;
      return `${el} está ${s.estatus ?? 'sin estatus'} en Kepler: ya no se checa aquí.`;
  }
}

/**
 * `[GP.13.3]` (UI.7) Hasta cuándo trae el ODS los pedidos de Kepler (`kdm1`): «no hay trabajo» con el dato de hace
 * una hora no es lo mismo que con el de hace un minuto. `null` = no se pudo medir (se declara, no se supone).
 */
export async function keplerLeidoAl(trx: Knex | Knex.Transaction): Promise<string | null> {
  const { rows: t } = await trx.raw(`SELECT to_regclass('kepler_ods._sync_status') IS NOT NULL AS hay`);
  if (!t[0]?.hay) return null;
  const { rows } = await trx.raw(`SELECT last_push_at FROM kepler_ods._sync_status WHERE table_name = 'kdm1'`);
  const v = rows[0]?.last_push_at as Date | string | null | undefined;
  if (v == null) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

const num = (n: number): string => String(r3(n));
const junto = (...partes: Array<string | number | null | undefined>): string =>
  partes.filter((p) => p !== null && p !== undefined && String(p).trim() !== '').join(' ');

/**
 * Una cantidad en la unidad en que se PIDIÓ (decisión de Francisco, 2026-10-10: "2 BOL",
 * respetando la unidad solicitada). Lo que no completa una unidad pedida sale en la base:
 * 45 PZA con BOL de 20 → "2 BOL + 5 PZA". Sin unidad pedida (o igual a la base) → la base.
 */
export function cantidadEnUnidad(base: number, unidadBase: string | null, unidadPedida: string | null, factorPedida: number | null): string {
  const b = r3(Math.max(0, Number(base) || 0));
  const f = Number(factorPedida) || 0;
  if (!unidadPedida || f <= 1 + TOL || unidadPedida === unidadBase) return junto(num(b), unidadBase);
  if (b <= TOL) return junto(0, unidadPedida);
  const enteras = Math.floor(b / f + TOL);
  const resto = r3(b - enteras * f);
  if (enteras <= 0) return junto(num(b), unidadBase);
  if (resto <= TOL) return junto(enteras, unidadPedida);
  return `${junto(enteras, unidadPedida)} + ${junto(num(resto), unidadBase)}`;
}

/** Lo mínimo de un renglón para armar sus textos. */
export interface RenglonParaTexto {
  esperado: number;
  checado: number;
  unidad: string | null;
  unidad_pedida: string | null;
  factor_pedida: number | null;
  unidad_mayor: string | null;
  factor_mayor: number | null;
  esperado_mayor: number | null;
  checado_mayor: number;
  checado_sueltas: number;
  estado: ChecadoRenglon['estado'];
}

/**
 * Los textos de un renglón: lo pedido, lo que lleva y la diferencia, todo en la unidad pedida.
 * Si se pidió en caja cerrada (CJA) lo que lleva distingue cajas de sueltas ("1 CJA + 600 PZA"):
 * físicamente no es lo mismo, y de eso salen las etiquetas 1/N.
 */
export function textosRenglon(l: RenglonParaTexto): Pick<ChecadoRenglon, 'pedido_texto' | 'llevas_texto' | 'diferencia_texto'> {
  // Sin la unidad del pedido (surtidos anteriores a GP.3), la caja si lo esperado da cajas enteras.
  const sinPedida = !l.unidad_pedida || !l.factor_pedida;
  const u = sinPedida ? (l.esperado_mayor !== null ? l.unidad_mayor : null) : l.unidad_pedida;
  const f = sinPedida ? (l.esperado_mayor !== null ? l.factor_mayor : null) : l.factor_pedida;
  const en = (n: number) => cantidadEnUnidad(n, l.unidad, u, f);

  let llevas: string;
  if (u && esCerrada(u) && u === l.unidad_mayor) {
    const partes: string[] = [];
    if (l.checado_mayor > 0) partes.push(junto(l.checado_mayor, u));
    if (l.checado_sueltas > TOL) partes.push(junto(num(l.checado_sueltas), l.unidad));
    llevas = partes.length ? partes.join(' + ') : junto(0, u);
  } else {
    llevas = en(l.checado);
  }
  const diferencia =
    l.estado === 'falta' ? `Faltan ${en(l.esperado - l.checado)}`
    : l.estado === 'sobra' ? `Sobran ${en(l.checado - l.esperado)}`
    : null;
  return { pedido_texto: en(l.esperado), llevas_texto: llevas, diferencia_texto: diferencia };
}

/** `[GP.ST.5]` Las reglas de cantidad del checado, las mismas para decir qué es un cambio del surtido. */
const REGLAS_CAMBIO: ReglasDeCantidad = { cuadra: cuadraChecado, enUnidad: cantidadEnUnidad };

interface Linea {
  id: string;
  sku: string | null;
  product_name: string | null;
  qty_unit: string | null;
  qty_expected: string;
  qty_checked: string;
  unidad_mayor: string | null;
  factor_mayor: string | null;
  se_pesa: boolean;
  unidad_pedida: string | null;
  factor_pedida: string | null;
}

interface Chk {
  id: string;
  status: string;
  assigned_to: string;
  order_code: string;
  destino_nombre: string | null;
  sucursal: string;
  /** `[GP.12.4]` La llave del pedido en Kepler, para escribirle CHECADO. */
  kepler_sucursal: string | null;
  kepler_serie: number | null;
  kepler_folio: string | null;
}

/**
 * `[GP.4]` **El checado** (`FASE_GP` §9).
 *
 * El checador toca "Tomar siguiente" y recibe el pedido más urgente que:
 *  · ya se surtió en la Suite;
 *  · Facturación ya pasó a **SURTIDO en Kepler** y cuadra con lo surtido (GP.3d);
 *  · **él no surtió** (P4): ni arrancó la ola, ni la terminó, ni se la quitaron a él, ni marcó un
 *    renglón de ese pedido.
 *
 * Luego **rastrilla**: cada escaneo se resuelve contra el catálogo de Kepler de la sucursal. Lo que
 * viene en unidad CERRADA (CJA/BTO/CUB) cuenta como una caja con su etiqueta "n/N"; lo demás cae en
 * la **caja P abierta**, y así queda escrito qué va en cada caja. Lo que sobra NO se registra (se
 * regresa). Lo checado es lo que sale (P7). Nada escribe en Kepler (ADR-086).
 */
@Injectable()
export class ChecadoService {
  private readonly logger = new Logger(ChecadoService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
    private readonly captura: PickingCapturaService,
    private readonly consola: PickingConsolaService,
    private readonly keplerChecado: ChecadoKeplerService,
    /** [GP.12.6] Las tres pasadas en orden tras cada acto. Opcional: sin él, sólo la de checado, como antes. */
    @Optional() private readonly keplerPasadas?: KeplerPasadasService,
  ) {}

  /** Las sucursales donde puede checar quien consulta (su alcance). */
  almacenes(): Promise<ConsolaSurtidoAlmacen[]> {
    return this.consola.almacenes();
  }

  async mio(): Promise<ChecadoPedido | null> {
    const userId = this.usuario();
    return this.tk.run(async (trx) => {
      const mio = await trx('commercial.order_checks').where({ assigned_to: userId, status: 'en_checado' }).orderBy('started_at').first('id');
      return mio ? this.cargar(trx, mio.id) : null;
    });
  }

  async tomarSiguiente(dto: ChecadoSiguienteDto): Promise<ChecadoTomarResponse> {
    const userId = this.usuario();
    const alm = await this.almacenParaEscribir(dto?.warehouse_id);
    const origen = dto?.origen ? String(dto.origen).toUpperCase() : null;
    if (origen && !ORIGENES.has(origen)) throw new BadRequestException('Origen no válido.');
    const carreta = dto?.carreta == null || dto.carreta === '' ? null : normalizarCarreta(dto.carreta);
    if (dto?.carreta && !carreta) throw new BadRequestException('Escanea la etiqueta de la carreta.');

    return this.tk.run(async (trx) => {
      // Un checador, un pedido: dos toques seguidos no le dan dos pedidos.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`gp4-checador:${userId}`]);
      const mio = await trx('commercial.order_checks').where({ assigned_to: userId, status: 'en_checado' }).orderBy('started_at').first('id');
      if (mio) return { estado: 'asignado', ya_era_tuyo: true, pedido: await this.cargar(trx, mio.id) };

      // [GP.13.2] Por carreta: sólo el pedido que trae esa carreta, por el MISMO camino (mismas reglas).
      const sinCarreta = (s: CarretaSinPedido, pedido: string | null = null): ChecadoTomarResponse => ({
        estado: 'sin_trabajo', motivo: motivoCarreta(carreta ?? '', pedido, s), esperando_facturacion: 0, checados_fuera: 0, carreta: carreta ?? undefined,
      });
      let soloPedido: string | null = null;
      let pedidoCarreta: string | null = null;
      if (carreta) {
        const { rows: cr } = await trx.raw(
          `SELECT b.code, o.source, o.order_id, o.kepler_serie, o.kepler_folio
             FROM commercial.warehouse_bins b
             LEFT JOIN commercial.cart_occupations o
               ON o.tenant_id = b.tenant_id AND o.bin_id = b.id AND o.released_at IS NULL
            WHERE b.warehouse_id = ? AND b.familia = 'carreta' AND upper(b.code) = ?
            LIMIT 1`,
          [alm.id, carreta],
        );
        const f = cr[0] as { code: string; source: string | null; order_id: string | null; kepler_serie: number | null; kepler_folio: string | null } | undefined;
        if (!f) return sinCarreta({ tipo: 'no_existe' });
        if (!f.order_id) return sinCarreta({ tipo: 'vacia' });
        if (f.source !== 'kepler') return sinCarreta({ tipo: 'preventa' });
        soloPedido = f.order_id;
        pedidoCarreta = f.kepler_folio ? `${String(f.kepler_serie ?? '').padStart(2, '0')}-${f.kepler_folio}` : null;
      }

      // Todos los surtidos sin checar de la ventana, con el estatus VIGENTE de Kepler. Filtrar por
      // estatus ANTES de recortar: si no, los que Kepler ya checó por fuera ocupan el lote y el que
      // sí está listo nunca se ofrece. El orden es el de la fila del surtidor.
      const { rows } = await trx.raw(
        `SELECT wo.order_id, pw.id AS wave_id, wo.kepler_sucursal, wo.kepler_serie, wo.kepler_folio, wo.destino_nombre,
                (SELECT wol.order_code FROM commercial.wave_order_lines wol
                  WHERE wol.wave_id = pw.id AND wol.order_id = wo.order_id LIMIT 1) AS order_code,
                hh.estatus
           FROM commercial.picking_waves pw
           JOIN commercial.wave_orders wo ON wo.wave_id = pw.id AND wo.source = 'kepler'
           LEFT JOIN LATERAL (
             -- [GP.10.1] Un solo lugar para la cabecera vigente: un cancelado llega CANCELADO y no se
             -- ofrece a checar aunque su c11 viejo diga SURTIDO.
             ${cabeceraVigenteSql({ sucursal: 'wo.kepler_sucursal', serie: 'wo.kepler_serie', folio: 'wo.kepler_folio' })}
           ) hh ON true
          WHERE pw.warehouse_id = ? AND pw.status = 'surtida'
            AND pw.finished_at >= now() - (? || ' days')::interval
            AND (?::text IS NULL OR pw.origen = ?::text)
            AND (?::uuid IS NULL OR wo.order_id = ?::uuid)
            AND EXISTS (SELECT 1 FROM commercial.wave_order_lines wol WHERE wol.wave_id = pw.id AND wol.order_id = wo.order_id)
            AND NOT EXISTS (SELECT 1 FROM commercial.order_checks oc WHERE oc.order_id = wo.order_id AND oc.status <> 'cancelado')
            -- [GP.16] Un pedido en devolución se regresa, no se checa.
            AND ${sinDevolucionSql('wo.order_id', await hayTablaDeDevoluciones(trx))}
            -- P4: quien arrancó la ola, quien la terminó y a quien se la quitaron no la checan…
            AND pw.picked_by IS DISTINCT FROM ?::uuid
            AND pw.assigned_to IS DISTINCT FROM ?::uuid
            AND pw.liberada_de IS DISTINCT FROM ?::uuid
            -- …ni quien marcó un renglón de ESTE pedido.
            AND NOT EXISTS (
                  SELECT 1 FROM commercial.wave_lines wl
                    JOIN commercial.wave_allocations wa ON wa.wave_id = wl.wave_id AND wa.product_id = wl.product_id
                   WHERE wl.wave_id = pw.id AND wa.order_id = wo.order_id AND wl.picked_by = ?::uuid)
          ORDER BY pw.prioridad DESC,
                   (SELECT min(d.hora_salida) FROM commercial.picking_departures d
                     WHERE d.warehouse_id = pw.warehouse_id
                       AND d.fecha = (now() AT TIME ZONE 'America/Mexico_City')::date
                       AND d.destino_code = wo.destino_code) ASC NULLS LAST,
                   pw.finished_at, wo.order_id`,
        [alm.id, DIAS, origen, origen, soloPedido, soloPedido, userId, userId, userId, userId],
      );
      type Cand = { order_id: string; wave_id: string; kepler_sucursal: string; kepler_serie: number; kepler_folio: string; destino_nombre: string | null; order_code: string | null; estatus: string | null };
      const todos = rows as Cand[];
      // [GP.CK.1] «Soltar y tomar otro»: el pedido que esta persona acaba de soltar no se le vuelve a dar.
      const skip = typeof dto?.skip_check_id === 'string' && UUID_SKIP.test(dto.skip_check_id)
        ? ((await trx('commercial.order_checks').where({ id: dto.skip_check_id, assigned_to: userId }).first('order_id')) as { order_id: string } | undefined)?.order_id ?? null
        : null;
      const listos = todos.filter((c) => c.estatus === 'SURTIDO' && c.order_id !== skip);
      let esperando = todos.filter((c) => c.estatus === 'AUTORIZADO').length;
      const fuera = todos.filter((c) => c.estatus === 'CHECADO' || c.estatus === 'EMBARCADO').length;

      for (let i = 0; i < listos.length; i += LOTE) {
        const lote = listos.slice(i, i + LOTE);
        const estados = await this.captura.estadosDe(trx, lote.map((c) => c.order_id));
        for (const c of lote) {
          const e = estados.get(c.order_id);
          // En SURTIDO pero sin cuadrar con lo surtido: Facturación todavía tiene que corregirlo.
          if (!e || e.estado !== 'capturado') {
            esperando += 1;
            continue;
          }
          const { rows: ins } = await trx.raw(
            `INSERT INTO commercial.order_checks
               (warehouse_id, wave_id, order_id, order_code, kepler_sucursal, kepler_serie, kepler_folio, destino_nombre,
                assigned_to, created_by, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (tenant_id, order_id) WHERE status <> 'cancelado' DO NOTHING
             RETURNING id`,
            [alm.id, c.wave_id, c.order_id, c.order_code ?? `UD40${String(c.kepler_serie).padStart(2, '0')}-${c.kepler_folio}`,
             c.kepler_sucursal, c.kepler_serie, c.kepler_folio, c.destino_nombre, userId, userId, userId],
          );
          if (!ins.length) continue; // otro checador se lo llevó en este instante
          await this.crearRenglones(trx, ins[0].id, c.wave_id, c.order_id, alm.code);
          this.logger.log(`[GP.4] checado ${c.order_code} → ${userId}`);
          return { estado: 'asignado', ya_era_tuyo: false, pedido: await this.cargar(trx, ins[0].id) };
        }
      }

      if (carreta && soloPedido) {
        // [GP.13.2] Por qué ESE pedido no se abrió: un motivo, no el conteo de toda la sucursal.
        const { rows: ya } = await trx.raw(
          `SELECT oc.status, u.nombre FROM commercial.order_checks oc
             LEFT JOIN identity.users u ON u.id = oc.assigned_to
            WHERE oc.order_id = ? AND oc.status <> 'cancelado' ORDER BY oc.created_at DESC LIMIT 1`,
          [soloPedido],
        );
        const y = ya[0] as { status: string; nombre: string | null } | undefined;
        if (y?.status === 'en_checado') return sinCarreta({ tipo: 'en_checado', por: y.nombre }, pedidoCarreta);
        if (y) return sinCarreta({ tipo: 'ya_checado' }, pedidoCarreta);
        // `todos` sólo trae el pedido si pasó las reglas de quién checa; ahí, lo que falta es Kepler.
        const c = todos[0];
        if (c && c.estatus !== 'SURTIDO') return sinCarreta({ tipo: 'estatus', estatus: c.estatus }, pedidoCarreta);
        if (c && c.order_id !== skip) return sinCarreta({ tipo: 'sin_cuadrar' }, pedidoCarreta);
        return sinCarreta({ tipo: 'no_disponible' }, pedidoCarreta);
      }

      const partes: string[] = [];
      if (esperando) partes.push(`${esperando === 1 ? '1 pedido surtido espera' : `${esperando} pedidos surtidos esperan`} a que Facturación ${esperando === 1 ? 'lo pase' : 'los pase'} a SURTIDO en Kepler.`);
      if (fuera) partes.push(`${fuera === 1 ? '1 pedido surtido ya está' : `${fuera} pedidos surtidos ya están`} checados en Kepler sin haber pasado por aquí.`);
      return {
        estado: 'sin_trabajo',
        motivo: partes.join(' ') || 'No hay pedidos surtidos por checar en esta sucursal.',
        esperando_facturacion: esperando,
        checados_fuera: fuera,
        kepler_al: await keplerLeidoAl(trx),
      };
    });
  }

  async escanear(checkId: string, dto: ChecadoEscanearDto): Promise<ChecadoEscaneoResponse> {
    const code = String(dto?.code ?? '').trim();
    if (!code || code.length > 40) throw new BadRequestException('Escanea o escribe un código.');
    const peso = dto?.peso_kg == null ? null : Number(dto.peso_kg);
    if (peso !== null && (!Number.isFinite(peso) || peso <= 0 || peso > 5000)) throw new BadRequestException('El peso no es válido.');
    const cantidad = peso !== null ? 1 : dto?.cantidad == null ? 1 : Number(dto.cantidad);
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 999) throw new BadRequestException('La cantidad va de 1 a 999.');
    const comoCajas = dto?.como_cajas === true;
    const sueltas = dto?.sueltas === true;
    const userId = this.usuario();

    return this.tk.run(async (trx) => {
      const chk = await this.checadoMio(trx, checkId, userId);
      const lineas = (await trx('commercial.order_check_lines').where({ check_id: chk.id })) as Linea[];
      const porSku = new Map(lineas.filter((l) => l.sku).map((l) => [String(l.sku), l]));
      const responder = async (resultado: ChecadoEscaneoResponse['resultado'], mensaje: string, producto: string | null) =>
        ({ resultado, mensaje, producto, pedido: await this.cargar(trx, chk.id) });

      const res = resolverCodigo(code, await kdiiPorCodigo(trx, chk.sucursal, code), new Set(porSku.keys()));
      if (res.tipo === 'desconocido') return responder('desconocido', `El código ${code} no está en el catálogo de Kepler de esta sucursal.`, null);
      if (res.tipo === 'ambiguo') return responder('ambiguo', `El código ${code} lo tienen varios productos (${res.candidatos.join(', ')}). Escanea otra etiqueta del producto.`, null);
      const r = res.resuelto;
      const linea = porSku.get(r.sku);

      if (!linea) {
        await trx('commercial.check_scans').insert({
          check_id: chk.id, code, sku: r.sku, unidad: r.unidad, factor: r.factor,
          qty_units: cantidad, qty_base: r3(cantidad * r.factor), kind: 'ajeno', scanned_by: userId,
        });
        return responder('ajeno', `${r.nombre ?? r.sku} no va en este pedido. Sepáralo.`, r.nombre);
      }
      const nombre = linea.product_name ?? r.sku;

      // Qué se está contando: una caja cerrada (por su etiqueta, porque el pedido es en cajas [GP.ST.15], o la
      // pieza con "son cajas") o paquetería suelta que va a la caja P.
      const esperado = Number(linea.qty_expected);
      const antes = Number(linea.qty_checked);
      let unidad = r.unidad;
      let factor = r.factor;
      if (comoCajas) {
        if (!linea.unidad_mayor || linea.factor_mayor == null) {
          return responder('no_es_caja', `${nombre} no viene en caja cerrada: escanéalo como pieza o paquete.`, nombre);
        }
        unidad = linea.unidad_mayor;
        factor = Number(linea.factor_mayor);
      } else if (peso === null) {
        const fp = linea.factor_pedida == null ? null : Number(linea.factor_pedida);
        const u = unidadDeLectura({ unidad, factor }, { unidad_pedida: linea.unidad_pedida, factor_pedida: fp }, cantidad, esperado - antes, sueltas);
        unidad = u.unidad;
        factor = u.factor;
      }
      const kind: 'mayor' | 'menor' = comoCajas || esCerrada(unidad) ? 'mayor' : 'menor';

      // Se vende por kilo y va suelto: manda la báscula.
      let qtyBase = r3(cantidad * factor);
      const pesado = linea.se_pesa && kind === 'menor' && factor === 1;
      if (pesado) {
        if (peso === null) return responder('pide_peso', `Pesa ${nombre} y escribe los kilos.`, nombre);
        qtyBase = r3(peso);
      }

      // Lo que sobra NO se registra: físicamente se regresa a su lugar.
      if (excede(esperado, antes, qtyBase, linea.se_pesa)) {
        const fp = linea.factor_pedida == null ? null : Number(linea.factor_pedida);
        const en = (n: number) => cantidadEnUnidad(n, linea.qty_unit, linea.unidad_pedida, fp);
        // Ya completo: lo que llega sobra. Si NO estaba completo, el escaneo con cantidad se pasó: decir
        // "ya van completas" era falso (prueba visual: llevaba 0 de 20 y escaneó 21).
        const mensaje = cuadraChecado(esperado, antes, linea.se_pesa)
          ? `Ya van completas: ${en(esperado)} de ${nombre}. Esto sobra: regrésalo a su lugar (no se contó).`
          : `Con ${en(qtyBase)} te pasas: el pedido es de ${en(esperado)} y llevas ${en(antes)} de ${nombre}. No se contó: revisa la cantidad.`;
        return responder('sobra', mensaje, nombre);
      }

      const paquete = kind === 'menor' ? await this.cajaAbierta(trx, chk.id, userId) : null;
      await trx('commercial.check_scans').insert({
        check_id: chk.id, line_id: linea.id, package_id: paquete, code, sku: r.sku, unidad, factor,
        qty_units: cantidad, qty_base: qtyBase, kind, weight_kg: pesado ? qtyBase : null, scanned_by: userId,
      });
      await trx('commercial.order_check_lines').where({ id: linea.id }).update({ qty_checked: r3(antes + qtyBase), updated_at: trx.fn.now() });

      // El aviso dice cuánto LLEVAS del pedido: dos lecturas iguales seguidas dejaban el mismo texto
      // ("+1 PAQ · …") y el checador no sabía si la segunda había entrado (prueba visual, 2026-10-10).
      const cuanto = pesado ? `${qtyBase} kg` : `${cantidad} ${unidad ?? ''}`.trim();
      const pedido = await this.cargar(trx, chk.id);
      const ren = pedido.renglones.find((x) => x.id === linea.id);
      const lleva = ren ? ` · llevas ${ren.llevas_texto} de ${ren.pedido_texto}` : '';
      return { resultado: 'ok' as const, mensaje: `+${cuanto} · ${nombre}${kind === 'menor' ? ' → caja P' : ''}${lleva}`, producto: nombre, pedido };
    });
  }

  async deshacer(checkId: string, scanId: string): Promise<ChecadoPedido> {
    if (!UUID_RE.test(scanId || '')) throw new BadRequestException('Escaneo inválido.');
    const userId = this.usuario();
    return this.tk.run(async (trx) => {
      const chk = await this.checadoMio(trx, checkId, userId);
      const scan = await trx('commercial.check_scans').where({ id: scanId, check_id: chk.id }).whereNull('undone_at').forUpdate().first();
      if (!scan) throw new ConflictException('Ese escaneo ya se deshizo.');
      if (scan.package_id) {
        const caja = await trx('commercial.check_packages').where({ id: scan.package_id }).first('status', 'numero');
        if (caja?.status === 'cerrada') throw new ConflictException(`La caja P${caja.numero} ya se cerró: ese escaneo ya no se deshace.`);
      }
      await trx('commercial.check_scans').where({ id: scanId }).update({ undone_at: trx.fn.now() });
      if (scan.line_id) {
        await trx.raw(`UPDATE commercial.order_check_lines SET qty_checked = GREATEST(0, qty_checked - ?), updated_at = now() WHERE id = ?`, [Number(scan.qty_base), scan.line_id]);
      }
      return this.cargar(trx, chk.id);
    });
  }

  async cerrarCaja(checkId: string): Promise<ChecadoCerrarCajaResponse> {
    const userId = this.usuario();
    return this.tk.run(async (trx) => {
      const chk = await this.checadoMio(trx, checkId, userId);
      const etiqueta = await this.cerrarAbierta(trx, chk);
      if (!etiqueta) throw new ConflictException('No hay una caja P con paquetería para cerrar.');
      return { etiqueta, pedido: await this.cargar(trx, chk.id) };
    });
  }

  /**
   * `[GP.ST.5]` El checador confirma un cambio del surtido: «Cuadra» o «No cuadra» con motivo (`MOTIVOS_CAJA`).
   * Sólo sobre un cambio que existe en ESTE checado abierto y suyo. Volver a confirmarlo cambia el veredicto (queda el
   * último, con quién y cuándo): el checado sigue abierto.
   */
  async revisarCambio(checkId: string, productId: string, dto: ChecadoRevisarCambioDto): Promise<ChecadoPedido> {
    if (!UUID_RE.test(productId || '')) throw new BadRequestException('Producto inválido.');
    const err = errorDeRevision(dto);
    if (err) throw new BadRequestException(err);
    const userId = this.usuario();
    return this.tk.run(async (trx) => {
      const chk = await this.checadoMio(trx, checkId, userId);
      if (!(await hayRevisiones(trx))) throw new ConflictException('La revisión de cambios todavía no está disponible en este servidor.');
      const cambios = await leerCambios(trx, chk.id, REGLAS_CAMBIO);
      if (!cambios?.some((c) => c.product_id === productId)) throw new NotFoundException('Ese producto no tiene un cambio del surtido en este pedido.');
      const noCuadra = dto.verdict === 'no_cuadra';
      const nota = noCuadra ? String(dto.note ?? '').trim() || null : null;
      await trx.raw(
        `INSERT INTO commercial.order_check_change_reviews
           (check_id, product_id, verdict, reason_code, note, reviewed_by, reviewed_at, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, now(), ?, ?)
         ON CONFLICT (tenant_id, check_id, product_id) DO UPDATE
           SET verdict = EXCLUDED.verdict, reason_code = EXCLUDED.reason_code, note = EXCLUDED.note,
               reviewed_by = EXCLUDED.reviewed_by, reviewed_at = now(), updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [chk.id, productId, dto.verdict, noCuadra ? String(dto.reason_code).trim() : null, nota, userId, userId, userId],
      );
      return this.cargar(trx, chk.id);
    });
  }

  async terminar(checkId: string, dto: ChecadoTerminarDto): Promise<ChecadoTerminarResponse> {
    const userId = this.usuario();
    const espera = dto?.wait_location ? String(dto.wait_location).trim().slice(0, 40) : null;
    const tenantId = this.tenantCtx.requireTenantId();
    let aKepler = false;
    const res = await this.tk.run(async (trx) => {
      const chk = await this.checadoMio(trx, checkId, userId);
      const etiquetaP = await this.cerrarAbierta(trx, chk);
      await this.descartarCajaVacia(trx, chk.id);

      const pedido = await this.cargar(trx, chk.id);
      // [GP.ST.5] Un cambio del surtido sin confirmar no deja terminar (la transacción se revierte entera).
      const faltan = sinConfirmar(pedido.cambios);
      if (faltan > 0) {
        throw new ConflictException(faltan === 1
          ? 'Falta confirmar 1 cambio del surtido: marca «Cuadra» o «No cuadra» antes de terminar.'
          : `Faltan confirmar ${faltan} cambios del surtido: marca «Cuadra» o «No cuadra» en cada uno antes de terminar.`);
      }
      const cambiosNoCuadran = noCuadran(pedido.cambios).map((c) => ({
        sku: c.sku, producto: c.producto, pedido_texto: c.pedido_texto, surtido_texto: c.surtido_texto, motivo_texto: c.revision?.motivo_texto ?? '',
      }));
      const diferencias = pedido.renglones
        .filter((l) => l.estado !== 'completo')
        .map((l) => ({
          sku: l.sku, producto: l.producto, unidad: l.unidad, esperado: l.esperado, checado: l.checado,
          pedido_texto: l.pedido_texto, checado_texto: l.llevas_texto,
        }));
      const cajasP = pedido.cajas_p.filter((c) => c.status === 'cerrada').length;

      await trx('commercial.order_checks').where({ id: chk.id }).update({
        status: 'checado', finished_at: trx.fn.now(), wait_location: espera, updated_at: trx.fn.now(), updated_by: userId,
      });
      // [GP.ST.14] (D-T17 a) Todas las etiquetas salen aquí: las de las cajas P también, con su lugar «n/N».
      await trx('commercial.check_packages').where({ check_id: chk.id, status: 'cerrada' }).whereNull('label_printed_at')
        .update({ label_printed_at: trx.fn.now(), updated_at: trx.fn.now() });
      // [GP.12.4] Sin diferencias y con el interruptor de su sucursal encendido: queda pedida la escritura de CHECADO
      // en Kepler, en ESTA transacción (ley 6). Con diferencias no se escribe todavía (D27, segundo tiempo).
      aKepler = await this.keplerChecado.encolar(trx, tenantId, {
        check_id: chk.id, sucursal: chk.kepler_sucursal, serie: chk.kepler_serie, folio: chk.kepler_folio,
        // [GP.ST.5] «No cuadra» es diferencia: el checado no va a Kepler en el primer tiempo.
        renglones: pedido.renglones.length, diferencias: diferencias.length + cambiosNoCuadran.length, checked_by: userId,
      });
      const { etiquetas_cj, cajas_p } = await this.etiquetasDelPedido(trx, chk);
      this.logger.log(`[GP.4] checado terminado ${chk.order_code}: ${diferencias.length} diferencia(s), ${cajasP} caja(s) P, ${etiquetas_cj.length + cajas_p.length} bulto(s)`);
      return {
        order_code: chk.order_code,
        destino: chk.destino_nombre,
        diferencias,
        etiquetas_cj,
        etiqueta_p: etiquetaP ? (cajas_p.find((c) => c.id === etiquetaP.id) ?? etiquetaP) : null,
        etiquetas_p: cajas_p,
        cajas_p: cajasP,
        ...(cambiosNoCuadran.length ? { cambios_no_cuadran: cambiosNoCuadran } : {}),
      };
    });
    // Ya con el checado guardado: la pasada lleva a Kepler lo encolado. Si falla, la fila queda pendiente y la toma la
    // siguiente; el checador no espera a Kepler.
    // [GP.12.6] Las tres pasadas, haya entrado algo o no: lo pendiente de cualquier etapa se reintenta con este acto.
    if (this.keplerPasadas) {
      void this.keplerPasadas.correr(tenantId, 'terminar un checado');
    } else if (aKepler) {
      void this.keplerChecado.pasada(tenantId)
        .catch((e: unknown) => this.logger.error(`[GP.12.4] la pasada de checado → Kepler falló: ${(e as Error)?.message}`));
    }
    return res;
  }

  /**
   * El checador suelta el pedido (se tiene que ir, se equivocó de pedido): vuelve a la fila para
   * que lo tome otro, que lo checa desde cero. Lo escaneado queda en la bitácora del checado
   * cancelado; no se borra nada.
   */
  async soltar(checkId: string): Promise<{ id: string; soltado: true }> {
    const userId = this.usuario();
    return this.tk.run(async (trx) => {
      const chk = await this.checadoMio(trx, checkId, userId);
      await trx('commercial.order_checks').where({ id: chk.id }).update({
        status: 'cancelado',
        notes: trx.raw(`concat_ws(' · ', notes, ?::text)`, ['[GP.4] soltado por el checador']),
        updated_at: trx.fn.now(),
        updated_by: userId,
      });
      return { id: chk.id, soltado: true };
    });
  }

  /** Las etiquetas de un pedido ya checado por quien consulta, para reimprimir. */
  async etiquetas(checkId: string): Promise<ChecadoEtiquetasResponse> {
    if (!UUID_RE.test(checkId || '')) throw new BadRequestException('Checado inválido.');
    const userId = this.usuario();
    return this.tk.run(async (trx) => {
      const chk = await trx('commercial.order_checks').where({ id: checkId }).first('id', 'assigned_to', 'order_code', 'destino_nombre');
      if (!chk) throw new NotFoundException('Checado no encontrado.');
      if (chk.assigned_to !== userId) throw new ConflictException('Ese pedido lo checó otra persona.');
      const { etiquetas_cj, cajas_p } = await this.etiquetasDelPedido(trx, chk);
      return { order_code: chk.order_code, destino: chk.destino_nombre, etiquetas_cj, cajas_p };
    });
  }

  // ── Internos ─────────────────────────────────────────────────────────────────────────────

  private usuario(): string {
    const id = this.tenantCtx.get()?.userId;
    if (!id) throw new ForbiddenException('Sin usuario.');
    return id;
  }

  private async almacenParaEscribir(warehouseId: string): Promise<{ id: string; code: string }> {
    if (!UUID_RE.test(warehouseId || '')) throw new BadRequestException('warehouse_id inválido');
    const w: { id: string; code: string | null } | undefined = await this.tk.run((trx) =>
      trx('commercial.warehouses').where({ id: warehouseId }).whereNull('deleted_at').first('id', 'code'),
    );
    const code = String(w?.code ?? '').trim();
    if (!w || !/^\d{2}$/.test(code)) throw new NotFoundException('Almacén no encontrado.');
    const visibles = this.scope.intersect(await this.scope.current('almacen'), 'warehouse', null);
    if (visibles !== null && ![...visibles].includes(code)) throw new NotFoundException('Almacén no encontrado.');
    await this.scope.assertCanWrite('warehouse', code, 'almacen');
    return { id: w.id, code };
  }

  /** El checado, sólo si lo trae quien llama y sigue abierto. Toma candado de fila. */
  private async checadoMio(trx: Knex.Transaction, checkId: string, userId: string): Promise<Chk> {
    if (!UUID_RE.test(checkId || '')) throw new BadRequestException('Checado inválido.');
    const chk = await trx('commercial.order_checks as oc')
      .join('commercial.warehouses as w', 'w.id', 'oc.warehouse_id')
      .where('oc.id', checkId)
      .forUpdate('oc')
      .first('oc.id', 'oc.status', 'oc.assigned_to', 'oc.order_code', 'oc.destino_nombre', trx.raw('btrim(w.code) AS sucursal'),
        'oc.kepler_sucursal', 'oc.kepler_serie', 'oc.kepler_folio');
    if (!chk) throw new NotFoundException('Checado no encontrado.');
    if (chk.assigned_to !== userId) throw new ConflictException('Este pedido lo está checando otra persona.');
    if (chk.status !== 'en_checado') throw new ConflictException(`Este checado ya está ${chk.status}.`);
    return chk as Chk;
  }

  /** La caja P abierta del checado; si no hay, abre la siguiente (P1, P2…). */
  private async cajaAbierta(trx: Knex.Transaction, checkId: string, userId: string): Promise<string> {
    const abierta = await trx('commercial.check_packages').where({ check_id: checkId, status: 'abierta' }).first('id');
    if (abierta) return abierta.id;
    const { rows } = await trx.raw(`SELECT coalesce(max(numero), 0) + 1 AS n FROM commercial.check_packages WHERE check_id = ?`, [checkId]);
    const [nueva] = await trx('commercial.check_packages').insert({ check_id: checkId, numero: Number(rows[0].n), created_by: userId }).returning('id');
    return (nueva as { id: string }).id;
  }

  /**
   * Cierra la caja P abierta si lleva algo, y devuelve lo que lleva. null = no había o iba vacía.
   * `[GP.ST.14]` (D-T17 a) Cerrarla ya no la etiqueta: su número «n/N» depende del total del pedido, que sólo
   * se sabe al terminar; `label_printed_at` lo pone `terminar`.
   */
  private async cerrarAbierta(trx: Knex.Transaction, chk: { id: string; order_code: string; destino_nombre: string | null }): Promise<ChecadoEtiquetaP | null> {
    const caja = await trx('commercial.check_packages').where({ check_id: chk.id, status: 'abierta' }).forUpdate().first('id', 'numero');
    if (!caja) return null;
    const { rows } = await trx.raw(
      `SELECT coalesce(sum(qty_units), 0) AS articulos, count(DISTINCT line_id)::int AS productos
         FROM commercial.check_scans WHERE package_id = ? AND undone_at IS NULL`,
      [caja.id],
    );
    if (Number(rows[0].articulos) <= 0) return null;
    await trx('commercial.check_packages').where({ id: caja.id }).update({
      status: 'cerrada', closed_at: trx.fn.now(), updated_at: trx.fn.now(),
    });
    return { id: caja.id, numero: Number(caja.numero), order_code: chk.order_code, destino: chk.destino_nombre, articulos: r3(Number(rows[0].articulos)), productos: Number(rows[0].productos) };
  }

  /**
   * Una caja P abierta que quedó vacía (todo lo que llevaba se deshizo) no se queda colgada. Sus
   * escaneos deshechos se borran primero: apuntan a la caja, y un escaneo de paquetería no puede
   * quedar sin caja (CHECK de la migración). Sin esto, Terminar fallaba y el pedido se atoraba.
   */
  private async descartarCajaVacia(trx: Knex.Transaction, checkId: string): Promise<void> {
    const abiertas = await trx('commercial.check_packages').where({ check_id: checkId, status: 'abierta' }).pluck('id');
    if (!abiertas.length) return;
    await trx('commercial.check_scans').whereIn('package_id', abiertas).whereNotNull('undone_at').del();
    await trx('commercial.check_packages')
      .whereIn('id', abiertas)
      .whereNotExists(trx('commercial.check_scans as s').whereRaw('s.package_id = commercial.check_packages.id'))
      .del();
  }

  /** `[GP.ST.14]` Todas las etiquetas del pedido con una sola cuenta de bultos: lo cerrado y luego las cajas P. */
  private async etiquetasDelPedido(
    trx: Knex.Transaction,
    chk: { id: string; order_code: string; destino_nombre: string | null },
  ): Promise<{ etiquetas_cj: ChecadoEtiquetaCJ[]; cajas_p: ChecadoEtiquetaP[] }> {
    const { rows } = await trx.raw(
      `SELECT c.id, c.numero, coalesce(sum(s.qty_units), 0) AS articulos, count(DISTINCT s.line_id)::int AS productos
         FROM commercial.check_packages c
         LEFT JOIN commercial.check_scans s ON s.package_id = c.id AND s.undone_at IS NULL
        WHERE c.check_id = ? AND c.status = 'cerrada'
        GROUP BY c.id, c.numero ORDER BY c.numero`,
      [chk.id],
    );
    const cajas: ChecadoEtiquetaP[] = (rows as Array<{ id: string; numero: number; articulos: string; productos: number }>).map((r) => ({
      id: r.id, numero: Number(r.numero), order_code: chk.order_code, destino: chk.destino_nombre,
      articulos: r3(Number(r.articulos)), productos: Number(r.productos),
    }));
    const etiquetas_cj = await this.etiquetasCJDe(trx, chk.id, cajas.length);
    return { etiquetas_cj, cajas_p: etiquetasPEnPedido(cajas, etiquetas_cj.length) };
  }

  private async etiquetasCJDe(trx: Knex.Transaction, checkId: string, cajasP = 0): Promise<ChecadoEtiquetaCJ[]> {
    const { rows } = await trx.raw(
      `SELECT l.sku, l.product_name, s.unidad, sum(s.qty_units) AS cajas
         FROM commercial.check_scans s
         JOIN commercial.order_check_lines l ON l.id = s.line_id
        WHERE s.check_id = ? AND s.kind = 'mayor' AND s.undone_at IS NULL
        GROUP BY l.sku, l.product_name, s.unidad
        ORDER BY l.product_name, l.sku`,
      [checkId],
    );
    return etiquetasCJ((rows as Array<{ sku: string | null; product_name: string | null; unidad: string | null; cajas: string }>)
      .map((r) => ({ sku: r.sku, producto: r.product_name, unidad: r.unidad, cajas: Number(r.cajas) })), cajasP);
  }

  /** Los renglones del checado: lo surtido (ya en Kepler) + la caja cerrada del producto en Kepler. */
  private async crearRenglones(trx: Knex.Transaction, checkId: string, waveId: string, orderId: string, sucursal: string): Promise<void> {
    const { rows } = await trx.raw(
      `SELECT wol.product_id, p.sku, p.nombre, wol.qty_unit, coalesce(wa.qty_allocated, 0) AS esperado, wl.picked_by,
              wol.qty_requested, wol.qty_presentacion, wol.unidad_presentacion
         FROM commercial.wave_order_lines wol
         LEFT JOIN catalog.products p ON p.id = wol.product_id
         LEFT JOIN commercial.wave_allocations wa ON wa.wave_id = wol.wave_id AND wa.order_id = wol.order_id AND wa.product_id = wol.product_id
         LEFT JOIN commercial.wave_lines wl ON wl.wave_id = wol.wave_id AND wl.product_id = wol.product_id
        WHERE wol.wave_id = ? AND wol.order_id = ?`,
      [waveId, orderId],
    );
    const renglones = (rows as Array<{
      product_id: string; sku: string | null; nombre: string | null; qty_unit: string | null; esperado: string; picked_by: string | null;
      qty_requested: string; qty_presentacion: string | null; unidad_presentacion: string | null;
    }>).filter((r) => Number(r.esperado) > TOL);
    if (!renglones.length) return;
    const kdii = new Map((await kdiiPorSku(trx, sucursal, renglones.map((r) => r.sku).filter((s): s is string => !!s))).map((f) => [f.sku, f]));
    await trx('commercial.order_check_lines').insert(
      renglones.map((r) => {
        const f = r.sku ? kdii.get(r.sku) : undefined;
        const mayor = f ? unidadMayor(f) : null;
        // La unidad del pedido (congelada al arrancar el surtido, GP.3): "3 BOL" = 60 PZA → 20.
        const pres = Number(r.qty_presentacion) || 0;
        const factorPedida = pres > 0 && r.unidad_presentacion ? r3(Number(r.qty_requested) / pres) : null;
        return {
          check_id: checkId,
          product_id: r.product_id,
          sku: r.sku,
          product_name: (r.nombre ?? f?.nombre ?? '').slice(0, 200) || null,
          qty_unit: r.qty_unit ? r.qty_unit.slice(0, 20) : null,
          qty_expected: Number(r.esperado),
          unidad_mayor: mayor?.unidad ? mayor.unidad.slice(0, 20) : null,
          factor_mayor: mayor?.factor ?? null,
          se_pesa: String(r.qty_unit ?? '').toUpperCase() === 'KG',
          picked_by: r.picked_by,
          unidad_pedida: factorPedida ? String(r.unidad_presentacion).toUpperCase().slice(0, 20) : null,
          factor_pedida: factorPedida,
        };
      }),
    );
  }

  /** El checado como lo ve la pantalla. */
  private async cargar(trx: Knex.Transaction, checkId: string): Promise<ChecadoPedido> {
    const chk = await trx('commercial.order_checks as oc')
      .join('commercial.warehouses as w', 'w.id', 'oc.warehouse_id')
      .where('oc.id', checkId)
      .first('oc.id', 'oc.order_code', 'oc.destino_nombre', 'oc.warehouse_id', 'oc.started_at', trx.raw('btrim(w.code) AS sucursal'));
    if (!chk) throw new NotFoundException('Checado no encontrado.');

    const { rows: ls } = await trx.raw(
      `SELECT l.id, l.sku, l.product_name, l.qty_unit, l.qty_expected, l.qty_checked, l.unidad_mayor, l.factor_mayor, l.se_pesa,
              l.unidad_pedida, l.factor_pedida,
              coalesce(sum(s.qty_units) FILTER (WHERE s.kind = 'mayor'), 0) AS cajas,
              coalesce(sum(s.qty_base) FILTER (WHERE s.kind = 'menor'), 0) AS sueltas
         FROM commercial.order_check_lines l
         LEFT JOIN commercial.check_scans s ON s.check_id = l.check_id AND s.line_id = l.id AND s.undone_at IS NULL
        WHERE l.check_id = ?
        GROUP BY l.id
        ORDER BY l.product_name, l.sku`,
      [checkId],
    );
    const renglones: ChecadoRenglon[] = (ls as Array<Linea & { cajas: string; sueltas: string }>).map((l) => {
      const esperado = Number(l.qty_expected);
      const checado = Number(l.qty_checked);
      const f = l.factor_mayor == null ? null : Number(l.factor_mayor);
      const cajasEsp = f && f > 0 ? esperado / f : null;
      const base = {
        id: l.id,
        sku: l.sku,
        producto: l.product_name,
        unidad: l.qty_unit,
        esperado,
        checado,
        unidad_mayor: l.unidad_mayor,
        factor_mayor: f,
        esperado_mayor: cajasEsp !== null && Math.abs(cajasEsp - Math.round(cajasEsp)) <= TOL ? Math.round(cajasEsp) : null,
        checado_mayor: Number(l.cajas) || 0,
        checado_sueltas: r3(Number(l.sueltas) || 0),
        se_pesa: !!l.se_pesa,
        estado: estadoRenglon(esperado, checado, !!l.se_pesa),
        unidad_pedida: l.unidad_pedida,
        factor_pedida: l.factor_pedida == null ? null : Number(l.factor_pedida),
      };
      return { ...base, ...textosRenglon(base) };
    });

    const { rows: cajas } = await trx.raw(
      `SELECT c.id, c.numero, c.status, s.sku, l.product_name, s.unidad, sum(s.qty_units) AS cantidad
         FROM commercial.check_packages c
         LEFT JOIN commercial.check_scans s ON s.package_id = c.id AND s.undone_at IS NULL
         LEFT JOIN commercial.order_check_lines l ON l.id = s.line_id
        WHERE c.check_id = ?
        GROUP BY c.id, c.numero, c.status, s.sku, l.product_name, s.unidad
        ORDER BY c.numero, l.product_name`,
      [checkId],
    );
    const porCaja = new Map<string, ChecadoCajaP>();
    for (const r of cajas as Array<{ id: string; numero: number; status: 'abierta' | 'cerrada'; sku: string | null; product_name: string | null; unidad: string | null; cantidad: string | null }>) {
      const c = porCaja.get(r.id) ?? { id: r.id, numero: Number(r.numero), status: r.status, contenido: [] };
      if (r.cantidad != null && Number(r.cantidad) > 0) c.contenido.push({ sku: r.sku, producto: r.product_name, unidad: r.unidad, cantidad: r3(Number(r.cantidad)) });
      porCaja.set(r.id, c);
    }

    // El último que CUENTA: lo ajeno no suma (ya se avisó con su nombre), así que "Deshacer"
    // siempre deshace algo contado.
    const ultimo = await trx('commercial.check_scans as s')
      .leftJoin('commercial.order_check_lines as l', 'l.id', 's.line_id')
      .leftJoin('commercial.check_packages as c', 'c.id', 's.package_id')
      .where('s.check_id', checkId)
      .whereNull('s.undone_at')
      .whereNot('s.kind', 'ajeno')
      .orderBy('s.scanned_at', 'desc')
      .first('s.id', 's.unidad', 's.qty_units', 's.kind', 's.sku', 's.weight_kg', 'l.product_name', 'c.status as caja_status');

    return {
      id: chk.id,
      order_code: chk.order_code,
      destino: chk.destino_nombre,
      sucursal: chk.sucursal,
      warehouse_id: chk.warehouse_id,
      started_at: new Date(chk.started_at).toISOString(),
      renglones,
      cajas_p: [...porCaja.values()],
      cambios: await leerCambios(trx, checkId, REGLAS_CAMBIO),
      ultimo_escaneo: ultimo
        ? {
            id: ultimo.id,
            producto: ultimo.product_name ?? ultimo.sku,
            // Si se pesó, lo que cuenta son los kilos, no "1 KG".
            unidad: ultimo.weight_kg != null ? 'kg' : ultimo.unidad,
            cantidad: ultimo.weight_kg != null ? r3(Number(ultimo.weight_kg)) : Number(ultimo.qty_units),
            kind: ultimo.kind,
            deshacible: ultimo.caja_status !== 'cerrada',
          }
        : null,
    };
  }
}
