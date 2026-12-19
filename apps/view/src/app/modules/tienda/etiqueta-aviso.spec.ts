import { Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALL_SECTIONS, LabelComponent, LabelModel, RenglonEtiqueta } from './components/label.component';
import { avisoFuera, nombreDeRenglon } from './etiqueta-aviso';

/**
 * `[ETQ-AVISO.1]` Lo que la cola dice cuando un renglón no cabe en el papel.
 *
 * El caso real: ALMENDRA CONFITADA 10 KG / PROVIDENCIA (30540), con los precios de prod del
 * 2026-11-25 (iguales en las 9 plazas). Una promotora vio «⚠ 1 no entra» con 500 g y con kilo en
 * grande y lo leyó como «este producto no pasa». La etiqueta salía completa: lo que cedía era el
 * mayoreo de la caja de 10 kg (desde 3, a 1.7 % de descuento).
 */
const ALMENDRA_10KG: LabelModel = {
  product_id: 'p-30540', sku: '30540', name: 'ALMENDRA CONFITADA 10 KG / PROVIDENCIA', content: '10 kg',
  barcode: null, barcode_format: null,
  piece_price: 62.62, wholesale_piece_min_qty: 3, wholesale_piece_price: 60.21,
  pack_size: null, pack_price: null, wholesale_pack_price: null, wholesale_pack_min_qty: null,
  box_size: 20, box_price: 1098.17, unit_base: '500', sold_by_kg: false,
  presentaciones: [
    { unidad: '500', factor: 1, origen: 'base', contenido: '500 g', precio_lista: 62.62, mayoreo_precio: 60.21, mayoreo_desde: 3, mayoreo_veredicto: 'ok' },
    { unidad: 'KG', factor: 2, origen: 'ranura', contenido: '1 kg', precio_lista: 120.42, mayoreo_precio: 111.74, mayoreo_desde: 3, mayoreo_veredicto: 'ok' },
    { unidad: 'CJA', factor: 20, origen: 'ranura', contenido: '10 kg', precio_lista: 1098.17, mayoreo_precio: 1079.87, mayoreo_desde: 3, mayoreo_veredicto: 'ok' },
  ],
} as LabelModel;

/** La etiqueta como la crea la cola: instancia sin vista, sólo se le pregunta. */
function etiqueta(model: LabelModel, hero: string | null): LabelComponent {
  const etq = runInInjectionContext(TestBed.inject(Injector), () => new LabelComponent());
  etq.model = model;
  etq.hero = hero as LabelComponent['hero'];
  etq.show = ALL_SECTIONS;
  return etq;
}

describe('[ETQ-AVISO.1] el aviso de la cola dice QUÉ se queda fuera', () => {
  for (const hero of ['500', 'KG']) {
    it(`30540 con ${hero} en grande: sólo cae el mayoreo de la caja, y lo dice sin alarma`, () => {
      const etq = etiqueta(ALMENDRA_10KG, hero);
      expect(etq.renglonesFuera.map((r) => r.clave)).toEqual(['CJA|mayoreo']);
      // ⭐ El medio kilo y el kilo SÍ salen: son los precios que la promotora buscaba.
      const salen = etq.renglones.map((r) => r.clave);
      expect(salen).toContain('CJA|lista');
      expect(salen.some((c) => c.startsWith(hero === '500' ? 'KG|' : '500|'))).toBe(true);

      const aviso = avisoFuera(etq.renglonesFuera)!;
      expect(aviso.soloMayoreo).toBe(true);
      expect(aviso.texto).toBe('Sale sin el mayoreo de caja 10\u00a0kg');
      expect(aviso.detalle).toContain('todos sus precios');
      expect(aviso.detalle).toContain('desde 3, a $1,079.87 c/u');
    });
  }

  it('⛔ NEGATIVA: ningún precio grande lo quita — por eso el consejo viejo («ponla en grande») era falso', () => {
    for (const hero of ['500', 'KG', 'CJA']) {
      expect(etiqueta(ALMENDRA_10KG, hero).renglonesOcultos).toBe(1);
    }
  });

  it('con 4 renglones o menos no hay aviso', () => {
    const sinCaja = { ...ALMENDRA_10KG, presentaciones: ALMENDRA_10KG.presentaciones!.slice(0, 2) } as LabelModel;
    expect(avisoFuera(etiqueta(sinCaja, '500').renglonesFuera)).toBeNull();
  });

  it('si cae un PRECIO DE LISTA es advertencia, y nombra la unidad que falta', () => {
    const lista: RenglonEtiqueta = {
      clave: 'CJA|lista', unidad: 'Caja', unidadPlural: 'cajas', contenido: '10 kg', precio: 1098.17,
      mayoreo: false, desde: null, realce: false, descuento: 0, factor: 20,
    };
    const aviso = avisoFuera([lista])!;
    expect(aviso.soloMayoreo).toBe(false);
    expect(aviso.texto).toBe('No cabe el precio de caja 10\u00a0kg');
    expect(aviso.detalle).toContain('ponla en grande');
  });

  it('el nombre no repite lo que ya dice el rótulo («500 g 500 g», «kg 1 kg»)', () => {
    const r = (unidad: string, contenido: string | null): RenglonEtiqueta => ({
      clave: unidad, unidad, unidadPlural: unidad, contenido, precio: 1, mayoreo: true, desde: 3, realce: false, descuento: 0, factor: 1,
    });
    expect(nombreDeRenglon(r('500 g', '500 g'))).toBe('500\u00a0g');
    expect(nombreDeRenglon(r('Kg', '1 kg'))).toBe('kg');
    expect(nombreDeRenglon(r('Caja', '10 kg'))).toBe('caja 10\u00a0kg');
    expect(nombreDeRenglon(r('Caja', null))).toBe('caja');
  });

  it('la cifra no se separa de su unidad («caja 10 / kg» en la columna angosta), el rótulo sí puede', () => {
    const r: RenglonEtiqueta = {
      clave: 'CJA|mayoreo', unidad: 'Caja', unidadPlural: 'cajas', contenido: '10 kg', precio: 1, mayoreo: true, desde: 3, realce: false, descuento: 0, factor: 20,
    };
    const nombre = nombreDeRenglon(r);
    expect(nombre).not.toMatch(/\d /); // ningún espacio partible después de una cifra
    expect(nombre.split(' ')).toEqual(['caja', '10\u00a0kg']);
  });

  it('⛔ la cola ya no pinta «N no entra» ni el consejo que no funciona', () => {
    const page = readFileSync(join(__dirname, 'pages', 'tienda-etiquetas.component.ts'), 'utf8');
    expect(page).toContain('{{ fuera.texto }}');
    expect(page).toContain('[class.etqp-ocultos--info]="fuera.soloMayoreo"');
    expect(page).not.toContain("'entra' : 'entran'");
    expect(page).not.toContain('Pone en grande la que te falte');
  });
});
