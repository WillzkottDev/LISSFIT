# Montar Liss Fit Studio online

La aplicación ya incluye un `Dockerfile`, `docker-compose.production.yml` y un `Caddyfile`. La ruta recomendada para esta versión SQLite es un **VPS con Docker**, porque permite conservar de forma clara y respaldable la carpeta `data/` que contiene la BDD SQL y todos los archivos cargados.

## Opción recomendada: VPS + Docker + dominio lissfit.cl

### Antes de partir

1. Contrata un VPS Linux (Ubuntu reciente es una buena base).
2. Apunta los registros DNS `A` de `lissfit.cl` y `www.lissfit.cl` a la IP pública del VPS.
3. Asegúrate de que los puertos **80** y **443** estén abiertos en el firewall/proveedor.
4. Instala Docker Engine y Docker Compose Plugin en el VPS.

### 1. Subir el proyecto al VPS

Puedes hacerlo desde un repositorio Git privado o copiando la carpeta por SFTP/SSH. Desde SSH, por ejemplo:

```bash
mkdir -p /opt/lissfit
cd /opt/lissfit
# Copia aquí todos los archivos de este proyecto.
```

No subas `node_modules`; Docker instalará las dependencias dentro de su imagen.

### 2. Crear configuración de producción

```bash
cp .env.production.example .env
nano .env
```

Completa como mínimo:

```env
SESSION_SECRET=una-clave-larga-y-unica-de-48-caracteres-o-mas
APP_URL=https://lissfit.cl
```

Completa también SMTP cuando tengas el correo corporativo listo. No publiques ese archivo `.env` en Git ni lo compartas por correo.

### 3. Construir e iniciar

```bash
docker compose -f docker-compose.production.yml up -d --build
```

Verifica:

```bash
docker compose -f docker-compose.production.yml ps
docker compose -f docker-compose.production.yml logs -f lissfit
```

Cuando el DNS ya esté propagado, abre:

```text
https://lissfit.cl
```

Caddy detecta el dominio, gestiona el certificado HTTPS y reenvía el tráfico al servidor Node interno.

### 4. Actualizar el sistema después de una mejora

1. Haz un respaldo de `data/`.
2. Sube los archivos nuevos.
3. Ejecuta:

```bash
docker compose -f docker-compose.production.yml up -d --build
```

La carpeta `./data:/app/data` se monta como volumen y no se reemplaza durante una actualización.

### 5. Respaldo indispensable

Todos los datos importantes están en `data/`:

- `data/lissfit.sqlite`
- `data/uploads/`

Ejemplo de respaldo manual desde el VPS:

```bash
cd /opt/lissfit
tar -czf lissfit-backup-$(date +%F).tar.gz data
```

Descarga ese archivo a una ubicación segura. Programa copias recurrentes antes de abrir la aplicación a clientes reales.

---

## Alternativa: plataforma administrada (Railway o Render)

También puedes desplegar el repositorio como servicio Node/Docker, pero debes configurar almacenamiento persistente:

1. Sube el proyecto a un repositorio Git privado.
2. Crea un servicio desde ese repositorio o usando el `Dockerfile`.
3. Define las variables de `.env.production.example` en el panel de la plataforma.
4. Adjunta un volumen persistente en la ruta:

```text
/app/data
```

5. Define `DATA_DIR=/app/data`.
6. Usa el comando de inicio:

```text
npm start
```

7. Asigna el dominio `lissfit.cl` y actualiza `APP_URL=https://lissfit.cl`.

**Importante:** no uses un filesystem temporal ni un plan sin disco persistente para SQLite; perderías la base de datos y las cargas al redeplegar. Mantén una sola instancia de esta aplicación mientras uses SQLite.

---

## Hostinger

Hostinger ofrece despliegue de aplicaciones Node.js administradas y también VPS/Docker. Para esta demo SQL, prioriza una de estas dos alternativas:

- **VPS + Docker:** recomendada, porque sabes exactamente dónde vive `data/`, puedes respaldarla y Caddy resuelve HTTPS.
- **Hosting Node administrado:** úsalo solo si el plan confirma almacenamiento persistente para `/app/data` y permite definir variables de entorno. Si no hay persistencia garantizada, usa el VPS o migra la BDD a PostgreSQL antes de publicar.

---

## Checklist antes de publicar

- [ ] Cambiar `SESSION_SECRET`.
- [ ] Cambiar/eliminar credenciales demo.
- [ ] Configurar SMTP y probar reserva, cancelación y recuperación de contraseña.
- [ ] Configurar `APP_URL=https://lissfit.cl`.
- [ ] Crear respaldo automático de `data/`.
- [ ] Probar carga/descarga de documentos desde una cuenta Alumno.
- [ ] Revisar dominio HTTPS y redirección correcta.
- [ ] Definir responsable de revisar la Bandeja de salida y renovaciones.
