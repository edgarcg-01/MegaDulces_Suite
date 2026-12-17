import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import type { HrDecideReglaDto, HrMapaPrenominaDto, HrReglaDecididaDto, HrReglaDelMapaDto } from '@megadulces/contracts';
import { TIPOS_INCIDENCIA, tipoIncidencia } from '../attendance/logic/incidencias';
import { FALTA_DEL_RELOJ } from './prenomina';
import { decidirRegla, ReglaRechazada, type ReglaVigente } from './mapa-de-incidencias';

/** El nombre de un tipo de la Suite, el mismo que usa la prenómina. */
const nombreDeTipo = (t: string): string | null => (t === FALTA_DEL_RELOJ ? 'Día sin checar' : tipoIncidencia(t)?.etiqueta ?? null);

/**
 * `[NE.4.2]` R2 · C2 — **EL MAPA DE CLAVES DE NOMIPAQ, QUE RH CONFIRMA O CORRIGE.**
 *
 * La prenómina en sombra compara lo que la Suite mandaría contra lo que RH tecleó, y «lo que la
 * Suite mandaría» depende del mapa (`hr.payroll_incidence_map`). Ese mapa nació propuesto: sin un
 * camino para confirmarlo, la prenómina comparaba contra una adivinanza y nunca podía cuadrar.
 *
 * Qué hace cada decisión lo dice `decidirRegla` (puro, probado); aquí sólo se lee y se escribe, en
 * una transacción, con quien firma. La base cuida lo firmado aunque esto se equivoque (trigger
 * `payroll_incidence_map_guarda`, migración `20261217082255_ne42b_el_mapa_de_incidencias_se_confirma.js`).
 *
 * No escribe nada en NomiPAQ: el mapa sólo cambia lo que la Suite compara.
 */
@Injectable()
export class HrNominaMapaService {
  private readonly logger = new Logger(HrNominaMapaService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private run<T>(fn: (trx: Knex.Transaction, tenant: string) => Promise<T>): Promise<T> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run(tenant, (trx) => fn(trx, tenant));
  }

  /** El mapa vigente hoy, con lo necesario para decidir. No escribe nada. */
  mapa(): Promise<HrMapaPrenominaDto> {
    return this.run((trx) => this.leer(trx, todayMx()));
  }

  /** Confirma, corrige o da de alta una regla. Repetir la misma decisión no cambia nada. */
  async decide(b: HrDecideReglaDto): Promise<HrReglaDecididaDto> {
    const suiteKind = String(b?.suiteKind ?? '').trim();
    if (!suiteKind) throw new BadRequestException('Falta el tipo de incidencia.');
    if (suiteKind !== FALTA_DEL_RELOJ && !tipoIncidencia(suiteKind)) {
      throw new BadRequestException(`«${suiteKind}» no es un tipo de incidencia de la Suite.`);
    }
    const clave = b?.nomipaqCode == null || String(b.nomipaqCode).trim() === '' ? null : String(b.nomipaqCode).trim();
    const quien = this.tenantCtx.get()?.userId;
    if (!quien) throw new BadRequestException('Una regla se firma: no se pudo saber quién la decide.');
    const hoy = todayMx();

    return this.run(async (trx, tenant) => {
      // La regla vigente de ese tipo, bloqueada: dos decisiones a la vez no se pisan.
      const fila = await trx('hr.payroll_incidence_map')
        .where({ tenant_id: tenant, suite_kind: suiteKind }).whereNull('deleted_at')
        .where('valid_from', '<=', hoy)
        .where((q) => q.whereNull('valid_to').orWhere('valid_to', '>=', hoy))
        .forUpdate()
        .first('id', 'nomipaq_code', 'source', trx.raw(`to_char(valid_from, 'YYYY-MM-DD') AS valid_from`));
      const vigente: ReglaVigente | null = fila
        ? { id: String(fila.id), nomipaqCode: fila.nomipaq_code ?? null, estado: fila.source, validFrom: String(fila.valid_from) }
        : null;

      // ⛔ Lo que la pantalla mostró tiene que ser lo que hay: si cambió, no se decide sobre otra cosa.
      const vio = b?.vista ?? null;
      const igual = vio === null ? vigente === null
        : vigente !== null && vigente.nomipaqCode === (vio.nomipaqCode ?? null) && vigente.estado === vio.estado;
      if (!igual) throw new ConflictException('Esa regla cambió mientras la revisabas: vuelve a cargar el mapa.');

      if (clave !== null) {
        const { rows } = await trx.raw(`SELECT 1 FROM contpaqi_ods.v_nomipaq_incidencia WHERE incidence_code = ? LIMIT 1`, [clave]);
        if (!rows.length) throw new BadRequestException(`La clave ${clave} nunca se ha tecleado en NomiPAQ.`);
      }

      const { rows: [ini] } = await trx.raw(
        `SELECT coalesce(to_char(min(valid_from), 'YYYY-MM-DD'), ?) AS d FROM hr.payroll_incidence_map WHERE tenant_id = ? AND deleted_at IS NULL`,
        [hoy, tenant],
      );
      let decision;
      try {
        decision = decidirRegla({ vigente, clave, nota: String(b?.nota ?? ''), hoy, inicioDelMapa: String(ini.d) });
      } catch (e) {
        if (e instanceof ReglaRechazada) throw new BadRequestException(e.message);
        throw e;
      }

      const nota = String(b?.nota ?? '').trim() || null;
      const firmada = (desde: string) => ({
        tenant_id: tenant, suite_kind: suiteKind, nomipaq_code: clave, source: 'confirmado', note: nota,
        valid_from: desde, confirmed_by: quien, confirmed_at: trx.fn.now(), created_by: quien, updated_by: quien,
      });
      switch (decision.accion) {
        case 'sin_cambio':
          break;
        case 'confirmar':
          await trx('hr.payroll_incidence_map').where({ id: decision.id }).update({
            source: 'confirmado', confirmed_by: quien, confirmed_at: trx.fn.now(), updated_by: quien, updated_at: trx.fn.now(),
          });
          break;
        case 'corregir_propuesta':
          await trx('hr.payroll_incidence_map').where({ id: decision.retira }).update({
            deleted_at: trx.fn.now(), deleted_by: quien, updated_by: quien, updated_at: trx.fn.now(),
          });
          await trx('hr.payroll_incidence_map').insert(firmada(decision.desde));
          break;
        case 'cambiar_confirmada':
          await trx('hr.payroll_incidence_map').where({ id: decision.cierra }).update({
            valid_to: decision.hasta, ended_note: nota, updated_by: quien, updated_at: trx.fn.now(),
          });
          await trx('hr.payroll_incidence_map').insert(firmada(decision.desde));
          break;
        case 'alta':
          await trx('hr.payroll_incidence_map').insert(firmada(decision.desde));
          break;
      }
      if (decision.accion !== 'sin_cambio') {
        this.logger.log(`[NE.4.2] mapa: ${suiteKind} → ${clave ?? 'no se manda'} (${decision.accion})`);
      }
      const despues = await this.leer(trx, hoy);
      const regla = despues.reglas.find((r) => r.suiteKind === suiteKind);
      if (!regla) throw new Error(`[NE.4.2] la regla de ${suiteKind} no quedó vigente`);
      return { accion: decision.accion, regla };
    });
  }

  private async leer(trx: Knex.Transaction, hoy: string): Promise<HrMapaPrenominaDto> {
    const filas = await trx('hr.payroll_incidence_map as m')
      .leftJoin('identity.users as u', 'u.id', 'm.confirmed_by')
      .whereNull('m.deleted_at')
      .where('m.valid_from', '<=', hoy)
      .where((q) => q.whereNull('m.valid_to').orWhere('m.valid_to', '>=', hoy))
      .select('m.suite_kind', 'm.nomipaq_code', 'm.source', 'm.note', 'm.created_by', 'u.nombre as confirmado_por',
        trx.raw(`to_char(m.valid_from, 'YYYY-MM-DD') AS valid_from`),
        trx.raw(`to_char(m.confirmed_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS confirmado_el`));
    // Cada clave que se ha tecleado, con el último nombre que NomiPAQ le dio (si alguna vez tuvo uno).
    const { rows: claves } = await trx.raw(
      `SELECT DISTINCT ON (incidence_code) incidence_code AS clave, nullif(btrim(incidence), '') AS nombre
         FROM contpaqi_ods.v_nomipaq_incidencia
        ORDER BY incidence_code, (nullif(btrim(incidence), '') IS NULL), period_to DESC`,
    );
    const tecleadas = new Set((claves as Array<{ clave: string }>).map((c) => c.clave));
    const nombreDeClave = new Map<string, string>(
      (claves as Array<{ clave: string; nombre: string | null }>).filter((c) => c.nombre !== null).map((c) => [c.clave, c.nombre as string]),
    );
    const reglas: HrReglaDelMapaDto[] = (filas as Array<Record<string, string | null>>).map((f) => ({
      suiteKind: String(f['suite_kind']),
      nombreTipo: nombreDeTipo(String(f['suite_kind'])),
      nomipaqCode: f['nomipaq_code'] ?? null,
      nombreClave: f['nomipaq_code'] ? nombreDeClave.get(f['nomipaq_code']) ?? null : null,
      estado: f['source'] === 'confirmado' ? 'confirmado' : 'propuesto',
      nota: f['note'] ?? null,
      // La semilla de la migración no tiene autor; lo que da de alta o cambia RH, sí.
      notaDeRh: f['created_by'] != null,
      enNomipaq: f['nomipaq_code'] == null || tecleadas.has(f['nomipaq_code']),
      cambiaManana: f['source'] === 'confirmado' && String(f['valid_from']) >= hoy,
      validFrom: String(f['valid_from']),
      confirmadoPor: f['confirmado_por'] ? String(f['confirmado_por']).trim() : null,
      confirmadoEl: f['confirmado_el'] ?? null,
    }));
    reglas.sort((a, b) => (a.estado === b.estado ? 0 : a.estado === 'propuesto' ? -1 : 1)
      || (a.nombreTipo ?? a.suiteKind).localeCompare(b.nombreTipo ?? b.suiteKind, 'es'));
    const conRegla = new Set(reglas.map((r) => r.suiteKind));
    const sinRegla = [FALTA_DEL_RELOJ, ...TIPOS_INCIDENCIA.map((t) => t.tipo)]
      .filter((t) => !conRegla.has(t))
      .map((t) => ({ suiteKind: t, nombreTipo: nombreDeTipo(t) ?? t }));
    return {
      reglas,
      sinRegla,
      claves: [...tecleadas].map((clave) => ({ clave, nombre: nombreDeClave.get(clave) ?? null })),
      propuestos: reglas.filter((r) => r.estado === 'propuesto').length,
      confirmados: reglas.filter((r) => r.estado === 'confirmado').length,
    };
  }
}
