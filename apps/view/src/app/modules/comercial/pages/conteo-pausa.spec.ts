/**
 * `[ICR.13+13.O6.C3]` La pausa del alto temprano en el teléfono del contador: terminada la pausa, la persona puede
 * seguir contando sin salir y volver a entrar.
 *
 * La pantalla arrastra `@zxing/browser` y Capacitor y no se monta en una prueba: las decisiones se prueban aparte
 * (`conteo-pausa.ts`) y la CONEXIÓN se lee de la fuente, como `conteo-niveles.pantalla.spec`. Cada candado tiene su
 * prueba NEGATIVA: se rompe la fuente a propósito y la afirmación truena.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ESPERA_DEL_CORTE_MS, ESPERA_MAXIMA_MS, ESPERA_MINIMA_MS, ESPERA_SIN_HORA_MS, MARGEN_MS, esperaDeLaPausa, esperaDelCorte, horaDeLaPausa } from './conteo-pausa';

const AHORA = Date.parse('2026-12-08T16:20:00.000Z');
const en = (ms: number) => ({ hasta: new Date(AHORA + ms).toISOString() });

describe('[ICR.13+13.O6.C3] cuándo vuelve a pedir anaquel el teléfono', () => {
  it('sin pausa no se arma nada', () => {
    expect(esperaDeLaPausa(null, AHORA)).toBeNull();
    expect(esperaDeLaPausa(undefined, AHORA)).toBeNull();
  });

  it('⭐ pide al terminar la pausa, con un respiro para no encontrarla todavía puesta', () => {
    expect(esperaDeLaPausa(en(90_000), AHORA)).toBe(90_000 + MARGEN_MS);
  });

  it('⛔ nunca antes de 20 segundos: un teléfono con el reloj adelantado no pide en ráfaga', () => {
    // Para este teléfono la pausa «ya terminó hace 3 minutos», y el servidor la sigue contestando.
    expect(esperaDeLaPausa(en(-180_000), AHORA)).toBe(ESPERA_MINIMA_MS);
    expect(esperaDeLaPausa(en(1_000), AHORA)).toBe(ESPERA_MINIMA_MS);
  });

  it('⛔ ni más tarde que 5 minutos: un reloj atrasado no deja a nadie esperando de más, y se entera si la pausa se levantó antes', () => {
    expect(esperaDeLaPausa(en(15 * 60_000), AHORA)).toBe(ESPERA_MAXIMA_MS);
    expect(esperaDeLaPausa(en(3 * 3_600_000), AHORA)).toBe(ESPERA_MAXIMA_MS);
  });

  it('una pausa sin hora legible sigue siendo una pausa: se pregunta otra vez en un minuto', () => {
    expect(esperaDeLaPausa({ hasta: '' }, AHORA)).toBe(ESPERA_SIN_HORA_MS);
    expect(esperaDeLaPausa({ hasta: 'no es una fecha' }, AHORA)).toBe(ESPERA_SIN_HORA_MS);
  });

  it('CONTROL: los límites están en orden (mínimo < sin hora < máximo)', () => {
    expect(ESPERA_MINIMA_MS).toBeLessThan(ESPERA_SIN_HORA_MS);
    expect(ESPERA_SIN_HORA_MS).toBeLessThan(ESPERA_MAXIMA_MS);
  });
});

describe('[ICR.13+13.O6.C3] la hora que se le dice a la persona', () => {
  it('en hora de México, no en la del teléfono ni en UTC', () => {
    // 16:35 UTC del 8 de diciembre son las 10:35 en La Piedad.
    expect(horaDeLaPausa({ hasta: '2026-12-08T16:35:00.000Z' })).toBe('10:35');
  });

  it('⛔ sin hora legible no se inventa una', () => {
    expect(horaDeLaPausa(null)).toBeNull();
    expect(horaDeLaPausa({ hasta: '' })).toBeNull();
    expect(horaDeLaPausa({ hasta: 'mañana' })).toBeNull();
  });
});

// ── La conexión con la pantalla ──────────────────────────────────────────────────────────────────────────────────────
const RETORNO = String.fromCharCode(13);
const leer = (ruta: string): string => readFileSync(join(__dirname, ruta), 'utf8').split(RETORNO).join('');
const CONTEO = leer('comercial-inventory-count.component.ts');
const SERVICIO = leer('../comercial.service.ts');
const metodoDe = (fuente: string, desde: string, hasta: string): string => {
  const i = fuente.indexOf(desde);
  const j = fuente.indexOf(hasta, i + 1);
  return i >= 0 && j > i ? fuente.slice(i, j) : '';
};

/** Lo que tiene que seguir conectado para que la pausa no sea un callejón sin salida. */
function afirmarPausaConectada(fuente: string, servicio: string) {
  // El contrato de la pantalla conoce lo que el servidor manda.
  const tipo = metodoDe(servicio, 'export interface TomarSiguienteRackRespuesta {', 'export interface CerrarRackRespuesta {');
  expect(tipo, 'no se encontró TomarSiguienteRackRespuesta').not.toBe('');
  expect(tipo, 'el tipo no conoce el estado «pausado»').toContain("| 'pausado'");
  expect(tipo, 'el tipo no trae la pausa').toContain('pausa?: { hasta: string; motivo: string | null };');

  // La respuesta de la cola: con anaquel se quita la pausa; sin anaquel se guarda si es una pausa.
  const aplicar = metodoDe(fuente, '  private aplicarRespuestaDeLaCola(', '   * ⭐⭐ `[ICR.UI.8]` El anaquel que la cola acaba de entregar');
  expect(aplicar, 'no se encontró aplicarRespuestaDeLaCola()').not.toBe('');
  expect(aplicar, 'un anaquel entregado no quita la pausa').toContain('this.ponerPausa(null);');
  expect(aplicar, 'la pausa que manda la cola no se guarda').toContain("this.ponerPausa(r.estado === 'pausado' ? r.pausa ?? { hasta: '', motivo: null } : null);");

  // Armar la vuelta a pedir: con la decisión probada, y pidiendo sólo si sigue en pausa y sin anaquel.
  const poner = metodoDe(fuente, '  private ponerPausa(', '  /** Racks ocupados a los que me puedo unir');
  expect(poner, 'no se encontró ponerPausa()').not.toBe('');
  expect(poner, 'la espera no sale de la decisión probada').toContain('esperaDeLaPausa(p, Date.now())');
  expect(poner, 'el temporizador anterior no se cancela (pedirían dos a la vez)').toContain('clearTimeout(this.pausaTimer)');
  expect(poner, 'al terminar la pausa no se pide anaquel').toContain('if (this.pausa() && !this.rackActual() && !this.pidiendoRack() && this.sessionActive()) this.pedirRack();');
  expect(fuente, 'el temporizador no se suelta al salir de la pantalla').toContain('this.destroyRef.onDestroy(() => { if (this.pausaTimer) clearTimeout(this.pausaTimer); })');

  // La pantalla: el botón existe en pausa aunque la red no haya fallado, y dice a qué hora se reanuda.
  expect(fuente, 'en pausa no hay botón para pedir anaquel').toContain('} @else if (pausa() || esperaElCorte()) {');
  expect(fuente, 'el botón de la pausa no pide anaquel').toContain('(click)="reintentarPedirRack()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Pedir anaquel</span>');
  expect(fuente, 'no se dice a qué hora se reanuda').toContain('El reparto se reanuda a las {{ h }}.');
}

describe('[ICR.13+13.O6.C3] la pausa está conectada en la pantalla del contador', () => {
  it('⭐ el contrato, la respuesta de la cola, el temporizador y el botón', () => {
    afirmarPausaConectada(CONTEO, SERVICIO);
  });

  it.each([
    ['el tipo deja de conocer «pausado»', (f: string, s: string) => [f, s.replace("| 'recontador' | 'pausado'", "| 'recontador'")]],
    ['la pausa de la cola no se guarda', (f: string, s: string) => [f.replace("this.ponerPausa(r.estado === 'pausado' ? r.pausa ?? { hasta: '', motivo: null } : null);", ''), s]],
    ['un anaquel entregado no quita la pausa', (f: string, s: string) => [f.replace('      this.ponerPausa(null);', ''), s]],
    ['al terminar la pausa no se pide', (f: string, s: string) => [f.replace('&& this.sessionActive()) this.pedirRack();', '&& this.sessionActive()) void 0;'), s]],
    ['el temporizador anterior no se cancela', (f: string, s: string) => [f.replace('if (this.pausaTimer) { clearTimeout(this.pausaTimer); this.pausaTimer = null; }', ''), s]],
    ['se quita el botón de la pausa', (f: string, s: string) => [f.replace('} @else if (pausa() || esperaElCorte()) {', '} @else if (false) {'), s]],
    ['el botón de la pausa no hace nada', (f: string, s: string) => [f.replace('(click)="reintentarPedirRack()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Pedir anaquel</span>', '><span class="p-button-label">Pedir anaquel</span>'), s]],
  ] as [string, (f: string, s: string) => string[]][])('⛔ NEGATIVA: si %s, el candado truena', (_nombre, romper) => {
    const [f, s] = romper(CONTEO, SERVICIO);
    // La rotura se aplicó de verdad (si el texto no estaba, esta negativa no mediría nada).
    expect(f + s).not.toBe(CONTEO + SERVICIO);
    expect(() => afirmarPausaConectada(f, s)).toThrow();
  });
});

// ── [ICR.PB.4] Quien espera el corte del preconteo ──────────────────────────────────────────────────────────────────────
describe('[ICR.PB.4] quien no tiene la bodega reservada espera el corte, y el teléfono vuelve a pedir solo', () => {
  it('sólo la respuesta «preconteo» espera el corte, y vuelve a pedir cada minuto', () => {
    expect(esperaDelCorte('preconteo')).toBe(ESPERA_DEL_CORTE_MS);
    expect(ESPERA_DEL_CORTE_MS).toBe(60_000);
    for (const otro of ['pausado', 'sin_libres', 'terminado', 'asignado', null, undefined]) expect(esperaDelCorte(otro)).toBeNull();
  });
});

/** Lo que tiene que seguir conectado para que quien espera el corte no se quede con el aviso del preconteo. */
function afirmarCorteConectado(fuente: string, servicio: string) {
  const tipo = metodoDe(servicio, 'export interface TomarSiguienteRackRespuesta {', 'export interface CerrarRackRespuesta {');
  expect(tipo, 'el tipo no conoce el estado «preconteo»').toContain("| 'preconteo';");
  const aplicar = metodoDe(fuente, '  private aplicarRespuestaDeLaCola(', '   * ⭐⭐ `[ICR.UI.8]` El anaquel que la cola acaba de entregar');
  expect(aplicar, 'la respuesta de la cola no arma la espera del corte').toContain('this.esperarElCorte(r.estado);');
  expect(aplicar, 'un anaquel entregado no quita la espera del corte').toContain('this.esperarElCorte(null);');
  const esperar = metodoDe(fuente, '  private esperarElCorte(', '  /** Racks ocupados a los que me puedo unir');
  expect(esperar, 'la espera no sale de la decisión probada').toContain('esperaDelCorte(estado)');
  expect(esperar, 'el temporizador anterior no se cancela').toContain('if (this.corteTimer) { clearTimeout(this.corteTimer); this.corteTimer = null; }');
  expect(esperar, 'al cumplirse la espera no se pide anaquel').toContain('if (this.esperaElCorte() && !this.rackActual() && !this.pidiendoRack() && this.sessionActive()) this.pedirRack();');
  expect(fuente, 'el temporizador no se suelta al salir').toContain('this.destroyRef.onDestroy(() => { if (this.corteTimer) clearTimeout(this.corteTimer); })');
  expect(fuente, 'esperando el corte no hay «Pedir anaquel»').toContain('} @else if (pausa() || esperaElCorte()) {');
}

describe('[ICR.PB.4] la espera del corte está conectada en la pantalla del contador', () => {
  it('⭐ el contrato, la respuesta de la cola, el temporizador y el botón', () => {
    afirmarCorteConectado(CONTEO, SERVICIO);
  });
  it.each([
    ['el tipo deja de conocer «preconteo»', (f: string, s: string) => [f, s.replace("| 'pausado' | 'preconteo';", "| 'pausado';")]],
    ['la respuesta de la cola no arma la espera', (f: string, s: string) => [f.replace('    this.esperarElCorte(r.estado);', ''), s]],
    ['al cumplirse la espera no se pide', (f: string, s: string) => [f.replace('if (this.esperaElCorte() && !this.rackActual() && !this.pidiendoRack() && this.sessionActive()) this.pedirRack();', 'void 0;'), s]],
    ['se quita el botón esperando el corte', (f: string, s: string) => [f.replace('} @else if (pausa() || esperaElCorte()) {', '} @else if (pausa()) {'), s]],
  ] as [string, (f: string, s: string) => string[]][])('⛔ NEGATIVA: si %s, el candado truena', (_nombre, romper) => {
    const [f, s] = romper(CONTEO, SERVICIO);
    expect(f + s).not.toBe(CONTEO + SERVICIO);
    expect(() => afirmarCorteConectado(f, s)).toThrow();
  });
});
