import type { Knex } from 'knex';

/**
 * `[CAU.1.7]` El canal de Postgres por el que la subida del estado de cuenta avisa que entraron abonos: lo escucha
 * `CobrosClientesSinClicAvisoService` (worker) para registrar sin clic los cobros de clientes listos. Canal propio y no
 * `bancos_movimientos`: ése sólo se emite cuando la cuenta ya alimenta los movimientos de Bancos, y la mayoría de las
 * descargas no.
 */
export const CANAL_COBROS_CLIENTES = 'cobros_clientes_banco';

/** Se llama DENTRO de la transacción que escribió: un rollback no avisa. */
export async function avisarCobrosClientes(trx: Knex | Knex.Transaction, aviso: { abonos: number }): Promise<void> {
  await trx.raw('select pg_notify(?, ?)', [CANAL_COBROS_CLIENTES, JSON.stringify(aviso)]);
}
