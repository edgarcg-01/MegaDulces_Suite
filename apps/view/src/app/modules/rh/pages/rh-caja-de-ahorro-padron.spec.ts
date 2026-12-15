import { TestBed } from '@angular/core/testing';
import { ConfirmationService, MessageService } from 'primeng/api';
import { Subject, of } from 'rxjs';
import type { Confirmation } from 'primeng/api';
import type { PadronDelFondoHttp, PorInscribirHttp, SocioHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroPadronComponent } from './rh-caja-de-ahorro-padron.component';

/**
 * `[CAH.1.0a-d]` **Socios de caja de ahorro.**
 *
 * Lo que se prueba es lo que puede estar mal sin que se vea mirando la pantalla: un acto que se
 * le muestra a quien no puede hacerlo, el aviso que calla cuando hay trabajo, una baja que se
 * ejecuta sin que nadie la confirme, y el doble clic que inscribe dos veces.
 */
const socio = (x: Partial<SocioHttp> = {}): SocioHttp => ({
  employeeCode: 'E100', nombre: 'Ana Ruiz', memberNo: 7, joinedOn: '2026-01-03',
  leftOn: null, leftReason: null, estado: 'activo', motivoDelEstado: null,
  cuotaMinor: '50000', cuotaDesde: '2026-01-03', autoridad: 'Dirección', ...x,
});
const padron = (socios: SocioHttp[], x: Partial<PadronDelFondoHttp> = {}): PadronDelFondoHttp => ({
  socios, activos: socios.filter((s) => !s.leftOn).length, suspendidos: 0,
  dadosDeBaja: socios.filter((s) => s.leftOn).length, descuentanSinSerSocios: 0,
  ventana: null, porInscribir: [], ...x,
});
const pendiente = (x: Partial<PorInscribirHttp> = {}): PorInscribirHttp => ({
  employeeCode: '1200', nombre: 'Rosa Gil', ultimaSemana: '2026-12-11', ultimoDescuentoMinor: '20000', ...x,
});
const NOVIEMBRE_DICIEMBRE = { desde: '2026-11-14', hasta: '2026-12-11' };

async function montar(opciones: {
  socios?: SocioHttp[];
  sinSocios?: number;
  pendientes?: PorInscribirHttp[];
  puedeCambiar?: boolean;
  alta?: Subject<unknown>;
} = {}) {
  const socios = opciones.socios ?? [socio()];
  const pendientes = opciones.pendientes
    ?? Array.from({ length: opciones.sinSocios ?? 0 }, (_, i) => pendiente({ employeeCode: String(2000 + i), nombre: `Persona ${i}` }));
  const doble = {
    padron: vi.fn(() => of(padron(socios, {
      descuentanSinSerSocios: pendientes.length, porInscribir: pendientes,
      ventana: pendientes.length ? NOVIEMBRE_DICIEMBRE : null,
    }))),
    inscribir: vi.fn(() => opciones.alta ?? of({ socio: socios[0], hecho: 'Ana Ruiz quedó inscrita.' })),
    cambiarCuota: vi.fn(() => of({ socio: socios[0], hecho: 'Cuota nueva.' })),
    cambiarEstado: vi.fn(() => of({ socio: socios[0], hecho: 'Suspendida.' })),
    darDeBaja: vi.fn(() => of({ socio: socios[0], hecho: 'Dada de baja.' })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroPadronComponent],
    providers: [
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => !!opciones.puedeCambiar && p === Permission.HR_CAJA_AHORRO_PADRON } },
    ],
  });
  // ⛔ Los servicios de PrimeNG van REALES: `p-toast` y `p-confirmDialog` se suscriben al nacer.
  const confirmacion = new ConfirmationService();
  const confirmaciones: Confirmation[] = [];
  vi.spyOn(confirmacion, 'confirm').mockImplementation((c: Confirmation) => {
    confirmaciones.push(c);
    c.accept?.();
    return confirmacion;
  });
  TestBed.overrideComponent(RhCajaDeAhorroPadronComponent, {
    set: { providers: [{ provide: ConfirmationService, useValue: confirmacion }, MessageService] },
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroPadronComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const texto = () => (fix.nativeElement as HTMLElement).textContent ?? '';
  return { fix, cmp: fix.componentInstance, doble, confirmaciones, texto };
}

describe('[CAH.1.0a-d] la pantalla del padrón de caja de ahorro', () => {
  it('⛔ a quien NO tiene la llave no se le muestra el acto, ni deshabilitado', async () => {
    const { texto } = await montar({ puedeCambiar: false });
    expect(texto()).not.toContain('Inscribir socio');
  });

  it('a quien la tiene, sí', async () => {
    const { texto } = await montar({ puedeCambiar: true });
    expect(texto()).toContain('Inscribir socio');
  });

  it('⭐⭐ el aviso de quien descuenta sin estar inscrito abre la pantalla, con su número', async () => {
    const { texto } = await montar({ sinSocios: 3 });
    expect(texto()).toContain('A 3 personas se les descontó caja de ahorro entre el 14 de noviembre y el 11 de diciembre, y no están inscritas');
  });

  it('y calla cuando no hay ninguna', async () => {
    const { texto } = await montar({ sinSocios: 0 });
    expect(texto()).not.toContain('no están inscritas');
  });

  it('las bajas NO salen hasta que se piden', async () => {
    const baja = socio({ employeeCode: 'E9', nombre: 'Beto Paz', leftOn: '2026-05-01', leftReason: 'renuncia', estado: null });
    const { cmp, fix, texto } = await montar({ socios: [socio(), baja] });
    expect(texto()).not.toContain('Beto Paz');
    cmp.verBajas.set(true);
    fix.detectChanges();
    expect(texto()).toContain('Beto Paz');
  });

  it('⛔ el número de socio NO se pide: el alta no tiene ese campo y no lo manda (lo asigna el servidor)', async () => {
    const { fix, cmp, doble } = await montar({ socios: [socio({ memberNo: 31 })], puedeCambiar: true });
    cmp.abrirAlta();
    fix.detectChanges();
    await fix.whenStable();
    expect(document.getElementById('pd-emp')).not.toBeNull();
    expect(document.getElementById('pd-no')).toBeNull();
    cmp.altaEmpleado.set('E55');
    cmp.altaDesde.set('2026-06-06');
    cmp.altaCuota.set('500');
    cmp.altaAutoridad.set('Dirección');
    cmp.inscribir();
    expect(doble.inscribir).toHaveBeenCalledTimes(1);
    expect(Object.keys(doble.inscribir.mock.calls[0][0])).not.toContain('memberNo');
  });

  it('⛔ la baja se CONFIRMA, y la confirmación dice que el ahorro no se entrega desde aquí', async () => {
    const { cmp, confirmaciones, doble } = await montar({ puedeCambiar: true });
    cmp.abrir(socio());
    cmp.bajaEl.set('2026-06-30');
    cmp.bajaMotivo.set('renuncia');
    cmp.confirmarBaja(socio());
    expect(confirmaciones).toHaveLength(1);
    expect(confirmaciones[0].message).toContain('Su ahorro no se le entrega desde aquí');
    expect(doble.darDeBaja).toHaveBeenCalledTimes(1);
  });

  it('⛔ sin motivo, la baja ni siquiera pide confirmación', async () => {
    const { cmp, confirmaciones, doble } = await montar({ puedeCambiar: true });
    cmp.abrir(socio());
    cmp.bajaEl.set('2026-06-30');
    cmp.confirmarBaja(socio());
    expect(confirmaciones).toHaveLength(0);
    expect(doble.darDeBaja).not.toHaveBeenCalled();
  });

  it('⛔ ni el doble clic da de baja dos veces', async () => {
    const lento = new Subject<unknown>();
    const { cmp, doble } = await montar({ puedeCambiar: true });
    doble.darDeBaja = vi.fn(() => lento);
    cmp.abrir(socio());
    cmp.bajaEl.set('2026-06-30');
    cmp.bajaMotivo.set('renuncia');
    cmp.confirmarBaja(socio());
    cmp.confirmarBaja(socio());
    expect(doble.darDeBaja).toHaveBeenCalledTimes(1);
  });

  it('⛔ el doble clic no inscribe dos veces', async () => {
    const lento = new Subject<unknown>();
    const { cmp, doble } = await montar({ puedeCambiar: true, alta: lento });
    cmp.abrirAlta();
    cmp.altaEmpleado.set('E55');
    cmp.altaDesde.set('2026-06-06');
    cmp.altaCuota.set('500');
    cmp.altaAutoridad.set('Dirección');
    cmp.inscribir();
    cmp.inscribir();
    expect(doble.inscribir).toHaveBeenCalledTimes(1);
  });

  it('la cuota se manda en CENTAVOS, no en lo que se tecleó', async () => {
    const { cmp, doble } = await montar({ puedeCambiar: true });
    cmp.abrirAlta();
    cmp.altaEmpleado.set('E55');
    cmp.altaDesde.set('2026-06-06');
    cmp.altaCuota.set('1,250.00');
    cmp.altaAutoridad.set('Dirección');
    cmp.inscribir();
    expect(doble.inscribir).toHaveBeenCalledWith(expect.objectContaining({ cuotaMinor: '125000' }));
  });

  it('⭐ la ficha abierta se lee del padrón recién leído, no de la fila sobre la que se hizo clic', async () => {
    const viejo = socio({ cuotaMinor: '50000' });
    const { cmp } = await montar({ socios: [socio({ cuotaMinor: '70000' })] });
    cmp.abrir(viejo);
    expect(cmp.abierto()?.cuotaMinor).toBe('70000');
  });

  it('suspender manda el estado CONTRARIO al vigente', async () => {
    const { cmp, doble } = await montar({ puedeCambiar: true });
    const s = socio({ estado: 'activo' });
    cmp.abrir(s);
    cmp.estadoDesde.set('2026-06-06');
    cmp.estadoMotivo.set('incapacidad');
    cmp.guardarEstado(s);
    expect(doble.cambiarEstado).toHaveBeenCalledWith('E100', expect.objectContaining({ estado: 'suspendido' }));
  });

  describe('la lista de quien descuenta sin estar inscrito', () => {
    const rosa = pendiente();
    const luz = pendiente({ employeeCode: '12', nombre: 'Luz Vera', ultimoDescuentoMinor: '50000' });
    const botonDe = (fix: { nativeElement: HTMLElement }, nombre: string) =>
      fix.nativeElement.querySelector<HTMLButtonElement>(`button[aria-label="Inscribir a ${nombre}"]`);

    it('⭐⭐ se ve debajo del aviso: quién es y su último descuento', async () => {
      const { texto } = await montar({ pendientes: [rosa] });
      expect(texto()).toContain('Por inscribir');
      expect(texto()).toContain('Rosa Gil');
      expect(texto()).toContain('$200.00');
    });

    it('⛔ sin la llave, la fila no trae «Inscribir»', async () => {
      const { fix } = await montar({ pendientes: [rosa], puedeCambiar: false });
      expect(fix.nativeElement.textContent).toContain('Rosa Gil');
      expect(botonDe(fix, 'Rosa Gil')).toBeNull();
    });

    it('⭐ «Inscribir» en la fila abre el alta con la clave y, como cuota, su último descuento', async () => {
      const { fix, cmp } = await montar({ pendientes: [rosa], puedeCambiar: true });
      const boton = botonDe(fix, 'Rosa Gil');
      expect(boton).not.toBeNull();
      boton?.click();
      expect(cmp.alta()).toBe(true);
      expect(cmp.altaEmpleado()).toBe('1200');
      expect(cmp.altaCuota()).toBe('200.00');
      expect(cmp.altaNombre()).toBe('Rosa Gil');
      expect(cmp.faltaEnElAlta()).toBe('Escribe desde qué día es socia.');
    });

    it('la siguiente alta repite la fecha y quién lo autorizó', async () => {
      const { cmp, doble } = await montar({ pendientes: [rosa, luz], puedeCambiar: true });
      cmp.inscribirA(rosa);
      cmp.altaDesde.set('2026-12-15');
      cmp.altaAutoridad.set('Acuerdo del fondo');
      cmp.inscribir();
      expect(doble.inscribir).toHaveBeenCalledTimes(1);
      cmp.inscribirA(luz);
      expect(cmp.altaEmpleado()).toBe('12');
      expect(cmp.altaCuota()).toBe('500.00');
      expect(cmp.altaDesde()).toBe('2026-12-15');
      expect(cmp.altaAutoridad()).toBe('Acuerdo del fondo');
      expect(cmp.faltaEnElAlta()).toBeNull();
    });

    it('⛔ si el alta falla, no se repite lo que no se guardó', async () => {
      const fallida = new Subject<unknown>();
      const { cmp } = await montar({ pendientes: [rosa, luz], puedeCambiar: true, alta: fallida });
      cmp.inscribirA(rosa);
      cmp.altaDesde.set('2026-12-15');
      cmp.altaAutoridad.set('Acuerdo del fondo');
      cmp.inscribir();
      fallida.error({ status: 422, error: { message: 'No está en la nómina.' } });
      cmp.inscribirA(luz);
      expect(cmp.altaDesde()).toBe('');
      expect(cmp.altaAutoridad()).toBe('');
    });

    it('la búsqueda de arriba filtra también esta lista, y lo dice', async () => {
      const { fix, cmp, texto } = await montar({ pendientes: [rosa, luz] });
      cmp.busqueda.set('vera');
      fix.detectChanges();
      expect(texto()).toContain('Luz Vera');
      expect(texto()).not.toContain('Rosa Gil');
      expect(texto()).toContain('1 de 2');
    });

    it('el foco va a lo primero que falta', async () => {
      const { cmp } = await montar({ pendientes: [rosa], puedeCambiar: true });
      const campo = document.createElement('input');
      campo.id = 'pd-desde';
      document.body.appendChild(campo);
      try {
        cmp.inscribirA(rosa);
        cmp.enfocarAlta();
        expect(document.activeElement).toBe(campo);
      } finally {
        campo.remove();
      }
    });
  });
});
