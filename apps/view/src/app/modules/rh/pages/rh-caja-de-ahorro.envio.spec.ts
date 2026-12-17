import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { Subject, of, throwError } from 'rxjs';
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
 * `[CAH.1.1b]` R2 — **El envío al fondo, en la bandeja de semanas.**
 *
 * Lo que se prueba es lo que puede estar mal sin que se vea: que la salida única no venga elegida,
 * que con varias se una una sin que la persona elija, el doble clic, que se ofrezca deshacer una
 * semana con su envío vivo, que quien pidió deshacer el envío vea «Firmar», y una lectura caída
 * pintada como cero.
 */
const W = '2026-12-05';
const semana = (x: Partial<SemanaEnLaBandejaHttp> = {}): SemanaEnLaBandejaHttp => ({
  semana: W, personas: 2, ahorro: '35000', prestamo: '5050', conflictos: 0, sinInscribir: 0, asentados: 3, deberia: 3,
  estado: 'asentada', ...x,
});
const bandeja = (semanas: SemanaEnLaBandejaHttp[]): BandejaDeSemanasHttp =>
  ({ semanas, desde: '2026-06-13', ultimaSemanaConDato: W, datoRecibidoEl: '2026-12-15T15:00:00.000Z' });
const cand = (id: string, fecha = '2026-12-14') =>
  ({ movimientoId: id, fecha, concepto: 'PAGO CHEQUE EFECTIVO', cuentaBanco: 'STDR 2169', centavos: '35000' });
const envio = (x: Partial<EnvioDeLaSemanaHttp> = {}): EnvioDeLaSemanaHttp => ({
  semana: W, pagadoEl: '2026-12-11', ahorroMinor: '35000', prestamoMinor: '5050',
  estado: 'propuesto', candidatos: [cand('m1')], envio: null, ...x,
});
const enviado = (x: Partial<NonNullable<EnvioDeLaSemanaHttp['envio']>> = {}) => envio({
  estado: 'registrado', candidatos: [],
  envio: { entryId: 'e1', movimientoId: 'm1', centavos: '35000', fecha: '2026-12-14', concepto: 'PAGO CHEQUE EFECTIVO',
    cuentaBanco: 'STDR 2169', reversaPedida: false, motivo: null, pedidaPor: null, ...x },
});
const envios = (semanas: EnvioDeLaSemanaHttp[]): BandejaDeEnviosHttp => ({ semanas, estadoDeCuentaHasta: '2026-12-31', diasDeVentana: 10 });
const detalle = (): SemanaDeAhorroHttp => ({
  semana: W, asientos: [], conflictos: [], copiasDescartadas: 0, puedeAsentarse: false,
  totales: { ahorro: '0', prestamo: '0' }, renglonesLeidos: 0, sinInscribir: [],
});
const reverso = (): ReversoDeSemanaHttp => ({
  semana: W, estado: 'asentada', asientos: [], porPedir: 3, porAutorizar: 0, yaRevertidos: 0,
  centavosPorRevertir: '40050', centavosRevertidos: '0', motivo: null, pedidaPor: null,
});

async function montar(o: {
  semanas?: SemanaEnLaBandejaHttp[];
  envios?: BandejaDeEnviosHttp | 'falla';
  llaves?: string[];
  yo?: string;
  registro?: Subject<unknown>;
} = {}) {
  const doble = {
    bandeja: vi.fn(() => of(bandeja(o.semanas ?? [semana()]))),
    semana: vi.fn(() => of(detalle())),
    reverso: vi.fn(() => of(reverso())),
    envios: vi.fn(() => (o.envios === 'falla'
      ? throwError(() => new HttpErrorResponse({ status: 500, error: { message: 'se cayó' } }))
      : of(o.envios ?? envios([envio()])))),
    registrarEnvio: vi.fn(() => o.registro ?? of({ semana: W, entryId: 'e1', nuevo: true })),
    pedirReversaDeEnvio: vi.fn(() => of({ semana: W, pedida: true })),
    firmarReversaDeEnvio: vi.fn(() => of({ semana: W, autorizada: true })),
  };
  const llaves = o.llaves ?? [Permission.HR_CAJA_AHORRO_ASENTAR, Permission.HR_CAJA_AHORRO_REVERTIR, Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroComponent],
    providers: [
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => llaves.includes(p) } },
      { provide: AuthService, useValue: { user: () => ({ username: o.yo ?? 'otra.persona' }) } },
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
  const texto = () => el.textContent ?? '';
  const boton = (t: string) => [...el.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === t) as HTMLButtonElement | undefined;
  const abrir = async () => { fix.componentInstance.abrir(fix.componentInstance.semanas()[0]); await listo(); };
  return { fix, cmp: fix.componentInstance, doble, texto, boton, abrir, listo, confirm };
}

describe('[CAH.1.1b] el envío al fondo en la bandeja de semanas', () => {
  it('la fila dice el envío con palabra; una semana sin registrar dice «—» y no se buscan envíos', async () => {
    const reg = await montar();
    expect(reg.texto()).toContain('Envío al fondo');
    expect(reg.cmp.envioDeFila(reg.cmp.semanas()[0])).toBe('Por confirmar');

    const sin = await montar({ semanas: [semana({ asentados: 0, estado: 'lista' })] });
    expect(sin.doble.envios).not.toHaveBeenCalled();
    expect(sin.cmp.envioDeFila(sin.cmp.semanas()[0])).toBe('—');
    expect(sin.cmp.kpis().map((k) => k.label)).not.toContain('Esperan su envío');
  });

  it('⛔ la cifra cuenta sólo lo que espera su envío; si la lectura falla dice «Sin dato», no cero', async () => {
    const { cmp } = await montar({
      semanas: [semana(), semana({ semana: '2026-11-28' }), semana({ semana: '2026-11-21' })],
      envios: envios([envio(), enviado({}), envio({ semana: '2026-11-21', estado: 'sin_envio', candidatos: [], pagadoEl: '2026-11-27' })].map((e, i) => (i === 1 ? { ...e, semana: '2026-11-28' } : e))),
    });
    expect(cmp.kpis().find((k) => k.label === 'Esperan su envío')?.value).toBe(2);
    const caida = await montar({ envios: 'falla' });
    expect(caida.cmp.kpis().find((k) => k.label === 'Esperan su envío')?.value).toBe('Sin dato');
  });

  it('⭐ la salida única viene elegida, y «Registrar envío» la une una sola vez aunque se dé doble clic', async () => {
    const registro = new Subject<unknown>();
    const { abrir, boton, doble, listo, texto } = await montar({ registro });
    await abrir();
    expect(texto()).toContain('Confírmala si fue el envío de esta semana');
    expect(texto()).toContain('14 de diciembre · STDR 2169 · PAGO CHEQUE EFECTIVO · $350.00');
    expect(texto()).toContain('Abonos al préstamo: $50.50, sin envío conocido.');
    const b = boton('Registrar envío');
    expect(b?.disabled).toBe(false);
    b?.click(); b?.click();
    await listo();
    expect(doble.registrarEnvio).toHaveBeenCalledTimes(1);
    expect(doble.registrarEnvio).toHaveBeenCalledWith(W, 'm1');
    registro.next({ semana: W, entryId: 'e1', nuevo: true }); registro.complete();
  });

  it('⛔ con varias salidas no se elige ninguna sola: el botón espera a la persona', async () => {
    const { abrir, boton, cmp, doble, listo, texto } = await montar({
      envios: envios([envio({ estado: 'varios_candidatos', candidatos: [cand('m1'), cand('m2', '2026-12-16')] })]),
    });
    await abrir();
    expect(texto()).toContain('En el banco hay 2 salidas de $350.00');
    expect(boton('Registrar envío')?.disabled).toBe(true);
    expect(texto()).toContain('Elige cuál salida fue.');
    cmp.salidaElegida.set('m2');
    await listo();
    boton('Registrar envío')?.click();
    await listo();
    expect(doble.registrarEnvio).toHaveBeenCalledWith(W, 'm2');
  });

  it('sin la llave de registrar, se ve la propuesta pero no el botón', async () => {
    const { abrir, boton } = await montar({ llaves: [] });
    await abrir();
    expect(boton('Registrar envío')).toBeUndefined();
  });

  it('⛔ con el envío vivo, deshacer la semana no se ofrece: primero el envío', async () => {
    const { abrir, boton, texto } = await montar({ envios: envios([enviado()]) });
    await abrir();
    expect(texto()).toContain('Salió el 14 de diciembre de STDR 2169: $350.00.');
    expect(boton('Pedir que se deshaga')).toBeUndefined();
    expect(texto()).toContain('Primero deshaz el envío al fondo.');
    expect(boton('Deshacer envío')).toBeDefined();
  });

  it('deshacer el envío se pide con motivo, y el pedido no se manda vacío', async () => {
    const { abrir, boton, cmp, doble, listo } = await montar({ envios: envios([enviado()]) });
    await abrir();
    boton('Deshacer envío')?.click();
    await listo();
    expect(boton('Pedir que se deshaga')?.disabled).toBe(true);
    cmp.motivoEnvio.set('era otro cheque');
    await listo();
    boton('Pedir que se deshaga')?.click();
    await listo();
    expect(doble.pedirReversaDeEnvio).toHaveBeenCalledWith(W, 'era otro cheque');
  });

  it('⛔ quien pidió deshacer el envío no ve «Firmar»; otra persona sí, y firma', async () => {
    const pedido = envios([enviado({ reversaPedida: true, motivo: 'era otro cheque', pedidaPor: 'ana.lopez' })]);
    const yo = await montar({ envios: pedido, yo: 'Ana.Lopez' });
    await yo.abrir();
    expect(yo.boton('Firmar y deshacer')).toBeUndefined();
    expect(yo.texto()).toContain('Tú lo pediste: lo tiene que firmar otra persona.');
    expect(yo.texto()).toContain('era otro cheque');

    const otra = await montar({ envios: pedido, yo: 'luis' });
    await otra.abrir();
    otra.boton('Firmar y deshacer')?.click();
    await otra.listo();
    expect(otra.confirm).toHaveBeenCalled();
    expect(otra.doble.firmarReversaDeEnvio).toHaveBeenCalledWith(W);
  });
});
