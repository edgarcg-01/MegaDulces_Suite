import { CustomerLedgerService } from './customer-ledger.service';

/**
 * `[CAU.5]` El recordatorio que salió al cliente cuenta como último contacto en Cartera; el ensayo no.
 *
 * Se lee de la bandeja del recordatorio (`finance.customer_payment_reminders`), no se copia a los contactos. La consulta
 * real se ejerció en prod como `app_runtime`, en sólo lectura, el 2026-12-17: con el filtro invertido a propósito
 * (el ensayo como si hubiera llegado) daba 50 cuentas con canal `correo`; con el filtro real, ninguna.
 */
function servicio(tablas: { contactos: boolean; recordatorios: boolean }) {
  const llamadas: Array<{ sql: string; b: unknown[] }> = [];
  const trx = {
    raw: async (sql: string, b: unknown[] = []) => {
      llamadas.push({ sql, b });
      if (/to_regclass/.test(sql)) return { rows: [{ ok: tablas.contactos, correo: tablas.recordatorios }] };
      return { rows: [{ sucursal: '06', cliente_code: 'C1001', canal: 'correo', at: '2026-12-18T15:00:00Z', por: 'recordatorio automático' }] };
    },
  };
  const s = Object.create(CustomerLedgerService.prototype) as CustomerLedgerService;
  const leer = () => (s as unknown as { ultimosContactos: (t: unknown, id: string) => Promise<Map<string, unknown> | null> }).ultimosContactos(trx, 't1');
  return { leer, llamadas };
}

describe('[CAU.5] Cartera: el recordatorio por correo es un contacto', () => {
  it('suma los recordatorios ENVIADOS que no son ensayo, con su tenant', async () => {
    const { leer, llamadas } = servicio({ contactos: true, recordatorios: true });
    const m = await leer();
    const q = llamadas[1];
    expect(q.sql).toContain('finance.customer_payment_reminders');
    expect(q.sql).toMatch(/status = 'enviado'/);
    expect(q.sql).toMatch(/NOT rehearsal/);
    expect(q.b).toEqual(['t1', 't1']);
    expect(m?.get('06|C1001')).toEqual({ at: '2026-12-18T15:00:00Z', canal: 'correo', por: 'recordatorio automático' });
  });

  it('sin la bandeja del recordatorio, lee sólo los contactos de la ficha', async () => {
    const { leer, llamadas } = servicio({ contactos: true, recordatorios: false });
    await leer();
    expect(llamadas[1].sql).not.toContain('customer_payment_reminders');
    expect(llamadas[1].b).toEqual(['t1']);
  });

  it('sin la tabla de contactos declara que no se puede medir (null), no «sin contactar»', async () => {
    const { leer, llamadas } = servicio({ contactos: false, recordatorios: true });
    expect(await leer()).toBeNull();
    expect(llamadas).toHaveLength(1);
  });
});
