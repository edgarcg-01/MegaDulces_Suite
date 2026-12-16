import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { ContactosDelDia, ProveedorPorAvisar } from '@megadulces/contracts/finance/contactos-de-cobranza';
import { ContactosCobranzaDialogComponent } from './contactos-cobranza-dialog.component';

/**
 * `[PGP.261]` La captura de contactos de cobranza del día. Cuida lo que no se puede perder ni mandar mal: sólo viaja lo
 * que cambió, un dato mal escrito no llega al servidor, con cambios no se cierra solo y un rechazo no borra lo tecleado.
 *
 * Vectores SINTÉTICOS (el repo es público).
 */
const DIA = '2099-04-10';
const prov = (codigo: string, o: Partial<ProveedorPorAvisar> = {}): ProveedorPorAvisar =>
  ({ codigo, nombre: `PROVEEDOR ${codigo}`, pagos: 1, contacto: null, kepler: { correo: null, telefonos: [] }, ...o });
const dia = (proveedores: ProveedorPorAvisar[], o: Partial<ContactosDelDia> = {}): ContactosDelDia =>
  ({ fecha: DIA, proveedores, sin_proveedor: { pagos: 0, beneficiarios: [] }, kepler_medido: true, ...o });

describe('[PGP.261] ContactosCobranzaDialogComponent', () => {
  let fixture: ComponentFixture<ContactosCobranzaDialogComponent>;
  let c: ContactosCobranzaDialogComponent;
  let http: HttpTestingController;
  const abrir = (d: ContactosDelDia) => {
    c.abrir(DIA, 'vie 10 abr');
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith(`/finance/payment-contacts/${DIA}`)).flush(d);
    fixture.detectChanges();
  };
  const put = () => http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/finance/payment-contacts'));
  const texto = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ContactosCobranzaDialogComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    fixture = TestBed.createComponent(ContactosCobranzaDialogComponent);
    c = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });
  afterEach(() => { http.verify(); fixture.destroy(); });

  it('⭐ abre diciendo a cuántos les falta, con un campo por dato y su proveedor en la etiqueta', () => {
    abrir(dia([prov('A'), prov('B', { pagos: 2, contacto: { nombre: null, email: 'b@b.mx', whatsapp: null } })]));
    expect(texto()).toContain('1 de 2 proveedores sin correo ni WhatsApp.');
    expect(texto()).toContain('2 pagos');
    const campo = document.querySelector<HTMLInputElement>('#cc-email-B');
    expect(campo?.value).toBe('b@b.mx');
    expect(document.querySelector('label[for="cc-email-B"]')?.textContent).toContain('PROVEEDOR B');
    expect(c.editados()).toEqual([]);
  });

  it('⭐ manda SÓLO lo que cambió y, al guardar, lo deja como quedó en el servidor', () => {
    abrir(dia([prov('A'), prov('B', { contacto: { nombre: 'Ana', email: 'b@b.mx', whatsapp: '523511234567' } })]));
    const avisos: unknown[] = [];
    c.guardado.subscribe(() => avisos.push(1));
    c.cambiar('A', 'email', ' Cobranza@A.mx ');
    c.cambiar('B', 'whatsapp', '');
    expect(c.textoGuardar()).toBe('Guardar 2 contactos');
    c.guardar();
    const p = put();
    expect(p.request.body).toEqual({ contactos: [{ codigo: 'A', email: 'Cobranza@A.mx' }, { codigo: 'B', whatsapp: null }] });
    c.guardar(); // el segundo clic no manda otra petición
    p.flush({ guardados: [{ codigo: 'A', contacto: { nombre: null, email: 'cobranza@a.mx', whatsapp: null } }, { codigo: 'B', contacto: { nombre: 'Ana', email: 'b@b.mx', whatsapp: null } }], fallidos: [] });
    expect(c.filas()[0].texto.email).toBe('cobranza@a.mx');
    expect(c.editados()).toEqual([]);
    expect(c.mensaje()).toEqual({ texto: 'Se guardaron 2 contactos.', mal: false });
    expect(c.resumen()).toBe('Los 2 proveedores de este día ya tienen contacto.');
    expect(avisos.length).toBe(1);
  });

  it('volver a escribir lo que ya estaba no cuenta como cambio', () => {
    abrir(dia([prov('A', { contacto: { nombre: null, email: 'a@a.mx', whatsapp: '523511234567' } })]));
    c.cambiar('A', 'email', 'otro@a.mx');
    expect(c.bloqueado()).toBe(true);
    c.cambiar('A', 'email', 'a@a.mx');
    expect(c.editados()).toEqual([]);
    expect(c.bloqueado()).toBe(false);
  });

  it('⛔ NEGATIVA: un dato mal escrito no llega al servidor y se dice en su campo', () => {
    abrir(dia([prov('A'), prov('B')]));
    c.cambiar('A', 'email', 'a@a.mx');
    c.cambiar('B', 'whatsapp', '12345');
    c.guardar();
    fixture.detectChanges();
    http.expectNone((r) => r.method === 'PUT');
    expect(document.querySelector('#cc-whatsapp-B-e')?.textContent).toMatch(/10 dígitos/);
    expect(document.querySelector('#cc-whatsapp-B')?.getAttribute('aria-invalid')).toBe('true');
    expect(c.mensaje()?.mal).toBe(true);
    c.cambiar('B', 'whatsapp', '3511234567');
    expect(c.errores()).toEqual({});
  });

  it('⭐ lo de Kepler se propone, se copia con un botón y no se guarda solo', () => {
    abrir(dia([prov('A', { kepler: { correo: 'k@a.mx', telefonos: ['523511112233'] } })]));
    expect(c.editados()).toEqual([]);
    expect(texto()).toContain('Kepler no dice de quién es cada dato');
    const boton = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Usar k@a.mx'));
    boton?.click();
    fixture.detectChanges();
    expect(c.editados()).toEqual([{ codigo: 'A', email: 'k@a.mx' }]);
    expect(c.propuestas(c.filas()[0]).map((x) => x.campo)).toEqual(['whatsapp']);
    http.expectNone((r) => r.method === 'PUT');
  });

  it('⛔ con cambios no se cierra solo: pregunta antes de tirar lo escrito, esté donde esté el foco', () => {
    const boton = (s: string) => [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === s);
    const escape = (desde: EventTarget) => { desde.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); fixture.detectChanges(); };
    abrir(dia([prov('A')]));
    c.cambiar('A', 'nombre', 'Ana');
    fixture.detectChanges();
    expect(c.bloqueado()).toBe(true);
    for (const desde of [document.body, document.querySelector('#cc-nombre-A') as Element]) {
      escape(desde);
      expect(c.visible()).toBe(true);
      expect(c.filas()[0].texto.nombre).toBe('Ana');
      expect(texto()).toContain('¿Descartar? Se pierde lo que escribiste.');
      boton('Seguir escribiendo')?.click();
      fixture.detectChanges();
      expect(texto()).not.toContain('¿Descartar?');
    }
    const ev = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    boton('Cerrar')?.click();
    fixture.detectChanges();
    expect(c.visible()).toBe(true);
    boton('Descartar')?.click();
    fixture.detectChanges();
    expect(c.visible()).toBe(false);
    // Al volver a abrir no queda nada de lo descartado.
    abrir(dia([prov('A')]));
    expect(c.filas()[0].texto.nombre).toBe('');
    escape(document.body);
    expect(c.visible()).toBe(false);
  });

  it('⛔ un rechazo se dice en su renglón y no borra lo que se escribió; los demás quedan', () => {
    abrir(dia([prov('A'), prov('B')]));
    c.cambiar('A', 'email', 'a@a.mx');
    c.cambiar('B', 'email', 'b@b.mx');
    c.guardar();
    put().flush({ guardados: [{ codigo: 'A', contacto: { nombre: null, email: 'a@a.mx', whatsapp: null } }], fallidos: [{ codigo: 'B', motivo: 'Esa clave no es de un proveedor.' }] });
    fixture.detectChanges();
    expect(c.editados()).toEqual([{ codigo: 'B', email: 'b@b.mx' }]);
    expect(texto()).toContain('Esa clave no es de un proveedor.');
    expect(c.mensaje()?.texto).toBe('Se guardó 1 contacto. 1 no se guardó: revisa los marcados.');
  });

  it('⛔ si el servidor falla, lo escrito sigue ahí; si falla la carga, se dice y se reintenta', () => {
    abrir(dia([prov('A')]));
    c.cambiar('A', 'email', 'a@a.mx');
    c.guardar();
    put().flush(null, { status: 500, statusText: 'x' });
    expect(c.mensaje()?.mal).toBe(true);
    expect(c.editados().length).toBe(1);
    expect(c.guardando()).toBe(false);
    c.cargar();
    http.expectOne((r) => r.method === 'GET').flush({ message: 'Falta aplicar la migración.' }, { status: 503, statusText: 'x' });
    fixture.detectChanges();
    expect(texto()).toContain('Falta aplicar la migración.');
  });

  it('lo que no es de un proveedor se nombra, y sin la ficha de Kepler se dice', () => {
    abrir(dia([prov('A')], { sin_proveedor: { pagos: 2, beneficiarios: ['ARRENDADORA'] }, kepler_medido: false }));
    expect(texto()).toContain('2 pagos no son de un proveedor (ARRENDADORA)');
    expect(texto()).toContain('No se pudo leer la ficha de Kepler');
  });
});
