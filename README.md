# Liss Fit Studio · Demo SQL funcional

Aplicación web funcional para Liss Fit Studio, construida desde el mockup NoSQL, la PPT de requerimientos y el kick-off. Usa **Node.js + Express + SQLite**: la base es SQL real, queda almacenada en disco y mantiene usuarios, sesiones, reservas, créditos, documentos, beneficios, bloqueos y correos registrados.

> **No contiene WhatsApp.** Tal como se definió en el kick-off, al crear una reserva o agendarla desde perfil Maestro se genera un correo. Sin SMTP configurado, el correo se registra en la Bandeja de salida interna de la demo. Desde Administración > Correos también puedes generar pruebas de reserva y cancelación sin alterar reservas ni créditos.

## Qué ya funciona

- Login con correo y contraseña, mensajes de error, recordar sesión y recuperación de contraseña.
- Dos roles: **Alumno** y **Maestro**.
- Contraseñas hasheadas con bcrypt, política de 8 a 16 caracteres con letra, número y signo.
- Home de alumno: créditos, vigencia y próxima sesión.
- Home Maestro: alumnos, alertas de renovación, reservas de la semana y correos registrados.
- Agenda semanal de lunes a domingo con Training / Exclusive, cupos y valor en créditos.
- Reglas de reserva: semana habilitada el sábado anterior, créditos vigentes, saldo suficiente, cupo disponible y máximo una sesión por alumno por día.
- Cancelación de alumno hasta 12 horas antes, con devolución de créditos. Maestro puede cancelar administrativamente.
- Maestro: reserva para un alumno, revisa asistentes, modifica tipo/cupo/costo de una sesión, crea y ajusta plantillas de horarios de lunes a domingo, activa/desactiva horarios con un control visible y bloquea días o rangos horarios.
- Perfil editable, teléfono chileno con formato flexible (por ejemplo, `+56 9 1234 5678`) y foto JPG/PNG/WEBP.
- Subida y reemplazo de PDF de pauta nutricional e ISAK por alumno.
- Beneficios con carga y eliminación de imágenes.
- Outbox de correos, pruebas controladas de reserva/cancelación y SMTP opcional con logo integrado.
- Sesiones de navegación guardadas en SQLite, por lo que sobreviven a un reinicio del servidor mientras se conserve la carpeta `data`.

## Usuarios demo

| Rol | Correo | Contraseña |
|---|---|---|
| Alumno | `aaron@lissfit.cl` | `Aaron*123` |
| Maestro | `liss@lissfit.cl` | `Liss*1234` |
| Alumna con alerta de renovación | `pauli@lissfit.cl` | `Pauli*123` |

Los datos demo se generan automáticamente en el primer inicio. Incluyen créditos, reserva futura, PDFs de muestra y beneficios de ejemplo.

---

## Abrir la demo localmente

### 1. Requisitos

- **Node.js 22 o superior**.
- Navegador moderno: Chrome, Edge, Firefox o similar.

Comprueba que Node quedó instalado:

```bash
node --version
npm --version
```

### 2. Configurar el proyecto

Abre una consola dentro de esta carpeta y copia el archivo de entorno.

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env
npm install
npm start
```

**Windows CMD:**

```bat
copy .env.example .env
npm install
npm start
```

**macOS / Linux:**

```bash
cp .env.example .env
npm install
npm start
```

Luego abre:

```text
http://localhost:3000
```

La primera vez se crearán automáticamente:

- `data/lissfit.sqlite`: base de datos SQL.
- `data/uploads/`: fotos, PDFs y beneficios cargados.
- Datos de prueba, horarios y archivos demo.

> Node puede mostrar una advertencia de `node:sqlite` experimental. La demo puede funcionar igual: se utiliza SQLite incorporado en Node para evitar dependencias nativas y que la instalación sea más simple.

### 3. Reiniciar completamente los datos demo

1. Detén el servidor con `Ctrl + C`.
2. Borra `data/lissfit.sqlite` y el contenido de `data/uploads/`.
3. Ejecuta nuevamente `npm start`.

Esto recreará desde cero los usuarios, reservas y archivos de ejemplo.

---

## Correos reales por SMTP

La demo funciona sin correo externo: registra cada mensaje en **Administración > Correos**. Para enviar correos reales, edita `.env` y agrega los datos de tu proveedor SMTP:

```env
APP_URL=https://lissfit.cl
SMTP_HOST=tu-servidor-smtp
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=tu-usuario-smtp
SMTP_PASS=tu-clave-smtp
MAIL_FROM="Liss Fit Studio <reservas@lissfit.cl>"
```

Reinicia el servidor después de guardar. Se enviarán correos cuando:

- Un alumno reserva una sesión.
- El Maestro agenda una sesión para un alumno.
- Se cancela una sesión.
- El Maestro presiona **Enviar correo** en una alerta de renovación.
- Se solicita recuperación de contraseña.
- El Maestro genera una prueba controlada de reserva o cancelación desde **Administración > Correos**.

No se envían mensajes por WhatsApp ni existen automatizaciones de WhatsApp en este proyecto.

---

## Estructura relevante

```text
LissFit_SQL_Demo/
├── public/                    # Interfaz web (HTML, CSS, JavaScript y logo de correo)
├── data/                      # SQLite y archivos persistentes (se genera en el primer inicio)
├── seed_assets/               # PDFs de demostración
├── server.js                  # API, reglas de negocio y seguridad
├── database.js                # Esquema SQL, inicialización y datos semilla
├── email.js                   # SMTP y bandeja de salida demo
├── Dockerfile                 # Contenedor para hosting
├── docker-compose.yml         # Contenedor local
├── docker-compose.production.yml
├── Caddyfile                  # HTTPS automático en VPS
├── DEPLOY.md                  # Paso a paso para montar online
└── .env.example               # Variables de entorno
```

## Notas para pasar desde demo a producción

- SQLite es una BDD SQL válida y suficiente para un estudio pequeño en **una sola instancia** de la aplicación. No levantes varias réplicas del servidor usando el mismo archivo SQLite.
- Respalda regularmente la carpeta `data/`; contiene tanto la base de datos como documentos y fotos cargadas.
- Cambia `SESSION_SECRET` por una cadena larga y privada antes de publicar.
- Cambia las contraseñas demo o elimina los usuarios demo antes de usar el sistema con clientes reales.
- Para una operación futura con alto tráfico, varias instancias o más automatizaciones, se recomienda migrar la capa SQL a PostgreSQL. La lógica funcional ya está separada para facilitar esa evolución.
