import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TimeoutError, firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { OfflineDatabaseService, InventoryScanPending, InventoryCatalogEntry } from './offline-database.service';
import { normalizarCodigoDeBarras } from './codigo-de-barras-normalizado';
import { llavesDelCatalogo } from './catalogo-llaves';
import { uuidV4 } from '../utils/uuid';
import { AuthService } from './auth.service';
import {
  CLASIFICADOR_DE_FALLOS, PISO_ENTRE_INTENTOS_MS, enOrdenDeCaptura, esperaTrasRechazoMs,
  hayCapturaMasNuevaSincronizada, rechazoVencido,
} from './cola-de-captura.fallo';

/**
 * ⭐ `[ICR.Z1.19]` Un renglón de `GET counts/:id/catalog/telefono` (red lenta): lo que la tarjeta
 * necesita para reconocer un escaneo sin esperar al servidor. ⛔ Ciego: sin existencia ni teórico.
 */
export interface CatalogoDelTelefono {
  product_id: string | null;
  sku: string | null;
  product_name: string | null;
  brand_name: string | null;
  location: string | null;
  unit_default: string | null;
  units_available: { unit: string; factor: number | null; factor_origen: string | null; es_nativa: boolean }[];
  barcodes: { barcode: string; unit: string | null }[];
}

/**
 * ⛔ `[ICR.13+13.O5]` (D6) **El envío de una captura tiene un minuto**, igual que el de una visita. Sin límite, un
 * envío que el servidor nunca contesta detenía a todos los demás: la cola manda de una en una.
 */
export const ENVIO_DE_CAPTURA_TIMEOUT_MS = 60_000;

/** Lo que pasó en una tanda de envío. */
export interface ResultadoDeSubir { synced: number; failed: number; discarded: number; ambiguous: number; rejected: number }

/** `[ICR.T0]` Una captura con el nombre del producto, para no mostrarle a nadie un UUID. */
export type CapturaConNombre = InventoryScanPending & { nombre: string | null };

/**
 * ⭐⭐ `[ICR.Z1.14]` Una captura en la cola, con lo que ES. Los dos campos no van indexados (Dexie no
 * sube de versión) y una captura guardada por la versión anterior no los trae: ésa viaja sin
 * `capture_kind` y el servidor la trata como siempre (reemplaza), que es lo que quiso decir.
 *  · `capture_kind`: `add` suma (lo normal desde Z1.14) · `replace` es «Corregir».
 *  · `undo_of`: deshace la captura con ese `scan_uuid` (no trae cantidad que contar).
 */
export type CapturaEnCola = InventoryScanPending & {
  capture_kind?: 'add' | 'replace';
  undo_of?: string | null;
  /** ⭐ `[ICR.Z1.3]` El NIVEL del rack (`warehouse_bins.id`) donde se capturó. Sin índice: Dexie no sube de versión. */
  bin_id?: string | null;
  /** ⭐ `[ICR.Z1.4]` La captura MIXTA («3 cajas + 7 piezas»): sus partes. Sin índice: Dexie no sube de versión. */
  partes?: { unidad: string; cantidad: number }[] | null;
  /** ⭐ `[ICR.Z1.17]` La persona dijo «no es este producto»: el código escaneado viaja junto al producto elegido. */
  codigo_cruzado?: boolean;
  /** ⭐ `[ICR.R2d]` Se tocó «No hay» (D16): una suma de 0 marcada. Sin índice: Dexie no sube de versión. */
  none_found?: boolean;
  /**
   * ⛔ `[ICR.R4b]` (D37) **De quién es la captura**: el `sub` de la sesión que la anotó. Sólo sube con la sesión
   * de esa persona: el servidor atribuye la captura a quien manda la petición, y en un teléfono compartido la
   * siguiente persona la subía a su nombre. (D38) Una captura guardada antes de esto no lo trae y sube como
   * siempre, con la sesión abierta. Sin índice: Dexie no sube de versión.
   */
  owner_id?: string | null;
};

/** `[ICR.T0]` Quién pide el reintento: la persona (`manual`) o un disparador en que la causa pudo cambiar. */
export type CausaDeReintento = 'sesion' | 'fase' | 'rack' | 'avance' | 'manual';

/**
 * Fase OFF — conteo de inventario offline-first (cliente).
 *
 * - **Outbox** de escaneos (Dexie `inventoryScans`): el escaneo se persiste local
 *   primero (cero pérdida), con `scan_uuid` (idempotency key; el backend dedup
 *   con inventory_count_scan_log) y `capture_pass`.
 * - **Catálogo offline** (Dexie `inventoryCatalog`): resolve barcode→producto sin
 *   red. Se cachea el folio al iniciar la jornada + lazy en cada resolve online.
 * - **Sync** en reconexión (listener `online`) + manual. `[ICR.T0]` Lo que el servidor no
 *   acepta se clasifica con `cola-de-captura.fallo.ts`: sólo «el folio no admite conteos» es
 *   terminal (`descartado`); el resto de los rechazos queda `rechazado`, visible, sin borrarse,
 *   y se reintenta solo cuando la causa pudo cambiar y con espera creciente.
 *
 * Auto-contenido (no toca offline-sync.service): su propio listener + flush.
 */

/** `[ICR.M13]` Lo que el servidor contestó a una captura, cuando hay algo que advertir. */
export interface AvisoDeCaptura {
  scan_uuid: string;
  sku: string | null;
  product_name: string | null;
  /** `correction` pisó tu número anterior en ESTE rack · `added` se sumó a lo de otro rack. */
  capture_mode: 'correction' | 'added';
  // `[ICR.Z1.14]` `summed` (se sumó a lo TUYO en este rack) no es aviso: la pantalla ya dice «llevas 18 (12 + 6)».
  /** Tu número anterior, sólo en `correction`. */
  previous_own_qty: number | null;
  /** Dónde y quién contó antes. ⛔ Sin cantidad: el conteo es ciego. */
  other_captures: { aisle_code: string | null; counted_by_name: string | null }[];
  /**
   * ⭐⭐ `[ICR.M33]` Lo necesario para poder OFRECER LA SUMA, no sólo informar que se pisó.
   * Un producto que vive en dos repisas del MISMO rack se cuenta dos veces y la segunda
   * captura reemplaza a la primera: medido en el folio del 2026-12-02, le pasa a 3 de 61
   * productos. Con esto el aviso puede ofrecer «sumar» en un toque, en vez de pedirle a la
   * persona que haga la cuenta de cabeza y vuelva a escanear.
   */
  cantidad: number;
  count_id: string;
  product_id: string | null;
  barcode: string | null;
  unit: string | null;
  aisle_id: string | null;
  capture_pass: number;
  ts: Date;
}

/** Lo que contesta `POST :id/count`. Sólo los campos que este servicio mira. */
interface RespuestaDeCaptura {
  /** `[ICR.8E.2]` Sólo en la consulta (`solo_consulta`): qué pasó con la captura. */
  estado?: 'entro' | 'pendiente' | 'descartada' | 'no_esta';
  motivo?: string | null;
  /** `[ICR.Z1.17]` El escaneo ya estaba en el folio (p. ej. el supervisor le puso nombre). */
  duplicate?: boolean;
  product_id?: string | null;
  /** `[ICR.Z1.3]` La captura no entró: queda para otra persona (segundo conteo). */
  lo_cuenta_otro?: boolean;
  message?: string;
  sku?: string | null;
  product_name?: string | null;
  capture_mode?: 'first' | 'correction' | 'summed' | 'added';
  previous_own_qty?: number | null;
  other_captures?: { aisle_code?: string | null; counted_by_name?: string | null }[];
}
/** `[ICR.M39]` Comparar sin acentos ni mayúsculas, igual que `unaccent(lower())` del servidor. */
function sinAcentos(t: string): string {
  // ⛔ El rango de marcas diacríticas se arma con `String.raw`: escrito como literal, el
  // generador se comió las barras y quedaron los caracteres combinantes CRUDOS en el archivo
  // —invisibles al leerlo y frágiles ante cualquier reformateo—. Mismo caso que `\p{L}` abajo.
  return t.normalize('NFD').replace(new RegExp(String.raw`[̀-ͯ]`, 'g'), '').toLowerCase();
}

/**
 * ⭐⭐ `[ICR.M48]` **Sin red se busca por PALABRAS, igual que con red.**
 *
 * El servidor dejó de buscar la frase entera pegada (`applySmartSearch`): cada palabra tiene
 * que aparecer, en cualquier orden. Si acá siguiera el `includes()` de la frase, el mismo
 * «escobon mara» que online encuentra el producto, sin señal no encontraría nada — y la
 * persona no sabría por qué. *Medido en el folio vivo: de 231 productos con nombre de dos o
 * más palabras, la frase pegada falla en 216.*
 *
 * ⛔ Lo que NO se copia son los SINÓNIMOS del catálogo (`pal`=paleta): viven en una librería
 * del servidor y duplicarlos acá sería un segundo vocabulario que se desincroniza (ADR-056).
 * Queda declarado: sin red, «paleta» no encuentra «PAL». Se busca por lo que dice la etiqueta.
 */
function palabrasDeBusqueda(texto: string): string[] {
  return sinAcentos(texto).split(/\s+/).filter(Boolean);
}

@Injectable({ providedIn: 'root' })
export class InventoryOfflineService {
  private readonly db = inject(OfflineDatabaseService);
  private readonly http = inject(HttpClient);
  private readonly apiUrl = environment.apiUrl;
  private readonly injector = inject(Injector);

  /**
   * ⛔ `[ICR.R4b]` (D37) Capturas de OTRA persona guardadas en este teléfono, sin subir: esperan a su dueño.
   * No cuentan en `pending` ni en ninguna lista del folio (no son de quien tiene la sesión y no van a subir con
   * ella); la pantalla las dice aparte para que nadie borre la app creyendo que no queda nada.
   */
  readonly deOtraPersona = signal(0);

  /**
   * `[ICR.R4b]` El `sub` de la sesión abierta, o `null`. Se pide al inyector en el momento (no en el
   * constructor): quien no tiene `AuthService` a mano —una prueba, un arranque a medias— sigue como antes.
   */
  private uidDeLaSesion(): string | null {
    try { return this.injector.get(AuthService, null)?.user()?.sub ?? null; } catch { return null; }
  }

  /** `[ICR.R4b]` (D37/D38) Ajena = trae dueño y no es quien tiene la sesión. Sin dueño (de antes) no es ajena. */
  private esAjena(s: InventoryScanPending, uid: string | null): boolean {
    const dueno = (s as CapturaEnCola).owner_id;
    return !!dueno && dueno !== uid;
  }

  /** `[ICR.R4b]` Las capturas de un folio que son de quien tiene la sesión (o de antes, sin dueño). */
  private async misDelFolio(countId: string): Promise<InventoryScanPending[]> {
    const uid = this.uidDeLaSesion();
    return (await this.db.inventoryScans.where('count_id').equals(countId).toArray()).filter((s) => !this.esAjena(s, uid));
  }

  /**
   * ⛔⛔ `[ICR.M51]` **Lo que de verdad va a subir solo.** Edgar, 2026-12-01: *«el punto de
   * "sin subir" no funciona y no se sube automáticamente»*.
   *
   * Hasta hoy este número también contaba los escaneos **ambiguos** —el código casa con dos
   * productos y falta que alguien diga cuál—, y `flush()` los saltea a propósito, porque
   * reintentarlos chocaría contra el mismo 409 para siempre. O sea que el cartel decía
   * «N sin subir, se suben solas al haber señal» sobre capturas que **nadie iba a subir**:
   * el número no bajaba nunca, el temporizador seguía intentando cada 15 s sin hacer nada,
   * y al cerrar el aviso decía «no te vayas hasta que llegue a cero» — una espera infinita.
   *
   * ⭐ No se esconden: se cuentan **aparte**, con la instrucción que sí les corresponde
   * (`esperandoEleccion`, y la bandeja de ambiguos que ya existe). Un rótulo que nombra una
   * cosa y cuenta otra es peor que no tener el número.
   */
  readonly pending = signal(0);
  /** `[ICR.M51]` Capturas detenidas esperando que una PERSONA elija el producto. No suben solas. */
  readonly esperandoEleccion = signal(0);
  /**
   * `[ICR.T0]` Capturas que el servidor RECHAZÓ por una causa que puede cambiar. No cuentan en
   * `pending` (no suben con sólo tener señal) pero tampoco están perdidas: se reintentan solas
   * cuando la causa pudo cambiar y con espera creciente, y la persona las ve y las reenvía.
   */
  readonly rechazadas = signal(0);
  /** `[ICR.T0]` Epoch ms del próximo intento automático más cercano; `null` si no hay rechazadas. */
  readonly proximoRechazo = signal<number | null>(null);
  /**
   * ⛔ `[ICR.T0]` Capturas guardadas SIN fase (sin rack y sin lectura fresca del avance). Cuentan
   * en `pending` —suben solas— pero esperan a que la pantalla lea la fase del folio y la asigne
   * con `asignarFase`. La pantalla pide esa lectura mientras este número no sea cero.
   */
  readonly esperandoFase = signal(0);
  /** `[ICR.T0]` Las mismas, por folio (`count_id` → cuántas). */
  readonly esperandoFasePorFolio = signal<Record<string, number>>({});
  /** `[ICR.T0]` Capturas que no se mandan porque hay una más nueva del mismo producto. Visibles, no son rechazo. */
  readonly reemplazadas = signal(0);
  private readonly clasificar = inject(CLASIFICADOR_DE_FALLOS);
  /**
   * `[ICR.T0]` Lo que la PANTALLA sabe del estado de los folios: los abiertos de la persona (su
   * lista, si se pudo leer) y los que el avance dijo que ya no están activos. Antes de un reintento
   * AUTOMÁTICO, una rechazada de un folio inactivo pasa a `descartado` aunque el servidor haya
   * contestado otra cosa (p. ej. 403: el guard no deja pasar a un folio cerrado).
   */
  private foliosAbiertos: Set<string> | null = null;
  private readonly foliosInactivos = new Map<string, string>();
  readonly online = signal(typeof navigator !== 'undefined' ? navigator.onLine : true);
  readonly syncing = signal(false);
  /**
   * ⭐ `[ICR.Z1.19]` El último envío falló de verdad (red o servidor): sólo entonces la franja dice
   * «sin subir: se reintenta solo» y ofrece «Reintentar». Mientras algo va en camino es «Subiendo…».
   */
  readonly ultimoEnvioFallo = signal(false);
  readonly hasPending = computed(() => this.pending() > 0);

  /**
   * ⭐⭐ `[ICR.M13]` **Los avisos de que alguien más ya contó ese producto.**
   *
   * Edgar lo pidió el 2026-11-27: *«podemos dar un aviso: contado en otro rack, ¿estás seguro de
   * agregar?, pero no negarlo, sólo advertirlo»*. Medido el 2026-11-30: el servidor **ya lo
   * mandaba** —`capture_mode`, `other_captures` con rack y persona, `previous_own_qty`— y acá la
   * respuesta del `POST` se descartaba entera (`await firstValueFrom(this.http.post(...))`, sin
   * tipo y sin leer el resultado). El aviso estaba construido y se tiraba en la frontera.
   *
   * ⚠️ Llega **en diferido**, no al escanear: la captura se guarda local primero y sube después.
   * Por eso es un aviso que se acumula, no un diálogo que interrumpe — interrumpir a alguien que
   * ya está contando otro producto sería peor que no avisar.
   */
  readonly avisosDeCaptura = signal<AvisoDeCaptura[]>([]);

  /** Vacía la bandeja de avisos (la persona los leyó). */
  limpiarAvisos() { this.avisosDeCaptura.set([]); }

  /** `[ICR.M33]` Quita UN aviso ya atendido (p. ej. cuando la persona aceptó sumar). */
  quitarAviso(scanUuid: string) {
    this.avisosDeCaptura.update((a) => a.filter((x) => x.scan_uuid !== scanUuid));
  }

  /**
   * `[ICR.M13]` Guarda el aviso sólo cuando hay algo que advertir. Un `first` —nadie lo había
   * contado— es el caso normal y **no genera ruido**: avisar de todo es no avisar de nada.
   */
  /**
   * ⭐ `[ICR.Z1.3]` «Lo cuenta otro»: la cola le dio el segundo conteo de un anaquel a quien contó el
   * producto en el primero. La captura NO entró (no es error: el servidor lo registró para otra
   * persona). La pantalla la quita de «llevas» y lo dice sin rojo.
   */
  readonly loCuentaOtro = signal<{ scan_uuid: string; nombre: string | null; mensaje: string }[]>([]);
  /**
   * ⭐ `[ICR.Z1.17]` Escaneos sin nombre (o ambiguos) a los que el SUPERVISOR ya les puso nombre: el
   * servidor contesta «repetido» con el producto. Salen de la bandeja y la pantalla lo dice en una línea.
   */
  readonly nombradasPorElSupervisor = signal<{ scan_uuid: string; nombre: string | null }[]>([]);
  /** Cuándo se preguntó por última vez por cada escaneo de la bandeja. */
  private readonly ultimaConsultaPorEscaneo = new Map<string, number>();
  private readonly reenviadasPorNoEstar = new Set<string>();
  quitarNombrada(scanUuid: string) {
    this.nombradasPorElSupervisor.update((a) => a.filter((x) => x.scan_uuid !== scanUuid));
  }

  /**
   * ⭐ `[ICR.Z1.17]` **¿El supervisor ya la resolvió?** Se PREGUNTA por cada escaneo de la bandeja de ambiguos y por
   * cada captura que el servidor guardó (`[ICR.8E.1]`), con su MISMO `scan_uuid`: si ya entró al folio, el servidor
   * contesta «repetido» con el producto y sale de la bandeja; si se descartó, sale con su motivo; si no, se queda.
   * ⭐ `[ICR.8E.2]` `solo_consulta`: antes se reenviaba la captura entera y cada pregunta quedaba como un rechazo. Idempotente por `scan_uuid`; a lo más una vez cada 30 s POR escaneo (un tope global lo
   * gastaba la carga de la pantalla y el escaneo recién llegado no se consultaba).
   */
  async consultarNombradasPorElSupervisor(countId: string): Promise<number> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
    const ahora = Date.now();
    const uid = this.uidDeLaSesion();
    const bandeja = (await this.db.inventoryScans.toArray())
      // `[ICR.R4b]` (D37) Reenviarla es subirla con ESTA sesión: lo de otra persona espera a su dueño.
      .filter((x) => !this.esAjena(x, uid))
      // (tercera revisión a ciegas, 4) Nunca un deshacer: aquí se reenvía SIN `undo_of`, y entraría como una captura.
      .filter((x) => x.count_id === countId && !x.sincronizado && !!x.scan_uuid && !(x as CapturaEnCola).undo_of
        && ((x.estado === 'ambiguo' && !!x.barcode) || (!!x.guardada_para_supervisor && x.estado !== 'descartado')))
      .filter((x) => ahora - (this.ultimaConsultaPorEscaneo.get(x.scan_uuid) ?? 0) >= 30_000);
    for (const x of bandeja) this.ultimaConsultaPorEscaneo.set(x.scan_uuid, ahora);
    let nombradas = 0;
    for (const x of bandeja) {
      try {
        const res = await firstValueFrom(
          this.http.post<RespuestaDeCaptura>(`${this.apiUrl}/commercial/inventory/counts/${countId}/count`, {
            solo_consulta: true, scan_uuid: x.scan_uuid, capture_pass: x.capture_pass, quantity: x.quantity, unit: x.unit ?? undefined,
            ...(x.barcode ? { barcode: x.barcode } : {}), ...(x.aisle_id ? { aisle_id: x.aisle_id } : {}),
          }),
        );
        if (res?.duplicate) {
          // (cuarta revisión a ciegas) Primero se suelta el deshacer: si la aplicación muere entre las dos
          // escrituras, queda un deshacer que sale solo, no uno que espera media hora.
          await this.soltarElDeshacerDe(x.scan_uuid);
          await this.db.inventoryScans.update(x.scan_uuid, { sincronizado: true, estado: 'pendiente', motivo_descarte: undefined, candidatos: undefined, proximo_intento: undefined, solo_manual: undefined, guardada_para_supervisor: undefined });
          this.nombradasPorElSupervisor.update((a) => [...a.filter((y) => y.scan_uuid !== x.scan_uuid), { scan_uuid: x.scan_uuid, nombre: res.product_name ?? null }]);
          nombradas++;
        } else if (res?.estado === 'descartada') {
          // ⭐ `[ICR.8E.1]` El supervisor decidió que no entra: sale de lo pendiente, con su motivo.
          await this.db.inventoryScans.update(x.scan_uuid, { estado: 'descartado', descartada_por_supervisor: true, motivo_descarte: res.motivo ?? 'El supervisor la descartó.' });
          nombradas++;
        } else if (res?.estado === 'no_esta' && x.estado === 'ambiguo' && !this.reenviadasPorNoEstar.has(x.scan_uuid)) {
          // ⭐ `[ICR.8E.1]` El servidor no la tiene (la rechazó una versión anterior sin guardarla): se manda completa, una vez.
          this.reenviadasPorNoEstar.add(x.scan_uuid);
          await this.db.inventoryScans.update(x.scan_uuid, { estado: 'pendiente' });
          nombradas++;
        }
      } catch { /* sigue sin nombre (o sin red): se queda en la bandeja */ }
    }
    if (nombradas) await this.refreshPending();
    return nombradas;
  }
  /**
   * ⛔ `[ICR.13+13.O5]` (tercera revisión a ciegas, 1) Lo que la persona deshizo YA entró al folio (el supervisor lo
   * nombró): su deshacer, que el servidor venía rechazando con «esa captura no está en el folio», deja de esperar
   * el reintento (hasta 30 min) y sale en la siguiente tanda. Sin esto el 12 quedaba vivo en el folio media hora.
   */
  private async soltarElDeshacerDe(scanUuid: string): Promise<void> {
    const suyos = ((await this.db.inventoryScans.toArray()) as CapturaEnCola[])
      .filter((u) => u.undo_of === scanUuid && !u.sincronizado && u.estado === 'rechazado');
    for (const u of suyos)
      await this.db.inventoryScans.update(u.scan_uuid, { estado: 'pendiente', motivo_descarte: undefined, proximo_intento: undefined, solo_manual: undefined, rechazos: 0 });
  }
  /** (tercera revisión a ciegas) La captura y su deshacer salen de la cola JUNTAS: un corte entre los dos borrados dejaba un deshacer huérfano, rechazado sin fin. */
  private tirarLasDos(captura: string, deshacer: string): Promise<void> {
    return this.db.transaction('rw', this.db.inventoryScans, async () => {
      await this.db.inventoryScans.delete(captura);
      await this.db.inventoryScans.delete(deshacer);
    });
  }
  quitarLoCuentaOtro(scanUuid: string) {
    this.loCuentaOtro.update((a) => a.filter((x) => x.scan_uuid !== scanUuid));
  }

  private registrarAviso(s: CapturaEnCola & { capture_pass: number }, res: RespuestaDeCaptura | null | undefined) {
    if (res?.lo_cuenta_otro) {
      this.loCuentaOtro.update((a) => [...a, {
        scan_uuid: s.scan_uuid,
        nombre: res.product_name ?? res.sku ?? null,
        mensaje: res.message ?? 'Este producto lo contaste en el primer conteo: déjalo, lo cuenta otra persona.',
      }]);
      return;
    }
    const modo = res?.capture_mode;
    if (modo !== 'correction' && modo !== 'added') return;
    // ⭐ `[ICR.Z1.14]` Deshacer no se avisa, y una corrección PEDIDA («Corregir») tampoco: la
    //    persona ya sabe que reemplazó. Sólo se avisa el reemplazo de una pantalla vieja.
    if (s.undo_of || (modo === 'correction' && s.capture_kind === 'replace')) return;
    const aviso: AvisoDeCaptura = {
      scan_uuid: s.scan_uuid,
      sku: res?.sku ?? null,
      product_name: res?.product_name ?? null,
      capture_mode: modo,
      previous_own_qty: res?.previous_own_qty ?? null,
      other_captures: (res?.other_captures ?? []).map((c) => ({
        aisle_code: c?.aisle_code ?? null,
        counted_by_name: c?.counted_by_name ?? null,
      })),
      cantidad: s.quantity,
      count_id: s.count_id,
      product_id: s.product_id ?? null,
      barcode: s.barcode ?? null,
      unit: s.unit ?? null,
      aisle_id: s.aisle_id ?? null,
      capture_pass: s.capture_pass,
      ts: new Date(),
    };
    // Los más nuevos arriba, y con tope: la bandeja informa, no es un historial.
    this.avisosDeCaptura.update((a) => [aviso, ...a].slice(0, 20));
  }

  private flushing = false;
  /** `[ICR.13+13.O5]` (D5) La tanda de envío que va en camino, para que quien pide esperar la espere. */
  private enCurso: Promise<ResultadoDeSubir> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => { this.online.set(true); this.flush(); });
      window.addEventListener('offline', () => this.online.set(false));
    }
    this.refreshPending();
  }

  /**
   * ⛔ `[ICR.R4a]` El identificador de cada captura, que hace que reenviarla no la duplique. Siempre un UUID: la columna
   * del servidor es `uuid` y el servidor rechaza la captura sin uno. Antes, sin `crypto.randomUUID` (la Suite abierta por
   * `http://` en la LAN) salía `<hora>-<hex>`, que la base no acepta: la captura se reintentaba para siempre.
   */
  newScanUuid(): string {
    return uuidV4();
  }

  // ───── Catálogo offline (resolve sin red) ─────

  /**
   * Cachea el catálogo del folio (bulk, al iniciar la jornada con red).
   *
   * `[ICR.M10]` Siembra **además** la llave normalizada cuando difiere de la exacta: el lector
   * en modo EAN-13 le pone un cero adelante al UPC-A y, sin esto, el mismo escaneo que online
   * resuelve bien no reconoce nada sin red. La exacta se escribe siempre y **gana**, porque la
   * normalizada es un segundo intento, nunca un reemplazo.
   */
  async cacheFolioCatalog(countId: string, rows: Array<Omit<InventoryCatalogEntry, 'id' | 'count_id'>>): Promise<void> {
    const entries: InventoryCatalogEntry[] = [];
    /*
        ⭐⭐ `[ICR.M39]` **Antes: `if (!r.barcode) continue` — un producto sin código NI
        SIQUIERA ENTRABA al caché.** Edgar, contando el 2026-12-01: *«el sistema de conteo sin
        conexión falla, no hay un caché de códigos de barras, SKUs o descripciones»*.

        El caché SÍ guardaba sku y nombre en cada fila; lo que no había era (a) una entrada
        para el producto sin código y (b) forma de BUSCAR por sku o nombre — `resolveLocal`
        sólo miraba el código. Sin señal, entonces, un producto con la etiqueta rota era
        invisible: ni por código, ni por SKU, ni por nombre.

        Ahora cada producto entra aunque no tenga código, con una llave propia por SKU, y la
        búsqueda de abajo recorre las tres puertas igual que el servidor.
      */
    // ⛔⛔ `[EA.1.8]` Las llaves (exacta, normalizada y SKU) salen de `llavesDelCatalogo`, que NO escribe la de un
    //    código que comparten dos productos: antes la segunda pisaba a la primera y el teléfono contaba en
    //    silencio a un producto que nadie eligió. La que quedó de un catálogo anterior se borra.
    const { entradas, ambiguas } = llavesDelCatalogo(rows);
    for (const [llave, r] of entradas) entries.push({ id: `${countId}:${llave}`, count_id: countId, ...r });
    if (ambiguas.length) await this.db.inventoryCatalog.bulkDelete(ambiguas.map((k) => `${countId}:${k}`));
    if (entries.length) await this.db.inventoryCatalog.bulkPut(entries);
  }

  /**
   * ⭐⭐ `[ICR.Z1.19]` Guarda el CATÁLOGO DEL TELÉFONO (red lenta): una entrada por cada código del
   * producto —el de la caja con su unidad— más la de su SKU, con todo lo que la tarjeta necesita
   * (marca, unidades con su factor verificado, unidad por omisión). Reusa `cacheFolioCatalog`, así que
   * las llaves (exacta, normalizada y SKU) son las mismas de siempre. ⛔ Ciego: no trae existencia.
   */
  async cacheCatalogoDelTelefono(countId: string, filas: readonly CatalogoDelTelefono[]): Promise<void> {
    const rows: Array<Omit<InventoryCatalogEntry, 'id' | 'count_id'>> = [];
    for (const f of filas) {
      const base = {
        product_id: f.product_id, sku: f.sku, product_name: f.product_name, location: f.location,
        brand_name: f.brand_name, unit_default: f.unit_default, units_available: f.units_available,
      };
      if (!f.barcodes.length) rows.push({ ...base, barcode: '', unit: null });
      for (const b of f.barcodes) rows.push({ ...base, barcode: b.barcode, unit: b.unit });
    }
    await this.cacheFolioCatalog(countId, rows);
  }

  /** `[ICR.Z1.19]` Todo el catálogo guardado de un folio (para tenerlo en memoria y reconocer al instante). */
  async catalogoDelFolio(countId: string): Promise<InventoryCatalogEntry[]> {
    return this.db.inventoryCatalog.where('count_id').equals(countId).toArray();
  }

  /** Lazy-cache: guarda un producto resuelto online para futuros escaneos offline. */
  async cacheProduct(countId: string, e: Omit<InventoryCatalogEntry, 'id' | 'count_id'>): Promise<void> {
    if (!e.barcode) return;
    await this.db.inventoryCatalog.put({ id: `${countId}:${e.barcode}`, count_id: countId, ...e });
  }

  /**
   * Resuelve barcode→producto desde el cache local (offline).
   *
   * `[ICR.M10]` Dos intentos, en el mismo orden que el servidor: **exacto primero** —si el
   * código tal cual está, ése gana y la normalización nunca desvía un escaneo que hoy
   * funciona— y después el normalizado, que es el que cubre el cero que agrega el lector.
   */
  async resolveLocal(countId: string, barcode: string): Promise<InventoryCatalogEntry | null> {
    const exacto = await this.db.inventoryCatalog.get(`${countId}:${barcode}`);
    if (exacto) return exacto;
    const norm = normalizarCodigoDeBarras(barcode);
    if (norm && norm !== barcode) {
      const porNorm = await this.db.inventoryCatalog.get(`${countId}:${norm}`);
      if (porNorm) return porNorm;
    }

    /*
      ⭐⭐ `[ICR.M39]` **Las otras dos puertas, las mismas que el servidor.** Sin esto, sin
      señal sólo servía el código de barras: con la etiqueta rota el producto no se podía
      contar, que es exactamente el caso en que alguien teclea el SKU o el nombre.
      El orden es el del servidor (`[ICR.M34]`): código → SKU → nombre, y el nombre sólo con
      3 caracteres y al menos una letra, para que un código numérico no caiga acá.
    */
    const texto = String(barcode ?? '').trim();
    if (!texto) return null;

    const porSku = await this.db.inventoryCatalog.get(`${countId}:sku:${texto.toUpperCase()}`);
    if (porSku) return porSku;

    // ⛔ `/\p{L}/u` escrito con `String.raw` a propósito: el generador que creó este archivo se
    // comió la barra invertida y quedó `/p{L}/u`, que es un error de sintaxis (TS1508) y tiró
    // el CI. Es la trampa de los backslashes que el repo ya tiene documentada.
    if (texto.length >= 3 && new RegExp(String.raw`\p{L}`, 'u').test(texto)) {
      // `[ICR.M48]` Cada palabra tiene que aparecer, en cualquier orden, en el nombre O en el
      // SKU — el mismo pajar que arma el servidor con `concat_ws(nombre, sku)`.
      const palabras = palabrasDeBusqueda(texto);
      const candidatos: InventoryCatalogEntry[] = [];
      const vistos = new Set<string>();
      await this.db.inventoryCatalog
        .where('count_id').equals(countId)
        .each((e) => {
          const pajar = sinAcentos([e.product_name ?? '', e.sku ?? ''].join(' '));
          if (!e.product_name || !palabras.every((p) => pajar.includes(p))) return;
          const clave = String(e.product_id ?? e.sku ?? e.barcode ?? '');
          if (vistos.has(clave)) return;
          vistos.add(clave);
          candidatos.push(e);
        });
      // ⛔ Si casan varios NO se elige: igual que el servidor, que levanta CODIGO_AMBIGUO.
      // Devolver uno al azar contaria la mercancia en el renglon equivocado, en silencio.
      if (candidatos.length === 1) return candidatos[0];
    }
    return null;
  }

  /**
   * `[ICR.M5]` **Cuántos productos de este folio tiene descargados ESTE dispositivo.**
   *
   * `cacheFolioCatalog` sólo corre con red (`prefetchCatalog` se rinde sin conexión), así que
   * un teléfono que llega a la sucursal ya sin señal se queda en **cero** y no puede reconocer
   * ni un código. La pantalla no puede arreglarlo —descargar sin red no existe— pero sí tiene
   * que **decirlo** antes de que alguien empiece a contar a ciegas de verdad.
   *
   * ⚠️ Cuenta sólo lo que tiene código de barras: `cacheFolioCatalog` filtra por `barcode`
   * porque la llave del cache es el código. Un cero no distingue «nunca se descargó» de «este
   * folio no tiene ni un producto con código», pero lo segundo no existe en prod.
   */
  async catalogCountFor(countId: string): Promise<number> {
    return this.db.inventoryCatalog.where('count_id').equals(countId).count();
  }

  /**
   * ⭐⭐ `[ICR.M41]` **Cuánto trabajo hay guardado en ESTE teléfono, y cuánto falta subir.**
   *
   * Edgar, contando el 2026-12-01: *«el teléfono se cierra o se sale y se pierde lo contado»*
   * y *«hay que generar un control de que uno no pierda información»*.
   *
   * Medido: las capturas **no se pierden** —viven en Dexie y sobreviven a cerrar la app— pero
   * la pantalla **sólo hablaba cuando algo iba mal**. Si todo había subido, callaba; y callar
   * es indistinguible de «se perdió». Quien cierra el teléfono a media tarima y vuelve a
   * entrar no tenía UNA sola señal de que su trabajo seguía ahí: el feed vive en memoria y
   * arranca vacío.
   *
   * Esto lee la verdad de Dexie, así que sobrevive a recargar, a que se cierre la app y a que
   * se muera la batería. Es la cifra que deja a alguien irse tranquilo — o quedarse.
   */
  async resumenDelFolio(
    countId: string,
  ): Promise<{ total: number; pendientes: number; sinFase: number; esperando: number; sinNombre: number; rechazadas: number; reemplazadas: number; enServidor?: number; subidas: number }> {
    const todas = await this.misDelFolio(countId);
    const vivas = todas.filter((s) => s.estado !== 'descartado');
    const sinSubir = vivas.filter((s) => !s.sincronizado);
    // `[ICR.M51]` «Pendiente» = lo que sube solo. Lo que espera a una persona va aparte (ambiguo,
    // falta de unidad), o la línea promete una subida que no va a ocurrir.
    // ⛔ `[ICR.T0]` Y lo RECHAZADO también va aparte: sin esto la línea decía «todo subido» en
    // verde con capturas que el servidor no aceptó.
    // `[ICR.T0]` Y lo REEMPLAZADO (hay una más nueva del mismo producto) no es ni rechazo ni pendiente.
    // (cuarta revisión a ciegas, 4) Lo que la persona ya deshizo y no sube solo no se le pide a nadie: no cuenta
    // como «esperan que digas…» ni como rechazada (las listas tampoco lo muestran). Su deshacer sí cuenta.
    const deshechas = deshechasDe(todas);
    const oculta = (s: InventoryScanPending) => deshechas.has(s.scan_uuid) && !subeSola(s);
    const ocultas = sinSubir.filter(oculta).length;
    // ⛔ `[EA.1.5]` Lo anotado «sin nombre» ya lo guardó el servidor y lo nombra el supervisor: no espera al contador.
    //    Contado como «esperan que digas qué producto», la pantalla decía «NO suben solas» y «no entran al folio».
    const sinNombre = sinSubir.filter((s) => !oculta(s) && esSinNombre(s)).length;
    const esperando = sinSubir.filter((s) => !oculta(s) && esperaAUnaPersona(s) && !esSinNombre(s)).length;
    const reemplazadas = sinSubir.filter((s) => !oculta(s) && esReemplazada(s)).length;
    // ⭐ `[ICR.8E.1]` Rechazada pero guardada en el servidor: no espera a esta persona, así que no es «no la aceptó».
    const enServidor = sinSubir.filter((s) => !oculta(s) && s.estado === 'rechazado' && !!s.guardada_para_supervisor && !esReemplazada(s) && !esSinNombre(s)).length;
    const rechazadas = sinSubir.filter((s) => !oculta(s) && s.estado === 'rechazado').length - reemplazadas - enServidor;
    const pendientes = sinSubir.length - esperando - sinNombre - rechazadas - reemplazadas - enServidor - ocultas;
    const sinFase = sinSubir.filter((s) => subeSola(s) && !tieneFase(s)).length;
    return { total: vivas.length, pendientes, sinFase, esperando, sinNombre, rechazadas, reemplazadas, ...(enServidor ? { enServidor } : {}), subidas: vivas.length - sinSubir.length };
  }

  // ───── Outbox de escaneos ─────

  /**
   * Encola un escaneo (se persiste antes que la red → cero pérdida).
   *
   * ⛔⛔ `[ICR.T0]` **Se guarda SIEMPRE, con fase o sin ella.** `capture_pass: null` = no se sabe
   * en qué vuelta va el folio (sin rack y sin lectura fresca): la captura queda en el equipo con
   * sus datos congelados y espera a `asignarFase`. La persona sigue escaneando sin esperar.
   */
  async queueScan(scan: {
    scan_uuid: string;
    count_id: string;
    product_id?: string | null;
    barcode?: string | null;
    quantity: number;
    /** `[IC.F24]` En qué unidad dijo haber contado. `null` = la del código del SKU. */
    unit?: string | null;
    /**
     * `[ICR.M46]` Las piezas que trae esa unidad, DECLARADAS por quien contó. Viaja con el
     * escaneo para que una captura hecha sin red llegue con su factor y no se normalice con
     * uno del catálogo que puede no ser el de la caja que tenía enfrente.
     */
    unit_factor?: number | null;
    /** `[ICR.M3]` El rack en el que está parada la persona. `null` = el montón «sin rack». */
    aisle_id?: string | null;
    /** `[ICR.T0]` `null` = fase sin resolver: se guarda y espera a `asignarFase`. */
    capture_pass: number | null;
    /** `[ICR.T0]` La última vuelta que la pantalla conocía, aunque fuera vieja (`null` = nunca). */
    fase_vista?: number | null;
    /** ⭐ `[ICR.Z1.14]` `add` suma (lo normal) · `replace` = «Corregir». Sin él: como antes (reemplaza). */
    capture_kind?: 'add' | 'replace';
    /** ⭐ `[ICR.Z1.14]` Deshacer la captura con este `scan_uuid`. */
    undo_of?: string | null;
    /** ⭐ `[ICR.Z1.3]` El nivel donde está contando (la etiqueta que escaneó). */
    bin_id?: string | null;
    /** ⭐ `[ICR.Z1.4]` Las partes de una captura mixta (`quantity` = su suma; va con `capture_kind: 'add'`). */
    partes?: { unidad: string; cantidad: number }[] | null;
    /** ⭐ `[ICR.Z1.17]` El código escaneado marca OTRO producto: viaja con el elegido. */
    codigo_cruzado?: boolean;
    /** ⭐ `[ICR.R2d]` «No hay» (D16): va con `quantity: 0` y `capture_kind: 'add'`. */
    none_found?: boolean;
  }): Promise<void> {
    const ahora = new Date().toISOString();
    // `[ICR.R4b]` (D37) La captura lleva a su dueño: sólo sube con su sesión.
    const dueno = this.uidDeLaSesion();
    const fila: CapturaEnCola = {
      scan_uuid: scan.scan_uuid,
      count_id: scan.count_id,
      product_id: scan.product_id ?? null,
      barcode: scan.barcode ?? null,
      quantity: scan.quantity,
      unit: scan.unit ?? null,
      unit_factor: scan.unit_factor ?? null,
      aisle_id: scan.aisle_id ?? null,
      capture_pass: vueltaValida(scan.capture_pass),
      fase_vista: vueltaValida(scan.fase_vista),
      client_ts: ahora,
      // `[ICR.T0]` La hora del teléfono en que se capturó (para T2 y para no pisar una más nueva).
      captured_at: ahora,
      sincronizado: false,
      intentos_fallidos: 0,
      ultimo_intento: '',
      estado: 'pendiente',
      ...(scan.capture_kind ? { capture_kind: scan.capture_kind } : {}),
      ...(scan.undo_of ? { undo_of: scan.undo_of } : {}),
      ...(scan.bin_id ? { bin_id: scan.bin_id } : {}),
      ...(scan.partes?.length ? { partes: scan.partes } : {}),
      ...(scan.codigo_cruzado ? { codigo_cruzado: true } : {}),
      ...(scan.none_found ? { none_found: true } : {}),
      ...(dueno ? { owner_id: dueno } : {}),
    };
    await this.db.inventoryScans.put(fila);
    // ⛔ `[ICR.13+13.O5]` (revisión a ciegas, H4) La captura YA está guardada. Si refrescar los contadores falla no
    // se le dice a la pantalla «no se guardó»: la persona la anotaría otra vez y entraría doble. El contador se pone
    // al día con el siguiente refresco.
    try { await this.refreshPending(); } catch { /* la fila está en la base */ }
  }

  /**
   * ⭐ `[ICR.Z1.14]` **Deshacer lo que todavía no subió**: si la captura sigue en este teléfono y
   * no se está mandando, se quita de la cola — nunca llegó al folio, así que deshacerla es que no
   * exista. Devuelve `false` si ya subió (o se está subiendo): entonces se encola un `undo_of`.
   *
   * ⛔ `[ICR.13+13.O5]` (revisión a ciegas, H2) **Y también `false` si quizá sí entró**: su último envío terminó
   * sin respuesta del servidor (se agotó el minuto, se cayó la red, 5xx). Cortar la espera en el teléfono no
   * cancela lo que el servidor ya estaba guardando. Borrarla aquí la dejaba viva en el folio y fuera de este
   * teléfono: «tecleé 60, deshice, anoté 6» terminaba en 66 sin que nada lo delatara. Se queda en la cola y se
   * manda el deshacer, que sale después de ella (ver `enviarTanda`).
   */
  async quitarSiNoSubio(scanUuid: string): Promise<boolean> {
    if (this.flushing) return false;
    /*
      ⛔ `[ICR.13+13.O5]` (segunda revisión a ciegas, H-E) **Leer y borrar van en UNA transacción.** Entre «no se está
      mandando» y el borrado podía arrancar una tanda con esta fila en su foto: se borraba aquí, se mandaba allá, y
      la captura quedaba en el folio y fuera de este teléfono. La tanda marca cada fila en otra transacción antes de
      mandarla (`marcarEnVuelo`): o gana ésta y la tanda ya no la encuentra, o gana la tanda y aquí se ve la marca.
      (H-A) Y un escaneo «sin nombre» tampoco se quita de aquí: el servidor lo tiene guardado.
    */
    const quitada = await this.db.transaction('rw', this.db.inventoryScans, async () => {
      const s = await this.db.inventoryScans.get(scanUuid);
      if (!s || s.sincronizado || s.sin_respuesta || laTieneElServidor(s)) return false;
      await this.db.inventoryScans.delete(scanUuid);
      return true;
    });
    if (!quitada) return false;
    // (H-J) Ya se quitó: si refrescar los contadores falla no se dice «no se pudo deshacer».
    try { await this.refreshPending(); } catch { /* la fila ya no está */ }
    return true;
  }

  /**
   * ⛔ `[ICR.13+13.O5]` (segunda revisión a ciegas, H-B) **La marca «quizá entró» se pone ANTES de mandar.** Antes se
   * ponía al fallar el envío: si la aplicación moría con la petición en camino (pantalla apagada, batería), la fila
   * quedaba igual que una que nunca salió, y «Deshacer» la borraba aunque el servidor ya la hubiera guardado. La
   * quita sólo una respuesta que demuestre que no entró. Devuelve `false` si la fila ya no está (la quitó
   * «Deshacer» mientras arrancaba la tanda) o ya subió: entonces no se manda.
   */
  private marcarEnVuelo(scanUuid: string): Promise<boolean> {
    return this.db.transaction('rw', this.db.inventoryScans, async () => {
      const viva = await this.db.inventoryScans.get(scanUuid);
      if (!viva || viva.sincronizado) return false;
      if (!viva.sin_respuesta) await this.db.inventoryScans.update(scanUuid, { sin_respuesta: true });
      return true;
    });
  }

  /**
   * ⭐ `[ICR.T0]` **Llegó una lectura fresca de la fase de ESTE folio** (o se sabe que ya no está
   * activo). Para cada captura guardada sin fase:
   * - folio inactivo (la pantalla lo sabe): `descartado`, visible, con el motivo;
   * - la vuelta leída es la que la pantalla conocía al capturar (`fase_vista`), o nunca había
   *   leído ninguna: la toma y queda lista para subir;
   * - la vuelta CAMBIÓ mientras esperaba: NO se manda sola. Queda `solo_manual: 'fase_cambio'` con
   *   `fase_propuesta`, y la persona elige en un toque a cuál vuelta va (`elegirVuelta`).
   * Devuelve cuántas tocó de cada forma.
   */
  async asignarFase(
    countId: string,
    pass: number | null | undefined,
  ): Promise<{ asignadas: number; cambio: number; descartadas: number }> {
    const r = { asignadas: 0, cambio: 0, descartadas: 0 };
    const sinFase = (await this.db.inventoryScans.where('count_id').equals(countId).toArray())
      .filter((s) => subeSola(s) && !tieneFase(s));
    if (!sinFase.length) return r;
    const inactivo = this.motivoDeFolioInactivo(countId);
    const vuelta = vueltaValida(pass);
    for (const s of sinFase) {
      if (inactivo) {
        await this.db.inventoryScans.update(s.scan_uuid, { estado: 'descartado', motivo_descarte: inactivo });
        r.descartadas++;
      } else if (vuelta === null) {
        continue;
      } else if (vueltaValida(s.fase_vista) === null || vueltaValida(s.fase_vista) === vuelta) {
        await this.db.inventoryScans.update(s.scan_uuid, { capture_pass: vuelta });
        r.asignadas++;
      } else {
        await this.db.inventoryScans.update(s.scan_uuid, { solo_manual: 'fase_cambio', fase_propuesta: vuelta });
        r.cambio++;
      }
    }
    await this.refreshPending();
    return r;
  }

  /** `[ICR.T0]` Las que esperan que la persona diga a qué vuelta van (la fase cambió mientras esperaban). */
  async faseCambioFor(countId: string): Promise<CapturaConNombre[]> {
    const filas = (await this.misDelFolio(countId))
      .filter((s) => !s.sincronizado && s.solo_manual === 'fase_cambio');
    return this.conNombre(countId, filas);
  }

  /** `[ICR.T0]` La persona eligió la vuelta: las capturas la toman y quedan listas para subir. */
  async elegirVuelta(scanUuids: string[], vuelta: number): Promise<number> {
    const v = vueltaValida(vuelta);
    if (v === null) return 0;
    let n = 0;
    for (const id of scanUuids) {
      n += await this.db.inventoryScans.update(id, { capture_pass: v, solo_manual: undefined, fase_propuesta: undefined });
    }
    await this.refreshPending();
    return n;
  }

  /** Lo que sube solo con señal: el desglose exacto de `resumenDelFolio().pendientes`. */
  async pendingFor(countId: string): Promise<InventoryScanPending[]> {
    return (await this.misDelFolio(countId))
      .filter((s) => !s.sincronizado && subeSola(s));
  }

  /**
   * `[ICR.13+13.O5]` (revisión a ciegas, H1) Las capturas de este folio que este teléfono tiene y el servidor NO:
   * lo que sube solo, lo que espera a una persona y lo rechazado. Sin lo ya subido, sin lo descartado (su folio ya
   * no admite conteos), sin los deshacer (no son un conteo) y sin lo que la persona ya deshizo (no cuenta). Con
   * esto la pantalla no pregunta «¿vacío?» por un nivel cuya captura sigue aquí.
   */
  async sinEntrarFor(countId: string): Promise<CapturaEnCola[]> {
    const vivas = ((await this.misDelFolio(countId)) as CapturaEnCola[])
      .filter((s) => !s.sincronizado && s.estado !== 'descartado');
    const deshechas = new Set(vivas.map((s) => s.undo_of).filter((u): u is string => !!u));
    return vivas.filter((s) => !s.undo_of && !deshechas.has(s.scan_uuid));
  }

  /** `[ICR.T0]` Las del folio cerrado (el único rechazo terminal), con el nombre del producto. */
  async discardedFor(countId: string): Promise<CapturaConNombre[]> {
    const filas = (await this.misDelFolio(countId))
      .filter((s) => s.estado === 'descartado');
    return this.conNombre(countId, filas);
  }

  /** `[ICR.T0]` Las que el servidor rechazó por una causa que puede cambiar, con su nombre. */
  async rechazadasFor(countId: string): Promise<CapturaConNombre[]> {
    const todas = await this.misDelFolio(countId);
    return this.conNombre(countId, sinLoDeshecho(todas.filter((s) => s.estado === 'rechazado' && !s.sincronizado), todas));
  }

  /** `[ICR.T0]` Las que esperan que una persona diga en qué unidad contó (409 `UNIDAD_NO_DECLARADA`). */
  async faltaUnidadFor(countId: string): Promise<CapturaConNombre[]> {
    const todas = await this.misDelFolio(countId);
    return this.conNombre(countId, sinLoDeshecho(todas.filter((s) => s.estado === 'falta_unidad' && !s.sincronizado), todas));
  }

  /** `[ICR.M10]` Los escaneos detenidos esperando que una persona diga qué producto contó. */
  async ambiguousFor(countId: string): Promise<InventoryScanPending[]> {
    const todas = await this.misDelFolio(countId);
    return sinLoDeshecho(todas.filter((s) => s.estado === 'ambiguo' && !s.sincronizado), todas);
  }

  /**
   * `[ICR.T0]` El nombre del producto sale del catálogo que ESTE equipo descargó del folio
   * (por `product_id` o por código). Si no está, `null`: la pantalla dice el código, nunca un UUID.
   */
  private async conNombre(countId: string, filas: InventoryScanPending[]): Promise<CapturaConNombre[]> {
    if (!filas.length) return [];
    const porProducto = new Map<string, string>();
    const porCodigo = new Map<string, string>();
    try {
      const catalogo = await this.db.inventoryCatalog.where('count_id').equals(countId).toArray();
      for (const c of catalogo) {
        if (!c.product_name) continue;
        if (c.product_id && !porProducto.has(c.product_id)) porProducto.set(c.product_id, c.product_name);
        if (c.barcode && !porCodigo.has(c.barcode)) porCodigo.set(c.barcode, c.product_name);
      }
    } catch { /* sin catálogo: se muestra el código */ }
    return filas.map((s) => ({
      ...s,
      nombre: (s.product_id && porProducto.get(s.product_id))
        || (s.barcode && (porCodigo.get(s.barcode) ?? porCodigo.get(normalizarCodigoDeBarras(s.barcode) ?? '')))
        || null,
    }));
  }

  /**
   * `[ICR.T0]` Lo que la pantalla sabe de los folios. `abiertos` = la lista de folios abiertos de
   * la persona, SÓLO si se pudo leer (`null` = no se sabe: no se descarta nada por su ausencia).
   */
  declararFoliosAbiertos(abiertos: string[] | null) {
    this.foliosAbiertos = abiertos ? new Set(abiertos) : null;
    for (const id of abiertos ?? []) this.foliosInactivos.delete(id);
  }

  /** `[ICR.T0]` El avance dijo que este folio está en un estado que ya no admite conteos. */
  marcarFolioInactivo(countId: string, estado: string) {
    this.foliosInactivos.set(countId, estado);
  }

  /** `[ICR.T0]` Por qué la pantalla sabe que un folio ya no está activo, o `null` si no lo sabe. */
  private motivoDeFolioInactivo(countId: string): string | null {
    const estado = this.foliosInactivos.get(countId);
    if (estado) return `El folio está en estado '${estado}': ya no admite conteos.`;
    if (this.foliosAbiertos && !this.foliosAbiertos.has(countId)) {
      return 'El folio ya no está entre tus folios abiertos (se cerró o ya no eres contador). Avisa al supervisor.';
    }
    return null;
  }

  /**
   * `[ICR.M10]` La persona eligió cuál de los candidatos contó: la captura vuelve a la cola
   * atada a ese `product_id`, y el código de barras se suelta para que no la vuelva a partir.
   * Conserva su `scan_uuid`, así que si por lo que sea ya se había aplicado, no duplica.
   */
  async resolveAmbiguous(scanUuid: string, productId: string): Promise<void> {
    await this.db.inventoryScans.update(scanUuid, {
      product_id: productId,
      barcode: null,
      estado: 'pendiente',
      motivo_descarte: undefined,
      candidatos: undefined,
      intentos_fallidos: 0,
    });
    await this.refreshPending();
  }

  /**
   * ⭐ `[ICR.T0]` La persona dijo en qué unidad contó (409 `UNIDAD_NO_DECLARADA`): la captura
   * vuelve a la cola con esa unidad y el MISMO `scan_uuid`, así que no puede duplicar.
   */
  async declararUnidad(scanUuid: string, unit: string): Promise<void> {
    await this.db.inventoryScans.update(scanUuid, {
      unit,
      estado: 'pendiente',
      motivo_descarte: undefined,
      unidades_posibles: undefined,
      intentos_fallidos: 0,
    });
    await this.refreshPending();
  }

  /**
   * ⭐ `[ICR.T0]` **Volver a intentar las rechazadas**, porque algo cambió que pudo quitarles la
   * causa.
   *
   * - `manual` (la persona tocó «Reenviar»): sólo las `scanUuids` dadas, también las `descartado`
   *   de antes de T0 y las `solo_manual`, y se mandan YA (`flush({ forzar })`).
   * - Un disparador (`sesion`, `fase`, `rack`, `avance`): adelanta las rechazadas que se reintentan
   *   solas y cuyo último intento tiene al menos `PISO_ENTRE_INTENTOS_MS`. Nunca las `solo_manual`
   *   y nunca en bucle: la espera creciente manda.
   */
  async reintentarRechazadas(
    causa: CausaDeReintento,
    scanUuids?: string[],
    /** `[ICR.T0]` `true` sólo para el «Reenviar» de la fila de una captura (con su aviso). */
    opts: { desdeSuFila?: boolean } = {},
  ): Promise<{ synced: number; failed: number; discarded: number; ambiguous: number; rejected: number }> {
    const ahoraMs = Date.now();
    const ahora = new Date(ahoraMs).toISOString();
    const todas = await this.db.inventoryScans.toArray();
    if (causa === 'manual') {
      const elegidas = new Set(scanUuids ?? []);
      const tocar = todas.filter((s) => !s.sincronizado && elegidas.has(s.scan_uuid)
        && (s.estado === 'rechazado' || s.estado === 'descartado'));
      for (const s of tocar) {
        await this.db.inventoryScans.update(s.scan_uuid, { estado: 'rechazado', proximo_intento: ahora });
      }
      await this.refreshPending();
      const ids = tocar.map((s) => s.scan_uuid);
      return this.flush({ forzar: ids, aunqueHayaMasNueva: opts.desdeSuFila ? ids : [] });
    }
    const tocar = todas.filter((s) => !s.sincronizado && s.estado === 'rechazado' && !s.solo_manual
      && (!s.ultimo_intento || ahoraMs - Date.parse(s.ultimo_intento) >= PISO_ENTRE_INTENTOS_MS));
    for (const s of tocar) {
      await this.db.inventoryScans.update(s.scan_uuid, { proximo_intento: ahora });
    }
    await this.refreshPending();
    return this.flush();
  }

  /** `[ICR.T0]` ¿Hay una rechazada a la que ya le toca su intento automático? */
  hayRechazoVencido(ahora = Date.now()): boolean {
    const p = this.proximoRechazo();
    return p !== null && p <= ahora;
  }

  /**
   * `[ICR.M51]` Lo que la red va a resolver sola, lo que espera a una persona, lo rechazado y
   * `[ICR.T0]` lo que espera la fase. Antes era un solo número y prometía por todos.
   */
  private async refreshPending(): Promise<void> {
    // ⛔ `[ICR.R4b]` (D37) Lo de otra persona no es de quien tiene la sesión: no cuenta en nada de lo suyo, se dice aparte.
    const uid = this.uidDeLaSesion();
    const todas = await this.db.inventoryScans.toArray();
    this.deOtraPersona.set(todas.filter((s) => !s.sincronizado && s.estado !== 'descartado' && this.esAjena(s, uid)).length);
    const all = todas.filter((s) => !this.esAjena(s, uid));
    const vivas = all.filter((s) => !s.sincronizado && s.estado !== 'descartado');
    const rechazadas = vivas.filter((s) => s.estado === 'rechazado' && !esReemplazada(s));
    const solas = vivas.filter(subeSola);
    const sinFase = solas.filter((s) => !tieneFase(s));
    this.pending.set(solas.length);
    this.esperandoFase.set(sinFase.length);
    // `[ICR.T0]` Por folio: la pantalla pide el avance de CADA folio que tenga capturas esperando.
    const porFolio: Record<string, number> = {};
    for (const x of sinFase) porFolio[x.count_id] = (porFolio[x.count_id] ?? 0) + 1;
    this.esperandoFasePorFolio.set(porFolio);
    // (cuarta revisión a ciegas, 4) Igual que en `resumenDelFolio`: lo deshecho que no sube solo no se cuenta.
    const deshechas = deshechasDe(all);
    this.esperandoEleccion.set(vivas.filter((s) => esperaAUnaPersona(s) && !deshechas.has(s.scan_uuid)).length);
    this.rechazadas.set(rechazadas.filter((s) => !deshechas.has(s.scan_uuid)).length);
    this.reemplazadas.set(vivas.filter((s) => esReemplazada(s) && !deshechas.has(s.scan_uuid)).length);
    const proximos = rechazadas
      .filter((s) => !s.solo_manual)
      .map((s) => (s.proximo_intento ? Date.parse(s.proximo_intento) : 0))
      .map((t) => (Number.isFinite(t) ? t : 0));
    this.proximoRechazo.set(proximos.length ? Math.min(...proximos) : null);
  }

  // ───── Sync ─────

  /**
   * Drena la cola: POST de cada escaneo pendiente. Idempotente server-side.
   *
   * ⛔⛔ `[ICR.T0]` Qué se manda:
   * - lo `pendiente` **con fase** (lo que espera la fase no sale hasta `asignarFase`);
   * - lo `rechazado` sólo si ya le toca (espera creciente) y no es `solo_manual`, o si está en
   *   `forzar` («Reenviar» explícito);
   * - antes de reintentar sola una rechazada: si la pantalla sabe que su folio ya no está activo
   *   pasa a `descartado`; si en el equipo hay una captura MÁS NUEVA del mismo producto queda
   *   `solo_manual: 'reemplazada'` (reenviarla sola podría pisarla o sumarse).
   * Los `ambiguo` y `falta_unidad` esperan a una persona; los `descartado` no se mandan solos.
   */
  async flush(
    opts: {
      forzar?: string[];
      /** `[ICR.T0]` Reenviadas desde SU fila: salen aunque ya haya subido una más nueva (la persona vio el aviso). */
      aunqueHayaMasNueva?: string[];
      /**
       * ⛔ `[ICR.13+13.O5]` (D5) **Esperar al envío que ya va en camino.** Sin esto, pedir «sube lo pendiente»
       * mientras otro envío está en curso regresa de inmediato sin haber subido nada, y quien preguntó —«Terminé»—
       * cerraba el anaquel creyendo que el teléfono estaba al día. Con `esperar`, se espera a que termine y se
       * manda una tanda propia. Los disparadores automáticos (cada 15 s, volver la red) no esperan: no se encolan.
       */
      esperar?: boolean;
    } = {},
  ): Promise<ResultadoDeSubir> {
    const nada: ResultadoDeSubir = { synced: 0, failed: 0, discarded: 0, ambiguous: 0, rejected: 0 };
    if (typeof navigator !== 'undefined' && !navigator.onLine) return nada;
    if (this.enCurso) {
      if (!opts.esperar) return nada;
      // Uno tras otro, nunca dos tandas a la vez: cada quien que espera vuelve a mirar al despertar.
      while (this.enCurso) await this.enCurso.catch(() => undefined);
    }
    const tanda = this.enviarTanda(opts);
    this.enCurso = tanda;
    try {
      return await tanda;
    } finally {
      if (this.enCurso === tanda) this.enCurso = null;
    }
  }

  /** Una tanda de envío. ⛔ Sólo la llama `flush`, que cuida que no haya dos a la vez. */
  private async enviarTanda(opts: { forzar?: string[]; aunqueHayaMasNueva?: string[] }): Promise<ResultadoDeSubir> {
    const out: ResultadoDeSubir = { synced: 0, failed: 0, discarded: 0, ambiguous: 0, rejected: 0 };
    this.flushing = true;
    this.syncing.set(true);
    try {
      // ⛔⛔ `[ICR.R4b]` (D37) Sólo lo de quien tiene la sesión (y lo de antes, sin dueño: D38). El servidor atribuye la
      // captura a quien manda la petición: subir la de otra persona con esta sesión la ponía a nombre de quien no contó.
      const uid = this.uidDeLaSesion();
      const all = (await this.db.inventoryScans.toArray()).filter((s) => !this.esAjena(s, uid));
      const ahora = Date.now();
      const forzar = new Set(opts.forzar ?? []);
      const aunque = new Set(opts.aunqueHayaMasNueva ?? []);
      const pend: (CapturaEnCola & { capture_pass: number })[] = [];
      // ⛔⛔ `[ICR.T0]` EN ORDEN DE CAPTURA, uno por uno: el servidor se queda con la que llega al
      // último por (rack, persona). Dexie las devuelve por `scan_uuid`, que es aleatorio.
      for (const s of enOrdenDeCaptura(all)) {
        // ⛔ `[ICR.M10]` Los `ambiguo` NO se reintentan solos: volverían a chocar con el mismo
        // 409 para siempre. Salen de la cola cuando una persona elige el producto.
        if (s.sincronizado || s.estado === 'descartado' || s.estado === 'ambiguo' || s.estado === 'falta_unidad') continue;
        if (!tieneFase(s)) continue; // `[ICR.T0]` espera la fase: no se manda con una supuesta
        if (s.estado === 'rechazado' && !forzar.has(s.scan_uuid)) {
          if (s.solo_manual || !rechazoVencido(s.proximo_intento, ahora)) continue;
          const inactivo = this.motivoDeFolioInactivo(s.count_id);
          if (inactivo) {
            await this.db.inventoryScans.update(s.scan_uuid, { estado: 'descartado', motivo_descarte: inactivo });
            out.discarded++;
            continue;
          }
        }
        /*
          ⛔ `[ICR.T0]` Si una captura MÁS NUEVA del mismo producto, mismo rack y misma vuelta YA
          LLEGÓ al servidor, mandar ésta la haría ganar (el servidor se queda con la última que
          llega). No sale —ni sola ni con «Reenviar las N»—: queda `reemplazada`, visible, y sólo
          sale con el «Reenviar» de SU fila (`aunqueHayaMasNueva`). Si las dos están pendientes
          no hace falta: salen las dos en orden de captura y la nueva gana sola.
        */
        // ⭐ `[ICR.Z1.14]` Una que SUMA (o un deshacer) no puede pisar a nadie: el orden no importa y sale siempre.
        const conTipo = s as CapturaEnCola;
        const conmuta = conTipo.capture_kind === 'add' || !!conTipo.undo_of;
        if (!conmuta && !aunque.has(s.scan_uuid) && hayCapturaMasNuevaSincronizada(s, all)) {
          if (s.solo_manual !== 'reemplazada') {
            await this.db.inventoryScans.update(s.scan_uuid, {
              estado: 'rechazado',
              solo_manual: 'reemplazada',
              motivo_descarte: 'Una captura más nueva de este producto en el mismo rack ya subió: ésta no se manda sola.',
            });
          }
          continue;
        }
        pend.push(s);
      }
      // (tercera revisión a ciegas, 3) Las que en ESTA tanda salieron y se quedaron sin respuesta: su deshacer no
      // sale detrás (la petición puede seguir viva en el servidor, y un «no está en el folio» aún no probaría nada).
      const sinRespuestaAhora = new Set<string>();
      // (cuarta revisión a ciegas, 3) Las capturas que tienen un deshacer en este teléfono: al entrar, lo sueltan.
      const conDeshacer = deshechasDe(all);
      for (const s of pend) {
        /*
          ⛔ `[ICR.13+13.O5]` (revisión a ciegas, H2) **Un deshacer no sale antes que lo que deshace**, mientras lo
          que deshace vaya a salir solo: espera a que entre. Si el servidor ya dijo con motivo que NO entró, no hay
          nada que deshacer: se van las dos (la persona ya la había quitado). Y si lo que deshace NO va a salir solo,
          el deshacer sale a preguntar (tercera revisión, abajo).
        */
        const deshace = (s as CapturaEnCola).undo_of;
        // El blanco, si sigue en este teléfono SIN subir (si ya subió, el deshacer es un envío cualquiera).
        let blancoSinSubir: InventoryScanPending | null = null;
        if (deshace) {
          const blanco = await this.db.inventoryScans.get(deshace);
          if (blanco && !blanco.sincronizado) {
            if (noEntro(blanco)) {
              await this.tirarLasDos(blanco.scan_uuid, s.scan_uuid);
              // (segunda revisión) Salieron de la cola sin entrar: quien llamó refresca sus listas.
              out.discarded++;
              continue;
            }
            /*
              ⛔ (tercera revisión a ciegas, 3) **El deshacer sólo espera a lo que va a salir solo** (`pendiente`).
              Esperar a un blanco que no sale —rechazado con un envío en duda, o parado en la bandeja— era esperar para
              siempre: el deshacer quedaba «por subir» y, en un 13+13, ese teléfono no cerraba ningún anaquel.
              En cualquier otro caso SALE, y lo que conteste el servidor es la respuesta a «¿entró?»:
              lo aplica → sí había entrado; «esa captura no está en el folio» → no entró (abajo); un 403 → no dice nada.
              (segunda revisión, H-A) El de un «sin nombre» también sale: su escaneo entra cuando el supervisor lo
              nombre, y hasta entonces el servidor lo rechaza y aquí queda para reintento.
            */
            // Una fila de una versión anterior puede no traer `estado`: es una pendiente.
            if ((blanco.estado ?? 'pendiente') === 'pendiente' || sinRespuestaAhora.has(blanco.scan_uuid)) continue;
            blancoSinSubir = blanco;
          }
        }
        // ⛔ (segunda revisión, H-B y H-E) Marcada ANTES de mandar; si ya no está en la cola, no se manda.
        if (!(await this.marcarEnVuelo(s.scan_uuid))) continue;
        try {
          // ⭐ `[ICR.M13]` La respuesta se LEE. Antes se descartaba y con ella el aviso de que
          // alguien más ya había contado ese producto en otro rack.
          const res = await firstValueFrom(
            this.http.post<RespuestaDeCaptura>(`${this.apiUrl}/commercial/inventory/counts/${s.count_id}/count`, {
              scan_uuid: s.scan_uuid,
              capture_pass: s.capture_pass,
              quantity: s.quantity,
              unit: s.unit ?? undefined,
              // `[ICR.M46]` El factor DECLARADO. Sólo viaja si existe: si no, manda el catálogo.
              ...(s.unit_factor ? { unit_factor: s.unit_factor } : {}),
              // `[ICR.M3]` El rack donde estaba parada la persona. Se omite cuando no hay —el
              // servidor lo toma como «sin rack»—, y nunca se manda vacío.
              ...(s.aisle_id ? { aisle_id: s.aisle_id } : {}),
              // `[ICR.Z1.17]` «¿No es este producto?»: el código escaneado viaja como `scanned_barcode` (el
              // servidor lo guarda en la bitácora como testigo del código cruzado). ⛔ NUNCA como `barcode`
              // junto a `product_id`: en folios de inventory el servidor resuelve primero por `barcode`.
              ...(s.product_id ? { product_id: s.product_id, ...((s as CapturaEnCola).codigo_cruzado && s.barcode ? { scanned_barcode: s.barcode } : {}) } : { barcode: s.barcode }),
              // ⭐ `[ICR.Z1.14]` Qué ES la captura. Una guardada por la versión anterior no lo trae y
              //    el servidor la trata como siempre (reemplaza).
              ...(s.capture_kind ? { capture_kind: s.capture_kind } : {}),
              ...(s.undo_of ? { undo_of: s.undo_of } : {}),
              // ⭐ `[ICR.Z1.3]` El nivel. Una guardada antes no lo trae: viaja sin nivel, como hasta hoy.
              ...((s as CapturaEnCola).bin_id ? { bin_id: (s as CapturaEnCola).bin_id } : {}),
              // ⭐ `[ICR.Z1.4]` La captura mixta viaja con sus partes; el servidor resuelve cada factor.
              ...((s as CapturaEnCola).partes?.length ? { partes: (s as CapturaEnCola).partes } : {}),
              // ⭐ `[ICR.R2d]` «No hay» viaja con su marca: el servidor la guarda y ya no se confunde con un dedo resbalado.
              ...((s as CapturaEnCola).none_found ? { none_found: true } : {}),
              // `[ICR.T0]` La hora del teléfono. El servidor todavía no la lee (T2): es opcional.
              captured_at: s.captured_at ?? s.client_ts,
            }).pipe(timeout(ENVIO_DE_CAPTURA_TIMEOUT_MS)), // `[ICR.13+13.O5]` (D6)
          );
          // (tercera revisión a ciegas, 3) El servidor APLICÓ el deshacer de una captura que aquí seguía «sin
          // subir»: sí estaba en el folio. Deja de reintentarse y de listarse como rechazada. (cuarta revisión) Va
          // ANTES de marcar el deshacer: si la aplicación muere en medio, el deshacer se reenvía y el servidor lo
          // reconoce; al revés, la captura reaparecía como «rechazada, no ha entrado».
          if (blancoSinSubir)
            await this.db.inventoryScans.update(blancoSinSubir.scan_uuid, {
              sincronizado: true, estado: 'pendiente', sin_respuesta: false,
              motivo_descarte: undefined, candidatos: undefined, proximo_intento: undefined, solo_manual: undefined,
            });
          // ⛔ (cuarta revisión a ciegas, 3) Entró una captura que la persona ya había deshecho: su deshacer, que
          // el servidor venía rechazando, deja de esperar el reintento. Queda «por subir» (un 13+13 no cierra el
          // anaquel con el número deshecho vivo) y sale en la siguiente tanda.
          if (!deshace && conDeshacer.has(s.scan_uuid)) await this.soltarElDeshacerDe(s.scan_uuid);
          await this.db.inventoryScans.update(s.scan_uuid, {
            sincronizado: true,
            // `[ICR.T0]` Una rechazada que por fin entró deja de estarlo.
            ...(s.estado === 'rechazado'
              ? { estado: 'pendiente' as const, motivo_descarte: undefined, proximo_intento: undefined, solo_manual: undefined }
              : {}),
          });
          out.synced++;
          this.registrarAviso(s, res);
          if (res?.duplicate && res.product_id && s.product_id && res.product_id !== s.product_id)
            this.nombradasPorElSupervisor.update((a) => [...a.filter((y) => y.scan_uuid !== s.scan_uuid), { scan_uuid: s.scan_uuid, nombre: res.product_name ?? null }]);
        } catch (e: any) {
          /*
            ⛔ `[ICR.13+13.O5]` (D6) **El servidor no contestó en un minuto.** La captura queda como estaba —pendiente:
            se vuelve a intentar— y la TANDA SE CORTA: si la red no contesta, las que siguen esperarían lo mismo una
            por una. Reenviarla no duplica: el servidor la reconoce por su `scan_uuid`.
          */
          if (e instanceof TimeoutError) {
            // (revisión a ciegas, H2) `sin_respuesta`: quizá sí entró. «Deshacer» ya no la borra de aquí.
            await this.db.inventoryScans.update(s.scan_uuid, { intentos_fallidos: (s.intentos_fallidos || 0) + 1, ultimo_intento: new Date().toISOString(), sin_respuesta: true });
            out.failed++;
            break;
          }
          /*
            ⛔ (tercera revisión a ciegas, 3) **«Esa captura no está en el folio»**, contestado al deshacer de una
            captura que NO es un «sin nombre»: el servidor la buscó por su identificador y no la tiene. Es la prueba
            que le faltaba a «quizá entró»: no entró. Se van las dos — si la captura se quedara, volvería a salir
            sola más tarde y entraría sin su deshacer.
          */
          // ⛔ (cuarta revisión a ciegas, 2) Y sólo si la captura salió con su PRODUCTO. Una que salió sólo con su
          // código pudo quedar guardada allá como «sin nombre» y perderse esa respuesta: este teléfono no lo sabría, y
          // «no está en el folio» sería cierto y no probaría nada.
          if (blancoSinSubir && !!blancoSinSubir.product_id && !laTieneElServidor(blancoSinSubir) && e?.status === 404 && e?.error?.code === 'CAPTURA_NO_ENCONTRADA') {
            await this.tirarLasDos(blancoSinSubir.scan_uuid, s.scan_uuid);
            out.discarded++;
            continue;
          }
          // `[ICR.T0]` Una sola regla decide, escrita y probada en `cola-de-captura.fallo.ts`.
          const fallo = this.clasificar(e, s);
          const marca = { intentos_fallidos: (s.intentos_fallidos || 0) + 1, ultimo_intento: new Date().toISOString() };
          // ⛔ `[ICR.13+13.O5]` (H2) El servidor CONTESTÓ con motivo: esta captura no entró. Deja de ser «quizá entró».
          // ⛔ (segunda revisión, H-D) Salvo un 403: lo contesta la guarda de la ruta, ANTES de que el servicio mire si
          // la captura ya estaba en el folio. Dice que ESTE envío no entró; de uno anterior que quedó sin respuesta no
          // dice nada. Con 403 la marca vuelve a lo que era antes de este envío (`s` es la foto de antes de marcar).
          // (tercera revisión a ciegas) La marca viaja en la MISMA escritura que el estado nuevo: en dos, un corte
          // entre ambas dejaba «no entró» sobre una fila que el servidor acababa de guardar como «sin nombre».
          const duda: { sin_respuesta?: boolean; guardada_para_supervisor?: boolean; descartada_por_supervisor?: boolean } = fallo.destino !== 'reintentar'
            ? {
                sin_respuesta: (e as { status?: unknown })?.status === 403 ? !!s.sin_respuesta : false,
                // ⭐ `[ICR.8E.1]` La rechazó pero la guardó completa: la resuelve el supervisor.
                ...((e as { error?: { guardada?: unknown } })?.error?.guardada === true ? { guardada_para_supervisor: true } : {}),
                ...((e as { error?: { code?: unknown } })?.error?.code === 'CAPTURA_DESCARTADA' ? { descartada_por_supervisor: true } : {}),
              }
            : {};
          switch (fallo.destino) {
            case 'ambiguo':
              /*
                ⛔⛔ `[ICR.M10]` **Esto NO es un descarte.** El código casa con más de un
                producto —en el folio de Yurécuaro una CUCHARA y un TENEDOR de Reyher comparten
                código, y dos sabores de gomitas Canel's también— y la captura sigue siendo
                buena: lo único que falta es que alguien diga cuál de los dos contó.
              */
              await this.db.inventoryScans.update(s.scan_uuid, {
                estado: 'ambiguo',
                motivo_descarte: fallo.motivo ?? 'El código coincide con más de un producto',
                candidatos: Array.isArray(e?.error?.candidates) ? e.error.candidates : [],
                ...duda,
              });
              out.ambiguous++;
              break;
            case 'sin-producto':
              /*
                ⭐ `[ICR.T0]` **El código no casa con ningún producto** (404 «Sin producto para el
                código»): va a la MISMA bandeja que el ambiguo, sin candidatos, y la persona lo
                busca. Al elegir, `resolveAmbiguous` la reenvía con el mismo `scan_uuid`.
              */
              await this.db.inventoryScans.update(s.scan_uuid, {
                estado: 'ambiguo',
                motivo_descarte: fallo.motivo ?? 'El código no casa con ningún producto',
                candidatos: [],
                // ⛔ (tercera revisión a ciegas, 2) El servidor la GUARDÓ como «sin nombre». Se anota como dato:
                // deducirlo de «ambiguo sin candidatos» se perdía en cuanto la persona elegía un producto aquí.
                guardada_sin_nombre: true,
                ...duda,
              });
              out.ambiguous++;
              break;
            case 'falta-unidad': {
              // ⭐ `[ICR.T0]` El código es de otra unidad: la persona la elige en un toque.
              const ops: unknown[] = Array.isArray(e?.error?.units_available) ? e.error.units_available : [];
              const unidades_posibles = ops.flatMap((u) => {
                const x = (u ?? {}) as { unit?: unknown; factor?: unknown };
                if (typeof x.unit !== 'string' || !x.unit) return [];
                const factor = Number(x.factor);
                return [{ unit: x.unit, factor: factor > 0 ? factor : null }];
              });
              await this.db.inventoryScans.update(s.scan_uuid, {
                estado: 'falta_unidad',
                motivo_descarte: fallo.motivo ?? 'Di en qué unidad contaste.',
                unidades_posibles,
                ...duda,
              });
              out.ambiguous++;
              break;
            }
            case 'descartado':
              // El folio ya no admite conteos (cerrado, cancelado, reconciliado): el único terminal.
              await this.db.inventoryScans.update(s.scan_uuid, {
                estado: 'descartado',
                motivo_descarte: fallo.motivo ?? 'El folio ya no admite conteos',
                ...marca,
                ...duda,
              });
              out.discarded++;
              break;
            case 'segregacion':
              // ⛔ `[ICR.T0]` Otra persona tiene que contarla en esta vuelta: reintentarla sola no
              // cambia nada. Queda visible y sólo sale con «Reenviar».
              await this.db.inventoryScans.update(s.scan_uuid, {
                estado: 'rechazado',
                motivo_descarte: fallo.motivo ?? 'Este producto lo debe contar otra persona en esta vuelta.',
                solo_manual: 'segregacion',
                ...marca,
                ...duda,
              });
              out.rejected++;
              break;
            case 'rechazado': {
              /*
                ⛔⛔ `[ICR.T0]` **Rechazada, no perdida ni terminal.** Antes un 4xx volvía cada
                15 s para siempre; ahora espera 2, 5, 15 y 30 min (tope), o a que algo cambie
                (sesión, permisos, fase, rack, una lectura buena del avance, «Reenviar»).
              */
              const rechazos = (s.rechazos || 0) + 1;
              await this.db.inventoryScans.update(s.scan_uuid, {
                estado: 'rechazado',
                // (quinta revisión a ciegas, 1) El deshacer de un «sin nombre» no es un rechazo cualquiera: espera.
                motivo_descarte: blancoSinSubir && esSinNombre(blancoSinSubir) && e?.error?.code === 'CAPTURA_NO_ENCONTRADA'
                  ? ESPERA_A_QUE_LA_NOMBREN
                  : (fallo.motivo ?? 'El servidor rechazó la captura'),
                rechazos,
                proximo_intento: new Date(Date.now() + esperaTrasRechazoMs(rechazos)).toISOString(),
                solo_manual: undefined,
                ...marca,
                ...duda,
              });
              out.rejected++;
              break;
            }
            default:
              // Transitorio (red, 5xx, 401/408/429, respuesta que no es de la API) → reintentar luego.
              // ⛔ `[ICR.13+13.O5]` (H2) Sin respuesta que diga que NO entró: quizá sí entró.
              await this.db.inventoryScans.update(s.scan_uuid, { ...marca, sin_respuesta: true });
              sinRespuestaAhora.add(s.scan_uuid);
              out.failed++;
          }
        }
      }
    } finally {
      this.flushing = false;
      this.syncing.set(false);
      // ⭐ `[ICR.Z1.19]` La franja dice la verdad: «sin subir: se reintenta solo» sólo tras un fallo REAL.
      this.ultimoEnvioFallo.set(out.failed > 0);
      await this.refreshPending();
    }
    return out;
  }
}

// ───────────────────────── Reglas de la cola, sin estado ─────────────────────────

/** `[ICR.T0]` Una vuelta es un entero ≥ 1; cualquier otra cosa es «no se sabe». */
function vueltaValida(v: unknown): number | null {
  const n = Number(v);
  return v !== null && v !== undefined && Number.isInteger(n) && n >= 1 ? n : null;
}

function tieneFase(s: InventoryScanPending): s is InventoryScanPending & { capture_pass: number } {
  return vueltaValida(s.capture_pass) !== null;
}

/**
 * Espera a que una PERSONA conteste algo: qué producto (ambiguo), en qué unidad, o
 * `[ICR.T0]` a qué vuelta va (la fase cambió mientras esperaba).
 */
function esperaAUnaPersona(s: InventoryScanPending): boolean {
  return s.estado === 'ambiguo' || s.estado === 'falta_unidad' || s.solo_manual === 'fase_cambio';
}

/** `[ICR.T0]` Hay una más nueva del mismo producto: no sale sola, y no es un rechazo del servidor. */
function esReemplazada(s: InventoryScanPending): boolean {
  return s.estado === 'rechazado' && s.solo_manual === 'reemplazada';
}

/**
 * `[ICR.13+13.O5]` (revisión a ciegas, H2) El servidor ya dijo, con motivo, que esta captura NO entró al folio (la
 * rechazó, o espera a que una persona diga el producto o la unidad) y ningún envío posterior quedó sin respuesta.
 */
function noEntro(s: InventoryScanPending): boolean {
  if (s.sincronizado || s.sin_respuesta || laTieneElServidor(s)) return false;
  return s.estado === 'rechazado' || s.estado === 'ambiguo' || s.estado === 'falta_unidad' || s.estado === 'descartado';
}

/**
 * ⛔ `[ICR.13+13.O5]` (segunda revisión a ciegas, H-A) **Un escaneo «sin nombre»**: el código no casó con ningún
 * producto (va a la bandeja de ambiguos SIN candidatos). No entró al folio, pero el servidor lo GUARDÓ como
 * pendiente y entra cuando el supervisor le pone nombre. Para este teléfono no es «no entró»: borrarlo de aquí lo
 * dejaba vivo allá («anoté 12, deshice, anoté 2» terminaba en 14 al nombrarlo). El ambiguo CON candidatos es otra
 * cosa: el servidor contestó «elige cuál» y no guardó nada.
 */
/** `[ICR.13+13.O5]` (quinta revisión a ciegas) Lo que dice la fila del deshacer de un escaneo «sin nombre». */
const ESPERA_A_QUE_LA_NOMBREN = 'Se deshace cuando el supervisor le ponga nombre a ese código. Avísale.';
function esSinNombre(s: InventoryScanPending): boolean {
  // (tercera revisión a ciegas, 2) Primero el DATO (`guardada_sin_nombre`, lo anota la respuesta del servidor); la
  // deducción queda para las filas que guardó la versión anterior, que no lo traen.
  return !s.sincronizado && (s.guardada_sin_nombre === true || (s.estado === 'ambiguo' && !(s.candidatos?.length)));
}
/** `[ICR.8E.1]` No entró al folio, pero el servidor la guardó: allá sigue viva y borrarla sólo de aquí la dejaría entrar. */
function laTieneElServidor(s: InventoryScanPending): boolean {
  return esSinNombre(s) || (!s.sincronizado && s.guardada_para_supervisor === true && s.estado !== 'descartado');
}
/**
 * `[ICR.13+13.O5]` (tercera revisión a ciegas, 1) Las listas de «falta que hagas algo», sin lo que la persona ya
 * deshizo (ofrecerle «Buscar el producto» por algo deshecho lo metía al folio).
 */
function sinLoDeshecho<T extends InventoryScanPending>(filas: T[], todas: InventoryScanPending[]): T[] {
  // ⛔ (cuarta revisión a ciegas, 1) El DESHACER nunca se esconde. Escondido mientras su captura no subía, un
  // deshacer rechazado con 403 de una captura que sí había entrado dejaba la pantalla en «todo lo que contaste ya
  // se subió» con el número deshecho vivo en el folio. La fila dice «Deshacer de…».
  const deshechas = deshechasDe(todas);
  return filas.filter((f) => !deshechas.has(f.scan_uuid));
}
/** Los `scan_uuid` de las capturas que tienen en este teléfono un deshacer que todavía no sube. */
function deshechasDe(todas: InventoryScanPending[]): Set<string> {
  return new Set(
    (todas as CapturaEnCola[]).filter((s) => !!s.undo_of && !s.sincronizado && s.estado !== 'descartado').map((s) => s.undo_of as string),
  );
}
/** Lo que sube solo con señal (con fase ya, o en cuanto se lea): ni espera a nadie ni fue rechazado. */
function subeSola(s: InventoryScanPending): boolean {
  return !s.sincronizado && s.estado !== 'descartado' && s.estado !== 'rechazado' && !esperaAUnaPersona(s);
}
