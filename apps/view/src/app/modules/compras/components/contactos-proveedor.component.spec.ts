import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import type { ContactoProveedor, ContactosDelProveedor } from '@megadulces/contracts';
import { ContactosProveedorComponent } from './contactos-proveedor.component';
import { ContactosProveedorService } from '../contactos-proveedor.service';

/** `[PQ.3.32]` La sección «Contactos» de la ficha del proveedor, montada (DC65–DC67). */
const c = (papel: ContactoProveedor['papel'], o: Partial<ContactoProveedor> = {}): ContactoProveedor => ({
  papel, guardado: false, nombre: null, email: null, whatsapp: null, actualizado_por: null, actualizado: null, ...o,
});
const datos = (o: Partial<ContactosDelProveedor> = {}): ContactosDelProveedor => ({
  supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba',
  contactos: [
    c('ejecutivo', { guardado: true, nombre: 'Ana López', email: 'ana@prov.mx', whatsapp: '523312345678', actualizado_por: 'Beto', actualizado: '2026-12-04T18:00:00Z' }),
    c('cobranza'), c('mercadotecnia'), c('gerente'),
  ],
  kepler: { measured: true, correo: 'ventas@kepler.mx', telefonos: ['33 1111 2222'], note: 'Kepler no dice de quién son.' },
  ...o,
});

function montar(o: { editar?: boolean; error?: boolean } = {}) {
  const api = {
    leer: vi.fn(() => (o.error ? throwError(() => ({ status: 500 })) : of(datos()))),
    guardar: vi.fn(() => of(datos({ contactos: [datos().contactos[0], c('cobranza', { guardado: true, nombre: 'Luis', whatsapp: '525512345678' }), c('mercadotecnia'), c('gerente')] }))),
  };
  TestBed.configureTestingModule({ imports: [ContactosProveedorComponent], providers: [{ provide: ContactosProveedorService, useValue: api }] });
  const f = TestBed.createComponent(ContactosProveedorComponent);
  f.componentRef.setInput('codigo', 'PRV01');
  f.componentRef.setInput('proveedor', 'Dulcería de Prueba');
  f.componentRef.setInput('puedeEditar', o.editar ?? true);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, api };
}
const texto = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('[PQ.3.32] Contactos del proveedor', () => {
  it('la respuesta y los cuatro papeles, en orden; el que no tiene a nadie lo dice', () => {
    const { el } = montar();
    expect(texto(el.querySelector('.cp-respuesta'))).toBe('1 de 4 papeles con contacto; 1 con correo.');
    const filas = [...el.querySelectorAll('.cp-fila')];
    expect(filas.map((x) => texto(x.querySelector('.cp-papel')))).toEqual(['Ejecutivo de ventas', 'Cobranza', 'Mercadotecnia', 'Gerente']);
    expect(texto(filas[0])).toContain('Ana López');
    expect(texto(filas[0])).toContain('WhatsApp 33 1234 5678');
    expect(texto(filas[0])).toContain('Lo corrigió Beto el vie 4 dic.');
    expect(texto(filas[1])).toContain('Sin contacto · Recibe el aviso de pago para hacer el complemento.');
  });

  it('el correo y el WhatsApp se abren para escribirle', () => {
    const { el } = montar();
    const ligas = [...el.querySelectorAll('.cp-fila')][0].querySelectorAll('a');
    expect(ligas[0].getAttribute('href')).toBe('mailto:ana@prov.mx');
    expect(ligas[1].getAttribute('href')).toMatch(/^https:\/\/wa\.me\/523312345678\?text=/);
    expect(ligas[1].getAttribute('rel')).toBe('noopener');
  });

  it('lo de Kepler al final, con su advertencia', () => {
    const { el } = montar();
    const subs = [...el.querySelectorAll('.cp > .cp-sub, app-load-state .cp-sub')].map(texto);
    expect(subs.some((s) => s.startsWith('En Kepler: correo ventas@kepler.mx · tel. 33 1111 2222.') && s.includes('Kepler no dice de quién son.'))).toBe(true);
  });

  it('sin la llave de agendar no hay botones (DC67)', () => {
    const { el } = montar({ editar: false });
    expect(el.querySelectorAll('.cp-fila button').length).toBe(0);
  });

  it('corregir: el diálogo arranca con lo que hay; un correo mal escrito se dice y NO se manda', () => {
    const { c: comp, api } = montar();
    comp.abrir(datos().contactos[0]);
    expect([comp.fNombre, comp.fCorreo, comp.fWhatsapp]).toEqual(['Ana López', 'ana@prov.mx', '33 1234 5678']);
    expect(comp.titulo()).toBe('Ejecutivo de ventas · Dulcería de Prueba');
    comp.fCorreo = 'ana@';
    comp.guardar();
    expect(comp.errorDlg()).toBe('El correo no tiene forma de correo (nombre@dominio.com).');
    expect(api.guardar).not.toHaveBeenCalled();
  });

  it('agregar: manda el papel con lo escrito, pinta lo que contestó la API y lo anuncia', () => {
    const { f, c: comp, el, api } = montar();
    comp.abrir(datos().contactos[1]);
    comp.fNombre = 'Luis';
    comp.fWhatsapp = '55 1234 5678';
    comp.guardar();
    f.detectChanges();
    expect(api.guardar).toHaveBeenCalledWith('PRV01', 'cobranza', { nombre: 'Luis', email: '', whatsapp: '55 1234 5678' });
    expect(comp.dlg()).toBe(false);
    expect(texto([...el.querySelectorAll('.cp-fila')][1])).toContain('Luis');
    expect(el.querySelector('.cp-aviso')?.getAttribute('role')).toBe('status');
    expect(texto(el.querySelector('.cp-aviso'))).toBe('Cobranza: guardado.');
  });

  it('si no se pudo leer, se dice y se puede reintentar (nunca cuatro «Sin contacto» falsos)', () => {
    const { el } = montar({ error: true });
    expect(el.querySelectorAll('.cp-fila').length).toBe(0);
    expect(texto(el)).toContain('leer los contactos del proveedor');
  });
});
