import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  HrEstadoPrenomina, HrLoteNomipaqDto, HrPersonaLoteDto, HrPersonaPrenominaDto, HrPrenominaSombraDto,
} from '@megadulces/contracts';
import { HrAttendanceReportService } from '../attendance/attendance-report.service';
import { TIPOS_CON_FOLIO_IMSS } from '../attendance/logic/folio-imss';
import { tipoIncidencia } from '../attendance/logic/incidencias';
import { HrNominaPuenteService } from './nomina-puente.service';
import { esViernes } from './periodo';
import { mapaDeLaSemana } from './mapa-de-incidencias';
import {
  loteDePersona, resumenDelLote,
  type EstadoEnElLote, type IncidenciaDelDia, type LoteDePersona, type ReglaDelLote,
} from './lote-nomipaq';
import {
  FALTA_DEL_RELOJ, fundeDias, prenominaDePersona, resumenDeSombra,
  type DiaDeLaSuite, type IncidenciaDeNomipaq,
} from './prenomina';

/**
 * `[NE.4.1]` + `[NE.4.2]` R1 y R2 en sombra — **la prenómina de una semana de pago, contra lo que
 * RH tecleó en NomiPAQ**. Sólo lee: no escribe alias, ni cierres, ni nada en NomiPAQ.
 *
 * ── De dónde sale cada cosa ─────────────────────────────────────────────────────────────────
 *  · **El universo**: quien tuvo percepciones en NomiPAQ esa semana
 *    (`contpaqi_ods.v_nomipaq_movimiento_periodo`, una sola copia), más quien sólo trae
 *    incidencias. El nombre, de `v_nomina_empleado`.
 *  · **La persona en la Suite** (R1): `HrNominaPuenteService.ligasEnSombra` — el alias registrado
 *    o el empate por nombre, el mismo que usa el puente.
 *  · **Sus días**: `HrAttendanceReportService.calcular`, plaza por plaza, sábado a viernes. Es el
 *    mismo cálculo de `/rh/asistencia` y de la foto del cierre: aquí no se recalcula nada.
 *  · **El testigo**: `contpaqi_ods.v_nomipaq_incidencia` (la tarjeta de incidencias de NomiPAQ).
 *  · **El mapa de claves**: `hr.payroll_incidence_map` (RLS: dentro de la transacción del tenant).
 *
 * ⚠️ La semana de asistencia se cierra de jueves a miércoles y la de NomiPAQ es sábado a viernes
 *    (D2 de la ficha, pendiente). La sombra mide sábado a viernes y NO exige cierre: compara lo
 *    que la Suite sabe hoy de esa semana.
 */
@Injectable()
export class HrNominaPrenominaService {
  private readonly logger = new Logger(HrNominaPrenominaService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly puente: HrNominaPuenteService,
    private readonly asistencia: HrAttendanceReportService,
  ) {}

  async sombra(viernes?: string): Promise<HrPrenominaSombraDto> {
    if (viernes !== undefined && !(/^\d{4}-\d{2}-\d{2}$/.test(viernes) && esViernes(viernes))) {
      throw new BadRequestException('La semana de pago se pide por su viernes (yyyy-MM-dd).');
    }
    const t0 = Date.now();
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run(tenant, async (trx) => {
      const { desde, hasta, testigo, universo, mapa, ligas, porUsuario, plazas, nombresDePlaza, semanas } =
        await this.cargar(trx, tenant, viernes);

      const personas: HrPersonaPrenominaDto[] = [];
      for (const u of universo) {
        const liga = ligas.get(u.codigo);
        const userId = liga?.userId ?? null;
        const suyos = userId ? porUsuario.get(userId) : undefined;
        const dias = suyos ? fundeDias([...suyos.values()]) : null;
        const r = prenominaDePersona({ desde, hasta, dias, testigo: testigo.get(u.codigo) ?? [], mapa: mapa.filas });
        const estado: HrEstadoPrenomina = !userId ? 'sin_puente' : !dias ? 'sin_reloj' : r.cuadra ? 'cuadra' : 'difiere';
        personas.push({
          codigo: u.codigo,
          nombre: u.nombre,
          liga: liga && liga.userId !== null ? liga.via : null,
          motivoSinPuente: !liga ? 'sin-candidato' : liga.userId === null ? liga.motivo : null,
          userId,
          plazas: suyos ? [...suyos.keys()].sort() : [],
          estado,
          renglones: r.renglones.map((x) => ({ ...x })),
          sinMapa: r.sinMapa.map((s) => ({ fecha: s.fecha, tipo: s.suiteKind })),
          diasSinMedir: r.diasSinMedir.length,
        });
      }
      const orden: Record<HrEstadoPrenomina, number> = { difiere: 0, sin_reloj: 1, sin_puente: 2, cuadra: 3 };
      personas.sort((a, b) => orden[a.estado] - orden[b.estado] || a.nombre.localeCompare(b.nombre, 'es'));

      const resumen = resumenDeSombra(personas, [...testigo.values()].reduce((s, l) => s + l.length, 0), plazas);
      const out: HrPrenominaSombraDto = {
        periodo: { desde, hasta },
        semanas,
        nombresDeClave: await this.nombresDeClave(trx, resumen.porClave.map((c) => c.clave)),
        nombresDePlaza,
        nombresDeTipo: nombresDeTipo(personas),
        resumen,
        mapa: { propuestos: mapa.propuestos, confirmados: mapa.confirmados },
        personas,
        calculadoEnMs: Date.now() - t0,
      };
      this.logger.log(
        `[NE.4.2] sombra ${desde}..${hasta}: ${out.resumen.personas} personas, cuadran ${out.resumen.cuadran}, ` +
        `testigo ${out.resumen.testigo}, coincide ${out.resumen.coincide}, cierra ${out.resumen.cierra}, ${out.calculadoEnMs} ms`,
      );
      return out;
    });
  }

  /**
   * `[NE.4.3]` R3b — **el lote de la semana para NomiPAQ**: lo que la Suite mandaría, renglón por
   * renglón, listo o detenido y por qué (`lote-nomipaq.ts`). Sólo lee: no arma el archivo (espera la
   * plantilla de NomiPAQ, R3c) ni escribe nada. Misma semana, universo, puente y días que `sombra`.
   */
  async lote(viernes?: string): Promise<HrLoteNomipaqDto> {
    if (viernes !== undefined && !(/^\d{4}-\d{2}-\d{2}$/.test(viernes) && esViernes(viernes))) {
      throw new BadRequestException('La semana de pago se pide por su viernes (yyyy-MM-dd).');
    }
    const t0 = Date.now();
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run(tenant, async (trx) => {
      const { desde, hasta, testigo, universo, mapa, ligas, porUsuario, incidenciasPorDia, semanas } =
        await this.cargar(trx, tenant, viernes);
      const folios = await this.folios(trx, incidenciasPorDia);

      const calculadas: Array<{ persona: Omit<HrPersonaLoteDto, 'renglones' | 'sinEquivalente' | 'diasSinMedir'>; lote: LoteDePersona | null }> = [];
      let esperadas = 0;
      for (const u of universo) {
        const liga = ligas.get(u.codigo);
        const userId = liga?.userId ?? null;
        const suyos = userId ? porUsuario.get(userId) : undefined;
        const dias = suyos ? fundeDias([...suyos.values()]) : null;
        const estado: EstadoEnElLote = !userId ? 'sin_puente' : !dias ? 'sin_reloj' : 'en_lote';
        let lote: LoteDePersona | null = null;
        if (userId && dias) {
          lote = loteDePersona({
            desde, hasta, dias, mapa: mapa.filas,
            incidenciasDe: (fecha, tipo) => (incidenciasPorDia.get(`${userId}|${fecha}|${tipo}`) ?? [])
              .map((id): IncidenciaDelDia => folios.get(id) ?? { id, folio: null, caso: null }),
          });
          // El testigo de la ley 4: lo que la Suite espera según la prenómina, calculado por su propio camino.
          esperadas += prenominaDePersona({ desde, hasta, dias, testigo: testigo.get(u.codigo) ?? [], mapa: mapa.filas })
            .renglones.filter((r) => r.resultado !== 'solo_nomipaq').length;
        }
        calculadas.push({
          persona: {
            codigo: u.codigo, nombre: u.nombre, userId, estado,
            motivoSinPuente: !liga ? 'sin-candidato' : liga.userId === null ? liga.motivo : null,
          },
          lote,
        });
      }
      const resumen = resumenDelLote(calculadas.map((c) => ({ estado: c.persona.estado, lote: c.lote })), esperadas);
      const personas: HrPersonaLoteDto[] = calculadas.map(({ persona, lote }) => ({
        ...persona,
        renglones: (lote?.renglones ?? []).map((r) => ({
          ...r, incidencias: [...r.incidencias], motivos: [...r.motivos], sinFolio: r.sinFolio ? { ...r.sinFolio } : null,
        })),
        sinEquivalente: (lote?.sinEquivalente ?? []).map((s) => ({ fecha: s.fecha, tipo: s.suiteKind })),
        diasSinMedir: lote?.diasSinMedir.length ?? 7,
      }));
      const detenida = (p: HrPersonaLoteDto) => p.renglones.some((r) => r.motivos.length > 0) || p.sinEquivalente.length > 0;
      const orden = (p: HrPersonaLoteDto) => (p.estado === 'en_lote' ? (detenida(p) ? 0 : 3) : p.estado === 'sin_reloj' ? 1 : 2);
      personas.sort((a, b) => orden(a) - orden(b) || a.nombre.localeCompare(b.nombre, 'es'));

      const claves = [...new Set(personas.flatMap((p) => p.renglones.map((r) => r.clave)))];
      const out: HrLoteNomipaqDto = {
        periodo: { desde, hasta },
        semanas,
        nombresDeClave: await this.nombresDeClave(trx, claves),
        nombresDeTipo: nombresDeTipo(personas.map((p) => ({ renglones: p.renglones, sinMapa: p.sinEquivalente }))),
        resumen,
        mapa: { propuestos: mapa.propuestos, confirmados: mapa.confirmados },
        plantilla: 'pendiente',
        personas,
        calculadoEnMs: Date.now() - t0,
      };
      this.logger.log(
        `[NE.4.3] lote ${desde}..${hasta}: ${resumen.renglones} renglones, listos ${resumen.listos}, ` +
        `regla propuesta ${resumen.porMotivo.regla_propuesta}, sin folio ${resumen.porMotivo.falta_folio_imss}, cierra ${resumen.cierra}, ${out.calculadoEnMs} ms`,
      );
      return out;
    });
  }

  /** Lo que `sombra` y `lote` leen de una semana, en serie: una transacción es una conexión. */
  private async cargar(trx: Knex.Transaction, tenant: string, viernes: string | undefined) {
    const hasta = viernes ?? (await this.ultimoViernes(trx));
    const desde = masDias(hasta, -6);
    const testigo = await this.testigo(trx, desde, hasta);
    const universo = await this.universo(trx, desde, hasta, [...testigo.keys()]);
    if (!universo.length) throw new NotFoundException(`NomiPAQ no tiene la semana ${desde} a ${hasta} afectada.`);
    const mapa = await this.mapa(trx, desde, hasta);
    const ligas = await this.puente.ligasEnSombra(trx, tenant, universo.map((u) => ({ codigo: u.codigo, nombreCompleto: u.nombre })));
    const { porUsuario, incidenciasPorDia, plazas, nombresDePlaza } = await this.diasDeLaSuite(trx, desde, hasta);
    const semanas = await this.semanas(trx);
    return { desde, hasta, testigo, universo, mapa, ligas, porUsuario, incidenciasPorDia, plazas, nombresDePlaza, semanas };
  }

  /** El folio del IMSS de las incapacidades de la semana (sólo de los tipos que lo llevan). */
  private async folios(trx: Knex.Transaction, porDia: Map<string, string[]>): Promise<Map<string, IncidenciaDelDia>> {
    const ids = new Set<string>();
    for (const [k, l] of porDia) if (TIPOS_CON_FOLIO_IMSS.has(k.split('|')[2])) for (const id of l) ids.add(id);
    if (!ids.size) return new Map();
    const filas: Array<{ id: string; site_code: string | null; imss_folio: string | null; imss_case: string | null }> = await trx('hr.attendance_incidents')
      .whereIn('id', [...ids]).select('id', 'site_code', 'imss_folio', 'imss_case');
    return new Map(filas.map((f) => [f.id, { id: f.id, folio: f.imss_folio, caso: f.imss_case, sitio: f.site_code }]));
  }

  /** El último viernes con tarjeta de incidencias afectada en NomiPAQ. */
  private async ultimoViernes(trx: Knex.Transaction): Promise<string> {
    const { rows } = await trx.raw(
      `SELECT max(period_to)::text AS v FROM contpaqi_ods.v_nomipaq_incidencia WHERE period_to - period_from = 6`,
    );
    const v = rows[0]?.v as string | null;
    if (!v) throw new NotFoundException('NomiPAQ no tiene ninguna semana con incidencias.');
    return v;
  }

  /** Los viernes de pago con tarjeta en NomiPAQ, para elegir otra semana (el mismo criterio que `ultimoViernes`). */
  private async semanas(trx: Knex.Transaction): Promise<string[]> {
    const { rows } = await trx.raw(
      `SELECT period_to::text AS v
         FROM (SELECT DISTINCT period_to FROM contpaqi_ods.v_nomipaq_incidencia WHERE period_to - period_from = 6) s
        ORDER BY period_to DESC LIMIT 12`,
    );
    return (rows as Array<{ v: string }>).map((r) => r.v);
  }

  /** Cómo llama NomiPAQ a cada clave: el nombre de su uso más reciente. Lo que NomiPAQ no trae no se inventa. */
  private async nombresDeClave(trx: Knex.Transaction, claves: string[]): Promise<Array<{ clave: string; nombre: string }>> {
    if (!claves.length) return [];
    const { rows } = await trx.raw(
      `SELECT DISTINCT ON (incidence_code) incidence_code AS clave, btrim(incidence) AS nombre
         FROM contpaqi_ods.v_nomipaq_incidencia
        WHERE incidence_code = ANY(?::text[]) AND nullif(btrim(incidence), '') IS NOT NULL
        ORDER BY incidence_code, period_to DESC`,
      [claves],
    );
    return (rows as Array<{ clave: string; nombre: string }>).map((r) => ({ clave: r.clave, nombre: r.nombre }));
  }

  /** La tarjeta de incidencias de NomiPAQ de la semana, por código de empleado. */
  private async testigo(trx: Knex.Transaction, desde: string, hasta: string): Promise<Map<string, IncidenciaDeNomipaq[]>> {
    const { rows } = await trx.raw(
      `SELECT employee_code AS codigo, incidence_date::text AS fecha, incidence_code AS clave
         FROM contpaqi_ods.v_nomipaq_incidencia
        WHERE period_from = ?::date AND period_to = ?::date`,
      [desde, hasta],
    );
    const out = new Map<string, IncidenciaDeNomipaq[]>();
    for (const r of rows as Array<{ codigo: string; fecha: string; clave: string }>) {
      const l = out.get(r.codigo) ?? [];
      l.push({ fecha: r.fecha, clave: r.clave });
      out.set(r.codigo, l);
    }
    return out;
  }

  /** Quien cobró en NomiPAQ esa semana, más quien sólo trae incidencias, con su nombre de NomiPAQ. */
  private async universo(trx: Knex.Transaction, desde: string, hasta: string, conIncidencia: string[]): Promise<Array<{ codigo: string; nombre: string }>> {
    const { rows } = await trx.raw(
      `WITH u AS (
         SELECT DISTINCT employee_code FROM contpaqi_ods.v_nomipaq_movimiento_periodo
          WHERE period_from = ?::date AND period_to = ?::date AND concept_kind = 'P'
         UNION
         SELECT unnest(?::text[]))
       SELECT u.employee_code AS codigo, coalesce(e.full_name, '') AS nombre
         FROM u LEFT JOIN contpaqi_ods.v_nomina_empleado e ON e.employee_code = u.employee_code`,
      [desde, hasta, conIncidencia],
    );
    return (rows as Array<{ codigo: string; nombre: string }>).map((r) => ({ codigo: r.codigo, nombre: r.nombre.trim() }));
  }

  private async mapa(trx: Knex.Transaction, desde: string, hasta: string): Promise<{ filas: ReglaDelLote[]; propuestos: number; confirmados: number }> {
    const filas = await trx('hr.payroll_incidence_map').whereNull('deleted_at')
      .select('suite_kind', 'nomipaq_code', 'source',
        trx.raw(`to_char(valid_from, 'YYYY-MM-DD') AS valid_from`), trx.raw(`to_char(valid_to, 'YYYY-MM-DD') AS valid_to`));
    const mapa: ReglaDelLote[] = filas.map((f: Record<string, unknown>) => ({
      suiteKind: String(f['suite_kind']),
      nomipaqCode: f['nomipaq_code'] == null ? null : String(f['nomipaq_code']),
      validFrom: String(f['valid_from']),
      validTo: f['valid_to'] == null ? null : String(f['valid_to']),
      estado: f['source'] === 'confirmado' ? 'confirmado' : 'propuesto',
    }));
    return { filas: mapa, ...mapaDeLaSemana(filas as Array<Record<string, unknown>>, desde, hasta) };
  }

  /**
   * Los días de cada persona de la Suite, plaza por plaza: `userId → plaza → días`. Y qué incidencias
   * tocan cada día, por tipo (`userId|fecha|tipo → ids`), para que el lote encuentre su folio.
   */
  private async diasDeLaSuite(trx: Knex.Transaction, desde: string, hasta: string): Promise<{
    porUsuario: Map<string, Map<string, DiaDeLaSuite[]>>; incidenciasPorDia: Map<string, string[]>;
    plazas: number; nombresDePlaza: Array<{ plaza: string; nombre: string }>;
  }> {
    const sitios: Array<{ code: string; name: string | null }> = await trx('hr.attendance_sites').where({ is_active: true }).orderBy('code').select('code', 'name');
    const porUsuario = new Map<string, Map<string, DiaDeLaSuite[]>>();
    const incidenciasPorDia = new Map<string, string[]>();
    for (const s of sitios) {
      const calc = await this.asistencia.calcular(trx, s.code, desde, hasta);
      for (const p of calc.personas) {
        if (!p.userId) continue;
        const dias: DiaDeLaSuite[] = [];
        for (const sem of p.semanas) {
          for (const d of sem.dias) {
            if (d.fecha < desde || d.fecha > hasta) continue;
            dias.push({ fecha: d.fecha, estado: d.estado, incidencias: (d.incidencias ?? []).map((i) => i.tipo) });
            for (const i of d.incidencias ?? []) {
              const k = `${p.userId}|${d.fecha}|${i.tipo}`;
              const ya = incidenciasPorDia.get(k) ?? [];
              if (!ya.includes(i.id)) incidenciasPorDia.set(k, [...ya, i.id]);
            }
          }
        }
        if (!dias.length) continue;
        const delUsuario = porUsuario.get(p.userId) ?? new Map<string, DiaDeLaSuite[]>();
        delUsuario.set(s.code, [...(delUsuario.get(s.code) ?? []), ...dias]);
        porUsuario.set(p.userId, delUsuario);
      }
    }
    return {
      porUsuario, incidenciasPorDia, plazas: sitios.length,
      nombresDePlaza: sitios.map((s) => ({ plaza: s.code, nombre: (s.name ?? '').trim() || s.code })),
    };
  }
}

/**
 * El nombre de cada tipo de la Suite que aparece en la semana (de dónde sale una clave, o lo que no
 * tiene equivalente), con la etiqueta del catálogo de incidencias. El día sin checadas no es una
 * incidencia del catálogo: se nombra aquí. Un tipo que el catálogo no conoce no se nombra.
 */
function nombresDeTipo(
  personas: ReadonlyArray<{ renglones: ReadonlyArray<{ desde: string | null }>; sinMapa: ReadonlyArray<{ tipo: string }> }>,
): Array<{ tipo: string; nombre: string }> {
  const tipos = new Set<string>();
  for (const p of personas) {
    for (const r of p.renglones) if (r.desde) tipos.add(r.desde);
    for (const s of p.sinMapa) tipos.add(s.tipo);
  }
  const out: Array<{ tipo: string; nombre: string }> = [];
  for (const tipo of [...tipos].sort()) {
    const nombre = tipo === FALTA_DEL_RELOJ ? 'Día sin checar' : tipoIncidencia(tipo)?.etiqueta;
    if (nombre) out.push({ tipo, nombre });
  }
  return out;
}

function masDias(fecha: string, n: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
