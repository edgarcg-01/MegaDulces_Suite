import { TestBed } from '@angular/core/testing';
import { ConfirmationService, MessageService } from 'primeng/api';
import { Subject, of } from 'rxjs';
import type {
  BandejaDeEnviosHttp, BandejaDeSemanasHttp, EnvioDeLaSemanaHttp, ReversoDeSemanaHttp, SemanaDeAhorroHttp,
  SemanaEnLaBandejaHttp,
} from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroComponent } from './rh-caja-de-ahorro.component';

/**
 * `[CAH.1.4f]` — **El envío que descuenta la deuda del fondo, en la bandeja de semanas.**
 *
 * Lo que puede estar mal sin que se vea: que la semana que se descuenta entera no ofrezca cómo
 * registrarse (queda «esperando» para siempre); que el doble clic la registre dos veces; que se
 * ofrezca a quien no tiene la llave; y que la deuda no se vea antes de transferir.
 */
const W = '2027-01-02';
const semana = (): SemanaEnLaBandejaHttp => ({
  semana: W, personas: 2, ahorro: '50000', prestamo: '0', conflictos: 0, sinInscribir: 0, asentados: 2, deberia: 2, estado: 'asentada',
});
const bandeja = (): BandejaDeSemanasHttp => ({ semanas: [semana()], desde: '2026-07-04', ultimaSemanaConDato: W, datoRecibidoEl: '2027-01-12T15:00:00.000Z' });
const envio = (x: Partial<EnvioDeLaSemanaHttp> = {}): EnvioDeLaSemanaHttp => ({
  semana: W, pagadoEl: '2027-01-08', ahorroMinor: '50000', prestamoMinor: '0',
  estado: 'se_descuenta_todo', candidatos: [], reembolsoSugeridoMinor: '50000', envio: null, ...x,
});
const envios = (e: EnvioDeLaSemanaHttp, deuda = '80000'): BandejaDeEnviosHttp =>
  ({ semanas: [e], estadoDeCuentaHasta: '2027-01-31', diasDeVentana: 10, deudaDelFondoMinor: deuda });
const detalle = (): SemanaDeAhorroHttp => ({
  semana: W, asientos: [], conflictos: [], copiasDescartadas: 0, puedeAsentarse: false,
  totales: { ahorro: '0', prestamo: '0' }, renglonesLeidos: 0, sinInscribir: [],
});
const reverso = (): ReversoDeSemanaHttp => ({
  semana: W, estado: 'asentada', asientos: [], porPedir: 2, porAutorizar: 0, yaRevertidos: 0,
  centavosPorRevertir: '50000', centavosRevertidos: '0', motivo: null, pedidaPor: null,
});

async function montar(o: { envios?: BandejaDeEnviosHttp; llaves?: string[]; registro?: Subject<unknown> } = {}) {
  const doble = {
    bandeja: vi.fn(() => of(bandeja())),
    semana: vi.fn(() => of(detalle())),
    reverso: vi.fn(() => of(reverso())),
    envios: vi.fn(() => of(o.envios ?? envios(envio()))),
    registrarEnvio: vi.fn(() => of({ semana: W, entryId: 'e1', nuevo: true })),
    registrarEnvioSinTransferencia: vi.fn(() => o.registro ?? of({ semana: W, entryId: 'e2', nuevo: true })),
  };
  const llaves = o.llaves ?? [Permission.HR_CAJA_AHORRO_ASENTAR];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroComponent],
    providers: [
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => llaves.includes(p) } },
      { provide: AuthService, useValue: { user: () => ({ username: 'tesoreria' }) } },
    ],
  });
  const confirmacion = new ConfirmationService();
  const confirm = vi.spyOn(confirmacion, 'confirm').mockImplementation((c) => { c.accept?.(); return confirmacion; });
  TestBed.overrideComponent(RhCajaDeAhorroComponent, {
    set: { providers: [{ provide: ConfirmationService, useValue: confirmacion }, MessageService] },
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroComponent);
  const listo = async () => { fix.detectChanges(); await fix.whenStable(); fix.detectChanges(); };
  await listo();
  const el = fix.nativeElement as HTMLElement;
  const boton = (t: string) => [...el.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === t) as HTMLButtonElement | undefined;
  const abrir = async () => { fix.componentInstance.abrir(fix.componentInstance.semanas()[0]); await listo(); };
  return { cmp: fix.componentInstance, doble, texto: () => el.textContent ?? '', boton, abrir, listo, confirm };
}

describe('[CAH.1.4f] el envío que descuenta la deuda, en la bandeja', () => {
  it('⭐ la semana que se descuenta entera ofrece «Registrar sin transferencia», y un doble clic registra una vez', async () => {
    const registro = new Subject<unknown>();
    const { abrir, boton, doble, listo, confirm } = await montar({ registro });
    await abrir();
    const b = boton('Registrar sin transferencia');
    expect(b).toBeDefined();
    b?.click(); b?.click();
    await listo();
    expect(confirm.mock.calls[0][0].message).toContain('No sale nada del banco: los $500.00');
    expect(doble.registrarEnvioSinTransferencia).toHaveBeenCalledTimes(1);
    expect(doble.registrarEnvioSinTransferencia).toHaveBeenCalledWith(W);
    expect(doble.registrarEnvio).not.toHaveBeenCalled();
    registro.next({ semana: W, entryId: 'e2', nuevo: true }); registro.complete();
  });

  it('⛔ sin la llave de registrar, no se ofrece', async () => {
    const { abrir, boton } = await montar({ llaves: [] });
    await abrir();
    expect(boton('Registrar sin transferencia')).toBeUndefined();
  });

  it('⛔ si la deuda no cubre la semana, no se ofrece sin transferencia y se dice cuánto mandar', async () => {
    const { abrir, boton, texto } = await montar({ envios: envios(envio({ estado: 'sin_envio', reembolsoSugeridoMinor: '20000' }), '20000') });
    await abrir();
    expect(boton('Registrar sin transferencia')).toBeUndefined();
    expect(texto()).toContain('Se manda $300.00: el ahorro de $500.00 menos $200.00 que el fondo le debe a la empresa por préstamos.');
  });

  it('la tira dice lo que el fondo le debe a la empresa sólo si debe algo', async () => {
    const con = await montar();
    expect(con.cmp.kpis().find((k) => k.label === 'El fondo le debe a la empresa')?.value).toBe('$800.00');
    const sin = await montar({ envios: envios(envio({ estado: 'propuesto', reembolsoSugeridoMinor: '0' }), '0') });
    expect(sin.cmp.kpis().map((k) => k.label)).not.toContain('El fondo le debe a la empresa');
  });

  it('la confirmación de una salida con descuento dice lo que no salió del banco', async () => {
    const c = { movimientoId: 'm1', fecha: '2027-01-11', concepto: 'PAGO CHEQUE EFECTIVO', cuentaBanco: 'STDR 2169', centavos: '30000', reembolsoMinor: '20000' };
    const { abrir, boton, confirm, doble } = await montar({ envios: envios(envio({ estado: 'propuesto', candidatos: [c], reembolsoSugeridoMinor: '20000' }), '20000') });
    await abrir();
    boton('Registrar envío')?.click();
    expect(confirm.mock.calls[0][0].message).toContain('Los $200.00 que no salieron del banco se descuentan de lo que el fondo le debe a la empresa.');
    expect(doble.registrarEnvio).toHaveBeenCalledWith(W, 'm1');
  });
});
