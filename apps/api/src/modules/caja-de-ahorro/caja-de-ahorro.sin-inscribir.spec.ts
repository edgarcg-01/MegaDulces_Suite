import 'reflect-metadata';
import { CajaDeAhorroService } from './caja-de-ahorro.service';

/**
 * `[CAH.1.2b]` — **Registrar la semana frena si el recibo descuenta a quien no es socio.**
 *
 * Lo que defiende: que `asentarSemana` no escriba UNA sola línea —ni abra una cuenta, que es
 * inmutable— cuando el recibo de la semana trae a alguien que RH no inscribió; que la pantalla lo
 * sepa antes de pulsar (`verSemana` y la bandeja), y que una membresía borrada no cuente.
 *
 * ⛔ El doble APLICA lo que el SQL pide (`deleted_at IS NULL` y el filtro por personas), leyéndolo
 * del texto de la consulta. Si alguien quita el `deleted_at`, el socio borrado vuelve a contar y
 * aquí sale rojo, en vez de que el doble absuelva la consulta.
 */

interface Membresia { employee_code: string; joined_on: string; left_on?: string | null; deleted?: boolean }
interface LlamadaSql { sql: string; bind: unknown[] }

const SABADO = '2026-12-05';

function renglon(employee_code: string, p: Partial<Record<string, string>> = {}): Record<string, string> {
  return {
    source_repo: '12677b5d', employee_code, payroll_doc: `doc-${employee_code}`, concept_code: '056',
    amount: '200.000000', period_from: SABADO, period_to: '2026-12-11', paid_on: '2026-12-11',
    payroll_type: 'ORDINARIA', periodicity: 'SEMANAL', full_name: `PERSONA ${employee_code}`, ...p,
  };
}

function doble(renglones: Record<string, string>[], membresias: Membresia[]) {
  const llamadas: LlamadaSql[] = [];
  let id = 0;
  const trx = {
    raw(sql: string, bind: unknown[] = []) {
      llamadas.push({ sql, bind });
      if (sql.includes('max(d.period_from)')) return Promise.resolve({ rows: [{ ultimo: SABADO, recibido: null }] });
      if (sql.includes('v_nomina_detalle_concepto')) return Promise.resolve({ rows: renglones });
      if (sql.includes('hr.savings_members')) {
        const filtraBorrados = /deleted_at IS NULL/.test(sql);
        const porCodigo = /employee_code = ANY\(\?\)/.test(sql) ? new Set(bind[0] as string[]) : null;
        const rows = membresias
          .filter((m) => !(filtraBorrados && m.deleted))
          .filter((m) => !porCodigo || porCodigo.has(m.employee_code))
          .map((m) => ({ employee_code: m.employee_code, member_no: 1, joined_on: m.joined_on,
                         left_on: m.left_on ?? null, left_reason: m.left_on ? 'baja' : null, authority: 'RH' }));
        return Promise.resolve({ rows });
      }
      if (sql.includes('cashbook.entries')) return Promise.resolve({ rows: [] });
      if (sql.includes('open_account')) return Promise.resolve({ rows: [{}] });
      if (sql.includes('post_entry')) { id += 1; return Promise.resolve({ rows: [{ id: `entry-${id}` }] }); }
      throw new Error('consulta no prevista por el doble: ' + sql);
    },
  };
  const svc = new CajaDeAhorroService(
    { run: (_c: unknown, f: () => unknown) => f(), requireTenantId: () => undefined } as never,
    { run: (f: (t: unknown) => unknown) => f(trx) } as never,
  );
  const de = (aguja: string) => llamadas.filter((l) => l.sql.includes(aguja));
  return { svc, de };
}

const inscrito = (employee_code: string, o: Partial<Membresia> = {}): Membresia =>
  ({ employee_code, joined_on: '2026-12-01', ...o });

describe('[CAH.1.2b] registrar la semana frena si el recibo descuenta a quien no es socio', () => {
  it('todos inscritos: la semana se puede registrar y la lista viene vacía', async () => {
    const { svc } = doble([renglon('A'), renglon('B')], [inscrito('A'), inscrito('B')]);
    const v = await svc.verSemana(SABADO);
    expect(v.sinInscribir).toEqual([]);
    expect(v.puedeAsentarse).toBe(true);
    const r = await svc.asentarSemana(SABADO);
    expect(r.asentados).toBe(2);
  });

  it('al verla dice quién falta, con su nombre, lo que se le descontó (ahorro y préstamo juntos) y el día', async () => {
    const { svc } = doble(
      [renglon('A'), renglon('B'), renglon('B', { payroll_doc: 'p-B', concept_code: '057', amount: '150.500000' })],
      [inscrito('A')],
    );
    const v = await svc.verSemana(SABADO);
    expect(v.puedeAsentarse).toBe(false);
    expect(v.conflictos).toEqual([]);
    expect(v.sinInscribir).toEqual([{ employeeCode: 'B', nombre: 'PERSONA B', centavos: '35050', paidOn: '2026-12-11' }]);
  });

  it('⛔⛔ al registrar devuelve 422 y NO escribe una sola línea ni abre una sola cuenta, tampoco de quien sí es socio', async () => {
    const { svc, de } = doble([renglon('A'), renglon('B')], [inscrito('A')]);
    await expect(svc.asentarSemana(SABADO)).rejects.toMatchObject({
      response: { codigo: 'descontados_sin_inscribir', sinInscribir: [expect.objectContaining({ employeeCode: 'B' })] },
    });
    expect(de('post_entry')).toHaveLength(0);
    expect(de('open_account')).toHaveLength(0);
  });

  it('el mensaje dice cuántas personas y quién lo arregla', async () => {
    const { svc } = doble([renglon('A'), renglon('B'), renglon('C')], [inscrito('A')]);
    await expect(svc.asentarSemana(SABADO)).rejects.toMatchObject({
      response: { mensaje: expect.stringMatching(/a 2 personas que no estaban inscritas.*RH las inscriba en Socios/) },
    });
  });

  it('⛔ quien se inscribió después del día de pago no era socio esa semana', async () => {
    const { svc } = doble([renglon('A')], [inscrito('A', { joined_on: '2026-12-12' })]);
    const v = await svc.verSemana(SABADO);
    expect(v.sinInscribir.map((s) => s.employeeCode)).toEqual(['A']);
  });

  it('⛔ una membresía BORRADA no cuenta como inscripción', async () => {
    const { svc } = doble([renglon('A')], [inscrito('A', { deleted: true })]);
    const v = await svc.verSemana(SABADO);
    expect(v.sinInscribir.map((s) => s.employeeCode)).toEqual(['A']);
  });

  it('un conflicto de importe se dice primero: pide mirar el recibo antes que inscribir', async () => {
    const { svc } = doble(
      [renglon('A', { payroll_doc: 'd1', amount: '100.000000' }), renglon('A', { payroll_doc: 'd2', amount: '150.000000' }), renglon('B')],
      [],
    );
    await expect(svc.asentarSemana(SABADO)).rejects.toMatchObject({ response: { codigo: 'semana_con_conflictos' } });
  });

  it('en la bandeja la semana sale DETENIDA y cuenta a quién falta', async () => {
    const { svc } = doble([renglon('A'), renglon('B')], [inscrito('A')]);
    const b = await svc.verSemanas(SABADO);
    expect(b.semanas[0]).toMatchObject({ semana: SABADO, estado: 'detenida', sinInscribir: 1, conflictos: 0 });
  });

  it('en la bandeja, con todos inscritos, sigue LISTA', async () => {
    const { svc } = doble([renglon('A'), renglon('B')], [inscrito('A'), inscrito('B')]);
    const b = await svc.verSemanas(SABADO);
    expect(b.semanas[0]).toMatchObject({ estado: 'lista', sinInscribir: 0 });
  });
});
