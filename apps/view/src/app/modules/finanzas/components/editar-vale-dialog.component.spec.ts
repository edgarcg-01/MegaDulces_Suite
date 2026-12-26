import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import type { ResultadoDeEdicion } from '@megadulces/contracts';
import { EditarValeDialogComponent, type ValeAEditar } from './editar-vale-dialog.component';
import { ComprobacionesService } from '../comprobaciones.service';

/**
 * `[GX.116]` El diálogo con que el dueño corrige su vale mientras nadie lo aprueba.
 *
 * Lo que cuida: que no se guarde sin cambio o sin porqué (la misma regla que el servidor), que la forma de pago y los
 * archivos pasen la misma compuerta que la captura, que viaje SÓLO lo que cambió (el servidor rechaza lo demás), que
 * un archivo nuevo tome el primer rol libre, que el doble clic no guarde dos veces y que un error no cierre el diálogo.
 */
const MOTIVO = 'me equivoqué en la forma de pago';

const VALE: ValeAEditar = {
  id: 'v1', folio_solicitud: 'EJ-0570', proveedor: 'FERRETERIA EJEMPLO', importe: 1250, fecha_gasto: '2026-12-11',
  sucursal: '02', comentarios: 'Focos para bodega', forma_pago: 'efectivo', forma_pago_detalle: null,
  files: [{ role: 'comprobante_1', url: 'k/ticket.jpg', name: 'ticket.jpg' }],
};

function archivo(nombre: string): File {
  return new File(['%PDF-1.4'], nombre, { type: 'application/pdf' });
}

describe('[GX.116] EditarValeDialogComponent', () => {
  let c: EditarValeDialogComponent;
  let svc: { editar: ReturnType<typeof vi.fn>; uploadFile: ReturnType<typeof vi.fn> };

  const leer = () => vi.waitFor(() => {
    if (c.nuevos().some((n) => !n.subido && !n.dataUri)) throw new Error('todavía leyendo');
  }, { timeout: 5000, interval: 5 });

  beforeEach(async () => {
    svc = {
      editar: vi.fn(() => of({ id: 'v1', status: 'recibida', ediciones: 1 } satisfies ResultadoDeEdicion)),
      uploadFile: vi.fn((_d: string, role: string) => of({ role, url: `k/${role}.pdf`, kind: 'pdf' })),
    };
    await TestBed.configureTestingModule({
      imports: [EditarValeDialogComponent],
      providers: [{ provide: ComprobacionesService, useValue: svc }],
    }).compileComponents();
    const fix = TestBed.createComponent(EditarValeDialogComponent);
    c = fix.componentInstance;
    fix.componentRef.setInput('vale', VALE);
    fix.detectChanges();
  });

  it('arranca con lo guardado y, sin cambio, no deja guardar y dice por qué', () => {
    expect(c.concepto()).toBe('Focos para bodega');
    expect(c.forma()).toBe('efectivo');
    expect(c.archivos()).toHaveLength(1);
    expect(c.falta()).toBe('No cambiaste nada: el vale ya dice eso.');
  });

  it('con un cambio pide el porqué (D5), con la misma regla que el servidor', () => {
    c.concepto.set('Focos LED para bodega');
    expect(c.falta()).toMatch(/por qué lo corriges/);
    c.motivo.set('corto');
    expect(c.falta()).toMatch(/al menos 10 letras/);
    c.motivo.set(MOTIVO);
    expect(c.falta()).toBeNull();
  });

  it('⛔ tarjeta sin sus 4 dígitos no pasa (la compuerta de la captura); con ellos, sí', () => {
    c.forma.set('tarjeta');
    c.motivo.set(MOTIVO);
    expect(c.falta()).toMatch(/exige su dato/);
    c.detalle.set('1234');
    expect(c.falta()).toBeNull();
  });

  it('⛔ quitar el único archivo no pasa: el vale se quedaría sin respaldo', () => {
    c.quitar('k/ticket.jpg');
    c.motivo.set(MOTIVO);
    expect(c.falta()).toMatch(/al menos un archivo/);
  });

  it('manda SÓLO lo que cambió, con el porqué', () => {
    c.concepto.set('Focos LED para bodega');
    c.motivo.set(MOTIVO);
    c.guardar();
    expect(svc.editar).toHaveBeenCalledTimes(1);
    expect(svc.editar).toHaveBeenCalledWith('v1', { motivo: MOTIVO, comentarios: 'Focos LED para bodega' });
  });

  it('al cambiar la forma de pago viajan la forma y su dato, y nada más', () => {
    c.forma.set('tarjeta');
    c.detalle.set('1234');
    c.motivo.set(MOTIVO);
    c.guardar();
    expect(svc.editar).toHaveBeenCalledWith('v1', { motivo: MOTIVO, forma_pago: 'tarjeta', forma_pago_detalle: '1234' });
  });

  it('un archivo nuevo sube en el primer rol libre y viaja junto con los que se quedan', async () => {
    c.onFilePicked({ currentFiles: [archivo('factura.pdf')] });
    await leer();
    c.motivo.set('agrego la factura que llegó');
    expect(c.falta()).toBeNull();
    c.guardar();
    expect(svc.uploadFile).toHaveBeenCalledTimes(1);
    expect(svc.uploadFile.mock.calls[0][1]).toBe('comprobante_2');
    const cuerpo = svc.editar.mock.calls[0][1];
    expect(cuerpo.files.map((f: { role: string }) => f.role)).toEqual(['comprobante_1', 'comprobante_2']);
    expect(cuerpo.comentarios).toBeUndefined();
  });

  it('⛔ el doble clic no guarda dos veces', () => {
    const respuesta = new Subject<ResultadoDeEdicion>();
    svc.editar.mockReturnValue(respuesta);
    const avisos: ResultadoDeEdicion[] = [];
    c.editado.subscribe((r) => avisos.push(r));
    c.concepto.set('Focos LED para bodega');
    c.motivo.set(MOTIVO);
    c.guardar();
    c.guardar(); // el servidor todavía no contesta
    expect(svc.editar).toHaveBeenCalledTimes(1);
    respuesta.next({ id: 'v1', status: 'recibida', ediciones: 1 });
    expect(avisos).toEqual([{ id: 'v1', status: 'recibida', ediciones: 1 }]);
  });

  it('⛔ si el servidor lo rechaza, el diálogo sigue abierto, dice por qué y no avisa éxito', () => {
    svc.editar.mockReturnValue(throwError(() => ({ status: 409, error: { message: 'Ya lo revisaron: no se puede modificar.' } })));
    const avisos: ResultadoDeEdicion[] = [];
    c.editado.subscribe((r) => avisos.push(r));
    c.open.set(true);
    c.concepto.set('Focos LED para bodega');
    c.motivo.set(MOTIVO);
    c.guardar();
    expect(c.open()).toBe(true);
    expect(c.saving()).toBe(false);
    expect(c.error()).toMatch(/Ya lo revisaron/);
    expect(avisos).toHaveLength(0);
  });

  it('cancelar con algo escrito pregunta antes de descartar', () => {
    c.open.set(true);
    c.concepto.set('otra cosa');
    c.pedirCerrar();
    expect(c.confirmClose()).toBe(true);
    expect(c.open()).toBe(true);
    c.descartar();
    expect(c.open()).toBe(false);
    expect(c.concepto()).toBe('Focos para bodega');
  });
});
