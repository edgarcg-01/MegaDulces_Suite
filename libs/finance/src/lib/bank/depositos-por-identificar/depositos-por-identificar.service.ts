import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import {
  COLAS_DE_DEPOSITO, MAX_DEPOSITOS_POR_CLIC, MAX_DIAS_DE_DEPOSITOS, MAX_POR_BUSQUEDA, MOTIVOS_NO_ES_VENTA, warehouseName,
  type ClienteDeKepler, type ColaDeDeposito, type DepositoNoGuardadoDto, type DepositosIdentificadosDto, type DepositosPorIdentificarDto, type DepositosPorImporteDto,
  type DeshacerIdentificacionDto, type DestinoDelDeposito, type IdentificarDepositosDto, type PasarDepositosDto, type RespuestaDePersona, type ResultadoDeDeshacerDto,
  type ResultadoDeIdentificarDto,
} from '@megadulces/contracts';

import { aplicarMotorDeCategoria } from '../estado-de-cuenta/motor-de-categoria.aplicar';
import {
  COLA_DE_LA_RESPUESTA, colaVisible, destinoGuardado, hastaDonde, huecosDe, identificado, leerTodos, loDeLaPersona, porClic, porIdentificar, puedeContestar, type DepositoLeido,
} from './depositos-por-identificar.armador';
import {
  buscarClientes, leerClientes, leerHechosDelRango, leerHuecos, leerUltimosClics, leerVigentes, nombresDe, rangoDeDepositos, type RespuestaGuardada,
} from './depositos-por-identificar.query';
import { errorDeIdentificacion, type ErrorDeIdentificacion } from './identificacion';

const T = 'finance.bank_deposit_identifications';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const t = (v: unknown): string => String(v ?? '').trim();
const masDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const esFecha = (f: string): boolean => FECHA.test(f) && new Date(`${f}T12:00:00Z`).toISOString().slice(0, 10) === f;
const diasEntre = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

/** Lo que falta por identificar se busca un mes atrás; lo ya identificado, la última semana. */
const DIAS_PENDIENTES = 31;
const DIAS_IDENTIFICADOS = 7;
const ULTIMOS_CLICS = 5;

/** Quién pregunta o contesta, y qué listas le tocan (`colasDe`). */
export interface Quien {
  id: string | null;
  nombre: string;
  colas: ColaDeDeposito[];
}

const LISTA: Record<ColaDeDeposito, string> = { tiendas: 'sucursales', telemarketing: 'telemarketing', tesoreria: 'Tesorería' };

const EN_PALABRAS: Record<ErrorDeIdentificacion, string> = {
  sin_partes: 'Elige la sucursal y el día de la venta.',
  sucursal_desconocida: 'Esa sucursal no existe.',
  falta_el_dia: 'Falta el día de la venta.',
  dia_despues_del_deposito: 'El día de la venta es posterior al depósito.',
  dia_muy_atras: 'El día de la venta es de más de un mes antes del depósito.',
  parte_repetida: 'La misma sucursal y el mismo día están dos veces.',
  importe_de_parte_invalido: 'Cada día lleva un importe mayor que cero.',
  las_partes_no_suman: 'Los importes de los días no suman el depósito.',
  cliente_desconocido: 'Ese cliente no existe en esa sucursal.',
  categoria_invalida: 'Elige qué es este depósito.',
};

/** La respuesta de la pantalla, hecha destino para UN depósito: con un solo día, la venta es el depósito entero. */
export function destinoDe(r: RespuestaDePersona, importe: number): DestinoDelDeposito {
  if (r.tipo === 'cliente') return { tipo: 'cliente', sucursal: t(r.sucursal), cliente: t(r.cliente) };
  if (r.tipo === 'no_es_venta') return { tipo: 'no_es_venta', categoria: t(r.categoria) };
  const dias = r.dias ?? [];
  return {
    tipo: 'tienda', dias_posibles: [],
    partes: dias.map((d) => ({ sucursal: t(r.sucursal), dia_venta: esFecha(t(d.dia_venta)) ? t(d.dia_venta) : null, importe: dias.length === 1 ? importe : Number(d.importe ?? 0) })),
  };
}

/** ¿Es exactamente la misma respuesta? Repetirla (doble clic, reintento de red) no es un conflicto. */
export function mismaRespuesta(a: DestinoDelDeposito, b: DestinoDelDeposito): boolean {
  const llave = (d: DestinoDelDeposito): string => (d.tipo === 'cliente' ? `c|${d.sucursal}|${d.cliente}` : d.tipo === 'no_es_venta' ? `n|${d.categoria}`
    : `t|${d.partes.map((p) => `${p.sucursal}|${p.dia_venta}|${Math.round(p.importe * 100)}`).sort().join(';')}`);
  return llave(a) === llave(b);
}

/**
 * `[CSU.51]` R1 — **Depósitos por identificar.** Lee, y guarda lo que contesta una persona. ⛔ No escribe en Kepler (eso es R4,
 * detrás de su interruptor) ni devuelve el saldo de ninguna cuenta.
 *
 * Contestar, corregir, pasar y deshacer bloquean el renglón del banco antes de mirar quién llegó primero: de dos personas en
 * el mismo depósito gana la primera y la segunda recibe qué dijo. Nada se edita: se anula y se inserta.
 */
@Injectable()
export class DepositosPorIdentificarService {
  private readonly logger = new Logger(DepositosPorIdentificarService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private rango(desde: string | undefined, hasta: string | undefined, dias: number): { desde: string; hasta: string; hoy: string } {
    const hoy = todayMx();
    const h = hasta || hoy, d = desde || masDias(h, -(dias - 1));
    if (!esFecha(d) || !esFecha(h) || d > h) throw new BadRequestException('Las fechas van de la más vieja a la más nueva.');
    if (diasEntre(d, h) > MAX_DIAS_DE_DEPOSITOS) throw new BadRequestException(`El rango va hasta ${MAX_DIAS_DE_DEPOSITOS} días.`);
    return { desde: d, hasta: h, hoy };
  }

  private ids(v: unknown): string[] {
    const ids = [...new Set((Array.isArray(v) ? v : []).map(t))].sort();
    if (!ids.length || ids.some((x) => !UUID.test(x))) throw new BadRequestException('Elige al menos un depósito.');
    if (ids.length > MAX_DEPOSITOS_POR_CLIC) throw new BadRequestException(`Van hasta ${MAX_DEPOSITOS_POR_CLIC} depósitos a la vez.`);
    return ids;
  }

  /** `GET finance/bank/deposit-identification` — la lista de quien pregunta. */
  async lista(q: Quien, f: { cola?: string; desde?: string; hasta?: string }): Promise<DepositosPorIdentificarDto> {
    const cola = (f.cola || q.colas[0]) as ColaDeDeposito;
    if (!COLAS_DE_DEPOSITO.includes(cola)) throw new BadRequestException('Esa lista no existe.');
    if (!q.colas.includes(cola)) throw new ForbiddenException('Esa lista no es tuya.');
    const { desde, hasta, hoy } = this.rango(f.desde, f.hasta, DIAS_PENDIENTES);
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, async (trx) => {
      const h = await leerHechosDelRango(trx, tenantId, { desde, hasta }, hoy);
      const todos = leerTodos(h);
      const suyos = todos.filter((d) => colaVisible(d) === cola);
      const clics = q.id ? await leerUltimosClics(trx, tenantId, q.id, ULTIMOS_CLICS) : [];
      const claves = [...new Set(clics.flatMap((c) => (c.customer_code ? [c.customer_code] : [])))];
      const huecos = huecosDe([cola], h, todos, await leerHuecos(trx, tenantId, h.cobertura, desde, hasta));
      return {
        desde, hasta, ...hastaDonde([cola], h, todos), huecos, cola,
        colas: q.colas.map((c) => ({ cola: c, faltan: todos.filter((d) => colaVisible(d) === c && !d.lectura.identificado).length })),
        depositos: suyos.filter((d) => !d.lectura.identificado).map((d) => porIdentificar(d, h)),
        solos: suyos.filter((d) => d.lectura.identificado && !d.persona).length,
        por_persona: suyos.filter((d) => !!d.persona).length,
        sucursales: [...h.contexto.sucursales].sort(),
        ultimos: porClic(clics, nombresDe(await leerClientes(trx, claves))),
      };
    });
  }

  /** `GET …/identified` — lo ya identificado de sus listas, con lo que dice Kepler al lado. */
  async identificados(q: Quien, f: { desde?: string; hasta?: string }): Promise<DepositosIdentificadosDto> {
    const { desde, hasta, hoy } = this.rango(f.desde, f.hasta, DIAS_IDENTIFICADOS);
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, async (trx) => {
      const h = await leerHechosDelRango(trx, tenantId, { desde, hasta }, hoy);
      const todos = leerTodos(h);
      const depositos = todos.filter((d) => d.lectura.identificado && q.colas.includes(colaVisible(d))).map((d) => identificado(d, h));
      return { desde, hasta, descarga_hasta: hastaDonde(q.colas, h, todos).descarga_hasta, colas: q.colas, depositos, sucursales: [...h.contexto.sucursales].sort() };
    });
  }

  /** `GET …/search` — el depósito de un cliente que está en la lista de las sucursales, por su importe exacto. */
  async porImporte(q: Quien, crudo: string | undefined): Promise<DepositosPorImporteDto> {
    if (!q.colas.includes('telemarketing')) throw new ForbiddenException('Sólo quien identifica a los clientes busca en otra lista.');
    const importe = Number(t(crudo).replace(/[$,\s]/g, ''));
    if (!(importe > 0)) throw new BadRequestException('Escribe el importe exacto del depósito.');
    const hoy = todayMx(), desde = masDias(hoy, -(MAX_DIAS_DE_DEPOSITOS - 1));
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, async (trx) => {
      const h = await leerHechosDelRango(trx, tenantId, { desde, hasta: hoy }, hoy, (r) => Math.round(r.importe * 100) === Math.round(importe * 100));
      const ajenos = leerTodos(h).filter((d) => !d.lectura.identificado && colaVisible(d) !== 'telemarketing' && puedeContestar(q.colas, 'cliente', colaVisible(d), false));
      return { importe, total: ajenos.length, depositos: ajenos.slice(0, MAX_POR_BUSQUEDA).map((d) => porIdentificar(d, h)) };
    });
  }

  /** `GET …/customers` — buscar a un cliente de Kepler por nombre o clave, en todas las sucursales. */
  async clientes(texto: string | undefined): Promise<ClienteDeKepler[]> {
    const q = t(texto);
    if (q.length < 2) return [];
    return this.tk.run(this.tenantCtx.requireTenantId(), (trx) => buscarClientes(trx, q));
  }

  /** `POST …/identify` — de quién son estos depósitos. Uno por uno: el que no se puede guardar no detiene a los demás. */
  async identificar(q: Quien, dto: IdentificarDepositosDto): Promise<ResultadoDeIdentificarDto> {
    const ids = this.ids(dto?.ids);
    const r = dto.respuesta;
    if (!r || !['tienda', 'cliente', 'no_es_venta'].includes(r.tipo)) throw new BadRequestException('Falta de quién es el depósito.');
    if (dto.corrige !== undefined && ids.length > 1) throw new BadRequestException('Se corrige un depósito a la vez.');
    if (r.tipo === 'tienda' && ids.length > 1 && (r.dias ?? []).length !== 1) throw new BadRequestException('Con varios depósitos a la vez, la venta es de un solo día.');
    const tenantId = this.tenantCtx.requireTenantId();
    const actId = randomUUID();
    const res = await this.tk.run(tenantId, async (trx) => {
      const leidos = await this.leer(trx, tenantId, ids);
      const cliente = r.tipo === 'cliente' ? await leerClientes(trx, [t(r.cliente)]) : [];
      const categorias = await this.categorias(trx, tenantId);
      const catalogo = {
        sucursales: leidos.sucursales, categorias: new Set(categorias.keys()),
        existeCliente: (s: string, c: string) => cliente.some((k) => k.sucursal === s && k.codigo === c),
      };
      const guardados: string[] = [], no_guardados: DepositoNoGuardadoDto[] = [];
      let act: string | null = null;
      for (const id of ids) {
        const d = leidos.por.get(id);
        const no = (motivo: DepositoNoGuardadoDto['motivo'], detalle: string, actual: DepositoNoGuardadoDto['actual'] = null) => { no_guardados.push({ id, motivo, detalle, actual }); };
        if (!d) { no('no_existe', 'Ese depósito ya no está en el estado de cuenta.'); continue; }
        const yaEsta = async (x: Knex.Transaction, p: NonNullable<DepositoLeido['persona']>) =>
          no('ya_identificado', `${p.por} ya lo identificó.`, { act_id: p.act_id, por: p.por, en: p.en, destino: p.destino, cliente_nombre: await this.nombre(x, p.destino) });
        if (!puedeContestar(q.colas, r.tipo, colaVisible(d), d.lectura.identificado)) {
          if (d.persona) await yaEsta(trx, d.persona);
          else no('invalido', 'Ese depósito no está en tu lista.');
          continue;
        }
        const destino = destinoDe(r, d.renglon.importe);
        const error = errorDeIdentificacion(destino, d.renglon, catalogo);
        if (error) { no('invalido', EN_PALABRAS[error]); continue; }
        await trx.transaction(async (sp) => {
          const filas = await this.conCandado(sp, tenantId, id);
          const actual = loDeLaPersona(filas);
          if (actual && mismaRespuesta(actual.destino, destino)) { guardados.push(id); act ??= actual.act_id; return; }
          if (actual && dto.corrige !== actual.act_id) { await yaEsta(sp, actual); return; }
          if (!actual && d.lectura.identificado && !d.persona && dto.corrige === undefined) { no('ya_identificado', 'Este depósito ya estaba identificado.'); return; }
          if (actual) await this.anular(sp, tenantId, q, 'corregido', { statement_line_id: id }, filas);
          await this.insertar(sp, tenantId, q, actId, id, destino, d.renglon.importe);
          await this.alLibro(sp, d.renglon.movimiento, actual?.destino ?? null, destino, q, categorias);
          guardados.push(id);
          act = actId;
        });
      }
      return { act_id: act, guardados, no_guardados };
    });
    this.logger.log(`identificar: ${res.guardados.length} guardados, ${res.no_guardados.length} no, como ${r.tipo}`);
    return res;
  }

  /** `POST …/pass` — «no es de mi lista»: lo pasa a otra, con una nota. */
  async pasar(q: Quien, dto: PasarDepositosDto): Promise<ResultadoDeIdentificarDto> {
    const ids = this.ids(dto?.ids);
    if (!COLAS_DE_DEPOSITO.includes(dto.a)) throw new BadRequestException('Elige a quién se lo pasas.');
    const nota = t(dto.nota).slice(0, 300) || null;
    const tenantId = this.tenantCtx.requireTenantId();
    const actId = randomUUID();
    return this.tk.run(tenantId, async (trx) => {
      const leidos = await this.leer(trx, tenantId, ids);
      const guardados: string[] = [], no_guardados: DepositoNoGuardadoDto[] = [];
      for (const id of ids) {
        const d = leidos.por.get(id);
        const no = (motivo: DepositoNoGuardadoDto['motivo'], detalle: string) => { no_guardados.push({ id, motivo, detalle, actual: null }); };
        if (!d) { no('no_existe', 'Ese depósito ya no está en el estado de cuenta.'); continue; }
        if (!q.colas.includes(colaVisible(d))) { no('invalido', 'Ese depósito no está en tu lista.'); continue; }
        if (d.lectura.identificado) { no('ya_identificado', 'Este depósito ya estaba identificado.'); continue; }
        if (colaVisible(d) === dto.a) { no('invalido', `Ya está en la lista de ${LISTA[dto.a]}.`); continue; }
        await trx.transaction(async (sp) => {
          const filas = await this.conCandado(sp, tenantId, id);
          if (loDeLaPersona(filas)) { no('ya_identificado', 'Alguien acaba de identificarlo.'); return; }
          if (filas.length) await this.anular(sp, tenantId, q, 'corregido', { statement_line_id: id }, filas);
          await sp(T).insert({ tenant_id: tenantId, statement_line_id: id, act_id: actId, part_no: 1, kind: 'turno', queue: dto.a, amount: d.renglon.importe, note: nota, created_by: q.id, created_by_name: q.nombre });
          guardados.push(id);
        });
      }
      return { act_id: guardados.length ? actId : null, guardados, no_guardados };
    });
  }

  /** `POST …/undo` — deshace un clic completo, o sólo esos depósitos. Deshacer dos veces no hace nada la segunda. */
  async deshacer(q: Quien, dto: DeshacerIdentificacionDto): Promise<ResultadoDeDeshacerDto> {
    if (!UUID.test(t(dto?.act_id))) throw new BadRequestException('Falta qué respuesta se deshace.');
    const solo = dto.ids === undefined ? null : new Set(this.ids(dto.ids));
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, async (trx) => {
      const del = (await trx(T).where({ tenant_id: tenantId, act_id: dto.act_id }).whereNull('voided_at').distinct('statement_line_id').orderBy('statement_line_id')) as { statement_line_id: string }[];
      const ids = del.map((x) => x.statement_line_id).filter((id) => !solo || solo.has(id));
      if (!ids.length) return { deshechos: [] };
      const movimientos = await this.movimientos(trx, tenantId, ids);
      const deshechos: string[] = [];
      for (const id of ids) {
        const vigentes = await this.conCandado(trx, tenantId, id), filas = vigentes.filter((f) => f.act_id === dto.act_id);
        if (!filas.length) continue; // otra persona lo corrigió entre la lectura y el candado
        const destino = destinoGuardado(filas);
        if (!destino && loDeLaPersona(vigentes)) continue; // se pasó y ya lo contestaron: regresarlo no cambiaría nada
        // Un turno lo deshace quien lo pasó; una respuesta, quien puede darla.
        const puede = destino ? puedeContestar(q.colas, destino.tipo, COLA_DE_LA_RESPUESTA[destino.tipo], true) : q.colas.includes('tesoreria') || (!!q.id && filas[0].created_by === q.id);
        if (!puede) throw new ForbiddenException('Esa respuesta no es de tu lista.');
        await this.anular(trx, tenantId, q, 'deshecho', { statement_line_id: id, act_id: dto.act_id }, filas);
        if (destino) await this.alLibro(trx, movimientos.get(id) ?? null, destino, null, q, new Map());
        deshechos.push(id);
      }
      return { deshechos };
    });
  }

  // ── Piezas ─────────────────────────────────────────────────────────────────────────────────────────────────────

  /** Esos depósitos, leídos igual que en la lista: lo que se contesta se juzga con lo mismo que la persona vio. */
  private async leer(trx: Knex.Transaction, tenantId: string, ids: string[]): Promise<{ por: Map<string, DepositoLeido>; sucursales: ReadonlySet<string> }> {
    const rango = await rangoDeDepositos(trx, tenantId, ids);
    if (!rango) return { por: new Map(), sucursales: new Set() };
    if (diasEntre(rango.desde, rango.hasta) > MAX_DIAS_DE_DEPOSITOS) throw new BadRequestException(`Van depósitos de hasta ${MAX_DIAS_DE_DEPOSITOS} días a la vez.`);
    const pedidos = new Set(ids);
    const h = await leerHechosDelRango(trx, tenantId, rango, todayMx(), (r) => pedidos.has(r.id));
    return { por: new Map(leerTodos(h).map((d) => [d.renglon.id, d])), sucursales: h.contexto.sucursales };
  }

  private async nombre(trx: Knex.Transaction, d: DestinoDelDeposito): Promise<string | null> {
    return d.tipo === 'cliente' ? nombresDe(await leerClientes(trx, [d.cliente])).get(`${d.sucursal}|${d.cliente}`) ?? null : null;
  }

  /** Bloquea el renglón del banco y después lee lo vigente: lo que contestó otra persona un instante antes ya se ve. */
  private async conCandado(trx: Knex.Transaction, tenantId: string, id: string): Promise<RespuestaGuardada[]> {
    await trx.raw(`SELECT 1 FROM finance.bank_statement_lines WHERE tenant_id = ? AND id = ?::uuid FOR UPDATE`, [tenantId, id]);
    return (await leerVigentes(trx, tenantId, [id])).get(id) ?? [];
  }

  /** Anula las filas vigentes de ese depósito de la misma clase (respuesta o turno) que las que se leyeron. */
  private async anular(trx: Knex.Transaction, tenantId: string, q: Quien, motivo: 'corregido' | 'deshecho', cual: { statement_line_id: string; act_id?: string }, filas: readonly RespuestaGuardada[]): Promise<void> {
    const deTurno = filas.every((f) => f.kind === 'turno');
    const consulta = trx(T).where({ tenant_id: tenantId, ...cual }).whereNull('voided_at');
    void (deTurno ? consulta.where('kind', 'turno') : consulta.whereNot('kind', 'turno'));
    await consulta.update({ voided_at: trx.fn.now(), voided_by: q.id, voided_by_name: q.nombre, void_reason: motivo, updated_at: trx.fn.now(), updated_by: q.id });
  }

  private async insertar(trx: Knex.Transaction, tenantId: string, q: Quien, actId: string, id: string, d: DestinoDelDeposito, importe: number): Promise<void> {
    const base = { tenant_id: tenantId, statement_line_id: id, act_id: actId, created_by: q.id, created_by_name: q.nombre };
    if (d.tipo === 'tienda') {
      await trx(T).insert(d.partes.map((p, i) => ({ ...base, part_no: i + 1, kind: 'tienda', branch: p.sucursal, sale_date: p.dia_venta, amount: p.importe })));
    } else if (d.tipo === 'cliente') {
      await trx(T).insert({ ...base, kind: 'cliente', branch: d.sucursal, customer_code: d.cliente, amount: importe });
    } else {
      await trx(T).insert({ ...base, kind: 'no_es_venta', category_code: d.categoria, amount: importe });
    }
  }

  /**
   * Lo mismo, en el renglón del libro: Cobranza ve de qué cliente es y la conciliación ve la categoría, sin que nadie lo
   * capture otra vez. Al quitarlo, la categoría la vuelve a decidir el motor.
   */
  private async alLibro(trx: Knex.Transaction, movimiento: string | null, antes: DestinoDelDeposito | null, ahora: DestinoDelDeposito | null, q: Quien, categorias: ReadonlyMap<string, string>): Promise<void> {
    if (!movimiento) return;
    const cambio: Record<string, unknown> = {};
    if (antes?.tipo === 'cliente') Object.assign(cambio, { customer_code: null, customer_nota: null, customer_declared_by: null, customer_declared_at: null });
    if (antes?.tipo === 'no_es_venta') Object.assign(cambio, { category_id: null, classified_by: 'banco' });
    if (ahora?.tipo === 'cliente') Object.assign(cambio, { customer_code: ahora.cliente, customer_nota: warehouseName(ahora.sucursal), customer_declared_by: q.nombre, customer_declared_at: trx.fn.now() });
    if (ahora?.tipo === 'no_es_venta') Object.assign(cambio, { category_id: categorias.get(ahora.categoria), classified_by: 'manual' });
    if (!Object.keys(cambio).length) return;
    await trx('finance.bank_movements').where({ id: movimiento }).update({ ...cambio, updated_at: trx.fn.now() });
    if (antes?.tipo === 'no_es_venta' && ahora?.tipo !== 'no_es_venta') await aplicarMotorDeCategoria(trx, [movimiento]);
  }

  private async categorias(trx: Knex.Transaction, tenantId: string): Promise<Map<string, string>> {
    const filas = (await trx('finance.movement_categories').where({ tenant_id: tenantId }).whereIn('code', Object.keys(MOTIVOS_NO_ES_VENTA)).select('code', 'id')) as { code: string; id: string }[];
    return new Map(filas.map((c) => [c.code, c.id]));
  }

  private async movimientos(trx: Knex.Transaction, tenantId: string, ids: string[]): Promise<Map<string, string>> {
    const { rows } = await trx.raw(`
      SELECT l.id::text AS id, bm.id::text AS movimiento FROM finance.bank_statement_lines l
        JOIN finance.bank_movements bm ON bm.tenant_id = l.tenant_id AND bm.client_uuid = 'banco:' || l.line_key AND bm.deleted_at IS NULL
       WHERE l.tenant_id = ? AND l.id = ANY(?::uuid[])`, [tenantId, ids]);
    return new Map((rows as { id: string; movimiento: string }[]).map((r) => [r.id, r.movimiento]));
  }
}
