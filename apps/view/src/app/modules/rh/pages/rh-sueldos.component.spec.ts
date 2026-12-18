/** `[NE.4.4]` La pantalla «Sueldo pactado». ⛔ Nombres e importes inventados: el repo es público. */
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { HrSueldosDto } from '@megadulces/contracts';
import { RhSueldosComponent } from './rh-sueldos.component';
import { NominaSueldosService } from '../nomina-sueldos.service';
import { RhService } from '../rh.service';

const IMP = { weeklyPayMinor: '250000', baseMinor: '400000', pantryMinor: '10000', punctualityMinor: '40000', attendanceMinor: '40000', bankMinor: '0' };
const DATOS: HrSueldosDto = {
  al: '2030-01-10',
  vigentes: [
    { ...IMP, id: 's1', userId: 'u1', nombre: 'Ana Prueba', validFrom: '2030-01-04', validTo: null, endedNote: null, authority: 'Carga del Access', source: 'access', createdAt: '2030-01-04T10:00:00' },
    { ...IMP, weeklyPayMinor: '180050', id: 's2', userId: 'u2', nombre: 'Beto Prueba', validFrom: '2030-01-04', validTo: null, endedNote: null, authority: 'Dirección', source: 'suite', createdAt: '2030-01-04T10:00:00' },
  ],
  sinPersona: [{ ...IMP, id: 'p1', accessCode: '0042', accessName: 'CARLA PRUEBA', validFrom: '2030-01-04' }],
  resumen: { conSueldo: 2, sinPersona: 1, semanalMinor: '430050' },
};

describe('[NE.4.4] RhSueldosComponent', () => {
  let svc: { listar: ReturnType<typeof vi.fn>; historia: ReturnType<typeof vi.fn>; cambiar: ReturnType<typeof vi.fn>; ligar: ReturnType<typeof vi.fn> };
  let rh: { buscarPersonas: ReturnType<typeof vi.fn> };

  function montar() {
    TestBed.configureTestingModule({
      imports: [RhSueldosComponent],
      providers: [
        provideRouter([]),
        { provide: NominaSueldosService, useValue: svc },
        { provide: RhService, useValue: rh },
      ],
    });
    const f = TestBed.createComponent(RhSueldosComponent);
    f.detectChanges();
    return f;
  }

  beforeEach(() => {
    svc = {
      listar: vi.fn(() => of(DATOS)),
      historia: vi.fn(() => of({ userId: 'u1', nombre: 'Ana Prueba', tramos: [] })),
      cambiar: vi.fn(() => of({ tramo: { ...DATOS.vigentes[0], id: 's9', validFrom: '2030-02-01' }, cerrado: { id: 's1', validTo: '2030-01-31' }, repetida: false })),
      ligar: vi.fn(() => of({ tramo: DATOS.vigentes[0], cerrado: null, repetida: false })),
    };
    rh = { buscarPersonas: vi.fn(() => of([{ user_id: 'u7', nombre: 'Carla Prueba Suite', status: 'active', warehouse_code: null }])) };
  });

  it('dice arriba cuántos tienen sueldo y cuántos esperan, y el total de lo que se ve', async () => {
    const f = montar();
    await f.whenStable(); f.detectChanges();
    const t = (f.nativeElement as HTMLElement).textContent ?? '';
    expect(t).toContain('2 personas tienen sueldo vigente; 1 sueldo del Access espera su persona en la Suite.');
    expect(t).toContain('CARLA PRUEBA');
    expect(t).toContain('$4,300.50');
    expect(t).toContain('2 de 2');
  });

  it('buscar recorta la lista y su total', async () => {
    const f = montar();
    await f.whenStable();
    f.componentInstance.buscar('beto');
    f.detectChanges();
    expect(f.componentInstance.visibles().map((v) => v.nombre)).toEqual(['Beto Prueba']);
    expect(f.componentInstance.totalVisible()).toBe('180050');
  });

  it('cambiar un sueldo manda centavos, la fecha, quién lo decidió y UNA llave por intento', async () => {
    const f = montar();
    await f.whenStable();
    const c = f.componentInstance;
    c.abrirCambio(DATOS.vigentes[0]);
    expect(c.valores().weeklyPayMinor).toBe('2500.00');
    c.poner('weeklyPayMinor', '2,600.5');
    c.desde.set('2030-02-01');
    expect(c.falta()).toBe('Falta quién lo decidió.');
    c.autoridad.set('Dirección');
    expect(c.falta()).toBe('');
    const llave = c.formulario()!.llave;
    c.guardar();
    c.guardar(); // el doble clic no manda dos: el formulario ya se cerró
    expect(svc.cambiar).toHaveBeenCalledTimes(1);
    expect(svc.cambiar).toHaveBeenCalledWith('u1', expect.objectContaining({ weeklyPayMinor: '260050', desde: '2030-02-01', autoridad: 'Dirección', idempotencyKey: llave }));
  });

  it('un importe con tres decimales no se manda: se dice cuál revisar', async () => {
    const f = montar();
    await f.whenStable();
    const c = f.componentInstance;
    c.abrirCambio(DATOS.vigentes[0]);
    c.desde.set('2030-02-01'); c.autoridad.set('RH'); c.poner('pantryMinor', '10.555');
    expect(c.falta()).toContain('Despensa');
    c.guardar();
    expect(svc.cambiar).not.toHaveBeenCalled();
  });

  it('ligar busca con el nombre del Access y exige elegir a la persona', async () => {
    const f = montar();
    await f.whenStable();
    const c = f.componentInstance;
    c.abrirLiga(DATOS.sinPersona[0]);
    expect(rh.buscarPersonas).toHaveBeenCalledWith('CARLA PRUEBA');
    expect(c.falta()).toBe('Falta elegir a la persona.');
    c.elegirPersona(c.candidatos()[0]);
    c.guardar();
    expect(svc.ligar).toHaveBeenCalledWith('p1', 'u7');
  });
});
