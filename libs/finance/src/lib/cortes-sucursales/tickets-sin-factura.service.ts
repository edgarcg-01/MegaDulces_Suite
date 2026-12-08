import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService, branchName, todayMx } from '@megadulces/platform-core';
import type {
  CortesAlcance, ConfirmarDiaSinFacturaBody, ConfirmarDiaSinFacturaDto, ConfiguracionConversionDto, DiaTicketsSinFacturaDto, EstadoConversionTicket,
  PolizasEscritasDto, TicketElegidoDto, TicketSinFacturaDto, TicketsSinFacturaDto, ValidacionSeleccionSinFacturaDto, ValidarSeleccionSinFacturaBody,
} from '@megadulces/contracts';

import { tablaPolizaDelMes } from '../shared/kepler-contable';
import { CortesSucursalesService } from './cortes-sucursales.service';
import type { CatalogoUD12 } from './factura-no-fiscal.armador';
import { KeplerFacturaNoFiscalSinkAdapter, type ResultadoFacturaNoFiscal } from './kepler-factura-no-fiscal-sink.adapter';
import {
  DIAS_DE_GRACIA, SQL_FACTURAS_DE_LOS_TICKETS, SQL_TICKETS_SIN_FACTURA, armarTicketsSinFactura, documentoDelTicket, llaveTicket,
  parametrosFacturasDeLosTickets, parametrosTicketsSinFactura, resumirTicketsSinFactura, type ReferenciaCruda,
  type TicketSinFactura, type TicketSinFacturaCrudo,
} from './tickets-sin-factura';
import {
  CANAL_TICKETS_SIN_FACTURA, SUCURSALES_V1, TIPO_INTERRUPTOR, TOPE_POR_PASADA, camposDelResultado, candidatosDeLaPasada, configuracionDe,
  conversionDto, deMesPasado, diasConConversion, disponiblesHoy, evaluarSeleccion, llaveFila, planDeConfirmacion, puedeReencolar, simularTicket,
  sucursalPorDefecto, sumaConteo, sumarAsientos, ticketsElegidos, type FilaConversion, type TicketDelDia,
} from './tickets-sin-factura.pasada';

type Trx = Knex | Knex.Transaction;
const TABLA = 'finance.ticket_invoice_kepler_writes';
const SUCURSAL = /^\d{2}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** El rechazo es porque no hubo conexión con el servidor de Kepler (el mensaje lo arma el escritor). */
const kepplerNoContesta = (motivo: string): boolean => /^No se pudo conectar a Kepler|ECONNREFUSED|ETIMEDOUT|ENOTFOUND/.test(motivo);
/** Una fecha que existe: `2026-02-31` pasa el patrón y Postgres la rechazaba con un 500 (revisión). */
const fechaReal = (f: string): boolean => FECHA.test(f) && !Number.isNaN(Date.parse(`${f}T12:00:00Z`))
  && new Date(`${f}T12:00:00Z`).toISOString().slice(0, 10) === f;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export interface ResultadoPasadaTickets {
  candidatos: number;
  escritos: number;
  /** Rechazos pasajeros: vuelven a `pendiente` para la siguiente pasada. */
  reintentos: number;
  rechazados: number;
  en_duda: number;
  /** Sucursales que no escribieron: apagadas (con su porqué) o en su tope del día. */
  detenidas: string[];
  /** Lo que se rechazó, con su porqué (para el registro del worker). */
  fallas: string[];
}

/**
 * `[CSU.41]` C2 — **Los tickets de contado que ninguna factura cubrió: verlos por día, simular lo que se escribiría,
 * confirmar un día y la pasada que los escribe en Kepler (`UD1201`), un ticket por transacción.**
 *
 * Plan: [`FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md`](../../../../../docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md), ADR-129.
 * Las reglas viven en funciones puras (`tickets-sin-factura.ts` C0, `factura-no-fiscal.armador.ts` C1,
 * `tickets-sin-factura.pasada.ts` el lote); esto lee, llama al escritor (C2, `KeplerFacturaNoFiscalSinkAdapter`) y guarda.
 *
 * ── Por qué el lote no va en la petición (ADR-092 regla 6) ───────────────────────────────────────────────────────
 * Un día de la 03 tiene cientos de tickets (medido el 2026-12-01: 13-mar 765, 25-abr 957, 26-abr 595). Confirmar sólo ENCOLA en la bitácora y avisa
 * (`pg_notify`); la pasada del worker escribe cada ticket en su propia transacción en el servidor de la sucursal, con
 * el interruptor `factura_no_fiscal` de esa sucursal y su tope diario. La pantalla ve el avance leyendo la bitácora.
 *
 * ── Lo que NO confía en el navegador ─────────────────────────────────────────────────────────────────────────────
 * Confirmar recibe `{sucursal, fecha}` y, desde `[CSU.43]`, los tickets marcados: vuelve a correr CSU.35 y la simulación, y
 * encola de eso lo que HOY es convertible (la marca no decide nada; «Validar» corre la misma regla sin escribir).
 * El escritor, además, relee todo del Kepler vivo con el ticket bloqueado.
 */
@Injectable()
export class TicketsSinFacturaService {
  private readonly logger = new Logger(TicketsSinFacturaService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly cortes: CortesSucursalesService,
    private readonly kepler: KeplerFacturaNoFiscalSinkAdapter,
    private readonly scope: ScopeService,
  ) {}

  // ── Lecturas ───────────────────────────────────────────────────────────────────────────────────────────────────

  /** La sucursal pedida: código de dos dígitos y dentro del alcance de quien pregunta (CSU.6), o 400/403. */
  private async sucursalPermitida(sucursal: string | undefined): Promise<string> {
    return (await this.sucursalYAlcance(sucursal, false)).sucursal;
  }

  /**
   * `[CSU.42]` La sucursal y el alcance. Con `porDefecto`, sin sucursal se toma la primera de la v1 si está en el
   * alcance (es donde está el trabajo), y si no la primera del alcance; sin ninguna, 403.
   */
  private async sucursalYAlcance(sucursal: string | undefined, porDefecto: boolean): Promise<{ sucursal: string; alcance: CortesAlcance }> {
    let s = String(sucursal ?? '').trim();
    const alcance = await this.cortes.alcance();
    const puede = (c: string) => alcance.todas || alcance.sucursales.some((x) => x.codigo === c);
    if (!s && porDefecto) {
      s = sucursalPorDefecto(alcance) ?? '';
      if (!s) throw new ForbiddenException('No tienes ninguna sucursal asignada.');
    }
    if (!SUCURSAL.test(s)) throw new BadRequestException('"sucursal" es el código de dos dígitos (ej. 03).');
    if (!puede(s)) throw new ForbiddenException('Esa sucursal no está en tu alcance.');
    return { sucursal: s, alcance };
  }

  /** CSU.35 de una sucursal: las dos consultas y el cruce. */
  private async leerTickets(trx: Trx, sucursal: string, hoy: string): Promise<{ crudos: TicketSinFacturaCrudo[]; tickets: TicketSinFactura[] }> {
    const crudos = (await trx.raw(SQL_TICKETS_SIN_FACTURA, parametrosTicketsSinFactura([sucursal]))).rows as TicketSinFacturaCrudo[];
    const refs = crudos.length
      ? (await trx.raw(SQL_FACTURAS_DE_LOS_TICKETS, parametrosFacturasDeLosTickets([sucursal], crudos))).rows as ReferenciaCruda[]
      : [];
    return { crudos, tickets: armarTicketsSinFactura(crudos, refs, hoy) };
  }

  private async bitacora(trx: Trx, tenantId: string, f: {
    sucursal?: string; fecha?: string; desde?: string; hasta?: string; estados?: EstadoConversionTicket[]; sucursales?: string[] | null;
  } = {}): Promise<FilaConversion[]> {
    const q = trx(TABLA).where({ tenant_id: tenantId }).select(
      'id', 'sucursal', 'caja', 'ticket_folio', 'amount', 'status', 'attempts', 'kepler_folio', 'kepler_poliza', 'kepler_poliza_table',
      'note', 'confirmed_by_name', 'cut_key',
      trx.raw(`to_char(ticket_date, 'YYYY-MM-DD') AS ticket_date`),
      trx.raw(`${ISO('updated_at')} AS updated_at`), trx.raw(`${ISO('written_at')} AS written_at`), trx.raw(`${ISO('confirmed_at')} AS confirmed_at`));
    if (f.sucursal) q.andWhere('sucursal', f.sucursal);
    if (f.sucursales) q.whereIn('sucursal', f.sucursales);
    if (f.fecha) q.andWhere('ticket_date', f.fecha);
    if (f.desde) q.andWhere('ticket_date', '>=', f.desde);
    if (f.hasta) q.andWhere('ticket_date', '<=', f.hasta);
    if (f.estados) q.whereIn('status', f.estados);
    return ((await q) as FilaConversion[]).map((x) => ({ ...x, caja: Number(x.caja), attempts: Number(x.attempts) }));
  }

  /** El interruptor de la sucursal. Sin renglón o sin la tabla = APAGADO (falla cerrada). */
  private async interruptor(trx: Trx, tenantId: string, sucursal: string): Promise<{ encendida: boolean; tope_dia: number | null } | null> {
    try {
      const r = await trx('commercial.kepler_push_switch').where({ tenant_id: tenantId, sucursal, tipo: TIPO_INTERRUPTOR })
        .first('encendida', 'tope_dia');
      return r ? { encendida: !!r.encendida, tope_dia: r.tope_dia === null || r.tope_dia === undefined ? null : Number(r.tope_dia) } : null;
    } catch (e: unknown) {
      if ((e as { code?: string })?.code === '42P01') return null;
      throw e;
    }
  }

  /** Las que la Suite escribió hoy (hora de México) en esa sucursal: lo que cuenta contra el tope. */
  private async escritasHoy(trx: Trx, tenantId: string, sucursal: string, hoy: string): Promise<number> {
    const r = await trx(TABLA).where({ tenant_id: tenantId, sucursal, status: 'escrito' })
      .andWhereRaw(`(written_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [hoy]).count<{ n: string }[]>('* as n');
    return Number(r[0]?.n ?? 0);
  }

  private async configuracion(trx: Trx, tenantId: string, sucursal: string, hoy: string): Promise<ConfiguracionConversionDto> {
    return configuracionDe(sucursal, this.kepler.configuracion(sucursal), await this.interruptor(trx, tenantId, sucursal),
      await this.escritasHoy(trx, tenantId, sucursal, hoy));
  }

  /** El catálogo de la `UD1201` de la sucursal, del ODS (el escritor lo relee del Kepler vivo). */
  private async catalogo(trx: Trx, sucursal: string): Promise<CatalogoUD12 | null> {
    const r = (await trx.raw(
      `SELECT btrim(c7) c7, btrim(c19) c19, btrim(c20) c20, btrim(c21) c21, btrim(c22) c22
         FROM kepler_ods.kdmm WHERE sucursal = ? AND c1 = 'U' AND c2 = 'D' AND c3 = 12 AND c4 = 1 LIMIT 1`, [sucursal])).rows[0];
    return r ? { cargo: r.c19, ventas: r.c20, iva: r.c21, ieps: r.c22, afectaCartera: r.c7 === 'S' } : null;
  }

  /** `GET finance/cortes-sucursales/tickets-sin-factura?sucursal=03` — los días de la sucursal. Sólo lee. */
  async estado(q: { sucursal?: string }): Promise<TicketsSinFacturaDto> {
    const { sucursal, alcance } = await this.sucursalYAlcance(q.sucursal, true);
    const tenantId = this.tenantCtx.requireTenantId();
    const hoy = todayMx();
    const t0 = Date.now();
    const { tickets, filas, configuracion } = await this.tk.run(tenantId, async (trx) => ({
      ...(await this.leerTickets(trx, sucursal, hoy)),
      filas: await this.bitacora(trx, tenantId, { sucursal }),
      configuracion: await this.configuracion(trx, tenantId, sucursal, hoy),
    }));
    const r = resumirTicketsSinFactura(tickets, hoy);
    this.logger.debug(`[CSU.41] tickets sin factura ${sucursal}: ${tickets.length} en ${Date.now() - t0} ms`);
    return {
      sucursal, nombre: branchName(sucursal), alcance, hoy, dias_de_gracia: DIAS_DE_GRACIA, configuracion,
      por_clase: r.por_clase, dias: diasConConversion(r.dias, filas),
    };
  }

  /** Lo que se ve y se encolaría de un día: CSU.35, la simulación y la bitácora. */
  private async leerDia(trx: Trx, tenantId: string, sucursal: string, fecha: string, hoy: string) {
    const { crudos, tickets } = await this.leerTickets(trx, sucursal, hoy);
    const cat = await this.catalogo(trx, sucursal);
    const filas = await this.bitacora(trx, tenantId, { sucursal, fecha });
    const porLlave = new Map(filas.map((f) => [llaveFila(f), f]));
    const crudoDe = new Map(crudos.map((c) => [llaveTicket({ sucursal: c.sucursal, caja: c.caja, folio: c.folio }), c]));
    const delDia: TicketDelDia[] = tickets.filter((t) => t.fecha === fecha).map((t) => {
      const crudo = crudoDe.get(llaveTicket(t));
      const simulacion = t.clase === 'convertible' && crudo ? simularTicket(crudo, t, cat, hoy) : null;
      return { t, simulacion, fila: porLlave.get(llaveTicket(t)) ?? null };
    });
    return { delDia, filas, porLlave };
  }

  /** `GET …/tickets-sin-factura/dia?sucursal=03&fecha=2026-03-13` — simular un día: lo que se escribiría, sin escribir. */
  async dia(q: { sucursal?: string; fecha?: string }): Promise<DiaTicketsSinFacturaDto> {
    const sucursal = await this.sucursalPermitida(q.sucursal);
    const fecha = String(q.fecha ?? '').trim();
    const tabla = fechaReal(fecha) ? tablaPolizaDelMes(fecha) : null;
    if (!tabla) throw new BadRequestException('"fecha" es el día de los tickets: AAAA-MM-DD.');
    const tenantId = this.tenantCtx.requireTenantId();
    const hoy = todayMx();
    const { delDia, filas, configuracion } = await this.tk.run(tenantId, async (trx) => ({
      ...(await this.leerDia(trx, tenantId, sucursal, fecha, hoy)),
      configuracion: await this.configuracion(trx, tenantId, sucursal, hoy),
    }));
    const vistos = new Set(delDia.map((x) => llaveTicket(x.t)));
    const ticketsDto: TicketSinFacturaDto[] = delDia.map(({ t, simulacion, fila }) => ({
      caja: t.caja, folio: t.folio, documento: t.documento, fecha: t.fecha, estado: t.estado, total: t.total, iva: t.iva, ieps: t.ieps,
      saldo: t.saldo, renglones: t.renglones, en_factura: t.en_factura, clase: t.clase, importe_sin_factura: t.importe_sin_factura,
      sin_costo: t.sin_costo, corte: t.corte ?? null, simulacion, conversion: fila ? conversionDto(fila) : null,
    }));
    // Lo que ya convirtió la Suite y el ODS ya no ve sin factura (está en F): aparte, con lo que guarda la bitácora.
    const yaConvertidos = filas.filter((f) => !vistos.has(llaveFila(f))).map((f) => ({
      caja: f.caja, folio: f.ticket_folio, documento: documentoDelTicket(f.caja, f.ticket_folio), total: Number(f.amount),
      conversion: conversionDto(f),
    })).sort((a, b) => a.caja - b.caja || a.folio.localeCompare(b.folio));
    const porEncolar = delDia.filter((x) => x.t.clase === 'convertible' && x.simulacion?.motivo === null
      && (!x.fila || puedeReencolar(x.fila)));
    return {
      sucursal, nombre: branchName(sucursal), fecha, mes_contable: fecha.slice(0, 7), tabla_poliza: tabla,
      mes_pasado: fecha.slice(0, 7) < hoy.slice(0, 7), configuracion,
      por_encolar: sumaConteo(porEncolar.map((x) => ({ importe: x.t.total }))),
      poliza_del_dia: sumarAsientos(porEncolar.map((x) => x.simulacion?.asientos ?? [])),
      tickets: ticketsDto.sort((a, b) => a.caja - b.caja || a.folio.localeCompare(b.folio)),
      ya_convertidos: yaConvertidos,
    };
  }

  // ── Escritura en la Suite: confirmar encola ─────────────────────────────────────────────────────────────────

  /**
   * Lo que se revisa antes de validar o convertir, sin tocar la base: la sucursal (alcance de VER: 400/403), la fecha
   * (400), los tickets marcados (400; `[CSU.43]`), el alcance de ESCRITURA (403) y, como `motivo` (no se lanza: la
   * pantalla lo dice), otro año o fuera de la v1.
   */
  private async antesDeConvertir(body: { sucursal?: string; fecha?: string; tickets?: unknown; corte?: unknown } | undefined):
    Promise<{ sucursal: string; fecha: string; hoy: string; elegidos: TicketElegidoDto[]; corte: string; motivo: string | null }> {
    const sucursal = await this.sucursalPermitida(body?.sucursal);
    const fecha = String(body?.fecha ?? '').trim();
    if (!fechaReal(fecha)) throw new BadRequestException('"fecha" es el día de los tickets: AAAA-MM-DD.');
    // [CSU.41] Revisión: ver la sucursal no basta para escribir en su Kepler. El alcance de ESCRITURA (mode_write), el
    // mismo candado que usan los demás escritores: un puesto que sólo mira (dirección) no encola aunque tenga la clave.
    await this.scope.assertCanWrite('warehouse', sucursal, 'finanzas');
    const hoy = todayMx();
    let motivo: string | null = null;
    if (fecha.slice(0, 4) !== hoy.slice(0, 4)) {
      motivo = `Los tickets de ${fecha.slice(0, 4)} se convierten a mano: los acumulados de Kepler (kdc126) son del año en curso`;
    } else if (!SUCURSALES_V1.includes(sucursal)) {
      motivo = `La v1 sólo convierte ${SUCURSALES_V1.join(', ')}: ${sucursal} no es una tienda con tickets de mostrador medidos (anexo TF §5)`;
    }
    if (motivo) return { sucursal, fecha, hoy, elegidos: [], corte: '', motivo };
    const e = ticketsElegidos(body?.tickets);
    if (!e.ok) throw new BadRequestException(e.motivo);
    const corte = typeof body?.corte === 'string' ? body.corte : '';
    if (!/^(?:historico:\d+:\d{4}-\d{2}-\d{2}:\d+|corte:\d+:\d{4}-\d{2}-\d{2}:\d+:\d+)$/.test(corte) || corte.length > 80) {
      throw new BadRequestException('Selecciona un corte y vuelve a marcar sus tickets.');
    }
    return { sucursal, fecha, hoy, elegidos: e.tickets, corte, motivo: null };
  }

  /**
   * `[CSU.43]` `POST …/tickets-sin-factura/validar` — **los tickets marcados, revisados AHORA, sin escribir nada**: vuelve a
   * correr CSU.35 y la simulación del día y lee la bitácora; dice de cada ticket si se convertiría y, si no, por qué, y la
   * póliza de los que sí. Es exactamente la regla de convertir (`evaluarSeleccion`), que el servidor vuelve a aplicar al
   * convertir. La réplica (ODS) puede venir atrasada: el escritor relee el Kepler vivo, con el ticket bloqueado, al escribir.
   */
  async validar(body: ValidarSeleccionSinFacturaBody): Promise<ValidacionSeleccionSinFacturaDto> {
    const pre = await this.antesDeConvertir(body);
    if (pre.motivo) return { ok: false, motivo: pre.motivo };
    const { sucursal, fecha, hoy } = pre;
    const tenantId = this.tenantCtx.requireTenantId();
    const { delDia, porLlave } = await this.tk.run(tenantId, (trx) => this.leerDia(trx, tenantId, sucursal, fecha, hoy));
    const ev = evaluarSeleccion(pre.elegidos, delDia, porLlave, sucursal, pre.corte);
    return {
      ok: true, sucursal, fecha, validado_en: new Date().toISOString(),
      listos: sumaConteo(ev.listos.map((x) => ({ importe: x.t.total }))),
      poliza: sumarAsientos(ev.listos.map((x) => x.simulacion?.asientos ?? [])),
      tabla_poliza: tablaPolizaDelMes(fecha) ?? '', mes_pasado: fecha.slice(0, 7) < hoy.slice(0, 7),
      tickets: ev.veredictos,
    };
  }

  /**
   * Encola los tickets marcados y aptos del corte elegido. Los demás vuelven en `no_encolados` con su motivo.
   * ⛔ No confía en el navegador: vuelve a correr CSU.35 y la simulación. Un rechazado que sigue convertible se vuelve a
   * encolar; lo demás que ya esté en la bitácora no se toca.
   */
  async confirmar(body: ConfirmarDiaSinFacturaBody, quien: { id: string | null; nombre: string }): Promise<ConfirmarDiaSinFacturaDto> {
    const pre = await this.antesDeConvertir(body);
    if (pre.motivo) return { ok: false, motivo: pre.motivo };
    const { sucursal, fecha, hoy, elegidos, corte } = pre;
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, async (trx) => {
      const conf = await this.configuracion(trx, tenantId, sucursal, hoy);
      const { delDia, porLlave } = await this.leerDia(trx, tenantId, sucursal, fecha, hoy);
      const ev = evaluarSeleccion(elegidos, delDia, porLlave, sucursal, corte);
      const convertibles = ev.listos.map((x) => x.t);
      const noEncolados = ev.veredictos.filter((v) => !v.listo);
      const plan = planDeConfirmacion(convertibles, porLlave);
      if (!plan.nuevos.length && !plan.reencolar.length) {
        const n = ev.veredictos.length;
        return {
          ok: false as const, no_encolados: noEncolados,
          motivo: `${n === 1 ? 'El ticket marcado no se puede' : `Ninguno de los ${n.toLocaleString('es-MX')} tickets marcados se puede`} convertir ahora: cada uno dice por qué`,
        };
      }
      const ahora = new Date().toISOString();
      const confirmacion = { cut_key: corte, confirmed_by: quien.id, confirmed_by_name: quien.nombre, confirmed_at: ahora, updated_by: quien.id };
      const encolados: number[] = [];
      if (plan.nuevos.length) {
        const nuevos = await trx(TABLA).insert(plan.nuevos.map((t) => ({
          tenant_id: tenantId, sucursal, caja: t.caja, ticket_folio: t.folio, ticket_date: t.fecha, amount: t.total, status: 'pendiente',
          note: `Confirmado por ${quien.nombre}: lo escribe la siguiente pasada`, created_by: quien.id, ...confirmacion,
        }))).onConflict(['tenant_id', 'sucursal', 'caja', 'ticket_folio']).ignore().returning('amount');
        encolados.push(...nuevos.map((f) => Number(f.amount)));
      }
      for (const f of plan.reencolar) {
        const actualizacion = trx(TABLA).where({ tenant_id: tenantId, id: f.id, status: f.status, attempts: f.attempts });
        if (f.cut_key === null) actualizacion.whereNull('cut_key');
        const reencolados = await actualizacion.update({
          status: 'pendiente', attempts: 0, note: `Vuelto a confirmar por ${quien.nombre} (antes: ${f.note ?? f.status})`,
          ...confirmacion, updated_at: trx.fn.now(),
        }).returning('amount');
        encolados.push(...reencolados.map((r) => Number(r.amount)));
      }
      if (!encolados.length) return { ok: false as const, motivo: 'La cola cambió mientras confirmabas. Actualiza el corte y vuelve a validar', no_encolados: noEncolados };
      // Dentro de la transacción: Postgres entrega el aviso sólo si esto se confirma.
      await trx.raw('select pg_notify(?, ?)', [CANAL_TICKETS_SIN_FACTURA, JSON.stringify({ sucursal, fecha })]);
      return {
        ok: true as const, encolados: encolados.length, importe: sumaConteo(encolados.map((importe) => ({ importe }))).importe,
        ya_estaban: plan.ya_estaban,
        no_encolados: noEncolados,
        aviso: conf.encendida
          ? `La Suite los escribe en Kepler uno por uno${conf.tope_dia === null ? '' : `, hasta ${conf.tope_dia} al día`}: el avance se ve en este día`
          : `La escritura de ${sucursal} está apagada (${conf.motivos.join(' · ')}): quedan en cola, y al encenderla la Suite los escribe en su siguiente revisión de la cola (a lo más una hora)`,
      };
    });
  }

  // ── Para Contabilidad ───────────────────────────────────────────────────────────────────────────────────────

  /** `GET …/tickets-sin-factura/polizas?mes=2026-03` — lo que la Suite escribió, por mes contable (el del ticket). */
  async polizas(q: { mes?: string }): Promise<PolizasEscritasDto> {
    const hoy = todayMx();
    const mes = String(q.mes ?? '').trim() || hoy.slice(0, 7);
    if (!MES.test(mes)) throw new BadRequestException('"mes" es AAAA-MM.');
    const alcance = await this.cortes.alcance();
    const sucursales = alcance.todas ? null : alcance.sucursales.map((s) => s.codigo);
    const tenantId = this.tenantCtx.requireTenantId();
    const escritas = sucursales && !sucursales.length ? [] : await this.tk.run(tenantId, (trx) => this.bitacora(trx, tenantId, { estados: ['escrito'], sucursales }));
    const meses = new Map<string, { mes: string; polizas: number; c: number; de_mes_pasado: number }>();
    for (const f of escritas) {
      const m = meses.get(f.ticket_date.slice(0, 7)) ?? { mes: f.ticket_date.slice(0, 7), polizas: 0, c: 0, de_mes_pasado: 0 };
      m.polizas++;
      m.c += Math.round(Number(f.amount) * 100);
      if (f.written_at && deMesPasado(f.ticket_date, f.written_at)) m.de_mes_pasado++;
      meses.set(m.mes, m);
    }
    const delMes = escritas.filter((f) => f.ticket_date.slice(0, 7) === mes)
      .sort((a, b) => a.ticket_date.localeCompare(b.ticket_date) || a.sucursal.localeCompare(b.sucursal) || (a.kepler_folio ?? '').localeCompare(b.kepler_folio ?? ''));
    return {
      mes,
      polizas: delMes.map((f) => ({
        sucursal: f.sucursal, documento: `UD1201-${f.kepler_folio}`, folio: f.kepler_folio as string,
        ticket: `UD10${String(f.caja).padStart(2, '0')}-${f.ticket_folio}`, fecha: f.ticket_date, tabla_poliza: f.kepler_poliza_table,
        poliza: f.kepler_poliza, total: Number(f.amount), escrito_en: f.written_at as string, confirmado_por: f.confirmed_by_name,
        mes_pasado: !!f.written_at && deMesPasado(f.ticket_date, f.written_at),
      })),
      total: sumaConteo(delMes.map((f) => ({ importe: Number(f.amount) }))).importe,
      meses: [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes))
        .map(({ mes: m, polizas, c, de_mes_pasado }) => ({ mes: m, polizas, total: c / 100, de_mes_pasado })),
    };
  }

  // ── La pasada del worker: escribe en Kepler ─────────────────────────────────────────────────────────────────

  /**
   * Escribe lo que está en cola, sucursal por sucursal, con su interruptor y su tope del día. Por cada ticket:
   *   1. **lo reclama** en la bitácora en una transacción propia (`escribiendo`; si otro lo tomó, lo salta);
   *   2. llama al escritor, que relee todo del Kepler vivo con el ticket bloqueado;
   *   3. tras un rechazo, pregunta a Kepler si la Suite ya lo había escrito; guarda lo que pasó.
   * Idempotente: dos pasadas a la vez no escriben el mismo ticket (el reclamo exige el estado y los intentos leídos).
   */
  async pasada(hoy = todayMx()): Promise<ResultadoPasadaTickets> {
    const tenantId = this.tenantCtx.requireTenantId();
    const r: ResultadoPasadaTickets = { candidatos: 0, escritos: 0, reintentos: 0, rechazados: 0, en_duda: 0, detenidas: [], fallas: [] };
    const filas = await this.tk.run(tenantId, (trx) => this.bitacora(trx, tenantId, { estados: ['pendiente', 'apagado', 'en_duda', 'escribiendo'] }));
    const candidatos = candidatosDeLaPasada(filas, new Date().toISOString());
    r.candidatos = candidatos.length;
    const porSucursal = new Map<string, FilaConversion[]>();
    for (const f of candidatos) porSucursal.set(f.sucursal, [...(porSucursal.get(f.sucursal) ?? []), f]);

    let enLaPasada = 0;
    for (const [sucursal, lista] of porSucursal) {
      const conf = await this.tk.run(tenantId, (trx) => this.configuracion(trx, tenantId, sucursal, hoy));
      if (!conf.encendida) { r.detenidas.push(`${sucursal}: ${conf.motivos.join(' · ')}`); continue; }
      let disponibles = disponiblesHoy(conf.tope_dia, conf.escritas_hoy);
      for (const f of lista) {
        if (disponibles <= 0) { r.detenidas.push(`${sucursal}: llegó a su tope de hoy (${conf.tope_dia}); sigue mañana`); break; }
        if (enLaPasada >= TOPE_POR_PASADA) { r.detenidas.push(`${sucursal}: la pasada llegó a ${TOPE_POR_PASADA}; sigue en la siguiente`); break; }
        // 1. Reclamar.
        const reclamado = await this.tk.run(tenantId, (trx) => trx(TABLA)
          .where({ tenant_id: tenantId, id: f.id, status: f.status, attempts: f.attempts })
          .update({ status: 'escribiendo', attempts: trx.raw('attempts + 1'), updated_at: trx.fn.now() }));
        if (reclamado !== 1) continue;
        enLaPasada++;
        // 2. Escribir.
        const entrega = { sucursal, caja: f.caja, folio: f.ticket_folio, cutKey: f.cut_key ?? null };
        // Revisión: si el escritor lanza, no se cae la pasada ni queda el renglón «escribiendo»: es un rechazo pasajero.
        const res = await this.kepler.convertir(entrega).catch((e: unknown): ResultadoFacturaNoFiscal =>
          ({ estado: 'rechazado', motivo: `El escritor falló: ${(e as Error)?.message}`, reintentable: true }));
        // 3. Tras un rechazo, ¿la Suite ya lo había escrito?
        const enKepler = res.estado === 'rechazado' ? await this.kepler.facturaDeLaSuite(entrega) : undefined;
        const campos = camposDelResultado(res, f.attempts + 1, new Date().toISOString(), enKepler);
        await this.tk.run(tenantId, (trx) => trx(TABLA).where({ tenant_id: tenantId, id: f.id }).update({ ...campos, updated_at: trx.fn.now() }));
        const ticket = `${sucursal} ${f.caja}-${f.ticket_folio}`;
        if (campos.status === 'escrito') { r.escritos++; disponibles--; }
        else if (campos.status === 'pendiente') r.reintentos++;
        else if (campos.status === 'en_duda') { r.en_duda++; r.fallas.push(`${ticket}: ${campos.note}`); }
        else if (campos.status === 'rechazado') { r.rechazados++; r.fallas.push(`${ticket}: ${campos.note}`); }
        else if (campos.status === 'apagado') { r.detenidas.push(`${sucursal}: ${campos.note}`); break; }
        // Kepler no contesta: seguir sería intentar cada ticket contra un servidor caído (medido en el arnés: 500 intentos
        // en una pasada). Se detiene esa sucursal; lo demás espera la siguiente revisión de la cola.
        if (res.estado === 'rechazado' && kepplerNoContesta(res.motivo)) { r.detenidas.push(`${sucursal}: Kepler no contesta; sigue en la siguiente revisión`); break; }
      }
    }
    return r;
  }
}
