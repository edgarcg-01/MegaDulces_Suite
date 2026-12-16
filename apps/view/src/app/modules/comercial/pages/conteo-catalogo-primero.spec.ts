/**
 * ⭐ `[ICR.R5c]` (D42, Edgar 2026-12-16) — **No se empieza a contar sin el catálogo.**
 *
 * La regla (`conteo-catalogo-primero.ts`) se prueba sola; la CONEXIÓN con la pantalla se lee de la fuente, como
 * `conteo-niveles.pantalla.spec` (la pantalla arrastra `@zxing/browser` y Capacitor y no se monta). Cada candado de la
 * conexión tiene su NEGATIVA: la fuente rota a propósito truena.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pasoAlEmpezar, type AntesDeEmpezar } from './conteo-catalogo-primero';

const base: AntesDeEmpezar = { online: true, catalogoLocal: 0, estado: 'bajando', contarConSenal: false };
const paso = (o: Partial<AntesDeEmpezar>) => pasoAlEmpezar({ ...base, ...o });

describe('[ICR.R5c] la regla: qué sigue al tocar «Iniciar conteo»', () => {
  it('⭐ con el catálogo bajando se espera: el anaquel NO llega antes', () => {
    expect(paso({})).toBe('esperar');
    expect(paso({ catalogoLocal: null })).toBe('esperar');
  });

  it('con el catálogo listo se entra', () => {
    expect(paso({ estado: 'listo' })).toBe('entrar');
  });

  it('lo que ya está guardado en el teléfono sirve desde ya, aunque la descarga siga o falle', () => {
    expect(paso({ catalogoLocal: 812 })).toBe('entrar');
    expect(paso({ catalogoLocal: 812, estado: 'fallo' })).toBe('entrar');
    expect(paso({ catalogoLocal: 812, online: false, estado: 'sin_red' })).toBe('entrar');
  });

  it('⛔ con señal y la descarga fallida, la persona elige: reintentar o contar con señal', () => {
    expect(paso({ estado: 'fallo' })).toBe('elegir');
    expect(paso({ estado: 'fallo', contarConSenal: true })).toBe('entrar');
  });

  it('⛔ sin señal y sin catálogo no se empieza, diga lo que diga el estado (el de arranque es «listo»)', () => {
    expect(paso({ online: false, estado: 'sin_red' })).toBe('no_empezar');
    expect(paso({ online: false, estado: 'listo' })).toBe('no_empezar');
    expect(paso({ online: false, estado: 'fallo', contarConSenal: true })).toBe('no_empezar');
    expect(paso({ online: false, catalogoLocal: null })).toBe('no_empezar');
  });
});

// ── La conexión con la pantalla ──────────────────────────────────────────────────────────────────────────────────────
const RETORNO = String.fromCharCode(13);
const CONTEO = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8').split(RETORNO).join('');
const metodoDe = (fuente: string, desde: string, hasta: string): string => {
  const i = fuente.indexOf(desde);
  const j = fuente.indexOf(hasta, i + 1);
  return i >= 0 && j > i ? fuente.slice(i, j) : '';
};

function afirmarCatalogoPrimero(fuente: string) {
  const iniciar = metodoDe(fuente, '  startCount() {', '  /** `[ICR.R5c]` La jornada empezó');
  expect(iniciar, 'no se encontró startCount()').not.toBe('');
  // Al contestar el servidor se baja el catálogo y se decide con la regla; el anaquel NO se pide ahí.
  expect(iniciar, '«Iniciar» ya no espera el catálogo').toContain('this.esperandoCatalogo.set(true);');
  expect(iniciar, '«Iniciar» no baja el catálogo').toContain('this.prefetchCatalog();');
  expect(iniciar, '«Iniciar» no decide con la regla').toContain('this.avanzarAlEmpezar();');
  expect(iniciar, '⛔ el anaquel volvió a pedirse junto con la descarga').not.toContain('this.pedirRack();');
  expect(iniciar, '⛔ la jornada volvió a arrancar antes del catálogo').not.toContain('this.sessionActive.set(true);');
  expect(iniciar, 'sin señal y sin catálogo se empieza igual').toContain("if (this.pasoAlEmpezarAhora() === 'no_empezar') {");

  // Sólo se entra cuando la regla dice «entrar», y entrar es lo que antes hacía «Iniciar» (con su anaquel).
  const avanzar = metodoDe(fuente, '  private avanzarAlEmpezar() {', '  /** `[ICR.R5c]` «Contar con señal»');
  expect(avanzar, 'no se encontró avanzarAlEmpezar()').not.toBe('');
  expect(avanzar, 'se entra mientras el catálogo sigue bajando').toContain("if (paso === 'esperar') return;");
  expect(avanzar, 'una descarga fallida entra sin preguntar').toContain("if (paso === 'elegir') { this.starting.set(false); return; }");
  expect(avanzar.indexOf('this.entrarAContar();'), 'no se entra nunca').toBeGreaterThan(avanzar.indexOf("if (paso === 'elegir')"));
  const entrar = metodoDe(fuente, '  private entrarAContar() {', '\n  }\n');
  expect(entrar, 'entrar no arranca la jornada').toContain('this.sessionActive.set(true);');
  expect(entrar, 'entrar no pide el anaquel').toContain('this.pedirRack();');

  // Cada cambio de la descarga se vuelve a decidir: sin esto, «Iniciar» se queda cargando para siempre.
  const efecto = metodoDe(fuente, '  private readonly alCambiarElCatalogo = effect(() => {', '  });');
  expect(efecto, 'nadie vuelve a decidir cuando el catálogo termina de bajar').toContain('this.catalogoEstado();');
  expect(efecto).toContain('if (esperando) untracked(() => this.avanzarAlEmpezar());');

  // La salida de una descarga fallida, en la pantalla.
  expect(fuente, 'no hay «Contar con señal»').toContain('(click)="contarConSenalAhora()"');
}

describe('[ICR.R5c] la conexión: «Iniciar conteo» baja primero el catálogo (D42)', () => {
  it('la pantalla real', () => afirmarCatalogoPrimero(CONTEO));

  it('NEGATIVA — si «Iniciar» vuelve a pedir el anaquel junto con la descarga, truena', () => {
    const mutante = CONTEO.replace('          this.avanzarAlEmpezar();\n        },', '          this.avanzarAlEmpezar();\n          this.pedirRack();\n        },');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCatalogoPrimero(mutante)).toThrow();
  });

  it('NEGATIVA — si se entra aunque el catálogo siga bajando, truena', () => {
    const mutante = CONTEO.replace("    if (paso === 'esperar') return;\n", '');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCatalogoPrimero(mutante)).toThrow();
  });

  it('NEGATIVA — si nadie vuelve a decidir al terminar la descarga, truena', () => {
    const mutante = CONTEO.replace('    this.catalogoEstado();\n    this.catalogoLocal();', '    this.catalogoLocal();');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCatalogoPrimero(mutante)).toThrow();
  });

  it('NEGATIVA — si desaparece «Contar con señal», truena', () => {
    const mutante = CONTEO.split('(click)="contarConSenalAhora()"').join('(click)="reintentarCatalogo()"');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCatalogoPrimero(mutante)).toThrow();
  });
});
