# Esquema SQL de Liss Fit Studio

La BDD se crea automáticamente en `data/lissfit.sqlite` cuando se ejecuta la aplicación por primera vez.

| Tabla | Propósito |
|---|---|
| `users` | Alumnos y perfil Maestro, credenciales hasheadas, créditos, vigencia, teléfono y foto. |
| `sessions` | Sesiones web persistentes por cookie. |
| `session_templates` | Horarios recurrentes de lunes a domingo, tipo, cupo, costo y estado. |
| `class_slots` | Sesiones concretas por fecha, generadas desde las plantillas para las próximas semanas. |
| `bookings` | Reservas, cancelaciones, créditos utilizados y usuario que realizó la acción. |
| `booking_blocks` | Bloqueos por día completo o rango horario. |
| `documents` | Último PDF de pauta nutricional e ISAK por alumno, más su historial de reemplazos. |
| `benefits` | Beneficios y archivos de imagen publicados. |
| `password_reset_tokens` | Tokens de recuperación con vencimiento. |
| `email_outbox` | Correos enviados por SMTP o registrados en modo demo. |
| `audit_log` | Trazabilidad básica de acciones administrativas y reservas. |

## Reglas que resguarda la API

- No se almacenan contraseñas en texto plano.
- Una reserva activa por alumno y fecha.
- Los horarios pueden configurarse de lunes a domingo según la operación del estudio.
- No se permite reservar sin créditos vigentes, saldo suficiente, cupo disponible o fuera de la apertura semanal.
- El saldo disminuye junto con la reserva y se devuelve al cancelar dentro de la regla aplicable.
- Los documentos nuevos del mismo tipo se marcan como vigentes y reemplazan el archivo anterior visible para el alumno.
- No se permite bajar la capacidad de un cupo por debajo de las reservas activas.
