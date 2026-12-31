import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService, skusDeCodigoDeBarras } from '@megadulces/platform-core';
import {
  colorDelRollo,
  diaMxDeInstante,
  etiquetaDeCaja,
  MAX_CAJAS_DEL_DIA,
  MAX_PRODUCTOS_POR_BUSQUEDA,
  mesCorto,
  validarRegistroDeCajas,
  warehouseName,
  type AnularCajaRequest,
  type BuscarProductoParaCajaResponse,
  type CajasDelDiaResponse,
  type ProductoParaCaja,
  type CajaConEtiquetaResponse,
  type CajaRegistrada,
  type ColorDeRollo,
  type CorregirCaducidadRequest,
  type EtiquetaCajaRecepcion,
  type RegistrarCajasRequest,
  type RegistrarCajasResponse,
} from '@megadulces/contracts';
import { esNumeroDeCaja, pareceCodigoDeBarras } from '@megadulces/contracts/http/codigo-de-barras';
import { factorDeLaEscalera, type FilaDeEscalera } from '../commercial-inventory/presentaciones/presentaciones.lectura';
import { unidadCanonica } from '../commercial-inventory/presentaciones/presentaciones';

/** Columnas de `commercial.receiving_boxes` en la forma del contrato. Fechas como texto: sin corrimiento de zona. */
const COLS = `id, numero::text AS numero, sucursal, sku, nombre, unidad, unidad_base, uxc::float8 AS uxc, consecutivo,
  to_char(caducidad, 'YYYY-MM-DD') AS caducidad, to_char(dia_recepcion, 'YYYY-MM-DD') AS dia_recepcion, color_rollo,
  oc_folio, estado, anulada_motivo,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS registrada_at`;

interface FilaCaja extends Omit<CajaRegistrada, 'sucursal_nombre'> {
  id: string;
}

const MAX_MOTIVO = 300;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Una fila de la escalera de Kepler de UNA sucursal, con el nombre de la ficha. */
export interface FilaDeFicha extends FilaDeEscalera {
  sku: string;
  nombre: string | null;
}

/** Lo que `registrarEn` necesita: ya validado, con el alcance revisado y dentro de la transacción de quien llama. */
export interface RegistroDeCajasEnTransaccion {
  tenantId: string;
  quien: string | null;
  /** Hoy en la Ciudad de México (`AAAA-MM-DD`). */
  dia: string;
  sucursal: string;
  sku: string;
  llave: string;
  /** Ordenadas por consecutivo. */
  pedidas: RegistrarCajasRequest['cajas'];
  oc_folio: string | null;
  vale_folio: string | null;
  receiving_session_id: string | null;
  scan_line_id: string | null;
}

/**
 * La caja de un producto según la ficha de la sucursal: el peldaño mayor cuyo factor CAPTURADO confirma el costo
 * de ese peldaño (`factorDeLaEscalera`, el mismo árbitro del conteo). Si la ficha no lo confirma o se contradice,
 * no hay caja: no se adivina cuántas piezas trae (en el catálogo el factor de la caja viene en cero en muchas fichas).
 */
export function productoDeLaFicha(f: FilaDeFicha): ProductoParaCaja {
  const base = String(f.u1_label ?? '').trim() || 'PZA';
  const resueltas: { unidad: string; uxc: number }[] = [];
  const estados = new Set<string>();
  for (const rotulo of [f.u3_label, f.u2_label]) {
    const r = String(rotulo ?? '').trim();
    if (!r || unidadCanonica(r) === unidadCanonica(base)) continue;
    const e = factorDeLaEscalera([f], r);
    if (e.estado === 'resuelto') resueltas.push({ unidad: r.toUpperCase(), uxc: e.factor });
    else estados.add(e.estado);
  }
  const caja = resueltas.sort((a, b) => b.uxc - a.uxc)[0] ?? null;
  const sinCaja = caja
    ? null
    : estados.has('en_disputa')
      ? 'La ficha de Kepler dice dos cosas de cuántas piezas trae la caja. Pide a Compras que la corrija.'
      : estados.size
        ? 'La ficha de Kepler no confirma cuántas piezas trae la caja. Pide a Compras que la corrija.'
        : 'En la ficha de Kepler este producto no tiene caja.';
  return { sku: String(f.sku).trim(), nombre: f.nombre?.trim() || null, unidad_base: base, caja, sin_caja: sinCaja };
}

/** Los productos de la ficha de UNA sucursal, con su caja. Los SKU que no están en la ficha no vuelven. */
export async function leerFichas(trx: Knex, sucursal: string, skus: string[]): Promise<ProductoParaCaja[]> {
  if (!skus.length) return [];
  const { rows } = await trx.raw(
    `SELECT l.sku, l.sucursal, l.u1_label, l.u2_label, l.u3_label, l.f2_cap, l.f3_cap, l.f2_costo, l.f3_costo,
            (SELECT NULLIF(btrim(k.c2), '') FROM kepler_ods.kdii k
              WHERE btrim(k.sucursal) = l.sucursal AND btrim(k.c1) = l.sku LIMIT 1) AS nombre
       FROM analytics.v_kepler_unit_ladder l
      WHERE l.sucursal = ? AND l.sku = ANY (?::text[])`,
    [sucursal, skus],
  );
  return (rows as FilaDeFicha[]).map(productoDeLaFicha);
}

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
    const pasada = pedidas.find((c) => c.caducidad != null && mesPasado(c.caducidad, dia));
    if (pasada) throw new BadRequestException(`La caducidad ${mesCorto(pasada.caducidad)} ya pasó: no se etiqueta mercancía caducada.`);

    return this.tenantKnex.run((trx) =>
      this.registrarEn(trx, {
        tenantId, quien: quien.nombre, dia, sucursal, sku: String(body.sku).trim(), llave, pedidas,
        oc_folio: body.oc_folio?.trim() || null, vale_folio: body.vale_folio?.trim() || null,
        receiving_session_id: body.receiving_session_id ?? null, scan_line_id: null,
      }),
    );
  }

  /**
   * El registro de las cajas DENTRO de una transacción que ya abrió quien llama: lo usa `registrar` y lo usa la
   * recepción contra la OC (`[PQ.112.13]`), que registra lo recibido y sus cajas en un solo acto (ley 6). Quien llama
   * ya validó el pedido, el alcance y que ninguna caducidad haya pasado.
   */
  async registrarEn(trx: Knex, e: RegistroDeCajasEnTransaccion): Promise<RegistrarCajasResponse> {
    const { tenantId, dia, sucursal, sku, llave, pedidas } = e;
    const quien = { nombre: e.quien };
    {
      const rollo = await this.rolloDelDia(trx, dia);
      if (!rollo) {
        throw new ConflictException(
          `No hay color de rollo para ${mesCorto(dia)}: pide a Sistemas que lo dé de alta antes de imprimir.`,
        );
      }

      // Un envío a la vez por producto, sucursal y día: el número de caja del día lo da el servidor, así dos PC (o dos
      // pestañas) que etiquetan el mismo producto no imprimen las dos «caja 4». El consecutivo que manda la pantalla
      // sólo dice el orden de las cajas dentro del envío.
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`pq112.12:${tenantId}:${sucursal}:${sku}:${dia}`]);

      const previas = await this.porLlave(trx, tenantId, llave);
      if (previas.length) return this.respuestaRepetida(previas, pedidas, sucursal, sku, rollo);

      const [producto] = await this.fichas(trx, sucursal, [sku]);
      if (!producto) throw new NotFoundException(`El SKU ${sku} no está en la ficha de ${warehouseName(sucursal) || sucursal}.`);
      const caja = producto.caja;
      if (!caja) throw new ConflictException(producto.sin_caja ?? 'Este producto no tiene caja.');

      const { rows: ultima } = await trx.raw(
        `SELECT COALESCE(max(consecutivo), 0)::int AS n FROM commercial.receiving_boxes
          WHERE sucursal = ? AND sku = ? AND dia_recepcion = ?::date`,
        [sucursal, sku, dia],
      );
      let siguiente = Number(ultima[0]?.n ?? 0);
      const filas = pedidas.map((c) => ({
        tenant_id: tenantId,
        request_key: llave,
        sucursal,
        sku,
        nombre: producto.nombre,
        unidad: caja.unidad,
        unidad_base: producto.unidad_base,
        uxc: caja.uxc,
        consecutivo: ++siguiente,
        caducidad: c.caducidad ?? null,
        dia_recepcion: dia,
        color_rollo: rollo.color,
        oc_folio: e.oc_folio,
        vale_folio: e.vale_folio,
        receiving_session_id: e.receiving_session_id,
        // `[PQ.112.13]` la caja dice de qué producto recibido salió (sólo en la recepción contra la OC).
        scan_line_id: e.scan_line_id,
        created_by: quien.nombre,
        updated_by: quien.nombre,
      }));
      const columnas = Object.keys(filas[0]);
      const { rows: insertadas } = await trx.raw(
        `INSERT INTO commercial.receiving_boxes (${columnas.join(', ')})
         SELECT ${columnas.map((c) => `x.${c}`).join(', ')}
           FROM jsonb_to_recordset(?::jsonb) AS x(tenant_id uuid, request_key text, sucursal text, sku text, nombre text,
                unidad text, unidad_base text, uxc numeric, consecutivo int, caducidad date, dia_recepcion date,
                color_rollo text, oc_folio text, vale_folio text, receiving_session_id uuid, scan_line_id uuid,
                created_by text, updated_by text)
         ON CONFLICT (tenant_id, request_key, consecutivo) WHERE request_key IS NOT NULL DO NOTHING
         RETURNING id`,
        [JSON.stringify(filas)],
      );
      if (insertadas.length !== filas.length) {
        // Otra solicitud con la misma llave entró en el mismo instante: ésta devuelve lo de aquélla.
        this.logger.warn(`[PQ.112.12] envío ${llave}: ${filas.length - insertadas.length} caja(s) ya las registró otra solicitud`);
        return this.respuestaRepetida(await this.porLlave(trx, tenantId, llave), pedidas, sucursal, sku, rollo);
      }
      await trx('commercial.receiving_box_events').insert(
        insertadas.map((r: { id: string }) => ({ tenant_id: tenantId, box_id: r.id, evento: 'impresa', created_by: quien.nombre })),
      );
      const cajas = (await this.porLlave(trx, tenantId, llave)).map(conNombre);
      return { cajas, etiquetas: cajas.map(etiquetaDeCaja), rollo: { color: rollo.color, hex: rollo.hex }, repetido: false };
    }
  }

  /** `GET commercial/receiving/boxes/:numero` — la caja de una etiqueta. */
  async caja(numero: string): Promise<CajaConEtiquetaResponse> {
    const n = this.numero(numero);
    return this.tenantKnex.run(async (trx) => {
      const fila = await this.unaCaja(trx, n);
      await this.scope.assertCanRead('warehouse', fila.sucursal);
      const caja = conNombre(fila);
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

  /**
   * `[PQ.112.13]` E2b — las etiquetas de las cajas vigentes de UN producto recibido contra la OC, otra vez (no salieron
   * porque no había PC abierta, o la hoja se atoró). Cada caja deja su evento «reimpresa». Dentro de la transacción de
   * quien llama, que ya revisó el alcance.
   */
  async etiquetasDeLoRecibido(trx: Knex, tenantId: string, scanLineId: string, quien: string): Promise<EtiquetaCajaRecepcion[]> {
    const { rows } = await trx.raw(
      `SELECT ${COLS} FROM commercial.receiving_boxes WHERE scan_line_id = ? AND estado = 'vigente' ORDER BY consecutivo`,
      [scanLineId],
    );
    const filas = rows as FilaCaja[];
    if (filas.length) {
      await trx('commercial.receiving_box_events').insert(
        filas.map((f) => ({ tenant_id: tenantId, box_id: f.id, evento: 'reimpresa', created_by: quien })),
      );
    }
    return filas.map(conNombre).map(etiquetaDeCaja);
  }

  /**
   * `[PQ.112.13]` Las cajas vigentes de un producto recibido que dicen `de` pasan a decir `a`, cada una con su evento
   * «caducidad_corregida» (qué decía y qué dice). Devuelve sus etiquetas nuevas; ninguna, si ya no hay cajas con esa
   * fecha. Dentro de la transacción de quien llama, que ya revisó el alcance, el permiso y la fecha.
   */
  async corregirFechaDeLoRecibido(
    trx: Knex,
    p: { tenantId: string; scanLineId: string; de: string | null; a: string | null; motivo: string; quien: string },
  ): Promise<EtiquetaCajaRecepcion[]> {
    const { rows } = await trx.raw(
      `UPDATE commercial.receiving_boxes SET caducidad = ?::date, updated_by = ?, updated_at = now()
        WHERE scan_line_id = ? AND estado = 'vigente' AND caducidad IS NOT DISTINCT FROM ?::date
       RETURNING ${COLS}`,
      [p.a, p.quien, p.scanLineId, p.de],
    );
    const filas = (rows as FilaCaja[]).sort((x, y) => x.consecutivo - y.consecutivo);
    if (filas.length) {
      await trx('commercial.receiving_box_events').insert(
        filas.map((f) => ({
          tenant_id: p.tenantId, box_id: f.id, evento: 'caducidad_corregida',
          antes: JSON.stringify({ caducidad: p.de }), despues: JSON.stringify({ caducidad: p.a }),
          motivo: p.motivo, created_by: p.quien,
        })),
      );
    }
    return filas.map(conNombre).map(etiquetaDeCaja);
  }

  /** `POST commercial/receiving/boxes/:numero/expiry` — corrige la caducidad y devuelve la etiqueta nueva. */
  async corregirCaducidad(numero: string, body: CorregirCaducidadRequest): Promise<CajaConEtiquetaResponse> {
    const n = this.numero(numero);
    const motivo = this.motivo(body?.motivo);
    const nueva = body?.caducidad ?? null;
    if (nueva != null && mesCorto(nueva) == null) throw new BadRequestException('La caducidad no es una fecha.');
    const hoy = diaMxDeInstante(new Date());
    if (nueva != null && hoy && mesPasado(nueva, hoy)) throw new BadRequestException(`La caducidad ${mesCorto(nueva)} ya pasó.`);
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

  /** `GET commercial/receiving/boxes/products?sucursal=&q=` — el producto de un código escaneado, un SKU o un nombre. */
  async buscarProducto(sucursalRaw: string, qRaw: string): Promise<BuscarProductoParaCajaResponse> {
    const sucursal = this.sucursal(sucursalRaw);
    const q = String(qRaw ?? '').trim();
    if (!q) return { productos: [], por: null, has_more: false };
    if (q.length > 80) throw new BadRequestException('La búsqueda es muy larga.');
    await this.scope.assertCanRead('warehouse', sucursal);
    return this.tenantKnex.run(async (trx) => {
      let por: BuscarProductoParaCajaResponse['por'];
      let skus: string[];
      if (pareceCodigoDeBarras(q)) {
        por = 'codigo';
        skus = await skusDeCodigoDeBarras(trx, q, sucursal);
      } else {
        const { rows: exacto } = await trx.raw(
          `SELECT btrim(c1) AS sku FROM kepler_ods.kdii WHERE btrim(sucursal) = ? AND btrim(c1) = ? LIMIT 1`, [sucursal, q.toUpperCase()]);
        if (exacto.length) {
          por = 'sku';
          skus = [exacto[0].sku];
        } else {
          por = 'nombre';
          const palabras = q.split(/\s+/).filter(Boolean).slice(0, 6).map((p) => `%${p.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
          const { rows } = await trx.raw(
            `SELECT btrim(c1) AS sku FROM kepler_ods.kdii
              WHERE btrim(sucursal) = ? AND c2 ILIKE ALL (?::text[]) AND btrim(COALESCE(c1, '')) <> ''
              ORDER BY btrim(c2) LIMIT ?`,
            [sucursal, palabras, MAX_PRODUCTOS_POR_BUSQUEDA + 1],
          );
          skus = rows.map((r: { sku: string }) => r.sku);
        }
      }
      const hasMore = skus.length > MAX_PRODUCTOS_POR_BUSQUEDA;
      const fichas = await this.fichas(trx, sucursal, skus.slice(0, MAX_PRODUCTOS_POR_BUSQUEDA));
      // En el orden en que se encontraron (el nombre ya viene ordenado).
      const orden = new Map(skus.map((s, i) => [s, i]));
      fichas.sort((a, b) => (orden.get(a.sku) ?? 0) - (orden.get(b.sku) ?? 0));
      return { productos: fichas, por, has_more: hasMore };
    });
  }

  /** `GET commercial/receiving/boxes?sucursal=&dia=` — lo etiquetado ese día en la sucursal, lo más reciente primero. */
  async cajasDelDia(sucursalRaw: string, diaRaw?: string | null): Promise<CajasDelDiaResponse> {
    const sucursal = this.sucursal(sucursalRaw);
    const dia = String(diaRaw ?? '').trim() || diaMxDeInstante(new Date());
    if (!dia || !DIA.test(dia) || mesCorto(dia) == null) throw new BadRequestException('El día va como AAAA-MM-DD.');
    await this.scope.assertCanRead('warehouse', sucursal);
    return this.tenantKnex.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT ${COLS} FROM commercial.receiving_boxes WHERE sucursal = ? AND dia_recepcion = ?::date
          ORDER BY created_at DESC, consecutivo DESC LIMIT ?`,
        [sucursal, dia, MAX_CAJAS_DEL_DIA + 1],
      );
      const { rows: cuenta } = await trx.raw(
        `SELECT count(*)::int AS n, (count(*) FILTER (WHERE estado = 'vigente'))::int AS vigentes
           FROM commercial.receiving_boxes WHERE sucursal = ? AND dia_recepcion = ?::date`, [sucursal, dia]);
      const cajas = (rows as FilaCaja[]).slice(0, MAX_CAJAS_DEL_DIA).map(conNombre);
      return { dia, sucursal, cajas, total: Number(cuenta[0]?.n ?? 0), vigentes: Number(cuenta[0]?.vigentes ?? 0), tope: MAX_CAJAS_DEL_DIA, has_more: rows.length > MAX_CAJAS_DEL_DIA };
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

  private sucursal(s: string): string {
    const v = String(s ?? '').trim();
    if (!/^[0-9]{2}$/.test(v)) throw new BadRequestException('Falta la sucursal.');
    return v;
  }

  /** `leerFichas`, para quien ya tiene este servicio. */
  fichas(trx: Knex, sucursal: string, skus: string[]): Promise<ProductoParaCaja[]> {
    return leerFichas(trx, sucursal, skus);
  }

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

  /** La misma llave con OTRO pedido (otro producto, otra cantidad u otras caducidades) no se devuelve como si fuera el mismo. */
  private respuestaRepetida(
    previas: FilaCaja[],
    pedidas: RegistrarCajasRequest['cajas'],
    sucursal: string,
    sku: string,
    rollo: ColorDeRollo,
  ): RegistrarCajasResponse {
    const mismo =
      previas.length === pedidas.length &&
      previas.every((p, i) => p.sucursal === sucursal && p.sku === String(sku).trim() && (p.caducidad ?? null) === (pedidas[i].caducidad ?? null));
    if (!mismo) throw new ConflictException('Ese envío ya se registró con otras cajas: revisa «Etiquetadas hoy» antes de imprimir otra vez.');
    const cajas = previas.map(conNombre);
    return { cajas, etiquetas: cajas.map(etiquetaDeCaja), rollo: { color: rollo.color, hex: rollo.hex }, repetido: true };
  }
}

/** El empaque dice el mes: una caducidad es «pasada» si su mes es anterior al de hoy (DIC 26 vale todo diciembre). */
export function mesPasado(caducidad: string, hoy: string): boolean {
  return String(caducidad).slice(0, 7) < String(hoy).slice(0, 7);
}

// ── `[PQ.199]` La caja que viaja: piezas compartidas con la carga de traspaso (anexo T.8, DT40 y DT43) ─────────────

/**
 * Dónde está hoy una caja: la sucursal de su último traspaso o, si nunca se traspasó, donde se recibió (DT43). Es SQL para
 * ponerlo junto a `commercial.receiving_boxes` con el alias que se le dé.
 */
export function sucursalActualSql(alias: string): string {
  return `COALESCE((SELECT e.despues->>'sucursal' FROM commercial.receiving_box_events e
                     WHERE e.box_id = ${alias}.id AND e.evento = 'traspasada'
                     ORDER BY e.created_at DESC, e.id DESC LIMIT 1), ${alias}.sucursal)`;
}

/** Una caja leída por su etiqueta, con lo que la carga de traspaso necesita para contarla. */
export interface CajaLeida {
  id: string;
  numero: string;
  sku: string;
  nombre: string | null;
  consecutivo: number;
  /** `AAAA-MM-DD`, o `null` si se recibió sin caducidad. */
  caducidad: string | null;
  estado: 'vigente' | 'anulada';
  /** Dónde está hoy (DT43). */
  sucursal_actual: string;
  /** `true` si ya hay una lectura viva de esta caja, en esta carga o en otra. */
  contada: boolean;
}

/**
 * La caja de una etiqueta, con su fila bloqueada: dos personas que escanean la misma caja a la vez no la cuentan las dos.
 * `null` si el texto no es un número de caja o si ninguna caja lo tiene.
 */
export async function cajaPorEtiqueta(trx: Knex, codigo: string): Promise<CajaLeida | null> {
  const n = String(codigo ?? '').trim();
  if (!esNumeroDeCaja(n)) return null;
  const { rows } = await trx.raw(
    `SELECT b.id, b.numero::text AS numero, b.sku, b.nombre, b.consecutivo, to_char(b.caducidad, 'YYYY-MM-DD') AS caducidad, b.estado,
            ${sucursalActualSql('b')} AS sucursal_actual,
            EXISTS (SELECT 1 FROM commercial.receiving_scans s WHERE s.box_id = b.id AND s.undone_at IS NULL) AS contada
       FROM commercial.receiving_boxes b
      WHERE b.numero = ?::bigint
        FOR UPDATE OF b`,
    [n],
  );
  const f = rows[0] as (Omit<CajaLeida, 'consecutivo'> & { consecutivo: number | string }) | undefined;
  return f ? { ...f, consecutivo: Number(f.consecutivo) } : null;
}

/**
 * Las cajas leídas en un vale de traspaso que se acaba de cerrar quedan en la sucursal que lo recibe: un evento
 * `traspasada` por caja, con de dónde a dónde y por qué embarque (ley 3). Repetirlo no duplica: la caja que ya tiene el
 * traspaso de ESE vale no se vuelve a anotar. Devuelve cuántas cajas se anotaron.
 */
export async function traspasarCajasDelVale(
  trx: Knex,
  v: { tenantId: string; sessionId: string; origen: string; destino: string; embarque: string; quien: string | null },
): Promise<number> {
  const { rows } = await trx.raw(
    `INSERT INTO commercial.receiving_box_events (tenant_id, box_id, evento, antes, despues, motivo, created_by)
     SELECT ?::uuid, s.box_id, 'traspasada',
            jsonb_build_object('sucursal', ?::text),
            jsonb_build_object('sucursal', ?::text, 'vale', ?::text, 'embarque', ?::text),
            'Traspaso recibido', ?
       FROM (SELECT DISTINCT box_id FROM commercial.receiving_scans
              WHERE session_id = ?::uuid AND box_id IS NOT NULL AND undone_at IS NULL) s
      WHERE NOT EXISTS (SELECT 1 FROM commercial.receiving_box_events e
                         WHERE e.box_id = s.box_id AND e.evento = 'traspasada' AND e.despues->>'vale' = ?::text)
     RETURNING id`,
    [v.tenantId, v.origen, v.destino, v.sessionId, v.embarque, v.quien, v.sessionId, v.sessionId],
  );
  return rows.length;
}

/** La fila con el nombre de la sucursal (por nombre, nunca por número) y sin el id interno. */
function conNombre(f: FilaCaja): CajaRegistrada {
  const { id: _id, ...resto } = f;
  return {
    ...resto, numero: String(f.numero), uxc: Number(f.uxc), consecutivo: Number(f.consecutivo),
    sucursal_nombre: warehouseName(f.sucursal), registrada_at: String(f.registrada_at),
  };
}
