/**
 * `[ECA.10.5]` El detalle de un grupo de notas del SAT con su marca — el MISMO en la pestaña «Notas del SAT» y en el
 * estado de cuenta. Se ejerce desde el DOM: marcar manda el payload de la pantalla, avisa a quien lo contiene, lo dice
 * junto al botón; el error se dice y no se avisa nada; el doble clic no manda dos; sin el permiso no hay botones.
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { NotaSatGrupo } from '@megadulces/contracts';

import { NotaSatDetalleComponent } from './nota-sat-detalle.component';
import { NotasSatMarcasService, type NotaSatMarcada } from '../notas-sat-marcas.service';
import { PermissionsService } from '../../../core/services/permissions.service';

const UUID = '00000000-0000-4000-8000-000000000088';
const grupo = (over: Partial<NotaSatGrupo> = {}): NotaSatGrupo => ({
  id: UUID, clase: 'C1', rfc: 'AAA010101AAA', emisor: 'PROVEEDOR', acreedores: ['CB005'], nombre: 'PROVEEDOR EN KEPLER',
  notas: [{ uuid: UUID, serie: 'NC', folio: '88', fecha: '2026-11-20', total: 1_200, en_contpaqi: true, revision: null }],
  facturas_cfdi: [{ uuid: 'cfdi-1', serie: 'F', folio: '10', fecha: '2026-11-10', total: 10_000 }],
  facturas_kepler: [{ acreedor: 'CB005', sucursal: '00', tipo: 20, sub: 1, folio: '0003499', fecha: '2026-11-11', referencia: null, importe: 10_000,
    saldo: 10_000, notas_aplicadas: 0, pagado_con_dinero: 0, cfdi_uuid: 'cfdi-1', forma: 'total' }],
  notas_sat: 1_200, notas_kepler: 0, capturado_de_menos: 0, falta: 1_200, en_saldo_abierto: 1_200, nota_kepler: null, ...over,
});

describe('[ECA.10.5] NotaSatDetalleComponent', () => {
  let fix: ComponentFixture<NotaSatDetalleComponent>;
  let http: HttpTestingController;
  const gestiona = signal(true);
  let marcados: NotaSatMarcada[];
  let sucios: boolean[];

  const txt = (): string => (fix.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const boton = (t: string): HTMLButtonElement | undefined =>
    (Array.from(fix.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find((b) => b.textContent?.includes(t));
  const montar = (g: NotaSatGrupo = grupo()) => {
    fix = TestBed.createComponent(NotaSatDetalleComponent);
    fix.componentRef.setInput('grupo', g);
    fix.componentInstance.sucio.subscribe((s) => sucios.push(s));
    fix.detectChanges();
  };

  beforeEach(() => {
    gestiona.set(true);
    marcados = [];
    sucios = [];
    TestBed.configureTestingModule({
      imports: [NotaSatDetalleComponent],
      providers: [
        provideZonelessChangeDetection(), provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionsService, useValue: { has: () => gestiona() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    // La marca guardada se anuncia por el servicio (lo escuchan la pestaña y el estado de cuenta).
    TestBed.inject(NotasSatMarcasService).cambios.subscribe((m) => marcados.push(m));
  });
  afterEach(() => http.verify());

  it('marcar manda el payload de la pantalla, avisa a quien lo contiene y lo dice junto al botón', () => {
    montar();
    expect(txt()).toContain('Faltan $1,200.00 y la factura todavía los debe');
    boton('Reclamada al proveedor')!.click();
    const req = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith(`/finance/sat-credit-notes/${UUID}/review`));
    expect(req.request.body).toEqual({ estado: 'reclamada_al_proveedor', motivo: '' });
    // ⛔ El doble clic no manda dos: mientras guarda, el segundo clic no sale.
    boton('Capturada en Kepler')!.click();
    http.expectNone((r) => r.method === 'PUT' && r.body?.estado === 'capturada_en_kepler');
    const revision = { estado: 'reclamada_al_proveedor' as const, motivo: null, por: 'Ana', el: '2026-12-05T16:00:00.000Z' };
    req.flush({ uuid: UUID, revision });
    fix.detectChanges();
    expect(marcados).toEqual([{ uuid: UUID, revision }]);
    expect(fix.nativeElement.querySelector('[role="status"]').textContent).toContain('NC88: reclamada al proveedor');
  });

  it('«No aplica» pide su motivo (3 letras o más), avisa que hay algo escrito y lo manda', () => {
    montar();
    boton('No aplica…')!.click();
    fix.detectChanges();
    expect(boton('Guardar «no aplica»')!.disabled).toBe(true);
    // Se TECLEA en el textarea (el camino ngModelChange → sucio que usa la persona).
    const ta = fix.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    ta.value = 'la canceló el SAT';
    ta.dispatchEvent(new Event('input'));
    fix.detectChanges();
    expect(sucios.at(-1)).toBe(true);
    expect(boton('Guardar «no aplica»')!.disabled).toBe(false);
    boton('Guardar «no aplica»')!.click();
    const req = http.expectOne((r) => r.method === 'PUT');
    expect(req.request.body).toEqual({ estado: 'no_aplica', motivo: 'la canceló el SAT' });
    req.flush({ uuid: UUID, revision: { estado: 'no_aplica', motivo: 'la canceló el SAT', por: 'Ana', el: '2026-12-05T16:00:00.000Z' } });
    expect(sucios.at(-1)).toBe(false); // guardado: ya no hay nada sin guardar
  });

  it('⛔ si el servidor no guarda, lo dice y NO avisa una marca que no existe', () => {
    montar();
    boton('Reclamada al proveedor')!.click();
    http.expectOne((r) => r.method === 'PUT').flush({ message: 'Escribe por qué no aplica' }, { status: 400, statusText: 'Bad Request' });
    fix.detectChanges();
    expect(marcados).toEqual([]);
    expect(fix.nativeElement.querySelector('[role="status"] .is-bad').textContent).toContain('No se guardó la marca de NC88');
    expect(boton('Reclamada al proveedor')!.disabled).toBe(false); // se puede volver a intentar
  });

  it('⛔ cerrar el panel a media marca NO la pierde: la petición termina y la pantalla se entera', () => {
    montar();
    boton('Reclamada al proveedor')!.click();
    const req = http.expectOne((r) => r.method === 'PUT');
    fix.destroy(); // Esc o clic afuera mientras viaja
    const revision = { estado: 'reclamada_al_proveedor' as const, motivo: null, por: 'Ana', el: '2026-12-05T16:00:00.000Z' };
    req.flush({ uuid: UUID, revision });
    expect(marcados).toEqual([{ uuid: UUID, revision }]);
  });

  it('quitar la marca avisa con revisión nula', () => {
    montar(grupo({ notas: [{ ...grupo().notas[0], revision: { estado: 'no_aplica', motivo: 'x y z', por: 'Ana', el: '2026-12-05T16:00:00.000Z' } }] }));
    expect(txt()).toContain('No aplica');
    boton('Quitar la marca')!.click();
    http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith(`/${UUID}/review`)).flush({ uuid: UUID, quitada: true });
    expect(marcados).toEqual([{ uuid: UUID, revision: null }]);
  });

  it('⛔ quien sólo puede VER no recibe botones; lo que no es «Kepler no la tiene» no se marca', () => {
    gestiona.set(false);
    montar();
    expect(boton('Reclamada al proveedor')).toBeUndefined();
    expect(txt()).toContain('La marca la pone quien prepara pagos');
    gestiona.set(true);
    montar(grupo({ clase: 'B', falta: null, en_saldo_abierto: null, nota_kepler: '00:55-0000123' }));
    expect(boton('Reclamada al proveedor')).toBeUndefined();
    expect(txt()).toContain('nota de crédito 0000123');
  });

  it('la liga al estado de cuenta sólo cuando se pide (dentro del estado de cuenta sobra)', () => {
    montar();
    expect(fix.nativeElement.querySelector('.nsd-liga')).toBeNull();
    fix.componentRef.setInput('ligaEstadoCuenta', true);
    fix.detectChanges();
    expect(fix.nativeElement.querySelector('.nsd-liga a').getAttribute('href')).toContain('acreedor=CB005');
  });
});
