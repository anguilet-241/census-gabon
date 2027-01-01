const $ = s => document.querySelector(s);
let records = [], view = 'all', type = 'menage', position = null;

const ACTIONS = [
  ['Démarrer une enquête / Nouveau ménage', 'menage', 'new'],
  ['Cartographie des îlots / GPS', 'ilot', 'new'],
  ['Bâtiments et étages', 'batiment', 'new'],
  ['Recenser un véhicule', 'vehicule', 'new'],
  ['Interventions / Manqués et erreurs', 'signalement', 'new'],
  ['Cadastre et propriété / Litiges', 'cadastre', 'new'],
  ['Disponibilité des lits d\'hôpitaux', 'lits', 'new'],
  ['Questionnaires en pause / Archivés', 'pause', 'show']
];

async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: body && { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) {
    if (r.status === 401 && url !== '/api/login') showLogin();
    throw new Error(data.error);
  }
  return data;
}
const showLogin = () => { $('#app').hidden = true; $('#change').hidden = true; $('#dlg').close(); $('#login').hidden = false; };
async function showApp() {
  const me = await api('/api/me');
  if (me.mustChange) { $('#login').hidden = true; $('#app').hidden = true; $('#change').hidden = false; return; }
  $('#change').hidden = true;
  $('#addUser').hidden = me.role !== 'admin';
  $('#hello').textContent = me.role === 'admin' ? 'Bonjour, Administrateur' : 'Bonjour, Agent';
  records = await api('/api/records');
  $('#login').hidden = true; $('#app').hidden = false;
  render();
}

function el(tag, text) { const e = document.createElement(tag); e.textContent = text; return e; }

function render() {
  const count = (t, s) => records.filter(r => r.type === t && (!s || s.includes(r.status))).length;
  $('#stats').replaceChildren(...[
    ['Ménages recensés', count('menage')], ['Îlots', count('ilot')],
    ['Complétés', count('menage', ['complet', 'valide'])], ['En pause', count('menage', ['en_pause'])],
    ['Bâtiments', count('batiment')], ['Véhicules', count('vehicule')]
  ].map(([label, n]) => { const d = el('div', label); d.append(el('strong', n)); return d; }));

  const q = $('#search').value.toLowerCase();
  const rows = records.filter(r =>
    (view === 'all' || (view === 'pause' ? ['en_pause', 'archive'].includes(r.status) : r.type === view)) &&
    JSON.stringify([r.type, r.data]).toLowerCase().includes(q));
  $('#list').replaceChildren(...rows.map(item));
  if (!rows.length) $('#list').append(el('li', 'Aucune fiche.'));
}

function item(r) {
  const li = el('li', '');
  const gps = r.data.gps ? ` · GPS ${r.data.gps}` : '';
  li.append(el('span', `${r.type} · ${r.data.nom} · ${r.data.zone} · ${r.status}${gps}${r.data.notes ? ' · ' + r.data.notes : ''}`));
  const next = { complet: ['Valider', 'valide'], valide: ['Archiver', 'archive'], en_pause: ['Reprendre et terminer', 'complet'], ouvert: ['Résoudre', 'resolu'] }[r.status];
  if (next) {
    const b = el('button', next[0]);
    b.onclick = async () => {
      try { await api('/api/records/' + r.id, 'PATCH', { status: next[1] }); await showApp(); }
      catch (e) { alert(e.message); }
    };
    li.append(b);
  }
  return li;
}

for (const [label, t, mode] of ACTIONS) {
  const b = el('button', label);
  b.onclick = () => {
    if (mode === 'show') { view = t; render(); $('#listBox').scrollIntoView(); return; }
    type = t; position = null;
    $('#recordForm').reset(); $('#pos').textContent = ''; $('#dlgTitle').textContent = label;
    $('#dlg').showModal();
  };
  $('#actions').append(b);
}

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
document.querySelectorAll('footer button').forEach(b => b.onclick = () => { view = b.dataset.view; render(); });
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
$('#addUser').onclick = async () => {
  const email = prompt('E-mail du nouvel agent :');
  if (!email) return;
  try {
    const account = await api('/api/users', 'POST', { email });
    alert(`Compte créé. Mot de passe temporaire : ${account.temporaryPassword}\nTransmettez-le à l’agent par un canal sûr. Il devra le changer à sa première connexion.`);
  }
  catch (err) { alert(err.message); }
};
$('#logout').onclick = async () => { await api('/api/logout', 'POST'); records = []; showLogin(); };

const noSeal = () => { $('#seal').hidden = true; $('#nophoto').style.display = 'block'; };
$('#seal').onerror = noSeal;
if ($('#seal').complete && !$('#seal').naturalWidth) noSeal();

setTimeout(async () => {
  try { await showApp(); } catch { showLogin(); }
  $('#intro').classList.add('done');
}, 3500);
