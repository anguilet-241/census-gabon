const $ = s => document.querySelector(s);
let me = null, records = [], view = 'all', type = 'menage', position = null;

const PROVINCES = { estuaire: 'Estuaire', 'haut-ogooue': 'Haut-Ogooué', 'moyen-ogooue': 'Moyen-Ogooué', ngounie: 'Ngounié', nyanga: 'Nyanga', 'ogooue-ivindo': 'Ogooué-Ivindo', 'ogooue-lolo': 'Ogooué-Lolo', 'ogooue-maritime': 'Ogooué-Maritime', 'woleu-ntem': 'Woleu-Ntem' };
const ROLES = { admin: 'Admin', administration: 'Administration', agent: 'Agent' };
const CRESTS = {
  'ogooue-maritime': '/img/armoiries-ogooue-maritime.png',
  'nyanga': '/img/armoiries-nyanga.png',
  'haut-ogooue': '/img/armoiries-haut-ogooue.png',
  'ogooue-lolo': '/img/armoiries-ogooue-lolo.png',
  'woleu-ntem': '/img/armoiries-woleu-ntem.png',
  'estuaire': '/img/armoiries-estuaire.png',
  'moyen-ogooue': '/img/armoiries-moyen-ogooue.png',
  'ogooue-ivindo': '/img/armoiries-ogooue-ivindo.png',
  'ngounie': '/img/armoiries-ngounie.png'
};
const crestSrc = p => CRESTS[p] || document.querySelector('#seal').src;
function showProfile(me) {
  const where = PROVINCES[me.province] || 'National';
  $('#crest').src = $('#bigCrest').src = crestSrc(me.province);
  $('#crest').alt = $('#bigCrest').alt = `Armoiries : ${where}`;
  const name = me.email.split('@')[0];
  $('#zoneCrest').dataset.province = me.province || ''; $('#zoneCrest').src = crestSrc(me.province); $('#zoneCrest').alt = `Armoiries : ${where}`; $('#zoneName').textContent = where.toUpperCase();
  $('#who').textContent = `${ROLES[me.role]} ${name}`; $('#where').textContent = where;
  $('#details').textContent = `${me.email}\n${ROLES[me.role]}\n${where}`;
  $('#hello').textContent = `Bonjour, ${ROLES[me.role]} ${name}`;
}
for (const [value, label] of Object.entries(PROVINCES)) $('#userForm [name=province]').add(new Option(label, value));

const ICONS = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  pin: 'M12 13a3 3 0 100-6 3 3 0 000 6zM12 2c-4 0-7 3-7 7 0 5 7 12 7 12s7-7 7-12c0-4-3-7-7-7z',
  bell: 'M6 16V10a6 6 0 0112 0v6l2 2H4zM10 21h4',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  form: 'M6 3h9l4 4v14H6zM9 9h6M9 13h6M9 17h4',
  building: 'M4 21V5l8-2v18M12 8h8v13M2 21h20M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2',
  alert: 'M12 3l10 18H2zM12 10v5M12 18v.5',
  folder: 'M3 6h6l2 3h10v11H3z',
  check: 'M6 3h12v18H6zM9 13l2 2 4-5',
  bed: 'M3 20V8M3 16h18v4M21 16v-4H8v4M12 3v6M9 6h6'
};
const svg = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
document.querySelectorAll('svg[data-icon]').forEach(s => { s.outerHTML = svg(s.dataset.icon); });

// [libellé, icône, mode, type ou vue]
const ACTIONS = [
  ['Démarrer une enquête / Nouveau ménage', 'form', 'new', 'menage'],
  ['Cartographie des îlots / GPS', 'pin', 'map'],
  ['Scanner Architectural 3D / Numérotation par Sticker', 'building', 'new', 'batiment', 'Le scanner 3D n\'est pas encore disponible : saisissez le numéro du sticker.'],
  ['Interventions / Manqués & Erreurs / Alerte Gendarmerie', 'alert', 'new', 'signalement', 'Aucune alerte n\'est envoyée à la gendarmerie. En cas d\'urgence, contactez-la directement.'],
  ['Questionnaires en pause / Archivés', 'folder', 'show', 'pause'],
  ['Cadastre & Propriété / Litiges', 'pin', 'new', 'cadastre']
];
const QUICK = [
  ['Recenser Ménage', 'home', 'new', 'menage'],
  ['Points d\'intérêt / Îlots', 'pin', 'show', 'ilot'],
  ['Sauts / Questions omises', 'alert', 'show', 'omis'],
  ['Validation Superviseur', 'check', 'show', 'valider'],
  ['Disponibilité Lits Hôpitaux', 'bed', 'new', 'lits']
];
const TITLES = { all: 'Dernières fiches', ilot: 'Îlots', signalement: 'Signalements', pause: 'En pause et archivés', omis: 'Fiches sans notes ou sans GPS', valider: 'Fiches à valider' };
const FILTERS = {
  all: r => r.type !== 'zone',
  ilot: r => r.type === 'zone' && r.data.level === 'ilot' && r.status !== 'archive',
  pause: r => r.type !== 'zone' && ['en_pause', 'archive'].includes(r.status),
  omis: r => r.type !== 'zone' && (!r.data.gps || !r.data.notes),
  valider: r => r.type !== 'zone' && r.status === 'complet'
};

async function api(url, method = 'GET', body) {
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && url !== '/api/login') showLogin();
    throw new Error(data.error || 'La requête a échoué.');
  }
  return data;
}
const showLogin = () => { $('#app').hidden = true; $('#change').hidden = true; $('#dlg').close(); $('#userDlg').close(); $('#mapDlg').close(); $('#zoneDlg').close(); $('#profil').hidePopover(); $('#login').hidden = false; };
async function showApp() {
  me = await api('/api/me');
  if (me.mustChange) { $('#login').hidden = true; $('#app').hidden = true; $('#change').hidden = false; return; }
  $('#change').hidden = true;
  $('#addUser').hidden = me.role !== 'admin';
  showProfile(me);
  records = await api('/api/records');
  $('#login').hidden = true; $('#app').hidden = false;
  render();
}

function el(tag, text) { const e = document.createElement(tag); e.textContent = text; return e; }

function render() {
  const count = (t, s) => records.filter(r =>
    (t === 'ilot'
      ? r.type === 'zone' && r.data.level === 'ilot' && r.status !== 'archive'
      : r.type === t) && (!s || s.includes(r.status))).length;
  const set = (id, n) => { $(id).textContent = $('#eye').ariaPressed === 'true' ? '•••' : n; };
  set('#nMen', count('menage')); set('#nIlot', count('ilot'));
  set('#nDone', count('menage', ['complet', 'valide'])); set('#nPause', count('menage', ['en_pause']));
  set('#nBat', count('batiment')); set('#nVeh', count('vehicule'));
  const alerts = count('signalement', ['ouvert']);
  $('#badge').textContent = alerts; $('#badge').hidden = !alerts;
  $('#listTitle').textContent = TITLES[view];
  const q = $('#search').value.toLowerCase();
  const rows = records.filter(r =>
    (FILTERS[view] ? FILTERS[view](r) : r.type !== 'zone' && r.type === view) &&
    JSON.stringify([r.type, r.data]).toLowerCase().includes(q));
  $('#list').replaceChildren(...rows.map(item));
  if (!rows.length) $('#list').append(el('li', 'Aucune fiche.'));
}

function item(r) {
  const li = el('li', '');
  if (r.type === 'zone') {
    const level = r.data.level === 'ilot' ? 'Îlot' : 'Secteur';
    li.append(el('span', `${level} · ${r.data.name} · ${PROVINCES[r.data.province] || r.data.province} · ${r.status}`));
  } else {
    const gps = r.data.gps ? ` · GPS ${r.data.gps}` : '';
    li.append(el('span', `${r.type} · ${r.data.nom} · ${r.data.zone} · ${r.status}${gps}${r.data.notes ? ' · ' + r.data.notes : ''}`));
  }
  const next = { complet: ['Valider', 'valide'], valide: ['Archiver', 'archive'], en_pause: ['Reprendre et terminer', 'complet'], ouvert: ['Résoudre', 'resolu'] }[r.status];
  const canAdvance = me.role !== 'agent' ||
    (r.created_by === me.email && ['en_pause', 'ouvert'].includes(r.status));
  if (next && canAdvance) {
    const b = el('button', next[0]);
    b.onclick = async () => {
      try { await api('/api/records/' + r.id, 'PATCH', { status: next[1] }); await showApp(); }
      catch (e) { alert(e.message); }
    };
    li.append(b);
  }
  return li;
}

function openForm(t, label, warning) {
  type = t; position = null;
  $('#recordForm').reset(); $('#pos').textContent = ''; $('#dlgTitle').textContent = label;
  $('#warn').textContent = warning || ''; $('#warn').hidden = !warning;
  $('#dlg').showModal();
}
function show(v) { view = v; render(); $('#listBox').scrollIntoView({ behavior: 'smooth' }); }
for (const [box, items] of [['#actions', ACTIONS], ['#quick', QUICK]]) {
  for (const [label, icon, mode, target, warning] of items) {
    const b = el('button', '');
    b.type = 'button';
    b.innerHTML = `<i>${svg(icon)}</i>`;
    b.append(el('span', label));
    b.onclick = () => mode === 'map' ? openMap() : mode === 'show' ? show(target) : openForm(target, label, warning);
    $(box).append(b);
  }
}
document.querySelectorAll('[data-new]').forEach(b => b.onclick = () => openForm(b.dataset.new, b.dataset.new === 'batiment' ? 'Bâtiments & Étages' : 'Recenser un véhicule'));
$('.zone').onclick = () => openMap();
$('.zone').onkeydown = e => { if (e.key === 'Enter') openMap(); };
$('#eye').onclick = () => { $('#eye').ariaPressed = String($('#eye').ariaPressed !== 'true'); render(); };
$('#bell').onclick = () => show('signalement');

$('#gps').onclick = () => navigator.geolocation.getCurrentPosition(
  p => { position = `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`; $('#pos').textContent = position; },
  () => { $('#pos').textContent = 'Position indisponible'; });

$('#recordForm').onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  const status = f.get('pause') ? 'en_pause' : type === 'signalement' ? 'ouvert' : 'complet';
  try {
    await api('/api/records', 'POST', { type, status, data: { nom: f.get('nom'), zone: f.get('zone'), notes: f.get('notes'), gps: position } });
    $('#dlg').close(); await showApp();
  } catch (err) { alert(err.message); }
};
$('#cancel').onclick = () => $('#dlg').close();
$('#search').oninput = render;
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
  if (b.closest('footer') && b.dataset.view === 'all') { view = 'all'; render(); scrollTo({ top: 0, behavior: 'smooth' }); }
  else if (b.closest('footer') && b.dataset.view === 'ilot') openMap();
  else show(b.dataset.view);
});
$('#loginForm').onsubmit = async e => {
  e.preventDefault(); $('#loginError').textContent = '';
  try { await api('/api/login', 'POST', Object.fromEntries(new FormData(e.target))); e.target.reset(); await showApp(); }
  catch (err) { $('#loginError').textContent = err.message; }
};
$('#changeForm').onsubmit = async e => {
  e.preventDefault(); $('#changeError').textContent = '';
  const f = new FormData(e.target);
  if (f.get('password') !== f.get('confirm')) return void ($('#changeError').textContent = 'Les deux saisies sont différentes.');
  try { await api('/api/password', 'POST', { password: f.get('password') }); e.target.reset(); await showApp(); }
  catch (err) { $('#changeError').textContent = err.message; }
};
$('#addUser').onclick = () => { $('#profil').hidePopover(); $('#userForm').reset(); $('#userError').textContent = ''; $('#userDlg').showModal(); };
$('#userCancel').onclick = () => $('#userDlg').close();
$('#userForm').onsubmit = async e => {
  e.preventDefault();
  try {
    await api('/api/users', 'POST', Object.fromEntries(new FormData(e.target)));
    $('#userDlg').close(); alert('Compte créé avec le mot de passe par défaut.');
  } catch (err) { $('#userError').textContent = err.message; }
};
$('#logout').onclick = async () => { await api('/api/logout', 'POST'); records = []; showLogin(); };

const noSeal = () => { $('#seal').hidden = true; $('#nophoto').style.display = 'block'; };
$('#seal').onerror = noSeal;
if ($('#seal').complete && !$('#seal').naturalWidth) noSeal();

setTimeout(async () => {
  try { await showApp(); } catch { showLogin(); }
  $('#intro').classList.add('done');
}, 3500);
