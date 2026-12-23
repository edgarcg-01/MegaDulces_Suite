import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { UsoService } from '../../../core/services/uso.service';
import { LevantamientoService } from '../levantamiento.service';
import { LevantamientoComponent } from './levantamiento.component';

/**
 * `[NP.7.L.29]` La pantalla contesta «¿qué sigue?»: lo que falta se toca y empieza; lo que ya tiene foto dice que no
 * se repite y no se puede tocar; y un producto ya hecho lleva al siguiente que falta. Se monta la plantilla REAL.
 */
const sug = (sku: string, name: string) => ({ sku, name, unit_label: 'PAQ', unit_factor: 24 });
const fila = (sku: string, name: string, photo_status: string) => ({ sku, name, content: null, barcode: null, photo_status });
const escaneo = (o: object) => ({
  action: 'capturar', message: '', code: null, sku: 'A', name: 'PALETA', scanned: null, principal: { rung: 'dos', label: 'PAQ', factor: 24 },
  rungs: [], sheet_id: null, faces: [], faces_done: [], faces_skipped: [], reserved_until: null, candidates: [], ...o,
});

describe('[NP.7.L.29] Levantamiento: qué sigue', () => {
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let f: ComponentFixture<LevantamientoComponent>;
  let el: HTMLElement;
  const pintar = async () => { f.detectChanges(); await f.whenStable(); f.detectChanges(); };
  const boton = (texto: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(texto));

  async function montar(cambios: Record<string, ReturnType<typeof vi.fn>> = {}): Promise<void> {
    api = {
      contexto: vi.fn(() => of({ user: { name: 'Persona de prueba' } })),
      sugeridos: vi.fn(() => of({ rows: [sug('A', 'PALETA'), sug('B', 'BOMBON')], total: 2 })),
      buscar: vi.fn(() => of([fila('X', 'CHOCOLATE HECHO', 'tiene_foto'), fila('A', 'PALETA', 'falta'), fila('C', 'CHICLE', 'en_curso')])),
      escanear: vi.fn(() => of(escaneo({ sheet_id: 'f1', faces: ['frente'] }))),
      ...cambios,
    };
    await TestBed.configureTestingModule({
      imports: [LevantamientoComponent],
      providers: [
        provideRouter([]),
        { provide: LevantamientoService, useValue: api },
        { provide: AuthService, useValue: { user: () => ({ username: 'prueba' }) } },
        { provide: UsoService, useValue: { registrarFotoRechazada: vi.fn() } },
      ],
    }).compileComponents();
    f = TestBed.createComponent(LevantamientoComponent);
    el = f.nativeElement as HTMLElement;
    await pintar();
  }
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ tocar un producto que falta empieza su captura (antes no hacía nada)', async () => {
    await montar();
    boton('BOMBON')?.click();
    await pintar();
    expect(api['escanear']).toHaveBeenCalledWith({ sku: 'B' });
    expect(el.querySelector('h1')?.textContent).toContain('¿Es este producto?');
  });

  it('⭐ el buscador separa: lo que ya tiene foto no es un botón y dice que no se repite', async () => {
    await montar();
    boton('Buscar producto')?.click();
    await pintar();
    expect(boton('CHOCOLATE HECHO')).toBeUndefined();
    expect(el.textContent).toContain('CHOCOLATE HECHO');
    expect(el.textContent).toContain('Ya tienen foto, no se vuelven a tomar');
    expect(boton('PALETA')).toBeDefined();
    expect(boton('CHICLE')?.textContent).toContain('Alguien la está tomando');
  });

  it('⭐ uno ya hecho: dice que no se repite, sale de los que faltan y ofrece el SIGUIENTE, no el mismo', async () => {
    await montar({ escanear: vi.fn(() => of(escaneo({ action: 'en_revision' }))) });
    boton('PALETA')?.click();
    await pintar();
    const hoja = el.querySelector('.lv-hoja');
    expect(hoja?.textContent).toContain('No se vuelve a tomar foto');
    expect(hoja?.querySelector('.lv-sigue')?.textContent).toContain('BOMBON');
    expect(el.querySelector('.lv-falta')?.textContent?.replace(/\s+/g, ' ')).toMatch(/1 producto sin foto/);
  });

  it('⛔ negativa: si alguien más lo está tomando, sigue contando como que falta', async () => {
    await montar({ escanear: vi.fn(() => of(escaneo({ action: 'apartado_por_otro' }))) });
    boton('PALETA')?.click();
    await pintar();
    expect(el.querySelector('.lv-falta')?.textContent).toContain('2');
    expect(el.querySelector('.lv-sigue')?.textContent).toContain('BOMBON');
  });

  it('⭐ una sola barra: buscar y escanear juntos; lo escaneado abre el producto, no una lista', async () => {
    await montar();
    expect(el.querySelectorAll('.lv-barra .lv-search')).toHaveLength(1);
    expect(boton('Escanear')?.closest('.lv-search')).toBe(boton('Buscar producto')?.closest('.lv-search'));
    await (f.componentInstance as unknown as { escanear(c: string): Promise<void> }).escanear('7501000000001');
    await pintar();
    expect(api['escanear']).toHaveBeenCalledWith({ code: '7501000000001' });
    expect(api['buscar']).not.toHaveBeenCalled();
    expect(el.querySelector('.lv-prod-nm')?.textContent).toContain('PALETA');
  });

  it('un código con Enter en el buscador abre el producto; un nombre con Enter no se manda como código', async () => {
    await montar();
    boton('Buscar producto')?.click();
    await pintar();
    const teclear = async (v: string) => {
      const i = el.querySelector('input[type=search]') as HTMLInputElement;
      i.value = v;
      i.dispatchEvent(new Event('input'));
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await pintar();
    };
    await teclear('paleta');
    expect(api['escanear']).not.toHaveBeenCalled();
    await teclear('7501000000001');
    expect(api['escanear']).toHaveBeenCalledWith({ code: '7501000000001' });
    expect(el.querySelector('.lv-prod-nm')?.textContent).toContain('PALETA');
  });

  it('sin ninguno por tomar: lo dice, y no ofrece un siguiente', async () => {
    await montar({ sugeridos: vi.fn(() => of({ rows: [], total: 0 })), escanear: vi.fn(() => of(escaneo({ action: 'ya_esta' }))) });
    expect(el.textContent).toContain('No hay productos por fotografiar');
    await (f.componentInstance as unknown as { escanear(c: string): Promise<void> }).escanear('750');
    await pintar();
    expect(el.querySelector('.lv-hoja')).not.toBeNull();
    expect(el.querySelector('.lv-sigue')).toBeNull();
  });

  it('⛔ negativa: si la lista falla, es un error, no «No hay productos por fotografiar»', async () => {
    await montar({ sugeridos: vi.fn(() => throwError(() => new Error('x'))) });
    expect(el.textContent).toContain('No se pudo cargar el levantamiento');
    expect(el.textContent).not.toContain('No hay productos por fotografiar');
  });

  it('el nombre de la persona que no carga no tumba la lista', async () => {
    await montar({ contexto: vi.fn(() => throwError(() => new Error('x'))) });
    expect(boton('PALETA')).toBeDefined();
  });

  it('«Ver más» no repite un producto que ya estaba en la lista', async () => {
    const sugeridos = vi.fn()
      .mockReturnValueOnce(of({ rows: [sug('A', 'PALETA'), sug('B', 'BOMBON')], total: 3 }))
      .mockReturnValueOnce(of({ rows: [sug('B', 'BOMBON'), sug('D', 'OBLEA')], total: 3 }));
    await montar({ sugeridos });
    boton('Ver más')?.click();
    await pintar();
    expect([...el.querySelectorAll('.lv-res .lv-item-nm')].map((x) => x.textContent)).toEqual(['PALETA', 'BOMBON', 'OBLEA']);
  });
});
