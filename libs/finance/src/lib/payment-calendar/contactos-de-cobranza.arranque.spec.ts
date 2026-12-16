import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY, Permission, PERMISSIONS_KEY } from '@megadulces/platform-core';
import { FinancePaymentCalendarModule } from './finance-payment-calendar.module';
import { ContactosDeCobranzaController } from './contactos-de-cobranza.controller';
import { ContactosDeCobranzaService } from './contactos-de-cobranza.service';

/** `[PGP.261]` Que compile no es que arranque: el registro, la ruta y la llave de cada acto se leen de la metadata. */
const meta = (clave: string, objetivo: unknown): unknown[] => (Reflect.getMetadata(clave, objetivo as object) as unknown[] | undefined) ?? [];
const p = ContactosDeCobranzaController.prototype as unknown as Record<string, object>;

describe('[PGP.261] los contactos de cobranza entran al módulo del Calendario', () => {
  it('servicio y controlador registrados, con sus dependencias', () => {
    expect(meta('controllers', FinancePaymentCalendarModule)).toContain(ContactosDeCobranzaController);
    expect(meta('providers', FinancePaymentCalendarModule)).toContain(ContactosDeCobranzaService);
    expect(ContactosDeCobranzaService.length).toBe(2);
    expect(ContactosDeCobranzaController.length).toBe(1);
  });

  it('prefijo propio: no choca con `finance/payment-notices/:allocationId`', () => {
    expect(Reflect.getMetadata(PATH_METADATA, ContactosDeCobranzaController)).toBe('finance/payment-contacts');
    expect([Reflect.getMetadata(METHOD_METADATA, p['delDia']), Reflect.getMetadata(PATH_METADATA, p['delDia'])]).toEqual([RequestMethod.GET, ':date']);
    expect([Reflect.getMetadata(METHOD_METADATA, p['guardar']), Reflect.getMetadata(PATH_METADATA, p['guardar'])]).toEqual([RequestMethod.PUT, '/']);
  });

  it('⛔ ver pide ver pagos, guardar pide gestionarlos, y ninguna es pública', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, p['delDia'])).toEqual([Permission.FINANCE_PAYMENTS_VER]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, p['guardar'])).toEqual([Permission.FINANCE_PAYMENTS_GESTIONAR]);
    for (const m of ['delDia', 'guardar']) expect(Reflect.getMetadata(IS_PUBLIC_KEY, p[m]), m).toBeFalsy();
  });
});
