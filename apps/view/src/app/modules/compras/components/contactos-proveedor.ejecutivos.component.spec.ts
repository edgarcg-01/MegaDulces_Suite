import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { ContactoProveedor, ContactosDelProveedor, SucursalDeCompra } from '@megadulces/contracts';
import { ContactosProveedorComponent } from './contactos-proveedor.component';
import { ContactosProveedorService } from '../contactos-proveedor.service';

/**
 * `[PQ.3.33]` La sección «Contactos» con varios ejecutivos, cada uno con sus sucursales, montada (anexo C §10.28; DC69,
 * DC70). El caso del pedido: uno ve La Piedad y Zamora, el otro Morelia.
 */
const S: SucursalDeCompra[] = [
  { code: '00', nombre: 'CEDIS', plaza: 'Corporativo' },
  { code: '01', nombre: 'Padre Hidalgo', plaza: 'La Piedad' },
  { code: '02', nombre: 'La Piedad Abastos', plaza: 'La Piedad' },
  { code: '05', nombre: 'Zamora Centro', plaza: 'Zamora' },
  { code: '06', nombre: 'Canindo', plaza: 'Zamora' },
  { code: '07', nombre: 'Morelia Madero', plaza: 'Morelia' },
  { code: '08', nombre: 'Morelia Abastos', plaza: 'Morelia' },
];
const c = (papel: ContactoProveedor['papel'], o: Partial<ContactoProveedor> = {}): ContactoProveedor => ({
  papel, id: null, sucursales: papel === 'ejecutivo' ? [] : null, guardado: false, nombre: null, email: null, whatsapp: null,
  actualizado_por: null, actualizado: null, ...o,
});
const ANA = c('ejecutivo', { id: 'id-ana', guardado: true, nombre: 'Ana López', email: 'ana@prov.mx', sucursales: ['01', '02', '05', '06'] });
const BETO = c('ejecutivo', { id: 'id-beto', guardado: true, nombre: 'Beto Ruiz', whatsapp: '524433221100', sucursales: ['07', '08'] });
const datos = (o: { ejes?: ContactoProveedor[]; admite?: boolean; medida?: boolean } = {}): ContactosDelProveedor => ({
  supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba',
  contactos: [...(o.ejes ?? [ANA, BETO]), c('cobranza'), c('mercadotecnia'), c('gerente')],
  kepler: { measured: true, correo: null, telefonos: [], note: '' },
  cobertura: { measured: o.medida ?? true, admite_varios: o.admite ?? true, sucursales: o.medida === false ? [] : S },
});

function montar(d: ContactosDelProveedor, editar = true) {
  const api = {
    leer: vi.fn(() => of(d)),
    guardar: vi.fn(() => of(d)),
    agregarEjecutivo: vi.fn(() => of(d)),
    corregirEjecutivo: vi.fn(() => of(d)),
  };
  TestBed.configureTestingModule({ imports: [ContactosProveedorComponent], providers: [{ provide: ContactosProveedorService, useValue: api }] });
  const f = TestBed.createComponent(ContactosProveedorComponent);
  f.componentRef.setInput('codigo', 'PRV01');
  f.componentRef.setInput('proveedor', 'Dulcería de Prueba');
  f.componentRef.setInput('puedeEditar', editar);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, api };
}
const texto = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('[PQ.3.33] Contactos del proveedor con varios ejecutivos', () => {
  it('cada ejecutivo en su renglón con a quién atiende en palabras; debajo, lo que queda sin nadie; los demás papeles después', () => {
    const { el } = montar(datos());
    const filas = [...el.querySelectorAll('.cp-fila')];
    expect(filas.map((x) => texto(x.querySelector('.cp-papel')))).toEqual(['Ejecutivo de ventas', 'Ejecutivo de ventas', 'Cobranza', 'Mercadotecnia', 'Gerente']);
    expect(texto(filas[0].querySelector('.cp-atiende'))).toBe('Atiende La Piedad y Zamora');
    expect(texto(filas[1].querySelector('.cp-atiende'))).toBe('Atiende Morelia');
    const extra = el.querySelector('.cp-extra');
    expect(texto(extra?.querySelector('.cp-falta') ?? null)).toBe('Sin ejecutivo: CEDIS');
    // Va entre el último ejecutivo y la cobranza.
    expect(extra?.previousElementSibling).toBe(filas[1]);
    expect(extra?.nextElementSibling).toBe(filas[2]);
    expect(texto(el.querySelector('.cp-respuesta'))).toBe('1 de 4 papeles con contacto; 1 con correo.');
  });

  it('NEGATIVA: ninguna sucursal se escribe con su número en la sección', () => {
    const { el } = montar(datos());
    expect(texto(el.querySelector('.cp-lista'))).not.toMatch(/\b0\d\b/);
  });

  it('«Agregar otro ejecutivo» sólo si la ficha ya admite varios y quien mira puede corregir', () => {
    expect(montar(datos()).el.querySelector('.cp-extra button')).not.toBeNull();
    TestBed.resetTestingModule();
    expect(montar(datos({ admite: false })).el.querySelector('.cp-extra button')).toBeNull();
    TestBed.resetTestingModule();
    expect(montar(datos(), false).el.querySelector('.cp-extra button')).toBeNull();
  });

  it('uno solo y sin sucursales se ve como siempre: sin «Atiende», sin «Sin ejecutivo»', () => {
    const solo = c('ejecutivo', { id: 'id-ana', guardado: true, nombre: 'Ana López' });
    const { el } = montar(datos({ ejes: [solo], admite: false }));
    expect(el.querySelector('.cp-atiende')).toBeNull();
    expect(el.querySelector('.cp-extra')).toBeNull();
  });

  it('corregir a Beto: sus sucursales marcadas; las de Ana, apagadas y su nombre una vez por plaza; se manda por su id con las sucursales', () => {
    const { c: comp, f, api } = montar(datos());
    comp.abrir(BETO);
    f.detectChanges();
    expect(comp.fSucursales()).toEqual(['07', '08']);
    const casillas = [...document.body.querySelectorAll('.cp-sucursales .cp-casilla')].map(texto);
    expect(casillas).toContain('La Piedad · la atiende Ana López');
    expect(casillas).toContain('Padre Hidalgo');
    expect(casillas.filter((x) => x.includes('la atiende'))).toEqual(['La Piedad · la atiende Ana López', 'Zamora · la atiende Ana López']);
    expect(casillas).toContain('CEDIS');
    // La Piedad la atiende Ana: marcar la plaza no le quita nada.
    const laPiedad = comp.grupos().find((g) => g.plaza === 'La Piedad');
    expect(laPiedad?.sucursales.every((s) => s.ocupadaPor === 'Ana López')).toBe(true);
    if (laPiedad) comp.marcarTodaLaPlaza(laPiedad, true);
    expect(comp.fSucursales()).toEqual(['07', '08']);
    comp.fSucursales.set(['00', '07', '08']);
    comp.guardar();
    expect(api.corregirEjecutivo).toHaveBeenCalledWith('PRV01', 'id-beto', { nombre: 'Beto Ruiz', email: '', whatsapp: '44 3322 1100', sucursales: ['00', '07', '08'] });
    expect(api.guardar).not.toHaveBeenCalled();
  });

  it('agregar otro: el diálogo vacío, pide nombre (el mismo porqué que la API) y se manda como nuevo', () => {
    const { c: comp, api } = montar(datos());
    comp.abrirNuevo();
    expect(comp.nuevo()).toBe(true);
    expect([comp.fNombre, comp.fCorreo, comp.fWhatsapp]).toEqual(['', '', '']);
    comp.fCorreo = 'carla@prov.mx';
    comp.guardar();
    expect(comp.errorDlg()).toBe('Para agregar un ejecutivo escribe su nombre.');
    expect(api.agregarEjecutivo).not.toHaveBeenCalled();
    comp.fNombre = 'Carla Díaz';
    comp.fSucursales.set(['00']);
    comp.guardar();
    expect(api.agregarEjecutivo).toHaveBeenCalledWith('PRV01', { nombre: 'Carla Díaz', email: 'carla@prov.mx', whatsapp: '', sucursales: ['00'] });
  });

  it('sin la lista de sucursales: no hay casillas, se dice, y se corrige sin tocarle las sucursales', () => {
    const { c: comp, f, api } = montar(datos({ medida: false }));
    comp.abrir(ANA);
    f.detectChanges();
    expect(document.body.querySelector('.cp-sucursales')).toBeNull();
    expect(texto(document.body)).toContain('No se pudo cargar la lista de sucursales');
    comp.guardar();
    expect(api.corregirEjecutivo).toHaveBeenCalledWith('PRV01', 'id-ana', { nombre: 'Ana López', email: 'ana@prov.mx', whatsapp: '' });
  });

  it('mientras la ficha no admite varios: el ejecutivo se corrige como antes, sin casillas (no dicen «ninguna» donde la ficha dice «todas»)', () => {
    const solo = c('ejecutivo', { id: 'id-ana', guardado: true, nombre: 'Ana López', email: 'ana@prov.mx' });
    const { c: comp, f, api } = montar(datos({ ejes: [solo], admite: false }));
    comp.abrir(solo);
    f.detectChanges();
    expect(document.body.querySelector('.cp-sucursales')).toBeNull();
    expect(comp.titulo()).toBe('Ejecutivo de ventas · Dulcería de Prueba');
    comp.guardar();
    expect(api.guardar).toHaveBeenCalledWith('PRV01', 'ejecutivo', { nombre: 'Ana López', email: 'ana@prov.mx', whatsapp: '' });
    expect(api.corregirEjecutivo).not.toHaveBeenCalled();
    expect(api.agregarEjecutivo).not.toHaveBeenCalled();
  });

  it('sin ninguna marcada, el diálogo dice qué significa: el único atiende todas; con otro, se queda sin sucursales', () => {
    const solo = c('ejecutivo', { id: 'id-ana', guardado: true, nombre: 'Ana López' });
    const { c: comp, f } = montar(datos({ ejes: [solo] }));
    comp.abrir(solo);
    f.detectChanges();
    expect(texto(document.body.querySelector('.cp-sucursales'))).toContain('Ninguna marcada: atiende todas.');
    comp.abrirNuevo();
    f.detectChanges();
    expect(texto(document.body.querySelector('.cp-sucursales'))).toContain('Ninguna marcada: queda sin sucursales asignadas.');
    comp.fSucursales.set(['00']);
    f.detectChanges();
    expect(texto(document.body.querySelector('.cp-sucursales'))).not.toContain('Ninguna marcada');
  });

  it('el alta dice que es nuevo y no ofrece quitar lo que no existe; corregir sí lo ofrece', () => {
    const { c: comp, f } = montar(datos());
    comp.abrirNuevo();
    f.detectChanges();
    expect(comp.titulo()).toBe('Nuevo ejecutivo · Dulcería de Prueba');
    expect(texto(document.body)).not.toContain('Deja los tres vacíos para quitarlo');
    comp.abrir(BETO);
    f.detectChanges();
    expect(texto(document.body)).toContain('Deja los tres vacíos para quitarlo');
  });

  it('con dos ejecutivos, el lector de pantalla distingue a quién corrige cada botón; los botones no usan el color de acción', () => {
    const { el } = montar(datos());
    const botones = [...el.querySelectorAll('.cp-fila button')];
    expect(botones.slice(0, 2).map((b) => b.getAttribute('aria-label'))).toEqual(['Corregir a Ana López, Ejecutivo de ventas', 'Corregir a Beto Ruiz, Ejecutivo de ventas']);
    expect(botones[2].getAttribute('aria-label')).toBe('Agregar el contacto de Cobranza');
    expect([...el.querySelectorAll('.cp-lista button')].every((b) => b.classList.contains('p-button-secondary'))).toBe(true);
  });

  it('los demás papeles siguen por el camino de siempre', () => {
    const { c: comp, api } = montar(datos());
    comp.abrir(datos().contactos[2]);
    comp.fNombre = 'Luis';
    comp.guardar();
    expect(api.guardar).toHaveBeenCalledWith('PRV01', 'cobranza', { nombre: 'Luis', email: '', whatsapp: '' });
    expect(api.corregirEjecutivo).not.toHaveBeenCalled();
  });
});
