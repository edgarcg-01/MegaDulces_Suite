import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { afterEach, vi } from 'vitest';
import { ComprasEntradasComponent } from './compras-entradas.component';

/**
 * `[RE.90]` Auditoría desde el puesto de compras de la 08 (2026-11-29), con el navegador y el teclado:
 * en Revisión de facturas, Tab llegaba a la fila 5–8 y el foco saltaba al inicio de la página; la
 * entrada 0000411 no se alcanzó en 400 Tab. Dos causas juntas: salir del buscador volvía a pedir la
 * lista aunque nada cambiara, y la tabla rastreaba las filas por OBJETO, así que cada recarga rehacía
 * las 55 y el foco caía al `body`. Sin TestBed, como `compras-entradas.re75.spec.ts`.
 */
function armar(inicial = '') {
  const c = Object.create(ComprasEntradasComponent.prototype) as ComprasEntradasComponent & Record<string, unknown>;
  const cargas: Array<{ search: string; page: number }> = [];
  const respuestas: Subject<unknown>[] = [];
  // El `load()` es el REAL; sólo se simula el servicio (anota con qué término y en qué página se
  // pidió la lista) y la consulta, que en la pantalla arman una docena de filtros.
  Object.assign(c, {
    search: inicial, buscado: '', listaPedido: 0, timer: null,   // sobre el prototipo, los campos no se inicializan solos
    page: signal(4), loading: signal(false), error: signal(null), report: signal(null), cargadoAt: signal(0),
    conteosPedido: 0, conteosExp: signal(null), conteosCargando: signal(false),
    destroyRef: { onDestroy: () => () => undefined, destroyed: false },
    consultaLista: () => ({ lente: 'proceso', search: c.search || undefined, page: c.page() }),
    svc: { list: (q: { search?: string; page: number }) => { cargas.push({ search: q.search ?? '', page: q.page }); const s = new Subject<unknown>(); respuestas.push(s); return s; } },
  });
  c.load();          // la carga inicial de la pantalla
  cargas.length = 0; respuestas.length = 0;
  return { c, cargas, respuestas };
}

afterEach(() => vi.useRealTimers());

describe('[RE.90] salir del buscador busca sólo si el término cambió', () => {
  it('⛔ pasar por el buscador con Tab, sin escribir, NO vuelve a pedir la lista', () => {
    vi.useFakeTimers();
    for (const inicial of ['', 'paleta']) {      // vacío, y con un término que ya se buscó
      const { c, cargas } = armar(inicial);
      c.queue();
      vi.advanceTimersByTime(1000);
      expect(cargas).toEqual([]);
    }
  });

  it('control: escribir y salir SÍ busca, una vez, desde la página 1', () => {
    vi.useFakeTimers();
    const { c, cargas } = armar('');
    c.search = 'paleta';
    c.queue();
    vi.advanceTimersByTime(299);
    expect(cargas).toEqual([]);            // la pausa de 300 ms sigue igual
    vi.advanceTimersByTime(1);
    expect(cargas).toEqual([{ search: 'paleta', page: 1 }]);
  });

  it('Enter y después salir: una sola búsqueda (antes eran dos)', () => {
    vi.useFakeTimers();
    const { c, cargas } = armar('');
    c.search = '0411';
    c.buscarAhora();
    c.queue();
    vi.advanceTimersByTime(1000);
    expect(cargas).toEqual([{ search: '0411', page: 1 }]);
  });

  it('⛔ volver al término ya buscado antes de los 300 ms cancela la búsqueda armada', () => {
    vi.useFakeTimers();
    const { c, cargas } = armar('abc');
    c.search = 'x';
    c.queue();                              // se arma la búsqueda de «x»…
    c.search = 'abc';
    c.queue();                              // …y se regresa a lo ya buscado
    vi.advanceTimersByTime(1000);
    expect(cargas).toEqual([]);
  });

  it('borrar el término y salir SÍ busca (vuelve a la lista completa)', () => {
    vi.useFakeTimers();
    const { c, cargas } = armar('0411');
    c.search = '';
    c.queue();
    vi.advanceTimersByTime(300);
    expect(cargas).toEqual([{ search: '', page: 1 }]);
  });
});

describe('[RE.90] cualquier carga respeta el término', () => {
  it('⛔ la carga que sigue a validar, con un término recién escrito, lo busca desde la página 1', () => {
    vi.useFakeTimers();
    const { c, cargas } = armar('abc');
    c.page.set(3);
    c.search = 'paleta';                  // se escribió mientras viajaba «Dar por buena»
    c.load();                               // la recarga que dispara la respuesta de validar
    expect(cargas).toEqual([{ search: 'paleta', page: 1 }]);
    c.queue();                              // y al salir del buscador ya no se vuelve a pedir
    vi.advanceTimersByTime(1000);
    expect(cargas).toHaveLength(1);
  });

  it('control: con el mismo término, recargar se queda en su página (paginar sigue igual)', () => {
    const { c, cargas } = armar('abc');
    c.page.set(3);
    c.load();
    expect(cargas).toEqual([{ search: 'abc', page: 3 }]);
  });

  it('⛔ la respuesta de una búsqueda anterior no pisa la vigente', () => {
    const { c, respuestas } = armar('');
    c.search = '0411'; c.buscarAhora();     // A
    c.search = '0412'; c.buscarAhora();     // B
    const [a, b] = respuestas;
    b.next({ rows: ['de 0412'] });
    a.next({ rows: ['de 0411'] });          // llega tarde
    a.error(new Error('500'));              // y una falla vieja tampoco pinta error
    expect(c.report()).toEqual({ rows: ['de 0412'] });
    expect(c.error()).toBeNull();
    expect(c.loading()).toBe(false);
  });
});

describe('[RE.90] una recarga no rehace las filas', () => {
  const FUENTE = readFileSync(join(__dirname, 'compras-entradas.component.ts'), 'utf8');

  it('la tabla de entradas rastrea cada fila por su entrada, no por el objeto', () => {
    const tabla = FUENTE.match(/<p-table \[value\]="rows\(\)"[^>]*>/)?.[0] ?? '';
    expect(tabla).toContain('[rowTrackBy]="porFila"');
    expect(FUENTE).toMatch(/readonly porFila = \(_i: number, c: EntradaRow\): string => this\.claveFila\(c\);/);
  });

  it('la clave distingue el mismo folio en dos sucursales (cada una lleva su consecutivo, RE.70)', () => {
    const c = Object.create(ComprasEntradasComponent.prototype) as ComprasEntradasComponent;
    const f = (sucursal: string) => ({ sucursal, folio: '0000411' }) as never;
    expect(c.claveFila(f('08'))).not.toBe(c.claveFila(f('06')));
    expect(c.claveFila(f('08'))).toBe(c.claveFila({ ...(f('08') as object), monto: 1 } as never));
  });
});
