import type { HrOtraPlazaDia } from '@megadulces/contracts';
import { TestBed } from '@angular/core/testing';
import { dia, persona } from '../../../../testing/rh.fixture';
import { avisosOtraPlaza, columnasDelRango, porDepartamento } from '../reporte-formato';
import { RhReporteSemanalComponent } from './rh-reporte-semanal.component';

/** `[RH.30.4]` El recuadro del día avisa que la persona checó en otra plaza, con la plaza y la hora. */
const F = '2026-10-05';
const otra = (o: Partial<HrOtraPlazaDia> = {}): HrOtraPlazaDia => ({ site_code: 'sede-b', plaza: 'Sede B', primera: '16:09', ultima: '16:09', marcas: 1, momento: 'salida', ...o });
const con = (o: Partial<HrOtraPlazaDia> = {}, dias = [dia({ fecha: F })]) => persona({ semanas: [{ ...persona().semanas[0], dias }], otraPlaza: { [F]: [otra(o)] } });

describe('[RH.30.4] aviso de otra plaza', () => {
  it('dice qué pasó, dónde y a qué hora', () => {
    const t = (o: Partial<HrOtraPlazaDia>) => avisosOtraPlaza(con(o), F, '2026-10-08')[0];
    expect(t({})).toBe('Salió en Sede B 16:09');
    expect(t({ momento: 'entrada', primera: '08:01' })).toBe('Entró en Sede B 08:01');
    expect(t({ momento: 'todo', primera: '08:01', ultima: '17:00' })).toBe('Checó en Sede B 08:01–17:00');
    expect(t({ momento: 'durante', primera: '12:00', ultima: '12:00' })).toBe('También checó en Sede B 12:00');
  });
  it('⛔ NEGATIVA — hoy no se afirma que ya salió, y sin checadas en otra plaza no se dice nada', () => {
    expect(avisosOtraPlaza(con(), F, F)).toEqual(['También checó en Sede B 16:09']);
    expect(avisosOtraPlaza(con(), '2026-10-06', '2026-10-08')).toEqual([]);
  });
  const pinta = async (p: ReturnType<typeof persona>): Promise<HTMLElement> => {
    const fix = TestBed.createComponent(RhReporteSemanalComponent);
    fix.componentRef.setInput('grupos', porDepartamento([p], [p]));
    fix.componentRef.setInput('todas', [p]);
    fix.componentRef.setInput('columnas', columnasDelRango(F, '2026-10-06', '2026-10-08'));
    fix.componentRef.setInput('irregularidades', new Map());
    fix.componentRef.setInput('hoy', '2026-10-08');
    fix.detectChanges(); await fix.whenStable();
    return fix.nativeElement as HTMLElement;
  };
  it('⭐ se ve en el recuadro de ESE día y sólo en ése', async () => {
    const el = await pinta(con());
    const celdas = [...el.querySelectorAll('.rs-celda')];
    expect(celdas[0].textContent).toContain('Salió en Sede B 16:09');
    expect(el.querySelectorAll('.rs-otra').length).toBe(1);
  });
  it('se ve aunque aquí no tenga registro de ese día', async () => {
    expect((await pinta(con({ momento: 'todo' }, []))).querySelector('.rs-otra')?.textContent).toContain('Checó en Sede B');
  });
});
