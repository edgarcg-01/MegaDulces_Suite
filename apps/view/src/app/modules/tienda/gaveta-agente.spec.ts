import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgenteCajaService, type EstadoAgente, type EstadoImpresoraAgente } from './agente-caja.service';
import { GavetaService } from './gaveta.service';

/**
 * `[PDV.AGT]` R1 — La gaveta por el programa de la caja: la misma calibración por ciclo que por puerto COM, sólo cambia
 * el transporte. Lo que se prueba es lo que podría romperse en silencio:
 *  1. el pulso de calibración cambia el sensor → queda conectada, con el nivel de «cerrada» bien leído;
 *  2. un cajón cuyo sensor NO cambia con el pulso no se finge conectado (control de 1);
 *  3. sin programa ni Web Serial, se dice por qué y no se conecta;
 *  4. al cobrar, el pulso sale por el programa.
 */
const ABRIR = [0x1b, 0x70, 0x00, 0x19, 0xfa];

class AgenteFalso {
  estadoAgente: EstadoAgente = 'listo';
  /** El byte de DLE EOT 1: bit 2 = nivel del pin 3. En este cajón, con el bit en 0 está cerrada. */
  byte = 0x12;
  /** Si el pulso mueve el sensor (un cajón sin sensor no lo mueve). */
  pulsoMueve = true;
  enviados: number[][] = [];
  estado = () => this.estadoAgente;
  emparejada = () => true;
  async detectar(): Promise<EstadoAgente> { return this.estadoAgente; }
  async leerEstado(): Promise<EstadoImpresoraAgente | null> {
    return this.estadoAgente === 'listo' ? { impresora: 'red falsa', conectada: true, responde: true, byte: this.byte, byteAt: Date.now() } : null;
  }
  async enviar(_id: string, b: Uint8Array): Promise<string | null> {
    this.enviados.push(Array.from(b));
    if (this.pulsoMueve && Array.from(b).join() === ABRIR.join()) this.byte = 0x16;
    return null;
  }
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('GavetaService por el programa de la caja', () => {
  let agente: AgenteFalso;
  let gaveta: GavetaService;

  beforeEach(() => {
    localStorage.clear();
    agente = new AgenteFalso();
    TestBed.configureTestingModule({ providers: [{ provide: AgenteCajaService, useValue: agente }] });
    gaveta = TestBed.inject(GavetaService);
  });
  afterEach(() => gaveta.ngOnDestroy());

  it('conecta calibrando: el pulso mueve el sensor, queda «abierta» y al cerrarla dice «cerrada»', async () => {
    expect(await gaveta.conectar()).toBeNull();
    expect(agente.enviados).toContainEqual(ABRIR);
    expect(gaveta.estado()).toBe('abierta');
    expect(JSON.parse(localStorage.getItem('md-caja-gaveta') ?? '{}')).toMatchObject({ transporte: 'agente', nivelCerrada: false });
    agente.byte = 0x12; // la cajera la cierra
    await espera(700);
    expect(gaveta.estado()).toBe('cerrada');
  }, 10_000);

  it('control: si el pulso no mueve el sensor, NO se finge cerrada: queda «sin sensor», lo dice y sigue abriendo al cobrar', async () => {
    // [PDV.SEG] G5 (Edgar, 2026-12-18): antes se cortaba la conexión y la caja dejaba de abrir la gaveta al cobrar.
    agente.pulsoMueve = false;
    const err = await gaveta.conectar();
    expect(err).toMatch(/no avisó al abrirse/);
    expect(gaveta.estado()).toBe('sin_sensor');
    expect(gaveta.estado()).not.toBe('cerrada');
    expect(gaveta.sensorCaido()).toBe('calibracion');
  }, 10_000);

  it('sin programa y sin Web Serial dice por qué, sin conectar', async () => {
    agente.estadoAgente = 'sin_programa';
    const err = await gaveta.conectar();
    expect(err).toMatch(/navegador no puede manejar la gaveta/);
    expect(gaveta.estado()).toBe('desconectada');
  });

  it('al cobrar en efectivo el pulso sale por el programa, con el pin calibrado', async () => {
    expect(await gaveta.conectar()).toBeNull();
    agente.byte = 0x12;
    await espera(700);
    agente.enviados = [];
    await gaveta.abrir('cobro_efectivo');
    expect(agente.enviados).toEqual([ABRIR]);
  }, 10_000);
});
