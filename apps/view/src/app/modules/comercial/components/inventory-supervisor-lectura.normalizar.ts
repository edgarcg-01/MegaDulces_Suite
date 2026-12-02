import type {
  CapturaEnVivo,
  CapturasEnVivo,
  DesgloseDelAnaquel,
  EstadoDelNivel,
  FuenteDeHora,
  GenteDelFolio,
  NivelDelDesglose,
  PersonaDelPiso,
  ProductoDelMapa,
  ProductoDelNivel,
  TramoDelRecorrido,
  VueltaDelDesglose,
} from './inventory-supervisor-lectura.api';

/**
 * ⛔ `[ICR.UI.S]` **Normalizar lo que llega.** Un servidor desplegado sin estas rutas, o con la
 * migración pendiente, contesta `[]`, `{}` o un objeto sin los campos del contrato (auditoría visual
 * del PM, pm-34: «Algo falló en esta pantalla», `reading 'length'`). Regla: una forma inesperada
 * NUNCA truena la pantalla. Lo que no trae la forma mínima vuelve `null` y la sección dice «No se
 * pudo leer… [Reintentar]»; lo que sí la trae se completa con listas vacías y `null`, nunca con
 * ceros inventados. ⛔ Sin el dato de ceguera, se toma CIEGA (nunca se supone abierta).
 */

type Obj = Record<string, unknown>;
const esObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const lista = <T>(x: unknown, f: (y: unknown) => T | null): T[] => (Array.isArray(x) ? x.map(f).filter((y): y is T => y !== null) : []);
const txt = (x: unknown): string | null => (typeof x === 'string' ? x : null);
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const textos = (x: unknown): string[] => lista(x, txt);
const fuente = (x: unknown): FuenteDeHora => (x === 'telefono' ? 'telefono' : 'llegada');
const sub = (x: unknown, k: string): Obj | null => (esObj(x) && esObj(x[k]) ? (x[k] as Obj) : null);

function producto(x: unknown): ProductoDelNivel | null {
  if (!esObj(x) || !txt(x['item_id'])) return null;
  const cs = Array.isArray(x['cantidades'])
    ? lista(x['cantidades'], (c) => {
        const q = esObj(c) ? num(c['cantidad']) : null;
        return esObj(c) && q !== null ? { cantidad: q, unidad: txt(c['unidad']) ?? 'sin unidad' } : null;
      })
    : null;
  return { item_id: txt(x['item_id']) ?? '', producto: txt(x['producto']) ?? 'producto sin nombre', sku: txt(x['sku']), unidades: textos(x['unidades']), cantidades: cs, por: textos(x['por']) };
}

function delMapa(x: unknown): ProductoDelMapa | null {
  if (!esObj(x) || !txt(x['item_id'])) return null;
  return { item_id: txt(x['item_id']) ?? '', producto: txt(x['producto']) ?? 'producto sin nombre', sku: txt(x['sku']), presentacion: txt(x['presentacion']) };
}

const ESTADOS_NIVEL: readonly string[] = ['contado', 'vacio', 'lo_cuenta_otro', 'pendiente'];
const ESTADOS_VUELTA: readonly string[] = ['sin_fila', 'libre', 'tomada', 'cerrada', 'vacio_confirmado'];

function nivel(x: unknown): NivelDelDesglose | null {
  if (!esObj(x) || !txt(x['bin_id'])) return null;
  const v = sub(x, 'vacio');
  const d = sub(x, 'dueno');
  const u = sub(x, 'ultima_captura');
  const horaU = u ? txt(u['hora']) : null;
  return {
    bin_id: txt(x['bin_id']) ?? '',
    codigo: txt(x['codigo']) ?? '—',
    nivel: num(x['nivel']),
    estado: ESTADOS_NIVEL.includes(String(x['estado'])) ? (x['estado'] as EstadoDelNivel) : 'pendiente',
    vacio: v ? { por: txt(v['por']), en: txt(v['en']) ?? '' } : null,
    capturados: lista(x['capturados'], producto),
    sin_capturar: lista(x['sin_capturar'], delMapa),
    lo_cuenta_otro: lista(x['lo_cuenta_otro'], (o) =>
      esObj(o) && txt(o['item_id'])
        ? { item_id: txt(o['item_id']) ?? '', producto: txt(o['producto']) ?? 'producto sin nombre', dejado_por: txt(o['dejado_por']), en: txt(o['en']) ?? '', ya_lo_conto_otra_persona: o['ya_lo_conto_otra_persona'] === true }
        : null,
    ),
    dueno: d ? { nombre: txt(d['nombre']) ?? 'sin nombre', desde: txt(d['desde']) ?? '', cerrado_en: txt(d['cerrado_en']), es_ayuda: d['es_ayuda'] === true } : null,
    ultima_captura: u && horaU ? { hora: horaU, fuente: fuente(u['fuente']) } : null,
  };
}

function vuelta(v: unknown): VueltaDelDesglose | null {
  const n = esObj(v) ? num(v['vuelta']) : null;
  if (!esObj(v) || n === null) return null;
  const niveles = lista(v['niveles'], nivel);
  const cuenta = (s: EstadoDelNivel): number => niveles.filter((x) => x.estado === s).length;
  return {
    vuelta: n,
    estado: ESTADOS_VUELTA.includes(String(v['estado'])) ? (v['estado'] as VueltaDelDesglose['estado']) : 'sin_fila',
    ciega: v['ciega'] !== false,
    tiene: txt(v['tiene']),
    desde: txt(v['desde']),
    niveles,
    sin_nivel: lista(v['sin_nivel'], producto),
    sin_nivel_sin_capturar: lista(v['sin_nivel_sin_capturar'], delMapa),
    // El resumen se recalcula de los niveles que llegaron: nunca una cifra que no se ve.
    resumen: { de: niveles.length, contados: cuenta('contado'), vacios: cuenta('vacio'), lo_cuenta_otro: cuenta('lo_cuenta_otro'), pendientes: cuenta('pendiente') },
  };
}

/** El desglose de un anaquel, o `null` si no trae la forma mínima (`anaquel` y `vueltas` como lista). */
export function normalizarDesglose(x: unknown): DesgloseDelAnaquel | null {
  const a = sub(x, 'anaquel');
  if (!esObj(x) || !a || !Array.isArray(x['vueltas'])) return null;
  return {
    folio: txt(x['folio']) ?? '',
    anaquel: { id: txt(a['id']), codigo: txt(a['codigo']) ?? '—', zona: txt(a['zona']) },
    leida_en: txt(x['leida_en']) ?? '',
    vueltas: lista(x['vueltas'], vuelta),
    niveles_medidos: x['niveles_medidos'] === true,
    mapa_medido: x['mapa_medido'] === true,
    ayudantes_medidos: x['ayudantes_medidos'] === true,
    no_medido: textos(x['no_medido']),
  };
}

function captura(c: unknown): CapturaEnVivo | null {
  if (!esObj(c)) return null;
  const id = txt(c['scan_uuid']);
  const hora = txt(c['hora']);
  if (!id || !hora) return null;
  const q = sub(c, 'cantidad');
  const qn = q ? num(q['cantidad']) : null;
  return {
    scan_uuid: id,
    hora,
    fuente_hora: fuente(c['fuente_hora']),
    llego: txt(c['llego']) ?? hora,
    vuelta: num(c['vuelta']) ?? 1,
    persona: txt(c['persona']) ?? 'sin nombre',
    producto: txt(c['producto']) ?? 'producto sin nombre',
    sku: txt(c['sku']),
    nivel: txt(c['nivel']),
    tipo: c['tipo'] === 'suma' || c['tipo'] === 'deshace' ? c['tipo'] : 'reemplaza',
    deshecha: c['deshecha'] === true,
    cantidad: q && qn !== null ? { cantidad: qn, unidad: txt(q['unidad']) ?? 'sin unidad' } : null,
  };
}

/** Las capturas en vivo, o `null` si no traen la forma mínima (`capturas` como lista). */
export function normalizarEnVivo(x: unknown): CapturasEnVivo | null {
  if (!esObj(x) || !Array.isArray(x['capturas'])) return null;
  const a = sub(x, 'anaquel');
  const capturas = lista(x['capturas'], captura);
  return {
    folio: txt(x['folio']) ?? '',
    anaquel: { id: a ? txt(a['id']) : null, codigo: (a ? txt(a['codigo']) : null) ?? '—', zona: a ? txt(a['zona']) : null },
    leida_en: txt(x['leida_en']) ?? new Date().toISOString(),
    // Sin el dato, abierta: se dice «no se muestran cantidades».
    vueltas_abiertas: Array.isArray(x['vueltas_abiertas']) ? lista(x['vueltas_abiertas'], num) : [1],
    capturas,
    total: num(x['total']) ?? capturas.length,
    no_medido: textos(x['no_medido']),
  };
}

function tramo(t: unknown): TramoDelRecorrido | null {
  if (!esObj(t)) return null;
  return {
    aisle_id: txt(t['aisle_id']),
    codigo: txt(t['codigo']) ?? '—',
    zona: txt(t['zona']),
    vuelta: num(t['vuelta']) ?? 1,
    inicio: txt(t['inicio']),
    fin: txt(t['fin']),
    estado: t['estado'] === 'contando' || t['estado'] === 'cerrado' ? t['estado'] : 'dejado',
    capturas: num(t['capturas']) ?? 0,
    niveles: textos(t['niveles']),
    ayuda: t['ayuda'] === true,
  };
}

function persona(p: unknown): PersonaDelPiso | null {
  if (!esObj(p)) return null;
  const id = txt(p['user_id']);
  if (!id) return null;
  const ah = sub(p, 'ahora');
  const niv = ah ? sub(ah, 'nivel') : null;
  const nivCod = niv ? txt(niv['codigo']) : null;
  const u = sub(p, 'ultima_captura');
  const uHora = u ? txt(u['hora']) : null;
  const uMin = u ? num(u['minutos']) : null;
  return {
    user_id: id,
    nombre: txt(p['nombre']) ?? 'sin nombre',
    ahora: ah
      ? { aisle_id: txt(ah['aisle_id']), codigo: txt(ah['codigo']) ?? '—', zona: txt(ah['zona']), vuelta: num(ah['vuelta']) ?? 1, desde: txt(ah['desde']), nivel: niv && nivCod ? { codigo: nivCod, nivel: num(niv['nivel']) } : null, ayuda: ah['ayuda'] === true }
      : null,
    ultima_captura: u && uHora && uMin !== null ? { hora: uHora, fuente: fuente(u['fuente']), minutos: uMin } : null,
    capturas_hoy: num(p['capturas_hoy']) ?? 0,
    con_hora_del_telefono: num(p['con_hora_del_telefono']) ?? 0,
    por_hora: lista(p['por_hora'], (h) => {
      const hh = esObj(h) ? txt(h['hora']) : null;
      const n = esObj(h) ? num(h['capturas']) : null;
      return hh && n !== null ? { hora: hh, capturas: n } : null;
    }),
    ritmo: num(p['ritmo']),
    recorrido: lista(p['recorrido'], tramo),
    zonas: textos(p['zonas']),
  };
}

/** La gente, o `null` si no trae la forma mínima (`personas` como lista). */
export function normalizarGente(x: unknown): GenteDelFolio | null {
  if (!esObj(x) || !Array.isArray(x['personas'])) return null;
  const al = sub(x, 'alcance');
  return {
    folio: txt(x['folio']) ?? '',
    leida_en: txt(x['leida_en']) ?? '',
    dia: txt(x['dia']) ?? '',
    alcance: { rol: al?.['rol'] === 'capitan' ? 'capitan' : 'supervisor', zonas: al && Array.isArray(al['zonas']) ? textos(al['zonas']) : null },
    no_medido: textos(x['no_medido']),
    personas: lista(x['personas'], persona),
  };
}
