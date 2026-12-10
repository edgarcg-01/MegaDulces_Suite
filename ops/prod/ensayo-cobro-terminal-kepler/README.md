# Ensayo del cobro de terminal `U-A-5` contra el Kepler vivo (`[CB.103]`)

Corre el `KeplerCobroSinkAdapter` **real** (`entregarTerminal`) contra el Kepler de una sucursal y termina en
`ROLLBACK`. A diferencia del ensayo del traspaso, aquí la escritura **sí se ejerce**: los `INSERT` en `md.kdm1`,
`md.kdue`, `md.kdm5` y la póliza del mes, y la suma a `md.kdc126`, todo dentro de una transacción. Antes de deshacerla,
`kepler-cobro-sink.revision.ts` lee de vuelta lo escrito desde las tablas reales y lo compara con lo que Kepler deja
(medido sobre los cobros de noviembre). Nada sobrevive al `ROLLBACK`.

> ⛔⛔ **Este ensayo es la ÚNICA forma de probar la escritura contra el Kepler vivo.** Nunca se prueba escribiendo de
> verdad «para luego cancelar» ([`GOTCHAS.md` §94](../../../docs/GOTCHAS.md)).

**Por qué desde `md`:** `pg_hba.conf` de Kepler sólo acepta a `kepler_push` desde `md`. En `md` no hay `node` ni el
repo: el ensayo se empaqueta en un archivo y corre en un contenedor que se borra al terminar.

## Cómo se corre

1. Empaquetar en la máquina de trabajo (el archivo no lleva credenciales) y subirlo con la entrada:
   ```bash
   node ops/prod/ensayo-cobro-terminal-kepler/empaquetar.js /tmp/ensayo-cb103.cjs
   scp /tmp/ensayo-cb103.cjs entrada.json superoot@192.168.0.222:/tmp/
   ```
2. La entrada es un arreglo JSON en UNA línea, todo de la misma sucursal:
   ```json
   [{"sucursal":"04","deposito":{"id":"<id del renglón del banco>","cuenta":"<kdm1.c45>","fecha":"2026-12-06","importe":0.01},
     "diaVenta":"2026-12-05","aplicaciones":[{"corte":"<folio>","referencia":"Caja 1-312","importe":0.01}]}]
   ```
   Un elemento con `"tipo": 7` corre el cobro a cliente (`entregar`, `[CC.33]`) con la misma revisión.
3. Correrlo; la URL se lee del secreto **en `md`** y entra por la entrada estándar, nunca en la línea de comandos:
   ```bash
   ssh superoot@192.168.0.222 'U=$(kubectl -n prod get secret kepler-push -o "jsonpath={.data.KEPLER_PUSH_URL_04}" | base64 -d);
     { echo "$U"; cat /tmp/entrada.json; echo; } | docker run --rm -i --network host -v /tmp/ensayo-cb103.cjs:/e.cjs:ro \
       mirror.gcr.io/library/node:22-alpine node /e.cjs; rm -f /tmp/ensayo-cb103.cjs /tmp/entrada.json'
   ```

## Cómo se lee

- **Verde** = `"resultado": {"estado": "escrito", …}`, `"deshecho": true`, `"fallas": []` y `revisado` con el documento,
  la cartera, las aplicaciones, los renglones de la póliza y lo que subió `kdc126`.
- `"estado": "cede"` también es un resultado correcto: la tienda ya cobró ese depósito (solo o sumado con otros), o ya
  aplicó al corte un cobro que rotuló «tarjeta». El motivo dice cuál vio y con qué folio. No ejerce la escritura.
- La última línea es el **control**, con otra conexión: las filas con la referencia del ensayo en `kdm1`, `kdue` y la
  póliza tienen que ser **0** (si no, sale con código 2: avisar a quien administra Kepler). ⛔ No se mira el folio ni el
  contador: una persona puede tomar el folio que el `ROLLBACK` liberó (lo aprendió el ensayo de `[CC.23]`).

## Lo que encontró (2026-12-06)

- **De los 11 depósitos de noviembre que el control de `[CB.102.2]` daba por «no tecleados», 8 sí están tecleados**:
  la tienda los cobró con **un solo `U-A-5` por la suma de 2 o 3 depósitos** de la misma cuenta, al centavo (en la 04,
  dos veces con dos depósitos). Placebo, con los cobros corridos de fecha: 0 de 55. **Los otros 3 siguen sin explicar.**
  El candado por depósito no los ve; los detiene la regla del día, que el escritor relee en vivo — pero esa regla cede
  ante cualquier `U-A-5` de una persona en el corte, también de efectivo (`[CB.103.2]`). Ensayados 6 de los 11: los 6
  ceden.
  ⛔ Corregido el mismo día (`[CB.103.1]`): este punto decía «los 11». Casaba sumas con ±$1 y hasta 5 depósitos, y con
  esa tolerancia el placebo también casaba 8 de 11: no distinguía nada.
- **Ensayo sintético de 1 centavo** sobre cortes reales todavía sin cobrar (el patrón del ensayo del traspaso): un
  corte y dos cortes en la 04, uno fechado en noviembre (la póliza del mes anterior), y dos cortes en la 05. **Cuatro de
  cuatro verdes**: los abonos `115` en los renglones 1…n y el cargo `102` al final, `c9 = c5`, `c7` = la referencia y
  `c23` su primera letra, cada corte bajó exactamente su centavo, `kdc126` subió lo mismo en los dos juegos, y el folio
  se reusó en cada corrida (el contador se liberó). Control: 0 filas.
- **El `U-A-7` no se pudo ensayar**: el adaptador lee la ficha de CFDI previa (`md.kdfe33m1`) antes de escribir, y
  `kepler_push` no tiene ese permiso en la 06 ni en la 08 — es `cc35_ficha_cfdi_cobro.sql`, que espera autorización
  desde `[CC.35]`. El núcleo común (póliza, `kdc126`) quedó ejercido por el `U-A-5`.
- Una cuenta de terminal de la 04 tiene un `U-A-5` **fechado a futuro** (13-dic, tecleado el 6): por eso la plantilla
  se elige por folio (la última capturada), no por fecha.

## El re-ensayo de `[CB.103.2]` (2026-12-06): la regla del día, sólo de tarjeta

La entrada lleva ahora `vecinos`: los otros depósitos de la misma cuenta y sucursal a ±3 días, para el candado sumado.

- **En la 04, un corte del 30-nov con el efectivo de la tienda aplicado y la tarjeta sin teclear** (su único cobro de
  la tienda casa con un renglón DEPOSITO del banco): un centavo sintético **se escribe**, el corte baja exactamente su
  centavo, la revisión sale completa y quedan 0 filas después del `ROLLBACK`. Con la regla anterior, ese corte cedía.
- **Los 4 depósitos reales de la 04** que antes cedían por la regla amplia ceden ahora por el **candado sumado**, y el
  motivo dice cuál cobro de la tienda los suma.
- **En la 05, los 2 depósitos de un día que la tienda tecleó «TARJETA» con otros importes** ceden por el **rótulo**.
  Sin esa regla, el escritor los habría cobrado otra vez.
- ⚠️ **La 04 no rotula su tarjeta**: escribe la fecha («2511», «3011») y su efectivo lleva el número de ficha. Ahí el
  rótulo es ciego: la protegen los candados por importe y el saldo del corte.

## El ensayo del cancelador (`[CB.103.5]`, `ensayo-cancelar.ts`)

Corre `cancelarDuplicadoDeTienda` del adaptador REAL sobre un `U-A-5` **real** de la tienda y termina en `ROLLBACK`:
lo relee con candado, borra su aplicación a los cortes y su póliza, resta `kdc126`, deja el documento en `C` y la
cartera en cero, y comprueba que cada corte recuperó lo aplicado. Antes del `ROLLBACK` lee el documento **dentro** de la
transacción (tiene que verse cancelado); después, con otra conexión, el documento, su cartera, su aplicación y su póliza
tienen que estar **exactamente** como antes (`kdc126` no se compara: la tienda captura a la vez).

⚠️ **La verificación del cobro de la Suite se sustituye**, y la salida lo dice: un cobro real de la tienda no tiene pareja
de la Suite (si la tuviera sería un duplicado vivo y no se ensayaría: se cancelaría). Con `"suiteReal": true` el elemento
corre la verificación verdadera, que tiene que rechazar.

```bash
node ops/prod/ensayo-cobro-terminal-kepler/empaquetar.js /tmp/ensayo-cb1035.cjs ensayo-cancelar.ts
```

La entrada, un arreglo en UNA línea, todo de la misma sucursal (`esperado` dice qué tiene que pasar):

```json
[{"sucursal":"02","folioTienda":"<folio>","importeDeposito":<total>,"cortesDelDia":["<corte>"],"esperado":"cancelado"},
 {"sucursal":"02","folioTienda":"<folio>","importeDeposito":<total + 5>,"cortesDelDia":["<corte>"],"esperado":"rechazado"},
 {"sucursal":"02","folioTienda":"<folio>","importeDeposito":<total>,"cortesDelDia":["<corte>"],"suiteReal":true,"folioSuite":"9999999","esperado":"rechazado"}]
```

Se corre igual que el otro (paso 3), con `/tmp/ensayo-cb1035.cjs`. **Verde** = cada elemento `"verde": true` y la última
línea `documentos que cambiaron después del ROLLBACK = 0` (si no, sale con código 2: avisar a quien administra Kepler).

⛔ **Sin los permisos de `cb1035_cancelar_duplicado_tienda.sql` el ensayo sólo prueba que falla entero**: medido el
2026-12-08 en la 01, 02 y 07, `kepler_push` no puede actualizar `kdue` ni borrar `kdm5` ni la póliza.

### Lo que encontró el ensayo del cancelador (2026-12-09)

- **Sin los permisos**, en la 01: rechazado en el primer borrado (`permiso denegado a la tabla kdm5`), no reintentable, y
  el documento, la cartera, la aplicación y la póliza quedan exactamente como estaban. No deja medio cobro cancelado.
- **Con los permisos** (aplicados en la 01, 03, 05, 06, 07 y 08): **6 de 6 verdes**. Cuatro `U-A-5` reales de la tienda
  (dos en la 01, dos en la 07; de uno y de dos cortes) quedan dentro de la transacción en `C`, con la cartera en cero y
  sin aplicación, y cada corte recupera exactamente el importe del cobro. Un importe distinto en $5 se rechaza por el
  plan, y una pareja de la Suite que no existe, por la verificación verdadera (`suiteReal`). Control: 0 documentos
  cambiados después del `ROLLBACK`.
- ⚠️ La 02 no responde, ni desde `md` ni desde la oficina: ni el ensayo ni sus permisos se han podido correr ahí.

## Después del ensayo verde: el canario

No se enciende nada desde aquí. Encender es decisión de Edgar (DDT2 del anexo DT) y pide antes la pasada
(`[CB.103.1]`) con su bitácora. El interruptor es por sucursal y nace apagado:
`KEPLER_COBRO_TERMINAL_ESCRITURA_<NN>=encendida` en el secreto `kepler-push` (archivo maestro fuera del repo, su
runbook §9), y `kubectl -n prod rollout restart deployment/worker`.
