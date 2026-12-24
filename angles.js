/* Mesure d'un angle avec les capteurs du téléphone, dans les bilans avant et après et au test intermédiaire (suffixe 3). Une mesure par test, « Refaire » si elle est ratée. */
'use strict';
(() => {
  const rad = Math.PI / 180;
  // Orientation du téléphone (angles W3C Z-X'-Y'') -> quaternion [w,x,y,z] dans le repère de la pièce.
  function quat(a, b, g) {
    const x = b * rad / 2, y = g * rad / 2, z = a * rad / 2, cX = Math.cos(x), cY = Math.cos(y), cZ = Math.cos(z), sX = Math.sin(x), sY = Math.sin(y), sZ = Math.sin(z);
    return [cX * cY * cZ - sX * sY * sZ, sX * cY * cZ - cX * sY * sZ, cX * sY * cZ + sX * cY * sZ, cX * cY * sZ + sX * sY * cZ];
  }
  const vertical = ([w, x, y, z]) => [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
  function inclinaison(q0, q1) { const a = vertical(q0), b = vertical(q1); return Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) / rad; }
  // Rotation autour de la verticale entre deux orientations.
  function rotation(q0, q1) {
    const [a, b, c, d] = q1, [e, f, g, h] = [q0[0], -q0[1], -q0[2], -q0[3]];
    let r = 2 * Math.atan2(a * h + b * g - c * f + d * e, a * e - b * f - c * g - d * h) / rad;
    if (r > 180) r -= 360; if (r < -180) r += 360; return Math.abs(r);
  }
  const JAMBE = 'Téléphone sur le devant du tibia, dans la longueur. L\'autre jambe reste au sol.';
  const DOS = 'Assis, téléphone à la verticale sur le sternum, bras croisés par-dessus. Bassin fixe, face à l\'avant au départ.';
  const SANGLE = 'Même position, sangle sous le pied : le client s\'aide lui-même, sans forcer. S\'arrêter dès que ça tire nettement.';
  const TESTS = { jambeDa: { calcul: inclinaison, aide: SANGLE }, jambeGa: { calcul: inclinaison, aide: SANGLE }, jambeD: { calcul: inclinaison, aide: JAMBE }, jambeG: { calcul: inclinaison, aide: JAMBE }, rotD: { calcul: rotation, aide: DOS }, rotG: { calcul: rotation, aide: DOS } };
  const ATTENTE = 5, TENUE = 2000, LIMITE = 45;   // s avant le zéro, ms immobile, s au plus

  let q = null, essai = null, AC = null;
  addEventListener('deviceorientation', e => { if (e.beta !== null) q = quat(e.alpha || 0, e.beta, e.gamma); });
  function bip(n) { try { for (let i = 0; i < n; i++) { const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime + i * 0.2; o.frequency.value = 880; g.gain.value = 0.25; o.connect(g).connect(AC.destination); o.start(t); o.stop(t + 0.12); } } catch (e) { /* sans son */ } }

  const voile = document.createElement('div'); voile.id = 'angle'; voile.hidden = true;
  voile.innerHTML = '<h2 id="aNom"></h2><p id="aAide"></p><div id="aVal"></div><p id="aMsg"></p><button type="button" id="aFin">Annuler</button>';
  document.body.appendChild(voile);
  const el = id => document.getElementById(id);
  const fermer = () => { essai = null; voile.hidden = true; };
  const echec = msg => { essai = null; el('aMsg').textContent = msg; el('aFin').textContent = 'Fermer'; };
  el('aFin').onclick = fermer;

  function mesurer(cle, champ, bouton, nom) {
    try { AC = AC || new AudioContext(); AC.resume(); } catch (e) { AC = null; }
    const maintenant = Date.now();
    essai = { test: TESTS[cle], champ, bouton, debut: maintenant, q0: null, avant: [], histo: [] };
    el('aNom').textContent = nom; el('aAide').textContent = TESTS[cle].aide; el('aVal').textContent = ''; el('aFin').textContent = 'Annuler';
    voile.hidden = false;
  }
  setInterval(() => {
    if (!essai) return;
    const now = Date.now(), ecoule = (now - essai.debut) / 1000;
    if (!q) { if (ecoule > 2) echec('Aucun capteur détecté. Saisissez la valeur à la main.'); return; }
    if (ecoule > LIMITE) { echec('Pas de position stable. Refaites la mesure ou saisissez la valeur à la main.'); return; }
    if (!essai.q0) {
      // Le zéro n'est pris qu'une fois le téléphone immobile depuis une seconde.
      essai.avant.push([now, q]); essai.avant = essai.avant.filter(p => now - p[0] <= 1000);
      const reste = Math.ceil(ATTENTE - ecoule);
      el('aMsg').textContent = reste > 0 ? 'Placez le téléphone, position de départ… ' + reste : 'Restez immobile…';
      if (reste <= 0 && essai.avant.every(p => inclinaison(p[1], q) <= 3 && rotation(p[1], q) <= 3)) { essai.q0 = q.slice(); essai.debutMvt = now; bip(1); }
      return;
    }
    const v = essai.test.calcul(essai.q0, q);
    essai.histo.push([now, v]); essai.histo = essai.histo.filter(p => now - p[0] <= TENUE);
    el('aVal').textContent = Math.round(v) + '°'; el('aMsg').textContent = 'Faites le mouvement, puis tenez 2 s.';
    const vs = essai.histo.map(p => p[1]);
    if (v > 10 && now - essai.debutMvt >= TENUE && now - essai.histo[0][0] >= TENUE - 200 && Math.max(...vs) - Math.min(...vs) <= 3) {
      const m = Math.round(vs.reduce((a, b) => a + b, 0) / vs.length);
      essai.champ.value = m; essai.champ.dispatchEvent(new Event('input', { bubbles: true }));
      essai.bouton.textContent = '↺ Refaire';
      bip(2); el('aVal').textContent = m + '°'; el('aMsg').textContent = 'Noté.'; el('aFin').textContent = 'Fermer';
      const fini = essai; essai = null;
      setTimeout(() => { if (!essai && !voile.hidden && el('aNom').textContent === fini.nom) voile.hidden = true; }, 2500);
      fini.nom = el('aNom').textContent;
    }
  }, 100);

  ['1', '2', '3'].forEach(suffixe => Object.keys(TESTS).forEach(cle => {
    const champ = el(cle + suffixe); if (!champ) return;
    const nom = VFCSeance.MESURES.find(m => m.cle === cle).nom;
    const ligne = document.createElement('div'); ligne.className = 'angleLigne';
    champ.parentNode.insertBefore(ligne, champ); ligne.appendChild(champ);
    const b = document.createElement('button'); b.type = 'button'; b.id = 'mes_' + cle + suffixe; b.textContent = '📐 Mesurer';
    b.onclick = () => mesurer(cle, champ, b, nom); ligne.appendChild(b);
  }));
})();
