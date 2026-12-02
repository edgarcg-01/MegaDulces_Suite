import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  AjusteResumen,
  EstadoDeHallazgo,
  FirmarInformeDto,
  Hallazgo,
  HallazgoDto,
  InformeDelInventario,
  NuevaVersionDto,
  PapelDeFirma,
} from '@megadulces/contracts';
import { PAPELES_DE_FIRMA } from '@megadulces/contracts';
import { AjusteKeplerService } from '../ajuste-kepler/ajuste-kepler.service';
import { calcularIndicadores, HORAS_OBJETIVO_POR_DEFECTO, type Pieza } from '../indicadores/indicadores';
import { leerIndicadores } from '../indicadores/indicadores.lectura';
import { mensajeDeError } from '../indicadores/rastro.lectura';
import { armarInforme, huellaDe, type ContenidoDelInforme } from './informe';
import { existeRel, leerExtrasDelInforme, tieneColumna } from './informe.lectura';

/**
 * `[ICR.Z.K]` **El informe final del inventario total**: lo arma (lectura) y guarda lo que es propio del
 * informe (hallazgos, versión y firmas).
 *
 * Reglas que se EJECUTAN aquí y, de respaldo, en la base (triggers de la migración `20261202071306`):
 *  · ⛔ Un informe firmado no se edita: la primera firma congela el contenido; para cambiarlo se abre la
 *    versión siguiente diciendo qué cambió. Mientras la última versión esté firmada, los hallazgos
 *    tampoco cambian (409 `INFORME_FIRMADO`).
 *  · Se firma sólo un folio CERRADO (reconciliado): un avance no se firma (409 `INFORME_FOLIO_ABIERTO`).
 *  · Una firma por papel y una persona no firma dos papeles; el papel «capitán» lo firma sólo el
 *    capitán del folio (`captain_user_id`).
 *  · ⚠️ NO MEDIDO: el sistema no sabe quién es el encargado, Prevención, Contraloría o Dirección; para esos
 *    papeles basta tener la llave del supervisor. Se declara en la firma (no se finge verificación).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ESTADOS: readonly EstadoDeHallazgo[] = ['abierto', 'en_proceso', 'cerrado'];

interface FilaFolio {
  id: string;
  status: string;
  warehouse_id: string | null;
  kepler_code: string | null;
  fecha_corte: string | null;
  captain_user_id: string | null;
  /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles: el informe lo rotula «Folio de prueba». */
  es_prueba: boolean;
}

interface FilaVersion {
  id: string;
  version: number;
  estado: 'borrador' | 'firmado';
  huella: string | null;
  contenido: ContenidoDelInforme | null;
}

/** El error de la base que viene de los triggers de «firmado no se edita». */
function esFirmado(e: unknown): boolean {
  return /INFORME_FIRMADO/.test(mensajeDeError(e));
}

const texto = (v: unknown, campo: string, max: number, obligatorio = false): string | null => {
  if (v == null || (typeof v === 'string' && v.trim() === '')) {
    if (obligatorio) throw new BadRequestException({ code: 'CAMPO_OBLIGATORIO', message: `Falta «${campo}».` });
    return null;
  }
  if (typeof v !== 'string') throw new BadRequestException({ code: 'CAMPO_INVALIDO', message: `«${campo}» debe ser texto.` });
  const t = v.trim();
  if (t.length > max) throw new BadRequestException({ code: 'CAMPO_INVALIDO', message: `«${campo}» admite ${max} caracteres.` });
  return t;
};
const uuidO = (v: unknown, campo: string): string | null => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !UUID.test(v)) throw new BadRequestException({ code: 'CAMPO_INVALIDO', message: `«${campo}» no es un identificador válido.` });
  return v;
};

@Injectable()
export class InventoryInformeService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly ajuste: AjusteKeplerService,
  ) {}

  private usuario(): string {
    const u = this.tenantCtx.get()?.userId;
    if (!u) throw new ForbiddenException('Sin usuario en la sesión.');
    return u;
  }

  private async leerFolio(t: Knex.Transaction, countId: string): Promise<FilaFolio> {
    const conCorte = await tieneColumna(t, 'commercial', 'inventory_counts', 'cut_at');
    const conCapitan = await tieneColumna(t, 'commercial', 'inventory_counts', 'captain_user_id');
    const { rows } = (await t.raw(
      `SELECT c.id::text, c.status, c.warehouse_id::text, w.kepler_code,
              to_char((COALESCE(${conCorte ? 'c.cut_at, ' : ''}c.started_at, c.created_at) AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS fecha_corte,
              ${conCapitan ? 'c.captain_user_id::text' : 'NULL::text'} AS captain_user_id,
              COALESCE((to_jsonb(c)->>'es_prueba')::boolean, false) AS es_prueba
         FROM commercial.inventory_counts c
         LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id AND w.tenant_id = c.tenant_id
        WHERE c.id = ?`,
      [countId],
    )) as { rows: FilaFolio[] };
    if (!rows[0]) throw new NotFoundException('El folio no existe.');
    return rows[0];
  }

  /** El informe con lo de HOY (sin sustituir por lo firmado). */
  async informeVivo(countId: string): Promise<InformeDelInventario> {
    const entrada = await this.tk.run((knex) => leerIndicadores(knex, countId));
    const ind = calcularIndicadores(entrada, { horas_objetivo: HORAS_OBJETIVO_POR_DEFECTO });
    const ajuste: Pieza<AjusteResumen> = await this.ajuste
      .resumen(countId)
      .then((d): Pieza<AjusteResumen> => ({ ok: true, datos: d }))
      .catch((e: unknown): Pieza<AjusteResumen> => ({ ok: false, error: mensajeDeError(e) }));
    const lb = ind.linea_base;
    const anterior = lb.medido
      ? { fecha: lb.valor.fecha }
      : /^no se pudo leer/.test(lb.motivo)
        ? { error: lb.motivo }
        : null;
    const lectura = await this.tk.run(async (t) => {
      const folio = await this.leerFolio(t, countId);
      const extras = await leerExtrasDelInforme(t, {
        countId,
        warehouseId: folio.warehouse_id,
        sucursal: folio.kepler_code,
        fechaCorte: folio.fecha_corte,
        anterior,
      });
      return { folio, extras };
    });
    return armarInforme(countId, ind, {
      ...lectura.extras,
      leido_en: new Date().toISOString(),
      renglones: entrada.renglones,
      ajuste,
      folio_status: lectura.folio.status,
      es_prueba: lectura.folio.es_prueba === true,
    });
  }

  /**
   * `GET :id/informe`. Si la última versión está FIRMADA, las secciones son las que se firmaron (lo firmado
   * no cambia); `version.difiere_de_lo_firmado` dice si lo de hoy ya es otra cosa.
   */
  async informe(countId: string): Promise<InformeDelInventario> {
    const vivo = await this.informeVivo(countId);
    const firmada = await this.tk.run(async (t) => this.ultimaVersion(t, countId));
    if (!firmada || firmada.estado !== 'firmado' || !firmada.contenido) return vivo;
    const { lectura, version } = vivo;
    const c = firmada.contenido;
    // Lo firmado, salvo lo que depende de la firma misma (versión de la portada, si se puede editar).
    return { ...c, portada: { ...c.portada, version: vivo.portada.version }, hallazgos: { ...c.hallazgos, editable: vivo.hallazgos.editable }, lectura, version };
  }

  private async ultimaVersion(t: Knex.Transaction, countId: string, bloquear = false): Promise<FilaVersion | null> {
    if (!(await existeRel(t, 'commercial.inventory_count_reports'))) return null;
    const { rows } = (await t.raw(
      `SELECT id::text, version, estado, huella, contenido FROM commercial.inventory_count_reports
        WHERE count_id = ? ORDER BY version DESC LIMIT 1 ${bloquear ? 'FOR UPDATE' : ''}`,
      [countId],
    )) as { rows: FilaVersion[] };
    return rows[0] ?? null;
  }

  private async exigirMigracion(t: Knex.Transaction): Promise<void> {
    for (const rel of ['commercial.inventory_count_reports', 'commercial.inventory_count_report_signatures', 'commercial.inventory_count_findings'])
      if (!(await existeRel(t, rel)))
        throw new ConflictException({ code: 'INFORME_SIN_MIGRACION', message: `Falta aplicar la migración del informe (${rel}).` });
  }

  // ── Hallazgos ───────────────────────────────────────────────────────────────────────────

  private validarHallazgo(dto: HallazgoDto, nuevo: boolean): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (nuevo || dto.hallazgo !== undefined) out['hallazgo'] = texto(dto.hallazgo, 'hallazgo', 2000, true);
    if (dto.evidencia !== undefined) out['evidencia'] = texto(dto.evidencia, 'evidencia', 4000);
    if (dto.causa_raiz !== undefined) out['causa_raiz'] = texto(dto.causa_raiz, 'causa raíz', 1000);
    if (dto.accion !== undefined) out['accion'] = texto(dto.accion, 'acción', 2000);
    if (dto.dueno !== undefined) out['dueno'] = texto(dto.dueno, 'dueño', 200);
    if (dto.dueno_user_id !== undefined) out['dueno_user_id'] = uuidO(dto.dueno_user_id, 'dueño');
    if (dto.item_id !== undefined) out['item_id'] = uuidO(dto.item_id, 'renglón');
    if (dto.investigation_id !== undefined) out['investigation_id'] = uuidO(dto.investigation_id, 'expediente');
    if (dto.impacto_sin_iva !== undefined) {
      const v = dto.impacto_sin_iva;
      if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) >= 1e12))
        throw new BadRequestException({ code: 'CAMPO_INVALIDO', message: 'El impacto es un monto a costo sin IVA, o vacío si no se midió.' });
      out['impacto_sin_iva'] = v === null ? null : Math.round(v * 100) / 100;
    }
    if (dto.fecha_compromiso !== undefined) {
      const v = dto.fecha_compromiso;
      if (v !== null && (typeof v !== 'string' || !FECHA.test(v) || Number.isNaN(Date.parse(v))))
        throw new BadRequestException({ code: 'CAMPO_INVALIDO', message: 'La fecha compromiso va como AAAA-MM-DD.' });
      out['fecha_compromiso'] = v;
    }
    if (dto.estado !== undefined) {
      if (!ESTADOS.includes(dto.estado)) throw new BadRequestException({ code: 'CAMPO_INVALIDO', message: 'Estado: abierto, en_proceso o cerrado.' });
      out['estado'] = dto.estado;
    }
    return out;
  }

  private async exigirEditable(t: Knex.Transaction, countId: string): Promise<number> {
    const v = await this.ultimaVersion(t, countId, true);
    if (v?.estado === 'firmado')
      throw new ConflictException({
        code: 'INFORME_FIRMADO',
        message: `La versión ${v.version} del informe ya está firmada: abra la versión ${v.version + 1} (diga qué cambia) para registrar o cambiar hallazgos.`,
      });
    return v?.version ?? 1;
  }

  private cierreCompleto(fila: { estado?: unknown; accion?: unknown; dueno?: unknown; dueno_user_id?: unknown }): void {
    if (fila.estado === 'cerrado' && (!fila.accion || (!fila.dueno && !fila.dueno_user_id)))
      throw new BadRequestException({ code: 'HALLAZGO_CIERRE_INCOMPLETO', message: 'Para cerrar un hallazgo hace falta la acción y su dueño.' });
  }

  async crearHallazgo(countId: string, dto: HallazgoDto): Promise<Hallazgo> {
    const datos = this.validarHallazgo(dto ?? {}, true);
    const uid = this.usuario();
    try {
      return await this.tk.run(async (t) => {
        await this.exigirMigracion(t);
        await this.leerFolio(t, countId);
        await t.raw(`SELECT 1 FROM commercial.inventory_counts WHERE id = ? FOR UPDATE`, [countId]);
        const version = await this.exigirEditable(t, countId);
        this.cierreCompleto(datos);
        const { rows } = (await t.raw(`SELECT coalesce(max(numero), 0)::int + 1 AS n FROM commercial.inventory_count_findings WHERE count_id = ?`, [countId])) as { rows: { n: number }[] };
        const [fila] = (await t('commercial.inventory_count_findings')
          .insert({ ...datos, tenant_id: t.raw('public.current_tenant_id()'), count_id: countId, numero: rows[0].n, version_desde: version, created_by: uid, updated_by: uid })
          .returning('id')) as { id: string }[];
        return this.hallazgoPorId(t, fila.id);
      });
    } catch (e) {
      if (esFirmado(e)) throw new ConflictException({ code: 'INFORME_FIRMADO', message: 'El informe está firmado: abra una versión nueva.' });
      throw e;
    }
  }

  async editarHallazgo(countId: string, hallazgoId: string, dto: HallazgoDto): Promise<Hallazgo> {
    if (!UUID.test(hallazgoId)) throw new BadRequestException('Hallazgo inválido.');
    const datos = this.validarHallazgo(dto ?? {}, false);
    if (!Object.keys(datos).length) throw new BadRequestException({ code: 'SIN_CAMBIOS', message: 'No hay nada que cambiar.' });
    const uid = this.usuario();
    try {
      return await this.tk.run(async (t) => {
        await this.exigirMigracion(t);
        await this.exigirEditable(t, countId);
        const actual = (await t('commercial.inventory_count_findings').where({ id: hallazgoId, count_id: countId }).first()) as Record<string, unknown> | undefined;
        if (!actual) throw new NotFoundException('El hallazgo no es de este folio.');
        this.cierreCompleto({ ...actual, ...datos });
        await t('commercial.inventory_count_findings').where({ id: hallazgoId }).update({ ...datos, updated_at: t.fn.now(), updated_by: uid });
        return this.hallazgoPorId(t, hallazgoId);
      });
    } catch (e) {
      if (esFirmado(e)) throw new ConflictException({ code: 'INFORME_FIRMADO', message: 'El informe está firmado: abra una versión nueva.' });
      throw e;
    }
  }

  private async hallazgoPorId(t: Knex.Transaction, id: string): Promise<Hallazgo> {
    const { rows } = (await t.raw(
      `SELECT f.id::text, f.numero, f.hallazgo, f.evidencia, f.impacto_sin_iva::float8 AS impacto, f.causa_raiz, f.accion,
              COALESCE(f.dueno, u.nombre) AS dueno, f.dueno_user_id::text, to_char(f.fecha_compromiso, 'YYYY-MM-DD') AS fecha_compromiso,
              f.estado, f.item_id::text, f.investigation_id::text, f.version_desde, f.updated_at
         FROM commercial.inventory_count_findings f LEFT JOIN identity.users u ON u.id = f.dueno_user_id WHERE f.id = ?`,
      [id],
    )) as { rows: { id: string; numero: number; hallazgo: string; evidencia: string | null; impacto: number | null; causa_raiz: string | null; accion: string | null; dueno: string | null; dueno_user_id: string | null; fecha_compromiso: string | null; estado: EstadoDeHallazgo; item_id: string | null; investigation_id: string | null; version_desde: number; updated_at: Date | string }[] };
    const r = rows[0];
    if (!r) throw new NotFoundException('El hallazgo no existe.');
    return {
      id: r.id, numero: Number(r.numero), hallazgo: r.hallazgo, evidencia: r.evidencia, impacto_sin_iva: r.impacto == null ? null : Number(r.impacto),
      causa_raiz: r.causa_raiz, accion: r.accion, dueno: r.dueno, dueno_user_id: r.dueno_user_id, fecha_compromiso: r.fecha_compromiso, estado: r.estado,
      item_id: r.item_id, investigation_id: r.investigation_id, version_desde: Number(r.version_desde),
      actualizado_en: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
    };
  }

  // ── Versión y firmas ────────────────────────────────────────────────────────────────────

  async firmar(countId: string, dto: FirmarInformeDto): Promise<InformeDelInventario> {
    const papel = dto?.papel as PapelDeFirma;
    if (!PAPELES_DE_FIRMA.includes(papel))
      throw new BadRequestException({ code: 'PAPEL_INVALIDO', message: 'Papel: capitan, encargado, prevencion, contraloria o direccion_general.' });
    const nota = texto(dto?.nota, 'nota', 1000);
    const uid = this.usuario();
    // El contenido que se congela es el de HOY (no el de una versión anterior).
    const vivo = await this.informeVivo(countId);
    const { lectura: _l, version: _v, ...contenido } = vivo;
    void _l; void _v;
    const huella = huellaDe(contenido);
    try {
      await this.tk.run(async (t) => {
        await this.exigirMigracion(t);
        const folio = await this.leerFolio(t, countId);
        if (folio.status !== 'reconciled')
          throw new ConflictException({ code: 'INFORME_FOLIO_ABIERTO', message: 'El folio todavía no está cerrado: el informe es un avance y no se firma.' });
        if (papel === 'capitan') {
          if (!folio.captain_user_id) throw new ConflictException({ code: 'CAPITAN_NO_REGISTRADO', message: 'El folio no tiene capitán registrado: no hay quién firme ese papel.' });
          if (folio.captain_user_id !== uid) throw new ForbiddenException({ code: 'CAPITAN_NO_ES_USTED', message: 'El papel de capitán lo firma el capitán del folio.' });
        }
        let v = await this.ultimaVersion(t, countId, true);
        if (!v) {
          const [fila] = (await t('commercial.inventory_count_reports')
            .insert({ tenant_id: t.raw('public.current_tenant_id()'), count_id: countId, version: 1, estado: 'firmado', contenido: JSON.stringify(contenido), huella, firmado_en: t.fn.now(), created_by: uid, updated_by: uid })
            .returning(['id', 'version'])) as { id: string; version: number }[];
          v = { id: fila.id, version: fila.version, estado: 'firmado', huella, contenido };
        } else if (v.estado === 'borrador') {
          await t('commercial.inventory_count_reports').where({ id: v.id })
            .update({ estado: 'firmado', contenido: JSON.stringify(contenido), huella, firmado_en: t.fn.now(), updated_at: t.fn.now(), updated_by: uid });
          v = { ...v, estado: 'firmado', huella, contenido };
        }
        const { rows: ya } = (await t.raw(
          `SELECT papel, user_id::text FROM commercial.inventory_count_report_signatures WHERE report_id = ?`,
          [v.id],
        )) as { rows: { papel: string; user_id: string }[] };
        if (ya.some((x) => x.papel === papel))
          throw new ConflictException({ code: 'PAPEL_YA_FIRMADO', message: `El papel «${papel}» ya firmó la versión ${v.version}.` });
        if (ya.some((x) => x.user_id === uid))
          throw new ConflictException({ code: 'PERSONA_YA_FIRMO', message: 'Usted ya firmó esta versión con otro papel: una persona firma un solo papel.' });
        await t('commercial.inventory_count_report_signatures').insert({
          tenant_id: t.raw('public.current_tenant_id()'), report_id: v.id, papel, user_id: uid, huella: v.huella ?? huella, nota, created_by: uid, updated_by: uid,
        });
      });
    } catch (e) {
      if (esFirmado(e)) throw new ConflictException({ code: 'INFORME_FIRMADO', message: 'La versión está firmada.' });
      throw e;
    }
    return this.informe(countId);
  }

  async nuevaVersion(countId: string, dto: NuevaVersionDto): Promise<InformeDelInventario> {
    const cambios = texto(dto?.cambios, 'qué cambió', 2000, true) as string;
    if (cambios.length < 10) throw new BadRequestException({ code: 'CAMBIOS_INSUFICIENTES', message: 'Diga qué cambia respecto a la versión firmada (al menos una frase).' });
    const uid = this.usuario();
    await this.tk.run(async (t) => {
      await this.exigirMigracion(t);
      await this.leerFolio(t, countId);
      const v = await this.ultimaVersion(t, countId, true);
      if (!v || v.estado !== 'firmado')
        throw new ConflictException({ code: 'INFORME_NO_FIRMADO', message: 'La versión actual no está firmada: se corrige directamente, no hace falta versión nueva.' });
      await t('commercial.inventory_count_reports').insert({
        tenant_id: t.raw('public.current_tenant_id()'), count_id: countId, version: v.version + 1, estado: 'borrador', cambios, created_by: uid, updated_by: uid,
      });
    });
    return this.informe(countId);
  }
}
