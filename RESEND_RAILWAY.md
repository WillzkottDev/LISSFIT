# Resend en Railway

Esta versión puede enviar por Resend sin SMTP.

1. Revoca cualquier API key que se haya expuesto y crea una nueva key con permiso `sending_access`.
2. En Railway > Variables agrega:

```env
RESEND_API_KEY=re_TU_CLAVE_NUEVA
MAIL_FROM="Liss Fit Studio <onboarding@resend.dev>"
APP_URL=https://lissfit-production.up.railway.app
```

3. Guarda. Railway hará un redeploy.
4. En la app, ingresa como Maestro > Comunicaciones y usa el botón de prueba de correo.

Mientras no haya dominio propio verificado en Resend, `onboarding@resend.dev` sirve solo para enviar pruebas al correo dueño de la cuenta Resend.

Cuando tengan dominio, verifica `lissfit.cl` o un subdominio y reemplaza `MAIL_FROM`, por ejemplo:

```env
MAIL_FROM="Liss Fit Studio <reservas@lissfit.cl>"
```
