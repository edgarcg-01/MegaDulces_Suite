# Fase TIB — Servidor tibio en la nube: si `md` cae, la suite sigue

> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO: si muere `md`, la suite vuelve a responder desde la nube en minutos y con minutos de dato perdido
MÉTRICA:  pérdida máxima de dato ante la muerte de `md` — HOY: hasta ~24 h (el WAL sube a R2 a la 01:30, medido 2026-12-10)
          → META: ≤ 5 min (archive_timeout) para 2026-12-11
          tiempo hasta que la suite responde sin `md` — HOY: días (no hay dónde restaurar) → META: ≤ 15 min, medido en simulacro
CAPA TOPE: C4
ÁREA:      Plataforma
DUEÑO:     Edgar (PM) · ejecuta Claude
ESTADO:    🔨
```

---

## 0. Ficha

| | |
|---|---|
| **Acto** | Si `md` cae, una persona corre un comando y la suite vuelve a responder desde la nube |
| **Quién** | Lo opera Sistemas o Claude con el aviso de «`md` no responde»; lo vive toda la suite (9 sucursales, oficinas, vendedores) |
| **Cuándo** | Sin evento con gente. Lo que toca `md` va de noche (ley 9) y fuera de la veda de cualquier inventario (ley 10) |
| **Tamaño** | **Grande**: escribe toda la base de prod en otro lado, cambia a dónde apunta la suite y la usan todos los papeles |
| **Datos** | El repositorio de pgBackRest de `md` (WAL 46–175 segmentos/h de 5–8 MB zst, medido 2026-12-10) y su copia cifrada en R2. `md` hoy: 8 hilos al 81 %, 17 GB; `pg-prod` solo, 4.7 núcleos y 9.7 GB (con la ingesta) |
| **Heredado** | `offsite-sync.sh` (copia de la 01:30), el pod `backup`, el ensayo 1 de restauración desde R2 (OPS.OFF.5: restaura, RTO ~45 min) y OPS.OFF.2, revertido por tumbar `pg-prod` |
| **Decisiones** | D1 servidor tibio que crece con el tráfico (Edgar, 2026-12-10) · D2 cambio **manual con aviso**, no automático: con dos equipos, uno automático puede dejar dos bases recibiendo datos (Edgar, «sí», 2026-12-10) · D3 proveedor **Railway** (cuenta Pro activa, sólo cobra lo usado y crece solo; ~$35–45 USD/mes sin IVA de uso extra; decidido por Claude y anunciado el 2026-12-10 tras «antes pagábamos Railway») · D4 credenciales de emergencia cifradas con la llave `age` de Edgar — **pendiente de Edgar** |
| **Rebanadas** | 1 · el WAL sube a R2 al momento ([OPS.OFF.9]) → 2 · réplica tibia en Railway aplicando el WAL de R2 → 3 · aviso «`md` no responde» → 4 · comando de emergencia + simulacro nocturno medido → 5 · regreso a `md` |
| **Pruebas** | Cada rebanada en ensayo antes de prod (ruta aparte en R2, copia en otra máquina). Simulacro con `md` apartado y la suite atendiendo desde Railway, de noche, con tiempo y pérdida medidos |
| **Firma de Edgar** | 2026-12-10 «sí, arranca con la rebanada 1» — firma la ficha (tibio, manual con aviso) y la rebanada 1. D4 pendiente |

## 1. Qué problema resuelve

Todo vive en `md`: un NVMe de 1 TB sin espejo ni UPS (se apagó en seco 3 veces). La copia en R2 protege el
dato pero no el servicio: no hay dónde restaurarla, y además el WAL del día sólo sube de noche.

## 2. Qué NO incluye

- La ingesta desde Kepler en la nube: en emergencia el dato de Kepler queda congelado en su último punto
  (la réplica lógica de las sucursales necesita VPN). Segunda fase si se pide.
- Camionetas que leen `kepler_consolidado` por `.249` y Caja General (pm2 en la laptop): no operan en la nube.

## 3. Las rebanadas

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| 1 | [OPS.OFF.9] El WAL sube a R2 por evento, desde el pod `backup`, sin tocar `pg-prod` | 🧪 | `rclone cryptcheck` del repositorio local contra R2 (testigo: el archivo local) |
| 2 | Réplica tibia en Railway aplicando el WAL desde R2 | ⬜ | `pg_last_wal_replay_lsn` contra `pg_current_wal_lsn` de `md` |
| 3 | Aviso «`md` no responde» desde la nube | ⬜ | apagar el testigo a propósito y ver llegar el aviso |
| 4 | Comando de emergencia + simulacro nocturno | ⬜ | minutos hasta `/api/health` y una lectura real; segmentos perdidos |
| 5 | Regreso a `md` | ⬜ | conteo por tabla de lo escrito en la nube, igual en `md` |

## 5. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| D4 credenciales de emergencia | Edgar | ley 7: tocar credenciales pide autorización | su «sí» |
| Railway no tiene región en México | — | ~60–80 ms más de latencia | medido en el simulacro |

## 6. Definición de Terminado

- [ ] 1. Métricas remedidas, antes/después publicado
- [ ] 2. Cada rebanada verificada o declarada NO MEDIDA
- [ ] 3. Simulacro nocturno con tiempo y pérdida medidos
- [ ] 4. Toda compuerta nueva rota a propósito una vez
- [ ] 6. Tracker, log y estado de las fases al día
- [ ] 7. En prod, con el comando probado por quien lo va a correr
- [ ] 8. Ninguna advertencia abierta

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-10 | Ficha firmada; proveedor Railway. Ensayo 1 de OPS.OFF.9 halló un hueco (un segmento archivado durante la puesta al día no subía); arreglado vigilando antes de ponerse al día | Claude |
