import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, htmlAPdf, logoParaDocumentos, todayMx } from '@megadulces/platform-core';
import type {
  ConfiguracionEscrituraTraspasosDto, ConfirmarTraspasoBody, ConfirmarTraspasoDto, EscrituraTraspasoDto, EstadoEscrituraTraspaso,
  TraspasosKeplerDto,
} from '@megadulces/contracts';

import { KeplerTraspasoSinkAdapter } from './kepler-traspaso-sink.adapter';
import { htmlDelSoporte, type SoporteTraspaso } from './soporte-traspaso.html';
import { detectarEnRango, leerEntradaDeTraspasos, mesesSinBanco } from './traspasos.query';
import {
  camposDelResultado, candidatosDeLaPasada, evidenciaCongelada, foliosConocidos, type FilaBitacoraTraspaso,
} from './traspasos-kepler.pasada';

type Trx = Knex | Knex.Transaction;
const TABLA = 'finance.bank_transfer_kepler_writes';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const masDias = (fecha: string, n: number) => new Date(Date.parse(`${fecha}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const horaMx = (): string => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
/** Cuántos traspasos escribe una pasada como máximo: el barrido de 2026 (223 medidos) cabe en una. */
export const TOPE_POR_PASADA = 400;

/** Un renglón de la bitácora, como lo lee el servicio. */
interface FilaBitacora extends FilaBitacoraTraspaso {
  id: string;
  movement_date: string;
  amount: string;
  kepler_poliza: number | null;
  kepler_poliza_table: string | null;
  kepler_marker: string | null;
  note: string | null;
  written_at: string | null;
  evidence: SoporteTraspaso['evidencia'];
}

export interface ResultadoPasadaTraspasos {
  apagado: boolean;
  motivos: string[];
  candidatos: number;
  escritos: number;
  ligados: number;
  rechazados: number;
  en_duda: number;
  /** Lo que se rechazó, con su porqué (para el registro del worker). */
  fallas: string[];
}

/**
 * `[CB.96]` + `[CB.96c]` — **Los traspasos entre cuentas propias: lo que se muestra, lo que se confirma y la pasada que
 * los escribe sola en Kepler.**
 *
 * Plan: [`FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md) §3 C2.
 * Las reglas viven en funciones puras (`traspasos-kepler.pasada.ts`, el detector, el armador); esto lee, llama al escritor
 * y guarda. La escritura la decide el escritor con sus candados (`KEPLER_TRASPASO_ESCRITURA`…): con ella apagada, la
 * pasada no reclama nada y la pantalla dice qué falta para encenderla.
 *
 * ── La pasada ──────────────────────────────────────────────────────────────────────────────────────────────────
 * Barre del 1 de enero del año en curso a hoy (`kdc126` es del año), del más viejo al más nuevo. Por cada candidato:
 *   1. **reclama** el traspaso en la bitácora en una transacción propia (`escribiendo`; si otro lo tomó, lo salta);
 *   2. llama al escritor, que antes de escribir busca la marca y las mismas cuentas en el Kepler vivo;
 *   3. guarda lo que pasó (`camposDelResultado`) y suma el folio a los conocidos, para que el siguiente no lo tome.
 */
@Injectable()
export class TraspasosKeplerService {
  private readonly logger = new Logger(TraspasosKeplerService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly kepler: KeplerTraspasoSinkAdapter,
  ) {}

  configuracion(hoy = todayMx()): ConfiguracionEscrituraTraspasosDto {
    const c = this.kepler.configuracion('00');
    return { encendida: c.encendida, motivos: c.motivos, barre_desde: `${hoy.slice(0, 4)}-01-01` };
  }

  private async bitacora(trx: Trx, tenantId: string, f: { desde?: string; hasta?: string; id?: string; pair_key?: string } = {}): Promise<FilaBitacora[]> {
    const q = trx(TABLA).where({ tenant_id: tenantId }).select(
      'id', 'pair_key', 'status', 'confirmed_by', 'confirmed_by_name', 'attempts', 'kepler_folio', 'kepler_poliza', 'kepler_poliza_table',
      'kepler_marker', 'note', 'evidence', 'amount',
      trx.raw(`to_char(movement_date, 'YYYY-MM-DD') AS movement_date`),
      trx.raw(`to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`),
      trx.raw(`to_char(written_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS written_at`),
      trx.raw(`to_char(confirmed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS confirmed_at`));
    if (f.desde) q.andWhere('movement_date', '>=', f.desde);
    if (f.hasta) q.andWhere('movement_date', '<=', f.hasta);
    if (f.id) q.andWhere('id', f.id);
    if (f.pair_key) q.andWhere('pair_key', f.pair_key);
    return (await q) as FilaBitacora[];
  }

  private static dto(b: FilaBitacora): EscrituraTraspasoDto {
    return {
      id: b.id, estado: b.status, folio: b.kepler_folio, poliza: b.kepler_poliza, tabla_poliza: b.kepler_poliza_table,
      nota: b.note, intentos: b.attempts, escrito_en: b.written_at, confirmado_por: b.confirmed_by_name, confirmado_en: b.confirmed_at,
      con_soporte: true,
    };
  }

  /** `GET finance/bank/traspasos` — el detector, cruzado con la bitácora. Sólo lee. */
  async estado(desde: string, hasta: string): Promise<TraspasosKeplerDto> {
    if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) throw new BadRequestException('date_from y date_to: YYYY-MM-DD, en orden');
    const tenantId = this.tenantCtx.requireTenantId();
    const { d, cuentas, filas } = await this.tk.run(tenantId, async (trx) => {
      const e = await leerEntradaDeTraspasos(trx, tenantId, { desde, hasta });
      return { d: detectarEnRango(e, { desde, hasta }), cuentas: e.cuentas, filas: await this.bitacora(trx, tenantId, { desde: masDias(desde, -1), hasta: masDias(hasta, 1) }) };
    });
    const porClave = new Map(filas.map((b) => [b.pair_key, b]));
    const traspasos = d.traspasos.map((t) => ({ ...t, escritura: porClave.has(t.clave) ? TraspasosKeplerService.dto(porClave.get(t.clave) as FilaBitacora) : null }));
    const por = (s: EstadoEscrituraTraspaso[]) => traspasos.filter((t) => t.escritura && s.includes(t.escritura.estado)).length;
    return {
      desde, hasta, configuracion: this.configuracion(),
      resumen: {
        ...d.resumen,
        escritos_por_la_suite: por(['escrito']),
        por_escribir: traspasos.filter((t) => (t.estado === 'falta_en_kepler' || t.escritura?.estado === 'confirmado')
          && !['escrito', 'ligado'].includes(t.escritura?.estado ?? '')).length,
        rechazados: por(['rechazado']),
      },
      traspasos, sueltas: d.sueltas, solo_en_kepler: d.solo_en_kepler,
      meses_sin_banco: mesesSinBanco(cuentas, desde, hasta),
    };
  }

  /**
   * `POST finance/bank/traspasos/confirmar` — una persona confirma un «por confirmar»; lo escribe la siguiente pasada.
   * ⛔ No confía en lo que mandó el navegador: vuelve a correr el detector alrededor de la fecha y exige que ESE traspaso
   * siga siendo «por confirmar».
   */
  async confirmar(body: ConfirmarTraspasoBody, quien: { id: string | null; nombre: string }): Promise<ConfirmarTraspasoDto> {
    if (!body?.clave || !/^[^|]+\|[^|]+$/.test(body.clave) || !FECHA.test(String(body?.fecha))) {
      throw new BadRequestException('clave (<salida>|<entrada>) y fecha (YYYY-MM-DD)');
    }
    const tenantId = this.tenantCtx.requireTenantId();
    const rango = { desde: masDias(body.fecha, -2), hasta: masDias(body.fecha, 2) };
    return this.tk.run(tenantId, async (trx) => {
      const d = detectarEnRango(await leerEntradaDeTraspasos(trx, tenantId, rango), rango);
      const t = d.traspasos.find((x) => x.clave === body.clave);
      if (!t) return { ok: false as const, motivo: 'Ese traspaso ya no aparece en el banco: recarga la pantalla' };
      if (t.estado !== 'por_confirmar') return { ok: false as const, motivo: `Ese traspaso ya no está por confirmar (está «${t.estado}»)` };
      const ahora = new Date().toISOString();
      const ins = await trx(TABLA).insert({
        tenant_id: tenantId, pair_key: t.clave, movement_date: t.fecha, amount: t.importe,
        origin_account_id: t.origen.cuenta_id, destination_account_id: t.destino.cuenta_id,
        origin_kepler_key: t.origen.clave_kepler, destination_kepler_key: t.destino.clave_kepler,
        status: 'confirmado', confirmed_by: quien.id, confirmed_by_name: quien.nombre, confirmed_at: ahora,
        evidence: JSON.stringify(evidenciaCongelada(t, ahora)), note: 'Confirmado por una persona: lo escribe la siguiente pasada',
        created_by: quien.id, updated_by: quien.id,
      }).onConflict(['tenant_id', 'pair_key']).ignore().returning('id');
      if (!ins.length) return { ok: false as const, motivo: 'Ese traspaso ya está en la bitácora' };
      const [fila] = await this.bitacora(trx, tenantId, { pair_key: t.clave });
      return { ok: true as const, escritura: TraspasosKeplerService.dto(fila) };
    });
  }

  /** `[CB.96]` La pasada: escribe en Kepler lo que falta, del 1 de enero a hoy. Idempotente. */
  async pasada(hoy = todayMx()): Promise<ResultadoPasadaTraspasos> {
    const conf = this.configuracion(hoy);
    const r: ResultadoPasadaTraspasos = { apagado: !conf.encendida, motivos: conf.motivos, candidatos: 0, escritos: 0, ligados: 0, rechazados: 0, en_duda: 0, fallas: [] };
    if (!conf.encendida) return r;
    const tenantId = this.tenantCtx.requireTenantId();
    const rango = { desde: conf.barre_desde, hasta: hoy };
    const { d, filas } = await this.tk.run(tenantId, async (trx) => ({
      d: detectarEnRango(await leerEntradaDeTraspasos(trx, tenantId, rango), rango),
      filas: await this.bitacora(trx, tenantId),
    }));
    const porClave = new Map(filas.map((b) => [b.pair_key, b]));
    const ahora0 = new Date().toISOString();
    const candidatos = candidatosDeLaPasada(d.traspasos, porClave, ahora0).slice(0, TOPE_POR_PASADA);
    const conocidos = foliosConocidos(d.traspasos, filas);
    r.candidatos = candidatos.length;

    for (const { traspaso: t, confirmadoPor } of candidatos) {
      const previo = porClave.get(t.clave);
      // 1. Reclamar: nadie más lo está escribiendo.
      const reclamado = await this.tk.run(tenantId, async (trx) => {
        const ahora = new Date().toISOString();
        if (!previo) {
          const ins = await trx(TABLA).insert({
            tenant_id: tenantId, pair_key: t.clave, movement_date: t.fecha, amount: t.importe,
            origin_account_id: t.origen.cuenta_id, destination_account_id: t.destino.cuenta_id,
            origin_kepler_key: t.origen.clave_kepler, destination_kepler_key: t.destino.clave_kepler,
            status: 'escribiendo', attempts: 1, evidence: JSON.stringify(evidenciaCongelada(t, ahora)),
          }).onConflict(['tenant_id', 'pair_key']).ignore().returning('id');
          return ins.length === 1;
        }
        const n = await trx(TABLA).where({ tenant_id: tenantId, pair_key: t.clave, status: previo.status })
          .update({ status: 'escribiendo', attempts: trx.raw('attempts + 1'), updated_at: trx.fn.now() });
        return n === 1;
      });
      if (!reclamado) continue;

      // 2. Escribir (el escritor revisa el Kepler vivo antes).
      const res = await this.kepler.entregar({
        sucursal: '00', traspaso: t, confirmadoPor, capturadaEn: { fecha: hoy, hora: horaMx() }, foliosConocidos: [...conocidos],
      });

      // 3. Guardar lo que pasó.
      const campos = camposDelResultado(res, previo?.status ?? null, new Date().toISOString());
      await this.tk.run(tenantId, (trx) => trx(TABLA).where({ tenant_id: tenantId, pair_key: t.clave })
        .update({ ...campos, updated_at: trx.fn.now() }));
      if (res.estado === 'escrito') { r.escritos++; conocidos.add(res.folio); }
      else if (res.estado === 'ya_estaba') { if (res.como === 'marca') r.escritos++; else r.ligados++; conocidos.add(res.folio); }
      else if (res.estado === 'en_duda') r.en_duda++;
      else if (res.estado === 'rechazado') { r.rechazados++; r.fallas.push(`${t.fecha} ${t.origen.etiqueta}→${t.destino.etiqueta} ${t.importe}: ${res.motivo}`); }
      else if (res.estado === 'apagado') { r.apagado = true; r.motivos = [res.motivo]; break; }
    }
    return r;
  }

  /** `[CB.96b]` El PDF de soporte de un traspaso de la bitácora. */
  async soporte(id: string): Promise<{ pdf: Buffer; nombre: string }> {
    if (!/^[0-9a-f-]{36}$/i.test(String(id))) throw new BadRequestException('id inválido');
    const tenantId = this.tenantCtx.requireTenantId();
    const [b] = await this.tk.run(tenantId, (trx) => this.bitacora(trx, tenantId, { id }));
    if (!b) throw new NotFoundException('Ese traspaso no está en la bitácora');
    const evidencia = (typeof b.evidence === 'string' ? JSON.parse(b.evidence) : b.evidence) as SoporteTraspaso['evidencia'];
    const html = htmlDelSoporte({
      estado: b.status, folio: b.kepler_folio, poliza: b.kepler_poliza, tabla_poliza: b.kepler_poliza_table, marca: b.kepler_marker,
      escrito_en: b.written_at, confirmado_por_nombre: b.confirmed_by_name, confirmado_en: b.confirmed_at, nota: b.note, evidencia,
    }, logoParaDocumentos());
    const pdf = await htmlAPdf(html);
    const nombre = `soporte-traspaso-${evidencia.fecha}-${evidencia.origen.etiqueta}-a-${evidencia.destino.etiqueta}${b.kepler_folio ? `-NA26-${b.kepler_folio}` : ''}.pdf`
      .replace(/[^\w.-]/g, '');
    return { pdf, nombre };
  }
}
