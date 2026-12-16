import { readFileSync } from 'node:fs';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CapturaPropia } from './conteo-anaquel';
import { productosAnotados, textoDeLlevas } from './conteo-llevas';
import { esAmbiguoSinNombre, textoDeSinNombre } from './conteo-sin-nombre';

/**
 * ⛔ `[EA.1.5]` Los 🔴 de «Contar» que encontró el recorrido a 390 px (ficha S1_CONTAR.md). La lógica se prueba sola; la
 * pantalla arrastra `@zxing/browser` y Capacitor y no se monta, así que de ella se afirma que la regla sigue CONECTADA
 * (cada afirmación con su negativa: el fuente de antes la pone roja). Lo visual lo vio el recorrido de nivel A.
 */

const RETORNO = String.fromCharCode(13);
const CONTEO = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8').split(RETORNO).join('');
const plantillaDe = (fuente: string): string => {
  const desde = fuente.indexOf('template: ');
  const hasta = fuente.indexOf('  styles: [');
  return (desde >= 0 && hasta > desde ? fuente.slice(desde, hasta) : '').replace(/<!--[\s\S]*?-->/g, '');
};
const metodoDe = (fuente: string, desde: string, hasta: string): string => {
  const i = fuente.indexOf(desde);
  const j = fuente.indexOf(hasta, i + 1);
  return i >= 0 && j > i ? fuente.slice(i, j) : '';
};

const cap = (x: Partial<CapturaPropia>): CapturaPropia =>
  ({ scan_uuid: Math.random().toString(36), count_id: 'f', product_id: 'p1', barcode: null, aisle_id: 'a1', capture_pass: 1,
    cantidad: 3, unit: 'PZA', ts: 1, tipo: 'add', deshecha: false, ...x }) as CapturaPropia;

describe('[EA.1.5] (EA-C4) «Llevas N productos» sale de lo anotado en el teléfono', () => {
  it('un producto en dos anaqueles cuenta una vez; lo deshecho no cuenta; lo sin nombre cuenta por su código', () => {
    expect(productosAnotados([])).toBe(0);
    expect(productosAnotados([cap({ aisle_id: 'a1' }), cap({ aisle_id: 'a2', ts: 2 })])).toBe(1);
    expect(productosAnotados([cap({ deshecha: true })])).toBe(0);
    expect(productosAnotados([cap({}), cap({ product_id: null, barcode: '999' })])).toBe(2);
  });

  it('⛔ no baja porque OTRA persona anote el mismo producto (el «mine» del servidor sí bajaba)', () => {
    // Lo que el teléfono sabe es lo de esta persona: no depende de quién capturó al último en el servidor.
    const mias = [cap({ product_id: 'p1' }), cap({ product_id: 'p2' })];
    expect(productosAnotados(mias)).toBe(2);
  });

  it('el texto dice dónde: «en este teléfono», con plural correcto', () => {
    expect(textoDeLlevas(1)).toBe('Llevas 1 producto anotado en este teléfono');
    expect(textoDeLlevas(0)).toBe('Llevas 0 productos anotados en este teléfono');
    expect(textoDeLlevas(7)).toBe('Llevas 7 productos anotados en este teléfono');
  });

  it('la pantalla publica la derivación, no el «mine» del servidor', () => {
    const p = plantillaDe(CONTEO);
    expect(p).toContain('{{ textoLlevas() }}');
    expect(p).not.toContain('Hoy llevas');
    expect(CONTEO).toContain('readonly textoLlevas = computed(() => textoDeLlevas(productosAnotados(this.capturasPropias())));');
  });
});

describe('[EA.1.5] lo anotado «sin nombre» no es un pendiente del contador', () => {
  it('sin candidatos o guardada sin nombre = sin nombre; con candidatos = pide elegir', () => {
    expect(esAmbiguoSinNombre({ guardada_sin_nombre: true, candidatos: [{}] })).toBe(true);
    expect(esAmbiguoSinNombre({ candidatos: [] })).toBe(true);
    expect(esAmbiguoSinNombre({})).toBe(true);
    expect(esAmbiguoSinNombre({ candidatos: [{}, {}] })).toBe(false);
  });

  it('la línea neutra dice quién le pone nombre', () => {
    expect(textoDeSinNombre(0)).toBe('');
    expect(textoDeSinNombre(1)).toBe('1 producto anotado sin nombre: el supervisor le pone nombre.');
    expect(textoDeSinNombre(2)).toBe('2 productos anotados sin nombre: el supervisor les pone nombre.');
  });

  it('«Falta que hagas algo», la cola sucia y la tarjeta final cuentan sólo lo que pide elegir', () => {
    const p = plantillaDe(CONTEO);
    expect(CONTEO).toContain('    this.porElegir().length + this.faltaUnidad().length + this.avisos().length');
    expect(CONTEO).toContain('this.discarded().length > 0 || this.porElegir().length > 0');
    expect(p).toContain('<p><b>{{ porElegir().length }}</b> escaneos esperan que digas qué producto contaste.');
    expect(p).not.toContain('<p><b>{{ ambiguos().length }}</b> escaneos esperan');
    expect(p).toContain('@if (ambiguosSinNombre().length) { <p>{{ textoSinNombre() }}</p> }');
    // NEGATIVA: con la cuenta vieja, la aserción se pone roja.
    const viejo = CONTEO.replace('    this.porElegir().length + this.faltaUnidad()', '    this.ambiguos().length + this.faltaUnidad()');
    expect(viejo).not.toBe(CONTEO);
    expect(viejo).not.toContain('    this.porElegir().length + this.faltaUnidad().length + this.avisos().length');
  });
});

describe('[EA.1.5] la tarjeta «Anotado · Deshacer esta captura» se va al cerrar el anaquel', () => {
  it('el cierre exitoso la limpia', () => {
    const cierre = metodoDe(CONTEO, '  private async enviarCierre(', '\n  }\n');
    expect(cierre, 'no se encontró enviarCierre').not.toBe('');
    const exito = tramoDe(cierre, 'next: (r) => {');
    expect(exito.indexOf('this.anotado.set(null);'), 'al cerrar el anaquel sigue a la vista «Deshacer esta captura» del anaquel cerrado')
      .toBeGreaterThan(-1);
    expect(exito.indexOf('this.anotado.set(null);')).toBeLessThan(exito.indexOf('this.aplicarRespuestaDeLaCola(r.siguiente);'));
  });
});

describe('[EA.1.5] (EA-C3) «No tienes folios» sólo con la respuesta en la mano', () => {
  it('mientras carga dice que busca; si falla dice que no contesta y ofrece reintentar', () => {
    const p = plantillaDe(CONTEO);
    const cargando = p.indexOf("@if (foliosEstado() === 'cargando')");
    const fallo = p.indexOf("@else if (foliosEstado() === 'fallo')");
    const vacio = p.indexOf('<p>No tienes folios para contar.</p>');
    expect(cargando).toBeGreaterThan(-1);
    expect(fallo).toBeGreaterThan(cargando);
    expect(vacio, '«No tienes folios» se pinta antes de saber').toBeGreaterThan(fallo);
    expect(p).toContain('Buscando tus folios…');
    // [EA.1.8] (R1) Sin señal al reabrir: dice que lo anotado sigue en el teléfono y qué hacer.
    expect(p).toContain('Sin señal. Lo que anotaste sigue guardado en este teléfono. Acércate a donde haya señal y toca «Reintentar».');
    expect(p).not.toContain('No contesta el servidor. Revisa la señal.');
    expect(p).toContain('(click)="reintentarFolios()"');
    const carga = metodoDe(CONTEO, '  private loadFolios() {', '  onFolioChange() {');
    expect(carga).toContain("this.foliosEstado.set('cargando');");
    expect(carga).toContain('timeout(10_000)');
    expect(carga).toContain("this.foliosEstado.set('listo');");
    expect(carga).toContain("error: () => this.foliosEstado.set('fallo'),");
  });
});

describe('[EA.1.5] el aviso del deshacer dice la unidad', () => {
  it('«Deshecho: 7 paq», no «Deshecho: 7»', () => {
    const d = metodoDe(CONTEO, '  async deshacerUltima(', '  palabraDeUnidad(');
    expect(d).toContain('summary: `Deshecho: ${ultima.cantidad} ${palabraDeUnidad(ultima.unit, ultima.cantidad)}`.trim()');
    expect(d).not.toContain("summary: 'Deshecho: ' + ultima.cantidad");
  });
});

describe('[EA.1.7] «Lo anotado» muestra TODO el anaquel, por nivel, y lo dice', () => {
  it('la pantalla pinta el historial por nivel, sin el tope de 5 ni el de 15', () => {
    const p = plantillaDe(CONTEO);
    // [ICR.13+13.E11] La llave es la del grupo (anaquel y nivel): en el folio dos anaqueles pueden tener su «sin nivel».
    expect(p).toContain('@for (g of historial().niveles; track g.clave)');
    expect(p).toContain('<h3>{{ tituloHistorial() }}</h3>');
    expect(p).toContain('{{ rotuloDelGrupo(g) }}');
    expect(p).not.toContain('<h3>Lo anotado en este anaquel</h3>');
    expect(p).not.toContain('feedDelAnaquel()');
    expect(CONTEO).not.toContain('return filas.slice(0, 5);');
    expect(CONTEO).toContain('historialDelAnaquel(this.capturasPropias(), this.rackActual(), this.nivelActual())');
  });

  it('los otros niveles se pliegan con su cuenta; el nivel donde estás, abierto', () => {
    const p = plantillaDe(CONTEO);
    expect(p).toContain('@if (g.actual || nivelAbierto(g)) {');
    expect(p).toContain('(click)="alternarNivel(g.clave)"');
    expect(p).toContain('[attr.aria-expanded]="g.actual || nivelAbierto(g)"');
  });

  it('(re-captura) con un solo nivel anotado, «Ocultar» oculta: no hay un plegado que no se pliega', () => {
    // [ICR.13+13.E11] «Sólo el montón sin nivel de un anaquel sin mapa» lo decide `historialDelAnaquel` (sinEncabezado).
    expect(CONTEO).toContain('return g.sinEncabezado || this.nivelesAbiertos().includes(g.clave);');
    expect(plantillaDe(CONTEO)).toContain('} @else if (!g.sinEncabezado) {');
    expect(CONTEO).not.toContain('return this.historial().niveles.length === 1 || this.nivelesAbiertos().includes(bin);');
  });

  it('«Corregir» no se ofrece en un producto repartido en dos niveles (reemplazaría los dos)', () => {
    expect(plantillaDe(CONTEO)).toContain('@if (!esTrece() && !e.enOtrosNiveles) {');
  });
});

describe('[EA.1.5] «anótalo sin nombre» sin código no se ofrece', () => {
  it('la pantalla le dice al buscador si hay código', () => {
    expect(plantillaDe(CONTEO)).toContain('[puedeSinNombre]="!!codigoParaAnotar()"');
  });
});

/** El `finally` de un método: de `} finally {` a su cierre (el primer `}` con la sangría del cuerpo del método). */
const finallyDe = (m: string): string => {
  const i = m.indexOf('} finally {');
  if (i < 0) return '';
  const fin = m.indexOf('\n    }', i);
  return fin < 0 ? m.slice(i) : m.slice(i, fin);
};

describe('⛔ [ICR.MOVIL.1] después de «Deshacer», el lector vuelve a escribir en el campo del código', () => {
  it('deshacerUltima devuelve el foco al terminar, haya salido bien o mal (en el finally)', () => {
    const d = metodoDe(CONTEO, '  async deshacerUltima(', '  palabraDeUnidad(');
    expect(finallyDe(d)).toContain('this.focusCode();');
  });
  it('NEGATIVA: el fuente de antes (sin el foco en el finally) no pasa', () => {
    const d = metodoDe(CONTEO, '  async deshacerUltima(', '  palabraDeUnidad(');
    const i = d.indexOf('} finally {');
    const f = finallyDe(d);
    const antes = d.slice(0, i) + f.replace(/\n\s*this\.focusCode\(\);/, '') + d.slice(i + f.length);
    expect(antes).not.toBe(d);
    expect(finallyDe(antes)).not.toContain('this.focusCode();');
  });
});
