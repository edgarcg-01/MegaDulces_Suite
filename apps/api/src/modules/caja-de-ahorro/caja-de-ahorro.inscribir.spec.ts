import 'reflect-metadata';
import { CajaDeAhorroService } from './caja-de-ahorro.service';

/**
 * `[CAH.1.0a]` — El número de socio lo asigna el SERVIDOR al inscribir (Edgar, 2026-12-15).
 *
 * ── Qué prueba esto, y qué NO ──────────────────────────────────────────────────────────────
 * Prueba lo que el servicio DECIDE: que el número es el más alto que devuelve la base más uno,
 * que ignora un número que mande el cliente, y que el candado de las altas se toma ANTES de leer
 * nada (si se tomara después, dos altas a la vez leerían el mismo máximo).
 *
 * ⛔ **NO** prueba que el candado serialice de verdad ni que `max()` cuente a los dados de baja y
 * a los borrados: eso es Postgres, y un doble que «devuelve el máximo» se pondría verde con el
 * `WHERE deleted_at IS NULL` agregado. Lo que sí se fija acá es el TEXTO de esa consulta: que no
 * filtra por baja ni por borrado. El ensayo contra base real queda declarado como pendiente.
 */

interface LlamadaSql { sql: string; bind: unknown[] }

function dobleDelAlta(opciones: { maximoMasUno?: number; enNomina?: boolean } = {}) {
  const llamadas: LlamadaSql[] = [];
  let inscrito: { member_no: number } | null = null;
  const trx = {
    raw(sql: string, bind: unknown[] = []) {
      llamadas.push({ sql, bind });
      if (sql.includes('pg_advisory_xact_lock')) return Promise.resolve({ rows: [{}] });
      if (sql.includes('coalesce(max(member_no)')) return Promise.resolve({ rows: [{ siguiente: String(opciones.maximoMasUno ?? 1) }] });
      if (sql.includes('FROM hr.savings_members')) {
        return Promise.resolve({
          rows: inscrito ? [{
            id: 'm-1', employee_code: 'E55', member_no: inscrito.member_no, joined_on: '2026-12-12',
            left_on: null, left_reason: null, authority: 'Acuerdo del fondo',
          }] : [],
        });
      }
      if (sql.includes('v_nomina_empleado')) {
        return Promise.resolve({ rows: opciones.enNomina === false ? [] : [{ full_name: 'ALEJO ASCENCIO AARON' }] });
      }
      if (sql.includes('INSERT INTO hr.savings_members')) {
        inscrito = { member_no: Number(bind[1]) };
        return Promise.resolve({ rows: [{ id: 'm-1' }] });
      }
      if (sql.includes('INSERT INTO hr.savings_member_quotas') || sql.includes('INSERT INTO hr.savings_member_periods')) {
        return Promise.resolve({ rows: [] });
      }
      if (sql.includes('FROM hr.savings_member_quotas')) {
        return Promise.resolve({ rows: [{ minor: '50000', valid_from: '2026-12-12', valid_to: null, authority: 'Acuerdo del fondo' }] });
      }
      if (sql.includes('FROM hr.savings_member_periods')) {
        return Promise.resolve({ rows: [{ status: 'activo', reason: null, valid_from: '2026-12-12', valid_to: null, authority: 'Acuerdo del fondo' }] });
      }
      if (sql.includes('open_account')) return Promise.resolve({ rows: [{}] });
      throw new Error('consulta no prevista por el doble: ' + sql);
    },
  };
  const svc = new CajaDeAhorroService(
    { run: (_c: unknown, f: () => unknown) => f(), requireTenantId: () => undefined } as never,
    { run: (f: (t: unknown) => unknown) => f(trx) } as never,
  );
  const indice = (aguja: string) => llamadas.findIndex((l) => l.sql.includes(aguja));
  return { svc, llamadas, indice };
}

const alta = { empleado: 'E55', desde: '2026-12-12', cuotaMinor: '50000', autoridad: 'Acuerdo del fondo' };

describe('[CAH.1.0a] inscribir — el número de socio lo asigna el servidor', () => {
  it('inserta el número que da la base (el más alto más uno) y lo dice en el resultado', async () => {
    const { svc, llamadas } = dobleDelAlta({ maximoMasUno: 42 });
    const r = await svc.inscribir(alta);
    const insert = llamadas.find((l) => l.sql.includes('INSERT INTO hr.savings_members'));
    expect(insert?.bind[1]).toBe(42);
    expect(r.socio.memberNo).toBe(42);
    expect(r.hecho).toContain('socio 42');
  });

  it('⛔ ignora un número que mande el cliente', async () => {
    const { svc, llamadas } = dobleDelAlta({ maximoMasUno: 7 });
    await svc.inscribir({ ...alta, memberNo: 1 } as typeof alta);
    expect(llamadas.find((l) => l.sql.includes('INSERT INTO hr.savings_members'))?.bind[1]).toBe(7);
  });

  it('⭐ el candado de las altas va ANTES de leer al socio y antes de calcular el número', async () => {
    const { svc, indice } = dobleDelAlta();
    await svc.inscribir(alta);
    const candado = indice('pg_advisory_xact_lock');
    expect(candado).toBe(0);
    expect(candado).toBeLessThan(indice('FROM hr.savings_members'));
    expect(candado).toBeLessThan(indice('coalesce(max(member_no)'));
  });

  it('⛔ el máximo cuenta a TODOS los del tenant — bajas y borrados incluidos —: un número no se reutiliza', async () => {
    const { svc, llamadas } = dobleDelAlta();
    await svc.inscribir(alta);
    const sql = llamadas.find((l) => l.sql.includes('coalesce(max(member_no)'))?.sql ?? '';
    expect(sql).toContain('current_tenant_id()');
    expect(sql).not.toMatch(/deleted_at|left_on/);
  });

  it('a quien la nómina no conoce no se le asigna número: frena antes', async () => {
    const { svc, indice } = dobleDelAlta({ enNomina: false });
    await expect(svc.inscribir(alta)).rejects.toThrow();
    expect(indice('INSERT INTO hr.savings_members')).toBe(-1);
  });
});
