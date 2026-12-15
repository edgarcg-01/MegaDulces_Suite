import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  colorDelRollo,
  diaMxDeInstante,
  etiquetaDeCaja,
  mesCorto,
  validarRegistroDeCajas,
  warehouseName,
  type AnularCajaRequest,
  type CajaConEtiquetaResponse,
  type CajaRegistrada,
  type ColorDeRollo,
  type CorregirCaducidadRequest,
  type RegistrarCajasRequest,
  type RegistrarCajasResponse,
} from '@megadulces/contracts';
import { esNumeroDeCaja } from '@megadulces/contracts/http/codigo-de-barras';

/** Columnas de `commercial.receiving_boxes` en la forma del contrato. Fechas como texto: sin corrimiento de zona. */
const COLS = `id, numero::text AS numero, sucursal, sku, nombre, unidad, unidad_base, uxc::float8 AS uxc, consecutivo,
  to_char(caducidad, 'YYYY-MM-DD') AS caducidad, to_char(dia_recepcion, 'YYYY-MM-DD') AS dia_recepcion, color_rollo,
  oc_folio, estado, anulada_motivo`;

interface FilaCaja extends Omit<CajaRegistrada, 'sucursal_nombre'> {
  id: string;
}

const MAX_MOTIVO = 300;

/**
 * `[PQ.112.12]` La caja tiene número (E1 de la recepción por escaneo en CEDIS, anexo R §9b).
 *
 *  · `registrar` da un número a cada caja de UN producto, con SU caducidad (DR18), y devuelve las etiquetas. La llave
 *    del envío hace que repetirlo devuelva las mismas cajas (ley 6). El día de recepción es HOY en la Ciudad de México,
 *    con el reloj del servidor; el color del rollo sale de la regla vigente ese día (DR23) y, si no hay, no se adivina.
 *  · Una caja no se borra ni cambia de producto: se reimprime, se le corrige la caducidad o se anula, y cada acto deja
 *    su evento con quién, cuándo y por qué (ley 3). Anular dos veces no hace nada la segunda.
 *  · Alcance: cada quien escribe sólo en su sucursal (ScopeService, ADR-050). La RLS forzada aísla el tenant.
 */
@Injectable()
export class ReceivingBoxesService {
  private readonly logger = new Logger(ReceivingBoxesService.name);

  constructor(
    private readonly tenantKnex: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  private usuario(): { nombre: string | null; id: string | null } {
    const ctx = this.tenantCtx.get();
    return { nombre: ctx?.username ?? null, id: ctx?.userId ?? null };
  }

  /** `POST commercial/receiving/boxes` */
  async registrar(body: RegistrarCajasRequest): Promise<RegistrarCajasResponse> {
    const problema = validarRegistroDeCajas(body);
    if (problema) throw new BadRequestException(problema);
    const sucursal = String(body.sucursal).trim();
    await this.scope.assertCanWrite('warehouse', sucursal);
    const tenantId = this.tenantCtx.requireTenantId();
    const quien = this.usuario();
    const dia = diaMxDeInstante(new Date());
    if (!dia) throw new Error('[PQ.112.12] no se pudo calcular el día de hoy en la Ciudad de México');
    const llave = String(body.request_key).trim();
    const pedidas = [...body.cajas].sort((a, b) => a.consecutivo - b.consecutivo);

    return this.tenantKnex.run(async (trx) => {
      const rollo = await this.rolloDelDia(trx, dia);
      if (!rollo) {
        throw new ConflictException(
          `No hay color de rollo para ${mesCorto(dia)}: Almacén tiene que darlo de alta antes de imprimir.`,
        );
      }

      const previas = await this.porLlave(trx, tenantId, llave);
      if (previas.length) return this.respuestaRepetida(previas, pedidas, sucursal, body.sku, rollo);

      const filas = pedidas.map((c) => ({
        tenant_id: tenantId,
        request_key: llave,
        sucursal,
        sku: String(body.sku).trim(),
        nombre: body.nombre?.trim() || null,
        unidad: String(body.unidad).trim(),
        unidad_base: String(body.unidad_base).trim(),
        uxc: Number(body.uxc),
        consecutivo: Number(c.consecutivo),
        caducidad: c.caducidad ?? null,
        dia_recepcion: dia,
        color_rollo: rollo.color,
        oc_folio: body.oc_folio?.trim() || null,
        vale_folio: body.vale_folio?.trim() || null,
        receiving_session_id: body.receiving_session_id ?? null,
        created_by: quien.nombre,
        updated_by: quien.nombre,
      }));
      const columnas = Object.keys(filas[0]);
      const { rows: insertadas } = await trx.raw(
        `INSERT INTO commercial.receiving_boxes (${columnas.join(', ')})
         SELECT ${columnas.map((c) => `x.${c}`).join(', ')}
           FROM jsonb_to_recordset(?::jsonb) AS x(tenant_id uuid, request_key text, sucursal text, sku text, nombre text,
                unidad text, unidad_base text, uxc numeric, consecutivo int, caducidad date, dia_recepcion date,
                color_rollo text, oc_folio text, vale_folio text, receiving_session_id uuid, created_by text, updated_by text)
         ON CONFLICT (tenant_id, request_key, consecutivo) WHERE request_key IS NOT NULL DO NOTHING
         RETURNING id`,
        [JSON.stringify(filas)],
      );
      if (insertadas.length !== filas.length) {
        // Otra solicitud con la misma llave entró en el mismo instante: ésta devuelve lo de aquélla.
        this.logger.warn(`[PQ.112.12] envío ${llave}: ${filas.length - insertadas.length} caja(s) ya las registró otra solicitud`);
        return this.respuestaRepetida(await this.porLlave(trx, tenantId, llave), pedidas, sucursal, body.sku, rollo);
      }
      await trx('commercial.receiving_box_events').insert(
        insertadas.map((r: { id: string }) => ({ tenant_id: tenantId, box_id: r.id, evento: 'impresa', created_by: quien.nombre })),
      );
      const cajas = (await this.porLlave(trx, tenantId, llave)).map(conNombre);
      return { cajas, etiquetas: cajas.map(etiquetaDeCaja), rollo: { color: rollo.color, hex: rollo.hex }, repetido: false };
    });
  }

  /** `GET commercial/receiving/boxes/:numero` — la caja de una etiqueta. */
  async caja(numero: string): Promise<CajaConEtiquetaResponse> {
    const n = this.numero(numero);
    return this.tenantKnex.run(async (trx) => {
      const caja = conNombre(await this.unaCaja(trx, n));
      return { caja, etiqueta: etiquetaDeCaja(caja) };
    });
  }

  /** `POST commercial/receiving/boxes/:numero/reprint` — la misma etiqueta otra vez (se rompió, se cayó). */
  async reimprimir(numero: string): Promise<CajaConEtiquetaResponse> {
    const n = this.numero(numero);
    const quien = this.usuario();
    return this.tenantKnex.run(async (trx) => {
      const fila = await this.unaCaja(trx, n);
      await this.scope.assertCanWrite('warehouse', fila.sucursal);
      if (fila.estado === 'anulada') throw new ConflictException(`La caja ${n} está anulada: su etiqueta ya no se imprime.`);
      await trx('commercial.receiving_box_events').insert({
        tenant_id: this.tenantCtx.requireTenantId(), box_id: fila.id, evento: 'reimpresa', created_by: quien.nombre,
      });
      const caja = conNombre(fila);
      return { caja, etiqueta: etiquetaDeCaja(caja) };
    });
  }

  /** `POST commercial/receiving/boxes/:numero/expiry` — corrige la caducidad y devuelve la etiqueta nueva. */
  async corregirCaducidad(numero: string, body: CorregirCaducidadRequest): Promise<CajaConEtiquetaResponse> {
    const n = this.numero(numero);
    const motivo = this.motivo(body?.motivo);
    const nueva = body?.caducidad ?? null;
    if (nueva != null && mesCorto(nueva) == null) throw new BadRequestException('La caducidad no es una fecha.');
    const quien = this.usuario();
    return this.tenantKnex.run(async (trx) => {
      const fila = await this.unaCaja(trx, n, true);
      await this.scope.assertCanWrite('warehouse', fila.sucursal);
      if (fila.estado === 'anulada') throw new ConflictException(`La caja ${n} está anulada: no se le corrige la caducidad.`);
      if (fila.caducidad === nueva) {
        const caja = conNombre(fila);
        return { caja, etiqueta: etiquetaDeCaja(caja) };
      }
      await trx('commercial.receiving_boxes')
        .where({ id: fila.id })
        .update({ caducidad: nueva, updated_by: quien.nombre, updated_at: trx.fn.now() });
      await trx('commercial.receiving_box_events').insert({
        tenant_id: this.tenantCtx.requireTenantId(), box_id: fila.id, evento: 'caducidad_corregida',
        antes: JSON.stringify({ caducidad: fila.caducidad }), despues: JSON.stringify({ caducidad: nueva }),
        motivo, created_by: quien.nombre,
      });
      const caja = conNombre(await this.unaCaja(trx, n));
      return { caja, etiqueta: etiquetaDeCaja(caja) };
    });
  }

  /** `POST commercial/receiving/boxes/:numero/void` — anula la caja. La segunda vez no hace nada (ley 13). */
  async anular(numero: string, body: AnularCajaRequest): Promise<CajaConEtiquetaResponse> {
    const n = this.numero(numero);
    const motivo = this.motivo(body?.motivo);
    const quien = this.usuario();
    return this.tenantKnex.run(async (trx) => {
      const fila = await this.unaCaja(trx, n, true);
      await this.scope.assertCanWrite('warehouse', fila.sucursal);
      if (fila.estado !== 'anulada') {
        await trx('commercial.receiving_boxes').where({ id: fila.id }).update({
          estado: 'anulada', anulada_at: trx.fn.now(), anulada_by: quien.nombre ?? quien.id ?? 'sin usuario',
          anulada_motivo: motivo, updated_by: quien.nombre, updated_at: trx.fn.now(),
        });
        await trx('commercial.receiving_box_events').insert({
          tenant_id: this.tenantCtx.requireTenantId(), box_id: fila.id, evento: 'anulada', motivo, created_by: quien.nombre,
        });
      }
      const caja = conNombre(await this.unaCaja(trx, n));
      return { caja, etiqueta: etiquetaDeCaja(caja) };
    });
  }

  /** `GET commercial/receiving/boxes/roll` — el rollo que tiene que estar puesto hoy (la PC del andén lo muestra). */
  async rolloDeHoy(): Promise<{ dia: string; mes: string; color: string | null; hex: string | null }> {
    const dia = diaMxDeInstante(new Date());
    if (!dia) throw new Error('[PQ.112.12] no se pudo calcular el día de hoy en la Ciudad de México');
    const rollo = await this.tenantKnex.run((trx) => this.rolloDelDia(trx, dia));
    return { dia, mes: mesCorto(dia) ?? '', color: rollo?.color ?? null, hex: rollo?.hex ?? null };
  }

  // ── piezas ─────────────────────────────────────────────────────────────────────────────────────

  private numero(numero: string): string {
    const n = String(numero ?? '').trim();
    if (!esNumeroDeCaja(n)) throw new BadRequestException(`«${n}» no es un número de caja.`);
    return n;
  }

  private motivo(m: string | null | undefined): string {
    const t = String(m ?? '').trim();
    if (!t) throw new BadRequestException('Escribe por qué.');
    if (t.length > MAX_MOTIVO) throw new BadRequestException(`El motivo pasa de ${MAX_MOTIVO} letras.`);
    return t;
  }

  private async rolloDelDia(trx: Knex, dia: string): Promise<ColorDeRollo | null> {
    const mes = Number(dia.slice(5, 7));
    const { rows } = await trx.raw(
      `SELECT mes, color, hex, to_char(vigente_desde, 'YYYY-MM-DD') AS vigente_desde,
              to_char(vigente_hasta, 'YYYY-MM-DD') AS vigente_hasta
         FROM commercial.label_roll_colors WHERE mes = ?`,
      [mes],
    );
    return colorDelRollo(rows as ColorDeRollo[], dia);
  }

  private async porLlave(trx: Knex, tenantId: string, llave: string): Promise<FilaCaja[]> {
    const { rows } = await trx.raw(
      `SELECT ${COLS} FROM commercial.receiving_boxes WHERE tenant_id = ? AND request_key = ? ORDER BY consecutivo`,
      [tenantId, llave],
    );
    return rows as FilaCaja[];
  }

  private async unaCaja(trx: Knex, numero: string, bloquear = false): Promise<FilaCaja> {
    const { rows } = await trx.raw(
      `SELECT ${COLS} FROM commercial.receiving_boxes WHERE numero = ?::bigint${bloquear ? ' FOR UPDATE' : ''}`,
      [numero],
    );
    const fila = rows[0] as FilaCaja | undefined;
    if (!fila) throw new NotFoundException(`No hay ninguna caja con el número ${numero}.`);
    return fila;
  }

  /** La misma llave con OTRO pedido no se devuelve como si fuera el mismo: se rechaza. */
  private respuestaRepetida(
    previas: FilaCaja[],
    pedidas: RegistrarCajasRequest['cajas'],
    sucursal: string,
    sku: string,
    rollo: ColorDeRollo,
  ): RegistrarCajasResponse {
    const mismo =
      previas.length === pedidas.length &&
      previas.every((p, i) => p.sucursal === sucursal && p.sku === String(sku).trim() && p.consecutivo === Number(pedidas[i].consecutivo));
    if (!mismo) throw new ConflictException('Ese envío ya se registró con otras cajas: recarga la pantalla.');
    const cajas = previas.map(conNombre);
    return { cajas, etiquetas: cajas.map(etiquetaDeCaja), rollo: { color: rollo.color, hex: rollo.hex }, repetido: true };
  }
}

/** La fila con el nombre de la sucursal (por nombre, nunca por número) y sin el id interno. */
function conNombre(f: FilaCaja): CajaRegistrada {
  const { id: _id, ...resto } = f;
  return { ...resto, numero: String(f.numero), uxc: Number(f.uxc), consecutivo: Number(f.consecutivo), sucursal_nombre: warehouseName(f.sucursal) };
}
