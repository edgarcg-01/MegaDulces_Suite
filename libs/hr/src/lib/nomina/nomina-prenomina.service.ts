import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  HrEstadoPrenomina, HrPersonaPrenominaDto, HrPrenominaSombraDto,
} from '@megadulces/contracts';
import { HrAttendanceReportService } from '../attendance/attendance-report.service';
import { tipoIncidencia } from '../attendance/logic/incidencias';
import { HrNominaPuenteService } from './nomina-puente.service';
import { esViernes } from './periodo';
import {
  FALTA_DEL_RELOJ, fundeDias, prenominaDePersona, resumenDeSombra,
  type DiaDeLaSuite, type IncidenciaDeNomipaq, type MapaDeIncidencia,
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
      const hasta = viernes ?? (await this.ultimoViernes(trx));
      const desde = masDias(hasta, -6);

      // En serie: una transacción es una conexión.
      const testigo = await this.testigo(trx, desde, hasta);
      const universo = await this.universo(trx, desde, hasta, [...testigo.keys()]);
      if (!universo.length) throw new NotFoundException(`NomiPAQ no tiene la semana ${desde} a ${hasta} afectada.`);
      const mapa = await this.mapa(trx);
      const ligas = await this.puente.ligasEnSombra(trx, tenant, universo.map((u) => ({ codigo: u.codigo, nombreCompleto: u.nombre })));
      const { porUsuario, plazas, nombresDePlaza } = await this.diasDeLaSuite(trx, desde, hasta);
      const semanas = await this.semanas(trx);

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

  private async mapa(trx: Knex.Transaction): Promise<{ filas: MapaDeIncidencia[]; propuestos: number; confirmados: number }> {
    const filas = await trx('hr.payroll_incidence_map').whereNull('deleted_at')
      .select('suite_kind', 'nomipaq_code', 'source',
        trx.raw(`to_char(valid_from, 'YYYY-MM-DD') AS valid_from`), trx.raw(`to_char(valid_to, 'YYYY-MM-DD') AS valid_to`));
    return {
      filas: filas.map((f: Record<string, unknown>) => ({
        suiteKind: String(f['suite_kind']),
        nomipaqCode: f['nomipaq_code'] == null ? null : String(f['nomipaq_code']),
        validFrom: String(f['valid_from']),
        validTo: f['valid_to'] == null ? null : String(f['valid_to']),
      })),
      propuestos: filas.filter((f: Record<string, unknown>) => f['source'] === 'propuesto').length,
      confirmados: filas.filter((f: Record<string, unknown>) => f['source'] === 'confirmado').length,
    };
  }

  /** Los días de cada persona de la Suite, plaza por plaza: `userId → plaza → días`. */
  private async diasDeLaSuite(trx: Knex.Transaction, desde: string, hasta: string): Promise<{
    porUsuario: Map<string, Map<string, DiaDeLaSuite[]>>; plazas: number; nombresDePlaza: Array<{ plaza: string; nombre: string }>;
  }> {
    const sitios: Array<{ code: string; name: string | null }> = await trx('hr.attendance_sites').where({ is_active: true }).orderBy('code').select('code', 'name');
    const porUsuario = new Map<string, Map<string, DiaDeLaSuite[]>>();
    for (const s of sitios) {
      const calc = await this.asistencia.calcular(trx, s.code, desde, hasta);
      for (const p of calc.personas) {
        if (!p.userId) continue;
        const dias: DiaDeLaSuite[] = [];
        for (const sem of p.semanas) {
          for (const d of sem.dias) {
            if (d.fecha < desde || d.fecha > hasta) continue;
            dias.push({ fecha: d.fecha, estado: d.estado, incidencias: (d.incidencias ?? []).map((i) => i.tipo) });
          }
        }
        if (!dias.length) continue;
        const delUsuario = porUsuario.get(p.userId) ?? new Map<string, DiaDeLaSuite[]>();
        delUsuario.set(s.code, [...(delUsuario.get(s.code) ?? []), ...dias]);
        porUsuario.set(p.userId, delUsuario);
      }
    }
    return {
      porUsuario, plazas: sitios.length,
      nombresDePlaza: sitios.map((s) => ({ plaza: s.code, nombre: (s.name ?? '').trim() || s.code })),
    };
  }
}

/**
 * El nombre de cada tipo de la Suite que aparece en la semana (de dónde sale una clave, o lo que no
 * tiene equivalente), con la etiqueta del catálogo de incidencias. El día sin checadas no es una
 * incidencia del catálogo: se nombra aquí. Un tipo que el catálogo no conoce no se nombra.
 */
function nombresDeTipo(personas: readonly HrPersonaPrenominaDto[]): Array<{ tipo: string; nombre: string }> {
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
