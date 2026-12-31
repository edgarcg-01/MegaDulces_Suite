/** `[PQ.112.23]` Cerrar con algo sin escanear (DR46): cuánto falta, qué pasa con cada respuesta, y nada se cierra sin escoger. */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CierreDeLaOcResponse, RenglonQueFalta } from '@megadulces/contracts';
import { AndenCerrarRecepcionComponent, type QueConLoQueFalta } from './anden-cerrar-recepcion.component';

const falta = (sku: string, van: number, de: number, por = 20): RenglonQueFalta =>
  ({ sku, nombre: `CARAMELO ${sku}`, unidad_base: 'PAQ', van: van * por, de: de * por, van_en: { cajas: van, sueltas: 0, kilos: null, base: van * por }, de_en: { cajas: de, sueltas: 0, kilos: null, base: de * por }, por_caja: por });
const V = {
  sucursal: '01', folio: '0000700', cierre: null, escribe_la_suite: true, vale: null, vales: 0, diferencias: [], entrada: null,
  renglones: [{ sku: 'T1', nombre: 'CARAMELO T1', recibido: 240, unidad_base: 'PAQ' }],
  avance: { completos: 0, productos: 4, escaneados: 1, de_mas: 0, cajas: { van: 12, de: 80 } },
  faltan: [falta('T1', 12, 20), falta('T2', 0, 20), falta('T3', 0, 20), falta('T4', 0, 20)],
} as unknown as CierreDeLaOcResponse;

describe('AndenCerrarRecepcionComponent', () => {
  let fixture: ComponentFixture<AndenCerrarRecepcionComponent>;
  let contesto: QueConLoQueFalta[];
  const el = () => fixture.nativeElement as HTMLElement;
  const texto = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const primaria = () => el().querySelector<HTMLButtonElement>('.rc-pie button')!;
  const opciones = () => Array.from(el().querySelectorAll<HTMLInputElement>('input[type=radio]')).map((x) => x.value);
  const titulos = () => Array.from(el().querySelectorAll('.cr-op b')).map((x) => x.textContent);
  function montar(v: Partial<CierreDeLaOcResponse> = {}, entradas: Record<string, unknown> = {}): void {
    fixture = TestBed.createComponent(AndenCerrarRecepcionComponent);
    contesto = [];
    fixture.componentInstance.contesta.subscribe((r) => contesto.push(r));
    for (const [k, x] of Object.entries({ v: { ...V, ...v }, proveedor: 'CARAMELOS DEL SUR SA DE CV', ...entradas })) fixture.componentRef.setInput(k, x);
    fixture.detectChanges();
  }
  const escoger = (r: string) => { el().querySelector<HTMLInputElement>(`input[value="${r}"]`)!.dispatchEvent(new Event('change')); fixture.detectChanges(); };

  beforeEach(async () => { await TestBed.configureTestingModule({ imports: [AndenCerrarRecepcionComponent] }).compileComponents(); });
  afterEach(() => fixture?.destroy());

  it('⭐ dice cuánto falta y de qué, y la suma de la lista es la del título', () => {
    montar();
    expect(texto()).toContain('Faltan 68 cajas por escanear');
    expect(texto()).toContain('Van 12 de 80. Puedes cerrar aunque falte su vale: Compras lo captura después.');
    expect(Array.from(el().querySelectorAll('.rc-fila-n')).map((x) => x.textContent)).toEqual(['12 de 20 cajas', '0 de 20 cajas', '0 de 20 cajas', '0 de 20 cajas']);
    expect((20 - 12) + 20 * 3).toBe(68);
    expect(texto()).toContain('¿Qué pasa con esas 68?');
  });

  it('⛔ sin escoger no se cierra; cada respuesta cambia lo que hace el botón', () => {
    montar();
    expect(primaria().disabled).toBe(true);
    primaria().click();
    expect(contesto).toEqual([]);
    for (const [r, b] of [['escanear', 'Seguir escaneando'], ['despues', 'Dejarla abierta'], ['no_llegaron', 'Cerrar recepción']] as const) {
      escoger(r);
      expect(primaria().textContent).toContain(b);
      primaria().click();
    }
    expect(contesto).toEqual(['escanear', 'despues', 'no_llegaron']);
    expect(texto()).toContain('Se cierra con 12 y Compras recibe el aviso de las 68.');
  });

  it('⛔ «sin etiqueta» sólo con vale: sin él no hay con qué decir que están aquí', () => {
    montar();
    expect(opciones()).toEqual(['escanear', 'despues', 'no_llegaron']);
    fixture.destroy();
    montar({ vale: { folio: '0001200', estado: 'F' } as CierreDeLaOcResponse['vale'], vales: 1 });
    expect(opciones()).toEqual(['escanear', 'sin_etiqueta', 'despues', 'no_llegaron']);
    expect(texto()).toContain('Van 12 de 80 del vale 0001200.');
  });

  it('⭐ si Kepler ya tiene la entrada: lo dice, y ya no se ofrece que venga después', () => {
    montar({
      vale: { folio: '0001200', estado: 'F' } as CierreDeLaOcResponse['vale'], vales: 1, entrada: '0001100', avance: { completos: 1, productos: 3, escaneados: 1, de_mas: 0, cajas: null },
      faltan: [{ ...falta('S1', 0, 1), unidad_base: 'PZA', van: 0, de: 348, van_en: { cajas: 0, sueltas: 0, kilos: null, base: 0 }, de_en: { cajas: 1, sueltas: 156, kilos: null, base: 348 }, por_caja: 192 }, { ...falta('S2', 0, 1), unidad_base: 'PZA', van: 0, de: 348, van_en: null, de_en: null, por_caja: null }],
    });
    expect(texto()).toContain('Faltan 2 productos por escanear');
    expect(texto()).toContain('Kepler ya tiene su entrada, la 0001100, con 3 productos. Aquí sólo escaneaste 1.');
    expect(Array.from(el().querySelectorAll('.rc-fila-n')).map((x) => x.textContent).slice(0, 2)).toEqual(['0 de 348 piezas', '0 de 348 piezas']);
    expect(titulos()).toEqual(['Están aquí, los escaneo', 'Están aquí, sin etiqueta', 'No llegaron']);
    expect(texto()).toContain('Kepler los tiene como recibidos.');
  });

  it('⭐ los completos se nombran si caben; si no, se cuentan', () => {
    const completo = (sku: string) => ({ sku, nombre: `CARAMELO ${sku}`, recibido: 40, unidad_base: 'PAQ' });
    montar({ renglones: [...V.renglones, completo('C1')] as CierreDeLaOcResponse['renglones'] });
    expect(texto()).toContain('CARAMELO C1');
    fixture.destroy();
    montar({ renglones: [...V.renglones, completo('C1'), completo('C2')] as CierreDeLaOcResponse['renglones'] });
    expect(texto()).not.toContain('CARAMELO C1');
    expect(texto()).toContain('Otros 2 productos ya están completos.');
  });

  it('falta una sola caja: se habla de una', () => {
    montar({ avance: { completos: 0, productos: 1, escaneados: 1, de_mas: 0, cajas: { van: 19, de: 20 } }, faltan: [falta('T1', 19, 20)] });
    expect(texto()).toContain('Falta 1 caja por escanear');
    expect(titulos()).toEqual(['Está aquí, la escaneo', 'Viene después', 'Ya no va a llegar']);
  });

  it('⛔ si otra persona también recibe, se avisa antes de cerrar; y el error del servidor se ve', () => {
    montar({}, { tambienReciben: 'Luis F.', error: 'Se registró algo más: revísalo otra vez.' });
    expect(texto()).toContain('También recibe Luis F. y lo que no haya guardado ya no entra.');
    expect(el().querySelector('[role=alert]')!.textContent).toContain('Se registró algo más');
  });
});
