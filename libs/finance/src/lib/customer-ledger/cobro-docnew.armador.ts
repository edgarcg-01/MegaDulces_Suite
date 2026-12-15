/**
 * `[CC.40]` **El formulario que la pantalla de Cobros de Kepler manda a `libKDoc.DocNew`.** Kepler da de alta y
 * timbra el cobro CFDI en el servidor, en una sola llamada (medido el 2026-12-10 capturando un alta real,
 * 08/U-A-7/0000669). Este armador reproduce `frn.dataPag()` de `FE4Cobro.kpl` campo por campo, en el mismo
 * orden, a partir de lo que devuelve `FE4LibPrPagos.GetDatosCliente` —la misma llamada que hace la pantalla
 * al teclear el cliente— más el depósito.
 *
 * Medido el 2026-12-11: las filas de `cartera` que devuelve `GetDatosCliente` son IDÉNTICAS a las del alta
 * capturada (impuestos incluidos); la pantalla sólo les agrega `k_doctoCFDI`, `k_saldo`, `k_saldoCFDI` y, en
 * la factura que se paga, `k_monto` (función `Suma` del script). `k_movOrig` viaja tal cual.
 *
 * Puro: sin red ni base de datos. Se prueba en `cobro-docnew.armador.spec.ts`; la comparación de fondo contra
 * el alta capturada se corre fuera del repo (la captura lleva datos de un cliente).
 *
 * ⛔ Lo que no está medido se niega en vez de inventarse: un régimen fiscal sin descripción medida, una
 * factura que no está en la cartera del cliente o un monto mayor que su saldo.
 */

import type { KHijo, KNodo } from '@megadulces/platform-core';

export interface EntradaDocNewCobro {
  /** `resLib` de `GetDatosCliente(sucursal, cliente, fecha, 1)`. */
  cliente: KNodo;
  sucursal: { codigo: string; nombre: string };
  /** El folio que la pantalla muestra como siguiente (`k_tipos_docto`), p. ej. `UA0701-0000669`. */
  folioSiguiente: string;
  banco: { codigo: string; nombre: string; moneda: string };
  /** Fecha del cobro, `YYYY-MM-DD`. */
  fecha: string;
  pagos: { docto: string; monto: number }[];
  pago: { fecha: string; hora: string; formaPago: { clave: string; descripcion: string } };
  sesion: { usuario: string; rol: string; idioma?: string; nombreUsuario: string; fechaServidor: string };
  /**
   * `[CAU.1.3]` El catálogo de regímenes fiscales DE KEPLER (`kepler_ods.kdfe33satrf`, clave → descripción): de ahí sale
   * lo que la pantalla pone en `k_regimendsc`. Medido el 2026-12-15: el 616 del alta real de la 08 («Sin obligaciones
   * fiscales») y las formas 01 y 03 coinciden letra por letra con los catálogos de Kepler. Antes era una lista a mano
   * con un solo régimen, y negaba a todo cliente que no fuera 616.
   */
  regimenes: Readonly<Record<string, string>>;
}

export type ResultadoArmado = { ok: true; formulario: KNodo; monto: number } | { ok: false; motivo: string };

/** Orden de las columnas de una fila de `k_movcartera` en el formulario (la rejilla de la pantalla). */
const COLUMNAS_FILA = [
  'k_moneda', 'k_vence', 'k_refer', 'k_iva', 'k_docto', 'k_saldom', 'k_descr', 'k_paridad', 'k_par_orig',
  'k_monto_orig', 'k_uuid', 'k_serieSAT', 'k_folioSAT', 'k_mtdoPg', 'k_RegFac', 'k_numPrc', 'k_doctoCFDI',
  'k_saldo', 'k_saldoCFDI', 'k_monto', 'k_naturaleza', 'k_grupo', 'k_tipo', 'k_folio', 'k_fecha', 'k_ivaRet',
  'k_isrRet', 'k_ieps', 'k_par_ref', 'k_monedaSAT', 'k_ObjetoImp', 'k_satVersion', 'k_impData',
] as const;

// Constantes de la versión del cliente, medidas en la captura.
export const VERSION_KEPLER = '9.5-1.14';
export const DLL_CLIENTE = '202406010';

// ── ayudas de árbol ─────────────────────────────────────────────────────────────────────

const v = (nombre: string, valor = '', hijos: KHijo[] = []): KHijo => ({ tipo: 'elm', nodo: { nombre, valor, hijos } });
const a = (nombre: string, valor: string): KHijo => ({ tipo: 'att', nombre, valor });

/** Un combo de la pantalla: el valor, sus columnas `c*`, el alias de su catálogo y las filas `r*`. */
function combo(valor: string, columnas: string[], alias: [string, number][]): KHijo {
  const hijos: KHijo[] = columnas.map((c, i) => v(`c${i}`, c));
  for (const [nombre, i] of alias) hijos.push(v(nombre, columnas[i]));
  const filas = [...columnas, ...alias.map(([, i]) => columnas[i])];
  // las filas `r*` repiten las columnas y luego los alias, en ese orden
  filas.forEach((x, i) => hijos.push(v(`r${i}`, x)));
  return v('', valor, hijos);
}

function conNombre(h: KHijo, nombre: string): KHijo {
  if (h.tipo !== 'elm') return h;
  return { tipo: 'elm', nodo: { ...h.nodo, nombre } };
}

const hijo = (n: KNodo | undefined, nombre: string): KNodo | undefined =>
  n?.hijos.flatMap((h) => (h.tipo === 'elm' && h.nodo.nombre === nombre ? [h.nodo] : []))[0];
const valor = (n: KNodo | undefined, nombre: string): string | undefined => hijo(n, nombre)?.valor;
const att = (n: KNodo | undefined, nombre: string): string => {
  const x = n?.hijos.find((h) => h.tipo === 'att' && h.nombre === nombre);
  return x && x.tipo === 'att' ? x.valor : '';
};
const filas = (n: KNodo | undefined): KNodo[] => (n?.hijos ?? []).flatMap((h) => (h.tipo === 'elm' ? [h.nodo] : []));

/** Número como lo escribe el script de la pantalla (sin ceros de más; hasta 6 decimales). */
export function numeroKepler(x: number): string {
  if (!Number.isFinite(x)) throw new Error(`número inválido: ${x}`);
  return String(Number(x.toFixed(6)));
}
const num = (s: string | undefined): number => {
  const n = Number(s ?? '');
  if (s === undefined || s.trim() === '' || !Number.isFinite(n)) throw new Error(`valor numérico inválido «${s}»`);
  return n;
};
const centavos = (x: number): number => Math.round(x * 100);

/** Líneas de un campo multilínea (`frn.setM`): unidas por `\` + retorno; las vacías del final no cuentan. */
function multilinea(lineas: string[]): string {
  const l = [...lineas];
  while (l.length && l[l.length - 1] === '') l.pop();
  return l.join('\\\r');
}

// ── el armador ──────────────────────────────────────────────────────────────────────────

export function armarDocNewCobro(e: EntradaDocNewCobro): ResultadoArmado {
  const cat = hijo(e.cliente, 'catalogo');
  const saldoCli = hijo(e.cliente, 'saldo');
  const cartera = filas(hijo(e.cliente, 'cartera'));
  const movOrig = hijo(e.cliente, 'k_movOrig');
  if (!cat || !saldoCli || !movOrig) return { ok: false, motivo: 'la respuesta de GetDatosCliente no trae catalogo, saldo o k_movOrig' };
  if (!/^\d{2}$/.test(e.sucursal.codigo)) return { ok: false, motivo: `sucursal inválida «${e.sucursal.codigo}»` };
  if (!/^UA0701-\d{7}$/.test(e.folioSiguiente)) return { ok: false, motivo: `folio siguiente inválido «${e.folioSiguiente}»` };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha) || !/^\d{4}-\d{2}-\d{2}$/.test(e.pago.fecha)) return { ok: false, motivo: 'fecha inválida' };
  if (!/^\d{2}:\d{2}$/.test(e.pago.hora)) return { ok: false, motivo: `hora de pago inválida «${e.pago.hora}»` };
  if (e.pagos.length === 0) return { ok: false, motivo: 'sin facturas que pagar' };

  const clave = att(cat, 'u2');
  const regimen = att(cat, 'Regimen');
  const regimenDsc = regimen ? (e.regimenes[regimen] ?? '').trim() : '';
  if (!regimenDsc) return { ok: false, motivo: `régimen fiscal ${regimen || '(vacío)'} que no está en el catálogo de Kepler` };

  // Las facturas: la cartera del cliente, con lo que la pantalla les calcula (función `Suma`).
  const porDocto = new Map<string, number>();
  for (const p of e.pagos) {
    if (!(p.monto > 0)) return { ok: false, motivo: `monto inválido para ${p.docto}` };
    if (porDocto.has(p.docto)) return { ok: false, motivo: `la factura ${p.docto} viene dos veces` };
    porDocto.set(p.docto, p.monto);
  }
  let subtotal = 0;
  let iva = 0;
  let ivaReal = 0;
  const filasCartera: KHijo[] = [];
  try {
    cartera.forEach((f, i) => {
      if (valor(f, 'k_moneda') !== 'PESOS' || valor(f, 'k_paridad') !== '1') {
        throw new Error(`la factura ${valor(f, 'k_docto')} no es en pesos a paridad 1 (no medido)`);
      }
      const docto = valor(f, 'k_docto') ?? '';
      const doctoCfdi = valor(f, 'k_doctoCFDI') || docto;
      if (doctoCfdi !== docto) throw new Error(`la factura ${docto} trae un CFDI distinto (${doctoCfdi}): no medido`);
      const saldo = num(valor(f, 'k_saldom'));
      const campos = new Map<string, KHijo>();
      for (const h of f.hijos) if (h.tipo === 'elm') campos.set(h.nodo.nombre, h);
      campos.set('k_doctoCFDI', v('k_doctoCFDI', doctoCfdi));
      campos.set('k_saldo', v('k_saldo', numeroKepler(saldo)));
      campos.set('k_saldoCFDI', v('k_saldoCFDI', numeroKepler(saldo)));
      const monto = porDocto.get(docto);
      if (monto !== undefined) {
        if (centavos(monto) > centavos(saldo)) throw new Error(`el pago a ${docto} (${monto}) es mayor que su saldo (${saldo})`);
        campos.set('k_monto', v('k_monto', numeroKepler(monto)));
        subtotal += monto;
        const proporcion = monto / num(valor(f, 'k_monto_orig'));
        iva += num(valor(f, 'k_iva')) * proporcion;
        ivaReal += num(valor(f, 'k_iva')) * proporcion * num(valor(f, 'k_par_orig'));
        porDocto.delete(docto);
      } else {
        campos.delete('k_monto');
      }
      const ordenadas: KHijo[] = [];
      for (const c of COLUMNAS_FILA) {
        const h = campos.get(c);
        if (h) ordenadas.push(h);
        campos.delete(c);
      }
      if (campos.size) throw new Error(`la factura ${docto} trae campos que el formulario no conoce: ${[...campos.keys()].join(', ')}`);
      filasCartera.push(v(`r${i}`, '', ordenadas));
    });
  } catch (err) {
    return { ok: false, motivo: (err as Error).message };
  }
  if (porDocto.size) return { ok: false, motivo: `facturas que no están en la cartera del cliente: ${[...porDocto.keys()].join(', ')}` };

  const total = Number(subtotal.toFixed(2));
  const limC = num(valor(saldoCli, 'k_limC'));
  const saldoC = num(valor(saldoCli, 'k_saldoC'));
  const numop = e.folioSiguiente.slice(-7);
  const [anio] = e.sesion.fechaServidor.split('-');
  const temp = (): KHijo =>
    v('temp', '', [
      a('k_workDate', '1'),
      a('k_workYear', anio),
      a('k_workMonth', '0'),
      a('k_workDateIni', `${anio}-01-01`),
      a('k_workDateEnd', `${anio}-01-30`),
      a('k_srvDate', e.sesion.fechaServidor),
      a('k_localDate', e.sesion.fechaServidor.replace(/-/g, '/')),
      a('k_workBranch', '*'),
      a('k_userName', e.sesion.nombreUsuario),
      a('k_workCurrency', 'MXN'),
    ]);
  const usuario = (): KHijo =>
    v('user', '', [a('name', e.sesion.usuario), a('role', e.sesion.rol), a('language', e.sesion.idioma ?? 'ESPAÑOL')]);
  const sesion = (pagina: string, params: KHijo[], n: number): KHijo =>
    v('k_session', '', [v('kplName', pagina), v('DllCliVer', DLL_CLIENTE), usuario(), temp(), v('pagParam', '', [a('nParam', String(n)), ...params])]);

  const hijos: KHijo[] = [
    conNombre(combo(e.sucursal.nombre, [e.sucursal.nombre, e.sucursal.codigo], [['s2', 0], ['s1', 1]]), 'k_sucN'),
    conNombre(combo('Cobros', ['Cobros', 'U', 'A', '7'], []), 'grpDoc'),
    conNombre(combo('Cobro CFDI', ['Cobro CFDI', 'U', 'A', '7', '1', e.folioSiguiente, '0', '0', '0', '0', '0'], []), 'k_tipoN'),
    v('Operacion', 'ALTA'),
    v('k_folio'),
    v('k_docto', e.folioSiguiente),
    v('k_fecha', e.fecha),
    v('statusDoc'),
    conNombre(combo(e.banco.nombre, [e.banco.nombre, e.banco.codigo, e.banco.moneda], [['b2', 0], ['b1', 1], ['b4', 2]]), 'k_bancoN'),
    v('k_clave', clave),
    v('k_rfc', att(cat, 'u10')),
    v('k_regimen', regimen),
    v('k_regimendsc', regimenDsc),
    v('k_datCve', multilinea([att(cat, 'u3'), att(cat, 'u4'), att(cat, 'u5'), att(cat, 'u6')])),
    v('FEnombreDC'),
    v('FEmailCli', att(cat, 'u11')),
    v('bEnviaMail', '0'),
    v('speich', '0'),
    v('nomspei'),
    v('totalSpei', '0'),
    conNombre(combo(att(cat, 'v3'), [att(cat, 'v3'), att(cat, 'u12')], [['v3', 0], ['v2', 1]]), 'k_agenteN'),
    conNombre(combo('PESOS', ['PESOS', 'Pesos mexicanos', 'M.N.'], []), 'k_moneda'),
    v('k_paridad', '1'),
    v('k_refer'),
    v('k_movcartera', '', filasCartera),
    v('limCred', numeroKepler(limC)),
    v('saldo', numeroKepler(saldoC)),
    v('disp', numeroKepler(limC - saldoC)),
    v('k_coment', multilinea([att(cat, 'u24'), att(cat, 'u25'), att(cat, 'u26')])),
    v('subtotal', numeroKepler(total)),
    v('k_xasignar', '0'),
    v('k_81', numeroKepler(iva)),
    v('k_monto', numeroKepler(total)),
    v('k_82', numeroKepler(ivaReal)),
    v('folios'),
    v('archvs'),
    v('rutas'),
    v('FE_TipoCFD_a_generar', 'P'),
    v('paisExT'),
    v('spei'),
    v('k_plazo', att(cat, 'u16')),
    v('k_desc1', att(cat, 'u17')),
    v('k_desc2', att(cat, 'u18')),
    v('k_desc3', att(cat, 'u19')),
    v('k_movOrig', '', movOrig.hijos),
    v('k_satInfo', '', [
      v('k_fechaP', e.pago.fecha),
      v('k_horaP', e.pago.hora),
      v('k_numop', numop),
      conNombre(combo(e.pago.formaPago.descripcion, [e.pago.formaPago.descripcion, e.pago.formaPago.clave], [['z2', 0], ['z1', 1]]), 'k_formpg'),
      // Medido así en la captura: la pantalla deja «Nómina / CN01», el primer valor del combo. El complemento
      // de pago lleva su propio uso (CP01) y lo pone la librería del servidor.
      conNombre(combo('Nómina', ['Nómina', 'CN01'], [['u2', 0], ['u1', 1]]), 'FEusoCFDI'),
      v('k_85'), v('k_descD'), v('k_taxRcv'), v('k_ctaRcv'), v('k_foreingBnk'), v('k_bancoRcv'), v('k_rfcRcv'), v('k_accRcvNo'),
      v('FEmetodoPago', '', [
        a('k_ByPosition', '1'),
        v('r0', '', [a('m2', 'Pago en parcialidades o diferido'), a('m1', 'PPD')]),
        v('r1', '', [a('m2', 'Pago en una sola exhibición'), a('m1', 'PUE')]),
      ]),
      sesion('FE33Cobro2.kpl', [v('r0', 'k_satInfo'), v('r1', '0'), v('r2', e.banco.codigo)], 3),
    ]),
    sesion('FE4Cobro.kpl', [v('r0', 'U'), v('r1', 'A'), v('r2', '7'), v('r4', '1'), v('r5', '0')], 6),
    v('k_version', VERSION_KEPLER),
    v('k_cfdi', '', [a('kepType', 'cobro'), a('version', '4.0'), a('complemento', 'pago20')]),
  ];
  return { ok: true, formulario: { nombre: '', valor: '', hijos }, monto: total };
}
