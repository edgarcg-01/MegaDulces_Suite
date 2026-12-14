import { TestBed } from '@angular/core/testing';
import { ConfirmationService, MessageService } from 'primeng/api';
import { Subject, of } from 'rxjs';
import type { Confirmation } from 'primeng/api';
import type { PadronDelFondoHttp, SocioHttp } from '@megadulces/contracts';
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
  dadosDeBaja: socios.filter((s) => s.leftOn).length, descuentanSinSerSocios: 0, ...x,
});

async function montar(opciones: {
  socios?: SocioHttp[];
  sinSocios?: number;
  puedeCambiar?: boolean;
  alta?: Subject<unknown>;
} = {}) {
  const socios = opciones.socios ?? [socio()];
  const doble = {
    padron: vi.fn(() => of(padron(socios, { descuentanSinSerSocios: opciones.sinSocios ?? 0 }))),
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
    expect(texto()).toContain('A 3 personas se les descuenta caja de ahorro y no están inscritas');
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

  it('el número de socio se propone hecho: no se le pregunta lo que el sistema ya sabe', async () => {
    const { cmp } = await montar({ socios: [socio({ memberNo: 31 })], puedeCambiar: true });
    cmp.abrirAlta();
    expect(cmp.altaNumero()).toBe('32');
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
});
