import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  diaMxDeInstante,
  leerKilos,
  MAX_RENGLONES_RECIBIDOS,
  MINUTOS_RECIBIENDO,
  mesCorto,
  sucursalesParaRecibir,
  validarCorreccionDeFecha,
  validarLiga,
  validarRecibido,
  warehouseName,
  type CajasConFecha,
  type CajaYaRecibida,
  type CorregirFechaDeLoRecibidoRequest,
  type LecturaEnLaOc,
  type LecturasDeLaOcResponse,
  type LoRecibidoEnLaOcResponse,
  type LigarCodigoRequest,
  type OcParaRecibirDetalle,
  type ProductoDeLaOc,
  type ProductoEnElVale,
  type ProductoParaCaja,
  type RecibidoRegistrado,
  type RegistrarRecibidoRequest,
  type RegistrarRecibidoResponse,
  type RenglonRecibido,
  type SucursalesParaRecibirResponse,
  type EtiquetasDeLoRecibidoResponse,
  type ValeDeLaRecepcion,
} from '@megadulces/contracts';
import { AREA_RECEPCION } from './recepcion-por-oc.area';
import { RecepcionEtiquetasGateway } from './recepcion-etiquetas.gateway';
import { kdiiPorCodigo, kdiiPorSku } from '../shared/kdii-lectura';
import { resolverLecturaEnLaOc, type LigaViva } from './recepcion-por-oc.lectura';
import { mesPasado, ReceivingBoxesService } from './receiving-boxes.service';
import { conteoDelEnvio, enConflictoConElVale, esKilo, leerValeDeLaOc, mismoSku, productosDelVale, type ValeLeido } from './vale-de-la-oc';

/**
 * Lo que el servidor sabe de quien pide, más allá de su usuario: si supervisa la recepción
 * (`COMMERCIAL_INVENTORY_SUPERVISAR`). Lo resuelve el controller con los permisos FRESCOS del guard.
 */
export interface QuienPide {
  supervisa: boolean;
}

const MAX_MOTIVO = 300;
/** El acto ya dice por qué: no se le pide a quien recibe que lo escriba (ley 13). */
const MOTIVO_FECHA = 'La fecha se anotó mal al recibir';
const FOLIO = /^[0-9A-Za-z-]{1,20}$/;
const OC_DOCTYPE = 'XA3501';

interface FilaRecibido {
  id: string;
  sucursal: string;
  sku: string;
  nombre: string | null;
  fuera_de_oc: boolean;
  sueltas: string | number;
  kilos: string | number | null;
  estado: 'vigente' | 'anulada';
  oc_folio?: string;
}

/** Lo vigente recibido de un producto en la OC. Las sueltas van en su unidad base. */
interface RecibidoDeUnSku {
  nombre: string | null;
  cajas: number;
  sueltas: number;
  unidad_base: string | null;
  kilos: number | null;
  /** Todo lo anterior junto en unidad base: lo que se compara con el vale. */
  base: number;
}

/**
 * `[PQ.112.13]` **Recibir contra la OC, en sombra** (E2a de la recepción por escaneo en CEDIS, anexo R §9b).
 *
 *  · Si Recepción ya capturó el vale en Kepler, cada producto dice cuánto trae y cuánto falta, y con eso se llena la cantidad
 *    (DR39, Edgar 2026-12-29, que quita el conteo a ciegas de DR13). Lo pedido en la OC no se propone: manda el vale.
 *  · Lo escaneado se resuelve dentro de la OC (`resolverLecturaEnLaOc`); un código que Kepler no conoce lo liga quien
 *    recibe a un producto de la OC y queda pendiente de Compras (DR20, E3); lo que no venía en la OC se registra y se
 *    marca (DR26).
 *  · Lo recibido de un producto y sus cajas (cada una con su caducidad y su número, E1) se registran en UNA
 *    transacción; repetir el envío no duplica (ley 6).
 *  · En sombra NADA de esto mueve existencia ni escribe en Kepler: Recepción sigue capturando la orden de entrada.
 *  · Alcance por sucursal con ScopeService (ADR-050); la RLS forzada aísla el tenant.
 */
@Injectable()
export class RecepcionPorOcService {
  private readonly logger = new Logger(RecepcionPorOcService.name);

  constructor(
    private readonly tenantKnex: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
    private readonly cajas: ReceivingBoxesService,
    /** E2b: manda las etiquetas a la PC de la persona. Opcional: sin él (pruebas), se guarda igual. */
    @Optional() private readonly aLaPc?: RecepcionEtiquetasGateway,
  ) {}

  /**
   * `GET commercial/receiving/oc/branches` — las sucursales donde esta persona puede recibir: las que su alcance del
   * área almacén le deja leer Y escribir. La pantalla sólo ofrece éstas; las demás llamadas lo vuelven a revisar.
   */
  async sucursales(): Promise<SucursalesParaRecibirResponse> {
    const alcance = await this.scope.current(AREA_RECEPCION);
    return {
      sucursales: sucursalesParaRecibir(
        (c) => this.scope.canRead(alcance, 'warehouse', c) && this.scope.canWrite(alcance, 'warehouse', c),
      ),
    };
  }

  /**
   * `GET commercial/receiving/oc/:folio?sucursal=` — la OC para recibir. Se abre aunque ya esté cerrada en Kepler: en
   * sombra Recepción puede capturar la orden de entrada antes de terminar de escanear, y la OC deja de estar «abierta».
   */
  async oc(folioRaw: string, sucursalRaw: string): Promise<OcParaRecibirDetalle> {
    const sucursal = this.sucursal(sucursalRaw);
    const folio = this.folio(folioRaw);
    await this.scope.assertCanRead('warehouse', sucursal, AREA_RECEPCION);
    return this.tenantKnex.run(async (trx) => {
      const cabeza = await this.cabeza(trx, sucursal, folio);
      const renglones = await this.renglones(trx, sucursal, folio);
      const recibido = await this.recibidoPorSku(trx, sucursal, folio);
      const v = await leerValeDeLaOc(trx, sucursal, folio);
      const fichas = await this.cajas.fichas(trx, sucursal, [...new Set(v.renglones.map((r) => r.sku))]);
      const delVale = productosDelVale(v.renglones, basePorSku(recibido), fichas);
      const baseDe = new Map(fichas.map((f) => [mismoSku(f.sku), f.unidad_base]));
      const sinMedida = new Set(v.renglones.map((r) => mismoSku(r.sku)).filter((k) => k && !delVale.has(k)));
      const productos: ProductoDeLaOc[] = renglones.map((r) => {
        const x = [...recibido.entries()].find(([sku]) => mismoSku(sku) === mismoSku(r.sku))?.[1];
        return {
          sku: r.sku, nombre: r.nombre, unidad_pedida: r.unidad,
          cajas_recibidas: x?.cajas ?? 0, sueltas_recibidas: x?.sueltas ?? 0, unidad_base: x?.unidad_base ?? baseDe.get(mismoSku(r.sku)) ?? null, kilos_recibidos: x?.kilos ?? null,
          vale: delVale.get(mismoSku(r.sku)) ?? null, vale_sin_medida: sinMedida.has(mismoSku(r.sku)),
        };
      });
      const enLaOc = new Set(renglones.map((r) => mismoSku(r.sku)));
      const fuera: ProductoDeLaOc[] = [...recibido.entries()]
        .filter(([sku]) => !enLaOc.has(mismoSku(sku)))
        .map(([sku, x]) => ({
          sku, nombre: x.nombre, unidad_pedida: '', cajas_recibidas: x.cajas, sueltas_recibidas: x.sueltas, unidad_base: x.unidad_base, kilos_recibidos: x.kilos,
          vale: delVale.get(mismoSku(sku)) ?? null, vale_sin_medida: sinMedida.has(mismoSku(sku)),
        }));
      // Lo que el vale trae, no venía en la OC y nadie ha recibido: también se espera, y se abre tocándolo.
      const yaEstan = new Set([...enLaOc, ...fuera.map((p) => mismoSku(p.sku))]);
      for (const f of fichas) {
        const vale = delVale.get(mismoSku(f.sku));
        if (!vale || yaEstan.has(mismoSku(f.sku))) continue;
        fuera.push({ sku: f.sku, nombre: f.nombre, unidad_pedida: '', cajas_recibidas: 0, sueltas_recibidas: 0, unidad_base: f.unidad_base, kilos_recibidos: null, vale });
      }
      for (const sku of sinMedida) {
        if (yaEstan.has(sku)) continue;
        const f = fichas.find((x) => mismoSku(x.sku) === sku);
        fuera.push({ sku: f?.sku ?? sku, nombre: f?.nombre ?? null, unidad_pedida: '', cajas_recibidas: 0, sueltas_recibidas: 0, unidad_base: f?.unidad_base ?? null, kilos_recibidos: null, vale: null, vale_sin_medida: true });
      }
      return {
        sucursal, folio, doc_date: cabeza.doc_date, proveedor_nombre: cabeza.proveedor_nombre, productos, fuera_de_oc: fuera,
        vale: v.vale ? { folio: v.vale.folio } : null, vales: v.vales.length,
      };
    });
  }

  /** `GET commercial/receiving/oc/:folio/read?sucursal=&codigo=` — qué es lo que se escaneó, dentro de esta OC. */
  async leer(folioRaw: string, sucursalRaw: string, codigoRaw: string): Promise<LecturaEnLaOc> {
    const sucursal = this.sucursal(sucursalRaw);
    const folio = this.folio(folioRaw);
    const codigo = this.codigo(codigoRaw);
    await this.scope.assertCanRead('warehouse', sucursal, AREA_RECEPCION);
    return this.tenantKnex.run((trx) => this.leerEn(trx, sucursal, folio, codigo));
  }

  /** `GET commercial/receiving/oc/:folio/readings?sucursal=` — los códigos de la orden, para escanear sin señal (DR46). */
  async lecturas(folioRaw: string, sucursalRaw: string): Promise<LecturasDeLaOcResponse> {
    const sucursal = this.sucursal(sucursalRaw);
    const folio = this.folio(folioRaw);
    await this.scope.assertCanRead('warehouse', sucursal, AREA_RECEPCION);
    return this.tenantKnex.run(async (trx) => {
      await this.cabeza(trx, sucursal, folio);
      const pedidos = new Map((await this.renglones(trx, sucursal, folio)).map((r) => [mismoSku(r.sku), r]));
      const v = await leerValeDeLaOc(trx, sucursal, folio);
      const skus = [...new Set([...[...pedidos.values()].map((r) => r.sku), ...v.renglones.map((r) => r.sku.trim())])].filter(Boolean);
      const fichas = await this.cajas.fichas(trx, sucursal, skus);
      const delVale = v.vale ? productosDelVale(v.renglones, basePorSku(await this.recibidoPorSku(trx, sucursal, folio)), fichas) : new Map<string, ProductoEnElVale>();
      const deKdii = new Map((await kdiiPorSku(trx, sucursal, fichas.map((f) => f.sku), { tresCompleta: true })).map((f) => [mismoSku(f.sku), f]));
      const { rows: ligas } = await trx.raw(
        `SELECT barcode, sku, estado FROM commercial.receiving_barcode_links WHERE sucursal = ? AND sku = ANY(?::text[]) AND estado IN ('pendiente', 'confirmado')`,
        [sucursal, fichas.map((f) => f.sku)]);
      const veces = new Map<string, number>();
      const lecturas = fichas.map((f) => {
        const k = deKdii.get(mismoSku(f.sku));
        const suyos = [...(k ? [...k.base, ...k.dos, ...k.tres] : []), `C${f.sku}`].map((c) => String(c ?? '').trim().toUpperCase()).filter(Boolean);
        const codigos = [...new Set(suyos)];
        for (const c of codigos) veces.set(c, (veces.get(c) ?? 0) + 1);
        const r = pedidos.get(mismoSku(f.sku));
        const vale = delVale.get(mismoSku(f.sku));
        const producto: LecturasDeLaOcResponse['lecturas'][number]['producto'] = {
          tipo: 'producto', sku: f.sku, nombre: f.nombre ?? r?.nombre ?? null, unidad_pedida: r?.unidad || null, caja: f.caja ?? null, unidad_base: f.unidad_base,
          liga_pendiente: false, fuera_de_oc: !r, vale: vale && v.vale ? { ...vale, folio: v.vale.folio } : null,
        };
        return { codigos, producto };
      });
      for (const l of ligas as LigaViva[]) {
        const x = lecturas.find((y) => y.producto.sku === l.sku && !y.producto.liga_pendiente);
        const c = l.barcode.trim().toUpperCase();
        // La ficha de Kepler manda sobre la liga, como al leer con señal.
        if (!x || veces.has(c)) continue;
        veces.set(c, 1);
        if (l.estado === 'confirmado') x.codigos.push(c);
        else lecturas.push({ codigos: [c], producto: { ...x.producto, liga_pendiente: true } });
      }
      return { lecturas: lecturas.map((x) => ({ ...x, codigos: x.codigos.filter((c) => veces.get(c) === 1) })) };
    });
  }

  /**
   * `GET commercial/receiving/oc/:folio/product?sucursal=&sku=` — un producto de la OC por su clave, para el que no trae
   * código de barras (Padre Hidalgo, 2026-12-24) o que el vale trae y no venía en la OC. No pasa por `leer`: ahí se buscan
   * los códigos, y la clave puede no estar entre ellos o ser el código de otro producto.
   */
  async producto(folioRaw: string, sucursalRaw: string, skuRaw: string): Promise<LecturaEnLaOc> {
    const sucursal = this.sucursal(sucursalRaw);
    const folio = this.folio(folioRaw);
    await this.scope.assertCanRead('warehouse', sucursal, AREA_RECEPCION);
    return this.tenantKnex.run(async (trx) => {
      await this.cabeza(trx, sucursal, folio);
      const pedido = String(skuRaw ?? '').trim();
      const r = (await this.renglones(trx, sucursal, folio)).find((x) => mismoSku(x.sku) === mismoSku(pedido));
      const [ficha] = await this.cajas.fichas(trx, sucursal, [r?.sku ?? pedido]);
      const vale = ficha ? await this.valeDelProducto(trx, sucursal, folio, ficha) : null;
      if (!r && !vale) throw new NotFoundException('Ese producto no viene en esta OC ni en su vale.');
      if (!ficha) throw new NotFoundException(`El producto ${r?.sku ?? pedido} no está en la ficha de ${warehouseName(sucursal) || sucursal}.`);
      return {
        tipo: 'producto', sku: ficha.sku, nombre: ficha.nombre ?? r?.nombre ?? null, unidad_pedida: r?.unidad || null,
        caja: ficha.caja ?? null, unidad_base: ficha.unidad_base, liga_pendiente: false, fuera_de_oc: !r, vale,
      };
    });
  }

  /**
   * `POST commercial/receiving/oc/:folio/links` — liga un código que Kepler no conoce a un producto de esta OC (DR20).
   * Queda pendiente de Compras (E3), pero el andén ya lo reconoce. Ligar dos veces el mismo código al mismo producto
   * no hace nada la segunda (ley 13); a otro producto, no se puede mientras la liga viva.
   */
  async ligar(folioRaw: string, body: LigarCodigoRequest): Promise<LecturaEnLaOc> {
    const problema = validarLiga(body);
    if (problema) throw new BadRequestException(problema);
    const sucursal = String(body.sucursal).trim();
    const folio = this.folio(folioRaw);
    const codigo = String(body.codigo).trim();
    const sku = String(body.sku).trim();
    await this.scope.assertCanWrite('warehouse', sucursal, AREA_RECEPCION);
    const tenantId = this.tenantCtx.requireTenantId();
    const quien = this.quien();
    return this.tenantKnex.run(async (trx) => {
      await this.cabeza(trx, sucursal, folio);
      const enLaOc = new Set((await this.renglones(trx, sucursal, folio)).map((r) => mismoSku(r.sku)));
      if (!enLaOc.has(mismoSku(sku))) throw new BadRequestException('Liga el código a un producto de esta OC.');
      const enFicha = await kdiiPorCodigo(trx, sucursal, codigo, { tresCompleta: true });
      if (enFicha.length) {
        throw new ConflictException(`Ese código ya es de ${enFicha.map((f) => f.sku).join(', ')} en la ficha de Kepler: no hace falta ligarlo.`);
      }
      // Un código a la vez por sucursal: dos teléfonos que ligan el mismo código no chocan contra el índice.
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`pq112.13:liga:${tenantId}:${sucursal}:${codigo.toUpperCase()}`]);
      const viva = await this.ligaViva(trx, sucursal, codigo);
      if (viva && viva.sku !== sku) {
        throw new ConflictException(`Ese código ya está ligado a ${viva.sku}${viva.estado === 'pendiente' ? ', pendiente de Compras' : ''}.`);
      }
      if (!viva) {
        await trx('commercial.receiving_barcode_links').insert({
          tenant_id: tenantId, sucursal, barcode: codigo, sku, oc_folio: folio, ligado_by: quien, updated_by: quien,
        });
      }
      return this.leerEn(trx, sucursal, folio, codigo);
    });
  }

  /** `POST commercial/receiving/oc/:folio/received` — lo recibido de UN producto y sus cajas, en un solo acto. */
  async registrar(folioRaw: string, body: RegistrarRecibidoRequest): Promise<RegistrarRecibidoResponse> {
    const res = await this.registrarEnLaBase(folioRaw, body);
    if (!res.etiquetas.length || !this.aLaPc) return res;
    // E2b: ya confirmado, las etiquetas salen en la PC de quien recibe (también en un envío repetido: la PC
    // imprime una vez por llave). Si no hay PC o falla el canal, lo guardado no se toca.
    const pcs = await this.aLaPc.enviar(this.tenantCtx.requireTenantId(), this.quien(), {
      request_key: String(body.request_key).trim().toLowerCase(),
      nombre: res.recibido.nombre ?? res.recibido.sku,
      etiquetas: res.etiquetas,
    });
    return { ...res, pcs_imprimiendo: pcs };
  }

  private async registrarEnLaBase(folioRaw: string, body: RegistrarRecibidoRequest): Promise<RegistrarRecibidoResponse> {
    const problema = validarRecibido(body);
    if (problema) throw new BadRequestException(problema);
    const sucursal = String(body.sucursal).trim();
    const folio = this.folio(folioRaw);
    const sku = String(body.sku).trim();
    await this.scope.assertCanWrite('warehouse', sucursal, AREA_RECEPCION);
    const tenantId = this.tenantCtx.requireTenantId();
    const quien = this.quien();
    const dia = diaMxDeInstante(new Date());
    if (!dia) throw new Error('[PQ.112.13] no se pudo calcular el día de hoy en la Ciudad de México');
    const llave = String(body.request_key).trim().toLowerCase();
    const pedidas = [...body.cajas].sort((a, b) => a.consecutivo - b.consecutivo);
    const pasada = pedidas.find((c) => c.caducidad != null && mesPasado(c.caducidad, dia));
    if (pasada) throw new BadRequestException(`La caducidad ${mesCorto(pasada.caducidad)} ya pasó: no se etiqueta mercancía caducada.`);
    const kilos = body.kilos == null ? null : (() => { const k = leerKilos(body.kilos); return k.ok ? k.kilos : null; })();
    const sueltas = body.sueltas == null ? 0 : Number(body.sueltas);

    return this.tenantKnex.run(async (trx) => {
      // El mismo envío, otra vez (doble toque, red que reintenta): se devuelve lo que ya quedó.
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`pq112.13:envio:${tenantId}:${llave}`]);
      const previa = await this.recibidoPorLlave(trx, llave);
      if (previa) return this.repetido(trx, previa, { tenantId, quien, dia, sucursal, sku, folio, llave, pedidas, sueltas, kilos });
      await this.asegurarAbierta(trx, tenantId, sucursal, folio);

      await this.cabeza(trx, sucursal, folio);
      const renglones = await this.renglones(trx, sucursal, folio);
      const pedido = renglones.find((r) => mismoSku(r.sku) === mismoSku(sku));
      const [ficha] = await this.cajas.fichas(trx, sucursal, [sku]);
      if (!ficha) throw new NotFoundException(`El producto ${sku} no está en la ficha de ${warehouseName(sucursal) || sucursal}.`);
      if (pedidas.length && !ficha.caja) throw new ConflictException(ficha.sin_caja ?? 'Este producto no tiene caja.');
      // La unidad base manda: la OC dice KG de productos que se cuentan por paquete, y esos kilos entrarían a Kepler como paquetes.
      if (kilos != null && !esKilo(ficha.unidad_base)) {
        throw new BadRequestException('Este producto no va por kilo: cuenta sus cajas o sus piezas.');
      }

      const contra = body.vale !== undefined ? await this.contraElVale(trx, tenantId, sucursal, folio, ficha, body, { cajas: pedidas.length, sueltas, kilos }) : null;
      const conteo = contra ? contra.conteo : body.conteo === 'vale' ? 'tecleado' : body.conteo;

      const [fila] = await trx('commercial.receiving_scan_lines')
        .insert({
          tenant_id: tenantId, sucursal, oc_folio: folio, sku, nombre: ficha.nombre, unidad_base: ficha.unidad_base,
          codigo_escaneado: body.codigo_escaneado?.trim() || null, fuera_de_oc: !pedido, sueltas, kilos,
          // Sin cajas sólo se dice contra un vale (se aceptó o se corrigió su cantidad): pasar por el lector es de las cajas.
          conteo: pedidas.length || (contra?.folio && conteo !== 'escaneado') ? conteo : null,
          voucher_folio: contra?.folio ?? null, voucher_missing: contra?.falta ?? null, request_key: llave, dia_recepcion: dia, created_by: quien ?? 'sin usuario', updated_by: quien,
        })
        .returning(['id', 'sucursal', 'sku', 'nombre', 'fuera_de_oc', 'sueltas', 'kilos', 'estado']);
      const recibido = recibidoDeFila(fila as FilaRecibido);

      if (!pedidas.length) return { recibido, cajas: [], etiquetas: [], repetido: false };
      const r = await this.cajas.registrarEn(trx, {
        tenantId, quien, dia, sucursal, sku, llave, pedidas,
        oc_folio: folio, vale_folio: null, receiving_session_id: null, scan_line_id: recibido.id,
      });
      return { recibido, cajas: r.cajas, etiquetas: r.etiquetas, repetido: false };
    });
  }

  /**
   * `GET commercial/receiving/oc/:folio/received?sucursal=` — lo recibido de la OC renglón por renglón (quién, cuándo,
   * cuántas cajas vigentes), lo más reciente primero, y quién está recibiendo ahora. Varias personas pueden recibir la
   * misma OC a la vez (Edgar, 2026-12-16): lo de cada una se suma, y cada quien ve lo de las demás.
   */
  async recibido(folioRaw: string, sucursalRaw: string, pide: QuienPide): Promise<LoRecibidoEnLaOcResponse> {
    const sucursal = this.sucursal(sucursalRaw);
    const folio = this.folio(folioRaw);
    await this.scope.assertCanRead('warehouse', sucursal, AREA_RECEPCION);
    const yo = this.quien();
    return this.tenantKnex.run(async (trx) => {
      await this.cabeza(trx, sucursal, folio);
      const { rows } = await trx.raw(
        `SELECT s.id, s.sku, s.nombre, s.unidad_base, s.fuera_de_oc, s.sueltas, s.kilos, s.conteo, s.estado, s.created_by, s.anulada_by, s.anulada_motivo,
                to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recibido_at,
                b.n AS cajas, b.caducidades, count(*) OVER () AS total
           FROM commercial.receiving_scan_lines s
           LEFT JOIN LATERAL (SELECT sum(g.n)::int AS n,
                                     json_agg(json_build_object('caducidad', to_char(g.caducidad, 'YYYY-MM-DD'), 'cajas', g.n)
                                              ORDER BY g.caducidad NULLS LAST) AS caducidades
                                FROM (SELECT caducidad, count(*)::int AS n FROM commercial.receiving_boxes
                                       WHERE scan_line_id = s.id AND estado = 'vigente' GROUP BY caducidad) g) b ON true
          WHERE s.sucursal = ? AND s.oc_folio = ?
          ORDER BY s.created_at DESC, s.id
          LIMIT ?`,
        [sucursal, folio, MAX_RENGLONES_RECIBIDOS + 1],
      );
      type Fila = FilaRecibido & { unidad_base: string; conteo: RenglonRecibido['conteo']; created_by: string; anulada_by: string | null; anulada_motivo: string | null; recibido_at: string; cajas: number | null; caducidades: CajasConFecha[] | null; total: string | number };
      const filas = rows as Fila[];
      const renglones: RenglonRecibido[] = filas.slice(0, MAX_RENGLONES_RECIBIDOS).map((f) => ({
        ...recibidoDeFila(f),
        cajas: Number(f.cajas ?? 0),
        caducidades: f.caducidades ?? [],
        conteo: f.conteo,
        unidad_base: f.unidad_base,
        recibido_por: f.created_by,
        recibido_at: f.recibido_at,
        anulada_por: f.anulada_by,
        anulada_motivo: f.anulada_motivo,
        puede_anular: f.estado === 'vigente' && (pide.supervisa || (yo != null && f.created_by === yo)),
      }));
      const { rows: gente } = await trx.raw(
        `SELECT created_by AS usuario, count(*)::int AS renglones,
                to_char(max(created_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ultimo_at
           FROM commercial.receiving_scan_lines
          WHERE sucursal = ? AND oc_folio = ? AND estado = 'vigente'
            AND created_at >= now() - make_interval(mins => ?)
          GROUP BY created_by
          ORDER BY max(created_at) DESC`,
        [sucursal, folio, MINUTOS_RECIBIENDO],
      );
      return {
        sucursal, folio, renglones,
        total: filas.length ? Number(filas[0].total) : 0,
        tope: MAX_RENGLONES_RECIBIDOS,
        has_more: filas.length > MAX_RENGLONES_RECIBIDOS,
        recibiendo: (gente as Array<{ usuario: string; renglones: number; ultimo_at: string }>).map((g) => ({
          usuario: g.usuario, renglones: Number(g.renglones), ultimo_at: g.ultimo_at, soy_yo: yo != null && g.usuario === yo,
        })),
      };
    });
  }

  /**
   * `POST commercial/receiving/oc/received/:id/void` — anula lo recibido de un producto (kilos mal tecleados, producto
   * equivocado) y sus cajas vigentes. No se borra nada; cada caja deja su evento. La segunda vez no hace nada.
   * Cada quien anula lo suyo; lo que registró otra persona sólo lo anula quien supervisa la recepción (Edgar, 2026-12-16).
   */
  /**
   * `POST commercial/receiving/oc/received/:id/labels` — [PQ.112.13] E2b: las etiquetas de lo recibido de un producto,
   * otra vez, a la PC de quien lo pide (y en la respuesta, para la PC que lo pidió). Para lo guardado sin PC abierta o
   * una hoja atorada. Sólo las cajas vigentes; lo anulado no lleva etiquetas. No cambia lo recibido.
   */
  async etiquetasDeLoRecibido(idRaw: string, llaveRaw: string | null | undefined): Promise<EtiquetasDeLoRecibidoResponse> {
    const id = String(idRaw ?? '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new BadRequestException('No es un registro válido.');
    const llave = String(llaveRaw ?? '').trim().toLowerCase();
    if (!llave || llave.length > 100) throw new BadRequestException('Falta la llave del envío.');
    const tenantId = this.tenantCtx.requireTenantId();
    const yo = this.quien();
    const r = await this.tenantKnex.run(async (trx) => {
      const { rows } = await trx.raw(`SELECT id, sucursal, sku, nombre, estado FROM commercial.receiving_scan_lines WHERE id = ?`, [id]);
      const fila = rows[0] as { id: string; sucursal: string; sku: string; nombre: string | null; estado: string } | undefined;
      if (!fila) throw new NotFoundException('No existe ese registro.');
      await this.scope.assertCanWrite('warehouse', fila.sucursal, AREA_RECEPCION);
      if (fila.estado === 'anulada') throw new ConflictException('Esto está anulado: sus etiquetas ya no se imprimen.');
      const etiquetas = await this.cajas.etiquetasDeLoRecibido(trx, tenantId, fila.id, yo ?? 'sin usuario');
      if (!etiquetas.length) throw new ConflictException('Esto no tiene cajas con etiqueta.');
      return { nombre: fila.nombre ?? fila.sku, etiquetas };
    });
    const pcs = this.aLaPc ? await this.aLaPc.enviar(tenantId, yo, { request_key: llave, nombre: r.nombre, etiquetas: r.etiquetas }) : 0;
    return { ...r, pcs_imprimiendo: pcs };
  }

  async anular(idRaw: string, motivoRaw: string | null | undefined, pide: QuienPide): Promise<RecibidoRegistrado> {
    const id = this.idDeRegistro(idRaw);
    const motivo = String(motivoRaw ?? '').trim();
    if (!motivo) throw new BadRequestException('Escribe por qué.');
    if (motivo.length > MAX_MOTIVO) throw new BadRequestException(`El motivo pasa de ${MAX_MOTIVO} letras.`);
    const tenantId = this.tenantCtx.requireTenantId();
    const yo = this.quien();
    const quien = yo ?? 'sin usuario';
    return this.tenantKnex.run(async (trx) => {
      const fila = await this.registroParaCambiar(trx, tenantId, id);
      if (fila.estado === 'anulada') return recibidoDeFila(fila);
      if (!pide.supervisa && (yo == null || fila.created_by !== yo)) {
        throw new ForbiddenException(`Esto lo registró ${fila.created_by}: sólo lo anula quien lo registró o quien supervisa la recepción.`);
      }
      await trx('commercial.receiving_scan_lines').where({ id }).update({
        estado: 'anulada', anulada_at: trx.fn.now(), anulada_by: quien, anulada_motivo: motivo, updated_by: quien, updated_at: trx.fn.now(),
      });
      const { rows: cajas } = await trx.raw(
        `UPDATE commercial.receiving_boxes
            SET estado = 'anulada', anulada_at = now(), anulada_by = ?, anulada_motivo = ?, updated_by = ?, updated_at = now()
          WHERE scan_line_id = ? AND estado = 'vigente'
         RETURNING id`,
        [quien, motivo, quien, id],
      );
      if (cajas.length) {
        await trx('commercial.receiving_box_events').insert(
          cajas.map((c: { id: string }) => ({ tenant_id: tenantId, box_id: c.id, evento: 'anulada', motivo, created_by: quien })),
        );
      }
      return { ...recibidoDeFila(fila), estado: 'anulada' };
    });
  }

  /**
   * `POST commercial/receiving/oc/received/:id/expiry` — la fecha se anotó mal: las cajas que dicen `de` pasan a `a` y
   * sus etiquetas nuevas salen en la PC de quien corrige. La misma regla que anular: cada quien lo suyo, y lo de otra
   * persona sólo quien supervisa; con la recepción cerrada ya no (el cierre congeló la caducidad más próxima).
   */
  async corregirFecha(idRaw: string, body: CorregirFechaDeLoRecibidoRequest, pide: QuienPide): Promise<EtiquetasDeLoRecibidoResponse> {
    const id = this.idDeRegistro(idRaw);
    const problema = validarCorreccionDeFecha(body);
    if (problema) throw new BadRequestException(problema);
    const { de, a } = body;
    const hoy = diaMxDeInstante(new Date());
    if (!hoy) throw new Error('[PQ.112.13] no se pudo calcular el día de hoy en la Ciudad de México');
    if (a != null && mesPasado(a, hoy)) throw new BadRequestException(`La caducidad ${mesCorto(a)} ya pasó: no se etiqueta mercancía caducada.`);
    const llave = String(body.request_key).trim().toLowerCase();
    const tenantId = this.tenantCtx.requireTenantId();
    const yo = this.quien();
    const r = await this.tenantKnex.run(async (trx) => {
      const fila = await this.registroParaCambiar(trx, tenantId, id);
      if (fila.estado === 'anulada') throw new ConflictException('Esto está anulado: no se le corrige la fecha.');
      if (!pide.supervisa && (yo == null || fila.created_by !== yo)) {
        throw new ForbiddenException(`Esto lo registró ${fila.created_by}: sólo corrige su fecha quien lo registró o quien supervisa la recepción.`);
      }
      const etiquetas = await this.cajas.corregirFechaDeLoRecibido(trx, {
        tenantId, scanLineId: fila.id, de, a, motivo: MOTIVO_FECHA, quien: yo ?? 'sin usuario',
      });
      if (!etiquetas.length) throw new ConflictException('Ya no hay cajas con esa fecha. Si ya la corregiste, sal y toca «Etiquetas» para sacarlas.');
      return { nombre: fila.nombre ?? fila.sku, etiquetas };
    });
    const pcs = this.aLaPc ? await this.aLaPc.enviar(tenantId, yo, { request_key: llave, nombre: r.nombre, etiquetas: r.etiquetas }) : 0;
    return { ...r, pcs_imprimiendo: pcs };
  }

  private idDeRegistro(idRaw: string): string {
    const id = String(idRaw ?? '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new BadRequestException('No es un registro válido.');
    return id;
  }

  /** Lo recibido de un producto, bloqueado para cambiarlo, en una recepción abierta y dentro del alcance de quien pide. */
  private async registroParaCambiar(trx: Knex, tenantId: string, id: string): Promise<FilaRecibido & { created_by: string }> {
    // [PQ.112.6] Primero el candado del cierre (sin tomar la fila): cerrar toma ese candado y después nada más.
    const { rows: [donde] } = await trx.raw(`SELECT sucursal, oc_folio FROM commercial.receiving_scan_lines WHERE id = ?`, [id]);
    if (donde) await this.asegurarAbierta(trx, tenantId, String(donde.sucursal), String(donde.oc_folio));
    const { rows } = await trx.raw(
      `SELECT id, sucursal, sku, nombre, fuera_de_oc, sueltas, kilos, estado, created_by FROM commercial.receiving_scan_lines WHERE id = ? FOR UPDATE`, [id]);
    const fila = rows[0] as (FilaRecibido & { created_by: string }) | undefined;
    if (!fila) throw new NotFoundException('No existe ese registro.');
    await this.scope.assertCanWrite('warehouse', fila.sucursal, AREA_RECEPCION);
    return fila;
  }

  // ── piezas ─────────────────────────────────────────────────────────────────────────────────────

  /** Lo que el vale trae de un producto y lo que falta; `null` si no hay vale contra cuál recibir o no lo trae. */
  private async valeDelProducto(
    trx: Knex, sucursal: string, folio: string, ficha: ProductoParaCaja, leido?: ValeLeido,
  ): Promise<(ProductoEnElVale & ValeDeLaRecepcion) | null> {
    const v = leido ?? (await leerValeDeLaOc(trx, sucursal, folio));
    if (!v.vale) return null;
    const p = productosDelVale(v.renglones, basePorSku(await this.recibidoPorSku(trx, sucursal, folio)), [ficha]).get(mismoSku(ficha.sku));
    return p ? { ...p, folio: v.vale.folio } : null;
  }

  /**
   * El envío contra el vale con que se llenó su cantidad. Un producto a la vez por OC: con la cantidad ya puesta, dos personas
   * que aceptan el mismo producto registrarían las mismas cajas dos veces, y la segunda tiene que ver lo de la primera.
   */
  private async contraElVale(
    trx: Knex, tenantId: string, sucursal: string, folio: string, ficha: ProductoParaCaja,
    body: RegistrarRecibidoRequest, envio: { cajas: number; sueltas: number; kilos: number | null },
  ): Promise<{ conteo: RegistrarRecibidoRequest['conteo']; folio: string | null; falta: number | null }> {
    await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`pq112.13:producto:${tenantId}:${sucursal}:${folio}:${mismoSku(ficha.sku)}`]);
    const leido = await leerValeDeLaOc(trx, sucursal, folio);
    const hoy = await this.valeDelProducto(trx, sucursal, folio, ficha, leido);
    const base = envio.cajas * (ficha.caja?.uxc ?? 0) + envio.sueltas + (envio.kilos ?? 0);
    const choque = enConflictoConElVale(body.vale ?? null, hoy, base, ficha, leido.vales.length);
    if (choque) throw new ConflictException(choque);
    return { conteo: conteoDelEnvio(body.conteo, envio.cajas, base, hoy), folio: hoy?.folio ?? null, falta: hoy?.falta.base ?? null };
  }

  private async leerEn(trx: Knex, sucursal: string, folio: string, codigo: string): Promise<LecturaEnLaOc> {
    await this.cabeza(trx, sucursal, folio);
    const renglones = await this.renglones(trx, sucursal, folio);
    const filas = await kdiiPorCodigo(trx, sucursal, codigo, { tresCompleta: true });
    const viva = await this.ligaViva(trx, sucursal, codigo);
    const r = resolverLecturaEnLaOc(codigo, filas, new Set(renglones.map((x) => x.sku)), viva ? [viva] : []);
    if (r.tipo === 'caja_etiquetada') return { tipo: 'caja_etiquetada', numero: r.numero, caja: await this.cajaYaRecibida(trx, r.numero) };
    if (r.tipo !== 'producto') return r;
    const [ficha] = await this.cajas.fichas(trx, sucursal, [r.sku]);
    const vale = ficha ? await this.valeDelProducto(trx, sucursal, folio, ficha) : null;
    return {
      tipo: 'producto',
      sku: r.sku,
      nombre: ficha?.nombre ?? r.nombre,
      unidad_pedida: renglones.find((x) => mismoSku(x.sku) === mismoSku(r.sku))?.unidad ?? null,
      caja: ficha?.caja ?? null,
      unidad_base: ficha?.unidad_base ?? 'PZA',
      liga_pendiente: r.liga_pendiente,
      fuera_de_oc: r.fuera_de_oc,
      vale,
    };
  }

  /** La caja de una etiqueta escaneada otra vez (RLS: sólo las del tenant). */
  private async cajaYaRecibida(trx: Knex, numero: string): Promise<CajaYaRecibida | null> {
    const { rows } = await trx.raw(
      `SELECT sku, nombre, consecutivo, oc_folio, estado, created_by AS registrada_por,
              to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS registrada_at
         FROM commercial.receiving_boxes WHERE numero = ?::bigint`,
      [numero],
    );
    const c = rows[0] as CajaYaRecibida | undefined;
    return c ? { ...c, consecutivo: Number(c.consecutivo) } : null;
  }

  /** La OC de la sucursal, no cancelada y de los últimos 120 días. Cerrada en Kepler sí se abre (en sombra). */
  private async cabeza(trx: Knex, sucursal: string, folio: string): Promise<{ doc_date: string; proveedor_nombre: string | null }> {
    const { rows } = await trx.raw(
      `SELECT to_char(doc_date, 'YYYY-MM-DD') AS doc_date, NULLIF(btrim(proveedor_nombre), '') AS proveedor_nombre
         FROM analytics.erp_purchase_orders
        WHERE tenant_id = ? AND sucursal = ? AND folio = ? AND estatus <> 'C' AND doc_date >= CURRENT_DATE - 120
        LIMIT 1`,
      [this.tenantCtx.requireTenantId(), sucursal, folio],
    );
    if (!rows.length) throw new NotFoundException(`No hay una OC ${folio} vigente en ${warehouseName(sucursal) || sucursal}.`);
    return rows[0];
  }

  /** Los productos de la OC, uno por SKU. La cantidad pedida no viaja: la que se propone es la del vale (DR39). */
  private async renglones(trx: Knex, sucursal: string, folio: string): Promise<Array<{ sku: string; nombre: string | null; unidad: string }>> {
    const { rows } = await trx.raw(
      `SELECT btrim(sku) AS sku, max(NULLIF(btrim(nombre), '')) AS nombre, upper(min(btrim(unidad))) AS unidad
         FROM analytics.erp_purchase_doc_lines
        WHERE tenant_id = ? AND doctype = ? AND sucursal = ? AND folio = ? AND btrim(COALESCE(sku, '')) <> ''
        GROUP BY btrim(sku)
        ORDER BY min(CASE WHEN btrim(linea) ~ '^[0-9]+$' THEN btrim(linea)::int END) NULLS LAST, btrim(sku)`,
      [this.tenantCtx.requireTenantId(), OC_DOCTYPE, sucursal, folio],
    );
    return (rows as Array<{ sku: string; nombre: string | null; unidad: string | null }>).map((r) => ({ sku: r.sku, nombre: r.nombre, unidad: r.unidad ?? '' }));
  }

  /** Lo vigente recibido de cada SKU en la OC: cajas vigentes, lo que llegó sin caja y kilos. */
  private async recibidoPorSku(trx: Knex, sucursal: string, folio: string): Promise<Map<string, RecibidoDeUnSku>> {
    const { rows } = await trx.raw(
      `SELECT s.sku, max(s.nombre) AS nombre,
              COALESCE(sum(b.n), 0)::int AS cajas,
              COALESCE(sum(s.sueltas), 0)::float8 AS sueltas, max(s.unidad_base) AS unidad_base,
              sum(s.kilos)::float8 AS kilos,
              (COALESCE(sum(b.piezas), 0) + COALESCE(sum(s.sueltas), 0) + COALESCE(sum(s.kilos), 0))::float8 AS base
         FROM commercial.receiving_scan_lines s
         LEFT JOIN LATERAL (SELECT count(*) AS n, sum(b.uxc) AS piezas FROM commercial.receiving_boxes b
                             WHERE b.scan_line_id = s.id AND b.estado = 'vigente') b ON true
        WHERE s.sucursal = ? AND s.oc_folio = ? AND s.estado = 'vigente'
        GROUP BY s.sku`,
      [sucursal, folio],
    );
    return new Map((rows as Array<{ sku: string } & RecibidoDeUnSku>)
      .map((r) => [r.sku, { nombre: r.nombre, cajas: Number(r.cajas), sueltas: Number(r.sueltas), unidad_base: r.unidad_base, kilos: r.kilos == null ? null : Number(r.kilos), base: Number(r.base) }]));
  }

  private async ligaViva(trx: Knex, sucursal: string, codigo: string): Promise<LigaViva | null> {
    const { rows } = await trx.raw(
      `SELECT barcode, sku, estado FROM commercial.receiving_barcode_links
        WHERE sucursal = ? AND upper(barcode) = upper(?) AND estado IN ('pendiente', 'confirmado') LIMIT 1`,
      [sucursal, codigo],
    );
    return (rows[0] as LigaViva | undefined) ?? null;
  }

  private async recibidoPorLlave(trx: Knex, llave: string): Promise<FilaRecibido | null> {
    const { rows } = await trx.raw(
      `SELECT id, sucursal, sku, nombre, fuera_de_oc, sueltas, kilos, estado, oc_folio
         FROM commercial.receiving_scan_lines WHERE request_key = ?::uuid`, [llave]);
    return (rows[0] as FilaRecibido | undefined) ?? null;
  }

  /** La misma llave con OTRO producto u otra OC no se devuelve como si fuera el mismo envío. */
  private async repetido(
    trx: Knex,
    previa: FilaRecibido & { oc_folio?: string },
    e: { tenantId: string; quien: string | null; dia: string; sucursal: string; sku: string; folio: string; llave: string; pedidas: RegistrarRecibidoRequest['cajas']; sueltas: number; kilos: number | null },
  ): Promise<RegistrarRecibidoResponse> {
    if (previa.sku !== e.sku || previa.sucursal !== e.sucursal || (previa.oc_folio && previa.oc_folio !== e.folio)) {
      throw new ConflictException('Ese envío ya se registró con otro producto: revisa lo recibido antes de mandarlo otra vez.');
    }
    const recibido = recibidoDeFila(previa);
    // La respuesta se perdió, la persona cambió algo y volvió a guardar: lo que vale es lo que ya quedó, y se corrige ahí.
    const yaQuedo = new ConflictException('Esto ya se había guardado, con otra cantidad o fecha. Revísalo abajo, en «Lo recibido»; aquí, descarta este producto.');
    if (recibido.sueltas !== e.sueltas || recibido.kilos !== e.kilos) throw yaQuedo;
    if (!e.pedidas.length) return { recibido, cajas: [], etiquetas: [], repetido: true };
    // `registrarEn` con la misma llave devuelve las cajas que ya quedaron (o 409 si son otras).
    const r = await this.cajas.registrarEn(trx, {
      tenantId: e.tenantId, quien: e.quien, dia: e.dia, sucursal: e.sucursal, sku: e.sku, llave: e.llave, pedidas: e.pedidas,
      oc_folio: e.folio, vale_folio: null, receiving_session_id: null, scan_line_id: previa.id,
    }).catch((err) => { throw err instanceof ConflictException && /otras cajas/.test(err.message) ? yaQuedo : err; });
    if (!r.repetido) this.logger.warn(`[PQ.112.13] envío ${e.llave}: la línea existía sin sus cajas; se registraron ahora`);
    return { recibido, cajas: r.cajas, etiquetas: r.etiquetas, repetido: true };
  }

  /**
   * `[PQ.112.6]` Lo recibido de una OC cerrada ya no cambia: se congeló en la bandeja de la orden de entrada. El candado
   * es COMPARTIDO (varias personas registran la misma OC a la vez, DR28); `cerrar` toma el mismo EXCLUSIVO, así que un
   * registro que llega mientras se cierra espera y después ve la OC cerrada.
   */
  private async asegurarAbierta(trx: Knex, tenantId: string, sucursal: string, folio: string): Promise<void> {
    await trx.raw('SELECT pg_advisory_xact_lock_shared(hashtext(?))', [llaveDelCierre(tenantId, sucursal, folio)]);
    const { rows } = await trx.raw(
      `SELECT closed_by FROM commercial.purchase_entry_kepler_writes WHERE sucursal = ? AND oc_folio = ? AND status <> 'anulado'`, [sucursal, folio]);
    if (rows.length) throw new ConflictException(`La recepción de esta OC ya la cerró ${rows[0].closed_by}: ya no se registra, ni se anula, ni se corrige nada.`);
  }

  private quien(): string | null {
    const ctx = this.tenantCtx.get();
    return ctx?.username ?? null;
  }

  private sucursal(s: string): string {
    const v = String(s ?? '').trim();
    if (!/^[0-9]{2}$/.test(v)) throw new BadRequestException('Falta la sucursal.');
    return v;
  }

  private folio(f: string): string {
    const v = String(f ?? '').trim();
    if (!FOLIO.test(v)) throw new BadRequestException('El folio de la OC no es válido.');
    return v;
  }

  private codigo(c: string): string {
    const v = String(c ?? '').trim();
    if (!/^[0-9A-Za-z]{1,40}$/.test(v)) throw new BadRequestException('El código escaneado no es válido.');
    return v;
  }
}

/** `[PQ.112.6]` La llave del candado del cierre de una OC: la comparten registrar, anular (compartido) y cerrar (exclusivo). */
export function llaveDelCierre(tenantId: string, sucursal: string, folio: string): string {
  return `pq112.6:cierre:${tenantId}:${sucursal}:${folio}`;
}

/** Lo recibido de cada producto en unidad base, con la clave comparable. */
function basePorSku(recibido: ReadonlyMap<string, RecibidoDeUnSku>): Map<string, number> {
  const m = new Map<string, number>();
  for (const [sku, x] of recibido) m.set(mismoSku(sku), (m.get(mismoSku(sku)) ?? 0) + x.base);
  return m;
}

function recibidoDeFila(f: FilaRecibido): RecibidoRegistrado {
  return {
    id: f.id, sku: f.sku, nombre: f.nombre, fuera_de_oc: Boolean(f.fuera_de_oc),
    sueltas: Number(f.sueltas ?? 0), kilos: f.kilos == null ? null : Number(f.kilos), estado: f.estado,
  };
}
