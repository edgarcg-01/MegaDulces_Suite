import { readFileSync } from 'node:fs';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { coincideMultiToken } from '../../../shared/util';
import { warehouseName } from '@megadulces/contracts';
import { textoBuscable } from './finanzas-limites-sin-capturar.busqueda';

/**
 * ⛔ Se lee el ARCHIVO, no `Component.toString()`.
 *
 * El `toString()` de la clase devuelve SOLO su cuerpo: el decorador con `template` y `styles` no
 * entra. Con ese instrumento, las aserciones sobre la plantilla no fallaban — pasaban **en falso**,
 * porque `not.toContain('Guardar')` se cumple trivialmente sobre un texto que no tiene plantilla.
 * Lo cazó la primera corrida: 2 de 10 verdes eran falsos verdes.
 */
const FUENTE = readFileSync(join(__dirname, 'finanzas-limites-sin-capturar.component.ts'), 'utf8');

const FILA = {
  sucursal: '07', cliente: 'C2100', nombre: 'ABARROTES PÉREZ',
  plazo_dias: 15, pedidos_30d: 12, ultimo_pedido: '2026-12-02',
};

describe('[GP.A.3.e] la búsqueda es la canónica, y encuentra por cualquier forma del dato', () => {
  it('⛔ no se inventa un filtro: el componente llama a coincideMultiToken', () => {
    expect(FUENTE).toContain('coincideMultiToken(textoBuscable(f), q)');
    expect(FUENTE).not.toContain('.includes(q)'); // el `.includes()` propio que D.8 marca
  });

  it('dos palabras en cualquier orden, y sin teclear la tilde', () => {
    expect(coincideMultiToken(textoBuscable(FILA), 'perez abarrotes')).toBe(true);
  });

  it('también por la clave con la que se busca en Kepler', () => {
    expect(coincideMultiToken(textoBuscable(FILA), 'c2100')).toBe(true);
  });

  it('⭐ y por el NOMBRE de la sucursal, que es lo único que la persona conoce', () => {
    const nombre = warehouseName(FILA.sucursal);
    // Control: si warehouseName devolviera el código tal cual, la aserción de abajo sería vacua.
    expect(nombre).not.toBe(FILA.sucursal);
    expect(coincideMultiToken(textoBuscable(FILA), nombre)).toBe(true);
    expect(coincideMultiToken(textoBuscable(FILA), FILA.sucursal)).toBe(true);
  });

  it('una palabra que no está no coincide (control negativo del filtro)', () => {
    expect(coincideMultiToken(textoBuscable(FILA), 'perez zamora')).toBe(false);
  });

  it('una ficha sin nombre no revienta', () => {
    expect(() => textoBuscable({ ...FILA, nombre: null })).not.toThrow();
  });
});

describe('[GP.A.3.e] la pantalla SEÑALA, no captura', () => {
  it('⛔ no ofrece ningún guardar: la Suite no escribe kdud (D1-b)', () => {
    const plantilla = FUENTE;
    for (const prohibido of ['Guardar', 'guardar(', 'ngSubmit', 'http.post', 'http.put']) {
      expect(plantilla).not.toContain(prohibido);
    }
  });

  it('dice en pantalla dónde se captura, para no dejar a la persona sin siguiente paso', () => {
    expect(FUENTE).toContain('El límite se captura en Kepler');
  });
});

describe('[GP.A.3.e] reglas de la casa', () => {
  it('⛔ la sucursal se NOMBRA, nunca se numera: la celda pasa por warehouseName', () => {
    expect(FUENTE).toContain('warehouseName(code)');
    expect(FUENTE).toContain('sucursal(f.sucursal)');
  });

  it('declara :host display block, sin el cual la página no llena el ancho', () => {
    expect(FUENTE).toContain(':host { display: block; }');
  });

  it('usa las piezas del sistema y no una tabla cruda', () => {
    expect(FUENTE).toContain('surf-table surf-table--plain');
    expect(FUENTE).toContain('app-load-state');
    expect(FUENTE).not.toContain('<table');
  });

  it('la celda numérica y su encabezado llevan comm-num', () => {
    expect(FUENTE).toContain('<th scope="col" class="comm-num">Pedidos 30 d</th>');
    expect(FUENTE).toContain('<td class="comm-num">{{ f.pedidos_30d }}</td>');
  });

  it('no hay emojis en lo que se PINTA (los del comentario no cuentan)', () => {
    // Se mira solo el template: la compuerta del repo prohibe emojis en la UI, no en el codigo.
    const tpl = tramoDe(FUENTE, 'template: `', 'styles: [`');
    expect(tpl.length).toBeGreaterThan(200); // control: si el recorte fallara, la asercion seria vacua
    expect(/[🌀-🫿☀-➿]/u.test(tpl)).toBe(false);
  });
});

describe('[GP.A.3.e] orden y universo', () => {
  it('cada fila lleva a los pedidos detenidos de ESA sucursal (liga al proceso vecino)', () => {
    expect(FUENTE).toContain("routerLink]=\"['/finanzas/cartera/por-autorizar']\"");
    expect(FUENTE).toContain('queryParams]="{ sucursal: f.sucursal }"');
  });

  it('el vacío no es un error: dice que todos tienen su límite', () => {
    expect(FUENTE).toContain('Todos tienen su límite capturado');
  });

  it('una fecha ausente se declara «sin dato», nunca se dibuja una falsa', () => {
    expect(FUENTE).toContain("return 'sin dato'");
  });
});
