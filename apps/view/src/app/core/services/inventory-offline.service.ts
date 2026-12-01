import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { OfflineDatabaseService, InventoryScanPending, InventoryCatalogEntry } from './offline-database.service';
import { normalizarCodigoDeBarras } from './codigo-de-barras-normalizado';

/**
 * Fase OFF — conteo de inventario offline-first (cliente).
 *
 * - **Outbox** de escaneos (Dexie `inventoryScans`): el escaneo se persiste local
 *   primero (cero pérdida), con `scan_uuid` (idempotency key; el backend dedup
 *   con inventory_count_scan_log) y `capture_pass`.
 * - **Catálogo offline** (Dexie `inventoryCatalog`): resolve barcode→producto sin
 *   red. Se cachea el folio al iniciar la jornada + lazy en cada resolve online.
 * - **Sync** en reconexión (listener `online`) + manual. 409 (folio cerrado) →
 *   el escaneo se marca `descartado` (auditable), no se pierde silenciosamente.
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
  sku?: string | null;
  product_name?: string | null;
  capture_mode?: 'first' | 'correction' | 'added';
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
  readonly online = signal(typeof navigator !== 'undefined' ? navigator.onLine : true);
  readonly syncing = signal(false);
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
  private registrarAviso(s: InventoryScanPending, res: RespuestaDeCaptura | null | undefined) {
    const modo = res?.capture_mode;
    if (modo !== 'correction' && modo !== 'added') return;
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

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => { this.online.set(true); this.flush(); });
      window.addEventListener('offline', () => this.online.set(false));
    }
    this.refreshPending();
  }

  newScanUuid(): string {
    return typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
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
    for (const r of rows) {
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
      const base = { count_id: countId, ...r };
      if (r.barcode) {
        entries.push({ id: `${countId}:${r.barcode}`, ...base });
        const norm = normalizarCodigoDeBarras(r.barcode);
        if (norm && norm !== r.barcode) entries.push({ id: `${countId}:${norm}`, ...base });
      }
      // ⛔ La entrada por SKU va SIEMPRE, tenga código o no: es la unica puerta de los
      // productos sin etiqueta, y la segunda de todos los demas.
      if (r.sku) entries.push({ id: `${countId}:sku:${String(r.sku).toUpperCase()}`, ...base });
    }
    if (entries.length) await this.db.inventoryCatalog.bulkPut(entries);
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
  ): Promise<{ total: number; pendientes: number; esperando: number; subidas: number }> {
    const todas = await this.db.inventoryScans.where('count_id').equals(countId).toArray();
    const vivas = todas.filter((s) => s.estado !== 'descartado');
    // `[ICR.M51]` «Pendiente» = lo que sube solo. Lo ambiguo espera a una persona y va aparte,
    // o la línea de «guardado en este equipo» promete una subida que no va a ocurrir.
    const pendientes = vivas.filter((s) => !s.sincronizado && s.estado !== 'ambiguo').length;
    const esperando = vivas.filter((s) => !s.sincronizado && s.estado === 'ambiguo').length;
    return { total: vivas.length, pendientes, esperando, subidas: vivas.length - pendientes - esperando };
  }

  // ───── Outbox de escaneos ─────

  /** Encola un escaneo (se persiste antes que la red → cero pérdida). */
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
    capture_pass: number;
  }): Promise<void> {
    await this.db.inventoryScans.put({
      scan_uuid: scan.scan_uuid,
      count_id: scan.count_id,
      product_id: scan.product_id ?? null,
      barcode: scan.barcode ?? null,
      quantity: scan.quantity,
      unit: scan.unit ?? null,
      unit_factor: scan.unit_factor ?? null,
      aisle_id: scan.aisle_id ?? null,
      capture_pass: scan.capture_pass,
      client_ts: new Date().toISOString(),
      sincronizado: false,
      intentos_fallidos: 0,
      ultimo_intento: '',
      estado: 'pendiente',
    });
    this.refreshPending();
  }

  async pendingFor(countId: string): Promise<InventoryScanPending[]> {
    return (await this.db.inventoryScans.where('count_id').equals(countId).toArray())
      .filter((s) => !s.sincronizado && s.estado !== 'descartado');
  }

  async discardedFor(countId: string): Promise<InventoryScanPending[]> {
    return (await this.db.inventoryScans.where('count_id').equals(countId).toArray())
      .filter((s) => s.estado === 'descartado');
  }

  /** `[ICR.M10]` Los escaneos detenidos esperando que una persona diga qué producto contó. */
  async ambiguousFor(countId: string): Promise<InventoryScanPending[]> {
    return (await this.db.inventoryScans.where('count_id').equals(countId).toArray())
      .filter((s) => s.estado === 'ambiguo' && !s.sincronizado);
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
   * `[ICR.M51]` Dos números, porque son dos cosas: lo que la red va a resolver sola y lo que
   * espera a una persona. Antes era uno solo y prometía por los dos.
   */
  private async refreshPending(): Promise<void> {
    const all = await this.db.inventoryScans.toArray();
    const vivas = all.filter((s) => !s.sincronizado && s.estado !== 'descartado');
    this.pending.set(vivas.filter((s) => s.estado !== 'ambiguo').length);
    this.esperandoEleccion.set(vivas.filter((s) => s.estado === 'ambiguo').length);
  }

  // ───── Sync ─────

  /** Drena la cola: POST de cada escaneo pendiente. Idempotente server-side. */
  async flush(): Promise<{ synced: number; failed: number; discarded: number; ambiguous: number }> {
    const out = { synced: 0, failed: 0, discarded: 0, ambiguous: 0 };
    if (this.flushing || (typeof navigator !== 'undefined' && !navigator.onLine)) return out;
    this.flushing = true;
    this.syncing.set(true);
    try {
      const all = await this.db.inventoryScans.toArray();
      // ⛔ `[ICR.M10]` Los `ambiguo` NO se reintentan solos: volverían a chocar con el mismo
      // 409 para siempre. Salen de la cola cuando una persona elige el producto.
      const pend = all.filter((s) => !s.sincronizado && s.estado !== 'descartado' && s.estado !== 'ambiguo');
      for (const s of pend) {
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
              ...(s.product_id ? { product_id: s.product_id } : { barcode: s.barcode }),
            }),
          );
          await this.db.inventoryScans.update(s.scan_uuid, { sincronizado: true });
          out.synced++;
          this.registrarAviso(s, res);
        } catch (e: any) {
          const status = e?.status;
          if (status === 409 && e?.error?.code === 'CODIGO_AMBIGUO') {
            /*
              ⛔⛔ `[ICR.M10]` **Esto NO es un descarte.** El código casa con más de un
              producto —en el folio de Yurécuaro una CUCHARA y un TENEDOR de Reyher comparten
              código, y dos sabores de gomitas Canel's también— y la captura sigue siendo
              buena: lo único que falta es que alguien diga cuál de los dos contó.

              Antes de esta rama caía en el `if (status === 409)` de abajo y se marcaba
              `descartado`: la mercancía contada moría en silencio por un defecto del
              catálogo, no del folio.
            */
            await this.db.inventoryScans.update(s.scan_uuid, {
              estado: 'ambiguo',
              motivo_descarte: e?.error?.message || 'El código coincide con más de un producto',
              candidatos: Array.isArray(e?.error?.candidates) ? e.error.candidates : [],
            });
            out.ambiguous++;
          } else if (status === 409) {
            // Folio cerrado/no admite conteos → descartar (auditable), no reintentar.
            await this.db.inventoryScans.update(s.scan_uuid, {
              estado: 'descartado',
              motivo_descarte: e?.error?.message || 'El folio ya no admite conteos',
            });
            out.discarded++;
          } else {
            // Transitorio (0/timeout/5xx) o 4xx → reintentar luego.
            await this.db.inventoryScans.update(s.scan_uuid, {
              intentos_fallidos: (s.intentos_fallidos || 0) + 1,
              ultimo_intento: new Date().toISOString(),
            });
            out.failed++;
          }
        }
      }
    } finally {
      this.flushing = false;
      this.syncing.set(false);
      await this.refreshPending();
    }
    return out;
  }
}
