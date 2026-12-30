import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import type { BusquedaPedidoFacturaGlobalDto, DescartarPedidoFacturaGlobalDto, PedidosFacturaGlobalDto, PedirFacturaGlobalBody, PedirFacturaGlobalDto } from '@megadulces/contracts';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService, branchName, todayMx } from '@megadulces/platform-core';

import {
  candadosDelPeriodo, configuracionDeLaSucursal, hayTablaDeGlobales, insertarPedido, leerPedidos, moverPedido, periodicidadDelDia,
  sucursalesEncendidas, ticketsEnConversion, type Quien,
} from './factura-global.bitacora';
import { parametrosFacturaGlobal, type HechosTicketFacturaGlobal } from './factura-global';
import { motivoDelPeriodo, primerCierreDeSemanaTimbrable, primerDiaTimbrable, type PeriodoGlobal } from './factura-global-docnew.armador';
import { encabezadoFacturaGlobal, SQL_ENCABEZADO_FACTURA_GLOBAL } from './factura-global.encabezado';
import { ticketsDeLaGlobal } from './factura-global.escritor';
import { FacturaGlobalKeplerAdapter } from './factura-global.kepler';
import {
  CANAL_FACTURA_GLOBAL, cambioDesdeQueLoVio, cambioDesdeQueSePidio, camposDeLaConclusion, camposDeLaVerificacion, foliosDe, guardarConclusion, motivoParaNoDescartar,
  motivoConCualquierPeriodicidad, nTickets, pedidoDe, pedidoDto, periodoAPedir, periodoDelPedido, queLeToca, ultimoPorDia, type CamposPedidoGlobal, type FilaPedidoGlobal,
} from './factura-global.pedido';
import { FacturaGlobalService } from './factura-global.service';
import { SQL_TICKETS_FACTURA_GLOBAL } from './factura-global.sql';

type Trx = Knex.Transaction;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUITE: Quien = { id: null, nombre: 'la Suite' };

export interface ResultadoPasadaGlobal { pedidos: number; escritas: number; en_duda: number; notas: string[] }

/**
 * `[CSU.GL.3.2]` **Pedirle a Kepler la factura global de un día, y la pasada del worker que se la manda** (anexo TF §8i, R3).
 * Las reglas están en `factura-global.pedido.ts`; esto lee, guarda y llama a Kepler. Las rutas son de `[CSU.GL.4]`.
 *
 * El alta no va en la petición de la persona: con un día grande tarda minutos, ocupa cerca de 1 GB y detiene el proceso más de
 * un segundo. Pedirla sólo la guarda y avisa; el worker la manda y la pantalla lee el estado.
 *
 * ⛔ No confía en la pantalla (vuelve a correr la regla de `[CSU.GL.1]`) ni en lo que se guardó al pedirla (la vuelve a correr al
 * mandarla, y el escritor una tercera vez contra el Kepler vivo).
 *
 * `[CSU.GL.6.2]` Por periodo: un día, o la semana si la sucursal es semanal (`finance.global_invoice_periodicity`). La semana se
 * pide con su último día, toma el candado de cada uno de sus días y se busca en Kepler por sus tickets.
 */
@Injectable()
export class FacturaGlobalPedidosService {
  private readonly logger = new Logger(FacturaGlobalPedidosService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly global: FacturaGlobalService,
    private readonly kepler: FacturaGlobalKeplerAdapter,
    private readonly scope: ScopeService,
  ) {}

  private async tickets(trx: Trx, sucursal: string, p: PeriodoGlobal): Promise<ReturnType<typeof ticketsDeLaGlobal>> {
    const r = await trx.raw(SQL_TICKETS_FACTURA_GLOBAL, parametrosFacturaGlobal([sucursal], p.desde, p.hasta) as never);
    return ticketsDeLaGlobal(r.rows as HechosTicketFacturaGlobal[]);
  }

  private async encabezado(trx: Trx, sucursal: string): Promise<ReturnType<typeof encabezadoFacturaGlobal>> {
    return encabezadoFacturaGlobal(sucursal, (await trx.raw(SQL_ENCABEZADO_FACTURA_GLOBAL, [sucursal])).rows);
  }

  private async enConversion(trx: Trx, tenantId: string, sucursal: string, p: PeriodoGlobal): Promise<string | null> {
    const n = await ticketsEnConversion(trx, tenantId, sucursal, p.desde, p.hasta);
    const de = p.periodicidad === 'semanal' ? 'de esa semana' : 'de ese día';
    return n ? `${nTickets(n)} ${de} ${n === 1 ? 'está' : 'están'} en la cola para convertirse en factura no fiscal: espera a que termine` : null;
  }

  // ── la persona ─────────────────────────────────────────────────────────────────────────

  /**
   * Dónde se puede pedir hoy y cómo va lo pedido. Un pedido se enseña aunque su sucursal ya se haya apagado: uno en duda
   * necesita salida. Sin la migración contesta vacío, y la pantalla queda como antes.
   */
  async lista(q: { from?: string; to?: string }): Promise<PedidosFacturaGlobalDto> {
    const { from, to } = this.global.periodo(q);
    const tenantId = this.tenantCtx.requireTenantId();
    const hoy = todayMx();
    const r: PedidosFacturaGlobalDto = { sucursales: [], desde: primerDiaTimbrable(hoy), desde_semana: primerCierreDeSemanaTimbrable(hoy), pedidos: [] };
    const visibles = await this.global.sucursalesVisibles();
    const alcance = await this.scope.current('finanzas');
    return this.tk.run(tenantId, async (trx) => {
      if (!(await hayTablaDeGlobales(trx))) return r;
      for (const s of await sucursalesEncendidas(trx, tenantId, visibles.filter((x) => !this.kepler.motivos(x).length))) {
        const c = await configuracionDeLaSucursal(trx, tenantId, s, hoy, []);
        r.sucursales.push({ codigo: s, puede: this.scope.canWrite(alcance, 'warehouse', s), tope_lleno: c.tope_lleno });
      }
      // `[CSU.GL.6.3]` Los que tocan algún día del rango: el de una semana que empezó antes, o que cierra después, también.
      r.pedidos = ultimoPorDia(await leerPedidos(trx, tenantId, { sucursales: visibles, traslapa: { desde: from, hasta: to }, sinTickets: true })).map(pedidoDto);
      return r;
    });
  }

  async pedir(body: Partial<PedirFacturaGlobalBody> | undefined, quien: Quien): Promise<PedirFacturaGlobalDto> {
    const { sucursal, fecha } = await this.global.diaPermitido(body?.sucursal, body?.fecha);
    // Ver la sucursal no basta para timbrarle: el alcance de ESCRITURA, como los demás escritores.
    await this.scope.assertCanWrite('warehouse', sucursal, 'finanzas');
    const vio = { tickets: Number(body?.tickets), total: Number(body?.total) };
    if (!Number.isInteger(vio.tickets) || vio.tickets <= 0 || !Number.isFinite(vio.total) || vio.total <= 0) {
      throw new BadRequestException('Falta cuántos tickets y cuánto suman, como se ven en la pantalla.');
    }
    const hoy = todayMx();
    const imposible = motivoConCualquierPeriodicidad(fecha, hoy);
    if (imposible) return { ok: false, motivo: `No se puede timbrar: ${imposible}` };
    const tenantId = this.tenantCtx.requireTenantId();
    // `[CSU.GL.6.2]` La periodicidad de la sucursal en esa semana decide qué se pide: el día, o la semana que cierra ese día.
    const aPedir = periodoAPedir(fecha, await this.tk.run(tenantId, (trx) => periodicidadDelDia(trx, tenantId, sucursal, fecha)), sucursal);
    if (!aPedir.ok) return { ok: false, motivo: `No se puede timbrar: ${aPedir.motivo}` };
    const periodo = aPedir.periodo;
    const porFecha = motivoDelPeriodo(periodo, hoy);
    if (porFecha) return { ok: false, motivo: `No se puede timbrar: ${porFecha}` };
    const ocupado = await this.loQueOcupaElPeriodo(tenantId, sucursal, periodo);
    if (typeof ocupado === 'string') return { ok: false, motivo: ocupado };
    return this.tk.run(tenantId, async (trx): Promise<PedirFacturaGlobalDto> => {
      await candadosDelPeriodo(trx, tenantId, sucursal, periodo);
      for (const c of ocupado) await moverPedido(trx, tenantId, c, { status: 'de_baja', note: `Kepler ya no tiene la global ${c.kepler_folio}: la cancelaron` }, SUITE);
      const conf = await configuracionDeLaSucursal(trx, tenantId, sucursal, hoy, this.kepler.motivos(sucursal));
      if (!conf.encendida) {
        if (conf.detalle) this.logger.warn(`[CSU.GL] ${branchName(sucursal)} ${fecha}: ${conf.detalle}`);
        return { ok: false, motivo: conf.motivos.join(' · ') };
      }
      const convirtiendo = await this.enConversion(trx, tenantId, sucursal, periodo);
      if (convirtiendo) return { ok: false, motivo: convirtiendo };
      const hay = await this.tickets(trx, sucursal, periodo);
      if (!hay.ok) return hay;
      const p = pedidoDe(hay.tickets);
      const cambio = cambioDesdeQueLoVio(vio, p);
      if (cambio) return { ok: false, motivo: cambio };
      const id = await insertarPedido(trx, tenantId, { sucursal, periodo, ...p }, quien);
      if (!id) return { ok: false, motivo: `Alguien más acaba de pedir la global de ${periodo.periodicidad === 'semanal' ? 'esa semana' : 'ese día'}` };
      // Dentro de la transacción: Postgres entrega el aviso sólo si esto se guarda.
      await trx.raw('select pg_notify(?, ?)', [CANAL_FACTURA_GLOBAL, JSON.stringify({ sucursal, fecha })]);
      return { ok: true, id, tickets: p.tickets, total: p.amount };
    });
  }

  /**
   * Los pedidos que ya ocupan algún día del periodo. Uno en curso frena con su porqué. Uno `escrito` sólo deja de ocuparlo si
   * Kepler ya no tiene SU global, por el folio que guardó (la cancelaron allá); si el periodo tiene otra, tampoco se pide.
   * Devuelve los cancelados en Kepler, que pasan a `de_baja` al pedir; vacío = el periodo está libre.
   */
  private async loQueOcupaElPeriodo(tenantId: string, sucursal: string, periodo: PeriodoGlobal): Promise<FilaPedidoGlobal[] | string> {
    const vivos = await this.tk.run(tenantId, (trx) => leerPedidos(trx, tenantId, {
      sucursales: [sucursal], traslapa: periodo, estados: ['pendiente', 'escribiendo', 'en_duda', 'escrito'], sinTickets: true,
    }));
    const cancelados: FilaPedidoGlobal[] = [];
    for (const vivo of vivos) {
      if (vivo.status === 'en_duda') return `No se sabe si la global que pidió ${vivo.requested_by_name ?? 'alguien'} quedó en Kepler: hay que buscarla antes de pedir otra`;
      if (vivo.status !== 'escrito') return `${vivo.requested_by_name ?? 'Alguien'} ya la pidió y está en proceso`;
      const suyo = periodoDelPedido(vivo);
      const enKepler = await this.kepler.globales(sucursal, suyo.hasta, suyo.desde);
      if (!enKepler) return `Ya se hizo con el folio ${vivo.kepler_folio}, y Kepler no contesta para saber si la cancelaron`;
      if (enKepler.some((g) => g.folio === vivo.kepler_folio)) return `Ya está hecha en Kepler con el folio ${vivo.kepler_folio}`;
      if (enKepler.length) return `Kepler ya no tiene la global ${vivo.kepler_folio}, pero tiene la ${foliosDe(enKepler)}: no se pide otra`;
      cancelados.push(vivo);
    }
    return cancelados;
  }

  /** Con sus tickets: buscarla en Kepler y decidir si se descarta se hace por ellos (`[CSU.GL.6.2]`). */
  private async pedidoPermitido(tenantId: string, id: string): Promise<FilaPedidoGlobal> {
    if (!UUID.test(String(id ?? ''))) throw new BadRequestException('Ese pedido no existe.');
    const [f] = await this.tk.run(tenantId, (trx) => leerPedidos(trx, tenantId, { id }));
    if (!f) throw new BadRequestException('Ese pedido no existe.');
    if (!(await this.global.sucursalesVisibles()).includes(f.sucursal)) throw new ForbiddenException('Esa sucursal no está en tu alcance.');
    await this.scope.assertCanWrite('warehouse', f.sucursal, 'finanzas');
    return f;
  }

  /** Le pregunta a Kepler por un pedido en duda. Si la tiene, el pedido queda `escrito`; si no, dice si ya se puede descartar. */
  async buscar(id: string, quien: Quien): Promise<BusquedaPedidoFacturaGlobalDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const f = await this.pedidoPermitido(tenantId, id);
    if (f.status !== 'en_duda') return { encontrada: f.status === 'escrito', descartable: false, motivo: 'Ya no está por confirmar: actualiza la pantalla' };
    const enKepler = await this.globalesDe(f);
    const ahora = new Date().toISOString();
    const es = enKepler && camposDeLaVerificacion(f, enKepler, ahora);
    if (es) {
      const movio = await this.tk.run(tenantId, (trx) => moverPedido(trx, tenantId, f, es, quien));
      return { encontrada: true, descartable: false, motivo: movio ? es.note : 'Cambió mientras la buscabas: actualiza la pantalla' };
    }
    const no = motivoParaNoDescartar(f, enKepler, ahora);
    if (no) return { encontrada: false, descartable: false, motivo: no };
    return { encontrada: false, descartable: true, motivo: enKepler?.length ? `Kepler tiene la global ${foliosDe(enKepler)} de ese día, con otros tickets: no es ésta` : 'Kepler no tiene ninguna global de ese día' };
  }

  /** Lo que Kepler tiene del periodo de un pedido y lo que tomó alguno de sus tickets. `null` = no contesta. */
  private globalesDe(f: FilaPedidoGlobal): ReturnType<FacturaGlobalKeplerAdapter['globales']> {
    const p = periodoDelPedido(f);
    return this.kepler.globales(f.sucursal, p.hasta, p.desde, f.request);
  }

  /** Una persona cierra un pedido que no se ha mandado, o uno en duda que Kepler dice no tener. Con su porqué. */
  async descartar(id: string, motivo: string | undefined, quien: Quien): Promise<DescartarPedidoFacturaGlobalDto> {
    const porque = String(motivo ?? '').trim();
    if (porque.length < 5) throw new BadRequestException('Escribe por qué se descarta.');
    const tenantId = this.tenantCtx.requireTenantId();
    const f = await this.pedidoPermitido(tenantId, id);
    const enKepler = f.status === 'en_duda' ? await this.globalesDe(f) : null;
    const no = motivoParaNoDescartar(f, enKepler, new Date().toISOString());
    if (no) return { ok: false, motivo: no };
    const note = `${porque.slice(0, 400)}${enKepler?.length ? ` (Kepler tenía la global ${foliosDe(enKepler)}, con otros tickets)` : ''}`;
    const movio = await this.tk.run(tenantId, (trx) => moverPedido(trx, tenantId, f, { status: 'descartado', note }, quien));
    return movio ? { ok: true } : { ok: false, motivo: 'Cambió mientras lo descartabas: actualiza' };
  }

  // ── el worker ──────────────────────────────────────────────────────────────────────────

  /** Manda lo pedido, uno por uno, y pregunta a Kepler por lo que quedó en duda. */
  async pasada(): Promise<ResultadoPasadaGlobal> {
    const tenantId = this.tenantCtx.requireTenantId();
    const r: ResultadoPasadaGlobal = { pedidos: 0, escritas: 0, en_duda: 0, notas: [] };
    const filas = await this.tk.run(tenantId, (trx) => leerPedidos(trx, tenantId, { estados: ['pendiente', 'escribiendo', 'en_duda'] }));
    for (const f of filas) {
      const c = await this.unPedido(tenantId, f);
      if (!c) continue;
      r.pedidos++;
      if (c.status === 'escrito') r.escritas++;
      if (c.status === 'en_duda') r.en_duda++;
      r.notas.push(`${branchName(f.sucursal)} ${f.sale_date}: ${c.status} · ${c.note}`);
    }
    return r;
  }

  private async unPedido(tenantId: string, f: FilaPedidoGlobal): Promise<CamposPedidoGlobal | null> {
    const mover = (de: FilaPedidoGlobal, c: CamposPedidoGlobal, o: { reclamar?: boolean } = {}): Promise<boolean> =>
      this.tk.run(tenantId, (trx) => moverPedido(trx, tenantId, de, c, SUITE, o));
    const ahora = (): string => new Date().toISOString();
    switch (queLeToca(f, ahora())) {
      case 'caducar': {
        const c: CamposPedidoGlobal = { status: 'rechazado', note: 'Pasó una hora sin mandarse a Kepler: pídela otra vez' };
        return (await mover(f, c)) ? c : null;
      }
      case 'poner_en_duda': {
        const c: CamposPedidoGlobal = { status: 'en_duda', note: 'El proceso se detuvo mientras la pedía: se busca en Kepler' };
        return (await mover(f, c)) ? c : null;
      }
      case 'verificar': {
        const enKepler = await this.globalesDe(f);
        const c = enKepler && camposDeLaVerificacion(f, enKepler, ahora());
        return c && (await mover(f, c)) ? c : null;
      }
      case 'pedir': {
        // Se reclama ANTES de mandarla y en su propia transacción: si el proceso muere, el pedido no se vuelve a mandar solo.
        if (!(await mover(f, { status: 'escribiendo', note: 'Se está pidiendo a Kepler' }, { reclamar: true }))) return null;
        const c = await this.mandar(tenantId, f, ahora);
        // `[CSU.GL.5.2]` Con su XML si se pudo revisar; si guardarlo falla, queda escrita sin él.
        return guardarConclusion((x) => mover({ ...f, status: 'escribiendo', attempts: f.attempts + 1 }, x), c);
      }
      default: return null;
    }
  }

  private async mandar(tenantId: string, f: FilaPedidoGlobal, ahora: () => string): Promise<CamposPedidoGlobal> {
    const hoy = todayMx();
    const periodo = periodoDelPedido(f);
    const noSeMando = (motivo: string, detalle?: string): CamposPedidoGlobal => camposDeLaConclusion({ estado: 'sin_enviar', motivo, detalle }, ahora());
    let listo;
    try {
      listo = await this.tk.run(tenantId, async (trx) => {
        const conf = await configuracionDeLaSucursal(trx, tenantId, f.sucursal, hoy, this.kepler.motivos(f.sucursal), f.id);
        if (!conf.encendida) return { ok: false as const, motivo: conf.motivos.join(' · '), detalle: conf.detalle };
        const convirtiendo = await this.enConversion(trx, tenantId, f.sucursal, periodo);
        if (convirtiendo) return { ok: false as const, motivo: convirtiendo };
        const hay = await this.tickets(trx, f.sucursal, periodo);
        if (!hay.ok) return hay;
        const cambio = cambioDesdeQueSePidio(f.request, hay.tickets);
        if (cambio) return { ok: false as const, motivo: cambio };
        const enc = await this.encabezado(trx, f.sucursal);
        if (!enc.ok) return enc;
        return { ok: true as const, encabezado: enc.valor, tickets: hay.tickets, fuera: hay.fuera };
      });
    } catch (e) {
      return noSeMando('falló al preparar el día', (e as Error)?.message);
    }
    if (!listo.ok) return noSeMando(listo.motivo, 'detalle' in listo ? listo.detalle : undefined);
    // `[CSU.GL.6.2]` La semana lleva su primer día; la diaria va como siempre.
    const p = { sucursal: f.sucursal, dia: f.sale_date, ...(periodo.periodicidad === 'semanal' ? { semanaDesde: periodo.desde } : {}), tickets: listo.tickets, fuera: listo.fuera };
    return camposDeLaConclusion(await this.kepler.pedir(p, listo.encabezado, hoy), ahora());
  }
}
