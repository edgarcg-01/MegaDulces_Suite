import { CustomerFieldService } from './customer-field.service';

/**
 * `[ALC.7.2]` El verbo de corregir una ficha, contra una base fingida. Lo que se ejerce acá es la
 * **decisión** —qué se asienta, qué no y qué contesta—, no el SQL: eso se prueba contra base real.
 *
 * Las filas fingidas imitan lo medido en prod el 2026-12-11: una clave vive en varias bases y las
 * bases **no dicen lo mismo** (202 nombres, 178 direcciones, 244 RFC y 101 teléfonos difieren entre
 * las 2,802 claves que viven en dos o más).
 */

interface Estado {
  enKepler: Record<string, unknown>[];
  insertados: Record<string, unknown>[];
  candados: string[];
  ligaCliente: string | null;
}

function baseFingida(e: Estado) {
  const consulta = () => {
    const q: any = {
      insert(filas: Record<string, unknown>[]) { e.insertados.push(...filas); return q; },
      returning() { return Promise.resolve(e.insertados.map((_, i) => ({ id: `f-${i}` }))); },
    };
    return q;
  };
  const trx: any = () => consulta();
  trx.raw = (sql: string, v?: unknown[]) => {
    if (sql.includes('pg_advisory_xact_lock')) { e.candados.push(String(v?.[0])); return Promise.resolve({ rows: [] }); }
    if (sql.includes('kepler_ods.kdud')) return Promise.resolve({ rows: e.enKepler });
    if (sql.includes('commercial.customers')) {
      return Promise.resolve({ rows: e.ligaCliente ? [{ id: e.ligaCliente }] : [] });
    }
    return Promise.resolve({ rows: [] });
  };
  return trx;
}

const EN_DOS_BASES = [
  { sucursal: '01', c3: 'LA ESQUINA', c4: 'JUAREZ 10', c5: 'CENTRO', c6: 'MICH', c7: '3525210001', c8: '', c9: '', c10: 'XAXX010101000', c11: '', c27: '59600', c30: '' },
  // La 07 dice OTRO nombre y OTRO teléfono: igualarlas es parte del acto.
  { sucursal: '07', c3: 'LA ESQUINA SA', c4: 'JUAREZ 10', c5: 'CENTRO', c6: 'MICH', c7: '4431110000', c8: '', c9: '', c10: 'XAXX010101000', c11: '', c27: '59600', c30: '' },
];

function servicio(parcial: Partial<Estado> = {}) {
  const e: Estado = { enKepler: EN_DOS_BASES, insertados: [], candados: [], ligaCliente: null, ...parcial };
  const tk = { run: (fn: (trx: unknown) => unknown) => fn(baseFingida(e)) } as any;
  const ctx = { get: () => ({ userId: 'u-1', tenantId: 't-1' }) } as any;
  return { svc: new CustomerFieldService(tk, ctx), e };
}

const MOTIVO = 'el cliente cambió de razón social';

describe('[ALC.7.2] corregir una ficha', () => {
  it('⭐ asienta UNA FILA POR BASE: el valor anterior no es uno', async () => {
    const { svc, e } = servicio();
    const r = await svc.corregir({ erp_customer_code: ' c00123 ', motivo: MOTIVO, cambios: [{ campo: 'c3', valor: 'LA ESQUINA SA DE CV' }] });
    expect(r.resultado).toBe('asentado');
    expect(e.insertados).toHaveLength(2);
    expect(e.insertados.map((f) => f['branch'])).toEqual(['01', '07']);
    // Y cada fila guarda lo que decía ESA base, no un valor común.
    expect(e.insertados.map((f) => f['old_value'])).toEqual(['LA ESQUINA', 'LA ESQUINA SA']);
    expect(new Set(e.insertados.map((f) => f['new_value']))).toEqual(new Set(['LA ESQUINA SA DE CV']));
  });

  it('las filas de un acto comparten request_id, y la clave va normalizada', async () => {
    const { svc, e } = servicio();
    const r = await svc.corregir({ erp_customer_code: ' c00123 ', motivo: MOTIVO, cambios: [{ campo: 'c3', valor: 'OTRO NOMBRE' }] });
    const ids = new Set(e.insertados.map((f) => f['request_id']));
    expect(ids.size).toBe(1);
    expect([...ids][0]).toBe(r.request_id);
    expect(new Set(e.insertados.map((f) => f['erp_customer_code']))).toEqual(new Set(['C00123']));
  });

  it('⭐ lo que ya dice lo que se pide NO se asienta: repetir no escribe (ley 6)', async () => {
    const { svc, e } = servicio();
    // La 01 ya dice ese teléfono; la 07 dice otro. Sólo debe asentarse la 07.
    const r = await svc.corregir({ erp_customer_code: 'C00123', motivo: MOTIVO, cambios: [{ campo: 'c7', valor: '352 521 00 01' }] });
    expect(r.resultado).toBe('asentado');
    expect(e.insertados).toHaveLength(1);
    expect(e.insertados[0]['branch']).toBe('07');
    expect(e.insertados[0]['old_value']).toBe('4431110000');
  });

  it('si TODAS las bases ya dicen eso, no escribe nada y lo dice', async () => {
    const { svc, e } = servicio();
    const r = await svc.corregir({ erp_customer_code: 'C00123', motivo: MOTIVO, cambios: [{ campo: 'c10', valor: 'xaxx010101000' }] });
    expect(e.insertados).toHaveLength(0);
    expect(r.kepler_pendiente).toBe(false);
    expect(r.hallazgos.some((h) => h.mensaje.includes('ya dice eso'))).toBe(true);
  });

  it('⛔ una clave que no existe en ninguna base se rechaza, sin escribir', async () => {
    const { svc, e } = servicio({ enKepler: [] });
    const r = await svc.corregir({ erp_customer_code: 'NO-EXISTE', motivo: MOTIVO, cambios: [{ campo: 'c3', valor: 'X' }] });
    expect(r.resultado).toBe('rechazado');
    expect(e.insertados).toHaveLength(0);
  });

  it('⛔ D27: una casilla fuera de identidad se rechaza antes de tocar la base', async () => {
    const { svc, e } = servicio();
    const r = await svc.corregir({ erp_customer_code: 'C00123', motivo: MOTIVO, cambios: [{ campo: 'c15' as never, valor: '99999' }] });
    expect(r.resultado).toBe('rechazado');
    expect(e.insertados).toHaveLength(0);
    expect(e.candados).toHaveLength(1); // el candado se toma, pero no se escribe
  });

  it('toma el candado por clave: dos clics del pánico no asientan dos actos', async () => {
    const { svc, e } = servicio();
    await svc.corregir({ erp_customer_code: 'c00123', motivo: MOTIVO, cambios: [{ campo: 'c3', valor: 'OTRO' }] });
    expect(e.candados).toEqual(['alc72:C00123']);
  });

  it('⚠️ kepler_pendiente es TRUE y toda fila nace pendiente: el GRANT no corrió', async () => {
    const { svc, e } = servicio();
    const r = await svc.corregir({ erp_customer_code: 'C00123', motivo: MOTIVO, cambios: [{ campo: 'c3', valor: 'OTRO' }] });
    expect(r.kepler_pendiente).toBe(true);
    expect(new Set(e.insertados.map((f) => f['kepler_status']))).toEqual(new Set(['pendiente']));
    expect(r.resultados.every((x) => x.estado === 'pendiente')).toBe(true);
  });

  it('un aviso sin reconocer no se asienta; reconocido, sí', async () => {
    const largo = 'B'.repeat(90);
    const sin = servicio();
    const r1 = await sin.svc.corregir({ erp_customer_code: 'C00123', motivo: MOTIVO, cambios: [{ campo: 'c3', valor: largo }] });
    expect(r1.resultado).toBe('rechazado');
    expect(sin.e.insertados).toHaveLength(0);

    const con = servicio();
    const r2 = await con.svc.corregir({ erp_customer_code: 'C00123', motivo: MOTIVO, cambios: [{ campo: 'c3', valor: largo }], confirmar_avisos: true });
    expect(r2.resultado).toBe('asentado');
    expect(con.e.insertados).toHaveLength(2);
  });

  it('el motivo se guarda recortado en cada fila', async () => {
    const { svc, e } = servicio();
    await svc.corregir({ erp_customer_code: 'C00123', motivo: `  ${MOTIVO}  \r\n`, cambios: [{ campo: 'c3', valor: 'OTRO' }] });
    expect(new Set(e.insertados.map((f) => f['reason']))).toEqual(new Set([MOTIVO]));
  });

  it('⭐ "antes" dice qué dice cada base y marca las que discrepan', async () => {
    const { svc } = servicio();
    const antes = await svc.antes('C00123');
    const nombre = antes.find((c) => c.campo === 'c3');
    expect(nombre?.divergente).toBe(true);
    expect(nombre?.rotulo).toBe('Nombre');
    expect(nombre?.sucursales).toEqual([
      { branch: '01', valor: 'LA ESQUINA' },
      { branch: '07', valor: 'LA ESQUINA SA' },
    ]);
    // La dirección coincide en las dos: no es divergente.
    expect(antes.find((c) => c.campo === 'c4')?.divergente).toBe(false);
    // Y están las once de D27, ni una más.
    expect(antes).toHaveLength(11);
  });
});

describe('[ALC.7.2] la ficha de la Suite no queda con otra verdad', () => {
  function conEspejo(ligaCliente: string | null) {
    const e: Estado = { enKepler: EN_DOS_BASES, insertados: [], candados: [], ligaCliente };
    const espejo: { sql: string; v: unknown[] }[] = [];
    const base = baseFingida(e);
    const raw = base.raw;
    base.raw = (sql: string, v?: unknown[]) => {
      if (sql.includes('UPDATE commercial.customers')) { espejo.push({ sql, v: v ?? [] }); return Promise.resolve({ rows: [] }); }
      return raw(sql, v);
    };
    const tk = { run: (fn: (trx: unknown) => unknown) => fn(base) } as any;
    const ctx = { get: () => ({ userId: 'u-1', tenantId: 't-1' }) } as any;
    return { svc: new CustomerFieldService(tk, ctx), espejo, e };
  }

  it('⭐ corregir el nombre lo deja igual en la ficha de la Suite', async () => {
    const { svc, espejo } = conEspejo('cust-9');
    await svc.corregir({ erp_customer_code: 'C00123', motivo: MOTIVO, cambios: [{ campo: 'c3', valor: 'LA ESQUINA SA DE CV' }] });
    expect(espejo).toHaveLength(1);
    expect(espejo[0].sql).toContain('name = $2');
    expect(espejo[0].v).toEqual(['cust-9', 'LA ESQUINA SA DE CV']);
  });

  it('una clave SIN fila en la Suite no intenta actualizar nada', async () => {
    const { svc, espejo } = conEspejo(null);
    await svc.corregir({ erp_customer_code: 'C00123', motivo: MOTIVO, cambios: [{ campo: 'c3', valor: 'OTRO' }] });
    expect(espejo).toHaveLength(0);
  });

  it('una casilla sin equivalente en la Suite no la toca', async () => {
    const { svc, espejo } = conEspejo('cust-9');
    // La colonia (c5) no tiene columna espejo.
    await svc.corregir({ erp_customer_code: 'C00123', motivo: MOTIVO, cambios: [{ campo: 'c5', valor: 'SAN JOSE' }] });
    expect(espejo).toHaveLength(0);
  });

  it('vaciar una casilla deja null en la Suite, no cadena vacía', async () => {
    const { svc, espejo } = conEspejo('cust-9');
    await svc.corregir({ erp_customer_code: 'C00123', motivo: MOTIVO, cambios: [{ campo: 'c7', valor: '' }] });
    expect(espejo[0].v).toEqual(['cust-9', null]);
  });
});
