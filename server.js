process.env.TZ = process.env.TZ || 'America/Santiago';
require('dotenv').config();

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const { initDatabase, isoDate, parseLocalDate, addDays, mondayOf, toInt } = require('./database');
const { createMailer, bookingEmail, cancellationEmail, renewalEmail, resetEmail } = require('./email');

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const app = express();
const { db, uploadDir, ensureSlots } = initDatabase({ dataDir: DATA_DIR, seedAssetsDir: path.join(__dirname, 'seed_assets') });
const mailer = createMailer(db);

const publicDir = path.join(__dirname, 'public');
const sessionSecret = process.env.SESSION_SECRET || 'cambia-esta-clave-en-produccion-lissfit';

class SqliteSessionStore extends session.Store {
  constructor(database) { super(); this.db = database; }
  get(sid, callback) {
    try {
      const row = this.db.prepare('SELECT data, expires_at FROM sessions WHERE sid=?').get(sid);
      if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
        if (row) this.db.prepare('DELETE FROM sessions WHERE sid=?').run(sid);
        return callback(null, null);
      }
      callback(null, JSON.parse(row.data));
    } catch (error) { callback(error); }
  }
  set(sid, sess, callback) {
    try {
      const expires = sess.cookie?.expires ? new Date(sess.cookie.expires) : new Date(Date.now() + (sess.cookie?.maxAge || 8 * 60 * 60 * 1000));
      this.db.prepare('INSERT INTO sessions (sid,data,expires_at) VALUES (?,?,?) ON CONFLICT(sid) DO UPDATE SET data=excluded.data,expires_at=excluded.expires_at').run(sid, JSON.stringify(sess), expires.toISOString());
      callback?.(null);
    } catch (error) { callback?.(error); }
  }
  destroy(sid, callback) {
    try { this.db.prepare('DELETE FROM sessions WHERE sid=?').run(sid); callback?.(null); } catch (error) { callback?.(error); }
  }
  touch(sid, sess, callback) { this.set(sid, sess, callback); }
}

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  name: 'lissfit.sid',
  secret: sessionSecret,
  store: new SqliteSessionStore(db),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 8
  }
}));
app.use(express.static(publicDir, { index: 'index.html' }));

function safeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    first_name: row.first_name,
    last_name: row.last_name,
    full_name: `${row.first_name} ${row.last_name}`.trim(),
    email: row.email,
    phone: row.phone || '',
    role: row.role,
    avatar_url: row.avatar_path ? `/api/files/avatar/${encodeURIComponent(row.avatar_path)}` : null,
    total_credits: row.total_credits,
    available_credits: row.available_credits,
    credit_expiry: row.credit_expiry
  };
}

function getUserById(id) {
  const userId = typeof id === 'number'
    ? id
    : (typeof id === 'string' && /^\d+$/.test(id.trim()) ? Number(id.trim()) : null);

  if (!Number.isSafeInteger(userId) || userId <= 0) return null;
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
}

function audit(actorId, action, entityType, entityId = null, details = {}) {
  db.prepare('INSERT INTO audit_log (actor_id,action,entity_type,entity_id,details) VALUES (?,?,?,?,?)')
    .run(actorId || null, action, entityType, entityId, JSON.stringify(details));
}

function requireAuth(req, res, next) {
  const user = getUserById(req.session?.userId);
  if (user) {
    req.user = user;
    return next();
  }

  const reply = () => res.clearCookie('lissfit.sid').status(401).json({ error: 'Tu sesión expiró. Inicia sesión nuevamente.' });
  if (req.session && typeof req.session.destroy === 'function') return req.session.destroy(reply);
  return reply();
}

function requireMaster(req, res, next) {
  if (req.user.role !== 'master') return res.status(403).json({ error: 'Esta acción requiere perfil Maestro.' });
  next();
}

function validEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function validPassword(value) {
  return typeof value === 'string' && /^(?=.*[A-Za-z])(?=.*\d)(?=.*[^A-Za-z\d])[\S]{8,16}$/.test(value);
}

function normalizeChilePhone(value) {
  const original = String(value ?? '').trim();
  if (!original) return '';

  let digits = original.replace(/\D/g, '');
  if (digits.startsWith('0056')) digits = digits.slice(4);
  if (digits.startsWith('56') && digits.length === 11) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) digits = digits.slice(1);

  return /^\d{9}$/.test(digits) ? digits : null;
}

function validPhone(value) {
  return normalizeChilePhone(value) !== null;
}

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00`).getTime());
}

function validTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function formatDate(date) {
  if (!date) return 'Sin vigencia';
  return new Intl.DateTimeFormat('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(`${date}T00:00:00`));
}

function slotStart(slot) {
  return new Date(`${slot.session_date}T${slot.start_time}:00`);
}

function isSlotPast(slot) {
  return slotStart(slot).getTime() <= Date.now();
}

function isBookingOpenForWeek(sessionDate) {
  const monday = mondayOf(parseLocalDate(sessionDate));
  const opening = new Date(monday);
  opening.setDate(opening.getDate() - 2); // Sábado previo.
  opening.setHours(0, 0, 0, 0);
  return new Date() >= opening;
}

function isBlocked(slot) {
  return Boolean(db.prepare(`
    SELECT 1 FROM booking_blocks
    WHERE ? BETWEEN start_date AND end_date
      AND (start_time IS NULL OR ( ? >= start_time AND ? < end_time ))
    LIMIT 1
  `).get(slot.session_date, slot.start_time, slot.start_time));
}

function getSlot(slotId) {
  return db.prepare('SELECT * FROM class_slots WHERE id = ?').get(slotId);
}

function getSlotCount(slotId) {
  return db.prepare("SELECT COUNT(*) AS total FROM bookings WHERE slot_id = ? AND status = 'reserved'").get(slotId).total;
}

function getSlotForApi(slot, userId = null, includeAttendees = false) {
  const booked = getSlotCount(slot.id);
  const currentBooking = userId
    ? db.prepare("SELECT * FROM bookings WHERE slot_id = ? AND user_id = ? AND status='reserved'").get(slot.id, userId)
    : null;
  const result = {
    ...slot,
    booked,
    available: Math.max(slot.capacity - booked, 0),
    is_blocked: isBlocked(slot),
    is_past: isSlotPast(slot),
    booking_open: isBookingOpenForWeek(slot.session_date),
    my_booking: currentBooking ? { id: currentBooking.id, credits_spent: currentBooking.credits_spent } : null
  };
  if (includeAttendees) {
    result.attendees = db.prepare(`
      SELECT b.id AS booking_id, b.credits_spent, b.created_at, u.id AS user_id,
             u.first_name, u.last_name, u.email, u.phone
      FROM bookings b JOIN users u ON u.id = b.user_id
      WHERE b.slot_id = ? AND b.status = 'reserved'
      ORDER BY u.first_name, u.last_name
    `).all(slot.id);
    result.blocks = db.prepare(`
      SELECT * FROM booking_blocks
      WHERE ? BETWEEN start_date AND end_date
        AND (start_time IS NULL OR (? >= start_time AND ? < end_time))
      ORDER BY created_at DESC
    `).all(slot.session_date, slot.start_time, slot.start_time);
  }
  return result;
}

function getWeekSlots(week) {
  if (!validDate(week)) throw new Error('La semana debe comenzar con una fecha válida.');
  ensureSlots();
  const start = mondayOf(parseLocalDate(week));
  const startDate = isoDate(start);
  const endDate = isoDate(addDays(start, 6));
  return db.prepare(`SELECT * FROM class_slots WHERE session_date BETWEEN ? AND ? ORDER BY start_time, session_date`).all(startDate, endDate);
}

function getUpcomingBooking(userId) {
  return db.prepare(`
    SELECT b.id AS booking_id, s.*
    FROM bookings b
    JOIN class_slots s ON s.id = b.slot_id
    WHERE b.user_id = ? AND b.status = 'reserved'
      AND datetime(s.session_date || ' ' || s.start_time) >= datetime('now','localtime')
    ORDER BY s.session_date, s.start_time LIMIT 1
  `).get(userId);
}

function sendReservationNotification(user, slot, createdByMaster = false) {
  return mailer.send(bookingEmail({ user, slot, createdByMaster })).catch((error) => {
    console.error('No fue posible registrar/enviar correo de reserva:', error.message);
  });
}

function sendCancellationNotification(user, slot, cancelledByMaster = false) {
  return mailer.send(cancellationEmail({ user, slot, cancelledByMaster })).catch((error) => {
    console.error('No fue posible registrar/enviar correo de cancelación:', error.message);
  });
}

function reserveSlot({ actor, targetUser, slotId, bypassOpening = false }) {
  const transaction = db.transaction(() => {
    const user = getUserById(targetUser.id);
    const slot = getSlot(slotId);
    if (!slot || !slot.is_active) throw new Error('La sesión no está disponible.');
    if (isSlotPast(slot)) throw new Error('No puedes reservar una sesión que ya comenzó o ya pasó.');
    if (!bypassOpening && !isBookingOpenForWeek(slot.session_date)) throw new Error('Las reservas de esa semana se habilitan el sábado anterior.');
    if (isBlocked(slot)) throw new Error('La sesión está bloqueada por administración.');
    if (user.role !== 'student') throw new Error('Solo se pueden asignar reservas a alumnos.');
    if (!user.credit_expiry || user.credit_expiry < isoDate(new Date())) throw new Error('Los créditos del alumno están vencidos.');
    if (user.available_credits < slot.credit_cost) throw new Error('No hay créditos suficientes para esta sesión.');
    const sameDay = db.prepare(`
      SELECT 1 FROM bookings b JOIN class_slots s ON s.id=b.slot_id
      WHERE b.user_id=? AND s.session_date=? AND b.status='reserved' LIMIT 1
    `).get(user.id, slot.session_date);
    if (sameDay) throw new Error('El alumno ya tiene una sesión reservada ese día.');
    const already = db.prepare("SELECT 1 FROM bookings WHERE user_id=? AND slot_id=? AND status='reserved'").get(user.id, slot.id);
    if (already) throw new Error('Esta sesión ya estaba reservada por el alumno.');
    const used = getSlotCount(slot.id);
    if (used >= slot.capacity) throw new Error('El cupo de esta sesión ya está completo.');

    const booking = db.prepare('INSERT INTO bookings (user_id,slot_id,status,credits_spent,created_by) VALUES (?,?,?,?,?)')
      .run(user.id, slot.id, 'reserved', slot.credit_cost, actor.id);
    db.prepare('UPDATE users SET available_credits=available_credits-?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(slot.credit_cost, user.id);
    audit(actor.id, 'reserve', 'booking', Number(booking.lastInsertRowid), { userId: user.id, slotId: slot.id, credits: slot.credit_cost });
    return { bookingId: Number(booking.lastInsertRowid), user, slot };
  });
  return transaction();
}

function cancelBooking({ actor, bookingId, bypassLimit = false }) {
  const transaction = db.transaction(() => {
    const booking = db.prepare(`
      SELECT b.*, s.session_date,s.start_time,s.end_time,s.session_type,s.credit_cost,u.first_name,u.last_name,u.email,u.available_credits,u.total_credits,u.credit_expiry,u.role,u.phone
      FROM bookings b JOIN class_slots s ON s.id=b.slot_id JOIN users u ON u.id=b.user_id
      WHERE b.id=? AND b.status='reserved'
    `).get(bookingId);
    if (!booking) throw new Error('No encontramos una reserva activa con ese identificador.');
    const owner = booking.user_id === actor.id;
    if (!owner && actor.role !== 'master') throw new Error('No tienes permiso para cancelar esta reserva.');
    const slot = getSlot(booking.slot_id);
    const deadline = slotStart(slot).getTime() - (12 * 60 * 60 * 1000);
    if (!bypassLimit && actor.role !== 'master' && Date.now() > deadline) {
      throw new Error('La cancelación solo está disponible hasta 12 horas antes de la sesión.');
    }
    db.prepare("UPDATE bookings SET status='cancelled',cancelled_at=CURRENT_TIMESTAMP,cancel_reason=? WHERE id=?").run(actor.role === 'master' && !owner ? 'Cancelada por perfil Maestro' : 'Cancelada por alumno', booking.id);
    db.prepare('UPDATE users SET available_credits=available_credits+?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(booking.credits_spent, booking.user_id);
    audit(actor.id, 'cancel', 'booking', booking.id, { userId: booking.user_id, slotId: booking.slot_id, creditsReturned: booking.credits_spent });
    return { booking, slot, user: getUserById(booking.user_id) };
  });
  return transaction();
}

const imageStorage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, uploadDir),
  filename: (_, file, cb) => cb(null, `${Date.now()}-${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
});
const imageUpload = multer({
  storage: imageStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, file, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype))
});
const pdfUpload = multer({
  storage: imageStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_, file, cb) => cb(null, file.mimetype === 'application/pdf')
});

function uploadErrorHandler(error, req, res, next) {
  if (!error) return next();
  if (error instanceof multer.MulterError) return res.status(400).json({ error: `Error al subir archivo: ${error.message}` });
  return res.status(400).json({ error: 'Tipo de archivo no permitido. Revisa el formato y tamaño.' });
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera 15 minutos antes de volver a intentar.' }
});

app.get('/api/health', (_, res) => res.json({ ok: true, app: 'Liss Fit Studio SQL', storage: DATA_DIR, email: { enabled: mailer.emailEnabled, provider: mailer.provider } }));
app.get('/api/config', (_, res) => res.json({ email_enabled: mailer.emailEnabled, email_provider: mailer.provider, smtp_enabled: mailer.emailEnabled, demo_mode: process.env.NODE_ENV !== 'production' }));

app.post('/api/auth/login', loginLimiter, async (req, res) => {
  const { email, password, remember } = req.body || {};
  if (!validEmail(email) || typeof password !== 'string') return res.status(400).json({ error: 'Ingresa un correo y contraseña válidos.' });
  const user = db.prepare('SELECT * FROM users WHERE lower(email)=lower(?)').get(email.trim());
  if (!user) return res.status(401).json({ error: 'Usuario no registrado.' });
  const matches = await bcrypt.compare(password, user.password_hash);
  if (!matches) return res.status(401).json({ error: 'Contraseña incorrecta.' });
  req.session.userId = user.id;
  req.session.cookie.maxAge = remember ? 1000 * 60 * 60 * 24 * 30 : 1000 * 60 * 60 * 8;
  audit(user.id, 'login', 'session', null, { remember: Boolean(remember) });
  res.json({ user: safeUser(user) });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  audit(req.user.id, 'logout', 'session');
  req.session.destroy(() => res.clearCookie('lissfit.sid').json({ ok: true }));
});

app.post('/api/auth/forgot-password', loginLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim();
  const generic = { message: 'Si el correo está registrado, recibirás instrucciones para restablecer tu contraseña.' };
  if (!validEmail(email)) return res.status(400).json({ error: 'Ingresa un correo válido.' });
  const user = db.prepare('SELECT * FROM users WHERE lower(email)=lower(?)').get(email);
  if (!user) return res.json(generic);
  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO password_reset_tokens (user_id,token_hash,expires_at) VALUES (?,?,?)').run(user.id, tokenHash, expiresAt);
  await mailer.send(resetEmail({ user, token: rawToken, appUrl: process.env.APP_URL }));
  audit(user.id, 'request_password_reset', 'user', user.id);
  if (process.env.NODE_ENV !== 'production' && !mailer.emailEnabled) return res.json({ ...generic, demo_reset_token: rawToken });
  res.json(generic);
});

app.post('/api/auth/reset-password', async (req, res) => {
  const { token, password } = req.body || {};
  if (typeof token !== 'string' || !validPassword(password)) {
    return res.status(400).json({ error: 'La contraseña debe tener 8 a 16 caracteres e incluir letras, números y un signo.' });
  }
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const record = db.prepare(`
    SELECT * FROM password_reset_tokens
    WHERE token_hash=? AND used_at IS NULL AND datetime(expires_at) > datetime('now')
    ORDER BY id DESC LIMIT 1
  `).get(hash);
  if (!record) return res.status(400).json({ error: 'El enlace o código es inválido o ya expiró.' });
  const encrypted = await bcrypt.hash(password, 12);
  const tx = db.transaction(() => {
    db.prepare('UPDATE users SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(encrypted, record.user_id);
    db.prepare('UPDATE password_reset_tokens SET used_at=CURRENT_TIMESTAMP WHERE id=?').run(record.id);
  });
  tx();
  audit(record.user_id, 'reset_password', 'user', record.user_id);
  res.json({ message: 'Contraseña actualizada. Ya puedes iniciar sesión.' });
});

app.get('/api/me', requireAuth, (req, res) => res.json({ user: safeUser(req.user) }));

app.patch('/api/me', requireAuth, async (req, res) => {
  const { first_name, last_name, email, phone, password } = req.body || {};
  const changes = {
    first_name: String(first_name || '').trim(),
    last_name: String(last_name || '').trim(),
    email: String(email || '').trim().toLowerCase(),
    phone: normalizeChilePhone(phone)
  };
  if (!changes.first_name || !changes.last_name || !validEmail(changes.email)) return res.status(400).json({ error: 'Nombre, apellido y correo son obligatorios.' });
  if (changes.phone === null) return res.status(400).json({ error: 'Ingresa un teléfono chileno válido de 9 dígitos. Puedes usar espacios, guiones o el prefijo +56.' });
  if (password && !validPassword(password)) return res.status(400).json({ error: 'La contraseña debe tener 8 a 16 caracteres e incluir letras, números y un signo.' });
  const duplicate = db.prepare('SELECT id FROM users WHERE lower(email)=lower(?) AND id<>?').get(changes.email, req.user.id);
  if (duplicate) return res.status(409).json({ error: 'Ese correo ya pertenece a otro usuario.' });
  if (password) {
    changes.password_hash = await bcrypt.hash(password, 12);
    db.prepare('UPDATE users SET first_name=?,last_name=?,email=?,phone=?,password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
      .run(changes.first_name, changes.last_name, changes.email, changes.phone, changes.password_hash, req.user.id);
  } else {
    db.prepare('UPDATE users SET first_name=?,last_name=?,email=?,phone=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
      .run(changes.first_name, changes.last_name, changes.email, changes.phone, req.user.id);
  }
  audit(req.user.id, 'update_profile', 'user', req.user.id);
  res.json({ message: 'Datos guardados exitosamente.', user: safeUser(getUserById(req.user.id)) });
});

app.post('/api/me/avatar', requireAuth, imageUpload.single('avatar'), uploadErrorHandler, (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Selecciona una imagen JPG, PNG o WEBP de hasta 5 MB.' });
  const old = req.user.avatar_path;
  db.prepare('UPDATE users SET avatar_path=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(req.file.filename, req.user.id);
  if (old && fs.existsSync(path.join(uploadDir, old))) fs.unlink(path.join(uploadDir, old), () => {});
  audit(req.user.id, 'upload_avatar', 'user', req.user.id);
  res.json({ message: 'Foto de perfil actualizada.', avatar_url: `/api/files/avatar/${encodeURIComponent(req.file.filename)}` });
});

app.get('/api/dashboard', requireAuth, (req, res) => {
  const user = getUserById(req.user.id);
  const nextBooking = getUpcomingBooking(user.id);
  const response = { user: safeUser(user), next_booking: nextBooking ? getSlotForApi(nextBooking, user.id) : null };
  if (user.role === 'master') {
    const students = db.prepare("SELECT * FROM users WHERE role='student' ORDER BY credit_expiry, first_name").all();
    const today = isoDate(new Date());
    const warningDate = isoDate(addDays(new Date(), 7));
    response.students = students.map(safeUser);
    response.renewal_candidates = students.filter((student) => student.available_credits <= 2 || (student.credit_expiry && student.credit_expiry <= warningDate));
    response.stats = {
      active_students: students.length,
      bookings_this_week: db.prepare(`SELECT COUNT(*) AS total FROM bookings b JOIN class_slots s ON s.id=b.slot_id WHERE b.status='reserved' AND s.session_date BETWEEN ? AND ?`).get(isoDate(mondayOf(new Date())), isoDate(addDays(mondayOf(new Date()), 6))).total,
      emails_logged: db.prepare('SELECT COUNT(*) AS total FROM email_outbox').get().total,
      today
    };
  }
  res.json(response);
});

app.get('/api/schedule', requireAuth, (req, res) => {
  const week = String(req.query.week || isoDate(mondayOf(new Date())));
  try {
    const slots = getWeekSlots(week).map(slot => getSlotForApi(slot, req.user.id, req.user.role === 'master'));
    res.json({ week: isoDate(mondayOf(parseLocalDate(week))), slots });
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.post('/api/reservations', requireAuth, async (req, res) => {
  const slotId = toInt(req.body?.slot_id);
  if (!slotId) return res.status(400).json({ error: 'Selecciona una sesión válida.' });
  try {
    const result = reserveSlot({ actor: req.user, targetUser: req.user, slotId, bypassOpening: false });
    await sendReservationNotification(result.user, result.slot, false);
    res.status(201).json({ message: 'Reserva exitosa. Tus créditos fueron actualizados.', booking_id: result.bookingId });
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.delete('/api/reservations/:id', requireAuth, async (req, res) => {
  try {
    const result = cancelBooking({ actor: req.user, bookingId: toInt(req.params.id), bypassLimit: req.user.role === 'master' });
    await sendCancellationNotification(result.user, result.slot, req.user.role === 'master' && result.user.id !== req.user.id);
    res.json({ message: 'Reserva cancelada y créditos devueltos.' });
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.get('/api/documents', requireAuth, (req, res) => {
  const documents = db.prepare(`
    SELECT d.id,d.kind,d.filename,d.mime_type,d.uploaded_at,u.first_name || ' ' || u.last_name AS uploaded_by
    FROM documents d JOIN users u ON u.id=d.uploaded_by
    WHERE d.user_id=? AND d.is_current=1 ORDER BY d.kind
  `).all(req.user.id);
  res.json({ documents });
});

app.get('/api/documents/:id/download', requireAuth, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id=? AND is_current=1').get(toInt(req.params.id));
  if (!doc) return res.status(404).json({ error: 'Documento no encontrado.' });
  if (doc.user_id !== req.user.id && req.user.role !== 'master') return res.status(403).json({ error: 'No tienes acceso a este documento.' });
  const file = path.join(uploadDir, doc.stored_name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'El archivo ya no está disponible.' });
  res.download(file, doc.filename);
});

app.get('/api/benefits', requireAuth, (req, res) => {
  const benefits = db.prepare('SELECT * FROM benefits ORDER BY created_at DESC').all().map((benefit) => ({
    ...benefit,
    image_url: benefit.image_path?.startsWith('http') ? benefit.image_path : benefit.image_path ? `/api/files/benefit/${encodeURIComponent(benefit.image_path)}` : null
  }));
  res.json({ benefits });
});

app.get('/api/files/avatar/:filename', requireAuth, (req, res) => {
  const owner = db.prepare('SELECT id FROM users WHERE avatar_path=?').get(req.params.filename);
  if (!owner || (owner.id !== req.user.id && req.user.role !== 'master')) return res.status(404).end();
  const file = path.join(uploadDir, path.basename(req.params.filename));
  if (!fs.existsSync(file)) return res.status(404).end();
  res.sendFile(file);
});
app.get('/api/files/benefit/:filename', requireAuth, (req, res) => {
  const benefit = db.prepare('SELECT id FROM benefits WHERE image_path=?').get(req.params.filename);
  if (!benefit) return res.status(404).end();
  const file = path.join(uploadDir, path.basename(req.params.filename));
  if (!fs.existsSync(file)) return res.status(404).end();
  res.sendFile(file);
});

// Administración Maestro
app.get('/api/admin/users', requireAuth, requireMaster, (req, res) => {
  const q = String(req.query.q || '').trim();
  let users;
  if (q) {
    const term = `%${q}%`;
    users = db.prepare(`SELECT * FROM users WHERE role='student' AND (first_name LIKE ? OR last_name LIKE ? OR email LIKE ?) ORDER BY first_name,last_name`).all(term, term, term);
  } else users = db.prepare("SELECT * FROM users WHERE role='student' ORDER BY first_name,last_name").all();
  res.json({ users: users.map(safeUser) });
});

app.post('/api/admin/users', requireAuth, requireMaster, async (req, res) => {
  const { first_name, last_name, email, phone = '', password = 'Alumno*123', total_credits = 0, available_credits = 0, credit_expiry } = req.body || {};
  const normalizedPhone = normalizeChilePhone(phone);
  if (!String(first_name || '').trim() || !String(last_name || '').trim() || !validEmail(String(email || ''))) return res.status(400).json({ error: 'Nombre, apellido y correo válido son obligatorios.' });
  if (normalizedPhone === null) return res.status(400).json({ error: 'Ingresa un teléfono chileno válido de 9 dígitos. Puedes usar espacios, guiones o el prefijo +56.' });
  if (!validPassword(password)) return res.status(400).json({ error: 'La contraseña temporal no cumple la política de seguridad.' });
  const total = toInt(total_credits); const available = toInt(available_credits);
  if (total < 0 || available < 0 || available > total) return res.status(400).json({ error: 'Revisa créditos totales y disponibles.' });
  if (!validDate(credit_expiry)) return res.status(400).json({ error: 'Indica una fecha de vigencia válida.' });
  try {
    const id = db.prepare(`INSERT INTO users (first_name,last_name,email,phone,password_hash,role,total_credits,available_credits,credit_expiry)
      VALUES (?,?,?,?,?,'student',?,?,?)`).run(String(first_name).trim(), String(last_name).trim(), String(email).trim().toLowerCase(), normalizedPhone, await bcrypt.hash(password, 12), total, available, credit_expiry).lastInsertRowid;
    audit(req.user.id, 'create_student', 'user', Number(id));
    res.status(201).json({ message: 'Alumno creado correctamente.', user: safeUser(getUserById(id)) });
  } catch (error) {
    res.status(error.code?.includes('UNIQUE') ? 409 : 400).json({ error: error.code?.includes('UNIQUE') ? 'Ese correo ya está registrado.' : 'No fue posible crear el alumno.' });
  }
});

app.patch('/api/admin/users/:id', requireAuth, requireMaster, async (req, res) => {
  const id = toInt(req.params.id);
  const existing = getUserById(id);
  if (!existing || existing.role !== 'student') return res.status(404).json({ error: 'Alumno no encontrado.' });
  const { first_name, last_name, email, phone, password, total_credits, available_credits, credit_expiry } = req.body || {};
  const values = {
    first_name: String(first_name ?? existing.first_name).trim(),
    last_name: String(last_name ?? existing.last_name).trim(),
    email: String(email ?? existing.email).trim().toLowerCase(),
    phone: normalizeChilePhone(phone ?? existing.phone),
    total: total_credits === undefined ? existing.total_credits : toInt(total_credits),
    available: available_credits === undefined ? existing.available_credits : toInt(available_credits),
    credit_expiry: credit_expiry ?? existing.credit_expiry
  };
  if (!values.first_name || !values.last_name || !validEmail(values.email) || values.phone === null || values.total < 0 || values.available < 0 || values.available > values.total || !validDate(values.credit_expiry)) {
    return res.status(400).json({ error: 'Revisa los datos del alumno, créditos y vigencia.' });
  }
  const duplicate = db.prepare('SELECT id FROM users WHERE lower(email)=lower(?) AND id<>?').get(values.email, id);
  if (duplicate) return res.status(409).json({ error: 'Ese correo ya pertenece a otro usuario.' });
  if (password !== undefined && password !== '' && !validPassword(password)) return res.status(400).json({ error: 'La contraseña nueva no cumple la política requerida.' });
  if (password) {
    db.prepare('UPDATE users SET first_name=?,last_name=?,email=?,phone=?,total_credits=?,available_credits=?,credit_expiry=?,password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
      .run(values.first_name, values.last_name, values.email, values.phone, values.total, values.available, values.credit_expiry, await bcrypt.hash(password, 12), id);
  } else {
    db.prepare('UPDATE users SET first_name=?,last_name=?,email=?,phone=?,total_credits=?,available_credits=?,credit_expiry=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
      .run(values.first_name, values.last_name, values.email, values.phone, values.total, values.available, values.credit_expiry, id);
  }
  audit(req.user.id, 'update_student', 'user', id);
  res.json({ message: 'Alumno actualizado.', user: safeUser(getUserById(id)) });
});

app.post('/api/admin/users/:id/renewal-email', requireAuth, requireMaster, async (req, res) => {
  const user = getUserById(toInt(req.params.id));
  if (!user || user.role !== 'student') return res.status(404).json({ error: 'Alumno no encontrado.' });
  await mailer.send(renewalEmail(user));
  audit(req.user.id, 'send_renewal_email', 'user', user.id);
  res.json({ message: mailer.emailEnabled ? `Correo de renovación enviado vía ${mailer.provider === 'resend' ? 'Resend' : 'SMTP'}.` : 'Correo registrado en la Bandeja de salida demo.' });
});

app.post('/api/admin/email-tests', requireAuth, requireMaster, async (req, res) => {
  const user = getUserById(req.body?.user_id);
  const type = String(req.body?.type || '');

  if (!user || user.role !== 'student') return res.status(400).json({ error: 'Selecciona un alumno válido para la prueba.' });
  if (!['booking', 'cancellation'].includes(type)) return res.status(400).json({ error: 'Selecciona el tipo de correo de prueba.' });

  const slot = db.prepare(`
    SELECT * FROM class_slots
    WHERE session_date >= ? AND is_active = 1
    ORDER BY session_date, start_time
    LIMIT 1
  `).get(isoDate(new Date())) || {
    session_date: isoDate(addDays(new Date(), 1)),
    start_time: '18:00',
    end_time: '19:00',
    session_type: 'training',
    credit_cost: 1
  };

  const result = type === 'booking'
    ? await mailer.send(bookingEmail({ user, slot, createdByMaster: true }))
    : await mailer.send(cancellationEmail({ user, slot, cancelledByMaster: true }));

  audit(req.user.id, 'send_test_email', 'user', user.id, { type, slotId: slot.id || null });
  const mode = result?.delivered ? 'enviado por SMTP' : 'registrado en la Bandeja de salida demo';
  res.json({ message: `Correo de prueba ${type === 'booking' ? 'de reserva' : 'de cancelación'} ${mode}.` });
});

app.get('/api/admin/outbox', requireAuth, requireMaster, (req, res) => {
  const emails = db.prepare('SELECT * FROM email_outbox ORDER BY id DESC LIMIT 100').all();
  res.json({ emails, email_enabled: mailer.emailEnabled, email_provider: mailer.provider, smtp_enabled: mailer.emailEnabled });
});

app.get('/api/admin/templates', requireAuth, requireMaster, (req, res) => {
  res.json({ templates: db.prepare('SELECT * FROM session_templates ORDER BY weekday,start_time').all() });
});

app.post('/api/admin/templates', requireAuth, requireMaster, (req, res) => {
  const { weekday, start_time, end_time, session_type, capacity, credit_cost } = req.body || {};
  const day = toInt(weekday); const cap = toInt(capacity); const cost = toInt(credit_cost);
  if (day < 1 || day > 7 || !validTime(start_time) || !validTime(end_time) || end_time <= start_time || !['training','exclusive'].includes(session_type) || cap < 1 || cost < 0) return res.status(400).json({ error: 'Revisa los datos de la plantilla.' });
  try {
    const result = db.prepare('INSERT INTO session_templates (weekday,start_time,end_time,session_type,capacity,credit_cost,is_active) VALUES (?,?,?,?,?,?,1)')
      .run(day, start_time, end_time, session_type, cap, cost);
    ensureSlots();
    audit(req.user.id, 'create_template', 'session_template', Number(result.lastInsertRowid));
    res.status(201).json({ message: 'Horario creado y replicado hacia las próximas semanas.' });
  } catch (error) { res.status(409).json({ error: 'Ya existe un horario en ese día y hora.' }); }
});

app.patch('/api/admin/templates/:id', requireAuth, requireMaster, (req, res) => {
  const id = toInt(req.params.id);
  const row = db.prepare('SELECT * FROM session_templates WHERE id=?').get(id);
  if (!row) return res.status(404).json({ error: 'Plantilla no encontrada.' });
  const { session_type, capacity, credit_cost, is_active } = req.body || {};
  const type = session_type === undefined ? row.session_type : String(session_type);
  const cap = capacity === undefined ? row.capacity : toInt(capacity);
  const cost = credit_cost === undefined ? row.credit_cost : toInt(credit_cost);
  const active = is_active === undefined ? row.is_active : (is_active ? 1 : 0);
  if (!['training', 'exclusive'].includes(type) || cap < 1 || cost < 0) return res.status(400).json({ error: 'Tipo, cupo y costo deben ser válidos.' });
  db.prepare('UPDATE session_templates SET session_type=?,capacity=?,credit_cost=?,is_active=? WHERE id=?').run(type, cap, cost, active, id);
  // Los cambios se aplican a futuras sesiones sin reservas activas.
  db.prepare(`UPDATE class_slots SET session_type=?,capacity=?,credit_cost=?,is_active=? WHERE template_id=? AND session_date>=? AND id NOT IN (SELECT slot_id FROM bookings WHERE status='reserved')`).run(type, cap, cost, active, id, isoDate(new Date()));
  audit(req.user.id, 'update_template', 'session_template', id);
  res.json({ message: 'Plantilla actualizada. Se aplicó a futuros cupos sin reservas.' });
});

app.patch('/api/admin/slots/:id', requireAuth, requireMaster, (req, res) => {
  const slot = getSlot(toInt(req.params.id));
  if (!slot) return res.status(404).json({ error: 'Sesión no encontrada.' });
  const { session_type, capacity, credit_cost, is_active } = req.body || {};
  const type = session_type === undefined ? slot.session_type : String(session_type);
  const cap = capacity === undefined ? slot.capacity : toInt(capacity);
  const cost = credit_cost === undefined ? slot.credit_cost : toInt(credit_cost);
  const active = is_active === undefined ? slot.is_active : (is_active ? 1 : 0);
  if (cap < getSlotCount(slot.id)) return res.status(400).json({ error: 'No puedes dejar un cupo menor a las reservas activas.' });
  if (!['training', 'exclusive'].includes(type) || cap < 1 || cost < 0) return res.status(400).json({ error: 'Tipo, cupo o costo inválido.' });
  db.prepare('UPDATE class_slots SET session_type=?,capacity=?,credit_cost=?,is_active=? WHERE id=?').run(type, cap, cost, active, slot.id);
  audit(req.user.id, 'update_slot', 'class_slot', slot.id);
  res.json({ message: 'Sesión actualizada.' });
});

app.post('/api/admin/blocks', requireAuth, requireMaster, (req, res) => {
  const { start_date, end_date, start_time = null, end_time = null, reason = '' } = req.body || {};
  if (!validDate(start_date) || !validDate(end_date) || end_date < start_date) return res.status(400).json({ error: 'Revisa las fechas del bloqueo.' });
  if ((start_time || end_time) && (!validTime(start_time) || !validTime(end_time) || end_time <= start_time)) return res.status(400).json({ error: 'El rango horario es inválido.' });
  const result = db.prepare('INSERT INTO booking_blocks (start_date,end_date,start_time,end_time,reason,created_by) VALUES (?,?,?,?,?,?)').run(start_date, end_date, start_time || null, end_time || null, String(reason).trim(), req.user.id);
  audit(req.user.id, 'create_block', 'booking_block', Number(result.lastInsertRowid), { start_date, end_date, start_time, end_time });
  res.status(201).json({ message: start_time ? 'Rango horario bloqueado.' : 'Día o rango de días bloqueado.' });
});

app.get('/api/admin/blocks', requireAuth, requireMaster, (req, res) => {
  const blocks = db.prepare(`SELECT b.*, u.first_name || ' ' || u.last_name AS created_by_name FROM booking_blocks b JOIN users u ON u.id=b.created_by WHERE end_date >= ? ORDER BY start_date,start_time`).all(isoDate(new Date()));
  res.json({ blocks });
});

app.delete('/api/admin/blocks/:id', requireAuth, requireMaster, (req, res) => {
  const id = toInt(req.params.id);
  const deleted = db.prepare('DELETE FROM booking_blocks WHERE id=?').run(id);
  if (!deleted.changes) return res.status(404).json({ error: 'Bloqueo no encontrado.' });
  audit(req.user.id, 'delete_block', 'booking_block', id);
  res.json({ message: 'Bloqueo eliminado.' });
});

app.post('/api/admin/reservations', requireAuth, requireMaster, async (req, res) => {
  const slotId = toInt(req.body?.slot_id); const userId = toInt(req.body?.user_id);
  const target = getUserById(userId);
  if (!slotId || !target) return res.status(400).json({ error: 'Selecciona un alumno y una sesión.' });
  try {
    const result = reserveSlot({ actor: req.user, targetUser: target, slotId, bypassOpening: true });
    await sendReservationNotification(result.user, result.slot, true);
    res.status(201).json({ message: 'Sesión agendada para el alumno y correo registrado/enviado.' });
  } catch (error) { res.status(400).json({ error: error.message }); }
});

app.get('/api/admin/slots/:id', requireAuth, requireMaster, (req, res) => {
  const slot = getSlot(toInt(req.params.id));
  if (!slot) return res.status(404).json({ error: 'Sesión no encontrada.' });
  res.json({ slot: getSlotForApi(slot, null, true) });
});

app.post('/api/admin/documents', requireAuth, requireMaster, pdfUpload.single('document'), uploadErrorHandler, (req, res) => {
  const userId = toInt(req.body?.user_id); const kind = req.body?.kind;
  const target = getUserById(userId);
  if (!target || target.role !== 'student') return res.status(400).json({ error: 'Selecciona un alumno válido.' });
  if (!['nutrition','isak'].includes(kind)) return res.status(400).json({ error: 'Selecciona el tipo de documento.' });
  if (!req.file) return res.status(400).json({ error: 'Sube un PDF de hasta 10 MB.' });
  const tx = db.transaction(() => {
    const current = db.prepare('SELECT * FROM documents WHERE user_id=? AND kind=? AND is_current=1').get(userId, kind);
    if (current) db.prepare('UPDATE documents SET is_current=0 WHERE id=?').run(current.id);
    const result = db.prepare('INSERT INTO documents (user_id,kind,filename,stored_name,mime_type,uploaded_by,is_current) VALUES (?,?,?,?,?,?,1)')
      .run(userId, kind, req.file.originalname, req.file.filename, req.file.mimetype, req.user.id);
    audit(req.user.id, 'upload_document', 'document', Number(result.lastInsertRowid), { userId, kind });
    return current;
  });
  const old = tx();
  if (old && fs.existsSync(path.join(uploadDir, old.stored_name))) fs.unlink(path.join(uploadDir, old.stored_name), () => {});
  res.status(201).json({ message: 'Documento cargado y reemplazado correctamente.' });
});

app.get('/api/admin/documents', requireAuth, requireMaster, (req, res) => {
  const docs = db.prepare(`SELECT d.id,d.kind,d.filename,d.uploaded_at,d.user_id,u.first_name,u.last_name FROM documents d JOIN users u ON u.id=d.user_id WHERE d.is_current=1 ORDER BY u.first_name,d.kind`).all();
  res.json({ documents: docs });
});

app.post('/api/admin/benefits', requireAuth, requireMaster, imageUpload.single('image'), uploadErrorHandler, (req, res) => {
  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim();
  if (!title) return res.status(400).json({ error: 'Indica un título para el beneficio.' });
  if (!req.file) return res.status(400).json({ error: 'Sube una imagen JPG, PNG o WEBP.' });
  const result = db.prepare('INSERT INTO benefits (title,description,image_path,created_by) VALUES (?,?,?,?)').run(title, description, req.file.filename, req.user.id);
  audit(req.user.id, 'create_benefit', 'benefit', Number(result.lastInsertRowid));
  res.status(201).json({ message: 'Beneficio publicado.' });
});

app.delete('/api/admin/benefits/:id', requireAuth, requireMaster, (req, res) => {
  const benefit = db.prepare('SELECT * FROM benefits WHERE id=?').get(toInt(req.params.id));
  if (!benefit) return res.status(404).json({ error: 'Beneficio no encontrado.' });
  db.prepare('DELETE FROM benefits WHERE id=?').run(benefit.id);
  if (benefit.image_path && !benefit.image_path.startsWith('http')) {
    const file = path.join(uploadDir, benefit.image_path);
    if (fs.existsSync(file)) fs.unlink(file, () => {});
  }
  audit(req.user.id, 'delete_benefit', 'benefit', benefit.id);
  res.json({ message: 'Beneficio eliminado.' });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta de API no encontrada.' }));
app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ error: 'Ocurrió un error inesperado en el servidor.' });
});

app.listen(PORT, () => {
  console.log(`Liss Fit Studio SQL listo en http://localhost:${PORT}`);
  console.log(`Datos persistentes: ${DATA_DIR}`);
  console.log(`Correo: ${mailer.emailEnabled ? `envío real vía ${mailer.provider}` : 'modo demo - bandeja interna'}`);
});
