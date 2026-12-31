import { computed, signal, type WritableSignal } from '@angular/core';
import type { MyFollowUpTask } from './seguimiento.api';
import {
  agregarParte, cuantoTraeLaUnidad, cuentaDeLasPartes, leerLoQueTrae, leerNumero, mayuscula, nombreDeUnidad, PREGUNTA_DE_LO_DEMAS, preguntaDeCantidad,
  siguienteUnidad, textoDePartes, totalEnBase, unidadesDeMas, unidadesParaContar, unidadInicial, type ParteContada,
} from './seguimiento.logic';

/** Lo que se manda al servidor: una cantidad con su unidad, o las partes («1 caja + 2 paquetes»). */
export type CuerpoDeCaptura = { quantity: number; unit?: string; holds?: number } | { parts: (ParteContada & { holds?: number })[] };

/** `[ICR.SEG.32]` Lo tecleado en «¿Cuántas piezas trae el paquete?», por unidad. Es del producto, no del lugar. */
export type LoQueTrae = Readonly<Record<string, string>>;

/**
 * ⭐ `[ICR.SEG.14]` La captura de una cantidad en varias unidades (DS17: nunca atada a una sola), sin plantilla: el
 * estado y sus reglas, para que la pantalla que la use no las copie. Es la misma de «Buscar y recontar» (`[ICR.SEG.13]`).
 *
 * - Las unidades salen de la ficha de Kepler de la sucursal (`unidadesParaContar`), con su factor verificado.
 * - «Agregar otra unidad» guarda lo tecleado como una parte y propone la unidad que sigue; la pregunta después de la
 *   primera parte no supone la unidad.
 * - ⭐ `[ICR.SEG.32]` Las unidades que la ficha no tiene están detrás de «Más unidades» (DS27): se cuenta en lo que se encontró, se pregunta
 *   cuánto trae y, si la persona no sabe, se guarda igual. Sin total: lo confirma Prevención.
 */
export class CapturaMixta {
  readonly texto = signal('');
  readonly unidad = signal<string | null>(null);
  readonly partes = signal<ParteContada[]>([]);
  /** Lo que oye el lector al agregar o quitar una parte («Agregaste 1 caja. Ahora paquetes.»). */
  readonly anuncio = signal('');
  /** «Más unidades» desplegadas. Al escoger una se pliegan: en la PDA no sobra un renglón. */
  readonly todasLasUnidades = signal(false);

  /** `trae` se comparte entre la captura de aquí y la de otra ubicación: es el mismo producto y no se pregunta dos veces. */
  constructor(private readonly tarea: () => MyFollowUpTask | null, private readonly trae: WritableSignal<LoQueTrae> = signal<LoQueTrae>({})) {}

  readonly unidades = computed(() => {
    const t = this.tarea();
    return t ? unidadesParaContar(t) : [];
  });
  /** Las que se ofrecen y la ficha no trae. */
  readonly fuera = computed(() => {
    const t = this.tarea();
    return t ? unidadesDeMas(t) : [];
  });
  /** Los botones a la vista: los de la ficha, más los de fuera desplegados o ya usados. */
  readonly botones = computed<{ unit: string; texto: string }[]>(() => {
    const abiertas = this.todasLasUnidades();
    const usadas = [this.unidad(), ...this.partes().map((p) => p.unit)];
    return [...this.unidades(), ...this.fuera().filter((u) => abiertas || usadas.includes(u)).map((u) => ({ unit: u, texto: mayuscula(nombreDeUnidad(u)) }))];
  });
  readonly hayMas = computed(() => this.botones().length < this.unidades().length + this.fuera().length);
  /** «¿Cuántas piezas trae el paquete?», con una unidad escogida que la ficha no tiene. */
  readonly preguntaTrae = computed(() => {
    const u = this.unidad();
    const base = this.tarea()?.unit_base;
    return u && base && this.fuera().includes(u) ? `¿${mayuscula(cuantoTraeLaUnidad(base, u))}?` : null;
  });
  readonly textoTrae = computed(() => this.trae()[this.unidad() ?? ''] ?? '');
  /** De la unidad escogida y de las que ya están en la cuenta. */
  readonly errorTrae = computed(() => {
    const base = this.tarea()?.unit_base ?? '';
    const trae = this.trae();
    const usadas = [this.unidad(), ...this.partes().map((p) => p.unit)];
    return this.fuera().filter((u) => usadas.includes(u)).map((u) => leerLoQueTrae(base, u, trae[u]).error).find((e) => !!e) ?? null;
  });
  /** ¿Lo contado lleva una unidad que Kepler no conoce? Entonces no hay total que prometer. */
  readonly sinEquivalencia = computed(() => {
    const fuera = this.fuera();
    return this.todas().some((p) => fuera.includes(p.unit));
  });
  /** El error del número se dice al teclear, no al guardar. */
  readonly errorNumero = computed(() => leerNumero(this.texto()).error);
  readonly pregunta = computed(() => (this.partes().length ? PREGUNTA_DE_LO_DEMAS : preguntaDeCantidad(this.unidad())));
  /** Todas las partes, con la que se está tecleando (si tiene número). */
  readonly todas = computed(() => agregarParte(this.partes(), this.unidad(), leerNumero(this.texto()).valor));
  /** Con partes, la cuenta de todas («1 caja + 2 paquetes = 352 piezas»); si no, la equivalencia de una unidad. */
  readonly cuenta = computed(() => {
    const t = this.tarea();
    if (!t) return null;
    return this.partes().length ? cuentaDeLasPartes(this.todas(), t) : totalEnBase(leerNumero(this.texto()).valor, this.unidad(), t);
  });
  /** Primero las de la ficha; cuando se acaban, las de fuera. */
  private readonly enOrden = computed(() => [...this.unidades(), ...this.fuera().map((unit) => ({ unit }))]);
  readonly puedeAgregar = computed(
    () => (leerNumero(this.texto()).valor ?? 0) > 0 && !this.errorNumero() && !this.errorTrae() && !!siguienteUnidad(this.enOrden(), this.todas()),
  );
  readonly ultimaParte = computed(() => textoDePartes(this.partes().slice(-1)));
  readonly puedeGuardar = computed(() => {
    if (!this.unidades().length || this.errorNumero() || this.errorTrae()) return false;
    if (this.partes().length) return this.todas().length > 0;
    return leerNumero(this.texto()).valor != null;
  });

  /** Vacía todo y propone la unidad de la ficha para el producto que llega. */
  reiniciar(): void {
    const t = this.tarea();
    this.texto.set('');
    this.partes.set([]);
    this.anuncio.set('');
    this.todasLasUnidades.set(false);
    this.unidad.set(t ? unidadInicial(t) : null);
  }

  escoger(unidad: string): void {
    this.unidad.set(unidad);
    this.todasLasUnidades.set(false);
  }

  ponerTrae(texto: string): void {
    const u = this.unidad();
    if (u) this.trae.update((x) => ({ ...x, [u]: texto }));
  }

  /** Lo que la persona ya había escrito (`[ICR.SEG.31]`, el borrador del teléfono). */
  poner(texto: string, unidad: string | null, partes: ParteContada[]): void {
    this.texto.set(texto);
    this.partes.set(partes);
    if (unidad && this.enOrden().some((u) => u.unit === unidad)) this.unidad.set(unidad);
  }

  /** `true` si agregó la parte. */
  agregarOtra(): boolean {
    if (!this.puedeAgregar()) return false;
    const todas = this.todas();
    const agregada = textoDePartes(agregarParte([], this.unidad(), leerNumero(this.texto()).valor));
    this.partes.set(todas);
    this.texto.set('');
    const sig = siguienteUnidad(this.enOrden(), todas);
    if (sig) this.unidad.set(sig);
    this.anuncio.set(`Agregaste ${agregada}.${sig ? ` Ahora ${nombreDeUnidad(sig)}.` : ''}`);
    return true;
  }

  quitarUltima(): void {
    const quitada = this.ultimaParte();
    this.partes.update((p) => p.slice(0, -1));
    this.anuncio.set(`Quitaste ${quitada}.`);
  }

  /** Lo que se manda y cómo se dice («1 caja + 2 paquetes», «3 cajas»); `null` si no se puede guardar. */
  lectura(): { cuerpo: CuerpoDeCaptura; dicho: string } | null {
    if (!this.puedeGuardar()) return null;
    const todas = this.todas();
    if (this.partes().length && todas.length > 1) return { cuerpo: { parts: todas.map((p) => ({ unit: p.unit, quantity: p.quantity })) }, dicho: textoDePartes(todas) };
    const una = this.partes().length ? todas[0] : { unit: this.unidad(), quantity: leerNumero(this.texto()).valor };
    if (!una || una.quantity == null) return null;
    return { cuerpo: { quantity: una.quantity, unit: una.unit ?? undefined }, dicho: `${una.quantity} ${nombreDeUnidad(una.unit, una.quantity !== 1)}` };
  }

  /** Lo que se manda, con lo que trae cada unidad que la ficha no tiene. Va al guardar: la respuesta pudo escribirse en el otro lugar. */
  conLoQueTrae(c: CuerpoDeCaptura): CuerpoDeCaptura {
    const base = this.tarea()?.unit_base ?? '';
    const holds = (u: string | undefined): { holds?: number } => {
      const n = u && this.fuera().includes(u) ? leerLoQueTrae(base, u, this.trae()[u]).valor : null;
      return n === null ? {} : { holds: n };
    };
    return 'parts' in c ? { parts: c.parts.map((p) => ({ ...p, ...holds(p.unit) })) } : { ...c, ...holds(c.unit) };
  }
}
