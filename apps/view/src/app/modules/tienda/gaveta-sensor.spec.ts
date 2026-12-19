import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgenteCajaService, type EstadoAgente, type EstadoImpresoraAgente } from './agente-caja.service';
import { FALLAS_PARA_SENSOR_CAIDO, sensorTrasOrden } from './caja-motor';
import { GavetaService } from './gaveta.service';

/**
 * `[PDV.SEG]` G1/G2/G5 (Edgar, 2026-12-18) — Un sensor de gaveta que deja de avisar no puede pasar en silencio.
 * Caso medido: el 18-dic el pulso abría la gaveta pero el byte de la Star seguía en 0x16; la caja cortaba la
 * conexión (dejaba de abrir al cobrar) y nadie veía por qué. Lo que se prueba:
 *  1. dos aperturas seguidas que la caja manda y el sensor no ve → «sensor caído», fijo; una que sí ve lo limpia;
 *  2. sin sensor desde la calibración, la caja sigue mandando el pulso al cobrar.
 */
const ABRIR = [0x1b, 0x70, 0x00, 0x19, 0xfa];

class AgenteFalso {
  estadoAgente: EstadoAgente = 'listo';
  byte = 0x12;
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
/** La ventana de la orden (3 s) más el margen con que la caja revisa (0.5 s), y un poco de aire. */
const TRAS_REVISION = 3_800;

describe('sensorTrasOrden (G1)', () => {
  it('cuenta las aperturas sin confirmar seguidas y avisa al llegar a dos', () => {
    expect(FALLAS_PARA_SENSOR_CAIDO).toBe(2);
    expect(sensorTrasOrden(0, false)).toEqual({ fallos: 1, caido: false });
    expect(sensorTrasOrden(1, false)).toEqual({ fallos: 2, caido: true });
    expect(sensorTrasOrden(5, false)).toEqual({ fallos: 6, caido: true });
  });
  it('control: una apertura confirmada borra la cuenta', () => {
    expect(sensorTrasOrden(1, true)).toEqual({ fallos: 0, caido: false });
    expect(sensorTrasOrden(7, true)).toEqual({ fallos: 0, caido: false });
  });
});

describe('GavetaService: el sensor que deja de avisar', () => {
  let agente: AgenteFalso;
  let gaveta: GavetaService;

  beforeEach(() => {
    localStorage.clear();
    agente = new AgenteFalso();
    TestBed.configureTestingModule({ providers: [{ provide: AgenteCajaService, useValue: agente }] });
    gaveta = TestBed.inject(GavetaService);
  });
  afterEach(() => gaveta.ngOnDestroy());

  it('G1: dos cobros cuyo pulso el sensor no ve → «sensor caído»; uno que sí ve lo limpia', async () => {
    expect(await gaveta.conectar()).toBeNull();
    agente.byte = 0x12; // la cajera la cierra
    await espera(700);
    expect(gaveta.estado()).toBe('cerrada');
    expect(gaveta.sensorCaido()).toBeNull();

    agente.pulsoMueve = false; // se aflojó el cable del sensor: la gaveta abre, el byte no cambia
    await gaveta.abrir('cobro_efectivo');
    await espera(TRAS_REVISION);
    expect(gaveta.sensorCaido()).toBeNull(); // una sola puede ser una gaveta trabada: todavía no se acusa

    await gaveta.abrir('cobro_efectivo');
    await espera(TRAS_REVISION);
    expect(gaveta.sensorCaido()).toBe('no_confirma');
    expect(agente.enviados.filter((e) => e.join() === ABRIR.join())).toHaveLength(3); // calibración + 2 cobros: siguió abriendo

    agente.pulsoMueve = true; // se arregló el cable
    await gaveta.abrir('cobro_efectivo');
    await espera(TRAS_REVISION);
    expect(gaveta.estado()).toBe('abierta');
    expect(gaveta.sensorCaido()).toBeNull();
  }, 20_000);

  it('G5: conectada «sin sensor», el cobro en efectivo sigue mandando el pulso', async () => {
    agente.pulsoMueve = false;
    expect(await gaveta.conectar()).toMatch(/no avisó al abrirse/);
    expect(gaveta.sensorCaido()).toBe('calibracion');
    agente.enviados = [];
    await gaveta.abrir('cobro_efectivo');
    expect(agente.enviados).toEqual([ABRIR]);
    await espera(700);
    expect(gaveta.estado()).toBe('sin_sensor'); // el byte no se lee como «cerrada» ni «abierta»
  }, 10_000);

  it('G5: lo guardado recuerda que no hay sensor, y la caja lo dice al volver a abrir la pantalla', () => {
    localStorage.setItem('md-caja-gaveta', JSON.stringify({ nivelCerrada: true, baud: 0, pin: 0, transporte: 'agente', sensor: false }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: AgenteCajaService, useValue: agente }] });
    const otra = TestBed.inject(GavetaService);
    expect(otra.sensorCaido()).toBe('calibracion');
    otra.ngOnDestroy();
  });
});
