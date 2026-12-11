import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LOCALE_ID } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import type { CancelacionDelVale } from '@megadulces/contracts';
import { ValeGastoPeekComponent } from './vale-gasto-peek.component';
import type { ValeGasto } from '../comprobaciones.service';

/**
 * `[PGP.122.23]` El panel del vale y la cancelación de su solicitud. Archivo aparte de `vale-gasto-peek.component.spec.ts`
 * para no mezclarse con lo de la evidencia. Lo que se prueba: el botón sólo donde la PÁGINA lo ofrece y el vale trae su
 * `cancelacion`; la pedida y la cancelada se dicen; el clic avisa a la página.
 */
const CAN = (over: Partial<CancelacionDelVale> = {}): CancelacionDelVale => ({
  camino: null, porque_no: null, aviso: null, pedida: null, cancelada: null, negada: null, ...over,
});
const V = (over: Partial<ValeGasto> = {}): ValeGasto => ({
  id: 'p1', folio_solicitud: '0000635', sucursal: '05', fecha_gasto: '2026-12-08', created_at: '2026-12-08', importe: 1160,
  departamento: 'LOGISTICA', proveedor: 'GASOLINERA', comentarios: null, created_by: 'ana_perez', status: 'validada',
  motivo_rechazo: null, revision_nota: null, validated_by: 'maria_g', requiere_evidencia: false, tiene_evidencia: true,
  files: [], ...over,
} as unknown as ValeGasto);

describe('[PGP.122.23] el panel del vale ofrece cancelar la solicitud', () => {
  let fix: ComponentFixture<ValeGastoPeekComponent>;
  let c: ValeGastoPeekComponent;

  const montar = (vale: ValeGasto, acciones: readonly string[]) => {
    fix = TestBed.createComponent(ValeGastoPeekComponent);
    c = fix.componentInstance;
    fix.componentRef.setInput('vale', vale);
    fix.componentRef.setInput('acciones', acciones);
    fix.componentRef.setInput('open', true);
    fix.detectChanges();
  };
  const botonCancelar = () => [...document.querySelectorAll('.vp-pie button')]
    .find((b) => /Cancelar solicitud|Pedir cancelación/.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
  const pie = () => (document.querySelector('.vp-pie')?.textContent ?? '').replace(/\s+/g, ' ');

  beforeAll(() => registerLocaleData(localeEsMx));
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ValeGastoPeekComponent], providers: [{ provide: LOCALE_ID, useValue: 'es-MX' }] });
  });
  afterEach(() => fix?.destroy());

  it('firmada y ofrecida: «Pedir cancelación…»; el clic avisa a la página con el vale', () => {
    montar(V({ cancelacion: CAN({ camino: 'autorizacion' }) }), ['cancelar_solicitud']);
    const b = botonCancelar();
    expect(b?.textContent).toContain('Pedir cancelación');
    const emitidos: ValeGasto[] = [];
    c.cancelarSolicitud.subscribe((v) => emitidos.push(v));
    b!.click();
    expect(emitidos.map((v) => v.id)).toEqual(['p1']);
  });

  it('sin firmar: «Cancelar solicitud…»', () => {
    montar(V({ status: 'recibida', cancelacion: CAN({ camino: 'automatica' }) }), ['cancelar_solicitud']);
    expect(botonCancelar()?.textContent).toContain('Cancelar solicitud');
  });

  it('⛔ si la página no lo ofrece (Aprobación, el Historial), no se pinta aunque el vale traiga la puerta', () => {
    montar(V({ cancelacion: CAN({ camino: 'autorizacion' }) }), []);
    expect(botonCancelar()).toBeUndefined();
  });

  it('⛔ un vale sin su cancelacion (servidor anterior, o el del buscador) no ofrece nada', () => {
    montar(V(), ['cancelar_solicitud']);
    expect(botonCancelar()).toBeUndefined();
  });

  it('cancelar NO es una decisión del pie: no aparece «Rechazar» que nadie ofreció', () => {
    montar(V({ cancelacion: CAN({ camino: 'autorizacion' }) }), ['cancelar_solicitud']);
    expect(c.decisiones()).toEqual([]);
    expect(document.querySelector('.vp-act')).toBeNull();
  });

  it('pedida: lo dice y ya no ofrece pedirla otra vez', () => {
    montar(V({ cancelacion: CAN({ pedida: { id: 'a1', motivo: 'x', at: '2026-12-08T16:00:00Z' } }) }), ['cancelar_solicitud']);
    expect(pie()).toContain('Pediste cancelarla el 08/12/26');
    expect(botonCancelar()).toBeUndefined();
  });

  it('cancelada: su línea en lugar de «se rechazó»', () => {
    montar(V({ status: 'rechazada', motivo_rechazo: 'Cancelada por quien la pidió: x',
      cancelacion: CAN({ cancelada: { motivo: 'x', at: '2026-12-08T16:00:00Z', automatica: true, autorizo: null } }) }), ['cancelar_solicitud']);
    expect(pie()).toContain('Cancelaste esta solicitud el 08/12/26.');
    expect(pie()).not.toContain('Se rechazó');
  });
  /**
   * `[PGP.122.23]` DS76: quien AUTORIZA cancela desde Aprobación. El botón va junto a «Rechazar», antes, y sólo si la
   * página lo ofrece; «ya no se quiere» no es un rechazo.
   */
  describe('DS76: quien autoriza', () => {
    const pieBotones = () => [...document.querySelectorAll('.vp-act button')].map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim());

    it('ofrecida: «Cancelar solicitud…» antes de «Rechazar», y el clic avisa a la página con el vale', () => {
      montar(V({ status: 'recibida', folio_solicitud: null }), ['aprobar', 'rechazar', 'cancelar_como_autoriza']);
      const bs = pieBotones();
      expect(bs.indexOf('Cancelar solicitud…')).toBeGreaterThanOrEqual(0);
      expect(bs.indexOf('Cancelar solicitud…')).toBeLessThan(bs.indexOf('Rechazar'));
      const emitidos: ValeGasto[] = [];
      c.cancelarSolicitud.subscribe((v) => emitidos.push(v));
      ([...document.querySelectorAll('.vp-act button')].find((b) => b.textContent?.includes('Cancelar solicitud')) as HTMLButtonElement).click();
      expect(emitidos.map((v) => v.id)).toEqual(['p1']);
    });

    it('⛔ sin ofrecerla, el pie no la pinta', () => {
      montar(V({ status: 'recibida', folio_solicitud: null }), ['aprobar', 'rechazar']);
      expect(pieBotones()).not.toContain('Cancelar solicitud…');
    });

    it('⛔ sola no abre el pie de decisión (no pinta un «Rechazar» que nadie ofreció)', () => {
      montar(V({ status: 'recibida', folio_solicitud: null }), ['cancelar_como_autoriza']);
      expect(c.decisiones()).toEqual([]);
      expect(document.querySelector('.vp-act')).toBeNull();
    });
  });
});
