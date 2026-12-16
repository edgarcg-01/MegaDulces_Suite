import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { IngresosSubirDialogComponent } from './ingresos-subir-dialog.component';

/** `[PU.22]` Subir el Excel: un clic, una petición; un archivo con errores los enseña con su renglón y no se da por guardado. */
describe('[PU.22] IngresosSubirDialogComponent', () => {
  let fixture: ComponentFixture<IngresosSubirDialogComponent>;
  let c: IngresosSubirDialogComponent;
  let http: HttpTestingController;
  let subidos = 0;
  const elige = (f: File) => c.alElegir({ target: { files: [f], value: 'x' } } as unknown as Event);
  const post = (r: { method: string; url: string }) => r.method === 'POST' && r.url.endsWith('/income-forecast/drafts');
  const texto = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [IngresosSubirDialogComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    fixture = TestBed.createComponent(IngresosSubirDialogComponent);
    c = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    subidos = 0;
    c.subido.subscribe(() => subidos++);
    c.abrir();
    fixture.detectChanges();
  });
  afterEach(() => { http.verify(); fixture.destroy(); });

  it('⭐ manda el archivo en base64 con su nombre y su nota, una sola vez aunque se haga doble clic', async () => {
    elige(new File(['hola'], 'estimado.xlsx'));
    c.nota.set('  con lo cobrado a nov  ');
    const primero = c.guardar();
    void c.guardar();
    await primero; // ya leyó el archivo y mandó la petición
    const p = http.expectOne(post);
    expect(p.request.body).toEqual({ file_base64: btoa('hola'), file_name: 'estimado.xlsx', note: 'con lo cobrado a nov' });
    c.cerrar();
    expect(c.visible()).toBe(true); // mientras sube no se cierra
    p.flush({});
    expect([c.visible(), subidos]).toEqual([false, 1]);
  });

  it('⛔ NEGATIVA: un archivo con errores los lista con su renglón, cuenta los que no caben y no avisa que subió', async () => {
    elige(new File(['x'], 'malo.xlsx'));
    await c.guardar();
    const problemas = Array.from({ length: 14 }, (_, i) => ({ fila: i === 0 ? null : i + 1, motivo: `motivo ${i}` }));
    http.expectOne(post).flush({ message: 'El archivo tiene 14 errores y no se guardó', problemas }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(texto()).toContain('El archivo tiene 14 errores y no se guardó');
    expect(texto()).toContain('Renglón 2: motivo 1');
    expect(texto()).toContain('y 2 más');
    expect(texto()).not.toContain('motivo 12');
    expect([c.visible(), subidos, c.ocupado()]).toEqual([true, 0, false]);
    elige(new File(['y'], 'corregido.xlsx')); // al elegir otro, los errores del anterior se quitan
    expect(c.falla()).toBeNull();
  });

  it('⛔ NEGATIVA: un archivo demasiado grande ni siquiera se manda', async () => {
    elige(new File([new Uint8Array(1_400_001)], 'enorme.xlsx'));
    expect(c.archivo()).toBeNull();
    await c.guardar();
    expect(c.falla()?.message).toContain('pesa más de 1.4 MB');
  });

  it('sin permiso lo dice con palabras de Finanzas, no de bodega', async () => {
    elige(new File(['x'], 'a.xlsx'));
    await c.guardar();
    http.expectOne(post).flush({ message: 'Permisos dinámicos insuficientes' }, { status: 403, statusText: 'Forbidden' });
    expect(c.falla()?.message).toBe('Tu usuario no tiene permiso para subir el estimado. Pídeselo a un administrador.');
  });
});
