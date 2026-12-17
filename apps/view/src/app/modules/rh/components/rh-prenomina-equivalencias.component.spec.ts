import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { HrMapaPrenominaDto } from '@megadulces/contracts';
import { NominaPrenominaService } from '../nomina-prenomina.service';
import { RhPrenominaEquivalenciasComponent } from './rh-prenomina-equivalencias.component';
import { NO_SE_MANDA } from '../equivalencias-formato';

/**
 * `[NE.4.2]` Equivalencias con NomiPAQ. Lo que se defiende: las propuestas primero; confirmar pide un
 * «sí» y manda lo que la persona vio; cambiar pide clave distinta y motivo; un tipo sin regla se da de
 * alta; con una regla abierta las demás esperan; al cerrar, la prenómina se vuelve a calcular una vez;
 * y un error se dice en su renglón.
 * ⛔ Nombres inventados: el repo es público.
 */
function mapa(): HrMapaPrenominaDto {
  return {
    reglas: [
      { suiteKind: 'incapacidad', nombreTipo: 'Incapacidad', nomipaqCode: 'ENFG', nombreClave: 'Incapacidad general', estado: 'propuesto',
        nota: 'NomiPAQ usa ENFG en la mayoría.', notaDeRh: false, enNomipaq: true, cambiaManana: false, validFrom: '2026-01-01', confirmadoPor: null, confirmadoEl: null },
      { suiteKind: 'maternidad', nombreTipo: 'Maternidad', nomipaqCode: 'MAT', nombreClave: null, estado: 'propuesto',
        nota: null, notaDeRh: false, enNomipaq: false, cambiaManana: false, validFrom: '2026-01-01', confirmadoPor: null, confirmadoEl: null },
      { suiteKind: 'vacaciones', nombreTipo: 'Vacaciones', nomipaqCode: 'VAC', nombreClave: 'Vacaciones a pagar', estado: 'confirmado',
        nota: 'Prueba de motivo', notaDeRh: true, enNomipaq: true, cambiaManana: false, validFrom: '2026-01-01', confirmadoPor: 'Ana Prueba', confirmadoEl: '2026-12-15' },
      { suiteKind: 'descanso', nombreTipo: 'Descanso', nomipaqCode: null, nombreClave: null, estado: 'confirmado',
        nota: null, notaDeRh: true, enNomipaq: true, cambiaManana: true, validFrom: '2026-12-17', confirmadoPor: 'Ana Prueba', confirmadoEl: '2026-12-17' },
    ],
    sinRegla: [{ suiteKind: 'amonestacion', nombreTipo: 'Amonestación' }],
    claves: [{ clave: 'ENFG', nombre: 'Incapacidad general' }, { clave: 'ATRB', nombre: 'Accidente de trabajo' }, { clave: 'VAC', nombre: 'Vacaciones a pagar' }],
    propuestos: 2,
    confirmados: 2,
  };
}

describe('[NE.4.2] RhPrenominaEquivalenciasComponent', () => {
  let fix: ComponentFixture<RhPrenominaEquivalenciasComponent>;
  let cmp: RhPrenominaEquivalenciasComponent;
  let leer: ReturnType<typeof vi.fn>;
  let decidir: ReturnType<typeof vi.fn>;
  let cambios: number;
  const texto = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';
  const boton = (id: string) => document.getElementById(id) as HTMLButtonElement | null;

  async function render(lee: () => ReturnType<NominaPrenominaService['mapa']>, decide = () => of({ accion: 'confirmar' as const, regla: { ...mapa().reglas[0], estado: 'confirmado' as const } })) {
    leer = vi.fn(lee);
    decidir = vi.fn(decide);
    await TestBed.configureTestingModule({
      imports: [RhPrenominaEquivalenciasComponent],
      providers: [{ provide: NominaPrenominaService, useValue: { mapa: leer, decidir } }],
    }).compileComponents();
    fix = TestBed.createComponent(RhPrenominaEquivalenciasComponent);
    cmp = fix.componentInstance;
    fix.componentRef.setInput('evidencia', [{ clave: 'ENFG', coincide: 3, soloSuite: 0, soloNomipaq: 7 }]);
    cambios = 0;
    cmp.cambio.subscribe(() => cambios++);
    fix.detectChanges();
    cmp.open.set(true);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }
  afterEach(() => TestBed.resetTestingModule());

  it('cerrado no lee nada; abierto agrupa por confirmar, sin clave y confirmadas, con la evidencia y quién escribió la nota', async () => {
    await render(() => of(mapa()));
    expect(leer).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('Faltan 2 por confirmar de 4. Un tipo no tiene equivalente.');
    const t = texto();
    expect(t.indexOf('Por confirmar (2)')).toBeLessThan(t.indexOf('Sin equivalente (1)'));
    expect(t.indexOf('Sin equivalente (1)')).toBeLessThan(t.indexOf('Confirmadas (2)'));
    expect(t).toContain('En la semana: 3 coinciden · 7 sólo en NomiPAQ.');
    expect(t).toContain('La Suite propuso: NomiPAQ usa ENFG en la mayoría.');
    expect(t).toContain('Motivo de RH: Prueba de motivo');
    expect(t).toContain('Confirmada por Ana Prueba el martes 15 de diciembre');
    expect(boton('eq-ok-incapacidad')).not.toBeNull();
    expect(boton('eq-ok-vacaciones')).toBeNull();
  });

  it('⛔ no ofrece confirmar una clave que NomiPAQ no tiene, ni cambiar la que empezó hoy', async () => {
    await render(() => of(mapa()));
    expect(boton('eq-ok-maternidad')).toBeNull();
    expect(texto()).toContain('NomiPAQ no tiene esta clave: elige otra.');
    expect(boton('eq-cambiar-maternidad')).not.toBeNull();
    expect(boton('eq-cambiar-descanso')).toBeNull();
    expect(texto()).toContain('Se puede cambiar mañana');
  });

  it('⭐ confirmar pide un «sí» con la consecuencia, manda lo que la persona vio y no vuelve a pedir el mapa; al cerrar se recalcula una vez', async () => {
    await render(() => of(mapa()));
    boton('eq-ok-incapacidad')!.click();
    fix.detectChanges();
    expect(decidir).not.toHaveBeenCalled();
    expect(texto()).toContain('un cambio después vale de hoy en adelante');
    boton('eq-si')!.click();
    await fix.whenStable();
    fix.detectChanges();
    expect(decidir).toHaveBeenCalledWith({ suiteKind: 'incapacidad', nomipaqCode: 'ENFG', vista: { nomipaqCode: 'ENFG', estado: 'propuesto' } });
    expect(leer).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('Por confirmar (1)');
    expect(cambios).toBe(0);
    cmp.cerrar();
    expect(cambios).toBe(1);
  });

  it('⛔ con una regla abierta, las demás esperan: lo tecleado no se pierde', async () => {
    await render(() => of(mapa()));
    boton('eq-cambiar-vacaciones')!.click();
    fix.detectChanges();
    cmp.nota.set('Algo tecleado');
    fix.detectChanges();
    expect(boton('eq-ok-incapacidad')!.disabled).toBe(true);
    expect(boton('eq-cambiar-amonestacion')!.disabled).toBe(true);
  });

  it('⭐ cambiar pide una clave distinta y el motivo; «No va a NomiPAQ» viaja como null', async () => {
    await render(() => of(mapa()));
    boton('eq-cambiar-vacaciones')!.click();
    fix.detectChanges();
    expect(cmp.listo()).toBe(false);
    cmp.elegida.set(NO_SE_MANDA);
    fix.detectChanges();
    expect(cmp.listo()).toBe(false);
    cmp.nota.set('Ya no se teclea');
    fix.detectChanges();
    expect(cmp.listo()).toBe(true);
    expect(cmp.sucio()).toBe(true);
    cmp.guardar();
    await fix.whenStable();
    expect(decidir).toHaveBeenCalledWith({ suiteKind: 'vacaciones', nomipaqCode: null, nota: 'Ya no se teclea', vista: { nomipaqCode: 'VAC', estado: 'confirmado' } });
    expect(cmp.editando()).toBeNull();
  });

  it('un tipo sin regla se da de alta con vista null', async () => {
    await render(() => of(mapa()));
    boton('eq-cambiar-amonestacion')!.click();
    cmp.elegida.set('ATRB');
    cmp.nota.set('Prueba de alta');
    cmp.guardar();
    await fix.whenStable();
    expect(decidir).toHaveBeenCalledWith({ suiteKind: 'amonestacion', nomipaqCode: 'ATRB', nota: 'Prueba de alta', vista: null });
  });

  it('⛔ si el servidor se niega, lo dice en el renglón y no da por hecho el cambio', async () => {
    await render(() => of(mapa()), () => throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'Esa regla cambió mientras la revisabas: vuelve a cargar el mapa.' } })));
    boton('eq-ok-incapacidad')!.click();
    fix.detectChanges();
    boton('eq-si')!.click();
    await fix.whenStable();
    fix.detectChanges();
    expect(document.body.querySelector('.eq-falla[role="alert"]')?.textContent).toContain('cambió');
    expect(leer).toHaveBeenCalledTimes(2);
    cmp.cerrar();
    expect(cambios).toBe(0);
  });

  it('⛔ si no se puede leer el mapa, lo dice; no truena ni pinta un mapa vacío', async () => {
    await render(() => throwError(() => new HttpErrorResponse({ status: 503, error: { statusCode: 503 } })));
    expect(cmp.mapa()).toBeNull();
    expect(texto()).not.toContain('Faltan');
    expect(document.body.querySelector('app-load-state')?.textContent ?? '').toMatch(/No se pudo|leer/);
  });
});
