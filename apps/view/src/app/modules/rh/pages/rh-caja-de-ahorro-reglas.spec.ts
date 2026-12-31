import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { Subject, of } from 'rxjs';
import type { ReglasDelPrestamoHttp, ResultadoDeReglaHttp, TasaDelPrestamoHttp, TopeDelPrestamoHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroReglasComponent } from './rh-caja-de-ahorro-reglas.component';

/**
 * `[CAH.1.4r]` **Reglas del préstamo.**
 *
 * Lo que puede estar mal sin verse a simple vista: el acto mostrado a quien no tiene la llave, la
 * pantalla que dice «se puede prestar» cuando falta el tope, lo que se manda al servidor (centavos,
 * la tasa limpia) y el doble clic que fija dos veces.
 */
const tasa = (x: Partial<TasaDelPrestamoHttp> = {}): TasaDelPrestamoHttp => ({
  id: 't1', condicion: 'socio', semanas: 10, tasaPct: '0.4000', base: 'semanal', tasaDelPlazoPct: '4.0000',
  desde: '2026-12-29', hasta: null, momento: 'vigente', autoridad: 'Dirección', referencia: null, ...x,
});
const tope = (x: Partial<TopeDelPrestamoHttp> = {}): TopeDelPrestamoHttp => ({
  id: 'l1', maximoMinor: '1000000', desde: '2026-12-29', hasta: null, momento: 'vigente', autoridad: 'Dirección', referencia: null, ...x,
});
const reglas = (x: Partial<ReglasDelPrestamoHttp> = {}): ReglasDelPrestamoHttp => ({
  hoy: '2026-12-29', tasas: [tasa()], topes: [tope()], cierres: [], faltaParaPrestar: [], ...x,
});

async function montar(o: { r?: ReglasDelPrestamoHttp; puede?: boolean; respuesta?: Subject<ResultadoDeReglaHttp> } = {}) {
  const r = o.r ?? reglas();
  const hecho = { reglas: r, hecho: 'Listo.' };
  const doble = {
    reglas: vi.fn(() => of(r)),
    fijarTasa: vi.fn(() => o.respuesta ?? of(hecho)),
    fijarTope: vi.fn(() => o.respuesta ?? of(hecho)),
    dejarDeOfrecer: vi.fn(() => of(hecho)),
    fijarCierre: vi.fn(() => o.respuesta ?? of(hecho)),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroReglasComponent],
    providers: [
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => !!o.puede && p === Permission.HR_CAJA_AHORRO_REGLAS } },
    ],
  });
  TestBed.overrideComponent(RhCajaDeAhorroReglasComponent, { set: { providers: [MessageService] } });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroReglasComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const texto = () => (fix.nativeElement as HTMLElement).textContent ?? '';
  return { fix, cmp: fix.componentInstance, doble, texto };
}

describe('[CAH.1.4r] la pantalla de reglas del préstamo', () => {
  it('⛔ a quien no tiene la llave no se le muestra ningún acto', async () => {
    const { texto } = await montar({ puede: false });
    expect(texto()).not.toContain('Fijar tasa');
    expect(texto()).not.toContain('Cambiar tope');
    expect(texto()).not.toContain('Dejar de ofrecer');
  });

  it('a quien la tiene, sí', async () => {
    const { texto } = await montar({ puede: true });
    expect(texto()).toContain('Fijar tasa');
    expect(texto()).toContain('Cambiar tope');
  });

  it('muestra el tope por persona y la tasa de todo el plazo', async () => {
    const { texto } = await montar();
    expect(texto()).toMatch(/10,000\.00 por persona/);
    expect(texto()).toContain('4 % del plazo');
    expect(texto()).toContain('0.4 % por semana');
    expect(texto()).toContain('Con estas reglas ya se puede prestar.');
  });

  it('⛔ sin tope no dice que se puede prestar: dice qué falta', async () => {
    const { texto } = await montar({ r: reglas({ topes: [], faltaParaPrestar: ['el tope por persona'] }) });
    expect(texto()).toContain('Todavía no se puede prestar: falta el tope por persona.');
    expect(texto()).not.toContain('ya se puede prestar');
    expect(texto()).toContain('Sin tope');
  });

  it('el tope se manda en centavos, y la tasa limpia', async () => {
    const { cmp, doble } = await montar({ puede: true });
    cmp.abrirTope();
    cmp.mMonto.set('12,500.50'); cmp.mAutoridad.set('Dirección');
    cmp.guardarTope();
    expect(doble.fijarTope).toHaveBeenCalledWith(expect.objectContaining({ maximoMinor: '1250050', desde: '2026-12-29' }));

    cmp.abrirTasa();
    cmp.tSemanas.set('15'); cmp.tTasa.set(' 0,4 % '); cmp.tAutoridad.set('Dirección');
    cmp.guardarTasa();
    expect(doble.fijarTasa).toHaveBeenCalledWith(expect.objectContaining({
      condicion: 'socio', semanas: 15, tasaPct: '0.4', base: 'semanal', desde: '2026-12-29',
    }));
  });

  it('«Cambiar» en un plazo abre la tasa ya llena', async () => {
    const { cmp } = await montar({ puede: true });
    cmp.cambiarPlazo(cmp.filas()[0]);
    expect(cmp.tSemanas()).toBe('10');
    expect(cmp.tTasa()).toBe('0.4');
    expect(cmp.previa()).toBe('4 % de todo el plazo');
  });

  it('⛔ el doble clic no fija dos veces', async () => {
    const respuesta = new Subject<ResultadoDeReglaHttp>();
    const { cmp, doble } = await montar({ puede: true, respuesta });
    cmp.abrirTope();
    cmp.mMonto.set('10000'); cmp.mAutoridad.set('Dirección');
    cmp.guardarTope(); cmp.guardarTope();
    expect(doble.fijarTope).toHaveBeenCalledTimes(1);
  });

  it('sin fecha no deja de ofrecer un plazo', async () => {
    const { cmp, doble } = await montar({ puede: true });
    cmp.abrirRetiro(cmp.filas()[0]);
    cmp.guardarRetiro();
    expect(doble.dejarDeOfrecer).not.toHaveBeenCalled();
    cmp.rDesde.set('2027-01-05');
    cmp.guardarRetiro();
    expect(doble.dejarDeOfrecer).toHaveBeenCalledWith({ condicion: 'socio', semanas: 10, desde: '2027-01-05' });
  });
});

describe('[CAH.1.4p] el cierre del ciclo en la pantalla de reglas', () => {
  const c = { id: 'c1', year: 2027, ultimoSabado: '2027-12-11', autoridad: 'Finanzas', referencia: null, enUso: false };

  it('sin cierre lo dice: sin cierre no se presta', async () => {
    const { texto } = await montar();
    expect(texto()).toContain('Sin fijar');
    expect(texto()).toContain('Sin cierre no se presta');
  });

  it('fijar el cierre saca el año del sábado (no lo pregunta), y el doble clic no fija dos veces', async () => {
    const { cmp, doble } = await montar({ puede: true, respuesta: new Subject<ResultadoDeReglaHttp>() });
    cmp.abrirCierre();
    expect(cmp.faltaCierre()).toBe('Escoge el último sábado con descuento.');
    cmp.cSabado.set('2027-12-11');
    cmp.cAutoridad.set('Finanzas');
    cmp.guardarCierre();
    cmp.guardarCierre();
    expect(doble.fijarCierre).toHaveBeenCalledTimes(1);
    expect(doble.fijarCierre).toHaveBeenCalledWith({ year: 2027, ultimoSabado: '2027-12-11', autoridad: 'Finanzas', referencia: undefined });
  });

  it('⛔ si falta una regla, el aviso trae el botón de lo que falta', async () => {
    const { texto } = await montar({ puede: true, r: reglas({ topes: [], faltaParaPrestar: ['el tope por persona', 'el cierre del ciclo'] }) });
    expect(texto()).toContain('Fijar tope');
    expect(texto()).toContain('Fijar cierre');
    expect(texto()).not.toContain('Fijar tasa para socios');
  });

  it('«Cambiar tope» abre con el monto que rige, sin pasar por decimales de punto flotante', async () => {
    const { cmp } = await montar({ puede: true, r: reglas({ topes: [tope({ maximoMinor: '1000005' })] }) });
    cmp.abrirTope();
    expect(cmp.mMonto()).toBe('10000.05');
  });

  it('⛔ retirar el último plazo de socios lo advierte: ya no se podrá prestar a socios', async () => {
    const { cmp } = await montar({ puede: true });
    cmp.abrirRetiro(cmp.filas()[0]);
    expect(cmp.retiroEsElUltimo()).toContain('ya no se podrá prestar a socios');
    const dos = await montar({ puede: true, r: reglas({ tasas: [tasa(), tasa({ id: 't2', semanas: 15 })] }) });
    dos.cmp.abrirRetiro(dos.cmp.filas()[0]);
    expect(dos.cmp.retiroEsElUltimo()).toBe('');
  });

  it('⛔ el error al guardar se queda dentro del diálogo, que sigue abierto', async () => {
    const r = new Subject<ResultadoDeReglaHttp>();
    const { cmp, fix } = await montar({ puede: true, respuesta: r });
    cmp.abrirTope();
    cmp.mMonto.set('12000');
    cmp.mAutoridad.set('Dirección');
    cmp.guardarTope();
    r.error({ status: 422, error: { mensaje: 'Ya hay un tope desde ese día.' } });
    fix.detectChanges();
    expect(cmp.dlgTope()).toBe(true);
    expect(cmp.errorDlg()).toContain('No se guardó');
  });

  it('⛔ el cierre que ya usa un préstamo no se puede corregir', async () => {
    const { fix } = await montar({ puede: true, r: reglas({ cierres: [{ ...c, enUso: true }] }) });
    const b = [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].find((x) => x.textContent?.includes('Corregir cierre')) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect((fix.nativeElement as HTMLElement).textContent).toContain('Ya lo usa un préstamo');
  });
});
