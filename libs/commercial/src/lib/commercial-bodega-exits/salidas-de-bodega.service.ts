import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  diaMxDeInstante,
  esFechaValida,
  fechaDeCaja,
  HAY_UNA_MAS_VIEJA,
  MAX_MOTIVO_CANCELACION,
  MAX_SALIDAS_POR_DIA,
  piezasDeSalida,
  sucursalesParaRecibir,
  validarSalidaDeBodega,
  validarSalidaDeCaja,
  warehouseName,
  type BuscarProductoParaSalidaResponse,
  type CajasEnBodegaResponse,
  type CajasPorCaducidad,
  type HayUnaMasViejaError,
  type ProductoParaSalida,
  type RegistrarSalidaDeBodegaRequest,
  type RegistrarSalidaDeBodegaResponse,
  type RegistrarSalidaDeCajaRequest,
  type SalidaDeBodega,
  type SalidasDelDiaResponse,
  type SucursalesDeSalidaResponse,
  type UnidadDeSalida,
} from '@megadulces/contracts';
import { factorDeLaEscalera, type FilaDeEscalera } from '../commercial-inventory/presentaciones/presentaciones.lectura';
import { unidadCanonica } from '../commercial-inventory/presentaciones/presentaciones';
import { ReceivingBoxesService, sucursalActualSql } from '../commercial-receiving/receiving-boxes.service';
import { AREA_RECEPCION } from '../commercial-receiving/recepcion-por-oc.area';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

const COLS = `id, sucursal, sku, nombre, unidad, unidad_base, factor, cantidad, piezas,
  to_char(caducidad, 'YYYY-MM-DD') AS caducidad, sin_caducidad, to_char(dia, 'YYYY-MM-DD') AS dia, estado,
  created_by, created_at, cancelada_by, cancelada_at, cancelada_motivo,
  (SELECT rb.numero::text FROM commercial.receiving_boxes rb WHERE rb.id = box_id) AS numero_caja,
  (SELECT rb.numero::text FROM commercial.receiving_boxes rb WHERE rb.id = skipped_box_id) AS numero_caja_mas_vieja`;

/**
 * `[SDB.5]` La caja `alias` sigue en la bodega de la sucursal `?`: vigente, está ahí (su último traspaso, DT43) y no tiene una
 * salida viva. Lleva UN parámetro: la sucursal.
 */
const enBodegaSql = (alias: string) => `${alias}.estado = 'vigente'
   AND ${sucursalActualSql(alias)} = ?
   AND NOT EXISTS (SELECT 1 FROM commercial.bodega_exits x WHERE x.box_id = ${alias}.id AND x.estado = 'registrada')`;

interface FilaSalida {
  id: string;
  sucursal: string;
  sku: string;
  nombre: string | null;
  unidad: string;
  unidad_base: string;
  factor: string | number | null;
  cantidad: string | number;
  piezas: string | number | null;
  caducidad: string | null;
  sin_caducidad: boolean;
  numero_caja: string | null;
  numero_caja_mas_vieja?: string | null;
  dia: string;
  estado: 'registrada' | 'cancelada';
  created_by: string;
  created_at: Date | string;
  cancelada_by: string | null;
  cancelada_at: Date | string | null;
  cancelada_motivo: string | null;
}

interface FilaEscalera extends FilaDeEscalera {
  sku: string;
}

const iso = (v: Date | string | null): string | null => (v == null ? null : new Date(v).toISOString());
const num = (v: string | number | null): number | null => (v == null ? null : Number(v));

export function salidaDeFila(f: FilaSalida): SalidaDeBodega {
  return {
    id: f.id, sucursal: f.sucursal, sku: f.sku, nombre: f.nombre, unidad: f.unidad, unidad_base: f.unidad_base,
    factor: num(f.factor), cantidad: Number(f.cantidad), piezas: num(f.piezas),
    caducidad: f.caducidad, sin_caducidad: f.sin_caducidad, numero_caja: f.numero_caja ?? null,
    numero_caja_mas_vieja: f.numero_caja_mas_vieja ?? null, dia: f.dia, estado: f.estado,
    registrada_por: f.created_by, registrada_at: iso(f.created_at) as string,
    cancelada_por: f.cancelada_by, cancelada_at: iso(f.cancelada_at), motivo_cancelacion: f.cancelada_motivo,
  };
}

/**
 * Las unidades en que se puede sacar un producto, de la más grande a la base, leídas de la escalera de Kepler con el
 * mismo árbitro del conteo y de la recepción (`factorDeLaEscalera`). Una unidad cuyo factor la ficha no confirma se
 * ofrece igual, con `factor: null`: la salida se registra y sus piezas quedan declaradas como no calculadas.
 */
export function unidadesDeLaEscalera(filas: readonly FilaDeEscalera[], base: string): UnidadDeSalida[] {
  const r: UnidadDeSalida[] = [{ unidad: base, factor: 1, base: true }];
  const vistas = new Set([unidadCanonica(base)]);
  for (const f of filas) {
    for (const rotulo of [f.u2_label, f.u3_label]) {
      const u = String(rotulo ?? '').trim().toUpperCase();
      if (!u || vistas.has(unidadCanonica(u))) continue;
      vistas.add(unidadCanonica(u));
      const e = factorDeLaEscalera(filas, u);
      r.push({ unidad: u, factor: e.estado === 'resuelto' ? e.factor : null, base: false });
    }
  }
  return r.sort((a, b) => (b.factor ?? 0) - (a.factor ?? 0));
}

/**
 * `[SDB.1]` **Salidas de bodega** (fase SDB).
 *
 *  · El almacenista registra lo que saca de la bodega: producto, cantidad con su unidad, caducidad o «sin fecha».
 *    El servidor recalcula el factor y las piezas con la ficha de Kepler; la pantalla sólo dice qué unidad escogió.
 *  · Repetir el envío no duplica (llave `request_key`, ley 6). Lo registrado no se edita ni se borra: se cancela con
 *    motivo (ley 3).
 *  · Sólo control: no mueve existencia, no toca el inventario ni los lotes, y no escribe en Kepler.
 *  · Alcance por sucursal con ScopeService en el área almacén (ADR-050); la RLS forzada aísla el tenant.
 */
@Injectable()
export class SalidasDeBodegaService {
  private readonly logger = new Logger(SalidasDeBodegaService.name);

  constructor(
    private readonly tenantKnex: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
    private readonly cajas: ReceivingBoxesService,
  ) {}

  /** Las sucursales que la persona puede ver; `puede_registrar` dice si además escribe (lo decide el controller). */
  async sucursales(tieneLlaveDeRegistro: boolean): Promise<SucursalesDeSalidaResponse> {
    const alcance = await this.scope.current(AREA_RECEPCION);
    const sucursales = sucursalesParaRecibir((c) => this.scope.canRead(alcance, 'warehouse', c));
    const escribe = sucursales.some((s) => this.scope.canWrite(alcance, 'warehouse', s.codigo));
    return { sucursales, puede_registrar: tieneLlaveDeRegistro && escribe };
  }

  /** Busca por código, SKU o nombre (la misma búsqueda de la recepción) y agrega las unidades de cada producto. */
  async buscarProducto(sucursalRaw: string, q: string): Promise<BuscarProductoParaSalidaResponse> {
    const sucursal = this.sucursal(sucursalRaw);
    const r = await this.cajas.buscarProducto(sucursal, q);
    if (!r.productos.length) return { productos: [], por: r.por, has_more: r.has_more };
    const productos = await this.tenantKnex.run(async (trx) => {
      const escaleras = await this.escaleras(trx, sucursal, r.productos.map((p) => p.sku));
      return r.productos.map((p): ProductoParaSalida => ({
        sku: p.sku, nombre: p.nombre, unidad_base: p.unidad_base,
        unidades: unidadesDeLaEscalera(escaleras.get(p.sku) ?? [], p.unidad_base),
      }));
    });
    return { productos, por: r.por, has_more: r.has_more };
  }

  async registrar(body: RegistrarSalidaDeBodegaRequest): Promise<RegistrarSalidaDeBodegaResponse> {
    const problema = validarSalidaDeBodega(body);
    if (problema) throw new BadRequestException(problema);
    const sucursal = String(body.sucursal).trim();
    const sku = String(body.sku).trim().toUpperCase();
    await this.scope.assertCanWrite('warehouse', sucursal, AREA_RECEPCION);
    const tenantId = this.tenantCtx.requireTenantId();
    const quien = this.quien() ?? 'sin usuario';
    const dia = diaMxDeInstante(new Date());
    if (!dia) throw new Error('[SDB.1] no se pudo calcular el día de hoy en la Ciudad de México');
    const llave = String(body.request_key).trim().toLowerCase();
    const cantidad = Number(body.cantidad);
    const caducidad = body.sin_caducidad ? null : String(body.caducidad).trim();

    return this.tenantKnex.run(async (trx) => {
      // El mismo envío, otra vez (doble toque, red que reintenta): se devuelve lo que ya quedó.
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`icr.sb1:salida:${tenantId}:${llave}`]);
      const { rows: previas } = await trx.raw(`SELECT ${COLS} FROM commercial.bodega_exits WHERE request_key = ?`, [llave]);
      if (previas.length) {
        const previa = salidaDeFila(previas[0] as FilaSalida);
        if (previa.sku !== sku || previa.cantidad !== cantidad || previa.sucursal !== sucursal) {
          throw new ConflictException('Esa llave ya se usó para otra salida. Vuelve a registrarla.');
        }
        return { salida: previa, repetido: true };
      }

      const [ficha] = await this.cajas.fichas(trx, sucursal, [sku]);
      if (!ficha) throw new NotFoundException(`El producto ${sku} no está en la ficha de ${warehouseName(sucursal) || sucursal}.`);
      const escalera = (await this.escaleras(trx, sucursal, [sku])).get(sku) ?? [];
      const unidades = unidadesDeLaEscalera(escalera, ficha.unidad_base);
      const pedida = String(body.unidad).trim().toUpperCase();
      const unidad = unidades.find((u) => unidadCanonica(u.unidad) === unidadCanonica(pedida));
      if (!unidad) {
        throw new BadRequestException(`${ficha.nombre ?? sku} no se maneja en ${pedida}: escoge ${unidades.map((u) => u.unidad).join(', ')}.`);
      }

      const { rows } = await trx.raw(
        `INSERT INTO commercial.bodega_exits
           (tenant_id, sucursal, sku, nombre, codigo_escaneado, unidad, unidad_base, factor, cantidad, piezas,
            caducidad, sin_caducidad, dia, request_key, created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::date, ?, ?::date, ?, ?, ?)
         RETURNING ${COLS}`,
        [
          tenantId, sucursal, sku, ficha.nombre, body.codigo_escaneado?.trim() || null, unidad.unidad, ficha.unidad_base,
          unidad.factor, cantidad, piezasDeSalida(cantidad, unidad.factor),
          caducidad, !!body.sin_caducidad, dia, llave, quien, quien,
        ],
      );
      return { salida: salidaDeFila(rows[0] as FilaSalida), repetido: false };
    });
  }

  /**
   * `[SDB.4]` **La salida de UNA caja**, por el número de su etiqueta. El producto, la unidad, las piezas y la caducidad
   * salen de la caja (lo que se le puso al recibirla): la persona no captura nada.
   *
   *  · Una caja sale una sola vez mientras su salida esté viva (índice único parcial; la fila de la caja se bloquea para
   *    que dos lecturas a la vez no la saquen dos veces). Cancelar la salida la devuelve a bodega.
   *  · No sale la caja anulada, ni la que está en otra sucursal (dónde está la dice su último traspaso, DT43).
   *  · Repetir el envío con la misma llave devuelve lo que ya quedó (ley 6).
   */
  async registrarCaja(body: RegistrarSalidaDeCajaRequest): Promise<RegistrarSalidaDeBodegaResponse> {
    const problema = validarSalidaDeCaja(body);
    if (problema) throw new BadRequestException(problema);
    const sucursal = String(body.sucursal).trim();
    const numero = String(body.numero_caja).trim();
    await this.scope.assertCanWrite('warehouse', sucursal, AREA_RECEPCION);
    const tenantId = this.tenantCtx.requireTenantId();
    const quien = this.quien() ?? 'sin usuario';
    const dia = diaMxDeInstante(new Date());
    if (!dia) throw new Error('[SDB.4] no se pudo calcular el día de hoy en la Ciudad de México');
    const llave = String(body.request_key).trim().toLowerCase();

    return this.tenantKnex.run(async (trx) => {
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`icr.sb1:salida:${tenantId}:${llave}`]);
      const { rows: previas } = await trx.raw(`SELECT ${COLS} FROM commercial.bodega_exits WHERE request_key = ?`, [llave]);
      if (previas.length) {
        const previa = salidaDeFila(previas[0] as FilaSalida);
        if (previa.numero_caja !== numero || previa.sucursal !== sucursal) {
          throw new ConflictException('Esa llave ya se usó para otra salida. Vuelve a escanear la caja.');
        }
        return { salida: previa, repetido: true, quedan: await this.cajasEnBodega(trx, sucursal, previa.sku) };
      }

      const { rows: cajas } = await trx.raw(
        `SELECT b.id, b.sku, b.nombre, b.unidad, b.unidad_base, b.uxc, to_char(b.caducidad, 'YYYY-MM-DD') AS caducidad, b.estado,
                ${sucursalActualSql('b')} AS sucursal_actual
           FROM commercial.receiving_boxes b
          WHERE b.numero = ?::bigint
            FOR UPDATE OF b`,
        [numero],
      );
      const caja = cajas[0] as
        | { id: string; sku: string; nombre: string | null; unidad: string; unidad_base: string; uxc: string | number;
            caducidad: string | null; estado: 'vigente' | 'anulada'; sucursal_actual: string }
        | undefined;
      if (!caja) throw new NotFoundException(`La etiqueta ${numero} no es de ninguna caja registrada.`);
      if (caja.estado === 'anulada') throw new ConflictException(`La caja ${numero} se anuló: su etiqueta ya no vale.`);
      if (caja.sucursal_actual !== sucursal) {
        throw new ConflictException(
          `La caja ${numero} está en ${warehouseName(caja.sucursal_actual) || caja.sucursal_actual}, no en ${warehouseName(sucursal) || sucursal}.`,
        );
      }
      const yaSalio = await this.salidaVivaDeLaCaja(trx, caja.id);
      if (yaSalio) throw new ConflictException(this.yaSalio(numero, yaSalio));

      // [SDB.5] La más vieja primero (D6): si queda en esta bodega una caja del mismo producto que caduca antes, se avisa
      // y no se registra nada; con `skip_older` sale de todos modos y la salida guarda cuál dejó. Una caja «sin fecha»
      // no se compara (ni la escaneada ni las otras): no se sabe si es más vieja, y no se inventa.
      type CajaMasVieja = { id: string; numero: string; caducidad: string; n: number };
      let masVieja: CajaMasVieja | null = null;
      if (caja.caducidad) {
        const { rows: viejas } = await trx.raw(
          `SELECT o.id, o.numero::text AS numero, to_char(o.caducidad, 'YYYY-MM-DD') AS caducidad, count(*) OVER ()::int AS n
             FROM commercial.receiving_boxes o
            WHERE o.sku = ? AND o.id <> ? AND o.caducidad IS NOT NULL AND o.caducidad < ?::date
              AND ${enBodegaSql('o')}
            ORDER BY o.caducidad, o.numero
            LIMIT 1`,
          [caja.sku, caja.id, caja.caducidad, sucursal],
        );
        masVieja = (viejas[0] as CajaMasVieja | undefined) ?? null;
      }
      if (masVieja && body.skip_older !== true) {
        const otra = masVieja.n === 1 ? 'una caja más vieja' : `${masVieja.n} cajas más viejas`;
        const error: HayUnaMasViejaError = {
          codigo: HAY_UNA_MAS_VIEJA,
          mensaje: `En bodega hay ${otra} de ${caja.nombre || caja.sku}: la ${masVieja.numero} caduca el ${fechaDeCaja(masVieja.caducidad)}, y ésta el ${fechaDeCaja(caja.caducidad as string)}.`,
          mas_vieja: { numero: masVieja.numero, caducidad: masVieja.caducidad },
          mas_viejas: masVieja.n,
          caducidad_escaneada: caja.caducidad as string,
        };
        throw new ConflictException(error);
      }

      const factor = Number(caja.uxc);
      try {
        const { rows } = await trx.raw(
          `INSERT INTO commercial.bodega_exits
             (tenant_id, sucursal, sku, nombre, codigo_escaneado, unidad, unidad_base, factor, cantidad, piezas,
              caducidad, sin_caducidad, dia, request_key, box_id, skipped_box_id, created_by, updated_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?::date, ?, ?::date, ?, ?, ?, ?, ?)
           RETURNING ${COLS}`,
          [
            tenantId, sucursal, caja.sku, caja.nombre, numero, caja.unidad, caja.unidad_base, factor, piezasDeSalida(1, factor),
            caja.caducidad, caja.caducidad == null, dia, llave, caja.id, masVieja?.id ?? null, quien, quien,
          ],
        );
        if (masVieja) this.logger.log(`[SDB.5] la caja ${numero} salió dejando la ${masVieja.numero}, más vieja; la sacó ${quien}`);
        return { salida: salidaDeFila(rows[0] as FilaSalida), repetido: false, quedan: await this.cajasEnBodega(trx, sucursal, caja.sku) };
      } catch (e) {
        // La otra mitad de la carrera: el índice único dice que ya tiene una salida viva.
        if ((e as { code?: string }).code === '23505' && String((e as { constraint?: string }).constraint ?? '').includes('caja_viva')) {
          throw new ConflictException(`La caja ${numero} ya salió de la bodega.`);
        }
        throw e;
      }
    });
  }

  /**
   * `GET commercial/bodega-exits/boxes?sucursal=&sku=` — `[SDB.5]` las cajas con etiqueta de un producto que siguen en la
   * bodega, juntas por caducidad: la más vieja primero, las «sin fecha» al final. Es la suma del control: entraron (o se
   * traspasaron a la sucursal) menos las que salieron, menos las anuladas.
   */
  async enBodega(sucursalRaw: string, skuRaw: string): Promise<CajasEnBodegaResponse> {
    const sucursal = this.sucursal(sucursalRaw);
    const sku = String(skuRaw ?? '').trim();
    if (!sku || sku.length > 40) throw new BadRequestException('Falta el producto.');
    await this.scope.assertCanRead('warehouse', sucursal, AREA_RECEPCION);
    return this.tenantKnex.run(async (trx) => {
      const grupos = await this.cajasEnBodega(trx, sucursal, sku);
      return { sucursal, sku, grupos, total: grupos.reduce((s, g) => s + g.cajas, 0) };
    });
  }

  /** `GET commercial/bodega-exits?sucursal=&dia=` — lo que salió ese día en la sucursal, lo más reciente primero. */
  async delDia(sucursalRaw: string, diaRaw?: string | null): Promise<SalidasDelDiaResponse> {
    const sucursal = this.sucursal(sucursalRaw);
    const dia = String(diaRaw ?? '').trim() || diaMxDeInstante(new Date());
    if (!dia || !DIA.test(dia) || !esFechaValida(dia)) throw new BadRequestException('El día va como AAAA-MM-DD.');
    await this.scope.assertCanRead('warehouse', sucursal, AREA_RECEPCION);
    return this.tenantKnex.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT ${COLS} FROM commercial.bodega_exits
          WHERE sucursal = ? AND dia = ?::date
          ORDER BY created_at DESC, id DESC
          LIMIT ?`,
        [sucursal, dia, MAX_SALIDAS_POR_DIA + 1],
      );
      const { rows: [cuenta] } = await trx.raw(
        `SELECT count(*) FILTER (WHERE estado = 'registrada')::int AS registradas,
                count(*) FILTER (WHERE estado = 'registrada' AND sin_caducidad)::int AS sin_caducidad
           FROM commercial.bodega_exits WHERE sucursal = ? AND dia = ?::date`,
        [sucursal, dia],
      );
      const salidas = (rows as FilaSalida[]).slice(0, MAX_SALIDAS_POR_DIA).map(salidaDeFila);
      return {
        sucursal, dia, salidas,
        registradas: Number(cuenta?.registradas ?? 0), sin_caducidad: Number(cuenta?.sin_caducidad ?? 0),
        tope: MAX_SALIDAS_POR_DIA, has_more: rows.length > MAX_SALIDAS_POR_DIA,
      };
    });
  }

  /** Cancela una salida con su motivo. Cancelar dos veces no hace nada la segunda. */
  async cancelar(idRaw: string, motivoRaw: string | null | undefined): Promise<SalidaDeBodega> {
    const id = String(idRaw ?? '').trim();
    if (!UUID.test(id)) throw new BadRequestException('No es un registro válido.');
    const motivo = String(motivoRaw ?? '').trim();
    if (!motivo) throw new BadRequestException('Escribe por qué la cancelas.');
    if (motivo.length > MAX_MOTIVO_CANCELACION) throw new BadRequestException(`El motivo pasa de ${MAX_MOTIVO_CANCELACION} letras.`);
    const quien = this.quien() ?? 'sin usuario';
    return this.tenantKnex.run(async (trx) => {
      const { rows } = await trx.raw(`SELECT ${COLS} FROM commercial.bodega_exits WHERE id = ? FOR UPDATE`, [id]);
      const fila = rows[0] as FilaSalida | undefined;
      if (!fila) throw new NotFoundException('No existe esa salida.');
      await this.scope.assertCanWrite('warehouse', fila.sucursal, AREA_RECEPCION);
      if (fila.estado === 'cancelada') return salidaDeFila(fila);
      const { rows: [nueva] } = await trx.raw(
        `UPDATE commercial.bodega_exits
            SET estado = 'cancelada', cancelada_at = now(), cancelada_by = ?, cancelada_motivo = ?, updated_by = ?, updated_at = now()
          WHERE id = ?
         RETURNING ${COLS}`,
        [quien, motivo, quien, id],
      );
      this.logger.log(`[SDB.1] salida ${id} cancelada por ${quien}`);
      return salidaDeFila(nueva as FilaSalida);
    });
  }

  // ── piezas ─────────────────────────────────────────────────────────────────────────────────────

  private async escaleras(trx: Knex, sucursal: string, skus: string[]): Promise<Map<string, FilaEscalera[]>> {
    const m = new Map<string, FilaEscalera[]>();
    if (!skus.length) return m;
    const { rows } = await trx.raw(
      `SELECT l.sku, l.sucursal, l.u1_label, l.u2_label, l.u3_label, l.f2_cap, l.f3_cap, l.f2_costo, l.f3_costo
         FROM analytics.v_kepler_unit_ladder l
        WHERE l.sucursal = ? AND l.sku = ANY (?::text[])`,
      [sucursal, skus],
    );
    for (const r of rows as FilaEscalera[]) {
      const k = String(r.sku).trim();
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(r);
    }
    return m;
  }

  /** `[SDB.5]` Las cajas del producto que siguen en la bodega, por caducidad; la más vieja primero, «sin fecha» al final. */
  private async cajasEnBodega(trx: Knex, sucursal: string, sku: string): Promise<CajasPorCaducidad[]> {
    const { rows } = await trx.raw(
      `SELECT to_char(b.caducidad, 'YYYY-MM-DD') AS caducidad, count(*)::int AS cajas
         FROM commercial.receiving_boxes b
        WHERE b.sku = ? AND ${enBodegaSql('b')}
        GROUP BY b.caducidad
        ORDER BY b.caducidad NULLS LAST`,
      [sku, sucursal],
    );
    return (rows as { caducidad: string | null; cajas: number }[]).map((r) => ({ caducidad: r.caducidad, cajas: Number(r.cajas) }));
  }

  /** La salida viva de una caja, si ya salió: cuándo y quién. */
  private async salidaVivaDeLaCaja(trx: Knex, boxId: string): Promise<{ created_at: Date | string; created_by: string } | null> {
    const { rows } = await trx.raw(
      `SELECT created_at, created_by FROM commercial.bodega_exits WHERE box_id = ? AND estado = 'registrada' LIMIT 1`,
      [boxId],
    );
    return (rows[0] as { created_at: Date | string; created_by: string } | undefined) ?? null;
  }

  /** «La caja 4000000123 ya salió el 20/12 a las 17:05; la registró ana.» En la hora de la Ciudad de México. */
  private yaSalio(numero: string, s: { created_at: Date | string; created_by: string }): string {
    const cuando = new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date(s.created_at));
    const p = (t: string) => cuando.find((x) => x.type === t)?.value ?? '';
    return `La caja ${numero} ya salió el ${p('day')}/${p('month')} a las ${p('hour')}:${p('minute')}; la registró ${s.created_by}.`;
  }

  private quien(): string | null {
    return this.tenantCtx.get()?.username ?? null;
  }

  private sucursal(s: string): string {
    const v = String(s ?? '').trim();
    if (!/^[0-9]{2}$/.test(v)) throw new BadRequestException('Falta la sucursal.');
    return v;
  }
}
