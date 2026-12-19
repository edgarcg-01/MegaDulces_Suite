import { Injectable, WritableSignal, computed, effect, inject, signal, untracked } from '@angular/core';
import { Observable, Subscription, firstValueFrom, tap, timeout } from 'rxjs';
import type { CargaAbierta, CierreDeCarga, ConteoDeCarga, EtiquetasParaLaPc, LecturaEnCarga, ProductoEnCarga, ResultadoDeCarga } from '@megadulces/contracts';
import { AuthService } from '../../../../core/services/auth.service';
import { ReceivingLoadService } from '../../receiving-load.service';
import { imprimirEtiquetasRecepcion } from '../../etiquetas-caja-impresion';
import { MAX_INTENTOS_500, TOPE, esFallaDeRed, esSinRed, nuevaLlave } from '../anden-offline';
import { finDeMes } from '../recibir-oc';
import { imprimeEnEsteEquipo } from '../sucursal-para-recibir';
import {
  type CargaEnPantalla, type OpDeCarga, type OpLeer, type PorResolver,
  esCargaCerrada, leerGuardado, porCuantas, porResolver, restar, sumar,
} from './conteo-de-carga';

/**
 * La lectura que se enseña en grande: SIEMPRE la última que hizo la persona, aunque el servidor no haya contestado. Si
 * siguiera ahí la anterior, «Deshacer» y «Varias iguales» caerían sobre otra caja. `lectura` llega con la respuesta.
 */
export interface UltimaLectura {
  uuid: string;
  barcode: string;
  qty: number;
  /** La cantidad se escribió a mano: no se multiplica por «varias iguales». */
  aMano: boolean;
  lectura: LecturaEnCarga | null;
}

type Suceso =
  | { tipo: 'sumada' }
  | { tipo: 'guardada' }
  | { tipo: 'quitada'; lectura: LecturaEnCarga }
  | { tipo: 'rechazada'; pendiente: PorResolver }
  | { tipo: 'no_quitada' };

/** Lo último que pasó, para decirlo y sonarlo. `n` cambia siempre: dos iguales seguidas son dos avisos. */
export type AvisoDeCarga = Suceso & { n: number };

const REINTENTO_MS = 5_000;
const REFRESCO_MS = 20_000;
/** Terminar y cerrar son de toda la carga: hasta 23 embarques, uno por uno. Repetirlos no duplica nada. */
const TOPE_CARGA_MS = 90_000;
const PREFIJO = 'md.carga-traspaso.';

/**
 * `[PQ.190]` La carga que se está contando y la cola de sus lecturas.
 *
 * Cada lectura se guarda en el equipo con su llave ANTES de mandarse (DT27): si la red se va o se recarga la página, sube
 * después y no suma dos veces. Se manda una a la vez y en orden, y lo contado se pinta de lo que contesta el servidor. Lo
 * que el servidor rechaza no se pierde: queda en «Por resolver».
 *
 * Es de toda la app y no de la pantalla: salir al menú no detiene lo que falta mandar.
 *
 * R3: también lleva en qué paso va la carga. `resultado` son las diferencias que se están viendo y `cierre`, lo que se cerró.
 * Cualquier cosa que cambie lo contado quita las diferencias de la vista: ya no son las de esa carga.
 */
@Injectable({ providedIn: 'root' })
export class CargaEnCursoService {
  private readonly api = inject(ReceivingLoadService);
  private readonly auth = inject(AuthService);

  readonly carga = signal<CargaEnPantalla | null>(null);
  readonly productos = signal<ProductoEnCarga[]>([]);
  readonly ultima = signal<UltimaLectura | null>(null);
  readonly aviso = signal<AvisoDeCarga | null>(null);
  readonly cola = signal<OpDeCarga[]>([]);
  readonly porResolver = signal<PorResolver[]>([]);
  /** El servidor no contestó la última vez: se sigue contando y se dice. */
  readonly sinRed = signal(false);
  /** Los vales de esta carga ya se cerraron: no suma más. */
  readonly cerrada = signal(false);
  /** Ya se sabe lo contado (al recargar la página, la lista tarda en llegar y vacío no es cero). */
  readonly leido = signal(false);
  readonly recontando = signal(false);
  /** Por qué no se pudo leer lo contado. Sin red no es error: se dice aparte y se reintenta solo. */
  readonly errorConteo = signal<unknown>(null);

  // ── `[PQ.199]` Las cajas sin etiqueta y sus etiquetas (anexo T.8, DT41) ──────────
  /** El mes de caducidad de cada producto que llegó en cajas sin etiqueta (`2027-08`), o `null`: no trae. */
  readonly caducidades = signal<Readonly<Record<string, string | null>>>({});
  /** Los productos por etiquetar a los que todavía no se les dio caducidad: con uno, no se cierra. */
  readonly faltanCaducidades = computed(() => (this.resultado()?.to_label ?? []).filter((p) => !(p.sku in this.caducidades())));
  /** En la PC, que tiene la impresora de etiquetas. */
  readonly imprimeAqui = imprimeEnEsteEquipo();
  /** Lo último que imprimió esta PC, para reimprimirlo. */
  readonly ultimaTanda = signal<readonly EtiquetasParaLaPc[]>([]);
  private readonly impresas = new Set<string>();

  readonly pendientes = computed(() => this.cola().length);
  /** Las lecturas de ESTA carga que no sumaron: con una sola no se termina (DT27). */
  readonly sinResolver = computed(() => {
    const ids = this.carga()?.session_ids ?? [];
    return this.porResolver().filter((p) => p.op.ids.some((i) => ids.includes(i)));
  });

  // ── Terminar y cerrar ────────────────────────────────────────────────────

  /** Las diferencias que se están viendo. */
  readonly resultado = signal<ResultadoDeCarga | null>(null);
  /** Qué se cerró y qué no. Sin fallas, la carga ya no se guarda en el equipo: esto sólo es el resumen. */
  readonly cierre = signal<CierreDeCarga | null>(null);
  readonly terminando = signal(false);
  readonly cerrando = signal(false);
  /** Alguien ya vio lo embarcado de esta carga: terminar otra vez no pide confirmarlo. */
  readonly revelada = signal(false);
  /** Por qué no se pudo terminar o cerrar. */
  readonly falla = signal<unknown>(null);
  /** El producto que se puso en cero desde las diferencias, hasta que se lea una caja suya. */
  readonly porRecontar = signal<{ sku: string; name: string | null } | null>(null);

  private duenio: string | null = null;
  private ocupado = false;
  private porRefrescar = false;
  private n = 0;
  private refresco?: Subscription;
  private reintento?: ReturnType<typeof setTimeout>;
  private reloj?: ReturnType<typeof setInterval>;
  /** Terminar o cerrar, en camino. */
  private paso?: Subscription;

  constructor() {
    // Lo guardado es de quien lo leyó: en un equipo compartido, otra persona no sube ni ve lo ajeno.
    this.de(this.auth.user()?.sub ?? null);
    effect(() => {
      const u = this.auth.user()?.sub ?? null;
      untracked(() => this.de(u));
    });
    if (typeof window !== 'undefined') window.addEventListener('online', () => this.mandar());
  }

  // ── Entrar y salir ───────────────────────────────────────────────────────

  entrar(c: CargaAbierta): void {
    this.poner({ session_ids: c.session_ids, warehouse: c.warehouse_code, origin: c.origin, origin_name: c.origin_name });
    this.recibir(c);
    this.porRefrescar = false;
    this.sinRed.set(false);
    this.mandar();
  }

  /** Vuelve a la carga que este equipo tenía abierta: se pinta y se pide lo contado. */
  retomar(): void {
    const c = this.carga();
    // Ya cerrada, no se vuelve a contar: se sigue viendo qué quedó.
    if (!c || this.cierre()) return;
    this.poner(c);
    this.mandar();
  }

  /** Sale al menú. Lo que falta mandar sigue su camino, y la carga queda abierta para cualquiera. */
  salir(): void {
    this.paso?.unsubscribe();
    this.refresco?.unsubscribe();
    clearInterval(this.reloj);
    this.carga.set(null);
    this.limpiar();
    this.guardar();
  }

  private poner(c: CargaEnPantalla): void {
    this.paso?.unsubscribe();
    this.limpiar();
    this.carga.set(c);
    this.porRefrescar = true;
    this.guardar();
    clearInterval(this.reloj);
    this.reloj = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      this.porRefrescar = true;
      this.mandar();
    }, REFRESCO_MS);
  }

  private limpiar(): void {
    this.productos.set([]);
    this.ultima.set(null);
    this.aviso.set(null);
    this.cerrada.set(false);
    this.leido.set(false);
    this.errorConteo.set(null);
    this.resultado.set(null);
    this.cierre.set(null);
    this.revelada.set(false);
    this.falla.set(null);
    this.porRecontar.set(null);
    this.caducidades.set({});
  }

  /** `[PQ.199]` La caducidad de un producto por etiquetar: un mes, `null` (no trae) o `undefined` (se borró: falta). */
  anotarCaducidad(sku: string, mes: string | null | undefined): void {
    this.caducidades.update((c) => {
      const x = { ...c };
      if (mes === undefined) delete x[sku];
      else x[sku] = mes;
      return x;
    });
  }

  /** `[PQ.199]` En la PC, las etiquetas de un cierre o de otro equipo de la misma persona: una vez por envío. */
  imprimirEtiquetas(etiquetas: readonly EtiquetasParaLaPc[]): void {
    if (!this.imprimeAqui) return;
    const nuevas = etiquetas.filter((e) => e.etiquetas?.length && !this.impresas.has(String(e.request_key ?? '').toLowerCase()));
    if (!nuevas.length) return;
    for (const e of nuevas) this.impresas.add(String(e.request_key ?? '').toLowerCase());
    this.ultimaTanda.set(nuevas);
    imprimirEtiquetasRecepcion(nuevas.flatMap((e) => e.etiquetas));
  }

  reimprimir(): void {
    const t = this.ultimaTanda();
    if (t.length) imprimirEtiquetasRecepcion(t.flatMap((e) => e.etiquetas));
  }

  // ── Lo que hace quien cuenta ─────────────────────────────────────────────

  leer(barcode: string): void {
    const c = this.carga();
    if (!c || this.cerrada()) return;
    this.encolar({ tipo: 'leer', uuid: nuevaLlave(), ids: c.session_ids, de: c.origin_name, intentos: 0, barcode, qty: 1 });
  }

  /** Deshace una lectura entera (DT24). La que todavía no sale del equipo se quita y ya. */
  deshacer(u: UltimaLectura): void {
    const c = this.carga();
    if (!c) return;
    const local = this.sinMandar(u.uuid);
    if (local) {
      this.cola.update((q) => q.filter((o) => o !== local));
      this.guardar();
      this.ultima.set(null);
      this.aviso.set(null);
      // Sustituía a otra que el servidor sí tiene: ésa es la que hay que deshacer.
      if (!local.reemplaza) return;
    }
    this.encolar({ tipo: 'deshacer', uuid: local?.reemplaza ?? u.uuid, ids: c.session_ids, de: c.origin_name, intentos: 0 });
  }

  /** «Eran 20»: la misma lectura, con su cantidad. Queda como UNA y se deshace entera. */
  cambiarCantidad(u: UltimaLectura, qty: number): void {
    const c = this.carga();
    if (!c || u.aMano || qty === u.qty) return;
    const local = this.sinMandar(u.uuid);
    if (local) {
      this.cola.update((q) => q.map((o) => (o === local ? { ...local, qty } : o)));
      this.guardar();
      this.ultima.set({ ...u, qty, lectura: porCuantas(u.lectura, qty) });
      return;
    }
    this.encolar({
      tipo: 'leer', uuid: nuevaLlave(), ids: c.session_ids, de: c.origin_name, intentos: 0, barcode: u.barcode, qty, reemplaza: u.uuid,
    }, porCuantas(u.lectura, qty));
  }

  /** La cantidad que la etiqueta no decía, o un reintento. La misma llave: tocarlo dos veces no suma dos. */
  resolver(p: PorResolver, lineQty?: number): void {
    if (!this.porResolver().includes(p)) return;
    this.porResolver.update((ps) => ps.filter((x) => x !== p));
    if (lineQty == null || !p.unit) {
      this.encolar({ ...p.op, intentos: 0 });
      return;
    }
    this.encolar({ ...p.op, intentos: 0, line_qty: lineQty, line_unit: p.unit }, {
      client_uuid: p.op.uuid, barcode: p.op.barcode, sku: p.op.barcode, name: p.name, qty: lineQty, unit: p.unit,
      line_qty: lineQty, line_unit: p.unit, by_hand: true, repeated: false,
    });
  }

  quitar(p: PorResolver): void {
    this.porResolver.update((ps) => ps.filter((x) => x !== p));
    this.guardar();
    const a = this.aviso();
    if (a?.tipo === 'rechazada' && a.pendiente === p) this.aviso.set(null);
  }

  /** Pone un producto en cero para contarlo otra vez. Con algo por mandar no: esa lectura caería después y sobraría. */
  recontar(sku: string): Observable<ConteoDeCarga> | null {
    const c = this.carga();
    if (!c || this.ocupado || this.pendientes()) return null;
    return this.aSolas(this.recontando, this.api.recontar({ session_ids: c.session_ids, sku }), TOPE.escritura, (r) => {
      this.recibir(r);
      if (!this.pendientes()) this.aviso.set(null);
    });
  }

  /** «Terminé de contar»: pide las diferencias. Con algo por mandar o por resolver no se puede (DT27). */
  terminar(): void {
    const c = this.carga();
    if (!c || this.cerrada() || this.ocupado || this.pendientes() || this.sinResolver().length) return;
    this.darPaso(this.aSolas(this.terminando, this.api.terminar({ session_ids: c.session_ids }), TOPE_CARGA_MS, (r) => {
      this.sinRed.set(false);
      this.revelada.set(true);
      // Se leyó otra caja mientras tanto: esas diferencias ya son viejas. Se sigue contando.
      if (this.pendientes()) return;
      this.porRecontar.set(null);
      this.resultado.set(r);
    }));
  }

  /** De las diferencias, otra vez a contar. Con `producto`, el que se puso en cero y hay que volver a leer. */
  seguirContando(producto: { sku: string; name: string | null } | null = null): void {
    this.resultado.set(null);
    this.cierre.set(null);
    this.falla.set(null);
    this.porRecontar.set(producto);
  }

  /** Cierra los embarques que llegaron, con las diferencias que se están viendo. Reintentar no cierra dos veces ninguno. */
  cerrar(): void {
    const c = this.carga();
    const r = this.resultado();
    if (!c || !r || this.ocupado) return;
    // `[PQ.199]` La caducidad de cada producto por etiquetar, en el último día de su mes (como en «Recibir camión»).
    const expiries = (r.to_label ?? []).map((p) => {
      const mes = this.caducidades()[p.sku];
      return { sku: p.sku, expiry: mes ? finDeMes(mes) : null };
    });
    const pedido = { session_ids: c.session_ids, revision: r.revision, ...(expiries.length ? { expiries } : {}) };
    this.darPaso(this.aSolas(this.cerrando, this.api.cerrar(pedido), TOPE_CARGA_MS, (x) => {
      this.sinRed.set(false);
      this.cierre.set(x);
      this.guardar();
      this.imprimirEtiquetas(x.labels ?? []);
    }));
  }

  private darPaso(o: Observable<unknown>): void {
    this.falla.set(null);
    this.paso = o.subscribe({ error: (e) => this.falla.set(e) });
  }

  /** Una operación de toda la carga, con la cola quieta: una lectura que cayera en medio cambiaría lo que contesta. */
  private aSolas<T>(bandera: WritableSignal<boolean>, pedir: Observable<T>, tope: number, siguiente: (r: T) => void): Observable<T> {
    this.refresco?.unsubscribe();
    this.ocupado = true;
    bandera.set(true);
    const fin = (): void => {
      this.ocupado = false;
      bandera.set(false);
      this.mandar();
    };
    return pedir.pipe(
      timeout(tope),
      tap({
        next: siguiente,
        error: (e) => {
          if (esCargaCerrada(e)) this.cerrada.set(true);
          fin();
        },
        complete: fin,
        unsubscribe: fin,
      }),
    );
  }

  // ── La cola ──────────────────────────────────────────────────────────────

  /** ¿Sigue en el equipo sin haberse mandado nunca? Si ya se intentó, el servidor pudo haberla recibido. */
  private sinMandar(uuid: string): OpLeer | null {
    const op = this.cola().find((o): o is OpLeer => o.uuid === uuid && o.tipo === 'leer');
    return op && !this.intentada.has(uuid) ? op : null;
  }
  private readonly intentada = new Set<string>();

  private encolar(op: OpDeCarga, lectura: LecturaEnCarga | null = null): void {
    this.cola.update((q) => [...q, op]);
    this.guardar();
    // Lo contado va a cambiar: las diferencias que se estaban viendo ya no son las de esta carga.
    this.resultado.set(null);
    this.falla.set(null);
    if (op.tipo === 'leer') {
      this.ultima.set({ uuid: op.uuid, barcode: op.barcode, qty: op.line_qty ?? op.qty, aMano: op.line_qty != null, lectura });
      if (this.sinRed()) this.avisar({ tipo: 'guardada' });
      else this.aviso.set(null);
    }
    this.mandar();
  }

  /** ¿La lectura que está en grande sigue por mandarse? */
  readonly ultimaEnCola = computed(() => {
    const u = this.ultima()?.uuid;
    return !!u && this.cola().some((o) => o.tipo === 'leer' && o.uuid === u);
  });

  /** Manda lo que haya, de a uno. Sin nada por mandar, pone al día lo contado (otra persona puede estar ayudando). */
  mandar(): void {
    if (this.ocupado || !this.duenio) return;
    if (!this.cola().length) {
      this.refrescar();
      return;
    }
    this.refresco?.unsubscribe();
    clearTimeout(this.reintento);
    this.ocupado = true;
    void this.vaciar().finally(() => {
      this.ocupado = false;
      if (this.cola().length) this.reintentarLuego();
      else this.refrescar();
    });
  }

  private async vaciar(): Promise<void> {
    const duenio = this.duenio;
    while (this.cola().length && this.duenio === duenio) {
      const op = this.cola()[0];
      this.intentada.add(op.uuid);
      try {
        await this.hacer(op);
        this.sinRed.set(false);
        if (this.duenio !== duenio) return;
        this.sacar(op);
      } catch (e) {
        if (this.duenio !== duenio) return;
        if (esFallaDeRed(e)) {
          this.sinRed.set(esSinRed(e));
          const delServidor = !esSinRed(e) && ((e as { status?: number }).status ?? 0) >= 500;
          if (!delServidor) return;
          if (op.intentos + 1 < MAX_INTENTOS_500) {
            this.cola.update(([, ...q]) => [{ ...op, intentos: op.intentos + 1 }, ...q]);
            this.guardar();
            return;
          }
        }
        this.sinRed.set(false);
        this.rechazar(op, e);
      }
    }
  }

  private async hacer(op: OpDeCarga): Promise<void> {
    const ya = op.tipo === 'deshacer' ? op.uuid : op.reemplaza;
    if (ya) {
      const l = await firstValueFrom(this.api.deshacer({ session_ids: op.ids, client_uuid: ya }).pipe(timeout(TOPE.lectura)))
        // Nunca llegó al servidor: no hay nada que deshacer.
        .catch((e: { status?: number }) => { if (e?.status === 404) return null; throw e; });
      if (this.esDeEsta(op)) {
        if (l && !l.repeated) this.productos.update((ps) => restar(ps, l));
        this.porRefrescar = true;
        if (op.tipo === 'deshacer') {
          if (this.ultima()?.uuid === op.uuid) this.ultima.set(null);
          if (l) this.avisar({ tipo: 'quitada', lectura: l });
        }
      }
    }
    if (op.tipo === 'deshacer') return;
    const l = await firstValueFrom(
      this.api.leer({
        session_ids: op.ids, barcode: op.barcode, client_uuid: op.uuid,
        ...(op.line_qty == null ? { qty: op.qty } : { line_qty: op.line_qty, line_unit: op.line_unit }),
      }).pipe(timeout(TOPE.lectura)),
    );
    if (!this.esDeEsta(op)) return;
    // Repetida: el servidor ya la tenía y puede venir ya sumada en la lista. Se vuelve a pedir en vez de sumarla.
    if (l.repeated) this.porRefrescar = true;
    else this.productos.update((ps) => sumar(ps, l, new Date().toISOString()));
    if (this.porRecontar()?.sku.trim() === l.sku.trim()) this.porRecontar.set(null);
    const masNueva = this.cola().some((o) => o.uuid === this.ultima()?.uuid && o.uuid !== op.uuid);
    if (!masNueva) this.ultima.set({ uuid: op.uuid, barcode: op.barcode, qty: l.qty, aMano: l.by_hand, lectura: l });
    this.avisar({ tipo: 'sumada' });
  }

  private rechazar(op: OpDeCarga, e: unknown): void {
    if (esCargaCerrada(e) && this.esDeEsta(op)) this.cerrada.set(true);
    if (op.tipo === 'deshacer') {
      this.sacar(op);
      if (this.esDeEsta(op)) this.avisar({ tipo: 'no_quitada' });
      return;
    }
    // Mientras iba en camino se deshizo, o se le cambió la cantidad: de esa lectura contesta la que sigue en la fila.
    if (this.cola().some((o) => (o.tipo === 'deshacer' ? o.uuid : o.reemplaza) === op.uuid)) {
      this.sacar(op);
      return;
    }
    const p = porResolver(op, e);
    this.porResolver.update((ps) => [p, ...ps]);
    this.sacar(op);
    if (!this.esDeEsta(op)) return;
    if (this.ultima()?.uuid === op.uuid) this.ultima.set(null);
    this.avisar({ tipo: 'rechazada', pendiente: p });
  }

  private sacar(op: OpDeCarga): void {
    this.intentada.delete(op.uuid);
    this.cola.update((q) => q.filter((o) => !(o.uuid === op.uuid && o.tipo === op.tipo)));
    this.guardar();
  }

  private reintentarLuego(): void {
    clearTimeout(this.reintento);
    this.reintento = setTimeout(() => this.mandar(), REINTENTO_MS);
  }

  /** Vuelve a pedir lo contado, después de una falla. */
  releer(): void {
    this.errorConteo.set(null);
    this.porRefrescar = true;
    this.mandar();
  }

  /** Lo contado según el servidor. Se suelta si llega una lectura: con las dos en camino se contaría doble en pantalla. */
  private refrescar(): void {
    const c = this.carga();
    if (!c || !this.porRefrescar || this.cerrada() || this.cierre()) return;
    this.refresco?.unsubscribe();
    this.refresco = this.api.contado({ session_ids: c.session_ids }).pipe(timeout(TOPE.lectura)).subscribe({
      next: (r) => {
        this.porRefrescar = false;
        this.sinRed.set(false);
        this.recibir(r);
      },
      error: (e) => {
        if (esCargaCerrada(e)) this.cerrada.set(true);
        else if (esSinRed(e)) {
          this.sinRed.set(true);
          this.reintentarLuego();
        } else this.errorConteo.set(e);
      },
    });
  }

  private recibir(r: ConteoDeCarga): void {
    this.productos.set(r.products);
    if (r.revealed) this.revelada.set(true);
    this.leido.set(true);
    this.errorConteo.set(null);
    // Lo que se leyó mientras esto venía en camino es más nuevo que lo que el servidor alcanzó a decir.
    if (this.ultimaEnCola()) return;
    const l = r.last;
    this.ultima.set(l?.client_uuid ? { uuid: l.client_uuid, barcode: l.barcode, qty: l.qty, aMano: l.by_hand, lectura: l } : null);
  }

  private avisar(a: Suceso): void {
    this.aviso.set({ ...a, n: ++this.n });
  }

  private esDeEsta(op: OpDeCarga): boolean {
    const c = this.carga();
    return !!c && op.ids.some((id) => c.session_ids.includes(id));
  }

  // ── En el equipo ─────────────────────────────────────────────────────────

  private de(u: string | null): void {
    if (u === this.duenio) return;
    this.paso?.unsubscribe();
    this.refresco?.unsubscribe();
    clearInterval(this.reloj);
    clearTimeout(this.reintento);
    this.duenio = u;
    this.intentada.clear();
    let texto: string | null = null;
    try {
      texto = u ? localStorage.getItem(PREFIJO + u) : null;
    } catch { /* sin almacenamiento: se cuenta igual, sin sobrevivir a una recarga */ }
    const g = leerGuardado(texto);
    this.limpiar();
    this.carga.set(g.carga);
    this.cola.set(g.cola);
    // Lo que quedó a medias pudo haber llegado: se trata como ya intentado.
    g.cola.forEach((o) => this.intentada.add(o.uuid));
    this.porResolver.set(g.porResolver);
    if (g.cola.length) this.mandar();
  }

  /** A qué se vuelve al recargar: la carga; si ya se cerró a medias, sólo los embarques que faltan; si se cerró entera, a nada. */
  private porVolver(): CargaEnPantalla | null {
    const c = this.carga();
    const x = this.cierre();
    if (!c || !x) return c;
    const ya = new Set(x.closed.map((e) => e.session_id));
    return x.failed.length ? { ...c, session_ids: c.session_ids.filter((i) => !ya.has(i)) } : null;
  }

  private guardar(): void {
    if (!this.duenio) return;
    try {
      const g = { carga: this.porVolver(), cola: this.cola(), porResolver: this.porResolver() };
      if (!g.carga && !g.cola.length && !g.porResolver.length) localStorage.removeItem(PREFIJO + this.duenio);
      else localStorage.setItem(PREFIJO + this.duenio, JSON.stringify(g));
    } catch { /* sin almacenamiento: la cola sigue en memoria */ }
  }
}
