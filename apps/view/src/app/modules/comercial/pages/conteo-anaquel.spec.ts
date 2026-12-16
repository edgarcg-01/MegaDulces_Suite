import { readFileSync } from 'node:fs';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  acumuladoPropio, dobleToque, dondeEstaElAnaquel, esEtiquetaDelAnaquel, ubicadoEnOtroAnaquel,
  VENTANA_DOBLE_TOQUE_MS, type CapturaPropia,
} from './conteo-anaquel';

/**
 * `[ICR.UI.8][ICR.Z1.13][ICR.Z1.14]` — la pantalla del contador: el anaquel como ancla, el aviso
 * del mapa, la suma con su candado de doble toque y «Deshacer».
 *
 * Mismo método que `comercial-inventory-count.defectos-t0.spec.ts`: cada regla tiene UNA función
 * de aserciones que se corre contra la regla real (pasa) y contra la vieja o una mutada (TRUENA).
 * Lo que se lee del fuente afirma que la regla sigue CONECTADA a la plantilla, no que «se ve»:
 * la pantalla no se monta (arrastra `@zxing/browser` y Capacitor). Lo visual queda sin validación.
 */

const RETORNO = String.fromCharCode(13);
const CONTEO = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8').split(RETORNO).join('');
const plantillaDe = (fuente: string): string => {
  const desde = fuente.indexOf('template: ');
  const hasta = fuente.indexOf('  styles: [');
  const t = desde >= 0 && hasta > desde ? fuente.slice(desde, hasta) : '';
  return t.replace(/<!--[\s\S]*?-->/g, '');
};
const metodoDe = (fuente: string, desde: string, hasta: string): string => {
  const i = fuente.indexOf(desde);
  const j = fuente.indexOf(hasta, i + 1);
  return i >= 0 && j > i ? fuente.slice(i, j) : '';
};

let k = 0;
const cap = (over: Partial<CapturaPropia> = {}): CapturaPropia => ({
  scan_uuid: `u${++k}`, count_id: 'F', product_id: 'P', barcode: null, sku: 'S', nombre: 'Mazapán',
  aisle_id: 'R1', capture_pass: 1, cantidad: 9, unit: null, tipo: 'add', deshecha: false, ts: 1_000_000, ...over,
});

// ───────────────── ICR.Z1.14 · el acumulado propio = el pliegue del servidor ─────────────────

type ReglaDeAcumulado = (cs: CapturaPropia[], de: CapturaPropia) => { total: number; partes: number[] } | null;

function afirmarAcumulado(regla: ReglaDeAcumulado) {
  const a = cap({ cantidad: 12, ts: 1 });
  const b = cap({ cantidad: 6, ts: 2 });
  expect(regla([a, b], a)).toMatchObject({ total: 18, partes: [12, 6] });
  // El orden de llegada no importa con `add`.
  expect(regla([b, a], a)).toMatchObject({ total: 18, partes: [12, 6] });
  // «Corregir» deja la identidad en su número; lo que se suma después se suma a ése.
  const corr = cap({ cantidad: 9, tipo: 'replace', ts: 3 });
  const despues = cap({ cantidad: 1, ts: 4 });
  expect(regla([a, b, corr, despues], a)).toMatchObject({ total: 10, partes: [9, 1] });
  // Deshacer la última: queda lo de antes. Deshacerlo todo: NADA (no cero).
  expect(regla([a, { ...b, deshecha: true }], a)).toMatchObject({ total: 12, partes: [12] });
  expect(regla([{ ...a, deshecha: true }, { ...b, deshecha: true }], a)).toBeNull();
  // Otra identidad no entra: otro anaquel, otra vuelta, otro producto, otro folio.
  const otras = [cap({ aisle_id: 'R2' }), cap({ capture_pass: 2 }), cap({ product_id: 'Q' }), cap({ count_id: 'G' })];
  expect(regla([a, ...otras], a)).toMatchObject({ total: 12, partes: [12] });
}

describe('[ICR.Z1.14] «llevas 18 (12 + 6)»: el acumulado propio es el mismo pliegue del servidor', () => {
  it('la regla real', () => afirmarAcumulado(acumuladoPropio));
  it('NEGATIVA — «gana la más reciente» (la regla de antes de Z1.14) no pasa las mismas aserciones', () => {
    const ultima: ReglaDeAcumulado = (cs, de) => {
      const vivas = cs.filter((c) => !c.deshecha && c.aisle_id === de.aisle_id && c.product_id === de.product_id
        && c.capture_pass === de.capture_pass && c.count_id === de.count_id).sort((x, y) => x.ts - y.ts);
      const u = vivas[vivas.length - 1];
      return u ? { total: u.cantidad, partes: [u.cantidad] } : null;
    };
    expect(() => afirmarAcumulado(ultima)).toThrow();
  });
  it('NEGATIVA — «sumar todo» (ignorar Corregir y Deshacer) tampoco', () => {
    const todo: ReglaDeAcumulado = (cs, de) => {
      const p = cs.filter((c) => c.aisle_id === de.aisle_id && c.product_id === de.product_id
        && c.capture_pass === de.capture_pass && c.count_id === de.count_id).map((c) => c.cantidad);
      return p.length ? { total: p.reduce((x, y) => x + y, 0), partes: p } : null;
    };
    expect(() => afirmarAcumulado(todo)).toThrow();
  });
});

// ───────────────── ICR.Z1.14 · el candado de doble toque ─────────────────

type ReglaDeDobleToque = typeof dobleToque;

function afirmarDobleToque(regla: ReglaDeDobleToque) {
  const t0 = 5_000_000;
  const previa = cap({ cantidad: 9, ts: t0 });
  const nueva = { count_id: 'F', product_id: 'P', barcode: null, aisle_id: 'R1', capture_pass: 1, cantidad: 9, unit: null };
  // Misma cantidad, producto y anaquel en < 60 s: pregunta, y devuelve LA anterior.
  expect(regla([previa], nueva, t0 + 20_000)?.scan_uuid).toBe(previa.scan_uuid);
  // A los 60 s ya no (la ventana es abierta por arriba).
  expect(regla([previa], nueva, t0 + VENTANA_DOBLE_TOQUE_MS)).toBeNull();
  // Otra cantidad, otra unidad, otro anaquel u otra vuelta: es contar, no se pregunta.
  expect(regla([previa], { ...nueva, cantidad: 6 }, t0 + 1_000)).toBeNull();
  expect(regla([previa], { ...nueva, unit: 'CJA' }, t0 + 1_000)).toBeNull();
  expect(regla([previa], { ...nueva, aisle_id: 'R2' }, t0 + 1_000)).toBeNull();
  expect(regla([previa], { ...nueva, capture_pass: 2 }, t0 + 1_000)).toBeNull();
  // Una deshecha ya no cuenta como «la misma».
  expect(regla([{ ...previa, deshecha: true }], nueva, t0 + 1_000)).toBeNull();
  // Sin código ni producto no hay «mismo producto».
  expect(regla([{ ...previa, product_id: null }], { ...nueva, product_id: null }, t0 + 1_000)).toBeNull();
}

describe('[ICR.Z1.14] doble toque: «¿Otra vez 9?» sólo cuando de verdad lo parece', () => {
  it('la regla real', () => afirmarDobleToque(dobleToque));
  it('NEGATIVA — sin mirar el reloj (todo lo repetido pregunta) truena', () => {
    const sinReloj: ReglaDeDobleToque = (cs, n) => cs.find((c) => !c.deshecha && c.product_id === n.product_id
      && c.aisle_id === n.aisle_id && c.cantidad === n.cantidad && c.capture_pass === n.capture_pass) ?? null;
    expect(() => afirmarDobleToque(sinReloj)).toThrow();
  });
  it('NEGATIVA — sin mirar el anaquel truena', () => {
    const sinAnaquel: ReglaDeDobleToque = (cs, n, ahora) => dobleToque(cs.map((c) => ({ ...c, aisle_id: n.aisle_id })), n, ahora);
    expect(() => afirmarDobleToque(sinAnaquel)).toThrow();
  });
});

// ───────────────── ICR.UI.8 · la etiqueta del anaquel confirma sola ─────────────────

function afirmarEtiqueta(regla: typeof esEtiquetaDelAnaquel) {
  expect(regla('TC061', 'TC06')).toBe(true);
  expect(regla('tc06', 'TC06')).toBe(true);
  expect(regla(' TC-06 2 ', 'TC06')).toBe(true);
  expect(regla('TC0612', 'TC06')).toBe(true);
  expect(regla('TC07', 'TC06')).toBe(false);
  expect(regla('TC071', 'TC06')).toBe(false);
  expect(regla('TB061', 'TC06')).toBe(false);
  expect(regla('TC06A', 'TC06')).toBe(false);
  // Un código de PRODUCTO nunca confirma un anaquel.
  expect(regla('7501234567890', 'TC06')).toBe(false);
  expect(regla('TC061', null)).toBe(false);
  expect(regla('', 'TC06')).toBe(false);
}

describe('[ICR.UI.8] escanear la etiqueta del anaquel es «Ya estoy ahí»', () => {
  it('la regla real', () => afirmarEtiqueta(esEtiquetaDelAnaquel));
  it('NEGATIVA — «empieza con» a secas confirmaría TC061 para TC0 y un EAN para su prefijo', () => {
    const prefijo: typeof esEtiquetaDelAnaquel = (c, a) => !!a && c.toUpperCase().replace(/[\s-]/g, '').startsWith(a.toUpperCase());
    expect(() => afirmarEtiqueta(prefijo)).toThrow();
  });
  it('«Tienda · pasillo C» sale del nombre de la cola, y sin nombre no se inventa', () => {
    expect(dondeEstaElAnaquel('Tienda - Pasillo C - Rack 6')).toBe('Tienda · pasillo C');
    expect(dondeEstaElAnaquel('Bodega - Pasillo A - Rack 12')).toBe('Bodega · pasillo A');
    expect(dondeEstaElAnaquel(null)).toBeNull();
    expect(dondeEstaElAnaquel('  ')).toBeNull();
  });
});

// ───────────────── ICR.Z1.13 · el mapa lo pone en otro lado: dónde, nunca cuánto ─────────────────

function afirmarOtroAnaquel(regla: typeof ubicadoEnOtroAnaquel) {
  expect(regla('BA053', 'TC06')).toEqual(['BA053']);
  expect(regla('BA053 · TB021', 'TC06')).toEqual(['BA053', 'TB021']);
  // Vive TAMBIÉN aquí (22 % de Yurécuaro está en dos lados): no se avisa.
  expect(regla('TC061 · BA053', 'TC06')).toBeNull();
  // Sin mapa del producto o sin anaquel: no se sabe, no se afirma nada.
  expect(regla(null, 'TC06')).toBeNull();
  expect(regla('', 'TC06')).toBeNull();
  expect(regla('BA053', null)).toBeNull();
}

describe('[ICR.Z1.13] aviso, no negación: «también está en BA053»', () => {
  it('la regla real', () => afirmarOtroAnaquel(ubicadoEnOtroAnaquel));
  it('NEGATIVA — avisar siempre que tenga otra ubicación (sin mirar si también vive aquí) truena', () => {
    const siempre: typeof ubicadoEnOtroAnaquel = (l, a) => (a && l ? l.split(' · ').filter((x) => !x.startsWith(a)) : null);
    expect(() => afirmarOtroAnaquel(siempre)).toThrow();
  });
});

// ───────────────── La pantalla: las reglas siguen CONECTADAS ─────────────────

/** El cambio de anaquel es una ventana que bloquea, nunca un cambio en silencio. */
function afirmarCambioDeAnaquelConectado(fuente: string) {
  const p = plantillaDe(fuente);
  expect(p.length, 'no se encontró la plantilla').toBeGreaterThan(2000);
  expect(p).toContain('@if (anaquelPorConfirmar(); as nuevo) {');
  // [ICR.Z1.3] Ahora es un dialog NATIVO modal (showModal): la semántica la da el navegador.
  expect(p).toContain('<dialog #cambioDialog');
  expect(fuente).toContain('d.showModal()');
  expect(p).toContain('Tu anaquel ahora es');
  expect(p).toContain('Ya estoy ahí');
  const aplicar = metodoDe(fuente, 'private aplicarRespuestaDeLaCola(', 'terminarRack(');
  expect(aplicar, 'no se encontró aplicarRespuestaDeLaCola()').not.toBe('');
  expect(aplicar, 'el anaquel cambia sin pedir confirmación').toContain('this.anaquelPorConfirmar.set(r.rack);');
  // Mientras no confirma, no se captura en el anaquel viejo ni en el nuevo.
  const submit = metodoDe(fuente, '  async submit() {', 'private focusCode()');
  expect(submit, 'se puede capturar con la ventana abierta').toContain('if (this.anaquelPorConfirmar() || this.preguntaNiveles()) return;');
  // [ICR.Z1.3] La etiqueta de un NIVEL también confirma el anaquel (y fija ese nivel).
  const confirmar = metodoDe(fuente, 'alEscanearEnLaVentana() {', 'confirmarAnaquel(binId');
  expect(confirmar).toContain('leerEtiqueta(leido, nuevo)');
  expect(confirmar).toContain('this.confirmarAnaquel(etiqueta.nivel.bin_id)');
}

describe('[ICR.UI.8] la pantalla: el anaquel es el ancla y su cambio se anuncia y se confirma', () => {
  it('la pantalla real', () => afirmarCambioDeAnaquelConectado(CONTEO));
  it('NEGATIVA — volver a cambiar el anaquel en silencio pone ROJAS las mismas aserciones', () => {
    const mudo = CONTEO.split('this.anaquelPorConfirmar.set(r.rack);').join('');
    expect(() => afirmarCambioDeAnaquelConectado(mudo)).toThrow();
  });
  it('el anaquel va arriba y en grande, con la vuelta, dentro de la zona pegada', () => {
    const p = plantillaDe(CONTEO);
    const barra = tramoDe(p, '<div class="ic-barra">');
    expect(barra.indexOf('ic-anaquel-codigo')).toBeGreaterThan(-1);
    expect(barra.indexOf('ic-anaquel-codigo'), 'el anaquel no es lo primero de la barra pegada').toBeLessThan(barra.indexOf('ic-prod'));
    // [ICR.Z1.3] La vuelta se dice con el vocabulario del piso («primer conteo») y el nivel va junto al código.
    expect(barra).toContain('{{ nombreDeVuelta(r.pass) }}');
    expect(barra).toContain('rotuloNivel()');
  });
});

/** Registrar pregunta antes de sumar lo que parece un doble toque; «Corregir» manda `replace`. */
function afirmarSumaConectada(fuente: string) {
  const submit = metodoDe(fuente, '  async submit() {', 'private focusCode()');
  expect(submit).toContain('dobleToque(');
  expect(submit, 'el doble toque se suma sin preguntar').toContain('this.preguntaDobleToque.set(');
  expect(submit).toContain("capture_kind: tipo,");
  const p = plantillaDe(fuente);
  expect(p).toContain('¿Otra vez {{ q.cantidad }} {{ palabraDeUnidad(q.previa.unit, q.cantidad) }}');
  expect(p).toContain('Era el mismo');
  expect(p).toContain('Deshacer');
  expect(p).toContain('llevas');
}

describe('[ICR.Z1.14] la pantalla: suma por defecto, «¿Otra vez 9?», «Deshacer» y «Corregir»', () => {
  it('la pantalla real', () => afirmarSumaConectada(CONTEO));
  it('NEGATIVA — quitar la pregunta del doble toque pone ROJAS las mismas aserciones', () => {
    const sinCandado = CONTEO.split('this.preguntaDobleToque.set(').join('void (');
    expect(() => afirmarSumaConectada(sinCandado)).toThrow();
  });
  it('«Deshacer» manda un `undo_of` de la captura (no un 0: borrar no es contar cero)', () => {
    const d = metodoDe(CONTEO, 'async deshacerUltima(', 'corregirDelFeed(');
    expect(d, 'no se encontró deshacerUltima()').not.toBe('');
    expect(d).toContain('undo_of: ultima.scan_uuid');
    expect(d, 'deshacer volvió a capturar cero').not.toMatch(/quantity:\s*0\b/);
  });
  it('«Está vacío» pide confirmación de un toque y manda `vacio: true`', () => {
    const p = plantillaDe(CONTEO);
    // (auditoría visual del PM, 8) Dice QUÉ está vacío: el anaquel, no el nivel.
    expect(p).toContain('El anaquel {{ r.code }} está vacío');
    expect(p).toContain('Sí, está vacío');
    const m = metodoDe(CONTEO, 'confirmarVacio() {', 'soltarRack() {');
    // `[ICR.13+13.O5]` (D5) «Está vacío» también declara cuántas capturas le quedan por subir: el número LEÍDO.
    expect(m).toContain('{ vacio: true, por_subir: alDia.porSubir ?? undefined }');
    expect(m).toContain('RACK_VACIO_CON_CAPTURAS');
  });
});
