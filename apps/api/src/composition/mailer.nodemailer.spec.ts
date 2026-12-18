import * as nodemailer from 'nodemailer';

/**
 * `[OPS]` **La librería de correo, ejercida como la usa `mailer.binding.module.ts`.**
 *
 * Nace al subir `nodemailer` de 9.1.1 a 10.6.7 (doce avisos de seguridad, entre ellos la reutilización del
 * `servername` de TLS entre transportes y varias formas de tumbar el proceso desde fuera). El salto de
 * versión mayor sólo exige Node 20+ —prod corre 22— y la documentación declara que `createTransport` y el
 * transporte SMTP no cambian; esto lo comprueba en vez de creerlo.
 *
 * ⛔ No manda correo: `jsonTransport` arma el mensaje entero —cabeceras, destinatarios, codificación— y lo
 * devuelve. Es el camino completo menos la red.
 *
 * ⚠️ Lo que este archivo NO prueba, y conviene no suponer: que los avisos de seguridad estén cerrados. Se
 * intentó reproducir uno (una dirección con `>` dentro de comillas que entregaba a otro lado) y **la 9.1.1
 * tampoco lo reproducía**, así que esa aserción habría sido un verde que no mide. Lo que queda es la
 * compatibilidad, que es lo que podía romperse al actualizar.
 */
describe('[OPS] nodemailer: el correo sigue armándose igual tras subir a la 10', () => {
  it('⭐ la versión instalada ya no es la vulnerable', async () => {
    const mayor = Number((await import('nodemailer/package.json')).version.split('.')[0]);
    expect(mayor).toBeGreaterThanOrEqual(10);
  });

  it('createTransport acepta la MISMA forma que usa el binding (host, port, secure, auth)', () => {
    // Copiada de `mailer.binding.module.ts`: `secure` sólo en 465; en 587 se negocia STARTTLS.
    const t = nodemailer.createTransport({
      host: 'smtp.ejemplo.invalid', port: 465, secure: true,
      auth: { user: 'u@ejemplo.invalid', pass: 'x' },
    });
    expect(typeof t.sendMail).toBe('function');
    expect(typeof t.verify).toBe('function');
  });

  it('el mensaje se arma entero: destinatario, remitente con nombre, asunto y acentos', async () => {
    const j = nodemailer.createTransport({ jsonTransport: true });
    const info = await j.sendMail({
      from: '"Suite Mega Dulces" <no-reply@ejemplo.invalid>',
      to: 'destino@ejemplo.invalid',
      subject: 'Asunto con acentos: ñáéíóú',
      text: 'Cuerpo: ñáéíóú',
      html: '<p>Cuerpo: ñáéíóú</p>',
    });
    const m = JSON.parse((info as unknown as { message: string }).message);
    expect(m.to?.[0]?.address).toBe('destino@ejemplo.invalid');
    expect(m.from?.name).toBe('Suite Mega Dulces');
    expect(m.subject).toBe('Asunto con acentos: ñáéíóú');
    // ⭐ Los acentos son lo primero que se rompe en un cambio de codificación, y nadie los mira hasta que
    //   un cliente recibe «MAZAPÃN».
    expect(m.text).toContain('ñáéíóú');
    expect(m.html).toContain('ñáéíóú');
    expect(typeof info.messageId).toBe('string');
    expect(info.messageId.length).toBeGreaterThan(0);
  });

  /**
   * ⚠️ Medido al escribir esto, y NO es lo que se esperaba: un mensaje **sin destinatario** no se rechaza.
   * `sendMail` resuelve con el sobre vacío, así que un envío a nadie se ve igual que uno entregado.
   * Quien llame a este puerto tiene que validar el destinatario; la librería no lo hace por él.
   */
  it('⛔ un mensaje SIN destinatario no revienta: sale con el sobre vacío, y eso lo tiene que ver quien llama', async () => {
    const j = nodemailer.createTransport({ jsonTransport: true });
    const info = await j.sendMail({ from: 'a@ejemplo.invalid', subject: 's', text: 't' });
    expect(info.envelope.to).toEqual([]);           // nadie lo recibe
    expect(info.envelope.from).toBe('a@ejemplo.invalid');
    // ⭐ Y la negativa de esta negativa: con destinatario, el sobre SÍ lo trae. Sin esto, la aserción de
    //   arriba pasaría aunque `envelope.to` estuviera siempre vacío.
    const bueno = await j.sendMail({ from: 'a@ejemplo.invalid', to: 'b@ejemplo.invalid', subject: 's', text: 't' });
    expect(bueno.envelope.to).toEqual(['b@ejemplo.invalid']);
  });
});
