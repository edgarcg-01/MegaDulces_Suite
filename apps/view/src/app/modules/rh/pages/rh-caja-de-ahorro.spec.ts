import { TestBed } from '@angular/core/testing';
import { ConfirmationService, MessageService } from 'primeng/api';
import { Subject, of } from 'rxjs';
import type { BandejaDeSemanasHttp, SemanaDeAhorroHttp, SemanaEnLaBandejaHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroComponent } from './rh-caja-de-ahorro.component';

/**
 * `[CAH.1.2]` **La bandeja de semanas de caja de ahorro.**
 *
 * Lo que se prueba es lo que puede estar mal sin que se vea en pantalla: una cifra que suma el
 * universo equivocado, un botón que aparece para quien no puede, y el doble clic.
 */
const semana = (x: Partial<SemanaEnLaBandejaHttp>): SemanaEnLaBandejaHttp => ({
  semana: '2026-10-17', personas: 10, ahorro: '100000', prestamo: '50000',
  conflictos: 0, asentados: 0, deberia: 10, estado: 'lista', ...x,
});

const bandeja = (semanas: SemanaEnLaBandejaHttp[], ultima: string | null = '2026-10-17'): BandejaDeSemanasHttp =>
  ({ semanas, desde: '2026-06-13', ultimaSemanaConDato: ultima, datoRecibidoEl: '2026-10-30T15:36:28.000Z' });

const detalle = (x: Partial<SemanaDeAhorroHttp> = {}): SemanaDeAhorroHttp => ({
  semana: '2026-10-17',
  asientos: [{ employeeCode: '1234', nombre: 'Ana López', semana: '2026-10-17', concepto: '056',
    centavos: '15000', periodFrom: '2026-10-17', periodTo: '2026-10-23', paidOn: '2026-10-23', documentos: ['d1'] }],
  conflictos: [], copiasDescartadas: 0, puedeAsentarse: true,
  totales: { ahorro: '15000', prestamo: '0' }, renglonesLeidos: 1, ...x,
});

interface Doble {
  registrar: ReturnType<typeof vi.fn>;
  semana: ReturnType<typeof vi.fn>;
}

async function montar(opciones: {
  semanas?: SemanaEnLaBandejaHttp[];
  ultima?: string | null;
  puedeAsentar?: boolean;
  det?: SemanaDeAhorroHttp;
  registro?: Subject<unknown>;
}) {
  const doble: Doble = {
    semana: vi.fn(() => of(opciones.det ?? detalle())),
    registrar: vi.fn(() => opciones.registro ?? of({ semana: '2026-10-17', asentados: 1, yaEstaban: 0, entradas: [] })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroComponent],
    providers: [
      { provide: CajaDeAhorroService, useValue: { ...doble, bandeja: () => of(bandeja(opciones.semanas ?? [], opciones.ultima === undefined ? '2026-10-17' : opciones.ultima)) } },
      { provide: PermissionsService, useValue: { has: (p: string) => !!opciones.puedeAsentar && p === Permission.HR_CAJA_AHORRO_ASENTAR } },
    ],
  });
  // ⛔ Los servicios de PrimeNG van REALES: `p-toast` y `p-confirmDialog` se suscriben a sus
  // observables al nacer, y un doble sin ellos revienta el montaje antes de probar nada.
  const confirmacion = new ConfirmationService();
  vi.spyOn(confirmacion, 'confirm').mockImplementation((c) => { c.accept?.(); return confirmacion; });
  TestBed.overrideComponent(RhCajaDeAhorroComponent, {
    set: { providers: [{ provide: ConfirmationService, useValue: confirmacion }, MessageService] },
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  return { fix, cmp: fix.componentInstance, doble };
}

describe('[CAH.1.2] la bandeja de caja de ahorro', () => {
  describe('las cifras de arriba', () => {
    it('⛔ «Falta registrar» suma SÓLO lo que falta: ni lo registrado ni lo detenido', async () => {
      const { cmp } = await montar({ semanas: [
        semana({ semana: '2026-10-17', ahorro: '100000', prestamo: '50000', estado: 'lista' }),
        semana({ semana: '2026-10-10', ahorro: '900000', prestamo: '0', estado: 'asentada', asentados: 10 }),
        semana({ semana: '2026-10-03', ahorro: '700000', prestamo: '0', estado: 'detenida', conflictos: 2 }),
        semana({ semana: '2026-09-26', ahorro: '20000', prestamo: '0', estado: 'parcial', asentados: 4 }),
      ] });
      const k = cmp.kpis();
      expect(k[0].value).toBe(2);                     // lista + parcial
      expect(k[1].value).toBe(1);                     // detenida
      expect(k[2].value).toBe('$1,700.00');           // 100000 + 50000 + 20000
    });

    it('las detenidas se marcan en mal, y sin detenidas no', async () => {
      const con = await montar({ semanas: [semana({ estado: 'detenida', conflictos: 1 })] });
      expect(con.cmp.kpis()[1].tone).toBe('bad');
      const sin = await montar({ semanas: [semana({ estado: 'lista' })] });
      expect(sin.cmp.kpis()[1].tone).toBe('default');
    });

    it('un importe ilegible no tumba la cifra ni se cuenta como cero callado', async () => {
      const { cmp } = await montar({ semanas: [
        semana({ ahorro: 'no es un número', prestamo: '0' }),
        semana({ semana: '2026-10-10', ahorro: '30000', prestamo: '0' }),
      ] });
      expect(cmp.kpis()[2].value).toBe('$300.00');
    });
  });

  describe('⛔ el aviso de que el dato dejó de llegar', () => {
    it('sale cuando la última semana con dato ya quedó vieja', async () => {
      const { fix } = await montar({ semanas: [semana({})], ultima: '2026-01-10' });
      expect((fix.nativeElement as HTMLElement).querySelector('.ca-aviso')).not.toBeNull();
    });

    it('⛔ y el vacío NO dice lo mismo si nunca llegó dato que si nadie ahorró', async () => {
      const nunca = await montar({ semanas: [], ultima: null });
      expect(nunca.cmp.pistaDelVacio()).toContain('todavía no trae');
      const hubo = await montar({ semanas: [], ultima: '2026-10-17' });
      expect(hubo.cmp.pistaDelVacio()).toContain('Ninguna semana');
    });
  });

  describe('quién puede registrar', () => {
    it('⛔ sin el permiso de asentar, el botón NO existe (no está sólo apagado)', async () => {
      const { fix, cmp } = await montar({ semanas: [semana({})], puedeAsentar: false });
      cmp.abrir(semana({}));
      fix.detectChanges();
      await fix.whenStable();
      fix.detectChanges();
      const textos = [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].map((b) => b.textContent ?? '');
      expect(textos.some((t) => t.includes('Registrar'))).toBe(false);
    });

    it('con el permiso, el botón aparece', async () => {
      const { fix, cmp } = await montar({ semanas: [semana({})], puedeAsentar: true });
      cmp.abrir(semana({}));
      fix.detectChanges();
      await fix.whenStable();
      fix.detectChanges();
      const textos = [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].map((b) => b.textContent ?? '');
      expect(textos.some((t) => t.includes('Registrar la semana'))).toBe(true);
    });
  });

  describe('registrar', () => {
    it('⛔ el doble clic NO registra dos veces', async () => {
      const nunca = new Subject<unknown>();      // la respuesta no llega: el botón sigue en vuelo
      const { cmp, doble } = await montar({ semanas: [semana({})], puedeAsentar: true, registro: nunca });
      cmp.confirmar(detalle());
      cmp.confirmar(detalle());
      expect(doble.registrar).toHaveBeenCalledTimes(1);
    });

    it('⛔ la confirmación dice que no se puede deshacer, porque [CAH.1.3] no existe', async () => {
      let visto = '';
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [RhCajaDeAhorroComponent],
        providers: [
          { provide: CajaDeAhorroService, useValue: { bandeja: () => of(bandeja([semana({})])), semana: () => of(detalle()), registrar: () => of({ semana: '2026-10-17', asentados: 1, yaEstaban: 0, entradas: [] }) } },
          { provide: PermissionsService, useValue: { has: () => true } },
        ],
      });
      const confirmacion = new ConfirmationService();
      vi.spyOn(confirmacion, 'confirm').mockImplementation((c) => { visto = c.message ?? ''; return confirmacion; });
      TestBed.overrideComponent(RhCajaDeAhorroComponent, {
        set: { providers: [{ provide: ConfirmationService, useValue: confirmacion }, MessageService] },
      });
      await TestBed.compileComponents();
      const fix = TestBed.createComponent(RhCajaDeAhorroComponent);
      fix.detectChanges();
      fix.componentInstance.confirmar(detalle());
      expect(visto).toContain('No se puede deshacer');
      expect(visto).toContain('$150.00');
    });
  });

  describe('el estado se lee en palabras, no por color', () => {
    it('cada estado tiene su palabra y su severidad', async () => {
      const { cmp } = await montar({ semanas: [] });
      expect(cmp.estado(semana({ estado: 'detenida' }))).toBe('Detenida');
      expect(cmp.severidad(semana({ estado: 'detenida' }))).toBe('danger');
      expect(cmp.estado(semana({ estado: 'asentada' }))).toBe('Registrada');
      expect(cmp.estado(semana({ estado: 'parcial' }))).toBe('A medias');
      expect(cmp.estado(semana({ estado: 'lista' }))).toBe('Lista');
    });

    it('⛔ un botón apagado dice POR QUÉ, nunca queda mudo', async () => {
      const { cmp } = await montar({ semanas: [] });
      expect(cmp.porQueNo(detalle({ conflictos: [{ employeeCode: '1', semana: '2026-10-17', concepto: '056', codigo: 'importe_distinto', motivo: 'dos importes', documentos: [] }] }))).toContain('resolver');
      expect(cmp.porQueNo(detalle({ asientos: [] }))).toContain('No hay nada');
      expect(cmp.porQueNo(detalle({ puedeAsentarse: false }))).toContain('Ya está registrada');
    });
  });
});
