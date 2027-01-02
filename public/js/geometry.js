// Géométrie des zones, utilisée par le navigateur ET par le serveur. Points : [latitude, longitude].
const Geo = (() => {
  const M = 111320; // mètres par degré (le Gabon est à cheval sur l'équateur)
  const segments = r => r.map((p, i) => [p, r[(i + 1) % r.length]]);
  const inside = (p, ring) => segments(ring).reduce((c, [a, b]) =>
    (a[0] > p[0]) !== (b[0] > p[0]) && p[1] < (b[1] - a[1]) * (p[0] - a[0]) / (b[0] - a[0]) + a[1] ? !c : c, false);
  const distSeg = (p, a, b) => {
    const dy = b[0] - a[0], dx = b[1] - a[1], l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p[1] - a[1]) * dx + (p[0] - a[0]) * dy) / l)) : 0;
    return Math.hypot(p[0] - a[0] - t * dy, p[1] - a[1] - t * dx) * M;
  };
  const onEdge = (p, ring, tol = 3) => segments(ring).some(([a, b]) => distSeg(p, a, b) <= tol);
  const strictly = (p, ring) => inside(p, ring) && !onEdge(p, ring);
  const side = (a, b, c) => Math.sign((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]));
  const cross = (a, b, c, d) => distSeg(a, c, d) > 3 && distSeg(b, c, d) > 3 && distSeg(c, a, b) > 3 && distSeg(d, a, b) > 3 &&
    side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
  const samples = ring => segments(ring).flatMap(([a, b]) => [0, .25, .5, .75].map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));
  const interior = ring => {
    for (let i = 0; i < ring.length; i++) for (let j = i + 1; j < ring.length; j++) for (let k = j + 1; k < ring.length; k++) {
      const p = [(ring[i][0] + ring[j][0] + ring[k][0]) / 3, (ring[i][1] + ring[j][1] + ring[k][1]) / 3];
      if (strictly(p, ring)) return p;
    }
    return null;
  };
  const overlaps = (A, B) => segments(A).some(([a, b]) => segments(B).some(([c, d]) => cross(a, b, c, d))) ||
    samples(A).some(p => strictly(p, B)) || samples(B).some(p => strictly(p, A)) ||
    [[A, B], [B, A]].some(([x, y]) => { const p = interior(x); return !!p && strictly(p, y); });
  const twisted = r => {
    const s = segments(r), n = r.length;
    return s.some(([a, b], i) => s.some(([c, d], j) => j > i + 1 && !(i === 0 && j === n - 1) && cross(a, b, c, d))) ||
      r.some((p, i) => s.some(([a, b], j) => j !== i && j !== (i + n - 1) % n && distSeg(p, a, b) <= 3));
  };
  const within = (ring, containers, tol) => samples(ring).every(p => containers.some(c => inside(p, c) || onEdge(p, c, tol)));

  // Renvoie un message d'erreur, ou null si la zone est acceptable
  function check(data, records, provinces) {
    const { level, name, ring, province, parent } = data;
    if (!['secteur', 'ilot'].includes(level) || !String(name || '').trim()) return 'Nom ou niveau manquant';
    if (!Array.isArray(ring) || ring.length < 3 || ring.length > 200 ||
        !ring.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) return 'Tracez au moins 3 points';
    if (!provinces[province]) return 'Province inconnue';
    if (twisted(ring) || !interior(ring)) return 'Le tracé se croise ou n\'a pas de surface';
    const zones = records.filter(r => r.type === 'zone' && r.status !== 'archive');
    let siblings = zones.filter(z => z.data.level === 'secteur' && z.data.province === province);
    if (level === 'secteur') {
      if (!within(ring, provinces[province], 1000)) return 'Le secteur sort de la province';
    } else {
      const sector = siblings.find(z => z.id === parent);
      if (!sector || sector.data.province !== province) return 'Secteur introuvable';
      if (!within(ring, [sector.data.ring], 5)) return 'L\'îlot sort du secteur';
      siblings = zones.filter(z => z.data.level === 'ilot' && z.data.parent === parent);
    }
    const hit = siblings.find(z => overlaps(ring, z.data.ring));
    return hit ? `Chevauchement avec « ${hit.data.name} »` : null;
  }
  return { inside, overlaps, check };
})();
if (typeof module !== 'undefined') module.exports = Geo;
