const state = {
  user: null,
  view: 'home',
  week: mondayIso(new Date()),
  schedule: null,
  selectedSlotId: null,
  students: null,
  adminTab: 'users',
  config: null
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function mondayIso(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  return dateIso(d);
}
function dateIso(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function parseDate(v) { return new Date(`${v}T00:00:00`); }
function addDays(v, days) { const d = typeof v === 'string' ? parseDate(v) : new Date(v); d.setDate(d.getDate()+days); return d; }
function formatDate(v, opts = { day:'2-digit', month:'short', year:'numeric' }) { return new Intl.DateTimeFormat('es-CL', opts).format(parseDate(v)); }
function formatDateTime(v, time) { return `${new Intl.DateTimeFormat('es-CL',{weekday:'long',day:'numeric',month:'long'}).format(parseDate(v))} · ${time} hrs`; }
function weekLabel(week) { const end=addDays(week,6); return `Semana del ${formatDate(week,{day:'numeric',month:'long'})} al ${formatDate(dateIso(end),{day:'numeric',month:'long',year:'numeric'})}`; }
function weekdays(week) { return Array.from({length:7}, (_,i)=>dateIso(addDays(week,i))); }
function shortDay(day) { return new Intl.DateTimeFormat('es-CL',{weekday:'short',day:'numeric'}).format(parseDate(day)).replace('.',''); }
function esc(value='') { return String(value).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }


function passwordEyeIcon(isVisible = false) {
  return isVisible
    ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18"></path><path d="M10.6 6.7A10.8 10.8 0 0 1 12 6.5c6.1 0 9.5 5.5 9.5 5.5a17.2 17.2 0 0 1-3.1 3.7"></path><path d="M6.5 6.3A17 17 0 0 0 2.5 12s3.4 5.5 9.5 5.5c1.2 0 2.3-.2 3.3-.6"></path><path d="M9.6 9.7a3.2 3.2 0 0 0 4.5 4.5"></path></svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.4-5.5 9.5-5.5S21.5 12 21.5 12 18.1 17.5 12 17.5 2.5 12 2.5 12Z"></path><circle cx="12" cy="12" r="2.7"></circle></svg>`;
}

function passwordInput({ name = 'password', value = '', placeholder = '', required = false, autocomplete = 'new-password', minLength = 8, maxLength = 16 } = {}) {
  return `<span class="password-field"><input name="${esc(name)}" type="password" autocomplete="${esc(autocomplete)}" minlength="${minLength}" maxlength="${maxLength}" ${required ? 'required' : ''} value="${esc(value)}" placeholder="${esc(placeholder)}"/><button class="password-toggle" type="button" data-action="toggle-password" aria-label="Mostrar contraseña" aria-pressed="false" title="Mostrar contraseña">${passwordEyeIcon(false)}</button></span>`;
}
function iconSession(type) { return type === 'exclusive' ? 'Exclusive 1:1' : 'Training'; }
function sessionClass(type) { return type === 'exclusive' ? 'exclusive' : 'training'; }

async function api(url, options = {}) {
  const config = { credentials: 'same-origin', ...options, headers: { ...(options.headers || {}) } };
  if (options.body && typeof options.body !== 'string' && !(options.body instanceof FormData)) {
    config.headers['Content-Type'] = 'application/json';
    config.body = JSON.stringify(options.body);
  }
  const response = await fetch(url, config);
  const content = response.headers.get('content-type') || '';
  const data = content.includes('application/json') ? await response.json() : {};
  if (response.status === 401) {
    state.user = null;
    showAuth();
    toast(data.error || 'Tu sesión expiró.', 'bad');
    throw new Error(data.error || 'Sesión expirada');
  }
  if (!response.ok) throw new Error(data.error || 'No fue posible completar la acción.');
  return data;
}

function toast(message, kind = '') {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast show ${kind}`;
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => { el.className = 'toast'; }, 3800);
}

function openModal(html) {
  $('#modal-root').innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal card" role="dialog" aria-modal="true"><button class="modal-close" data-action="close-modal" aria-label="Cerrar ventana">×</button>${html}</section></div>`;
}
function closeModal() { $('#modal-root').innerHTML = ''; }

function openConfirmModal({ title, message, confirmText = 'Confirmar', danger = true, onConfirm }) {
  openModal(`<p class="eyebrow">Confirmación</p><h2>${esc(title)}</h2><p class="modal-sub">${esc(message)}</p><div class="modal-actions"><button class="button ghost" data-action="close-modal">Volver</button><button class="button ${danger ? 'danger solid-danger' : 'primary'}" id="modal-confirm-button">${esc(confirmText)}</button></div>`);
  $('#modal-confirm-button')?.addEventListener('click', async () => {
    const button = $('#modal-confirm-button');
    button.disabled = true;
    button.textContent = 'Procesando…';
    try {
      await onConfirm();
      closeModal();
    } catch (error) {
      button.disabled = false;
      button.textContent = confirmText;
      toast(error.message || 'No fue posible completar la acción.', 'bad');
    }
  });
}
function bindForm(id, handler) { const form = document.getElementById(id); if (form) form.addEventListener('submit', handler); }
function currentUserName() { return state.user ? `${state.user.first_name} ${state.user.last_name}` : ''; }
function avatarHtml(user, size='') { return user.avatar_url ? `<div class="avatar ${size}"><img src="${user.avatar_url}" alt="Foto de ${esc(user.first_name)}"/></div>` : `<div class="avatar ${size}">${esc(user.first_name?.[0] || 'L')}</div>`; }

function showAuth() {
  closeMobileNavigation();
  $('#auth-view').classList.remove('hidden');
  $('#app-view').classList.add('hidden');
  closeModal();
}
function showApp() {
  $('#auth-view').classList.add('hidden');
  $('#app-view').classList.remove('hidden');
  $('#top-user').textContent = currentUserName();
  $('#side-name').textContent = state.user.first_name;
  $('#role-badge').textContent = state.user.role === 'master' ? 'Perfil Maestro' : 'Perfil Alumno';
  $$('.master-only').forEach(el => el.classList.toggle('hidden', state.user.role !== 'master'));
  renderView();
}

async function loadSession() {
  try {
    state.config = await api('/api/config');
    const { user } = await api('/api/me');
    state.user = user;
    showApp();
  } catch { showAuth(); }
}

async function renderView() {
  const content = $('#main-content');
  content.innerHTML = `<div class="panel card"><p class="eyebrow">Liss Fit Studio</p><h1 class="page-title">Cargando información…</h1></div>`;
  $$('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === state.view));
  try {
    if (state.view === 'home') await renderHome();
    if (state.view === 'schedule') await renderSchedule();
    if (state.view === 'profile') await renderProfile();
    if (state.view === 'documents') await renderDocuments();
    if (state.view === 'benefits') await renderBenefits();
    if (state.view === 'admin' && state.user.role === 'master') await renderAdmin();
  } catch (error) {
    content.innerHTML = `<div class="panel card"><p class="eyebrow">Hubo un problema</p><h1 class="page-title">No pudimos cargar esta vista</h1><p class="muted">${esc(error.message)}</p><button class="button primary" data-action="reload-view">Reintentar</button></div>`;
  }
}

function closeMobileNavigation() {
  $('#sidebar')?.classList.remove('open');
  document.body.classList.remove('menu-open');
  $('#mobile-menu')?.setAttribute('aria-expanded', 'false');
}

function toggleMobileNavigation() {
  const sidebar = $('#sidebar');
  if (!sidebar) return;
  const isOpen = sidebar.classList.toggle('open');
  document.body.classList.toggle('menu-open', isOpen);
  $('#mobile-menu')?.setAttribute('aria-expanded', String(isOpen));
}

function switchView(view) {
  if (view === 'admin' && state.user.role !== 'master') return;
  state.view = view;
  closeMobileNavigation();
  renderView();
}

async function ensureStudents() {
  if (state.user.role !== 'master') return [];
  const { users } = await api('/api/admin/users');
  state.students = users;
  return users;
}

async function renderHome() {
  const data = await api('/api/dashboard');
  state.user = data.user;
  const next = data.next_booking;
  const renewal = data.renewal_candidates || [];
  const main = $('#main-content');
  const credits = state.user.role === 'master' ? '' : `
    <div class="metric card"><div class="value">${state.user.available_credits}/${state.user.total_credits}</div><div class="label">Créditos disponibles</div><div class="detail">Vigencia: ${state.user.credit_expiry ? formatDate(state.user.credit_expiry) : 'No aplica'}</div></div>`;
  const nextCard = state.user.role === 'master' ? '' : `
    <div class="metric card"><div class="value">${next ? esc(next.start_time) : '—'}</div><div class="label">Próxima sesión</div><div class="detail">${next ? `${formatDate(next.session_date)} · ${iconSession(next.session_type)}` : 'Aún no tienes una reserva'}</div></div>`;
  if (state.user.role === 'student') {
    main.innerHTML = `
      <p class="eyebrow">Home · Alumno</p>
      <h1 class="page-title">Hola ${esc(state.user.first_name)}, qué bueno tenerte de vuelta.</h1>
      <p class="page-sub">Mantén visible tu saldo, tu vigencia y la siguiente sesión que tienes programada.</p>
      <div class="grid cols3"><div class="metric card"><div class="value">${state.user.total_credits}</div><div class="label">Créditos contratados</div><div class="detail">Plan actual</div></div>${credits}${nextCard}</div>
      <div class="grid cols2" style="margin-top:17px">
        <section class="panel card"><div class="panel-head"><div><p class="eyebrow">Tu siguiente paso</p><h2>${next ? 'Tu sesión está reservada' : 'Reserva tu próxima clase'}</h2></div><button class="button ghost small" data-nav="schedule">Ver agenda</button></div>
          ${next ? `<div class="notice ok"><strong>${esc(iconSession(next.session_type))}</strong><br>${esc(formatDateTime(next.session_date, next.start_time))}<br><span class="muted">${next.credit_cost} crédito${next.credit_cost!==1?'s':''} · Reserva confirmada</span></div>` : `<div class="notice">La agenda semanal se habilita el sábado anterior. Revisa los cupos disponibles y elige tu horario.</div>`}
        </section>
        <section class="panel card"><div class="panel-head"><div><p class="eyebrow">Todo a mano</p><h2>Pautas y beneficios</h2></div></div><p class="muted small-text">Tu pauta nutricional, evaluación ISAK y convenios se mantienen disponibles desde este perfil.</p><div class="row"><button class="button ghost small" data-nav="documents">Mis documentos</button><button class="button ghost small" data-nav="benefits">Mis beneficios</button></div></section>
      </div>`;
    return;
  }

  main.innerHTML = `
    <p class="eyebrow">Home · Perfil Maestro</p>
    <h1 class="page-title">Hola ${esc(state.user.first_name)}, control total del estudio.</h1>
    <p class="page-sub">Resumen operativo de alumnos, reservas de la semana y comunicaciones registradas.</p>
    <div class="grid cols4">
      <div class="metric card"><div class="value">${data.stats.active_students}</div><div class="label">Alumnos activos</div><div class="detail">Usuarios en perfil Alumno</div></div>
      <div class="metric card"><div class="value">${data.stats.bookings_this_week}</div><div class="label">Reservas semana</div><div class="detail">Lunes a domingo</div></div>
      <div class="metric card"><div class="value">${renewal.length}</div><div class="label">Renovaciones</div><div class="detail">≤ 2 créditos o vence en 7 días</div></div>
      <div class="metric card"><div class="value">${data.stats.emails_logged}</div><div class="label">Correos registrados</div><div class="detail">${state.config?.email_enabled ? (state.config?.email_provider === 'resend' ? 'Resend activo' : 'SMTP activo') : 'Bandeja demo'}</div></div>
    </div>
    <section class="panel card" style="margin-top:18px"><div class="panel-head"><div><p class="eyebrow">Acciones de renovación</p><h2>Alumnos que requieren atención</h2><p>La plataforma identifica créditos bajos o vigencias próximas. El correo se envía o registra desde cada acción.</p></div><button class="button ghost small" data-nav="admin">Gestionar alumnos</button></div>
      ${renewal.length ? `<div class="table-wrap"><table><thead><tr><th>Alumno</th><th>Créditos</th><th>Vigencia</th><th></th></tr></thead><tbody>${renewal.map(u=>`<tr><td><strong>${esc(u.full_name)}</strong><br>${esc(u.email)}</td><td class="credits">${u.available_credits}/${u.total_credits}</td><td>${formatDate(u.credit_expiry)}</td><td class="align-right"><button class="button ghost small" data-action="send-renewal" data-id="${u.id}">Enviar correo</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">No hay renovaciones prioritarias por ahora.</div>`}
    </section>`;
}

function cellHtml(slot) {
  if (!slot) return `<div class="slot inactive"><span class="slot-count">—</span></div>`;
  const classes = ['slot'];
  if (slot.my_booking) classes.push('mine');
  if (slot.is_blocked) classes.push('blocked');
  if (slot.booked >= slot.capacity) classes.push('full');
  if (!slot.is_active || slot.is_past) classes.push('inactive');
  if (String(slot.id) === String(state.selectedSlotId)) classes.push('selected');
  const status = slot.is_blocked ? 'Bloqueada' : !slot.is_active ? 'No disponible' : `${slot.booked}/${slot.capacity}`;
  return `<div class="${classes.join(' ')}" data-action="slot-click" data-id="${slot.id}" title="${esc(iconSession(slot.session_type))}">
    <span class="slot-count">${status}</span><span class="slot-type">${slot.is_blocked ? 'Bloqueada' : iconSession(slot.session_type)}</span><span class="slot-cost">${slot.credit_cost} crédito${slot.credit_cost!==1?'s':''}</span>
  </div>`;
}

function scheduleGrid(slots, week) {
  const days = weekdays(week);
  const times = [...new Set(slots.map(s=>s.start_time))].sort();
  let html = `<div class="schedule-wrap"><div class="schedule"><div class="head">Horario</div>${days.map(day=>`<div class="head">${shortDay(day)}</div>`).join('')}`;
  for (const time of times) {
    html += `<div class="time">${time}</div>`;
    for (const day of days) html += cellHtml(slots.find(s=>s.session_date===day && s.start_time===time));
  }
  return `${html}</div></div><div class="legend"><span>Disponible</span><span class="mine">Mi reserva</span><span class="blocked">Bloqueada</span><span class="full">Cupo completo</span></div>`;
}

async function renderSchedule() {
  if (state.user.role === 'master') await ensureStudents();
  const data = await api(`/api/schedule?week=${state.week}`);
  state.schedule = data;
  const selected = state.selectedSlotId && data.slots.find(s=>String(s.id)===String(state.selectedSlotId));
  if (!selected) state.selectedSlotId = null;
  const main = $('#main-content');
  main.innerHTML = `
    <p class="eyebrow">${state.user.role === 'master' ? 'Agenda · Perfil Maestro' : 'Agenda · Reserva de clases'}</p>
    <div class="schedule-head"><div><h1 class="page-title">${state.user.role === 'master' ? 'Gestiona la agenda semanal' : 'Elige tu próxima sesión'}</h1><p class="week-label">${weekLabel(state.week)}</p></div>
      <div class="week-controls"><label class="date-control week-date-control"><span>Ir a una fecha</span><input id="schedule-week-picker" type="date" value="${state.week}" aria-label="Elegir semana en calendario"/></label><button class="button ghost small" data-action="prev-week">← Semana anterior</button><button class="button ghost small" data-action="next-week">Semana siguiente →</button></div>
    </div>
    <section class="panel card"><div class="panel-head"><div><h2>${state.user.role === 'master' ? 'Cupos, asistentes y bloqueos' : 'Disponibilidad en tiempo real'}</h2><p>${state.user.role === 'master' ? 'Haz clic en una sesión para revisar asistentes, ajustar cupos o reservar para un alumno.' : 'Solo una sesión por día. Training cuesta 1 crédito; Exclusive 1:1 cuesta 2 créditos.'}</p></div>${state.user.role === 'master' ? '<button class="button ghost small" data-nav="admin">Horarios y bloqueos</button>' : ''}</div>${scheduleGrid(data.slots, state.week)}</section>
    <div id="slot-detail">${state.selectedSlotId ? slotDetailHtml(selected) : `<div class="empty">Selecciona una sesión para ver sus detalles${state.user.role==='student'?' y reservarla':''}.</div>`}</div>`;
  wireScheduleForms();
  $('#schedule-week-picker')?.addEventListener('change', (event) => {
    if (!event.target.value) return;
    state.week = mondayIso(parseDate(event.target.value));
    state.selectedSlotId = null;
    renderSchedule();
  });
}

function slotDetailHtml(slot) {
  if (!slot) return `<div class="empty">Selecciona una sesión válida.</div>`;
  const canBook = !slot.my_booking && !slot.is_blocked && slot.is_active && !slot.is_past && slot.booked < slot.capacity && (state.user.role==='master' || slot.booking_open);
  if (state.user.role === 'student') {
    return `<section class="detail-card card"><h3>${esc(formatDateTime(slot.session_date, slot.start_time))}</h3><p class="muted">${iconSession(slot.session_type)} · ${slot.booked}/${slot.capacity} cupos usados · ${slot.credit_cost} crédito${slot.credit_cost!==1?'s':''}</p>
      ${slot.my_booking ? `<div class="notice ok">Esta sesión está reservada por ti. Puedes cancelarla hasta 12 horas antes.<br><button class="button danger small" style="margin-top:10px" data-action="cancel" data-booking="${slot.my_booking.id}">Cancelar reserva</button></div>` : canBook ? `<div class="notice"><strong>¿Quieres reservar este horario?</strong><br>Al confirmar se descontarán ${slot.credit_cost} crédito${slot.credit_cost!==1?'s':''} de tu saldo.<br><button class="button primary small" style="margin-top:10px" data-action="reserve" data-slot="${slot.id}">Reservar sesión</button></div>` : `<div class="notice warn">${slot.is_blocked?'Esta sesión fue bloqueada por administración.':slot.is_past?'Esta sesión ya no está disponible.':slot.booked>=slot.capacity?'El cupo está completo.':!slot.booking_open?'Las reservas de esta semana se habilitan el sábado anterior.':'No se puede reservar este horario.'}</div>`}</section>`;
  }
  const attendees = slot.attendees || [];
  const userOptions = (state.students || []).map(u=>`<option value="${u.id}">${esc(u.full_name)} · ${u.available_credits}/${u.total_credits}</option>`).join('');
  return `<section class="detail-card card"><div class="panel-head"><div><p class="eyebrow">Sesión seleccionada</p><h2>${esc(formatDateTime(slot.session_date, slot.start_time))}</h2><p>${iconSession(slot.session_type)} · ${slot.booked}/${slot.capacity} cupos · ${slot.credit_cost} crédito${slot.credit_cost!==1?'s':''}</p></div><span class="pill">${slot.is_blocked?'Bloqueada':'Activa'}</span></div>
    <div class="grid cols2"><div><p class="eyebrow">Alumnos inscritos</p>${attendees.length?`<div class="file-list">${attendees.map(a=>`<div class="file-item"><div><div class="file-title">${esc(a.first_name)} ${esc(a.last_name)}</div><div class="file-meta">${esc(a.email)} · ${esc(a.phone||'sin teléfono')}</div></div><button class="button danger small" data-action="cancel" data-booking="${a.booking_id}">Cancelar</button></div>`).join('')}</div>`:'<div class="empty">Aún no hay alumnos registrados en este cupo.</div>'}</div>
    <div><p class="eyebrow">Acciones Maestro</p><form id="admin-reserve-form" class="stack-gap"><label>Reservar para alumno<select name="user_id" required><option value="">Selecciona alumno</option>${userOptions}</select></label><input type="hidden" name="slot_id" value="${slot.id}"/><button class="button primary" type="submit">Agendar y enviar correo</button></form>
    <form id="slot-edit-form" class="stack-gap" style="margin-top:16px"><div class="form-grid"><label>Tipo de entrenamiento<select name="session_type"><option value="training" ${slot.session_type==='training'?'selected':''}>Training</option><option value="exclusive" ${slot.session_type==='exclusive'?'selected':''}>Exclusive 1:1</option></select></label><label>Cupo<input type="number" name="capacity" min="1" value="${slot.capacity}" /></label><label>Créditos<input type="number" name="credit_cost" min="0" value="${slot.credit_cost}" /></label></div><label class="toggle-field"><span>Horario habilitado</span><span class="toggle-switch"><input type="checkbox" name="is_active" ${slot.is_active?'checked':''}/><i></i><em>${slot.is_active?'Activo':'Inactivo'}</em></span></label><button class="button ghost" type="submit">Guardar sesión puntual</button></form></div></div>
    ${slot.blocks?.length?`<div class="notice warn" style="margin-top:15px"><strong>Bloqueos aplicados</strong><br>${slot.blocks.map(b=>`${esc(b.reason||'Sin motivo')} <button class="link-btn" data-action="delete-block" data-id="${b.id}">Quitar</button>`).join('<br>')}</div>`:''}</section>`;
}

function wireScheduleForms() {
  bindForm('admin-reserve-form', async (e)=>{
    e.preventDefault(); const form=new FormData(e.currentTarget);
    try { const data=await api('/api/admin/reservations',{method:'POST',body:{slot_id:Number(form.get('slot_id')),user_id:Number(form.get('user_id'))}}); toast(data.message,'ok'); await renderSchedule(); } catch(err){toast(err.message,'bad');}
  });
  bindForm('slot-edit-form', async(e)=>{
    e.preventDefault(); const slot=state.schedule.slots.find(s=>String(s.id)===String(state.selectedSlotId)); const form=new FormData(e.currentTarget);
    try { const data=await api(`/api/admin/slots/${slot.id}`,{method:'PATCH',body:{session_type:form.get('session_type'),capacity:Number(form.get('capacity')),credit_cost:Number(form.get('credit_cost')),is_active:form.get('is_active')==='on'}}); toast(data.message,'ok'); await renderSchedule(); }catch(err){toast(err.message,'bad');}
  });
}

async function renderProfile() {
  const main = $('#main-content');
  const u = state.user;
  main.innerHTML = `<p class="eyebrow">Mi perfil</p><h1 class="page-title">Tu información personal</h1><p class="page-sub">Mantén actualizados tus datos de contacto y protege tu acceso con una contraseña robusta.</p>
    <section class="panel card"><div class="profile-layout"><div>${avatarHtml(u)}<form id="avatar-form" class="stack-gap" style="margin-top:15px"><label>Foto JPG / PNG<input name="avatar" type="file" accept="image/png,image/jpeg,image/webp" required/></label><button class="button ghost small" type="submit">Subir foto</button></form><p class="upload-help">Máximo 5 MB. Formatos JPG, PNG o WEBP.</p></div>
      <form id="profile-form" class="stack-gap"><div class="form-grid"><label>Nombre<input name="first_name" required value="${esc(u.first_name)}"/></label><label>Apellido<input name="last_name" required value="${esc(u.last_name)}"/></label><label class="span-2">Correo electrónico<input name="email" type="email" required value="${esc(u.email)}"/></label><label>Teléfono<input name="phone" type="tel" inputmode="tel" maxlength="18" value="${esc(u.phone)}" placeholder="+56 9 1234 5678"/></label><label>Contraseña nueva${passwordInput({ placeholder:'Solo si quieres cambiarla', autocomplete:'new-password' })}</label></div><p class="muted small-text">La contraseña debe tener entre 8 y 16 caracteres e incluir al menos una letra, un número y un signo.</p><button class="button primary" type="submit">Guardar cambios</button></form></div></section>`;
  bindForm('profile-form', async(e)=>{ e.preventDefault(); const f=new FormData(e.currentTarget); try{const data=await api('/api/me',{method:'PATCH',body:Object.fromEntries(f.entries())});state.user=data.user;$('#top-user').textContent=currentUserName();$('#side-name').textContent=state.user.first_name;toast(data.message,'ok');renderProfile();}catch(err){toast(err.message,'bad');}});
  bindForm('avatar-form', async(e)=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const data=await api('/api/me/avatar',{method:'POST',body:f});state.user.avatar_url=data.avatar_url;toast(data.message,'ok');renderProfile();}catch(err){toast(err.message,'bad');}});
}

async function renderDocuments() {
  const [mine, studentsData, allDocs] = await Promise.all([
    api('/api/documents'),
    state.user.role==='master'?ensureStudents():Promise.resolve([]),
    state.user.role==='master'?api('/api/admin/documents'):Promise.resolve({documents:[]})
  ]);
  const docsByKind = {nutrition: mine.documents.find(d=>d.kind==='nutrition'), isak:mine.documents.find(d=>d.kind==='isak')};
  const docCard=(kind,title,subtitle)=>{const d=docsByKind[kind];return `<section class="panel card"><p class="eyebrow">${kind==='nutrition'?'Asesoría nutricional':'Composición corporal'}</p><h2 class="panel-title">${title}</h2><p class="muted small-text">${subtitle}</p>${d?`<div class="file-item"><div><div class="file-title">${esc(d.filename)}</div><div class="file-meta">Actualizado: ${new Date(d.uploaded_at).toLocaleDateString('es-CL')}</div></div><a class="button ghost small" href="/api/documents/${d.id}/download">Descargar PDF</a></div>`:`<div class="empty">Aún no hay un archivo disponible.</div>`}</section>`;};
  const main=$('#main-content');
  main.innerHTML=`<p class="eyebrow">Mis documentos</p><h1 class="page-title">Tu seguimiento también es parte del progreso.</h1><p class="page-sub">Descarga tu pauta nutricional vigente y tu última evaluación corporal cuando la necesites.</p><div class="grid cols2">${docCard('nutrition','Pauta nutricional actual','Archivo cargado por el perfil Maestro. Al subir uno nuevo, reemplaza el vigente.')}${docCard('isak','Última evaluación ISAK','Registra tu composición corporal para seguir la evolución con datos reales.')}</div>
  ${state.user.role==='master'?`<section class="panel card" style="margin-top:18px"><div class="panel-head"><div><p class="eyebrow">Perfil Maestro</p><h2>Subir o reemplazar documentos</h2><p>El alumno verá inmediatamente el último PDF cargado en su perfil.</p></div></div><form id="document-upload-form" class="inline-form"><label>Alumno<select name="user_id" required><option value="">Selecciona</option>${studentsData.map(u=>`<option value="${u.id}">${esc(u.full_name)}</option>`).join('')}</select></label><label>Tipo<select name="kind" required><option value="nutrition">Pauta nutricional</option><option value="isak">Evaluación ISAK</option></select></label><label>PDF<input name="document" type="file" accept="application/pdf" required /></label><button class="button primary" type="submit">Subir documento</button></form><p class="upload-help">PDF hasta 10 MB. El nuevo documento reemplaza al actual del mismo tipo.</p></section><section class="panel card"><div class="panel-head"><div><p class="eyebrow">Registro actual</p><h2>Documentos vigentes por alumno</h2></div></div>${allDocs.documents.length?`<div class="table-wrap"><table><thead><tr><th>Alumno</th><th>Tipo</th><th>Archivo</th><th></th></tr></thead><tbody>${allDocs.documents.map(d=>`<tr><td><strong>${esc(d.first_name)} ${esc(d.last_name)}</strong></td><td>${d.kind==='nutrition'?'Pauta nutricional':'ISAK'}</td><td>${esc(d.filename)}</td><td class="align-right"><a class="button ghost small" href="/api/documents/${d.id}/download">PDF</a></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No hay documentos cargados.</div>'}</section>`:''}`;
  bindForm('document-upload-form',async(e)=>{e.preventDefault();try{const data=await api('/api/admin/documents',{method:'POST',body:new FormData(e.currentTarget)});toast(data.message,'ok');renderDocuments();}catch(err){toast(err.message,'bad');}});
}

async function renderBenefits() {
  const { benefits } = await api('/api/benefits');
  const main=$('#main-content');
  main.innerHTML=`<p class="eyebrow">Mis beneficios</p><h1 class="page-title">Disfruta los convenios de nuestros aliados.</h1><p class="page-sub">Beneficios disponibles para mantener tu bienestar dentro y fuera del estudio.</p>
  <section class="benefits">${benefits.length?benefits.map(b=>`<article class="benefit card">${b.image_url?`<img src="${b.image_url}" alt="${esc(b.title)}"/>`:'<div class="no-image"></div>'}<h3>${esc(b.title)}</h3><p>${esc(b.description||'Beneficio disponible para alumnos de Liss Fit.')}</p>${state.user.role==='master'?`<button class="button danger small" style="margin-top:12px" data-action="delete-benefit" data-id="${b.id}">Eliminar archivo</button>`:''}</article>`).join(''):`<div class="empty">Aún no hay beneficios publicados.</div>`}</section>
  ${state.user.role==='master'?`<section class="panel card" style="margin-top:19px"><div class="panel-head"><div><p class="eyebrow">Perfil Maestro</p><h2>Publicar nuevo aliado</h2><p>La pantalla puede almacenar todas las imágenes que necesites.</p></div></div><form id="benefit-form" class="inline-form"><label>Título<input name="title" required placeholder="Ej. Kine Recovery"/></label><label>Descripción<input name="description" placeholder="Descuento o detalle"/></label><label>Imagen<input name="image" type="file" accept="image/png,image/jpeg,image/webp" required /></label><button class="button primary" type="submit">Subir archivo</button></form></section>`:''}`;
  bindForm('benefit-form',async(e)=>{e.preventDefault();try{const data=await api('/api/admin/benefits',{method:'POST',body:new FormData(e.currentTarget)});toast(data.message,'ok');renderBenefits();}catch(err){toast(err.message,'bad');}});
}

async function renderAdmin() {
  const main=$('#main-content');
  main.innerHTML=`<p class="eyebrow">Administración Maestro</p><h1 class="page-title">Gestiona Liss Fit Studio</h1><p class="page-sub">Alumnos, configuración de horarios, bloqueos y seguimiento de correos desde un solo lugar.</p><div class="tabs"><button class="tab ${state.adminTab==='users'?'active':''}" data-action="admin-tab" data-tab="users">Alumnos</button><button class="tab ${state.adminTab==='templates'?'active':''}" data-action="admin-tab" data-tab="templates">Horarios y cupos</button><button class="tab ${state.adminTab==='blocks'?'active':''}" data-action="admin-tab" data-tab="blocks">Bloqueos</button><button class="tab ${state.adminTab==='outbox'?'active':''}" data-action="admin-tab" data-tab="outbox">Correos</button></div><div id="admin-panel" class="panel card">Cargando…</div>`;
  await renderAdminTab();
}

async function renderAdminTab() {
  const root=$('#admin-panel');
  if (state.adminTab==='users') {
    const students=await ensureStudents();
    root.innerHTML=`<div class="panel-head"><div><p class="eyebrow">Alumnos</p><h2>Usuarios y créditos</h2><p>Busca, edita créditos, vigencia, contacto y contraseña temporal.</p></div><button class="button primary small" data-action="open-create-student">+ Crear alumno</button></div><div class="row" style="margin-bottom:13px"><input id="student-search" placeholder="Buscar por nombre o correo"/></div><div id="students-table">${studentsTable(students)}</div>`;
    $('#student-search').addEventListener('input', async(e)=>{ const {users}=await api(`/api/admin/users?q=${encodeURIComponent(e.target.value)}`); $('#students-table').innerHTML=studentsTable(users); });
  }
  if (state.adminTab==='templates') {
    const {templates}=await api('/api/admin/templates');
    root.innerHTML=`<div class="panel-head"><div><p class="eyebrow">Configuración base</p><h2>Días, horarios, tipo, cupos y créditos</h2><p>Activa o desactiva cada horario con el control destacado. Los cambios se aplican a futuras sesiones que todavía no tienen reservas.</p></div></div><div class="table-wrap"><table><thead><tr><th>Día</th><th>Horario</th><th>Configuración editable</th></tr></thead><tbody>${templates.length?templates.map(t=>templateRow(t)).join(''):`<tr><td colspan="3" class="muted">Aún no hay horarios creados.</td></tr>`}</tbody></table></div><hr/><p class="eyebrow">Agregar horario</p><form id="add-template-form" class="inline-form"><label>Día<select name="weekday"><option value="1">Lunes</option><option value="2">Martes</option><option value="3">Miércoles</option><option value="4">Jueves</option><option value="5">Viernes</option><option value="6">Sábado</option><option value="7">Domingo</option></select></label><label>Inicio<input name="start_time" type="time" required/></label><label>Fin<input name="end_time" type="time" required/></label><label>Tipo<select name="session_type"><option value="training">Training</option><option value="exclusive">Exclusive 1:1</option></select></label><label>Cupo<input name="capacity" type="number" min="1" value="3" required/></label><label>Créditos<input name="credit_cost" type="number" min="0" value="1" required/></label><button class="button primary" type="submit">Agregar horario</button></form>`;
    bindForm('add-template-form',async(e)=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const data=await api('/api/admin/templates',{method:'POST',body:Object.fromEntries(f.entries())});toast(data.message,'ok');renderAdminTab();}catch(err){toast(err.message,'bad');}});
    $$('.template-form').forEach(form=>form.addEventListener('submit',async(e)=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const data=await api(`/api/admin/templates/${form.dataset.id}`,{method:'PATCH',body:{session_type:f.get('session_type'),capacity:Number(f.get('capacity')),credit_cost:Number(f.get('credit_cost')),is_active:f.get('is_active')==='on'}});toast(data.message,'ok');renderAdminTab();}catch(err){toast(err.message,'bad');}}));
  }
  if (state.adminTab==='blocks') {
    const {blocks}=await api('/api/admin/blocks');
    root.innerHTML=`<div class="panel-head"><div><p class="eyebrow">Agenda protegida</p><h2>Bloquear día completo o rango horario</h2><p>Las reservas se detienen mientras el bloqueo esté activo. Puedes eliminarlo cuando corresponda.</p></div></div><form id="block-form" class="inline-form"><label>Desde<input type="date" name="start_date" required/></label><label>Hasta<input type="date" name="end_date" required/></label><label>Hora inicio <small class="muted">opcional</small><input type="time" name="start_time"/></label><label>Hora término <small class="muted">opcional</small><input type="time" name="end_time"/></label><label>Motivo<input name="reason" placeholder="Ej. Mantención"/></label><button class="button primary" type="submit">Bloquear</button></form><p class="upload-help">Deja las dos horas vacías para bloquear días completos. Con horas, se bloquea solo ese rango.</p><div class="table-wrap" style="margin-top:18px"><table><thead><tr><th>Fechas</th><th>Horario</th><th>Motivo</th><th></th></tr></thead><tbody>${blocks.length?blocks.map(b=>`<tr><td><strong>${formatDate(b.start_date)}</strong>${b.end_date!==b.start_date?` a ${formatDate(b.end_date)}`:''}</td><td>${b.start_time?`${b.start_time}–${b.end_time}`:'Día completo'}</td><td>${esc(b.reason||'Sin motivo')}</td><td class="align-right"><button class="button danger small" data-action="delete-block" data-id="${b.id}">Eliminar</button></td></tr>`).join(''):`<tr><td colspan="4" class="muted">No hay bloqueos próximos.</td></tr>`}</tbody></table></div>`;
    bindForm('block-form',async(e)=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.currentTarget).entries());try{const data=await api('/api/admin/blocks',{method:'POST',body:f});toast(data.message,'ok');renderAdminTab();}catch(err){toast(err.message,'bad');}});
  }
  if (state.adminTab==='outbox') {
    const [data, students] = await Promise.all([api('/api/admin/outbox'), ensureStudents()]);
    root.innerHTML=`<div class="panel-head"><div><p class="eyebrow">Comunicaciones</p><h2>Bandeja de salida y prueba de correos</h2><p>${data.email_enabled ? `Envío real activo vía ${data.email_provider === 'resend' ? 'Resend' : 'SMTP'}.` : 'Modo demo: los correos se registran aquí hasta configurar Resend o SMTP.'}</p></div></div><section class="email-test-box"><p class="eyebrow">Prueba controlada</p><h3>Verifica los correos de reserva y cancelación</h3><p class="muted small-text">La prueba no crea ni cancela reservas; solo genera el correo con una próxima sesión de referencia.</p><form id="email-test-form" class="inline-form"><label>Alumno destinatario<select name="user_id" required><option value="">Selecciona alumno</option>${students.map(u=>`<option value="${u.id}">${esc(u.full_name)} · ${esc(u.email)}</option>`).join('')}</select></label><button class="button primary" type="submit" name="type" value="booking">Probar correo de reserva</button><button class="button ghost" type="submit" name="type" value="cancellation">Probar correo de cancelación</button></form></section><div class="table-wrap" style="margin-top:18px"><table><thead><tr><th>Estado</th><th>Para</th><th>Asunto</th><th>Fecha</th></tr></thead><tbody>${data.emails.length?data.emails.map(e=>`<tr><td><span class="pill">${esc(e.status)}</span></td><td>${esc(e.recipient)}</td><td><strong>${esc(e.subject)}</strong><br><span class="small-text">${esc(e.text_body.slice(0,90))}…</span></td><td>${new Date(e.created_at).toLocaleString('es-CL')}</td></tr>`).join(''):`<tr><td colspan="4" class="muted">Aún no hay correos registrados.</td></tr>`}</tbody></table></div>`;
    bindForm('email-test-form',async(e)=>{e.preventDefault();const f=new FormData(e.currentTarget);const type=e.submitter?.value;try{const data=await api('/api/admin/email-tests',{method:'POST',body:{user_id:Number(f.get('user_id')),type}});toast(data.message,'ok');renderAdminTab();}catch(err){toast(err.message,'bad');}});
  }
}

function studentsTable(students) { return `<div class="table-wrap"><table><thead><tr><th>Alumno</th><th>Créditos</th><th>Vigencia</th><th>Teléfono</th><th></th></tr></thead><tbody>${students.length?students.map(u=>`<tr><td><strong>${esc(u.full_name)}</strong><br>${esc(u.email)}</td><td class="credits">${u.available_credits}/${u.total_credits}</td><td>${formatDate(u.credit_expiry)}</td><td>${esc(u.phone||'—')}</td><td class="align-right"><button class="button ghost small" data-action="open-edit-student" data-id="${u.id}">Editar</button></td></tr>`).join(''):`<tr><td colspan="5" class="muted">No hay alumnos que coincidan.</td></tr>`}</tbody></table></div>`; }
function weekdayName(n){return ['','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'][n]||'';}
function templateRow(t){return `<tr><td><strong>${weekdayName(t.weekday)}</strong></td><td>${t.start_time}–${t.end_time}</td><td><form class="template-form inline-form" data-id="${t.id}"><label>Tipo de entrenamiento<select name="session_type"><option value="training" ${t.session_type==='training'?'selected':''}>Training</option><option value="exclusive" ${t.session_type==='exclusive'?'selected':''}>Exclusive 1:1</option></select></label><label>Cupo<input name="capacity" type="number" min="1" value="${t.capacity}"/></label><label>Créditos<input name="credit_cost" type="number" min="0" value="${t.credit_cost}"/></label><label class="toggle-field"><span>Horario habilitado</span><span class="toggle-switch"><input name="is_active" type="checkbox" ${t.is_active?'checked':''}/><i></i><em>${t.is_active?'Activo':'Inactivo'}</em></span></label><button class="button ghost small" type="submit">Guardar</button></form></td></tr>`;}

function openForgotModal() {
  openModal(`<p class="eyebrow">Recuperar acceso</p><h2>¿Olvidaste tu contraseña?</h2><p class="modal-sub">Ingresa tu correo. Con SMTP configurado se enviará un enlace; en la demo, el código aparece para que puedas probar el flujo.</p><form id="forgot-form" class="stack-gap"><label>Correo electrónico<input name="email" type="email" required/></label><button class="button primary" type="submit">Enviar instrucciones</button></form><div id="forgot-result" style="margin-top:14px"></div>`);
  bindForm('forgot-form',async(e)=>{e.preventDefault();try{const data=await api('/api/auth/forgot-password',{method:'POST',body:Object.fromEntries(new FormData(e.currentTarget).entries())});let note=`<div class="notice ok">${esc(data.message)}</div>`;if(data.demo_reset_token)note+=`<div class="notice" style="margin-top:10px">Código de demo: <strong>${esc(data.demo_reset_token)}</strong><br><button class="button ghost small" style="margin-top:8px" data-action="open-reset" data-token="${data.demo_reset_token}">Usar código ahora</button></div>`;$('#forgot-result').innerHTML=note;}catch(err){$('#forgot-result').innerHTML=`<div class="notice warn">${esc(err.message)}</div>`;}});
}
function openResetModal(token=''){
  openModal(`<p class="eyebrow">Nueva contraseña</p><h2>Restablece tu acceso</h2><p class="modal-sub">Usa el código recibido por correo. La contraseña debe tener letras, números y un signo.</p><form id="reset-form" class="stack-gap"><label>Código<input name="token" required value="${esc(token)}"/></label><label>Nueva contraseña${passwordInput({ required:true, autocomplete:'new-password', placeholder:'Crea una contraseña segura' })}</label><button class="button primary" type="submit">Actualizar contraseña</button></form>`);
  bindForm('reset-form',async(e)=>{e.preventDefault();try{const data=await api('/api/auth/reset-password',{method:'POST',body:Object.fromEntries(new FormData(e.currentTarget).entries())});toast(data.message,'ok');closeModal();}catch(err){toast(err.message,'bad');}});
}
function openStudentModal(user=null){
  const isNew=!user; const u=user||{first_name:'',last_name:'',email:'',phone:'',total_credits:12,available_credits:12,credit_expiry:dateIso(addDays(new Date(),30))};
  openModal(`<p class="eyebrow">${isNew?'Nuevo alumno':'Editar alumno'}</p><h2>${isNew?'Crear perfil de alumno':'Gestionar '+esc(u.full_name)}</h2><p class="modal-sub">${isNew?'Define una contraseña temporal que el alumno podrá cambiar desde su perfil.':'Puedes ajustar saldo, vigencia, contacto o contraseña según corresponda.'}</p><form id="student-form" class="stack-gap"><div class="form-grid"><label>Nombre<input name="first_name" required value="${esc(u.first_name)}"/></label><label>Apellido<input name="last_name" required value="${esc(u.last_name)}"/></label><label class="span-2">Correo<input name="email" type="email" required value="${esc(u.email)}"/></label><label>Teléfono<input name="phone" type="tel" maxlength="18" inputmode="tel" value="${esc(u.phone||'')}" placeholder="+56 9 1234 5678"/></label><label>Contraseña ${isNew?'temporal':''}${passwordInput({ required:isNew, autocomplete:'new-password', placeholder:isNew?'Ej: Alumno*123':'Dejar vacío para conservar' })}</label><label>Créditos totales<input name="total_credits" type="number" min="0" required value="${u.total_credits}"/></label><label>Créditos disponibles<input name="available_credits" type="number" min="0" required value="${u.available_credits}"/></label><label class="span-2">Vigencia<input name="credit_expiry" type="date" required value="${u.credit_expiry}"/></label></div><p class="muted small-text">Contraseña: entre 8 y 16 caracteres, con letra, número y signo.</p><button class="button primary" type="submit">${isNew?'Crear alumno':'Guardar cambios'}</button></form>`);
  bindForm('student-form',async(e)=>{e.preventDefault();const payload=Object.fromEntries(new FormData(e.currentTarget).entries());try{const data=await api(isNew?'/api/admin/users':`/api/admin/users/${u.id}`,{method:isNew?'POST':'PATCH',body:payload});toast(data.message,'ok');closeModal();state.students=null;renderAdminTab();}catch(err){toast(err.message,'bad');}});
}

// Global interactions
document.addEventListener('click', async (event) => {
  // Los botones laterales usan data-view; los accesos internos usan data-nav.
  // Ambos deben pasar por el mismo cambio de vista.
  const target = event.target.closest('[data-action],[data-nav],[data-view]');
  if (!target) return;
  if (target.dataset.view) return switchView(target.dataset.view);
  if (target.dataset.nav) return switchView(target.dataset.nav);
  const action = target.dataset.action;
  if (action === 'toggle-password') {
    const field = target.closest('.password-field');
    const input = field?.querySelector('input');
    if (!input) return;
    const isVisible = input.type === 'text';
    input.type = isVisible ? 'password' : 'text';
    const nowVisible = !isVisible;
    target.setAttribute('aria-pressed', String(nowVisible));
    target.setAttribute('aria-label', nowVisible ? 'Ocultar contraseña' : 'Mostrar contraseña');
    target.setAttribute('title', nowVisible ? 'Ocultar contraseña' : 'Mostrar contraseña');
    target.innerHTML = passwordEyeIcon(nowVisible);
    input.focus({ preventScroll: true });
    return;
  }
  if (action === 'close-modal') {
    if (target.classList.contains('modal-backdrop') && event.target !== target) return;
    return closeModal();
  }
  if (action === 'open-forgot') return openForgotModal();
  if (action === 'open-reset') return openResetModal(target.dataset.token || '');
  if (action === 'reload-view') return renderView();
  if (action === 'prev-week') { state.week=dateIso(addDays(state.week,-7)); state.selectedSlotId=null; return renderSchedule(); }
  if (action === 'next-week') { state.week=dateIso(addDays(state.week,7)); state.selectedSlotId=null; return renderSchedule(); }
  if (action === 'slot-click') { state.selectedSlotId=Number(target.dataset.id); return renderSchedule(); }
  if (action === 'reserve') {
    try { const data=await api('/api/reservations',{method:'POST',body:{slot_id:Number(target.dataset.slot)}});toast(data.message,'ok');renderSchedule(); }catch(err){toast(err.message,'bad');} return;
  }
  if (action === 'cancel') {
    return openConfirmModal({
      title: '¿Cancelar esta reserva?',
      message: 'La sesión será cancelada y, si corresponde, el crédito volverá a la billetera del alumno.',
      confirmText: 'Sí, cancelar reserva',
      onConfirm: async () => {
        const data=await api(`/api/reservations/${target.dataset.booking}`,{method:'DELETE'});
        toast(data.message,'ok');
        await renderSchedule();
      }
    });
  }
  if (action === 'send-renewal') {
    try{const data=await api(`/api/admin/users/${target.dataset.id}/renewal-email`,{method:'POST'});toast(data.message,'ok');}catch(err){toast(err.message,'bad');}return;
  }
  if (action === 'open-create-student') return openStudentModal();
  if (action === 'open-edit-student') { const student=(state.students||[]).find(u=>String(u.id)===String(target.dataset.id)); if(student) openStudentModal(student); return; }
  if (action === 'admin-tab') {state.adminTab=target.dataset.tab; $$('.tab').forEach(t=>t.classList.toggle('active',t.dataset.tab===state.adminTab)); return renderAdminTab();}
  if (action === 'delete-block') return openConfirmModal({title:'¿Eliminar este bloqueo?',message:'Los horarios volverán a estar disponibles según su configuración.',confirmText:'Eliminar bloqueo',onConfirm:async()=>{const data=await api(`/api/admin/blocks/${target.dataset.id}`,{method:'DELETE'});toast(data.message,'ok');if(state.view==='admin')await renderAdminTab();else await renderSchedule();}});
  if (action === 'delete-benefit') return openConfirmModal({title:'¿Eliminar este beneficio?',message:'Esta publicación y su imagen dejarán de estar visibles para los alumnos.',confirmText:'Eliminar beneficio',onConfirm:async()=>{const data=await api(`/api/admin/benefits/${target.dataset.id}`,{method:'DELETE'});toast(data.message,'ok');await renderBenefits();}});
});

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  payload.remember = payload.remember === 'on';
  try {const data=await api('/api/auth/login',{method:'POST',body:payload});state.user=data.user;state.view='home';showApp();}catch(err){toast(err.message,'bad');}
});
$('#open-forgot').addEventListener('click', openForgotModal);
$('#logout-btn').addEventListener('click', async()=>{try{await api('/api/auth/logout',{method:'POST'});}catch{} state.user=null;showAuth();});
$('#mobile-menu').setAttribute('aria-expanded', 'false');
$('#mobile-menu').addEventListener('click', toggleMobileNavigation);
$('#menu-backdrop').addEventListener('click', closeMobileNavigation);
document.addEventListener('keydown',(event)=>{
  if(event.key !== 'Escape') return;
  if ($('#modal-root').innerHTML) closeModal();
  closeMobileNavigation();
});

const resetToken = new URLSearchParams(location.search).get('reset');
loadSession().then(()=>{ if(resetToken) openResetModal(resetToken); });


/* Brillo dorado del mouse: sin animar el resto de la interfaz. */
(function initGoldCursor() {
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
  if (reducedMotion || !finePointer) return;

  const canvas = document.getElementById('goldTrailCanvas');
  const dot = document.getElementById('goldCursorDot');
  const ring = document.getElementById('goldCursorRing');
  if (!canvas || !dot || !ring) return;

  document.body.classList.add('liss-mouse-enabled');
  const ctx = canvas.getContext('2d');
  let dpr = 1;
  let mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  let ringPos = { ...mouse };
  let particles = [];
  let lastTrailAt = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    canvas.style.width = `${window.innerWidth}px`;
    canvas.style.height = `${window.innerHeight}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function addParticle(x, y, burst = false) {
    particles.push({
      x: x + (Math.random() - .5) * (burst ? 28 : 8),
      y: y + (Math.random() - .5) * (burst ? 28 : 8),
      vx: (Math.random() - .5) * (burst ? 3.8 : 1.1),
      vy: (Math.random() - .5) * (burst ? 3.8 : 1.1) - .12,
      size: (burst ? 1.4 : .9) + Math.random() * (burst ? 2.5 : 1.4),
      life: 1,
      hue: 39 + Math.random() * 14
    });
  }

  function burst(x, y) {
    for (let i = 0; i < 22; i += 1) addParticle(x, y, true);
  }

  function updateHover(target) {
    document.body.classList.toggle('liss-cursor-hover', Boolean(target?.closest('button,a,input,select,textarea,label,.slot,.nav-item,.benefit')));
  }

  document.addEventListener('pointermove', (event) => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    mouse = { x: event.clientX, y: event.clientY };
    dot.style.left = `${mouse.x}px`;
    dot.style.top = `${mouse.y}px`;
    const now = performance.now();
    if (now - lastTrailAt > 26) {
      addParticle(mouse.x, mouse.y);
      lastTrailAt = now;
    }
    updateHover(event.target);
  }, { passive: true });

  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    burst(event.clientX, event.clientY);
  }, { passive: true });
  document.addEventListener('pointerout', (event) => {
    if (!event.relatedTarget) document.body.classList.remove('liss-cursor-hover');
  }, { passive: true });
  window.addEventListener('resize', resize, { passive: true });

  function draw() {
    ringPos.x += (mouse.x - ringPos.x) * .18;
    ringPos.y += (mouse.y - ringPos.y) * .18;
    ring.style.left = `${ringPos.x}px`;
    ring.style.top = `${ringPos.y}px`;

    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    particles = particles.filter((p) => p.life > .03);
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += .01;
      p.vx *= .992;
      p.life *= .94;
      ctx.beginPath();
      ctx.fillStyle = `hsla(${p.hue}, 82%, 72%, ${p.life})`;
      ctx.shadowBlur = 12;
      ctx.shadowColor = `hsla(${p.hue}, 86%, 72%, ${p.life})`;
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(draw);
  }

  resize();
  draw();
})();

/* Botones grandes para abrir selectores nativos de fecha y hora. */
(function initLargePickerButtons() {
  function calendarIcon() {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="15" rx="2"></rect><path d="M7.5 3.5v4M16.5 3.5v4M3.5 10h17M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"></path></svg>`;
  }
  function clockIcon() {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"></circle><path d="M12 7v5l3.5 2"></path></svg>`;
  }

  function enhance(root = document) {
    const inputs = [];
    if (root instanceof HTMLInputElement && (root.type === 'date' || root.type === 'time')) inputs.push(root);
    if (root.querySelectorAll) inputs.push(...root.querySelectorAll('input[type="date"], input[type="time"]'));

    inputs.forEach((input) => {
      if (input.closest('.picker-field')) return;
      const type = input.type;
      const wrapper = document.createElement('span');
      wrapper.className = `picker-field picker-${type}`;
      input.parentNode.insertBefore(wrapper, input);
      wrapper.appendChild(input);

      const button = document.createElement('button');
      const isDate = type === 'date';
      button.type = 'button';
      button.className = 'picker-launcher';
      button.title = isDate ? 'Abrir calendario' : 'Seleccionar hora';
      button.setAttribute('aria-label', isDate ? 'Abrir calendario' : 'Seleccionar hora');
      button.innerHTML = isDate ? calendarIcon() : clockIcon();
      button.addEventListener('click', () => {
        input.focus({ preventScroll: true });
        try {
          if (typeof input.showPicker === 'function') input.showPicker();
          else input.click();
        } catch (_) {
          input.click();
        }
      });
      wrapper.appendChild(button);
    });
  }

  enhance();
  const observer = new MutationObserver(() => enhance());
  observer.observe(document.body, { childList: true, subtree: true });
})();
