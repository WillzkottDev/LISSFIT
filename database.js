const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

function isoDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDate(value) {
  return new Date(`${value}T00:00:00`);
}

function addDays(date, days) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function mondayOf(date = new Date()) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay();
  const delta = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + delta);
  return copy;
}

function toInt(value, fallback = 0) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function createPlaceholderPdf(filePath, title, lines) {
  if (fs.existsSync(filePath)) return;
  const safeTitle = title.replace(/[()\\]/g, '');
  const content = [safeTitle, ...lines].map((line, index) => `BT /F1 ${index === 0 ? 18 : 11} Tf 55 ${760 - index * 22} Td (${String(line).replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj',
    `5 0 obj\n<< /Length ${Buffer.byteLength(content, 'utf8')} >>\nstream\n${content}\nendstream\nendobj`
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${obj}\n`;
  }
  const xref = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  fs.writeFileSync(filePath, pdf);
}

function migrateWeekendTemplateSupport(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='session_templates'").get();
  const schema = table?.sql || '';

  // Conserva las mismas columnas y datos; solo amplía la validación del día para sábado (6) y domingo (7).
  if (!/weekday\s+INTEGER\s+NOT\s+NULL\s+CHECK\s*\(\s*weekday\s+BETWEEN\s+1\s+AND\s+5\s*\)/i.test(schema)) return;

  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE session_templates_weekend (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 7),
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        session_type TEXT NOT NULL CHECK(session_type IN ('training','exclusive')),
        capacity INTEGER NOT NULL CHECK(capacity >= 1),
        credit_cost INTEGER NOT NULL CHECK(credit_cost >= 0),
        is_active INTEGER NOT NULL DEFAULT 1,
        UNIQUE(weekday, start_time)
      );
      INSERT INTO session_templates_weekend (id,weekday,start_time,end_time,session_type,capacity,credit_cost,is_active)
        SELECT id,weekday,start_time,end_time,session_type,capacity,credit_cost,is_active FROM session_templates;
      DROP TABLE session_templates;
      ALTER TABLE session_templates_weekend RENAME TO session_templates;
      COMMIT;
    `);
  } catch (error) {
    try { db.exec('ROLLBACK;'); } catch (_) {}
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

function initDatabase({ dataDir, seedAssetsDir }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const uploadDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });

  const db = new DatabaseSync(path.join(dataDir, 'lissfit.sqlite'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  // node:sqlite es síncrono y no expone db.transaction; agregamos un wrapper atómico.
  db.transaction = (fn) => (...args) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn(...args);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch (_) {}
      throw error;
    }
  };

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student','master')) DEFAULT 'student',
      avatar_path TEXT,
      total_credits INTEGER NOT NULL DEFAULT 0 CHECK(total_credits >= 0),
      available_credits INTEGER NOT NULL DEFAULT 0 CHECK(available_credits >= 0),
      credit_expiry TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS session_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 7),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      session_type TEXT NOT NULL CHECK(session_type IN ('training','exclusive')),
      capacity INTEGER NOT NULL CHECK(capacity >= 1),
      credit_cost INTEGER NOT NULL CHECK(credit_cost >= 0),
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(weekday, start_time)
    );

    CREATE TABLE IF NOT EXISTS class_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_date TEXT NOT NULL,
      template_id INTEGER REFERENCES session_templates(id) ON DELETE SET NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      session_type TEXT NOT NULL CHECK(session_type IN ('training','exclusive')),
      capacity INTEGER NOT NULL CHECK(capacity >= 1),
      credit_cost INTEGER NOT NULL CHECK(credit_cost >= 0),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(session_date, start_time)
    );

    CREATE TABLE IF NOT EXISTS booking_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      start_time TEXT,
      end_time TEXT,
      reason TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slot_id INTEGER NOT NULL REFERENCES class_slots(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('reserved','cancelled')) DEFAULT 'reserved',
      credits_spent INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      cancelled_at TEXT,
      cancel_reason TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_active_user_slot ON bookings(user_id, slot_id) WHERE status = 'reserved';
    CREATE INDEX IF NOT EXISTS idx_bookings_active_slot ON bookings(slot_id, status);

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('nutrition','isak')),
      filename TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      uploaded_by INTEGER NOT NULL REFERENCES users(id),
      uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      is_current INTEGER NOT NULL DEFAULT 1
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_current ON documents(user_id, kind) WHERE is_current = 1;

    CREATE TABLE IF NOT EXISTS benefits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      image_path TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS email_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      text_body TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('queued','sent','error')) DEFAULT 'queued',
      provider_message_id TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      sent_at TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  `);

  migrateWeekendTemplateSupport(db);

  const userCount = db.prepare('SELECT COUNT(*) AS total FROM users').get().total;
  if (userCount === 0) {
    const now = new Date();
    const expiryAaron = isoDate(addDays(now, 90));
    const expiryPauli = isoDate(addDays(now, 4));
    const expiryCarla = isoDate(addDays(now, 23));
    const addUser = db.prepare(`INSERT INTO users (first_name, last_name, email, phone, password_hash, role, total_credits, available_credits, credit_expiry)
      VALUES (@first_name, @last_name, @email, @phone, @password_hash, @role, @total_credits, @available_credits, @credit_expiry)`);
    const insertTemplate = db.prepare(`INSERT INTO session_templates (weekday,start_time,end_time,session_type,capacity,credit_cost,is_active)
      VALUES (@weekday,@start_time,@end_time,@session_type,@capacity,@credit_cost,1)`);

    const seed = db.transaction(() => {
      const masterId = addUser.run({
        first_name: 'Liss', last_name: 'Administración', email: 'liss@lissfit.cl', phone: '945257050',
        password_hash: bcrypt.hashSync('Liss*1234', 12), role: 'master', total_credits: 0, available_credits: 0, credit_expiry: null
      }).lastInsertRowid;
      const aaronId = addUser.run({
        first_name: 'Aaron', last_name: 'Miranda', email: 'aaron@lissfit.cl', phone: '945892890',
        password_hash: bcrypt.hashSync('Aaron*123', 12), role: 'student', total_credits: 60, available_credits: 45, credit_expiry: expiryAaron
      }).lastInsertRowid;
      const pauliId = addUser.run({
        first_name: 'Pauli', last_name: 'Salgado', email: 'pauli@lissfit.cl', phone: '967123456',
        password_hash: bcrypt.hashSync('Pauli*123', 12), role: 'student', total_credits: 36, available_credits: 2, credit_expiry: expiryPauli
      }).lastInsertRowid;
      addUser.run({
        first_name: 'Carla', last_name: 'Rojas', email: 'carla@lissfit.cl', phone: '978654321',
        password_hash: bcrypt.hashSync('Carla*123', 12), role: 'student', total_credits: 24, available_credits: 15, credit_expiry: expiryCarla
      });

      const trainingHours = ['06:00','07:00','08:00','09:00','18:00','19:00'];
      const exclusiveHours = ['10:00','11:00','16:00','17:00'];
      for (let weekday = 1; weekday <= 5; weekday += 1) {
        for (const start_time of trainingHours) {
          const end = `${String(Number(start_time.slice(0, 2)) + 1).padStart(2, '0')}:00`;
          insertTemplate.run({ weekday, start_time, end_time: end, session_type: 'training', capacity: 3, credit_cost: 1 });
        }
        for (const start_time of exclusiveHours) {
          const end = `${String(Number(start_time.slice(0, 2)) + 1).padStart(2, '0')}:00`;
          insertTemplate.run({ weekday, start_time, end_time: end, session_type: 'exclusive', capacity: 1, credit_cost: 2 });
        }
      }
      return { masterId: Number(masterId), aaronId: Number(aaronId), pauliId: Number(pauliId) };
    });
    const ids = seed();

    // Default benefit records. The master can replace/add images from the platform.
    db.prepare('INSERT INTO benefits (title,description,image_path,created_by) VALUES (?,?,?,?)').run('Kine Recovery', 'Descuento especial en recuperación y movilidad.', 'https://images.unsplash.com/photo-1518611012118-696072aa579a?w=800&q=80&auto=format&fit=crop', ids.masterId);
    db.prepare('INSERT INTO benefits (title,description,image_path,created_by) VALUES (?,?,?,?)').run('Nutrición Aliada', 'Beneficio disponible para alumnos activos.', 'https://images.unsplash.com/photo-1490645935967-10de6ba17061?w=800&q=80&auto=format&fit=crop', ids.masterId);

    const nutritionPdf = path.join(seedAssetsDir, 'pauta-nutricional-demo.pdf');
    const isakPdf = path.join(seedAssetsDir, 'isak-demo.pdf');
    fs.mkdirSync(seedAssetsDir, { recursive: true });
    createPlaceholderPdf(nutritionPdf, 'Liss Fit Studio - Pauta nutricional demo', ['Alumno: Aaron Miranda', 'Documento de demostracion. Reemplazar desde el perfil Maestro.']);
    createPlaceholderPdf(isakPdf, 'Liss Fit Studio - Evaluacion ISAK demo', ['Alumno: Aaron Miranda', 'Documento de demostracion. Reemplazar desde el perfil Maestro.']);
    const copyFile = (from, baseName) => {
      const targetName = `${Date.now()}-${baseName}`;
      fs.copyFileSync(from, path.join(uploadDir, targetName));
      return targetName;
    };
    const master = db.prepare('SELECT id FROM users WHERE role = ?').get('master');
    const aaron = db.prepare('SELECT id FROM users WHERE email = ?').get('aaron@lissfit.cl');
    db.prepare('INSERT INTO documents (user_id,kind,filename,stored_name,mime_type,uploaded_by,is_current) VALUES (?,?,?,?,?,?,1)').run(aaron.id, 'nutrition', 'Pauta nutricional demo.pdf', copyFile(nutritionPdf, 'pauta-nutricional-demo.pdf'), 'application/pdf', master.id);
    db.prepare('INSERT INTO documents (user_id,kind,filename,stored_name,mime_type,uploaded_by,is_current) VALUES (?,?,?,?,?,?,1)').run(aaron.id, 'isak', 'Evaluación ISAK demo.pdf', copyFile(isakPdf, 'isak-demo.pdf'), 'application/pdf', master.id);
  }

  function ensureSlots(weeksAhead = 16) {
    const templates = db.prepare('SELECT * FROM session_templates WHERE is_active = 1 ORDER BY weekday,start_time').all();
    const start = mondayOf(new Date());
    const insert = db.prepare(`INSERT OR IGNORE INTO class_slots (session_date,template_id,start_time,end_time,session_type,capacity,credit_cost,is_active)
      VALUES (@session_date,@template_id,@start_time,@end_time,@session_type,@capacity,@credit_cost,1)`);
    const fn = db.transaction(() => {
      for (let week = 0; week < weeksAhead; week += 1) {
        for (const template of templates) {
          const date = addDays(start, week * 7 + (template.weekday - 1));
          insert.run({
            session_date: isoDate(date), template_id: template.id, start_time: template.start_time, end_time: template.end_time,
            session_type: template.session_type, capacity: template.capacity, credit_cost: template.credit_cost
          });
        }
      }
    });
    fn();
  }

  ensureSlots();

  // Seed two current bookings only on a new database, after slots exist.
  const activeCount = db.prepare("SELECT COUNT(*) AS total FROM bookings WHERE status='reserved'").get().total;
  if (activeCount === 0) {
    const nextWeek = addDays(mondayOf(new Date()), 7);
    const nextDate = isoDate(addDays(nextWeek, 1)); // Tuesday
    const slot = db.prepare("SELECT * FROM class_slots WHERE session_date = ? AND start_time = '06:00'").get(nextDate);
    const aaron = db.prepare('SELECT id FROM users WHERE email = ?').get('aaron@lissfit.cl');
    const pauli = db.prepare('SELECT id FROM users WHERE email = ?').get('pauli@lissfit.cl');
    const master = db.prepare('SELECT id FROM users WHERE role=?').get('master');
    if (slot && aaron && pauli && master) {
      const booking = db.transaction(() => {
        db.prepare('INSERT INTO bookings (user_id,slot_id,status,credits_spent,created_by) VALUES (?,?,?,?,?)').run(aaron.id, slot.id, 'reserved', 1, master.id);
        db.prepare('INSERT INTO bookings (user_id,slot_id,status,credits_spent,created_by) VALUES (?,?,?,?,?)').run(pauli.id, slot.id, 'reserved', 1, master.id);
      });
      booking();
    }
  }

  return { db, uploadDir, ensureSlots };
}

module.exports = { initDatabase, isoDate, parseLocalDate, addDays, mondayOf, toInt };
