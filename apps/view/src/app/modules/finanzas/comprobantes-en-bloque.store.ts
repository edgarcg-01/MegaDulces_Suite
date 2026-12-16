import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Subject, firstValueFrom } from 'rxjs';
import type {
  LecturaComprobante, PagoPosible, ResultadoComprobanteCalendario, SegundaPrueba,
} from '@megadulces/contracts/finance/validacion-pago';
import { motivoHttp } from '../almacen/shared/http-motivo';
import { PagosComprobantesService } from './pagos-comprobantes.service';

/** Cuántos PDF se leen a la vez: más satura la lectura sin acelerarla. */
const EN_PARALELO = 3;
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * `elegir` = hay un pago al que se le puede ligar y la persona dice cuál · `sin_pago` = ninguno · `error` = no se pudo leer
 * o no respondió el servidor. Los tres, y `ligando`, esperan a la persona; lo demás ya terminó o está en camino.
 */
export type EstadoPdf = 'en_cola' | 'leyendo' | 'elegir' | 'ligando' | 'sin_pago' | 'error' | 'ligado' | 'repetido';

export interface PdfDelBanco {
  id: number;
  nombre: string;
  dataUri: string;
  estado: EstadoPdf;
  /** Turno en que pidió atención: lo nuevo entra al final y no mueve lo que la persona está mirando. */
  turno: number;
  lectura: LecturaComprobante | null;
  pago: PagoPosible | null;
  /** Con qué se reconoció el pago. */
  como: string | null;
  sinAutorizar: boolean;
  posibles: PagoPosible[];
  /** Qué pasó, si no se ligó. */
  texto: string | null;
}

const POR_RESOLVER: ReadonlySet<EstadoPdf> = new Set<EstadoPdf>(['elegir', 'ligando', 'sin_pago', 'error']);

/** El folio sólo se escribe si no está ya entre las facturas del renglón (puede ser el de Kepler). */
export function comoSeReconocio(p: SegundaPrueba | null | undefined, facturas: readonly string[] = []): string {
  if (!p) return 'ya estaba preparado';
  if (p.por === 'cuenta_destino') return 'por la cuenta que recibió el dinero';
  return facturas.some((f) => f.includes(p.valor)) ? 'por su factura' : `por la factura ${p.valor}`;
}

/** Lo que contestó el servidor, en lo que hace falta para pintarlo. */
export function leerResultado(r: ResultadoComprobanteCalendario): Partial<PdfDelBanco> {
  const posibles = r.posibles ?? [];
  const base: Partial<PdfDelBanco> = { lectura: r.ocr, posibles, texto: r.motivo };
  if (r.estado === 'casa') return { ...base, estado: 'ligado', pago: r.pago ?? null, como: comoSeReconocio(r.prueba, r.pago?.facturas), sinAutorizar: r.sin_autorizar === true, texto: null };
  if (r.estado === 'repetido') return { ...base, estado: 'repetido' };
  if (r.estado === 'sin_lectura') return { ...base, estado: 'error' };
  if (posibles.some((p) => p.liga)) return { ...base, estado: 'elegir', texto: null }; // la pregunta la hace la pantalla
  // Sin posibles, el pago cambió justo mientras se guardaba: se reintenta. Con ellos, ese pago ya tenía su PDF.
  if (r.estado === 'ya_tiene') return r.posibles ? { ...base, estado: 'repetido', pago: posibles.find((p) => p.id === r.pago_id) ?? null } : { ...base, estado: 'error' };
  return { ...base, estado: 'sin_pago' };
}

/**
 * `[PGP.261]` **Los PDF del banco, soltados juntos en el Calendario.** Cada uno sigue el mismo camino que si se soltara en el
 * renglón de su pago: el servidor lo lee, lo reconoce y lo liga; el que no reconoce vuelve con los pagos posibles y la
 * persona elige. No decide nada aquí: la regla es del servidor (`casarComprobantesConPagos`).
 *
 * ⛔ Vive en la pantalla y no en el componente que lo pinta: el bloque de pagos cambia de lugar cuando el día avanza de paso,
 * y al moverse se vuelve a crear. Con el estado adentro, ligar 13 borraba los 4 que faltaban de elegir.
 */
@Injectable()
export class ComprobantesEnBloqueStore {
  private readonly svc = inject(PagosComprobantesService);

  readonly pdfs = signal<PdfDelBanco[]>([]);
  /** Los archivos que no entraron, y por qué. */
  readonly aviso = signal('');
  /** Para el lector de pantalla: sólo al terminar la tanda, no en cada PDF. */
  readonly anuncio = signal('');
  /** Se ligó uno: la pantalla vuelve a leer los pagos cuando el sistema los da por pagados. */
  readonly ligado$ = new Subject<void>();

  readonly porLeer = computed(() => this.pdfs().filter((p) => p.estado === 'en_cola' || p.estado === 'leyendo').length);
  readonly ocupado = computed(() => this.porLeer() > 0 || this.pdfs().some((p) => p.estado === 'ligando'));
  readonly ligados = computed(() => this.pdfs().filter((p) => p.estado === 'ligado'));
  readonly repetidos = computed(() => this.pdfs().filter((p) => p.estado === 'repetido'));
  /** Con los pagos que se acaban de ligar a otro PDF de la tanda ya fuera de lo que se puede elegir. */
  readonly porResolver = computed(() => {
    const tomados = new Map(this.ligados().flatMap((p) => (p.pago ? [[p.pago.id, p.nombre] as const] : [])));
    return this.pdfs().filter((p) => POR_RESOLVER.has(p.estado)).sort((a, b) => a.turno - b.turno)
      .map((p) => ({ ...p, posibles: p.posibles.map((x) => (tomados.has(x.id) ? { ...x, liga: false, motivo: `Ya se ligó con ${tomados.get(x.id)}.` } : x)) }));
  });

  private seq = 0;
  private turno = 0;
  private activos = 0;
  private vivo = true;

  constructor() { inject(DestroyRef).onDestroy(() => { this.vivo = false; }); }

  async agregar(files: readonly File[]): Promise<void> {
    const fuera: string[] = [];
    for (const f of files) {
      if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) { fuera.push(`${f.name} (no es PDF)`); continue; }
      if (f.size > MAX_BYTES) { fuera.push(`${f.name} (más de 10 MB)`); continue; }
      let dataUri: string;
      try { dataUri = await aPdf(f); } catch { fuera.push(`${f.name} (no se pudo abrir)`); continue; }
      const igual = this.pdfs().find((p) => p.dataUri === dataUri);
      this.pdfs.update((l) => [...l, {
        id: ++this.seq, nombre: f.name, dataUri, estado: igual ? 'repetido' : 'en_cola', turno: 0, lectura: null, pago: null, como: null,
        sinAutorizar: false, posibles: [], texto: igual ? `Es el mismo archivo que ${igual.nombre}.` : null,
      }]);
    }
    this.aviso.set(fuera.length ? `No se agregaron: ${fuera.join(', ')}.` : '');
    this.anuncio.set('');
    this.seguir();
  }

  /** La persona dice de qué pago es. El servidor usa la lectura que acaba de hacer: no lee el PDF otra vez. */
  async elegir(id: number, pago: PagoPosible): Promise<boolean> {
    const p = this.pdfs().find((x) => x.id === id);
    if (p?.estado !== 'elegir') return false; // ya va en camino: el segundo clic no manda nada
    this.cambiar(id, { estado: 'ligando', texto: null });
    try {
      const r = await firstValueFrom(this.svc.calendarioDelRenglon(pago.id, p.dataUri, true));
      if (r.estado === 'ligado') {
        this.cambiar(id, { estado: 'ligado', pago, como: 'lo elegiste tú', sinAutorizar: r.sin_autorizar });
        if (this.vivo) this.ligado$.next();
        return true;
      }
      if (r.estado === 'repetido') { this.cambiar(id, { estado: 'repetido', texto: r.motivo }); return true; }
      const posibles = p.posibles.map((x) => (x.id === pago.id ? { ...x, liga: false, motivo: r.motivo } : x));
      this.cambiar(id, { estado: posibles.some((x) => x.liga) ? 'elegir' : 'sin_pago', posibles });
    } catch (e) {
      this.cambiar(id, { estado: 'elegir', texto: porQueFallo(e, 'ligar el comprobante') });
    }
    return false;
  }

  reintentar(ids: readonly number[]): void {
    for (const id of ids) if (this.pdfs().find((p) => p.id === id)?.estado === 'error') this.cambiar(id, { estado: 'en_cola', texto: null });
    this.anuncio.set('');
    this.seguir();
  }

  quitar(id: number): void { this.pdfs.update((l) => l.filter((p) => p.id !== id || p.estado === 'leyendo' || p.estado === 'ligando')); }

  vaciar(): void {
    if (this.ocupado()) return;
    this.pdfs.set([]);
    this.aviso.set('');
    this.anuncio.set('');
  }

  private seguir(): void {
    while (this.vivo && this.activos < EN_PARALELO) {
      const p = this.pdfs().find((x) => x.estado === 'en_cola');
      if (!p) break;
      this.activos++;
      this.cambiar(p.id, { estado: 'leyendo' });
      void this.leer(p).finally(() => { this.activos--; this.seguir(); });
    }
    if (this.vivo && !this.porLeer() && this.pdfs().length) {
      this.anuncio.set(`Terminó la lectura: ${this.ligados().length} ligados, ${this.porResolver().length} por resolver.`);
    }
  }

  private async leer(p: PdfDelBanco): Promise<void> {
    let r: Partial<PdfDelBanco>;
    try { r = leerResultado(await firstValueFrom(this.svc.calendario(p.dataUri))); }
    catch (e) { r = { estado: 'error', texto: porQueFallo(e, 'leer el comprobante') }; }
    this.cambiar(p.id, { ...r, turno: ++this.turno });
    if (r.estado === 'ligado' && this.vivo) this.ligado$.next();
  }

  private cambiar(id: number, c: Partial<PdfDelBanco>): void {
    if (this.vivo) this.pdfs.update((l) => l.map((p) => (p.id === id ? { ...p, ...c } : p)));
  }
}

function porQueFallo(e: unknown, accion: string): string {
  const err = e as { status?: number };
  return err?.status === 403 ? 'No tienes permiso para registrar pagos.' : motivoHttp(err, accion);
}

/** Windows a veces entrega un .pdf sin tipo; el servidor sólo acepta `application/pdf`. */
function aPdf(f: File): Promise<string> {
  return new Promise((bien, mal) => {
    const r = new FileReader();
    r.onload = () => bien(String(r.result ?? '').replace(/^data:[^;,]*/, 'data:application/pdf'));
    r.onerror = () => mal(r.error ?? new Error('lectura'));
    r.readAsDataURL(f);
  });
}
