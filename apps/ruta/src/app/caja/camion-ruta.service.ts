import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { LARGO_PIN_RESPALDO, pareceCodigo, type ActoAutorizable } from '@megadulces/contracts/pos/autorizacion-caja';
import type { EmbarqueDeRuta, EmbarquesDeRuta, RenglonContado, RenglonRegreso } from '@megadulces/contracts/pos/ruta-directa';
import { actoCargaRecibida, actoMercanciaRegresada, conAutorizacion, r3, type Sello } from '@megadulces/ui-web/caja';
import { environment } from '../../environments/environment';
import { PreciosRutaService } from '../datos/precios-ruta.service';
import { sinSupervisor } from './caja-ruta.logica';
import { causaDelFallo } from './respaldo-ruta.service';
import { VentaRutaService } from './venta-ruta.service';

const CLAVE = 'md.caja.camion';
/** La carga a medio contar. `contados` va por renglón del traspaso; lo que falta no está. (`embarque` es su nombre en el libro.) */
export interface CargaEnCurso { embarque: EmbarqueDeRuta; contados: Record<number, number>; i: number }
/** El producto que se está anotando para que baje del camión. */
export interface PorBajar { sku: string; producto: string; unidades: string[]; unidad: string }
interface Guardado { ruta: string; embarques: EmbarqueDeRuta[]; carga: CargaEnCurso | null; regreso: RenglonRegreso[] }

/**
 * `[RD.CAJA.6]` Lo que sube y lo que baja del camión. Vive aparte de la venta y escribe en el mismo libro.
 *
 *  · La carga es el traspaso que la sucursal captura en Kepler. Con el mismo documento cuadra a veces el inventario de la ruta:
 *    ésos van aparte y no se cuentan, salvo que quien está en el camión diga que sí subió mercancía.
 *  · Se cuenta con el día abierto o cerrado: en Padre Hidalgo la de mañana se carga después del corte de hoy.
 *  · La carga se cuenta a ciegas: si no coincide con el traspaso se cuenta otra vez, sin decir cuánto trae el papel. La
 *    comparación se ve al firmar, con quien supervisa enfrente.
 *  · El camión sale con lo contado, no con el traspaso.
 *  · Lo que está a medias se guarda en el equipo: apagarlo no lo pierde, y sin señal se sigue con el traspaso ya bajado.
 */
@Injectable()
export class CamionRutaService {
  private readonly http = inject(HttpClient);
  private readonly precios = inject(PreciosRutaService);
  private readonly v = inject(VentaRutaService);

  readonly embarques = signal<EmbarqueDeRuta[]>([]);
  readonly cargas = computed(() => this.embarques().filter((e) => !e.ajuste));
  /** Traspasos que la sucursal hizo para cuadrar el inventario de la ruta: lo dice su nota. */
  readonly ajustes = computed(() => this.embarques().filter((e) => e.ajuste));
  /** Hasta cuándo estaba copiado Kepler en la última lectura: un traspaso más nuevo todavía no sale. */
  readonly al = signal<string | null>(null);
  readonly leyendo = signal(false);
  readonly fallo = signal('');
  readonly carga = signal<CargaEnCurso | null>(null);
  readonly regreso = signal<RenglonRegreso[]>([]);
  readonly porBajar = signal<PorBajar | null>(null);
  /** El renglón actual ya se contó una vez y no coincidió. */
  readonly otraVez = signal(false);
  readonly actual = computed(() => { const c = this.carga(); return c ? c.embarque.renglones[c.i] ?? null : null; });
  readonly contados = computed(() => Object.keys(this.carga()?.contados ?? {}).length);
  readonly completa = computed(() => { const c = this.carga(); return !!c && this.contados() === c.embarque.renglones.length; });
  readonly renglonesContados = computed<RenglonContado[]>(() => { const c = this.carga(); return c ? c.embarque.renglones.flatMap((r, i) => (i in c.contados ? [{ ...r, subio: c.contados[i] }] : [])) : []; });
  readonly noCoinciden = computed(() => this.renglonesContados().map((r, i) => ({ ...r, i })).filter((r) => r.subio !== r.cantidad));

  // ── Abrir ──
  async abrir(): Promise<void> {
    this.v.ir('camion');
    this.recuperar();
    await this.bajar();
  }

  /** Los traspasos que la ruta no ha recibido. Sin señal se queda lo que ya había bajado este equipo. */
  async bajar(): Promise<void> {
    if (this.leyendo()) return;
    this.leyendo.set(true);
    this.fallo.set('');
    try {
      const id = await this.v.deviceId();
      const r = await firstValueFrom(this.http.get<EmbarquesDeRuta>(environment.apiUrl + '/commercial/pos/route/loads', { params: { device_id: id } }).pipe(timeout(10_000)));
      this.embarques.set(r.embarques);
      this.al.set(r.data_as_of);
    } catch (e) {
      const causa = causaDelFallo(e), hay = this.embarques().length > 0;
      this.fallo.set(causa === 'sin_red' ? 'Sin señal.' + (hay ? ' Puedes contar el traspaso que ya bajó este equipo.' : ' Conéctate para bajar el traspaso.')
        : causa === 'sin_sesion' ? 'Tu sesión venció. Entra otra vez para bajar el traspaso.' : 'No se pudo leer el traspaso. Intenta otra vez; si sigue, avisa a Sistemas.');
    } finally { this.leyendo.set(false); }
    await this.quitarRecibidos();
    this.guardar();
  }

  /** Lo recibido en este equipo que todavía no sube: la central aún lo ofrece. */
  private async quitarRecibidos(): Promise<void> {
    const ya = await this.recibidos().catch(() => new Set<string>());
    if (ya.size) this.embarques.update((es) => es.filter((e) => !ya.has(e.serie + '|' + e.folio)));
  }

  /** De todo el libro del equipo y no sólo del día abierto: la carga pudo contarse después del último corte. */
  private async recibidos(): Promise<Set<string>> {
    return new Set((await this.v.eventosDelEquipo()).filter((e) => e.kind === 'carga_recibida').map((e) => { const p = e.payload as { serie?: string; folio?: string }; return p.serie + '|' + p.folio; }));
  }

  // ── La carga ──
  empezarCarga(e: EmbarqueDeRuta): void {
    this.otraVez.set(false);
    this.carga.set({ embarque: e, contados: {}, i: 0 });
    this.guardar();
    this.v.ir('carga');
  }
  seguirCarga(): void { this.otraVez.set(false); this.v.ir(this.completa() ? 'firmar-carga' : 'carga'); }
  /** Tira el conteo, no el traspaso: se puede volver a contar desde cero. */
  descartarCarga(): void { this.carga.set(null); this.guardar(); this.v.ir('camion'); }

  /** `null` si se guardó; si no, qué decirle a quien cuenta. */
  contar(texto: string): string | null {
    const c = this.carga(), r = this.actual(), t = texto.trim();
    if (!c || !r) return null;
    if (!/^\d+(\.\d{1,3})?$/.test(t)) return 'Escribe cuántos suben. Si no subió, toca «No subió ninguno».';
    const n = Number(t);
    if (n !== r.cantidad && !this.otraVez()) { this.otraVez.set(true); return 'No coincide con el traspaso. Cuenta este producto otra vez.'; }
    this.carga.set({ ...c, contados: { ...c.contados, [c.i]: r3(n) } });
    this.siguiente();
    return null;
  }

  irA(i: number): void { const c = this.carga(); if (!c?.embarque.renglones[i]) return; this.otraVez.set(false); this.carga.set({ ...c, i }); this.guardar(); }
  despues(): void { this.siguiente(); }

  /** Contar otra vez uno que ya estaba: se borra lo contado para no enseñarlo. */
  recontar(i: number): void {
    const c = this.carga();
    if (!c) return;
    const contados = { ...c.contados };
    delete contados[i];
    this.carga.set({ ...c, contados });
    this.irA(i);
    this.v.ir('carga');
  }

  private siguiente(): void {
    const c = this.carga();
    if (!c) return;
    const n = c.embarque.renglones.length, orden = Array.from({ length: n }, (_, k) => (c.i + 1 + k) % n);
    const i = orden.find((k) => !(k in c.contados));
    this.irA(i ?? c.i);
    if (i === undefined) this.v.ir('firmar-carga');
  }

  // ── El regreso ──
  empezarRegreso(): void { this.porBajar.set(null); this.v.ir('regreso'); }
  quitarRegreso(i: number): void { this.regreso.update((rs) => rs.filter((_, j) => j !== i)); this.guardar(); }

  elegirParaBajar(sku: string, producto: string, unidades: string[], unidad: string | null): void {
    const us = [...new Set(unidades.map((u) => u.toUpperCase()))];
    this.porBajar.set({ sku, producto, unidades: us, unidad: unidad && us.includes(unidad.toUpperCase()) ? unidad.toUpperCase() : us[0] ?? 'PZA' });
  }

  anotarRegreso(cantidad: number, motivo: string): string | null {
    const p = this.porBajar();
    if (!p) return null;
    if (!(cantidad > 0)) return 'Escribe cuántos bajan.';
    if (p.unidad !== 'KG' && !Number.isInteger(cantidad)) return 'Va sin decimales.';
    if (!motivo) return 'Elige por qué baja.';
    const rs = [...this.regreso()], i = rs.findIndex((r) => r.sku === p.sku && r.unidad === p.unidad && r.motivo === motivo);
    if (i >= 0) rs[i] = { ...rs[i], cantidad: r3(rs[i].cantidad + cantidad) };
    else rs.push({ sku: p.sku, producto: p.producto, unidad: p.unidad, cantidad: r3(cantidad), motivo });
    this.regreso.set(rs);
    this.porBajar.set(null);
    this.guardar();
    return null;
  }

  // ── El lector ──
  /** Un código leído en el camión lleva a su producto. Nunca entra como cantidad ni al ticket. */
  async leer(codigo: string): Promise<void> {
    const vista = this.v.vista(), s = this.v.sucursal(), t = codigo.trim();
    if (!s || !t) return;
    const it = await this.precios.productosEnCopia(t, s.codigo);
    if (vista === 'carga') {
      const c = this.carga(), claves = new Set([t, ...(it ?? []).map((x) => x.c)]);
      if (!c) return;
      const de = c.embarque.renglones.map((r, i) => ({ r, i })).filter(({ r }) => claves.has(r.sku));
      if (!de.length) return this.v.avisar('Ese producto no viene en el traspaso ' + c.embarque.folio + '. Apártalo y avisa a quien supervisa.');
      // El mismo producto puede venir en dos unidades: primero la que falta de contar.
      return this.irA((de.find(({ i }) => !(i in c.contados)) ?? de[0]).i);
    }
    if (!it?.length) return this.v.avisar('No se encontró el código ' + t + '. Búscalo por nombre.');
    if (it.length > 1) return this.v.avisar('Ese código es de varios productos. Búscalo por nombre.');
    const i = it[0].b?.indexOf(t) ?? -1;
    this.elegirParaBajar(it[0].c, it[0].n, it[0].u.map((u) => u.u), i >= 0 ? it[0].bu?.[i] ?? null : null);
  }

  // ── Firmar ──
  /** Quien supervisa firma con el código de su teléfono o su PIN. */
  async firmar(texto: string): Promise<void> {
    const t = texto.trim(), s = this.v.sucursal(), acto: ActoAutorizable = this.v.vista() === 'firmar-carga' ? 'carga' : 'regreso';
    if (!s || this.v.guardando()) return;
    if (!pareceCodigo(t) && !new RegExp('^\\d{' + LARGO_PIN_RESPALDO + '}$').test(t)) return this.v.avisar('Eso no es un PIN ni el código de un teléfono.');
    const sello = await this.v.comprobar(t, acto);
    if (sello) await this.asentar(sello);
  }

  /** Sin `sello`, nadie firmó: se guarda así y la oficina lo ve. */
  async asentar(sello: Sello | null = null): Promise<void> {
    const esCarga = this.v.vista() === 'firmar-carga', c = this.carga(), ruta = this.v.numeroDeRuta();
    if (esCarga ? !c || !this.completa() : !this.regreso().length) return;
    if (!ruta) return this.v.avisar('Este equipo no está registrado en una ruta. Avisa a Sistemas.');
    await this.v.guardar('No se guardó. Lo contado sigue aquí: toca otra vez.', async () => {
      if (esCarga && c) {
        // Del libro y no de la pantalla: otra ventana pudo recibirlo.
        if ((await this.recibidos()).has(c.embarque.serie + '|' + c.embarque.folio)) {
          this.descartarCarga();
          return this.v.avisar('El traspaso ' + c.embarque.folio + ' ya se había recibido. No se guardó otra vez.', 'aviso');
        }
      }
      const acto = esCarga && c ? actoCargaRecibida(this.v.yo, ruta, c.embarque, this.renglonesContados()) : actoMercanciaRegresada(this.v.yo, ruta, this.regreso());
      await this.v.anotar(sello ? conAutorizacion(acto, sello) : sinSupervisor(acto, 'pendiente_supervisor'));
      if (esCarga && c) { this.carga.set(null); this.embarques.update((es) => es.filter((e) => e !== c.embarque && !(e.serie === c.embarque.serie && e.folio === c.embarque.folio))); }
      else this.regreso.set([]);
      this.guardar();
      this.v.ir('camion');
      this.v.avisar((esCarga ? 'Carga ' + c?.embarque.folio + ' recibida' : 'Regreso guardado') + (sello ? '.' : ', sin firma de quien supervisa.'), 'aviso');
    });
  }

  // ── En el equipo ──
  private guardar(): void {
    this.v.aMedias.set(this.carga() ? 'la carga ' + this.carga()!.embarque.folio + ' a medio recibir' : this.regreso().length ? 'mercancía que regresa sin entregar' : '');
    const g: Guardado = { ruta: this.v.numeroDeRuta() ?? '', embarques: this.embarques(), carga: this.carga(), regreso: this.regreso() };
    try { localStorage.setItem(CLAVE, JSON.stringify(g)); } catch { this.v.avisar('Este equipo no deja guardar el conteo: si se apaga, se pierde. Avisa a Sistemas.', 'aviso'); }
  }

  recuperar(): void {
    if (this.carga() || this.regreso().length) return;
    try {
      const g = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Guardado | null;
      if (!g || g.ruta !== (this.v.numeroDeRuta() ?? '')) return;
      if (!this.embarques().length) this.embarques.set(g.embarques ?? []);
      this.carga.set(g.carga ?? null);
      this.regreso.set(g.regreso ?? []);
      this.v.aMedias.set(g.carga ? 'la carga ' + g.carga.embarque.folio + ' a medio recibir' : g.regreso?.length ? 'mercancía que regresa sin entregar' : '');
    } catch { /* se cuenta otra vez */ }
  }
}
