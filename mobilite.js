/* Journal de mobilité : liaison avec les séances de respiration et rapports PDF (jsPDF). */
(function (root) {
  'use strict';
  const f0 = x => x === null || x === undefined || Number.isNaN(x) ? '–' : Math.round(x).toString();
  const f1 = x => x === null || x === undefined || Number.isNaN(x) ? '–' : (Math.round(x * 10) / 10).toString().replace('.', ',');
  const jj = d => { const x = new Date(d); return String(x.getDate()).padStart(2, '0') + '/' + String(x.getMonth() + 1).padStart(2, '0'); };
  const jjAn = d => jj(d) + '/' + new Date(d).getFullYear();
  const hhmm = d => { const x = new Date(d); return String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0'); };
  const COUL = { texte: [31, 35, 40], gris: [107, 114, 128], grille: [227, 225, 218], avant: [150, 170, 190], apres: [40, 140, 85], vert: [40, 130, 80] };
  const num = v => v !== null && v !== undefined && !Number.isNaN(v);

  // ---- liaison avec l'historique des séances de respiration : dernière séance de la personne entre l'avant et l'après
  function rechercherCardio(rec, histo, tFin) {
    const a = new Date(rec.tAvant).getTime(), b = new Date(tFin || rec.tApres || Date.now()).getTime();
    const c = (histo || []).filter(s => s && s.nom === rec.nom && s.date && new Date(s.date).getTime() >= a && new Date(s.date).getTime() <= b)
      .sort((x, y) => x.date < y.date ? 1 : -1);
    if (!c.length) return null;
    const s = c[0];
    const out = { date: s.date, duree: s.duree, type: s.type || 'seance', avant: null, apres: null };
    if (s.avant && s.apres) { out.avant = { fc: s.avant.fc, rm: s.avant.rm }; out.apres = { fc: s.apres.fc, rm: s.apres.rm }; }
    return out;
  }

  function variations(rec) {
    const a = rec.avant || {}, b = rec.apres || {}, c = rec.cardio || {};
    const d = (x, y) => num(x) && num(y) ? y - x : null;
    return { douleur: d(a.douleur, b.douleur), amp: d(a.amp, b.amp),
             rm: c.avant && c.apres ? d(c.avant.rm, c.apres.rm) : null, fc: c.avant && c.apres ? d(c.avant.fc, c.apres.fc) : null };
  }

  function entete(doc, titre) {
    doc.setFillColor(...COUL.vert); doc.rect(0, 0, 210, 14, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text(titre, 15, 9);
  }
  function pied(doc, num_, tot) {
    doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(...COUL.gris);
    doc.text('Douleur et amplitude saisies à la main ; mesure cardiaque par ceinture Polar H10. Sans valeur médicale.', 15, 289);
    doc.text('Page ' + num_ + '/' + tot, 195, 289, { align: 'right' });
  }
  function paragraphes(doc, y, L, W, liste) {
    liste.forEach(([t, d]) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...COUL.texte); doc.text(t + ' : ', L, y);
      const dx = doc.getTextWidth(t + ' : '); doc.setFont('helvetica', 'normal'); const s2 = doc.splitTextToSize(d, W - dx); doc.text(s2[0], L + dx, y);
      const reste = doc.splitTextToSize(s2.slice(1).join(' '), W); if (s2.length > 1) { doc.text(reste, L, y + 4.4); y += 4.4 * reste.length; } y += 6.5; });
    return y;
  }

  // ---- rapport d'une mesure (1 page, à remettre à la personne)
  function rapportSeance(rec, jsPDFClasse) {
    const JS = jsPDFClasse || (root.jspdf && root.jspdf.jsPDF);
    const doc = new JS({ unit: 'mm', format: 'a4' });
    const L = 15, W = 180, u = rec.unite || '';
    entete(doc, 'Mobilité – ' + (rec.nom || ''));
    doc.setTextColor(...COUL.texte); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text('Mouvement testé : ' + (rec.mouv || '–'), L, 25);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...COUL.gris);
    doc.text('Séance du ' + jjAn(rec.tAvant) + ', de ' + hhmm(rec.tAvant) + ' à ' + (rec.tApres ? hhmm(rec.tApres) : '–') + '.', L, 31);
    const c = rec.cardio || {}, a = rec.avant || {}, b = rec.apres || {};
    const lignes = [
      { nom: 'Douleur ressentie (0 à 10)', av: a.douleur, ap: b.douleur, max: 10, fmt: v => f0(v), unite: 'pt' },
      { nom: 'Amplitude du mouvement (' + u + ')', av: a.amp, ap: b.amp, fmt: v => f1(v), unite: u }
    ];
    if (c.avant && c.apres) {
      lignes.push({ nom: 'RMSSD (ms), mesure de la ceinture', av: c.avant.rm, ap: c.apres.rm, fmt: v => f1(v), unite: 'ms' });
      lignes.push({ nom: 'Fréquence cardiaque (bpm), ceinture', av: c.avant.fc, ap: c.apres.fc, fmt: v => f0(v), unite: 'bpm' });
    }
    let y = 44; const bx = L + 62, bw = 74;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...COUL.gris);
    doc.text('Avant (gris) et après (vert)', bx, y - 4); doc.text('Variation', L + 150, y - 4);
    lignes.forEach((l, i) => {
      const yy = y + i * 24;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...COUL.texte);
      doc.text(doc.splitTextToSize(l.nom, 58), L + 2, yy + 5);
      const vals = [l.av, l.ap].filter(num), mx = l.max || (vals.length ? Math.max(...vals) * 1.25 : 1) || 1;
      [[l.av, COUL.avant], [l.ap, COUL.apres]].forEach(([v, col], k) => {
        const by = yy + k * 9;
        if (!num(v)) { doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5); doc.setTextColor(...COUL.gris); doc.text('non noté', bx, by + 5); return; }
        const w0 = Math.max(0.8, Math.min(1, v / mx) * bw);
        doc.setFillColor(...col); doc.rect(bx, by, w0, 6.5, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...COUL.texte); doc.text(l.fmt(v), bx + w0 + 2, by + 5);
      });
      if (num(l.av) && num(l.ap)) { const d = l.ap - l.av; doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...COUL.texte);
        doc.text((d > 0 ? '+' : d < 0 ? '-' : '') + l.fmt(Math.abs(d)) + ' ' + l.unite, L + 150, yy + 9); }
      doc.setDrawColor(...COUL.grille); doc.setLineWidth(0.2); doc.line(L, yy + 19.5, L + W, yy + 19.5);
    });
    let ty = y + lignes.length * 24 + 6;
    doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...COUL.gris);
    const lien = c && c.date ? (c.avant && c.apres ? 'Séance de respiration associée : le ' + jjAn(c.date) + ' à ' + hhmm(c.date) + ', ' + Math.round(c.duree / 60) + ' min (cohérence cardiaque, ceinture Polar H10).'
                                : 'Une séance de respiration a été trouvée (' + jjAn(c.date) + ') mais sans phases avant et après : pas de comparaison cardiaque.')
                            : 'Aucune séance de respiration associée à cette mesure.';
    doc.text(doc.splitTextToSize(lien, W), L, ty); ty += 12;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...COUL.texte); doc.text('Comment lire cette page', L, ty); ty += 6;
    paragraphes(doc, ty, L, W, [
      ['Qui mesure quoi', 'la douleur et l\'amplitude sont notées à la main avant et après le travail de respiration. Le RMSSD et la fréquence cardiaque, quand ils sont présents, viennent de la ceinture : « avant » pendant l\'installation, « après » pendant le retour au calme.'],
      ['Ce que cela montre', 'la respiration lente stimule le frein parasympathique du cœur : un RMSSD plus haut et une fréquence plus basse après vont dans le sens d\'une détente du système nerveux. Cette page n\'affirme pas que la tension musculaire a baissé : elle ne la mesure pas.'],
      ['Limites', 'un écart avant/après le même jour peut aussi venir d\'un effet d\'échauffement, de la répétition du test ou de l\'attente. Ce sont les mesures répétées, dans l\'historique, qui permettent de voir une tendance.']]);
    pied(doc, 1, 1);
    return doc;
  }

  // ---- rapport d'évolution (tableau + courbes de variation)
  function rapportEvolution(nom, recs, jsPDFClasse) {
    const JS = jsPDFClasse || (root.jspdf && root.jspdf.jsPDF);
    const doc = new JS({ unit: 'mm', format: 'a4' });
    const L = 15, W = 180, S = recs.filter(r => r.apres).sort((a, b) => a.tAvant < b.tAvant ? -1 : 1);
    doc.setFillColor(...COUL.vert); doc.rect(0, 0, 210, 24, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(17);
    doc.text('Mobilité, évolution – ' + nom, L, 12); doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    doc.text(S.length + ' mesure' + (S.length > 1 ? 's' : '') + (S.length ? '  ·  du ' + jjAn(S[0].tAvant) + ' au ' + jjAn(S[S.length - 1].tAvant) : ''), L, 19);
    let y = 34;
    doc.setTextColor(...COUL.gris); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
    const cx = [L + 2, L + 20, L + 70, L + 100, L + 134, L + 160];
    ['Date', 'Mouvement', 'Douleur', 'Amplitude', 'RMSSD', 'FC'].forEach((t, i) => doc.text(t, cx[i], y));
    const paire = (x, y2, fmt) => num(x) && num(y2) ? fmt(x) + ' > ' + fmt(y2) : '–';
    S.slice(-14).forEach((r, i) => { y += 6.2; if (i % 2 === 0) { doc.setFillColor(246, 246, 242); doc.rect(L, y - 4.3, W, 6.2, 'F'); }
      const a = r.avant || {}, b = r.apres || {}, c = r.cardio || {};
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8); doc.setTextColor(...COUL.texte);
      doc.text(jj(r.tAvant), cx[0], y); doc.text(doc.splitTextToSize(r.mouv || '–', 48)[0], cx[1], y);
      doc.text(paire(a.douleur, b.douleur, f0), cx[2], y); doc.text(paire(a.amp, b.amp, f0) + (num(a.amp) && num(b.amp) ? ' ' + (r.unite || '') : ''), cx[3], y);
      doc.text(c.avant && c.apres ? paire(c.avant.rm, c.apres.rm, f0) : '–', cx[4], y); doc.text(c.avant && c.apres ? paire(c.avant.fc, c.apres.fc, f0) : '–', cx[5], y); });
    y += 5; doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(...COUL.gris);
    doc.text('Chaque case donne la valeur avant puis après. RMSSD et FC viennent de la séance de respiration associée, quand elle existe.', L, y);
    const gx = L + 6, gw = W - 6, gh = 38;
    const evo = (titre, valeur, yy, coul) => {
      const pts = S.map((r, i) => ({ i, v: valeur(r) })).filter(p => num(p.v));
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...COUL.texte); doc.text(titre, gx, yy - 2.5);
      doc.setDrawColor(...COUL.grille); doc.setLineWidth(0.2); doc.rect(gx, yy, gw, gh);
      if (!pts.length) { doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...COUL.gris); doc.text('Pas encore de donnée', gx + 3, yy + gh / 2); return; }
      let lo = Math.min(0, ...pts.map(p => p.v)), hi = Math.max(0, ...pts.map(p => p.v)); if (hi - lo < 1) { hi += 1; lo -= 1; } const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
      const n = Math.max(1, S.length - 1), X = i => S.length === 1 ? gx + gw / 2 : gx + 4 + (gw - 8) * i / n, Y = v => yy + gh - (v - lo) / (hi - lo) * gh;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...COUL.gris);
      const brut = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(brut))), r0 = brut / mag, pas = (r0 <= 1 ? 1 : r0 <= 2 ? 2 : r0 <= 5 ? 5 : 10) * mag;
      for (let v = Math.ceil(lo / pas) * pas; v <= hi; v += pas) { doc.setDrawColor(...COUL.grille); doc.line(gx, Y(v), gx + gw, Y(v)); doc.text(f0(v), gx - 1.5, Y(v) + 1, { align: 'right' }); }
      doc.setDrawColor(120, 120, 120); doc.setLineDashPattern([1.2, 1.2], 0); doc.line(gx, Y(0), gx + gw, Y(0)); doc.setLineDashPattern([], 0);
      doc.setDrawColor(...coul); doc.setLineWidth(0.5);
      for (let k = 1; k < pts.length; k++) doc.line(X(pts[k - 1].i), Y(pts[k - 1].v), X(pts[k].i), Y(pts[k].v));
      pts.forEach(p => { doc.setFillColor(...coul); doc.circle(X(p.i), Y(p.v), 1.2, 'F'); });
      doc.setTextColor(...COUL.gris); doc.setFontSize(7);
      S.forEach((r, i) => { if (S.length <= 10 || i % Math.ceil(S.length / 10) === 0) doc.text(jj(r.tAvant), X(i), yy + gh + 3.5, { align: 'center' }); });
      doc.setLineWidth(0.2);
    };
    let gy = y + 14;
    evo('Variation de la douleur (après moins avant, sur 10)', r => variations(r).douleur, gy, [160, 75, 176]); gy += gh + 14;
    evo('Variation de l\'amplitude (après moins avant)', r => variations(r).amp, gy, [194, 122, 18]); gy += gh + 14;
    evo('Variation du RMSSD, séance de respiration associée (ms)', r => variations(r).rm, gy, [40, 120, 70]);
    pied(doc, 1, 1);
    return doc;
  }

  const API = { rechercherCardio, variations, rapportSeance, rapportEvolution };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.VFCMobilite = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
