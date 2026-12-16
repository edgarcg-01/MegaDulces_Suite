import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { of, throwError } from 'rxjs';
import type {
  LibroDeCajaDeAhorroHttp, LibroDelAhorradorHttp, MovimientoEnElLibroHttp, PadronDelFondoHttp,
  PersonaEnElLibroHttp, SocioHttp,
} from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroPadronComponent } from './rh-caja-de-ahorro-padron.component';

/**
 * `[CAH.2.4]` **Lo registrado de cada socio**, en la pantalla de Socios.
 *
 * Lo que se prueba es lo que puede mentir mirándolo con datos que cuadran: un «saldo» o un
 * «debe» que nadie midió, un cero donde la lectura falló, que la falla de esta lectura tumbe la
 * lista de socios, y que la ficha mezcle el acumulado del ahorro con el del préstamo.
 */
const socio = (x: Partial<SocioHttp> = {}): SocioHttp => ({
  employeeCode: 'E100', nombre: 'Ana Ruiz', memberNo: 7, joinedOn: '2023-01-07',
  leftOn: null, leftReason: null, estado: 'activo', motivoDelEstado: null,
  cuotaMinor: '50000', cuotaDesde: '2023-01-07', autoridad: 'Dirección', ...x,
});
const padron = (socios: SocioHttp[]): PadronDelFondoHttp => ({
  socios, activos: socios.length, suspendidos: 0, dadosDeBaja: 0, descuentanSinSerSocios: 0,
  ventana: null, porInscribir: [],
});
const persona = (x: Partial<PersonaEnElLibroHttp> = {}): PersonaEnElLibroHttp => ({
  employeeCode: 'E100', nombre: 'Ana Ruiz', ahorradoMinor: '123450', abonadoAlPrestamoMinor: '3000',
  semanas: 2, ultimaSemana: '2023-03-11', enReciboMinor: '126450', cuadraConRecibo: true,
  diferenciaConReciboMinor: '0', cuadraConAsientos: true, ...x,
});
const ok = { cuadra: true, diferenciaMinor: '0', explicacion: 'x' } as const;
const libro = (x: Partial<LibroDeCajaDeAhorroHttp> = {}): LibroDeCajaDeAhorroHttp => ({
  personas: [persona()], ahorradoMinor: '123450', abonadoAlPrestamoMinor: '3000',
  retenidoNoEnviadoMinor: '126450', asientosVivos: 3, semanasRegistradas: 2, ultimaSemana: '2023-03-11',
  controles: { cuentasContraAsientos: ok, sumaCero: ok, reciboContraLibro: ok },
  envioAlBancoRegistrado: false, adeudoDePrestamoMedido: false, ...x,
});
const mov = (x: Partial<MovimientoEnElLibroHttp> = {}): MovimientoEnElLibroHttp => ({
  entryId: 'a1', seq: '1', tipo: 'semana', semana: '2023-03-04', concepto: '056', cuenta: 'ahorro',
  centavos: '60000', acumuladoMinor: '60000', registradoEl: '2026-12-16', deshechoPor: null,
  deshaceA: null, motivo: null, recibos: ['1234'], ...x,
});
const delAhorrador = (movimientos: MovimientoEnElLibroHttp[]): LibroDelAhorradorHttp => ({
  employeeCode: 'E100', nombre: 'Ana Ruiz', tieneCuentas: true, ahorradoMinor: '123450',
  abonadoAlPrestamoMinor: '3000', movimientos, adeudoDePrestamoMedido: false,
});
const falla = () => throwError(() => new HttpErrorResponse({ status: 500, error: { message: 'se cayó' } }));

async function montar(o: {
  libro?: LibroDeCajaDeAhorroHttp | 'falla';
  movimientos?: MovimientoEnElLibroHttp[];
} = {}) {
  const doble = {
    padron: vi.fn(() => of(padron([socio()]))),
    verLibro: vi.fn(() => (o.libro === 'falla' ? falla() : of(o.libro ?? libro()))),
    verLibroDelAhorrador: vi.fn(() => of(delAhorrador(o.movimientos ?? []))),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroPadronComponent],
    providers: [
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: () => false } },
    ],
  });
  TestBed.overrideComponent(RhCajaDeAhorroPadronComponent, {
    set: { providers: [ConfirmationService, MessageService] },
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroPadronComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const texto = () => (fix.nativeElement as HTMLElement).textContent ?? '';
  const abrir = async () => {
    fix.componentInstance.abrir(socio());
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  };
  return { fix, cmp: fix.componentInstance, doble, texto, abrir };
}

describe('[CAH.2.4] lo registrado de cada socio, en Socios', () => {
  it('la fila del socio dice su ahorro registrado', async () => {
    const { texto } = await montar();
    expect(texto()).toContain('Ahorro registrado');
    expect(texto()).toContain('$1,234.50');
  });

  it('arriba: lo registrado de todos, lo retenido, y el envío al banco «Sin dato»', async () => {
    const { texto } = await montar();
    expect(texto()).toContain('Registrado en la Suite');
    expect(texto()).toContain('$1,264.50');
    expect(texto()).toMatch(/Enviado al banco\s*Sin dato/);
    expect(texto()).toContain('Todo cuadra con el recibo de nómina');
  });

  it('⛔ la pantalla no dice «saldo» ni que alguien «debe» un monto', async () => {
    const { texto, abrir } = await montar({ movimientos: [mov()] });
    await abrir();
    expect(texto()).not.toMatch(/saldo/i);
    expect(texto()).toMatch(/Lo que debe del préstamo\s*Sin dato/);
  });

  it('⭐ lo que no cuadra se dice arriba y se señala en la fila de su socio', async () => {
    const { texto } = await montar({ libro: libro({
      personas: [persona({ cuadraConRecibo: false, diferenciaConReciboMinor: '-3000' })],
      controles: { cuentasContraAsientos: ok, sumaCero: ok,
        reciboContraLibro: { cuadra: false, diferenciaMinor: '-3000', explicacion: 'x' } },
    }) });
    expect(texto()).not.toContain('Todo cuadra');
    expect(texto()).toContain('No cuadra: Lo registrado y el recibo de nómina difieren $30.00');
    expect(texto()).toContain('No cuadra con el recibo');
  });

  it('⛔ sin ninguna semana registrada lo dice, y no pinta totales en cero', async () => {
    const { texto } = await montar({ libro: libro({
      personas: [persona({ ahorradoMinor: '0', abonadoAlPrestamoMinor: '0', semanas: 0, ultimaSemana: null })],
      ahorradoMinor: '0', abonadoAlPrestamoMinor: '0', retenidoNoEnviadoMinor: '0',
      asientosVivos: 0, semanasRegistradas: 0, ultimaSemana: null,
    }) });
    expect(texto()).toContain('Ninguna semana registrada todavía');
    expect(texto()).not.toContain('Retenido de nómina');
  });

  it('⛔⛔ si esta lectura falla, la lista de socios sigue, y la columna dice «—», no $0.00', async () => {
    const { texto } = await montar({ libro: 'falla' });
    expect(texto()).toContain('Ana Ruiz');
    expect(texto()).toContain('No se pudo leer lo registrado de cada socio');
    expect(texto()).not.toContain('$0.00');
  });

  it('la ficha lee los movimientos del socio abierto, y sólo al abrirlo', async () => {
    const { doble, abrir } = await montar();
    expect(doble.verLibroDelAhorrador).not.toHaveBeenCalled();
    await abrir();
    expect(doble.verLibroDelAhorrador).toHaveBeenCalledWith('E100');
  });

  it('⛔ en la ficha, el ahorro y los abonos al préstamo van en listas separadas, cada una con su acumulado', async () => {
    const { fix, abrir } = await montar({ movimientos: [
      mov({ entryId: 'a1', acumuladoMinor: '60000' }),
      mov({ entryId: 'p1', cuenta: 'prestamo', concepto: '057', centavos: '3000', acumuladoMinor: '3000' }),
      mov({ entryId: 'a2', semana: '2023-03-11', centavos: '63450', acumuladoMinor: '123450' }),
    ] });
    await abrir();
    const el = fix.nativeElement as HTMLElement;
    expect([...el.querySelectorAll('.pd-h4')].map((h) => h.textContent?.trim())).toEqual(['Ahorro', 'Abonos al préstamo']);
    const acumulados = [...el.querySelectorAll('.pd-movs td[data-label="Acumulado"]')].map((td) => td.textContent?.trim());
    expect(acumulados).toEqual(['$600.00', '$1,234.50', '$30.00']);
  });

  it('la semana deshecha y su reversa dicen por qué, y de qué recibo salió cada una', async () => {
    const { texto, abrir } = await montar({ movimientos: [
      mov({ entryId: 'a1', deshechoPor: 'r1' }),
      mov({ entryId: 'r1', tipo: 'reversa', centavos: '-60000', acumuladoMinor: '0', deshaceA: 'a1',
        motivo: 'Se registró dos veces' }),
    ] });
    await abrir();
    expect(texto()).toContain('Se deshizo después');
    expect(texto()).toContain('Por qué: Se registró dos veces');
    expect(texto()).toContain('-$600.00');
    expect(texto()).toContain('Recibo 1234');
  });

  it('sin movimientos, la ficha lo dice', async () => {
    const { texto, abrir } = await montar({ movimientos: [] });
    await abrir();
    expect(texto()).toContain('Ninguna semana registrada');
  });
});
