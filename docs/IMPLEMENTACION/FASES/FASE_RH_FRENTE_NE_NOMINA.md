# Fase RH · frente NE — La nómina sale del Access

> **Frente de la fase RH**, no una fase nueva. El tablero tiene 9 fases 🔨 contra un cupo de 4
> (medido 2026-11-23 con `node .claude/skills/pm/tablero.js`), y la nómina **es** RH: comparte el
> padrón, el reloj y el schema `hr.*` con [`FASE_RH_PLAN_DE_TRABAJO.md`](FASE_RH_PLAN_DE_TRABAJO.md).
> Por eso cuelga de RH y **no agrega fila al roadmap**.
>
> ⛔⛔ **Este repositorio es PÚBLICO.** La línea es clara: **nunca** importes de dinero, sueldos,
> nombres de personas, cuentas bancarias ni rutas de servidores. Conteos de cobertura y porcentajes
> sí, porque son los que hacen auditable el avance. El levantamiento completo, con las cifras de
> dinero y el mapa de las fuentes, vive en el **anexo privado** (`ANEXO_NE_LEVANTAMIENTO`, fuera del
> repo).

```
OBJETIVO: que la nómina deje de calcularse y entregarse en un Access de un servidor
          compartido, sin perder lo que ese sistema sí hace bien.
MÉTRICA:  personas de la nómina semanal ligables a un usuario de la Suite, sin ambigüedad
          HOY (2026-11-23, medido): 73.7 % ligables · 1.2 % liga con usuario inactivo
                                     25.1 % sin ningún candidato · 0 % ambiguo
          META: 100 % con llave propia (no por nombre) para el cierre de C0
CAPA TOPE: C0 (no se sube de capa hasta que el padrón tenga llave)
ÁREA:      RH
DUEÑO:     <por asignar — PM>
ESTADO:    ⬜
```

---

## 0. ⭐⭐ Ficha firmada (2026-12-16): la nómina sale sola hacia NomiPAQ y se junta con el efectivo

> Pedido de Edgar: *«necesito dos entregables. Uno, que se puedan generar las nóminas en automático y
> mandarlas a NomiPAQ. Dos, juntarlas con las que se perciben en efectivo.»* Ficha presentada y
> **firmada por Edgar el 2026-12-16** («sí, firmo, arranca R1 y R2 en sombra»).

| | |
|---|---|
| **Acto** | Al cerrar la semana de pago, la Suite arma las incidencias de cada persona y las entrega a NomiPAQ; después junta en un solo recibo lo que NomiPAQ paga por banco y lo que se paga en efectivo |
| **Quién** | RH arma, revisa y manda · Contabilidad/Nóminas recibe en NomiPAQ · Dirección lee la nómina completa |
| **Cuándo** | Cada viernes, al cerrar la semana de pago (sábado a viernes) |
| **Tamaño** | **Grande** (contado con §A.5): tres papeles, maneja dinero y escribe en un sistema de afuera |
| **Datos** | La tarjeta de incidencias de NomiPAQ (`nom_nom10009`, replicada en prod) es el testigo; la asistencia y las incidencias calificadas de `/rh/asistencia`; el neto de NomiPAQ (`v_nomina_pago_periodo`); el efectivo y el sueldo pactado sólo viven en el Access |
| **Heredado** | El cálculo de asistencia (`calcularAsistencia`), el puente de padrones (`tiendePuente`), el recibo, el sobre y la entrega en `libs/hr/src/lib/nomina/` |

**Lo medido antes de firmar (prod, sólo lectura, 2026-12-16):**

- RH **teclea a mano** en NomiPAQ las incidencias de cada semana. Desde 2025 usa 11 de los 24 tipos
  (falta injustificada, vacaciones, incapacidades, permisos, semana reducida, castigo…), un renglón
  por persona y día. Horas extra y retardos **nunca** pasan por NomiPAQ: se pagan en efectivo.
- La Suite y NomiPAQ **no dicen lo mismo** de la misma semana: en la del 5 al 11 de diciembre,
  NomiPAQ marca falta injustificada a casi el triple de personas que la Suite, y en vacaciones la
  relación es la inversa. Los dos registros no se conocen.
- El puente de padrones está desplegado pero sus tablas siguen **en cero** (su clave no está
  repartida), y ninguna semana de asistencia se ha cerrado nunca.

**Rebanadas** (cada una C0 → C4 antes de abrir la siguiente):

| # | Item | Qué | Escribe afuera |
|---|---|---|---|
| R1 | `[NE.4.1]` | La llave de persona NomiPAQ ↔ Suite ↔ reloj, **en sombra** (sin escribir alias) | no |
| R2 | `[NE.4.2]` | La prenómina de la semana **en sombra**, comparada cada semana contra lo que RH tecleó | no |
| R3 | `[NE.4.3]` | Mandar a NomiPAQ con un botón de RH | sí — interruptor y ensayo (ley 7) |
| R4 | `[NE.4.4]` | El sueldo pactado en la Suite, una sola vez desde el Access, con vigencia y dueño RH | no |
| R5 | `[NE.4.5]` | El recibo consolidado banco + efectivo, con sobre y acuse; 4 semanas en paralelo contra el Access | no |

**Decisiones** (las de R1 y R2 no las necesitan):

| | Decisión | Recomendación | De quién | Estado |
|---|---|---|---|---|
| D1 | Cómo entra a NomiPAQ | Primero un archivo que RH importa; escribir directo en su base, con interruptor, cuando 4 semanas cuadren | Edgar | ✅ **Firmada por Edgar el 2026-12-16**, tal como se recomendó |
| D2 | Qué semana manda | Alinear el cierre de asistencia a sábado–viernes | RH + Contabilidad | ⬜ abierta |
| D3 | Quién cierra la semana y firma la prenómina | RH, con el cierre de asistencia como firma | RH | ⬜ abierta |
| D4 | Cuánto efectivo se entrega | Pactado − neto real del banco (cambia lo que recibe parte de la gente) | Dirección | ✅ **Vuelta a firmar por Edgar el 2026-12-17: efectivo = pactado − bruto de NomiPAQ, como hoy.** La firma del 16-dic («pactado − neto real») se revisó al medir que el banco del Access es el bruto fiscal: así la empresa habría devuelto en efectivo todas las deducciones, incluidas caja de ahorro, préstamos, Infonavit, Fonacot y pensión. Ver `[NE.4.5]` |
| D5 | Quien no checa (rutas, promotoría, oficina) | RH captura sus incidencias en la Suite | RH | ⬜ abierta |
| D6 | Quién resuelve la cola del puente | Una persona de RH/Nóminas, con la clave de gestionar | Edgar | ✅ **Firmada por Edgar el 2026-12-16: `tania_solorio`**. La clave se le reparte junto con la pantalla de la cola, no antes: sin pantalla, la clave no abre nada |

**R2 medida contra cuatro semanas reales** (2026-12-16; prod, rol `edgar` de sólo lectura,
`system_identifier` 7688376744939610156; el servicio `HrNominaPrenominaService.sombra` corrido tal
cual, del 14-nov al 11-dic). En las cuatro, la cuenta cierra: todo lo que RH tecleó en NomiPAQ
aparece como «coincide» o como «sólo NomiPAQ».

| Semana (viernes) | Personas | Cuadran | Difieren | Sin puente | Sin reloj | Tecleado en NomiPAQ | Coincide | Sólo NomiPAQ (sin medir) | Sólo Suite |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 20-nov | 226 | 101 | 55 | 34 | 36 | 82 | 8 | 74 (59) | 61 |
| 27-nov | 225 | 140 | 19 | 34 | 32 | 98 | 23 | 75 (57) | 14 |
| 4-dic | 227 | 136 | 21 | 34 | 36 | 113 | 9 | 104 (81) | 12 |
| 11-dic | 229 | 138 | 22 | 35 | 34 | 76 | 5 | 71 (51) | 16 |

Lo que dice:

- **Todavía no se puede mandar nada solo.** De lo que RH teclea, la Suite coincide en menos de una
  de cada cinco incidencias.
- **Tres cuartas partes del desacuerdo son HUECOS, no contradicciones.** Son días que la Suite no
  midió: personas sin reloj o sin checada ese día. Los cierran dos cosas:
  - la cola del puente (D6, `tania_solorio`): unas 34 personas por semana, 25 sin candidato y 8
    ambiguas;
  - las incidencias de quien no checa (D5): unas 34 personas por semana.
- **La contradicción de verdad es casi toda la falta injustificada (`FINJ`).**
- **«Cuadran» incluye a quien no tiene incidencias en ningún lado.** No es una coincidencia
  ganada: es la ausencia de desacuerdo.
- **El mapa de claves sigue entero propuesto:** 18 propuestos y 0 confirmados.

**Dónde se mira cada semana** (2026-12-16): la pantalla «Prenómina contra NomiPAQ» (`/rh/prenomina`,
clave `HR_NOMINA_GESTIONAR`) hace esta misma comparación para cualquiera de las últimas 12 semanas.
Arriba dice cuánto coincide de lo tecleado y, después, el cruce por tipo de incidencia y cada
persona con sus días. Es la que dice cuándo se cumplen las cuatro semanas que pide D1. Detalle y
pruebas en el tracker, `[NE.4.2]`.

**Dónde confirma RH el mapa** (2026-12-17): en la misma pantalla, «Revisar equivalencias» abre la
lista de las 18 reglas, las propuestas primero. Confirmar pide un «sí»; cambiar pide la clave y el
motivo. Las reglas siguen la máquina de estados de `mapa-de-incidencias.ts`:

- Una propuesta corregida vale desde el principio, así que las semanas pasadas se vuelven a medir con
  la regla buena. Las cuatro semanas de D1 pueden salir de semanas que ya pasaron.
- Una regla ya confirmada no se borra: se cierra con motivo y la nueva vale desde hoy. La base lo
  impide aunque el código se equivoque (trigger `payroll_incidence_map_guarda`).

**R3 · qué tiene que llevar el archivo para NomiPAQ** (medido el 2026-12-17 en prod, sólo conteos de
la tarjeta de incidencias de 2026). Casi 4 de cada 10 renglones no son sólo «clave y fecha»:

- **Las vacaciones** están todas ligadas al control de vacaciones de NomiPAQ, que lleva el ejercicio y
  la fecha de pago.
- **Las incapacidades** (enfermedad general, maternidad, riesgo de trabajo) están todas ligadas a su
  tarjeta de incapacidad. Esa tarjeta lleva el folio del IMSS, los días autorizados, el ramo, si es
  inicial o subsecuente y el control. En 2026 todas traen folio, y casi todas con la forma de dos
  letras y seis números.
- Lo demás (faltas, semana reducida, permisos, ausencias, castigos) sí es clave y fecha.

**Edgar decidió el 2026-12-17 el alcance completo, con folio del IMSS.** Él consigue la plantilla con
que NomiPAQ importa incidencias, porque CONTPAQi no publica ese formato. Hasta tenerla, R3 se parte:

| | Qué | Depende de la plantilla |
|---|---|---|
| R3a | La incapacidad guarda su folio del IMSS y si es inicial o subsecuente | no |
| R3b | El lote de la semana: lo que se manda, lo que falta y por qué | no |
| R3c | El archivo, el interruptor y el ensayo en una empresa de prueba de NomiPAQ | sí |

R3a: el folio es **opcional al capturar**. El papel del IMSS llega días después, y RH también llama
«incapacidad» a una cita médica, que no lleva folio. El folio se exige **al mandar a NomiPAQ**: el lote
de R3b marca las incapacidades que no lo tienen. Se agrega o se corrige después, aunque la semana ya
esté cerrada, y queda en la bitácora de la incidencia.

R3b: «Lote para NomiPAQ» (`/rh/lote-nomipaq`) dice, para cada semana, qué renglones saldrían listos y
cuáles esperan, con todos sus motivos: una equivalencia sin confirmar o una incapacidad sin folio. Las
equivalencias se confirman ahí mismo, y cada incapacidad sin folio lleva a su incidencia. Medido el
2026-12-17 sobre las semanas del 4 y del 11 de diciembre: el lote cuadra con la prenómina y **ninguno
de sus renglones sale listo todavía**. Todos esperan a que RH confirme las 18 equivalencias.

⚠️ **Corrección del mismo día, medida en prod en sólo lectura:** no es cierto que muchas
«incapacidades» de la Suite sean citas médicas. De las 21 de 2026, 15 tienen esos mismos días en
NomiPAQ como incapacidad por enfermedad general, o sea que son del IMSS y llevan folio. Sólo 2 no
tienen nada en la tarjeta de NomiPAQ y 4 son de personas sin liga (empate por nombre: la tabla de
alias sigue vacía). NomiPAQ ya tiene el folio de esas 15, así que el ensayo de R3c podrá comparar el
folio que RH capture contra el que ya está allá.

**R4 · el sueldo pactado (decidido por Edgar el 2026-12-17).** El sueldo cuelga del **usuario de la
Suite**, y quien no ligue queda para que RH lo ligue. La llave `HR_SUELDO_GESTIONAR` es de
`tania_solorio` (RH cambia) y `jesus_carrillo` (Dirección ve). Y se autoriza **una sola carga** desde
el Access, sin repetirse. Medido antes en el Access, sólo lectura: el recibo copia el catálogo de
sueldos tal cual (259 de 259 la semana del 4-dic) y RH cambia unos 16 sueldos al mes, así que el
sueldo va con vigencia: cambiarlo es cerrar el vigente el día antes y abrir otro, nunca editarlo.

| | Qué | Estado |
|---|---|---|
| R4a | La tabla con vigencia, la API y la pantalla «Sueldo pactado» (`/rh/sueldos`) | hecha, sin carga |
| R4c | El banco pactado: el sueldo guarda también la parte que va por banco, porque «como hoy» es pactado − banco del catálogo (igual en 199 de 199 recibos), no − bruto real de NomiPAQ (igual en 144) | hecha; la carga la espera |
| R4b | La carga única desde el Access: 254 con sueldo; el puente liga 201 y 53 quedan para que RH las ligue. Puntualidad y asistencia se redondean al centavo (el Access las guarda en décimas de centavo). Testigo: 247 de 247 iguales al último recibo | ensayada; se aplica fuera de horario hábil |

Mientras el Access siga vivo, un cambio de sueldo se hace en los dos; las 4 semanas en paralelo de R5
cazan cualquier diferencia.

### 0.1 Ficha de R5 · el recibo consolidado banco + efectivo (presentada el 2026-12-17; D7–D9 firmadas por Edgar ese día)

> Edgar, 2026-12-17: *«tania_solorio captura los ajustes, arma la ficha de R5»*. Ya firmado ese día:
> **D4 «como hoy»**, efectivo = pactado − bruto de NomiPAQ.

| | |
|---|---|
| **Acto** | Cada semana de pago, la Suite arma el recibo de cada persona: lo que NomiPAQ paga por banco y lo que falta en efectivo, con su sobre al billete. Quien entrega el efectivo deja el acuse |
| **Quién** | `tania_solorio` (RH) captura los ajustes y revisa · Dirección (`jesus_carrillo`) lee la nómina completa · RH entrega los sobres y la persona firma en pantalla (D7, D9) |
| **Cuándo** | Cada viernes de pago (la misma semana que el Access y NomiPAQ: `paid_on`) |
| **Tamaño** | **Grande** (contado con §A.5): tres papeles, maneja dinero, es un submódulo nuevo, y la entrega de sobres es un evento con gente a la vez (R5c lleva veda y ensayo) |
| **Datos** | El sueldo pactado vigente (`hr.agreed_salaries`, R4); el bruto de NomiPAQ (`contpaqi_ods.v_nomina_pago_periodo`, quitando el duplicado por repositorio); los ajustes que captura RH (nuevos, R5b). El testigo de las 4 semanas es el recibo del Access (D8) |
| **Heredado** | `recibo.ts` (lo entregado es exactamente la suma de los conceptos), `entrega.ts` (redondeo a favor de la persona) y `sobre.ts` (el sobre al billete, con su residuo), todos ya probados; `cheques.ts` para quien no cobra por banco; el puente de padrones para ligar NomiPAQ con la Suite |

**Lo medido antes (2026-12-17, Access y prod en sólo lectura, seis semanas del 30-oct al 4-dic):**

- El efectivo del Access es pactado − bruto de NomiPAQ: el «banco» del Access coincide con el bruto al
  centavo en 144 de 199 personas, y con el neto en ninguna. Con D4 «como hoy», la Suite hace la misma
  cuenta, así que las 4 semanas en paralelo **pueden** coincidir.
- ⚠️ La vista de pagos de NomiPAQ trae cada pago dos veces, una por repositorio. Sin quitar el
  duplicado, la cuenta sale al revés.
- Cada semana unas 22 personas cobran sólo en efectivo (no están en NomiPAQ): su efectivo es todo el
  pactado más sus ajustes.
- El recibo del Access agrega cada semana entre 10 y 32 ajustes a favor, entre 15 y 94 en contra, y
  entre 17 y 58 renglones con horas extra. Con sueldo y ajustes, la cuenta del Access cierra en unos
  233 de 259 recibos por semana; los que no cierran son casi todos los que traen horas extra. Antes de
  R5b se mide qué columna lleva de verdad el importe de las horas extra.

**Rebanadas** (cada una C0 → C4 antes de abrir la siguiente):

| # | Qué | Escribe | Cuándo sale |
|---|---|---|---|
| R5a | **El recibo en sombra.** Por semana y persona: pactado vigente, bruto de NomiPAQ, efectivo, redondeo y sobre. Pantalla «Recibo de la semana» (`/rh/recibo`, tipo `lista`): arriba cuántos recibos salen, cuánto va por banco y cuánto en efectivo, y quién no tiene sueldo o no liga. Cada persona abre su recibo y su sobre | no | al pasar el CI |
| R5b | **Los ajustes de la semana**, que captura `tania_solorio`: a favor, en contra y horas extra, siempre con motivo. Un ajuste es un documento: se captura, se cancela con motivo y queda asentado al cerrar la semana (ley 3). Entran al recibo de R5a | sí, en la Suite | al pasar el CI |
| — | **4 semanas en paralelo** contra el recibo del Access, cada persona: coincide, difiere o está en uno solo (D8) | no | — |
| R5c | **El recibo firme, la entrega y el acuse.** Al cerrar la semana se asienta el recibo; quien entrega marca cada sobre como entregado con el acuse de D7. Un recibo asentado no se edita: se cancela o se revierte con otro | sí, en la Suite | después de las 4 semanas, con veda y ensayo con gente |

**Decisiones:**

| | Decisión | Recomendación | De quién | Estado |
|---|---|---|---|---|
| D7 | Qué es el acuse de que la persona recibió su sobre | Quien entrega marca «entregado» en la Suite y la persona firma el recibo impreso | Edgar | ✅ **Firmada por Edgar el 2026-12-17: firma en pantalla.** La persona firma en una tableta al recibir; R5c necesita una tableta en cada punto de entrega |
| D8 | Contra qué se miden las 4 semanas | El recibo del Access, leído en sólo lectura desde una máquina de desarrollo cada semana; nada del Access entra a la base y el resultado se anota en el tracker | Edgar | ✅ **Firmada por Edgar el 2026-12-17**, tal como se recomendó |
| D9 | Quién entrega los sobres y marca el acuse | Caja General, que hoy arma los sobres | Edgar | ✅ **Firmada por Edgar el 2026-12-17: RH** (`tania_solorio`) entrega y marca |

Las decidí y las anuncio (método §A): los ajustes van con una llave nueva por acto,
`HR_NOMINA_AJUSTAR`, sólo para `tania_solorio`; el recibo se lee con `HR_SUELDO_GESTIONAR` (Tania y
Jesús), porque enseña sueldos.

**Pruebas:** R5a, el recibo de cada persona cuadra por `armaRecibo` y su sobre por `armaSobre`; contra
una semana real, el total de banco de la pantalla es el total del bruto de NomiPAQ sin duplicado (testigo)
y el de efectivo cuadra con pactado − banco. R5b, contra Postgres real como `app_runtime`: un ajuste sin
motivo, uno repetido y uno en una semana cerrada se rechazan, y la base niega editar un importe. R5c,
simulacro de la entrega con la gente de Caja antes de soltarlo.

### 0.2 Ficha de `[NE.5]` · la dispersión por banco y quién va por cheque (propuesta el 2026-12-19; Francisco contestó lo suyo el 2026-12-20; ✅ FIRMADA por Edgar el 2026-12-20: «sí a todo como recomiendas»)

> ✅ **Firmada por Edgar el 2026-12-20**: D10, D11, D12, D13, D16, D18, D19 y D22, todas como se recomendó y con
> las condiciones anotadas en su fila. Con las de Francisco, no queda abierta ninguna de D10 a D22. Lo que sigue es R0
> (`NE.5.0`, sólo lectura): sin su resultado sobre D10 no se abre R3. **Para arrancar faltan D23 a D25**
> (2026-12-21): las define Francisco y las firma Edgar; están debajo de la tabla de decisiones. **Las pantallas de
> cada papel y D26 a D28** (2026-12-21) están después de las pruebas, también para firma de Edgar.
>
> ✅ **D23 a D32 firmadas por Edgar el 2026-12-29**, las diez tal como las propuso Francisco y sin nota, en la
> tarjeta de firma. Con eso R1 (`NE.5.1`) puede empezar. Sigue pendiente la llave de D24, que Edgar crea como
> secreto del servidor antes del 9-ene. También falta el botón del puente (D31): el puente seguía en 0 alias el 29-dic.

> Pedido de Francisco, 2026-12-18: *«de las listas de raya de NomiPAQ se hace a mano en un Excel el pago
> para enviar un layout al banco del que se paga, o para darles cheques a los que no tienen tarjeta o
> cuenta de banco; es la parte que tenemos que transformar digitalmente»*. Es el renglón NE.2.3 de la tabla
> de C2, más el dato que le faltaba: la cuenta de cada persona. Lleva el código `[NE.5]` (rebanadas `NE.5.0`
> a `NE.5.4`, como `NE.4.x` lleva el recibo) porque en el tracker `[NE.2.3]` ya nombra otra cosa: el servicio
> del puente de alias (2026-11-24).

| | |
|---|---|
| **Acto** | Cada semana de pago, la Suite arma el pago de cada persona por su vía —el layout del banco donde tiene cuenta, o el cheque si no tiene— con el neto que calculó NomiPAQ |
| **Quién** | Contabilidad calcula la nómina en NomiPAQ · RH lleva las cuentas y arma la dispersión · Dirección la autoriza · el Analista de Egresos la programa en el banco · Caja General entrega el efectivo y los cheques. En escritorio, en oficinas; una persona por papel |
| **Cuándo** | Cada semana de pago, antes del viernes (periodo sábado a viernes). No es un evento con gente a la vez. Uso en real: después de 4 semanas en paralelo con el Excel |
| **Tamaño** | **Grande** (§A.5): cinco papeles, maneja dinero y cuentas de personas, cambia lo que lee la lista de cheques (`[NE.3.3]`) y es un submódulo nuevo. No escribe en Kepler ni en NomiPAQ |
| **Datos** | El neto por persona: NomiPAQ (hoy sólo el timbrado, ver D10). La cuenta y el banco: sólo en el Excel de cada semana (D11, D12). El grupo de cada archivo: emisora o departamento, sucursal o área (D15). Testigos: la salida del estado de cuenta por archivo, al centavo, y el neto timbrado por persona. Unidad: pesos con centavos, neto (ya sin retenciones) |
| **Heredado** | La lista de cheques `[NE.3.3]` (`hr.payroll_cheque_payees`: hoy propone altas recientes y bajas porque nadie sabe quién tiene cuenta; con esto lo sabe la Suite) · el pago de nómina en partes del Calendario (PGP.234: una transferencia o un cheque por parte) · el puente de padrones `[NE.4.1]` para ligar el código de NomiPAQ con la persona · el recibo consolidado `[NE.4.5]` · la D5 de §4 |

**Lo medido antes (2026-12-18 y 19: prod en sólo lectura y los layouts de una semana real leídos en
local; las cifras, en el anexo privado):**

- La dispersión de una semana son **15 archivos en 3 bancos**: 9 de Banorte (uno por emisora —cada
  emisora es un departamento— y grupo de sucursales), 2 de Santander (por sucursal) y 4 de BanBajío
  (por área), más los cheques. **209 personas, cada una en un solo banco**, sin cuentas ni nombres
  repetidos.
- ⭐ **El banco ya sirve de testigo por archivo.** Los 11 archivos de Banorte y Santander de la semana
  del 18-dic salieron ese día por la suma exacta de cada archivo (control: la suma más un peso, 0). Un
  archivo es una salida del estado de cuenta. La de BanBajío todavía no aparece en lo cargado. *Esto
  pone al día el addendum de §40.6 de `VERDAD_ABSOLUTA.md`: la ingesta ya cubre las cuentas de nómina.*
- **El importe es el neto fiscal de NomiPAQ** (§40.6: 20 de 20). La semana del 18-dic aún no está
  timbrada; contra la del 4-dic, 2 de cada 3 importes igualan un neto (control +$1: 5 de 209), porque
  los sueldos se repiten.
- ⛔ **Ningún layout trae el código de NomiPAQ.** El «Id» de Banorte es una numeración propia (0 de 172
  coinciden en código e importe en 4 semanas), Santander numera 1, 2, 3… y BanBajío no trae número. La
  persona se liga a su cuenta sólo por el nombre escrito en el Excel.
- ⛔ **NomiPAQ no guarda la cuenta** (ninguna en todo el padrón) y su forma de pago es la fiscal: no
  dice quién va por banco y quién por cheque.
- ⛔ **El neto llega tarde.** `v_nomina_pago_periodo` lee el CFDI timbrado, y se timbra después de
  pagar. Armar el layout antes del pago necesita el periodo calculado sin timbrar, que el ODS no publica.
- Cada banco tiene su forma: columnas, largo de la cuenta, clave de banco y tipo de cuenta, referencia
  de la semana, consecutivo del día. Todos son `.xls` de Excel 97-2003. Todos los importes son
  múltiplos de 10 centavos.

**Rebanadas** (cada una C0 → C4 antes de abrir la siguiente):

| # | Qué | Escribe | Cuándo sale |
|---|---|---|---|
| R0 · `NE.5.0` | **Medir 4 semanas en sombra**: cada archivo contra su salida del banco; cada renglón contra el neto timbrado; los duplicados dentro del repositorio vigente; cuántas personas ligan su código; cuántas partes tendría la semana en el Calendario; los rechazos del banco; y si el cálculo previo al timbre se puede leer | no | empezada con la semana del 18-dic |
| R1 · `NE.5.1` | **El método de pago de cada persona, como fuente única**: banco y cuenta, o cheque, con vigencia, colgado del usuario de la Suite (`tenant_id + user_id`, como el sueldo pactado) y ligado al código de NomiPAQ por el alias verificado del puente. Un cambio es una solicitud que confirma otro papel (D13); la vigencia se releva cerrando el día anterior en la misma transacción. Sin `dev_ro`; la API da la cuenta enmascarada y completa sólo al generar el archivo autorizado. La lista de cheques pasa a leer de aquí, y sus cuatro caminos que escriben entran a esta rebanada | sí, en la Suite | al pasar el CI, sin tocar el pago |
| R2 · `NE.5.2` | **La propuesta de la semana en sombra**: cada persona con una sola vía (un archivo o un cheque) o una excepción con nombre (sin cuenta, sin neto, sin liga, dos códigos con neto). Quien no liga queda a la vista y bloqueado: nunca pasa solo a cheque. Comparada contra los layouts reales, y con la forma que tendría en el Calendario | no | 4 semanas en paralelo con el Excel |
| R3 · `NE.5.3` | **Autorizar y descargar**: Dirección autoriza una versión cerrada del lote (renglones, importes, cuentas, grupos, formato y huella del contenido); la descarga entrega esos mismos bytes y queda registrada; cualquier cambio después cancela la versión y pide otra autorización. Se registran la presentación al portal, el rechazo de renglones y la reposición, sólo del saldo identificado. Necesita D10 | produce archivo | después de las 4 semanas y del ensayo en cada portal |
| R4 · `NE.5.4` | **El cuadre**: cada archivo contra su salida del banco, al centavo y ligado a la versión autorizada; cada cheque contra su cobro; y el CFDI, cuando llegue, contra lo pagado | no | con R3 |

**Lo que cambió con la crítica de Codex** (2026-12-19, sólo lectura; cada punto lo comprobó Claude en el código
antes de anotarlo). La primera versión trataba la dispersión como «generar archivos»; en realidad es llevar la
obligación de pago de cada persona por varios estados y módulos:

- **La lista de cheques no se puede estirar a «método de pago».** Su sola vigencia significa «va por cheque»: su
  motivo sólo admite alta sin cuenta o permanente, y la semana de cheques mete a todos los vigentes. Tiene cuatro
  caminos que escriben con la misma llave, y deshacer la decisión de la semana no cierra la vigencia que abrió
  decidirla.
- **El cheque de hoy no se puede confirmar antes del timbre**: la base exige el documento del CFDI. D10 tiene que
  servir también a los cheques, y el CFDI se liga después.
- **Lo autorizado no queda congelado**: al rearmar la semana de cheques se lee sólo la decisión y el importe se
  vuelve a sacar de NomiPAQ. R3 no puede repetir eso.
- **La tabla de cheques le da lectura a `dev_ro`**; la del sueldo pactado no. Una cuenta bancaria va, por lo menos,
  tan cerrada como el sueldo.
- **El Calendario no recibe una semana de nómina tal como es**: parte un pago en 2 a 10 partes, cada cheque necesita
  su número, y la conciliación automática da un pago por hecho con la tolerancia y la ventana generales.
- **Los cheques no filtran la nómina ordinaria** (el servicio de periodos sí): D17 todavía no la garantiza el código.
- **El sueldo pactado llama «banco» al bruto**, y el recibo sólo conoce banco o efectivo: hay que separar el
  pactado, el neto fiscal y el instrumento con que sale (banco o cheque).

**Decisiones:**

| | Decisión | Recomendación | De quién | Estado |
|---|---|---|---|---|
| D10 | De dónde sale el neto antes de timbrar | Una vista mínima del cálculo de NomiPAQ antes del timbre, que sirva a la dispersión **y a los cheques**: código, periodo, neto, tipo de nómina, la corrida y si Contabilidad ya terminó. El CFDI se liga después | Edgar | ✅ **Edgar, 2026-12-20**, tal como se recomendó, con una condición: R0 tiene que probar que ese cálculo se puede leer antes del timbre; si no se puede, R3 no sale y se vuelve a esta decisión |
| D11 | Dónde vive el método de pago | **Reformulada tras la crítica:** una fuente propia de método de pago por persona en `hr`, no la lista de cheques estirada. La lista de cheques la lee y conserva sus decisiones de la semana; su tabla de vigencias (hoy vacía) se absorbe sin borrarse. Una pieza por acto (ley 9): el acto es «cómo se le paga a cada persona» | Edgar | ✅ **Edgar, 2026-12-20**, tal como se recomendó |
| D12 | Cómo entran las cuentas la primera vez | Una sola carga desde los layouts de una semana que crea **solicitudes** por archivo y renglón (repetirla no duplica), revisa duplicados y ceros iniciales, y que Dirección confirma como cualquier cambio. Quien no estaba esa semana queda sin método y a la vista. Es un importer: pide autorización explícita | Edgar | ✅ **Edgar, 2026-12-20: autorizado el importer (regla ⛔1), UNA sola vez**, con dos condiciones: los layouts con cuentas **nunca entran al repo** (es público) y la carga sólo crea solicitudes que Dirección confirma; ningún renglón entra firme |
| D13 | Quién cambia una cuenta y quién lo confirma | RH solicita con motivo y Dirección confirma; quien solicita no confirma su propio cambio; un cambio sin confirmar no entra a ningún archivo | Francisco → Edgar | ✅ **Francisco, 2026-12-19: de acuerdo · Edgar, 2026-12-20**, tal como se recomendó |
| D14 | Qué formato sale | El que hoy acepta cada portal, columna por columna; se ensaya en cada portal antes de usarlo | Francisco | ✅ **Francisco, 2026-12-19**, tal como se recomendó |
| D15 | Cómo se agrupan los archivos | Como hoy (emisora y departamento, sucursal o área), guardado como dato con dueño y no en el código (ley 5) | Francisco | ✅ **Francisco, 2026-12-19**, tal como se recomendó |
| D16 | Quién ve y quién hace qué | Una llave por acto: ver enmascarado, solicitar un cambio (RH), confirmarlo (Dirección), autorizar el lote (Dirección), descargarlo y registrar su presentación (Analista de Egresos), resolver un rechazo | Edgar | ✅ **Edgar, 2026-12-20**, tal como se recomendó |
| D17 | Aguinaldo, finiquitos y pagos fuera de la semana | Fuera de la primera vuelta: sólo la nómina semanal ordinaria | Francisco | ✅ **Francisco, 2026-12-19**, tal como se recomendó |
| D18 | Quién entrega el efectivo y los cheques | Hoy los entrega **Caja General** (Francisco, 2026-12-19). Choca con dos firmas: D9 de R5 (los sobres, RH) y D5 de `[PGP.172]` (el cheque, Dirección General). Esta ficha no las cambia; Edgar dice si son el destino o si se corrigen a «como hoy» | Edgar | ✅ **Edgar, 2026-12-20: son el destino y no se corrigen.** Sigue D9 de R5 (RH entrega los sobres y marca el acuse) y D5 de `[PGP.172]` queda como está. El paso desde Caja General, que es quien entrega hoy, se resuelve en R5; no frena a NE.5, que arma los archivos y la lista de cheques pero no entrega |
| D19 | Cómo se guarda la cuenta | Cifrada en la aplicación, con la llave fuera de la base, además del enmascarado y sin `dev_ro`; el archivo generado caduca. NO MEDIDO si la infraestructura ya cifra discos y respaldos | Edgar | ✅ **Edgar, 2026-12-20**, tal como se recomendó. Vale aunque los discos ya vayan cifrados, porque protege contra quien lee la base; la llave vive en un secreto del servidor, como las demás credenciales. Lo de la infraestructura sigue NO MEDIDO |
| D20 | Cómo entra la semana al Calendario | Un pago del Calendario por archivo, conciliado al centavo contra su salida y ligado a la versión autorizada, sin la tolerancia general; los cheques, como partes de su propio pago. R0 mide cuántas partes serían | Francisco | ✅ **Francisco, 2026-12-20**, tal como se recomendó |
| D21 | Qué se hace si un cambio de cuenta sigue sin confirmar el día de pago | Se paga a la cuenta vigente; si RH marca que esa cuenta ya no sirve, esa semana va por cheque | Francisco | ✅ **Francisco, 2026-12-20**, tal como se recomendó |
| D22 | El cheque en el recibo de R5 | Separar tres cosas: el pactado, el neto fiscal de la semana y el instrumento con que sale (banco o cheque). El cheque es otra forma de entregar el neto, no efectivo | Edgar | ✅ **Edgar, 2026-12-20**, tal como se recomendó |

**Lo que falta para arrancar (2026-12-21): lo define Francisco y lo firma Edgar.** Con la ficha firmada, el código
no puede empezar todavía: faltan quién la hace, la llave de las cuentas y las personas de cada papel. Edgar pidió que
Francisco revise y defina estas decisiones y se las pase para firma.

| | Decisión | Recomendación | De quién | Estado |
|---|---|---|---|---|
| D23 | Quién desarrolla NE.5 y para cuándo cierra | Un dueño con nombre y una fecha de cierre para cada rebanada. Se proponen estas fechas: R0 a mediados de enero, porque son 4 semanas de pago desde la del 18-dic; R1 antes del jueves 25-dic o después del 30-dic, porque del 26 al 29 no sale nada a producción (veda del inventario) y R1 lleva migración. Sin esto no hay renglón en el tracker ni tarjeta en el tablero | Francisco define → Edgar firma | ◐ **Francisco, 2026-12-21: tal como se recomendó.** Dueño: Francisco, con Claude. Cierres: R0 el vie 9-ene-2027 (cuatro pagos medidos); R1 sale a prod el lun 12-ene y cierra el vie 16-ene; R2 (cuatro pagos en sombra) el 13-feb; R3 el 27-feb, sólo si R0 probó D10; R4 el 6-mar. ✅ **Edgar, 2026-12-29**, tal como se propuso |
| D24 | La llave con que se cifran las cuentas (D19) | Una llave nueva, guardada como secreto del servidor y nunca en el repo ni en el chat. Por la regla 7 la crea Edgar, o Edgar autoriza por escrito que la cree Claude. Hace falta antes de R1, la primera rebanada que guarda cuentas. Francisco confirma que R1 la necesita en esa fecha | Francisco define → Edgar firma | ◐ **Francisco, 2026-12-21:** R1 la necesita antes del 9-ene. La crea Edgar como secreto del servidor: desde la máquina de Francisco no hay acceso a `md`. ✅ **Edgar, 2026-12-29**, tal como se propuso. Falta crear la llave |
| D25 | Quién ocupa cada papel (D16) | Una persona con nombre por llave: RH solicita los cambios de cuenta (propuesta: `tania_solorio`, la de D6 y D9); Dirección confirma los cambios y autoriza el lote (propuesta: `jesus_carrillo`, el de R5); el Analista de Egresos descarga, presenta al portal y resuelve los rechazos (falta el nombre); Caja General y RH entregan los cheques según D18. Por D13, nadie confirma su propio cambio: quien solicita y quien confirma no pueden ser la misma cuenta. Un módulo no está entregado hasta que sus llaves están repartidas en producción (ley 8) | Francisco define → Edgar firma | ◐ **Francisco, 2026-12-21:** `tania_solorio` solicita y `jesus_carrillo` confirma y autoriza, como se propuso; el Analista de Egresos es `johana_tafoya` (antes lo hacía `julio_torres`; la llave va sólo a quien lo hace hoy). ✅ **Edgar, 2026-12-29**, tal como se propuso |

**Lo que Francisco consigue, sin firma:**

- ✅ **El estado de cuenta de BanBajío de la cuenta de nómina**, cargado como los de Banorte y Santander. Sin él, los
  archivos de BanBajío no tienen testigo en R0 ni en R4. **Ya está**: cargado hasta el 21-dic, con las cuatro salidas
  del 18-dic (medido el 2026-12-21; Francisco lo confirmó con el movimiento del banco).
- **Una fecha para que `tania_solorio` abra la cola «Nómina sin persona»** (NE.4.1). **Francisco, 2026-12-21: antes
  del 9-ene**, para que R1 cargue cuentas al salir el 12-ene (R0 midió el puente en 0 alias). Quien no liga queda fuera de
  la propuesta de R2; mientras nadie resuelva la cola, R2 sale llena de excepciones.

**R0 (`NE.5.0`), semana 1 de 4: el pago del 18-dic, medido el 2026-12-21** (prod en sólo lectura, clúster
7688376744939610156; los layouts se leyeron sólo en la máquina de Francisco y a la base viajó archivo, Id e importe,
sin nombres ni cuentas):

- **Archivo contra banco: 15 de 15.** Cada layout es una sola salida de su cuenta, el mismo día y por la suma exacta
  del archivo (control +$1: 0). Con BanBajío ya cargado, los tres bancos tienen testigo, y ninguna salida de nómina de
  esa semana quedó sin su archivo.
- **Renglón contra neto timbrado: 209 de 209.** Tomados como multiconjunto, porque ningún layout trae el código, cada
  importe es un neto ordinario de esa semana (control +$1: 5 de 209). De 216 personas timbradas, 7 no salieron en un
  layout: van por cheque o en efectivo, y cuál de las dos no se puede decir hasta R1.
- **Duplicados dentro del repositorio vigente: 0** (persona, pago y tipo) desde el 20-nov. Cada recibo sigue
  apareciendo una vez en cada uno de los dos repositorios, así que se filtra por el vigente.
- **D10, el cálculo antes del timbre: se puede leer, pero falta saber si llega antes del pago.** La tabla de
  movimientos del periodo abierto de NomiPAQ sí llega a prod: cientos de miles de altas y bajas acumuladas, y hoy
  vacía porque la semana siguiente aún no se calcula. El 19-dic la semana 51 no tenía ningún recibo timbrado; hoy está
  afectada (226 personas con movimiento) y timbrada (216). NO MEDIDO: si se calcula y se afecta antes de la salida del
  banco, y por qué hay 10 personas con movimiento y sin recibo (la consulta se pasó del tiempo). Se mide la víspera
  del próximo pago, y mientras tanto R3 no se abre, como pide la condición de D10.
- ⛔ **El puente está vacío: `hr.person_aliases` tiene 0 filas.** Ninguna de las 221 personas que cobraron la semana
  del 11-dic liga con su usuario. R1 cuelga el método de pago del usuario (D11), así que mientras no se resuelva la
  cola de NE.4.1 no se puede cargar a nadie ni armar R2. Es la dependencia que más pesa.
- **La lista de cheques está vacía** (0 vigencias, 0 decisiones): R1 no tiene nada que absorber.
- **Rechazos del banco: 0.** No hay abonos de devolución en las tres cuentas desde el 18-dic. Santander está cargado
  hasta el 18-dic.
- **Calendario:** la semana trae 15 archivos, más que el tope de 10 partes por pago. Con D20, un pago por archivo, el
  tope no estorba.

**R0 (`NE.5.0`), semana 2 de 4: el pago del jueves 24-dic, medido el 24 y el 27-dic** (prod en sólo lectura, el mismo
clúster; los layouts se leyeron sólo en la máquina de Francisco y a la base viajó archivo, Id e importe):

- **Archivo contra banco: 15 de 15.** Todas las salidas son del 24 y por la suma exacta de su archivo (control +$1: 0);
  ninguna salida de nómina quedó sin archivo. Los tres estados de cuenta ya estaban cargados al 24 esa tarde, sin
  abonos de devolución.
- **Renglón contra neto timbrado: 212 de 212** (control +$1: 7 de 212). El Id que traen los layouts de Banorte y
  Santander **no es el código de NomiPAQ** (0 de 201 renglones con Id): la liga con la persona sigue saliendo sólo del
  importe. De 220 personas timbradas, 8 no salieron en un layout. Ninguna casa con los 3 cheques que se cobraron en
  Santander ese día, y Kepler todavía no tenía cheques de nómina de esa semana: cheque sin cobrar o efectivo, NO MEDIDO.
- **D10, medido: el cálculo llega a prod casi un día antes del timbre.** La tabla del periodo abierto pasó de vacía a
  miles de renglones el 23 por la tarde y se recalculó el 24 por la mañana. Contabilidad capturó los gastos de nómina en
  Kepler el 24 sobre ese cálculo (Francisco confirmó que la semana sólo estaba calculada); el timbre llegó a la copia
  cerca de las 2:30 p. m., los layouts se guardaron después y la semana quedó afectada por la tarde, con 230 personas.
  **Lo que falta para cumplir la condición de D10:** en `contpaqi_ods` no hay vista sobre esa tabla (la de movimientos
  lee sólo lo afectado) y el rol de lectura no puede abrir `contpaqi_nom`, así que el contenido del cálculo **no se ha
  cotejado** contra lo pagado. Esa vista mínima es la pieza de C0 de R3, y R3 sigue cerrada.
- **10 personas afectadas sin recibo**, otra vez (230 contra 220; la semana 51, 226 contra 216), repartidas en nueve
  departamentos.
- ⚠️ **El timbre de la semana 52 llegó sólo a uno de los dos repositorios, y no al que lee el código.** El vigente
  (`REPO_NOMINA_VIGENTE`, del que leen la lista de cheques, el costo de nómina y la caja de ahorro) no recibía nada
  desde la noche del 20-dic; la semana 51 le llegó día y medio tarde. **Medido el 28-dic:** la semana 52 sí le
  llegó, la noche del 25-dic, unas 30 horas después que al otro repositorio. Es un retraso, no un corte: esas pantallas ya
  ven la semana 52. Pero el timbre que leen llega hasta la noche del día siguiente al pago, y eso pesa en la lista de
  cheques y en R3.

**Tomada por Claude (técnica, D12):** la carga inicial de cuentas es una acción de la Suite —RH sube el layout de
una semana y se crean las solicitudes— y no un script. Así no se escribe por fuera del sistema (regla 11), el rol de
lectura de la laptop no estorba y el Excel con cuentas nunca pasa por el repo ni por una máquina de desarrollo.

**Lo que esto no resuelve:** el efectivo (es R5), quien cobra sólo en efectivo y no está en NomiPAQ, y el
timbrado, que sigue en NomiPAQ.

**Sin estos tres controles no se autoriza ni se descarga una semana:**

1. **Por persona:** cada pago ordinario tiene una sola vía autorizada o una excepción con nombre. Nadie sale
   en un archivo y en un cheque la misma semana.
2. **Por importe:** el neto calculado se explica completo entre archivos, cheques y excepciones, en centavos.
3. **Por documento:** cada renglón lleva su origen, la versión del método y la autorización, y se recorre
   hasta su salida del banco y su CFDI.

**Pruebas:** R1, contra Postgres real como `app_runtime`: una cuenta con el largo equivocado para su banco,
un cambio sin motivo, un cambio que confirma quien lo pidió, un cambio sin confirmar que intenta entrar a un
archivo, `dev_ro` y un usuario sin la llave que piden las cuentas, y dos primeras altas a la vez de la misma
persona: se rechazan, y de las dos altas sólo una queda; el aislamiento con un segundo tenant. R2, por
semana, cada archivo armado contra el real renglón por renglón (banco, cuenta, importe): coincide, difiere
o está en uno solo; una persona en un archivo y en un cheque se rechaza; y la suma de cada archivo contra
su salida del banco, con su control de un peso. R3, generar dos veces devuelve la misma versión;
descargar dos veces da los mismos bytes que la huella autorizada; una cuenta cambiada después de
autorizar cancela la versión; un rechazo parcial deja sólo el saldo identificado; el archivo generado
contra el de esa semana columna por columna (byte a byte no aplica: el `.xls` guarda formato); el ensayo
en cada portal sin aplicar; y el simulacro con RH, Dirección y Egresos una semana antes de dejar el Excel.

**Las pantallas de cada papel (C3), propuestas el 2026-12-21.** Francisco pidió ver, antes del código, la
interfaz que va a usar cada quien. Hay una maqueta privada de las cuatro pantallas, con datos inventados (la
tiene Francisco). Aquí van sus fichas, para que Edgar las revise junto con D26 a D28.

**Quién entra hoy** (prod en sólo lectura, 2026-12-21): las tres personas de D25 entran desde una computadora. Las
pantallas de nómina casi no se usan: en 30 días, «Nómina sin persona» tuvo 4 visitas en 2 días, «Cheques de nómina»
9 y «Sueldo pactado» 1. El Calendario de pagos sí se usa todos los días, y Tesorería ya programa ahí la nómina desde
el 13-nov (PGP.234). Por eso Egresos trabaja la dispersión en el Calendario y no en una pantalla nueva. Y por la regla
de C3 (los sueldos no se publican en una pantalla general), al Calendario llega sólo el total de cada archivo: los
renglones por persona se ven con la llave de nómina.

| # | Pantalla | Papel | Tipo | Rebanada | Qué acto cierra |
|---|---|---|---|---|---|
| 1 | Dispersión de nómina (nueva, grupo Nómina) | RH | detalle de la semana | R2 en sombra; «Enviar a autorizar» en R3 | armar la semana y enviarla a autorizar |
| 2 | Cuentas de nómina (nueva, grupo Nómina) | RH | catálogo | R1 | registrar cómo cobra cada persona y pedir un cambio |
| 3 | Nómina por autorizar (nueva) | Dirección | bandeja | R1 los cambios de cuenta; R3 la semana | confirmar cambios y autorizar la semana |
| 4 | Calendario de pagos (ya existe; se le agrega la nómina del día) | Analista de Egresos | el que ya tiene | R3 descargar, presentar y rechazos; R4 el cuadre | subir cada archivo y cerrar su cuadre |

Caja General sigue en «Cheques de nómina», que NE.5 no cambia (D18).

**1 · Dispersión de nómina** (RH)
1. Ve, en orden: cuántas personas faltan para poder enviar la semana y los tres controles (personas, importe al
   centavo contra NomiPAQ, nadie en dos vías). Luego quién falta, con su acción en el renglón: ligar persona,
   registrar cuenta, pagar con cheque o revisar dos códigos. Al final, los archivos por banco y la línea de cheques.
2. No ve: la cuenta completa, sólo la terminación, ni las semanas pasadas, que quedan en un selector. Los cambios de
   cuenta sin confirmar se avisan en una línea (D21).
3. Alcance: cada archivo abre sus renglones; se busca por nombre o código; el total va en el pie. «Enviar a
   autorizar» sólo se habilita con los tres controles cumplidos.
4. Ligas: viene del neto de NomiPAQ (D10) y de Cuentas de nómina. Manda a «Nómina sin persona» (NE.4.1) para ligar,
   a «Cheques de nómina» y, al autorizar, al Calendario.
5. Le toca: sí. Autorizar y subir al banco viven en las pantallas 3 y 4.

**2 · Cuentas de nómina** (RH)
1. Ve, en orden: cuántas personas hay, cuántas están por resolver (sin cuenta, rechazada por el banco, código sin
   ligar) y cuántos cambios esperan a Dirección. Luego la tabla, con lo pendiente arriba.
2. No ve: la cuenta completa, sólo la terminación (D19).
3. Alcance: busca por nombre o código y filtra por resolver, esperan a Dirección y con cheque; el historial de cuentas
   de cada persona está a un clic. «Registrar cuenta» pide banco, cuenta con el largo de su banco, archivo y motivo,
   y queda como solicitud.
4. Ligas: alimenta la pantalla 1 y la lista de cheques; cada cambio va a la pantalla 3. La carga única de D12 entra
   por aquí («Cargar layout») y sólo crea solicitudes.
5. Le toca: sí, pedir el cambio. Confirmarlo no le toca (D13).

**3 · Nómina por autorizar** (Dirección)
1. Ve, en orden: cuántas cosas esperan su decisión, con la más urgente arriba (la semana que se paga primero). Luego
   los cambios de cuenta, uno por renglón, con quién lo pidió y su prueba (D28).
2. No ve: lo ya decidido, que queda a un clic en su historial.
3. Alcance: la semana se abre a la derecha sin perder la bandeja. Ahí están el total, los tres controles, lo que sale
   por cada banco y por cheque, y lo que cambió contra la semana pasada (altas, bajas, cuentas nuevas). Cada cifra
   abre sus personas. «Autorizar nómina» es la única acción primaria; «Regresar a RH» pide motivo.
4. Ligas: viene de las pantallas 1 y 2. Al autorizar, los pagos del Calendario nacen autorizados (D26).
5. Le toca: sí. Es el único lugar donde se autoriza la nómina y se confirma una cuenta.

**4 · Calendario de pagos, la nómina del día** (Analista de Egresos)
1. Ve, en orden: cuántos archivos de la nómina ya salieron del banco. Luego lo que le toca: descargar y marcar como
   subido lo que falta, y registrar lo que el banco devolvió. Al final, los archivos y los cheques con su estado y su
   cuadre.
2. No ve: cómo se armó la semana ni los renglones por persona, salvo con la llave de nómina al registrar una
   devolución.
3. Alcance: cada archivo se descarga tal como se autorizó (R3) y abre el movimiento del banco con el que casó (R4).
4. Ligas: viene de la autorización de la pantalla 3. El cuadre se cierra solo contra el estado de cuenta (D20). Una
   devolución vuelve a RH, que paga con cheque o corrige la cuenta (D21).
5. Le toca: sí. Programar y pagar ya viven en el Calendario.

**Lo que las pantallas no resuelven:** el puente sigue en 0 alias, y mientras no se llene la pantalla 1 sale llena
de «sin ligar». Las llaves de Egresos se crean en R3: hoy `johana_tafoya` sólo puede ver pagos.

| | Decisión | Recomendación | De quién | Estado |
|---|---|---|---|---|
| D26 | Si la autorización de la semana vale también en el Calendario | Sí: los pagos que nacen de una versión autorizada entran al Calendario ya autorizados, con el quién y el cuándo de la semana, y el Calendario no pide otra firma. Si la versión se cancela, sus pagos se cancelan con ella. Sin esto, Dirección firma dos veces lo mismo y el segundo «sí» no revisa nada | Francisco propone → Edgar firma | ◐ **Francisco la propone, 2026-12-21.** ✅ **Edgar, 2026-12-29**, tal como se propuso |
| D27 | Desde cuándo aplica un cambio de cuenta confirmado | Desde la primera semana que todavía no se envía a autorizar. La que ya se envió sale con las cuentas vigentes (D21); si el cambio tiene que entrar esa misma semana, Dirección la regresa a RH y se vuelve a autorizar | Francisco propone → Edgar firma | ◐ **Francisco la propone, 2026-12-21.** ✅ **Edgar, 2026-12-29**, tal como se propuso |
| D28 | Qué prueba acompaña un cambio de cuenta | La carátula del banco o un estado de cuenta a nombre de la persona, adjunto a la solicitud y guardado tan cerrado como la cuenta (D19). Sin la prueba no se puede confirmar. Las solicitudes de la carga única (D12) llevan como prueba el pago de esa semana que el banco no rechazó. **Precisada tras la crítica de Codex:** la prueba se pide sólo para pasar a banco (quien pasa a cheque no tiene carátula que mostrar); la prueba de la carga única es la salida del banco de esa semana, ligada por su movimiento; y la carátula sólo la abre quien confirma, con cada lectura registrada, porque trae la cuenta completa | Francisco propone → Edgar firma | ◐ **Francisco la propone, 2026-12-21.** ✅ **Edgar, 2026-12-29**, tal como se propuso |

**El plan técnico de R1 (`NE.5.1`), revisado por Codex** (2026-12-21, sólo lectura; cada hallazgo lo comprobó Claude
en el código antes de anotarlo). Codex no lo dio por listo: el modelo de D11 se sostiene, pero había caminos por los
que el destino del dinero podía contradecir una decisión firmada. Lo que cambia:

- **Las cuatro tablas.** `hr.payroll_banks` (catálogo con dueño: clave del banco y largos de cuenta),
  `hr.payroll_dispersion_groups` (el grupo de cada archivo, D15; se llena en R2), `hr.payroll_payment_method_requests`
  (la solicitud) y `hr.payroll_payment_methods` (la versión vigente, sin traslapes, como el sueldo pactado). RLS
  forzado, sin `dev_ro`, cuenta cifrada con su terminación y una huella para ver si otra persona ya tiene esa cuenta.
- **La solicitud usa la máquina de estados compartida tal como es**: la columna se llama `status` (es la que lee
  `cambiarEstado()`) y el mapa lleva también el nacimiento, no sólo `pedida → confirmada | rechazada | cancelada`.
- **Confirmar dos veces no cambia nada.** Se bloquea la solicitud y, si ya estaba confirmada, se devuelve lo que hay
  sin tocar la firma ni crear otra vigencia. Cada solicitud da a lo más una versión.
- **Una versión sólo nace de una solicitud confirmada de esa misma persona y con esa misma cuenta**, y la base lo
  revisa al insertar, no sólo el servicio.
- **La prueba se sube en el mismo acto que la solicitud.** Si la base falla, el archivo se borra. Ya asentada, no se
  puede reemplazar.
- **Dos cambios el mismo día:** el segundo rige desde el día siguiente, con la regla del sueldo pactado (una
  versión nueva siempre empieza después de la anterior).
- **Para pagar sólo cuenta el alias guardado** del puente, nunca el empate por nombre calculado al vuelo. Una
  persona con dos códigos con neto sale como excepción, no en dos renglones.
- **Reusa lo que existe:** `clabeValida()` de contratos, la regla de vigencias del sueldo pactado y el cifrado de la
  bóveda fiscal, que pasa a una pieza compartida con la llave por parámetro. La bóveda fiscal se queda como está y su
  paso a la pieza compartida queda como deuda con nombre.
- **La carga única (D12) va en su propia rebanada**, R1b: la llave de cada renglón sale del contenido del archivo,
  repetirla no duplica, y sólo ese camino puede declarar que una solicitud viene de un layout.

**Lo que falta decidir para que R1 no deje un hueco** (2026-12-21). Las cuatro tocan código de Edgar o una regla que
él puso:

| | Decisión | Recomendación | De quién | Estado |
|---|---|---|---|---|
| D29 | Qué pasa si cambia la persona a la que apunta un código de nómina después de confirmar su cuenta | Hoy «Nómina sin persona» puede reasignar un código a otra persona con una nota; con R1 eso mandaría el pago a la cuenta de otra persona sin que Dirección lo vea. Recomendación: cada versión confirmada guarda los códigos que Dirección vio ligados; si después cambia la liga de uno, ese código queda detenido en la semana hasta que Dirección lo vuelva a confirmar | Edgar | ◐ **Francisco la propone, 2026-12-27**, tal como se recomendó. ✅ **Edgar, 2026-12-29**, tal como se propuso |
| D30 | La lista de cheques (`[NE.3.3]`) con la fuente nueva | Hay tres caminos que escriben la lista: agregar, cerrar y, sin que lo diga su nombre, confirmar un cheque de alta reciente (`decide()`). Recomendación: la lista sólo se lee de la fuente nueva; agregar y cerrar se mudan a «Cuentas de nómina» como solicitudes, con la llave nueva y no con la de cheques; el alta reciente sólo se propone si la persona no tiene banco confirmado; y confirmar el cheque de la semana ya no abre una vigencia. La decisión semanal no cambia | Edgar | ◐ **Francisco la propone, 2026-12-27**, tal como se recomendó. ✅ **Edgar, 2026-12-29**, tal como se propuso |
| D31 | Quién escribe el puente | La función que guarda los empates por nombre (`registra()`) sólo existe en la API: ninguna pantalla ni tarea la llama, y por eso hay 0 alias. Recomendación: un botón en «Nómina sin persona» («Guardar las que ligan por nombre», con su conteo) o una tarea diaria. Llamarla a mano sería intervenir por fuera del sistema (regla 11) | Edgar | ◐ **Francisco la propone, 2026-12-27**, tal como se recomendó. ✅ **Edgar, 2026-12-29**, tal como se propuso |
| D32 | Quién puede solicitar y confirmar una cuenta | Llaves repartidas sólo a las personas de D25. Las rutas de cuentas no admiten modo god, ni siquiera la llave maestra, porque mueven dinero. Nadie confirma un cambio de su propia cuenta. Lo que queda: una persona con dos usuarios podría pedir con uno y confirmar con el otro; se cubre repartiendo las llaves por nombre y revisando quién las tiene | Edgar | ◐ **Francisco la propone, 2026-12-27**, tal como se recomendó. ✅ **Edgar, 2026-12-29**, tal como se propuso |

**Aviso para Edgar, medido el 2026-12-24:** los periodos de nómina de la Suite exigen que el pago caiga en viernes (la
tabla de periodos lo frena y la prenómina se pide por su viernes). El banco pagó la semana 52 el jueves 24-dic, pero
NomiPAQ la registró con fecha de pago del viernes 25, el fin del periodo: esta vez la sincronización no la rechaza. Lo
que queda es un día de diferencia entre la salida del banco y la fecha de pago de NomiPAQ, que el cuadre de R2 y R4
tiene que tolerar.

## 1. Qué problema resuelve

**El sistema de nómina ya existe y lleva 15 años funcionando.** No hay que construirlo: hay que
mudarlo. Medido el 2026-11-20 y el 2026-11-23 (detalle y cifras en el anexo privado):

1. **La nómina se calcula en un `.mdb` de Access de 285 MB** en un recurso compartido, que tres áreas
   abren a la vez. Serie continua desde 2011. Es el único módulo de esa base que sigue vivo: gastos,
   compras y ventas diarias dejaron de escribirse entre febrero y julio de 2026.
2. ⛔ **Las dos mitades del pago no comparten número.** El Access guarda un importe de banco **fijo
   por persona** (columna del catálogo, no se recalcula por semana) y entrega en efectivo «lo que
   falta»; lo que el banco dispersa de verdad es otra cifra, que varía cada semana. Se verificó con
   dos sucursales: **la cantidad de personas coincide exactamente, el importe no**. La diferencia
   entre ambas es dinero que sale —o deja de salir— en efectivo y **hoy nadie la cuadra**.
3. **La dispersión bancaria es un archivo de texto de ancho fijo**, uno por sucursal, armado cada
   semana y dejado en la raíz de una unidad compartida con nombres, cuentas e importes en claro.
4. **Nadie registra que la persona recibió su dinero.** El sobre se arma hasta el billete y cuadra,
   pero no hay acuse en ningún sistema. En el libro de efectivo de la Suite, la firma está llena en
   **1 de 76** renglones.
5. **La asistencia y la nómina nunca se tocan.** ⚠️ *Corregido el 2026-11-23: una versión anterior
   de este documento decía que los días y las horas se teclean recibo por recibo. **Es falso** y se
   midió: en la última semana cerrada, `HorasTrabajadas` vale 0 en **los 254 recibos** y los días
   están vacíos en 235. El sistema no usa días ni horas.* Lo que sí pasa: **82.7 % de los recibos
   son el catálogo tal cual**, sin un solo ajuste; sólo el 17.3 % lleva algo a mano (una cantidad
   de más, una de menos, horas extra). Y el **bono de asistencia lo cobran 154 de 155** personas que
   sí usan el reloj —o sea, en los hechos no es variable, es parte del sueldo—, mientras la Suite
   guarda **246,664 checadas** y resuelve la persona en el **99.8 %**. Cruzando ambos por primera
   vez aparecen **6 casos** que cobraron el bono con tres días de checada o menos. El hallazgo no son
   los 6: es que **nadie lo mira nunca**, porque los dos sistemas no se conocen.
6. **Una sola cuenta de usuario cierra todas las nóminas** desde septiembre de 2026.
7. **El respaldo es manual**: 36 copias desde 2016, pero la última dentro de la carpeta de respaldos
   es de **marzo de 2025**. No hay tarea programada. El riesgo no es que falte respaldo: es que la
   periodicidad depende de que alguien se acuerde.

**El cuello, medido:** el padrón de la nómina y el padrón de la Suite **no comparten llave**. La
Suite identifica a la persona por `(sitio, código del reloj)`; el Access, por un número propio de 4
dígitos. Hoy sólo se pueden unir **por el nombre escrito**, y así se liga el **73.7 %** sin
ambigüedad. `hr.employees` está **en 0 filas**, y ninguna tabla de `hr.*` ni de `identity.*` guarda
RFC, CURP ni NSS: ese dato sólo existe fuera de la Suite.

⚠️ **Corrección de la primera medición (mismo día).** El primer empate dio 69.9 % contando como
acierto a quien coincidía con **más de un** usuario. Un nombre que empata con varios **no es un
empate**. Resuelto el duplicado, el número real es **73.7 % ligable y 0 % ambiguo**: más alto y, esta
vez, sostenible. La ambigüedad no eran homónimos — eran **registros de usuario duplicados e
inactivos**: hay 158 nombres repetidos entre los usuarios con ficha de reloj y **ninguno** tiene dos
registros activos, así que basta preferir el activo.

**Dos hallazgos más de C0, del mismo corte:**

- **El centro del Access mezcla dos cosas distintas**: dónde trabaja la persona y a qué área
  pertenece. De los 34 centros con nómina, **17 corresponden a un sitio físico** del reloj (a veces
  varios al mismo: la sucursal, su área de telemarketing, su ruta directa y su staff) y **17 no son
  lugares sino áreas** (Finanzas, Sistemas, Contabilidad, Dirección, RRHH, Compras, Mantenimiento,
  Logística, promotoría y rutas), con 72 personas. La Suite ya separa las dos cosas —sitio del reloj
  por un lado, área por otro—, así que al migrar **esa columna se parte en dos**; no se copia.
- **Tres personas cobran en la nómina y su usuario de la Suite está inactivo.** No es ambigüedad:
  es una contradicción entre dos registros que hay que resolver a mano.

---

## 2. Qué NO incluye

- **No calcula impuestos ni timbra.** ContPAQi Nóminas es el sistema de registro fiscal (ADR-040,
  integrar y no construir). Este frente **no** lo reemplaza ni lo duplica.
- **No cambia cómo se le paga a nadie.** Qué parte va por banco y qué parte en efectivo es una
  decisión de Dirección; acá sólo se registra, se cuadra y se acusa lo que ya se decidió.
- **No migra el resto del Access.** Gastos, compras y ventas diarias ya están muertos ahí; se
  apagarán con la base, sin trabajo de migración.
- **No es un importer** (regla 1). El padrón no se copia: se le pone llave y se deriva.
- **No abre pantalla** hasta que C0 esté verificado.

---

## 3. Las capas

> ⭐⭐ **El orden del trabajo, los catorce patrones de diseño que no se repiten y los gates de cada
> etapa viven en [`FASE_RH_FRENTE_NE_DISENO.md`](FASE_RH_FRENTE_NE_DISENO.md).** Esta tabla es el
> detalle por item; ese documento es el porqué y el orden. Las tres reglas que mandan sobre todo lo
> demás: **nada se apaga hasta que su reemplazo corrió en paralelo y coincidió** · **no se migra lo
> que no se usa** · **no se reproduce el cálculo, se reproduce el registro**.

### C0 · Dato — la llave de la persona

⛔ **Nada de este frente sube de capa hasta que C0 cierre.** Sin llave, cualquier cálculo de nómina
estaría uniendo personas por su nombre escrito.

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| NE.0.1 | **Medir el padrón de la nómina**: universo, cobertura de RFC/CURP/NSS, y cuántos ya tienen ficha de reloj en la Suite | ✅ 2026-11-23 | Access ↔ `hr.device_enrollments` ↔ `identity.users`; cifras en el anexo privado |
| NE.0.2 | **Acceso de sólo lectura a ContPAQi Nóminas**, acotado a las columnas no sensibles | ✅ 2026-11-23 — **ya existía** | las dos vistas de `contpaqi_ods` (287,994 filas, sólo hashes) las lee `app_runtime`; `contpaqi_nom` sigue cerrado (§10) |
| NE.0.3 | **De dónde sale el importe que se dispersa por banco**: cerrar la hipótesis de que es el neto oficial del periodo, persona por persona, una semana real | ⬜ | el archivo de dispersión de esa semana contra el neto de ContPAQi |
| NE.0.4 | **Llave de persona**: `hr.employees` poblada con `employee_code` propio + RFC/CURP/NSS, y ligada a `identity.users` y a la ficha del reloj | ⬜ ⚠️ espera a `[RH.1.4]` | el empate por nombre (73.7 %) como punto de partida; se cierra cuando no queda nadie sin llave |
| NE.0.5 | **Los que no se pudieron ligar**: 25.1 % sin ningún candidato (de ellos, 2 de cada 3 sí traen RFC) y 3 que ligan con un usuario **inactivo**. Uno por uno: alta pendiente, persona que no checa, o registro muerto | 🔨 lista lista | lista nominal en el anexo privado, para RH |
| NE.0.6 | **Partir el centro en dos**: sitio físico y área. Mapeo propuesto y medido: 17 de 34 centros caen en un sitio del reloj; los otros 17 (72 personas) son áreas, no lugares | 🔨 propuesta lista | `hr.attendance_sites` (12 sitios, ya con su almacén del ERP) + el área de `identity.users` |
| NE.0.7 | **Conservar la serie desde 2011** al apagar el Access: 159,068 recibos en 819 semanas, como snapshot **congelado** con su suma de control por semana. ⛔ NO puede ser una vista `derive-no-copy` — la serie no está en Kepler ni en Postgres (§9) | 🔨 diseño medido | las 819 semanas contra el Access vivo, y `contpaqi_ods` como testigo independiente del 74.8 % |

### C1 · Dominio

| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| NE.1.1 | La aritmética del recibo como regla en `libs/`: lo que recibe la persona = lo que va por banco + lo que va en efectivo, con sus ajustes y su motivo | ⬜ | contra una semana real del Access, recibo por recibo, 0 diferencias |
| NE.1.2 | **El cuadre que hoy no existe**: lo que el Access supone que va por banco contra lo que el banco dispersó, por persona y semana; la diferencia se nombra, no se absorbe | ⬜ | una semana real; toda diferencia declarada, ninguna redondeada |
| NE.1.3 | El sobre al billete (denominaciones) como regla, con su cuadre contra lo exigible | ⬜ | contra las semanas ya armadas en el Access |
| NE.1.4 | **El cruce que hoy no existe: nómina contra reloj.** No es «derivar los días» —el Access no los usa—: es que por primera vez alguien compare lo que se pagó con lo que el reloj registró, y que las excepciones tengan dueño y respuesta | ⬜ | medido una vez (semana 46): 6 de 155 cobraron el bono de asistencia con ≤3 días de checada. ⛔ Quien no checa (Dirección, rutas, promotoría) queda fuera del universo, no «en falta» |

### C2 · API

| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| NE.2.1 | Consultar la nómina de una semana y su cuadre | ⬜ | no | |
| NE.2.2 | **Acuse de recibo**: registrar que la persona recibió su efectivo | ⬜ | **sí** | ⛔ obligatoria, con el payload de la pantalla |
| NE.2.3 | Generar el archivo de dispersión bancaria desde la Suite → ficha en §0.2, código `[NE.5]` (en el tracker `[NE.2.3]` es otro item) | ⬜ | no (produce archivo) | el archivo generado contra el de esa semana, byte a byte |

### C3 · UI

| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| NE.3.1 | Armado y entrega de la nómina en efectivo, con acuse | ⬜ | |
| NE.3.2 | El cuadre de la semana: banco, efectivo y la diferencia con nombre | ⬜ | |
| NE.5 | Las cuatro pantallas de la dispersión → §0.2, «Las pantallas de cada papel» | ⬜ | |

⛔ Cargar la skill `diseno` **antes** de tocar el primer archivo. Permiso propio + entrada de sidebar. <500 ms.
⛔ **Antes del primer item C3:** sección «Observaciones de diseño UI — revisión del plan».
⛔ Esta pantalla muestra sueldos: su permiso se reparte **nominalmente**, no por puesto, y el cuadre
no se publica en ninguna pantalla general.

---

## 4. Decisiones (→ ADR)

| # | Decisión | ADR | Fecha |
|---|---|---|---|
| D1 | **Acceso a ContPAQi Nóminas**: qué rol y qué columnas. Sin esto, NE.0.3 no se puede medir y todo C1 queda sobre una hipótesis | — | ⬜ PM |
| D2 | **Cuál es la llave de la persona** en la Suite: `employee_code` propio, el código de ContPAQi, o el número del Access | — | ⬜ |
| D3 | **Calcular o sólo entregar.** **Recomendación reforzada por la medición: sólo entregar y acusar.** El Access casi no calcula — **82.7 % de los recibos son el catálogo tal cual**, sin un solo ajuste, y no usa días ni horas. Lo que de verdad hace es *registrar un pago y repartirlo en banco y efectivo*. Reproducir eso es chico; reproducir un motor de nómina es otra cosa, y ya existe en ContPAQi | — | ⬜ PM |
| D4 | **Qué es un acuse** aceptable para Dirección: firma en pantalla, huella del mismo reloj, o testigo | — | ⬜ PM |
| D5 | **Qué pasa con el archivo de dispersión** expuesto en la unidad compartida (decisión de hoy, independiente del proyecto) | — | ⬜ |
| D6 | **Qué es ContPAQi Nóminas respecto del Access**: quién manda cuando no coinciden | — | ⬜ |

---

## 5. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| ⚠️ **C0 entero** | PM | `contpaqi_nom` cerrado por permisos | D1: un GRANT de sólo lectura acotado |
| ⚠️ Sin llave de persona | RH | Dos padrones sin campo común | NE.0.4 + D2 |
| Padrón sucio | RH | Registros activos de gente que ya salió; centros escritos de varias formas | NE.0.5, NE.0.6 |
| `hr.employees` en 0 filas | RH (fase RH) | La carga de personas quedó 🧪 | Depende de la fase RH, **no de este frente** |
| El `.mdb` se corrompe antes de migrar | Sistemas | Base compartida, respaldo sin periodicidad | Respaldo programado mientras dure la migración |

---

## 6. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. Todo primitivo genérico en `libs/` compartido **o** deuda con nombre en el tracker
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + roadmap de `CLAUDE.md` al día
- [ ] 7. **En prod**, o escrito por qué no y qué falta
- [ ] 8. **El Access de nómina apagado**, su histórico legible desde la Suite y su respaldo final guardado

---

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-11-20 | Levantamiento: se encontró que el sistema ya existe en Access y que las dos mitades del pago no comparten número. Documento **sacado del repo** por ser público | Claude |
| 2026-11-23 | Medido el padrón: universo de la nómina semanal, cobertura de RFC/CURP/NSS, y confirmado que los dos padrones **no comparten llave**. Frente abierto como parte de RH (cupo: 9 🔨 contra 4) | Claude |
| 2026-11-23 | Empate rehecho y **métrica corregida de 69.9 % a 73.7 %**: el primer número contaba como acierto a quien coincidía con más de un usuario. La ambigüedad eran registros duplicados e inactivos, no homónimos; preferir el activo la lleva a 0 %. Quedan **65 sin candidato** y **3 con usuario inactivo** como lista de trabajo de RH | Claude |
| 2026-11-23 | Medido el catálogo de centros: **17 de 34 son sitios físicos, 17 son áreas**. Conclusión de diseño: la columna se parte en dos al migrar, no se copia | Claude |
| 2026-11-23 | ⚠️ **Corregida una afirmación falsa de este documento**: no es cierto que los días y las horas se tecleen recibo por recibo — `HorasTrabajadas` vale 0 en los 254 recibos de la semana y los días están vacíos en 235. Medido en su lugar: **82.7 % de los recibos son el catálogo tal cual** y el bono de asistencia lo cobran **154 de 155**. Refuerza D3: lo que el Access hace es registrar y repartir un pago, no calcularlo | Claude |
| 2026-12-20 | **Ficha de `[NE.5]` (§0.2) firmada por Edgar**: D10, D11, D12 (el importer de la carga inicial, autorizado una sola vez), D13, D16, D18, D19 y D22, como se recomendó y con sus condiciones. Sigue R0 (`NE.5.0`, sólo lectura) | Edgar · Claude asienta |
| 2026-12-21 | **R0 de `[NE.5]`, semana 1 (pago del 18-dic)**: 15 de 15 archivos casan con su salida del banco y 209 de 209 renglones con un neto timbrado; el cálculo previo al timbre llega a prod, pero falta medir si llega antes del pago; el puente de personas está en 0 alias. Francisco contesta D23 a D25 | Claude |
| 2026-12-21 | **Las pantallas de cada papel de `[NE.5]`**: cuatro fichas (RH arma la semana y lleva las cuentas, Dirección decide en su bandeja, Egresos trabaja en el Calendario que ya usa) y D26 a D28, que propone Francisco y firma Edgar. Maqueta privada con datos inventados | Francisco · Claude |
| 2026-12-21 | **Plan técnico de R1 de `[NE.5]` criticado por Codex** (sólo lectura) y comprobado por Claude en el código: cambia la máquina de estados, la confirmación repetida, el origen de cada versión, la prueba y la carga única; quedan D29 a D32 para Edgar, porque tocan el puente, la lista de cheques y el modo god | Claude · Codex |
| 2026-12-27 | **R0 de `[NE.5]`, semana 2 (pago del 24-dic)**: 15 de 15 archivos casan con su salida del banco y 212 de 212 renglones con un neto timbrado. D10 medido: el cálculo llega casi un día antes del timbre, pero no hay vista para leerlo y su contenido no se ha cotejado. El timbre llegó sólo al repositorio que el código no lee. NomiPAQ fechó el pago el viernes 25, así que la regla del viernes no lo frenó. Francisco propone D29 a D32 tal como se recomendó | Francisco · Claude |
| 2026-12-29 | **Edgar firma D23 a D32 de `[NE.5]`** en la tarjeta de firma, las diez tal como las propuso Francisco. R1 queda destrabada; faltan la llave de D24 y el botón del puente (D31), que sigue en 0 alias. Medido el 28-dic: el timbre de la semana 52 llegó al repositorio vigente unas 30 horas después que al otro | Edgar · Francisco · Claude |

---

## 8. `[NE.0.6]` El centro partido en dos — lo que RH tiene que confirmar

**Medido el 2026-11-23** (sólo lectura). Universo: la última semana cerrada, **254 personas en 34
centros**; 204 (80.3 %) ligan con un usuario de la Suite.

⛔ **No se crea ningún catálogo nuevo:** la Suite ya tiene los dos ejes —`hr.attendance_sites` (12
sitios) e `identity.departments` (22 áreas)— y el texto `Sucursal` del sistema viejo resultó ser
**sitio × área pegados**.

### 8.1 El sitio SE DERIVA; el área NO

⭐ **Sitio:** mirando dónde checa de verdad la gente de cada centro, **30 de 34 centros** resuelven
su sitio, casi todos con **100 % de consenso**, cubriendo **248 de 254 personas**. Eso es una
medición contra un hecho independiente, no una opinión.

⛔ **Área:** el campo `department_code` de la Suite y el sufijo del nombre del centro coinciden en
**21 de 28** casos comparables (**75 %**, contra **4.8 %** que daría el azar entre las 21 áreas en
uso). Miden lo mismo —por eso coinciden tanto— **pero se contradicen en 1 de cada 4**, así que
ninguno de los dos manda solo. ⚠️ `department_code` está lleno en **204 de 284 usuarios activos
(71.8 %)**, no en el 16 % que sugiere el padrón completo (ése arrastra 983 registros muertos).

### 8.2 ⛔⛔ La mitad de los «enlaces» eran a usuarios MUERTOS

Al mirar de cerca a la gente sin área apareció lo que la tapaba: de las **204 personas ligadas a un
usuario de la Suite, 106 (52 %) ligan con un usuario INACTIVO** — los 106 con `role_name =
`sin_acceso`` y **ninguno** con área. No son usuarios de la Suite: son fichas que sólo cargan a una
persona.

⭐ **De los 98 que ligan con un usuario ACTIVO, 96 (98 %) SÍ tienen área.** El campo nunca estuvo
vacío: lo que contaba mal era mezclar registros vivos con muertos — el mismo defecto que
`[NE.0.10]` ya había medido en el padrón del sistema viejo («activo» no significa nada).

### 8.3 Los que no tienen área son los PROMOTORES — pero casi ninguno cobra en la nómina

⚠️ **Corregido el mismo día, antes de escribir nada en prod.** La primera lectura decía que una
regla *`is_promoter` ⇒ `promotoria_marca`* cerraba el hueco más grande. **Falso**, y por dos razones
distintas que sólo aparecen al contar bien:

| regla candidata | usuarios que tocaría | **de esos, ACTIVOS** |
|---|---:|---:|
| `is_promoter` del perfil del reloj | 117 | **0** |
| `role_name = 'promotor'` | 79 | **79** |
| ambas a la vez | — | **0** |

⛔ **Son conjuntos DISJUNTOS.** Los 117 del reloj son todos usuarios muertos; la regla que toca
gente viva es la del **rol**, no la de la bandera.

⭐ **El control de la regla del rol sale limpio:** de todos los usuarios sin área sólo hay tres
grupos — `sin_acceso` (982, **0 activos**), `promotor` (79, **todos activos**) y `servicio` (1).
Barre exactamente a los promotores y a nadie más.

⛔⛔ **Pero la regla NO se puede aplicar, por dos cosas medidas:**

1. **No hay testigo de cuál es su área.** Nadie con rol `promotor` tiene departamento, y
   `promotoria_marca` **no lo tiene NADIE** (alta del 2026-10-12, cero usuarios). El único indicio
   en los datos apunta al revés: el rol hermano `promotor_ruta` está mapeado a **`ruta_directa`**
   (16 activos) y **`ruta_vecinal`** (1), no a `promotoria_marca`.
2. **Casi no son gente de la nómina.** De los **79 promotores activos, sólo 2 aparecen** en la
   semana de nómina, los dos en el centro `Promotoras`. El resto cobra fuera de la nómina semanal,
   igual que las vecinales.

→ **Consecuencia para este frente:** el hueco de área de los promotores es un problema de calidad de
datos de la Suite, **no un bloqueo de `[NE.0.6]`**. Sobre el universo que importa —las 254 personas
de la nómina— el faltante de área es de **2 personas**, no de 27.

### 8.4 El puente que faltaba entre los tres registros

`hr.person_site_profiles` (1,087 filas) guarda `site_code` + `person_code` + **`report_section`**, y
se liga con el usuario por **`hr.device_enrollments.device_user_id = person_site_profiles.person_code`**
→ **1,049 usuarios**. ⚠️ La columna `device_enrollments.person_code` **no sirve** para esto: está
llena en 38 de 1,267.

Con ese puente, la cobertura del área sobre las 204 ligadas:

| fuente | cubre |
|---|---:|
| `identity.users.department_code` | 96 |
| `report_section` del reloj | 162 |
| ⭐ **una u otra** | **202 (99.0 %)** |
| sin ninguna | 2 |

### 8.5 ⚠️ Pero ninguna de las cuatro fuentes manda: se contradicen entre sí

| fuente del área | concuerda con `department_code` | azar |
|---|---:|---:|
| el sufijo del **nombre del centro** | 21 de 28 (**75.0 %**) | 4.8 % |
| el **`report_section`** del reloj | 17 de 28 (**60.7 %**) | 4.7 % |
| el **`role_name`** del usuario | 53 de 116 (**45.7 %**) | — |

Las tres miden lo mismo —por eso le ganan tanto al azar— **y las tres discrepan**. Ejemplos medidos:
el reloj dice `FINANZAS` donde la Suite dice `credito_cobranza`, `tesoreria`, `prevencion_auditoria`
y `cajas`; el rol dice `cajero` donde la Suite dice `tienda`.

⛔ Y **`report_section` arrastra el mismo defecto que estamos arreglando**: mezcla sitio y área en un
solo texto (`CEDIS`, `YURECUARO`, `SUC.PADRE HIDALGO` son **lugares**; `MERCADOTECNIA`, `COMPRAS`,
`TELEMARKETING` son **áreas**). No se puede adoptar tal cual: hay que partirlo, igual que al de
nómina.

→ **Conclusión que no cambia:** el área se **decide**, no se deriva. Lo que sí cambió es que ahora
hay una regla que resuelve el bloque más grande sin preguntar, y la lista de lo que queda es corta.

### 8.6 Decisiones ya tomadas

| qué | quién y cuándo | dónde vive |
|---|---|---|
| `Morelia Vecinal` es **ruta vecinal** (no `ruta_directa`, como decía la Suite en 3 personas) | **Edgar, 2026-11-23** | `AREAS_CONFIRMADAS` en `centro.ts` |
| `Marcadotecnia` y `Mercadotecnia` son **el mismo centro** | **Edgar, 2026-11-23** | `ALIAS_DECLARADOS` en `centro.ts` |

### 8.7 Lo que todavía falta, sobre el universo que importa

| qué falta | centros / personas | de quién depende |
|---|---|---|
| **sitio sin derivar** (nadie de ahí checa) | Direccion (3) · RD Zamora (1) · Morelia TLMK (1) · Promotoria Morelia (1) | RH |
| **consenso de sitio flojo** | PHidalgo Staff (67 %) · Compras (50 %) | RH |
| **área sin ninguna fuente** | **2 personas** | RH |
| **confirmar el área propuesta** de los centros con sufijo (TLMK · RD · Staff) | — | RH |

⛔ **Ya NO está en esta lista** la «regla del promotor»: medido, tocaría a 79 usuarios activos de los
cuales **sólo 2 están en la nómina**, y no hay testigo de cuál es su área (§8.3). Es deuda de
calidad de datos de la Suite, con dueño distinto.

⚠️ **NO MEDIDO:** si los 50 sin candidato en la Suite cambiarían alguna mayoría de centro; si los
106 inactivos ligados deberían reactivarse o migrar a `hr.employees` (hoy en 0 filas); cuál es el
área real de los 79 promotores.

---

## 9. `[NE.0.7]` La serie desde 2011 — qué se conserva, y lo que la medición cambió del plan

**Medido el 2026-11-23**, sólo lectura sobre el `.mdb` vivo y sobre prod (`system_identifier`
verificado). Las cifras de dinero van al **anexo privado**: este documento es público.

### 9.1 ⛔ La línea del tracker estaba mal: esto no puede ser una vista `derive-no-copy`

`derive-no-copy` es una **vista sobre `kepler_ods`**. Esta serie no está en Kepler ni en Postgres:
vive en un `.mdb` de un servidor que se va a apagar. **No hay de qué derivar.** La regla 1 contempla
el caso —tabla real **sólo** para datos propios o **snapshots**—, y un sistema que se retira es
exactamente eso. Tampoco choca con «ningún cron, ningún importer»: **corre una vez, a mano, y la
tabla queda congelada**; ningún proceso la vuelve a escribir.

### 9.2 Lo que hay

**159,068 recibos, 819 semanas, del 2011-02-11 al 2026-11-13.**

- **721 de las 819 semanas caen en viernes** (92 en sábado, 6 en otros días)
- mediana de **223 recibos por semana** (mínimo 5, máximo 317)
- **ninguna fila borrada**: `Eliminado` está en cero en los 159,068
- el `ID` del sistema viejo es **único** en los 159,068 → es la llave del recibo

### 9.3 ⭐ El histórico está CONGELADO — lo que hace legítima una sola pasada

| | |
|---|---|
| años con **cero** filas tocadas más de 60 días después de su semana | **14 de 16** |
| peor retraso en esos 14 años | 7 a 30 días |
| excepciones | **2015** (331 filas, 322 de ellas más de un año después) y **2020** (6 filas) |

337 de 159,068 filas (**0.21 %**) se tocaron tarde. Por eso el snapshot se puede sacar de una sola
pasada — y por eso igual lleva **su suma de control por semana**: es lo que permite probar, años
después, que la tabla congelada sigue diciendo lo que decía el Access.

### 9.4 ⚠️ Pero la serie NO es pareja: lo citable sin asterisco empieza en 2016

La llave *(semana, almacén, persona)* debería ser única y **se repite en 887 combinaciones**:

| era | llaves repetidas | recibos afectados |
|---|---:|---:|
| 2012 | 567 | **1,699 — el 42 % del año** |
| 2015 | 161 | 322 |
| 2011 | 90 | 180 |
| las 241 sin fecha | 41 | 230 |
| 2019 · 2020 · 2021 · 2023 | 28 en total | 56 |
| ⭐ **2016 · 2017 · 2018 · 2022 · 2024 · 2025 · 2026** | **0** | **0** |

⭐ Y las 322 de 2015 son **exactamente las mismas** que se tocaron más de un año después: 2015 se
volvió a capturar en diciembre de 2016. → **Se conserva todo**, pero la serie que se cita sin nota
arranca en **2016**.

### 9.5 Las 241 filas sin fecha son recibos reales, no basura

Están **pagadas y finalizadas**, y su fecha se recupera de `FinalizadaFecha`. ⛔ Un
`WHERE FechaRealNomina IS NOT NULL` las tiraría en silencio, y lo que se llevaría no es poca cosa
(monto en el anexo). La tabla las conserva con una bandera que declara que la fecha **se recuperó**.

### 9.6 ⭐⭐ Tres cuartas partes de la serie YA tienen testigo en producción

`contpaqi_ods.v_nomina_pago_periodo` ya existe en prod: **287,994 filas, del 2016-12-31 al
2026-11-18**, todas con `curp_hash` y **semanales** (276,158 pagadas en viernes). Misma cadencia que
el Access.

| tramo de la serie del Access | recibos | |
|---|---:|---|
| 2011-02 → 2016-12, más las 241 sin fecha | **40,071 (25.2 %)** | existe **sólo** en el Access |
| 2017 → 2026 | **118,997 (74.8 %)** | tiene un **testigo independiente** en prod |

⚠️ **El testigo lo es de la PERSONA y la SEMANA, no del importe:** los universos no coinciden
(ContPAQi cubre más gente y más conceptos que la nómina operativa semanal). La relación entre los
dos importes ya está medida y es otra —el sistema viejo trabaja en **bruto** y el banco dispersa el
**neto** de ContPAQi—; eso es `[NE.0.3]`, no esto.

⛔ **Consecuencia de diseño (regla 2 — no copiar lo que ya existe):** el **puesto** no se guarda
aquí. El recibo del Access no lo trae —`Puesto` vacío en **158,887 de 159,068 (99.9 %)**— y
`v_nomina_pago_periodo` sí trae `position` y `department`. El puesto histórico se **lee de ahí**.

### 9.7 La forma de la tabla

Una fila por recibo, en `hr.*`:

- **llave**: el `ID` del sistema viejo (único en los 159,068), con su origen declarado
- **la semana**, con bandera de si la fecha se recuperó de `FinalizadaFecha` (§9.5)
- **la persona** (`Numero`, lleno en el 100 %) y el **centro tal como se escribió** (`Almacen` 100 %;
  `Sucursal` falta en 177 — 0.11 %), más el **sitio y el área** que resuelve
  [`centro.ts`](../../../libs/hr/src/lib/nomina/centro.ts) en columnas aparte: el texto original no
  se pisa, y cada mitad llega con su procedencia
- **el dinero en centavos enteros** y el **sobre al billete**, denominación por denominación
- ⭐ **el renglón original completo como `jsonb`**: son 105 columnas, 35 de ellas vacías en la
  muestra, y varias cambian de tipo entre tablas hermanas (`DiasATrabajar` es texto en una y número
  en la otra). Lo medido va tipado; **lo demás se guarda crudo**, para que nadie tenga que volver a
  un `.mdb` apagado por una columna que no previmos
- una tabla hermana con **la suma de control por semana** (recibos y totales): es lo que hace
  verificable el congelamiento

**Peso:** del orden de 300 MB en crudo. En una base de 54 GB cuya tabla más grande pasa de 5 GB, no
es un problema de espacio.

### 9.8 El gate y su prueba negativa

- **Gate:** las **819 semanas** cuadran, recibo por recibo y peso por peso, contra el Access vivo —
  **cero diferencias**— y las 118,997 del tramo 2017→2026 encuentran a su persona en
  `contpaqi_ods` por `curp_hash`, con el faltante **declarado**, no rellenado.
- **Prueba negativa** (regla 12): alterar la suma de control de una semana sobre una copia y
  verificar que el gate se pone **rojo**. Sin ese rojo visto, el gate es una intención.

### 9.9 Lo que falta decidir

| decisión | de quién |
|---|---|
| **cuándo** corre la única pasada — es una escritura pesada, va fuera de horario hábil (regla 9) | Edgar |
| si 2011-2015 entra con su nota o queda fuera de lo citable (§9.4) | Edgar |
| **quién puede leer la serie**: trae el sueldo de cada persona con su nombre, 16 años hacia atrás | Edgar / RH |
| qué pasa con el **resto del `.mdb`** al apagarlo: 43 tablas —compras, gastos, ventas diarias, conciliación—, de las que este frente toca 6 | Edgar |

⚠️ **NO MEDIDO:** si `0 T Colaboradores` guarda algo histórico que el recibo no traiga (hoy parece
sólo el estado actual de cada persona); si las 1,336 marcas de `ID` que faltan en la secuencia son
bajas del sistema viejo o nunca existieron; cuánto del resto del `.mdb` tiene dueño en la Suite.

---

## 10. `[NE.0.2]` Ya no está bloqueado: la superficie segura de ContPAQi existe y la API la lee

**Medido el 2026-11-23** en pg-prod (`system_identifier` verificado), al diseñar `[NE.0.7]`.

El item estaba anotado como **⚠️ bloqueado**, esperando a que alguien con `postgres` corriera el
script de grants. **Ya se corrió**, y nadie lo anotó:

| | |
|---|---|
| `contpaqi_ods.v_nomina_pago_periodo` | **287,994 filas**, 2016-12-31 → 2026-11-18, semanal |
| `contpaqi_ods.v_nomina_empleado` | 1,736 personas |
| lo que exponen | `curp_hash` y `rfc_hash` —**md5, nunca la CURP ni el RFC en claro**—, periodo, días pagados, percepciones, deducciones, neto, `department` y `position` |
| quién puede leerlas | **`app_runtime` (la API), `dev_ro` y las cuentas personales** |
| `contpaqi_nom` (el schema crudo) | **sigue cerrado**: ni la API ni los devs tienen `USAGE` |

⛔ **Cómo se midió, porque el método importa:** `information_schema.role_table_grants` **no dice
quién puede leer** — ahí sólo aparecía `dev_ro`, y de ahí salió una primera lectura equivocada. Lo
que responde la pregunta es **`has_table_privilege('app_runtime', …, 'SELECT')`**, que resuelve
herencia y `PUBLIC`. El control negativo lo confirma: la misma consulta sobre la tabla **cruda**
`contpaqi_nom.add_nomina` devuelve «permission denied for schema» — la consulta sí distingue, y el
candado del schema sensible sigue puesto.

⚠️ **Y lo aplicado no era el archivo del repo.** Al comparar la vista desplegada contra
[`ops/prod/grants/ne02_contpaqi_nom_lectura_minima.sql`](../../../ops/prod/grants/ne02_contpaqi_nom_lectura_minima.sql):

| | en el repo | en producción |
|---|---:|---:|
| columnas de `v_nomina_pago_periodo` | 7 | **14** |
| llave de empate en esa vista | **ninguna** | `curp_hash` |
| desglose del CFDI (percepciones, otros pagos, deducciones) | el archivo prometía **no** exponerlo | **sí se expone** |
| los dos `COMMENT ON VIEW` | sí | **no llegaron** |
| `v_nomina_empleado` | 8 columnas | **idéntica** |

Dos consecuencias, las dos medidas:

1. ⛔ **El archivo ya no se podía volver a correr**: `CREATE OR REPLACE VIEW` no puede quitarle
   columnas a una vista existente, así que la versión de 7 columnas habría fallado contra prod.
2. ⭐ **Quien lo aplicó lo mejoró**: le puso la llave que faltaba, y la puso **por CURP** —que es la
   correcta: por RFC empatan 0 de 229, por CURP 217 de 238— no por el `rfc` de ContPAQi, que no es
   el RFC.

→ El archivo quedó **reescrito para decir exactamente lo que corre en prod**, con el aviso de que el
desglose del CFDI sí se expone. Un archivo de ops que describe algo distinto de lo que hay es peor
que no tenerlo: el que lo lea va a creerle.

→ **Qué destraba:** `[NE.0.3]` (de dónde sale el importe que se dispersa por banco) se puede medir
**y además llevar a producto**, porque la vista la lee la propia API. Lo que sigue necesitando
autorización es cualquier columna **fuera** de esas dos vistas.

---

## 11. `[NE.0.12]` El cálculo en sombra — y por qué la tesis del frente cambió

> Medido el **2026-11-24**: 8 semanas de nómina (25-sep a 13-nov), el Access vivo en sólo lectura y
> `pg-prod` en sólo lectura (`system_identifier` verificado). 2,222 recibos de 9 semanas, 38,527
> checadas de 353 personas, y la lógica de producción corrida tal cual sobre esos datos.
> ⛔ **Las cifras de dinero de esta sección viven en el anexo privado.** Acá van coberturas,
> porcentajes y separaciones, que es lo que hace auditable el avance.

### 11.0 ⭐⭐ La tesis que traía este frente era equivocada

Veníamos de «la Suite tendrá que calcular la nómina contra `/rh/asistencia`, y para eso hay que
cargar los horarios de toda la gente». **Las dos mitades resultaron falsas:**

1. **La Suite ya calcula.** `libs/hr/src/lib/attendance/logic/horario-deducido.ts` es lógica pura y
   completa: deduce el horario de cada quien desde sus propias checadas, distingue fijo de
   rotativo, resuelve el día de descanso, y mide el retardo con una bolsa semanal de tolerancia.
2. **No hay que cargar horarios.** La deducción los saca sola, y **mejor que a mano**.

Lo que falta no es dato, ni cálculo, ni pantalla: es **el acto de cerrar la semana** (§11.6).

### 11.1 El control que decidió todo: la deducción contra los horarios que RH sí cargó

`hr.person_schedules` tiene horario cargado a mano para **33** de las personas con checadas. Correr
`deducirHorario()` sobre esas mismas 33, a ciegas:

| | |
|---|---:|
| horarios reproducidos **exactos** (error 0 min) | **33 / 33** |
| mediana del error · peor error · sesgo | **0 · 0 · 0 min** |
| tipo que deduce | 31 fijo · 2 rotativo |
| personas con horario deducible, en total | **270 de 353** |

⭐ Un estimador propio, escrito antes de encontrar el módulo, llegaba a 27/33 exactos y 33/33 dentro
de 15 min. **El de producción gana.** Queda retirado: era un primitivo inventado (ADR-056).

### 11.2 La estructura del recibo, cerrada

La identidad cuadra en **los 2,222 recibos, peor diferencia 0.00**:

```
    PagoBanco + EfectivoAPagar  =  SueldoARecibir + TotalExtras
```

- `Despensa`, `Puntualidad`, `Asistencia` son **booleanos**; el monto vive en `…Total`. Contar la
  bandera da «todos cobran todo» y es falso de origen.
- Puntualidad y asistencia valen **exactamente 10 % del sueldo del propio recibo**, en los 2,020
  recibos con sueldo. **El 20 % del sueldo está condicionado en el papel.**
- La semana del recibo del viernes F es **sáb(F−6) … vie(F)**, probado contra el reloj sobre las 23
  personas con recibos parciales: **97.3 %** de acierto, contra 85.7 % de «pago vencido».
- Columnas muertas, para no confundirse: `HorasTrabajadas` = 0 en los 2,222 · `DiasATrabajar` sólo
  en 7.8 % · `SueldoBonus`, `Pagare`, `Alimentacion`, `Hospedaje`, `DescontarTotal` = 0 en todos.

### 11.3 La puntualidad SÍ se castiga; la asistencia NUNCA

El bono no se quita bajando el 10 %: se quita con un `CantidadDeMenos` cuyo **motivo está escrito a
mano**, y dice `PUNTUALIDAD`. **52 veces en 9 semanas, 26 personas.**

⛔ **Ningún motivo de descuento menciona una falta** — ni «falta», ni «inasistencia», ni «ausencia»
— en los 2,222 recibos. El bono de asistencia se paga íntegro siempre. **Es sueldo con otro
nombre, y condicionarlo es decisión de Dirección, no una mejora técnica.**

### 11.4 ⛔⛔ El primer resultado era falso y lo tumbó su control negativo

Un primer cálculo propio dio un número grande de «bono en riesgo». El control negativo lo mató:

| el reloj ve falta o retardo en… | |
|---|---:|
| las persona-semana que RH **castigó** | 60.6 % |
| las que RH **no** castigó | 62.1 % |
| **separación** | **−1.5 pp** |

Cero poder discriminante: ese instrumento no separaba a nadie. **El número se retiró.** Ver
`feedback_amount_match_needs_placebo_control` — un cruce sin su placebo no significa nada.

Dos defectos propios aparecieron al auditarlo, y los dos valen como trampa documentada:

- ⛔ **`hr.attendance_days` está granulada por dispositivo, no por persona.** La misma gente checa
  en varios relojes: 1,203 de 10,199 pares (persona, fecha) venían duplicados, y `first_punch_at`
  de una fila cualquiera es la entrada *en ese reloj*. Con el duplicado, el 100 % de los días salía
  «tarde» con mediana +159 min; agregando por persona, la mediana cae a **0 min**.
- ⛔ **`check_ins`/`check_outs` valen 0 en el 100 % de las filas** porque `attendance_logs.punch_type`
  viene NULL en las 38,527 checadas: el reloj no marca entrada vs salida. Un filtro sobre esas
  columnas devuelve **cero siempre** — parece un hecho y es un defecto de columna.

### 11.5 ⭐⭐ La lógica de producción SÍ reproduce el juicio de RH

Mismo cruce, con `analizarPersona()` de producción, sobre 1,066 persona-semana comparables:

| señal del sistema | castigados por RH | no castigados | separación |
|---|---:|---:|---:|
| ≥ 1 retardo | **100.0 %** | 40.9 % | **+59.1 pp** |
| ≥ 2 retardos | 90.9 % | 23.0 % | **+67.9 pp** |
| ≥ 3 retardos | 69.7 % | 15.1 % | +54.6 pp |
| ≥ 1 falta | ~~0 %~~ **12.1 %** | ~~0 %~~ **12.5 %** | **−0.4 pp** |

⭐ **Los 33 castigos caen dentro, sin una sola excepción**: el sistema nunca ve limpio a alguien a
quien RH castigó.

⛔ **La fila de faltas está corregida (ver §11.13):** el «0 % en los dos lados» que decía antes era un
**defecto mío**, no un hecho — le pasaba a la lógica sólo los días **con** checada, y sin los días
vacíos nunca hay faltas ni descansos. Con los días completos **sí hay faltas**, pero la conclusión
no cambia y ahora está bien medida: **la falta no separa nada (−0.4 pp)**. RH castiga por **retardo**,
no por faltar.

⚠️ **La regla se aplica 1 de cada 8 veces.** Las persona-semana que cumplen «≥2 retardos» son 268;
RH castigó 33. Eso es un problema de **equidad**, no de dinero.

⚠️ Alinear la bolsa semanal a la semana de pago (sábado) da **peor** (90.9 % contra 100 %): la
convención interna de **jueves→miércoles** se queda hasta que alguien decida lo contrario.

### 11.6 ⛔⛔ El cuello: `hr.attendance_closures` tiene CERO filas, desde siempre

`attendance_rules.config.soloDiasCerrados` está en `true`: **sin cierre, ninguna regla dispara**. Y
nadie ha cerrado una sola semana desde que existe la tabla.

**Nada se lo impide** — se revisaron las tres condiciones del endpoint, una por una:

| condición que bloquea el cierre | estado medido |
|---|---|
| incidencias en `capturada` sin calificar (no se puede saltar) | **0** — las 305 están calificadas |
| gente sin identificar que checó esa semana (409, forzable con motivo) | 22 códigos en 56 días = **0.8 %** de las checadas |
| la semana debe haber terminado | se cumple |

La pantalla **sí se usa**: 15 personas distintas en 60 días, entre ellas RH, Contabilidad y
Dirección; `closures` se consultó decenas de veces en la última semana. Entran, califican
incidencias con disciplina, y no dan el último paso.

⚠️ **Dos cosas sí están mal y son baratas de arreglar:**

- `HR_PERIOD_CLOSE` lo tienen **2 personas activas** para 9 sucursales. El rol
  `reclutamiento_asistencia` tiene el permiso y **cero** usuarios. → **regla 20**.
- El cierre corre **jueves→miércoles** y el recibo paga **sáb→vie**: no son la misma semana. Para
  que la prenómina alimente al recibo tienen que serlo, o hay que declarar el desfase.

### 11.7 El puente prenómina → recibo

La foto del cierre ya trae lo que el recibo captura a mano: `horasTrabajadas`, `faltas`,
`faltasJustificadas`, `retardoRealMin`, `horasExtraGanadasMin`, y —cumpliendo ADR-056— `usable`,
`bloqueadoPor` y `diasNoMedibles`.

| campo del recibo | hoy | cobertura del reloj |
|---|---|---:|
| `HorasTrabajadas` | **0 en los 2,222** | 52 % |
| `DiasATrabajar` | vacío en 92 % | 52 % |
| `HorasExtras` | a mano | 79 % |
| `CantidadDeMenos` motivo `PUNTUALIDAD` | a mano | 66 % |

⭐ **Control exacto de la unidad**: algunos recibos escriben el número de horas en el motivo
(«26 HORAS», «25 HRS»). Contra el reloj: **3 de 3 dentro de 10 %, 2 de 3 dentro de 5 %** — pero
**sólo si las horas se cuentan BRUTAS**, de la primera a la última marca, sin descontar comida.
Descontarla daba 5 h de menos por semana. ⚠️ **Muestra de 3**: alcanza para fijar la unidad, no
para dar el puente por probado.

### 11.8 Lo que NO se pudo medir — se declara, no se rellena

- **49 de 259** personas de la nómina no ligan con ningún usuario de la Suite (el puente sigue
  siendo el nombre escrito; ver §8). La gente **por horas** es justo la que menos liga.
- **83 de 353** personas no tienen horario deducible (checan una sola vez al día, o muy poco).
- El puente de horas está medido sobre **3 casos**.

⛔⛔ **Corregido el mismo día:** acá decía que «vacaciones, incapacidad y permiso no se registran en
ningún lado» y **es falso** — ver §11.12. Se registran, y en la Suite, no en el Access.

### 11.9 ⭐⭐ No hay nada que resolver: 78 de 88 semanas se cierran HOY

Simuladas en sólo lectura las **tres** condiciones del endpoint, para las 8 semanas de cierre
anteriores a la actual × los 11 sitios activos (medido 2026-11-24):

| | semanas-sitio |
|---|---:|
| **se cierran ya, sin tocar nada** | **78** |
| se cierran escribiendo el motivo (1 a 3 códigos sin identificar) | 10 |
| **bloqueadas de verdad** | **0** |

Las 10 que piden motivo son **casi todas la última semana**: gente recién enrolada que todavía no
se liga a un usuario. Resolver esos enrolamientos en `/rh/asistencia` —entre 1 y 3 por sitio—
deja las **88 en verde**.

⭐ **Esto cambia la forma de D3**: no hace falta preguntar «¿por qué no cierran?» en abstracto.
La pregunta es más corta y más útil: *acá están 78 semanas que se cierran con un clic — ¿qué hace
falta para cerrarlas?* Lo que se aprenda de esa respuesta es lo que de verdad falta.

### 11.10 Lo que falta decidir

| | decisión | de quién |
|---|---|---|
| **D1** | ¿La puntualidad se vuelve condicional **pareja**? Hoy la regla se aplica 1 de cada 8 veces | Dirección |
| **D2** | ¿La asistencia sigue siendo incondicional? (nunca se ha descontado) | Dirección |
| **D3** | **78 semanas-sitio se cierran hoy con un clic (§11.9): ¿qué hace falta para cerrarlas?** No hay obstáculo técnico | RH |
| **D4** | ¿El cierre se alinea a la semana de pago (sáb→vie) o el recibo al cierre (jue→mié)? | RH + Contabilidad |
| **D5** | ¿Se reparte `HR_PERIOD_CLOSE` a más gente, o se cierra centralizado? | RH |

### 11.11 Lo que sigue, en orden

1. **D3 antes que nada**: sin cierre, nada de lo demás cuenta. Es una pregunta, no código.
2. Repartir el permiso (D5) — **regla 20**.
3. Resolver el desfase de semana (D4) y recién entonces escribir el puente prenómina → recibo.
4. Registrar vacaciones / incapacidad / permiso: sin eso, toda ausencia justificada es una falta.
5. ⛔ **No** construir cálculo nuevo ni cargar horarios a mano.

### 11.12 ⛔⛔ Corrección: las ausencias SÍ se registran — y mi cálculo las ignoraba

§11.8 decía que vacaciones, incapacidad y permiso «no se registran en ningún lado». **Es falso en
las dos mitades**, y las dos importan:

- ⛔ **El Access NO las tiene.** `0 T Colaboradores Vaciones` devuelve **cero filas** para todo
  2026: esa tabla está muerta.
- ⭐⭐ **La Suite SÍ.** En la ventana medida, `hr.attendance_incidents` tiene **304 incidencias
  calificadas**, las 304 con su persona resuelta:

| tipo | incidencias | días |
|---|---:|---:|
| `horario_distinto` | 144 | 144 |
| `vacaciones` | 72 | 172 |
| `otros` | 25 | 97 |
| `horas_extra` | 24 | 25 |
| `descanso` | 23 | 24 |
| `permiso_con_goce` · `permiso_sin_goce` | 7 · 3 | 8 · 5 |
| `incapacidad` | 3 | 10 |
| `falta_injustificada` | **1** | 1 |

⭐ **En esto la Suite ya sabe MÁS que el Access**, y es el primer lugar del frente donde pasa. Y una
sola falta injustificada en dos meses, capturada por RH, concuerda con que el reloj no vea faltas.

**Mi corrida de §11.5 ignoró estas incidencias**, y eso **sobreestimaba el retardo**: los 144 días
con `horario_distinto` los juzgué contra el turno normal. Repetida como la hace la pantalla
—alimentando `horarioDelDia`, `laboralPorFecha` y los justificantes—:

| señal | sin incidencias (mal) | **con incidencias** |
|---|---:|---:|
| ≥1 retardo: castigados vs no | 100 % vs 40.9 % → +59.1 pp | **100 % vs 37.4 % → +62.6 pp** |
| ≥2 retardos: castigados vs no | 90.9 % vs 23.0 % → +67.9 pp | 87.9 % vs 21.4 % → +66.5 pp |
| persona-semana con ≥2 retardos | 268 | **250** (18 eran falsos) |

⭐ **La separación MEJORA y la sensibilidad se mantiene en 100 %.** Lo que RH captura a mano no es
burocracia: es el insumo que limpia el cálculo. Y refuerza §11.6 — el módulo se está operando con
disciplina; lo único que no se hace es cerrar.

→ **Baja el riesgo del frente:** el supuesto que estaba marcado como el más frágil no existe. Queda
uno menor y acotado: estas incidencias **sólo cubren a quien está enrolado en un reloj**, así que
para las 49 personas sin puente la ausencia justificada sigue sin verse.

### 11.13 El cruce de una semana real, y el tercer cero que era un defecto

#### ⛔ El defecto: sin los días vacíos no hay faltas

A `analizarPersona()` le estaba pasando **sólo los días con checada**. Los días sin marca no existían
para el cálculo, así que **nunca podía haber una falta ni un descanso**. De ahí el «0 % en los dos
lados» de §11.5. Pasándole el periodo completo —cada día entre la primera y la última checada de la
persona, con `marcas: []` donde no hubo—:

| | sin los días vacíos (mal) | **con el periodo completo** |
|---|---:|---:|
| persona-semana con ≥1 falta | 0 | **158** |
| ≥1 falta: castigados vs no castigados | 0 % vs 0 % | **12.1 % vs 12.5 % → −0.4 pp** |
| faltas que las incidencias justifican | — | **130 de 288 (45 %)** |

⭐ **La conclusión de §11.5 no cambia, y ahora está bien medida:** la falta **no separa nada**. Sí
hay faltas —158 persona-semana— y **ninguna tiene consecuencia en el recibo**. RH castiga por
**retardo**, no por faltar. El retardo sigue en **100 % vs 37.3 % (+62.7 pp)**.

⚠️ **Tercera vez en este frente que un cero perfecto resultó un defecto del instrumento** y no un
hecho del negocio (las otras dos, en §11.4). La regla práctica: **un cero redondo se audita antes de
publicarse**, siempre.

#### La prenómina de una semana real

Semana de nómina **sáb 07-nov → vie 13-nov**, la última completa, contra sus 254 recibos:

| | |
|---|---:|
| recibos de la semana | 254 |
| sin puente a un usuario de la Suite | 47 |
| con puente pero sin checadas esa semana | 55 |
| **con prenómina calculable** | **152 = 59.8 %** |

De esas 152: **147** tienen horario deducido (se les puede medir retardo), **114** con horario
marcado *confiable*, 114 fijos y 33 rotativos. La prenómina de la semana diría **648 días a tiempo ·
148 con retardo · 22 faltas · 167 descansos · 31 días con una sola marca** (a esos no se les puede
medir la jornada) y una mediana de **51.9 horas brutas** por persona.

Contra el recibo de esa misma semana: **38 personas con ≥2 retardos según el sistema**, y el recibo
le castigó la puntualidad a **8** — de las cuales 5 están entre esas 38. El **17 %** de los recibos
lleva algún ajuste a mano.

⛔ **El techo de hoy es el puente, no el cálculo**: 4 de cada 10 recibos no se pueden respaldar
porque la persona no liga con un usuario (47) o no checa (55). Por sucursal va de **88 %** (CEDIS) a
**13 %** (Logística) — las áreas cuya gente no usa reloj por su función quedan fuera, y eso **no es
una falla**: es que a esa gente no se le mide así.

#### Las 26 incidencias de tipo «otros» (el hueco que quedaba declarado)

Leídas una por una, **no son un cajón de sastre: son tipos que faltan o que no se usaron**:

| qué son | casos | ya existe su tipo |
|---|---:|---|
| **bajas** (una persona que dejó de trabajar) | 4 · **60 de los 97 días** | ⛔ no, y **no debería ser una incidencia de asistencia** |
| **comisión**: fue a otra sucursal, apoyo, capacitación, ruta | **9** | ⛔ **no existe — es el tipo que falta** |
| castigo / amonestación | 3 | sí (`amonestacion`) |
| permiso | 3 | sí (`permiso_con_goce` / `_sin_goce`) |
| descanso | 2 | sí (`descanso`) |
| falta injustificada | 1 | sí (`falta_injustificada`) |
| incapacidad y marca faltante | 2 | sí |

⭐ **Dos cosas concretas que arreglar:** un tipo **«comisión / trabajó en otra sede»** (9 de 26 casos,
y hoy se ven como ausencia), y sacar las **bajas** de aquí — una baja es un cambio de estado de la
persona, no una incidencia de un día.

⭐ **Y un control que salió redondo**, cruzando cada incidencia contra si la persona checó esos días:
`horario_distinto` **144 de 144 checó todos los días** (es un ajuste, no una ausencia) ·
`permiso_con_goce` 7/7, `permiso_sin_goce` 3/3 e `incapacidad` 3/3 **nunca checaron** ·
`vacaciones` 68 de 72. **Cada tipo se comporta como su nombre dice.**

⚠️ **NO MEDIDO:** `horas_extra` tiene **19 de 24** incidencias en días en que la persona **no checó**.
O se capturan con otra fecha, o son de gente que no usa reloj. Hay que entenderlo antes de usar
`horasExtraGanadasMin` para alimentar el recibo.

---

### 11.14 Los dos huecos que quedaban declarados

Al cerrar `[NE.0.12c]` quedaron dos cosas dichas como **NO MEDIDO**. Las dos se contestaron, y una
de ellas destapó un defecto de este mismo frente.

#### A. Qué son esas `horas_extra` sin checada — **contestado, y la primera respuesta era equivocada**

> ⛔⛔ **Corrección del 2026-11-24 (`[NE.0.14]`), el mismo día.** Este apartado afirmaba que
> `horas_extra` «carga dos cosas» y que las de ocho horas eran **un día trabajado mal etiquetado**.
> **Es falso.** `horas_extra` no significa «ganó horas extra»: es **«Uso de horas extra»** (código
> `HE`) — la persona **gasta** horas que tenía a favor en su banco
> ([`incidencias.ts`](../../../libs/hr/src/lib/attendance/logic/incidencias.ts)). Lo que se **gana**
> no sale de esta casilla: se **deduce del reloj**, quedándose después de la hora de salida, en
> bloques de 30 min ([`banco-horas-extra.ts`](../../../libs/hr/src/lib/attendance/logic/banco-horas-extra.ts)).
> Por eso `horasExtraGanadasMin` **nunca se alimentó de acá**, y la consecuencia que se escribió
> —«no puede alimentar el recibo»— se cae junto con su premisa.
>
> ⭐ El código ya lo decía, y no se leyó: *«El uso sale de las incidencias, no de los días armados:
> quien usó horas un día que no checó también las gastó.»*
>
> **Los hechos medidos no cambian; cambia lo que significan — y confirman el diseño en vez de
> contradecirlo.** Las dos tablas de abajo quedan como se midieron.

La pregunta era: `horas_extra` tenía 19 de 24 incidencias en días sin checada. Tres hipótesis se
podían separar con datos, y se separaron (los 25 días del rango, con control negativo sobre **todos**
los demás tipos):

| hipótesis | qué predecía | medido |
|---|---|---:|
| H1 la fecha es la de **captura**, no la del día trabajado | `created_at` ≈ `date_from` | **1 de 25** |
| H2 es gente **sin reloj** | 0 checadas en todo el periodo | **0 de 25** |
| ⭐ H3 **checó la semana, pero ese día no** | checadas alrededor, ninguna ese día | **20 de 25** |

Nadie de estos 25 días es de alguien que no checa: **los 25 tienen checadas en la ventana de ±6 días**
(entre 116 y 264 checadas cada persona en el periodo). Son empleados presentes, de los que falta
**un día**.

⭐ **Y el tamaño parte la tabla en dos, sin una sola excepción:**

| minutos de la incidencia | días | checó ese día |
|---|---:|---:|
| **≥ 300 min** (5 h o más: una **jornada**) | 12 | **0 — ninguno** |
| ≤ 180 min | 13 | 5 |

Los valores que existen son 30 · 120 · 180 · 300 · 330 · 480 · 510, todos múltiplos del bloque de
30 min con que se acredita el banco.

⭐ **Leído con la regla de dominio en la mano, el corte se explica solo y es el esperado: quien
gasta una jornada entera de su saldo se toma el día —y por eso no checa—; quien gasta un rato llega
tarde o se va temprano —y por eso sí checa—.** El corte en 300 minutos no es un defecto de captura:
es la diferencia entre tomarse el día y tomarse un rato.

**Lo que sí quedó en pie, y es real** (medido en prod, sólo lectura, 2026-11-24):

| hallazgo | medido |
|---|---|
| el universo | 25 usos de 12 personas, del 24-sep —el día en que arranca el banco— al 2-nov |
| ⛔ **ninguno lleva motivo ni quién autorizó** | **0 de 25**. El formulario no los pedía para este tipo, mientras que `horario_distinto` y `visita_fuera` **sí exigen los dos**. Un movimiento que baja un saldo se capturaba sin decir por qué ni con permiso de quién. → **corregido en `[NE.0.15]`**: desde ahora los pide, con la pregunta que le cabe («Por qué usó sus horas extra») |
| ⛔ **el pago de horas extra nunca se usó** | **0 registros** desde que existe el tipo (`[RH.6.7]`, 6-nov) |

⚠️ **NO MEDIDO, y es la única pregunta que queda viva:** si alguien **gastó más de lo que tenía**.
Es lo único que distingue un uso legítimo de usar la casilla para tapar un día. No hace falta
arqueología: el banco ya se muestra por persona con su saldo en `/rh/asistencia` — **si alguno de
esos 12 aparece en negativo, hay que mirarlo**. Es una pregunta para RH con instrumento, no un
hallazgo.

⭐⭐ **La lección vale más que el hallazgo: el nombre de una columna no es su significado.** La
medición estaba bien —25 filas, con control negativo sobre todos los demás tipos—; lo que estaba mal
fue **interpretarla antes de leer la regla de dominio**, que vivía a dos archivos de distancia. Una
casilla con valores de dos órdenes de magnitud *puede* estar cargando dos conceptos, o puede ser
exactamente lo que dice su etiqueta.

#### B. Por qué el puente es un empate por nombre — **contestado, y es un defecto nuestro**

El techo de §11.13 era el puente: 59.8 % de los recibos respaldables, porque la única forma de ligar
a una persona entre el sistema de nómina y la Suite es **el nombre escrito**. La pregunta era si
existe una llave dura. Se buscaron las tres candidatas:

| candidata | resultado |
|---|---|
| el número del **reloj** (`device_user_id`) | ⛔ no. De 385 números de reloj, 7 coinciden con un número de nómina — y el control negativo dice que **al azar acertaría el 6.5 %**: 7 de 385 es **1.8 %, por debajo del azar**. Sobre los ya puenteados por nombre: **0 de 210** coinciden |
| `person_code` del reloj | ⛔ no: 38 valores distintos, **0** coinciden |
| **CURP** (la llave que sí funcionó contra ContPAQi) | el padrón de nómina la trae; ⛔ **la Suite no guarda CURP en ningún lado** (`hr.*` ni `identity.*`) |

⭐ Así que el empate por nombre no es pereza: **hoy es lo único que hay**, y liga **210 de 259
(81.1 %)** del padrón de nómina. Por eso `matched_by` existe.

⛔ **Pero `hr.person_aliases` —la tabla que creamos ayer en `[NE.0.4]` justo para registrar esto— no
puede recibir ni una sola fila.** Su `employee_id` es NOT NULL contra `hr.employees`, y
`hr.employees` tiene **0 filas y `n_tup_ins = 0`: cero inserciones en toda su vida** (existe desde
el 2026-08-17). Su único camino de carga es `database/importers/checadores/link-employees.js`, **un
importer** — lo que la regla 1 prohíbe. No está esperando turno: no se va a llenar nunca.

⭐ **El padrón sí existe, en otro lado.** `[RH.1.4]` ✅ (aplicada en prod el 11-nov) cargó **1,038
personas a `identity.users`** y sus **1,087 fichas de plaza a `hr.person_site_profiles`**. El padrón
de personas de esta suite es `identity.users`, y la tabla `hr.employees` quedó vestigial.

⚠️ **El cero está AUDITADO, no supuesto** (la regla de §11.13, aplicada a sí misma): leyendo con un
rol **sin `bypassrls`**, las tablas vecinas del mismo schema y con la misma RLS forzada sí se
cuentan —`hr.device_enrollments` 2,180 · `hr.person_site_profiles` 1,087 · `identity.users` 1,267—,
y `n_tup_ins` lo cuenta el planificador, no la política: no hay filas escondidas detrás de un RLS.

→ **Corrección: migración `20261124120236_ne013_alias_apunta_al_padron_que_existe.js`.** La columna
pasa a `user_id` y el FK va por **`(tenant_id, user_id)`** contra `identity.users` —el único
compuesto existe, y así un alias no puede nombrar a alguien de otro tenant—. ⛔ `hr.employees`
**no se borra** (regla 5): retirarla es una decisión aparte. Lo demás de la tabla queda intacto.

⭐ **Medida contra un Postgres de verdad** (2026-11-24): `database/tests/test-newdb-ne013-alias-user-id.js`,
**28 ✔ · 0 ✖** en **PostgreSQL 18.4**; prod corre **18.6** (`system_identifier` verificado), misma
versión mayor. El ensayo aplica primero la migración de ayer, después ésta, y comprueba:

| qué | cómo |
|---|---|
| las posconditions | leídas **del catálogo** (`pg_constraint`, `pg_indexes`, `pg_policy`, `has_table_privilege`), no del texto de `pg_get_constraintdef` |
| que lo demás **no** se tocó | los 4 CHECKs, el único por `(system, external_code)`, la RLS forzada, la política de tenant y los permisos de `app_runtime` |
| ⭐ la negativa que el ensayo en seco **no podía dar** | un alias que nombra a una persona de **otro tenant** es rechazado (`23503`) |
| las otras negativas | un empate por nombre sin nota es rechazado (`23514`); `up` y `down` **paran** si la tabla trae filas; el guardia de destino **se niega** si lo apuntan a algo que parece prod |

⚠️ **Dos cosas que el rojo enseñó, y las dos eran el instrumento, no la migración:** la primera
versión comparaba el **texto** del constraint, que omite el esquema cuando la tabla está en el
`search_path` —habría dicho lo mismo apuntando a otra tabla llamada `users`—; la segunda comparaba
un arreglo que Postgres devuelve como texto crudo. *Todo instrumento arranca con un control cuya
respuesta ya se conoce*, y acá el control positivo fue el que avisó.

⛔ **El `npm run dev:up` de esta máquina no sirve**: Docker no arranca porque WSL2 no puede
(`HCS_E_HYPERV_NOT_INSTALLED` — la virtualización está apagada, y encenderla pide BIOS y reinicio).
Y aunque arrancara, su Postgres pide el puerto **5432, ocupado por el PostgreSQL 18 instalado en la
laptop**. El ensayo se hizo con un clúster desechable levantado con `initdb`/`pg_ctl` en otro
puerto: receta en el encabezado del test, 20 segundos y sin Docker.

⛔ **Una trampa de esa receta, pisada acá:** el scratchpad es por sesión, **el puerto no**. La
primera corrida eligió un puerto que ya tenía el clúster desechable de **otra sesión de Claude en
esta misma máquina**; `pg_ctl` falló *y* `psql` conectó igual, así que el ensayo corrió —verde— en
una base ajena. Se repitió sobre un clúster propio, confirmando antes que
`current_setting('data_directory')` cayera en esta sesión. **Si `pg_ctl` no arranca pero `psql`
contesta en ese puerto, el que contesta es de otro.**

**Falta** aplicarla en prod (una por una, `apply-one-migration-prod.js`), después de empujar.

#### Lo que esto cambia en el frente

El techo de 59.8 % **no se mueve con esta migración**: el puente sigue siendo por nombre, porque no
hay llave dura que comprar. Lo que cambia es que ese empate **se va a poder registrar y auditar** en
vez de vivir en un script de una sesión — que era el punto entero de `[NE.0.4]`.

---

### 11.15 `[NE.0.16]` Llenar la tabla de alias: por qué no se pudo desde acá, y la fuente que sí sirve

Autorizado por Edgar el 2026-11-24. **No se escribió nada en producción**, y el motivo no es un
permiso que falte: es que el camino estaba mal planteado.

#### El puente medido de nuevo, y una corrección de instrumento

Volvió a medirse el empate entre el padrón de nómina del `.mdb` y `identity.users`, con control
negativo. ⛔ **La primera corrida dio 39 %** porque filtró el padrón de la Suite por `activo = true`.
Eso está mal: de los 1,246 usuarios internos, **263 están `active`, 435 están `invited`** —cargados
por `[RH.1.4]`, nunca entraron al sistema, y cobran igual— y 548 son bajas. **«Activo» dejaba fuera a
dos tercios de la gente viva.** Con la población correcta:

| nivel | criterio | de 259 que cobran |
|---|---|---:|
| 1 | nombre exacto, un solo vigente | 126 · 48.6 % |
| 2 | mismos nombres en otro orden | 75 · 29.0 % |
| **ligables** | **los dos son el MISMO nombre** | **201 · 77.6 %** |
| 3 | apellidos + primer nombre | 2 — ⛔ **no se inserta: es un juicio, va a la cola humana** |
| — | ambiguos (1:N no es empate) | 1 |
| — | sin ningún candidato | 55 |

Controles: la suma cierra el universo (259 ✔) y **60 nombres deformados a propósito empatan 0 veces**.

⭐ **Y un candado encontró un defecto del padrón de nómina:** dos códigos distintos caen en la misma
persona de la Suite. No es un error del empate — **el `.mdb` tiene a esa persona dada de alta dos
veces**, con la misma CURP, el mismo RFC y el mismo número de seguro social (una de las dos filas
trae además la CURP partida por un salto de línea). Dos códigos para una persona **sí** es lo que una
tabla de alias debe registrar; lo que no puede pasar es unir a **dos personas distintas** bajo un
usuario, y de eso hay **cero**. ⚠️ Si la nómina paga los dos códigos, es pregunta de dinero para RH.

#### ⛔ Por qué no se escribió

1. **El rol con el que se lee producción no puede escribir esa tabla** —y está bien que no pueda—:
   `hr.person_aliases` concede `INSERT` sólo a `app_runtime` (medido con `has_table_privilege`).
2. ⛔⛔ **El padrón de nómina vive en un archivo fuera de la base.** Meterlo a una migración sacaría
   los nombres de ~259 personas reales a un **repositorio público**, y cargarlo por script sería un
   importer (regla 1). **No hay forma correcta de llenar la tabla desde una laptop.**
3. ⭐ Y la consecuencia de fondo: `hr.person_aliases` **sigue sin tener quién la escriba**. Arreglar
   su FK (`[NE.0.13]`) la volvió *llenable*; no le dio un *llenador*. Ningún `.ts` de `libs/` ni de
   `apps/` la toca todavía.

#### ⭐ La fuente que sí sirve: ya está DENTRO de la base

`contpaqi_ods.v_nomina_empleado` (1,736 empleados: `employee_code`, `full_name`, `status`,
`hired_at`, `terminated_at`, `payment_form`, `rfc_hash`) y `contpaqi_ods.v_nomina_pago_periodo`
(287,994 pagos) **las lee `app_runtime`**. Entonces el puente lo puede calcular **el servidor**, sin
archivo, sin importer y sin sacar un solo nombre al repo.

Medido hoy, con el universo tomado **de quién cobró** —no del campo `status`, que de 248 personas
pagadas marca 32 como baja y 34 como «R» (`[NE.0.10]`: «activo» en un padrón no significa nada)—:

| | |
|---|---:|
| universo: cobró en los últimos 90 días (último pago, 2026-11-20) | **248** |
| nombre exacto | 83 · 33.5 % |
| mismos nombres, otro orden | 117 · 47.2 % |
| **ligables** | **200 · 80.6 %** |
| ambiguos | 2 |
| sólo coincide con una baja de la Suite | 10 |
| sin candidato | 36 |

Controles: la suma cierra (248 ✔), **cero** usuarios con más de un código, y **80 nombres deformados
empatan 0 veces**.

⭐ **Cubre mejor que el archivo (80.6 % contra 77.6 %), está fresca —el último pago es de hace cuatro
días— y es la única de las dos que se puede construir bien.**

#### Lo que hace falta decidir antes de construirlo

| | decisión | de quién |
|---|---|---|
| **D6** | ¿El alias se registra contra **ContPAQi** (`system='contpaqi'`, lo único construible hoy) o contra el padrón del `.mdb` (`system='nomina'`, que es el que trae el **efectivo** y el sobre)? No son el mismo sistema, y el frente NE necesita el segundo para el billete | Edgar |
| **D7** | Si hace falta el del `.mdb`: el archivo tiene que **entrar a la base** por una vía que no sea un importer ni el repo público. Es la misma pregunta que `[NE.0.7]` para la serie histórica | Edgar |

⚠️ **NO MEDIDO:** cuántas de las 200 personas ligables por ContPAQi son las mismas 201 del `.mdb`
(se puede cruzar, no se hizo); si los 36 sin candidato son gente que la Suite no tiene o nombres
escritos distinto.

---

### 11.16 `[NE.0.17]` El empate deja de ser un script: un primitivo para las DOS fuentes

Edgar contestó **D6: ambos** — el alias se registra contra ContPAQi **y** contra el padrón del
`.mdb`. Son dos sistemas distintos, pero **el empate es el mismo**, así que no se escribe dos veces:
vive en [`libs/hr/src/lib/nomina/puente-padrones.ts`](../../../libs/hr/src/lib/nomina/puente-padrones.ts)
(ADR-056: un primitivo inventado en una fase vive en `libs/`, no en el script de una sesión).

Lógica **pura** —no toca base ni red—, con las cuatro reglas que las mediciones obligaron, cada una
con su cifra en el encabezado del archivo:

| regla | por qué |
|---|---|
| **1 · «Activo» no es la población viva** | de 1,246 internos, 263 `active` y **435 `invited`** que nunca entraron y cobran igual. *Filtrar por «activo» hundió el empate de 77.6 % a 39 %, y el error no se veía: daba un número plausible* |
| **2 · Un 1:N no es un empate** | salvo que **uno solo** esté vigente (los otros son registros viejos sin dar de baja). Dejó la ambigüedad en 1 de 259 |
| **3 · El nivel 3 es un JUICIO, no un empate** | coincidir sólo en apellidos + primer nombre **no liga**: sale como rechazo para que lo resuelva una persona (`[NE.0.5]`) |
| **4 · Dos códigos para UNA persona sí; dos PERSONAS bajo un usuario, nunca** | se distinguen por la llave dura (CURP · RFC · NSS), no por el nombre |

⭐ Y una decisión que estaba implícita y ahora está escrita: **la `Ñ` se pliega a `N`**, igual que
los acentos, porque los dos padrones escriben el mismo apellido de las dos formas. La prueba lo
fija, para que nadie lo «corrija» y pierda empates reales.

**Todo el universo queda clasificado**: `ligados + rechazados === universo`, y el resumen trae
`cierra` para que se note si alguna vez deja de cumplirse (ADR-056: lo que no liga se declara con
su motivo, no se pierde).

#### Cómo se probó

**11 pruebas** (`puente-padrones.spec.ts`), con las negativas que importan: ⭐ **nombres deformados
a propósito no ligan con nadie** —el mismo control negativo que se corrió contra prod—; `invited`
liga y una baja **no**, pero tampoco se confunde con «no existe»; dos tocayos sin llave común **no
ligan ninguno**; y sin llave dura **no se presume** que dos filas sean la misma persona (si los
rellenos `-`/vacío/`0` empataran, todos serían la misma persona).

⭐⭐ **Y el cruce que de verdad lo valida: el primitivo contra los datos REALES de prod reproduce,
exactamente, lo que había medido el script de sesión** — en las dos fuentes:

| | universo | ligados | nivel 1 | nivel 2 | duplicados en el origen |
|---|---:|---:|---:|---:|---:|
| padrón del `.mdb` | 259 | **201** | 126 | 75 | 1 |
| ContPAQi | 248 | **200** | 83 | 117 | 0 |

Dos implementaciones, el mismo resultado. Toda la librería `hr` queda en **633 ✔** y el typecheck
de la API en verde.

#### Lo que falta para que haya filas en la tabla

El primitivo decide; **todavía no hay quién escriba**. Falta la capa de arriba:

1. **C2 · el servicio** que alimenta el primitivo desde `contpaqi_ods` y escribe `hr.person_aliases`
   corriendo **como la aplicación** (`app_runtime` es el único con `INSERT`), con su permiso y su
   prueba contra base real.
2. **La fuente del `.mdb`** sigue sin camino: el archivo está fuera de la base y no puede entrar ni
   por el repo (público) ni por un importer (regla 1). **D7 sigue abierta**, y es la misma pregunta
   que `[NE.0.7]` para la serie histórica.
3. Nada de esto llega a prod sin desplegar.

> ⭐⭐ **El mapa estructural del frente entero vive en su propio anexo:**
> [`FASE_RH_FRENTE_NE_ANEXO_ESTRUCTURA_2026-11-24.md`](FASE_RH_FRENTE_NE_ANEXO_ESTRUCTURA_2026-11-24.md).
> Qué hay en cada capa, en qué orden se construye, y por qué **la mudanza del Access va al final**
> (Edgar, 2026-11-24). Medido ese día: **6 primitivos de nómina y 0 llamadores**, 0 endpoints y
> 3 tablas del frente en 0 filas.
