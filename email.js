const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

const LOGO_PATH = path.join(__dirname, 'public', 'assets', 'lissfit-studio-logo.png');
const LOGO_CID = 'lissfit-studio-logo';

function buildTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return null;

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: String(SMTP_SECURE).toLowerCase() === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASS }
  });
}

function logoAttachment() {
  if (!fs.existsSync(LOGO_PATH)) return [];
  return [{
    filename: 'lissfit-studio-logo.png',
    path: LOGO_PATH,
    cid: LOGO_CID,
    contentDisposition: 'inline'
  }];
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function formatDateNumeric(date) {
  if (!date) return '';
  const [year, month, day] = String(date).split('-');
  return `${day}-${month}-${year}`;
}

function formatDateLong(date) {
  if (!date) return '';
  return new Intl.DateTimeFormat('es-CL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(new Date(`${date}T00:00:00`));
}

function logoHtml() {
  const baseUrl = String(process.env.APP_URL || '').trim().replace(/\/$/, '');
  if (baseUrl) {
    const logoUrl = `${baseUrl}/assets/lissfit-studio-logo.png`;
    return `<img src="${escapeHtml(logoUrl)}" alt="LissFit Studio" style="display:block;width:330px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;" />`;
  }

  return `<strong style="font-size:24px;letter-spacing:.06em;color:#161616;">LISSFIT <span style="color:#c4a46b;">STUDIO</span></strong>`;
}

// Diseño intencionalmente simple, como el ejemplo entregado: texto claro y logo al final.
function simpleEmailShell(contentHtml) {
  return `<!doctype html>
<html lang="es">
  <head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /></head>
  <body style="margin:0;padding:0;background:#ffffff;color:#303030;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background:#ffffff;">
      <tr>
        <td style="padding:28px 8px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#303030;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;max-width:720px;">
            <tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#303030;">${contentHtml}</td></tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function bookingEmail({ user, slot }) {
  const date = formatDateNumeric(slot.session_date);
  const time = String(slot.start_time || '').slice(0, 5);
  const name = user.first_name;
  const text = `Hola ${name},

Tu reserva ha sido realizada con éxito para el día ${date} a las ${time}.

Te recomendamos llegar con al menos 5 minutos de anticipación para aprovechar al máximo tu sesión.

¡Te esperamos en LissFit Studio para seguir impulsando tu progreso y alcanzar juntos tus objetivos!

Saludos cordiales,
LissFit Studio`;

  return {
    to: user.email,
    subject: 'Correo de reserva tomada',
    text,
    html: simpleEmailShell(`
      <p style="margin:0 0 15px;">Hola ${escapeHtml(name)},</p>
      <p style="margin:0 0 15px;">Tu reserva ha sido realizada con éxito para el día <strong>${escapeHtml(date)}</strong> a las <strong>${escapeHtml(time)}</strong>.</p>
      <p style="margin:0 0 15px;">Te recomendamos llegar con al menos <strong>5 minutos de anticipación</strong> para aprovechar al máximo tu sesión.</p>
      <p style="margin:0 0 15px;">¡Te esperamos en <strong>LissFit Studio</strong> para seguir impulsando tu progreso y alcanzar juntos tus objetivos!</p>
      <p style="margin:0 0 16px;">Saludos cordiales,</p>
      <p style="margin:0;">${logoHtml()}</p>
    `),
    attachments: logoAttachment()
  };
}

function cancellationEmail({ user, slot }) {
  const date = formatDateNumeric(slot.session_date);
  const time = String(slot.start_time || '').slice(0, 5);
  const name = user.first_name;
  const text = `Hola ${name},

Tu sesión programada para el día ${date} a las ${time} ha sido cancelada exitosamente.

El crédito correspondiente a esta reserva ha sido abonado nuevamente a tu billetera para que puedas utilizarlo en una futura sesión.

Esperamos verte pronto en LissFit Studio.

Saludos cordiales,
LissFit Studio`;

  return {
    to: user.email,
    subject: 'Correo de cancelación',
    text,
    html: simpleEmailShell(`
      <p style="margin:0 0 15px;">Hola ${escapeHtml(name)},</p>
      <p style="margin:0 0 15px;">Tu sesión programada para el día <strong>${escapeHtml(date)}</strong> a las <strong>${escapeHtml(time)}</strong> ha sido cancelada exitosamente.</p>
      <p style="margin:0 0 15px;">El crédito correspondiente a esta reserva ha sido abonado nuevamente a tu billetera para que puedas utilizarlo en una futura sesión.</p>
      <p style="margin:0 0 15px;">Esperamos verte pronto en LissFit Studio.</p>
      <p style="margin:0 0 16px;">Saludos cordiales,</p>
      <p style="margin:0;">${logoHtml()}</p>
    `),
    attachments: logoAttachment()
  };
}

function renewalEmail(user) {
  const text = `Hola ${user.first_name},

Tu plan requiere atención: tienes ${user.available_credits}/${user.total_credits} créditos disponibles y tu vigencia es hasta ${formatDateLong(user.credit_expiry)}.

Escríbenos para renovar y mantener activa tu planificación.

LissFit Studio.`;

  return {
    to: user.email,
    subject: 'Liss Fit Studio · Momento de renovar tus créditos',
    text,
    html: simpleEmailShell(`
      <p style="margin:0 0 15px;">Hola ${escapeHtml(user.first_name)},</p>
      <p style="margin:0 0 15px;">Tu plan requiere atención: tienes <strong>${escapeHtml(user.available_credits)}/${escapeHtml(user.total_credits)}</strong> créditos disponibles y tu vigencia es hasta <strong>${escapeHtml(formatDateLong(user.credit_expiry))}</strong>.</p>
      <p style="margin:0 0 15px;">Escríbenos para renovar y mantener activa tu planificación.</p>
      <p style="margin:0 0 16px;">Saludos cordiales,</p>
      <p style="margin:0;">${logoHtml()}</p>
    `),
    attachments: logoAttachment()
  };
}

function resetEmail({ user, token, appUrl }) {
  const link = appUrl ? `${appUrl.replace(/\/$/, '')}/?reset=${token}` : `Código de demo: ${token}`;
  const text = `Hola ${user.first_name},

Recibimos una solicitud para restablecer tu contraseña. Usa este enlace o código antes de 30 minutos:
${link}

Si no solicitaste esto, puedes ignorar el correo.`;

  return {
    to: user.email,
    subject: 'Liss Fit Studio · Restablece tu contraseña',
    text,
    html: simpleEmailShell(`
      <p style="margin:0 0 15px;">Hola ${escapeHtml(user.first_name)},</p>
      <p style="margin:0 0 15px;">Recibimos una solicitud para restablecer tu contraseña. Usa este enlace o código antes de 30 minutos:</p>
      <p style="margin:0 0 15px;word-break:break-word;"><strong>${escapeHtml(link)}</strong></p>
      <p style="margin:0 0 15px;">Si no solicitaste esto, puedes ignorar el correo.</p>
      <p style="margin:0 0 16px;">Saludos cordiales,</p>
      <p style="margin:0;">${logoHtml()}</p>
    `),
    attachments: logoAttachment()
  };
}

function createMailer(db) {
  const transport = buildTransport();
  const resendApiKey = String(process.env.RESEND_API_KEY || '').trim();
  const provider = resendApiKey ? 'resend' : (transport ? 'smtp' : 'demo');
  const from = process.env.MAIL_FROM || 'Liss Fit Studio <reservas@lissfit.cl>';

  async function sendWithResend({ to, subject, text, html }) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        text,
        html
      })
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.error) {
      const detail = body?.message || body?.error?.message || `HTTP ${response.status}`;
      throw new Error(`Resend no pudo enviar el correo: ${detail}`);
    }

    return { messageId: body?.id || null };
  }

  async function send({ to, subject, text, html, attachments = [] }) {
    const insert = db.prepare('INSERT INTO email_outbox (recipient,subject,text_body,status) VALUES (?,?,?,?)');
    const row = insert.run(to, subject, text, provider === 'demo' ? 'sent' : 'queued');
    const outboxId = Number(row.lastInsertRowid);

    if (provider === 'demo') {
      db.prepare("UPDATE email_outbox SET sent_at = CURRENT_TIMESTAMP WHERE id = ?").run(outboxId);
      return { delivered: false, outboxId, mode: 'demo-outbox' };
    }

    try {
      const response = provider === 'resend'
        ? await sendWithResend({ to, subject, text, html })
        : await transport.sendMail({ from, to, subject, text, html, attachments });

      db.prepare("UPDATE email_outbox SET status='sent', provider_message_id=?, sent_at=CURRENT_TIMESTAMP WHERE id=?")
        .run(response.messageId || null, outboxId);
      return { delivered: true, outboxId, mode: provider };
    } catch (error) {
      db.prepare("UPDATE email_outbox SET status='error', error_message=? WHERE id=?").run(error.message, outboxId);
      return { delivered: false, outboxId, mode: `${provider}-error`, error: error.message };
    }
  }

  return {
    send,
    emailEnabled: provider !== 'demo',
    provider,
    // Compatibilidad temporal con la interfaz antigua.
    smtpEnabled: provider !== 'demo'
  };
}

module.exports = { createMailer, bookingEmail, cancellationEmail, renewalEmail, resetEmail };
