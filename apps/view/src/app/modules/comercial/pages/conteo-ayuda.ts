/**
 * ⭐⭐ `[ICR.Z1.16]` — **Ayuda automática por niveles**, del lado de la pantalla del contador. Las
 * reglas y los textos, sin Angular (la pantalla arrastra `@zxing/browser` y Capacitor y no se monta
 * en una prueba): así se prueban de verdad.
 *
 * Decisión 22 del PM (pregunta de Edgar, 2026-12-02: *«¿qué pasa cuando hay gente libre y sólo
 * quedan anaqueles tomados?»*). La cola le asigna sola a quien quedó libre la mitad superior de los
 * niveles pendientes del anaquel con más niveles por contar.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas antes de la plantilla ─────────────────
 *  1. **Qué ve y en qué orden.** Quien AYUDA: una ventana que no se puede pasar por alto con dónde ir
 *     y qué niveles le tocan —«Ayuda en TC06: niveles 4 y 5 (Laura cuenta del 1 al 3)»— y un solo
 *     botón, «Voy». Después, la pantalla de siempre con el ancla en su primer nivel. La DUEÑA: una
 *     ventana «Te ayuda Pedro con los niveles 4 y 5» con un botón «Entendido»; su tira marca esos
 *     niveles como de Pedro.
 *  2. **Qué no ve.** Cantidades de nadie (el conteo es ciego), ni un selector de anaquel o de nivel
 *     para elegir: la cola decide, sin elegir. Ni el botón «Unirme», que la decisión retira.
 *  3. **Accesibilidad.** Cero toques para recibir la ayuda (llega con «Dame el siguiente»); un toque
 *     para cerrar cada aviso. Los niveles de otra persona se dicen con texto («lo cuenta Pedro»),
 *     no sólo con color. La ventana es un `role="alertdialog"` con el foco en su botón.
 *  4. **Ligas.** La cola (`POST rack/next`) entrega la ayuda; `GET rack/reparto` avisa a la dueña;
 *     la captura rechaza el nivel ajeno (409 `NIVEL_DE_OTRO`); «Terminé» cierra sólo lo suyo.
 *  5. **¿Le toca a esta pantalla?** Sí: es del contador. Quien pasa a recontador lo ve el
 *     supervisor en «Atiende ahora» (`GET rack/en-espera`).
 */

/** Un nivel como lo publica el servidor. */
export interface NivelDeAyuda {
  bin_id: string;
  code: string;
  nivel: number | null;
}

/** `estado: 'ayuda'` de la cola: lo que le toca a quien ayuda. */
export interface AyudaDeLaCola {
  aisle_id: string;
  code: string;
  pass: number;
  mis_niveles: NivelDeAyuda[];
  dueno: { user_id: string; nombre: string };
  niveles_del_dueno: NivelDeAyuda[];
  desde: string;
  /** La tira completa del anaquel con el estado de cada nivel (la pantalla la usa como la de su anaquel). */
  niveles?: (NivelDeAyuda & { estado: 'contado' | 'vacio' | 'pendiente' })[];
}

/** `rack.reparto` de la cola o de `GET rack/reparto`: quién más cuenta en mi anaquel. */
export interface RepartoDeLaCola {
  partido: boolean;
  mis_niveles: string[];
  otros: { user_id: string; nombre: string; niveles: NivelDeAyuda[]; desde: string; cerrado: boolean }[];
}

/** `cerrado.mi_parte` de «Terminé» cuando el anaquel sigue con otra persona. */
export interface MiParteCerrada {
  aisle_id: string;
  pass: number;
  niveles: { total: number; contados: number; vacios: number };
  sigue_contando: { user_id: string; nombre: string; niveles: NivelDeAyuda[] }[];
  paso_a: { user_id: string; nombre: string } | null;
}

/** Código estable del 409 de la captura en un nivel ajeno (lo pone el servidor). */
export const NIVEL_DE_OTRO = 'NIVEL_DE_OTRO';

/** El texto de la decisión 22 para quien ya no tiene nada que repartir. */
export const TEXTO_RECONTADOR = 'Ya no quedan anaqueles por repartir: ve con tu supervisor por la lista de recuento';

/** Los números de los niveles, en orden (un nivel sin número usa su etiqueta). */
function numeros(niveles: readonly NivelDeAyuda[]): string[] {
  return [...niveles]
    .sort((a, b) => (a.nivel ?? Number.POSITIVE_INFINITY) - (b.nivel ?? Number.POSITIVE_INFINITY) || a.code.localeCompare(b.code))
    .map((n) => (n.nivel != null ? String(n.nivel) : n.code));
}

/** «4», «4 y 5», «3, 4 y 5». */
function enumerar(xs: readonly string[]): string {
  if (xs.length <= 1) return xs[0] ?? '';
  return `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}

/** «nivel 5» · «niveles 4 y 5» · «niveles 3, 4 y 5». Sin niveles, cadena vacía. */
export function listaDeNiveles(niveles: readonly NivelDeAyuda[]): string {
  const xs = numeros(niveles);
  if (!xs.length) return '';
  return xs.length === 1 ? `nivel ${xs[0]}` : `niveles ${enumerar(xs)}`;
}

/** «del 1 al 3» si son seguidos (3 o más) · «el 1» · «el 1 y el 2» · «los niveles 1 y 3». */
export function rangoDeNiveles(niveles: readonly NivelDeAyuda[]): string {
  const xs = numeros(niveles);
  if (!xs.length) return '';
  if (xs.length === 1) return `el ${xs[0]}`;
  const ns = xs.map(Number);
  const seguidos = ns.every((n, i) => Number.isInteger(n) && (i === 0 || n === ns[i - 1] + 1));
  if (seguidos && xs.length === 2) return `el ${xs[0]} y el ${xs[1]}`;
  if (seguidos) return `del ${xs[0]} al ${xs[xs.length - 1]}`;
  return `los niveles ${enumerar(xs)}`;
}

/** Título y línea de la ventana de quien ayuda: «Ayuda en TC06: niveles 4 y 5 (Laura cuenta del 1 al 3)». */
export function textoDeAyuda(a: AyudaDeLaCola): string {
  const suyo = rangoDeNiveles(a.niveles_del_dueno);
  return `Ayuda en ${a.code}: ${listaDeNiveles(a.mis_niveles)}${suyo ? ` (${a.dueno.nombre} cuenta ${suyo})` : ''}`;
}

/** La instrucción de la ventana de quien ayuda: a dónde ir y qué escanear primero. */
export function primerPasoDeAyuda(a: AyudaDeLaCola): string {
  const primero = numeros(a.mis_niveles)[0];
  return primero ? `Ve al anaquel ${a.code} y escanea la etiqueta del nivel ${primero}` : `Ve al anaquel ${a.code}`;
}

/** El aviso a la dueña: «Te ayuda Pedro con los niveles 4 y 5». */
export function avisoALaDuena(otro: { nombre: string; niveles: readonly NivelDeAyuda[] }): string {
  return `Te ayuda ${otro.nombre} con ${otro.niveles.length === 1 ? 'el' : 'los'} ${listaDeNiveles(otro.niveles)}`;
}

/** El rechazo de un nivel ajeno: «Ese nivel lo cuenta Pedro». */
export function textoNivelDeOtro(nombre: string | null | undefined): string {
  return nombre ? `Ese nivel lo cuenta ${nombre}` : 'Ese nivel lo cuenta otra persona';
}

/** Lo que dice «Terminé» cuando el anaquel sigue con alguien más. */
export function textoDeMiParte(p: MiParteCerrada, code: string): string {
  const siguen = p.sigue_contando
    .map((s) => `${s.nombre} sigue con ${s.niveles.length === 1 ? 'el' : 'los'} ${listaDeNiveles(s.niveles)}`)
    .join('; ');
  return `Cerraste tus niveles de ${code}.${siguen ? ` ${siguen}.` : ''}`;
}

/**
 * Los avisos a la dueña que todavía no vio. La llave cambia si cambian los niveles cedidos o la
 * persona: un segundo reparto se vuelve a anunciar; el mismo no.
 */
export function llaveDelAviso(aisleId: string | null, pass: number, otro: { user_id: string; niveles: readonly NivelDeAyuda[] }): string {
  return `${aisleId ?? 'sin-rack'}|${pass}|${otro.user_id}|${otro.niveles.map((n) => n.bin_id).sort().join(',')}`;
}

export function avisosNuevos(
  rack: { aisle_id: string | null; pass: number; reparto?: RepartoDeLaCola | null } | null | undefined,
  vistos: ReadonlySet<string>,
): { llave: string; texto: string }[] {
  const r = rack?.reparto;
  if (!rack || !r?.partido) return [];
  return r.otros
    .filter((o) => !o.cerrado && o.niveles.length)
    .map((o) => ({ llave: llaveDelAviso(rack.aisle_id, rack.pass, o), texto: avisoALaDuena(o) }))
    .filter((a) => !vistos.has(a.llave));
}

/**
 * ⛔ **Antes de mandar la captura**, el teléfono ya sabe si ese nivel es de otra persona (también sin
 * señal): devuelve su nombre, o `null` si es mío o el anaquel no está partido. El servidor lo vuelve
 * a revisar (409 `NIVEL_DE_OTRO`): esto sólo evita el viaje y dice el nombre al instante.
 */
export function duenoAjenoDelNivel(binId: string | null | undefined, reparto: RepartoDeLaCola | null | undefined): string | null {
  if (!binId || !reparto?.partido) return null;
  if (reparto.mis_niveles.includes(binId)) return null;
  return reparto.otros.find((o) => o.niveles.some((n) => n.bin_id === binId))?.nombre ?? null;
}

/**
 * La tira de quien ayuda o de la dueña: cada nivel con `de_otro` = el nombre de quien lo cuenta (o
 * `null` si es mío). Sin partir, la tira queda igual.
 */
export function tiraConDuenos<T extends { bin_id: string }>(tira: readonly T[], reparto: RepartoDeLaCola | null | undefined): (T & { de_otro: string | null })[] {
  return tira.map((n) => ({ ...n, de_otro: duenoAjenoDelNivel(n.bin_id, reparto) }));
}

/** Los niveles que «Terminé» pregunta: sólo los MÍOS sin visitar (los ajenos los cierra su dueño). */
export function sinVisitarMios<T extends { bin_id: string; estado: string }>(tira: readonly T[], reparto: RepartoDeLaCola | null | undefined): T[] {
  return tira.filter((n) => n.estado === 'pendiente' && !duenoAjenoDelNivel(n.bin_id, reparto));
}

/**
 * El reparto visto por quien AYUDA, armado con lo que trae la ayuda (la cola no le da `rack`): mis
 * niveles son los suyos; los del dueño, de él. Así la tira y el chequeo del escaneo funcionan igual.
 */
export function repartoDeLaAyuda(a: AyudaDeLaCola): RepartoDeLaCola {
  return {
    partido: true,
    mis_niveles: a.mis_niveles.map((n) => n.bin_id),
    otros: [{ user_id: a.dueno.user_id, nombre: a.dueno.nombre, niveles: a.niveles_del_dueno, desde: a.desde, cerrado: false }],
  };
}

/** El texto del 409 de la captura, si es el de un nivel ajeno; si no, `null` (lo maneja quien llama). */
export function mensajeDeRechazoDeNivel(err: { error?: { code?: unknown; dueno?: { nombre?: unknown } } } | null | undefined): string | null {
  const cuerpo = err?.error;
  if (!cuerpo || cuerpo.code !== NIVEL_DE_OTRO) return null;
  const nombre = typeof cuerpo.dueno?.nombre === 'string' ? cuerpo.dueno.nombre : null;
  return textoNivelDeOtro(nombre);
}
