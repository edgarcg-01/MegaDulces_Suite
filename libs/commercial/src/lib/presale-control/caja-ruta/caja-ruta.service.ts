import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  PresaleRegisterCashier, PresaleRegisterCut, PresaleRegisterOpenRequest, PresaleRegisterOpenResponse, PresaleRegisterState, PresaleRegisterStatus,
} from '@megadulces/contracts';

import {
  estadoDeLaCaja, loEscribio, motivosDeLaCaptura, motivosParaAbrir, TURNOS, turnoQueFrena, type CajaEnKepler, type EstadoParaAbrir, type TurnoKepler,
} from './caja-ruta.compuerta';
import { corteDelTurno, motivosParaCortar, type ConteoDeCierre } from './caja-ruta.corte';
import { KeplerAperturaCajaSinkAdapter, type ResultadoApertura } from './kepler-apertura-caja-sink.adapter';

/**
 * `[MCP.71]` — **Abrir la caja de la ruta desde la Suite.** Anexo TK §19, D-71.1 a D-71.6.
 *
 * Son dos bases. La petición se anota ANTES de escribir en Kepler (`escribiendo`, en su propia transacción) y su resultado
 * después. Si el proceso se cae en medio, el siguiente intento le pregunta a Kepler por ese número y cierra la anotación:
 * nunca se supone. El fondo entregado vive en esa anotación, porque Kepler no lo lleva.
 */
const TIPO = 'apertura_caja_ruta';
const TABLA = 'commercial.presale_register_openings';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LA_TUYA = 'Tu apertura anterior todavía se está guardando: vuelve a preguntar en un minuto';
const LA_DE_OTRO = 'Esta caja ya se está abriendo en este momento: vuelve a preguntar en un minuto';
const COLUMNAS = `id::text AS id, sucursal, caja, status, kepler_opening, opener_code,
  coalesce(kepler_cashier_code, cashier_code) AS cashier_code, kepler_opened_at, note, shift, cash_warn::float8 AS cash_warn,
  cash_max::float8 AS cash_max, to_char(business_date, 'YYYY-MM-DD') AS dia,
  (created_at > now() - interval '1 minute') AS fresca`;
const t = (v: unknown): string => String(v ?? '').trim();

interface Anotacion {
  id: string;
  sucursal: string;
  caja: number;
  status: string;
  kepler_opening: number | null;
  opener_code: string;
  cashier_code: string;
  /** La hora que se mandó; al cerrar, la que quedó. */
  kepler_opened_at: string | null;
  note: string | null;
  shift: string;
  cash_warn: number;
  cash_max: number;
  dia: string;
  /** Menos de un minuto: puede seguir escribiéndose. */
  fresca: boolean;
}
type Cierre = Pick<Anotacion, 'status' | 'kepler_opening' | 'kepler_opened_at' | 'note' | 'cashier_code'>;
type Contestable = Pick<Anotacion, 'caja' | 'status' | 'kepler_opening' | 'cashier_code' | 'kepler_opened_at' | 'note'>;

interface DeLaSuite {
  caja: number | null;
  interruptor: EstadoParaAbrir['interruptor'];
  quienAbre: string | null;
  /** Clave de Kepler → nombre. */
  catalogo: Map<string, string>;
}

@Injectable()
export class CajaRutaService {
  private readonly logger = new Logger(CajaRutaService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
    private readonly kepler: KeplerAperturaCajaSinkAdapter,
  ) {}

  private usuario(): string {
    const id = this.tenantCtx.get()?.userId;
    if (!id) throw new UnauthorizedException('Sin usuario en la sesión: abrir la caja necesita autor.');
    return id;
  }

  async estado(query: Record<string, unknown> | undefined): Promise<PresaleRegisterStatus> {
    const userId = this.usuario();
    const alcance = await this.scope.readParam(query, 'warehouse', 'warehouse/presale-register');
    const branches = (await this.tk.run((trx) => this.sucursalesConRuta(trx))).filter((s) => alcance == null || alcance.includes(s));
    if (branches.length !== 1) {
      return {
        branch: null, branches, register: null, state: 'sin_caja', opening: null, can_open: false, proposal: null,
        reasons: [branches.length ? 'Elige la sucursal' : 'Tu sucursal no tiene registrada la caja de su ruta: avisa a Sistemas'],
      };
    }
    const branch = branches[0];
    const hoy = this.kepler.ahora.dia;
    const s = await this.tk.run((trx) => this.reunir(trx, branch, userId, hoy));
    const k = s.caja == null ? null : await this.kepler.estado(branch, s.caja);
    const reasons = motivosParaAbrir(this.paraAbrir(branch, hoy, s, k));
    const abierto = turnoQueFrena(k, hoy);
    return {
      branch, branches, register: s.caja, state: estadoDeLaCaja(s.caja, k, hoy),
      opening: abierto ? {
        number: abierto.numero, opened_on: abierto.dia, opened_at: abierto.hora,
        cashier_code: abierto.cajera, cashier_name: s.catalogo.get(abierto.cajera) ?? null,
      } : null,
      can_open: !reasons.length,
      reasons,
      proposal: reasons.length ? null : {
        cashiers: cajeras(s.catalogo, k?.recientes ?? []),
        cashier_code: k?.ultimo && s.catalogo.has(k.ultimo.cajera) ? k.ultimo.cajera : null,
        // El segundo del día se elige: proponer otra vez el 01 era abrir dos iguales sin darse cuenta.
        shift: k?.ultimo?.dia === hoy ? null : TURNOS[0],
        fund: s.interruptor?.fondo as number,
        cash_warn: k?.ultimo?.aviso ?? 0,
        cash_max: k?.ultimo?.maximo ?? 0,
      },
    };
  }

  /**
   * `[MCP.71] F2b` El corte del turno abierto, antes de hacerlo (anexo TK §22). No escribe en ningún lado: lo esperado se lee
   * en vivo de Kepler y lo contado, del conteo ciego que la cajera ya hace en Arqueo.
   */
  async corte(query: Record<string, unknown> | undefined): Promise<PresaleRegisterCut> {
    const userId = this.usuario();
    const alcance = await this.scope.readParam(query, 'warehouse', 'warehouse/presale-register');
    const branches = (await this.tk.run((trx) => this.sucursalesConRuta(trx))).filter((s) => alcance == null || alcance.includes(s));
    const vacio = (state: PresaleRegisterState, reasons: string[], extra: Partial<PresaleRegisterCut> = {}): PresaleRegisterCut => ({
      branch: null, branches, register: null, state, opening: null, tickets: null, lines: [], withdrawals: null, credit_notes: null,
      fund: { amount: null, source: null }, count: null, verdict: { measured: false, difference: null, reason: reasons[0] ?? null },
      kepler_cut_amount: null, reasons, ...extra,
    });
    if (branches.length !== 1) {
      return vacio('sin_caja', [branches.length ? 'Elige la sucursal' : 'Tu sucursal no tiene registrada la caja de su ruta: avisa a Sistemas']);
    }
    const branch = branches[0];
    const hoy = this.kepler.ahora.dia;
    const s = await this.tk.run((trx) => this.reunir(trx, branch, userId, hoy));
    const k = s.caja == null ? null : await this.kepler.estado(branch, s.caja);
    const state = estadoDeLaCaja(s.caja, k, hoy);
    const base = { branch, register: s.caja };
    if (state === 'sin_caja') return vacio(state, ['Tu sucursal no tiene registrada la caja de su ruta: avisa a Sistemas'], base);
    if (state === 'sin_respuesta') return vacio(state, ['Kepler no contestó: vuelve a preguntar en un momento'], base);
    // El que Kepler cortaría primero: el que se quedó abierto de otro día, si lo hay.
    const abierto = turnoQueFrena(k, hoy);
    if (!abierto) return vacio(state, ['La caja no tiene un turno abierto: no hay corte pendiente'], base);

    const caja = s.caja as number;
    const kepler = await this.kepler.paraElCorte(branch, caja, abierto.numero).catch((err: Error) => {
      this.logger.error(`[MCP.71] ${branch} caja ${caja}: Kepler no contestó por el turno ${abierto.numero}: ${err.message}`);
      return null;
    });
    const { conteo, fondo } = await this.tk.run(async (trx) => ({
      conteo: await this.conteoDeCierre(trx, branch, caja, abierto),
      fondo: await this.fondoDelTurno(trx, branch, caja, abierto.numero),
    }));
    const calculado = corteDelTurno(kepler, conteo);
    return {
      ...base, branches, state,
      opening: {
        number: abierto.numero, opened_on: abierto.dia, opened_at: abierto.hora, cashier_code: abierto.cajera,
        cashier_name: s.catalogo.get(abierto.cajera) ?? null, shift: abierto.turno,
      },
      ...calculado,
      fund: fondo ?? { amount: s.interruptor?.fondo ?? null, source: s.interruptor?.fondo == null ? null : 'branch' },
      reasons: motivosParaCortar(calculado),
    };
  }

  /**
   * El conteo ciego de cierre de ese turno y la suma de sus retiros contados, al mismo grano que el Arqueo (SM.35, SM.37): el
   * folio de Kepler se reusa, así que el cierre se ata también por caja y fecha; los retiros, por caja, fecha y cajera.
   */
  private async conteoDeCierre(trx: Knex.Transaction, sucursal: string, caja: number, turno: TurnoKepler): Promise<ConteoDeCierre | null> {
    const tenantId = this.tenantCtx.requireTenantId();
    const cierre = (await trx.raw(
      `SELECT to_char(captured_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS capturado, captured_by AS quien,
              total_contado::float8 AS cajon, medios
         FROM reconciliation.blind_counts
        WHERE tenant_id = ? AND warehouse_code = ? AND btrim(caja) = ? AND business_date = ?::date
          AND tipo = 'cierre' AND cash_cut_folio = ?
        ORDER BY captured_at DESC LIMIT 1`,
      [tenantId, sucursal, String(caja), turno.dia, String(turno.numero)])).rows[0] as
      { capturado: string; quien: string | null; cajon: number; medios: ConteoDeCierre['medios'] | null } | undefined;
    if (!cierre) return null;
    const retiros = Number((await trx.raw(
      `SELECT coalesce(sum(total_contado), 0)::float8 AS n FROM reconciliation.blind_counts
        WHERE tenant_id = ? AND warehouse_code = ? AND btrim(caja) = ? AND business_date = ?::date
          AND tipo = 'retiro' AND upper(coalesce(cajero_code, '')) = upper(?)`,
      [tenantId, sucursal, String(caja), turno.dia, turno.cajera])).rows[0].n);
    return { capturado: cierre.capturado, quien: cierre.quien, cajon: Number(cierre.cajon), retiros, medios: cierre.medios ?? {} };
  }

  /** El fondo que se entregó al abrir ese turno desde la Suite. null = ese turno no lo abrió la Suite. */
  private async fondoDelTurno(trx: Knex.Transaction, sucursal: string, caja: number, numero: number): Promise<PresaleRegisterCut['fund'] | null> {
    const f = (await trx.raw(
      `SELECT fund::float8 AS fund FROM ${TABLA}
        WHERE tenant_id = ? AND sucursal = ? AND caja = ? AND kepler_opening = ? AND status = 'abierta'
        ORDER BY created_at DESC LIMIT 1`, [this.tenantCtx.requireTenantId(), sucursal, caja, numero])).rows[0] as { fund: number | null } | undefined;
    return f && f.fund != null ? { amount: Number(f.fund), source: 'opening' } : null;
  }

  async abrir(p: PresaleRegisterOpenRequest): Promise<PresaleRegisterOpenResponse> {
    const userId = this.usuario();
    const branch = t(p?.branch);
    if (!/^\d{2}$/.test(branch)) throw new BadRequestException('Falta la sucursal');
    if (!UUID.test(t(p.request_id))) throw new BadRequestException('Falta el identificador de la petición');
    await this.scope.assertCanWrite('warehouse', branch);
    const no = (...reasons: string[]): PresaleRegisterOpenResponse => ({ status: 'rechazada', branch, reasons });

    // La misma confirmación, repetida (doble clic, red que reintenta): se contesta lo que pasó con ella.
    const previa = await this.tk.run((trx) => this.anotada(trx, p.request_id));
    if (previa) {
      if (previa.sucursal !== branch) throw new BadRequestException('Ese identificador es de otra sucursal');
      if (previa.status === 'escribiendo' && previa.fresca) return enDuda(branch, previa.caja, LA_TUYA);
      const a = sinCerrar(previa) ? await this.resolver(previa) : previa;
      if (await this.yaSeCorto(a)) return no(`La apertura ${a.kepler_opening} de la caja ${a.caja} ya tiene su corte: revisa los datos y vuelve a confirmar para abrir otro`);
      return respuesta(branch, a);
    }
    // Lo que quedó sin saberse se aclara con Kepler antes de intentar otra.
    for (const a of await this.tk.run((trx) => this.pendientes(trx, branch))) {
      if (a.status === 'escribiendo' && a.fresca) return enDuda(branch, a.caja, LA_DE_OTRO);
      const r = await this.resolver(a);
      if (r.status === 'en_duda') return respuesta(branch, r);
    }

    const { dia: hoy, hora } = this.kepler.ahora;
    const s = await this.tk.run((trx) => this.reunir(trx, branch, userId, hoy));
    const k = s.caja == null ? null : await this.kepler.estado(branch, s.caja);
    const motivos = motivosParaAbrir(this.paraAbrir(branch, hoy, s, k));
    if (motivos.length) return no(...motivos);
    const captura = motivosDeLaCaptura(p, { caja: s.caja, fondo: s.interruptor?.fondo ?? null, cajeras: new Set(s.catalogo.keys()) });
    if (captura.length) return no(...captura);

    const caja = s.caja as number;
    const abre = s.quienAbre as string;
    const planeado = (k?.ultimo?.numero ?? 0) + 1;
    const id = await this.tk.run((trx) => this.anotar(trx, { p, userId, caja, abre, hoy, hora, planeado }));
    if (!id) return enDuda(branch, caja, LA_DE_OTRO);

    const r = await this.kepler.abrir({
      sucursal: branch, caja, abre, cajera: p.cashier_code, turno: p.shift, aviso: p.cash_warn, maximo: p.cash_max, dia: hoy, hora,
    });
    const hecho = deKepler(r, planeado, p.cashier_code, hora);
    try {
      await this.tk.run((trx) => this.cerrar(trx, id, hecho));
    } catch (err) {
      // Kepler ya contestó y se dice eso. La anotación queda `escribiendo` y el siguiente intento la aclara.
      this.logger.error(`[MCP.71] ${branch} caja ${caja}: Kepler contestó «${r.estado}» y la Suite no lo pudo anotar: ${(err as Error).message}`);
    }
    return respuesta(branch, { caja, ...hecho });
  }

  /** Un turno ya cortado no se contesta como «abierta», aunque esa petición sí lo haya abierto. Si Kepler no contesta, vale lo anotado. */
  private async yaSeCorto(a: Anotacion): Promise<boolean> {
    if (a.status !== 'abierta' && a.status !== 'ya_estaba') return false;
    const turno = await this.kepler.turno(a.sucursal, a.caja, Number(a.kepler_opening)).catch(() => null);
    return !!turno && !turno.abierto;
  }

  /** Le pregunta a Kepler por el número anotado y cierra la anotación con lo que diga. Sin respuesta, sigue en duda. */
  private async resolver(a: Anotacion): Promise<Anotacion> {
    let hecho: Cierre;
    try {
      const turno = a.kepler_opening == null ? null : await this.kepler.turno(a.sucursal, a.caja, a.kepler_opening);
      hecho = turno
        ? {
          status: loEscribio(turno, {
            abre: a.opener_code, cajera: a.cashier_code, turno: a.shift, dia: a.dia, hora: a.kepler_opened_at ?? '', aviso: a.cash_warn, maximo: a.cash_max,
          }) ? 'abierta' : 'ya_estaba',
          kepler_opening: turno.numero, kepler_opened_at: turno.hora, cashier_code: turno.cajera, note: 'Aclarada preguntando a Kepler',
        }
        : {
          status: 'rechazada', kepler_opening: a.kepler_opening, kepler_opened_at: null, cashier_code: a.cashier_code,
          note: 'Se le preguntó a Kepler y ese turno no existe: la caja no se abrió',
        };
    } catch (err) {
      hecho = { status: 'en_duda', kepler_opening: a.kepler_opening, kepler_opened_at: a.kepler_opened_at, cashier_code: a.cashier_code, note: (err as Error).message };
    }
    await this.tk.run((trx) => this.cerrar(trx, a.id, hecho));
    return { ...a, ...hecho };
  }

  private paraAbrir(sucursal: string, hoy: string, s: DeLaSuite, kepler: CajaEnKepler | null): EstadoParaAbrir {
    return { sucursal, caja: s.caja, hoy, kepler, interruptor: s.interruptor, quienAbre: s.quienAbre, configuracion: this.kepler.configuracion(sucursal) };
  }

  private async sucursalesConRuta(trx: Knex.Transaction): Promise<string[]> {
    return (await trx.raw(
      `SELECT sucursal FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = 'ticket_preventa' AND caja IS NOT NULL ORDER BY sucursal`,
      [this.tenantCtx.requireTenantId()])).rows.map((f: { sucursal: string }) => t(f.sucursal));
  }

  private async reunir(trx: Knex.Transaction, sucursal: string, userId: string, hoy: string): Promise<DeLaSuite> {
    const tenantId = this.tenantCtx.requireTenantId();
    const filas = (await trx.raw(
      `SELECT tipo, encendida, tope_dia, caja, fondo::float8 AS fondo FROM commercial.kepler_push_switch
        WHERE tenant_id = ? AND sucursal = ? AND tipo IN (?, 'ticket_preventa')`, [tenantId, sucursal, TIPO],
    )).rows as { tipo: string; encendida: boolean; tope_dia: number | null; caja: number | null; fondo: number | null }[];
    const sw = filas.find((f) => f.tipo === TIPO);
    // La caja es la misma donde se cobra: se lee de ahí y no se captura dos veces.
    const caja = filas.find((f) => f.tipo === 'ticket_preventa')?.caja ?? null;
    const abiertasHoy = Number((await trx.raw(
      `SELECT count(*)::int AS n FROM ${TABLA} WHERE tenant_id = ? AND sucursal = ? AND business_date = ?::date AND status = 'abierta'`,
      [tenantId, sucursal, hoy])).rows[0].n);
    const catalogo = (await trx.raw(
      `SELECT cajero_code AS code, nombre AS name, source FROM analytics.v_pos_cashiers WHERE tenant_id = ? AND warehouse_code = ? ORDER BY nombre`,
      [tenantId, sucursal])).rows as { code: string; name: string; source: string }[];
    const gerentes = new Set(catalogo.filter((c) => c.source === 'gerente').map((c) => c.code));
    // D-71.1: la liga escrita manda; si no hay, el usuario que ya ES su clave de Kepler, salvo que esa clave sea de otra persona.
    const mias = (await trx.raw(
      `SELECT upper(btrim(l.kepler_login)) AS code, 1 AS orden FROM identity.user_kepler_logins l
        WHERE l.tenant_id = ? AND l.user_id = ?::uuid AND l.deleted_at IS NULL
       UNION ALL
       SELECT upper(btrim(u.username)), 2 FROM identity.users u WHERE u.tenant_id = ? AND u.id = ?::uuid
          AND NOT EXISTS (SELECT 1 FROM identity.user_kepler_logins o WHERE o.tenant_id = u.tenant_id AND o.user_id <> u.id
                            AND o.deleted_at IS NULL AND upper(btrim(o.kepler_login)) = upper(btrim(u.username)))
        ORDER BY orden, code`, [tenantId, userId, tenantId, userId])).rows as { code: string }[];
    return {
      caja: caja == null ? null : Number(caja),
      interruptor: sw ? { encendida: !!sw.encendida, tope: sw.tope_dia == null ? null : Number(sw.tope_dia), abiertasHoy, fondo: sw.fondo } : null,
      quienAbre: mias.find((c) => gerentes.has(c.code))?.code ?? null,
      catalogo: new Map(catalogo.map((c) => [c.code, c.name])),
    };
  }

  private async anotada(trx: Knex.Transaction, requestId: string): Promise<Anotacion | undefined> {
    return (await trx.raw(
      `SELECT ${COLUMNAS} FROM ${TABLA} WHERE tenant_id = ? AND request_id = ?::uuid`, [this.tenantCtx.requireTenantId(), requestId])).rows[0];
  }

  private async pendientes(trx: Knex.Transaction, sucursal: string): Promise<Anotacion[]> {
    return (await trx.raw(
      `SELECT ${COLUMNAS} FROM ${TABLA} WHERE tenant_id = ? AND sucursal = ? AND status IN ('escribiendo', 'en_duda') ORDER BY created_at`,
      [this.tenantCtx.requireTenantId(), sucursal])).rows;
  }

  /** Reclama la caja. `null` = otra petición la tiene (índice único de las que están en curso). */
  private async anotar(
    trx: Knex.Transaction, a: { p: PresaleRegisterOpenRequest; userId: string; caja: number; abre: string; hoy: string; hora: string; planeado: number },
  ): Promise<string | null> {
    return (await trx.raw(
      `INSERT INTO ${TABLA} (tenant_id, sucursal, caja, business_date, request_id, status, kepler_opening, opener_code,
                             cashier_code, shift, fund, cash_warn, cash_max, kepler_opened_at, created_by)
       VALUES (?, ?, ?, ?::date, ?::uuid, 'escribiendo', ?, ?, ?, ?, ?, ?, ?, ?, ?::uuid)
       ON CONFLICT DO NOTHING RETURNING id::text AS id`,
      [this.tenantCtx.requireTenantId(), t(a.p.branch), a.caja, a.hoy, a.p.request_id, a.planeado, a.abre,
        a.p.cashier_code, a.p.shift, a.p.fund, a.p.cash_warn, a.p.cash_max, a.hora, a.userId],
    )).rows[0]?.id ?? null;
  }

  private async cerrar(trx: Knex.Transaction, id: string, c: Cierre): Promise<void> {
    await trx.raw(
      `UPDATE ${TABLA} SET status = ?, kepler_opening = ?, kepler_opened_at = ?, note = ?, kepler_cashier_code = ?, updated_at = now(), updated_by = ?::uuid
        WHERE tenant_id = ? AND id = ?::uuid AND status IN ('escribiendo', 'en_duda')`,
      [c.status, c.kepler_opening, c.kepler_opened_at, c.note, c.status === 'abierta' || c.status === 'ya_estaba' ? c.cashier_code : null, this.usuario(), this.tenantCtx.requireTenantId(), id]);
  }
}

const sinCerrar = (a: Anotacion): boolean => a.status === 'escribiendo' || a.status === 'en_duda';

function deKepler(r: ResultadoApertura, planeado: number, cajera: string, hora: string): Cierre {
  if ('turno' in r) {
    return { status: r.estado, kepler_opening: r.turno.numero, kepler_opened_at: r.turno.hora, note: null, cashier_code: r.turno.cajera };
  }
  const numero = r.estado === 'en_duda' ? r.numero : planeado;
  return { status: r.estado, kepler_opening: numero, kepler_opened_at: r.estado === 'en_duda' ? hora : null, note: r.motivo, cashier_code: cajera };
}

const enDuda = (branch: string, register: number, motivo: string): PresaleRegisterOpenResponse => ({ status: 'en_duda', branch, register, reasons: [motivo] });

function respuesta(branch: string, a: Contestable): PresaleRegisterOpenResponse {
  if (a.status === 'abierta' || a.status === 'ya_estaba') {
    return { status: a.status, branch, register: a.caja, opening: Number(a.kepler_opening), cashier_code: a.cashier_code, opened_at: a.kepler_opened_at ?? '' };
  }
  if (a.status === 'en_duda') {
    return enDuda(branch, a.caja, 'Kepler no confirmó si la caja quedó abierta. No la abras en Kepler todavía: vuelve a preguntar en un momento');
  }
  return { status: 'rechazada', branch, reasons: [a.note || 'No se abrió'] };
}

/** Primero quienes ya cobran en esa caja, la más reciente arriba; después el resto del catálogo. */
function cajeras(catalogo: ReadonlyMap<string, string>, recientes: readonly string[]): PresaleRegisterCashier[] {
  const r = recientes.filter((c) => catalogo.has(c));
  const ya = new Set(r);
  return [
    ...r.map((code) => ({ code, name: catalogo.get(code) as string, recent: true })),
    ...[...catalogo].filter(([code]) => !ya.has(code)).map(([code, name]) => ({ code, name, recent: false })),
  ];
}
