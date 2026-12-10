/**
 * ⭐⭐ `[ICR.Z1.6]` + `[ICR.Z1.5]` + `[ICR.UI.1]` + `[ICR.UI.3]` — **La compuerta del cuadre a cero,
 * en el sistema.**
 *
 * El primitivo (`compuerta.ts`) contesta «¿qué falta para poder aplicar el cero?»; este servicio lo
 * conecta: lo evalúa EN EL SERVIDOR y en el momento (nunca con una lectura que mandó la pantalla),
 * registra las piezas que antes salían NO MEDIDAS (recuentos, revisiones de sobrante, fuera de
 * recorrido, muestra por zona) y firma el acta de cobertura.
 *
 * ── Quién ─────────────────────────────────────────────────────────────────────────────────────
 * Todo es del **supervisor del folio** (`inventory_count_assignments.assignment_role = 'supervisor'`),
 * además de la llave `SUPERVISAR` que pide el controlador: la compuerta habla del folio que esa
 * persona supervisa, y el acta la firma una persona con nombre, con SU sesión (`ICR.UI.1`). Un folio
 * sin supervisor asignado no tiene quién firme: se dice (403 con su código), no se abre a cualquiera.
 *
 * ── Ciega ─────────────────────────────────────────────────────────────────────────────────────
 * Ninguna respuesta lleva la foto ni lo contado (G1 del §17: el supervisor no ve el teórico ni las
 * diferencias). Las listas dicen qué producto, dónde buscarlo y quién NO debe recontarlo.
 */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  evaluarCompuerta,
  type CondicionEvaluada,
  type EntradaCompuerta,
  type Pendiente,
  type ProductoDeLaFoto,
  type ResultadoCompuerta,
  type TipoFueraDeRecorrido,
} from './compuerta';
import { cteCapturasVivas, leerCompuertaConDetalle, MUESTRA_MAX_FALLAS, MUESTRA_RENGLONES, resultadoDeMuestra } from './compuerta.sql';
import { zonaDelSupervisorSql } from '../supervisor/zona-del-supervisor';
import { negarEn1313 } from '../trece-mas-trece/no-aplica-al-13';
import { SQL_LISTAS_SEGUIMIENTO } from '../seguimiento/seguimiento';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Códigos estables de error (la pantalla los distingue sin leer el texto). */
export const CODIGOS_COMPUERTA = {
  noEresSupervisor: 'NO_ERES_SUPERVISOR_DEL_FOLIO',
  noVerde: 'COMPUERTA_NO_VERDE',
  yaLoConto: 'RECONTADOR_YA_LO_CONTO',
  sinMigracion: 'COMPUERTA_SIN_MIGRACION',
  actaSinFirmar: 'ACTA_DE_COBERTURA_SIN_FIRMAR',
} as const;

export type ListaDeRecuento = 'pasan_a_cero' | 'falto_en_una_ubicacion' | 'negativo_sin_contar' | 'sobrante';
export type ResultadoDeRecuento = 'encontrado' | 'no_esta';
export type DireccionDeMuestra = 'anaquel_a_captura' | 'captura_a_anaquel';

const LISTAS: readonly ListaDeRecuento[] = ['pasan_a_cero', 'falto_en_una_ubicacion', 'negativo_sin_contar', 'sobrante'];
const RESULTADOS: readonly ResultadoDeRecuento[] = ['encontrado', 'no_esta'];
const TIPOS_FUERA: readonly TipoFueraDeRecorrido[] = ['transito', 'camionetas', 'terceros'];

/** Un renglón pendiente, con lo que hace falta para ACTUAR sobre él. ⛔ Sin cantidades. */
export interface PendienteDelSupervisor extends Pendiente {
  /** El renglón del folio (para registrar el recuento). */
  item_id?: string;
  /** Dónde buscarlo: sus ubicaciones conocidas, en orden de recorrido. */
  donde_buscar?: { ubicacion_id: string; codigo: string }[];
  /** Quiénes lo contaron (capturaron o recorrieron su anaquel): NO deben recontarlo. */
  no_debe_recontar?: string[];
  /** Las zonas del mapa a las que toca este renglón (la pantalla filtra por la zona del supervisor). Vacío = sin ubicación conocida. */
  zonas?: string[];
}

/** Qué ve quien pide la compuerta. `zonas: null` = todas. */
export interface AlcanceDelSupervisor {
  rol: 'capitan' | 'supervisor';
  zonas: string[] | null;
  aviso: string | null;
}

export interface CondicionDelSupervisor extends Omit<CondicionEvaluada, 'faltan'> {
  faltan: { total: number; mostrados: number; items: PendienteDelSupervisor[] };
}

export interface RecuentoRegistrado {
  id: string;
  item_id: string;
  producto: string;
  lista: ListaDeRecuento;
  ubicacion: string | null;
  resultado: ResultadoDeRecuento;
  recontado_por: string;
  registrado_por: string | null;
  en: string;
  /** `false` = lo hizo alguien que sí contó ese producto: la compuerta NO lo cuenta. */
  valido: boolean;
}

export interface FirmaDelActa {
  /** La vuelta en que se firmó. */
  vuelta: number;
  firmado_por: string;
  firmado_en: string;
  leida_en: string;
}

/** Lo que devuelve `GET counts/:id/gate`. */
export interface CompuertaDelFolio {
  folio: { id: string; folio: string; tipo: string; status: string } | null;
  leida_en: string | null;
  puede_aplicar_cero: boolean;
  veredicto: ResultadoCompuerta['veredicto'];
  frescura: ResultadoCompuerta['frescura'];
  bloqueos: string[];
  condiciones: CondicionDelSupervisor[];
  /** `[ICR.Z1.25]` Lo informativo que no se cumplió: no frena la firma; queda escrito en el acta. */
  pendientes_informativos: string[];
  /** Las piezas que dependen de una migración o de otra columna y no se pudieron leer. */
  no_medido: string[];
  recuentos: RecuentoRegistrado[];
  fuera_de_recorrido: { tipo: TipoFueraDeRecorrido; declarado_por: string; en: string; nota: string; evidencia: string[] }[];
  muestras: { zona: string; ronda: number; revisadas: number; fallas: number; resultado: 'aprobada' | 'fallo' | 'pendiente'; de: number }[];
  /** Quién pide y qué zonas ve (el capitán, todas). */
  alcance: AlcanceDelSupervisor;
  /** Las ubicaciones del mapa con su zona: la pantalla filtra el tablero de anaqueles por zona. */
  mapa: { id: string; codigo: string; zona: string }[];
  /** `null` = todavía no se firma. `firmas` = todas, la más nueva primero. */
  acta: { firmada: boolean; firmas: FirmaDelActa[] } | { firmada: false; no_medido: string };
}

/** Lo que devuelve la firma del acta. */
export interface FirmaDeActaRespuesta {
  ok: true;
  firmado_por: string;
  firmado_en: string;
  compuerta: CompuertaDelFolio;
  /** La vuelta cuya acta se firmó. */
  vuelta: number;
  /**
   * ⭐ `[ICR.Z1.26]` ¿Era la ÚLTIMA vuelta de un folio de cuadre a cero (la 2 en doble ciego, la 1 si
   * no)? Entonces el controlador, en la misma acción, pasa el folio a revisión y compara los conteos.
   */
  es_ultima_vuelta: boolean;
  /** `[ICR.Z1.26]` Lo llena el controlador: `true` si el folio quedó en revisión con esta firma. */
  avanzo_a_revision?: boolean;
  /** `[ICR.Z1.26]` Estado del folio después de firmar (`review` si avanzó). */
  status?: string;
  /** `[ICR.Z1.26]` Si era la última vuelta y NO avanzó: por qué (la firma queda hecha igual). */
  motivo_sin_avanzar?: string | null;
}

export interface RegistrarRecuentoDto {
  item_id: string;
  /** El rack donde se recontó; `null`/ausente = se buscó en toda la tienda. */
  ubicacion_id?: string | null;
  lista: ListaDeRecuento;
  resultado: ResultadoDeRecuento;
  /** Quien FUE a recontar. Ausente = quien registra. */
  recontado_por?: string | null;
  nota?: string | null;
}

export interface DeclararFueraDto {
  tipo: TipoFueraDeRecorrido;
  nota: string;
  evidencia?: string[];
}

/** Un renglón de la muestra propuesta. ⛔ Ciega: no dice si se capturó ni cuánto. */
export interface RenglonDeMuestra {
  direccion: DireccionDeMuestra;
  elegido: 'azar' | 'dirigida';
  ubicacion_id: string;
  ubicacion: string;
  item_id: string;
  producto: string;
  sku: string | null;
  /** Lo que la persona contestó: «¿está en el anaquel?». `null` = sin contestar. */
  en_anaquel: boolean | null;
}

export interface MuestraPropuesta {
  zona: string;
  ronda: number;
  /** El resultado de la ronda anterior si falló (la zona se recontó y se vuelve a muestrear). */
  ronda_anterior_fallo: boolean;
  renglones: RenglonDeMuestra[];
  revisadas: number;
  fallas: number;
  resultado: 'aprobada' | 'fallo' | 'pendiente';
  de: number;
  max_fallas: number;
  /** Por qué la muestra trae menos de 20 (la zona no tiene tantas capturas o asignaciones). */
  nota: string | null;
}

export interface GuardarMuestraDto {
  zona: string;
  ronda: number;
  renglones: { direccion: DireccionDeMuestra; elegido: 'azar' | 'dirigida'; ubicacion_id: string; item_id: string; en_anaquel: boolean }[];
}

interface FolioDeLaCompuertaSrv {
  id: string;
  folio: string;
  type: string;
  status: string;
  current_pass: number | null;
  blind_double_count?: boolean | null;
  /** `[ICR.13+13.O5]` El método del folio; `null` si la base todavía no tiene la columna. */
  method?: string | null;
}

interface FilaVueltaAnaquel {
  pass: number;
  status: string;
  taken_at: Date | string | null;
  finished_at: Date | string | null;
  released_at: Date | string | null;
  release_reason: string | null;
  tiene: string | null;
  cerro: string | null;
  closed_empty: boolean | null;
  closed_empty_at: Date | string | null;
  vacio_por: string | null;
  pasaron: string[] | null;
}

/** Un producto capturado en un anaquel. `cantidades: null` = la vuelta sigue abierta (ciega). */
export interface ProductoEnAnaquel {
  item_id: string;
  producto: string;
  sku: string | null;
  /** Las unidades en que se capturó («CJA», «PZA»). */
  unidades: string[];
  /** Sólo con la vuelta CERRADA: lo capturado por unidad, sin convertir. */
  cantidades: { cantidad: number; unidad: string }[] | null;
  por: string[];
}

export interface VueltaDelAnaquel {
  vuelta: number;
  estado: 'sin_fila' | 'libre' | 'tomada' | 'cerrada' | 'vacio_confirmado';
  /** `true` = vuelta abierta: no se muestran cantidades. */
  ciega: boolean;
  tiene: string | null;
  tomada_en: string | null;
  cerrada_en: string | null;
  cerro: string | null;
  vacio: { por: string | null; en: string } | null;
  liberada: { en: string; motivo: string | null } | null;
  pasaron: string[];
  capturas: number;
  ultima_captura: string | null;
  capturados: ProductoEnAnaquel[];
  /** Lo que el mapa pone en este anaquel y nadie capturó AQUÍ en esta vuelta. */
  sin_capturar: { item_id: string; producto: string; sku: string | null; presentacion: string | null }[];
}

export interface DetalleDeAnaquel {
  folio: string;
  anaquel: { id: string | null; codigo: string; zona: string | null };
  vueltas: VueltaDelAnaquel[];
  /** `false` = el montón sin rack: no hay mapa contra qué decir «sin capturar». */
  mapa_medido: boolean;
  /** `false` = la cola no registra «cerrado vacío» (falta la columna). */
  vacio_medido: boolean;
}

/** Las zonas de los supervisores de un folio. `medido: false` = falta la tabla (migración). */
export interface ZonasDelFolio {
  medido: boolean;
  zonas_del_mapa: string[];
  supervisores: { user_id: string; nombre: string; zonas: string[] }[];
}

interface FilaFirma {
  pass: number;
  firmado_por: string;
  signed_at: Date | string;
  read_at: Date | string;
}

const iso = (v: Date | string | null | undefined): string => (v == null ? '' : v instanceof Date ? v.toISOString() : String(v));

async function hayColumna(t: Knex, rel: string, col: string): Promise<boolean> {
  const { rows } = (await t.raw(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass(?) AND attname = ? AND NOT attisdropped) AS ok`,
    [rel, col],
  )) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

async function existe(t: Knex, rel: string): Promise<boolean> {
  const { rows } = (await t.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [rel])) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

/** Barajado estable (mulberry32 sobre un hash): la muestra no cambia al recargar la pantalla. */
function semilla(texto: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function barajar<T>(xs: T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Mitad al azar y mitad dirigida (`[ICR.Z1.5]`): la dirigida es lo de MÁS valor (la clase A del
 * plan, [A9]); la de azar sale del resto. Si no alcanza, se toma lo que hay y se dice.
 */
export function elegirMuestra<T extends { llave: string; valor: number | null }>(
  candidatos: readonly T[],
  cuantos: number,
  rnd: () => number,
): { azar: T[]; dirigida: T[] } {
  const mitad = Math.ceil(cuantos / 2);
  const porValor = [...candidatos].sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1) || a.llave.localeCompare(b.llave));
  const dirigida = porValor.filter((c) => c.valor != null).slice(0, mitad);
  const tomadas = new Set(dirigida.map((d) => d.llave));
  const azar = barajar(
    candidatos.filter((c) => !tomadas.has(c.llave)),
    rnd,
  ).slice(0, cuantos - dirigida.length);
  return { azar, dirigida };
}

@Injectable()
export class InventoryGateService {
  private readonly logger = new Logger(InventoryGateService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private userId(): string {
    const uid = this.tenantCtx.get()?.userId;
    if (!uid) throw new ForbiddenException('Sesión sin usuario: la compuerta habla de una persona.');
    return uid;
  }

  /** El folio, o 404. Con `paraEscribir`, bloqueado (`FOR UPDATE`). */
  private async folio(trx: Knex.Transaction, countId: string, paraEscribir = false): Promise<FolioDeLaCompuertaSrv> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    // `[ICR.13+13.O5]` El método se lee por `to_jsonb` para no exigir la columna: sin la migración del 13+13 sale NULL.
    const q = trx('commercial.inventory_counts')
      .where({ id: countId })
      .first('id', 'folio', 'type', 'status', 'current_pass', 'blind_double_count', trx.raw("to_jsonb(inventory_counts.*)->>'method' AS method"));
    const f = (await (paraEscribir ? q.forUpdate() : q)) as FolioDeLaCompuertaSrv | undefined;
    if (!f) throw new NotFoundException('Folio no encontrado');
    return f;
  }

  /**
   * ⛔ Sólo el supervisor ASIGNADO al folio, o su capitán (`inventory_counts.captain_user_id`,
   * `[ICR.Z0]`). El capitán ve todas las zonas; el supervisor, las suyas
   * (`inventory_count_supervisor_zones`) y, si no tiene ninguna, todas con el aviso dicho.
   */
  private async exigirSupervisorDelFolio(trx: Knex.Transaction, countId: string, uid: string): Promise<AlcanceDelSupervisor> {
    const conCapitan = await hayColumna(trx, 'commercial.inventory_counts', 'captain_user_id');
    if (conCapitan) {
      const c = (await trx('commercial.inventory_counts').where({ id: countId }).first('captain_user_id')) as { captain_user_id: string | null } | undefined;
      if (c?.captain_user_id === uid) return { rol: 'capitan', zonas: null, aviso: null };
    }
    const filas = (await trx('commercial.inventory_count_assignments')
      .where({ count_id: countId, assignment_role: 'supervisor' })
      .select('user_id')) as { user_id: string }[];
    if (filas.some((f) => f.user_id === uid)) {
      if (!(await existe(trx, 'commercial.inventory_count_supervisor_zones')))
        return { rol: 'supervisor', zonas: null, aviso: 'Sin zona asignada (falta la migración de zonas): ves todo el folio.' };
      const zonas = ((await trx('commercial.inventory_count_supervisor_zones').where({ count_id: countId, user_id: uid }).pluck('zona')) as string[]).sort();
      return zonas.length
        ? { rol: 'supervisor', zonas, aviso: null }
        : { rol: 'supervisor', zonas: null, aviso: 'Sin zona asignada: ves todo el folio. El capitán la asigna en «Asignar».' };
    }
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: CODIGOS_COMPUERTA.noEresSupervisor,
      message: filas.length
        ? 'No eres supervisor de este folio: la compuerta y el acta son de quien lo supervisa.'
        : 'Este folio no tiene supervisor asignado. Asígnalo en «Equipo» para ver la compuerta y firmar el acta.',
    });
  }

  private async nombres(trx: Knex.Transaction, ids: Iterable<string>): Promise<Map<string, string>> {
    const lista = [...new Set(ids)].filter((x) => UUID.test(x));
    if (!lista.length) return new Map();
    const filas = (await trx('identity.users').whereIn('id', lista).select('id', 'nombre', 'username')) as {
      id: string;
      nombre: string | null;
      username: string | null;
    }[];
    return new Map(filas.map((f) => [f.id, f.nombre || f.username || f.id]));
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET counts/:id/gate
  // ═════════════════════════════════════════════════════════════════════════════════════════

  async gate(countId: string, limite = 25): Promise<CompuertaDelFolio> {
    const uid = this.userId();
    const lim = Number.isFinite(limite) ? Math.min(Math.max(Math.floor(limite), 1), 2000) : 25;
    return this.tk.run(async (trx) => {
      await this.folio(trx, countId);
      const alcance = await this.exigirSupervisorDelFolio(trx, countId, uid);
      return { ...(await this.armar(trx, countId, lim)), alcance };
    });
  }

  /** Lee, evalúa con la hora de AHORA y enriquece. Lo usan `gate` y `sign` (misma definición). */
  private async armar(trx: Knex.Transaction, countId: string, limite: number): Promise<Omit<CompuertaDelFolio, 'alcance'>> {
    const detalle = await leerCompuertaConDetalle(trx, countId);
    const e = detalle.entrada;
    const r = evaluarCompuerta(e, { ahora: new Date(), limite });

    const porProducto = new Map<string, ProductoDeLaFoto>();
    for (const p of detalle.productos.values()) porProducto.set(p.product_id, p);
    const gente = new Set<string>();
    for (const p of detalle.productos.values()) for (const q of p.contaron) gente.add(q);

    const recuentos = await this.recuentosRegistrados(trx, countId, detalle.productos);
    for (const x of recuentos) gente.add(x.recontado_por);
    const nombres = await this.nombres(trx, gente);
    const nombre = (id: string): string => nombres.get(id) ?? id;

    const zonaDe = new Map<string, string>();
    if (e.mapa.medido) for (const u of e.mapa.datos.ubicaciones) zonaDe.set(u.id, u.zona ?? '-');
    const condiciones: CondicionDelSupervisor[] = r.condiciones.map((c) => ({
      ...c,
      faltan: {
        ...c.faltan,
        items: c.faltan.items.map((it): PendienteDelSupervisor => {
          const p = it.product_id ? porProducto.get(it.product_id) : undefined;
          if (!p) {
            // Condición 1 (ubicación) y 5 (zona): su zona sale de la ubicación o es la clave misma.
            if (it.ubicacion_id) return { ...it, zonas: [zonaDe.get(it.ubicacion_id) ?? '-'] };
            if (c.clave === 'muestra_por_zona') return { ...it, zonas: [it.clave] };
            return it;
          }
          const donde =
            it.lista === 'falto_en_una_ubicacion' && it.ubicacion_id
              ? p.ubicaciones.filter((u) => u.ubicacion_id === it.ubicacion_id)
              : p.ubicaciones;
          return {
            ...it,
            item_id: p.item_id,
            donde_buscar: donde.map((u) => ({ ubicacion_id: u.ubicacion_id, codigo: u.codigo })),
            zonas: [...new Set(donde.map((u) => zonaDe.get(u.ubicacion_id) ?? '-'))].sort(),
            no_debe_recontar: p.contaron.map(nombre).sort((a, b) => a.localeCompare(b, 'es')),
          };
        }),
      },
    }));

    const noMedido: string[] = [];
    for (const [k, m] of [
      ['recuentos', e.recuentos],
      ['revisiones de sobrante', e.revisiones_de_sobrante],
      ['fuera de recorrido', e.fuera_de_recorrido],
      ['muestra por zona', e.muestra_por_zona],
    ] as const) {
      if (!m.medido) noMedido.push(`${k}: ${m.motivo}`);
    }
    if (e.mapa.medido && !(await this.hayColumnaVacia(trx))) {
      noMedido.push('«cerrada vacía a propósito»: la cola todavía no la registra (falta la columna closed_empty)');
    }

    return {
      folio: e.folio ? { id: e.folio.id, folio: e.folio.folio, tipo: e.folio.tipo, status: e.folio.status } : null,
      leida_en: e.lectura.leida_en,
      puede_aplicar_cero: r.puede_aplicar_cero,
      veredicto: r.veredicto,
      frescura: r.frescura,
      bloqueos: r.bloqueos,
      condiciones,
      pendientes_informativos: r.pendientes_informativos,
      no_medido: noMedido,
      recuentos: recuentos.map((x) => ({ ...x, recontado_por: nombre(x.recontado_por) })),
      fuera_de_recorrido: e.fuera_de_recorrido.medido ? e.fuera_de_recorrido.datos : [],
      muestras: await this.muestrasPorZona(trx, countId),
      acta: await this.acta(trx, countId),
      mapa: e.mapa.medido ? e.mapa.datos.ubicaciones.map((u) => ({ id: u.id, codigo: u.codigo, zona: u.zona ?? '-' })) : [],
    };
  }

  private async hayColumnaVacia(trx: Knex.Transaction): Promise<boolean> {
    const { rows } = (await trx.raw(
      `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_rack_state') AND attname = 'closed_empty' AND NOT attisdropped) AS ok`,
    )) as { rows: { ok: boolean }[] };
    return !!rows[0]?.ok;
  }

  private async recuentosRegistrados(
    trx: Knex.Transaction,
    countId: string,
    productos: Map<string, ProductoDeLaFoto>,
  ): Promise<RecuentoRegistrado[]> {
    if (!(await existe(trx, 'commercial.inventory_count_recounts'))) return [];
    const { rows } = (await trx.raw(
      `SELECT r.id::text AS id, r.item_id::text AS item_id, r.list AS lista, r.result AS resultado,
              r.recounted_by::text AS recontado_por, r.recounted_at AS en,
              COALESCE(p.nombre, p.sku, i.product_sku, i.id::text) AS producto,
              b.code AS ubicacion,
              COALESCE(cu.nombre, cu.username) AS registrado_por
         FROM commercial.inventory_count_recounts r
         JOIN commercial.inventory_count_items i ON i.id = r.item_id
         LEFT JOIN catalog.products p ON p.id = i.product_id
         LEFT JOIN commercial.v_warehouse_racks b ON b.id = r.bin_id
         LEFT JOIN identity.users cu ON cu.id = r.created_by
        WHERE r.count_id = ? AND r.list NOT IN (${SQL_LISTAS_SEGUIMIENTO})
        ORDER BY r.recounted_at DESC`,
      [countId],
    )) as {
      rows: {
        id: string;
        item_id: string;
        lista: ListaDeRecuento;
        resultado: ResultadoDeRecuento;
        recontado_por: string;
        en: Date | string;
        producto: string;
        ubicacion: string | null;
        registrado_por: string | null;
      }[];
    };
    return rows.map((x) => ({
      ...x,
      en: iso(x.en),
      // La compuerta lo vuelve a validar; acá sólo se DICE para que la pantalla no lo pinte como hecho.
      valido: !(productos.get(x.item_id)?.contaron ?? []).includes(x.recontado_por),
    }));
  }

  private async muestrasPorZona(trx: Knex.Transaction, countId: string): Promise<CompuertaDelFolio['muestras']> {
    if (!(await existe(trx, 'commercial.inventory_count_samples'))) return [];
    const { rows } = (await trx.raw(
      `WITH ult AS (
         SELECT zona, max(sample_round)::int AS ronda FROM commercial.inventory_count_samples WHERE count_id = ? GROUP BY zona
       )
       SELECT s.zona, ult.ronda, count(*)::int AS revisadas, count(*) FILTER (WHERE NOT s.matches)::int AS fallas,
              max(s.sample_size)::int AS de
         FROM commercial.inventory_count_samples s
         JOIN ult ON ult.zona = s.zona AND ult.ronda = s.sample_round
        WHERE s.count_id = ?
        GROUP BY s.zona, ult.ronda
        ORDER BY s.zona`,
      [countId, countId],
    )) as { rows: { zona: string; ronda: number; revisadas: number; fallas: number; de: number }[] };
    return rows.map((x) => ({ ...x, resultado: resultadoDeMuestra(x.revisadas, x.fallas, x.de) }));
  }

  private async acta(trx: Knex.Transaction, countId: string): Promise<CompuertaDelFolio['acta']> {
    if (!(await existe(trx, 'commercial.inventory_count_coverage_acts'))) {
      return { firmada: false, no_medido: 'la tabla del acta no existe todavía (falta la migración 20261202000427)' };
    }
    const filas = (await trx('commercial.inventory_count_coverage_acts as g')
      .leftJoin('identity.users as u', 'u.id', 'g.signed_by')
      .where('g.count_id', countId)
      .orderBy('g.signed_at', 'desc')
      .select('g.pass', trx.raw(`COALESCE(u.nombre, u.username, g.signed_by::text) AS firmado_por`), 'g.signed_at', 'g.read_at')) as FilaFirma[];
    return {
      firmada: filas.length > 0,
      firmas: filas.map((f) => ({ vuelta: Number(f.pass) || 1, firmado_por: f.firmado_por, firmado_en: iso(f.signed_at), leida_en: iso(f.read_at) })),
    };
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // POST counts/:id/gate/sign — el acta de cobertura
  // ═════════════════════════════════════════════════════════════════════════════════════════

  /**
   * ⛔⛔ `[ICR.UI.3]` La compuerta se recalcula AQUÍ, con el folio bloqueado, en el instante de
   * firmar: lo que la pantalla tenía no cuenta. Roja, vieja o fallida → 409 con la compuerta tal
   * como está, y no se escribe nada. `[ICR.UI.1]` Firma quien trae la sesión, con su id.
   */
  async sign(countId: string): Promise<FirmaDeActaRespuesta> {
    const uid = this.userId();
    return this.tk.run(async (trx) => {
      const f = await this.folio(trx, countId, true);
      await this.exigirSupervisorDelFolio(trx, countId, uid);
      // ⛔ `[ICR.13+13.O5]` (D1) El acta de un 13+13 es la de sus cinco condiciones, no ésta.
      negarEn1313(f, 'firmar el acta de cobertura');
      if (f.status !== 'counting')
        throw new ConflictException(`El folio está en '${f.status}': el acta de cobertura se firma mientras se cuenta.`);
      if (!(await existe(trx, 'commercial.inventory_count_coverage_acts')))
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: CODIGOS_COMPUERTA.sinMigracion,
          message: 'No se puede firmar: falta la migración del acta (20261202000427).',
        });
      const alcance = await this.exigirSupervisorDelFolio(trx, countId, uid);
      const c = { ...(await this.armar(trx, countId, 25)), alcance };
      if (!c.puede_aplicar_cero) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: CODIGOS_COMPUERTA.noVerde,
          message: `No se puede firmar el acta: ${c.veredicto.texto}`,
          compuerta: c,
        });
      }
      const [fila] = (await trx('commercial.inventory_count_coverage_acts')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          count_id: countId,
          pass: Number(f.current_pass) || 1,
          signed_by: uid,
          read_at: c.leida_en,
          gate: JSON.stringify({ veredicto: c.veredicto, frescura: c.frescura, firmado_con_pendientes: c.pendientes_informativos, condiciones: c.condiciones.map(({ faltan, ...resto }) => ({ ...resto, faltan_total: faltan.total })) }),
          created_by: uid,
          updated_by: uid,
        })
        .returning(['signed_at'])) as { signed_at: Date | string }[];
      const nombre = (await this.nombres(trx, [uid])).get(uid) ?? uid;
      this.logger.log(`[ICR.UI.1] folio ${f.folio}: acta de cobertura firmada por ${nombre}`);
      const vuelta = Number(f.current_pass) || 1;
      // `[ICR.Z1.26]` La vuelta 1 de un doble ciego NO es la última: después viene «Empezar el 2.º conteo».
      const esUltimaVuelta = f.type === 'full' && !(vuelta === 1 && f.blind_double_count === true);
      return { ok: true as const, firmado_por: nombre, firmado_en: iso(fila?.signed_at), compuerta: { ...c, acta: await this.acta(trx, countId) }, vuelta, es_ultima_vuelta: esUltimaVuelta };
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // POST counts/:id/gate/recounts — quién recontó qué y con qué resultado
  // ═════════════════════════════════════════════════════════════════════════════════════════

  async registrarRecuento(countId: string, dto: RegistrarRecuentoDto): Promise<{ ok: true; id: string }> {
    const uid = this.userId();
    if (!dto || !UUID.test(String(dto.item_id ?? ''))) throw new BadRequestException('item_id inválido');
    if (!LISTAS.includes(dto.lista)) throw new BadRequestException(`lista inválida (${LISTAS.join(', ')})`);
    if (!RESULTADOS.includes(dto.resultado)) throw new BadRequestException('resultado inválido (encontrado, no_esta)');
    const ubic = dto.ubicacion_id ?? null;
    if (ubic !== null && !UUID.test(ubic)) throw new BadRequestException('ubicacion_id inválido');
    if (dto.lista === 'falto_en_una_ubicacion' && ubic === null)
      throw new BadRequestException('«Faltó en una de sus ubicaciones» se recuenta EN esa ubicación: falta ubicacion_id.');
    const recontador = dto.recontado_por ?? uid;
    if (!UUID.test(recontador)) throw new BadRequestException('recontado_por inválido');
    const nota = dto.nota == null ? null : String(dto.nota).trim().slice(0, 500) || null;

    return this.tk.run(async (trx) => {
      const f = await this.folio(trx, countId);
      await this.exigirSupervisorDelFolio(trx, countId, uid);
      // ⛔ `[ICR.13+13.O5]` (D1, S2) «Sí está» no guarda cantidad: en un 13+13 el recuento va por su cola, a ciegas y con número.
      negarEn1313(f, 'registrar un recuento «Sí está / No está»');
      if (f.status !== 'counting') throw new ConflictException(`El folio está en '${f.status}': los recuentos se registran mientras se cuenta.`);
      if (!(await existe(trx, 'commercial.inventory_count_recounts')))
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_COMPUERTA.sinMigracion, message: 'Falta la migración de recuentos (20261202000427).' });

      const persona = (await trx('identity.users').where({ id: recontador, activo: true }).whereNull('deleted_at').first('id', 'nombre', 'username')) as
        | { id: string; nombre: string | null; username: string | null }
        | undefined;
      if (!persona) throw new BadRequestException('Quien recontó no es una cuenta de persona activa.');

      const detalle = await leerCompuertaConDetalle(trx, countId);
      if (!detalle.entrada.lectura.ok) throw new ConflictException(`No se pudo leer el folio: ${detalle.entrada.lectura.error}`);
      const p = detalle.productos.get(dto.item_id);
      if (!p) throw new BadRequestException('Ese renglón no es de este folio.');
      if (ubic !== null) {
        const mapa = detalle.entrada.mapa;
        if (!mapa.medido || !mapa.datos.ubicaciones.some((u) => u.id === ubic))
          throw new BadRequestException('Esa ubicación no es del mapa de este almacén.');
      }
      // ⛔ Persona distinta de quien lo contó (la compuerta lo revalida; acá se dice a tiempo).
      if (p.contaron.includes(recontador)) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: CODIGOS_COMPUERTA.yaLoConto,
          message: `${persona.nombre || persona.username} ya contó este producto (o recorrió su anaquel): que lo recuente otra persona.`,
        });
      }
      const [fila] = (await trx('commercial.inventory_count_recounts')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          count_id: countId,
          item_id: dto.item_id,
          product_id: p.product_id.startsWith('item:') ? null : p.product_id,
          bin_id: ubic,
          list: dto.lista,
          result: dto.resultado,
          recounted_by: recontador,
          note: nota,
          created_by: uid,
          updated_by: uid,
        })
        .returning(['id'])) as { id: string }[];
      return { ok: true as const, id: String(fila?.id) };
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // POST counts/:id/gate/out-of-route
  // ═════════════════════════════════════════════════════════════════════════════════════════

  async declararFuera(countId: string, dto: DeclararFueraDto): Promise<{ ok: true }> {
    const uid = this.userId();
    if (!dto || !TIPOS_FUERA.includes(dto.tipo)) throw new BadRequestException(`tipo inválido (${TIPOS_FUERA.join(', ')})`);
    const nota = String(dto.nota ?? '').trim();
    if (nota.length < 3) throw new BadRequestException('Escribe qué hay (o «no hay»): la nota es obligatoria.');
    const evidencia = (Array.isArray(dto.evidencia) ? dto.evidencia : [])
      .map((x) => String(x).trim())
      .filter(Boolean)
      .slice(0, 50);
    return this.tk.run(async (trx) => {
      const f = await this.folio(trx, countId);
      await this.exigirSupervisorDelFolio(trx, countId, uid);
      negarEn1313(f, 'declarar «fuera de recorrido»'); // `[ICR.13+13.O5]` (D1)
      if (f.status !== 'counting') throw new ConflictException(`El folio está en '${f.status}': ya no se declara.`);
      if (!(await existe(trx, 'commercial.inventory_count_out_of_route')))
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_COMPUERTA.sinMigracion, message: 'Falta la migración (20261202000427).' });
      await trx.raw(
        `INSERT INTO commercial.inventory_count_out_of_route
           (tenant_id, count_id, kind, note, evidence, declared_by, declared_at, created_by, updated_by)
         VALUES (public.current_tenant_id(), ?, ?, ?, ?::text[], ?, now(), ?, ?)
         ON CONFLICT (tenant_id, count_id, kind)
         DO UPDATE SET note = EXCLUDED.note, evidence = EXCLUDED.evidence, declared_by = EXCLUDED.declared_by,
                       declared_at = now(), updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [countId, dto.tipo, nota, evidencia, uid, uid, uid],
      );
      return { ok: true as const };
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET/POST counts/:id/gate/sample — [ICR.Z1.5] la muestra en dos sentidos por zona
  // ═════════════════════════════════════════════════════════════════════════════════════════

  /**
   * Arma la muestra de una zona: 10 «de la captura al anaquel» (algo que se capturó en esa zona) y
   * 10 «del anaquel a la captura» (algo que el mapa pone en un anaquel de esa zona), cada mitad
   * con la mitad dirigida a lo de más valor. ⛔ CIEGA: la persona sólo contesta «¿está en el
   * anaquel?»; si coincide o no lo calcula el servidor contra lo capturado. Estable al recargar.
   */
  async proponerMuestra(countId: string, zona: string): Promise<MuestraPropuesta> {
    const uid = this.userId();
    const z = String(zona ?? '').trim();
    if (!z || z.length > 8) throw new BadRequestException('zona inválida');
    return this.tk.run(async (trx) => {
      await this.folio(trx, countId);
      await this.exigirSupervisorDelFolio(trx, countId, uid);
      if (!(await existe(trx, 'commercial.inventory_count_samples')))
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_COMPUERTA.sinMigracion, message: 'Falta la migración de la muestra (20261202000427).' });
      return this.muestra(trx, countId, z);
    });
  }

  private async muestra(trx: Knex.Transaction, countId: string, zona: string): Promise<MuestraPropuesta> {
    const detalle = await leerCompuertaConDetalle(trx, countId);
    const e: EntradaCompuerta = detalle.entrada;
    if (!e.lectura.ok || !e.mapa.medido) throw new ConflictException('No se pudo leer el mapa del folio.');
    const racks = e.mapa.datos.ubicaciones.filter((u) => (u.zona ?? '-') === zona);
    if (!racks.length) throw new BadRequestException(`La zona «${zona}» no tiene ubicaciones en el mapa.`);
    const codigo = new Map(racks.map((r) => [r.id, r.codigo]));

    const { rows: rondas } = (await trx.raw(
      `SELECT sample_round::int AS ronda, count(*)::int AS revisadas, count(*) FILTER (WHERE NOT matches)::int AS fallas,
              max(sample_size)::int AS de
         FROM commercial.inventory_count_samples WHERE count_id = ? AND zona = ?
        GROUP BY sample_round ORDER BY sample_round DESC LIMIT 1`,
      [countId, zona],
    )) as { rows: { ronda: number; revisadas: number; fallas: number; de: number }[] };
    const ult = rondas[0];
    const fallo = ult ? resultadoDeMuestra(ult.revisadas, ult.fallas, ult.de) === 'fallo' : false;
    const ronda = ult ? (fallo ? ult.ronda + 1 : ult.ronda) : 1;

    // Lo capturado en la zona: lo VIVO por (renglón, rack), con el pliegue de [ICR.Z1.14].
    const { rows: capturas } = (await trx.raw(
      `WITH ${await cteCapturasVivas(trx)}
       SELECT item_id::text AS item_id, aisle_id::text AS aisle_id FROM viva
        WHERE aisle_id = ANY(?::uuid[]) GROUP BY item_id, aisle_id HAVING sum(quantity_native) > 0`,
      [countId, racks.map((r) => r.id)],
    )) as { rows: { item_id: string; aisle_id: string }[] };

    const productos = detalle.productos;
    const rotulo = (itemId: string): { producto: string; sku: string | null; valor: number | null } => {
      const p = productos.get(itemId);
      return { producto: p?.nombre ?? p?.sku ?? itemId, sku: p?.sku ?? null, valor: p?.valor ?? null };
    };
    const rnd = semilla(`${countId}|${zona}|${ronda}`);
    const MITAD = MUESTRA_RENGLONES / 2;

    const deCaptura = capturas.map((c) => ({ llave: `${c.item_id}|${c.aisle_id}`, item_id: c.item_id, ubicacion_id: c.aisle_id, valor: rotulo(c.item_id).valor }));
    const delMapa: { llave: string; item_id: string; ubicacion_id: string; valor: number | null }[] = [];
    for (const p of productos.values())
      for (const u of p.ubicaciones)
        if (codigo.has(u.ubicacion_id)) delMapa.push({ llave: `${p.item_id}|${u.ubicacion_id}`, item_id: p.item_id, ubicacion_id: u.ubicacion_id, valor: p.valor });

    const a = elegirMuestra(deCaptura, MITAD, rnd);
    const usadas = new Set([...a.azar, ...a.dirigida].map((x) => x.llave));
    const b = elegirMuestra(delMapa.filter((x) => !usadas.has(x.llave)), MITAD, rnd);

    const { rows: respuestas } = (await trx.raw(
      `SELECT direction, bin_id::text AS bin_id, item_id::text AS item_id, seen_on_shelf
         FROM commercial.inventory_count_samples WHERE count_id = ? AND zona = ? AND sample_round = ?`,
      [countId, zona, ronda],
    )) as { rows: { direction: string; bin_id: string; item_id: string; seen_on_shelf: boolean | null }[] };
    const resp = new Map(respuestas.map((x) => [`${x.direction}|${x.item_id}|${x.bin_id}`, x.seen_on_shelf]));

    const renglon = (direccion: DireccionDeMuestra, elegido: 'azar' | 'dirigida') => (x: { item_id: string; ubicacion_id: string }): RenglonDeMuestra => {
      const r = rotulo(x.item_id);
      return {
        direccion,
        elegido,
        ubicacion_id: x.ubicacion_id,
        ubicacion: codigo.get(x.ubicacion_id) ?? x.ubicacion_id,
        item_id: x.item_id,
        producto: r.producto,
        sku: r.sku,
        en_anaquel: resp.get(`${direccion}|${x.item_id}|${x.ubicacion_id}`) ?? null,
      };
    };
    const renglones = [
      ...a.dirigida.map(renglon('captura_a_anaquel', 'dirigida')),
      ...a.azar.map(renglon('captura_a_anaquel', 'azar')),
      ...b.dirigida.map(renglon('anaquel_a_captura', 'dirigida')),
      ...b.azar.map(renglon('anaquel_a_captura', 'azar')),
    ].sort((x, y) => x.ubicacion.localeCompare(y.ubicacion) || x.producto.localeCompare(y.producto, 'es'));

    const revisadas = respuestas.length;
    const { rows: fx } = (await trx.raw(
      `SELECT count(*) FILTER (WHERE NOT matches)::int AS fallas FROM commercial.inventory_count_samples WHERE count_id = ? AND zona = ? AND sample_round = ?`,
      [countId, zona, ronda],
    )) as { rows: { fallas: number }[] };
    const fallas = Number(fx[0]?.fallas ?? 0);
    return {
      zona,
      ronda,
      ronda_anterior_fallo: fallo,
      renglones,
      revisadas,
      fallas,
      resultado: resultadoDeMuestra(revisadas, fallas, renglones.length),
      de: renglones.length,
      max_fallas: MUESTRA_MAX_FALLAS,
      nota:
        renglones.length < MUESTRA_RENGLONES
          ? `La zona sólo da ${renglones.length} renglones para muestrear (capturas y asignaciones del mapa), no ${MUESTRA_RENGLONES}: se revisan todos.`
          : null,
    };
  }

  /**
   * Guarda lo que la persona vio. `matches` lo calcula el servidor:
   *  · captura → anaquel: coincide si está en el anaquel (lo capturado existe).
   *  · anaquel → captura: coincide si «está en el anaquel» es igual a «se capturó ahí».
   * Volver a guardar un renglón lo corrige (llave única por ronda).
   */
  async guardarMuestra(countId: string, dto: GuardarMuestraDto): Promise<MuestraPropuesta> {
    const uid = this.userId();
    const z = String(dto?.zona ?? '').trim();
    if (!z || z.length > 8) throw new BadRequestException('zona inválida');
    const ronda = Number(dto?.ronda);
    if (!Number.isInteger(ronda) || ronda < 1 || ronda > 20) throw new BadRequestException('ronda inválida');
    const renglones = Array.isArray(dto?.renglones) ? dto.renglones : [];
    if (!renglones.length) throw new BadRequestException('No hay renglones que guardar.');
    for (const r of renglones) {
      if (r.direccion !== 'anaquel_a_captura' && r.direccion !== 'captura_a_anaquel') throw new BadRequestException('direccion inválida');
      if (r.elegido !== 'azar' && r.elegido !== 'dirigida') throw new BadRequestException('elegido inválido');
      if (!UUID.test(String(r.ubicacion_id)) || !UUID.test(String(r.item_id))) throw new BadRequestException('renglón sin ubicación o sin producto');
      if (typeof r.en_anaquel !== 'boolean') throw new BadRequestException('Falta contestar «¿está en el anaquel?».');
    }
    return this.tk.run(async (trx) => {
      const f = await this.folio(trx, countId);
      await this.exigirSupervisorDelFolio(trx, countId, uid);
      negarEn1313(f, 'guardar la muestra por zona'); // `[ICR.13+13.O5]` (D1): la muestra del 13+13 la sortea el motor
      if (f.status !== 'counting') throw new ConflictException(`El folio está en '${f.status}': la muestra se hace mientras se cuenta.`);
      const propuesta = await this.muestra(trx, countId, z);
      if (ronda !== propuesta.ronda)
        throw new ConflictException(`La muestra de esta zona ya va en la ronda ${propuesta.ronda}: recarga antes de guardar.`);
      const validos = new Set(propuesta.renglones.map((x) => `${x.direccion}|${x.item_id}|${x.ubicacion_id}`));
      for (const r of renglones)
        if (!validos.has(`${r.direccion}|${r.item_id}|${r.ubicacion_id}`))
          throw new BadRequestException('Un renglón no es de la muestra propuesta para esta zona y ronda.');

      // Lo capturado por (renglón, rack), para calcular si coincide sin que la persona lo vea.
      const { rows: caps } = (await trx.raw(
        `WITH ${await cteCapturasVivas(trx)}
         SELECT item_id::text AS item_id, aisle_id::text AS aisle_id FROM viva
          WHERE item_id = ANY(?::uuid[]) GROUP BY 1, 2 HAVING sum(quantity_native) > 0`,
        [countId, renglones.map((r) => r.item_id)],
      )) as { rows: { item_id: string; aisle_id: string }[] };
      const capturado = new Set(caps.map((c) => `${c.item_id}|${c.aisle_id}`));

      for (const r of renglones) {
        const aqui = capturado.has(`${r.item_id}|${r.ubicacion_id}`);
        const coincide = r.direccion === 'captura_a_anaquel' ? r.en_anaquel === true : r.en_anaquel === aqui;
        await trx.raw(
          `INSERT INTO commercial.inventory_count_samples
             (tenant_id, count_id, zona, sample_round, sample_size, direction, chosen_by, bin_id, item_id, matches, seen_on_shelf, checked_by, checked_at, created_by, updated_by)
           VALUES (public.current_tenant_id(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, now(), ?, ?)
           ON CONFLICT (tenant_id, count_id, zona, sample_round, direction, bin_id, item_id)
           DO UPDATE SET matches = EXCLUDED.matches, sample_size = EXCLUDED.sample_size, seen_on_shelf = EXCLUDED.seen_on_shelf, checked_by = EXCLUDED.checked_by,
                         checked_at = now(), updated_at = now(), updated_by = EXCLUDED.updated_by`,
          [countId, z, ronda, propuesta.renglones.length, r.direccion, r.elegido, r.ubicacion_id, r.item_id, coincide, r.en_anaquel, uid, uid, uid],
        );
      }
      return this.muestra(trx, countId, z);
    });
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET counts/:id/gate/rack/:aisleId — el detalle de un anaquel (Edgar, 2026-12-02: «todo se desglosa»)
  // ═════════════════════════════════════════════════════════════════════════════════════════

  /**
   * Un anaquel, desglosado por vuelta: estado, quién lo tiene y desde cuándo, quién lo cerró (y si
   * vacío, quién y cuándo), última captura, número de capturas, lo capturado ahí y lo que el mapa
   * pone ahí y nadie capturó en esa vuelta.
   *
   * ⛔⛔ Ciego mientras la vuelta está ABIERTA: sin cantidades. Con la vuelta CERRADA sí, por
   * producto y en la unidad en que se capturó («3 CJA + 2 PZA»), nunca convertida (un factor que no
   * se verificó inventaría piezas). Nunca el teórico ni la diferencia (G1 del §17).
   * `aisleId = 'sin-rack'` = el montón sin rack.
   */
  async rackDetail(countId: string, aisleId: string): Promise<DetalleDeAnaquel> {
    const uid = this.userId();
    const sinRack = aisleId === 'sin-rack';
    if (!sinRack && !UUID.test(String(aisleId ?? ''))) throw new BadRequestException('anaquel inválido');
    const rackId = sinRack ? null : aisleId;
    return this.tk.run(async (trx) => {
      const f = await this.folio(trx, countId);
      await this.exigirSupervisorDelFolio(trx, countId, uid);
      const rack = sinRack
        ? { code: 'Sin rack', zona: null }
        : ((await trx('commercial.v_warehouse_racks as r')
            .leftJoin('commercial.warehouse_bins as b', 'b.id', 'r.id')
            .where('r.id', aisleId)
            .first('r.code', trx.raw(`${zonaDelSupervisorSql('b')} AS zona`))) as { code: string; zona: string | null } | undefined);
      if (!rack) throw new NotFoundException('Ese anaquel no es del mapa.');

      const conVacia = await this.hayColumnaVacia(trx);
      const { rows: vueltas } = (await trx.raw(
        `SELECT s.pass::int AS pass, s.status, s.taken_at, s.finished_at, s.released_at, s.release_reason,
                COALESCE(h.nombre, h.username) AS tiene, COALESCE(fb.nombre, fb.username) AS cerro,
                ${
                  conVacia
                    ? `s.closed_empty, s.closed_empty_at, (SELECT COALESCE(eb.nombre, eb.username) FROM identity.users eb WHERE eb.id = s.closed_empty_by) AS vacio_por`
                    : `NULL::boolean AS closed_empty, NULL::timestamptz AS closed_empty_at, NULL::text AS vacio_por`
                },
                COALESCE((SELECT array_agg(COALESCE(u.nombre, u.username) ORDER BY 1) FROM identity.users u WHERE u.id = ANY(s.held_by)), '{}') AS pasaron
           FROM commercial.inventory_count_rack_state s
           LEFT JOIN identity.users h ON h.id = s.holder_id
           LEFT JOIN identity.users fb ON fb.id = s.finished_by
          WHERE s.count_id = ? AND s.aisle_id IS NOT DISTINCT FROM ?::uuid
          ORDER BY s.pass`,
        [countId, rackId],
      )) as { rows: FilaVueltaAnaquel[] };

      // Capturas VIVAS en este anaquel (pliegue de [ICR.Z1.14]), por vuelta (slot), producto y unidad.
      const VIVA = await cteCapturasVivas(trx);
      const { rows: caps } = (await trx.raw(
        `WITH ${VIVA}
         SELECT v.slot, v.item_id::text AS item_id,
                COALESCE(p.nombre, p.sku, i.product_sku, i.id::text) AS producto, COALESCE(p.sku, i.product_sku) AS sku,
                COALESCE(NULLIF(btrim(v.unit), ''), 'sin unidad') AS unidad,
                sum(COALESCE(v.quantity, v.quantity_native))::float8 AS cantidad,
                array_agg(DISTINCT COALESCE(u.nombre, u.username)) AS por
           FROM viva v
           JOIN commercial.inventory_count_items i ON i.id = v.item_id
           LEFT JOIN catalog.products p ON p.id = i.product_id
           LEFT JOIN identity.users u ON u.id = v.applied_by
          WHERE v.aisle_id IS NOT DISTINCT FROM ?::uuid
          GROUP BY 1, 2, 3, 4, 5
         HAVING sum(v.quantity_native) > 0
          ORDER BY 3`,
        [countId, rackId],
      )) as { rows: { slot: string; item_id: string; producto: string; sku: string | null; unidad: string; cantidad: number; por: string[] | null }[] };

      const { rows: stats } = (await trx.raw(
        `WITH ${VIVA}
         SELECT slot, count(*)::int AS capturas, max(applied_at) AS ultima
           FROM viva
          WHERE aisle_id IS NOT DISTINCT FROM ?::uuid
          GROUP BY slot`,
        [countId, rackId],
      )) as { rows: { slot: string; capturas: number; ultima: Date | string | null }[] };

      // Lo que el mapa pone en este anaquel (cualquier nivel del rack) y es renglón del folio.
      const delMapa: { item_id: string; producto: string; sku: string | null; presentacion: string | null }[] = sinRack
        ? []
        : ((
            await trx.raw(
              `SELECT DISTINCT i.id::text AS item_id, COALESCE(p.nombre, p.sku, i.product_sku) AS producto,
                      COALESCE(p.sku, i.product_sku) AS sku, v.presentacion_rotulo AS presentacion
                 FROM commercial.warehouse_bins rb
                 JOIN commercial.v_product_bin_location v
                   ON v.warehouse_id = rb.warehouse_id AND v.zona IS NOT DISTINCT FROM rb.zona
                  AND v.pasillo IS NOT DISTINCT FROM rb.pasillo AND v.rack IS NOT DISTINCT FROM rb.rack
                 JOIN commercial.inventory_count_items i ON i.product_id = v.product_id AND i.count_id = ?
                 LEFT JOIN catalog.products p ON p.id = i.product_id
                WHERE rb.id = ?::uuid
                ORDER BY 2`,
              [countId, aisleId],
            )
          ).rows as { item_id: string; producto: string; sku: string | null; presentacion: string | null }[]);

      const pases = [...new Set([...vueltas.map((v) => Number(v.pass)), ...stats.map((x) => Number(String(x.slot).replace('count_', '')) || 1)])].sort((a, b) => a - b);
      return {
        folio: f.folio,
        anaquel: { id: rackId, codigo: rack.code, zona: rack.zona },
        vueltas: pases.map((pass): VueltaDelAnaquel => {
          const v = vueltas.find((x) => Number(x.pass) === pass);
          const slot = `count_${pass}`;
          const cerrada = v?.status === 'done';
          const aqui = caps.filter((c) => c.slot === slot);
          const capturados = new Set(aqui.map((c) => c.item_id));
          const st = stats.find((x) => x.slot === slot);
          const porProducto = new Map<string, ProductoEnAnaquel>();
          for (const c of aqui) {
            const x = porProducto.get(c.item_id) ?? { item_id: c.item_id, producto: c.producto, sku: c.sku, unidades: [], cantidades: cerrada ? [] : null, por: [] };
            if (!x.unidades.includes(c.unidad)) x.unidades.push(c.unidad);
            if (x.cantidades) x.cantidades.push({ cantidad: Number(c.cantidad), unidad: c.unidad });
            for (const q of c.por ?? []) if (q && !x.por.includes(q)) x.por.push(q);
            porProducto.set(c.item_id, x);
          }
          const estado: VueltaDelAnaquel['estado'] = !v
            ? 'sin_fila'
            : v.status === 'done'
              ? v.closed_empty === true
                ? 'vacio_confirmado'
                : 'cerrada'
              : v.status === 'taken'
                ? 'tomada'
                : 'libre';
          return {
            vuelta: pass,
            estado,
            ciega: !cerrada,
            tiene: v?.status === 'taken' ? v.tiene : null,
            tomada_en: v?.taken_at ? iso(v.taken_at) : null,
            cerrada_en: v?.finished_at ? iso(v.finished_at) : null,
            cerro: cerrada ? (v?.cerro ?? null) : null,
            vacio: v?.closed_empty === true ? { por: v.vacio_por, en: iso(v.closed_empty_at) } : null,
            liberada: v?.released_at ? { en: iso(v.released_at), motivo: v.release_reason } : null,
            pasaron: v?.pasaron ?? [],
            capturas: st ? Number(st.capturas) : 0,
            ultima_captura: st?.ultima ? iso(st.ultima) : null,
            capturados: [...porProducto.values()],
            sin_capturar: delMapa.filter((m) => !capturados.has(m.item_id)),
          };
        }),
        mapa_medido: !sinRack,
        vacio_medido: conVacia,
      };
    });
  }
  // ═════════════════════════════════════════════════════════════════════════════════════════
  // GET/POST counts/:id/supervisor-zones — la zona de cada supervisor (la reparte el capitán)
  // ═════════════════════════════════════════════════════════════════════════════════════════

  /** Los supervisores del folio, con sus zonas, y las zonas que tiene el mapa. (ASIGNAR o SUPERVISAR) */
  async listarZonas(countId: string): Promise<ZonasDelFolio> {
    return this.tk.run(async (trx) => {
      await this.folio(trx, countId);
      const detalle = await leerCompuertaConDetalle(trx, countId);
      const zonasMapa = detalle.entrada.mapa.medido ? [...new Set(detalle.entrada.mapa.datos.ubicaciones.map((u) => u.zona ?? '-'))].sort() : [];
      const sups = (await trx('commercial.inventory_count_assignments as a')
        .leftJoin('identity.users as u', 'u.id', 'a.user_id')
        .where({ 'a.count_id': countId, 'a.assignment_role': 'supervisor' })
        .select('a.user_id', trx.raw('COALESCE(u.nombre, u.username) AS nombre'))) as { user_id: string; nombre: string | null }[];
      const conTabla = await existe(trx, 'commercial.inventory_count_supervisor_zones');
      const filas = conTabla
        ? ((await trx('commercial.inventory_count_supervisor_zones').where({ count_id: countId }).select('user_id', 'zona')) as { user_id: string; zona: string }[])
        : [];
      return {
        medido: conTabla,
        zonas_del_mapa: zonasMapa,
        supervisores: sups.map((x) => ({
          user_id: x.user_id,
          nombre: x.nombre ?? x.user_id,
          zonas: filas.filter((f) => f.user_id === x.user_id).map((f) => f.zona).sort(),
        })),
      };
    });
  }

  /** Reemplaza las zonas de UN supervisor del folio. Zonas fuera del mapa → 400. (ASIGNAR) */
  async asignarZonas(countId: string, dto: { user_id: string; zonas: string[] }): Promise<ZonasDelFolio> {
    const uid = this.userId();
    if (!dto || !UUID.test(String(dto.user_id ?? ''))) throw new BadRequestException('user_id inválido');
    const zonas = [...new Set((Array.isArray(dto.zonas) ? dto.zonas : []).map((z) => String(z).trim()).filter(Boolean))];
    await this.tk.run(async (trx) => {
      const f = await this.folio(trx, countId);
      if (f.status === 'reconciled' || f.status === 'cancelled') throw new ConflictException('El folio ya está cerrado.');
      if (!(await existe(trx, 'commercial.inventory_count_supervisor_zones')))
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_COMPUERTA.sinMigracion, message: 'Falta la migración de zonas (20261202000427).' });
      const esSup = await trx('commercial.inventory_count_assignments').where({ count_id: countId, user_id: dto.user_id, assignment_role: 'supervisor' }).first('user_id');
      if (!esSup) throw new BadRequestException('Esa persona no es supervisor de este folio: asígnala primero como supervisor.');
      const detalle = await leerCompuertaConDetalle(trx, countId);
      const delMapa = new Set(detalle.entrada.mapa.medido ? detalle.entrada.mapa.datos.ubicaciones.map((u) => u.zona ?? '-') : []);
      const fuera = zonas.filter((z) => !delMapa.has(z));
      if (fuera.length) throw new BadRequestException(`Zona(s) que no están en el mapa: ${fuera.join(', ')}.`);
      await trx('commercial.inventory_count_supervisor_zones').where({ count_id: countId, user_id: dto.user_id }).del();
      if (zonas.length)
        await trx('commercial.inventory_count_supervisor_zones').insert(
          zonas.map((zona) => ({ tenant_id: trx.raw('public.current_tenant_id()'), count_id: countId, user_id: dto.user_id, zona, created_by: uid, updated_by: uid })),
        );
    });
    return this.listarZonas(countId);
  }
}
