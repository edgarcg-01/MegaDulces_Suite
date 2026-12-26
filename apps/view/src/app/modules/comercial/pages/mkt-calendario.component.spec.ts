import { describe, it, expect, vi, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import type { TemporadaResumen, TemporadasVista } from '@megadulces/contracts';

import { MktCalendarioComponent } from './mkt-calendario.component';
import { PromoAgreementsService, type AcuerdoResumen } from '../promo-agreements.service';
import { TemporadasService } from '../../compras/temporadas.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[PAM.1.5]` R1.1 — La pantalla del mes, montada. Lo que se dibuja ya lo prueba `mkt-calendario.spec.ts`;
 * aquí se prueba lo que sólo existe en la pantalla: la dirección (`?mes=`, `?ver=`), que las temporadas caídas
 * no frenen los acuerdos, el error por `motivoHttp`, el permiso de «Nuevo acuerdo» y el teclado.
 *
 * «Hoy» se fija en el 15 de febrero de 2027: así marzo es un mes que todavía no llega y el «hasta agotar» abierto
 * se tiene que declarar aparte, en vez de contarse como si corriera.
 *
 * ⚠️ El `TestBed` compila en JIT: atrapa bindings rotos, no errores de tipo de la plantilla (eso sólo el CI).
 */
vi.mock(import('../../../core/utils/mx-date'), async (original) => ({ ...(await original()), todayMx: () => '2027-02-15' }));

function acuerdo(p: Partial<AcuerdoResumen> & Pick<AcuerdoResumen, 'id'>): AcuerdoResumen {
  return {
    folio: `MKT-${p.id}`,
    proveedor: `Proveedor ${p.id}`,
    apoyo: 'sell_out',
    mecanica: 'Oferta',
    status: 'vigente',
    vigencia_desde: null,
    vigencia_hasta: null,
    vigencia_hasta_texto: null,
    canales_total: 2,
    canales_con_evidencia: 1,
    evidencia_total: 1,
    ...p,
  };
}

function temporada(id: string, name: string, desde: string, hasta: string): TemporadaResumen {
  return {
    id, key: id, name, date_rule: 'fija',
    productos: { confirmados: 0, descartados: 0 },
    fechas: [{
      id: `${id}-f`, year: Number(desde.slice(0, 4)), sale_from: desde, sale_to: hasta,
      buy_by: null, cutoff: null, clearance_from: null, status: 'confirmada', proposal_source: null,
      confirmed_by_name: null, confirmed_at: null, momento: 'por_iniciar',
    }],
  };
}

const ACUERDOS: AcuerdoResumen[] = [
  acuerdo({ id: 'a', status: 'vigente', etapa: 'activa', vigencia_desde: '2027-03-01', vigencia_hasta: '2027-03-15' }),
  acuerdo({ id: 'b', status: 'autorizado', etapa: 'por_iniciar', vigencia_desde: '2027-03-09', vigencia_hasta: '2027-03-31' }),
  acuerdo({ id: 'c', status: 'borrador', etapa: 'borrador', folio: null, vigencia_desde: '2027-05-01', vigencia_hasta: '2027-05-10' }),
  acuerdo({ id: 'd', status: 'vigente', etapa: 'esperando_proveedor', dias_esperando: 12, vigencia_desde: '2027-01-10', vigencia_hasta: '2027-01-20' }),
  acuerdo({ id: 'e', status: 'cancelado', etapa: 'cancelada', vigencia_desde: '2027-03-20', vigencia_hasta: '2027-03-25' }),
  // «Hasta agotar» abierto desde el 1 de febrero: corre en febrero; en marzo no se sabe.
  acuerdo({ id: 'f', status: 'vigente', etapa: 'activa', vigencia_desde: '2027-02-01', vigencia_hasta: null, vigencia_hasta_texto: 'Hasta agotar' }),
];

const TEMPORADAS: TemporadasVista = {
  hoy: '2026-12-21',
  temporadas: [temporada('nino', 'Día del Niño', '2027-04-01', '2027-04-30'), temporada('madres', 'Día de las Madres', '2027-04-15', '2027-05-10')],
} as TemporadasVista;

interface Opciones {
  query?: Record<string, string>;
  gestiona?: boolean;
  acuerdos?: () => ReturnType<PromoAgreementsService['listar']>;
  temporadas?: () => ReturnType<TemporadasService['calendario']>;
}

async function montar(o: Opciones = {}) {
  const params = new BehaviorSubject(convertToParamMap(o.query ?? {}));
  await TestBed.configureTestingModule({
    imports: [MktCalendarioComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { queryParamMap: params.asObservable(), snapshot: {} } },
      { provide: PromoAgreementsService, useValue: { listar: o.acuerdos ?? (() => of(ACUERDOS)) } },
      { provide: TemporadasService, useValue: { calendario: o.temporadas ?? (() => of(TEMPORADAS)) } },
      { provide: PermissionsService, useValue: { has: (p: string) => (o.gestiona ?? true) && p === Permission.MKT_AGREEMENTS_GESTIONAR } },
    ],
  }).compileComponents();
  const location = TestBed.inject(Location);
  const replace = vi.spyOn(location, 'replaceState').mockImplementation(() => undefined);
  const fix = TestBed.createComponent(MktCalendarioComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  return { fix, el, cmp: fix.componentInstance, replace };
}

afterEach(() => TestBed.resetTestingModule());

describe('MktCalendarioComponent · [PAM.1.5] el mes', () => {
  it('abre el mes que pide la dirección, con sus cuatro cifras y su rejilla de lunes a domingo', async () => {
    const { el, cmp } = await montar({ query: { mes: '2027-03' } });
    expect(el.querySelector('.cal-mes-nombre')?.textContent?.trim()).toBe('Marzo de 2027');
    expect(cmp.kpis().map((k) => [k.label, k.value])).toEqual([
      ['Corren en marzo', 2],
      ['Arrancan en marzo', 2],
      ['Borradores', 1],
      ['Esperando al proveedor', 1],
    ]);
    // La comparación con el mes anterior, contada con la misma regla: en febrero sólo corre el «hasta agotar».
    expect(cmp.kpis()[0].sub).toContain('1 en febrero');
    expect(cmp.kpis()[1].sub).toContain('1 en febrero');
    // «Esperando» no se pinta de verde ni de alerta: no hay meta contra qué juzgarlo.
    expect(cmp.kpis()[3].tone).toBeUndefined();
    // Marzo de 2027: cinco semanas, del lunes 1 de marzo al domingo 4 de abril.
    expect(el.querySelectorAll('.cal-dia')).toHaveLength(35);
    expect(el.querySelector('.cal-dia')?.getAttribute('data-dia')).toBe('2027-03-01');
    expect(el.querySelector('.cal-dia')?.getAttribute('aria-keyshortcuts')).toContain('PageDown');
    // El cancelado no se dibuja en los días, pero se ofrece con su conteo.
    expect(el.querySelector('.cal-canceladas')?.textContent).toContain('Ver canceladas (1)');
    // Lo que arranca se escribe con palabras, no con un ícono.
    expect(el.querySelector('button[data-dia="2027-03-09"]')?.textContent).toContain('Arranca Proveedor b');
    expect(el.querySelector('button[data-dia="2027-03-15"]')?.textContent).toContain('Termina Proveedor a');
  });

  it('el «hasta agotar» abierto no se cuenta en un mes que no ha llegado: se declara y se puede ver', async () => {
    const { fix, el, cmp, replace } = await montar({ query: { mes: '2027-03' } });
    expect(cmp.filas().map((a) => a.id)).not.toContain('f');
    const nota = el.querySelector('.cal-nota');
    expect(nota?.textContent).toContain('1 acuerdo «hasta agotar» sigue abierto');
    (nota?.querySelector('button') as HTMLButtonElement).click();
    fix.detectChanges();
    expect(cmp.tituloTabla()).toBe('Hasta agotar sin fecha de fin en marzo de 2027');
    expect(cmp.filas().map((a) => a.id)).toEqual(['f']);
    expect(el.querySelector('.cal-vig')?.textContent?.trim()).toBe('1 feb → hasta agotar, sigue abierto');
    expect(replace).toHaveBeenLastCalledWith(expect.stringContaining('ver=sinfin'));
  });

  it('tocar un día pone sus acuerdos en la tabla y lo deja en la dirección', async () => {
    const { fix, el, cmp, replace } = await montar({ query: { mes: '2027-03' } });
    (el.querySelector('button[data-dia="2027-03-10"]') as HTMLButtonElement).click();
    fix.detectChanges();
    expect(cmp.tituloTabla()).toBe('Corren el miércoles 10 de marzo');
    expect(cmp.filas().map((a) => a.id)).toEqual(['a', 'b']);
    expect(replace).toHaveBeenLastCalledWith(expect.stringContaining('ver=2027-03-10'));
    expect(replace).toHaveBeenLastCalledWith(expect.stringContaining('mes=2027-03'));
  });

  it('cada cifra abre sus renglones y enlaza la pestaña de la bandeja que cuenta lo mismo', async () => {
    const { fix, el, cmp } = await montar({ query: { mes: '2027-03' } });
    cmp.elegirCifra('esperando');
    fix.detectChanges();
    expect(cmp.filas().map((a) => a.id)).toEqual(['d']);
    expect(cmp.pestanaBandeja()).toBe('esperando');
    const enlace = [...el.querySelectorAll('a')].find((a) => a.textContent?.includes('Abrir en Acuerdos'));
    expect(enlace?.getAttribute('href')).toContain('pestana=esperando');
    // «Esperando» trae cuántos días lleva esperando.
    expect(el.querySelector('td[data-label="Días esperando"]')?.textContent?.trim()).toBe('12 días');
  });

  it('«corren» y «arrancan» son del mes y la bandeja cuenta todo: no se enlaza a otro universo', async () => {
    const { fix, el, cmp } = await montar({ query: { mes: '2027-03' } });
    for (const c of ['corren', 'arrancan'] as const) {
      cmp.elegirCifra(c);
      fix.detectChanges();
      expect(cmp.pestanaBandeja()).toBeNull();
      expect([...el.querySelectorAll('a')].some((a) => a.textContent?.includes('Abrir en Acuerdos'))).toBe(false);
    }
  });

  it('un mes vacío le dice a quien gestiona cómo dar de alta uno; a quien sólo ve, nada que no pueda hacer', async () => {
    const con = await montar({ query: { mes: '2027-07' } });
    expect(con.cmp.filas()).toEqual([]);
    expect(con.cmp.vacioPista()).toBe('Elige un día para dar de alta uno que arranque ese día.');
    TestBed.resetTestingModule();
    const sin = await montar({ query: { mes: '2027-07' }, gestiona: false });
    expect(sin.cmp.vacioPista()).toBeNull();
  });

  it('un día de otro mes en la dirección no se muestra: la tabla cae a «corren»', async () => {
    const { cmp } = await montar({ query: { mes: '2027-03', ver: '2027-04-02' } });
    expect(cmp.vista()).toBe('corren');
  });

  it('«Nuevo acuerdo» sólo aparece con el día elegido y para quien gestiona, con la fecha del día', async () => {
    const con = await montar({ query: { mes: '2027-03', ver: '2027-03-10' } });
    const nuevo = [...con.el.querySelectorAll('a')].find((a) => a.textContent?.includes('Nuevo acuerdo'));
    expect(nuevo?.getAttribute('href')).toContain('desde=2027-03-10');
    TestBed.resetTestingModule();

    const sin = await montar({ query: { mes: '2027-03', ver: '2027-03-10' }, gestiona: false });
    expect([...sin.el.querySelectorAll('a')].some((a) => a.textContent?.includes('Nuevo acuerdo'))).toBe(false);
    TestBed.resetTestingModule();

    const sinDia = await montar({ query: { mes: '2027-03' } });
    expect([...sinDia.el.querySelectorAll('a')].some((a) => a.textContent?.includes('Nuevo acuerdo'))).toBe(false);
  });

  it('si las temporadas fallan, los acuerdos se ven igual y el aviso lo dice con el motivo traducido', async () => {
    const { el, cmp } = await montar({
      query: { mes: '2027-03' },
      temporadas: () => throwError(() => ({ status: 0, message: 'Http failure response for /api: 0 Unknown Error' })),
    });
    expect(cmp.kpis()).toHaveLength(4);
    const aviso = el.querySelector('.cal-aviso')?.textContent ?? '';
    expect(aviso).toContain('Sin temporadas de Compras.');
    expect(aviso).toContain('No hubo respuesta del servidor al cargar las temporadas de Compras');
    expect(aviso).toContain('Reintentar');
    expect(aviso).not.toContain('Http failure');
  });

  it('si los acuerdos fallan, no se pintan ceros: el error dice qué no se pudo, por motivoHttp', async () => {
    const { el, cmp } = await montar({
      query: { mes: '2027-03' },
      acuerdos: () => throwError(() => ({ status: 500, error: { message: 'Internal server error' }, message: 'Http failure response: 500' })),
    });
    expect(cmp.kpis()).toEqual([]);
    expect(cmp.errorCarga()).toContain('El servidor falló al cargar los acuerdos');
    expect(cmp.errorCarga()).not.toContain('Http failure');
    expect(el.querySelector('.cal')).toBeNull();
  });

  it('las temporadas de abril se dibujan en carriles distintos donde se cruzan, con su leyenda', async () => {
    const { el, cmp } = await montar({ query: { mes: '2027-04' } });
    expect(cmp.leyenda().map((t) => t.nombre)).toEqual(['Día del Niño', 'Día de las Madres']);
    // Semana del 12 al 18 de abril: el Niño sigue y las Madres arrancan el jueves 15.
    const semana = cmp.franjas()[2];
    expect(semana.map((f) => [f.nombre, f.carril])).toEqual([['Día del Niño', 0], ['Día de las Madres', 1]]);
    expect(cmp.tonoDe(semana[0].clave)).not.toBe(cmp.tonoDe(semana[1].clave));
    expect(el.querySelectorAll('.cal-leyenda-item')).toHaveLength(2);
  });

  it('con el teclado: la flecha mueve el foco un día y AvPág cambia de mes', async () => {
    const tick = () => new Promise((r) => setTimeout(r));
    const { fix, el, cmp } = await montar({ query: { mes: '2027-03', ver: '2027-03-10' } });
    const dia = el.querySelector('button[data-dia="2027-03-10"]') as HTMLButtonElement;
    expect(dia.getAttribute('tabindex')).toBe('0');
    dia.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fix.detectChanges();
    await tick();
    expect(cmp.diaConFoco()).toBe('2027-03-11');
    expect(el.querySelector('button[data-dia="2027-03-11"]')?.getAttribute('tabindex')).toBe('0');
    expect((document.activeElement as HTMLElement | null)?.getAttribute('data-dia')).toBe('2027-03-11');

    (el.querySelector('button[data-dia="2027-03-11"]') as HTMLButtonElement)
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
    fix.detectChanges();
    await tick();
    expect(cmp.mes()).toBe('2027-04');
    expect(cmp.diaConFoco()).toBe('2027-04-11');
    expect((document.activeElement as HTMLElement | null)?.getAttribute('data-dia')).toBe('2027-04-11');
    // Cambiar de mes suelta el día elegido del mes anterior.
    expect(cmp.vista()).toBe('corren');
  });
});
