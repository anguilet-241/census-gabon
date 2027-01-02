let GEO_DATA;
// Carte : Afrique → Gabon (provinces) → province (secteurs) → secteur (îlots) → îlot
const view2 = { lat: 2, lon: 17, z: 3 };
const tiles = new Map(), failedTiles = new Map(), box = $('#map'), layer = $('#tiles'), overlay = $('#overlay');
let nav = { level: 'afrique' }, drawing = null, picked = null, mine = null, agents = [];

const world = () => 256 * 2 ** view2.z;
const toXY = ([lat, lon]) => {
  const s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360 * world(), (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world()];
};
const toLatLon = (x, y) => [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / world()))) * 180 / Math.PI, x / world() * 360 - 180];
const origin = () => { const [x, y] = toXY([view2.lat, view2.lon]); return [x - box.clientWidth / 2, y - box.clientHeight / 2]; };
const screen = (p, [ox, oy]) => { const [x, y] = toXY(p); return [x - ox, y - oy]; };
const zones = (level, test = () => true) => records.filter(r => r.type === 'zone' && r.status !== 'archive' && r.data.level === level && test(r.data));
const zoneById = id => records.find(r => r.id === id);
const manager = () => me && (me.role === 'admin' || (me.role === 'administration' && me.province === nav.province));
const center = ring => [0, 1].map(i => (Math.min(...ring.map(p => p[i])) + Math.max(...ring.map(p => p[i]))) / 2);

function fit(rings) {
  const pts = rings.flat(), lats = pts.map(p => p[0]), lons = pts.map(p => p[1]);
  const a = [Math.max(...lats), Math.min(...lons)], b = [Math.min(...lats), Math.max(...lons)];
  for (view2.z = 18; view2.z > 3; view2.z--) {
    const [x1, y1] = toXY(a), [x2, y2] = toXY(b);
    if (x2 - x1 < box.clientWidth * .88 && y2 - y1 < box.clientHeight * .88) break;
  }
  [view2.lat, view2.lon] = center(pts);
  draw();
}

function drawTiles(o) {
  if (nav.level === 'afrique' && view2.z < 8) {
    for (const img of tiles.values()) img.remove();
    tiles.clear();
    $('#mapError').hidden = true;
    return;
  }
  const [ox, oy] = o, n = 2 ** view2.z, seen = new Set();
  for (let x = Math.floor(ox / 256); x * 256 < ox + box.clientWidth; x++) {
    for (let y = Math.floor(oy / 256); y * 256 < oy + box.clientHeight; y++) {
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const key = `${view2.z}/${y}/${x}`; seen.add(key);
      if ((failedTiles.get(key) || 0) > Date.now()) continue;
      failedTiles.delete(key);
      let img = tiles.get(key);
      if (!img) {
        img = new Image(); img.alt = ''; img.draggable = false;
        img.onload = () => { failedTiles.delete(key); $('#mapError').hidden = true; };
        img.onerror = () => { failedTiles.set(key, Date.now() + 30000); $('#mapError').hidden = false; img.remove(); tiles.delete(key); };
        img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${key}`;
        tiles.set(key, img); layer.append(img);
      }
      img.style.transform = `translate(${Math.round(x * 256 - ox)}px,${Math.round(y * 256 - oy)}px)`;
    }
  }
  for (const [key, img] of tiles) if (!seen.has(key)) { img.remove(); tiles.delete(key); }
}

function shape(tag, attrs, text) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text) e.textContent = text;
  overlay.append(e);
}
const pathOf = (rings, o, close = true) => rings.map(r => 'M' + r.map(p => screen(p, o).map(v => v.toFixed(1)).join(' ')).join('L') + (close ? 'Z' : '')).join('');
const label = (p, o, text, cls = '') => { const [x, y] = screen(p, o); shape('text', { x, y, class: cls }, text); };
const dot = (p, o, cls, title) => { const [x, y] = screen(p, o); shape('circle', { cx: x, cy: y, r: 7, class: cls }, title); };

function draw() {
  const o = origin(); drawTiles(o); overlay.replaceChildren();
  // Cours d'eau dessinés sous le masque : ils s'arrêtent à la frontière
  if (nav.level !== 'afrique') shape('path', { d: pathOf(GEO_DATA.rivers, o, false), class: 'river' });
  // Masque : seul le Gabon reste visible
  const big = `M-9999 -9999H${box.clientWidth + 9999}V${box.clientHeight + 9999}H-9999Z`;
  shape('path', { d: big + pathOf(GEO_DATA.gabon, o), class: 'mask', 'fill-rule': 'evenodd' });
  if (nav.level === 'afrique') shape('path', { d: pathOf(GEO_DATA.africa, o), class: 'africa' });
  shape('path', { d: pathOf(GEO_DATA.gabon, o), class: 'border' });

  if (nav.level === 'afrique') label([-0.6, 11.7], o, 'GABON', 'big');
  if (nav.level === 'provinces') for (const [key, rings] of Object.entries(GEO_DATA.provinces)) {
    shape('path', { d: pathOf(rings, o), class: 'province' });
    label(center(rings[0]), o, PROVINCES[key]);
  }
  if (nav.province && nav.level !== 'provinces')
    shape('path', { d: pathOf(GEO_DATA.provinces[nav.province], o), class: 'border' });
  const shown = nav.level === 'province' ? zones('secteur', d => d.province === nav.province)
    : nav.sector ? zones('ilot', d => d.parent === nav.sector) : [];
  if (nav.sector) shape('path', { d: pathOf([zoneById(nav.sector).data.ring], o), class: 'parent' });
  for (const z of shown) {
    const cls = z.id === nav.ilot ? 'zone-shape selected' : z.data.agent === me.email ? 'zone-shape mine' : 'zone-shape';
    shape('path', { d: pathOf([z.data.ring], o), class: cls });
    label(center(z.data.ring), o, z.data.name);
  }
  if (nav.sector) for (const r of records) if (r.type !== 'zone' && r.data.gps) dot(r.data.gps.split(',').map(Number), o, 'fiche', `${r.data.nom}`);
  if (drawing) {
    if (drawing.length > 1) shape('path', { d: pathOf([drawing], o, drawing.length > 2), class: 'draft' });
    drawing.forEach(p => dot(p, o, 'vertex', ''));
  }
  if (mine) dot(mine, o, 'moi', 'Votre position');
  if (picked && !drawing) dot(picked, o, 'choix', 'Point choisi');
}

function refresh(info) {
  const { level, province, sector, ilot } = nav;
  $('#crumbs').textContent = ['Afrique', level !== 'afrique' && 'Gabon', province && PROVINCES[province],
    sector && zoneById(sector).data.name, ilot && zoneById(ilot).data.name].filter(Boolean).join(' › ');
  $('#back').hidden = level === 'afrique';
  $('#trace').hidden = !!drawing || !manager() || !['province', 'secteur'].includes(level);
  $('#trace').textContent = level === 'province' ? 'Tracer un secteur' : 'Tracer un îlot';
  $('#undo').hidden = $('#finish').hidden = $('#abort').hidden = !drawing;
  $('#remove').hidden = !!drawing || !manager() || !['secteur', 'ilot'].includes(level);
  $('#here').hidden = !!drawing || !ilot || !picked;
  const hints = { afrique: 'Touchez le Gabon pour entrer.', provinces: 'Touchez une province.', province: 'Touchez un secteur de dénombrement.', secteur: 'Touchez un îlot.', ilot: '' };
  let text = info || hints[level];
  if (!info && ilot) {
    const d = zoneById(ilot).data, n = records.filter(r => r.type !== 'zone' && r.data.gps && Geo.inside(r.data.gps.split(',').map(Number), d.ring)).length;
    text = `${d.name} · Agent : ${d.agent || 'non attribué'} · ${n} fiche(s). Touchez un point pour ajouter une fiche.`;
  } else if (!info && sector) text = `Agent du secteur : ${zoneById(sector).data.agent || 'non attribué'}. ${hints[level]}`;
  $('#mapInfo').textContent = text;
  draw();
}

function go(level, extra = {}) {
  nav = { level, province: nav.province, sector: nav.sector, ilot: null, ...extra };
  if (level === 'afrique' || level === 'provinces') nav.province = null;
  if (!['secteur', 'ilot'].includes(level)) nav.sector = null;
  drawing = picked = null;
  $('#mapZone').value = nav.province || 'gabon';
  if (level === 'afrique') { Object.assign(view2, { lat: 2, lon: 17, z: 3 }); refresh(); }
  else {
    fit(nav.ilot ? [zoneById(nav.ilot).data.ring] : nav.sector ? [zoneById(nav.sector).data.ring]
      : nav.province ? GEO_DATA.provinces[nav.province] : GEO_DATA.gabon);
    refresh();
  }
}

async function openMap() {
  if (!$('#mapDlg').open) $('#mapDlg').showModal();
  try { GEO_DATA ||= await window.CENSUS_GEO_DATA; }
  catch (error) { $('#mapInfo').textContent = error.message; return; }
  nav = { level: 'afrique' }; go('afrique');
  agents = [];
  if (me.role !== 'agent') {
    try { agents = await api('/api/users'); }
    catch (error) { refresh(error.message); }
  }
}

function tap(x, y) {
  const o = origin(), point = toLatLon(o[0] + x, o[1] + y);
  const near = p => { const [a, b] = screen(p, o); return Math.hypot(a - x, b - y); };
  const hit = list => list.find(z => Geo.inside(point, z.data.ring));
  if (drawing) {
    const level = nav.level === 'province' ? zones('secteur') : [...zones('ilot', d => d.parent === nav.sector), zoneById(nav.sector)];
    // Aimantation : les zones voisines partagent exactement la même limite
    const snap = level.flatMap(z => z.data.ring).find(p => near(p) < 14);
    drawing.push(snap || [+point[0].toFixed(6), +point[1].toFixed(6)]);
    return refresh(`${drawing.length} point(s). Suivez les routes et cours d'eau, puis « Terminer ».`);
  }
  if (nav.level === 'afrique') {
    if (near([-0.6, 11.7]) < 45 || GEO_DATA.gabon.some(r => Geo.inside(point, r))) go('provinces');
  } else if (nav.level === 'provinces') {
    const found = Object.entries(GEO_DATA.provinces).find(([, rings]) => rings.some(r => Geo.inside(point, r)));
    if (found) go('province', { province: found[0] });
  } else if (nav.level === 'province') {
    const s = hit(zones('secteur', d => d.province === nav.province));
    if (s) go('secteur', { sector: s.id });
  } else {
    const i = hit(zones('ilot', d => d.parent === nav.sector));
    if (i && i.id !== nav.ilot) return go('ilot', { ilot: i.id });
    if (nav.ilot && Geo.inside(point, zoneById(nav.ilot).data.ring)) { picked = point; refresh(); }
  }
}

const fingers = new Map(); let moved = 0, spread = 0;
const distance = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
function zoom(step) { view2.z = Math.max(3, Math.min(18, view2.z + step)); draw(); }
function pan(dx, dy) { const [x, y] = toXY([view2.lat, view2.lon]); [view2.lat, view2.lon] = toLatLon(x - dx, Math.max(0, Math.min(world(), y - dy))); draw(); }
box.onpointerdown = e => {
  if (e.target.closest('.tools')) return;
  box.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 1) moved = 0; else { moved = 99; spread = distance(); }
};
box.onpointermove = e => {
  const p = fingers.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (fingers.size === 1) { moved += Math.abs(dx) + Math.abs(dy); if (moved > 8) pan(dx, dy); return; }
  const d = distance();
  if (d > spread * 1.5 || d < spread / 1.5) { zoom(d > spread ? 1 : -1); spread = d; }
};
box.onpointercancel = e => fingers.delete(e.pointerId);
box.onpointerup = e => {
  if (!fingers.delete(e.pointerId) || moved > 8) return;
  const r = box.getBoundingClientRect();
  tap(e.clientX - r.left, e.clientY - r.top);
};
box.onwheel = e => { e.preventDefault(); zoom(e.deltaY < 0 ? 1 : -1); };

for (const [value, name] of [['gabon', 'Tout le Gabon'], ...Object.entries(PROVINCES)]) $('#mapZone').add(new Option(name, value));
$('#mapZone').onchange = e => e.target.value === 'gabon' ? go('provinces') : go('province', { province: e.target.value });
$('#back').onclick = () => {
  if (nav.level === 'ilot') go('secteur');
  else if (nav.level === 'secteur') go('province');
  else go(nav.level === 'province' ? 'provinces' : 'afrique');
};
$('#zoomIn').onclick = () => zoom(1);
$('#zoomOut').onclick = () => zoom(-1);
$('#mapClose').onclick = () => $('#mapDlg').close();
$('#trace').onclick = () => { drawing = []; picked = null; refresh('Touchez la carte pour poser chaque coin de la limite.'); };
$('#undo').onclick = () => { drawing.pop(); refresh(); };
$('#abort').onclick = () => { drawing = null; refresh(); };

const zoneData = name => ({ level: nav.level === 'province' ? 'secteur' : 'ilot', name, ring: drawing,
  province: nav.province, parent: nav.sector || null });
$('#finish').onclick = () => {
  const error = Geo.check(zoneData('test'), records, GEO_DATA.provinces);
  if (error) return refresh(error);
  const select = $('#zoneForm [name=agent]');
  select.replaceChildren(new Option('Non attribué', ''), ...agents.filter(a => a.role === 'agent' && a.province === nav.province).map(a => new Option(a.email, a.email)));
  $('#zoneForm [name=name]').value = ''; $('#zoneError').textContent = '';
  $('#zoneDlg').showModal();
};
$('#zoneCancel').onclick = () => $('#zoneDlg').close();
$('#zoneForm').onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api('/api/records', 'POST', { type: 'zone', status: 'valide', data: { ...zoneData(f.get('name').trim()), agent: f.get('agent') } });
    records = await api('/api/records');
    $('#zoneDlg').close(); drawing = null; refresh('Zone enregistrée.');
  } catch (err) { $('#zoneError').textContent = err.message; }
};
$('#remove').onclick = async () => {
  const z = zoneById(nav.ilot || nav.sector);
  if (!confirm(`Supprimer la zone « ${z.data.name} » ?`)) return;
  try {
    await api('/api/records/' + z.id, 'PATCH', { status: 'archive' });
    records = await api('/api/records');
    go(nav.ilot ? 'secteur' : 'province');
  } catch (err) { refresh(err.message); }
};
$('#locate').onclick = () => {
  const fail = () => { $('#mapInfo').textContent = 'Position indisponible : autorisez la localisation.'; };
  if (!navigator.geolocation) return fail();
  $('#mapInfo').textContent = 'Recherche de votre position…';
  navigator.geolocation.getCurrentPosition(p => {
    mine = [p.coords.latitude, p.coords.longitude];
    if (nav.level === 'afrique') nav.level = 'provinces';
    Object.assign(view2, { lat: mine[0], lon: mine[1], z: 17 });
    if (nav.ilot && Geo.inside(mine, zoneById(nav.ilot).data.ring)) picked = mine;
    refresh(`Votre position (précision ${Math.round(p.coords.accuracy)} m)`);
  }, fail, { enableHighAccuracy: true, timeout: 20000 });
};
$('#here').onclick = () => {
  const gps = `${picked[0].toFixed(6)}, ${picked[1].toFixed(6)}`, name = zoneById(nav.ilot).data.name;
  $('#mapDlg').close();
  openForm('menage', 'Nouveau ménage');
  position = gps; $('#pos').textContent = gps; $('#recordForm [name=zone]').value = name;
};
addEventListener('resize', () => { if ($('#mapDlg').open) draw(); });
