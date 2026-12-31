import { computed, signal } from '@angular/core';
import { CapturaMixta, type CuerpoDeCaptura, type LoQueTrae } from './captura-mixta';
import { nombreDeZona } from './recorrido.logic';
import type { FollowUpPlace, MyFollowUpTask } from './seguimiento.api';
import { enBase, leerUbicacion, unidadesDeMas, type ParteContada } from './seguimiento.logic';

/** Otra ubicación donde está el mismo producto, con lo que hay ahí. */
export interface OtraUbicacion { bin: string; zona: string | null; cuerpo: CuerpoDeCaptura; dicho: string; partes: ParteContada[] }

/** Cuántos códigos se sugieren a la vez: más no caben arriba del teclado. */
const SUGERENCIAS = 5;

/**
 * ⭐ `[ICR.SEG.31]` «Agregar otra ubicación» (Edgar, 2026-12-31: «me manda a tienda pero yo sé que existe en bodega… u otra
 * ubicación»), sin plantilla: el estado y sus reglas. La lista no se manda hasta «Guardar conteo», junto con la de aquí: al
 * guardar el último lugar del mapa el producto cierra (DS24), y una bodega que llega después ya no se puede sumar.
 */
export class OtrasUbicaciones {
  readonly abierto = signal(false);
  readonly codigo = signal('');
  /** `[ICR.SEG.32]` Lo que trae cada unidad que la ficha no tiene. Es del producto: la captura de aquí usa el mismo. */
  readonly trae = signal<LoQueTrae>({});
  readonly cap = new CapturaMixta(() => this.tarea(), this.trae);
  readonly lista = signal<OtraUbicacion[]>([]);
  readonly error = signal<string | null>(null);
  /** Las de la sucursal; `null` = no se han leído (o no se pudo): entonces valida el servidor al guardar. */
  readonly lugares = signal<FollowUpPlace[] | null>(null);

  constructor(
    private readonly tarea: () => MyFollowUpTask | null,
    /** La ubicación donde la persona está parada, y las de este producto que ya se contaron. */
    private readonly aqui: () => string | null,
    private readonly contadas: () => readonly string[],
  ) {}

  readonly aMedias = computed(() => this.abierto() && (!!this.codigo().trim() || !!this.cap.texto().trim() || this.cap.partes().length > 0));

  /** Antes de teclear, las otras del mapa; al teclear dos letras, las que empiezan así y luego las que lo contienen. */
  readonly sugeridas = computed<FollowUpPlace[]>(() => {
    const libre = (c: string) => !this.porQueNo(c);
    const buscado = leerUbicacion(this.codigo()) ?? '';
    if (!buscado) {
      return (this.tarea()?.map_bins ?? []).filter(libre).slice(0, SUGERENCIAS).map((c) => this.lugares()?.find((l) => l.code === c) ?? { code: c, zone: null, aisle: null });
    }
    if (buscado.length < 2) return [];
    const hay = (this.lugares() ?? []).filter((l) => l.code !== buscado && l.code.includes(buscado) && libre(l.code));
    return [...hay.filter((l) => l.code.startsWith(buscado)), ...hay.filter((l) => !l.code.startsWith(buscado))].slice(0, SUGERENCIAS);
  });

  /** Por qué esa ubicación no se puede agregar; `null` = sí se puede. */
  private porQueNo(c: string): string | null {
    if (c === this.aqui()) return `${c} es donde estás: anótalo arriba.`;
    if (this.lista().some((o) => o.bin === c)) return `${c} ya está en la lista. Quítala para corregirla.`;
    if (this.contadas().includes(c)) return `Este producto ya se contó en ${c}.`;
    return null;
  }

  zonaDe(bin: string | null): string | null {
    const z = bin ? this.lugares()?.find((l) => l.code === bin)?.zone : null;
    return z ? nombreDeZona(z) : null;
  }

  abrir(): void {
    this.abierto.set(true);
    this.vaciarPanel();
  }

  cerrar(): void {
    this.abierto.set(false);
    this.vaciarPanel();
  }

  /** `true` si quedó en la lista; si no, `error` dice qué falta. */
  agregar(): boolean {
    const c = leerUbicacion(this.codigo());
    const l = this.cap.lectura();
    const partes = this.cap.todas();
    const error = !c ? 'Escribe o escanea la ubicación.'
      : this.porQueNo(c) ?? (this.lugares() && !this.lugares()!.some((x) => x.code === c) ? `La ubicación ${c} no existe en esta sucursal.`
        : this.cap.errorNumero() ?? this.cap.errorTrae() ?? (!l || !partes.length ? `Escribe cuánto hay en ${c}.` : null));
    this.error.set(error);
    if (error || !c || !l) return false;
    this.lista.update((x) => [...x, { bin: c, zona: this.zonaDe(c), cuerpo: l.cuerpo, dicho: l.dicho, partes }]);
    this.cerrar();
    return true;
  }

  quitar(bin: string): void {
    this.lista.update((x) => x.filter((o) => o.bin !== bin));
  }

  reiniciar(lista: OtraUbicacion[] = [], trae: LoQueTrae = {}): void {
    this.lista.set(lista);
    this.trae.set(trae);
    this.cerrar();
  }

  /** Lo de aquí más lo de las otras, en la unidad base; `null` si alguna unidad no tiene equivalencia. */
  total(deAqui: readonly ParteContada[]): number | null {
    const t = this.tarea();
    return t ? enBase([...deAqui, ...this.lista().flatMap((o) => o.partes)], t) : null;
  }

  /** `[ICR.SEG.32]` ¿Alguna de las otras lleva una unidad que Kepler no conoce? */
  readonly sinEquivalencia = computed(() => {
    const fuera = this.tarea() ? unidadesDeMas(this.tarea()!) : [];
    return this.lista().some((o) => o.partes.some((p) => fuera.includes(p.unit)));
  });

  private vaciarPanel(): void {
    this.codigo.set('');
    this.error.set(null);
    this.cap.reiniciar();
  }
}
