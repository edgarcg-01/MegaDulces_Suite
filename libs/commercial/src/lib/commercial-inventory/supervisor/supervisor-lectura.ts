/**
 * ⭐⭐ `[ICR.UI.S]` — **Lo que el panel del supervisor no podía mostrar porque el servidor no lo
 * publicaba** (entrega del agente J, 2026-12-02): nivel por nivel de un anaquel, la gente con su
 * ritmo y su recorrido, y las capturas en vivo. Aquí viven, sin Nest ni base, las reglas que se
 * prueban solas; el servicio lee y estas funciones arman.
 *
 * ── Las tres reglas que mandan ──────────────────────────────────────────────────────────────
 *  1. ⛔ **Ciego mientras el conteo de ESE anaquel está abierto** (contrato §3 y §5): ninguna
 *     cantidad viaja si la vuelta del anaquel no está `done`. Nunca el teórico ni la diferencia.
 *  2. **La hora de una captura es la del TELÉFONO** (`scan_log.client_captured_at`, contrato de H)
 *     cuando existe y es creíble; si no, la de llegada (`applied_at`), y se DICE cuál fue. Un
 *     teléfono no puede capturar DESPUÉS de que su captura llegó: más de 2 min adelante = reloj
 *     adelantado → se usa la llegada.
 *  3. **«Viva» es el PLIEGUE de F** (`capturasVivasConNivel` de H, cruzado con el de F por su
 *     prueba): add suma, replace reemplaza, undo saca. No se inventa otra definición.
 */
import { capturasVivasConNivel, type CapturaConNivel } from '../niveles-del-rack';

/** La zona horaria del negocio (CLAUDE.md: TZ del backend). */
export const ZONA_HORARIA = 'America/Mexico_City';

/** Cuánto puede ir adelantada la hora del teléfono sobre la llegada antes de no creerle. */
export const TOLERANCIA_RELOJ_SEG = 120;

/** Máximo de capturas en vivo por lectura. */
export const MAX_EN_VIVO = 50;

export type FuenteDeHora = 'telefono' | 'llegada';

/**
 * El fragmento SQL de la hora de una captura (alias `l` = `inventory_count_scan_log`). La MISMA
 * regla que `horaDeLaCaptura`; la prueba de integración cruza las dos.
 */
export function sqlHoraDeLaCaptura(alias = 'l', conTelefono = true): { hora: string; delTelefono: string } {
  if (!conTelefono) return { hora: `${alias}.applied_at`, delTelefono: 'false' };
  const creible = `(${alias}.client_captured_at IS NOT NULL AND ${alias}.client_captured_at <= ${alias}.applied_at + interval '${TOLERANCIA_RELOJ_SEG} seconds')`;
  return { hora: `CASE WHEN ${creible} THEN ${alias}.client_captured_at ELSE ${alias}.applied_at END`, delTelefono: creible };
}

const ms = (v: Date | string | null | undefined): number => (v == null ? NaN : v instanceof Date ? v.getTime() : Date.parse(String(v)));
export const isoDe = (v: Date | string | null | undefined): string | null => {
  const t = ms(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** La hora de UNA captura y de dónde salió (regla 2). Pura. */
export function horaDeLaCaptura(telefono: Date | string | null | undefined, llegada: Date | string): { hora: string; fuente: FuenteDeHora } {
  const t = ms(telefono);
  const a = ms(llegada);
  if (Number.isFinite(t) && Number.isFinite(a) && t <= a + TOLERANCIA_RELOJ_SEG * 1000) return { hora: new Date(t).toISOString(), fuente: 'telefono' };
  return { hora: Number.isFinite(a) ? new Date(a).toISOString() : String(llegada), fuente: 'llegada' };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// 1. El desglose de un anaquel, nivel por nivel
// ═══════════════════════════════════════════════════════════════════════════════════════════

/** Un producto capturado en un nivel. `cantidades: null` = ese conteo sigue abierto (ciego). */
export interface ProductoDelNivel {
  item_id: string;
  producto: string;
  sku: string | null;
  /** Las unidades en que se capturó («CJA», «PZA»). */
  unidades: string[];
  /** Sólo con el conteo del anaquel CERRADO: lo capturado por unidad, sin convertir. */
  cantidades: { cantidad: number; unidad: string }[] | null;
  por: string[];
}

export interface ProductoDelMapa {
  item_id: string;
  producto: string;
  sku: string | null;
  presentacion: string | null;
}

export type EstadoDelNivel = 'contado' | 'vacio' | 'lo_cuenta_otro' | 'pendiente';

export interface NivelDelDesglose {
  bin_id: string;
  /** La etiqueta de la repisa (`TC062`). */
  codigo: string;
  nivel: number | null;
  /**
   * `contado` = tiene captura viva · `vacio` = se declaró vacío · `lo_cuenta_otro` = alguien lo
   * visitó y dejó un producto para otra persona · `pendiente` = nada de lo anterior.
   * ⛔ Una captura viva gana sobre un «vacío» (la regla de H).
   */
  estado: EstadoDelNivel;
  vacio: { por: string | null; en: string } | null;
  capturados: ProductoDelNivel[];
  /** Lo que el mapa pone en ESTE nivel y nadie capturó en el anaquel en esta vuelta. */
  sin_capturar: ProductoDelMapa[];
  lo_cuenta_otro: { item_id: string; producto: string; dejado_por: string | null; en: string; ya_lo_conto_otra_persona: boolean }[];
  /** Quién cuenta este nivel cuando la cola partió el anaquel (agente L). `null` = quien tiene el anaquel. */
  dueno: { nombre: string; desde: string; cerrado_en: string | null; es_ayuda: boolean } | null;
  ultima_captura: { hora: string; fuente: FuenteDeHora } | null;
}

export interface VueltaDelDesglose {
  vuelta: number;
  estado: 'sin_fila' | 'libre' | 'tomada' | 'cerrada' | 'vacio_confirmado';
  /** `true` = el conteo de este anaquel sigue abierto: no viaja ninguna cantidad. */
  ciega: boolean;
  tiene: string | null;
  desde: string | null;
  niveles: NivelDelDesglose[];
  /** Capturas sin etiqueta de nivel (pantalla vieja, o el montón sin rack). */
  sin_nivel: ProductoDelNivel[];
  /** Lo que el mapa pone en el anaquel sin nivel conocido y nadie capturó. */
  sin_nivel_sin_capturar: ProductoDelMapa[];
  resumen: { de: number; contados: number; vacios: number; lo_cuenta_otro: number; pendientes: number };
}

export interface DesgloseDelAnaquel {
  folio: string;
  anaquel: { id: string | null; codigo: string; zona: string | null };
  leida_en: string;
  vueltas: VueltaDelDesglose[];
  /** `false` = el anaquel no tiene niveles dados de alta (o es el montón sin rack). */
  niveles_medidos: boolean;
  /** `false` = no hay mapa contra qué decir «sin capturar» (el montón sin rack). */
  mapa_medido: boolean;
  /** `false` = falta la tabla de la ayuda por niveles (agente L): los ayudantes no se pueden decir. */
  ayudantes_medidos: boolean;
  no_medido: string[];
}

/** Una captura cruda con lo que el servicio le junta (nombres). */
export interface CapturaLeida extends CapturaConNivel {
  quantity: string | number | null;
  unit: string | null;
  client_captured_at: Date | string | null;
  producto: string | null;
  sku: string | null;
  persona: string | null;
}

export interface FilaVueltaRack {
  pass: number;
  status: string;
  tiene: string | null;
  taken_at: Date | string | null;
  closed_empty: boolean | null;
}

export interface EntradaDesglose {
  folio: string;
  anaquel: { id: string | null; codigo: string; zona: string | null };
  leidaEn: Date;
  vueltas: readonly FilaVueltaRack[];
  niveles: readonly { bin_id: string; code: string; nivel: number | null }[];
  capturas: readonly CapturaLeida[];
  vacios: readonly { pass: number; bin_id: string; por: string | null; en: Date | string }[];
  otros: readonly { pass: number; bin_id: string | null; item_id: string; producto: string | null; por: string | null; en: Date | string }[];
  mapa: readonly { bin_id: string; item_id: string; producto: string; sku: string | null; presentacion: string | null }[] | null;
  /** `null` = la tabla de dueños de nivel no existe (NO MEDIDO). */
  duenos: readonly { pass: number; bin_id: string; nombre: string | null; since: Date | string; closed_at: Date | string | null; es_ayuda: boolean }[] | null;
  noMedido: string[];
}

const ordenBitacora = <T extends { applied_at: Date | string; scan_uuid: string }>(xs: readonly T[]): T[] =>
  [...xs].sort((a, b) => ms(a.applied_at) - ms(b.applied_at) || a.scan_uuid.localeCompare(b.scan_uuid));

/** Agrupa capturas vivas por producto. Con `ciega`, sin cantidades. */
export function productosDe(vivas: readonly CapturaLeida[], ciega: boolean): ProductoDelNivel[] {
  const porItem = new Map<string, ProductoDelNivel>();
  const sumas = new Map<string, Map<string, number>>();
  for (const c of vivas) {
    const unidad = (c.unit ?? '').trim() || 'sin unidad';
    const x = porItem.get(c.item_id) ?? { item_id: c.item_id, producto: c.producto || c.sku || c.item_id, sku: c.sku, unidades: [], cantidades: ciega ? null : [], por: [] };
    if (!x.unidades.includes(unidad)) x.unidades.push(unidad);
    if (c.persona && !x.por.includes(c.persona)) x.por.push(c.persona);
    porItem.set(c.item_id, x);
    if (!ciega) {
      const s = sumas.get(c.item_id) ?? new Map<string, number>();
      s.set(unidad, (s.get(unidad) ?? 0) + Number(c.quantity ?? c.quantity_native ?? 0));
      sumas.set(c.item_id, s);
    }
  }
  const out = [...porItem.values()];
  if (!ciega) for (const p of out) p.cantidades = [...(sumas.get(p.item_id) ?? new Map<string, number>()).entries()].map(([unidad, cantidad]) => ({ cantidad: Math.round(cantidad * 1000) / 1000, unidad }));
  return out.sort((a, b) => a.producto.localeCompare(b.producto, 'es'));
}

/** Arma el desglose de un anaquel. Pura: todo lo que decide la ceguera y el estado vive aquí. */
export function armarDesglose(e: EntradaDesglose): DesgloseDelAnaquel {
  const pases = [...new Set([...e.vueltas.map((v) => Number(v.pass)), ...e.capturas.map((c) => Number(String(c.slot).replace('count_', '')) || 1)])]
    .filter((p) => p >= 1)
    .sort((a, b) => a - b);
  if (!pases.length) pases.push(1);
  const binesDelRack = new Set(e.niveles.map((n) => n.bin_id));

  const vueltas = pases.map((pass): VueltaDelDesglose => {
    const v = e.vueltas.find((x) => Number(x.pass) === pass);
    const ciega = v?.status !== 'done';
    const slot = `count_${pass}`;
    const vivas = capturasVivasConNivel(ordenBitacora(e.capturas.filter((c) => c.slot === slot))) as CapturaLeida[];
    const capturadosEnElAnaquel = new Set(vivas.map((c) => c.item_id));
    const vacios = e.vacios.filter((x) => Number(x.pass) === pass);
    const otros = e.otros.filter((x) => Number(x.pass) === pass);
    const mapa = e.mapa ?? [];

    const niveles = e.niveles.map((n): NivelDelDesglose => {
      const aqui = vivas.filter((c) => c.bin_id === n.bin_id);
      const vacio = vacios.find((x) => x.bin_id === n.bin_id);
      const otrosAqui = otros.filter((x) => x.bin_id === n.bin_id);
      const ultima = aqui.length
        ? aqui.map((c) => horaDeLaCaptura(c.client_captured_at, c.applied_at)).sort((a, b) => ms(b.hora) - ms(a.hora))[0]
        : null;
      const dueno = e.duenos?.find((d) => Number(d.pass) === pass && d.bin_id === n.bin_id);
      return {
        bin_id: n.bin_id,
        codigo: n.code,
        nivel: n.nivel,
        estado: aqui.length ? 'contado' : otrosAqui.length ? 'lo_cuenta_otro' : vacio ? 'vacio' : 'pendiente',
        vacio: vacio ? { por: vacio.por, en: isoDe(vacio.en) ?? '' } : null,
        capturados: productosDe(aqui, ciega),
        sin_capturar: mapa.filter((m) => m.bin_id === n.bin_id && !capturadosEnElAnaquel.has(m.item_id)).map(({ item_id, producto, sku, presentacion }) => ({ item_id, producto, sku, presentacion })),
        lo_cuenta_otro: otrosAqui.map((o) => ({
          item_id: o.item_id,
          producto: o.producto || o.item_id,
          dejado_por: o.por,
          en: isoDe(o.en) ?? '',
          ya_lo_conto_otra_persona: vivas.some((c) => c.item_id === o.item_id),
        })),
        dueno: dueno ? { nombre: dueno.nombre || 'sin nombre', desde: isoDe(dueno.since) ?? '', cerrado_en: isoDe(dueno.closed_at), es_ayuda: dueno.es_ayuda } : null,
        ultima_captura: ultima,
      };
    });

    const sinNivel = vivas.filter((c) => !c.bin_id || !binesDelRack.has(c.bin_id));
    const vistos = new Set<string>();
    const sinNivelSinCapturar = mapa
      .filter((m) => !binesDelRack.has(m.bin_id) && !capturadosEnElAnaquel.has(m.item_id))
      .filter((m) => (vistos.has(m.item_id) ? false : (vistos.add(m.item_id), true)))
      .map(({ item_id, producto, sku, presentacion }) => ({ item_id, producto, sku, presentacion }));
    const estado: VueltaDelDesglose['estado'] = !v ? 'sin_fila' : v.status === 'done' ? (v.closed_empty === true ? 'vacio_confirmado' : 'cerrada') : v.status === 'taken' ? 'tomada' : 'libre';
    const cuenta = (s: EstadoDelNivel) => niveles.filter((n) => n.estado === s).length;
    return {
      vuelta: pass,
      estado,
      ciega,
      tiene: v?.status === 'taken' ? v.tiene : null,
      desde: v?.status === 'taken' ? isoDe(v.taken_at) : null,
      niveles,
      sin_nivel: productosDe(sinNivel, ciega),
      sin_nivel_sin_capturar: sinNivelSinCapturar,
      resumen: { de: niveles.length, contados: cuenta('contado'), vacios: cuenta('vacio'), lo_cuenta_otro: cuenta('lo_cuenta_otro'), pendientes: cuenta('pendiente') },
    };
  });

  return {
    folio: e.folio,
    anaquel: e.anaquel,
    leida_en: e.leidaEn.toISOString(),
    vueltas,
    niveles_medidos: e.niveles.length > 0,
    mapa_medido: e.mapa !== null,
    ayudantes_medidos: e.duenos !== null,
    no_medido: e.noMedido,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// 2. Capturas en vivo de un anaquel
// ═══════════════════════════════════════════════════════════════════════════════════════════

export interface CapturaEnVivo {
  scan_uuid: string;
  hora: string;
  fuente_hora: FuenteDeHora;
  /** Cuándo llegó al servidor (para decir «llegó 20 min después»). */
  llego: string;
  vuelta: number;
  persona: string;
  producto: string;
  sku: string | null;
  nivel: string | null;
  tipo: 'suma' | 'reemplaza' | 'deshace';
  /** `true` = la persona la deshizo después. */
  deshecha: boolean;
  /** Sólo con el conteo de ese anaquel CERRADO. */
  cantidad: { cantidad: number; unidad: string } | null;
}

export interface CapturasEnVivo {
  folio: string;
  anaquel: { id: string | null; codigo: string; zona: string | null };
  leida_en: string;
  /** Las vueltas de este anaquel que siguen abiertas (sus capturas viajan sin cantidad). */
  vueltas_abiertas: number[];
  capturas: CapturaEnVivo[];
  /** Cuántas capturas tiene el anaquel en total (para decir «las últimas 20 de 143»). */
  total: number;
  no_medido: string[];
}

export function tipoDeCaptura(kind: string | null | undefined): CapturaEnVivo['tipo'] {
  return kind === 'undo' ? 'deshace' : kind === 'add' ? 'suma' : 'reemplaza';
}

export function capturaEnVivo(
  c: CapturaLeida & { nivel_codigo: string | null; deshecha: boolean },
  cerradas: ReadonlySet<number>,
): CapturaEnVivo {
  const vuelta = Number(String(c.slot).replace('count_', '')) || 1;
  const tipo = tipoDeCaptura(c.capture_kind);
  const h = horaDeLaCaptura(c.client_captured_at, c.applied_at);
  const abierta = !cerradas.has(vuelta);
  return {
    scan_uuid: c.scan_uuid,
    hora: h.hora,
    fuente_hora: h.fuente,
    llego: isoDe(c.applied_at) ?? '',
    vuelta,
    persona: c.persona || 'sin nombre',
    producto: c.producto || c.sku || 'producto sin nombre',
    sku: c.sku,
    nivel: c.nivel_codigo,
    tipo,
    deshecha: c.deshecha,
    // ⛔ Ciego: con el conteo abierto, NINGUNA cantidad (ni la deshecha, ni la de un deshacer).
    cantidad: abierta || tipo === 'deshace' ? null : { cantidad: Number(c.quantity ?? c.quantity_native ?? 0), unidad: (c.unit ?? '').trim() || 'sin unidad' },
  };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// 3. La gente: dónde está, su ritmo y su recorrido
// ═══════════════════════════════════════════════════════════════════════════════════════════

/** Un pedazo de la bitácora del día, ya agrupado en SQL (persona · anaquel · vuelta · nivel · hora). */
export interface GranoDeCaptura {
  applied_by: string;
  aisle_id: string | null;
  slot: string | null;
  bin_id: string | null;
  bin_codigo: string | null;
  bin_nivel: number | null;
  /** Inicio de la hora (en la zona del negocio), como texto `YYYY-MM-DDTHH:00`. */
  hora_local: string;
  capturas: number;
  del_telefono: number;
  primera: Date | string;
  ultima: Date | string;
}

export interface UltimaDePersona {
  applied_by: string;
  hora: Date | string;
  del_telefono: boolean;
  aisle_id: string | null;
  slot: string | null;
  bin_codigo: string | null;
  bin_nivel: number | null;
}

export interface FilaRackDePersona {
  aisle_id: string | null;
  codigo: string;
  zona: string | null;
  pass: number;
  status: string;
  holder_id: string | null;
  taken_at: Date | string | null;
  finished_at: Date | string | null;
  finished_by: string | null;
  released_at: Date | string | null;
  held_by: string[];
}

export interface TramoDelRecorrido {
  aisle_id: string | null;
  codigo: string;
  zona: string | null;
  vuelta: number;
  inicio: string | null;
  fin: string | null;
  /** `contando` = lo tiene ahora · `cerrado` = lo cerró ella · `dejado` = pasó por ahí y lo dejó (liberado o lo cerró otra persona). */
  estado: 'contando' | 'cerrado' | 'dejado';
  capturas: number;
  niveles: string[];
  /** Llegó a ese anaquel como ayuda por niveles (agente L). */
  ayuda: boolean;
}

export interface PersonaDelPiso {
  user_id: string;
  nombre: string;
  ahora: { aisle_id: string | null; codigo: string; zona: string | null; vuelta: number; desde: string | null; nivel: { codigo: string; nivel: number | null } | null; ayuda: boolean } | null;
  ultima_captura: { hora: string; fuente: FuenteDeHora; minutos: number } | null;
  capturas_hoy: number;
  /** De sus capturas de hoy, cuántas llevan la hora del teléfono (el resto, la de llegada). */
  con_hora_del_telefono: number;
  por_hora: { hora: string; capturas: number }[];
  /** Capturas por hora en sus horas con actividad. `null` = sin capturas hoy. */
  ritmo: number | null;
  recorrido: TramoDelRecorrido[];
  zonas: string[];
}

export interface GenteDelFolio {
  folio: string;
  leida_en: string;
  dia: string;
  alcance: { rol: 'capitan' | 'supervisor'; zonas: string[] | null };
  personas: PersonaDelPiso[];
  no_medido: string[];
}

export interface EntradaGente {
  folio: string;
  leidaEn: Date;
  dia: string;
  alcance: { rol: 'capitan' | 'supervisor'; zonas: string[] | null };
  nombres: ReadonlyMap<string, string>;
  /** Contadores asignados al folio (aparecen aunque no hayan empezado). */
  asignados: readonly string[];
  granos: readonly GranoDeCaptura[];
  ultimas: readonly UltimaDePersona[];
  racks: readonly FilaRackDePersona[];
  /** Niveles con dueño abierto (agente L). `null` = sin la tabla. */
  ayudas: readonly { aisle_id: string; pass: number; owner_user_id: string; since: Date | string; closed_at: Date | string | null; es_ayuda: boolean; bin_codigo: string | null; bin_nivel: number | null }[] | null;
  noMedido: string[];
}

const pasDe = (slot: string | null): number => Number(String(slot ?? '').replace('count_', '')) || 1;
const llaveRack = (aisle: string | null, pass: number) => `${aisle ?? '@sin-rack'}|${pass}`;

/** ¿La persona entra en las zonas de quien mira? Sin zona conocida, sí (la regla de `enMisZonas`). */
export function enLasZonas(zonasDeLaPersona: readonly string[], zonas: readonly string[] | null): boolean {
  if (!zonas) return true;
  if (!zonasDeLaPersona.length) return true;
  return zonasDeLaPersona.some((z) => zonas.includes(z));
}

export function armarGente(e: EntradaGente): GenteDelFolio {
  const ahora = e.leidaEn.getTime();
  const racksPorLlave = new Map(e.racks.map((r) => [llaveRack(r.aisle_id, Number(r.pass)), r]));
  const ids = new Set<string>([...e.asignados, ...e.granos.map((g) => g.applied_by), ...e.racks.flatMap((r) => r.held_by ?? [])]);
  for (const a of e.ayudas ?? []) ids.add(a.owner_user_id);

  const personas: PersonaDelPiso[] = [];
  for (const uid of ids) {
    const mios = e.granos.filter((g) => g.applied_by === uid);
    const porHora = new Map<string, number>();
    for (const g of mios) porHora.set(g.hora_local, (porHora.get(g.hora_local) ?? 0) + Number(g.capturas));
    const capturasHoy = mios.reduce((s, g) => s + Number(g.capturas), 0);
    const conTel = mios.reduce((s, g) => s + Number(g.del_telefono), 0);
    const horasActivas = [...porHora.values()].filter((n) => n > 0).length;

    // El recorrido: cada anaquel+vuelta donde capturó HOY o por donde pasó (held_by).
    const tramos = new Map<string, TramoDelRecorrido>();
    const tramo = (aisle: string | null, pass: number): TramoDelRecorrido => {
      const k = llaveRack(aisle, pass);
      const r = racksPorLlave.get(k);
      const t = tramos.get(k) ?? {
        aisle_id: aisle,
        codigo: r?.codigo ?? (aisle ? 'anaquel sin código' : 'Sin rack'),
        zona: r?.zona ?? null,
        vuelta: pass,
        inicio: null,
        fin: null,
        estado: 'dejado',
        capturas: 0,
        niveles: [],
        ayuda: false,
      };
      tramos.set(k, t);
      return t;
    };
    for (const g of mios) {
      const t = tramo(g.aisle_id, pasDe(g.slot));
      t.capturas += Number(g.capturas);
      const p = isoDe(g.primera);
      const u = isoDe(g.ultima);
      if (p && (!t.inicio || p < t.inicio)) t.inicio = p;
      if (u && (!t.fin || u > t.fin)) t.fin = u;
      if (g.bin_codigo && !t.niveles.includes(g.bin_codigo)) t.niveles.push(g.bin_codigo);
    }
    for (const r of e.racks) {
      if (!(r.held_by ?? []).includes(uid) && r.holder_id !== uid) continue;
      const t = tramo(r.aisle_id, Number(r.pass));
      // Quien lo tiene: desde que lo tomó. Los demás: desde su primera captura (no se sabe más).
      if (r.holder_id === uid && r.taken_at) t.inicio = isoDe(r.taken_at);
    }
    for (const a of (e.ayudas ?? []).filter((x) => x.owner_user_id === uid && x.es_ayuda)) {
      const t = tramo(a.aisle_id, Number(a.pass));
      t.ayuda = true;
      const s = isoDe(a.since);
      if (s && (!t.inicio || s < t.inicio)) t.inicio = s;
    }
    for (const t of tramos.values()) {
      const r = racksPorLlave.get(llaveRack(t.aisle_id, t.vuelta));
      const ayudaAbierta = (e.ayudas ?? []).some((a) => a.owner_user_id === uid && a.aisle_id === t.aisle_id && Number(a.pass) === t.vuelta && !a.closed_at && r?.status === 'taken');
      if (r?.status === 'taken' && (r.holder_id === uid || ayudaAbierta)) {
        t.estado = 'contando';
        t.fin = null;
      } else if (r?.status === 'done' && r.finished_by === uid) {
        t.estado = 'cerrado';
        t.fin = isoDe(r.finished_at) ?? t.fin;
      } else t.estado = 'dejado';
      t.niveles.sort();
    }
    const recorrido = [...tramos.values()].sort((a, b) => (a.inicio ?? '9').localeCompare(b.inicio ?? '9'));

    // Dónde está ahora: el anaquel que cuenta (el suyo, o la ayuda abierta) y el nivel de su última captura ahí.
    const actual = recorrido.filter((t) => t.estado === 'contando').sort((a, b) => (b.inicio ?? '').localeCompare(a.inicio ?? ''))[0];
    const ult = e.ultimas.find((u) => u.applied_by === uid);
    let ahoraP: PersonaDelPiso['ahora'] = null;
    if (actual) {
      const enEse = ult && (ult.aisle_id ?? null) === actual.aisle_id && pasDe(ult.slot) === actual.vuelta && ult.bin_codigo;
      ahoraP = {
        aisle_id: actual.aisle_id,
        codigo: actual.codigo,
        zona: actual.zona,
        vuelta: actual.vuelta,
        desde: actual.inicio,
        nivel: enEse && ult?.bin_codigo ? { codigo: ult.bin_codigo, nivel: ult.bin_nivel == null ? null : Number(ult.bin_nivel) } : null,
        ayuda: actual.ayuda,
      };
    }
    const ultima = ult
      ? { hora: isoDe(ult.hora) ?? '', fuente: (ult.del_telefono ? 'telefono' : 'llegada') as FuenteDeHora, minutos: Math.max(0, Math.floor((ahora - ms(ult.hora)) / 60_000)) }
      : null;
    const zonas = [...new Set(recorrido.map((t) => t.zona).filter((z): z is string => !!z))].sort();
    if (!enLasZonas(zonas, e.alcance.zonas)) continue;
    personas.push({
      user_id: uid,
      nombre: e.nombres.get(uid) ?? 'sin nombre',
      ahora: ahoraP,
      ultima_captura: ultima,
      capturas_hoy: capturasHoy,
      con_hora_del_telefono: conTel,
      por_hora: [...porHora.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([hora, capturas]) => ({ hora, capturas })),
      ritmo: horasActivas ? Math.round(capturasHoy / horasActivas) : null,
      recorrido,
      zonas,
    });
  }
  // Primero quien lleva más tiempo sin capturar mientras tiene un anaquel; luego los demás por nombre.
  personas.sort((a, b) => {
    const ma = a.ahora ? (a.ultima_captura?.minutos ?? 1e6) : -1;
    const mb = b.ahora ? (b.ultima_captura?.minutos ?? 1e6) : -1;
    return mb - ma || a.nombre.localeCompare(b.nombre, 'es');
  });
  return { folio: e.folio, leida_en: e.leidaEn.toISOString(), dia: e.dia, alcance: e.alcance, personas, no_medido: e.noMedido };
}

/** El día del negocio (zona de México) de un instante, `YYYY-MM-DD`. */
export function diaDelNegocio(t: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_HORARIA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
}
