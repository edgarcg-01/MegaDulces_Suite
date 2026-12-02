/**
 * `[ICR.Z1.6]` La lógica pura del panel del supervisor (sin Angular, para probarla sola).
 *
 * Todo lo que la pantalla DERIVA de la cola y de la compuerta vive aquí: el estado de cada anaquel
 * (con texto, nunca sólo color), el avance por vuelta en UBICACIONES (no en productos: es la cifra
 * que firma el acta), «la vuelta 1 terminó» y qué ve cada quien según su zona.
 */

/** Minutos sin capturar a partir de los cuales una persona está «detenida» (PM, 2026-12-02). */
export const MINUTOS_DETENIDO = 15;

/** Un renglón del tablero de la cola (`GET …/rack/board`), lo que este panel usa. */
export interface FilaDeCola {
  aisle_id: string | null;
  code: string;
  pass: number;
  status: string;
  holder: { user_id: string; name: string } | null;
  taken_at: string | null;
  minutos_tomado: number | null;
  minutos_sin_capturar: number | null;
  productos_capturados: number;
  closed_empty?: boolean | null;
  /** `[ICR.UI.S]` De qué reloj salen los minutos: el del teléfono (lecturas del supervisor) o la llegada (la cola). */
  fuente_minutos?: 'telefono' | 'llegada';
}

export type EstadoAnaquel =
  | 'sin_empezar'
  | 'v1_en_curso'
  | 'v1_cerrada'
  | 'v2_en_curso'
  | 'v2_cerrada'
  | 'vacio_confirmado'
  | 'detenido';

/** El texto de cada estado: el color nunca va solo. */
export const TEXTO_ESTADO: Readonly<Record<EstadoAnaquel, string>> = {
  // `[ICR.UI.J]` Vocabulario del piso: «primer / segundo conteo», no «vuelta».
  sin_empezar: 'Sin empezar',
  v1_en_curso: 'Contando el primer conteo',
  v1_cerrada: 'Cerrado en el primer conteo',
  v2_en_curso: 'Contando el segundo conteo',
  v2_cerrada: 'Cerrado en el segundo conteo',
  vacio_confirmado: 'Vacío confirmado',
  // ⛔ `[ICR.UI.J]` NO «Detenido»: los minutos cuentan desde que la captura LLEGÓ al servidor, no
  // desde que se tomó en el teléfono (esa hora la agrega otro frente). Un contador sin señal sigue
  // contando y aquí se vería «detenido»: se dice lo que se sabe, no lo que se supone.
  detenido: 'Sin capturas recibidas',
};

/**
 * `[ICR.UI.11]` El estado en el CUADRO del mapa, en una o dos palabras (el largo va en el aria-label).
 * El conteo se lee del título del mapa y del color; «2.º» sólo cuando ya es el segundo.
 */
export const TEXTO_CORTO: Readonly<Record<EstadoAnaquel, string>> = {
  sin_empezar: 'Sin empezar',
  v1_en_curso: 'Contando',
  v1_cerrada: 'Cerrado',
  v2_en_curso: 'Contando 2.º',
  v2_cerrada: 'Cerrado 2.º',
  vacio_confirmado: 'Vacío',
  detenido: 'Sin capturas',
};

/** `[ICR.UI.J]` El ícono de cada estado (contrato §2.5: texto + ícono + color, nunca sólo color). */
export const ICONO_ESTADO: Readonly<Record<EstadoAnaquel, string>> = {
  sin_empezar: 'pi-circle',
  v1_en_curso: 'pi-user',
  v1_cerrada: 'pi-check',
  v2_en_curso: 'pi-user',
  v2_cerrada: 'pi-check-circle',
  vacio_confirmado: 'pi-minus-circle',
  detenido: 'pi-exclamation-triangle',
};

/** `[ICR.UI.J]` «primer conteo» / «segundo conteo». */
export function nombreDelConteo(pass: number): string {
  return pass >= 2 ? 'segundo conteo' : 'primer conteo';
}

/** `[ICR.UI.J]` En qué conteo va el folio, para el ancla (contrato §2.1). */
export function textoDeConteos(pass: number | null | undefined, dobleCiego: boolean): string {
  if (!dobleCiego) return 'Un solo conteo';
  return (pass ?? 1) >= 2 ? 'Primer conteo → segundo en curso' : 'Primer conteo en curso';
}

/**
 * `[ICR.UI.J]` La edad del dato, SIEMPRE dicha («Dato de hace 12 s»); pasado el límite, `viejo`
 * (la pantalla la pinta en rojo y ofrece Actualizar). Sin hora legible también es viejo: no se sabe.
 */
export function edadDelDato(iso: string | null, ahora: number, limiteSeg = 60): { texto: string; viejo: boolean } {
  if (!iso) return { texto: 'Todavía sin dato leído', viejo: false };
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return { texto: 'Dato sin hora de lectura', viejo: true };
  return { texto: `Dato de ${haceCuanto(iso, ahora)}`, viejo: ahora - t > limiteSeg * 1000 };
}

/** ¿Se acabaron los anaqueles de ESTE conteo? (todos los que se ven, cerrados en ese pase). */
export function conteoTermino(anaqueles: readonly AnaquelDelMapa[], cola: readonly FilaDeCola[], pass: number): boolean {
  if (anaqueles.length === 0) return false;
  // ⭐ [ICR.UI.16] Tampoco termina mientras quede abierto un anaquel de una vuelta ANTERIOR (el folio se
  // puede forzar a la 2.ª con anaqueles de la 1.ª todavía tomados: INV-2026-00023, 2-dic).
  if (abiertosDeVueltaAnterior(anaqueles, cola, pass) > 0) return false;
  return anaqueles.every((a) => cola.some((f) => f.aisle_id === a.id && f.pass === pass && f.status === 'done'));
}

/**
 * ⭐⭐ `[ICR.UI.16]` Anaqueles (del alcance) con trabajo SIN CERRAR en una vuelta anterior a la del folio.
 * Edgar, 2-dic: «empezó la fase 2 sin supervisión de los supervisores» — la cola entrega la 2.ª vuelta de
 * un anaquel en cuanto cierra su 1.ª, y el folio se puede forzar a la 2.ª con anaqueles de la 1.ª abiertos.
 * El montón (`id === null`) no cuenta: no es un anaquel. Puro.
 */
export function abiertosDeVueltaAnterior(anaqueles: readonly AnaquelDelMapa[], cola: readonly FilaDeCola[], pass: number): number {
  if (pass <= 1) return 0;
  const ids = new Set(anaqueles.filter((a) => a.id !== null).map((a) => a.id));
  return new Set(cola.filter((f) => f.pass < pass && f.status !== 'done' && ids.has(f.aisle_id)).map((f) => f.aisle_id)).size;
}

/**
 * ⭐ `[ICR.UI.16]` El texto corto del cuadro diciendo la VUELTA cuando no es la del folio, para que el
 * supervisor vea quién cuenta en otra vuelta: con el folio en la 1.ª, «Contando 2.º»; con el folio en la 2.ª,
 * un anaquel de la 1.ª todavía abierto dice «Contando 1.º» y uno cerrado en la 1.ª sin empezar la 2.ª,
 * «Sin empezar 2.º». Puro.
 */
export function textoCortoEnVuelta(estado: EstadoAnaquel, pass: number): string {
  if (pass >= 2) {
    if (estado === 'v1_en_curso') return 'Contando 1.º';
    if (estado === 'v1_cerrada') return 'Sin empezar 2.º';
    if (estado === 'sin_empezar') return 'Falta el 1.º';
  }
  return TEXTO_CORTO[estado];
}

/**
 * `[ICR.UI.J]` La UNA línea de «qué hacer ahora» (contrato §2.2), en orden de prioridad: no se
 * pudo leer → lo que espera → se acabó el conteo (recuento o firma) → todo en orden con su cifra.
 */
export function queHacerAhora(x: {
  cola: Lectura;
  afirmable: boolean;
  avisos: number;
  pass: number;
  termino: boolean;
  compuertaVerde: boolean;
  actaFirmada: boolean;
  cerradas: number;
  de: number;
}): string {
  const conteo = nombreDelConteo(x.pass);
  if (x.cola === 'error') return 'No se pudo leer la cola de anaqueles: toca «Reintentar».';
  if (x.cola === 'cargando') return 'Leyendo la cola de anaqueles…';
  if (x.avisos > 0) return x.avisos === 1 ? '1 cosa te espera: mírala en «Atiende ahora».' : `${x.avisos} cosas te esperan: míralas en «Atiende ahora».`;
  if (!x.afirmable) return 'No se pudo leer todo: toca «Reintentar» antes de dar algo por terminado.';
  if (x.termino && x.actaFirmada) return `El acta del ${conteo} ya está firmada.`;
  if (x.termino && x.compuertaVerde) return `Las cinco revisiones están cumplidas: firma el acta del ${conteo}.`;
  if (x.termino) return `Se acabaron los anaqueles del ${conteo}: reparte la hoja de recuento.`;
  return `Todo en orden: ${x.cerradas} de ${x.de} ${x.de === 1 ? 'anaquel' : 'anaqueles'} cerrados en el ${conteo}.`;
}

/** Un renglón de avance: la cifra va aparte para ir en negritas. */
export interface LineaDeAvance { antes: string; cifra: string; despues: string }

/**
 * `[ICR.UI.J]` El avance en DOS renglones de texto (contrato §2.4): «Primer conteo: 31 de 40
 * anaqueles cerrados (2 vacíos)» · «Segundo conteo: 9 de 40 anaqueles cerrados». El segundo, sólo
 * si el folio se cuenta dos veces; su universo es el mismo mapa (cada anaquel se cuenta dos veces).
 */
export function lineasDeAvance(cola: readonly FilaDeCola[], ids: ReadonlySet<string | null>, total: number, dobleCiego: boolean): LineaDeAvance[] {
  const pase = (n: number) => cola.filter((f) => f.pass === n && ids.has(f.aisle_id) && f.status === 'done');
  const p1 = pase(1);
  const vacios = p1.filter((f) => f.closed_empty === true).length;
  const anaq = (n: number) => (n === 1 ? 'anaquel cerrado' : 'anaqueles cerrados');
  const out: LineaDeAvance[] = [{
    antes: 'Primer conteo: ',
    cifra: `${p1.length} de ${total}`,
    despues: ` ${anaq(total)}${vacios ? ` (${vacios} ${vacios === 1 ? 'vacío' : 'vacíos'})` : ''}`,
  }];
  if (dobleCiego) out.push({ antes: 'Segundo conteo: ', cifra: `${pase(2).length} de ${total}`, despues: ` ${anaq(total)}` });
  return out;
}

/** `[ICR.UI.J]` La línea del aviso: lo que se sabe (minutos sin RECIBIR) y la duda honesta. */
export function textoSinCapturas(minutos: number | null, fuente?: 'telefono' | 'llegada'): string {
  // `[ICR.UI.S]` Con la hora del TELÉFONO se sabe cuándo capturó de verdad (aunque haya subido tarde).
  if (fuente === 'telefono' && minutos != null) return `Sin capturas hace ${minutos} min (hora de su teléfono)`;
  return minutos == null
    ? 'Sin capturas recibidas (puede estar sin señal)'
    : `Sin capturas recibidas hace ${minutos} min (puede estar sin señal)`;
}

/** Cómo terminó la lectura de una fuente del panel. `cargando` = todavía no contesta. */
export type Lectura = 'cargando' | 'ok' | 'error';

/**
 * ⛔ `[ICR.UI.J]` ¿Se puede afirmar «Nada pendiente»? Sólo si la cola Y las cajas sin piezas por
 * caja se leyeron. Con una lectura fallida (o que no ha llegado), la lista vacía NO es «nada»: es
 * «no sé» — y se dibuja «—», nunca un cero ni un «todo bien» (regla 11).
 */
export function avisosAfirmables(cola: Lectura, sinEquivalencia: Lectura): boolean {
  return cola === 'ok' && sinEquivalencia === 'ok';
}

/** `[ICR.UI.J]` Por qué «Fijar» está apagado, en palabras. `null` = se puede. */
export function porQueNoFijar(piezas: number | null | undefined, motivo: string | null, ocupado: boolean): string | null {
  if (ocupado) return 'Guardando…';
  if (piezas == null) return 'Escribe cuántas piezas trae.';
  if (!motivo) return 'Elige el motivo arriba.';
  return null;
}

/**
 * `[ICR.UI.J]` Recuento en UN toque: quién recuenta este producto. Lo que se eligió para este
 * producto manda; si no, el último recontador elegido (se recuerda), salvo que ÉL lo haya contado
 * (`no_debe_recontar`, por nombre): entonces nadie, y la pantalla pide a otra persona.
 */
export function recontadorPara(
  noDebeRecontar: readonly string[] | undefined,
  ultimo: { user_id: string; nombre: string } | null,
  elegido: string | undefined,
): string | null {
  if (elegido) return elegido;
  if (!ultimo) return null;
  return (noDebeRecontar ?? []).includes(ultimo.nombre) ? null : ultimo.user_id;
}

/** Orden de la leyenda y de la barra apilada. */
export const ORDEN_ESTADOS: readonly EstadoAnaquel[] = [
  'detenido',
  'sin_empezar',
  'v1_en_curso',
  'v1_cerrada',
  'v2_en_curso',
  'v2_cerrada',
  'vacio_confirmado',
];

/** Una fila tomada está detenida si lleva más de 15 min sin capturar (o sin capturar nada desde que la tomó). */
export function filaDetenida(f: Pick<FilaDeCola, 'status' | 'minutos_sin_capturar' | 'minutos_tomado'>): boolean {
  if (f.status !== 'taken') return false;
  const silencio = f.minutos_sin_capturar ?? f.minutos_tomado;
  return silencio != null && silencio > MINUTOS_DETENIDO;
}

/** El estado de UN anaquel a partir de todas sus filas de la cola (todas las vueltas). */
export function estadoDelAnaquel(filas: readonly FilaDeCola[]): EstadoAnaquel {
  if (filas.some(filaDetenida)) return 'detenido';
  const v1 = filas.find((f) => f.pass === 1);
  const v2 = filas.find((f) => f.pass === 2);
  if (v2?.status === 'taken') return 'v2_en_curso';
  if (v2?.status === 'done') return v2.closed_empty === true ? 'vacio_confirmado' : 'v2_cerrada';
  if (v1?.status === 'taken') return 'v1_en_curso';
  if (v1?.status === 'done') return v1.closed_empty === true ? 'vacio_confirmado' : 'v1_cerrada';
  return 'sin_empezar';
}

export interface AnaquelDelMapa {
  id: string | null;
  codigo: string;
  zona: string;
  estado: EstadoAnaquel;
  /** Quién lo tiene ahora (cualquier vuelta). */
  quien: string | null;
  /** `[ICR.UI.16]` En qué vuelta lo tiene (`null` = nadie lo tiene). */
  vuelta: number | null;
  minutos_sin_capturar: number | null;
  /** `[ICR.UI.S]` De qué reloj salen los minutos. */
  fuente_minutos: 'telefono' | 'llegada';
}

/**
 * Los anaqueles del mapa con su estado. El universo es el MAPA (la compuerta), no la cola: un
 * anaquel que nunca entró a la cola existe y sale «sin empezar». El montón «sin rack» se agrega
 * sólo si está en la cola.
 */
export function anaquelesDelMapa(
  mapa: readonly { id: string; codigo: string; zona: string }[],
  cola: readonly FilaDeCola[],
): AnaquelDelMapa[] {
  const porId = new Map<string | null, FilaDeCola[]>();
  for (const f of cola) porId.set(f.aisle_id, [...(porId.get(f.aisle_id) ?? []), f]);
  const fila = (id: string | null, codigo: string, zona: string): AnaquelDelMapa => {
    const fs = porId.get(id) ?? [];
    const tomada = fs.find((f) => f.status === 'taken');
    return {
      id,
      codigo,
      zona,
      estado: estadoDelAnaquel(fs),
      quien: tomada?.holder?.name ?? null,
      vuelta: tomada ? tomada.pass : null,
      minutos_sin_capturar: tomada ? (tomada.minutos_sin_capturar ?? tomada.minutos_tomado) : null,
      fuente_minutos: tomada?.fuente_minutos ?? 'llegada',
    };
  };
  const out = mapa.map((m) => fila(m.id, m.codigo, m.zona));
  // [ICR.UI.9] El montón dicho en palabras del piso: «Fuera de anaquel», no «Sin zona · Sin rack».
  if (porId.has(null)) out.push(fila(null, 'Fuera de anaquel', '-'));
  return out;
}

/** ¿Este renglón es de las zonas que ve la persona? `zonas: null` = todas. Sin zona conocida, se muestra. */
export function enMisZonas(zonasDelRenglon: readonly string[] | undefined, zonas: readonly string[] | null): boolean {
  if (!zonas) return true;
  if (!zonasDelRenglon || zonasDelRenglon.length === 0) return true;
  return zonasDelRenglon.some((z) => zonas.includes(z));
}

export interface AvanceDeVuelta {
  vuelta: 1 | 2;
  cerradas: number;
  /** Ubicaciones que tienen esa vuelta (la vuelta 2 nace por anaquel). */
  de: number;
}

/** Ubicaciones cerradas por vuelta, sobre los anaqueles que se ven (filtrados por zona). */
export function avancePorVuelta(cola: readonly FilaDeCola[], ids: ReadonlySet<string | null>, totalMapa: number): AvanceDeVuelta[] {
  const v1 = cola.filter((f) => f.pass === 1 && ids.has(f.aisle_id));
  const v2 = cola.filter((f) => f.pass === 2 && ids.has(f.aisle_id));
  return [
    // Vuelta 1: el universo es el mapa entero (lo que no entró a la cola también falta).
    { vuelta: 1, cerradas: v1.filter((f) => f.status === 'done').length, de: Math.max(totalMapa, v1.length) },
    { vuelta: 2, cerradas: v2.filter((f) => f.status === 'done').length, de: v2.length },
  ];
}

/**
 * «La vuelta 1 terminó» (dato para el turno de comida): todas las ubicaciones del mapa que se ven
 * tienen su vuelta 1 cerrada. ⛔ Un mapa vacío no «terminó»: no hay nada que decir.
 */
export function vueltaUnoTermino(anaqueles: readonly AnaquelDelMapa[], cola: readonly FilaDeCola[]): boolean {
  if (anaqueles.length === 0) return false;
  return anaqueles.every((a) => cola.some((f) => f.aisle_id === a.id && f.pass === 1 && f.status === 'done'));
}

/**
 * Cuántos anaqueles hay por estado, para la leyenda en TEXTO. `[ICR.UI.J]` La barra apilada se
 * quitó: sus tonos suaves daban 1.01:1 entre sí en oscuro y no se distinguían.
 */
export function conteoPorEstado(anaqueles: readonly AnaquelDelMapa[]): { estado: EstadoAnaquel; n: number }[] {
  return ORDEN_ESTADOS.map((estado) => ({ estado, n: anaqueles.filter((a) => a.estado === estado).length })).filter((x) => x.n > 0);
}

/** «hace 3 min» / «hace 40 s» para la hora de «al día». */
export function haceCuanto(iso: string | null, ahora: number): string {
  if (!iso) return 'sin dato';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'sin dato';
  const s = Math.max(0, Math.round((ahora - t) / 1000));
  return s < 60 ? `hace ${s} s` : `hace ${Math.round(s / 60)} min`;
}

/**
 * `[ICR.Z1.27]` La zona del supervisor es zona + pasillo: 'TA' → «Tienda · pasillo A», 'BA' → «Bodega ·
 * pasillo A»; 'T'/'B' solas → «Tienda»/«Bodega»; '-' → «Mercancía fuera de anaquel». Gemela del servidor:
 * `rotuloDeZona` (libs/commercial/…/supervisor/zona-del-supervisor.ts), salvo el '-'.
 */
export const ROTULO_ZONA = (z: string): string => {
  if (z === '-') return 'Mercancía fuera de anaquel';
  const area = z.charAt(0) === 'T' ? 'Tienda' : z.charAt(0) === 'B' ? 'Bodega' : null;
  if (!area) return z;
  return z.length > 1 ? `${area} · pasillo ${z.slice(1)}` : area;
};

/** `[ICR.UI.S]` Las unidades de Kepler en palabras del piso (singular, plural). */
const UNIDADES_EN_PALABRAS: Readonly<Record<string, readonly [string, string]>> = {
  CJA: ['caja', 'cajas'],
  CAJ: ['caja', 'cajas'],
  PZA: ['pieza', 'piezas'],
  PZ: ['pieza', 'piezas'],
  PAQ: ['paquete', 'paquetes'],
  BTO: ['bulto', 'bultos'],
  CUB: ['cubeta', 'cubetas'],
  KG: ['kilo', 'kilos'],
  DSP: ['exhibidor', 'exhibidores'],
  EXH: ['exhibidor', 'exhibidores'],
  BOL: ['bolsa', 'bolsas'],
  FRA: ['frasco', 'frascos'],
};

/**
 * `[ICR.UI.S]` «CJA» → «cajas» (auditoría visual del PM, 🟠3: palabras, nunca siglas). Una sigla que
 * no se conoce se deja en minúsculas, tal cual: se dice lo que hay, no se inventa.
 */
export function unidadEnPalabras(unidad: string | null | undefined, cantidad = 2): string {
  const u = (unidad ?? '').trim();
  if (!u || u === 'sin unidad') return 'sin unidad';
  const p = UNIDADES_EN_PALABRAS[u.toUpperCase()];
  if (!p) return u.toLowerCase();
  return Math.abs(cantidad) === 1 ? p[0] : p[1];
}

/** «cajas», «cajas y piezas», «cajas, piezas y paquetes» (sin repetir). */
export function listaEnPalabras(xs: readonly string[]): string {
  const u = [...new Set(xs)];
  if (u.length <= 1) return u[0] ?? '';
  return `${u.slice(0, -1).join(', ')} y ${u[u.length - 1]}`;
}

/** Lo mínimo de una persona de `GET …/supervisor/people` que usa la cola. */
export interface UltimaDeLaPersona {
  user_id: string;
  ultima_captura: { hora: string; fuente: 'telefono' | 'llegada'; minutos: number } | null;
}

/**
 * ⭐ `[ICR.UI.S]` **«Sin capturas hace N min» con la hora del TELÉFONO.** La cola (A) mide desde que
 * la última captura LLEGÓ: una tanda que sube tarde parece recién capturada y un teléfono sin señal
 * parece parado. Aquí, para cada anaquel tomado, se toman los minutos desde la última captura de quien
 * lo tiene por la hora de su teléfono (lectura de la gente), sin pasar de los minutos desde que tomó
 * el anaquel (antes de eso estaba en otro). Los minutos avanzan con el reloj de esta pantalla desde
 * que se leyó el dato. Sin dato de la persona, o si su última hora es la de llegada, queda lo de la cola.
 */
export function minutosConHoraDelTelefono(
  cola: readonly FilaDeCola[],
  gente: readonly UltimaDeLaPersona[] | null,
  recibidoEn: number,
  ahora: number,
): FilaDeCola[] {
  if (!gente?.length) return [...cola];
  const corre = Math.max(0, Math.floor((ahora - recibidoEn) / 60_000));
  return cola.map((f) => {
    if (f.status !== 'taken' || !f.holder) return f;
    const u = gente.find((p) => p.user_id === f.holder?.user_id)?.ultima_captura;
    if (!u || u.fuente !== 'telefono') return f;
    const tel = u.minutos + corre;
    const tomado = f.minutos_tomado;
    return { ...f, minutos_sin_capturar: tomado != null ? Math.min(tel, tomado) : tel, fuente_minutos: 'telefono' };
  });
}

/** `[ICR.UI.S]` El estado de un nivel en palabras del piso. */
export function textoDelNivel(estado: 'contado' | 'vacio' | 'lo_cuenta_otro' | 'pendiente'): string {
  return estado === 'contado' ? 'Contado' : estado === 'vacio' ? 'Vacío' : estado === 'lo_cuenta_otro' ? 'Lo cuenta otra persona' : 'Falta contar';
}

/** `[ICR.UI.S]` «Suma» / «Corrige» / «Deshizo» (la captura en vivo, en palabras). */
export function textoDelTipo(tipo: 'suma' | 'reemplaza' | 'deshace'): string {
  return tipo === 'suma' ? 'Sumó' : tipo === 'reemplaza' ? 'Capturó' : 'Deshizo una captura';
}

/** `[ICR.UI.S]` «llegó 25 min después»: sólo si subió más de 2 min tarde (sin señal en el piso). */
export function llegoTarde(hora: string, llego: string): string | null {
  const d = Date.parse(llego) - Date.parse(hora);
  if (!Number.isFinite(d) || d <= 120_000) return null;
  return `llegó ${Math.round(d / 60_000)} min después`;
}

/**
 * ⭐⭐ `[ICR.UI.14]` **Una frase y UNA acción, según la fase del folio** (Edgar, 2-dic: «hagámosla ya»;
 * diseño «lo que debe ver el supervisor»). La pantalla no enseña nada que todavía no se pueda atender.
 *
 *  · vuelta1 / vuelta2: cuántos anaqueles van cerrados y lo que hay por resolver; al cerrarse todos los
 *    del 1.er conteo ciego → «Empezar el 2.º conteo».
 *  · antes_de_firmar: se cerraron todos los anaqueles del último conteo → «Firmar el acta»; ya firmada →
 *    «Pasar a revisar diferencias».
 *  · revision / cerrado: sólo la frase (las diferencias se explican en la tabla del folio).
 *  · sin_dato: no se pudo leer la cola → «—», nunca un avance inventado (regla 11).
 */
export type FaseDelSupervisor = 'sin_dato' | 'vuelta1' | 'vuelta2' | 'antes_de_firmar' | 'revision' | 'cerrado';
export type AccionDelSupervisor = 'segundo_conteo' | 'firmar' | 'a_revision' | null;

export function faseDelSupervisor(x: {
  lectura: Lectura;
  status: string | null | undefined;
  pass: number;
  dobleCiego: boolean;
  termino: boolean;
  actaFirmada: boolean;
  porResolver: number;
  cerradas: number;
  de: number;
  /** `[ICR.UI.16]` Anaqueles con trabajo sin cerrar de una vuelta anterior (folio forzado). */
  abiertosAnterior?: number;
}): { fase: FaseDelSupervisor; frase: string; accion: AccionDelSupervisor; textoAccion: string | null } {
  const nada = { accion: null, textoAccion: null } as const;
  if (x.status === 'cancelled') return { fase: 'cerrado', frase: 'Folio cancelado.', ...nada };
  if (x.status === 'reconciled' || x.status === 'closed' || x.status === 'applied')
    return { fase: 'cerrado', frase: 'Folio cerrado.', ...nada };
  if (x.status === 'review')
    return { fase: 'revision', frase: 'Conteo terminado: falta explicar las diferencias en la tabla del folio.', ...nada };
  if (x.lectura !== 'ok' || !x.status) return { fase: 'sin_dato', frase: '—', ...nada };
  const pendientes = x.porResolver > 0 ? ` · ${x.porResolver} ${x.porResolver === 1 ? 'cosa' : 'cosas'} por resolver` : '';
  const ultimo = !(x.pass === 1 && x.dobleCiego);
  const nombre = x.pass === 1 ? '1.er conteo' : '2.º conteo';
  const ab = x.abiertosAnterior ?? 0;
  const anterior = ab > 0 ? `Quedan ${ab} ${ab === 1 ? 'anaquel' : 'anaqueles'} del 1.er conteo · ` : '';
  if (!x.termino)
    return { fase: x.pass === 1 ? 'vuelta1' : 'vuelta2', frase: `${anterior}${nombre}: ${x.cerradas} de ${x.de} anaqueles cerrados${pendientes}.`, ...nada };
  if (!ultimo)
    return { fase: 'vuelta1', frase: `Se cerraron los ${x.de} anaqueles del 1.er conteo${pendientes}.`, accion: 'segundo_conteo', textoAccion: 'Empezar el 2.º conteo' };
  if (x.actaFirmada)
    return { fase: 'antes_de_firmar', frase: `Acta del ${nombre} firmada.`, accion: 'a_revision', textoAccion: 'Pasar a revisar diferencias' };
  return { fase: 'antes_de_firmar', frase: `Se cerraron los ${x.de} anaqueles del ${nombre}${pendientes}.`, accion: 'firmar', textoAccion: 'Firmar el acta' };
}
