import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgenteCajaService, type EstadoAgente, type EstadoImpresoraAgente } from './agente-caja.service';
import { GavetaService } from './gaveta.service';

/**
 * `[PDV.SEG]` G6 — Situaciones de riesgo y falla de la gaveta (Edgar, 2026-12-18: «necesitamos mucho control en la
 * gaveta; generar situaciones de riesgo y fallo para poder resolverlas»). Cada caso provoca una falla con una impresora
 * simulada y mide lo que hace HOY el servicio de la gaveta. Corre en local, sin red ni impresora.
 *
 * Convención (la de `caja-adversarial.spec.ts`): una prueba «HALLAZGO» describe un hueco y PASA mientras siga abierto;
 * al cerrarlo se pone en rojo y se cambia por la prueba del comportamiento nuevo. Una «control» es lo que ya está bien.
 *
 * El byte es la respuesta a DLE EOT 1 de la Star: bit 2 (0x04) es el sensor. En este cajón, 0x12 = cerrada, 0x16 = abierta.
 */
const ABRIR = [0x1b, 0x70, 0x00, 0x19, 0xfa];
const CERRADA = 0x12;
const ABIERTA = 0x16;

class ImpresoraSimulada {
  estadoAgente: EstadoAgente = 'listo';
  /** Lo que lee el sensor ahora. */
  byte = CERRADA;
  /** El pulso mueve el cajón (falso = cable del sensor suelto o cajón trabado). */
  pulsoMueve = true;
  /** La impresora contesta la consulta de estado (falso = apagada o sin cable de red). */
  contesta = true;
  /** El programa de la caja corre (falso = se cerró o se cayó). */
  programa = true;
  /** Lo que devuelve /v1/enviar (null = salió bien). */
  errorAlEnviar: string | null = null;
  enviados: number[][] = [];
  estado = () => this.estadoAgente;
  emparejada = () => true;
  async detectar(): Promise<EstadoAgente> { return this.estadoAgente; }
  async leerEstado(): Promise<EstadoImpresoraAgente | null> {
    if (!this.programa) return null;
    return { impresora: 'red simulada', conectada: this.contesta, responde: this.contesta, byte: this.contesta ? this.byte : null, byteAt: this.contesta ? Date.now() : null };
  }
  async enviar(_id: string, b: Uint8Array): Promise<string | null> {
    if (!this.programa) return 'El programa de la caja no contestó.';
    if (this.errorAlEnviar) return this.errorAlEnviar;
    this.enviados.push(Array.from(b));
    if (this.pulsoMueve && Array.from(b).join() === ABRIR.join()) this.byte = ABIERTA;
    return null;
  }
  pulsos(): number { return this.enviados.filter((e) => e.join() === ABRIR.join()).length; }
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Lo que tarda la caja en notar algo: la consulta va cada 300 ms y el silencio se declara a los 1.5 s. */
const NOTAR = 700;
const SILENCIO = 2_000;
const TRAS_REVISION = 3_800;

describe('Gaveta: situaciones de riesgo y falla (G6)', () => {
  let imp: ImpresoraSimulada;
  let gaveta: GavetaService;

  beforeEach(async () => {
    localStorage.clear();
    imp = new ImpresoraSimulada();
    TestBed.configureTestingModule({ providers: [{ provide: AgenteCajaService, useValue: imp }] });
    gaveta = TestBed.inject(GavetaService);
  });
  afterEach(() => gaveta.ngOnDestroy());

  /** Conectada y calibrada, con la gaveta cerrada: el punto de partida de casi todos los casos. */
  async function enTurno(): Promise<void> {
    expect(await gaveta.conectar()).toBeNull();
    imp.byte = CERRADA;
    await espera(NOTAR);
    expect(gaveta.estado()).toBe('cerrada');
  }

  // ── Lo que ya está bien ────────────────────────────────────────────────────────────────────────────────────────────
  it('control R1: abrirla con la llave o a mano, sin orden de la caja, queda como apertura «sin_orden»', async () => {
    await enTurno();
    imp.byte = ABIERTA;
    await espera(NOTAR);
    expect(gaveta.estado()).toBe('abierta');
    expect(gaveta.apertura()?.motivo).toBe('sin_orden');
  }, 10_000);

  it('control R2: el cobro en efectivo la abre y la apertura queda con su motivo', async () => {
    await enTurno();
    await gaveta.abrir('cobro_efectivo');
    await espera(NOTAR);
    expect(gaveta.estado()).toBe('abierta');
    expect(gaveta.apertura()?.motivo).toBe('cobro_efectivo');
  }, 10_000);

  it('control R3: si la impresora deja de contestar, la caja lo dice («sin_sensor») y al volver se recupera sola', async () => {
    await enTurno();
    imp.contesta = false;
    await espera(SILENCIO);
    expect(gaveta.estado()).toBe('sin_sensor');
    imp.contesta = true;
    await espera(NOTAR);
    expect(gaveta.estado()).toBe('cerrada');
  }, 10_000);

  it('control R4: si el programa de la caja se cae, igual; al volver a correr se recupera sin reconectar', async () => {
    await enTurno();
    imp.programa = false;
    await espera(SILENCIO);
    expect(gaveta.estado()).toBe('sin_sensor');
    imp.programa = true;
    await espera(NOTAR);
    expect(gaveta.estado()).toBe('cerrada');
  }, 10_000);

  // ── Arreglados (Edgar, 2026-12-18: «arregla R5, R6 y R9, y haz G3») ─────────────────────────────────────────────────
  it('R5: si la orden de abrir no llega a la impresora, abrir() lo devuelve para que la caja lo diga', async () => {
    await enTurno();
    imp.errorAlEnviar = 'La impresora no contestó. Revisa que esté prendida y con su cable de red.';
    expect(await gaveta.abrir('cobro_efectivo')).toMatch(/no contestó/);
    expect(imp.pulsos()).toBe(1); // sólo el de la calibración
    // La orden fallida no queda vigente: abrirla con la llave en esos segundos es «sin_orden», no un cobro.
    imp.byte = ABIERTA;
    await espera(NOTAR);
    expect(gaveta.apertura()?.motivo).toBe('sin_orden');
  }, 10_000);

  it('control R5: si la orden sí llega, abrir() no devuelve nada', async () => {
    await enTurno();
    expect(await gaveta.abrir('cobro_efectivo')).toBeNull();
  }, 10_000);

  it('R6: dos órdenes que no llegaron NO se leen como «sensor sin cable»', async () => {
    await enTurno();
    imp.errorAlEnviar = 'La impresora no contestó.';
    await gaveta.abrir('cobro_efectivo');
    await espera(TRAS_REVISION);
    await gaveta.abrir('cobro_efectivo');
    await espera(TRAS_REVISION);
    expect(gaveta.sensorCaido()).toBeNull();
  }, 15_000);

  it('R6: al conectar, si la orden de abrir no llega, se dice eso y no «sin sensor»', async () => {
    imp.errorAlEnviar = 'La impresora no contestó.';
    expect(await gaveta.conectar()).toMatch(/No se pudo abrir la gaveta para conectarla/);
    expect(gaveta.estado()).toBe('desconectada');
    expect(gaveta.sensorCaido()).toBeNull();
  }, 10_000);

  it('R9: un sensor en corto que se queda en «abierta»: la cajera dice que está cerrada, se cobra sin sensor y queda «declarado»', async () => {
    await enTurno();
    imp.byte = ABIERTA; // corto o cable invertido: la Star dice «abierta» para siempre
    await espera(SILENCIO);
    expect(gaveta.estado()).toBe('abierta');
    gaveta.declararCerrada();
    expect(gaveta.estado()).toBe('sin_sensor'); // ya no bloquea el cobro (bloqueoPorGaveta sólo frena con «abierta»)
    expect(gaveta.sensorCaido()).toBe('declarado');
    expect(JSON.parse(localStorage.getItem('md-caja-gaveta') ?? '{}')).toMatchObject({ sensor: false });
    await espera(NOTAR);
    expect(gaveta.estado()).toBe('sin_sensor'); // el byte «abierta» ya no se cree
    imp.enviados = [];
    expect(await gaveta.abrir('cobro_efectivo')).toBeNull();
    expect(imp.pulsos()).toBe(1); // y la sigue abriendo al cobrar
  }, 10_000);

  it('control R9: declarar cerrada sólo vale con la gaveta «abierta»', async () => {
    await enTurno();
    gaveta.declararCerrada();
    expect(gaveta.estado()).toBe('cerrada');
    expect(gaveta.sensorCaido()).toBeNull();
  }, 10_000);

  // ── Huecos que siguen abiertos ─────────────────────────────────────────────────────────────────────────────────────
  it('HALLAZGO R7 (robo): con el sensor desconectado a medio turno y sin cobros en efectivo, abrirla con la llave no deja rastro', async () => {
    await enTurno();
    const n0 = gaveta.apertura()?.n; // la calibración ya es la apertura nº 1
    imp.pulsoMueve = false; // se desconectó el cable del sensor: la Star sigue diciendo «cerrada»
    // La cajera abre con la llave (el sensor no lo ve) y la vuelve a cerrar; no hubo ningún cobro en efectivo.
    await espera(SILENCIO);
    expect(gaveta.estado()).toBe('cerrada');
    expect(gaveta.apertura()?.n).toBe(n0);
    // G1 lo descubre tras dos cobros en efectivo y G3 lo anota; sin cobros, nunca. Con la Star no se distingue un sensor
    // desconectado de una gaveta cerrada: lo cierra la prueba del sensor al abrir y cerrar el turno (G4), no el software.
    expect(gaveta.sensorCaido()).toBeNull();
  }, 10_000);

  // R8 (robo) se cerró con G3: «sensor caído» va al libro como `gaveta_sensor` y la encargada lo ve en las excepciones
  // (pos-excepciones-sensor.it.spec.ts y caja-libro/sensor-gaveta-acto.spec.ts).

  it('control R10: abrirla y cerrarla tres veces sin orden deja tres aperturas «sin_orden»: ninguna se junta con otra', async () => {
    await enTurno();
    const n0 = gaveta.apertura()?.n ?? 0;
    for (let i = 0; i < 3; i++) {
      imp.byte = ABIERTA; await espera(NOTAR);
      imp.byte = CERRADA; await espera(NOTAR);
    }
    expect((gaveta.apertura()?.n ?? 0) - n0).toBe(3);
    expect(gaveta.apertura()?.motivo).toBe('sin_orden');
  }, 15_000);
});
