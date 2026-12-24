/* Séance rehab : déroulé à l'écran, ceinture Bluetooth, enregistrement. */
'use strict';
const $ = id => document.getElementById(id);
const S_ = VFCSeance;
const CLE = 'vfc_seances_rehab', CLE_EC = 'vfc_seance_rehab_en_cours';

/* Phases dans l'ordre, selon l'étape. auto : enchaîne seule (le client est allongé, personne ne touche le téléphone).
   mesure : phase de mesure du cœur (son signal compte). La ceinture reste posée pendant toute la séance.
   libre : sans chrono, on passe à la suite quand on veut. milieu : option « test intermédiaire » (étape 1). */
function phasesPour(e, milieu) {
  const debut = [
    { id: 'calme', dur: 60, auto: true, mesure: true, titre: 'Retour au calme (10 à 11 min)', texte: 'Allongé, sans parler, respiration naturelle. Rien n\'est comparé : on efface l\'effet des tests.' },
    { id: 'repos1', dur: S_.REPOS, auto: e === 1, mesure: true, titre: 'Repos 1 (11 à 13 min)', texte: 'Même position, respiration naturelle, immobile. C\'est la mesure de départ.', suivant: 'Mesure de départ terminée : passer au travail' }
  ];
  if (e === 1) return debut.concat([
    { id: 'central', dur: 300, auto: true, mesure: true, titre: 'Respiration guidée (13 à 18 min)', texte: 'Suivre le guide, sans forcer. Si la tête tourne, respirer normalement.' },
    { id: 'repos2', dur: S_.REPOS, mesure: true, titre: 'Repos 2 (18 à 20 min)', texte: 'Arrêter de suivre le guide : respiration naturelle, immobile.', suivant: milieu ? 'Mesure terminée : passer au test de la jambe' : 'Mesure terminée : passer à la mobilisation' }
  ], milieu ? [{ id: 'milieu', dur: 120, libre: true, titre: 'Test intermédiaire (20 à 22 min)', texte: 'Client toujours allongé, sans étirement ni échauffement. Comme au début : chaque jambe seule, puis avec la sangle.', suivant: 'C\'est noté : passer à la mobilisation' }] : [], [
    { id: 'mobilisation', dur: 1260, titre: milieu ? 'Mobilisation (22 à 43 min)' : 'Mobilisation (20 à 41 min)', texte: 'Uniquement de la mobilisation : hanches, arrière des cuisses, haut du dos, selon le bilan. Mouvements lents, sur l\'expiration, sans forcer.', suivant: 'Passer au bilan' }
  ]);
  const travail = e === 2
    ? { id: 'activation', dur: 1500, titre: 'Activation (13 à 38 min)', texte: 'Uniquement de l\'activation : contractions douces dans l\'amplitude gagnée, une zone après l\'autre.' }
    : { id: 'integration', dur: 1500, titre: 'Intégration (13 à 38 min)', texte: 'Uniquement de l\'intégration : gestes du quotidien et mouvements globaux qui gênent le client.' };
  travail.suivant = 'Travail terminé : retour au calme';
  return debut.concat([travail,
    { id: 'retour', dur: 60, auto: true, mesure: true, titre: 'Retour au calme (38 à 39 min)', texte: 'Allonger le client, respiration naturelle, sans parler.' },
    { id: 'repos2', dur: S_.REPOS, mesure: true, titre: 'Repos de fin (39 à 41 min)', texte: 'Même position qu\'au repos 1, respiration naturelle, immobile. C\'est la mesure de fin.', suivant: 'Mesure terminée : passer au bilan' }
  ]);
}
let PHASES = phasesPour(1);
const etapeChoisie = () => ({ 1: 1, 2: 2, 3: 3 }[Number($('etape').value)] || 1);

let vfc = null;            // moteur de la page Cohérence cardiaque, pour la vue praticien
let praticien = false;     // vue avec la courbe du cœur, pour Ludo
let battements = [];       // derniers intervalles RR (ms), pour la courbe en direct
let etat = null;           // séance en cours (sauvegardée à chaque étape)
let ble = { dev: null, connecte: false, voulu: false, dernier: 0, fc: null, n: 0, message: '' };
let generation = 0;        // évite deux boucles de connexion en parallèle
let verrou = null, AC = null, osc = null, gain = null;

const lire = () => { try { return JSON.parse(localStorage.getItem(CLE) || '[]'); } catch (e) { return []; } };
const ecrire = l => { try { localStorage.setItem(CLE, JSON.stringify(l)); return true; } catch (e) { return false; } };
const sauver = () => { try { if (etat) localStorage.setItem(CLE_EC, JSON.stringify(etat)); } catch (e) { /* mémoire pleine : la séance reste à l'écran */ } };
const oublier = () => { try { localStorage.removeItem(CLE_EC); } catch (e) { /* rien */ } };
const erreur = (id, t) => { $(id).textContent = t || ''; $(id).hidden = !t; };

/* ---------- formulaires ---------- */
document.querySelectorAll('select.note10').forEach(s => {
  s.innerHTML = '<option value="">non noté</option>' + Array.from({ length: 11 }, (_, i) => '<option>' + i + '</option>').join('');
});
function champsMesures(zone, suffixe, liste) {
  $(zone).innerHTML = (liste || S_.MESURES).map(m => '<div class="mes" data-cle="' + m.cle + '"><label for="' + m.cle + suffixe + '">' + m.nom + ' (' + m.unite + ')' + (m.facultatif ? ', facultatif' : '') + (m.aide ? ' : ' + m.aide : '') + '</label>' +
    '<input id="' + m.cle + suffixe + '" type="text" inputmode="' + (m.min < 0 ? 'text' : 'decimal') + '" autocomplete="off"></div>').join('');
}
champsMesures('mAvant', '1'); champsMesures('mApres', '2'); champsMesures('mMilieu', '3', S_.MILIEU);
const CHAMPS = ['nom', 'etape', 'numero', 'zone', 'repere', 'domicile', 'consigneDom', 'sommeil', 'stress', 'douleur1', 'raideur1', 'fait', 'format', 'rythme', 'affichage', 'douleur2', 'raideur2', 'exercice', 'remarques', 'obsBassin', 'obsDos', 'obsAppr', 'obsDouleur']
  .concat(S_.MESURES.flatMap(m => [m.cle + '1', m.cle + '2']), S_.MILIEU.map(m => m.cle + '3'));
const noterChamps = () => { if (!etat) return; CHAMPS.forEach(id => { etat.champs[id] = $(id).value; }); sauver(); };
document.addEventListener('input', noterChamps);
document.addEventListener('change', noterChamps);

/* Seuls les tests de la zone choisie sont affichés et enregistrés. */
const zoneSeance = () => $('zone').value;
function majTests() {
  const cles = S_.mesuresPour(zoneSeance()).map(m => m.cle), profil = !zoneSeance() || zoneSeance() === 'Ligne arrière';
  document.querySelectorAll('#mAvant .mes, #mApres .mes').forEach(d => { d.hidden = !cles.includes(d.dataset.cle); });
  ['obsBassin', 'obsDos'].forEach(id => { $(id).parentNode.hidden = !profil; });   // vue de profil de la flexion avant
  $('tObs').textContent = profil ? 'Flexion avant, vue de profil (facultatif)' : 'Pendant les tests (facultatif)';
  $('zoneTests').textContent = zoneSeance() ? 'Zone : ' + zoneSeance() : '';
}
function lireMesures(suffixe, liste) {
  const out = {}, faux = [];
  (liste || S_.mesuresPour(zoneSeance())).forEach(m => { const v = S_.lireNombre($(m.cle + suffixe).value, m.min, m.max); if (Number.isNaN(v)) faux.push(m.nom); out[m.cle] = Number.isNaN(v) ? null : v; });
  return { out, faux };
}
const lireObs = () => ({ bassin: $('obsBassin').value, dos: $('obsDos').value, apprehension: $('obsAppr').value, douleur: $('obsDouleur').value });
/* ---------- pistes d'après le bilan : une aide au choix, jamais un choix imposé ---------- */
const pistesDuBilan = () => S_.pistes(lireMesures('1').out, lireObs(), zoneSeance());
const nomsExos = exos => BIB ? S_.BLOCS.map(b => (exos[b.cle] || []).map(exParId).filter(Boolean).map(e => e.exercice)).flat() : [];
function remplirPistes(z, avecExos, enSeance) {
  const p = pistesDuBilan(), vues = enSeance ? p.lignes.filter(l => !l.hors) : p.lignes;   // en séance : seulement ce qui concerne la zone
  z.innerHTML = ''; z.hidden = !vues.length;
  if (z.hidden) return p;
  const h = document.createElement('h3'); h.textContent = 'Pistes d\'après le bilan'; z.appendChild(h);
  vues.forEach(l => { const d = document.createElement('div'); d.className = 'piste ' + l.type; const b = document.createElement('b'); b.textContent = l.titre; d.append(b, l.texte); z.appendChild(d); });
  const noms = nomsExos(p.exos);
  if (avecExos && noms.length) { const n = document.createElement('p'); n.className = 'note'; n.textContent = 'Exercices possibles : ' + noms.join(', ') + '. C\'est vous qui choisissez.'; z.appendChild(n); }
  if (avecExos && !enSeance && vues.some(l => l.hors)) { const n = document.createElement('p'); n.className = 'note'; n.textContent = 'Zone choisie : ' + $('zone').value + '. Les pistes de jambe et de bassin sont données pour information, elles ne changent pas les exercices de cette zone.'; z.appendChild(n); }
  return p;
}
const majPistes = () => { if (etat && etat.ecran === 'eAvant') remplirPistes($('pistes'), etat.etape === 1); };
document.addEventListener('input', majPistes); document.addEventListener('change', majPistes);
const note = id => $(id).value === '' ? null : Number($(id).value);

/* ---------- bibliothèque d'exercices (étape 1) ---------- */
let BIB = null;
fetch('bibliotheque_rehab.json').then(r => r.ok ? r.json() : null).then(j => {
  if (!j || !Array.isArray(j.exercices)) return;
  BIB = j; majZone();
  if (etat && etat.ecran === 'ePhase' && PHASES[etat.phase] && PHASES[etat.phase].id === 'mobilisation') dessinerPhase();
}).catch(() => { /* sans bibliothèque : consigne générale */ });
const exParId = id => BIB && BIB.exercices.find(e => e.id === id);
const testDe = zone => BIB && BIB.exercices.find(e => e.zone === zone && e.categorie === 'Test repère');
// Exercices d'une catégorie : ceux de la zone (et ceux cochés « sert aussi pour » cette zone), puis ceux des autres zones.
const TOUTES = 'Toutes zones';   // exercices proposés quelle que soit la zone (partie Sensoriel)
function exercicesPour(zone, cat) {
  const l = BIB ? BIB.exercices.filter(e => e.categorie === cat) : [];
  const propres = l.filter(e => e.zone === zone || e.zone === TOUTES || (e.aussiPour || []).includes(zone));
  return { propres, autres: l.filter(e => !propres.includes(e)) };
}
// Choix par défaut : ceux de la dernière séance de ce client sur la même zone, sinon le premier de la zone.
function choixDefaut(zone, bloc) {
  const nom = String(etat.champs.nom || '').trim();
  if (bloc.facultatif) {   // reprend le choix de la dernière séance du client, sinon rien
    const der = lire().filter(s => s.nom === nom && s.sequence).sort((a, b) => a.date < b.date ? 1 : -1)[0];
    return (der ? S_.listeExos(der.sequence[bloc.cle]) : []).filter(c => c.id === 'autre' || exParId(c.id)).slice(0, S_.MAX_EXOS)
      .map(c => ({ id: c.id, texte: c.id === 'autre' ? c.nom || '' : '' }));
  }
  const prec = lire().filter(s => s.nom === nom && s.zone === zone && s.sequence && S_.listeExos(s.sequence[bloc.cle]).length).sort((a, b) => a.date < b.date ? 1 : -1)[0];
  if (prec) {
    const l = S_.listeExos(prec.sequence[bloc.cle]).filter(c => c.id === 'autre' || exParId(c.id)).slice(0, S_.MAX_EXOS);
    if (l.length) return l.map(c => ({ id: c.id, texte: c.id === 'autre' ? c.nom || '' : '' }));
  }
  const office = ((S_.DEFAUTS[zone] || {})[bloc.cle] || []).filter(exParId).slice(0, S_.MAX_EXOS);
  if (office.length) return office.map(id => ({ id, texte: '' }));
  const l = exercicesPour(zone, bloc.cat).propres;
  return [{ id: l.length ? l[0].id : 'autre', texte: '' }];
}
const TESTS_ZONE = { 'Ligne arrière': 'flexion avant debout et assise, jambe tendue seule et avec sangle', 'Hanches': 'jambe tendue seule et avec sangle', 'Colonne et cage thoracique': 'rotation du haut du dos, droite et gauche', 'Épaules et omoplates': 'lever de bras dos au mur, droite et gauche' };
let zoneTouchee = false;
function majZone() {
  const zone = $('zone').value, t = zone && testDe(zone);
  if (t) {
    const r = $('repere').value.trim(), tests = BIB.exercices.filter(e => e.categorie === 'Test repère').map(e => e.exercice);
    if (!r || tests.includes(r)) $('repere').value = t.exercice;
  }
  let info = zone ? 'Tests avant et après : ' + TESTS_ZONE[zone] + '.' : 'Seuls les tests et les exercices de cette zone seront proposés.';
  const nom = $('nom').value.trim(), der = lire().filter(s => s.nom === nom && s.zone).sort((a, b) => a.date < b.date ? 1 : -1)[0];
  if (zone && der && der.zone !== zone) info += ' Zone différente de la dernière séance (' + der.zone + ') : les tests changent aussi, pas de comparaison directe avec elle.';
  $('zoneInfo').textContent = info;
  $('zMilieu').hidden = !(etapeChoisie() === 1 && S_.ZONES_MILIEU.includes(zone));   // le test intermédiaire porte sur la jambe
  majTests();
  noterChamps();
}
$('zone').addEventListener('change', () => { zoneTouchee = true; majZone(); });
/* Pendant la mobilisation : un bloc par catégorie, avec le choix de l'exercice et sa consigne. */
function dessinerSequence() {
  const z = $('zSeq'), zone = etat.champs.zone;
  z.innerHTML = '';
  if (!BIB || !zone || etat.etape !== 1) { z.hidden = true; return false; }
  z.hidden = false; etat.seq = etat.seq || {};
  {
    const zp = document.createElement('div'); zp.id = 'pistesSeq'; const p = remplirPistes(zp, true, true);
    if (!zp.hidden) z.appendChild(zp);
    if (nomsExos(p.exos).length) {
      const bt = document.createElement('button'); bt.type = 'button'; bt.id = 'btnPistes'; bt.className = 'exPlus'; bt.textContent = 'Utiliser ces exercices';
      bt.addEventListener('click', () => {
        const fait = Object.values(etat.seq).some(l => S_.listeExos(l).some(c => c.fait));
        if (fait && !confirm('Des exercices sont déjà cochés « fait » dans ces parties. Les remplacer ?')) return;
        S_.BLOCS.forEach(b => { const ids = (p.exos[b.cle] || []).filter(exParId), deja = S_.listeExos(etat.seq[b.cle]).map(c => c.id); if (ids.length && !ids.every(id => deja.includes(id))) etat.seq[b.cle] = ids.map(id => ({ id, texte: '' })); });
        dessinerSequence();
      });
      zp.appendChild(bt);
    }
  }
  S_.BLOCS.forEach(b => {
    etat.seq[b.cle] = etat.seq[b.cle] ? S_.listeExos(etat.seq[b.cle]) : choixDefaut(zone, b);
    const liste = etat.seq[b.cle], d = document.createElement('div'); d.className = 'bloc';
    const h = document.createElement('h3'), dur = document.createElement('span');
    h.textContent = b.cat; dur.textContent = b.facultatif ? 'facultatif, 2 à 4 min' : 'environ ' + b.min + ' min'; h.appendChild(dur);
    d.appendChild(h);
    liste.forEach((choix, i) => d.appendChild(dessinerExercice(zone, b, liste, choix, i)));
    if (liste.length < S_.MAX_EXOS) {
      const plus = document.createElement('button'); plus.type = 'button'; plus.id = 'plus_' + b.cle; plus.className = 'exPlus';
      plus.textContent = '+ Ajouter un exercice';
      plus.addEventListener('click', () => {
        const pris = liste.map(c => c.id), libre = exercicesPour(zone, b.cat).propres.find(e => !pris.includes(e.id));
        liste.push({ id: libre ? libre.id : 'autre', texte: '' }); dessinerSequence();
      });
      d.appendChild(plus);
    }
    z.appendChild(d);
  });
  sauver();
  return true;
}
/* Un exercice d'une partie : menu, consigne et bouton pour le retirer (s'il y en a plusieurs). */
function dessinerExercice(zone, b, liste, choix, i) {
  const bloc = document.createElement('div'); bloc.className = 'exo';
  const sel = document.createElement('select'); sel.id = 'seq_' + b.cle + (i ? '_' + i : '');
  const { propres, autres } = exercicesPour(zone, b.cat);
  [[zone, propres.filter(e => e.zone !== TOUTES)], [TOUTES, propres.filter(e => e.zone === TOUTES)], ['Autres zones', autres]].forEach(([lab, l]) => {
    if (!l.length) return;
    const g = document.createElement('optgroup'); g.label = lab;
    l.forEach(e => { const o = document.createElement('option'); o.value = e.id; o.textContent = e.exercice + (lab === 'Autres zones' ? ' (' + e.zone + ')' : ''); g.appendChild(o); });
    sel.appendChild(g);
  });
  const oa = document.createElement('option'); oa.value = 'autre'; oa.textContent = 'Autre exercice (à écrire)'; sel.appendChild(oa);
  sel.value = choix.id; if (sel.value !== choix.id) { sel.value = 'autre'; choix.id = 'autre'; }
  const libre = document.createElement('input'); libre.type = 'text'; libre.maxLength = 80; libre.placeholder = 'nom de l\'exercice'; libre.value = choix.texte || ''; libre.style.marginTop = '6px';
  const det = document.createElement('div');
  const maj = () => {
    const e = exParId(sel.value); libre.hidden = sel.value !== 'autre'; det.innerHTML = '';
    if (!e) return;
    const n = document.createElement('div'); n.className = 'exNom'; n.textContent = e.exercice;
    const c = document.createElement('div'); c.className = 'exTxt'; c.textContent = e.consigne;
    const du = document.createElement('div'); du.className = 'note'; du.textContent = e.duree ? 'Durée : ' + e.duree : '';
    det.append(n, c, du);
    if (e.attention) { const a = document.createElement('div'); a.className = 'exAtt'; a.textContent = '⚠ ' + e.attention; det.appendChild(a); }
  };
  const coche = document.createElement('label'); coche.className = 'coche fait';
  const cc = document.createElement('input'); cc.type = 'checkbox'; cc.id = 'fait_' + sel.id; cc.checked = !!choix.fait;
  const ct = document.createElement('span'); ct.textContent = 'Exercice fait';
  coche.append(cc, ct);
  const marquer = () => bloc.classList.toggle('ok', cc.checked);
  cc.addEventListener('change', () => { choix.fait = cc.checked; marquer(); sauver(); });
  sel.addEventListener('change', () => { choix.id = sel.value; choix.fait = false; cc.checked = false; marquer(); maj(); sauver(); });
  libre.addEventListener('input', () => { choix.texte = libre.value; sauver(); });
  bloc.append(sel, libre, det, coche); marquer();
  if (liste.length > 1 || b.facultatif) {
    const moins = document.createElement('button'); moins.type = 'button'; moins.className = 'exMoins'; moins.textContent = 'Retirer cet exercice';
    moins.addEventListener('click', () => { liste.splice(i, 1); dessinerSequence(); });
    bloc.appendChild(moins);
  }
  maj();
  return bloc;
}

/* rythme proposé : celui du dernier test de résonance de cette personne, sinon 6 */
function proposerRythme() {
  const nom = $('nom').value.trim();
  let h = []; try { h = JSON.parse(localStorage.getItem('vfc_historique') || '[]'); } catch (e) { h = []; }
  const r = h.filter(s => s && s.nom === nom && s.type === 'resonance' && s.resonance && s.resonance.retenu).sort((a, b) => a.date < b.date ? 1 : -1)[0];
  $('rythme').value = r ? r.resonance.retenu : 6;
  $('rythmeInfo').textContent = r ? 'Rythme de son test de résonance du ' + S_.jj(r.date) + '.' : 'Pas de test de résonance pour ce prénom : 6 par défaut.';
  noterChamps();
}
try { if (localStorage.getItem('vfc_guide') === 'piste') $('affichage').value = 'piste'; } catch (e) { /* jauge */ }
$('nom').addEventListener('input', proposerRythme);   // « input » : « change » déplaçait la page au moment d'appuyer ailleurs
/* Étape et numéro de séance : proposés d'après les séances déjà enregistrées de ce client. */
let etapeTouchee = false;
/* Option « test intermédiaire » : le choix est gardé d'une séance à l'autre. */
const CLE_MILIEU = 'vfc_test_intermediaire';
try { $('milieu').checked = localStorage.getItem(CLE_MILIEU) === '1'; } catch (e) { /* décoché */ }
$('milieu').addEventListener('change', () => { try { localStorage.setItem(CLE_MILIEU, $('milieu').checked ? '1' : '0'); } catch (e) { /* rien */ } });
function majMilieu() {
  $('noteMilieu').hidden = !etat.milieu;
  $('tBilan').textContent = etat.milieu ? 'Bilan (43 à 47 min)' : 'Bilan (41 à 45 min)';
}
function majFormulaire() {
  const e = etapeChoisie();
  $('zFormat').hidden = e !== 1;
  $('zRythme').hidden = e !== 1 || $('format').value === 'repos';
  $('zDomicile').hidden = e === 1;
}
function proposerEtape() {
  const nom = $('nom').value.trim(), h = lire().filter(s => s.nom === nom).sort((a, b) => a.date < b.date ? -1 : 1);
  const derniere = h.filter(s => s.etape).pop();
  if (derniere && !etapeTouchee) $('etape').value = String(S_.etapeDe(derniere));
  const e = etapeChoisie(), deja = h.filter(s => s.etape && S_.etapeDe(s) === e);
  $('numero').value = deja.length + 1;
  if (derniere && derniere.repere) $('repere').value = derniere.repere;
  if (!zoneTouchee) $('zone').value = (h.filter(s => s.zone).pop() || {}).zone || '';
  let info = 'Saisissez le prénom pour retrouver l\'étape et le numéro de séance.';
  if (nom) {
    info = deja.length ? deja.length + ' séance' + (deja.length > 1 ? 's' : '') + ' déjà enregistrée' + (deja.length > 1 ? 's' : '') + ' en ' + S_.ETAPES[e].toLowerCase() + ' : séance n° ' + (deja.length + 1) + ' proposée.'
      : 'Première séance de ' + S_.ETAPES[e].toLowerCase() + ' pour ' + nom + '.';
    const c = S_.criterePassage(deja);
    if (c) info += ' Raideur au départ : ' + c.v.map(v => Math.round(v)).join(' > ') + '. ' + (c.baisse ? 'Baisse stable sur les 2 dernières séances : passage à l\'étape suivante envisageable. À toi de décider.' : 'Pas de baisse stable pour l\'instant.');
  }
  $('etapeInfo').textContent = info;
  majFormulaire(); noterChamps(); majZone();
}
$('format').addEventListener('change', majFormulaire);
$('etape').addEventListener('change', () => { etapeTouchee = true; proposerEtape(); });
$('nom').addEventListener('input', proposerEtape);

/* ---------- ceinture ---------- */
function majCeinture() {
  const el = $('ceinture');
  if (!ble.voulu) { el.hidden = true; return; }
  el.hidden = false;
  const frais = Date.now() - ble.dernier < 5000;
  if (ble.connecte && frais) { el.textContent = '● Ceinture connectée · ' + ble.fc + ' bpm'; el.style.color = '#7fd1b4'; }
  else { el.textContent = '○ ' + (ble.message || 'En attente du signal de la ceinture…'); el.style.color = '#e0a15a'; }
}
/* Un battement isolé très éloigné des précédents (mouvement, électrode) n'entre pas dans la moyenne, le maximum ni la courbe. */
let propres = [], rejets = 0;
function plausible(v) {
  if (propres.length < 5) return true;
  const w = propres.slice(-7).sort((a, b) => a - b), med = w[w.length >> 1];
  return Math.abs(v - med) <= 0.25 * med;
}
function paquet(ev) {
  const [fc, rr] = VFC.lirePaquetFC(ev.target.value);
  ble.fc = fc; ble.dernier = Date.now(); ble.n += rr.length;
  battements = battements.concat(rr.filter(v => v >= 300 && v <= 2000)).slice(-150);
  if (etat && etat.debut && etat.ecran === 'ePhase') {
    const id = PHASES[etat.phase].id;
    if ((id === 'repos1' || id === 'repos2') && Date.now() <= etat.debut + PHASES[etat.phase].dur * 1000) rr.forEach(v => etat.rr[id].push(Math.round(v * 10) / 10));
    const k = Math.floor((Date.now() - etat.depart) / 10000);
    rr.forEach(v => {
      if (v < 300 || v > 2000) return;
      if (!plausible(v) && rejets < 5) { rejets++; return; }
      rejets = 0; propres.push(v); if (propres.length > 30) propres.shift();
      etat.tmp.push(Math.round(v));
      const b = etat.bins[k] || (etat.bins[k] = [0, 0]); b[0] += v; b[1]++;
    });
  }
  if (vfc) vfc.ajouter(fc, rr);
  if (!rr.length) ble.message = 'La ceinture n\'envoie pas les intervalles : vérifiez qu\'elle est bien humidifiée.';
  if (!$('eAccueil').hidden && ble.n >= 5) $('btnSuite').hidden = false;
  majCeinture();
}
async function boucle(dev) {
  const moi = ++generation;
  while (ble.voulu && ble.dev === dev && moi === generation) {
    try {
      ble.message = 'Connexion à la ceinture…'; majCeinture();
      const srv = await dev.gatt.connect();
      const svc = await srv.getPrimaryService('heart_rate'), ch = await svc.getCharacteristic('heart_rate_measurement');
      ch.addEventListener('characteristicvaluechanged', paquet);
      const perdu = new Promise(r => dev.addEventListener('gattserverdisconnected', r, { once: true }));
      await ch.startNotifications();
      ble.connecte = true; ble.message = ''; majCeinture();
      await perdu;
      ch.removeEventListener('characteristicvaluechanged', paquet);
      ble.message = 'Connexion perdue, reconnexion…';
    } catch (e) { ble.message = 'Erreur Bluetooth, nouvel essai… (' + (e && e.message ? e.message : e) + ')'; }
    ble.connecte = false; majCeinture();
    if (ble.voulu) await new Promise(r => setTimeout(r, 2500));
  }
}
async function connecter(errId) {
  erreur(errId, '');
  if (!navigator.bluetooth) { erreur(errId, 'Ce navigateur ne gère pas le Bluetooth web. Utilisez Chrome sur Android.'); return false; }
  try {
    const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: ['heart_rate'] }] });
    ble.dev = dev; ble.voulu = true; ble.n = 0; boucle(dev); return true;
  } catch (e) {
    erreur(errId, e && e.name === 'NotFoundError' ? 'Aucune ceinture choisie. Réessayez.' : 'Connexion impossible : ' + (e && e.message ? e.message : e));
    return false;
  }
}
function liberer() {
  ble.voulu = false; ble.connecte = false;
  try { if (ble.dev && ble.dev.gatt.connected) ble.dev.gatt.disconnect(); } catch (e) { /* déjà coupée */ }
  ble.dev = null; battements = []; vfc = null; majCeinture();
}

/* ---------- son, écran ---------- */
function ctx() { try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); AC.resume(); } catch (e) { AC = null; } return AC; }
function bip() {
  const c = ctx(); if (!c) return;
  try { [660, 990].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.18; o.frequency.value = f; o.connect(g).connect(c.destination);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2); o.start(t); o.stop(t + 1.3); }); } catch (e) { /* sans son */ }
}
function sonGuide(actif) {
  if (actif && !osc) { const c = ctx(); if (!c) return; try { osc = c.createOscillator(); gain = c.createGain(); osc.frequency.value = 220; gain.gain.value = 0; osc.connect(gain).connect(c.destination); osc.start(); } catch (e) { osc = null; } }
  else if (!actif && osc) { try { gain.gain.setTargetAtTime(0, AC.currentTime, 0.05); osc.stop(AC.currentTime + 0.4); } catch (e) { /* rien */ } osc = null; gain = null; }
}
async function ecranAllume() { try { if ('wakeLock' in navigator) verrou = await navigator.wakeLock.request('screen'); } catch (e) { /* refusé */ } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && etat) ecranAllume(); });

/* ---------- déroulé ---------- */
function montrer(id) {
  ['eAccueil', 'eAvant', 'ePhase', 'eBilan', 'eFin'].forEach(s => { $(s).hidden = s !== id; });
  $('eHisto').hidden = !(id === 'eAccueil' || id === 'eFin');
  $('barre').hidden = id === 'eAccueil' || id === 'eFin';
  $('btnAbandon').hidden = id === 'eAccueil' || id === 'eFin';
  window.scrollTo(0, 0);
}
function nouvelleSeance() {
  etat = { id: Date.now(), date: new Date().toISOString(), ecran: 'eAccueil', phase: 0, debut: null, rr: { repos1: [], repos2: [] }, champs: {}, ceinture: false, depart: null,
    etape: 1, milieu: false, refaire: false, tmp: [], bins: {}, fc: {}, jalons: [], seq: null };
}
function allerAvant(avecCeinture) {
  const nom = $('nom').value.trim();
  if (!nom) { erreur('err', 'Indiquez le prénom du client.'); return; }
  if (!zoneSeance()) { erreur('err', 'Choisissez la zone à travailler : elle détermine les tests.'); return; }
  if (!$('accord').checked) { erreur('err', 'Cochez l\'accord du client avant de continuer.'); return; }
  if (etapeChoisie() === 1 && !$('zRythme').hidden && !Number.isFinite(S_.lireNombre($('rythme').value, 4, 8))) { erreur('err', 'Le rythme doit être compris entre 4 et 8 cycles par minute.'); return; }
  const n = S_.lireNombre($('numero').value, 1, 9);
  if (!Number.isFinite(n) || n !== Math.round(n)) { erreur('err', 'Le numéro de séance doit être un nombre entier de 1 à 9.'); return; }
  erreur('err', '');
  etat.etape = etapeChoisie(); etat.milieu = etat.etape === 1 && S_.ZONES_MILIEU.includes(zoneSeance()) && $('milieu').checked; PHASES = phasesPour(etat.etape, etat.milieu); majMilieu();
  etat.ceinture = avecCeinture; etat.depart = Date.now(); etat.date = new Date().toISOString(); etat.ecran = 'eAvant';
  noterChamps(); ecranAllume(); ctx(); majTests(); montrer('eAvant'); majPistes();
}
function lancerPhase(i) {
  const p = PHASES[i];
  etat.phase = i; etat.ecran = 'ePhase'; etat.debut = Date.now(); etat.finie = false; etat.refaire = false; etat.tmp = [];
  if (p.id === 'repos1' || p.id === 'repos2') etat.rr[p.id] = [];
  etat.jalons = etat.jalons.filter(j => j[0] !== p.id && j[0] !== 'bilan'); etat.jalons.push([p.id, Math.round((Date.now() - etat.depart) / 1000)]);
  suivreVfc(p.id); sauver(); dessinerPhase(); montrer('ePhase'); tic();
}
function dessinerPhase() {
  const p = PHASES[etat.phase], repos = p.id === 'central' && etat.champs.format === 'repos';
  $('pTitre').textContent = (repos ? 'Repos calme (13 à 18 min)' : p.titre);
  $('pConsigne').textContent = repos ? 'Allongé, respiration naturelle, sans guide. Séance de comparaison.' : p.texte;
  $('zSeq').hidden = true; $('mMilieu').hidden = p.id !== 'milieu'; $('chrono').hidden = !!p.libre;
  if (p.id === 'mobilisation' && dessinerSequence()) $('pConsigne').textContent = 'Zone : ' + etat.champs.zone + '. Sensoriel si besoin, automassage, mobilisation, amplitude : lentement, sur l\'expiration, sans forcer. Puis fixer : tenir la position sans aide, juste avant le test de fin.';
  majVue();
  $('pSuivant').hidden = !p.libre; $('pPasser').hidden = !!p.libre; $('pPasser').textContent = 'Passer à la suite';
  if (p.libre) $('pSuivant').textContent = p.suivant;
  erreur('pErr', '');
}
/* Durée de signal reçue pendant un repos mesuré, si elle est trop courte pour la comparaison ; sinon null. */
function signalCourt(id) {
  const recu = Math.round(etat.rr[id].reduce((t, v) => t + v, 0) / 1000);
  return recu < S_.REPOS - 20 ? recu : null;
}
function finPhase() {
  const i = etat.phase;
  if (etat.debut && Date.now() - etat.debut < 700) return;   // double appui
  sonGuide(false);
  if (PHASES[i].id === 'milieu') {
    const { out, faux } = lireMesures('3', S_.MILIEU);
    if (faux.length) { alert('Valeur à corriger : ' + faux.join(', ')); return; }
    if (Object.values(out).every(v => v === null) && !confirm('Aucune mesure notée. Passer à la mobilisation quand même ?')) return;
  }
  if (etat.ceinture && PHASES[i].id === 'repos2') {
    const recu = signalCourt('repos2');
    if (recu !== null && confirm('Signal trop court pour ' + PHASES[i].titre.replace(/ \(.*/, '').toLowerCase() + ' : ' + recu + ' s sur ' + S_.REPOS + '.\n\nOK : recommencer cette mesure.\nAnnuler : continuer quand même.')) { lancerPhase(i); return; }
  }
  if (etat.ceinture && etat.tmp.length) etat.fc[PHASES[i].id] = S_.resumeFC(etat.tmp);
  if (i + 1 < PHASES.length) lancerPhase(i + 1);
  else {
    etat.jalons.push(['bilan', Math.round((Date.now() - etat.depart) / 1000)]);
    liberer(); proposerConsigne();
    etat.ecran = 'eBilan'; etat.debut = null; sauver(); montrer('eBilan');
  }
}
/* Consigne de respiration à la maison : proposée quand le client est prêt, à ajuster ou effacer. */
function proposerConsigne() {
  const c = $('consigneDom');
  if (c.value.trim()) return;
  if (etat.etape > 1 || Number($('numero').value) >= 4) {
    c.value = '5 min par jour, à ' + String($('rythme').value).replace('.', ',') + ' cycles/min, allongé ou assis';
    noterChamps();
  }
}
const mmss = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function tic() {
  majCeinture();
  if (!etat || !etat.depart) return;
  const total = (Date.now() - etat.depart) / 1000;
  $('bTemps').textContent = 'séance ' + mmss(total);
  $('prog').firstElementChild.style.width = Math.min(100, total / (etat.milieu ? 28.2 : 27)) + '%';   // 45 min (47 avec le test intermédiaire) = 100 %
  const N = PHASES.length + 2;
  $('bEtape').textContent = (S_.ETAPES[etat.etape] || '') + ' · étape ' + (etat.ecran === 'ePhase' ? etat.phase + 2 : etat.ecran === 'eAvant' ? 1 : N) + ' / ' + N;
  if (etat.ecran !== 'ePhase' || !etat.debut) return;
  const p = PHASES[etat.phase], reste = p.dur - (Date.now() - etat.debut) / 1000;
  $('chrono').textContent = mmss(reste);
  if (p.libre) { erreur('pErr', ''); if ($('btnRebrancher')) $('btnRebrancher').remove(); return; }
  if (etat.ceinture && reste > 0) {
    const coupe = !ble.voulu ? 'Ceinture non connectée.' : (Date.now() - ble.dernier > 8000 ? 'Plus de signal de la ceinture : vérifiez qu\'elle est en place et humide.' : '');
    erreur('pErr', coupe);
    if (!ble.voulu && !$('btnRebrancher')) { const b = document.createElement('button'); b.id = 'btnRebrancher'; b.textContent = 'Reconnecter la ceinture'; b.onclick = () => connecter('pErr'); $('pErr').after(b); }
  } else erreur('pErr', '');
  if ($('btnRebrancher') && ble.voulu) $('btnRebrancher').remove();
  if (reste <= 0) {
    if (!etat.finie) { etat.finie = true; bip(); etat.refaire = etat.ceinture && p.id === 'repos1' && signalCourt('repos1') !== null; sauver(); }
    if (etat.refaire) {   // repos 1 incomplet : on attend une décision au lieu d'enchaîner, sinon la comparaison est perdue
      erreur('pErr', 'Signal trop court pour le repos 1 : ' + signalCourt('repos1') + ' s sur ' + S_.REPOS + '. Vérifiez la ceinture (état en haut de l\'écran), puis recommencez. Sans cette mesure, pas de comparaison du cœur avant et après.');
      if ($('pSuivant').hidden) { $('pSuivant').textContent = 'Recommencer le repos 1'; $('pSuivant').hidden = false; $('pPasser').textContent = 'Continuer sans cette mesure'; $('pPasser').hidden = false; }
    }
    else if (p.auto) finPhase();
    else {
      sonGuide(false);
      $('pSuivant').textContent = p.suivant || 'Étape suivante';
      $('pSuivant').hidden = false; $('pPasser').hidden = true;
    }
  } else if (!p.auto) {
    $('pSuivant').hidden = true; $('pPasser').hidden = false;
  }
}
/* Vue client : jauge (ou piste) pendant la respiration seulement. Vue praticien : piste et cœur en direct. */
function guideActif() { return PHASES[etat.phase].id === 'central' && etat.champs.format !== 'repos'; }
function majVue() {
  const cardio = etat.ceinture, actif = guideActif();
  if (!cardio) praticien = false;
  $('btnVue').hidden = !cardio;
  $('btnVue').textContent = praticien ? '← Vue client' : '👁 Vue praticien (cœur en direct)';
  const piste = praticien || (actif && etat.champs.affichage === 'piste');
  $('zGuide').hidden = !(actif || praticien);
  $('zCoh').hidden = !praticien; if (praticien) majCoherence();
  $('vueJauge').style.display = actif && !piste ? 'flex' : 'none';
  $('piste').style.display = piste ? 'block' : 'none';
}
const niveauGuide = (t, ins, T) => { const x = ((t % T) + T) % T; return x < ins ? 0.5 - 0.5 * Math.cos(Math.PI * x / ins) : 0.5 + 0.5 * Math.cos(Math.PI * (x - ins) / (T - ins)); };
/* t : secondes depuis le début de la phase (le guide repart d'une inspiration). Sans guide : une minute de cœur. */
function dessinerPiste(t, ins, T, actif) {
  const cv = $('piste'), dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  const passe = actif ? (praticien ? 30 : 5) : 60, futur = actif ? (praticien ? 8 : 15) : 0, span = passe + futur;
  const X = u => (u + passe) / span * W, Yg = v => 14 + (1 - v) * (H - 48);   // u : secondes par rapport à maintenant
  c.font = '12px system-ui,sans-serif'; c.strokeStyle = '#2a323d'; c.lineWidth = 1;
  [0, 0.5, 1].forEach(v => { c.beginPath(); c.moveTo(0, Yg(v)); c.lineTo(W, Yg(v)); c.stroke(); });
  let amplitude = null;
  if (battements.length > 3) {
    const pts = []; let u = -(Date.now() - ble.dernier) / 1000;
    for (let i = battements.length - 1; i >= 0 && u >= -passe - 1; i--) { pts.unshift([u, 60000 / battements[i]]); u -= battements[i] / 1000; }
    if (pts.length > 2) {
      const hr = pts.map(p => p[1]), m = hr.reduce((a, v) => a + v, 0) / hr.length, dev = Math.max(5, 1.2 * Math.max(...hr.map(v => Math.abs(v - m))));
      const Yh = v => 14 + (H - 48) / 2 - (v - m) / dev * ((H - 48) / 2);
      amplitude = Math.max(...hr) - Math.min(...hr);
      c.strokeStyle = '#e0a15a'; c.lineWidth = 2; c.lineJoin = 'round'; c.beginPath();
      pts.forEach((p, i) => { i ? c.lineTo(X(p[0]), Yh(p[1])) : c.moveTo(X(p[0]), Yh(p[1])); }); c.stroke();
    }
  }
  if (actif) {
    c.strokeStyle = '#5fb89a'; c.lineWidth = praticien ? 2 : 4; c.lineJoin = 'round'; c.beginPath();
    let premier = true;
    for (let u = Math.max(-passe, -t); u <= futur; u += 0.2) { const x = X(u), y = Yg(niveauGuide(t + u, ins, T)); premier ? c.moveTo(x, y) : c.lineTo(x, y); premier = false; }
    c.stroke();
    c.setLineDash([4, 4]); c.strokeStyle = '#98a2b0'; c.lineWidth = 1; c.beginPath(); c.moveTo(X(0), 6); c.lineTo(X(0), H - 22); c.stroke(); c.setLineDash([]);
    c.fillStyle = '#5fb89a'; c.beginPath(); c.arc(X(0), Yg(niveauGuide(t, ins, T)), 7, 0, 6.283); c.fill();
    c.fillText('guide', 4, H - 5);
  }
  c.fillStyle = '#e0a15a'; c.fillText('cœur', actif ? 48 : 4, H - 5);
  if (praticien && amplitude !== null) { c.fillStyle = '#98a2b0'; c.textAlign = 'right';
    c.fillText('écart sur ' + passe + ' s : ' + Math.round(amplitude) + ' bpm', W - 4, H - 5); c.textAlign = 'left'; }
  if (praticien && ble.fc && Date.now() - ble.dernier < 5000) { c.fillStyle = '#e0a15a'; c.font = 'bold 20px system-ui,sans-serif'; c.textAlign = 'right'; c.fillText(ble.fc + ' bpm', W - 4, 20); c.textAlign = 'left'; }
}
function guide() {
  requestAnimationFrame(guide);
  if (!etat || etat.ecran !== 'ePhase' || !etat.debut) { sonGuide(false); return; }
  const t = (Date.now() - etat.debut) / 1000, actif = guideActif() && t < PHASES[etat.phase].dur;
  const T = 60 / (parseFloat(String(etat.champs.rythme).replace(',', '.')) || 6), ins = 0.4 * T;
  if (praticien || (actif && etat.champs.affichage === 'piste')) dessinerPiste(t, ins, T, actif);
  if (!actif) { sonGuide(false); $('consigne').textContent = ''; $('jPhase').textContent = ''; $('jSec').textContent = ''; $('jNiv').style.height = '0'; return; }
  const x = t % T, inspire = x < ins, s = niveauGuide(t, ins, T), sec = Math.ceil(inspire ? ins - x : T - x);
  const mot = inspire ? 'Inspirez' : 'Expirez', couleur = inspire ? '#5fb89a' : '#6f9fe0';
  $('jNiv').style.height = (s * 100).toFixed(1) + '%'; $('jNiv').style.background = couleur;
  $('jPhase').textContent = mot; $('jPhase').style.color = couleur; $('jSec').textContent = sec;
  $('consigne').textContent = $('vueJauge').style.display === 'none' ? mot + ' · ' + sec : '';
  sonGuide($('son').checked);
  if (osc) { try { osc.frequency.setTargetAtTime(220 + 110 * s, AC.currentTime, 0.05); gain.gain.setTargetAtTime(0.015 + 0.085 * s, AC.currentTime, 0.08); } catch (e) { /* rien */ } }
}
$('btnVue').onclick = () => { praticien = !praticien; majVue(); };
/* Même moteur que la page Cohérence cardiaque. La référence est prise au repos 1. */
function suivreVfc(id) {
  if (!etat.ceinture) return;
  if (!vfc) { vfc = new VFC.Etat(90, 60); vfc.demarrer(null); vfc.passer_installation(); }
  else if (id === 'repos1') { vfc.recalibrer(); vfc.passer_installation(); }
}
function majCoherence() {
  if (!praticien || !etat || etat.ecran !== 'ePhase') return;
  if (!vfc) { suivreVfc(PHASES[etat.phase].id); if (!vfc) return; }
  VueCoherence.afficher(vfc.instantane(), guideActif());
}
setInterval(() => {
  if (!vfc || !etat || etat.ecran !== 'ePhase') return;
  vfc.definir_mode(guideActif(), Number(String(etat.champs.rythme).replace(',', '.')) || 6);
  vfc.mettre_a_jour(); majCoherence();
}, 2000);

/* ---------- boutons ---------- */
$('btnCeinture').onclick = async () => {
  if (!$('accord').checked) { erreur('err', 'Cochez l\'accord du client avant de connecter la ceinture.'); return; }
  ctx();
  if (ble.voulu) liberer();
  await connecter('err');
};
$('btnSuite').onclick = () => allerAvant(true);
$('btnSans').onclick = () => { liberer(); allerAvant(false); };
$('btnCardio').onclick = () => {
  const { faux } = lireMesures('1');
  if (faux.length) { alert('Valeur à corriger : ' + faux.join(', ')); return; }
  ctx(); lancerPhase(0);
};
$('pSuivant').onclick = () => { if (etat.refaire) lancerPhase(etat.phase); else finPhase(); };
$('pPasser').onclick = () => {
  const p = PHASES[etat.phase];
  if (!etat.refaire && etat.ceinture && p.mesure && !confirm('Passer « ' + p.titre.replace(/ \(.*/, '') + ' » avant la fin ? La mesure sera moins fiable.')) return;
  finPhase();
};
$('pRefaire').onclick = () => lancerPhase(etat.phase);
$('btnAbandon').onclick = () => { if (confirm('Abandonner cette séance ? Ce qui a été saisi sera effacé.')) { liberer(); sonGuide(false); oublier(); etat = null; location.reload(); } };
$('retour').addEventListener('click', e => { if (etat && etat.depart && etat.ecran !== 'eFin' && !confirm('Quitter la séance en cours ? Vous pourrez la reprendre, mais la ceinture sera déconnectée.')) e.preventDefault(); });
window.addEventListener('beforeunload', e => { if (ble.voulu) { e.preventDefault(); e.returnValue = ''; } });

$('btnEnregistrer').onclick = () => {
  const a = lireMesures('1'), b = lireMesures('2'), mi = etat.milieu ? lireMesures('3', S_.MILIEU) : null, faux = a.faux.concat(b.faux, mi ? mi.faux : []);
  if (faux.length) { erreur('err2', 'Valeur à corriger : ' + [...new Set(faux)].join(', ')); return; }
  const c = etat.champs;
  const s = {
    id: etat.id, date: etat.date, nom: String(c.nom || '').trim(), etape: etat.etape, numero: Number(c.numero) || null, repere: String(c.repere || '').trim(),
    dureeRepos: S_.REPOS, format: etat.etape > 1 ? 'sans' : c.format === 'repos' ? 'repos' : 'respiration',
    domicile: etat.etape > 1 ? (c.domicile || '') : '', consigneDom: $('consigneDom').value.trim(),
    fcPhases: etat.ceinture ? etat.fc : {}, courbe: etat.ceinture ? S_.courbeDepuisBins(etat.bins) : [], jalons: etat.ceinture ? etat.jalons : [],
    rythme: parseFloat(String(c.rythme).replace(',', '.')) || 6, fait: c.fait || '',
    avant: Object.assign({ sommeil: note('sommeil'), stress: note('stress'), douleur: note('douleur1'), raideur: note('raideur1') }, a.out),
    apres: Object.assign({ douleur: note('douleur2'), raideur: note('raideur2') }, b.out),
    obs: lireObs(),
    milieu: mi && Object.values(mi.out).some(v => v !== null) ? mi.out : null,
    repos1: etat.ceinture ? S_.resumeRepos(etat.rr.repos1) : null, repos2: etat.ceinture ? S_.resumeRepos(etat.rr.repos2) : null,
    rr: etat.rr, exercice: $('exercice').value.trim(), remarques: $('remarques').value.trim(),
    zone: String(c.zone || ''),
    sequence: etat.etape === 1 && etat.seq ? Object.fromEntries(Object.entries(etat.seq).map(([k, l]) => [k, S_.listeExos(l).map(v => {
      const e = exParId(v.id); return { id: v.id, nom: v.id === 'autre' ? String(v.texte || '').trim() : e ? e.exercice : '', fait: !!v.fait };
    })])) : null
  };
  const l = lire().filter(q => q.id !== s.id); l.push(s);
  if (!ecrire(l)) { erreur('err2', 'Enregistrement impossible : mémoire du téléphone pleine ou navigation privée. Ne fermez pas cette page.'); return; }
  erreur('err2', ''); liberer(); oublier(); etat.ecran = 'eFin';
  montrerResultat(s); dessinerHisto(); montrer('eFin'); etat = null;
};

/* ---------- résultat, historique, PDF ---------- */
function partager(blob, nom) {
  const pf = new File([blob], nom, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [pf] })) { navigator.share({ files: [pf], title: nom }).catch(() => {}); return; }
  const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = nom; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
}
function pdf(fn, nom) { try { partager(fn().output('blob'), nom.replace(/[^\p{L}\p{N} _.\-]/gu, '')); } catch (e) { console.error(e); alert('Impossible de créer le PDF.'); } }
function bouton(txt, cls, action) { const b = document.createElement('button'); b.textContent = txt; if (cls) b.className = cls; b.onclick = action; return b; }
function rangee(z, a, b) { const d = document.createElement('div'); d.className = 'rangee'; const s = document.createElement('span'), t = document.createElement('b'); s.textContent = a; t.textContent = b; d.append(s, t); z.appendChild(d); }
function montrerResultat(s) {
  const z = $('resultat'); z.innerHTML = '<h2>Séance enregistrée' + (s.etape ? ' · ' + S_.etiquette(s) : '') + '</h2>';
  const c = S_.comparaison(s), av = s.avant, ap = s.apres;
  const ligne = (nom, x, y, u) => { if (x == null && y == null) return; rangee(z, nom, S_.f1(x) + ' > ' + S_.f1(y) + ' ' + u + (x != null && y != null ? '  (' + S_.signe(y - x) + ')' : '')); };
  ligne('Douleur', av.douleur, ap.douleur, ''); ligne('Raideur', av.raideur, ap.raideur, '');
  S_.MESURES.forEach(m => ligne(m.nom, av[m.cle], ap[m.cle], m.unite));
  S_.bilanAide(av, ap).forEach(b => {
    ligne('Écart seul / avec sangle, ' + b.nom, b.e1, b.e2, '°');
    if (b.rejoint) { const q = document.createElement('p'); q.className = 'note'; q.textContent = 'Jambe ' + b.nom + ' : seul, le client atteint maintenant ce qu\'il faisait avec la sangle au début.'; z.appendChild(q); }
  });
  const lm = S_.lignesMilieu(s);
  if (lm.length) {
    const h = document.createElement('h3'); h.textContent = 'Test intermédiaire'; z.appendChild(h);
    lm.concat(S_.NOTE_MARGE).forEach((t, i) => { const q = document.createElement('p'); q.className = i < lm.length ? 'exTxt' : 'note'; q.textContent = t; z.appendChild(q); });
  }
  if (s.repos1 && s.repos2) { ligne('RMSSD au repos', s.repos1.rm ?? null, s.repos2.rm ?? null, 'ms'); ligne('FC au repos', s.repos1.fc ?? null, s.repos2.fc ?? null, 'bpm'); }
  const tr = S_.TRAVAIL.find(id => s.fcPhases && s.fcPhases[id] && s.fcPhases[id].fc);
  if (tr) rangee(z, 'FC pendant le travail', Math.round(s.fcPhases[tr].fc) + ' bpm (max ' + Math.round(s.fcPhases[tr].max) + ')');
  const p = document.createElement('p'); p.className = c.rm !== null && !c.fiable ? 'alerte' : 'note'; p.textContent = S_.lecture(s); z.appendChild(p);
  z.appendChild(bouton('📄 Rapport PDF de la séance', 'gros', () => pdf(() => S_.rapportSeance(s), 'seance_' + s.nom + '_' + s.date.slice(0, 10) + '.pdf')));
  const h = document.createElement('h3'); h.textContent = 'Sauvegarde des données'; z.appendChild(h);
  const info = document.createElement('p'); info.className = 'note'; info.id = 'infoSauvegarde'; z.appendChild(info); majInfoSauvegarde();
  z.appendChild(bouton('📤 Envoyer la sauvegarde (mail, Drive…)', 'gros', envoyerSauvegarde));
  z.appendChild(bouton('⬇ Télécharger sur le téléphone', 'gros', telechargerSauvegarde));
  const e = document.createElement('div'); e.id = 'errSauvegarde'; e.className = 'alerte'; e.hidden = true; z.appendChild(e);
  z.appendChild(bouton('Nouvelle séance', 'gros', () => location.reload()));
}
/* Sauvegarde : même fichier que le bouton « Sauvegarder » de la page Mobilité (mesures + séances rehab). */
function fichierSauvegarde(type) {
  let mesures = []; try { mesures = JSON.parse(localStorage.getItem('vfc_mobilite') || '[]'); } catch (e) { mesures = []; }
  return new File([JSON.stringify({ vfc_mobilite: 1, mesures, seances_rehab: lire() })], 'mobilite_vfc_' + new Date().toISOString().slice(0, 10) + '.json', { type });
}
function noterSauvegarde() { try { localStorage.setItem('vfc_derniere_sauvegarde', String(Date.now())); } catch (e) { /* rien */ } majInfoSauvegarde(); }
function majInfoSauvegarde() {
  const el = $('infoSauvegarde'); if (!el) return;
  let d = 0; try { d = Number(localStorage.getItem('vfc_derniere_sauvegarde')) || 0; } catch (e) { d = 0; }
  const j = Math.floor((Date.now() - d) / 86400000);
  el.textContent = 'Les séances ne sont que dans ce téléphone. ' + (!d ? 'Aucune sauvegarde faite pour le moment.' : j <= 0 ? 'Dernière sauvegarde : aujourd\'hui.' : 'Dernière sauvegarde : il y a ' + j + ' jour' + (j > 1 ? 's' : '') + '.');
}
async function envoyerSauvegarde() {
  erreur('errSauvegarde', '');
  for (const type of ['application/json', 'text/plain']) {
    const f = fichierSauvegarde(type);
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: f.name }); noterSauvegarde(); }
      catch (e) { if (!e || e.name !== 'AbortError') erreur('errSauvegarde', 'Envoi impossible. Utilisez « Télécharger sur le téléphone ».'); }
      return;
    }
  }
  erreur('errSauvegarde', 'Le partage n\'est pas disponible ici : le fichier est téléchargé à la place.');
  telechargerSauvegarde(true);
}
function telechargerSauvegarde(garderMessage) {
  if (garderMessage !== true) erreur('errSauvegarde', '');
  const f = fichierSauvegarde('application/json'), u = URL.createObjectURL(f), a = document.createElement('a');
  a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
  noterSauvegarde();
}
function dessinerHisto() {
  const z = $('histo'), l = lire(), noms = [...new Set(l.map(s => s.nom))].sort(); z.innerHTML = '';
  $('lNoms').innerHTML = '';
  let profils = []; try { profils = Object.keys(JSON.parse(localStorage.getItem('vfc_profils') || '{}')); } catch (e) { profils = []; }
  [...new Set(profils.concat(noms))].sort().forEach(n => { const o = document.createElement('option'); o.value = n; $('lNoms').appendChild(o); });
  if (!noms.length) { z.innerHTML = '<p class="note">Aucune séance pour le moment.</p>'; return; }
  noms.forEach(nom => {
    const h = l.filter(s => s.nom === nom).sort((a, b) => a.date < b.date ? 1 : -1);
    const t = document.createElement('h3'); t.textContent = nom + ' · ' + h.length + ' séance' + (h.length > 1 ? 's' : ''); z.appendChild(t);
    h.forEach(s => {
      const row = document.createElement('div'); row.className = 'rangee';
      const g = document.createElement('span'), d = document.createElement('span'); d.className = 'btns'; d.style.margin = '0';
      const c = S_.comparaison(s);
      g.textContent = S_.jj(s.date) + ' · ' + (s.etape ? S_.etiquette(s) + ' · ' : '') + (s.zone ? s.zone + ' · ' : '') + (s.format === 'sans' ? 'sans respiration guidée' : s.format === 'repos' ? 'repos calme' : 'respiration') + ' · raideur ' + S_.f0(s.avant.raideur) + ' > ' + S_.f0(s.apres.raideur) +
        (c.rm !== null ? ' · RMSSD ' + S_.signe(c.rm) + ' ms' + (c.fiable ? '' : ' (peu fiable)') : '');
      d.append(bouton('PDF', '', () => pdf(() => S_.rapportSeance(s), 'seance_' + s.nom + '_' + s.date.slice(0, 10) + '.pdf')),
        bouton('Supprimer', '', () => { if (confirm('Supprimer cette séance ?')) { ecrire(lire().filter(q => q.id !== s.id)); dessinerHisto(); } }));
      row.append(g, d); z.appendChild(row);
    });
    z.appendChild(bouton('📄 Évolution de ' + nom + ' (PDF)', 'gros', () => pdf(() => S_.rapportEvolution(nom, h), 'evolution_' + nom + '.pdf')));
  });
}

/* ---------- démarrage et reprise d'une séance interrompue ---------- */
(function demarrer() {
  dessinerHisto();
  let ec = null; try { ec = JSON.parse(localStorage.getItem(CLE_EC) || 'null'); } catch (e) { ec = null; }
  if (ec && ec.depart && Date.now() - ec.depart < 3 * 3600 * 1000 && confirm('Reprendre la séance interrompue de ' + (ec.champs.nom || '?') + ' ?')) {
    etat = ec; etat.etape = etat.etape || 1; etat.tmp = etat.tmp || []; etat.bins = etat.bins || {}; etat.fc = etat.fc || {}; etat.jalons = etat.jalons || []; etat.seq = etat.seq || null;
    etat.milieu = !!etat.milieu; PHASES = phasesPour(etat.etape, etat.milieu); majMilieu();
    CHAMPS.forEach(id => { if (etat.champs[id] !== undefined) $(id).value = etat.champs[id]; });
    $('accord').checked = true; majFormulaire(); majTests();
    ecranAllume();
    if (etat.ecran === 'ePhase') {
      if (PHASES[etat.phase].mesure) {
        // Une phase de mesure interrompue est à recommencer : la connexion a été perdue.
        etat.debut = null; dessinerPhase(); montrer('ePhase');
        $('chrono').textContent = mmss(PHASES[etat.phase].dur);
        $('pPasser').hidden = false;
        erreur('pErr', 'Séance reprise. ' + (etat.ceinture ? 'Reconnectez la ceinture puis recommencez cette étape.' : 'Appuyez sur « Recommencer cette étape ».'));
        if (etat.ceinture) { const b = document.createElement('button'); b.id = 'btnRebrancher'; b.textContent = 'Reconnecter la ceinture'; b.onclick = async () => { if (await connecter('pErr')) lancerPhase(etat.phase); }; $('pErr').after(b); }
      } else { dessinerPhase(); montrer('ePhase'); }   // travail : le chrono continue, la ceinture se reconnecte
    } else { montrer(etat.ecran); majPistes(); }
  } else {
    oublier(); nouvelleSeance(); montrer('eAccueil');
  }
  setInterval(tic, 250); guide();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
