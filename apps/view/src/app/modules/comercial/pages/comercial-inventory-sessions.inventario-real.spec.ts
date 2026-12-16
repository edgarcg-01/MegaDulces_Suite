import { readFileSync } from 'fs';
import { join } from 'path';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { motivoParaNoAbrir, type FormAbrir } from './comercial-inventory-sessions.component';
import { MOTIVO_REAL_APAGADO, realApagadoParaEsteFolio } from './inventario-real';

/**
 * ⭐ `[ICR.R6c]` (D43, Edgar 2026-12-16) «Abrir folio» dice ANTES de llenar el diálogo que el inventario real está
 * apagado en esa sucursal, y quien tiene la llave lo enciende ahí mismo con su porqué. El servidor lo niega igual
 * (409 `INVENTARIO_REAL_APAGADO`, `inventario-real.it.spec.ts`).
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const total: FormAbrir = { almacen: 'w1', tipo: 'full', metodo: 'trece_mas_trece', capitan: 'u1', umbral: null, umbralAck: false, abcCargando: false, abcTotal: 0, abcClaseValida: false };
const ciclico: FormAbrir = { ...total, tipo: 'cycle', capitan: null, umbral: 3, abcTotal: 40, abcClaseValida: true };

describe('[ICR.R6c] ¿choca el folio con el interruptor?', () => {
  it('⛔ un total real choca sólo si se SABE apagado (o sin tabla)', () => {
    expect(realApagadoParaEsteFolio({ tipo: 'full', prueba: false, estado: 'apagado' })).toBe(true);
    expect(realApagadoParaEsteFolio({ tipo: 'full', prueba: false, estado: 'sin_tabla' })).toBe(true);
    expect(realApagadoParaEsteFolio({ tipo: 'full', prueba: false, estado: 'encendido' })).toBe(false);
    expect(realApagadoParaEsteFolio({ tipo: 'full', prueba: false, estado: 'no_aplica' })).toBe(false);
  });

  it('CONTROL: sin leer todavía no se frena (decide el servidor); la prueba y el cíclico nunca', () => {
    expect(realApagadoParaEsteFolio({ tipo: 'full', prueba: false, estado: null })).toBe(false);
    expect(realApagadoParaEsteFolio({ tipo: 'full', prueba: true, estado: 'apagado' })).toBe(false);
    expect(realApagadoParaEsteFolio({ tipo: 'cycle', prueba: false, estado: 'apagado' })).toBe(false);
  });
});

describe('[ICR.R6c] «Abrir» apagado dice por qué', () => {
  it('⛔ un total real donde está apagado no se abre, y el motivo dice qué hacer', () => {
    expect(motivoParaNoAbrir({ ...total, realApagado: true })).toBe(MOTIVO_REAL_APAGADO);
    expect(MOTIVO_REAL_APAGADO).toContain('Folio de prueba');
  });

  it('el método se pide antes; marcar «Folio de prueba» lo destraba', () => {
    expect(motivoParaNoAbrir({ ...total, metodo: null, realApagado: true })).toBe('Elige el método: 13+13 o dos vueltas.');
    expect(motivoParaNoAbrir({ ...total, realApagado: true, prueba: true, anaquelesPrueba: 1 })).toBeNull();
  });

  it('CONTROL: encendido, y el cíclico, siguen como antes', () => {
    expect(motivoParaNoAbrir({ ...total, realApagado: false })).toBeNull();
    expect(motivoParaNoAbrir({ ...ciclico, realApagado: true })).toBeNull();
  });
});

describe('[ICR.R6c] el cableado de la pantalla', () => {
  const fuente = readFileSync(join(__dirname, 'comercial-inventory-sessions.component.ts'), 'utf8').replace(/\r/g, '');
  const servicio = readFileSync(join(__dirname, '..', 'comercial.service.ts'), 'utf8').replace(/\r/g, '');
  // El tramo revienta nombrando el ancla que falte, en vez de medir el resto del archivo (ley 9: la pieza compartida).
  const metodo = (nombre: string) => tramoDe(fuente, `\n  ${nombre}(`, '\n  }\n');

  it('«Abrir» se apaga con el estado leído del almacén elegido', () => {
    expect(fuente).toContain('realApagado: realApagadoParaEsteFolio({ tipo: this.formType(), prueba: this.formPrueba(), estado: this.realEstado()?.estado })');
  });

  it('cambiar de almacén vuelve a leer el interruptor, y lo de otro almacén no se pinta', () => {
    expect(metodo('onAlmacenChange')).toContain('this.cargarReal();');
    const cargar = metodo('cargarReal');
    expect(cargar).toContain('this.realEstado.set(null);');
    expect(cargar).toContain('if (this.formWarehouse() === wh) this.realEstado.set(r);');
  });

  it('⛔ encender exige el porqué; apagar no', () => {
    const cambiar = metodo('cambiarReal');
    expect(cambiar).toContain('if (encendida && !nota) return;');
    expect(fuente).toContain('[disabled]="!realNota().trim()" (click)="cambiarReal(true)"');
    expect(fuente).toContain('(click)="cambiarReal(false)"');
  });

  it('el aviso y el botón de encender salen sólo donde toca, y el botón sólo con la llave', () => {
    expect(fuente).toContain("@if (realEstado()?.estado === 'apagado' || realEstado()?.estado === 'sin_tabla') {");
    expect(fuente).toContain("@if (puedeHabilitarReal() && realEstado()?.estado === 'apagado') {");
    expect(fuente).toContain('Permission.COMMERCIAL_INVENTORY_HABILITAR_REAL');
  });

  it('el servicio lee y cambia en la misma ruta del servidor', () => {
    expect(servicio).toContain('this.http.get<EstadoDeLaSucursal>(`${this.base}/inventory/counts/real/${encodeURIComponent(warehouseId)}`)');
    expect(servicio).toContain('this.http.put<EstadoDeLaSucursal>(`${this.base}/inventory/counts/real/${encodeURIComponent(warehouseId)}`, body)');
  });
});
