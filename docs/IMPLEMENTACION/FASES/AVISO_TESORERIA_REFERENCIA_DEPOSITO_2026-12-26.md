# Referencia en el depósito de efectivo de tienda

**Para:** Tesorería, con copia a los encargados de las ocho tiendas
**De:** Dirección / Sistemas · 26 de diciembre de 2026

## Para qué es esto

Hoy, cuando una tienda deposita su efectivo, el estado de cuenta no dice de qué tienda vino ni de
qué día de venta era. Alguien lo averigua después, a mano, y lo aplica en el sistema.

Queremos que el depósito lo diga solo. Para eso, al depositar se va a anotar un **número de siete
dígitos** que identifica la tienda y el día de la venta: en la ficha de depósito, en el campo de
referencia, o donde el banco lo pida. Con ese número, el sistema aplica el cobro al corte correcto
sin que nadie lo busque.

Esto **no cambia** cómo ni dónde se deposita: misma cuenta, mismo horario, mismo procedimiento. Lo
único nuevo es ese número.

**Esto no es nuevo en la empresa.** Varios clientes ya depositan anotando su clave, y el número les
llega hasta nuestro estado de cuenta: lo vemos en 650 depósitos de los últimos dos meses. Lo que
falta es que lo hagan también las tiendas, con un número que sirva para esto.

---

## Paso 1 — Dos pruebas, y una pregunta para el banco

Revisamos los depósitos en efectivo de noviembre y diciembre para ver dónde ya funciona:

| Banco | Depósitos en efectivo | Con algo anotado por quien depositó |
|---|---:|---|
| BBVA | 989 | **189** — probado, llega completo |
| Santander | 872 | **396** — llega, aunque casi siempre el mismo puñado de claves |
| BanBajío | 394 | **52** — probado |
| Banorte | 712 | **13** — casi nadie lo usa; falta probarlo |
| Banamex | 92 | **ninguno** — falta probarlo |

**Entonces no hace falta probar los cinco.** En BBVA, Santander y BanBajío ya sabemos que el número
llega. Les pedimos **dos** depósitos de prueba, de monto chico:

1. **Uno en Banorte** y **uno en Banamex**, anotando como referencia el número que corresponda
   según la tabla del Paso 2.

**Y una pregunta que sí vale para los cinco bancos:** el campo donde hoy llega lo anotado **tope en
ocho caracteres** en BBVA y en Santander. Nuestro número son siete, así que entra — pero con un
solo carácter de margen. Confirmen con su ejecutivo que **el campo acepta siete dígitos** y que el
cajero del banco no lo va a recortar ni a redondear.

**No hace falta que las pruebas las haga una tienda.** Puede hacerlas Tesorería, con cualquier
monto. Y **no se aplica nada**: hoy el sistema sólo lee el estado de cuenta, todavía no escribe
cobros con este número. La prueba no mueve ningún saldo ni ningún corte.

**Cuándo:** nos sirve tenerlas antes del **viernes 8 de enero**.

**De cada prueba, anotar y enviarnos:**

1. Banco, cuenta y fecha.
2. El número exacto que se anotó.
3. Dónde se anotó, y cómo se llama ese campo en la ficha, en la máquina o en el portal.
4. Si el banco **lo rechazó**, por largo, por formato o por cualquier motivo.
5. Una foto del comprobante.

Si en algún banco se deposita por **Practicaja o máquina** y no por ventanilla, pruébenlo por ahí
también: puede que la máquina no tenga dónde anotarlo, y eso también necesitamos saberlo.

**Sobre el costo:** en Santander, el «depósito referenciado» como producto contratado tiene
comisión por operación según el paquete. Anotar un número en un depósito común **no** es ese
producto y no debería costar nada. Si su ejecutivo les dice lo contrario, avísennos antes de
seguir: eso cambiaría la decisión.

---

## Paso 2 — El número

Siete dígitos. Para la venta de Canindo del jueves 24 de diciembre, el número es **0612242**:

| 06 | 12 | 24 | 2 |
|---|---|---|---|
| tienda | mes | día | dígito de control |

### ⚠️ Es el día de la VENTA, no el día del depósito

Si el martes voy al banco a depositar lo que se vendió **el domingo**, anoto el número del
**domingo**. Esta es la parte que más fácil se confunde y la que más cuesta corregir después: con
el número de otro día, el dinero se aplica al corte equivocado.

El último dígito es un dígito de control: si alguien se equivoca en **un** dígito al teclear, el
sistema lo detecta y deja el depósito marcado como «sin referencia» en vez de aplicarlo mal. Lo que
el dígito de control **no** puede detectar es que se haya copiado, completo y bien, el renglón del
día equivocado. Por eso el renglón se busca por el día de la venta, no por el de hoy.

### ⛔ Por qué un número y no «la tienda y la fecha» escritas

Ya tenemos la respuesta medida dentro de la casa. En la caja fuerte de depósitos, donde la
referencia se escribe libre, se registraron **1,144 depósitos por 28.8 millones de pesos** entre
octubre y esta semana. Con el texto libre —«rd canindo», «rd canindo 05/10»— el sistema pudo
identificar del todo **sólo el 54 % del dinero**. El resto quedó a medias o sin identificar, y
alguien lo tiene que resolver a mano, igual que hoy.

Un número fijo, del mismo largo siempre, no tiene ese problema.

**Si un depósito junta la venta de varios días**, avísennos antes de hacerlo: todavía no está
definido qué número va en ese caso, y preferimos resolverlo con ustedes que adivinar.

### Los dos primeros dígitos de cada tienda

| Tienda | Dígitos |
|---|---|
| Padre Hidalgo | 01 |
| La Piedad Abastos | 02 |
| 8 Esquinas | 03 |
| Yurécuaro | 04 |
| Zamora Centro | 05 |
| Canindo | 06 |
| Morelia Madero | 07 |
| Morelia Abastos | 08 |

### La tabla para el cartel de cada caja

Cada tienda sólo necesita **su columna**. Se busca el renglón del día de la venta y se anota ese
número.

| Día de la venta | Padre Hidalgo | La Piedad Ab. | 8 Esquinas | Yurécuaro | Zamora Centro | Canindo | Morelia Madero | Morelia Abastos |
|---|---|---|---|---|---|---|---|---|
| sáb 26 dic | 0112268 | 0212266 | 0312264 | 0412262 | 0512269 | 0612267 | 0712265 | 0812263 |
| dom 27 dic | 0112276 | 0212274 | 0312272 | 0412270 | 0512277 | 0612275 | 0712273 | 0812271 |
| lun 28 dic | 0112284 | 0212282 | 0312280 | 0412288 | 0512285 | 0612283 | 0712281 | 0812289 |
| mar 29 dic | 0112292 | 0212290 | 0312298 | 0412296 | 0512293 | 0612291 | 0712299 | 0812297 |
| mié 30 dic | 0112300 | 0212308 | 0312306 | 0412304 | 0512301 | 0612309 | 0712307 | 0812305 |
| jue 31 dic | 0112318 | 0212316 | 0312314 | 0412312 | 0512319 | 0612317 | 0712315 | 0812313 |
| vie 1 ene | 0101014 | 0201012 | 0301010 | 0401018 | 0501015 | 0601013 | 0701011 | 0801019 |
| sáb 2 ene | 0101022 | 0201020 | 0301028 | 0401026 | 0501023 | 0601021 | 0701029 | 0801027 |
| dom 3 ene | 0101030 | 0201038 | 0301036 | 0401034 | 0501031 | 0601039 | 0701037 | 0801035 |
| lun 4 ene | 0101048 | 0201046 | 0301044 | 0401042 | 0501049 | 0601047 | 0701045 | 0801043 |
| mar 5 ene | 0101055 | 0201053 | 0301051 | 0401059 | 0501056 | 0601054 | 0701052 | 0801050 |
| mié 6 ene | 0101063 | 0201061 | 0301069 | 0401067 | 0501064 | 0601062 | 0701060 | 0801068 |
| jue 7 ene | 0101071 | 0201079 | 0301077 | 0401075 | 0501072 | 0601070 | 0701078 | 0801076 |
| vie 8 ene | 0101089 | 0201087 | 0301085 | 0401083 | 0501080 | 0601088 | 0701086 | 0801084 |
| sáb 9 ene | 0101097 | 0201095 | 0301093 | 0401091 | 0501098 | 0601096 | 0701094 | 0801092 |
| dom 10 ene | 0101105 | 0201103 | 0301101 | 0401109 | 0501106 | 0601104 | 0701102 | 0801100 |
| lun 11 ene | 0101113 | 0201111 | 0301119 | 0401117 | 0501114 | 0601112 | 0701110 | 0801118 |

### Después del 11 de enero

Nadie tiene que calcular el número a mano ni cargar un papel. En la Suite hay una pantalla,
**Tienda → Depósito de efectivo**, que le muestra a cada tienda su número con un botón para
copiarlo, y al lado el monto del arqueo de ese día para confirmar que es el día correcto.

La pantalla está lista; falta habilitarla. **Les avisamos en cuanto esté arriba** y les mandamos la
tabla del resto de enero si para entonces todavía no lo está.

---

## Qué NO cambia

- La cuenta y el banco donde deposita cada tienda.
- El horario, el procedimiento y quién va al banco.
- El arqueo de caja, que se sigue haciendo igual.

## Dudas

El número y la pantalla, con Sistemas. El trato con el banco, con Tesorería.
