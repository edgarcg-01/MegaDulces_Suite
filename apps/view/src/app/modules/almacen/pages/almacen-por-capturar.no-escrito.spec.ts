import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import type { CapturaKeplerResponse, KeplerNoEscritoFila, KeplerNoEscritoResponse } from '@megadulces/contracts';
import { AlmacenPorCapturarComponent } from './almacen-por-capturar.component';
import { PickingService } from '../../reparto/picking.service';
import { KeplerNoEscritoApi } from '../shared/kepler-no-escrito.api';
import { PermissionsService } from '../../../core/services/permissions.service';

/**
 * `[GP.12.3]` «Por capturar en Kepler», arriba: lo que la Suite no pudo escribir en Kepler. Se prueba por lo que LEE
 * Facturación: qué pedido, qué etapa, qué pasó, si se puede reintentar, y que «apagado» no se lea como «todo bien».
 */
const CAPTURA: CapturaKeplerResponse = {
  generado_en: new Date().toISOString(), kepler_al: new Date().toISOString(), dias: 30, sucursales: ['01'], sin_alcance: false,
  pedidos: [], capturados_antes: 0, sin_congelado: 0,
};
const F = (o: Partial<KeplerNoEscritoFila> = {}): KeplerNoEscritoFila => ({
  id: '11111111-1111-1111-1111-111111111111', etapa: 'surtido', sucursal: '01', code: 'UD4009-0991004', estado: 'rechazado',
  motivo: 'El pedido cambió en Kepler después de surtirlo (clave 70034 agregada)', intentos: 1,
  cuando: new Date(Date.now() - 40 * 60000).toISOString(), reintentado_por: null, reintentado_en: null, puede_reintentar: true, ...o,
});
const N = (o: Partial<KeplerNoEscritoResponse> = {}): KeplerNoEscritoResponse => ({
  generado_en: new Date().toISOString(), medido: true, sin_alcance: false, sucursales: ['01'], pendiente_min: 30,
  filas: [], interruptores: [
    { sucursal: '01', etapa: 'surtido', tipo: 'surtido_pedido', encendida: false, tope_dia: 1 },
    { sucursal: '01', etapa: 'checado', tipo: 'checado_pedido', encendida: false, tope_dia: 1 },
  ], ...o,
});

describe('AlmacenPorCapturarComponent · lo que la Suite no pudo escribir en Kepler (GP.12.3)', () => {
  let fix: ComponentFixture<AlmacenPorCapturarComponent>;
  let ne: { listar: ReturnType<typeof vi.fn>; reintentar: ReturnType<typeof vi.fn> };
  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const seccion = (): HTMLElement | null => el().querySelector('section.gp-ne');
  const texto = (): string => seccion()?.textContent?.replace(/\s+/g, ' ') ?? '';
  const botones = (t: string): HTMLButtonElement[] =>
    Array.from(seccion()?.querySelectorAll('button') ?? []).filter((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === t) as HTMLButtonElement[];

  async function montar(resp: KeplerNoEscritoResponse | 'falla', conBandeja = true, puedeReintentar = true): Promise<void> {
    ne = {
      listar: vi.fn(() => (resp === 'falla' ? throwError(() => ({ status: 500, error: { message: 'x' } })) : of(resp))),
      reintentar: vi.fn(() => of({ ya_estaba: false, estado: 'pendiente' })),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenPorCapturarComponent],
      providers: [{ provide: PickingService, useValue: { porCapturar: vi.fn(() => of(CAPTURA)) } }, { provide: PermissionsService, useValue: { has$: () => signal(puedeReintentar) } }, ...(conBandeja ? [{ provide: KeplerNoEscritoApi, useValue: ne }] : [])],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenPorCapturarComponent);
    fix.detectChanges();
  }
  afterEach(() => fix?.destroy());

  it('va ARRIBA de lo que hay que capturar a mano', async () => {
    await montar(N({ filas: [F()] }));
    const s = seccion()!;
    const regla = el().querySelector('.gp-rule')!;
    expect(s.compareDocumentPosition(regla) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('cada fila dice pedido, etapa, qué pasó, intentos y cuándo; rechazado y en duda se reintentan, lo que espera no', async () => {
    await montar(N({ filas: [
      F(),
      F({ id: '22222222-2222-2222-2222-222222222222', etapa: 'checado', code: 'UD4009-0991001', estado: 'en_duda', motivo: 'Kepler ya lo traía CHECADO' }),
      F({ id: '33333333-3333-3333-3333-333333333333', etapa: 'embarcado', code: 'UD4009-0991002', estado: 'pendiente', motivo: null, puede_reintentar: false }),
    ] }));
    const t = texto();
    expect(t).toContain('UD4009-0991004');
    expect(t).toContain('Surtido');
    expect(t).toContain('No se escribió');
    expect(t).toContain('clave 70034 agregada');
    expect(t).toContain('Checado');
    expect(t).toContain('Kepler ya lo traía: revisar');
    expect(t).toContain('Embarque');
    expect(t).toContain('Esperando turno');
    expect(t).toContain('En la fila');
    expect(botones('Reintentar')).toHaveLength(2);
  });

  it('⭐ sin ALMACEN_KEPLER_REINTENTAR (ley 8): ve la fila y su motivo, pero no hay botón; lo dice', async () => {
    await montar(N({ filas: [F()] }), true, false);
    expect(texto()).toContain('clave 70034 agregada');
    expect(botones('Reintentar')).toHaveLength(0);
    expect(texto()).toContain('Lo reintenta quien tiene el permiso');
  });

  it('⭐ prueba negativa: vacío con la escritura apagada lo DICE, no lo pinta como «nada pendiente»', async () => {
    await montar(N());
    expect(texto()).toContain('La escritura en Kepler está apagada en Padre Hidalgo');
    expect(texto()).not.toContain('Nada pendiente');
    expect(texto()).toContain('Escritura en Kepler apagada en todas tus sucursales');
  });

  it('vacío con la escritura encendida: nada pendiente, y dice qué escribe', async () => {
    await montar(N({ interruptores: [{ sucursal: '01', etapa: 'surtido', tipo: 'surtido_pedido', encendida: true, tope_dia: 1 }] }));
    expect(texto()).toContain('Nada pendiente');
    expect(texto()).toContain('Padre Hidalgo: escribe surtido');
  });

  it('sin las bandejas en la base: «Sin dato», no vacío', async () => {
    await montar(N({ medido: false }));
    expect(texto()).toContain('Sin dato');
    expect(texto()).not.toContain('Nada pendiente');
  });

  it('si no se pudo leer lo dice y deja reintentar la lectura', async () => {
    await montar('falla');
    expect(seccion()?.querySelector('[role="alert"]')).not.toBeNull();
    expect(botones('Reintentar')).toHaveLength(1);
  });

  it('⭐ Reintentar: el doble clic no repite, y luego relee la bandeja', async () => {
    await montar(N({ filas: [F()] }));
    const respuesta = new Subject<{ ya_estaba: boolean; estado: string }>();
    ne.reintentar.mockReturnValueOnce(respuesta);
    const b = botones('Reintentar')[0];
    b.click();
    b.click();
    fix.detectChanges();
    expect(ne.reintentar).toHaveBeenCalledTimes(1);
    expect(botones('Reintentar')[0].disabled).toBe(true);
    respuesta.next({ ya_estaba: false, estado: 'pendiente' });
    respuesta.complete();
    expect(ne.reintentar).toHaveBeenCalledWith('surtido', F().id);
    expect(ne.listar).toHaveBeenCalledTimes(2);
  });

  it('sin la bandeja provista (otra ruta) la sección no se pinta', async () => {
    await montar(N(), false);
    expect(seccion()).toBeNull();
  });
});
