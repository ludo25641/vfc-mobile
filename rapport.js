/* Rapport PDF d'une séance (jsPDF). Les graphiques sont tracés en vectoriel à partir de l'historique. */
(function (root) {
  'use strict';
  const COUL = { fc: [190, 60, 30], rm: [40, 120, 70], amp: [110, 70, 190], syn: [30, 110, 180],
                 grille: [225, 225, 220], texte: [40, 40, 40], gris: [110, 110, 110], ref: [90, 90, 90], exo: [225, 238, 255] };
  const NIV = { net: ['Apaisement net', [30, 150, 80]], probable: ['Apaisement probable', [110, 190, 120]],
                progres: ['En progression', [240, 190, 70]], non: ['Pas encore', [200, 200, 195]] };

  const med = a => { const v = a.filter(x => x !== null && !Number.isNaN(x)).sort((p, q) => p - q);
    if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const moy = a => { const v = a.filter(x => x !== null && !Number.isNaN(x)); return v.length ? v.reduce((p, q) => p + q, 0) / v.length : null; };
  const f1 = x => x === null || x === undefined ? '–' : (Math.round(x * 10) / 10).toString().replace('.', ',');
  const f0 = x => x === null || x === undefined ? '–' : Math.round(x).toString();
  const dur = s => s === null || s === undefined ? '–' : (s >= 90 ? Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s' : Math.round(s) + ' s');

  function graphique(doc, x, y, w, h, titre, serie, o) {
    // serie : [[t_s, valeur|null]...]. o : {coul, ref, bande:[bas,haut], seuil, exo, unite, min, max}
    const pts = serie.filter(p => p[1] !== null && !Number.isNaN(p[1]));
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...COUL.texte); doc.text(titre, x, y - 2.5);
    doc.setDrawColor(...COUL.grille); doc.setLineWidth(0.2); doc.rect(x, y, w, h);
    if (pts.length < 2) { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...COUL.gris);
      doc.text('Pas assez de données', x + 3, y + h / 2); return; }
    const tmax = serie.length ? serie[serie.length - 1][0] : 1;
    let vals = pts.map(p => p[1]); if (o.ref != null) vals.push(o.ref); if (o.bande) vals.push(...o.bande); if (o.seuil != null) vals.push(o.seuil);
    let lo = o.min != null ? o.min : Math.min(...vals), hi = o.max != null ? o.max : Math.max(...vals);
    if (hi - lo < 1) { hi += 0.5; lo -= 0.5; }
    const pad = (hi - lo) * 0.08; if (o.min == null) lo -= pad; if (o.max == null) hi += pad;
    const X = t => x + (t / tmax) * w, Y = v => y + h - ((v - lo) / (hi - lo)) * h;
    (o.exo || []).forEach(([a, b]) => { const t2 = b === null ? tmax : b; doc.setFillColor(...COUL.exo);
      doc.rect(X(a), y, Math.max(0.5, X(t2) - X(a)), h, 'F'); });
    if (o.bande) { doc.setFillColor(238, 238, 234); const y1 = Y(Math.min(hi, o.bande[1])), y2 = Y(Math.max(lo, o.bande[0]));
      doc.rect(x, y1, w, Math.max(0, y2 - y1), 'F'); }
    doc.setDrawColor(...COUL.grille); doc.rect(x, y, w, h);
    // graduations Y
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...COUL.gris);
    const brut = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(brut))), r = brut / mag;
    const pasY = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10) * mag;
    for (let v = Math.ceil(lo / pasY) * pasY; v <= hi + 1e-9; v += pasY) { doc.setDrawColor(...COUL.grille); doc.line(x, Y(v), x + w, Y(v));
      doc.text(f0(v), x - 1.5, Y(v) + 1, { align: 'right' }); }
    // graduations X (minutes)
    const pas = tmax > 1200 ? 300 : tmax > 480 ? 120 : tmax > 180 ? 60 : 30;
    for (let t = 0; t <= tmax; t += pas) doc.text(t >= 60 ? Math.round(t / 60) + ' min' : t + ' s', X(t), y + h + 3.5, { align: t === 0 ? 'left' : 'center' });
    if (o.ref != null) { doc.setDrawColor(...COUL.ref); doc.setLineDashPattern([1.2, 1.2], 0); doc.setLineWidth(0.3); doc.line(x, Y(o.ref), x + w, Y(o.ref)); doc.setLineDashPattern([], 0); }
    if (o.seuil != null) { doc.setDrawColor(...COUL.ref); doc.setLineDashPattern([0.8, 1.6], 0); doc.setLineWidth(0.3); doc.line(x, Y(o.seuil), x + w, Y(o.seuil)); doc.setLineDashPattern([], 0); }
    doc.setDrawColor(...o.coul); doc.setLineWidth(0.5);
    let prec = null;
    serie.forEach(p => { if (p[1] === null || Number.isNaN(p[1])) { prec = null; return; }
      if (prec) doc.line(X(prec[0]), Y(prec[1]), X(p[0]), Y(p[1])); prec = p; });
    doc.setLineWidth(0.2);
    if (o.legende) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...COUL.gris); doc.text(o.legende, x + w, y - 2.5, { align: 'right' }); }
  }

  function creerRapport(etat, date, jsPDFClasse, resonance) {
    const TOTAL = resonance ? 4 : 3;
    const JS = jsPDFClasse || (root.jspdf && root.jspdf.jsPDF);
    const doc = new JS({ unit: 'mm', format: 'a4' });
    const P = etat.profil || {}, hist = etat.hist;
    const L = 15, W = 180;
    const dsec = hist.length ? hist[hist.length - 1][0] : 0;
    const rm = hist.map(h => h[1]), fc = hist.map(h => h[2]), am = hist.map(h => h[3]), co = hist.map(h => h[4] === null ? null : 100 * h[4]);
    const jug = hist.map(h => h[5]).filter(n => NIV[n]);
    const pct = n => jug.length ? 100 * jug.filter(v => v === n).length / jug.length : null;
    const pad2 = n => String(n).padStart(2, '0');
    const dTxt = pad2(date.getDate()) + '/' + pad2(date.getMonth() + 1) + '/' + date.getFullYear() + ' à ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes());
    const sexe = { femme: 'femme', homme: 'homme' }[P.sexe] || '';
    const exo = (etat.exo_periodes || []).map(p => [p[0], p[1]]);
    const tExo = exo.reduce((s, p) => s + ((p[1] === null ? dsec : p[1]) - p[0]), 0);

    // ---- en-tête
    doc.setFillColor(40, 130, 80); doc.rect(0, 0, 210, 24, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.text('Rapport de séance – variabilité cardiaque', L, 12);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    doc.text((P.nom || '') + (P.age ? ', ' + P.age + ' ans' : '') + (sexe ? ', ' + sexe : '') + '  ·  ' + dTxt + '  ·  durée ' + dur(dsec), L, 19);
    let y = 34;

    // ---- chiffres clés
    doc.setTextColor(...COUL.texte); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Chiffres clés', L, y); y += 3;
    const n = Math.max(1, Math.floor(rm.filter(v => v !== null).length / 4));
    const rmV = rm.filter(v => v !== null), debut = med(rmV.slice(0, n)), fin = med(rmV.slice(-n));
    const nor = (P.age && root.VFC && root.VFC.normeRmssd) ? root.VFC.normeRmssd(P.age, P.sexe) : null;
    const lignes = [
      ['Fréquence cardiaque moyenne', f0(moy(fc)) + ' bpm', 'Min – max : ' + f0(Math.min(...fc.filter(v => v !== null))) + ' – ' + f0(Math.max(...fc.filter(v => v !== null))) + ' bpm'],
      ['RMSSD médian (séance entière)', f1(med(rm)) + ' ms', 'Début ' + f1(debut) + ' ms, fin ' + f1(fin) + ' ms' + (nor ? '  ·  repère ' + P.age + ' ans : ' + f0(nor.bas) + ' à ' + f0(nor.haut) + ' ms' : '')],
      ['Oscillation avec la respiration', f1(med(am)) + ' bpm', 'Amplitude crête à crête (médiane)'],
      ['Synchronisation avec la respiration', f0(med(co)) + ' %', 'Part du signal calée sur le rythme respiratoire (médiane)'],
      ['Exercice respiratoire guidé', tExo > 0 ? dur(tExo) : 'non utilisé', tExo > 0 ? f0(100 * tExo / Math.max(1, dsec)) + ' % de la séance' : ''],
    ];
    y += 3;
    lignes.forEach(([a, b, c], i) => {
      if (i % 2 === 0) { doc.setFillColor(246, 246, 242); doc.rect(L, y - 4.2, W, 8.6, 'F'); }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...COUL.texte); doc.text(a, L + 2, y + 0.5);
      doc.setFont('helvetica', 'bold'); doc.text(b, L + 72, y + 0.5);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...COUL.gris); doc.text(c, L + 100, y + 0.5);
      y += 8.6;
    });
    y += 5;


    // ---- phases avant / pendant / après l'exercice guidé
    doc.setTextColor(...COUL.texte); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Avant, pendant, après l\'exercice guidé', L, y); y += 3;
    const SKIP = 60;   // le RMSSD est glissant sur 60 s : on écarte la minute qui suit chaque changement de phase
    const stats = (pred) => { const hh = hist.filter(h => pred(h[0]));
      return { n: hh.length, fc: moy(hh.map(h => h[2])), rm: med(hh.map(h => h[1])), am: med(hh.map(h => h[3])), co: med(hh.map(h => h[4] === null ? null : 100 * h[4])) }; };
    const dansExo = t => exo.some(p => t >= p[0] + SKIP && t <= (p[1] === null ? Infinity : p[1]));
    let phases = null;
    if (exo.length) {
      const d0 = exo[0][0], dernier = exo[exo.length - 1], fin = dernier[1];
      const avant = d0 >= 45 ? { nom: 'Avant (respiration naturelle)', dur: d0, s: stats(t => t <= d0) } : null;
      const pend = { nom: 'Pendant (respiration guidée)', dur: tExo, s: stats(dansExo) };
      const apres = (fin !== null && dsec - fin >= 90) ? { nom: 'Après (respiration naturelle)', dur: dsec - fin, s: stats(t => t >= fin + SKIP) } : null;
      phases = { avant, pend, apres, fin };
    }
    y += 3;
    if (phases) {
      const cols = [L + 2, L + 58, L + 80, L + 100, L + 123, L + 160];
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...COUL.gris);
      ['Phase', 'Durée', 'FC (bpm)', 'RMSSD (ms)', 'Oscillation (bpm)', 'Synchro (%)'].forEach((t, i) => doc.text(t, cols[i], y));
      y += 2;
      [phases.avant, phases.pend, phases.apres].forEach((p, i) => {
        y += 6.4; if (i % 2 === 0) { doc.setFillColor(246, 246, 242); doc.rect(L, y - 4.4, W, 6.4, 'F'); }
        doc.setTextColor(...COUL.texte); doc.setFontSize(9.5);
        if (!p) { const nom = i === 0 ? 'Avant : trop court (moins de 45 s)' : 'Après : non mesurée (moins de 90 s)'; doc.setFont('helvetica', 'italic'); doc.setTextColor(...COUL.gris); doc.text(nom, cols[0], y); return; }
        doc.setFont('helvetica', 'normal'); doc.text(p.nom, cols[0], y);
        doc.text(dur(p.dur), cols[1], y); doc.setFont('helvetica', 'bold');
        doc.text(f0(p.s.fc), cols[2], y); doc.text(f1(p.s.rm), cols[3], y); doc.text(f1(p.s.am), cols[4], y); doc.text(f0(p.s.co), cols[5], y);
      });
      y += 7; doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      let note;
      if (phases.avant && phases.apres) {
        const dfc = phases.apres.s.fc - phases.avant.s.fc, drm = phases.apres.s.rm - phases.avant.s.rm;
        const sg = v => (v > 0 ? '+' : '') + f1(v).replace('-', '-');
        note = 'Après moins avant, tous deux en respiration naturelle : FC ' + sg(dfc) + ' bpm, RMSSD ' + sg(drm) + ' ms. Seule cette comparaison renseigne sur un effet qui dure (un écart de quelques ms ou bpm peut aussi être du hasard).';
        doc.setTextColor(...COUL.texte);
      } else {
        note = 'Phase « après » non mesurée : pour savoir si l\'effet persiste, terminez l\'exercice puis restez 3 à 5 minutes immobile, en respiration naturelle, avant de terminer la séance.';
        doc.setTextColor(170, 70, 30);
      }
      const sp = doc.splitTextToSize(note, W); doc.text(sp, L, y); y += 4.6 * sp.length;
      doc.setTextColor(...COUL.gris); doc.setFontSize(8.5);
      const sp2 = doc.splitTextToSize('Pendant l\'exercice, le RMSSD est amplifié par la respiration lente elle-même : il ne reflète pas le tonus de repos. La première minute après chaque changement de phase est écartée du calcul.', W);
      doc.text(sp2, L, y + 4); y += 4 + 4.2 * sp2.length + 6;
    } else {
      doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...COUL.gris);
      doc.text('Pas d\'exercice guidé pendant cette séance : pas de comparaison avant / pendant / après.', L, y + 2); y += 11;
    }

    // ---- bilan du bandeau
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...COUL.texte); doc.text('Bilan de la séance', L, y); y += 5;
    if (jug.length) {
      let x0 = L; const ordre = ['net', 'probable', 'progres', 'non'];
      // frise chronologique
      const tmax = Math.max(1, dsec);
      hist.forEach((h, i) => { if (!NIV[h[5]]) return; const t1 = h[0], t0 = i ? hist[i - 1][0] : 0;
        doc.setFillColor(...NIV[h[5]][1]); doc.rect(L + W * t0 / tmax, y, Math.max(0.3, W * (t1 - t0) / tmax), 6, 'F'); });
      doc.setDrawColor(...COUL.grille); doc.rect(L, y, W, 6);
      y += 10;
      doc.setFontSize(9);
      ordre.forEach(k => { doc.setFillColor(...NIV[k][1]); doc.rect(x0, y - 2.8, 3.5, 3.5, 'F'); doc.setFont('helvetica', 'normal'); doc.setTextColor(...COUL.texte);
        const t = NIV[k][0] + ' ' + f0(pct(k)) + ' %'; doc.text(t, x0 + 5, y); x0 += 5 + doc.getTextWidth(t) + 7; });
      y += 7;
    } else { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...COUL.gris); doc.text('Séance trop courte pour être jugée (calibrage non terminé).', L, y + 2); y += 9; }

    // ---- référence
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...COUL.texte);
    if (etat.ref !== null && etat.ref !== undefined) {
      const rtxt = 'Référence personnelle (calibrage) : RMSSD ' + f0(etat.ref) + ' ms, FC ' + f0(etat.ref_hr) + ' bpm' + (etat.ref_amp != null ? ', oscillation ' + f1(etat.ref_amp) + ' bpm' : '') + '.';
      doc.text(doc.splitTextToSize(rtxt, W), L, y); y += 5;
      if (etat.ref_note) { doc.setTextColor(...COUL.gris); doc.setFontSize(8.5); const sn = doc.splitTextToSize(etat.ref_note, W); doc.text(sn, L, y); y += 4.2 * sn.length + 1; doc.setFontSize(9.5); doc.setTextColor(...COUL.texte); }
      const fiable = etat.ref_fiable === false;
      doc.setTextColor(...(fiable ? [170, 70, 30] : [40, 120, 70]));
      const ftxt = fiable ? 'Référence à interpréter avec prudence : ' + (etat.ref_raisons || []).join(' ; ') + '.' : 'Référence jugée fiable (signal stable pendant le calibrage).' +
        ((etat.ref_raisons || []).length ? ' À noter : ' + etat.ref_raisons.join(' ; ') + '.' : '');
      const sp = doc.splitTextToSize(ftxt, W); doc.text(sp, L, y); y += 4.6 * sp.length + 2;
    } else { doc.text('Pas de référence (calibrage non terminé) : le bilan ci-dessus n\'est pas disponible.', L, y); y += 7; }

    // ---- récupérations
    const rcs = etat.toutes_recups ? etat.toutes_recups() : [];
    if (rcs.length) {
      doc.setTextColor(...COUL.texte); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Récupération après effort', L, y + 2); y += 8;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
      rcs.forEach((r, i) => { if (!r) return;
        const t = (rcs.length > 1 ? (i + 1) + '. ' : '') + 'Pic ' + f0(r.fc_pic) + ' bpm · -20 bpm en ' + dur(r.t20) + ' · retour à la FC de référence : ' + dur(r.t_ref) + ' · retour du RMSSD : ' + dur(r.t_rm) + ' (respiration ' + r.mode + ')';
        const sp = doc.splitTextToSize(t, W); doc.text(sp, L, y); y += 4.6 * sp.length + 1; });
      y += 2;
    }


    // ---- guide de lecture
    y = Math.max(y + 4, 175);
    doc.setTextColor(...COUL.texte); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Comment lire ce rapport', L, y); y += 6;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    [['RMSSD', 'mesure la variabilité du rythme du cœur d\'un battement à l\'autre (en ms). Plus il est élevé au repos, plus le système nerveux parasympathique (le « frein » du cœur) est actif.'],
     ['Oscillation et synchronisation', 'quand la respiration est lente et régulière (environ 6 cycles par minute), la fréquence cardiaque monte et descend au même rythme : l\'oscillation en mesure l\'amplitude, la synchronisation la part du signal calée sur la respiration.'],
     ['Bilan', 'l\'apaisement est jugé par rapport à la référence personnelle prise en début de séance : RMSSD (ou oscillation en mode exercice) au moins 20 à 30 % au-dessus, synchronisation au moins 50 %, FC au moins 2 bpm sous la référence. Trois signaux = net, deux = probable, un = en progression.'],
     ['Limites', 'une séance isole peu de choses : la référence dépend de l\'état au début, et un contact imparfait de la ceinture peut fausser quelques secondes. Comparez plutôt plusieurs séances.']
    ].forEach(([t, d]) => { doc.setFont('helvetica', 'bold'); doc.text(t + ' : ', L, y);
      const dx = doc.getTextWidth(t + ' : '); doc.setFont('helvetica', 'normal');
      const sp = doc.splitTextToSize(d, W - dx); doc.text(sp[0], L + dx, y);
      const reste = doc.splitTextToSize(sp.slice(1).join(' '), W); if (sp.length > 1) { doc.text(reste, L, y + 4.4); y += 4.4 * reste.length; } y += 6.5; });

    // ---- page 2 : graphiques
    doc.setFontSize(8); doc.setTextColor(...COUL.gris);
    const pied = (num) => { doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(...COUL.gris);
      doc.text('Repère de bien-être issu d\'une ceinture Polar H10, sans valeur de diagnostic ni avis médical. Les valeurs de référence d\'âge sont indicatives.', L, 289);
      doc.text('Page ' + num + '/' + TOTAL, 195, 289, { align: 'right' }); };
    pied(1);
    doc.addPage();
    doc.setFillColor(40, 130, 80); doc.rect(0, 0, 210, 14, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text('Évolution pendant la séance – ' + (P.nom || ''), L, 9);
    const lg = tExo > 0 ? 'zone bleue : exercice guidé' : '';
    let gy = 30; const gh = 48, gap = 16, gx = L + 6, gw = W - 6;
    graphique(doc, gx, gy, gw, gh, 'Fréquence cardiaque (bpm)', hist.map(h => [h[0], h[2]]), { coul: COUL.fc, ref: etat.ref_hr, exo, legende: (etat.ref_hr != null ? 'pointillés : référence · ' : '') + lg }); gy += gh + gap;
    graphique(doc, gx, gy, gw, gh, 'RMSSD glissant sur 60 s (ms)', hist.map(h => [h[0], h[1]]), { coul: COUL.rm, ref: etat.ref, bande: nor ? [nor.bas, nor.haut] : null, exo, legende: (nor ? 'zone grise : repère de l\'âge · ' : '') + (etat.ref != null ? 'pointillés : référence' : '') }); gy += gh + gap;
    graphique(doc, gx, gy, gw, gh, 'Oscillation de la FC avec la respiration (bpm, crête à crête)', hist.map(h => [h[0], h[3]]), { coul: COUL.amp, ref: etat.ref_amp, exo, min: 0, legende: etat.ref_amp != null ? 'pointillés : référence' : '' }); gy += gh + gap;
    graphique(doc, gx, gy, gw, gh, 'Synchronisation avec le rythme respiratoire (%)', hist.map(h => [h[0], h[4] === null ? null : 100 * h[4]]), { coul: COUL.syn, seuil: 50, exo, min: 0, max: 100, legende: 'pointillés : seuil de 50 %' });
    pied(2);
    // ---- page 3 : indicateurs détaillés par phase
    doc.addPage();
    doc.setFillColor(40, 130, 80); doc.rect(0, 0, 210, 14, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text('Indicateurs détaillés – ' + (P.nom || ''), L, 9);
    const IND = root.VFC && root.VFC.indicateursSegment;
    const segRR = (a, b) => { const r = []; for (let i = 0; i < etat.t.length; i++) if (etat.t[i] >= a && etat.t[i] <= b) r.push(etat.rr[i]); return r; };
    const finExo = (phases && phases.fin !== null) ? phases.fin : null;
    const colonnes = [];
    if (phases) {
      if (phases.avant) colonnes.push({ nom: 'Avant', guide: false, seg: segRR(0, exo[0][0]) });
      colonnes.push({ nom: 'Pendant (guidé)', guide: true, seg: exo.flatMap(p => segRR(p[0] + SKIP, p[1] === null ? dsec + 10 : p[1])) });
      if (phases.apres) colonnes.push({ nom: 'Après', guide: false, seg: segRR(finExo + SKIP, dsec + 10) });
    } else colonnes.push({ nom: 'Séance entière', guide: false, seg: segRR(0, dsec + 10) });
    colonnes.forEach(c => { c.r = IND ? IND(c.seg) : null; });
    let ty = 26; const cx = [L + 2, L + 62], cw = (W - 62) / colonnes.length;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...COUL.gris); doc.text('Indicateur', cx[0], ty);
    colonnes.forEach((c, i) => doc.text(c.nom, L + 62 + i * cw, ty));
    const v1 = (r, k, f) => (r && r[k] !== null && r[k] !== undefined) ? f(r[k]) : '–';
    const lignesI = [
      ['Durée analysée', c => v1(c.r, 'duree', dur)],
      ['FC moyenne (bpm)', c => v1(c.r, 'fc', f0)],
      ['SDNN brut (ms)', c => v1(c.r, 'sdnn', f1)],
      ['SDNN détendu, comme Kubios (ms)', c => v1(c.r, 'sdnn_d', f1)],
      ['RMSSD (ms)', c => v1(c.r, 'rmssd', f1)],
      ['pNN50 (%)', c => v1(c.r, 'pnn50', f1)],
      ['Puissance LF 0,04–0,15 Hz (ms2)', c => v1(c.r, 'lf_d', f0)],
      ['Puissance HF 0,15–0,40 Hz (ms2)', c => v1(c.r, 'hf_d', f0)],
      ['LF/HF', c => c.guide ? 'non interprétable' : (c.r && c.r.pic !== null && c.r.pic < 9 ? v1(c.r, 'lf_hf_d', f1) + ' *' : v1(c.r, 'lf_hf_d', f1))],
      ['Part de la puissance en LF (%)', c => v1(c.r, 'p_lf_pct_d', f0)],
      ['Pic spectral (cycles/min)', c => v1(c.r, 'pic', f1)],
      ['Battements corrigés (%)', c => v1(c.r, 'pct_corriges', f1)]
    ];
    lignesI.forEach(([nom, fn], i) => { ty += 7.4;
      if (i % 2 === 0) { doc.setFillColor(246, 246, 242); doc.rect(L, ty - 4.9, W, 7.4, 'F'); }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...COUL.texte); doc.text(nom, cx[0], ty);
      doc.setFont('helvetica', 'bold'); colonnes.forEach((c, k) => doc.text(fn(c), L + 62 + k * cw, ty)); });
    ty += 12;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...COUL.texte); doc.text('Comment lire ces indicateurs', L, ty); ty += 6;
    doc.setFontSize(9);
    [['SDNN', 'variabilité globale (écart-type des intervalles). Deux valeurs : brut, qui inclut les dérives lentes du rythme, et détendu, où la tendance lente est retirée (smoothness priors, lambda 500) comme dans Kubios HRV. Seul le détendu est comparable à Kubios.'],
     ['RMSSD et pNN50', 'variabilité rapide, d\'un battement à l\'autre : ce sont les repères du « frein » parasympathique. Le pNN50 est la part des écarts supérieurs à 50 ms ; il est souvent proche de 0 chez les personnes dont le RMSSD est bas.'],
     ['LF et HF', 'puissance du signal détendu dans deux bandes de fréquence (spectre de Welch par fenêtres de 300 s au-delà de 6 min). HF (0,15-0,40 Hz) correspond à la respiration normale. LF (0,04-0,15 Hz) mélange plusieurs influences. Écart de l\'ordre de 10 % sur LF avec Kubios, HF concordant.'],
     ['LF/HF', 'parfois présenté comme un « équilibre sympathique / parasympathique » : cette lecture est contestée. Elle n\'a aucun sens quand la respiration est lente (moins de 9 cycles par minute, repéré par *) ou guidée : tout le signal tombe alors dans LF.'],
     ['Fiabilité', 'les résultats fréquentiels demandent au moins 90 s de signal propre et sont plus stables au-delà de 2 minutes. Une part de battements corrigés supérieure à 5 % doit faire prendre les chiffres avec prudence. La première minute qui suit chaque changement de phase est écartée.']
    ].forEach(([t, d]) => { doc.setFont('helvetica', 'bold'); doc.setTextColor(...COUL.texte); doc.text(t + ' : ', L, ty);
      const dx = doc.getTextWidth(t + ' : '); doc.setFont('helvetica', 'normal'); const sp = doc.splitTextToSize(d, W - dx); doc.text(sp[0], L + dx, ty);
      const reste = doc.splitTextToSize(sp.slice(1).join(' '), W); if (sp.length > 1) { doc.text(reste, L, ty + 4.4); ty += 4.4 * reste.length; } ty += 6.5; });
    pied(3);
    if (resonance) pageResonance(doc, resonance, P.nom, 4, TOTAL);
    return doc;

  }



  // ===== Test de fréquence de résonance =====
  // etapes : [{cpm, t0, t1}] (secondes depuis le début de séance). On écarte la 1re minute de chaque étape.
  const cp = x => (Math.round(x * 10) / 10).toFixed(1).replace('.', ',');
  function resultatResonance(etat, etapes) {
    const V = root.VFC, SK = 60;
    const segRR = (a, b) => { const r = []; for (let i = 0; i < etat.t.length; i++) if (etat.t[i] >= a && etat.t[i] <= b) r.push(etat.rr[i]); return r; };
    const lignes = etapes.map(e => {
      const seg = segRR(e.t0 + SK, e.t1), base = { cpm: e.cpm, dur: Math.max(0, e.t1 - e.t0 - SK) };
      if (!V || seg.length < 40 || base.dur < 60) return Object.assign(base, { ok: false, raison: 'étape trop courte' });
      // seuil large : une forte oscillation respiratoire est un signal, pas un artefact (le pic isolé reste corrigé)
      const c = V.corrigerArtefacts(seg, 0.35), o = c ? V.analyseOscillation(c.rr) : null, ind = V.indicateursSegment(seg, 4.0, 0.35);
      if (!c || !o || !ind) return Object.assign(base, { ok: false, raison: 'signal insuffisant' });
      const r = Object.assign(base, { amp: o.amp, coh: 100 * o.coh, resp: o.resp, lf: ind.lf, sdnn: ind.sdnn, rmssd: ind.rmssd, fc: ind.fc, corr: c.pct });
      if (r.corr > 10) { r.ok = false; r.raison = 'trop de battements corrigés'; }
      else if (r.coh < 50) { r.ok = false; r.raison = 'synchronisation faible'; }
      else if (Math.abs(r.resp - r.cpm) > 1.0) { r.ok = false; r.raison = 'respiration différente du guide'; }
      else r.ok = true;
      return r;
    });
    const v = lignes.filter(l => l.ok);
    let retenu = null, plage = null, texte;
    if (v.length) {
      const best = v.reduce((p, q) => q.amp > p.amp ? q : p);
      retenu = best.cpm;
      const proches = v.filter(l => l.amp >= 0.9 * best.amp).map(l => l.cpm);
      plage = [Math.min(...proches), Math.max(...proches)];
      texte = plage[0] === plage[1] ? 'Rythme retenu : ' + cp(retenu) + ' cycles par minute.'
        : 'Rythme retenu : ' + cp(retenu) + ' cycles par minute (plateau entre ' + cp(plage[0]) + ' et ' + cp(plage[1]) + ' : écart de moins de 10 % en amplitude).';
    } else if (!lignes.length) texte = 'Test interrompu avant la fin de la première étape : pas de résultat.';
    else texte = 'Résultat non concluant : aucune étape n\'a réuni un signal propre, une bonne synchronisation et une respiration conforme au guide.';
    return { lignes, retenu, plage, texte, valides: v.length };
  }

  function pageResonance(doc, res, nom, num, total) {
    doc.addPage();
    doc.setFillColor(40, 130, 80); doc.rect(0, 0, 210, 14, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text('Test de fréquence de résonance – ' + (nom || ''), 15, 9);
    const L = 15, W = 180;
    // conclusion
    doc.setFillColor(res.retenu !== null ? 230 : 250, res.retenu !== null ? 242 : 236, res.retenu !== null ? 233 : 225); doc.roundedRect(L, 22, W, 16, 2, 2, 'F');
    doc.setTextColor(...COUL.texte); doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
    const sp = doc.splitTextToSize(res.texte, W - 8); doc.text(sp, L + 4, 29);
    // histogramme
    const gx = L + 8, gy = 58, gw = W - 8, gh = 62, n = res.lignes.length;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('Amplitude de l\'oscillation de la FC selon le rythme (bpm, crête à crête)', gx, gy - 4);
    doc.setDrawColor(...COUL.grille); doc.setLineWidth(0.2); doc.rect(gx, gy, gw, gh);
    const mx = Math.max(1, ...res.lignes.filter(l => l.amp).map(l => l.amp)) * 1.15;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...COUL.gris);
    const brut = mx / 4, mag = Math.pow(10, Math.floor(Math.log10(brut))), rr0 = brut / mag, pas = (rr0 <= 1 ? 1 : rr0 <= 2 ? 2 : rr0 <= 5 ? 5 : 10) * mag;
    for (let v = 0; v <= mx; v += pas) { const yy = gy + gh - v / mx * gh; doc.setDrawColor(...COUL.grille); doc.line(gx, yy, gx + gw, yy); doc.text(f0(v), gx - 1.5, yy + 1, { align: 'right' }); }
    const bw = gw / n;
    res.lignes.forEach((l, i) => {
      const x0 = gx + i * bw + bw * 0.18, w0 = bw * 0.64, h0 = l.amp ? l.amp / mx * gh : 0;
      const best = res.retenu !== null && l.cpm === res.retenu, dans = res.plage && l.ok && l.cpm >= res.plage[0] && l.cpm <= res.plage[1];
      if (l.amp) { doc.setFillColor(...(best ? [30, 130, 70] : l.ok ? (dans ? [120, 190, 140] : [150, 190, 215]) : [205, 205, 200])); doc.rect(x0, gy + gh - h0, w0, h0, 'F'); }
      doc.setTextColor(...COUL.texte); doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(cp(l.cpm), gx + i * bw + bw / 2, gy + gh + 5, { align: 'center' });
      if (l.amp) { doc.setFontSize(8); doc.text(f1(l.amp), gx + i * bw + bw / 2, gy + gh - h0 - 1.5, { align: 'center' }); }
    });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...COUL.gris); doc.text('cycles par minute (barres grises : étape écartée)', gx + gw / 2, gy + gh + 10, { align: 'center' });
    // tableau
    let y = gy + gh + 20; const cx = [L + 2, L + 24, L + 52, L + 80, L + 108, L + 132, L + 154];
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...COUL.gris);
    ['Rythme', 'Oscillation', 'LF (ms2)', 'Synchro', 'Respiration', 'RMSSD', 'Statut'].forEach((t, i) => doc.text(t, cx[i], y));
    res.lignes.forEach((l, i) => { y += 6.4; if (i % 2 === 0) { doc.setFillColor(246, 246, 242); doc.rect(L, y - 4.4, W, 6.4, 'F'); }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...COUL.texte);
      doc.setFont('helvetica', 'bold'); doc.text(cp(l.cpm) + ' /min', cx[0], y); doc.setFont('helvetica', 'normal');
      doc.text(l.amp ? f1(l.amp) + ' bpm' : '–', cx[1], y); doc.text(l.lf != null ? f0(l.lf) : '–', cx[2], y); doc.text(l.coh != null ? f0(l.coh) + ' %' : '–', cx[3], y);
      doc.text(l.resp != null ? f1(l.resp) + ' /min' : '–', cx[4], y); doc.text(l.rmssd != null ? f1(l.rmssd) + ' ms' : '–', cx[5], y);
      doc.setTextColor(...(l.ok ? [40, 120, 70] : [170, 70, 30])); doc.text(l.ok ? (res.retenu === l.cpm ? 'retenu' : 'valide') : l.raison, cx[6], y); });
    y += 12; doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...COUL.texte); doc.text('Comment lire ce test', L, y); y += 6; doc.setFontSize(9);
    [['Principe', 'chacun a un rythme de respiration où la fréquence cardiaque oscille le plus. Le test fait respirer à cinq rythmes successifs, de 6,5 à 4,5 cycles par minute, 3 minutes chacun ; la première minute de chaque étape est écartée.'],
     ['Critère', 'on retient le rythme à la plus grande amplitude, parmi les étapes où la respiration a bien suivi le guide, où la synchronisation atteint 50 % et où moins de 10 % des battements ont été corrigés.'],
     ['Limites', 'les rythmes voisins diffèrent peu : lisez le résultat à 0,5 cycle près. Il varie d\'un jour à l\'autre et la fatigue en fin de test joue. Refaites-le un autre jour avant de vous y fier. Repère de pratique, sans valeur médicale.']
    ].forEach(([t, d]) => { doc.setFont('helvetica', 'bold'); doc.setTextColor(...COUL.texte); doc.text(t + ' : ', L, y);
      const dx = doc.getTextWidth(t + ' : '); doc.setFont('helvetica', 'normal'); const s2 = doc.splitTextToSize(d, W - dx); doc.text(s2[0], L + dx, y);
      const reste = doc.splitTextToSize(s2.slice(1).join(' '), W); if (s2.length > 1) { doc.text(reste, L, y + 4.4); y += 4.4 * reste.length; } y += 6.5; });
    doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(...COUL.gris);
    doc.text('Repère de bien-être issu d\'une ceinture Polar H10, sans valeur de diagnostic ni avis médical.', L, 289); doc.text('Page ' + num + '/' + total, 195, 289, { align: 'right' });
  }

  // ===== Résumé compact d'une séance (pour l'historique) =====
  function resumeSeance(etat, date, type, extra) {
    const hist = etat.hist, P = etat.profil || {};
    const dsec = hist.length ? hist[hist.length - 1][0] : 0, SKIP = 60;
    const exo = (etat.exo_periodes || []).map(p => [p[0], p[1]]);
    const tExo = exo.reduce((s, p) => s + ((p[1] === null ? dsec : p[1]) - p[0]), 0);
    const IND = root.VFC && root.VFC.indicateursSegment;
    const segRR = (a, b) => { const r = []; for (let i = 0; i < etat.t.length; i++) if (etat.t[i] >= a && etat.t[i] <= b) r.push(etat.rr[i]); return r; };
    const sig = (a, b, dur) => { const r = IND ? IND(segRR(a, b)) : null; if (!r) return null;
      const hh = hist.filter(h => h[0] >= a && h[0] <= b);
      return { dur: Math.round(dur), fc: r.fc, rm: r.rmssd, sdnn: r.sdnn, pnn50: r.pnn50, lf: r.lf, hf: r.hf, lfhf: r.lf_hf, pic: r.pic, corr: r.pct_corriges,
               am: med(hh.map(h => h[3])), co: med(hh.map(h => h[4] === null ? null : 100 * h[4])) }; };
    const out = { v: 1, type: type || 'seance', nom: P.nom, age: P.age, sexe: P.sexe, date: date.toISOString(), duree: Math.round(dsec), exo: Math.round(tExo),
                  ref: etat.ref, refHr: etat.ref_hr, refFiable: etat.ref_fiable !== false, entiere: sig(0, dsec + 10, dsec), avant: null, pendant: null, apres: null };
    if (exo.length) {
      const d0 = exo[0][0], fin = exo[exo.length - 1][1];
      if (d0 >= 45) out.avant = sig(0, d0, d0);
      if (fin !== null && dsec - fin >= 90) out.apres = sig(fin + SKIP, dsec + 10, dsec - fin);
    }
    if (extra) Object.assign(out, extra);
    return out;
  }

  // ===== Rapport d'évolution d'une personne (liste de résumés) =====
  function creerRapportEvolution(nom, sessions, jsPDFClasse) {
    const JS = jsPDFClasse || (root.jspdf && root.jspdf.jsPDF);
    const doc = new JS({ unit: 'mm', format: 'a4' });
    const L = 15, W = 180, S = sessions.slice().sort((a, b) => a.date < b.date ? -1 : 1);
    const jj = d => { const x = new Date(d); return String(x.getDate()).padStart(2, '0') + '/' + String(x.getMonth() + 1).padStart(2, '0'); };
    const repos = s => s.avant ? { m: s.avant, c: false } : (s.entiere ? { m: s.entiere, c: true } : null);
    doc.setFillColor(40, 130, 80); doc.rect(0, 0, 210, 24, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(17);
    doc.text('Évolution – ' + nom, L, 12); doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    const age = S.length ? S[S.length - 1].age : '';
    doc.text((age ? age + ' ans  ·  ' : '') + S.length + ' séance' + (S.length > 1 ? 's' : '') + '  ·  du ' + (S.length ? jj(S[0].date) + '/' + new Date(S[0].date).getFullYear() : '') + ' au ' + (S.length ? jj(S[S.length - 1].date) + '/' + new Date(S[S.length - 1].date).getFullYear() : ''), L, 19);
    let y = 34;
    // tableau
    doc.setTextColor(...COUL.gris); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
    const cx = [L + 2, L + 22, L + 46, L + 70, L + 94, L + 120, L + 148];
    ['Date', 'Type', 'Durée', 'FC repos', 'RMSSD repos', 'Après - avant', 'Qualité'].forEach((t, i) => doc.text(t, cx[i], y));
    S.slice(-14).forEach((s, i) => { y += 6.2; if (i % 2 === 0) { doc.setFillColor(246, 246, 242); doc.rect(L, y - 4.3, W, 6.2, 'F'); }
      const r = repos(s); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...COUL.texte);
      doc.text(jj(s.date), cx[0], y); doc.text(s.type === 'resonance' ? 'Résonance' : 'Séance', cx[1], y); doc.text(Math.round(s.duree / 60) + ' min', cx[2], y);
      doc.text(r ? f0(r.m.fc) + ' bpm' : '–', cx[3], y); doc.text(r ? f1(r.m.rm) + ' ms' + (r.c ? ' *' : '') : '–', cx[4], y);
      doc.text(s.avant && s.apres ? ((s.apres.rm - s.avant.rm > 0 ? '+' : '') + f1(s.apres.rm - s.avant.rm) + ' ms') : '–', cx[5], y);
      const corr = r ? r.m.corr : null; doc.text(corr === null || corr === undefined ? '–' : f1(corr) + ' % corr.', cx[6], y); });
    y += 5; doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(...COUL.gris);
    doc.text('* séance sans phase « avant » : valeurs de la séance entière, moins comparables. Les 14 dernières séances sont listées.', L, y);
    // graphiques d'évolution
    const gx = L + 6, gw = W - 6, gh = 40;
    const evo = (titre, valeur, yy, coul, o) => {
      const pts = S.map((s, i) => ({ i, v: valeur(s), c: (repos(s) || {}).c })).filter(p => p.v !== null && p.v !== undefined && !Number.isNaN(p.v));
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...COUL.texte); doc.text(titre, gx, yy - 2.5);
      doc.setDrawColor(...COUL.grille); doc.setLineWidth(0.2); doc.rect(gx, yy, gw, gh);
      if (pts.length < 1) { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...COUL.gris); doc.text('Pas encore de donnée', gx + 3, yy + gh / 2); return; }
      let vals = pts.map(p => p.v); if (o && o.zero) vals.push(0);
      let lo = Math.min(...vals), hi = Math.max(...vals); if (hi - lo < 1) { hi += 1; lo -= 1; } const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
      const n = Math.max(1, S.length - 1), X = i => S.length === 1 ? gx + gw / 2 : gx + 4 + (gw - 8) * i / n, Y = v => yy + gh - (v - lo) / (hi - lo) * gh;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...COUL.gris);
      const brut = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(brut))), r = brut / mag, pas = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10) * mag;
      for (let v = Math.ceil(lo / pas) * pas; v <= hi; v += pas) { doc.setDrawColor(...COUL.grille); doc.line(gx, Y(v), gx + gw, Y(v)); doc.text(f0(v), gx - 1.5, Y(v) + 1, { align: 'right' }); }
      if (o && o.zero && lo < 0 && hi > 0) { doc.setDrawColor(...COUL.ref); doc.setLineDashPattern([1.2, 1.2], 0); doc.line(gx, Y(0), gx + gw, Y(0)); doc.setLineDashPattern([], 0); }
      doc.setDrawColor(...coul); doc.setLineWidth(0.5);
      for (let k = 1; k < pts.length; k++) doc.line(X(pts[k - 1].i), Y(pts[k - 1].v), X(pts[k].i), Y(pts[k].v));
      pts.forEach(p => { doc.setFillColor(...coul); doc.setLineWidth(0.4); if (p.c) { doc.setFillColor(255, 255, 255); doc.circle(X(p.i), Y(p.v), 1.2, 'FD'); } else doc.circle(X(p.i), Y(p.v), 1.2, 'F'); });
      doc.setTextColor(...COUL.gris); doc.setFontSize(7);
      S.forEach((s, i) => { if (S.length <= 10 || i % Math.ceil(S.length / 10) === 0) doc.text(jj(s.date), X(i), yy + gh + 3.5, { align: 'center' }); });
      doc.setLineWidth(0.2);
    };
    let gy = y + 14;
    evo('RMSSD au repos (ms) – phase « avant » en respiration naturelle', s => (repos(s) ? repos(s).m.rm : null), gy, COUL.rm); gy += gh + 14;
    evo('Fréquence cardiaque au repos (bpm)', s => (repos(s) ? repos(s).m.fc : null), gy, COUL.fc); gy += gh + 14;
    evo('Écart de RMSSD, après moins avant l\'exercice (ms) : effet qui dure', s => (s.avant && s.apres ? s.apres.rm - s.avant.rm : null), gy, COUL.syn, { zero: true });
    doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(...COUL.gris);
    doc.text(doc.splitTextToSize('Repère de bien-être issu d\'une ceinture Polar H10, sans valeur de diagnostic. Comparez des séances faites dans les mêmes conditions (heure, position, repos préalable).', W), L, 286);
    return doc;
  }

  root.VFCRapport = { creerRapport, resumeSeance, creerRapportEvolution, resultatResonance };
})(typeof window !== 'undefined' ? window : globalThis);
