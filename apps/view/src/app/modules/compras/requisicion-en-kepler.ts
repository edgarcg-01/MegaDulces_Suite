import {
  causaSinSalir, diaDelCierre, estadoDeRecepcion, rechazoPrevio, textoDeRecepcion, warehouseName,
  type CausaSinSalir, type RequisicionCancelacionDisponibleDto, type RequisicionDocYaEnKeplerDto,
} from '@megadulces/contracts';
import type { RequisitionDetail } from './compras.service';

/**
 * `[PQ.70]`/`[PQ.83]` El principio del motivo que escribe el freno contra el duplicado, y el del texto
 * anterior (filas que nadie ha reintentado). Lo leen la ficha, la bandeja y «Lo pedido»: una sola regla.
 */
const RX_FRENO = /^No se envió: Kepler ya tiene (.+?)(?:, del mismo proveedor| de este proveedor en esta sucursal)/;

/** Qué documento de Kepler detuvo el envío, tal como lo escribió el servidor, o `null` si no fue el freno. */
export function docsDelFreno(error: string | null | undefined): string | null {
  const m = error ? RX_FRENO.exec(error) : null;
  return m ? m[1] : null;
}

/**
 * `[PQ.174]` La salida que escribió el servidor después de nombrar los documentos («Si es la misma
 * compra, lígala…» / «…espera a que sea una OC…» / «…que la RQ-X, cancela ésta…»). La lista y «Lo
 * pedido» la repiten tal cual en vez de prometer una liga que quizá no existe. `null` si el aviso es
 * del formato anterior («no hay que hacer nada más») o no es del freno: entonces se manda a la ficha.
 */
const MARCA_SALIDA = ', del mismo proveedor en esta sucursal y con productos de esta requisición. ';
export function salidaDelFreno(error: string | null | undefined): string | null {
  if (!error || !RX_FRENO.test(error)) return null;
  const i = error.indexOf(MARCA_SALIDA);
  const salida = i < 0 ? '' : error.slice(i + MARCA_SALIDA.length).trim();
  return salida && !/no hay que hacer nada/i.test(salida) ? salida : null;
}

/** `2026-12-07` → `07/12/26`. Lo que no reconoce lo devuelve tal cual. */
export function fechaCorta(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : (iso ?? '');
}

/** `[PQ.174]` Un documento que frena el envío, dicho para decidir si es la misma compra. */
export interface DocFreno { titulo: string; detalle: string; ligable: boolean; nota: string | null }

const ESTADO_OC: Record<string, string> = { N: 'sin recibir', R: 'recibida a medias', F: 'recibida' };

/**
 * `[PQ.186]` **¿Esta requisicion se quedo SIN SALIDA?** Es la regla que decide si la ficha ofrece
 * «Mandar de todos modos», y vive aca —no en el componente— para que la prueba ejerza ESTA y no
 * una copia suya.
 *
 * Sin salida = la frenan documentos y NINGUNO se puede ligar, porque todos son ya de otra
 * requisicion de la Suite (`ligada_a`). Mientras quede una OC ligable, ligar es la salida correcta
 * —no escribe nada en el ERP— y forzar no debe competir con ella.
 *
 * ⚠️ Una REQUISICION de Kepler sin dueña no es salida: `ligarOcDeKepler` solo liga a una OC
 * (`X-A-35`). Contarla dejaria a la ficha sin boton y sin nada que apretar, que es el callejon que
 * esto viene a cerrar.
 */
export function sinSalidaDelFreno(docs: readonly RequisicionDocYaEnKeplerDto[] | null | undefined): boolean {
  const ds = docs ?? [];
  return ds.length > 0 && !ds.some((d) => d.tipo === 'oc' && !d.ligada_a);
}
/**
 * `[PQ.174]` Lo que la persona necesita para decidir «es la misma compra»: qué documento, de cuándo,
 * quién lo hizo, cuánto suma y cuántos productos comparte. `productos` = los de esta requisición.
 */
export function docFreno(d: RequisicionDocYaEnKeplerDto, productos: number, money: (n: number) => string): DocFreno {
  const esOc = d.tipo === 'oc';
  const partes = [
    d.suite ? `la mandó la Suite${d.referencia ? ` con la ${d.referencia}` : ''}` : 'capturada en Kepler',
    ...(esOc && d.estado && ESTADO_OC[d.estado] ? [ESTADO_OC[d.estado]] : []),
    d.total_ci != null ? `${money(d.total_ci)} con impuestos` : 'sin total en Kepler',
    `${d.en_comun} de ${productos} productos de esta requisición`,
  ];
  return {
    titulo: `${esOc ? 'OC' : 'Requisición'} ${d.folio} del ${fechaCorta(d.fecha)}`,
    detalle: partes.join(' · '),
    ligable: esOc && !d.ligada_a,
    nota: d.ligada_a ? `Es de la ${d.ligada_a}: no se liga a otra.` : esOc ? null : 'Se liga cuando en Kepler sea una OC.',
  };
}

/**
 * `[KR.8]` + `[KR.7]` El banner «En Kepler» de la ficha de una requisición: dónde está en el ERP y qué
 * pasó allá. Función pura (sin Angular) para que la regla se pruebe y se mute sin levantar el componente.
 *
 * `[KR.7]` (anexo K §3e, 2026-11-14): lo que pasó EN KEPLER se lee de la réplica (`en_kepler`), no de lo
 * que la Suite cree. Antes, la palomita tenue «En Kepler como requisición…» salía también de una
 * requisición que allá ya estaba cancelada, y de 21 que Kepler reabrió porque una persona canceló su OC
 * a mano: la Suite seguía diciendo «Ordenada».
 *
 * SIN ACENTOS GRAVES en los textos: el componente vive en un template literal (ver la nota de `[KR.8]`).
 */
/**
 * `pideCancelar` (`[KR.7]` C3): el renglón le está diciendo a la persona que esta requisición sigue viva en Kepler
 * cuando no debería (la Suite la canceló, o Kepler la reabrió porque su OC se canceló). Ahí, si el botón no se
 * puede ofrecer, se dice por qué; en los demás renglones no se dice nada (sería ruido en 180 de 203 fichas).
 */
export interface BannerKepler {
  texto: string; icono: string; tenue: boolean; reintentable: boolean; pideCancelar: boolean;
  /** `[PQ.174]` Los documentos de Kepler que detienen el envío: la ficha los lista y ofrece ligar la OC. */
  docs?: RequisicionDocYaEnKeplerDto[];
  /**
   * `[PQ.198]` Un traspaso frenado porque quien surte ya tiene un pedido con sus productos: la ficha ofrece
   * «Mandar de todos modos» en lugar de «Reintentar», que volvería a frenarse.
   */
  forzable?: boolean;
}

/**
 * `[PQ.198]` Lo que sigue para un traspaso aprobado que no ha salido: si no sale, se cierra solo al terminar
 * el día siguiente a su aprobación (DT39). Vacío si no aplica.
 */
export function venceTraspaso(r: Pick<RequisitionDetail, 'source_type' | 'estado' | 'kepler_folio' | 'approved_at' | 'created_at'>): string {
  if (r.source_type !== 'branch' || r.estado !== 'approved' || r.kepler_folio) return '';
  const dia = diaDelCierre(r.approved_at ?? r.created_at);
  return dia ? `Si no sale antes de que termine el ${dia}, se cierra solo.` : '';
}

/** Un texto que termina en punto (o en otro cierre de frase); vacío si no hay texto. */
export function cierraFrase(t: string | null | undefined): string {
  const s = (t ?? '').trim();
  return !s || /[.!?»)]$/.test(s) ? s : `${s}.`;
}

/**
 * `[PQ.202]` El rechazo que la compra ya traía cuando la frenó un duplicado: hay que corregirlo antes de
 * mandarla, porque el envío volvería a fallar. `null` si no traía ninguno o si ya no está por salir.
 */
export function rechazoPorCorregir(r: Pick<RequisitionDetail, 'estado' | 'kepler_folio' | 'oc_folio' | 'kepler_error'>): string | null {
  if (r.estado !== 'approved' || r.kepler_folio || r.oc_folio) return null;
  const motivo = rechazoPrevio(r.kepler_error);
  return motivo ? cierraFrase(motivo) : null;
}

/** Quién surte un traspaso, por nombre. */
export function surteDe(r: Pick<RequisitionDetail, 'source_warehouse_name' | 'source_warehouse_code'>): string {
  return r.source_warehouse_name || (r.source_warehouse_code ? warehouseName(r.source_warehouse_code) : 'quien surte');
}

/**
 * `[PQ.198]` Por qué no salió un traspaso, en una frase para la fila de «Lo pedido». Lo que el motor escribe
 * con códigos (el tope dice el servidor por número) se dice con el nombre de quien surte.
 */
export function porQueNoSalio(causa: CausaSinSalir, surte: string, motivo: string | null | undefined): string {
  switch (causa) {
    case 'repetido': return `${surte} ya tiene un pedido con estos productos: decide en su ficha`;
    case 'por_confirmar': return 'No se sabe si llegó a Kepler: se confirma antes de cerrarlo';
    case 'tope': return `${surte} ya recibió hoy los traspasos que permite su tope diario`;
    case 'sin_conexion': return `El Kepler de ${surte} no contestó`;
    case 'apagada': return 'Su escritura a Kepler está apagada';
    case 'por_enviar': return 'Se está mandando';
    case 'error': return motivo?.trim() || 'No se pudo escribir';
  }
}

/** « el 06/11/26 13:58 por 07» con lo que Kepler dejó (fecha y hora de Kepler, sin zona). */
export function quienCuando(c: { por: string | null; en: string } | null): string {
  if (!c) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{1,2}:\d{2}))?/.exec(c.en ?? '');
  const cuando = m ? ` el ${m[3]}/${m[2]}/${m[1].slice(2)}${m[4] ? ' ' + m[4] : ''}` : '';
  return `${cuando}${c.por ? ' por ' + c.por : ''}`;
}

/** `dd/MM/aa HH:mm` en hora de México, de un instante ISO (lo que guarda la Suite). */
export function fechaMx(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = Object.fromEntries(new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p['day']}/${p['month']}/${p['year']} ${p['hour']}:${p['minute']}`;
}

/** Qué ofrece la ficha junto al renglón «En Kepler»: el botón, o por qué no se puede. */
export interface CancelacionFicha { boton: boolean; nota: string | null }

/**
 * `[KR.7]` C3. El botón «Cancelar en Kepler» sale SÓLO si el servidor dice que se puede (interruptor, tope,
 * regla de Kepler contra la réplica). Si no se puede, el porqué se dice sólo donde el renglón pide cancelar
 * (`pideCancelar`); en una requisición normal —con su OC viva— no se dice nada.
 * `info` = la respuesta del `GET …/kepler-cancellation`; `fallo` = ese `GET` no contestó.
 */
export function cancelacionEnFicha(
  info: RequisicionCancelacionDisponibleDto | null, fallo: boolean, banner: BannerKepler | null,
): CancelacionFicha {
  if (!info) return { boton: false, nota: fallo && banner?.pideCancelar ? 'No se pudo revisar si se puede cancelar desde aquí.' : null };
  // Un intento anterior que Kepler rechazó: se dice, para no repetir a ciegas lo que ya falló.
  const intento = info.ultima?.estado === 'rechazada' && info.ultima.rechazo
    ? `Último intento desde la Suite, sin cambios en Kepler: ${info.ultima.rechazo}` : null;
  if (info.disponible) return { boton: true, nota: intento };
  if (!banner?.pideCancelar || !info.porque) return { boton: false, nota: null };
  const porque = /[.!?]$/.test(info.porque) ? info.porque : `${info.porque}.`;
  return { boton: false, nota: intento ? `${porque} ${intento}` : porque };
}

/** `estadoSuite` = la etiqueta del estado de la Suite («Ordenada», «Cancelada»…), la misma de la ficha. */
export function bannerKepler(r: RequisitionDetail, estadoSuite: string): BannerKepler | null {
  if (r.estado === 'pending_approval' || r.estado === 'draft') return null;
  // `[KR.10]` Compra y traspaso salen como DOCUMENTOS DISTINTOS, y decirlo importa: quien
  // lo busque en Kepler tiene que saber si abre Requisición de compra o Pedido de traspaso.
  const doc = r.source_type === 'branch' ? 'pedido de traspaso' : 'requisición';
  const ek = r.en_kepler;
  const dondeKepler = `${doc} ${r.kepler_folio} de ${warehouseName(r.kepler_sucursal)}`;
  const aqui = `En la Suite sigue como «${estadoSuite}».`;
  // `[KR.7]` C3: la cancelaron EN KEPLER desde la Suite (D43). Va primero: la réplica tarda uno o dos minutos
  // en verla en C, y mientras tanto las reglas de abajo dirían «en Kepler sigue viva».
  if (r.kepler_cancelacion) {
    const c = r.kepler_cancelacion;
    const estadoAlla = ek?.requisicion?.estado === 'C' ? ''
      : ek === null ? ' Su estado en Kepler no se pudo leer.'
      : ' Kepler todavía no lo refleja en su réplica.';
    return { icono: 'pi-ban', tenue: false, reintentable: false, pideCancelar: false,
      texto: `La ${dondeKepler} se canceló en Kepler desde la Suite el ${fechaMx(c.en)} por ${c.por || 'alguien sin nombre registrado'}: «${c.motivo}».${estadoAlla}` };
  }
  if (r.estado === 'cancelled') {
    // `[KR.7]` El revés: la Suite la dio por cancelada y en Kepler sigue viva (1 caso, 2026-11-14).
    if (r.kepler_folio && ek?.requisicion && ek.requisicion.estado !== 'C') {
      const ocViva = ek.ocs.some((o) => o.estado !== 'C');
      return { icono: 'pi-exclamation-triangle', tenue: false, reintentable: false, pideCancelar: true,
        texto: `En la Suite está cancelada, pero en Kepler la ${dondeKepler} sigue viva${ocViva ? ', con su orden de compra' : ''}: hay que cancelarla allá.` };
    }
    return null;
  }
  if (r.kepler_folio) {
    const rq = ek?.requisicion ?? null;
    if (rq?.estado === 'C') {
      return { icono: 'pi-ban', tenue: false, reintentable: false, pideCancelar: false,
        texto: `En Kepler, la ${dondeKepler} se canceló${quienCuando(rq.cancelada)}. ${aqui}` };
    }
    const ocs = ek?.ocs ?? [];
    const ocsCanceladas = ocs.filter((o) => o.estado === 'C');
    if (rq && (rq.estado === 'A' || rq.estado === 'N') && ocsCanceladas.length && !ocs.some((o) => o.estado !== 'C')) {
      // Su OC se canceló y Kepler reabrió la requisición. Si se canceló DESDE la Suite, el aviso de
      // D41 ya dice cuándo, quién y por qué: aquí sólo el estado de la requisición allá.
      const oc = ocsCanceladas[ocsCanceladas.length - 1];
      return { icono: 'pi-ban', tenue: false, reintentable: false, pideCancelar: true,
        texto: r.oc_cancelada
          ? `En Kepler, la ${dondeKepler} volvió a pendiente: ya no tiene orden de compra viva.`
          : `En Kepler, la ${dondeKepler} volvió a pendiente: su orden de compra ${oc.folio} se canceló a mano${quienCuando(oc.cancelada)}. ${aqui}` };
    }
    if (ek === null) {
      return { icono: 'pi-question-circle', tenue: true, reintentable: false, pideCancelar: false,
        texto: `En Kepler como ${dondeKepler}. Su estado allá no se pudo leer.` };
    }
    // `[PQ.112.4]` V0: recibida, pero a su OC le faltan renglones.
    // Aquí Kepler nombra la requisición, así que el faltante nombra su OC.
    const faltanRq = r.estado === 'received' ? textoDeRecepcion(r.recepcion_oc) : null;
    if (faltanRq) {
      const sinDato = estadoDeRecepcion(r.recepcion_oc) === 'sin_dato';
      return { icono: sinDato ? 'pi-question-circle' : 'pi-clock', tenue: sinDato, reintentable: false, pideCancelar: false,
        texto: `En Kepler como ${dondeKepler}. ${faltanRq}.` };
    }
    return { icono: 'pi-check-circle', tenue: true, reintentable: false, pideCancelar: false,
      texto: `En Kepler como ${dondeKepler}.` };
  }
  // `[PQ.175]` Ordenada o recibida sin documento escrito por la Suite: la ligaron a su OC (alguien la capturó
  // en Kepler y se ligó sola, a mano o desde aquí). Hasta el 2026-12-08 caía en «No se pudo escribir» o
  // «Todavía no se escribió», con «Reintentar»: RQ-2026-03755, ligada a 00/0007580, seguía en rojo.
  if (r.estado === 'ordered' || r.estado === 'received') {
    // Sin folio, el encabezado ya lo dice; con la OC cancelada desde la Suite, el aviso de D41 también.
    if (!r.oc_folio || r.oc_cancelada) return null;
    const enKepler = `En Kepler como ${r.source_type === 'branch' ? 'pedido de traspaso' : 'OC'} ${r.oc_folio} de ${warehouseName(r.oc_sucursal)}.`;
    // `[PQ.112.4]` V0: recibida, pero a su OC le faltan renglones (anexo R §3j: 1 de 41 decía «recibida»).
    // La OC ya está nombrada en la frase: el faltante no repite su folio.
    const faltan = r.estado === 'received' && r.recepcion_oc ? textoDeRecepcion({ ...r.recepcion_oc, oc: null }) : null;
    if (faltan) {
      const sinDato = estadoDeRecepcion(r.recepcion_oc) === 'sin_dato';
      return { icono: sinDato ? 'pi-question-circle' : 'pi-clock', tenue: sinDato, reintentable: false, pideCancelar: false, texto: `${enKepler} ${faltan}.` };
    }
    return { icono: 'pi-check-circle', tenue: true, reintentable: false, pideCancelar: false, texto: enKepler };
  }
  // `[PQ.198]` El traspaso aprobado que no ha salido: por qué, con el nombre de quien surte, y cuándo se cierra
  // solo. Frenado porque quien surte ya tiene sus productos, la salida es «Mandar de todos modos»: «Reintentar»
  // volvería a frenarse.
  if (r.source_type === 'branch' && r.estado === 'approved') {
    const vence = venceTraspaso(r);
    const fin = vence ? ` ${vence}` : '';
    const surte = surteDe(r);
    // El motivo de Kepler llega como lo escribió el motor, a veces sin punto final (prueba visual del 17-dic:
    // «…saldría distinta Si no sale antes…»). Se cierra la frase antes de pegarle el día del cierre.
    const motivo = cierraFrase(r.kepler_error);
    const espera = (icono: string, texto: string): BannerKepler =>
      ({ icono, tenue: false, reintentable: true, pideCancelar: false, texto: `${texto}${fin}` });
    switch (causaSinSalir(r.kepler_error)) {
      case 'repetido':
        return { icono: 'pi-exclamation-triangle', tenue: false, reintentable: false, forzable: true, pideCancelar: false,
          texto: `${motivo}${fin}` };
      case 'por_enviar': return espera('pi-clock', 'Todavía no sale a Kepler: se está mandando.');
      case 'tope': return espera('pi-clock', `No salió: ${surte} ya recibió hoy los traspasos que permite su tope diario.`);
      case 'sin_conexion': return espera('pi-clock', `No salió: el Kepler de ${surte} no contestó.`);
      case 'por_confirmar': return espera('pi-question-circle', 'No se sabe si llegó a Kepler: falló al confirmar. Antes de volver a mandarlo se le pregunta a Kepler.');
      case 'apagada': return espera('pi-clock', `No salió: la escritura a Kepler de ${surte} está apagada.`);
      case 'error': return { icono: 'pi-exclamation-triangle', tenue: false, reintentable: true, pideCancelar: false,
        texto: `No se pudo escribir en Kepler: ${motivo}${fin}` };
    }
  }
  // `[PQ.174]` El freno contra el duplicado, con sus documentos: ya no dice «no hay que hacer nada más»
  // (la requisición se quedaba aprobada y en rojo para siempre), dice cómo se sale.
  const docs = r.ya_en_kepler;
  if (docs && docs.length) {
    const que = docs.length > 1 ? `${docs.length} documentos` : docs[0].tipo === 'oc' ? 'una OC' : 'una requisición';
    // El mismo orden que el servidor (`salidaDelFreno` de ya-en-kepler.ts): OC libre → requisición a
    // mano → todo es de otra requisición de la Suite (no hay a qué ligarla).
    const duena = docs.find((d) => d.ligada_a)?.ligada_a;
    const misma = docs.some((d) => d.tipo === 'oc' && !d.ligada_a) ? 'Si es la misma compra, lígala a esa OC. '
      : docs.some((d) => d.tipo === 'requisicion' && !d.ligada_a) ? 'Si es la misma compra, lígala cuando en Kepler sea una OC. '
      : duena ? `Si es la misma compra que la ${duena}, cancela ésta. ` : '';
    return { icono: 'pi-exclamation-triangle', tenue: false, reintentable: true, pideCancelar: false, docs,
      texto: `No se envió para no duplicarla: Kepler ya tiene ${que} del mismo proveedor con productos de esta requisición. ${misma}Si ésta la reemplaza, cancela aquélla en Kepler y reintenta.` };
  }
  const freno = docsDelFreno(r.kepler_error);
  if (freno && docs) {
    // Se buscó y ya nada la frena (lo cancelaron, ya es de otra requisición o cambiaron los renglones):
    // el aviso guardado dejó de ser cierto. No se dice «Kepler ya no lo tiene»: puede seguir ahí.
    return { icono: 'pi-replay', tenue: false, reintentable: true, pideCancelar: false,
      texto: 'Ya no hay en Kepler un documento que la frene. Reintenta para escribirla.' };
  }
  if (r.kepler_error) {
    return { icono: 'pi-exclamation-triangle', tenue: false, reintentable: true, pideCancelar: false,
      texto: freno ? `No se envió para no duplicarla: Kepler ya tiene ${freno}.` : `No se pudo escribir en Kepler: ${r.kepler_error}` };
  }
  return { icono: 'pi-clock', tenue: false, reintentable: true, pideCancelar: false,
    texto: 'Todavía no se escribió en Kepler. Se aprobó en lote, o la integración está apagada en este despliegue.' };
}
