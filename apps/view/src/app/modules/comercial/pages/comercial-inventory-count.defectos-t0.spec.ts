import { readFileSync } from 'node:fs';
import { posicionDe, tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { rotulosDeUnidad, type EstadoDeLaUnidad, type RotuloDeUnidad } from './conteo-rotulo-de-unidad';
import { avancePublicado, SIN_DATO, type AvanceDelContador, type AvancePublicado } from './conteo-avance-publicado';
import { faseDeLaCaptura, FRESCURA_DE_LA_FASE_MS, type FuentesDeLaFase } from './conteo-fase';

/**
 * `[ICR.T0]` — defectos vivos de la **pantalla del contador** (anexo de brecha del 2026-12-01:
 * V1 rótulo de unidad, V2 avance 0/0, y la fase inventada). La cola offline (V13) se prueba en
 * `core/services/inventory-offline.service.spec.ts`.
 *
 * ## Cómo están hechas las pruebas negativas
 *
 * Cada regla tiene UNA función de aserciones (`afirmar…`). Se corre contra la regla real (debe
 * pasar) y contra la regla VIEJA o una copia mutada del fuente (debe TRONAR). Así la negativa
 * ejerce las mismas aserciones que la positiva: si alguien afloja una aserción hasta que la regla
 * vieja también pase, la negativa se pone roja.
 *
 * Lo que se lee del fuente afirma que la regla sigue CONECTADA a la plantilla, no que «se ve»: la
 * pantalla arrastra `@zxing/browser` y Capacitor y no se monta. Lo visual queda sin validación.
 */

const RETORNO = String.fromCharCode(13);
const CONTEO = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8')
  .split(RETORNO).join('');

const plantillaDe = (fuente: string): string => {
  const desde = fuente.indexOf('template: ');
  const hasta = fuente.indexOf('  styles: [');
  const t = desde >= 0 && hasta > desde ? fuente.slice(desde, hasta) : '';
  return t.replace(/<!--[\s\S]*?-->/g, ''); // lo que de verdad se compila
};
const metodoDe = (fuente: string, desde: string, hasta: string): string => {
  const i = fuente.indexOf(desde);
  const j = fuente.indexOf(hasta, i + 1);
  return i >= 0 && j > i ? fuente.slice(i, j) : '';
};

// ───────────────── V1 · «sin unidad» sólo cuando de verdad no hay unidad ─────────────────

type ReglaDeRotulos = (e: EstadoDeLaUnidad) => Pick<RotuloDeUnidad, 'clave'>[];

function afirmarReglaDeRotulos(regla: ReglaDeRotulos) {
  const claves = (e: EstadoDeLaUnidad) => regla(e).map((r) => r.clave);
  // Con unidad y equivalencia conocida: nada.
  expect(claves({ unidad: 'PZA', sinEquivalencia: false, confirmadaPorElServidor: true })).toEqual([]);
  // El servidor contestó y no trae unidad: «sin unidad».
  expect(claves({ unidad: null, sinEquivalencia: false, confirmadaPorElServidor: true })).toEqual(['sin-unidad']);
  // Salió del catálogo descargado (sin red O con la consulta caída): no se afirma que falte.
  expect(claves({ unidad: null, sinEquivalencia: false, confirmadaPorElServidor: false })).toEqual(['sin-confirmar']);
  // Unidad sin factor conocido.
  expect(claves({ unidad: 'CJA', sinEquivalencia: true, confirmadaPorElServidor: true })).toEqual(['falta-equivalencia']);
}

function afirmarPlantillaDeRotulos(fuente: string) {
  const p = plantillaDe(fuente);
  expect(p.length, 'no se encontró la plantilla').toBeGreaterThan(2000);
  expect(p, 'volvió una rama @if (false)').not.toMatch(/@if\s*\(\s*false\s*\)/);
  expect(p).toContain('@for (r of rotulosDeUnidad(); track r.clave) {');
  expect(p, '«sin unidad» volvió escrito a mano').not.toContain('> sin unidad');
  // El aviso de abajo decide por DE DÓNDE salió el producto, no por la señal.
  expect(p).toContain('@if (!unidadConfirmada()) {');
  expect(fuente).toContain('return decidirRotulosDeUnidad({ unidad, sinEquivalencia, confirmadaPorElServidor });');
}

/** `resolveCode()` limpia la unidad anterior y sólo el servidor la confirma. */
function afirmarProcedenciaDeLaUnidad(fuente: string) {
  const m = metodoDe(fuente, 'private resolveCode()', 'elegirProducto(c: CandidatoDeBusqueda)');
  expect(m, 'no se encontró resolveCode()').not.toBe('');
  const inicio = tramoDe(m, 0, 'this.svc.resolveInventoryProduct(');
  expect(inicio, 'la unidad del producto anterior se queda pegada').toContain('this.unidad.set(null);');
  expect(inicio).toContain('this.unidadConfirmada.set(false);');
  const ok = tramoDe(m, 'next: (p) => {', 'error: async');
  expect(ok).toContain('this.unidadConfirmada.set(true);');
  const local = tramoDe(m, 'const c = await this.offline.resolveLocal(');
  expect(tramoDe(local, 0, 'return;'), 'lo del catálogo local se da por confirmado')
    .toContain('this.unidadConfirmada.set(false);');
  expect(fuente, 'la decisión volvió a mirar la señal').not.toMatch(/rotulosDeUnidad[\s\S]{0,200}offline\.online\(\)/);
}

describe('[ICR.T0] V1 — el rótulo de unidad dice lo que muestra (Estándar 1.1)', () => {
  it('la regla real cumple los cuatro casos', () => {
    afirmarReglaDeRotulos(rotulosDeUnidad);
  });

  it('la aria de «falta equivalencia» no nombra el valor interno de «Otra unidad…»', () => {
    const r = rotulosDeUnidad({ unidad: '__otra__', sinEquivalencia: true, confirmadaPorElServidor: true });
    expect(r[0].aria).not.toContain('__otra__');
  });

  it('una unidad en blanco cuenta como sin unidad', () => {
    expect(rotulosDeUnidad({ unidad: '  ', sinEquivalencia: false, confirmadaPorElServidor: true })[0]?.clave).toBe('sin-unidad');
  });

  it('NEGATIVA — la regla del commit 653273696 (siempre «sin unidad») no pasa las mismas aserciones', () => {
    expect(() => afirmarReglaDeRotulos(() => [{ clave: 'sin-unidad' }])).toThrow();
  });

  it('NEGATIVA — decidir por la señal (la primera versión de este arreglo) tampoco pasa', () => {
    // Con red y la consulta caída, el producto sale del catálogo local: esa regla decía «sin unidad».
    const porLaSenal: ReglaDeRotulos = (e) =>
      e.unidad ? (e.sinEquivalencia ? [{ clave: 'falta-equivalencia' }] : []) : [{ clave: 'sin-unidad' }];
    expect(() => afirmarReglaDeRotulos(porLaSenal)).toThrow();
  });

  it('la plantilla real usa la regla, sin @if (false) y sin el rótulo a mano', () => {
    afirmarPlantillaDeRotulos(CONTEO);
  });

  it('NEGATIVA — devolverle el @if (false) a la plantilla pone ROJAS las mismas aserciones', () => {
    const mutante = CONTEO.replace(
      '@for (r of rotulosDeUnidad(); track r.clave) {',
      '@if (false) { } @else { <span> sin unidad</span> } @for (r of rotulosDeUnidad(); track r.clave) {',
    );
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarPlantillaDeRotulos(mutante)).toThrow();
  });

  it('resolveCode() limpia la unidad anterior y sólo el servidor la confirma', () => {
    afirmarProcedenciaDeLaUnidad(CONTEO);
  });

  it('NEGATIVA — sin limpiar la unidad al buscar, las mismas aserciones se ponen ROJAS', () => {
    const m = metodoDe(CONTEO, 'private resolveCode()', 'elegirProducto(c: CandidatoDeBusqueda)');
    const sinLimpiar = m.replace(
      "    // ⛔ `[ICR.T0]` La unidad del producto ANTERIOR no puede quedarse pegada al nuevo.\n    this.unidad.set(null);\n",
      '',
    );
    expect(sinLimpiar).not.toBe(m);
    expect(() => afirmarProcedenciaDeLaUnidad(CONTEO.replace(m, sinLimpiar))).toThrow();
  });
});

// ───────────────── V2 · un fallo de lectura no es 0/0 ─────────────────

type ReglaDeAvance = (p: AvanceDelContador | null, fallo: boolean) => Pick<AvancePublicado, 'llevas' | 'contados' | 'total' | 'aviso'>;

function afirmarReglaDeAvance(regla: ReglaDeAvance) {
  // Lectura buena: sus cifras, incluido el cero real.
  expect(regla({ mine: 0, counted: 12, total: 136 }, false)).toMatchObject({ llevas: '0', contados: '12', total: '136', aviso: null });
  // Falló sin lectura previa: «—», nunca 0/0, y lo dice.
  const f = regla(null, true);
  expect([f.llevas, f.contados, f.total]).toEqual([SIN_DATO, SIN_DATO, SIN_DATO]);
  expect(f.aviso).toBe('No se pudo leer el avance del folio.');
  // Todavía no contesta: «—» sin aviso.
  const c = regla(null, false);
  expect([c.llevas, c.total]).toEqual([SIN_DATO, SIN_DATO]);
  expect(c.aviso).toBeNull();
  // Falló una actualización: conserva la última y avisa.
  expect(regla({ mine: 4, counted: 30, total: 136 }, true)).toMatchObject({ contados: '30', aviso: 'No se pudo actualizar el avance: es el de la última lectura.' });
  // Una cifra que no es número es «—».
  expect(regla({ mine: null, counted: 'x', total: '136' }, false)).toMatchObject({ llevas: SIN_DATO, contados: SIN_DATO, total: '136' });
}

function afirmarAvanceConectado(fuente: string) {
  const p = plantillaDe(fuente);
  expect(p).not.toMatch(/progress\(\)\?\.(mine|counted|total) \?\? 0/);
  // ⛔ `[EA.1.5]` (EA-C4) «Llevas N» ya no sale del servidor (era donde fuiste el último en capturar, y bajaba): se
  //    deriva de lo anotado en el teléfono, que siempre se tiene. El avance del folio sigue fuera de esta pantalla.
  expect(p).toContain('{{ textoLlevas() }}');
  expect(p).not.toContain('avance().llevas');
  expect(p).not.toContain('{{ avance().contados }}</b>/<b>{{ avance().total }}');
  const m = metodoDe(fuente, 'private refreshProgress()', 'reintentarAvance() {');
  const rama = tramoDe(m, 'error: () => {');
  expect(rama, 'refreshProgress() no tiene rama de error').toContain('this.progresoFallo.set(true);');
  const timer = metodoDe(fuente, 'private startPeriodicFlush()', 'private stopPeriodicFlush()');
  expect(timer, 'el avance caído ya no se vuelve a pedir solo')
    .toContain('if ((this.progresoFallo() || this.esperanFaseEnEsteFolio()) && this.offline.online()) this.refreshProgress();');
  // `[ICR.T0]` Las capturas sin fase de OTRO folio piden el avance de ESE folio, no el de éste.
  expect(timer).toContain('this.pedirFaseDeOtrosFolios();');
}

describe('[ICR.T0] V2 — el avance que no se pudo leer se declara (Estándar 1.3)', () => {
  it('la regla real cumple los cinco casos', () => {
    afirmarReglaDeAvance(avancePublicado);
  });

  it('NEGATIVA — la regla vieja («?? 0») no pasa las mismas aserciones', () => {
    const vieja: ReglaDeAvance = (p) => ({
      llevas: String(p?.mine ?? 0), contados: String(p?.counted ?? 0), total: String(p?.total ?? 0), aviso: null,
    });
    expect(() => afirmarReglaDeAvance(vieja)).toThrow();
  });

  it('la pantalla real publica la regla, maneja el error y lo reintenta sola', () => {
    afirmarAvanceConectado(CONTEO);
  });

  it('NEGATIVA — una rama de error que no marca el fallo pone ROJAS las mismas aserciones', () => {
    const m = metodoDe(CONTEO, 'private refreshProgress()', 'reintentarAvance() {');
    const mutado = m.replace('this.progresoFallo.set(true);', '/* nada */');
    expect(mutado).not.toBe(m);
    expect(() => afirmarAvanceConectado(CONTEO.replace(m, mutado))).toThrow();
  });

  it('NEGATIVA — volver al «?? 0» en la plantilla también', () => {
    const mutante = CONTEO.replace('{{ textoLlevas() }}', '{{ progress()?.mine ?? 0 }}');
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarAvanceConectado(mutante)).toThrow();
  });
});

// ───────────────── La fase: nunca supuesta, y la captura nunca se pierde por no tenerla ─────────────────

type ReglaDeFase = (f: FuentesDeLaFase) => number | null;
const FRESCA = 30_000;
const VIEJA = FRESCURA_DE_LA_FASE_MS + 1;

function afirmarReglaDeFase(regla: ReglaDeFase) {
  expect(regla({ delRack: 2, leida: 1, leidaHaceMs: FRESCA }), 'la vuelta del rack manda').toBe(2);
  expect(regla({ delRack: 2, leida: null, leidaHaceMs: null }), 'con rack no hace falta lectura').toBe(2);
  expect(regla({ delRack: null, leida: 2, leidaHaceMs: FRESCA })).toBe(2);
  expect(regla({ delRack: null, leida: 2, leidaHaceMs: VIEJA }), 'una lectura vieja ya no dice la fase').toBeNull();
  expect(regla({ delRack: null, leida: 2, leidaHaceMs: FRESCA, falloLaUltima: true }), 'si la última consulta falló, no se da por buena').toBeNull();
  expect(regla({ delRack: null, leida: null, leidaHaceMs: null }), 'sin ninguna, NO se supone').toBeNull();
  expect(regla({}), 'sin ninguna, NO se supone').toBeNull();
  expect(regla({ delRack: 0, leida: Number.NaN, leidaHaceMs: FRESCA }), 'una vuelta que no es vuelta no cuenta').toBeNull();
}

/** La pantalla: guarda SIEMPRE (con o sin fase), sin bloqueo, y pide la fase mientras falte. */
function afirmarCapturaSinFaseConectada(fuente: string) {
  expect(fuente, 'volvió el ?? 1').not.toMatch(/current_pass \?\? 1\b/);
  expect(fuente, 'volvió el respaldo de la fase guardada en el equipo').not.toMatch(/faseGuardada|localStorage/);
  expect(fuente, 'volvió el bloqueo «falta la fase» de la pantalla').not.toContain('faltaFase');
  const submit = metodoDe(fuente, '  async submit() {', 'private focusCode()');
  expect(submit, 'no se encontró submit()').not.toBe('');
  expect(submit).toContain('const capturePass = this.faseParaCapturar();');
  const encola = submit.indexOf('await this.offline.queueScan(');
  expect(encola, 'submit() ya no guarda la captura').toBeGreaterThan(-1);
  // Entre calcular la fase y guardar NO hay un `return`: sin fase se guarda igual.
  const entre = submit.slice(posicionDe(submit, 'const capturePass = this.faseParaCapturar();'), encola);
  expect(entre, 'submit() vuelve a salirse sin guardar cuando no hay fase').not.toMatch(/\breturn\b/);
  // La lectura fresca le asigna la fase a lo guardado sin ella.
  const leer = metodoDe(fuente, 'private refreshProgress()', 'reintentarAvance() {');
  expect(leer).toContain('this.offline.asignarFase(id, pass)');
  // [ICR.Z1.3] Vocabulario del piso: «primer conteo», no «Fase 1»; sin fase leída, «—».
  expect(plantillaDe(fuente)).toContain('{{ textoLlevas() }}');
  expect(plantillaDe(fuente)).toContain('@if (offline.esperandoFase() > 0) {');
}

describe('[ICR.T0] la vuelta de la captura no se supone, y la captura no se pierde por no tenerla', () => {
  it('la regla real: rack → lectura fresca → null', () => {
    afirmarReglaDeFase(faseDeLaCaptura);
  });

  it('NEGATIVA — la regla original (rack ?? leída ?? 1) no pasa las mismas aserciones', () => {
    const original: ReglaDeFase = (f) => f.delRack ?? f.leida ?? 1;
    expect(() => afirmarReglaDeFase(original)).toThrow();
  });

  it('NEGATIVA — la del primer retrabajo (rack ?? leída, sin mirar su edad) tampoco', () => {
    const sinEdad: ReglaDeFase = (f) => (f.delRack || null) ?? (Number.isInteger(f.leida) && (f.leida ?? 0) >= 1 ? f.leida! : null);
    expect(() => afirmarReglaDeFase(sinEdad)).toThrow();
  });

  it('la pantalla real guarda siempre y asigna la fase al leerla', () => {
    afirmarCapturaSinFaseConectada(CONTEO);
  });

  it('NEGATIVA — devolverle a submit() la salida temprana sin guardar pone ROJAS las mismas aserciones', () => {
    const mutante = CONTEO.replace(
      '    if (capturePass === null) this.refreshProgress();\n',
      '    if (capturePass === null) { this.refreshProgress(); return; }\n',
    );
    expect(mutante).not.toBe(CONTEO);
    expect(() => afirmarCapturaSinFaseConectada(mutante)).toThrow();
  });
});
