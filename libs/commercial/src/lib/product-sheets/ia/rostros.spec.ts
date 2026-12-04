/**
 * `[NP.7.F.3]` La foto con un ROSTRO se borra el mismo día y se pide otra. Criterios de la fila NP.7.F.3 (anexo del
 * 2026-11-05): una mano o un zapato no bloquean; un rostro sí; un personaje impreso no (el lector lo devuelve como
 * `rostro_visible: false`); con un almacén falso, la limpieza borra la foto con rostro y **nunca** una llave fuera de
 * `levantamiento/` (prueba negativa con la llave de un comprobante); apagar el borrado pone la prueba en rojo.
 *
 * El SQL real lo ejerce `lector-worker.it.spec.ts` contra Postgres; aquí la purga corre sobre `RepoRostrosMem`.
 */
import type { FotoFicha } from '../levantamiento.rules';
import {
  ANOTAR_BORRADO_SQL, ESCRIBIR_PURGA_SQL, MINUTOS_PARA_ALARMA, PurgaRostros, QUIEN_AUTOMATICO, SQL_ROSTROS,
  esLlaveBorrable, notaDeRostro, purgarFicha, type FichaParaPurga, type RostroBorrado,
} from './rostros';
import { AlmacenFalso, RepoRostrosMem, type FichaRostroMem } from './rostros.mem';
import { costoPorFicha, textoCosto } from './costo-ia';

const T = '00000000-0000-0000-0000-00000000d01c';
const AHORA = '2026-12-03T18:00:00.000Z';
const foto = (cara: string, sha: string | null, key: string | null = sha ? `levantamiento/${T}/01/SKU/${sha}.jpg` : null): FotoFicha => ({
  peldano: 'base', cara, storage_key: key, sha256: sha, captured_by: 'u-captura', captured_at: '2026-12-01T16:00:00.000Z',
  saltada_motivo: key ? null : 'no_tiene_esa_cara', calidad: null, ancho: 1080, alto: 1440, por_busqueda: false,
});
const lectura = (rostro: boolean, persona = rostro) => ({ estado: 'ok', lectura: { rostro_visible: rostro, persona_visible: persona } });
const ficha = (id: string, fotos: FotoFicha[], o: Partial<FichaRostroMem> = {}): FichaRostroMem => ({
  id, status: 'fotos_tomadas', photos: fotos, sheet: { principal: 'base' }, ai_raw: null, ...o,
});
const rostros = (f: FichaRostroMem) => (f.sheet?.['rostros_borrados'] ?? []) as RostroBorrado[];

function armar(fichas: FichaRostroMem[], o: { ahora?: string } = {}) {
  const almacen = new AlmacenFalso();
  const repo = new RepoRostrosMem(() => fichas);
  let ahora = new Date(o.ahora ?? AHORA);
  const purga = new PurgaRostros(async (fn) => fn({} as never), almacen, repo, () => ahora);
  return { almacen, repo, purga, fichas, mover: (min: number) => { ahora = new Date(ahora.getTime() + min * 60_000); } };
}

describe('[NP.7.F.3] qué cuenta como rostro', () => {
  it('⭐ un rostro leído: la foto sale de la ficha, la ficha vuelve a captura y la foto se borra del almacén', async () => {
    const f = ficha('A', [foto('frente', 'aaa'), foto('reverso', 'bbb')], { ai_raw: { lecturas: { aaa: lectura(true), bbb: lectura(false) }, propuesta: { x: 1 }, auditoria: { y: 1 } } });
    const { purga, almacen } = armar([f]);
    const r = await purga.barrer(T);
    expect(f.photos.map((x) => x.cara)).toEqual(['reverso']);
    expect(f.status).toBe('recapturar');
    expect(almacen.borradas).toEqual([`levantamiento/${T}/01/SKU/aaa.jpg`]);
    expect(rostros(f)).toHaveLength(1);
    expect(rostros(f)[0]).toMatchObject({ sha256: 'aaa', cara: 'frente', origen: 'barrido', por: null, borrada_en: AHORA, error: null, intentos: 1 });
    // La propuesta y la auditoría eran de otras fotos; la lectura (texto) se queda.
    expect(f.ai_raw?.['propuesta']).toBeNull();
    expect(f.ai_raw?.['auditoria']).toBeNull();
    expect((f.ai_raw?.['lecturas'] as Record<string, unknown>)['aaa']).toBeDefined();
    const rev = (f.sheet?.['revisiones'] as Array<Record<string, unknown>>)[0];
    expect(rev).toMatchObject({ decision: 'recapturar', by: null, by_username: QUIEN_AUTOMATICO, motivo: 'rostro' });
    expect(rev['note']).toBe('Se borró la foto del frente porque salía la cara de una persona. Tómala otra vez sin que salga nadie.');
    expect(r).toMatchObject({ fichas: 1, a_captura: 1, borrados: 1, pendientes: 0, vencidos: 0 });
  });

  it('⭐ una mano o un zapato (persona sin rostro) NO bloquean: nada se quita ni se borra', async () => {
    const f = ficha('A', [foto('frente', 'aaa')], { ai_raw: { lecturas: { aaa: lectura(false, true) } } });
    const { purga, almacen, repo } = armar([f]);
    const r = await purga.barrer(T);
    expect(f.photos).toHaveLength(1);
    expect(f.status).toBe('fotos_tomadas');
    expect(almacen.pedidas).toEqual([]);
    expect(repo.purgadas).toEqual([]);
    expect(r).toMatchObject({ fichas: 0, borrados: 0, pendientes: 0 });
  });

  it('un personaje impreso en el empaque llega como rostro_visible false: no bloquea', async () => {
    // El criterio vive en el prompt del lector (`lector-foto.schema.ts`); aquí sólo se comprueba que false no purga.
    const f = ficha('A', [foto('frente', 'aaa')], { ai_raw: { lecturas: { aaa: lectura(false, false) } } });
    const { purga, almacen } = armar([f]);
    await purga.barrer(T);
    expect(f.photos).toHaveLength(1);
    expect(almacen.pedidas).toEqual([]);
  });

  it('una lectura sin el booleano (no quedó ok) NO se toma como rostro ni como limpia: sólo la marca manual la quita', async () => {
    const f = ficha('A', [foto('frente', 'aaa')], { ai_raw: { lecturas: { aaa: { estado: 'invalida', lectura: null } } } });
    const { purga, almacen } = armar([f]);
    await purga.barrer(T);
    expect(f.photos).toHaveLength(1);
    expect(almacen.pedidas).toEqual([]);
  });
});

describe('[NP.7.F.3] dónde vive la foto', () => {
  it('los mismos bytes en OTRA ficha también salen (la copia no se queda en el almacén)', async () => {
    const a = ficha('A', [foto('frente', 'aaa')], { ai_raw: { lecturas: { aaa: lectura(true) } } });
    const b = ficha('B', [foto('frente', 'aaa', `levantamiento/${T}/02/OTRO/aaa.jpg`)], { status: 'publicada' });
    const { purga, almacen } = armar([a, b]);
    const r = await purga.barrer(T);
    expect(b.photos).toEqual([]);
    expect(b.status).toBe('recapturar');
    expect(almacen.borradas.sort()).toEqual([`levantamiento/${T}/01/SKU/aaa.jpg`, `levantamiento/${T}/02/OTRO/aaa.jpg`]);
    expect(r).toMatchObject({ fichas: 2, a_captura: 2, borrados: 2 });
  });

  it('en las fotos ANTERIORES (una recaptura ya empezó): sale de ahí y la ficha NO cambia de estado', async () => {
    const a = ficha('A', [foto('frente', 'nuevo')], {
      status: 'en_captura', sheet: { principal: 'base', fotos_anteriores: [foto('frente', 'aaa')] }, ai_raw: { lecturas: { aaa: lectura(true) } },
    });
    const { purga, almacen } = armar([a]);
    await purga.barrer(T);
    expect(a.sheet?.['fotos_anteriores']).toEqual([]);
    expect(a.photos.map((x) => x.sha256)).toEqual(['nuevo']);
    expect(a.status).toBe('en_captura');
    expect(a.sheet?.['revisiones']).toBeUndefined();
    expect(almacen.borradas).toEqual([`levantamiento/${T}/01/SKU/aaa.jpg`]);
  });

  it('una ficha publicada con un rostro vuelve a captura: una foto con rostro no se queda publicada', () => {
    const p = purgarFicha({ id: 'A', status: 'publicada', photos: [foto('frente', 'aaa')], sheet: {}, ai_raw: null }, (x) => x.sha256 === 'aaa', { origen: 'barrido', por: null, ahora: AHORA });
    expect(p?.status).toBe('recapturar');
    expect(p?.volvio_a_captura).toBe(true);
  });

  it('control: una ficha en recapturar o histórica no cambia de estado (sólo pierde la foto)', () => {
    for (const status of ['recapturar', 'historica', 'en_captura']) {
      const p = purgarFicha({ id: 'A', status, photos: [foto('frente', 'aaa')], sheet: {}, ai_raw: null }, (x) => x.sha256 === 'aaa', { origen: 'barrido', por: null, ahora: AHORA });
      expect([status, p?.status, p?.photos.length]).toEqual([status, status, 0]);
    }
  });

  it('nada que quitar → null (no se escribe la ficha)', () => {
    const f: FichaParaPurga = { id: 'A', status: 'fotos_tomadas', photos: [foto('frente', 'aaa')], sheet: {}, ai_raw: null };
    expect(purgarFicha(f, (x) => x.sha256 === 'zzz', { origen: 'barrido', por: null, ahora: AHORA })).toBeNull();
  });
});

describe('[NP.7.F.3] el almacén', () => {
  it('⛔ NEGATIVA: una llave FUERA de levantamiento/ (un comprobante) nunca se manda a borrar; queda pendiente y vencida', async () => {
    const comprobante = 'expense-proofs/2026/11/comprobante.pdf';
    const f = ficha('A', [foto('frente', 'aaa', comprobante)], { ai_raw: { lecturas: { aaa: lectura(true) } } });
    const { purga, almacen } = armar([f]);
    const r = await purga.barrer(T);
    expect(almacen.pedidas).toEqual([]);
    expect(f.photos).toEqual([]);
    expect(rostros(f)[0]).toMatchObject({ storage_key: comprobante, borrada_en: null });
    expect(rostros(f)[0].error).toContain('fuera de levantamiento/');
    expect(r).toMatchObject({ borrados: 0, pendientes: 1, vencidos: 1 });
  });

  it('esLlaveBorrable: sólo bajo levantamiento/ y sin subir de carpeta', () => {
    expect(esLlaveBorrable(`levantamiento/${T}/01/SKU/foto.jpg`)).toBe(true);
    for (const k of ['expense-proofs/x.pdf', 'docs/levantamiento/x.jpg', 'levantamiento/../expense-proofs/x.pdf', '', null, undefined, 'https://x/levantamiento/a.jpg']) {
      expect([k, esLlaveBorrable(k)]).toEqual([k, false]);
    }
  });

  it('el almacén falla: la foto ya salió de la ficha, el borrado queda pendiente con su error y se reintenta', async () => {
    const key = `levantamiento/${T}/01/SKU/aaa.jpg`;
    const f = ficha('A', [foto('frente', 'aaa')], { ai_raw: { lecturas: { aaa: lectura(true) } } });
    const { purga, almacen, mover } = armar([f]);
    almacen.fallas.set(key, 'timeout');
    const r1 = await purga.barrer(T);
    expect(f.photos).toEqual([]);
    expect(rostros(f)[0]).toMatchObject({ borrada_en: null, error: 'timeout', intentos: 1 });
    expect(r1).toMatchObject({ borrados: 0, pendientes: 1, vencidos: 0 });
    expect(r1.errores[0]).toContain('timeout');

    // 5 min después sigue fallando: todavía no es alarma.
    mover(5);
    expect(await purga.barrer(T)).toMatchObject({ pendientes: 1, vencidos: 0, fichas: 0 });
    // Pasada la hora: vencido (el latido sale en rojo).
    mover(MINUTOS_PARA_ALARMA);
    expect(await purga.barrer(T)).toMatchObject({ pendientes: 1, vencidos: 1 });
    // El almacén vuelve: se borra y deja de estar pendiente.
    almacen.fallas.clear();
    expect(await purga.barrer(T)).toMatchObject({ borrados: 1, pendientes: 0, vencidos: 0 });
    expect(rostros(f)[0]).toMatchObject({ error: null, intentos: 4 });
    expect(rostros(f)[0].borrada_en).not.toBeNull();
  });

  it('⭐ NEGATIVA del borrado: si el almacén nunca borra, la prueba lo ve (la foto sigue pedida, no se da por borrada)', async () => {
    const key = `levantamiento/${T}/01/SKU/aaa.jpg`;
    const f = ficha('A', [foto('frente', 'aaa')], { ai_raw: { lecturas: { aaa: lectura(true) } } });
    const { purga, almacen } = armar([f]);
    almacen.fallas.set(key, 'apagado a propósito');
    await purga.barrer(T);
    expect(almacen.borradas).toEqual([]);
    expect(rostros(f)[0].borrada_en).toBeNull();
  });

  it('un renglón ya borrado no se vuelve a pedir al almacén', async () => {
    const f = ficha('A', [foto('frente', 'aaa')], { ai_raw: { lecturas: { aaa: lectura(true) } } });
    const { purga, almacen } = armar([f]);
    await purga.barrer(T);
    await purga.barrer(T);
    expect(almacen.pedidas).toHaveLength(1);
  });
});

describe('[NP.7.F.3] la marca manual («Tiene un rostro»)', () => {
  it('la persona queda en el registro; la nota dice qué foto; las copias de esos bytes salen en el siguiente barrido', async () => {
    const a = ficha('A', [foto('frente', 'aaa'), foto('reverso', 'bbb')]);
    const b = ficha('B', [foto('reverso', 'bbb', `levantamiento/${T}/02/OTRO/bbb.jpg`)], { status: 'publicada' });
    const { purga, almacen } = armar([a, b]);
    const r = await purga.purgar(T, ['A'], (x) => x.sha256 === 'bbb', 'manual', { userId: 'u-cat', username: 'catalogo1' });
    expect(r).toMatchObject({ fichas: 1, a_captura: 1 });
    expect(a.status).toBe('recapturar');
    expect(rostros(a)[0]).toMatchObject({ origen: 'manual', por: 'catalogo1', cara: 'reverso' });
    expect((a.sheet?.['revisiones'] as Array<Record<string, unknown>>)[0]).toMatchObject({ by: 'u-cat', by_username: 'catalogo1' });
    expect(a.updated_by_username).toBe('catalogo1');
    // B todavía la tiene; el barrido la encuentra por el renglón de A (sin que ninguna lectura diga rostro).
    expect(b.photos).toHaveLength(1);
    await purga.barrer(T);
    expect(b.photos).toEqual([]);
    expect(b.status).toBe('recapturar');
    expect(almacen.borradas.sort()).toEqual([`levantamiento/${T}/01/SKU/bbb.jpg`, `levantamiento/${T}/02/OTRO/bbb.jpg`]);
  });

  it('notaDeRostro: una o varias caras, y un detalle se nombra como detalle', () => {
    expect(notaDeRostro(['reverso'])).toBe('Se borró la foto del reverso porque salía la cara de una persona. Tómala otra vez sin que salga nadie.');
    expect(notaDeRostro(['frente', 'tabla_nutricional', 'detalle_2'])).toContain('del frente, de la tabla nutrimental y de un detalle');
  });
});

describe('[NP.7.F.3] qué escribe el SQL', () => {
  const asignaciones = (sql: string) => (sql.match(/SET([\s\S]*?)WHERE/)?.[1] ?? '').split(/,(?![^(]*\))/).map((x) => x.trim().split(/\s*=/)[0]).filter(Boolean);
  it('la purga sólo asigna photos, sheet, status, ai_raw y la auditoría de la fila; ninguna consulta borra ni inserta', () => {
    expect(asignaciones(ESCRIBIR_PURGA_SQL).sort()).toEqual(['ai_raw', 'photos', 'sheet', 'status', 'updated_at', 'updated_by', 'updated_by_username']);
    // El anotador anida jsonb_set (comas adentro): se comprueba que asigna sheet y ninguna otra columna.
    expect(ANOTAR_BORRADO_SQL).toMatch(/SET\s+sheet\s*=\s*jsonb_set\(/);
    expect(ANOTAR_BORRADO_SQL).not.toMatch(/\b(photos|status|ai_raw|updated_\w+|deleted_\w+)\s*=/);
    for (const sql of Object.values(SQL_ROSTROS)) expect(sql).not.toMatch(/\b(DELETE|INSERT|TRUNCATE|DROP)\b/i);
  });
  it('toda consulta filtra por tenant y por el levantamiento', () => {
    for (const [n, sql] of Object.entries(SQL_ROSTROS)) expect([n, /tenant_id = \?/.test(sql)]).toEqual([n, true]);
    for (const [n, sql] of Object.entries(SQL_ROSTROS)) if (n !== 'ANOTAR_BORRADO_SQL') expect([n, sql.includes(`origin = 'levantamiento'`)]).toEqual([n, true]);
  });
});

describe('[NP.7.L.11d] costo de IA por ficha (DoD L4)', () => {
  it('gastado ÷ fichas analizadas; NO MEDIDO sin fichas o con una llamada sin precio', () => {
    expect(costoPorFicha({ llamadas: 10, sin_precio: 0, gastado_usd: 0.5, fichas_analizadas: 2 })).toBe(0.25);
    expect(costoPorFicha({ llamadas: 10, sin_precio: 0, gastado_usd: 0.5, fichas_analizadas: 0 })).toBeNull();
    expect(costoPorFicha({ llamadas: 10, sin_precio: 1, gastado_usd: 0.5, fichas_analizadas: 2 })).toBeNull();
  });
  it('el texto dice la base (sin impuestos), lo que falta para las 100 y cuándo presentarlo', () => {
    expect(textoCosto({ llamadas: 0, sin_precio: 0, gastado_usd: 0, fichas_analizadas: 0 })).toBe('costo de IA: ninguna llamada pagada todavía');
    const t = textoCosto({ llamadas: 40, sin_precio: 0, gastado_usd: 1.2, fichas_analizadas: 8 });
    expect(t).toContain('sin impuestos');
    expect(t).toContain('0.1500 USD por ficha');
    expect(t).toContain('faltan 92 para las 100');
    expect(textoCosto({ llamadas: 500, sin_precio: 0, gastado_usd: 12, fichas_analizadas: 100 })).toContain('presentar a Edgar (DoD L4)');
    expect(textoCosto({ llamadas: 5, sin_precio: 2, gastado_usd: 0.1, fichas_analizadas: 1 })).toContain('por ficha NO MEDIDO');
  });
});
