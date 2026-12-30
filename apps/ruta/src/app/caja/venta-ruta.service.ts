import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import type { VerificadorSnapshotItem } from '@megadulces/contracts';
import { warehouseName } from '@megadulces/contracts';
import { LARGO_PIN_RESPALDO, pareceCodigo, type ActoAutorizable } from '@megadulces/contracts/pos/autorizacion-caja';
import { rutaDelEquipo } from '@megadulces/contracts/pos/ruta-directa';
import { celularDeMexico, type EventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { coincideBusqueda } from '@megadulces/ui-web';
import {
  actoCorte, actoRenglonQuitado, actoTicketCancelado, actoTicketCerrado, actoTicketDevuelto, actoTurnoAbierto, asentadoEnElLibro,
  candadoDelNavegador, cantidadParaPrecio, claveTicketEnCurso, conAutorizacion, conMayoreo, errorReferencia, esConsecutivoTomado, esperadoEnGaveta, porQueNoSeDevuelve, esCorreccionInmediata, formaPorEtiqueta, hayQueGuardar, leerComando,
  leerTicketEnCurso, LibroCaja, lineaDeProducto, normalizarReferencia, pesoDudoso, precioDeOrigen, r2, r3, sha256Hex,
  ticketsDelTurno, totalesCaja, VENTANA_CORRECCION_MS,
  type Acto, type LineaCaja, type PagoActo, type Piezas, type Sello, type TicketDelTurno, type TicketEnCurso, type TurnoDelLibro, type UltimoEscaneo,
} from '@megadulces/ui-web/caja';
import { ConnectivityService, PermissionsService, cuandoEs, sucursalDelChecador, type HalladoEnCopia } from '@megadulces/ui-web/campo';
import { Permission } from '@megadulces/contracts/authz/permissions';
import { DatosRutaService } from '../datos/datos-ruta.service';
import { PreciosRutaService } from '../datos/precios-ruta.service';
import { SesionService } from '../sesion/sesion.service';
import { ALMACEN_DE_LA_CAJA } from './almacen-de-la-caja';
import { RespaldoRutaService, queHacer } from './respaldo-ruta.service';
import { comoRegresa, diaDe, entregaDelTicket, errorRecibido, nombreUnidad, productoDeCopia, sinSupervisor, type ClienteRuta, type Entrega, type VentaCobrada } from './caja-ruta.logica';

/** Quién recibió el corte, en palabras; `null` si nadie. */
function quienRecibio(e: { authorized_by: string | null; payload: Record<string, unknown> }): string | null {
  return e.authorized_by ?? (e.payload['autorizacion'] === 'pin_sin_validar' ? 'supervisor, sin comprobar el PIN' : null);
}

export type Vista = 'abriendo' | 'detenida' | 'empezar' | 'vender' | 'buscar' | 'cantidad' | 'cliente' | 'cobrar' | 'cobrado'
  | 'quitar' | 'tickets' | 'devolver' | 'comprobante' | 'ticket' | 'corte' | 'entregar' | 'recibir' | 'entregado' | 'equipo'
  | 'camion' | 'carga' | 'firmar-carga' | 'regreso' | 'firmar-regreso';
export interface Aviso { tipo: 'error' | 'aviso'; texto: string }
/** El renglón al que se le escribe la cantidad: uno del ticket, o uno a granel que todavía no entra. */
export interface EnCantidad { indice: number | null; linea: LineaCaja }
/** Lo que se va a quitar: un renglón (`quedan`: cuántas se quedan, 0 = ninguna) o el ticket entero. */
export type PorQuitar = { que: 'renglon'; indice: number; quedan: number } | { que: 'ticket' };
/** El corte ya entregado. Lo esperado y la diferencia van en el libro; a quien vende no se le enseñan. */
export interface CorteEntregado { at: string; contado: number; recibio: string | null }

const SIN_RUTA = 'Venta en ruta';
const CLAVE_CONTEO = 'md.caja.conteo-del-corte';
const CLAVE_PERMISOS = 'md.caja.permiso-whatsapp';

/**
 * `[RD.CAJA.2]` `[RD.CAJA.3]` La venta y el corte en el handheld de la ruta, EN PRÁCTICA. Usa el motor y el libro de la caja de tienda.
 *
 * `[RD.CAJA.4]` Con el equipo registrado, su libro sube a la central como respaldo, marcado de práctica (`RespaldoRutaService`).
 * ⛔ Nada más sale del equipo: el WhatsApp y la impresora sólo se muestran, y a Kepler no se escribe.
 *
 * El orden que no se negocia: primero se escribe en el libro del equipo y después la pantalla dice «cobrado».
 */
@Injectable()
export class VentaRutaService implements OnDestroy {
  private readonly precios = inject(PreciosRutaService);
  private readonly datos = inject(DatosRutaService);
  private readonly red = inject(ConnectivityService);
  private readonly almacen = inject(ALMACEN_DE_LA_CAJA);
  readonly respaldo = inject(RespaldoRutaService);
  private readonly permisos_ = inject(PermissionsService);
  readonly yo = (inject(SesionService).user()?.username ?? '').trim().toUpperCase();
  private readonly libro = new LibroCaja(this.almacen, {
    sha256: sha256Hex, uuid: () => crypto.randomUUID(), ahora: () => new Date(), candado: candadoDelNavegador(),
    subir: this.respaldo.enviar,
  });

  readonly vista = signal<Vista>('abriendo');
  readonly motivoDetenida = signal('');
  /** El día abierto es de otra persona: reintentar no lo resuelve, entrar con su usuario sí. */
  readonly diaDeOtra = signal(false);
  readonly aviso = signal<Aviso | null>(null);
  /** Está escribiendo en el libro: los botones que guardan se apagan desde el primer toque. */
  readonly guardando = signal(false);
  readonly sinSenal = this.red.offline;

  readonly sucursal = signal<{ codigo: string; nombre: string } | null>(null);
  readonly ruta = signal(SIN_RUTA);
  /** El número de la ruta, del nombre con que se registró el equipo. `null` = no es de una ruta. */
  readonly numeroDeRuta = signal<string | null>(null);
  /** Lo que quedó a medias en el camión, en palabras. Con algo aquí no se cierra el día. */
  readonly aMedias = signal('');
  readonly turno = signal<TurnoDelLibro | null>(null);
  /** Los cobrados del día abierto, del más nuevo al más viejo. Salen del libro. */
  readonly tickets = signal<TicketDelTurno[]>([]);
  readonly guardadas = computed(() => this.tickets().length);
  /** El día que quedó abierto de otra fecha, o `null`. */
  readonly diaViejo = computed(() => { const t = this.turno(), d = t && diaDe(t.abierto_at); return d && d !== diaDe(new Date()) ? d : null; });
  readonly porQuitar = signal<PorQuitar | null>(null);
  /** El ticket cobrado que se está viendo: para darle otra copia al cliente o devolverlo. */
  readonly abierto = signal<TicketDelTurno | null>(null);
  readonly porDevolver = signal<TicketDelTurno | null>(null);
  readonly devueltos = computed(() => this.tickets().filter((t) => t.devuelto));
  /** Las piezas del corte. Se guardan en el equipo: apagarlo a medio conteo no lo pierde. */
  readonly conteo = signal<Piezas>({});
  readonly corte = signal<CorteEntregado | null>(null);
  readonly comprobante = signal<TicketDelTurno | null>(null);
  /** Los tickets devueltos cuya mercancía ya tiene enfrente quien recibe el corte. */
  readonly vistasPorSupervisor = signal<ReadonlySet<string>>(new Set());
  readonly preciosDe = computed(() => { const c = this.precios.copia(); return c ? cuandoEs(c.generado) : null; });
  readonly bajandoPrecios = this.precios.bajandoCopia;

  private readonly renglones = signal<LineaCaja[]>([]);
  readonly lineas = computed(() => conMayoreo(this.renglones()));
  readonly totales = computed(() => totalesCaja(this.lineas()));
  readonly cliente = signal<ClienteRuta | null>(null);
  readonly sel = signal(-1);
  readonly folio = signal('');
  private numero = 0;
  private ticketId = '';
  private readonly ultimo = signal<UltimoEscaneo | null>(null);
  private reloj: ReturnType<typeof setTimeout> | null = null;
  /** El renglón que todavía se corrige sin motivo: el del último escaneo, 15 segundos. */
  readonly corregible = computed(() => { const u = this.ultimo(); return u && (u.pendiente ?? 1) > 0 ? u.indice : -1; });
  readonly enCantidad = signal<EnCantidad | null>(null);
  private pesoPreguntado: number | null = null;

  readonly textoBusqueda = signal('');
  readonly hallados = signal<HalladoEnCopia[] | null>([]);
  private busqueda = 0;
  readonly clientes = signal<ClienteRuta[]>([]);
  readonly clientesTotal = signal(0);
  readonly clientesFallo = signal(false);

  readonly cobrada = signal<VentaCobrada | null>(null);

  ngOnDestroy(): void { if (this.reloj) clearTimeout(this.reloj); }

  // ── Abrir ──
  async iniciar(): Promise<void> {
    this.motivoDetenida.set(''); this.diaDeOtra.set(false);
    try { await globalThis.navigator?.storage?.persist?.(); } catch { /* sin permiso: sigue, sólo sin la garantía */ }
    try {
      const id = await this.libro.identidad();
      const abierto = await this.libro.turnoAbierto();
      // El respaldo no espera a que se pueda vender: lo pendiente sube aunque esta persona no pueda abrir la caja.
      await this.respaldo.conectar(this.libro);
      // Con un día abierto manda la sucursal en la que se abrió, aunque hoy la persona tenga otra.
      const codigo = abierto && id.warehouse_code ? id.warehouse_code : await this.miSucursal();
      if (!codigo) return;
      if (abierto && abierto.cajera !== this.yo) { this.diaDeOtra.set(true); return this.detener('Este equipo tiene abierto el día de ' + abierto.cajera + '. Entra con ese usuario para seguir vendiendo.'); }
      if (id.registrada && id.warehouse_code !== codigo) return this.detener('Este equipo es de ' + (warehouseName(id.warehouse_code) || id.warehouse_code) + ' y tu ruta sale de ' + (warehouseName(codigo) || codigo) + '. Pide a Sistemas el equipo que te toca.');
      if (id.warehouse_code !== codigo) await this.almacen.guardarIdentidad({ ...id, warehouse_code: codigo, label: 'Caja de ruta en práctica', registrada: false });
      this.sucursal.set({ codigo, nombre: warehouseName(codigo) || codigo });
      this.turno.set(abierto);
      const deRuta = id.registrada ? rutaDelEquipo(id.label) : null;
      this.numeroDeRuta.set(deRuta);
      if (deRuta) this.ruta.set('Ruta ' + deRuta); else void this.cargarRuta();
      void this.respaldo.autorizador.bajar(codigo);
      void this.cargarClientes();
      const { copia } = await this.precios.asegurarCopia(codigo);
      if (!copia) return this.detener('Este equipo no tiene los precios de ' + this.sucursal()!.nombre + '. Conéctate a internet y vuelve a abrir.');
      if (!(await this.recuperar())) await this.nuevoTicket();
      this.recuperarConteo();
      await this.leerUltimoCorte();
      await this.contarVentas();
      this.vista.set(abierto ? 'vender' : 'empezar');
    } catch {
      this.detener('No se pudo leer lo guardado en este equipo. Ciérralo y vuelve a abrir; si sigue, avisa a Sistemas.');
    }
  }

  reintentar(): void { this.vista.set('abriendo'); void this.iniciar(); }

  private detener(motivo: string): void { this.motivoDetenida.set(motivo); this.vista.set('detenida'); }

  private async miSucursal(): Promise<string | null> {
    let motivo = '';
    try {
      const s = sucursalDelChecador(await this.datos.sucursal());
      if (s.ok) return s.codigo;
      motivo = s.motivo;
    } catch {
      const c = await this.precios.ultimaCopia();
      if (c) return c.sucursal;
      motivo = 'Sin señal y sin precios guardados en este equipo. Conéctate a internet y vuelve a abrir.';
    }
    this.detener(motivo);
    return null;
  }

  private async cargarRuta(): Promise<void> {
    try { const r = await this.datos.rutas(); if (r?.length) this.ruta.set(r.join(', ')); } catch { /* se queda «Venta en ruta» */ }
  }

  async cargarClientes(): Promise<void> {
    this.clientesFallo.set(false);
    try {
      const r = await this.datos.clientes();
      const permisos = this.permisos();
      this.clientes.set(r.data.map((c) => ({ id: c.id, clave: c.code ?? null, nombre: c.name, rfc: '', whatsapp: c.whatsapp ?? null, permiso: permisos[c.id] ?? null })));
      this.clientesTotal.set(Math.max(r.total ?? 0, r.data.length));
    } catch { this.clientesFallo.set(true); }
  }

  // ── El equipo ──
  readonly puedeRegistrar = computed(() => !this.respaldo.estado().registrada && this.permisos_.has(Permission.STORE_POS_CAJA_REGISTRAR));

  async registrarEquipo(sucursal: string, ruta: string): Promise<void> {
    await this.guardar('No se registró el equipo. Toca otra vez; si sigue, avisa a Sistemas.', async () => {
      // El libro ya escrito es de su sucursal: registrarlo en otra dejaría esos movimientos sin respaldo.
      const id = await this.libro.identidad();
      if (id.warehouse_code && id.warehouse_code !== sucursal && (await this.almacen.ultimo())) return this.avisar('Este equipo ya guardó movimientos de ' + (warehouseName(id.warehouse_code) || id.warehouse_code) + '. Regístralo ahí.');
      let nombre: string;
      try { nombre = await this.respaldo.registrar(sucursal, ruta); }
      catch (e) {
        // Sólo un rechazo de la central trae un texto para personas; lo demás se dice por su causa, sin culpar a la señal.
        const { status, error } = e as { status?: number; error?: { message?: unknown } }, dice = error?.message;
        return this.avisar(typeof dice === 'string' && [400, 409, 422].includes(status ?? 0) ? 'No se registró: ' + dice : 'No se registró el equipo. ' + queHacer(e));
      }
      await this.iniciar();
      this.avisar('Listo: este equipo es «' + nombre + '» de ' + (warehouseName(sucursal) || sucursal) + '.', 'aviso');
    });
  }

  // ── El día ──
  /** Sin fondo: en ruta no se entrega (Edgar, 2026-12-29). El libro lo dice con cero, y lo esperado es sólo lo cobrado. */
  async empezarDia(): Promise<void> {
    await this.guardar('No se abrió el día. Reintenta; si sigue, avisa a Sistemas.', async () => {
      if (!(await this.libro.turnoAbierto())) await this.anotar(this.conRuta(actoTurnoAbierto(this.yo, {})));
      this.turno.set(await this.libro.turnoAbierto());
      this.conteo.set({});
      await this.contarVentas();
      this.ir('vender');
    });
  }

  /** El día y su corte dicen de qué ruta son: la oficina los separa de los de la tienda. `null` si no se pudo leer. */
  private conRuta(a: Acto, mas: Record<string, unknown> = {}): Acto {
    return { ...a, payload: { ...a.payload, canal: 'ruta', ruta: this.ruta() === SIN_RUTA ? null : this.ruta(), ...mas } };
  }

  ir(v: Vista): void { this.aviso.set(null); this.vista.set(v); }
  avisar(texto: string, tipo: Aviso['tipo'] = 'error'): void { this.aviso.set({ tipo, texto }); }

  // ── Agregar ──
  /** En fila: dos lecturas seguidas entran en su orden aunque la primera tarde en leer los precios. */
  private fila: Promise<void> = Promise.resolve();
  leer(entrada: string): Promise<void> {
    return (this.fila = this.fila.then(() => this.leerUno(entrada)).catch(() => this.avisar('No se pudo leer el precio. El producto no entró: escanéalo otra vez.')));
  }

  /** Lo que llegó del lector o del teclado: un código, `5*código` o letras (que abren la búsqueda). */
  private async leerUno(entrada: string): Promise<void> {
    const c = leerComando(entrada);
    this.aviso.set(null);
    if (c.tipo === 'vacio') return;
    if (c.tipo === 'invalido') return this.avisar('No se entiende «' + entrada.trim() + '». Escanéalo otra vez o búscalo por nombre.');
    if (c.tipo === 'texto') { this.vista.set('buscar'); return this.buscar(c.texto); }
    if (c.comaDeMiles) return this.avisar('Escribe la cantidad sin coma.');
    await this.agregarCodigo(c.codigo, c.conCantidad ? c.cantidad : null);
  }

  private async agregarCodigo(codigo: string, cantidad: number | null): Promise<void> {
    const s = this.sucursal();
    if (!s) return;
    const it = await this.precios.productosEnCopia(codigo, s.codigo);
    if (it === null) return this.avisar('Este equipo no tiene precios guardados. El producto no entró.');
    if (!it.length) return this.avisar('No se encontró el código ' + codigo + '. El producto no entró.');
    if (it.length > 1) { this.vista.set('buscar'); await this.buscar(codigo); return this.avisar('Ese código es de varios productos. Elige cuál.', 'aviso'); }
    const i = it[0].b?.indexOf(codigo) ?? -1;
    this.agregar(it[0], i >= 0 ? it[0].bu?.[i] ?? null : null, cantidad);
  }

  /** Mete el producto al ticket. A granel sin peso, primero lo pide. */
  agregar(it: VerificadorSnapshotItem, unidad: string | null, cantidad: number | null = null): void {
    this.aviso.set(null);
    // Mientras se guarda un cobro el ticket no cambia: lo que entrara aquí se perdería con el siguiente ticket.
    if (this.guardando()) { this.noEntro = 'Se estaba guardando. ' + it.n + ' no entró: escanéalo otra vez.'; return; }
    if (!this.turno()) return this.avisar('El día no está abierto. ' + it.n + ' no entró.');
    if (it.pm === 1) return this.avisar(it.n + ' es una promoción, no un producto. No entró.');
    const p = productoDeCopia(it);
    if (!p) return this.avisar('Los precios de este equipo no traen los impuestos de ' + it.n + '. Actualiza precios. No entró.');
    const l = lineaDeProducto(p, unidad);
    if (!l || !(l.lista > 0)) return this.avisar(it.n + ' no tiene precio en ' + this.sucursal()?.nombre + '. No entró.');
    const linea: LineaCaja = { ...l, respaldo: null, precioDe: precioDeOrigen('equipo', this.precios.copia()?.generado) };
    if (linea.granel && cantidad === null) return this.pedirCantidad(null, linea);
    const n = cantidad ?? 1;
    if (!linea.granel && !Number.isInteger(n)) return this.avisar(it.n + ' se vende por ' + nombreUnidad(linea.unidad) + ', sin decimales. No entró.');
    if (linea.granel && pesoDudoso(n)) return this.pedirCantidad(null, { ...linea, cantidad: n });
    this.meter(linea, n);
    this.vista.set('vender');
  }

  private meter(linea: LineaCaja, n: number): void {
    const ls = [...this.renglones()];
    const i = linea.granel ? -1 : ls.findIndex((l) => !l.quitado && l.codigo === linea.codigo && l.unidad === linea.unidad);
    if (i >= 0) ls[i] = { ...ls[i], cantidad: ls[i].cantidad + n };
    else ls.push({ ...linea, cantidad: n });
    const k = i >= 0 ? i : ls.length - 1;
    this.renglones.set(ls);
    this.sel.set(k);
    this.abrirCorreccion(k, linea.granel ? 1 : n);
    this.guardarTicket();
  }

  private abrirCorreccion(indice: number, pendiente: number): void {
    if (this.reloj) clearTimeout(this.reloj);
    this.ultimo.set({ indice, en: Date.now(), pendiente });
    this.reloj = setTimeout(() => this.ultimo.set(null), VENTANA_CORRECCION_MS);
  }

  sumar(i: number): void {
    const l = this.renglones()[i];
    if (!l || l.quitado) return;
    this.sel.set(i);
    if (l.granel) return this.pedirCantidad(i, l);
    this.renglones.update((ls) => ls.map((x, j) => (j === i ? { ...x, cantidad: x.cantidad + 1 } : x)));
    this.guardarTicket();
  }

  /** Quita uno de lo recién escaneado (el renglón, si era el único). Queda en el libro antes de cambiar la pantalla. */
  async corregir(i: number): Promise<void> {
    const l = this.lineas()[i];
    if (!l || l.quitado || !esCorreccionInmediata(this.ultimo(), i, Date.now())) return;
    await this.guardar('No se guardó la corrección. El ticket sigue igual.', async () => {
      const accion = !l.granel && l.cantidad > 1 ? 'bajar' as const : 'quitar' as const;
      await this.anotar(actoRenglonQuitado(this.yo, this.ticketId, this.folio(), l, { accion, motivo: 'Corrección inmediata', inmediata: true }));
      this.renglones.update((ls) => ls.map((x, j) => (j !== i ? x : accion === 'bajar'
        ? { ...x, cantidad: x.cantidad - 1 } : { ...x, quitado: { motivo: 'Corrección inmediata', quien: this.yo } })));
      this.ultimo.update((u) => (u ? { ...u, pendiente: accion === 'quitar' ? 0 : (u.pendiente ?? 1) - 1 } : u));
      this.guardarTicket();
    });
  }

  /** El botón «−»: recién escaneado se corrige sin motivo; después, con motivo. */
  menos(i: number): void {
    const l = this.lineas()[i];
    if (!l || l.quitado) return;
    if (this.corregible() === i) { void this.corregir(i); return; }
    this.pedirQuitar(i, l.granel ? 0 : l.cantidad - 1);
  }

  // ── Quitar y cancelar, con motivo ──
  pedirQuitar(indice: number, quedan = 0): void { this.porQuitar.set({ que: 'renglon', indice, quedan }); this.ir('quitar'); }
  pedirCancelar(): void { if (!this.renglones().length) return; this.porQuitar.set({ que: 'ticket' }); this.ir('quitar'); }

  /** En cuánto queda el total. Se calcula con el mayoreo: al bajar piezas, las que quedan pueden costar más. */
  totalSin(q: PorQuitar): number {
    if (q.que === 'ticket') return 0;
    return totalesCaja(conMayoreo(this.renglones().map((l, j) => (j !== q.indice ? l
      : q.quedan > 0 ? { ...l, cantidad: q.quedan } : { ...l, quitado: { motivo: '', quien: '' } })))).total;
  }

  async quitar(motivo: string): Promise<void> {
    const q = this.porQuitar();
    if (!q || !motivo) return;
    await this.guardar('No se guardó: el ticket sigue igual. Toca otra vez.', async () => {
      if (await this.siYaSeCobro()) return;
      if (q.que === 'ticket') {
        const f = this.folio();
        await this.anotar(sinSupervisor(actoTicketCancelado(this.yo, this.ticketId, f, this.lineas(), this.totales().total, motivo), 'sin_supervisor'));
        this.porQuitar.set(null);
        this.ir('vender');
        this.avisar('Se canceló el ticket ' + f + '. No se cobró nada.', 'aviso');
        await this.nuevoTicket().catch(() => undefined);
        return;
      }
      const l = this.lineas()[q.indice];
      if (!l || l.quitado || !(q.quedan >= 0) || q.quedan >= l.cantidad) { this.ir('vender'); return this.avisar('Ese producto cambió. Revísalo y quítalo otra vez.', 'aviso'); }
      // Al libro va lo que SALIÓ, al precio que tenía; no el renglón entero. Igual que en la caja de tienda.
      const sale = q.quedan ? { ...l, cantidad: r3(l.cantidad - q.quedan), cantidadPrecio: cantidadParaPrecio(l) } : l;
      await this.anotar(sinSupervisor(actoRenglonQuitado(this.yo, this.ticketId, this.folio(), sale, { accion: 'quitar', motivo, inmediata: false }), 'sin_supervisor'));
      this.renglones.update((ls) => ls.map((x, j) => (j !== q.indice ? x : q.quedan ? { ...x, cantidad: q.quedan } : { ...x, quitado: { motivo, quien: this.yo } })));
      this.ultimo.set(null);
      this.porQuitar.set(null);
      this.guardarTicket();
      this.ir('vender');
    });
  }

  pedirCantidad(indice: number | null, linea: LineaCaja): void {
    this.pesoPreguntado = null;
    this.enCantidad.set({ indice, linea });
    this.ir('cantidad');
  }

  /** `n` es lo que queda en el renglón (o el peso de uno nuevo). Si baja, primero pide el motivo. */
  ponerCantidad(n: number | null): void {
    const e = this.enCantidad();
    if (!e) return;
    const l = e.linea;
    if (n === null || !(n > 0)) return this.avisar(l.granel ? 'Escribe el peso en kilos.' : 'Escribe la cantidad.');
    if (!l.granel && !Number.isInteger(n)) return this.avisar('Va sin decimales.');
    if (l.granel && pesoDudoso(n) && this.pesoPreguntado !== n) {
      this.pesoPreguntado = n;
      return this.avisar('¿Son ' + n + ' kilos? Si son gramos, escribe ' + r3(n / 1000) + '. Si está bien, guarda otra vez.', 'aviso');
    }
    if (e.indice === null) this.meter(l, r3(n));
    else {
      const antes = this.renglones()[e.indice];
      if (!antes || antes.quitado) return this.ir('vender');
      if (r3(n) < antes.cantidad) return this.pedirQuitar(e.indice, r3(n));
      const sube = r3(n - antes.cantidad);
      if (sube > 0) {
        this.renglones.update((ls) => ls.map((x, j) => (j === e.indice ? { ...x, cantidad: r3(n) } : x)));
        this.guardarTicket();
      }
      this.sel.set(e.indice);
    }
    this.enCantidad.set(null);
    this.ir('vender');
  }

  // ── Buscar ──
  async buscar(texto: string): Promise<void> {
    this.textoBusqueda.set(texto);
    const s = this.sucursal(), id = ++this.busqueda;
    const r = s ? await this.precios.buscarEnCopia(s.codigo, texto, 20) : null;
    if (id === this.busqueda) this.hallados.set(r === null ? null : r.filter((h) => !h.esPromocion));
  }

  // ── Cliente ──
  buscarClientes(q: string): ClienteRuta[] {
    const t = q.trim();
    return (t ? this.clientes().filter((c) => coincideBusqueda(t, c.nombre, c.clave)) : this.clientes()).slice(0, 30);
  }

  elegirCliente(c: ClienteRuta | null): void { this.cliente.set(c); this.guardarTicket(); this.ir('vender'); }

  /** El «sí» o «no» del cliente a recibir sus tickets. En práctica se recuerda sólo en este equipo. */
  responderPermiso(c: ClienteRuta, permiso: boolean): void {
    if (c.id) {
      try { localStorage.setItem(CLAVE_PERMISOS, JSON.stringify({ ...this.permisos(), [c.id]: permiso })); } catch { /* se vuelve a preguntar */ }
      this.clientes.update((l) => l.map((x) => (x.id === c.id ? { ...x, permiso } : x)));
    }
    this.elegirCliente({ ...c, permiso });
  }

  /** Devuelve por qué no se pudo, o `null` si ya quedó en el ticket. En práctica no se da de alta en la central. */
  clienteNuevo(nombre: string, whatsapp: string, permiso: boolean): string | null {
    const n = nombre.trim(), w = whatsapp.trim() ? celularDeMexico(whatsapp) : null;
    if (!n) return 'Escribe el nombre del negocio.';
    if (whatsapp.trim() && !w) return 'El WhatsApp lleva 10 dígitos.';
    this.elegirCliente({ id: null, clave: null, nombre: n, rfc: '', whatsapp: w, permiso: !!w && permiso });
    return null;
  }

  private permisos(): Record<string, boolean> {
    try { return JSON.parse(localStorage.getItem(CLAVE_PERMISOS) ?? '{}') ?? {}; } catch { return {}; }
  }

  // ── Cobrar ──
  cobrarEfectivo(recibido: number): Promise<void> {
    const total = this.totales().total, err = errorRecibido(recibido, total);
    if (err) { this.avisar(err); return Promise.resolve(); }
    return this.cerrar({ forma: 'Efectivo', recibido, aplicado: total, cambio: r2(recibido - total), referencia: null, origen: 'manual', terminal: null });
  }

  cobrarTransferencia(referencia: string): Promise<void> {
    const total = this.totales().total, err = errorReferencia(formaPorEtiqueta('Transferencia'), referencia);
    if (err) { this.avisar(err); return Promise.resolve(); }
    return this.cerrar({ forma: 'Transferencia', recibido: total, aplicado: total, cambio: 0, referencia: normalizarReferencia(referencia), origen: 'manual', terminal: null });
  }

  private async cerrar(pago: PagoActo & { forma: VentaCobrada['forma'] }): Promise<void> {
    if (!this.totales().renglones) return;
    await this.guardar('No se guardó la venta: todavía no está cobrada. Toca «Cobrar» otra vez.', async () => {
      // El día y el ticket se leen del libro, no de la memoria: otra ventana pudo cobrarlo o cerrar el día.
      if (!(await this.libro.turnoAbierto())) { this.turno.set(null); this.ir('empezar'); return this.avisar('El día ya se cerró en este equipo. Ábrelo otra vez: el ticket sigue aquí.'); }
      if (await this.siYaSeCobro()) return;
      const c = this.cliente(), lineas = this.lineas(), total = this.totales().total;
      const ev = await this.anotar(actoTicketCerrado(this.yo, this.ticketId, this.folio(), lineas, total, [pago], c ? { id: c.id, clave: c.clave, nombre: c.nombre, rfc: c.rfc } : null));
      this.cobrada.set({
        ticket_id: this.ticketId, folio: this.folio(), at: ev.occurred_at, total, recibido: pago.recibido, cambio: pago.cambio, forma: pago.forma,
        referencia: pago.referencia ?? null, cliente: c, lineas, entrega: entregaDelTicket(c, !this.sinSenal()),
      });
      this.ir('cobrado');
      // Ya está cobrado: si algo de aquí falla, no se desdice.
      await this.nuevoTicket().catch(() => undefined);
      await this.contarVentas().catch(() => undefined);
    });
  }

  siguienteVenta(): void { this.cobrada.set(null); this.ir('vender'); }

  /** Otra ventana pudo cerrar este ticket. Si ya está en el libro no se cobra, no se cancela y no se cambia: sigue el siguiente. */
  private async siYaSeCobro(): Promise<boolean> {
    const como = asentadoEnElLibro(this.ticketId, await this.libro.eventosDelTurno());
    if (!como) return false;
    const f = this.folio();
    await this.nuevoTicket();
    await this.contarVentas().catch(() => undefined);
    this.ir('vender');
    this.avisar(como === 'cerrado' ? 'El ticket ' + f + ' ya estaba cobrado. No se cobró otra vez.' : 'El ticket ' + f + ' ya se había cancelado.', 'aviso');
    return true;
  }

  // ── Devolver ──
  verTickets(): void { this.ir('tickets'); void this.contarVentas().catch(() => this.avisar('No se pudieron leer los tickets de este equipo. Vuelve a entrar.')); }
  verTicket(t: TicketDelTurno): void { this.abierto.set(t); this.ir('ticket'); }
  /** Cómo recibe otra copia: con lo que ese cliente tiene hoy en la lista de la ruta. */
  entregaDe(t: TicketDelTurno): Entrega { const id = t.cliente?.id; return entregaDelTicket((id ? this.clientes().find((c) => c.id === id) : null) ?? null, !this.sinSenal()); }
  pedirDevolver(t: TicketDelTurno): void { if (t.devuelto) return; this.porDevolver.set(t); this.ir('devolver'); }

  /** El ticket entero y sólo del día abierto (D9). El dinero regresa ya; la mercancía queda pendiente de que la vea el supervisor. */
  async devolver(motivo: string): Promise<void> {
    const id = this.porDevolver()?.ticket_id;
    if (!id || !motivo) return;
    await this.guardar('No se guardó la devolución. No regreses el dinero todavía: toca otra vez.', async () => {
      // Del libro y no de la pantalla: otra ventana pudo devolverlo o cerrar el día.
      const t = ticketsDelTurno(await this.libro.eventosDelTurno()).find((x) => x.ticket_id === id);
      const no = t ? porQueNoSeDevuelve(t) : 'El día de ese ticket ya se cerró. Aquí ya no se puede devolver.';
      if (no || !t) { await this.contarVentas(); this.ir('tickets'); return this.avisar(no ?? ''); }
      await this.anotar(sinSupervisor(actoTicketDevuelto(this.yo, t, motivo), 'pendiente_supervisor'));
      this.porDevolver.set(null);
      this.comprobante.set({ ...t, devuelto: { at: new Date().toISOString(), motivo } });
      this.ir('comprobante');
      this.avisar('Ticket ' + t.folio + ' devuelto. ' + comoRegresa(t) + ' Guarda la mercancía aparte hasta que la vea el supervisor.', 'aviso');
      await this.contarVentas().catch(() => undefined);
    });
  }

  // ── El corte ──
  abrirCorte(): void {
    if (this.totales().renglones) return this.avisar('El ticket ' + this.folio() + ' está sin cobrar. Cóbralo o cancélalo antes de cerrar el día.');
    if (this.aMedias()) return this.avisar('Tienes ' + this.aMedias() + '. Termínala en «Camión» antes de cerrar el día.');
    this.ir('corte');
  }

  contar(p: Piezas): void {
    this.conteo.set(p);
    try { localStorage.setItem(CLAVE_CONTEO, JSON.stringify({ seq: this.turno()?.seq, piezas: p })); } catch { /* sólo se pierde al apagar */ }
  }

  private recuperarConteo(): void {
    try {
      const g = JSON.parse(localStorage.getItem(CLAVE_CONTEO) ?? 'null') as { seq?: number; piezas?: Piezas } | null;
      if (g?.piezas && this.turno() && g.seq === this.turno()!.seq) this.conteo.set(g.piezas);
    } catch { /* se cuenta otra vez */ }
  }

  marcarVista(ticketId: string): void { this.vistasPorSupervisor.update((s) => { const n = new Set(s); if (!n.delete(ticketId)) n.add(ticketId); return n; }); }
  verComprobante(t: TicketDelTurno): void { this.comprobante.set(t); this.ir('comprobante'); }

  /** Quien supervisa recibe con el código de su teléfono o su PIN. Si no pasa, el corte no se entrega y dice por qué. */
  async recibirCorte(texto: string): Promise<void> {
    if (this.guardando()) return;
    const t = texto.trim(), s = this.sucursal();
    // Un producto escaneado por error también son números: sin señal pasaría por PIN.
    if (!s || (!pareceCodigo(t) && !new RegExp('^\\d{' + LARGO_PIN_RESPALDO + '}$').test(t))) return this.avisar('Eso no es un PIN ni el código de un teléfono.');
    const sello = await this.comprobar(t, 'corte');
    if (sello) await this.entregarCorte(sello);
  }

  /** Comprueba a quien firma. `null` = no pasó, y ya se dijo por qué. */
  async comprobar(texto: string, acto: ActoAutorizable): Promise<Sello | null> {
    const s = this.sucursal();
    if (!s || this.guardando()) return null;
    this.guardando.set(true);
    try {
      const r = await this.respaldo.autorizador.pedir({ texto, acto, suc: s.codigo, deviceId: await this.deviceId(), yo: this.yo });
      if (r.ok) return r.sello;
      this.avisar(r.mensaje);
    } catch { this.avisar('No se pudo comprobar. No se ha guardado nada: intenta otra vez.'); } finally { this.guardando.set(false); }
    return null;
  }

  async deviceId(): Promise<string> { return (await this.libro.identidad()).device_id; }
  eventosDelEquipo(): Promise<EventoCaja[]> { return this.almacen.desdeElUltimo([]); }

  /** Conteo a ciegas: lo esperado y la diferencia van al libro y no se le enseñan a quien cuenta. Cierra el día. Sin `sello`, nadie lo recibió. */
  async entregarCorte(sello: Sello | null = null): Promise<void> {
    if (this.totales().renglones) return this.abrirCorte();
    await this.guardar('No se guardó el corte: el día sigue abierto y tu conteo también. Toca otra vez.', async () => {
      const t = await this.libro.turnoAbierto();
      if (!t) { this.turno.set(null); await this.leerUltimoCorte(); this.ir('empezar'); return this.avisar('El corte ya estaba entregado.', 'aviso'); }
      const devueltos = ticketsDelTurno(await this.libro.eventosDelTurno()).filter((x) => x.devuelto);
      const acto = this.conRuta(actoCorte(this.yo, this.conteo(), { seq: t.seq, cajera: t.cajera, esperado: esperadoEnGaveta(t) }), {
        // Sin quien reciba, nadie vio la mercancía aunque se haya marcado.
        devoluciones: devueltos.map((x) => ({ ticket_id: x.ticket_id, folio: x.folio, recibida: !!sello && this.vistasPorSupervisor().has(x.ticket_id) })),
      });
      await this.anotar(sello ? conAutorizacion(acto, sello) : sinSupervisor(acto, 'pendiente_supervisor'));
      this.vistasPorSupervisor.set(new Set());
      this.turno.set(null);
      this.conteo.set({});
      try { localStorage.removeItem(CLAVE_CONTEO); } catch { /* el siguiente día trae otro consecutivo y no lo lee */ }
      this.ir('entregado');
      await this.leerUltimoCorte().catch(() => undefined);
      await this.nuevoTicket().catch(() => undefined);
    });
  }

  private async leerUltimoCorte(): Promise<void> {
    const e = (await this.libro.eventosDelTurno())[0];
    this.corte.set(e?.kind === 'corte' ? { at: e.occurred_at, contado: Number((e.payload as { contado?: unknown }).contado), recibio: quienRecibio(e) } : null);
  }

  // ── El ticket en el equipo ──
  private async nuevoTicket(): Promise<void> {
    this.ticketId = crypto.randomUUID();
    this.renglones.set([]);
    this.cliente.set(null);
    this.sel.set(-1);
    this.ultimo.set(null);
    this.guardarTicket();
    this.numero = await this.libro.siguienteFolio().catch(() => this.numero + 1);
    this.folio.set('P-' + String(this.numero).padStart(6, '0'));
    this.guardarTicket(); // pudo entrar un producto mientras se leía el folio
  }

  /** Lo que quedó a medias vuelve tal cual; lo que el libro ya tiene cobrado no se cobra otra vez. */
  private async recuperar(): Promise<boolean> {
    const s = this.sucursal();
    if (!s) return false;
    let raw: string | null = null;
    try { raw = localStorage.getItem(claveTicketEnCurso(s.codigo)); } catch { /* sin almacenamiento: lo dice guardarTicket */ }
    const t = leerTicketEnCurso<PagoActo, ClienteRuta>(raw, s.codigo);
    if (!t || asentadoEnElLibro(t.ticket_id, await this.libro.eventosDelTurno())) return false;
    this.ticketId = t.ticket_id;
    this.numero = t.numero;
    this.folio.set(t.folio);
    this.renglones.set(t.lineas);
    this.cliente.set(t.cliente);
    this.sel.set(t.lineas.length - 1);
    this.guardarTicket();
    this.avisar('Se recuperó el ticket ' + t.folio + ', que quedó sin cobrar.', 'aviso');
    return true;
  }

  private guardarTicket(): void {
    const s = this.sucursal();
    if (!s) return;
    const clave = claveTicketEnCurso(s.codigo);
    const t: TicketEnCurso<PagoActo, ClienteRuta> = {
      v: 1, sucursal: s.codigo, ticket_id: this.ticketId, numero: this.numero, folio: this.folio(), lineas: this.renglones(), pagos: [],
      cliente: this.cliente(), estado: 'venta', ref_pendiente: null, token_factura: null, impresiones: 0, guardado_at: new Date().toISOString(),
    };
    try {
      if (hayQueGuardar(t)) localStorage.setItem(clave, JSON.stringify(t)); else localStorage.removeItem(clave);
    } catch { this.avisar('Este equipo no deja guardar el ticket: si se apaga, se pierde. Avisa a Sistemas.', 'aviso'); }
  }

  private async contarVentas(): Promise<void> { this.tickets.set(ticketsDelTurno(await this.libro.eventosDelTurno())); }

  /** Un acto a la vez: el segundo toque no hace nada. Si algo falla, lo dice con las palabras de quien vende. */
  async guardar(fallo: string, fn: () => Promise<void>): Promise<void> {
    if (this.guardando()) return;
    this.guardando.set(true);
    try { await fn(); } catch { this.avisar(fallo); } finally { this.guardando.set(false); }
    // Se dice al terminar: antes lo borraría el cambio de pantalla.
    if (this.noEntro) { const t = this.noEntro; this.noEntro = ''; this.avisar(t); }
  }
  private noEntro = '';

  async anotar(acto: Acto) {
    for (let i = 0; ; i++) {
      try { const ev = await this.libro.anotar(acto); void this.respaldo.leer().then(() => this.respaldo.subir()).catch(() => undefined); return ev; } catch (e) { if (i >= 2 || !esConsecutivoTomado(e)) throw e; }
    }
  }
}
