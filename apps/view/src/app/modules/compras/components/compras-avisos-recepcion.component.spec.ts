import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { ConfirmationService, MessageService, type Confirmation } from 'primeng/api';
import { BehaviorSubject, NEVER, of, throwError } from 'rxjs';
import type { EsperaACompras } from '@megadulces/contracts';
import { RecepcionOcService } from '../../almacen/recepcion-oc.service';
import { AndenOrdenDetenidaComponent } from '../../almacen/anden/components/anden-orden-detenida.component';
import { AndenOrdenHechaComponent } from '../../almacen/anden/components/anden-orden-hecha.component';
import { By } from '@angular/platform-browser';
import { ReceivingClaimsService } from '../receiving-claims.service';
import { ComprasAvisosRecepcionComponent } from './compras-avisos-recepcion.component';

const DIA = 86_400_000;
const caso = (id: string, o: Partial<EsperaACompras> = {}): EsperaACompras => ({
  id, clase: 'entro_con_otra', sucursal: '01', oc_folio: `900${id}`, proveedor_nombre: `PROVEEDOR ${id}`, motivo: 'entro_con_otra',
  texto: 'Lo que se recibió parece haber entrado ya con la OC 9009.', desde: new Date(Date.now() - 2 * DIA).toISOString(), aviso_de: null, ...o,
});
const camion = (id: string): EsperaACompras => caso(id, { clase: 'camion_sin_orden', oc_folio: null, motivo: null, texto: 'Llegó un camión y no está su orden.', aviso_de: 'Ana P.' });
const distinta = (id: string): EsperaACompras => caso(id, { clase: 'llego_distinta', motivo: null, texto: 'Llegó distinta a lo pedido: 3 productos de menos.' });

function montar(casos: EsperaACompras[] | { status: number }, q: Record<string, string> = {}) {
  const waiting = vi.fn(() => (Array.isArray(casos) ? of({ casos }) : throwError(() => casos)));
  const attended = vi.fn((_id: string) => of({ ok: true as const }));
  const preguntas: Confirmation[] = [];
  const toast = { add: vi.fn() };
  TestBed.configureTestingModule({
    imports: [ComprasAvisosRecepcionComponent],
    providers: [provideRouter([]),
      { provide: ReceivingClaimsService, useValue: { waiting, attended } },
      { provide: RecepcionOcService, useValue: { detenida: () => NEVER, entrada: () => NEVER } },
      { provide: ConfirmationService, useValue: { confirm: (x: Confirmation) => preguntas.push(x) } },
      { provide: MessageService, useValue: toast },
      { provide: ActivatedRoute, useValue: { queryParamMap: new BehaviorSubject(convertToParamMap(q)), snapshot: { queryParamMap: convertToParamMap(q) } } }],
  });
  const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(ComprasAvisosRecepcionComponent);
  const cuantos: number[] = [];
  fixture.componentInstance.cuantos.subscribe((n) => cuantos.push(n));
  const el = fixture.nativeElement as HTMLElement;
  const ver = () => { fixture.detectChanges(); return (el.textContent ?? '').replace(/\s+/g, ' '); };
  const boton = (t: string, n = 0) => [...el.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent?.trim() === t)[n];
  ver();
  return { fixture, c: fixture.componentInstance, el, ver, boton, waiting, attended, preguntas, toast, navegar, cuantos };
}

describe('Avisos de recepción para Compras', () => {
  it('sin avisos no ocupa lugar', () => {
    const t = montar([]);
    expect(t.el.querySelector('section')).toBeNull();
    expect(t.cuantos).toEqual([0]);
  });

  it('⭐ dice de quién es, qué pasó, desde cuándo y cuántos hay; el camión que espera va primero', () => {
    const t = montar([caso('1'), distinta('2'), camion('3')]);
    const filas = [...t.el.querySelectorAll('.ca-fila')].map((f) => f.textContent!.replace(/\s+/g, ' '));
    expect(filas[0]).toContain('PROVEEDOR 3');
    expect(filas[0]).toContain('Avisó Ana P. el');
    expect(filas[1]).toContain('OC 9001 · Padre Hidalgo');
    expect(filas[1]).toContain('Detenida hace 2 días');
    expect(t.el.querySelector('h2')!.textContent).toContain('3');
    expect(t.cuantos.at(-1)).toBe(3);
  });

  it('con más de tres, los demás están a un clic y con su conteo', () => {
    const t = montar(['1', '2', '3', '4', '5'].map((i) => caso(i)));
    expect(t.el.querySelectorAll('.ca-fila')).toHaveLength(3);
    t.boton('Ver los 5 avisos').click(); t.ver();
    expect(t.el.querySelectorAll('.ca-fila')).toHaveLength(5);
  });

  it('el filtro de sucursal también vale aquí', () => {
    const t = montar([caso('1'), caso('2', { sucursal: '08' })]);
    t.fixture.componentRef.setInput('sucursal', '08'); t.ver();
    expect(t.el.querySelectorAll('.ca-fila')).toHaveLength(1);
    expect(t.cuantos.at(-1)).toBe(1);
  });

  it('⭐ una orden detenida se abre para decidir, no se marca atendida; al contestar se vuelve a pedir la lista', () => {
    const t = montar([caso('1')]);
    expect(t.boton('Marcar atendido')).toBeUndefined();
    t.boton('Ver qué pasó').click(); t.ver();
    const d = t.fixture.debugElement.query(By.directive(AndenOrdenDetenidaComponent)).componentInstance as AndenOrdenDetenidaComponent;
    expect([d.folio(), d.sucursal(), d.paraCompras()]).toEqual(['9001', '01', true]);
    d.resuelta.emit();
    expect(t.waiting).toHaveBeenCalledTimes(2);
    d.volver.emit(); t.ver();
    expect(t.c.viendo()).toBeNull();
  });

  it('lo que llegó distinto se abre contra lo pedido', () => {
    const t = montar([distinta('1')]);
    t.boton('Ver qué pasó').click(); t.ver();
    const h = t.fixture.debugElement.query(By.directive(AndenOrdenHechaComponent)).componentInstance as AndenOrdenHechaComponent;
    expect([h.folio(), h.paraCompras()]).toEqual(['9001', true]);
    // Se cerró y todavía le falta su vale: ésa se ve en la otra pantalla.
    h.verOtra.emit({ folio: '9001', como: 'detenida' }); t.ver();
    expect(t.fixture.debugElement.query(By.directive(AndenOrdenDetenidaComponent))).not.toBeNull();
  });

  it('⛔ marcar atendido pregunta antes, y sólo entonces lo manda y lo quita', () => {
    const t = montar([camion('1'), camion('2')]);
    t.boton('Marcar atendido').click();
    expect(t.attended).not.toHaveBeenCalled();
    t.preguntas[0].accept!(); t.ver();
    expect(t.attended).toHaveBeenCalledExactlyOnceWith('1');
    expect(t.el.querySelectorAll('.ca-fila')).toHaveLength(1);
  });

  it('si no se pudo marcar, el aviso se queda y se dice', () => {
    const t = montar([camion('1')]);
    t.attended.mockReturnValue(throwError(() => ({ status: 500 })));
    t.boton('Marcar atendido').click(); t.preguntas[0].accept!(); t.ver();
    expect(t.el.querySelectorAll('.ca-fila')).toHaveLength(1);
    expect(t.toast.add.mock.calls[0][0].summary).toBe('No se marcó atendido');
    expect(t.boton('Marcar atendido').disabled).toBe(false);
  });

  it('⭐ el aviso de la campana abre su orden, y al cerrarla el enlace se limpia', () => {
    const t = montar([caso('1'), caso('2')], { orden: '9002', wh: '01' });
    expect(t.waiting).toHaveBeenCalledTimes(1);
    expect(t.c.viendo()).toEqual({ oc_folio: '9002', sucursal: '01', como: 'detenida' });
    t.c.cerrar();
    expect(t.navegar).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { orden: null } }));
  });

  it('si esa orden ya se resolvió, lo dice en vez de no hacer nada', () => {
    const t = montar([], { orden: '9002', wh: '01' });
    expect(t.ver()).toContain('La OC 9002 ya no espera a Compras.');
  });

  it('⛔ si no se pudieron cargar, lo dice: un hueco se leería como «no hay avisos»', () => {
    const t = montar({ status: 500 });
    expect(t.el.querySelector('[role=alert]')!.textContent).toContain('Reintentar');
  });
});
