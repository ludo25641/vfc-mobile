/* Séance rehab : calculs (repos 1 / repos 2) et rapports PDF. Aucun accès à la page : testable seul. */
(function (root) {
  'use strict';
  const VFC = root.VFC || (typeof require !== 'undefined' ? require('./calc.js') : null);

  const MESURES = [
    { cle: 'doigts', nom: 'Flexion avant, doigts-sol', unite: 'cm', mieux: -1, aide: 'distance entre les doigts et le sol ; 0 s\'il le touche', min: -40, max: 100 },
    { cle: 'jambeD', nom: 'Jambe tendue levée, droite', unite: '°', mieux: 1, min: 0, max: 180 },
    { cle: 'jambeG', nom: 'Jambe tendue levée, gauche', unite: '°', mieux: 1, min: 0, max: 180 },
    { cle: 'rotD', nom: 'Rotation du haut du dos, droite', unite: '°', mieux: 1, min: 0, max: 120 },
    { cle: 'rotG', nom: 'Rotation du haut du dos, gauche', unite: '°', mieux: 1, min: 0, max: 120 }
  ];

  const num = v => typeof v === 'number' && Number.isFinite(v);
  const f1 = v => num(v) ? (Math.round(v * 10) / 10).toString().replace('.', ',') : '–';
  const f0 = v => num(v) ? Math.round(v).toString() : '–';
  const signe = (v, fmt) => !num(v) ? '–' : (Math.round(v * 10) / 10 > 0 ? '+' : Math.round(v * 10) / 10 < 0 ? '-' : '') + (fmt || f1)(Math.abs(v));
  const ecart = (a, b) => num(a) && num(b) ? b - a : null;

  // Saisie libre : virgule ou point, signe moins accepté. '' -> null ; texte illisible ou hors limites -> NaN.
  function lireNombre(txt, min, max) {
    const s = String(txt == null ? '' : txt).trim().replace(',', '.').replace('−', '-');
    if (s === '') return null;
    if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
    const v = parseFloat(s);
    return v >= min && v <= max ? v : NaN;
  }

  // Une phase de repos de 3 min : RMSSD et FC, avec un jugement de qualité.
  function resumeRepos(rr) {
    const brut = (rr || []).filter(v => v >= 300 && v <= 2000);
    const ind = brut.length >= 20 ? VFC.indicateursSegment(brut) : null;
    if (!ind) return { ok: false, raison: 'pas assez de battements reçus', n: brut.length, duree: brut.reduce((s, v) => s + v, 0) / 1000 };
    const duree = brut.reduce((s, v) => s + v, 0) / 1000;
    const raisons = [];
    if (duree < 150) raisons.push('seulement ' + Math.round(duree) + ' s de signal sur 180');
    if (ind.pct_corriges > 5) raisons.push(Math.round(ind.pct_corriges) + ' % de battements corrigés');
    return { ok: raisons.length === 0, raison: raisons.join(' ; '), n: brut.length, duree, rm: ind.rmssd, fc: ind.fc, corriges: ind.pct_corriges };
  }

  function comparaison(s) {
    const a = s.repos1, b = s.repos2;
    if (!a || !b || !num(a.rm) || !num(b.rm)) return { rm: null, fc: null, fiable: false, raison: 'mesure cardiaque absente ou incomplète' };
    const r = [];
    if (!a.ok) r.push('repos 1 : ' + a.raison);
    if (!b.ok) r.push('repos 2 : ' + b.raison);
    return { rm: b.rm - a.rm, fc: b.fc - a.fc, fiable: r.length === 0, raison: r.join(' | ') };
  }

  // Phrase prudente : décrit les chiffres sans conclure sur le stress ou les muscles.
  function lecture(s) {
    const c = comparaison(s);
    if (c.rm === null) return 'Pas de comparaison cardiaque pour cette séance.';
    if (!c.fiable) return 'Signal peu fiable (' + c.raison + ') : ne pas interpréter l\'écart.';
    const rel = c.rm / s.repos1.rm;
    if (rel >= 0.15) return 'RMSSD plus élevé après : va dans le sens de plus d\'activité parasympathique. À confirmer sur plusieurs séances.';
    if (rel <= -0.15) return 'RMSSD plus bas après : pas de signe d\'apaisement cette fois.';
    return 'RMSSD proche avant et après : pas de différence nette cette fois.';
  }

  const jj = d => { const x = new Date(d); return String(x.getDate()).padStart(2, '0') + '/' + String(x.getMonth() + 1).padStart(2, '0'); };
  const jjAn = d => jj(d) + '/' + new Date(d).getFullYear();
  const nomFormat = s => s.format === 'repos' ? 'repos calme' : 'respiration guidée à ' + f1(s.rythme) + ' cycles/min';
  const PIED = 'Douleur, raideur et amplitudes notées à la main ; mesure cardiaque par ceinture Polar H10. Sans valeur médicale.';

  function outils(JS) {
    const doc = new JS({ unit: 'mm', format: 'a4' });
    let y = 0;
    const bandeau = t => { doc.setFillColor(40, 130, 80); doc.rect(0, 0, 210, 16, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(t, 15, 10.5); y = 26; };
    const saut = h => { if (y + h > 278) { doc.addPage(); y = 18; } };
    const texte = (t, opt = {}) => { doc.setFont('helvetica', opt.style || 'normal'); doc.setFontSize(opt.taille || 9.5); doc.setTextColor(...(opt.gris ? [107, 114, 128] : [31, 35, 40]));
      doc.splitTextToSize(t, 180).forEach(l => { saut(5); doc.text(l, 15, y); y += 4.8; }); };
    const titre = t => { saut(16); y += 4; texte(t, { style: 'bold', taille: 11.5 }); y += 1; };
    const ligne = (cols, x, gras) => { saut(6.5); doc.setFont('helvetica', gras ? 'bold' : 'normal'); doc.setFontSize(9); doc.setTextColor(31, 35, 40);
      cols.forEach((c, i) => doc.text(String(c), x[i], y)); doc.setDrawColor(227, 225, 218); doc.line(15, y + 2, 195, y + 2); y += 6.5; };
    const pieds = () => { const n = doc.getNumberOfPages(); for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(107, 114, 128);
      doc.text(PIED, 15, 289); doc.text('Page ' + i + '/' + n, 195, 289, { align: 'right' }); } };
    return { doc, bandeau, texte, titre, ligne, pieds };
  }

  function rapportSeance(s, JSPDF) {
    const { doc, bandeau, texte, titre, ligne, pieds } = outils(JSPDF || root.jspdf.jsPDF);
    bandeau('Séance rehab – ' + s.nom);
    texte('Séance du ' + jjAn(s.date) + ' · ' + nomFormat(s) + '.', { gris: true });
    const x = [15, 100, 130, 165];
    titre('Mobilité et ressenti');
    ligne(['', 'Avant', 'Après', 'Écart'], x, true);
    const av = s.avant || {}, ap = s.apres || {};
    ligne(['Douleur (0 à 10)', f0(av.douleur), f0(ap.douleur), signe(ecart(av.douleur, ap.douleur))], x);
    ligne(['Raideur (0 à 10)', f0(av.raideur), f0(ap.raideur), signe(ecart(av.raideur, ap.raideur))], x);
    MESURES.forEach(m => ligne([m.nom + ' (' + m.unite + ')', f1(av[m.cle]), f1(ap[m.cle]), signe(ecart(av[m.cle], ap[m.cle]))], x));
    texte('Pour les doigts-sol, un écart négatif est un progrès. Pour les angles, c\'est un écart positif.', { gris: true, taille: 8.5 });
    titre('Cœur au repos (3 min avant et après la partie centrale)');
    const c = comparaison(s), r1 = s.repos1 || {}, r2 = s.repos2 || {};
    ligne(['', 'Repos 1', 'Repos 2', 'Écart'], x, true);
    ligne(['RMSSD (ms)', f1(r1.rm), f1(r2.rm), signe(c.rm)], x);
    ligne(['Fréquence cardiaque (bpm)', f0(r1.fc), f0(r2.fc), signe(c.fc, f0)], x);
    texte(lecture(s));
    titre('Contexte');
    texte('Sommeil : ' + f0(av.sommeil) + ' / 10   ·   Stress : ' + f0(av.stress) + ' / 10');
    if (s.fait) texte('Exercice de la séance précédente : ' + ({ oui: 'fait', partiel: 'fait en partie', non: 'pas fait' }[s.fait] || s.fait));
    texte('Exercice à faire : ' + (s.exercice || '–'));
    if (s.remarques) texte('Remarques : ' + s.remarques);
    titre('Comment lire cette page');
    texte('Les écarts de mobilité viennent de toute la séance (respiration et mouvement ensemble), et aussi de la répétition du test. Ce qui compte le plus est le gain conservé d\'une séance à l\'autre. Le RMSSD varie beaucoup d\'un jour à l\'autre et ne mesure ni le stress ni la tension musculaire.', { gris: true });
    pieds();
    return doc;
  }

  // Évolution : valeurs « avant » de chaque séance (ce qui a été conservé) et écarts pendant la séance.
  function rapportEvolution(nom, seances, JSPDF) {
    const S = seances.slice().sort((a, b) => a.date < b.date ? -1 : 1);
    const { doc, bandeau, texte, titre, ligne, pieds } = outils(JSPDF || root.jspdf.jsPDF);
    bandeau('Évolution – ' + nom);
    texte(S.length + ' séance' + (S.length > 1 ? 's' : '') + (S.length ? ', du ' + jjAn(S[0].date) + ' au ' + jjAn(S[S.length - 1].date) : ''), { gris: true });
    titre('Au début de chaque séance (ce qui a été conservé)');
    const x = [15, 40, 62, 84, 106, 128, 150, 172];
    ligne(['Date', 'Douleur', 'Raideur', 'Doigts', 'Jambe D', 'Jambe G', 'Rot. D', 'Rot. G'], x, true);
    S.forEach(s => { const a = s.avant || {}; ligne([jj(s.date), f0(a.douleur), f0(a.raideur), f1(a.doigts), f0(a.jambeD), f0(a.jambeG), f0(a.rotD), f0(a.rotG)], x); });
    titre('Cœur au repos, avant puis après la partie centrale');
    const y2 = [15, 40, 80, 120, 150];
    ligne(['Date', 'Partie centrale', 'RMSSD (ms)', 'FC (bpm)', 'Signal'], y2, true);
    S.forEach(s => { const c = comparaison(s), a = s.repos1 || {}, b = s.repos2 || {};
      ligne([jj(s.date), s.format === 'repos' ? 'repos calme' : 'respiration', f1(a.rm) + ' > ' + f1(b.rm), f0(a.fc) + ' > ' + f0(b.fc), c.rm === null ? '–' : c.fiable ? 'correct' : 'peu fiable'], y2); });
    titre('Écart moyen de RMSSD, séances au signal correct');
    [['respiration', 'Avec respiration guidée'], ['repos', 'Avec repos calme']].forEach(([f, lib]) => {
      const v = S.filter(s => (s.format || 'respiration') === f).map(comparaison).filter(c => c.fiable).map(c => c.rm);
      texte(lib + ' : ' + (v.length ? signe(v.reduce((p, q) => p + q, 0) / v.length) + ' ms sur ' + v.length + ' séance' + (v.length > 1 ? 's' : '') : 'pas encore de séance'));
    });
    texte('Sur une seule personne et peu de séances, cette comparaison reste une indication, pas une preuve.', { gris: true });
    pieds();
    return doc;
  }

  const API = { MESURES, lireNombre, resumeRepos, comparaison, lecture, rapportSeance, rapportEvolution, f0, f1, signe, ecart, jj };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.VFCSeance = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
