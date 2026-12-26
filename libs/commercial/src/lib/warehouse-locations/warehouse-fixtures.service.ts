import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService, ScopeService } from '@megadulces/platform-core';
import {
  CARAS_POR_MUEBLE_MAX,
  CROQUIS_FILAS_MAX,
  GESTOS_POR_ACOMODO_MAX,
  RACKS_DE_CARA,
  acomodarCara,
  acomodarEnElPlano,
  partirCara,
  racksPorPieza,
  revisarPlano,
  unirCaras,
  type AcomodoPlanoBody,
  type CaraDelPlano,
  type PartirCaraBody,
  type PlanoResponse,
  type SoltarCara,
  type UnirCarasBody,
  carasCoherentes,
  carasPorOmision,
  tipoDeLasCaras,
  FIXTURE_KINDS,
  cabeEnElCroquis,
  defaultPickSequence,
  expandFixture,
  formatLocationCode,
  nombrePieza,
  piezaAlDia,
  piezasDerivadas,
  type AcomodoBody,
  type DerivarPiezasResult,
  type AcomodoCarasBody,
  type CaraBody,
  type PiezaBody,
  type RacksDeCara,
  type CrearPiezaBody,
  type FixtureFace,
  type MiraHacia,
  type ActividadResponse,
  type CroquisResponse,
  type FixtureKind,
  type LocationZone,
  type MoverPiezaBody,
  type RetirarPiezaResult,
  type AltaDePiezaResult,
  type SimularAltaResult,
  type WarehouseFixture,
} from '@megadulces/contracts';
import { almacenDeUbicaciones, contextoDeAlcance } from './warehouse-locations-scope';
import { ARBITRO_CARA_POR_SLOT } from './warehouse-fixtures.arbitros';

// Los tipos del contrato HTTP viven en `contracts`, no acá: la pantalla los necesita y una app de
// Angular no puede importar del backend.

/** La ventana de [UB.CR.4]: 90 dias corridos, la misma que fija la vista. */
const DIAS_DE_ACTIVIDAD = 90;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const COLUMNAS = ['id', 'warehouse_id', 'zona', 'tipo', 'pasillo', 'racks', 'niveles', 'fila', 'columna', 'orden', 'label'] as const;


/**
 * `[UB.PL]` El croquis de una sucursal: las **piezas** (muebles) de un almacén y su lugar.
 *
 * Existe porque la captura masiva sólo sabía generar `pasillos × racks × niveles`, y todo lo que no
 * era un pasillo tenía que robarse una letra: medido el 2026-11-26, **60 de 315 ubicaciones de Padre
 * Hidalgo (19 %)** eran cabeceras dadas de alta como «pasillos D a H».
 *
 * ⭐ Crear una pieza **crea sus ubicaciones**; moverla **no toca ninguna**: el lugar en el croquis y
 * los códigos son cosas distintas, y por eso acomodar la tienda nunca puede romper una etiqueta.
 */
@Injectable()
export class WarehouseFixturesService {
  private readonly logger = new Logger(WarehouseFixturesService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  private zonaValida(z: unknown): LocationZone {
    if (z !== 'T' && z !== 'B') throw new BadRequestException('Elige la zona: T (tienda) o B (bodega).');
    return z;
  }

  /** El croquis de un almacén y una zona. Si nadie acomodó nada todavía, las piezas vienen sin lugar. */
  async croquis(warehouseIdRaw: string, zonaRaw: string): Promise<CroquisResponse> {
    this.tenantCtx.requireTenantId();
    const zona = this.zonaValida(zonaRaw);
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, String(warehouseIdRaw ?? '').toLowerCase(), false);
      const piezas = await trx('commercial.warehouse_fixtures')
        .where({ warehouse_id: wh.id, zona })
        .whereNull('deleted_at')
        .orderBy(['orden', 'fila', 'columna', 'pasillo'])
        .select(...COLUMNAS);
      // [UB.PL.13] El hueco se agrupa por LETRA, no solo se cuenta: «I, J y K» se puede verificar
      // mirando la tienda y «110» no.
      const huerfanas = (await trx('commercial.warehouse_bins')
        .where({ warehouse_id: wh.id, zona, familia: 'ubicacion' })
        .whereNull('fixture_id')
        .whereNot('estado', 'baja')
        .select('pasillo')
        .count({ n: '*' })
        .groupBy('pasillo')
        .orderBy('pasillo')) as Array<{ pasillo: string | null; n: string | number }>;
      return {
        warehouse: { id: wh.id, code: wh.code, name: wh.name },
        zona,
        piezas: piezas.map(aPieza),
        caras: (await this.leerCaras(trx, wh.id, zona)).map(aCara),
        sin_pieza: huerfanas.reduce((t, h) => t + (Number(h.n) || 0), 0),
        sin_pieza_letras: huerfanas.map((h) => h.pasillo).filter((p): p is string => !!p),
      };
    });
  }

  /**
   * `[UB.CR.4.2]` **Cuánto se trabaja cada mueble de una zona**, para que el croquis pinte el piso.
   *
   * ⭐ Va **aparte del croquis**, a propósito: el dibujo tiene que aparecer sin esperar a la venta.
   * Medido el 2026-12-08, la vista tarda **150 ms** para La Piedad Abastos (el filtro de almacén
   * entra por `ix_sales_daily_wh_date`), pero son 150 ms que el croquis no tiene por qué pagar
   * antes de dibujarse.
   *
   * ⛔ Devuelve **visitas**, no unidades. El porqué está en el contrato, y no es cosmético: la
   * venta de 90 días mezcla piezas, paquetes y kilos.
   */
  async actividad(warehouseIdRaw: string, zonaRaw: string): Promise<ActividadResponse> {
    this.tenantCtx.requireTenantId();
    const zona = this.zonaValida(zonaRaw);
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, String(warehouseIdRaw ?? '').toLowerCase(), false);
      const filas = (await trx('commercial.v_warehouse_fixture_activity')
        .where({ warehouse_id: wh.id, zona })
        .orderBy(['pasillo', 'rack'])
        .select(
          'mueble',
          'zona',
          'pasillo',
          'rack',
          'productos',
          'productos_compartidos',
          'productos_sin_venta_90d',
          'visitas_90d',
          'dias_con_venta_90d',
          'ultima_venta',
        )) as Array<Record<string, unknown>>;

      // [UB.CR.4.2] Los racks que el croquis dibuja y de los que NO se sabe nada: existen como
      // ubicacion y no tienen ningun producto ubicado. Cero visitas por desuso y cero visitas por
      // no haber medido son cosas distintas, y la pantalla las pinta distinto (ADR-056).
      const racksDibujados = (await trx('commercial.warehouse_bins')
        .where({ warehouse_id: wh.id, zona, familia: 'ubicacion' })
        .whereNot('estado', 'baja')
        .whereNotNull('pasillo')
        .whereNotNull('rack')
        .countDistinct({ n: trx.raw('(pasillo, rack)') })
        .first()) as { n?: string | number } | undefined;

      return {
        warehouse: { id: wh.id, code: wh.code, name: wh.name },
        zona,
        dias: DIAS_DE_ACTIVIDAD,
        muebles: filas.map((f) => ({
          mueble: String(f['mueble'] ?? ''),
          zona,
          pasillo: String(f['pasillo'] ?? ''),
          rack: Number(f['rack']) || 0,
          productos: Number(f['productos']) || 0,
          productos_compartidos: Number(f['productos_compartidos']) || 0,
          productos_sin_venta_90d: Number(f['productos_sin_venta_90d']) || 0,
          visitas_90d: Number(f['visitas_90d']) || 0,
          dias_con_venta_90d: Number(f['dias_con_venta_90d']) || 0,
          ultima_venta: f['ultima_venta'] ? String(f['ultima_venta']).slice(0, 10) : null,
        })),
        sin_medir: Math.max(0, (Number(racksDibujados?.n) || 0) - filas.length),
      };
    });
  }

  /**
   * `[UB.PL.2]` Deriva las piezas de un catálogo que ya existe y cuelga cada ubicación de la suya.
   * **No crea ni borra una sola ubicación** y no toca ninguna asignación: es lo que permite que
   * Padre Hidalgo quede configurado sin que nadie recapture sus 315 ubicaciones.
   *
   * Es idempotente: correrla dos veces deja lo mismo.
   */
  async derivar(warehouseIdRaw: string): Promise<DerivarPiezasResult> {
    this.tenantCtx.requireTenantId();
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, String(warehouseIdRaw ?? '').toLowerCase(), true);
      const ubicaciones = await trx('commercial.warehouse_bins')
        .where({ warehouse_id: wh.id })
        .select('id', 'zona', 'pasillo', 'rack', 'nivel', 'tipo', 'familia', 'fixture_id');
      const yaTenian = ubicaciones.filter((u: { fixture_id: string | null }) => u.fixture_id).length;
      const specs = piezasDerivadas(ubicaciones);
      const userId = this.tenantCtx.get()?.userId || null;

      let creadas = 0;
      let colgadas = 0;
      let actualizadas = 0;
      for (const s of specs) {
        const existente = await trx('commercial.warehouse_fixtures')
          .where({ warehouse_id: wh.id, zona: s.zona, pasillo: s.pasillo })
          .whereNull('deleted_at')
          .first('id', 'racks', 'niveles', 'tipo');
        let fixtureId = existente?.id as string | undefined;
        // [UB.PL.13] La pieza que YA existia se pone al dia con lo que la captura agrego despues.
        // Sin esto, derivar era idempotente de mas: creaba las que faltaban y dejaba a las viejas
        // describiendo una tienda vieja. Medido en Padre Hidalgo: el pasillo B decia 17 racks y sus
        // ubicaciones llegaban al 22, asi que los racks 18 a 22 no caian en ninguna cara.
        if (fixtureId) {
          const alDia = piezaAlDia({ racks: Number(existente.racks) || 0, niveles: Number(existente.niveles) || 0 }, s);
          if (alDia) {
            await trx('commercial.warehouse_fixtures')
              .where({ id: fixtureId })
              .update({ ...alDia, updated_by: userId, updated_at: trx.fn.now() });
            actualizadas++;
            this.logger.log(
              `[UB.PL.13] ${s.zona}${s.pasillo}: ${existente.racks}→${alDia.racks} rack(s), ${existente.niveles}→${alDia.niveles} nivel(es)`,
            );
          }
        }
        if (!fixtureId) {
          const [row] = await trx('commercial.warehouse_fixtures')
            .insert({
              tenant_id: trx.raw('public.current_tenant_id()'),
              warehouse_id: wh.id,
              zona: s.zona,
              tipo: s.tipo,
              pasillo: s.pasillo,
              racks: s.racks,
              niveles: s.niveles,
              created_by: userId,
              updated_by: userId,
            })
            .returning('id');
          fixtureId = row.id as string;
          creadas++;
        }
        // [UB.PL.11] Toda pieza viva tiene sus caras, tambien las que ya existian antes de la
        // migracion: se piden SIEMPRE, no solo al crearla, y el ON CONFLICT las hace idempotentes.
        // ⛔ [UB.PL.2] Pero las caras se piden con el tipo de la pieza que YA ESTA, no con el que la
        // derivacion supone: derivar supone `anaquel` para todo, y pedirle caras de anaquel a una
        // cabecera le metia una segunda cara por el slot 2, que el arbitro por slot no puede ver.
        await this.darleCaras(trx, { id: fixtureId, warehouse_id: wh.id, zona: s.zona, tipo: tipoDeLasCaras(existente?.tipo, s.tipo) });
        const n = await trx('commercial.warehouse_bins')
          .where({ warehouse_id: wh.id, zona: s.zona, pasillo: s.pasillo, familia: 'ubicacion' })
          .whereNull('fixture_id')
          .update({ fixture_id: fixtureId, updated_by: userId });
        colgadas += Number(n) || 0;
      }
      this.logger.log(
        `[UB.PL.2] ${wh.name}: ${creadas} pieza(s) derivada(s), ${colgadas} ubicación(es) colgada(s), ${yaTenian} ya tenían, ${actualizadas} puesta(s) al día`,
      );
      return { piezas: creadas, ubicaciones: colgadas, ya_tenian: yaTenian, actualizadas };
    });
  }

  /**
   * Crea una pieza **y las ubicaciones que le corresponden**. Reemplaza al rango cartesiano: lo que
   * antes era «pasillos A–H × racks × niveles» ahora es una pieza que sabe qué es y qué genera.
   *
   * `[UB.PL.20]` R6a (D-R6.1, firmada el 2026-12-21): es «Agregar mueble» del editor.
   *  - ⭐ **Repetirla no duplica** (ley 6): la pantalla manda `id`, una llave que genera al abrir la
   *    ventana. Se serializa por ella; si el mueble ya nació, se devuelve el mismo y no se crea nada.
   *  - La letra se normaliza (`b` es `B`) ANTES de compararla y de guardarla: antes se guardaba tal
   *    cual llegaba y los códigos salían con la mayúscula, así que el mueble y sus códigos no coincidían.
   *  - Una caja o un mostrador no piden letra, racks ni niveles: nacen con uno y uno, sin códigos.
   */
  async crear(body: CrearPiezaBody): Promise<AltaDePiezaResult> {
    this.tenantCtx.requireTenantId();
    const llave = body?.id == null || body.id === '' ? null : String(body.id).toLowerCase();
    if (llave !== null && !UUID.test(llave)) throw new BadRequestException('La llave del mueble no es válida: cierra la ventana y vuelve a abrirla.');
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, String(body?.warehouse_id ?? '').toLowerCase(), true);
      if (llave !== null) {
        // Dos peticiones con la misma llave se forman aquí: la segunda espera a que la primera termine y
        // entonces encuentra el mueble ya nacido.
        await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`ub-pl20:${llave}`]);
        const previo = await trx('commercial.warehouse_fixtures').where({ id: llave }).first(...COLUMNAS, 'deleted_at');
        if (previo) {
          if (previo.deleted_at || String(previo.warehouse_id) !== wh.id) {
            throw new ConflictException('Ese mueble ya no se puede dar de alta con esta ventana: ciérrala y vuelve a abrirla.');
          }
          // ⛔ La misma llave con OTRO mueble (la primera respuesta se perdió y la persona cambió la
          // letra o los racks) no se da por buena: se dice qué mueble quedó.
          const ya = aPieza(previo);
          if (!this.esElMismoMueble(ya, body)) {
            throw new ConflictException(`Ese mueble ya se agregó como ${nombrePieza(ya)}. Cierra la ventana y vuelve a abrirla para agregar otro.`);
          }
          return { ...ya, ubicaciones_nuevas: 0, ubicaciones_que_ya_existian: 0, repetida: true };
        }
      }

      const plan = await this.planDeAlta(trx, wh.id, body);
      if (!plan.ok) throw plan.choque ? new ConflictException(plan.motivo) : new BadRequestException(plan.motivo);

      const userId = this.tenantCtx.get()?.userId || null;
      const [row] = await trx('commercial.warehouse_fixtures')
        .insert({
          ...(llave !== null ? { id: llave } : {}),
          tenant_id: trx.raw('public.current_tenant_id()'),
          warehouse_id: wh.id,
          zona: plan.zona,
          tipo: body.tipo,
          pasillo: plan.pasillo,
          racks: plan.racks,
          niveles: plan.niveles,
          fila: body.fila ?? null,
          columna: body.columna ?? null,
          label: (body.label ?? '').trim() || null,
          created_by: userId,
          updated_by: userId,
        })
        .returning([...COLUMNAS])
        .catch((e: { code?: string }) => {
          // Los índices únicos de la base dicen lo mismo que `cabeEnElCroquis`: son la red por si
          // dos personas crean la misma pieza a la vez.
          if (e?.code === '23505') throw new ConflictException('Ese mueble ya existe en el croquis de este almacén.');
          throw e;
        });

      // Las ubicaciones de la pieza. Las que ya existan se dejan como están y se cuelgan de ella:
      // crear una pieza nunca pisa una ubicación que alguien ya usó.
      let nuevas = 0;
      let colgadas = 0;
      for (const { parte: p, code } of plan.codigos) {
        const ya = plan.existentes.get(code);
        if (ya) {
          await trx('commercial.warehouse_bins').where({ id: ya }).update({ fixture_id: row.id, updated_by: userId, updated_at: trx.fn.now() });
          colgadas++;
          continue;
        }
        await trx('commercial.warehouse_bins').insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          warehouse_id: wh.id,
          code,
          familia: 'ubicacion',
          zona: p.zona,
          pasillo: p.pasillo,
          rack: p.rack,
          nivel: p.nivel,
          tipo: tipoDeUso(body.tipo),
          fixture_id: row.id,
          pick_sequence: defaultPickSequence(p),
          created_by: userId,
          updated_by: userId,
        });
        nuevas++;
      }
      // [UB.PL.11] La pieza nace con sus caras, sin lugar: donde esta el mueble lo dice la tienda.
      await this.darleCaras(trx, aPieza(row));
      this.logger.log(`[UB.PL] ${nombrePieza(aPieza(row))} en ${wh.name}: ${nuevas} ubicación(es) nueva(s) y ${colgadas} que ya existían, de ${plan.codigos.length}`);
      return { ...aPieza(row), ubicaciones_nuevas: nuevas, ubicaciones_que_ya_existian: colgadas, repetida: false };
    });
  }

  /**
   * `[UB.PL.20]` Lo que pasaría al agregar un mueble, **sin escribir nada**: cuántos códigos son nuevos
   * y cuántos ya existían. Es la línea que la ventana muestra antes de guardar; usa el mismo plan que el
   * alta, así que no puede decir una cosa y el alta hacer otra.
   */
  async simularAlta(body: CrearPiezaBody): Promise<SimularAltaResult> {
    this.tenantCtx.requireTenantId();
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, String(body?.warehouse_id ?? '').toLowerCase(), true);
      const plan = await this.planDeAlta(trx, wh.id, body);
      if (!plan.ok) return { ok: false, motivo: plan.motivo, total: 0, nuevas: 0, ya_existian: 0, de_baja: 0, quedan_fuera: 0 };
      const ya = plan.existentes.size;
      // Las de esa letra que NO caen en los racks y niveles pedidos se quedan sin mueble: se dice cuántas.
      let quedanFuera = 0;
      if (plan.pasillo) {
        const [{ n }] = await trx('commercial.warehouse_bins')
          .where({ warehouse_id: wh.id, familia: 'ubicacion', zona: plan.zona, pasillo: plan.pasillo })
          .whereNull('fixture_id')
          .whereRaw('NOT (UPPER(code) = ANY(?))', [plan.codigos.map((c) => c.code)])
          .count<{ n: string }[]>('* as n');
        quedanFuera = Number(n) || 0;
      }
      return { ok: true, motivo: null, total: plan.codigos.length, nuevas: plan.codigos.length - ya, ya_existian: ya, de_baja: plan.deBaja, quedan_fuera: quedanFuera };
    });
  }

  /** La forma ya validada de un mueble nuevo y cuáles de sus códigos existen. No escribe nada. */
  private async planDeAlta(trx: Knex.Transaction, warehouseId: string, body: CrearPiezaBody) {
    const zona = this.zonaValida(body?.zona);
    const forma = FIXTURE_KINDS[body?.tipo];
    if (!forma) return { ok: false as const, choque: false, motivo: `No conozco un mueble de tipo «${String(body?.tipo)}».` };
    const letra = String(body?.pasillo ?? '').trim();
    const pasillo = forma.generaCodigos ? letra.toUpperCase() || null : letra || null;
    const racks = forma.generaCodigos ? body.racks : 1;
    const niveles = forma.generaCodigos ? body.niveles : 1;
    const expandido = expandFixture({ zona, tipo: body.tipo, pasillo, racks, niveles });
    if (!expandido.ok) return { ok: false as const, choque: false, motivo: expandido.motivo };

    const vivas: WarehouseFixture[] = (
      await trx('commercial.warehouse_fixtures').where({ warehouse_id: warehouseId }).whereNull('deleted_at').select(...COLUMNAS)
    ).map(aPieza);
    const cabe = cabeEnElCroquis({ zona, pasillo, fila: body.fila ?? null, columna: body.columna ?? null }, vivas);
    if (!cabe.ok) return { ok: false as const, choque: true, motivo: cabe.motivo };

    const codigos = expandido.partes.map((parte) => ({ parte, code: formatLocationCode(parte).toUpperCase() }));
    const existentes = new Map<string, string>();
    let deBaja = 0;
    if (codigos.length) {
      const filas: Array<{ id: string; code: string; active: boolean }> = await trx('commercial.warehouse_bins')
        .where({ warehouse_id: warehouseId })
        .whereRaw('UPPER(code) = ANY(?)', [codigos.map((c) => c.code)])
        .select('id', trx.raw('UPPER(code) AS code'), 'active');
      for (const f of filas) existentes.set(String(f.code), String(f.id));
      deBaja = filas.filter((f) => f.active === false).length;
    }
    return { ok: true as const, zona, pasillo, racks: Number(racks), niveles: Number(niveles), codigos, existentes, deBaja };
  }

  /** Si el mueble que ya nació con esta llave es el que ahora se pide (mismo tipo, letra, racks, niveles y nombre). */
  private esElMismoMueble(ya: WarehouseFixture, body: CrearPiezaBody): boolean {
    const forma = FIXTURE_KINDS[body?.tipo];
    if (!forma || ya.tipo !== body.tipo || ya.zona !== body?.zona) return false;
    if (!forma.generaCodigos) return (ya.label ?? '') === String(body.label ?? '').trim();
    return ya.pasillo === String(body.pasillo ?? '').trim().toUpperCase() && ya.racks === Number(body.racks) && ya.niveles === Number(body.niveles);
  }

  /**
   * `[UB.PL.20]` R6a — **Retira un mueble del croquis** (D-R6.2, firmada el 2026-12-21). Es lo que llama
   * «Retirar del croquis» del panel del mueble, que existía en la pantalla desde `[UB.CR.3.19]` sin ruta
   * en el servidor.
   *
   *  - ⛔ **Se niega** si alguna de sus ubicaciones tiene producto asignado (`bin_assignments` viva) o
   *    existencia (`stock_lot_locations` con cantidad), y dice cuántas y cuáles. No toca nada.
   *  - Si se puede: el mueble y sus caras se retiran (`deleted_at`, quién), **no se borran**. Sus
   *    ubicaciones se quedan con su código y su etiqueta, sin mueble, y vuelven a salir en «Recoger las
   *    que faltan».
   *  - Todo o nada, y sin carrera: se bloquean el mueble y sus ubicaciones antes de mirar si tienen
   *    producto. Una asignación nueva en una de ellas (su llave foránea pide la fila) espera a que esto
   *    termine, así que no se cuela entre la revisión y el retiro.
   */
  async retirar(id: string): Promise<RetirarPiezaResult> {
    this.tenantCtx.requireTenantId();
    const llave = String(id ?? '').toLowerCase();
    if (!UUID.test(llave)) throw new NotFoundException('Ese mueble no existe.');
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const { pieza, caras } = await this.piezaYsusCaras(trx, llave, ctx);
      const sigue = await trx('commercial.warehouse_fixtures').where({ id: pieza.id }).whereNull('deleted_at').forUpdate().first('id');
      if (!sigue) throw new NotFoundException('Ese mueble ya se retiró.');
      const ubicaciones: Array<{ id: string; code: string; active: boolean }> = await trx('commercial.warehouse_bins')
        .where({ fixture_id: pieza.id })
        .forUpdate()
        .select('id', 'code', 'active');

      if (ubicaciones.length) {
        const { rows } = await trx.raw(
          `SELECT b.code
             FROM commercial.warehouse_bins b
            WHERE b.id = ANY(?::uuid[])
              AND (EXISTS (SELECT 1 FROM commercial.bin_assignments a WHERE a.bin_id = b.id AND a.deleted_at IS NULL)
                OR EXISTS (SELECT 1 FROM commercial.stock_lot_locations s WHERE s.bin_id = b.id AND s.quantity > 0))
            ORDER BY b.code`,
          [ubicaciones.map((u) => u.id)],
        );
        const ocupadas = (rows as Array<{ code: string }>).map((r) => r.code);
        if (ocupadas.length) {
          const muestra = ocupadas.slice(0, 5).join(', ') + (ocupadas.length > 5 ? '…' : '');
          throw new ConflictException(
            `${nombrePieza(pieza)} no se puede retirar: ${ocupadas.length === 1 ? '1 de sus ubicaciones tiene' : ocupadas.length + ' de sus ubicaciones tienen'} producto asignado o existencia (${muestra}). Quita o mueve ese producto primero.`,
          );
        }
      }

      const userId = this.tenantCtx.get()?.userId || null;
      const ahora = trx.fn.now();
      await trx('commercial.warehouse_bins').where({ fixture_id: pieza.id }).update({ fixture_id: null, updated_by: userId, updated_at: ahora });
      await trx('commercial.warehouse_fixture_faces').where({ fixture_id: pieza.id }).whereNull('deleted_at').update({ deleted_at: ahora, deleted_by: userId });
      await trx('commercial.warehouse_fixtures').where({ id: pieza.id }).update({ deleted_at: ahora, deleted_by: userId, updated_at: ahora, updated_by: userId });

      const activas = ubicaciones.filter((u) => u.active !== false).length;
      const resultado: RetirarPiezaResult = {
        id: pieza.id,
        nombre: nombrePieza(pieza),
        caras: caras.length,
        ubicaciones_de_baja: ubicaciones.length - activas,
        ubicaciones_sin_mueble: activas,
      };
      this.logger.log(`[UB.PL.20] ${resultado.nombre} se retiró con ${resultado.caras} cara(s); ${activas} ubicación(es) quedan sin mueble`);
      return resultado;
    });
  }

  /**
   * Mueve o renombra una pieza. ⭐ **No toca una sola ubicación**: acomodar la tienda en el croquis
   * no puede cambiar un código ni invalidar una etiqueta impresa.
   */
  async mover(id: string, body: MoverPiezaBody): Promise<WarehouseFixture> {
    this.tenantCtx.requireTenantId();
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const pieza = await trx('commercial.warehouse_fixtures').where({ id }).whereNull('deleted_at').first(...COLUMNAS);
      if (!pieza) throw new NotFoundException('Esa pieza no existe.');
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, String(pieza.warehouse_id).toLowerCase(), true);
      const existentes: WarehouseFixture[] = (
        await trx('commercial.warehouse_fixtures').where({ warehouse_id: wh.id }).whereNull('deleted_at').select(...COLUMNAS)
      ).map(aPieza);
      const cabe = cabeEnElCroquis(
        { id, zona: pieza.zona, pasillo: pieza.pasillo, fila: body.fila ?? null, columna: body.columna ?? null },
        existentes,
      );
      if (!cabe.ok) throw new ConflictException(cabe.motivo);

      const [row] = await trx('commercial.warehouse_fixtures')
        .where({ id })
        .update({
          fila: body.fila ?? null,
          columna: body.columna ?? null,
          ...(body.label === undefined ? {} : { label: (body.label ?? '').trim() || null }),
          updated_at: trx.fn.now(),
          updated_by: this.tenantCtx.get()?.userId || null,
        })
        .returning([...COLUMNAS]);
      return aPieza(row);
    });
  }

  // ── `[UB.PL.11]` Las caras: lo que de verdad se acomoda ──────────────────────────────────────

  /** Las caras de un almacén y zona. Vive aparte porque la usan `croquis` y `acomodo`. */
  private leerCaras(trx: Knex.Transaction, warehouseId: string, zona: LocationZone) {
    return trx('commercial.warehouse_fixture_faces')
      .where({ warehouse_id: warehouseId, zona })
      .whereNull('deleted_at')
      .orderBy(['fila', 'columna', 'mira'])
      .select(...COLUMNAS_CARA);
  }

  /**
   * `[UB.PL.11]` Le da a una pieza las caras que le tocan por su tipo (dos si es anaquel de
   * pasillo, una si no), **sin lugar**: dónde está cada mueble sólo lo sabe quien mira la tienda.
   * Idempotente — `ON CONFLICT DO NOTHING` sobre el índice de «una cara por pieza».
   */
  private async darleCaras(trx: Knex.Transaction, pieza: Pick<WarehouseFixture, 'id' | 'warehouse_id' | 'zona' | 'tipo'>): Promise<void> {
    const filas = carasPorOmision(pieza.tipo).map((modo, i) => ({
      tenant_id: trx.raw('public.current_tenant_id()'),
      fixture_id: pieza.id,
      warehouse_id: pieza.warehouse_id,
      zona: pieza.zona,
      slot: i + 1,
      racks_modo: modo,
    }));
    if (!filas.length) return;
    // ⛔ [UB.PL.14] El predicado va DENTRO del ON CONFLICT, y no es un adorno: `commercial_faces_
    // slot_unico` es un indice PARCIAL (`WHERE deleted_at IS NULL`), y Postgres solo lo acepta como
    // arbitro si la clausula repite el MISMO predicado. Sin el, cada alta de pieza moria con
    // «there is no unique or exclusion constraint matching the ON CONFLICT specification» -- un 500
    // que estuvo vivo en prod desde [UB.PL.12] y que nadie vio porque el boton que lo dispara
    // estaba escondido. Lo destapo [UB.PL.13], que volvio a hacerlo apretable.
    await trx('commercial.warehouse_fixture_faces').insert(filas).onConflict(trx.raw(ARBITRO_CARA_POR_SLOT)).ignore();
  }

  /**
   * `[UB.PL.11]` **Soltar una cara en una celda de la planta.** Un gesto, una petición: el lugar
   * nuevo lo calcula `acomodarCara` del contrato y acá se valida contra lo que hay en la base.
   *
   * ⭐ No hace falta escribir en dos pasadas como `[UB.PL.8]`: el índice único incluye `mira`, y un
   * gesto mueve **una sola cara** a una celda que la validación ya comprobó libre de ese lado.
   *
   * ⭐ No toca ninguna ubicación ni ningún código: acomodar la tienda no puede invalidar una
   * etiqueta ya pegada.
   */
  async acomodoDeCaras(body: AcomodoCarasBody): Promise<{ movidas: number; caras: FixtureFace[] }> {
    this.tenantCtx.requireTenantId();
    const zona = this.zonaValida(body?.zona);
    const gesto = body?.gesto;
    if (!gesto?.id) throw new BadRequestException('Falta decir qué cara se mueve.');

    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, String(body.warehouse_id ?? '').toLowerCase(), true);
      const caras: FixtureFace[] = (await this.leerCaras(trx, wh.id, zona)).map(aCara);
      // ⭐ El control de pertenencia: la cara tiene que ser de ESTE almacén y ESTA zona. Se mide
      // contra lo que la base devolvió, no contra lo que mandó la pantalla.
      if (!caras.some((c) => c.id === gesto.id)) throw new NotFoundException('Esa cara no es de este croquis.');

      const r = acomodarCara(caras, gesto);
      if (!r.ok) throw new ConflictException(r.motivo);

      const usuario = this.tenantCtx.get()?.userId || null;
      for (const c of r.cambios) {
        await trx('commercial.warehouse_fixture_faces')
          .where({ id: c.id })
          .update({ fila: c.fila, columna: c.columna, mira: c.mira, updated_at: trx.fn.now(), updated_by: usuario });
      }
      const despues: FixtureFace[] = (await this.leerCaras(trx, wh.id, zona)).map(aCara);
      if (r.cambios.length) this.logger.log(`[UB.PL.11] croquis de ${wh.code}/${zona}: 1 cara acomodada`);
      return { movidas: r.cambios.length, caras: despues };
    });
  }

  // ── `[UB.PL.26]` R2: el plano libre en cuadros ──────────────────────────────────────────────

  /**
   * Las caras de un almacén y zona **bloqueadas** hasta el fin de la transacción, con los racks de
   * su pieza. ⭐ El bloqueo es lo que hace que dos personas acomodando a la vez no se pisen: la
   * segunda espera y revisa el plano ya con lo que dejó la primera, en vez de validar contra una
   * foto vieja y escribir encima.
   */
  private async planoBloqueado(trx: Knex.Transaction, warehouseId: string, zona: LocationZone) {
    const caras: FixtureFace[] = (
      await trx('commercial.warehouse_fixture_faces')
        .where({ warehouse_id: warehouseId, zona })
        .whereNull('deleted_at')
        .orderBy(['fila', 'columna', 'mira', 'id'])
        .forUpdate()
        .select(...COLUMNAS_CARA)
    ).map(aCara);
    const piezas = await trx('commercial.warehouse_fixtures').where({ warehouse_id: warehouseId, zona }).whereNull('deleted_at').select('id', 'racks');
    return { caras, racks: racksPorPieza(piezas.map((p) => ({ id: String(p.id), racks: Number(p.racks) }))) };
  }

  /**
   * Escribe el lugar nuevo de varias caras **en dos pasadas**: primero las levanta del plano y luego
   * las suelta. Al mover un mueble partido, el primer cuadro de un tramo cae donde estaba el del
   * otro, y en una sola pasada el índice «una cara por lado en cada lugar» lo vería como un choque
   * que sólo existe a medio camino.
   */
  private async escribirLugares(trx: Knex.Transaction, cambios: readonly { id: string; fila: number | null; columna: number | null; mira: MiraHacia | null }[]) {
    if (!cambios.length) return;
    const usuario = this.tenantCtx.get()?.userId || null;
    await trx('commercial.warehouse_fixture_faces')
      .whereIn('id', cambios.map((c) => c.id))
      .update({ fila: null, columna: null, mira: null });
    for (const c of cambios) {
      if (c.fila == null) {
        await trx('commercial.warehouse_fixture_faces').where({ id: c.id }).update({ updated_at: trx.fn.now(), updated_by: usuario });
        continue;
      }
      await trx('commercial.warehouse_fixture_faces')
        .where({ id: c.id })
        .update({ fila: c.fila, columna: c.columna, mira: c.mira, updated_at: trx.fn.now(), updated_by: usuario });
    }
  }

  /**
   * `[UB.PL.26]` **Soltar en el plano**: una cara, el mueble entero o un mueble girado, en un solo
   * gesto y todo o nada. El plano se revisa con lo que hay en la base, bloqueado, no con lo que
   * mandó la pantalla. No toca ninguna ubicación ni ningún código.
   */
  async acomodoEnElPlano(body: AcomodoPlanoBody): Promise<PlanoResponse> {
    this.tenantCtx.requireTenantId();
    const zona = this.zonaValida(body?.zona);
    const gestos = Array.isArray(body?.gestos) ? body.gestos : [];
    if (!gestos.length) throw new BadRequestException('Falta decir qué caras se mueven.');
    if (gestos.length > GESTOS_POR_ACOMODO_MAX) {
      throw new BadRequestException(`Un movimiento lleva hasta ${GESTOS_POR_ACOMODO_MAX} caras.`);
    }
    const limpios: SoltarCara[] = gestos.map((g) => ({
      id: String(g?.id ?? ''),
      fila: g?.fila == null ? null : Number(g.fila),
      columna: g?.columna == null ? null : Number(g.columna),
      mira: (g?.mira ?? null) as MiraHacia | null,
    }));

    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const wh = await almacenDeUbicaciones(trx, this.scope, ctx, String(body.warehouse_id ?? '').toLowerCase(), true);
      const { caras, racks } = await this.planoBloqueado(trx, wh.id, zona);
      // ⭐ La pertenencia se mide contra lo que devolvió la base: cada cara tiene que ser de ESTE
      // almacén y ESTA zona, aunque la pantalla mande otra cosa.
      if (limpios.some((g) => !caras.some((c) => c.id === g.id))) throw new NotFoundException('Esa cara no es de este croquis.');

      const r = acomodarEnElPlano(caras, racks, limpios);
      if (!r.ok) throw new ConflictException(r.motivo);
      await this.escribirLugares(trx, r.cambios);
      if (r.cambios.length) this.logger.log(`[UB.PL.26] plano de ${wh.code}/${zona}: ${r.cambios.length} cara(s) movida(s)`);
      return { movidas: r.cambios.length, caras: (await this.leerCaras(trx, wh.id, zona)).map(aCara) };
    });
  }

  /**
   * `[UB.PL.26]` **Partir un pasillo**: la cara se corta en `en_rack`, y de ahí en adelante pasa a ser
   * una cara nueva del mismo mueble, en los cuadros donde ya estaban esos racks. No crea ni borra
   * ubicaciones: los códigos de los racks son los mismos, sólo cambia qué cara los lleva.
   */
  async partirCaraEnElPlano(id: string, body: PartirCaraBody): Promise<PlanoResponse> {
    this.tenantCtx.requireTenantId();
    const enRack = Number(body?.en_rack);
    if (!Number.isInteger(enRack) || enRack < 1) throw new BadRequestException('Di en qué rack se parte.');
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const fila = await trx('commercial.warehouse_fixture_faces').where({ id }).whereNull('deleted_at').first('fixture_id');
      if (!fila) throw new NotFoundException('Esa cara no existe.');
      const { pieza, wh } = await this.piezaYsusCaras(trx, String(fila.fixture_id), ctx);
      const { caras, racks } = await this.planoBloqueado(trx, wh.id, pieza.zona);
      const cara = caras.find((c) => c.id === id);
      if (!cara) throw new NotFoundException('Esa cara no existe.');
      const hermanas = caras.filter((c) => c.fixture_id === pieza.id);
      if (hermanas.length >= CARAS_POR_MUEBLE_MAX) throw new ConflictException(`Un mueble admite hasta ${CARAS_POR_MUEBLE_MAX} caras.`);

      const p = partirCara(cara, pieza.racks, enRack);
      if (!p.ok) throw new ConflictException(p.motivo);
      const coherentes = carasCoherentes(
        [...hermanas.filter((c) => c.id !== id), { id, ...p.queda }, { id: 'nueva', ...p.nueva }],
        pieza.racks,
        CARAS_POR_MUEBLE_MAX,
      );
      if (!coherentes.ok) throw new ConflictException(coherentes.motivo);

      const usados = new Set(hermanas.map((c) => c.slot));
      const slot = Array.from({ length: CARAS_POR_MUEBLE_MAX }, (_, i) => i + 1).find((s) => !usados.has(s)) as number;
      const usuario = this.tenantCtx.get()?.userId || null;
      await trx('commercial.warehouse_fixture_faces')
        .where({ id })
        .update({ ...p.queda, updated_at: trx.fn.now(), updated_by: usuario });
      const [nueva] = await trx('commercial.warehouse_fixture_faces')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          fixture_id: pieza.id,
          warehouse_id: pieza.warehouse_id,
          zona: pieza.zona,
          slot,
          racks_modo: p.nueva.racks_modo,
          rack_desde: p.nueva.rack_desde,
          rack_hasta: p.nueva.rack_hasta,
          fila: p.nueva.fila,
          columna: p.nueva.columna,
          mira: p.nueva.mira,
          created_by: usuario,
          updated_by: usuario,
        })
        .returning('id');

      // El plano se revisa DESPUÉS de escribir, con las dos caras como quedaron: partir no mueve nada,
      // así que esto no debería fallar nunca — y si falla, la transacción se deshace entera.
      const despues: CaraDelPlano[] = [
        ...caras.map((c) => (c.id === id ? { ...c, ...p.queda } : c)),
        { id: String(nueva.id), fixture_id: pieza.id, ...p.nueva },
      ];
      const revision = revisarPlano(despues, racks, new Set([id, String(nueva.id)]));
      if (!revision.ok) throw new ConflictException(revision.motivo);

      this.logger.log(`[UB.PL.26] ${nombrePieza(pieza)} partido en el rack ${enRack}`);
      return { movidas: 2, caras: (await this.leerCaras(trx, wh.id, pieza.zona)).map(aCara) };
    });
  }

  /**
   * `[UB.PL.26]` **Unir dos tramos** del mismo mueble. Se queda la cara del tramo que empieza antes,
   * en su lugar, y la otra se RETIRA (`deleted_at`), no se borra. Si al crecer el tramo ya no cabe
   * donde está, no se une: primero se acercan.
   */
  async unirCarasEnElPlano(body: UnirCarasBody): Promise<PlanoResponse> {
    this.tenantCtx.requireTenantId();
    const a = String(body?.cara_a ?? '');
    const b = String(body?.cara_b ?? '');
    if (!a || !b) throw new BadRequestException('Di qué dos tramos se unen.');
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const filas = await trx('commercial.warehouse_fixture_faces').whereIn('id', [a, b]).whereNull('deleted_at').select('id', 'fixture_id');
      if (filas.length !== 2 || a === b) throw new NotFoundException('Esos dos tramos no existen.');
      if (String(filas[0].fixture_id) !== String(filas[1].fixture_id)) throw new ConflictException('Sólo se unen tramos del mismo mueble.');
      const { pieza, wh } = await this.piezaYsusCaras(trx, String(filas[0].fixture_id), ctx);
      const { caras, racks } = await this.planoBloqueado(trx, wh.id, pieza.zona);
      const ca = caras.find((c) => c.id === a);
      const cb = caras.find((c) => c.id === b);
      if (!ca || !cb) throw new NotFoundException('Esos dos tramos no existen.');

      const u = unirCaras(ca, cb, pieza.racks);
      if (!u.ok) throw new ConflictException(u.motivo);
      const despues: CaraDelPlano[] = caras.filter((c) => c.id !== u.retira).map((c) => (c.id === u.queda ? { ...c, ...u.racks } : c));
      const revision = revisarPlano(despues, racks, new Set([u.queda]));
      if (!revision.ok) throw new ConflictException(`Juntos ya no caben donde está el primero: acércalos antes de unirlos. ${revision.motivo}`);

      const usuario = this.tenantCtx.get()?.userId || null;
      await trx('commercial.warehouse_fixture_faces').where({ id: u.retira }).update({ deleted_at: trx.fn.now(), deleted_by: usuario });
      await trx('commercial.warehouse_fixture_faces').where({ id: u.queda }).update({ ...u.racks, updated_at: trx.fn.now(), updated_by: usuario });

      this.logger.log(`[UB.PL.26] ${nombrePieza(pieza)}: dos tramos unidos`);
      return { movidas: 2, caras: (await this.leerCaras(trx, wh.id, pieza.zona)).map(aCara) };
    });
  }


  // ── `[UB.PL.12]` La cara y la pieza se configuran desde la pantalla ──────────────────────────

  /** Las caras vivas de una pieza, con su almacén verificado contra el alcance de quien pide. */
  private async piezaYsusCaras(trx: Knex.Transaction, fixtureId: string, ctx: Awaited<ReturnType<typeof contextoDeAlcance>>) {
    const pieza = await trx('commercial.warehouse_fixtures').where({ id: fixtureId }).whereNull('deleted_at').first(...COLUMNAS);
    if (!pieza) throw new NotFoundException('Esa pieza no existe.');
    const wh = await almacenDeUbicaciones(trx, this.scope, ctx, String(pieza.warehouse_id).toLowerCase(), true);
    const caras: FixtureFace[] = (
      await trx('commercial.warehouse_fixture_faces').where({ fixture_id: fixtureId }).whereNull('deleted_at').select(...COLUMNAS_CARA)
    ).map(aCara);
    return { pieza: aPieza(pieza), caras, wh };
  }

  /**
   * `[UB.PL.12]` **Agrega una cara a un mueble.** Hasta cuatro: una isla se ve por los cuatro
   * costados. Nace sin lugar — ponerla en la planta es otro acto.
   */
  async agregarCara(body: CaraBody): Promise<FixtureFace[]> {
    this.tenantCtx.requireTenantId();
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const { pieza, caras } = await this.piezaYsusCaras(trx, String(body?.fixture_id ?? ''), ctx);
      const nueva = this.caraValida(body, pieza, caras, null);
      const usados = new Set(caras.map((c) => c.slot));
      // `[UB.PL.26]` Un pasillo partido en tramos lleva más de cuatro caras.
      const slot = Array.from({ length: CARAS_POR_MUEBLE_MAX }, (_, i) => i + 1).find((s) => !usados.has(s));
      if (!slot) throw new ConflictException(`Un mueble admite hasta ${CARAS_POR_MUEBLE_MAX} caras.`);
      await trx('commercial.warehouse_fixture_faces').insert({
        tenant_id: trx.raw('public.current_tenant_id()'),
        fixture_id: pieza.id,
        warehouse_id: pieza.warehouse_id,
        zona: pieza.zona,
        slot,
        ...nueva,
        created_by: this.tenantCtx.get()?.userId || null,
        updated_by: this.tenantCtx.get()?.userId || null,
      });
      return (await trx('commercial.warehouse_fixture_faces').where({ fixture_id: pieza.id }).whereNull('deleted_at').select(...COLUMNAS_CARA)).map(aCara);
    });
  }

  /** `[UB.PL.12]` Cambia qué racks lleva una cara, o cómo se llama. No la mueve de lugar. */
  async cambiarCara(id: string, body: CaraBody): Promise<FixtureFace[]> {
    this.tenantCtx.requireTenantId();
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const cara = await trx('commercial.warehouse_fixture_faces').where({ id }).whereNull('deleted_at').first('fixture_id');
      if (!cara) throw new NotFoundException('Esa cara no existe.');
      const { pieza, caras } = await this.piezaYsusCaras(trx, String(cara.fixture_id), ctx);
      const cambios = this.caraValida(body, pieza, caras, id);
      await trx('commercial.warehouse_fixture_faces').where({ id }).update({
        ...cambios,
        updated_at: trx.fn.now(),
        updated_by: this.tenantCtx.get()?.userId || null,
      });
      return (await trx('commercial.warehouse_fixture_faces').where({ fixture_id: pieza.id }).whereNull('deleted_at').select(...COLUMNAS_CARA)).map(aCara);
    });
  }

  /**
   * `[UB.PL.12]` Quita una cara del mueble. ⭐ Se RETIRA (`deleted_at`), no se borra: su lugar en
   * la planta es trabajo de alguien y conviene poder saber que existió.
   */
  async quitarCara(id: string): Promise<FixtureFace[]> {
    this.tenantCtx.requireTenantId();
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const cara = await trx('commercial.warehouse_fixture_faces').where({ id }).whereNull('deleted_at').first('fixture_id');
      if (!cara) throw new NotFoundException('Esa cara no existe.');
      const { pieza, caras } = await this.piezaYsusCaras(trx, String(cara.fixture_id), ctx);
      if (caras.length <= 1) throw new ConflictException('Un mueble necesita al menos una cara: si sobra el mueble entero, quítalo del croquis.');
      await trx('commercial.warehouse_fixture_faces').where({ id }).update({
        deleted_at: trx.fn.now(),
        deleted_by: this.tenantCtx.get()?.userId || null,
      });
      return (await trx('commercial.warehouse_fixture_faces').where({ fixture_id: pieza.id }).whereNull('deleted_at').select(...COLUMNAS_CARA)).map(aCara);
    });
  }

  /**
   * `[UB.PL.12]` Renombra una pieza o le cambia el tipo, los racks o los niveles.
   *
   * ⛔ **NO crea ni borra ubicaciones.** Subir los racks de 17 a 20 dice cómo es el mueble; dar de
   * alta los códigos que faltan sigue siendo la captura, que es donde se ve cuántos se crean.
   */
  async editarPieza(id: string, body: PiezaBody): Promise<WarehouseFixture> {
    this.tenantCtx.requireTenantId();
    const ctx = await contextoDeAlcance(this.scope, 'warehouse/locations');
    return this.tk.run(async (trx) => {
      const { pieza, caras } = await this.piezaYsusCaras(trx, id, ctx);
      const tipo = body.tipo === undefined ? pieza.tipo : body.tipo;
      if (!FIXTURE_KINDS[tipo]) throw new BadRequestException('Ese tipo de mueble no existe.');
      const racks = body.racks === undefined ? pieza.racks : Number(body.racks);
      const niveles = body.niveles === undefined ? pieza.niveles : Number(body.niveles);
      const forma = FIXTURE_KINDS[tipo];
      if (!(Number.isInteger(racks) && racks >= 0 && racks <= forma.racksMax)) {
        throw new BadRequestException(`${forma.label}: de 0 a ${forma.racksMax} racks.`);
      }
      if (!(Number.isInteger(niveles) && niveles >= 0 && niveles <= forma.nivelesMax)) {
        throw new BadRequestException(`${forma.label}: de 0 a ${forma.nivelesMax} niveles.`);
      }
      // ⭐ El control que importa: bajar los racks puede dejar dos caras pisándose, porque los
      // tramos se recortan. Se mide contra los racks NUEVOS, no contra los que tenía.
      const coherentes = carasCoherentes(caras, racks, CARAS_POR_MUEBLE_MAX);
      if (!coherentes.ok) throw new ConflictException(coherentes.motivo);

      const [row] = await trx('commercial.warehouse_fixtures').where({ id }).update({
        tipo,
        racks,
        niveles,
        ...(body.label === undefined ? {} : { label: (body.label ?? '').trim() || null }),
        updated_at: trx.fn.now(),
        updated_by: this.tenantCtx.get()?.userId || null,
      }).returning([...COLUMNAS]);
      this.logger.log(`[UB.PL.12] ${nombrePieza(aPieza(row))}: tipo ${tipo}, ${racks} rack(s), ${niveles} nivel(es)`);
      return aPieza(row);
    });
  }

  /** Lo que se puede escribir de una cara, ya validado contra su pieza y sus hermanas. */
  private caraValida(body: CaraBody, pieza: WarehouseFixture, caras: FixtureFace[], excepto: string | null) {
    const modo = body?.racks_modo;
    if (!RACKS_DE_CARA.some((m) => m.modo === modo)) throw new BadRequestException('Falta decir qué racks lleva esta cara.');
    // `[UB.PL.26]` Un tramo de nones o de pares («los nones del 1 al 9») lleva sus dos extremos; sin
    // ellos sigue siendo la corrida entera, como siempre. `todos` y `ninguno` nunca los llevan.
    const conTramo = modo === 'rango' || ((modo === 'nones' || modo === 'pares') && body.rack_desde != null && body.rack_hasta != null);
    const desde = conTramo ? Number(body.rack_desde) : null;
    const hasta = conTramo ? Number(body.rack_hasta) : null;
    if (conTramo) {
      if (!Number.isInteger(desde) || !Number.isInteger(hasta) || (desde as number) < 1 || (hasta as number) < (desde as number)) {
        throw new BadRequestException('Un tramo va de un rack a otro, y el primero no puede pasar al segundo.');
      }
    }
    const propuesta = { id: excepto ?? 'nueva', racks_modo: modo, rack_desde: desde, rack_hasta: hasta };
    const juntas = [...caras.filter((c) => c.id !== excepto), propuesta];
    const coherentes = carasCoherentes(juntas, pieza.racks, CARAS_POR_MUEBLE_MAX);
    if (!coherentes.ok) throw new ConflictException(coherentes.motivo);
    return {
      racks_modo: modo,
      rack_desde: desde,
      rack_hasta: hasta,
      ...(body.label === undefined ? {} : { label: (body.label ?? '').trim() || null }),
    };
  }

}

const COLUMNAS_CARA = ['id', 'fixture_id', 'slot', 'racks_modo', 'rack_desde', 'rack_hasta', 'label', 'fila', 'columna', 'mira'] as const;

function aCara(r: Record<string, unknown>): FixtureFace {
  return {
    id: String(r.id),
    fixture_id: String(r.fixture_id),
    slot: Number(r.slot) || 1,
    racks_modo: (r.racks_modo as RacksDeCara) ?? 'todos',
    rack_desde: r.rack_desde == null ? null : Number(r.rack_desde),
    rack_hasta: r.rack_hasta == null ? null : Number(r.rack_hasta),
    label: (r.label as string | null) ?? null,
    fila: r.fila == null ? null : Number(r.fila),
    columna: r.columna == null ? null : Number(r.columna),
    mira: (r.mira as MiraHacia | null) ?? null,
  };
}

function aPieza(r: Record<string, unknown>): WarehouseFixture {
  return {
    id: String(r.id),
    warehouse_id: String(r.warehouse_id),
    zona: r.zona as LocationZone,
    tipo: r.tipo as FixtureKind,
    pasillo: (r.pasillo as string | null) ?? null,
    racks: Number(r.racks) || 0,
    niveles: Number(r.niveles) || 0,
    fila: r.fila == null ? null : Number(r.fila),
    columna: r.columna == null ? null : Number(r.columna),
    orden: r.orden == null ? null : Number(r.orden),
    label: (r.label as string | null) ?? null,
  };
}

/**
 * Del tipo de MUEBLE al tipo de USO que lleva cada ubicación que genera. Es la traducción inversa de
 * `tipoDePieza`: una cabecera produce ubicaciones de `tienda_cabecera`, que es lo que ya usaba Padre
 * Hidalgo antes de que existiera la pieza.
 */
function tipoDeUso(tipo: FixtureKind): string | null {
  if (tipo === 'cabecera') return 'tienda_cabecera';
  if (tipo === 'anaquel') return 'tienda_piso';
  return null;
}
