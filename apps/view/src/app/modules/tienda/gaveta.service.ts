import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import type { MotivoGaveta } from '@megadulces/contracts/pos/protocolo-caja';
import { ESC_POS_ESTADO, EstadoGaveta, OrdenGaveta, VENTANA_ORDEN_GAVETA_MS, aperturaDeGaveta, calibrarGaveta, escPosAbrirGaveta, leerEstadoGaveta, sensorTrasOrden } from './caja-motor';
import type { CausaSensorGaveta } from '@megadulces/contracts/pos/protocolo-caja';
import { AgenteCajaService } from './agente-caja.service';

/**
 * [PDV.34] La gaveta de la caja, conectada a la impresora de tickets (el cajón va al puerto RJ11 de
 * la impresora). El navegador habla con la impresora por **Web Serial** (Chrome/Edge): manda el pulso
 * de apertura y le pregunta el estado del cajón con DLE EOT 1 cada {@link CADA_MS}.
 *
 * ⚠️ Sirve sólo si la impresora aparece como puerto COM (serial, USB-serial o «puerto COM virtual» de
 * su driver). Una impresora USB con driver de impresora de Windows no la ve el navegador: ahí hace
 * falta un agente local (D-I3, según el censo PDV.6). La caja lo declara («sin conectar»), no lo finge.
 *
 * `[PDV.AGT]` R1: ese agente ya existe (`ops/cajas/agente/`). Si la PC lo tiene, «Conectar gaveta» se empareja con él y
 * la gaveta va por el programa (impresora de red hoy; USB en R2): mismos bytes, misma calibración, mismo estado. Sólo
 * cambia el transporte. Sin programa, todo sigue por Web Serial como antes.
 *
 * Cómo se calibra: al conectar se lee el nivel, se abre la gaveta y se vuelve a leer; si cambió, el de
 * antes era «cerrada» ({@link calibrarGaveta}). Así no hay que saber si el cajón es «normalmente
 * abierto» o «normalmente cerrado», ni confiar en que alguien lo cerró antes de conectar.
 */
const CADA_MS = 300;
/** Sin respuesta en este tiempo, la impresora está conectada pero no reporta el cajón. */
const SIN_RESPUESTA_MS = 1500;
/** Tiempo para ver el cambio de nivel tras el pulso (en Yurécuaro se vio a los ~1.3 s). */
const CICLO_MS = 3000;
const LLAVE = 'md-caja-gaveta';

interface PuertoSerial {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}
interface SerialNavegador {
  requestPort(): Promise<PuertoSerial>;
  getPorts(): Promise<PuertoSerial[]>;
}
/**
 * `sensor: false` (`[PDV.SEG]` G5): la impresora contesta pero el sensor no avisó al calibrar. La caja sigue abriendo la
 * gaveta al cobrar; sólo no sabe si quedó abierta. Ausente = calibrado (las cajas de antes).
 */
interface Config { nivelCerrada: boolean; baud: number; pin: 0 | 1; transporte?: 'serial' | 'agente'; sensor?: boolean }

/** G5: lo que se dice al conectar cuando el sensor no avisó. */
export const SENSOR_NO_AVISO =
  'La gaveta no avisó al abrirse. Si estaba abierta, ciérrala y vuelve a conectar; si no, revisa su cable a la impresora. Mientras, la caja la sigue abriendo al cobrar.';

@Injectable({ providedIn: 'root' })
export class GavetaService implements OnDestroy {
  private readonly serial = (globalThis.navigator as unknown as { serial?: SerialNavegador } | undefined)?.serial ?? null;
  private readonly agente = inject(AgenteCajaService);
  /** Sin Web Serial (Firefox, Safari, o sin HTTPS) y sin el programa de la caja, no hay forma de manejar la gaveta desde acá. */
  get soportado(): boolean { return !!this.serial || this.agente.estado() === 'listo'; }
  readonly estado = signal<EstadoGaveta>('desconectada');
  /** Desde cuándo está abierta (ms), para avisar si se queda abierta. */
  readonly abiertaDesde = signal<number | null>(null);
  /**
   * `[PDV.VAL]` V1 — La última apertura que vio el sensor, con su motivo (`aperturaDeGaveta`). `n` sube en cada una para
   * que la caja la anote aunque dos seguidas traigan el mismo motivo. Sin sensor no hay aperturas: la caja no ve la gaveta.
   */
  readonly apertura = signal<{ motivo: MotivoGaveta; at: number; n: number } | null>(null);
  /** La última orden de abrir que mandó la caja. */
  private orden: OrdenGaveta | null = null;

  private puerto: PuertoSerial | null = null;
  private escritor: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private lector: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Por dónde va la gaveta ahora: el puerto COM del navegador o el programa de la caja. `null` = sin conectar. */
  private modo: 'serial' | 'agente' | null = null;
  private consultando = false;
  private ultimoAt = 0;
  private ultimaRespuesta = 0;
  private ultimoByte: number | null = null;
  private config: Config | null = this.leerConfig();
  /**
   * `[PDV.SEG]` G1/G2 — El sensor de la gaveta no avisa: `calibracion` (al conectar no vio la apertura) o `no_confirma`
   * (dos aperturas seguidas que la caja mandó y el sensor no vio) o `declarado` (R9: la cajera dijo que estaba cerrada y el
   * sensor decía «abierta»). La caja lo dice fijo hasta que vuelva, y lo anota en el libro (G3).
   */
  readonly sensorCaido = signal<CausaSensorGaveta | null>(this.config?.sensor === false ? 'calibracion' : null);
  private fallosSensor = 0;

  /** Al entrar a la caja: si esta computadora ya autorizó la impresora, se reconecta sola (sin clic). */
  async reconectar(): Promise<void> {
    if (this.modo) return;
    // El programa de la caja sólo se busca si esta PC ya se emparejó con él (si no, Chrome pediría permiso en cada caja).
    if (this.agente.emparejada() && (await this.agente.detectar()) === 'listo' && this.config?.transporte === 'agente') {
      this.iniciarAgente();
      return;
    }
    if (!this.serial || !this.config || this.config.transporte === 'agente' || this.puerto) return;
    const [p] = await this.serial.getPorts().catch(() => [] as PuertoSerial[]);
    if (p) await this.abrirPuerto(p, this.config.baud).catch(() => this.cerrarPuerto());
  }

  /**
   * Conectar por primera vez: el navegador pide elegir el puerto (necesita el clic de la persona) y se
   * calibra con la gaveta cerrada. Devuelve el porqué si no se pudo.
   */
  async conectar(baud = 9600): Promise<string | null> {
    const a = await this.agente.detectar();
    if (a === 'listo') return this.conectarAgente();
    // [PDV.AGT] R3: el programa está pero lo emparejó otro navegador. Elegir un puerto COM aquí no ayuda.
    if (a === 'sin_llave') return 'El programa de la caja de esta computadora está emparejado con otro navegador. Pide a Sistemas que lo vuelva a emparejar.';
    if (!this.serial) return 'Este navegador no puede manejar la gaveta: usa Chrome o Edge.';
    let p: PuertoSerial;
    try { p = await this.serial.requestPort(); } catch { return 'No se eligió la impresora. Si no aparece en la lista, va por USB o por red y esta caja necesita el programa de la caja: avisa a Sistemas.'; }
    await this.cerrarPuerto();
    try { await this.abrirPuerto(p, baud); } catch (e) { return 'No se pudo abrir el puerto: ' + ((e as Error)?.message || 'ocupado por otro programa'); }
    this.config = null;
    const antes = await this.esperarByte(SIN_RESPUESTA_MS);
    if (antes === null) {
      // [PDV.UI.7] Un puerto que no contesta no es la impresora (en Yurécuaro, COM1 vacío): no se finge conectada.
      await this.cerrarPuerto();
      return 'Ese puerto no contesta como impresora de tickets. Si la impresora va por USB o por red, esta caja necesita el programa de la caja: avisa a Sistemas.';
    }
    // Calibración por ciclo (calibrarGaveta): se abre y se mira si el nivel cambió.
    this.orden = { motivo: 'calibracion', at: Date.now() };
    await this.escritor?.write(escPosAbrirGaveta(0)).catch(() => undefined);
    const c = calibrarGaveta(antes, await this.esperarByte(CICLO_MS, (b) => ((b ^ antes) & 0x04) !== 0));
    if (c === 'sin_cambio') return this.quedarSinSensor('serial', baud);
    this.config = { nivelCerrada: c.nivelCerrada, baud, pin: 0, sensor: true };
    this.sensorCaido.set(null);
    this.fallosSensor = 0;
    this.guardarConfig();
    this.ultimaRespuesta = Date.now();
    this.fijar('abierta');
    return null;
  }

  /**
   * Manda el pulso. No marca «abierta» por adelantado: eso lo dice el sensor (o, sin sensor, nadie). `motivo` queda como la
   * orden vigente: si el sensor ve la apertura dentro de la ventana, va al libro con ese motivo y no como `sin_orden`.
   */
  async abrir(motivo: OrdenGaveta['motivo']): Promise<string | null> {
    if (!this.modo || !this.config) return null;
    this.orden = { motivo, at: Date.now() };
    // G1: si el sensor está calibrado y la gaveta cerrada, se revisa que vea esta apertura.
    const n0 = this.apertura()?.n ?? 0;
    const revisar = this.config.sensor !== false && this.estado() === 'cerrada';
    const err = await this.escribir(escPosAbrirGaveta(this.config.pin));
    // R5/R6: la orden no llegó a la impresora. Se dice, y no cuenta contra el sensor (no se mandó nada que pudiera ver);
    // tampoco queda vigente: abrirla con la llave en esos segundos es «sin_orden», no este motivo.
    if (err) { this.orden = null; return err; }
    if (revisar) setTimeout(() => this.revisarConfirmacion(n0), VENTANA_ORDEN_GAVETA_MS + 500);
    return null;
  }

  /**
   * `[PDV.SEG]` R9 — La cajera dice que la gaveta está cerrada mientras el sensor dice «abierta» (corto o cable invertido): la
   * caja deja de creerle al sensor, como si no avisara (se guarda), para que se pueda cobrar. Queda `declarado` (G3).
   * Conectar de nuevo vuelve a calibrar.
   */
  declararCerrada(): void {
    if (!this.config || this.estado() !== 'abierta') return;
    this.config = { ...this.config, sensor: false };
    this.guardarConfig();
    this.fallosSensor = 0;
    this.sensorCaido.set('declarado');
    this.fijar('sin_sensor');
  }

  /** G1: ¿el sensor vio la apertura que se mandó? Si la impresora dejó de contestar, eso ya lo dice otro aviso. */
  private revisarConfirmacion(n0: number): void {
    if (!this.config || this.config.sensor === false || this.estado() === 'sin_sensor' || this.estado() === 'desconectada') return;
    const r = sensorTrasOrden(this.fallosSensor, (this.apertura()?.n ?? 0) > n0 || this.estado() === 'abierta');
    this.fallosSensor = r.fallos;
    this.sensorCaido.set(r.caido ? 'no_confirma' : null);
  }

  /**
   * G5: la impresora contesta pero el sensor no avisó. Antes se cerraba la conexión y la caja dejaba de abrir la gaveta;
   * ahora se queda conectada «sin sensor»: abre al cobrar y lo dice fijo (G2). Conectar de nuevo vuelve a calibrar.
   */
  private quedarSinSensor(transporte: 'serial' | 'agente', baud: number): string {
    this.config = { nivelCerrada: true, baud, pin: 0, transporte, sensor: false };
    this.guardarConfig();
    this.sensorCaido.set('calibracion');
    this.fallosSensor = 0;
    this.ultimaRespuesta = Date.now();
    this.fijar('sin_sensor');
    return SENSOR_NO_AVISO;
  }

  /**
   * `[PDV.AGT]` Conectar por el programa de la caja: la misma calibración por ciclo que por puerto COM. Devuelve el porqué
   * si no se pudo.
   */
  private async conectarAgente(): Promise<string | null> {
    await this.cerrarPuerto();
    this.config = null;
    this.iniciarAgente();
    const antes = await this.esperarByte(SIN_RESPUESTA_MS);
    if (antes === null) {
      await this.cerrarPuerto();
      return 'La impresora no contesta por el programa de la caja. Revisa que esté prendida y con su cable de red.';
    }
    this.orden = { motivo: 'calibracion', at: Date.now() };
    const err = await this.escribir(escPosAbrirGaveta(0));
    // R6: si la orden no llegó, el sensor no tuvo nada que ver: no se declara «sin sensor».
    if (err) { this.orden = null; await this.cerrarPuerto(); return 'No se pudo abrir la gaveta para conectarla. ' + err; }
    const c = calibrarGaveta(antes, await this.esperarByte(CICLO_MS, (b) => ((b ^ antes) & 0x04) !== 0));
    if (c === 'sin_cambio') return this.quedarSinSensor('agente', 0);
    this.config = { nivelCerrada: c.nivelCerrada, baud: 0, pin: 0, transporte: 'agente', sensor: true };
    this.sensorCaido.set(null);
    this.fallosSensor = 0;
    this.guardarConfig();
    this.ultimaRespuesta = Date.now();
    this.fijar('abierta');
    return null;
  }

  private iniciarAgente(): void {
    this.modo = 'agente';
    this.ultimaRespuesta = Date.now();
    this.ultimoAt = 0;
    this.estado.set('sin_sensor');
    this.timer = setInterval(() => void this.consultarAgente(), CADA_MS);
  }

  private async consultarAgente(): Promise<void> {
    if (this.consultando) return;
    this.consultando = true;
    const s = await this.agente.leerEstado();
    this.consultando = false;
    if (this.modo !== 'agente') return;
    if (s?.byte != null && s.byteAt && s.byteAt !== this.ultimoAt) { this.ultimoAt = s.byteAt; this.recibirByte(s.byte); }
    if (Date.now() - this.ultimaRespuesta > SIN_RESPUESTA_MS) this.fijar('sin_sensor');
  }

  /** Manda bytes por donde vaya la gaveta. Por el programa, cada envío lleva su id: un reintento no abre dos veces. */
  private async escribir(b: Uint8Array): Promise<string | null> {
    if (this.modo === 'agente') return this.agente.enviar(crypto.randomUUID(), b);
    if (!this.escritor) return 'La impresora no está conectada.';
    try { await this.escritor.write(b); return null; } catch { await this.cerrarPuerto(); return 'La impresora dejó de contestar por su puerto.'; }
  }

  ngOnDestroy(): void { void this.cerrarPuerto(); }

  private async abrirPuerto(p: PuertoSerial, baud: number): Promise<void> {
    await p.open({ baudRate: baud });
    this.puerto = p;
    this.modo = 'serial';
    this.escritor = p.writable?.getWriter() ?? null;
    this.lector = p.readable?.getReader() ?? null;
    this.ultimaRespuesta = Date.now();
    this.estado.set('sin_sensor');
    void this.leer();
    this.timer = setInterval(() => this.consultar(), CADA_MS);
  }

  private async cerrarPuerto(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try { await this.lector?.cancel(); } catch { /* ya estaba cerrado */ }
    try { this.lector?.releaseLock(); this.escritor?.releaseLock(); } catch { /* idem */ }
    try { await this.puerto?.close(); } catch { /* idem */ }
    this.puerto = this.lector = this.escritor = null;
    this.modo = null;
    this.estado.set('desconectada');
    this.abiertaDesde.set(null);
  }

  private consultar(): void {
    if (!this.escritor) return;
    void this.escritor.write(ESC_POS_ESTADO).catch(() => this.cerrarPuerto());
    if (Date.now() - this.ultimaRespuesta > SIN_RESPUESTA_MS) this.fijar('sin_sensor');
  }

  private async leer(): Promise<void> {
    while (this.lector) {
      let r: ReadableStreamReadResult<Uint8Array>;
      try { r = await this.lector.read(); } catch { await this.cerrarPuerto(); return; }
      if (r.done) { await this.cerrarPuerto(); return; }
      for (const b of r.value ?? []) this.recibirByte(b);
    }
  }

  /** Una respuesta a DLE EOT 1, venga del puerto COM o del programa de la caja. */
  private recibirByte(b: number): void {
    this.ultimoByte = b;
    // G5: sin sensor, el byte sólo dice que la impresora contesta; el nivel no significa nada.
    if (this.config?.sensor === false) { if ((b & 0x93) === 0x12) this.ultimaRespuesta = Date.now(); return; }
    const e = this.config ? leerEstadoGaveta(b, this.config.nivelCerrada) : null;
    if (e) { this.ultimaRespuesta = Date.now(); this.fijar(e); }
  }

  /** Espera una respuesta válida de DLE EOT 1 (y que cumpla `y`, si se da). */
  private async esperarByte(ms: number, y: (b: number) => boolean = () => true): Promise<number | null> {
    this.ultimoByte = null;
    const hasta = Date.now() + ms;
    while (Date.now() < hasta) {
      if (this.ultimoByte !== null && (this.ultimoByte & 0x93) === 0x12 && y(this.ultimoByte)) return this.ultimoByte;
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  }

  private fijar(e: EstadoGaveta): void {
    const antes = this.estado();
    if (antes === e) return;
    const ahora = Date.now();
    const motivo = aperturaDeGaveta(antes, e, this.orden, ahora);
    if (motivo) { this.orden = null; this.apertura.set({ motivo, at: ahora, n: (this.apertura()?.n ?? 0) + 1 }); }
    this.estado.set(e);
    this.abiertaDesde.set(e === 'abierta' ? Date.now() : null);
  }

  private leerConfig(): Config | null {
    try { const v = localStorage.getItem(LLAVE); return v ? (JSON.parse(v) as Config) : null; } catch { return null; }
  }
  private guardarConfig(): void {
    try { localStorage.setItem(LLAVE, JSON.stringify(this.config)); } catch { /* sin almacenamiento: se recalibra al conectar */ }
  }
}
