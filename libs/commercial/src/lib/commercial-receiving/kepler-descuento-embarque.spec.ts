import { aMillonesimas, aplicarDescuento, clasificarContraLaFoto, deMillonesimas, leerFoto, planDescuento } from './kepler-descuento-embarque';

/**
 * `[PQ.189]` **Lo recibido baja el pendiente del embarque en el origen, en unidad base, y el embarque queda R o F.**
 *
 * Los valores esperados salen de TESTIGOS medidos el 2026-12-13 en prod, sólo lectura (`kepler_ods`), antes de este
 * código, y de leer la pantalla de Kepler (`guarda_kdm2`):
 *   - En los 10 embarques TI que Kepler dejó en `R`, **203 de 203 renglones** cumplen `c9 − c24` = lo que recibieron sus
 *     `U-A-50` en `c9` (unidad base), incluidos los 121 con factor ≠ 1 y los 4 recibidos a medias. O sea: el pendiente
 *     baja por lo recibido EN UNIDAD BASE, no en cajas.
 *   - Los 10 `R` tienen `c42 = 1` y conservan pendiente; los 4,465 `F` tienen `c42 = 0`.
 *   - Recibir de más existe en Kepler: 5 renglones de embarques `F` quedaron con `c24 < 0`. DT13 lo frena en la Suite.
 *
 * ⚠️ **LÍMITE DECLARADO:** el doble no es Kepler. Que estas consultas corran contra el Kepler REAL (tipos de `c4`, `c5`,
 * `c7`, `c24`, `c42`; los permisos de la clave) sólo lo dice el primer canario, que corre Edgar con la clave: aquí
 * queda NO MEDIDO. La llave (`c4 = 41::numeric`, `c5 = $2::numeric`, `c7 = $4::numeric`) es la misma forma que ya
 * escribe en prod `factura-no-fiscal.escritor.ts`.
 */

describe('[PQ.189] aMillonesimas / deMillonesimas: cuentas exactas en unidad base', () => {
  it('lee lo que Kepler devuelve en c24 (numeric con ceros, enteros, kilos)', () => {
    expect(aMillonesimas('48.0000')).toBe(48_000_000n);
    expect(aMillonesimas('48')).toBe(48_000_000n);
    expect(aMillonesimas(' 2.5 ')).toBe(2_500_000n);
    expect(aMillonesimas(0)).toBe(0n);
    expect(aMillonesimas('-3')).toBe(-3_000_000n);
  });

  it('⛔ no adivina: vacío, texto, exponente o más de seis decimales con cifra → null', () => {
    expect(aMillonesimas('')).toBeNull();
    expect(aMillonesimas(null)).toBeNull();
    expect(aMillonesimas('12 cajas')).toBeNull();
    expect(aMillonesimas(1e21)).toBeNull();
    expect(aMillonesimas(Number.NaN)).toBeNull();
    expect(aMillonesimas('0.30000000000000004')).toBeNull();
  });

  it('CONTROL: ceros de sobra después del sexto decimal sí se aceptan', () => {
    expect(aMillonesimas('1.2500000000')).toBe(1_250_000n);
  });

  it('escribe sin ceros de sobra', () => {
    expect(deMillonesimas(48_000_000n)).toBe('48');
    expect(deMillonesimas(1_250_000n)).toBe('1.25');
    expect(deMillonesimas(0n)).toBe('0');
    expect(deMillonesimas(-500_000n)).toBe('-0.5');
  });
});

describe('[PQ.189] planDescuento: la cuenta y el estado', () => {
  it('recepción completa: todo pendiente a cero y el embarque F (c42 0)', () => {
    const p = planDescuento(
      [{ renglon: 1, pendiente: '48.0000' }, { renglon: 2, pendiente: '12.0000' }],
      [{ renglon: 1, recibidoBase: 48 }, { renglon: 2, recibidoBase: '12' }],
    );
    expect(p).toEqual({
      ok: true,
      valor: {
        renglones: [
          { renglon: 1, pendienteAntes: '48', recibidoBase: '48', pendienteDespues: '0' },
          { renglon: 2, pendienteAntes: '12', recibidoBase: '12', pendienteDespues: '0' },
        ],
        estado: { c42: 0, c43: 'F' },
        renglonesConPendiente: 0,
      },
    });
  });

  it('recepción con faltante: el renglón conserva su pendiente y el embarque queda R (c42 1), como los 10 R medidos', () => {
    // Caja de 24 (factor 24): llegaron 2 cajas de 3 → se descuenta 48 en unidad base, no 2.
    const p = planDescuento([{ renglon: 1, pendiente: '72' }], [{ renglon: 1, recibidoBase: 2 * 24 }]);
    expect(p.ok && p.valor.renglones).toEqual([{ renglon: 1, pendienteAntes: '72', recibidoBase: '48', pendienteDespues: '24' }]);
    expect(p.ok && p.valor.estado).toEqual({ c42: 1, c43: 'R' });
  });

  it('un renglón del embarque que no llegó en absoluto deja el embarque en R y no se escribe', () => {
    const p = planDescuento(
      [{ renglon: 1, pendiente: '10' }, { renglon: 2, pendiente: '5' }],
      [{ renglon: 1, recibidoBase: 10 }],
    );
    expect(p.ok && p.valor.renglones.map((r) => r.renglon)).toEqual([1]);
    expect(p.ok && p.valor.estado).toEqual({ c42: 1, c43: 'R' });
    expect(p.ok && p.valor.renglonesConPendiente).toBe(1);
  });

  it('segunda recepción de un R: el renglón que ya estaba en cero no lo deja abierto → F (aquí difiere de npar_ori de Kepler)', () => {
    const p = planDescuento(
      [{ renglon: 1, pendiente: '0.0000' }, { renglon: 2, pendiente: '6' }],
      [{ renglon: 2, recibidoBase: 6 }],
    );
    expect(p.ok && p.valor.estado).toEqual({ c42: 0, c43: 'F' });
  });

  it('kilos: resta exacta donde el punto flotante falla (0.3 − 0.1)', () => {
    const p = planDescuento([{ renglon: 1, pendiente: '0.3' }], [{ renglon: 1, recibidoBase: '0.1' }]);
    expect(p.ok && p.valor.renglones[0].pendienteDespues).toBe('0.2');
  });

  it('lo recibido en cero no se escribe', () => {
    const p = planDescuento(
      [{ renglon: 1, pendiente: '4' }, { renglon: 2, pendiente: '4' }],
      [{ renglon: 1, recibidoBase: 0 }, { renglon: 2, recibidoBase: 4 }],
    );
    expect(p.ok && p.valor.renglones.map((r) => r.renglon)).toEqual([2]);
  });

  it('⛔ DT13: recibir más de lo pendiente se frena', () => {
    const p = planDescuento([{ renglon: 3, pendiente: '24' }], [{ renglon: 3, recibidoBase: 25 }]);
    expect(p).toEqual({ ok: false, motivo: expect.stringContaining('DT13') });
    expect(!p.ok && p.motivo).toContain('Renglón 3');
  });

  it('⛔ DT13: un renglón que ya no tiene pendiente no recibe nada', () => {
    const p = planDescuento([{ renglon: 1, pendiente: '0' }], [{ renglon: 1, recibidoBase: 1 }]);
    expect(p.ok).toBe(false);
  });

  it('CONTROL de DT13: recibir exactamente lo pendiente sí pasa', () => {
    expect(planDescuento([{ renglon: 3, pendiente: '24' }], [{ renglon: 3, recibidoBase: 24 }]).ok).toBe(true);
  });

  it('⛔ renglón que el embarque no tiene, repetido, negativo o ilegible', () => {
    const e = [{ renglon: 1, pendiente: '10' }];
    expect(planDescuento(e, [{ renglon: 9, recibidoBase: 1 }])).toEqual({ ok: false, motivo: 'El embarque no tiene el renglón 9' });
    expect(planDescuento(e, [{ renglon: 1, recibidoBase: 1 }, { renglon: 1, recibidoBase: 1 }]).ok).toBe(false);
    expect(planDescuento(e, [{ renglon: 1, recibidoBase: -1 }]).ok).toBe(false);
    expect(planDescuento(e, [{ renglon: 1, recibidoBase: 'dos' }]).ok).toBe(false);
  });

  it('⛔ embarque sin renglones, con pendiente ilegible o renglón repetido', () => {
    expect(planDescuento([], [{ renglon: 1, recibidoBase: 1 }]).ok).toBe(false);
    expect(planDescuento([{ renglon: 1, pendiente: '' }], [{ renglon: 1, recibidoBase: 1 }]).ok).toBe(false);
    expect(planDescuento([{ renglon: 1, pendiente: '1' }, { renglon: 1, pendiente: '1' }], [{ renglon: 1, recibidoBase: 1 }]).ok).toBe(false);
  });

  it('⛔ nada recibido no es un descuento', () => {
    expect(planDescuento([{ renglon: 1, pendiente: '1' }], [])).toEqual({ ok: false, motivo: 'No hay nada recibido que descontar' });
    expect(planDescuento([{ renglon: 1, pendiente: '1' }], [{ renglon: 1, recibidoBase: 0 }]).ok).toBe(false);
  });
});

describe('[PQ.189] clasificarContraLaFoto: ¿el descuento falta o ya salió?', () => {
  const foto = [{ renglon: 1, recibidoBase: '30', pendienteAntes: '100' }];

  it('pendiente igual a la foto → falta', () => {
    expect(clasificarContraLaFoto([{ renglon: 1, pendiente: '100' }], foto)).toEqual({ ok: true, valor: 'falta' });
  });

  it('pendiente = foto − recibido → aplicado (el COMMIT salió y se perdió la respuesta)', () => {
    expect(clasificarContraLaFoto([{ renglon: 1, pendiente: '70' }], foto)).toEqual({ ok: true, valor: 'aplicado' });
  });

  it('⛔ cualquier otro pendiente → alguien más movió el embarque (aquí: Kepler recibió 30 más desde la foto)', () => {
    const r = clasificarContraLaFoto([{ renglon: 1, pendiente: '40' }], foto);
    expect(r).toEqual({ ok: false, motivo: expect.stringContaining('cambió desde la foto') });
  });

  it('⛔ unos renglones descontados y otros no: la Suite no lo deja así', () => {
    const r = clasificarContraLaFoto(
      [{ renglon: 1, pendiente: '70' }, { renglon: 2, pendiente: '5' }],
      [...foto, { renglon: 2, recibidoBase: '5', pendienteAntes: '5' }],
    );
    expect(r).toEqual({ ok: false, motivo: expect.stringContaining('otros no') });
  });

  it('⛔ foto ilegible, renglón que no está o nada recibido', () => {
    expect(clasificarContraLaFoto([{ renglon: 1, pendiente: '100' }], [{ renglon: 1, recibidoBase: '30', pendienteAntes: 'x' }]).ok).toBe(false);
    expect(clasificarContraLaFoto([{ renglon: 2, pendiente: '100' }], foto).ok).toBe(false);
    expect(clasificarContraLaFoto([{ renglon: 1, pendiente: '100' }], [{ renglon: 1, recibidoBase: 0, pendienteAntes: '100' }]).ok).toBe(false);
  });
});

/** El piloto de DT14: Morelia Abastos (08, TI004) embarca y Morelia Madero (07, TI009) recibe. */
const EMBARQUE = { origen: '08', serie: 2, folio: '0001824' };

/**
 * Doble del Kepler del ORIGEN: un embarque en memoria. Contesta por la etiqueta de la consulta (`-- [PQ.189] …`),
 * compara `c24` como número (igual que Postgres compara `48.0000` con `48`) y sólo reconoce la llave en su orden:
 * `$1` sucursal, `$2` serie, `$3` folio. Con la llave en otro orden, el embarque «no existe».
 */
function dobleOrigen(o: {
  c43?: string;
  c42?: string;
  c10?: string;
  renglones?: Record<number, string>;
  pvSucIp?: Record<string, string>;
  /** Simula que alguien movió el renglón entre la lectura y el UPDATE. */
  cambiaRenglon?: number;
}) {
  const kdm1 = o.c43 === undefined ? null : { c42: o.c42 ?? '1234.56', c43: o.c43, c10: o.c10 ?? 'TI009' };
  const kdm2 = new Map(Object.entries(o.renglones ?? {}).map(([k, v]) => [Number(k), v]));
  const pv = o.pvSucIp ?? { '07': 'TI009', '08': 'TI004' };
  const sqls: string[] = [];
  const client = {
    async query(sql: string, params: unknown[] = []) {
      sqls.push(sql);
      const etiqueta = (sql.match(/-- \[PQ\.189\] (.+)/) ?? [])[1]?.trim() ?? '';
      const p = params.map((x) => String(x));
      const esLaLlave = p[0] === EMBARQUE.origen && p[1] === String(EMBARQUE.serie) && p[2] === EMBARQUE.folio;
      switch (etiqueta) {
        case 'tope de espera':
          return { rowCount: null, rows: [] };
        case 'encabezado del embarque':
          return kdm1 && esLaLlave ? { rowCount: 1, rows: [{ c43: kdm1.c43, c42: kdm1.c42, c10: kdm1.c10 }] } : { rowCount: 0, rows: [] };
        case 'TI del destino':
          return pv[p[0]] ? { rowCount: 1, rows: [{ ti: pv[p[0]] }] } : { rowCount: 0, rows: [] };
        case 'renglones del embarque':
          if (!esLaLlave) return { rowCount: 0, rows: [] };
          return { rowCount: kdm2.size, rows: [...kdm2].sort(([a], [b]) => a - b).map(([renglon, pendiente]) => ({ renglon, pendiente })) };
        case 'descontar renglón': {
          const r = Number(p[3]);
          if (!esLaLlave || r === o.cambiaRenglon) return { rowCount: 0, rows: [] };
          if (!kdm2.has(r) || Number(kdm2.get(r)) !== Number(p[5])) return { rowCount: 0, rows: [] };
          kdm2.set(r, p[4]);
          return { rowCount: 1, rows: [] };
        }
        case 'estado del embarque':
          if (!kdm1 || !esLaLlave || kdm1.c43 !== p[5]) return { rowCount: 0, rows: [] };
          kdm1.c42 = p[3];
          kdm1.c43 = p[4];
          return { rowCount: 1, rows: [] };
        default:
          throw new Error(`consulta sin etiqueta conocida: ${sql.slice(0, 60)}`);
      }
    },
  };
  const escrituras = () => sqls.filter((s) => /UPDATE md\./.test(s)).length;
  return { client, kdm1, kdm2, sqls, escrituras };
}

describe('[PQ.189] leerFoto: el pendiente vivo, antes de la alta y sin escribir', () => {
  it('devuelve lo recibido con el pendiente de cada renglón (sólo lo recibido > 0)', async () => {
    const d = dobleOrigen({ c43: 'N', renglones: { 1: '48', 2: '12' } });
    const r = await leerFoto(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [{ renglon: 1, recibidoBase: 24 }, { renglon: 2, recibidoBase: 0 }] });
    expect(r).toEqual({ ok: true, valor: [{ renglon: 1, recibidoBase: '24', pendienteAntes: '48' }] });
    expect(d.sqls.some((s) => /FOR UPDATE|UPDATE md\.|SET LOCAL/.test(s))).toBe(false);
  });

  it.each([
    ['⛔ DT13 contra el pendiente VIVO: Kepler ya recibió parte y el vale trae lo embarcado completo', { c43: 'R', renglones: { 1: '40' } }, 'DT13'],
    ['⛔ embarque cerrado (F)', { c43: 'F', renglones: { 1: '100' } }, 'ya está cerrado'],
    ['⛔ embarque cancelado', { c43: 'C', renglones: { 1: '100' } }, 'cancelado'],
    ['⛔ va a otra sucursal', { c43: 'N', c10: 'TI002', renglones: { 1: '100' } }, 'no a la sucursal 07'],
  ])('%s → no hay foto', async (_caso, o, motivo) => {
    const d = dobleOrigen(o);
    const r = await leerFoto(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [{ renglon: 1, recibidoBase: 100 }] });
    expect(r).toEqual({ ok: false, motivo: expect.stringContaining(motivo) });
    expect(d.escrituras()).toBe(0);
  });
});

const conFoto = (renglon: number, recibidoBase: string | number, pendienteAntes: string) => ({ renglon, recibidoBase, pendienteAntes });

describe('[PQ.189] aplicarDescuento: escribir en el Kepler del origen con guardas', () => {
  it('descuenta cada renglón con la guarda de la foto y deja el embarque R', async () => {
    const d = dobleOrigen({ c43: 'N', renglones: { 1: '48.0000', 2: '12.0000' } });
    const r = await aplicarDescuento(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [conFoto(1, 24, '48')] });
    expect(r.ok).toBe(true);
    expect(d.kdm2.get(1)).toBe('24');
    expect(d.kdm2.get(2)).toBe('12.0000');
    expect(d.kdm1).toMatchObject({ c42: '1', c43: 'R' });
    expect(r.ok && r.valor).toMatchObject({ estadoAntes: 'N', yaAplicado: false });
  });

  it('recepción completa: el embarque queda F con c42 0', async () => {
    const d = dobleOrigen({ c43: 'N', renglones: { 1: '48.0000' } });
    await aplicarDescuento(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [conFoto(1, 48, '48')] });
    expect(d.kdm1).toMatchObject({ c42: '0', c43: 'F' });
    expect(d.kdm2.get(1)).toBe('0');
  });

  it.each([
    ['parcial (pendiente 100, recibido 30)', { 1: '100' }, [conFoto(1, 30, '100')], { c42: '1', c43: 'R' }, '70'],
    ['completa (pendiente 48, recibido 48)', { 1: '48' }, [conFoto(1, 48, '48')], { c42: '0', c43: 'F' }, '0'],
  ])('⛔ REPETIR el descuento no descuenta dos veces: %s', async (_caso, renglones, recibidos, estado, queda) => {
    const d = dobleOrigen({ c43: 'N', renglones });
    const e = { embarque: EMBARQUE, destino: '07', recibidos };
    expect((await aplicarDescuento(d.client, e)).ok).toBe(true);
    const antes = d.escrituras();
    const otra = await aplicarDescuento(d.client, e);
    expect(otra.ok && otra.valor.yaAplicado).toBe(true);
    expect(d.escrituras()).toBe(antes);
    expect(d.kdm2.get(1)).toBe(queda);
    expect(d.kdm1).toMatchObject(estado);
  });

  it('⛔ si el embarque cambió desde la foto (Kepler recibió de nuevo), no escribe', async () => {
    const d = dobleOrigen({ c43: 'R', c42: '1', renglones: { 1: '40' } });
    const r = await aplicarDescuento(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [conFoto(1, 30, '100')] });
    expect(r).toEqual({ ok: false, motivo: expect.stringContaining('cambió desde la foto') });
    expect(d.escrituras()).toBe(0);
  });

  it('⛔ ya descontado pero el encabezado no quedó como debía → no lo da por bueno', async () => {
    const d = dobleOrigen({ c43: 'N', c42: '0', renglones: { 1: '70' } });
    const r = await aplicarDescuento(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [conFoto(1, 30, '100')] });
    expect(r).toEqual({ ok: false, motivo: expect.stringContaining('el encabezado quedó N') });
    expect(d.escrituras()).toBe(0);
  });

  it('⛔ no abre ni confirma la transacción: el ensayo termina en ROLLBACK de quien llama', async () => {
    const d = dobleOrigen({ c43: 'R', renglones: { 1: '5' } });
    await aplicarDescuento(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [conFoto(1, 5, '5')] });
    expect(d.sqls.some((s) => /\b(BEGIN|COMMIT|ROLLBACK)\b/i.test(s))).toBe(false);
  });

  it('cada UPDATE lleva la guarda de lo que leyó (el doble no lee el SQL: esto sí)', async () => {
    const d = dobleOrigen({ c43: 'N', renglones: { 1: '5' } });
    await aplicarDescuento(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [conFoto(1, 5, '5')] });
    const updates = d.sqls.filter((s) => /UPDATE md\./.test(s));
    expect(updates).toHaveLength(2);
    expect(updates[0]).toMatch(/UPDATE md\.kdm2 SET c24 = \$5 WHERE c1 = \$1 AND c2 = 'U' AND c3 = 'D' AND c4 = 41::numeric AND c5 = \$2::numeric AND c6 = \$3 AND c7 = \$4::numeric AND c24 = \$6$/m);
    expect(updates[1]).toMatch(/UPDATE md\.kdm1 SET c42 = \$4, c43 = \$5 WHERE c1 = \$1 .* AND btrim\(c43\) = \$6$/m);
  });

  it('pone un tope de espera y bloquea renglones y luego encabezado, en el orden de la pantalla de Kepler', async () => {
    const d = dobleOrigen({ c43: 'N', renglones: { 1: '5' } });
    await aplicarDescuento(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [conFoto(1, 5, '5')] });
    expect(d.sqls[0]).toMatch(/SET LOCAL lock_timeout = '5s'/);
    const bloqueos = d.sqls.filter((s) => /FOR UPDATE/.test(s));
    expect(bloqueos).toHaveLength(2);
    expect(bloqueos[0]).toMatch(/FROM md\.kdm2/);
    expect(bloqueos[1]).toMatch(/FROM md\.kdm1/);
  });

  it.each([
    ['no existe', {}, 'no existe en Kepler'],
    ['cancelado', { c43: 'C' }, 'cancelado'],
    ['ya cerrado', { c43: 'F' }, 'ya está cerrado'],
    ['va a otra sucursal', { c43: 'N', c10: 'TI002' }, 'va a TI002, no a la sucursal 07 (TI009)'],
    ['destino sin TI', { c43: 'N', pvSucIp: { '08': 'TI004' } }, 'pv_suc_ip no tiene el TI### de la sucursal 07'],
    ['recibe de más (DT13)', { c43: 'N', renglones: { 1: '4' } }, 'DT13'],
  ])('⛔ %s → no escribe nada', async (_caso, o, motivo) => {
    const d = dobleOrigen({ renglones: { 1: '48' }, ...o });
    const pendiente = String((o as { renglones?: Record<number, string> }).renglones?.[1] ?? '48');
    const r = await aplicarDescuento(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [conFoto(1, 5, pendiente)] });
    expect(r).toEqual({ ok: false, motivo: expect.stringContaining(motivo) });
    expect(d.escrituras()).toBe(0);
  });

  it('⛔ llave inválida → ni siquiera consulta', async () => {
    const d = dobleOrigen({ c43: 'N', renglones: { 1: '5' } });
    const recibidos = [conFoto(1, 1, '5')];
    expect((await aplicarDescuento(d.client, { embarque: { ...EMBARQUE, folio: '1824' }, destino: '07', recibidos })).ok).toBe(false);
    expect((await aplicarDescuento(d.client, { embarque: EMBARQUE, destino: '08', recibidos })).ok).toBe(false);
    expect((await aplicarDescuento(d.client, { embarque: { ...EMBARQUE, serie: 0 }, destino: '07', recibidos })).ok).toBe(false);
    expect((await aplicarDescuento(d.client, { embarque: { ...EMBARQUE, origen: '8' }, destino: '07', recibidos })).ok).toBe(false);
    expect(d.sqls).toHaveLength(0);
  });

  it('⛔ si un renglón cambió entre la lectura y la escritura, LANZA para que el ROLLBACK deshaga lo anterior', async () => {
    const d = dobleOrigen({ c43: 'N', renglones: { 1: '5', 2: '5' }, cambiaRenglon: 2 });
    await expect(
      aplicarDescuento(d.client, { embarque: EMBARQUE, destino: '07', recibidos: [conFoto(1, 5, '5'), conFoto(2, 5, '5')] }),
    ).rejects.toThrow('el renglón 2 cambió');
    expect(d.kdm1?.c43).toBe('N');
  });
});
