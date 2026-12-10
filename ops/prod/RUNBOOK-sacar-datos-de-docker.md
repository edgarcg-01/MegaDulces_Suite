# Sacar los datos de prod de las carpetas de Docker (`[OPS.DOCK.1]`)

> **Para qué:** que la base de producción deje de vivir en una carpeta que administra Docker.
> Hoy un `docker volume prune -a` en `md` borraría la base de prod, pgvector y el registro de
> imágenes (147 GB), porque Docker no ve que k3s los usa. Este paso cierra ese riesgo y es el
> primero de tres para quitar Docker de `md` (`[OPS.DOCK.2]` k3s baja de GHCR · `[OPS.DOCK.3]`
> desinstalar Docker).
>
> **Quién:** Edgar en la terminal de Cockpit (los `sudo`) y una sesión en la laptop (`gh`,
> `kubectl` por ssh, verificación). **Cuánto:** ~20 min; cada base queda detenida ~2 min.
> **Cuándo:** **martes 2026-12-15, 19:30–21:30** — el respaldo corre de 22:00 a 01:00 y la
> ingesta de 02:10 a 02:25. Nunca con un evento en vivo (regla 23).

## Por qué es rápido y no arriesga datos

`/var/lib/docker/volumes` y `/home/superoot/datos` están en **el mismo sistema de archivos**
(medido 2026-12-09). Mover = **renombrar la carpeta**: no se copia ni un byte, conserva dueño y
permisos, y deshacerlo es renombrarla de vuelta.

| Despliegue (`prod`) | Volumen `datos` hoy | Destino |
|---|---|---|
| `pg-prod` y `backup` | `/var/lib/docker/volumes/prod_pg-prod-data/_data` | `/home/superoot/datos/pg-prod` |
| `pgvector-md` | `/var/lib/docker/volumes/pgvector-md-data/_data` | `/home/superoot/datos/pgvector-md` |
| `registry` | `/var/lib/docker/volumes/prod_registry-data/_data` | `/home/superoot/datos/registry` |

`garage` ya vive así (`/home/superoot/datos/garage`).

## ⛔ Lo que NO se hace

- **No empujar el cambio de manifiestos antes de mover los datos.** El vigía aplicaría la ruta
  nueva, el pod no encontraría la carpeta (`type: Directory`) y la base no arrancaría.
- **No cambiar a `type: DirectoryOrCreate`.** Crearía una carpeta vacía y Postgres arrancaría
  una base **nueva y vacía** encima.
- **No `docker volume rm`** de los volúmenes viejos: eso es de `[OPS.DOCK.3]`.

## 0 · Antes (laptop, 10 min antes)

```bash
curl -s http://192.168.0.222:30080/api/health                       # ok
ssh superoot@192.168.0.222 'pgrep -af auto-deploy.sh || echo "vigía en reposo"'
# testigos de identidad y tamaño, para comparar al final
ssh superoot@192.168.0.222 "sh ~/ops/prod/pgprod.sh -At -c \"SELECT system_identifier FROM pg_control_system()\"; sh ~/ops/prod/pgprod.sh -At -c \"SELECT pg_database_size(current_database())\""
ssh superoot@192.168.0.222 "kubectl -n prod exec deploy/pgvector-md -- psql -U postgres -Atc 'SELECT system_identifier FROM pg_control_system()'"
```

## 1 · Congelar el despliegue (laptop + Cockpit)

```bash
gh variable set SOLTAR_AUTOMATICO --body apagado          # laptop: nada nuevo sale a prod
sudo systemctl stop vigia-despliegue                       # Cockpit
```

## 2 · Detener lo que usa esas carpetas (Cockpit)

```bash
kubectl -n prod scale deploy backup pg-prod pgvector-md registry --replicas=0
kubectl -n prod wait --for=delete pod -l 'app in (backup,pg-prod,pgvector-md,registry)' --timeout=180s
kubectl -n prod get pods | grep -E 'backup|pg-prod|pgvector|registry' || echo "detenidos"
```

Las etiquetas `app=backup|pg-prod|pgvector-md|registry` se midieron el 2026-12-09.

## 3 · Mover (Cockpit)

```bash
sudo mv /var/lib/docker/volumes/prod_pg-prod-data/_data  /home/superoot/datos/pg-prod
sudo mv /var/lib/docker/volumes/pgvector-md-data/_data   /home/superoot/datos/pgvector-md
sudo mv /var/lib/docker/volumes/prod_registry-data/_data /home/superoot/datos/registry
sudo ls -ld /home/superoot/datos/pg-prod /home/superoot/datos/pgvector-md /home/superoot/datos/registry
sudo test -f /home/superoot/datos/pg-prod/PG_VERSION && echo "pg-prod OK"
```

## 4 · Apuntar k3s a la carpeta nueva (Cockpit)

```bash
for par in pg-prod:pg-prod backup:pg-prod pgvector-md:pgvector-md registry:registry; do
  d=${par%%:*}; dir=${par#*:}
  kubectl -n prod patch deploy "$d" --type strategic -p \
    "{\"spec\":{\"template\":{\"spec\":{\"volumes\":[{\"name\":\"datos\",\"hostPath\":{\"path\":\"/home/superoot/datos/$dir\",\"type\":\"Directory\"}}]}}}}"
done
kubectl -n prod scale deploy registry pgvector-md pg-prod --replicas=1
kubectl -n prod rollout status deploy/pg-prod --timeout=300s
kubectl -n prod scale deploy backup --replicas=1
```

## 5 · Verificar (laptop)

- `system_identifier` y tamaño de pg-prod **iguales** a los del paso 0; ídem `system_identifier`
  de pgvector-md.
- `/api/health` ok y una pantalla real carga datos.
- `curl -s http://127.0.0.1:5000/v2/_catalog` desde `md` lista las imágenes.
- `kubectl -n prod get pods` sin reinicios nuevos a los 5 min.

## 6 · Fijar el cambio en el repo y descongelar

1. Commit con las 4 rutas nuevas en `ops/k3s/51-pgvector-md`, `52-pg-prod`, `53-prod-backup` y
   `63-registry` (sólo la línea `hostPath` de `datos`). Esperar a que **selle**.
2. `sudo systemctl start vigia-despliegue` y `gh variable set SOLTAR_AUTOMATICO --body encendido`.
3. El despliegue aplica los manifiestos del commit: deben quedar **idénticos** a lo parchado, así
   que `pg-prod` **no** debe reiniciarse por esto. Comprobar con `kubectl -n prod get pods`.

## Volver atrás (si el paso 5 falla)

```bash
kubectl -n prod scale deploy backup pg-prod pgvector-md registry --replicas=0
sudo mv /home/superoot/datos/pg-prod     /var/lib/docker/volumes/prod_pg-prod-data/_data
sudo mv /home/superoot/datos/pgvector-md /var/lib/docker/volumes/pgvector-md-data/_data
sudo mv /home/superoot/datos/registry    /var/lib/docker/volumes/prod_registry-data/_data
# repetir el paso 4 con las rutas viejas, escalar a 1, y descongelar (paso 6.2) sin commit
```
