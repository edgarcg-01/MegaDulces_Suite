import { PurchaseFlowService } from './purchase-flow.service';

/** El Flujo decía «Tiene 1 día(s)» de una requisición de hoy: desde las 18:00 el día UTC ya es el siguiente. */
describe('PurchaseFlowService: «hoy» es el día de México', () => {
  it('ninguna consulta usa el día de la sesión, y la antigüedad y la ventana se cuentan en México', async () => {
    const sql: string[] = [];
    const trx = {
      raw: async (q: string) => {
        sql.push(q);
        return { rows: q.includes('AS hasta') ? [{ desde: '2026-12-01', hasta: '2026-12-31' }] : [] };
      },
    };
    const svc = new PurchaseFlowService(
      { run: (cb: (t: typeof trx) => unknown) => cb(trx) } as never,
      { requireTenantId: () => 't' } as never,
      { readParam: async () => null } as never,
    );

    const r = await svc.flow({ dias: 30 });

    expect(r.hasta).toBe('2026-12-31');
    expect(sql).toHaveLength(2);
    expect(sql.join('\n')).not.toMatch(/CURRENT_DATE/i);
    const hoy = `(now() AT TIME ZONE 'America/Mexico_City')::date`;
    expect(sql[0]).toContain(`${hoy}::text AS hasta`);
    expect(sql[1]).toContain(`${hoy} - (r.created_at AT TIME ZONE 'America/Mexico_City')::date AS dias_desde`);
    expect(sql[1]).toContain(`((${hoy} - CAST(:dias AS int))::timestamp AT TIME ZONE 'America/Mexico_City')`);
  });
});
