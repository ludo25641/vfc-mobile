/* Séance rehab : calculs (repos de début / de fin, fréquence cardiaque par phase) et rapports PDF. Aucun accès à la page : testable seul. */
(function (root) {
  'use strict';
  const VFC = root.VFC || (typeof require !== 'undefined' ? require('./calc.js') : null);

  // Zones de travail : la zone choisie à l'accueil détermine les tests affichés avant et après, et les exercices.
  const LA = 'Ligne arrière', HA = 'Hanches', CO = 'Colonne et cage thoracique', EP = 'Épaules et omoplates';
  const MESURES = [
    { cle: 'doigts', zones: [LA], nom: 'Flexion avant, doigts-sol', unite: 'cm', mieux: -1, aide: 'distance entre les doigts et le sol ; 0 s\'il le touche', min: -40, max: 100 },
    { cle: 'assis', zones: [LA], nom: 'Flexion assise, doigts-mur', unite: 'cm', mieux: -1, aide: 'jambes tendues, pieds à plat contre un mur ; 0 s\'il le touche', min: 0, max: 100, facultatif: true },
    { cle: 'jambeD', zones: [LA, HA], nom: 'Jambe tendue levée, droite', unite: '°', mieux: 1, min: 0, max: 180, milieu: true },
    { cle: 'jambeDa', zones: [LA, HA], nom: 'Jambe tendue avec sangle, droite', unite: '°', mieux: 1, min: 0, max: 180, facultatif: true, milieu: true },
    { cle: 'jambeG', zones: [LA, HA], nom: 'Jambe tendue levée, gauche', unite: '°', mieux: 1, min: 0, max: 180, milieu: true },
    { cle: 'jambeGa', zones: [LA, HA], nom: 'Jambe tendue avec sangle, gauche', unite: '°', mieux: 1, min: 0, max: 180, facultatif: true, milieu: true },
    { cle: 'rotD', zones: [CO], nom: 'Rotation du haut du dos, droite', unite: '°', mieux: 1, min: 0, max: 120 },
    { cle: 'rotG', zones: [CO], nom: 'Rotation du haut du dos, gauche', unite: '°', mieux: 1, min: 0, max: 120 },
    { cle: 'brasD', zones: [EP], nom: 'Lever de bras dos au mur, droite', unite: 'cm', mieux: -1, aide: 'bas du dos contre le mur, distance entre le pouce et le mur ; 0 s\'il le touche', min: 0, max: 150 },
    { cle: 'brasG', zones: [EP], nom: 'Lever de bras dos au mur, gauche', unite: 'cm', mieux: -1, aide: 'même consigne', min: 0, max: 150 }
  ];
  // Sans zone (séances d'avant), toutes les mesures.
  const mesuresPour = zone => MESURES.filter(m => !zone || m.zones.includes(zone));
  // Test intermédiaire (option de l'étape 1) : la jambe est remesurée juste après le repos 2, avant tout mouvement.
  const MILIEU = MESURES.filter(m => m.milieu);
  const ZONES_MILIEU = [LA, HA];   // le test intermédiaire porte sur la jambe : zones où elle est testée
  const MARGE = 6;   // degrés : en dessous, un écart de jambe peut venir de la mesure elle-même
  const ETAPES = { 1: 'Mobilisation', 2: 'Activation', 3: 'Intégration' };
  const LETTRES = { 1: 'M', 2: 'A', 3: 'I' };
  // Blocs de la mobilisation (étape 1), dans l'ordre de la séance, avec leur durée indicative.
  // facultatif : partie vide au départ, on y ajoute ce qu'on veut.
  const BLOCS = [
    { cle: 'sensoriel', cat: 'Sensoriel', facultatif: true },
    { cle: 'automassage', cat: 'Automassage', min: 7 },
    { cle: 'mobilisation', cat: 'Mobilisation', min: 8 },
    { cle: 'amplitude', cat: 'Amplitude', min: 4 },
    { cle: 'fixer', cat: 'Fixer', min: 2 }   // tenir sans aide l'amplitude du jour, juste avant le test de fin
  ];
  // Exercices proposés d'office à un client sans séance précédente sur cette zone. Sans liste ici : le premier de la zone.
  const DEFAUTS = {
    'Ligne arrière': { automassage: ['lig-balle-sous-le-pied', 'lig-rouleau-sur-les-mollets', 'lig-rouleau-derriere-les-cuisses'] },
    'Hanches': { mobilisation: ['han-roll-down-assis-sur-box', 'lig-charniere-de-hanche-avec-baton'] }
  };
  const MAX_EXOS = 3;
  const REPOS = 120;   // durée des repos mesurés (s) ; 180 dans les séances d'avant le 22/12/2026
  // Une partie contient une liste d'exercices ; les anciennes séances n'en ont qu'un (objet simple).
  const listeExos = v => Array.isArray(v) ? v : v ? [v] : [];
  const nomsSequence = s => !s || !s.sequence ? [] : BLOCS.map(b => {
    const noms = listeExos(s.sequence[b.cle]).filter(e => e.nom).map(e => e.nom + (e.fait === true ? ' (fait)' : e.fait === false ? ' (pas coché)' : ''));
    return noms.length ? [b.cat, noms.join(' puis ')] : null;
  }).filter(Boolean);
  const DOMICILE = { tous: 'tous les jours', certains: 'certains jours', non: 'pas du tout' };

  const num = v => typeof v === 'number' && Number.isFinite(v);
  const f1 = v => num(v) ? (Math.round(v * 10) / 10).toString().replace('.', ',') : '–';
  const f0 = v => num(v) ? Math.round(v).toString() : '–';
  const signe = (v, fmt) => !num(v) ? '–' : (Math.round(v * 10) / 10 > 0 ? '+' : Math.round(v * 10) / 10 < 0 ? '-' : '') + (fmt || f1)(Math.abs(v));
  const ecart = (a, b) => num(a) && num(b) ? b - a : null;

  // Étape d'une séance : 1 pour les anciennes séances, qui n'avaient pas ce champ.
  const etapeDe = s => ETAPES[s && s.etape] ? s.etape : 1;
  const sansGuide = s => !!s && s.format === 'sans';
  const etiquette = s => s && s.etape ? ETAPES[etapeDe(s)] + (s.numero ? ' ' + s.numero : '') : '';
  const tag = s => s && s.etape ? LETTRES[etapeDe(s)] + (s.numero || '') : '';

  // Saisie libre : virgule ou point, signe moins accepté. '' -> null ; texte illisible ou hors limites -> NaN.
  function lireNombre(txt, min, max) {
    const s = String(txt == null ? '' : txt).trim().replace(',', '.').replace('−', '-');
    if (s === '') return null;
    if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
    const v = parseFloat(s);
    return v >= min && v <= max ? v : NaN;
  }

  // Une phase de repos : RMSSD et FC, avec un jugement de qualité.
  function resumeRepos(rr) {
    const brut = (rr || []).filter(v => v >= 300 && v <= 2000);
    const ind = brut.length >= 20 ? VFC.indicateursSegment(brut) : null;
    if (!ind) return { ok: false, raison: 'pas assez de battements reçus', n: brut.length, duree: brut.reduce((s, v) => s + v, 0) / 1000 };
    const duree = brut.reduce((s, v) => s + v, 0) / 1000;
    const raisons = [];
    if (duree < REPOS - 20) raisons.push('seulement ' + Math.round(duree) + ' s de signal sur ' + REPOS);
    if (ind.pct_corriges > 5) raisons.push(Math.round(ind.pct_corriges) + ' % de battements corrigés');
    return { ok: raisons.length === 0, raison: raisons.join(' ; '), n: brut.length, duree, rm: ind.rmssd, fc: ind.fc, corriges: ind.pct_corriges };
  }

  // Une phase de travail ou de transition : fréquence moyenne et maximum (sur 15 battements, pour ne pas suivre un battement isolé).
  function resumeFC(rr) {
    const v = (rr || []).filter(x => x >= 300 && x <= 2000);
    const somme = v.reduce((s, x) => s + x, 0);
    if (v.length < 10) return { n: v.length, duree: somme / 1000, fc: null, max: null };
    const w = Math.min(15, v.length); let s = 0, max = 0;
    for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= w) s -= v[i - w]; if (i >= w - 1) max = Math.max(max, 60000 * w / s); }
    return { n: v.length, duree: somme / 1000, fc: 60000 * v.length / somme, max };
  }

  // Courbe de la séance : un point par tranche de 10 s, à partir de {tranche: [somme des RR, nombre]}.
  function courbeDepuisBins(bins, pas) {
    pas = pas || 10;
    return Object.keys(bins || {}).map(Number).sort((a, b) => a - b)
      .filter(k => bins[k] && bins[k][1] >= 3 && bins[k][0] > 0)
      .map(k => [Math.round((k + 0.5) * pas), Math.round(600000 * bins[k][1] / bins[k][0]) / 10]);
  }

  // Aide à la décision de passage à l'étape suivante : seulement une indication, la décision reste au praticien.
  function criterePassage(seancesEtape) {
    const v = seancesEtape.map(s => s.avant && s.avant.raideur).filter(num);
    if (v.length < 3) return null;
    const baisse = v.slice(-2).every(x => x <= v[0] - 1);
    return { baisse, v };
  }

  function comparaison(s) {
    const a = s.repos1, b = s.repos2;
    if (!a || !b || !num(a.rm) || !num(b.rm)) return { rm: null, fc: null, fiable: false, raison: 'mesure cardiaque absente ou incomplète' };
    const r = [];
    if (!a.ok) r.push((sansGuide(s) ? 'repos de début : ' : 'repos 1 : ') + a.raison);
    if (!b.ok) r.push((sansGuide(s) ? 'repos de fin : ' : 'repos 2 : ') + b.raison);
    return { rm: b.rm - a.rm, fc: b.fc - a.fc, fiable: r.length === 0, raison: r.join(' | ') };
  }

  /* Pistes tirées du bilan (flexion avant et jambe tendue). Repères de travail, pas des normes : à ajuster ici.
     Un écart « seul / avec aide » net suggère une amplitude disponible mais peu utilisée. */
  const REPERES = { ecartNet: 10, ecartVerif: 5, jambe: 70, assis: 5 };
  const EXOS_PISTE = {
    controle: { sensoriel: ['sen-jambe-meme-angle'], mobilisation: ['lig-charniere-de-hanche-avec-baton'] },
    raide: { automassage: ['lig-rouleau-sur-les-mollets', 'han-rouleau-devant-et-derriere-les-cuisses'], amplitude: ['lig-arriere-des-cuisses-avec-sangle'] },
    mixte: { automassage: ['lig-rouleau-sur-les-mollets', 'han-rouleau-devant-et-derriere-les-cuisses'], mobilisation: ['lig-charniere-de-hanche-avec-baton'], amplitude: ['lig-arriere-des-cuisses-avec-sangle'] },
    coordination: { sensoriel: ['sen-bassin-retrouver-la-position'], mobilisation: ['han-inclinaison-pelvienne-bascules-du-bassin'] },
    dos: { automassage: ['col-balle-dans-le-haut-du-dos-contre-le-mur'], mobilisation: ['col-chat-et-vache'], amplitude: ['col-posture-de-l-enfant'] },
    apprehension: { sensoriel: ['sen-scan-des-appuis'] }
  };
  // Zones où seules certaines pistes remplissent la séance (les autres, de jambe ou de bassin, sortiraient de la zone).
  const ZONES_PISTE = { [CO]: ['dos', 'apprehension'], [EP]: ['apprehension'] };
  const ecartAide = (m, c) => m && num(m['jambe' + c]) && num(m['jambe' + c + 'a']) ? m['jambe' + c + 'a'] - m['jambe' + c] : null;
  function pistes(m, obs, zone) {
    m = m || {}; obs = obs || {};
    const permis = ZONES_PISTE[zone] || null;
    if (obs.douleur === 'oui') return { douleur: true, lignes: [{ type: 'stop', titre: 'Douleur pendant un test', texte: 'Pas de piste proposée. Arrêter ce test ; avis médical si la douleur dure ou descend dans la jambe.' }], exos: {} };
    const lignes = [], types = [];
    const ajout = (type, titre, texte) => { const hors = !!permis && !permis.includes(type); lignes.push({ type, titre, texte, hors }); if (EXOS_PISTE[type] && !hors && !types.includes(type)) types.push(type); };
    [['D', 'droite'], ['G', 'gauche']].forEach(([c, nom]) => {
      const d = ecartAide(m, c); if (d === null) return;
      const t = 'Jambe ' + nom + ' : ' + signe(d, f0) + '° avec la sangle';
      if (d <= -3) ajout('refaire', t, 'Moins bien avec aide : refaire la mesure.');
      else if (m['jambe' + c] >= REPERES.jambe) ajout('ok', t, d >= REPERES.ecartVerif ? 'Amplitude correcte seul. Un écart avec la sangle est courant.' : 'Pas d\'écart clair, amplitude correcte.');
      else if (d >= REPERES.ecartVerif && m['jambe' + c + 'a'] < REPERES.jambe) {   // limitée même avec aide : d'abord raide
        if (d > REPERES.ecartNet) ajout('mixte', t, 'Limitée même avec la sangle, et encore plus seule : d\'abord raide. Relâcher et étirer, avec un peu de travail actif.');
        else ajout('raide', t, 'Limitée même avec la sangle : plutôt raide. Relâcher et étirer.');
      }
      else if (d > REPERES.ecartNet) ajout('controle', t, 'Écart net : amplitude disponible, mal utilisée seul. Sentir et contrôler d\'abord.');
      else if (d >= REPERES.ecartVerif) ajout('controle', t, 'À vérifier : refaire le test après les exercices.');
      else ajout('raide', t, 'Pas d\'écart clair et amplitude limitée : plutôt raide. Relâcher et étirer.');
    });
    if (num(m.doigts) && num(m.assis) && m.doigts > 0) {
      const d = m.doigts - m.assis, t = 'Flexion avant : ' + f0(m.doigts) + ' cm debout, ' + f0(m.assis) + ' cm assis';
      const j = [m.jambeD, m.jambeG].filter(num);
      if (d >= REPERES.assis) ajout('coordination', t, 'Mieux assis : plutôt la coordination, l\'équilibre ou l\'appréhension. Bascules du bassin.');
      else if (m.doigts < REPERES.assis) ajout('ok', t, 'Flexion peu limitée.');
      else if (!j.length) ajout('info', t, 'Limitée dans les deux positions : mesurer aussi la jambe tendue.');
      else if (Math.min(...j) >= REPERES.jambe) ajout('dos', t, 'Limitée dans les deux positions, jambes correctes : regarder l\'enroulement du dos.');
      else ajout('info', t, 'Limitée dans les deux positions, jambe aussi : suivre la piste de la jambe.');
    }
    if (obs.bassin === 'peu') ajout('coordination', 'Le bassin bascule peu', 'Bascules du bassin, assis puis debout.');
    if (obs.dos === 'plat') ajout('dos', 'Une zone du dos reste plate', 'Enroulement lent de la colonne.');
    if (obs.apprehension === 'oui') ajout('apprehension', 'Appréhension', 'Calmer d\'abord : respiration, appuis au sol, petite amplitude.');
    const exos = {};
    types.forEach(t => Object.entries(EXOS_PISTE[t]).forEach(([b, ids]) => { exos[b] = exos[b] || []; ids.forEach(i => { if (!exos[b].includes(i) && exos[b].length < (b === 'mobilisation' ? 2 : 1)) exos[b].push(i); }); }));
    return { douleur: false, lignes, exos };
  }
  /* ---- test intermédiaire ---- */
  const aMilieu = s => !!(s && s.milieu && MILIEU.some(m => num(s.milieu[m.cle])));
  const partieCentrale = s => s.format === 'repos' ? 'le repos calme' : 'la respiration';
  const gain = v => signe(v, f0) + '°' + (Math.abs(v) < MARGE ? ' (incertain)' : '');
  // Une phrase par mesure : ce qui est gagné avant de bouger, puis pendant le travail.
  function lignesMilieu(s) {
    if (!aMilieu(s)) return [];
    return MILIEU.map(m => {
      const a = s.avant && s.avant[m.cle], b = s.milieu[m.cle], c = s.apres && s.apres[m.cle];
      const g1 = ecart(a, b), g2 = ecart(b, c); if (g1 === null) return null;
      return m.nom + ' : ' + gain(g1) + ' après ' + partieCentrale(s) + (g2 === null ? '' : ', ' + gain(g2) + ' après le travail') + '.';
    }).filter(Boolean);
  }
  const NOTE_MARGE = '« Incertain » : moins de ' + MARGE + '°, cela peut venir de la mesure elle-même.';
  // Gain moyen des deux jambes entre le début et le test intermédiaire ; aide = true pour les mesures avec sangle.
  function gainMilieu(s, aide) {
    if (!aMilieu(s)) return null;
    const v = ['jambeD', 'jambeG'].map(k => ecart(s.avant && s.avant[k + (aide ? 'a' : '')], s.milieu[k + (aide ? 'a' : '')])).filter(num);
    return v.length ? v.reduce((p, q) => p + q, 0) / v.length : null;
  }
  // Respiration guidée contre repos calme : gain moyen avant de bouger, sur les séances qui ont le test intermédiaire.
  function comparaisonMilieu(seances) {
    const moy = l => l.length ? l.reduce((p, q) => p + q, 0) / l.length : null;
    const groupe = f => {
      const l = seances.filter(s => aMilieu(s) && !sansGuide(s) && (s.format === 'repos' ? 'repos' : 'respiration') === f);
      const seul = l.map(s => gainMilieu(s, false)).filter(num), aide = l.map(s => gainMilieu(s, true)).filter(num);
      return { n: seul.length, seul: moy(seul), nAide: aide.length, aide: moy(aide) };
    };
    const r = groupe('respiration'), c = groupe('repos');
    let texte;
    if (!r.n || !c.n) texte = 'Il faut des séances des deux types pour comparer.';
    else if (Math.min(r.n, c.n) < 2) texte = 'Encore trop peu de séances pour comparer : au moins 2 de chaque type.';
    else {
      const d = r.seul - c.seul;
      if (Math.abs(d) < MARGE) texte = 'Différence de ' + f1(Math.abs(d)) + '° entre les deux : trop petite pour dire que l\'un fait mieux que l\'autre.';
      else texte = 'En moyenne, la jambe gagne ' + f1(Math.abs(d)) + '° de ' + (d > 0 ? 'plus' : 'moins') + ' après la respiration guidée qu\'après le repos calme. À confirmer sur d\'autres séances.';
    }
    return { respiration: r, repos: c, texte };
  }
  // À la fin : ce que le client fait seul a-t-il rejoint ce qu'il faisait avec aide au début ?
  function bilanAide(av, ap) {
    return [['D', 'droite'], ['G', 'gauche']].map(([c, nom]) => {
      const e1 = ecartAide(av, c), e2 = ecartAide(ap, c), k = 'jambe' + c;
      if (e1 === null || !num(ap && ap[k])) return null;
      return { nom, e1, e2, rejoint: e1 >= REPERES.ecartVerif && ap[k] >= av[k + 'a'] - 2 };
    }).filter(Boolean);
  }

  // Phrase prudente : décrit les chiffres sans conclure sur le stress ou les muscles.
  function lecture(s) {
    const c = comparaison(s);
    if (c.rm === null) return 'Pas de comparaison cardiaque pour cette séance.';
    if (!c.fiable) return 'Signal peu fiable (' + c.raison + ') : ne pas interpréter l\'écart.';
    const rel = c.rm / s.repos1.rm;
    if (sansGuide(s)) {
      if (rel >= 0.15) return 'RMSSD plus élevé en fin de séance qu\'au départ. À confirmer sur plusieurs séances.';
      if (rel <= -0.15) return 'RMSSD plus bas en fin de séance : fréquent après un effort, sans lecture possible sur une seule séance.';
      return 'RMSSD proche au début et à la fin de la séance.';
    }
    if (rel >= 0.15) return 'RMSSD plus élevé après : va dans le sens de plus d\'activité parasympathique. À confirmer sur plusieurs séances.';
    if (rel <= -0.15) return 'RMSSD plus bas après : pas de signe d\'apaisement cette fois.';
    return 'RMSSD proche avant et après : pas de différence nette cette fois.';
  }

  const jj = d => { const x = new Date(d); return String(x.getDate()).padStart(2, '0') + '/' + String(x.getMonth() + 1).padStart(2, '0'); };
  const jjAn = d => jj(d) + '/' + new Date(d).getFullYear();
  const nomFormat = s => sansGuide(s) ? 'pas de respiration guidée en séance' : s.format === 'repos' ? 'repos calme' : 'respiration guidée à ' + f1(s.rythme) + ' cycles/min';
  const nomPhase = (id, s) => ({
    calme: 'Retour au calme', repos1: sansGuide(s) ? 'Repos de début' : 'Repos 1',
    central: s.format === 'repos' ? 'Repos calme' : 'Respiration guidée', repos2: sansGuide(s) ? 'Repos de fin' : 'Repos 2',
    milieu: 'Test intermédiaire', mobilisation: 'Mobilisation', activation: 'Activation', integration: 'Intégration', retour: 'Retour au calme (fin)'
  }[id] || id);
  const COURT = { calme: 'Calme', repos1: 'Repos 1', central: 'Respir.', repos2: 'Repos 2', milieu: 'Test', mobilisation: 'Mobilisation', activation: 'Activation', integration: 'Intégration', retour: 'Calme' };
  const TRAVAIL = ['mobilisation', 'activation', 'integration'];
  const PIED = 'Douleur et raideur notées à la main, amplitudes à la main ou au téléphone ; mesure cardiaque par ceinture Polar H10. Sans valeur médicale.';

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
    // Courbe de fréquence cardiaque de la séance, avec les phases en fond.
    const graphe = (courbe, jalons, s) => {
      if (!courbe || courbe.length < 3) return;
      const H = 44, X0 = 24, W = 171; saut(H + 16);
      const js = (jalons || []).slice().sort((a, b) => a[1] - b[1]);
      const tmin = js.length ? Math.min(js[0][1], courbe[0][0]) : courbe[0][0], tmax = Math.max(courbe[courbe.length - 1][0], js.length ? js[js.length - 1][1] : 0, tmin + 60);
      const bpm = courbe.map(p => p[1]), lo = Math.floor((Math.min(...bpm) - 4) / 5) * 5, hi = Math.ceil((Math.max(...bpm) + 4) / 5) * 5;
      const X = t => X0 + (t - tmin) / (tmax - tmin) * W, Y = v => y + H - (v - lo) / (hi - lo) * H;
      js.forEach((j, i) => { if (j[0] === 'bilan') return; const a = X(j[1]), b = X(i + 1 < js.length ? js[i + 1][1] : tmax);
        if (i % 2 === 0) { doc.setFillColor(244, 243, 239); doc.rect(a, y, Math.max(0, b - a), H, 'F'); }
        if (b - a >= 9) { doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(107, 114, 128); doc.text(COURT[j[0]] || j[0], a + 0.8, y + H + 3.5); } });
      doc.setDrawColor(210, 208, 200); doc.setLineWidth(0.15); doc.rect(X0, y, W, H);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(107, 114, 128);
      [lo, (lo + hi) / 2, hi].forEach(v => { doc.text(String(Math.round(v)), X0 - 1.5, Y(v) + 1, { align: 'right' }); if (v !== lo && v !== hi) { doc.setDrawColor(230, 228, 220); doc.line(X0, Y(v), X0 + W, Y(v)); } });
      doc.setDrawColor(224, 123, 31); doc.setLineWidth(0.45);
      for (let i = 1; i < courbe.length; i++) { if (courbe[i][0] - courbe[i - 1][0] > 40) continue; doc.line(X(courbe[i - 1][0]), Y(courbe[i - 1][1]), X(courbe[i][0]), Y(courbe[i][1])); }
      doc.setLineWidth(0.2); doc.setDrawColor(227, 225, 218); y += H + 8;
    };
    // Courbes d'évolution : une valeur par séance, séances à intervalles égaux, étapes séparées par un trait pointillé.
    const COUL = { orange: [224, 123, 31], vert: [40, 130, 80], bleu: [58, 123, 213], violet: [140, 90, 170], gris: [107, 114, 128] };
    const courbes = (titreC, labels, etapes, series, o = {}) => {
      const n = labels.length, vals = series.flatMap(s => s.vals).filter(num);
      if (n < 2 || vals.length < 2) return;
      const H = 34, X0 = 24, W = 171; saut(H + 24);
      texte(titreC, { style: 'bold', taille: 9.5 });
      let lx = 195; doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
      series.slice().reverse().forEach(s => { doc.setTextColor(...COUL[s.couleur]); doc.text(s.nom, lx, y - 5.2, { align: 'right' }); lx -= doc.getTextWidth(s.nom) + 4; });
      const top = y + 1.5; y = top;
      let lo = o.min != null ? o.min : Math.min(...vals), hi = o.max != null ? o.max : Math.max(...vals);
      if (o.min == null || o.max == null) { const pad = Math.max(1, (hi - lo) * 0.15); if (o.min == null) lo = Math.floor(lo - pad); if (o.max == null) hi = Math.ceil(hi + pad); }
      const X = i => X0 + 3 + i * (W - 6) / (n - 1), Y = v => top + H - (v - lo) / (hi - lo) * H;
      doc.setDrawColor(230, 228, 220); doc.setLineWidth(0.15); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(107, 114, 128);
      [lo, (lo + hi) / 2, hi].forEach(v => { doc.line(X0, Y(v), X0 + W, Y(v)); doc.text(String(Math.round(v * 10) / 10).replace('.', ','), X0 - 1.5, Y(v) + 1, { align: 'right' }); });
      doc.setDrawColor(210, 208, 200); doc.rect(X0, top, W, H);
      let debut = 0;
      for (let i = 1; i <= n; i++) {
        if (i === n || (etapes[i] && etapes[i - 1] && etapes[i] !== etapes[i - 1])) {
          if (etapes[debut]) { doc.setFontSize(6.5); doc.setTextColor(107, 114, 128); doc.text(ETAPES[etapes[debut]], Math.min(X(debut) - 1, X0 + W - doc.getTextWidth(ETAPES[etapes[debut]]) - 1), top - 0.8); }
          if (i < n) { const m = (X(i - 1) + X(i)) / 2; doc.setLineDashPattern([1, 1], 0); doc.setDrawColor(190, 188, 180); doc.line(m, top, m, top + H); doc.setLineDashPattern([], 0); }
          debut = i;
        }
      }
      series.forEach(s => {
        const c = COUL[s.couleur]; doc.setDrawColor(...c); doc.setFillColor(...c); doc.setLineWidth(0.45);
        s.vals.forEach((v, i) => { if (num(v) && i > 0 && num(s.vals[i - 1])) doc.line(X(i - 1), Y(s.vals[i - 1]), X(i), Y(v)); });
        s.vals.forEach((v, i) => { if (num(v)) doc.circle(X(i), Y(v), 0.75, 'F'); });
      });
      doc.setLineWidth(0.2); doc.setDrawColor(227, 225, 218);
      doc.setFontSize(6.5); doc.setTextColor(107, 114, 128);
      const pas = n > 14 ? 2 : 1; labels.forEach((l, i) => { if (i % pas === 0) doc.text(l, X(i), top + H + 3.5, { align: 'center' }); });
      y = top + H + 9;
    };
    const pieds = () => { const n = doc.getNumberOfPages(); for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(107, 114, 128);
      doc.text(PIED, 15, 289); doc.text('Page ' + i + '/' + n, 195, 289, { align: 'right' }); } };
    return { doc, bandeau, texte, titre, ligne, graphe, courbes, pieds };
  }

  function rapportSeance(s, JSPDF) {
    const { doc, bandeau, texte, titre, ligne, graphe, pieds } = outils(JSPDF || root.jspdf.jsPDF);
    const sg = sansGuide(s);
    bandeau('Séance rehab – ' + s.nom);
    texte('Séance du ' + jjAn(s.date) + (s.etape ? ' · Étape ' + etapeDe(s) + ' – ' + etiquette(s).replace(/ (\d+)$/, ', séance $1') : '') + ' · ' + nomFormat(s) + '.', { gris: true });
    const x = [15, 100, 130, 165];
    if (s.zone || nomsSequence(s).length) {
      titre('Séquence du jour');
      if (s.zone) texte('Zone travaillée : ' + s.zone);
      nomsSequence(s).forEach(([c, n]) => texte(c + ' : ' + n));
    }
    titre('Mobilité et ressenti');
    const av = s.avant || {}, ap = s.apres || {}, avecMilieu = aMilieu(s), mi = avecMilieu ? s.milieu : {};
    // Colonne « Milieu » seulement si le test intermédiaire a été fait ; vide pour ce qui n'y est pas mesuré.
    const rang = (nom, a, m, b, e, gras) => ligne(avecMilieu ? [nom, a, m, b, e] : [nom, a, b, e], avecMilieu ? [15, 95, 120, 145, 170] : x, gras);
    rang('', 'Avant', 'Milieu', 'Après', 'Écart', true);
    rang('Douleur (0 à 10)', f0(av.douleur), '', f0(ap.douleur), signe(ecart(av.douleur, ap.douleur)));
    rang('Raideur (0 à 10)', f0(av.raideur), '', f0(ap.raideur), signe(ecart(av.raideur, ap.raideur)));
    MESURES.filter(m => num(av[m.cle]) || num(ap[m.cle]) || num(mi[m.cle]) || (!m.facultatif && mesuresPour(s.zone).includes(m))).forEach(m => rang(m.nom + ' (' + m.unite + ')', f1(av[m.cle]), m.milieu ? f1(mi[m.cle]) : '', f1(ap[m.cle]), signe(ecart(av[m.cle], ap[m.cle]))));
    bilanAide(av, ap).forEach(b => rang('Écart seul / avec sangle, ' + b.nom + ' (°)', f0(b.e1), f0(ecartAide(mi, b.nom === 'droite' ? 'D' : 'G')), f0(b.e2), signe(ecart(b.e1, b.e2))));
    texte('Pour les distances en cm, un écart négatif est un progrès. Pour les angles, c\'est un écart positif.', { gris: true, taille: 8.5 });
    if (s.repere) texte('Test repère de ce client : ' + s.repere, { gris: true, taille: 8.5 });
    if (lignesMilieu(s).length) {
      titre('Test intermédiaire : d\'où vient le gain ?');
      lignesMilieu(s).forEach(l => texte(l));
      texte('« Milieu » : mesure faite juste après le repos 2, avant tout mouvement. ' + NOTE_MARGE + ' Une seule séance ne dit pas si c\'est la respiration qui agit : comparer avec des séances « repos calme ».', { gris: true, taille: 8.5 });
    }
    const min = (s.dureeRepos || 180) / 60;
    titre(sg ? 'Cœur au repos (' + min + ' min au début et à la fin de la séance)' : 'Cœur au repos (' + min + ' min avant et après la partie centrale)');
    const c = comparaison(s), r1 = s.repos1 || {}, r2 = s.repos2 || {};
    ligne(['', sg ? 'Début' : 'Repos 1', sg ? 'Fin' : 'Repos 2', 'Écart'], x, true);
    ligne(['RMSSD (ms)', f1(r1.rm), f1(r2.rm), signe(c.rm)], x);
    ligne(['Fréquence cardiaque (bpm)', f0(r1.fc), f0(r2.fc), signe(c.fc, f0)], x);
    texte(lecture(s));
    const ph = s.fcPhases || {}, ordre = (s.jalons || []).map(j => j[0]).filter(id => ph[id]);
    if (ordre.length) {
      titre('Fréquence cardiaque pendant la séance');
      const z = [15, 90, 125, 160];
      ligne(['Phase', 'Signal reçu', 'FC moyenne', 'FC maximale'], z, true);
      ordre.forEach(id => { const p = ph[id]; ligne([nomPhase(id, s), p.duree ? Math.round(p.duree / 60 * 10) / 10 + ' min' : '–', num(p.fc) ? f0(p.fc) + ' bpm' : '–', num(p.max) ? f0(p.max) + ' bpm' : '–'].map(v => String(v).replace('.', ',')), z); });
      graphe(s.courbe, s.jalons, s);
      texte('Moyenne par tranche de 10 s. La fréquence cardiaque suit l\'effort, la position et l\'état du moment : elle ne mesure pas la qualité du travail.', { gris: true, taille: 8.5 });
    }
    titre('Contexte');
    texte('Sommeil : ' + f0(av.sommeil) + ' / 10   ·   Stress : ' + f0(av.stress) + ' / 10');
    if (s.fait) texte('Exercice de la séance précédente : ' + ({ oui: 'fait', partiel: 'fait en partie', non: 'pas fait' }[s.fait] || s.fait));
    if (s.domicile) texte('Respiration à la maison depuis la dernière séance : ' + (DOMICILE[s.domicile] || s.domicile));
    texte('Exercice à faire : ' + (s.exercice || '–'));
    if (s.consigneDom) texte('Respiration à la maison : ' + s.consigneDom);
    if (s.remarques) texte('Remarques : ' + s.remarques);
    titre('Comment lire cette page');
    texte('Les écarts de mobilité viennent de toute la séance (' + (sg ? 'mouvements' : 'respiration et mouvement ensemble') + '), et aussi de la répétition du test. Ce qui compte le plus est le gain conservé d\'une séance à l\'autre. Le RMSSD varie beaucoup d\'un jour à l\'autre et ne mesure ni le stress ni la tension musculaire.', { gris: true });
    pieds();
    return doc;
  }

  const cleFormat = s => sansGuide(s) ? 'sans' : s.format === 'repos' ? 'repos' : 'respiration';

  // Évolution : valeurs « avant » de chaque séance (ce qui a été conservé) et écarts pendant la séance.
  function rapportEvolution(nom, seances, JSPDF) {
    const S = seances.slice().sort((a, b) => a.date < b.date ? -1 : 1);
    const { doc, bandeau, texte, titre, ligne, courbes, pieds } = outils(JSPDF || root.jspdf.jsPDF);
    bandeau('Évolution – ' + nom);
    texte(S.length + ' séance' + (S.length > 1 ? 's' : '') + (S.length ? ', du ' + jjAn(S[0].date) + ' au ' + jjAn(S[S.length - 1].date) : ''), { gris: true });
    texte('Repères : M = mobilisation, A = activation, I = intégration, suivi du numéro de séance dans l\'étape.', { gris: true, taille: 8.5 });
    const lib = s => jj(s.date) + (tag(s) ? ' ' + tag(s) : '');
    if (S.length >= 2) {
      const lab = S.map(s => tag(s) || jj(s.date)), et = S.map(s => s.etape ? etapeDe(s) : null);
      const av = k => S.map(s => s.avant && num(s.avant[k]) ? s.avant[k] : null);
      const travail = k => S.map(s => { const id = TRAVAIL.find(i => s.fcPhases && s.fcPhases[i]); return id && num(s.fcPhases[id][k]) ? s.fcPhases[id][k] : null; });
      const repos = (cle, k) => S.map(s => s.repos1 && s.repos2 && s.repos1.ok && s.repos2.ok && num(s[cle][k]) ? s[cle][k] : null);
      titre('En un coup d\'œil : séance après séance');
      texte('Valeurs notées au début de chaque séance, donc ce qui a été conservé. Un point absent signifie « non noté » ou « signal peu fiable ».', { gris: true, taille: 8.5 });
      courbes('Raideur et douleur (0 à 10, plus bas = mieux)', lab, et, [{ nom: 'Raideur', couleur: 'orange', vals: av('raideur') }, { nom: 'Douleur', couleur: 'bleu', vals: av('douleur') }], { min: 0, max: 10 });
      courbes('Flexion avant, doigts-sol (cm, plus bas = mieux)', lab, et, [{ nom: 'Doigts-sol', couleur: 'orange', vals: av('doigts') }]);
      courbes('Jambe tendue levée (°, plus haut = mieux)', lab, et, [{ nom: 'Droite', couleur: 'vert', vals: av('jambeD') }, { nom: 'Gauche', couleur: 'violet', vals: av('jambeG') }]);
      courbes('Rotation du haut du dos (°, plus haut = mieux)', lab, et, [{ nom: 'Droite', couleur: 'vert', vals: av('rotD') }, { nom: 'Gauche', couleur: 'violet', vals: av('rotG') }]);
      courbes('Lever de bras dos au mur, distance pouce-mur (cm, plus bas = mieux)', lab, et, [{ nom: 'Droite', couleur: 'vert', vals: av('brasD') }, { nom: 'Gauche', couleur: 'violet', vals: av('brasG') }]);
      courbes('RMSSD au repos (ms), au début et à la fin', lab, et, [{ nom: 'Début', couleur: 'gris', vals: repos('repos1', 'rm') }, { nom: 'Fin', couleur: 'vert', vals: repos('repos2', 'rm') }]);
      courbes('Fréquence cardiaque pendant le travail (bpm)', lab, et, [{ nom: 'Moyenne', couleur: 'orange', vals: travail('fc') }, { nom: 'Maximale', couleur: 'bleu', vals: travail('max') }]);
    }
    titre('Au début de chaque séance (ce qui a été conservé)');
    // Une colonne par test réellement fait au moins une fois.
    const COLS = [['douleur', 'Douleur', f0], ['raideur', 'Raideur', f0]].concat([['doigts', 'Doigts', f1], ['jambeD', 'Jambe D', f0], ['jambeG', 'Jambe G', f0], ['rotD', 'Rot. D', f0], ['rotG', 'Rot. G', f0], ['brasD', 'Bras D', f1], ['brasG', 'Bras G', f1]]
      .filter(([k]) => S.some(s => s.avant && num(s.avant[k]))));
    const pasCol = Math.min(22, 153 / COLS.length), x = [15].concat(COLS.map((c, i) => 42 + i * pasCol));
    ligne(['Date'].concat(COLS.map(c => c[1])), x, true);
    S.forEach(s => { const a = s.avant || {}; ligne([lib(s)].concat(COLS.map(([k, , f]) => f(a[k]))), x); });
    const TI = S.filter(s => gainMilieu(s, false) !== null || gainMilieu(s, true) !== null);
    if (TI.length) {
      titre('Test intermédiaire : respiration guidée ou repos calme ?');
      texte('Gain de la jambe tendue entre le début et le milieu de séance, avant tout mouvement. Moyenne des deux jambes.', { gris: true, taille: 8.5 });
      const c = comparaisonMilieu(S), q = [15, 85, 115, 150], g = v => num(v) ? signe(v) + '°' : '–';
      ligne(['Entre les deux mesures', 'Séances', 'Jambe seule', 'Avec sangle'], q, true);
      [['respiration', 'Respiration guidée'], ['repos', 'Repos calme']].forEach(([f, l]) => ligne([l, Math.max(c[f].n, c[f].nAide), g(c[f].seul), g(c[f].aide)], q));
      texte(c.texte, { style: 'bold' });
      ligne(['Séance', 'Entre les deux', 'Droite, seule', 'Gauche, seule'], q, true);
      TI.forEach(s => ligne([lib(s), s.format === 'repos' ? 'repos calme' : 'respiration', g(ecart(s.avant && s.avant.jambeD, s.milieu.jambeD)), g(ecart(s.avant && s.avant.jambeG, s.milieu.jambeG))], q));
    }
    titre('Cœur au repos, au début puis à la fin (ou après la respiration)');
    const y2 = [15, 42, 85, 125, 155];
    ligne(['Date', 'Entre les deux repos', 'RMSSD (ms)', 'FC (bpm)', 'Signal'], y2, true);
    S.forEach(s => { const c = comparaison(s), a = s.repos1 || {}, b = s.repos2 || {};
      ligne([lib(s), sansGuide(s) ? 'séance' : s.format === 'repos' ? 'repos calme' : 'respiration', f1(a.rm) + ' > ' + f1(b.rm), f0(a.fc) + ' > ' + f0(b.fc), c.rm === null ? '–' : c.fiable ? 'correct' : 'peu fiable'], y2); });
    titre('Écart moyen de RMSSD, séances au signal correct');
    [['respiration', 'Avec respiration guidée'], ['repos', 'Avec repos calme'], ['sans', 'Séance entière, sans respiration guidée']].forEach(([f, l]) => {
      const v = S.filter(s => cleFormat(s) === f).map(comparaison).filter(c => c.fiable).map(c => c.rm);
      if (f === 'sans' && !v.length && !S.some(s => cleFormat(s) === 'sans')) return;
      texte(l + ' : ' + (v.length ? signe(v.reduce((p, q) => p + q, 0) / v.length) + ' ms sur ' + v.length + ' séance' + (v.length > 1 ? 's' : '') : 'pas encore de séance'));
    });
    const T = S.filter(s => s.fcPhases && TRAVAIL.some(id => s.fcPhases[id]));
    if (T.length) {
      titre('Fréquence cardiaque pendant le travail');
      const z = [15, 42, 90, 125, 160];
      ligne(['Date', 'Phase', 'FC moyenne', 'FC maximale', 'Signal'], z, true);
      T.forEach(s => { const id = TRAVAIL.find(i => s.fcPhases[i]), p = s.fcPhases[id];
        ligne([lib(s), nomPhase(id, s), num(p.fc) ? f0(p.fc) + ' bpm' : '–', num(p.max) ? f0(p.max) + ' bpm' : '–', p.duree ? Math.round(p.duree / 60) + ' min' : '–'], z); });
    }
    const D = S.filter(s => s.domicile);
    if (D.length) {
      titre('Respiration à la maison (déclarée)');
      texte(D.map(s => lib(s) + ' : ' + (DOMICILE[s.domicile] || s.domicile)).join('   ·   '));
    }
    const Z = S.filter(s => s.zone || nomsSequence(s).length);
    if (Z.length) {
      titre('Zones et exercices');
      Z.forEach(s => texte(lib(s) + ' · ' + (s.zone || 'zone non notée') + (nomsSequence(s).length ? ' : ' + nomsSequence(s).map(p => p[1]).join(', ') : '')));
    }
    texte('Sur une seule personne et peu de séances, ces comparaisons restent des indications, pas des preuves.', { gris: true });
    pieds();
    return doc;
  }

  const API = { pistes, bilanAide, aMilieu, lignesMilieu, NOTE_MARGE, gainMilieu, comparaisonMilieu, MILIEU, ZONES_MILIEU, MESURES, mesuresPour, ETAPES, BLOCS, DEFAUTS, REPOS, MAX_EXOS, listeExos, nomsSequence, DOMICILE, TRAVAIL, lireNombre, resumeRepos, resumeFC, courbeDepuisBins, criterePassage, comparaison, lecture, rapportSeance, rapportEvolution, etapeDe, etiquette, tag, sansGuide, f0, f1, signe, ecart, jj };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.VFCSeance = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
