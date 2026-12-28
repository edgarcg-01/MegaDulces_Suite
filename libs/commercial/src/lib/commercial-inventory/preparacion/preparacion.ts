/**
 * `[ICR.8E.24]` La regla de la revisión del día anterior, sin base: de lo leído, qué falta y quién lo resuelve.
 *
 * `falta` = sin esto el inventario no abre o sale con diferencias falsas. `revisar` = se puede contar, pero conviene
 * verlo antes. `no_medido` = no se pudo leer: se dice, nunca se da por listo.
 */
import type { ClaveDePreparacion, EstadoDePreparacion, PuntoDePreparacion } from '@megadulces/contracts';
import type { EstadoDelInventarioReal } from '../inventario-real';

export interface LoLeido {
  /** `null` en cualquiera = no se pudo leer. */
  mapa: { anaqueles: number; niveles: number; de_bodega: number; con_producto: number; apagados: string[]; niveles_sin_anaquel: number } | null;
  sin_lugar: { con_existencia: number; sin_lugar: number } | null;
  entradas: { productos: number; piezas: number; vales: number; desde: string | null } | null;
  traspasos: { productos: number; embarques: number; desde: string | null } | null;
  /** `aplica: false` = el almacén no es una sucursal de Kepler. */
  kepler: { aplica: boolean; status: string | null; minutos: number | null } | null;
  /** `[ICR.8E.26]` Códigos leídos en inventarios reales que el catálogo sigue sin conocer. Sin el campo = no se preguntó. */
  codigos?: { total: number; de_aqui: number; en_varias: number } | null;
  folios: { real: string | null; prueba: string | null } | null;
  real: EstadoDelInventarioReal | null;
}

/** El testigo de cada servidor se escribe cada pocos minutos: arriba de esto, ya no dice cómo está ahora. */
export const MINUTOS_DE_KEPLER_AL_DIA = 15;
const APAGADOS_QUE_SE_NOMBRAN = 8;

const num = (n: number) => n.toLocaleString('es-MX');
const uno = (n: number, s: string, p: string) => `${num(n)} ${n === 1 ? s : p}`;
const dia = (iso: string | null) => (iso ? ` El más viejo es del ${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}.` : '');

const TITULO: Record<ClaveDePreparacion, string> = {
  mapa: 'Anaqueles dados de alta',
  bodega: 'Bodega marcada en el mapa',
  apagados: 'Anaqueles fuera del folio',
  sin_lugar: 'Productos con lugar conocido',
  codigos: 'Códigos de barras conocidos',
  entradas: 'Entradas de compra aplicadas en Kepler',
  traspasos: 'Traspasos recibidos en Kepler',
  kepler: 'Kepler al día',
  folio: 'Sin otro folio abierto',
  real: 'Inventario real encendido',
};

const ORDEN: EstadoDePreparacion[] = ['falta', 'revisar', 'no_medido', 'listo'];

type Dicho = [EstadoDePreparacion, string, string | null];
const NO_MEDIDO: Dicho = ['no_medido', 'No se pudo leer. No quiere decir que esté bien.', 'Vuelve a revisar; si sigue igual, avisa a Sistemas.'];

export function puntosDePreparacion(l: LoLeido): PuntoDePreparacion[] {
  const p: Array<[ClaveDePreparacion, Dicho]> = [];
  const m = l.mapa;

  p.push(['mapa', !m ? NO_MEDIDO
    : m.anaqueles === 0 ? ['falta', 'No hay ningún anaquel en el mapa: no habría nada que repartir.', 'Almacén los da de alta en Ubicaciones, con sus niveles.']
      : ['listo', `${uno(m.anaqueles, 'anaquel', 'anaqueles')} y ${uno(m.niveles, 'nivel', 'niveles')}.`, null]]);

  if (m && m.anaqueles > 0) {
    p.push(['bodega', m.de_bodega === 0
      ? ['revisar', 'Ningún anaquel está marcado como bodega: no se puede contar la bodega un día antes.', 'Almacén marca los de bodega en Ubicaciones.']
      : ['listo', `${uno(m.de_bodega, 'anaquel es', 'anaqueles son')} de bodega.`, null]]);
    const fuera = [
      m.apagados.length ? `${uno(m.apagados.length, 'anaquel apagado', 'anaqueles apagados')}: ${m.apagados.slice(0, APAGADOS_QUE_SE_NOMBRAN).join(', ')}${m.apagados.length > APAGADOS_QUE_SE_NOMBRAN ? ` y ${m.apagados.length - APAGADOS_QUE_SE_NOMBRAN} más` : ''}.` : '',
      m.niveles_sin_anaquel ? `${uno(m.niveles_sin_anaquel, 'nivel sin anaquel', 'niveles sin anaquel')}.` : '',
    ].filter(Boolean).join(' ');
    p.push(['apagados', fuera ? ['revisar', fuera, 'Si tienen mercancía, Almacén los enciende en Ubicaciones antes de abrir el folio.'] : ['listo', 'Ninguno: todos los del mapa entran.', null]]);
  }

  const s = l.sin_lugar;
  p.push(['sin_lugar', !s ? NO_MEDIDO
    : s.con_existencia === 0 ? ['no_medido', 'Kepler no dio ninguna existencia de esta sucursal.', 'Avisa a Sistemas antes de contar.']
      : s.sin_lugar === 0 ? ['listo', `Los ${num(s.con_existencia)} productos con existencia tienen lugar en el mapa.`, null]
        : ['revisar', `${num(s.sin_lugar)} de ${num(s.con_existencia)} productos con existencia en Kepler no tienen lugar en el mapa. El día del conteo nadie sabrá dónde buscarlos.`,
          'Almacén los ubica en Ubicaciones, o corrige su existencia si ya no están.']]);

  const c = l.codigos;
  if (c !== undefined) p.push(['codigos', !c ? NO_MEDIDO
    : c.total === 0 ? ['listo', 'Todo lo leído en los inventarios anteriores ya tiene producto.', null]
      : ['revisar', `${uno(c.total, 'código leído', 'códigos leídos')} en inventarios anteriores ${c.total === 1 ? 'sigue' : 'siguen'} sin producto.${c.de_aqui ? ` De esta sucursal: ${num(c.de_aqui)}.` : ''}${c.en_varias ? ` En más de una sucursal: ${num(c.en_varias)}.` : ''}`,
        'Compras los da de alta en Kepler con su código de barras. Los que no, se anotan sin nombre y el supervisor los resuelve el día del conteo.']]);

  const e = l.entradas;
  p.push(['entradas', !e ? NO_MEDIDO
    : e.productos === 0 ? ['listo', 'No hay vales de compra esperando su orden de entrada.', null]
      : [e.piezas > 0 ? 'falta' : 'revisar', `${uno(e.vales, 'vale', 'vales')} de compra sin su orden de entrada, con ${uno(e.productos, 'producto', 'productos')}. ${e.piezas > 0 ? 'Lo que ya está en el piso saldría como sobrante.' : 'Vienen en cero piezas: no cambian lo que dice Kepler.'}${dia(e.desde)}`,
        'Recepción aplica o cancela cada vale en Kepler antes del corte.']]);

  const t = l.traspasos;
  p.push(['traspasos', !t ? NO_MEDIDO
    : t.productos === 0 ? ['listo', 'No hay embarques de otra sucursal sin recibir.', null]
      : ['revisar', `${uno(t.embarques, 'embarque', 'embarques')} de otra sucursal sin recibir en Kepler, con ${uno(t.productos, 'producto', 'productos')}.${dia(t.desde)}`,
        'Recepción captura los que ya llegaron. Los que siguen en camino no se cuentan.']]);

  const k = l.kepler;
  if (!k) p.push(['kepler', NO_MEDIDO]);
  else if (k.aplica) {
    p.push(['kepler', k.status === null || k.minutos === null ? NO_MEDIDO
      : k.minutos > MINUTOS_DE_KEPLER_AL_DIA ? ['falta', `La última señal del servidor de la sucursal es de hace ${num(k.minutos)} minutos.`, 'Sistemas revisa el servidor de la sucursal.']
        : k.status !== 'ok' ? ['falta', 'El servidor de la sucursal responde con un aviso.', 'Sistemas revisa el servidor de la sucursal.']
          : ['listo', `El servidor de la sucursal respondió hace ${k.minutos <= 1 ? 'un minuto' : `${num(k.minutos)} minutos`}.`, null]]);
  }

  const f = l.folios;
  p.push(['folio', !f ? NO_MEDIDO
    : f.real ? ['falta', `El folio ${f.real} sigue abierto: no deja abrir otro.`, 'Su capitán lo cierra o lo cancela.']
      : f.prueba ? ['revisar', `Sigue abierto el folio de prueba ${f.prueba}. No estorba al real, pero confunde a quien cuenta.`, 'Quien lo abrió lo cancela.']
        : ['listo', 'Se puede abrir.', null]]);

  if (l.real === null || l.real === 'sin_tabla') p.push(['real', NO_MEDIDO]);
  else if (l.real !== 'no_aplica') {
    p.push(['real', l.real === 'encendido' ? ['listo', 'Se puede abrir un folio real.', null]
      : ['falta', 'Está apagado: sólo deja abrir folios de prueba.', 'Dirección lo enciende en «Abrir folio», al elegir el almacén.']]);
  }

  return p
    .map(([clave, [estado, detalle, resuelve]]) => ({ clave, estado, titulo: TITULO[clave], detalle, resuelve }))
    .sort((a, b) => ORDEN.indexOf(a.estado) - ORDEN.indexOf(b.estado));
}
