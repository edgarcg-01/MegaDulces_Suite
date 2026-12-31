import { computed, signal } from '@angular/core';
import type { MyFollowUpTask } from './seguimiento.api';
import {
  agregarParte, cuentaDeLasPartes, leerNumero, nombreDeUnidad, PREGUNTA_DE_LO_DEMAS, preguntaDeCantidad, siguienteUnidad, textoDePartes,
  totalEnBase, unidadesParaContar, unidadInicial, type ParteContada,
} from './seguimiento.logic';

/** Lo que se manda al servidor: una cantidad con su unidad, o las partes («1 caja + 2 paquetes»). */
export type CuerpoDeCaptura = { quantity: number; unit?: string } | { parts: ParteContada[] };

/**
 * ⭐ `[ICR.SEG.14]` La captura de una cantidad en varias unidades (DS17: nunca atada a una sola), sin plantilla: el
 * estado y sus reglas, para que la pantalla que la use no las copie. Es la misma de «Buscar y recontar» (`[ICR.SEG.13]`).
 *
 * - Las unidades salen de la ficha de Kepler de la sucursal (`unidadesParaContar`), con su factor verificado.
 * - «Agregar otra unidad» guarda lo tecleado como una parte y propone la unidad que sigue; la pregunta después de la
 *   primera parte no supone la unidad.
 */
export class CapturaMixta {
  readonly texto = signal('');
  readonly unidad = signal<string | null>(null);
  readonly partes = signal<ParteContada[]>([]);
  /** Lo que oye el lector al agregar o quitar una parte («Agregaste 1 caja. Ahora paquetes.»). */
  readonly anuncio = signal('');

  constructor(private readonly tarea: () => MyFollowUpTask | null) {}

  readonly unidades = computed(() => {
    const t = this.tarea();
    return t ? unidadesParaContar(t) : [];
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
  readonly puedeAgregar = computed(
    () => this.unidades().length > 1 && (leerNumero(this.texto()).valor ?? 0) > 0 && !this.errorNumero() && !!siguienteUnidad(this.unidades(), this.todas()),
  );
  readonly ultimaParte = computed(() => textoDePartes(this.partes().slice(-1)));
  readonly puedeGuardar = computed(() => {
    if (!this.unidades().length || this.errorNumero()) return false;
    if (this.partes().length) return this.todas().length > 0;
    return leerNumero(this.texto()).valor != null;
  });

  /** Vacía todo y propone la unidad de la ficha para el producto que llega. */
  reiniciar(): void {
    const t = this.tarea();
    this.texto.set('');
    this.partes.set([]);
    this.anuncio.set('');
    this.unidad.set(t ? unidadInicial(t) : null);
  }

  /** Lo que la persona ya había escrito (`[ICR.SEG.31]`, el borrador del teléfono). */
  poner(texto: string, unidad: string | null, partes: ParteContada[]): void {
    this.texto.set(texto);
    this.partes.set(partes);
    if (unidad && this.unidades().some((u) => u.unit === unidad)) this.unidad.set(unidad);
  }

  /** `true` si agregó la parte. */
  agregarOtra(): boolean {
    if (!this.puedeAgregar()) return false;
    const todas = this.todas();
    const agregada = textoDePartes(agregarParte([], this.unidad(), leerNumero(this.texto()).valor));
    this.partes.set(todas);
    this.texto.set('');
    const sig = siguienteUnidad(this.unidades(), todas);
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
}
