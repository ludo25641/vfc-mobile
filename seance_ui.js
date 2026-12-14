/* Séance rehab : déroulé à l'écran, ceinture Bluetooth, enregistrement. */
'use strict';
const $ = id => document.getElementById(id);
const S_ = VFCSeance;
const CLE = 'vfc_seances_rehab', CLE_EC = 'vfc_seance_rehab_en_cours';

/* Phases dans l'ordre. auto : enchaîne seule (le client est allongé, personne ne touche le téléphone). */
const PHASES = [
  { id: 'calme', dur: 180, auto: true, titre: 'Retour au calme (10 à 13 min)', texte: 'Allongé, sans parler, respiration naturelle. Rien n\'est comparé : on efface l\'effet des tests.' },
  { id: 'repos1', dur: 180, auto: true, titre: 'Repos 1 (13 à 16 min)', texte: 'Même position, respiration naturelle, immobile. C\'est la mesure de départ.' },
  { id: 'central', dur: 300, auto: true, titre: 'Respiration guidée (16 à 21 min)', texte: 'Suivre le guide, sans forcer. Si la tête tourne, respirer normalement.' },
  { id: 'repos2', dur: 180, auto: true, titre: 'Repos 2 (21 à 24 min)', texte: 'Arrêter de suivre le guide : respiration naturelle, immobile.' },
  { id: 'mobilisation', dur: 480, titre: 'Mobilisation (24 à 32 min)', texte: 'Hanches, arrière des cuisses, haut du dos. Mouvements lents, sur l\'expiration, sans forcer.' },
  { id: 'activation', dur: 300, titre: 'Activation (32 à 37 min)', texte: 'Contractions douces dans l\'amplitude gagnée.' },
  { id: 'integration', dur: 240, titre: 'Intégration (37 à 41 min)', texte: 'Un geste du quotidien qui le gêne, comme ramasser un objet.' }
];
const CARDIO = 4; // les 4 premières phases utilisent la ceinture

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
function champsMesures(zone, suffixe) {
  $(zone).innerHTML = S_.MESURES.map(m => '<label for="' + m.cle + suffixe + '">' + m.nom + ' (' + m.unite + ')' + (m.aide ? ' : ' + m.aide : '') + '</label>' +
    '<input id="' + m.cle + suffixe + '" type="text" inputmode="' + (m.min < 0 ? 'text' : 'decimal') + '" autocomplete="off">').join('');
}
champsMesures('mAvant', '1'); champsMesures('mApres', '2');
const CHAMPS = ['nom', 'sommeil', 'stress', 'douleur1', 'raideur1', 'fait', 'format', 'rythme', 'affichage', 'douleur2', 'raideur2', 'exercice', 'remarques']
  .concat(S_.MESURES.flatMap(m => [m.cle + '1', m.cle + '2']));
const noterChamps = () => { if (!etat) return; CHAMPS.forEach(id => { etat.champs[id] = $(id).value; }); sauver(); };
document.addEventListener('input', noterChamps);
document.addEventListener('change', noterChamps);

function lireMesures(suffixe) {
  const out = {}, faux = [];
  S_.MESURES.forEach(m => { const v = S_.lireNombre($(m.cle + suffixe).value, m.min, m.max); if (Number.isNaN(v)) faux.push(m.nom); out[m.cle] = Number.isNaN(v) ? null : v; });
  return { out, faux };
}
const note = id => $(id).value === '' ? null : Number($(id).value);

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
$('format').addEventListener('change', () => { $('zRythme').hidden = $('format').value === 'repos'; });

/* ---------- ceinture ---------- */
function majCeinture() {
  const el = $('ceinture');
  if (!ble.voulu) { el.hidden = true; return; }
  el.hidden = false;
  const frais = Date.now() - ble.dernier < 5000;
  if (ble.connecte && frais) { el.textContent = '● Ceinture connectée · ' + ble.fc + ' bpm'; el.style.color = '#1d6b3d'; }
  else { el.textContent = '○ ' + (ble.message || 'En attente du signal de la ceinture…'); el.style.color = '#8a5a14'; }
}
function paquet(ev) {
  const [fc, rr] = VFC.lirePaquetFC(ev.target.value);
  ble.fc = fc; ble.dernier = Date.now(); ble.n += rr.length;
  battements = battements.concat(rr.filter(v => v >= 300 && v <= 2000)).slice(-150);
  if (etat && etat.debut && etat.phase < CARDIO && Date.now() <= etat.debut + PHASES[etat.phase].dur * 1000) {
    const id = PHASES[etat.phase].id;
    if (id === 'repos1' || id === 'repos2') rr.forEach(v => etat.rr[id].push(Math.round(v * 10) / 10));
  }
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
  ble.dev = null; battements = []; majCeinture();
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
  etat = { id: Date.now(), date: new Date().toISOString(), ecran: 'eAccueil', phase: 0, debut: null, rr: { repos1: [], repos2: [] }, champs: {}, ceinture: false, depart: null };
}
function allerAvant(avecCeinture) {
  const nom = $('nom').value.trim();
  if (!nom) { erreur('err', 'Indiquez le prénom du client.'); return; }
  if (!$('accord').checked) { erreur('err', 'Cochez l\'accord du client avant de continuer.'); return; }
  if (!Number.isFinite(S_.lireNombre($('rythme').value, 4, 8))) { erreur('err', 'Le rythme doit être compris entre 4 et 8 cycles par minute.'); return; }
  erreur('err', '');
  etat.ceinture = avecCeinture; etat.depart = Date.now(); etat.date = new Date().toISOString(); etat.ecran = 'eAvant';
  noterChamps(); ecranAllume(); ctx(); montrer('eAvant');
}
function lancerPhase(i) {
  const p = PHASES[i];
  etat.phase = i; etat.ecran = 'ePhase'; etat.debut = Date.now(); etat.finie = false;
  if (p.id === 'repos1' || p.id === 'repos2') etat.rr[p.id] = [];
  sauver(); dessinerPhase(); montrer('ePhase'); tic();
}
function dessinerPhase() {
  const p = PHASES[etat.phase], repos = p.id === 'central' && etat.champs.format === 'repos';
  $('pTitre').textContent = repos ? 'Repos calme (16 à 21 min)' : p.titre;
  $('pConsigne').textContent = repos ? 'Allongé, respiration naturelle, sans guide. Séance de comparaison.' : p.texte;
  majVue();
  $('pSuivant').hidden = true; $('pPasser').hidden = false;
  erreur('pErr', '');
}
function finPhase() {
  const i = etat.phase;
  sonGuide(false);
  if (i === CARDIO - 1) liberer();
  if (i + 1 < PHASES.length) lancerPhase(i + 1);
  else { etat.ecran = 'eBilan'; etat.debut = null; sauver(); montrer('eBilan'); }
}
const mmss = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function tic() {
  majCeinture();
  if (!etat || !etat.depart) return;
  const total = (Date.now() - etat.depart) / 1000;
  $('bTemps').textContent = 'séance ' + mmss(total);
  $('prog').firstElementChild.style.width = Math.min(100, total / 27) + '%';   // 45 min = 100 %
  $('bEtape').textContent = etat.ecran === 'ePhase' ? 'étape ' + (etat.phase + 2) + ' / 9' : etat.ecran === 'eAvant' ? 'étape 1 / 9' : 'étape 9 / 9';
  if (etat.ecran !== 'ePhase' || !etat.debut) return;
  const p = PHASES[etat.phase], reste = p.dur - (Date.now() - etat.debut) / 1000;
  $('chrono').textContent = mmss(reste);
  if (etat.ceinture && etat.phase < CARDIO && reste > 0) {
    const coupe = !ble.voulu ? 'Ceinture non connectée.' : (Date.now() - ble.dernier > 8000 ? 'Plus de signal de la ceinture : vérifiez qu\'elle est en place et humide.' : '');
    erreur('pErr', coupe);
    if (!ble.voulu && !$('btnRebrancher')) { const b = document.createElement('button'); b.id = 'btnRebrancher'; b.textContent = 'Reconnecter la ceinture'; b.onclick = () => connecter('pErr'); $('pErr').after(b); }
  } else erreur('pErr', '');
  if ($('btnRebrancher') && (ble.voulu || etat.phase >= CARDIO)) $('btnRebrancher').remove();
  if (reste <= 0) {
    if (!etat.finie) { etat.finie = true; bip(); sauver(); }
    if (p.auto && etat.phase < CARDIO - 1) finPhase();
    else {
      sonGuide(false);
      $('pSuivant').textContent = etat.phase === CARDIO - 1 ? 'Mesure terminée : passer à la mobilisation' : etat.phase === PHASES.length - 1 ? 'Passer au bilan' : 'Étape suivante';
      $('pSuivant').hidden = false; $('pPasser').hidden = true;
    }
  } else if (!p.auto) {
    $('pSuivant').hidden = true; $('pPasser').hidden = false;
  }
}
/* Vue client : jauge (ou piste) pendant la respiration seulement. Vue praticien : piste et cœur en direct. */
function guideActif() { return PHASES[etat.phase].id === 'central' && etat.champs.format !== 'repos'; }
function majVue() {
  const cardio = etat.phase < CARDIO && etat.ceinture, actif = guideActif();
  if (!cardio) praticien = false;
  $('btnVue').hidden = !cardio;
  $('btnVue').textContent = praticien ? '← Vue client' : '👁 Vue praticien (cœur en direct)';
  const piste = praticien || (actif && etat.champs.affichage === 'piste');
  $('zGuide').hidden = !(actif || praticien);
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
  c.font = '12px system-ui,sans-serif'; c.strokeStyle = '#e3e1da'; c.lineWidth = 1;
  [0, 0.5, 1].forEach(v => { c.beginPath(); c.moveTo(0, Yg(v)); c.lineTo(W, Yg(v)); c.stroke(); });
  let amplitude = null;
  if (battements.length > 3) {
    const pts = []; let u = -(Date.now() - ble.dernier) / 1000;
    for (let i = battements.length - 1; i >= 0 && u >= -passe - 1; i--) { pts.unshift([u, 60000 / battements[i]]); u -= battements[i] / 1000; }
    if (pts.length > 2) {
      const hr = pts.map(p => p[1]), m = hr.reduce((a, v) => a + v, 0) / hr.length, dev = Math.max(5, 1.2 * Math.max(...hr.map(v => Math.abs(v - m))));
      const Yh = v => 14 + (H - 48) / 2 - (v - m) / dev * ((H - 48) / 2);
      amplitude = Math.max(...hr) - Math.min(...hr);
      c.strokeStyle = '#e07b1f'; c.lineWidth = 2; c.lineJoin = 'round'; c.beginPath();
      pts.forEach((p, i) => { i ? c.lineTo(X(p[0]), Yh(p[1])) : c.moveTo(X(p[0]), Yh(p[1])); }); c.stroke();
    }
  }
  if (actif) {
    c.strokeStyle = '#2e9e5b'; c.lineWidth = praticien ? 2 : 4; c.lineJoin = 'round'; c.beginPath();
    let premier = true;
    for (let u = Math.max(-passe, -t); u <= futur; u += 0.2) { const x = X(u), y = Yg(niveauGuide(t + u, ins, T)); premier ? c.moveTo(x, y) : c.lineTo(x, y); premier = false; }
    c.stroke();
    c.setLineDash([4, 4]); c.strokeStyle = '#6b7280'; c.lineWidth = 1; c.beginPath(); c.moveTo(X(0), 6); c.lineTo(X(0), H - 22); c.stroke(); c.setLineDash([]);
    c.fillStyle = '#2e9e5b'; c.beginPath(); c.arc(X(0), Yg(niveauGuide(t, ins, T)), 7, 0, 6.283); c.fill();
    c.fillText('guide', 4, H - 5);
  }
  c.fillStyle = '#e07b1f'; c.fillText('cœur', actif ? 48 : 4, H - 5);
  if (praticien && amplitude !== null) { c.fillStyle = '#6b7280'; c.textAlign = 'right';
    c.fillText('écart sur ' + passe + ' s : ' + Math.round(amplitude) + ' bpm', W - 4, H - 5); c.textAlign = 'left'; }
}
function guide() {
  requestAnimationFrame(guide);
  if (!etat || etat.ecran !== 'ePhase' || !etat.debut) { sonGuide(false); return; }
  const t = (Date.now() - etat.debut) / 1000, actif = guideActif() && t < PHASES[etat.phase].dur;
  const T = 60 / (parseFloat(String(etat.champs.rythme).replace(',', '.')) || 6), ins = 0.4 * T;
  if (praticien || (actif && etat.champs.affichage === 'piste')) dessinerPiste(t, ins, T, actif);
  if (!actif) { sonGuide(false); $('consigne').textContent = ''; $('jPhase').textContent = ''; $('jSec').textContent = ''; $('jNiv').style.height = '0'; return; }
  const x = t % T, inspire = x < ins, s = niveauGuide(t, ins, T), sec = Math.ceil(inspire ? ins - x : T - x);
  const mot = inspire ? 'Inspirez' : 'Expirez', couleur = inspire ? '#2e9e5b' : '#3a7bd5';
  $('jNiv').style.height = (s * 100).toFixed(1) + '%'; $('jNiv').style.background = couleur;
  $('jPhase').textContent = mot; $('jPhase').style.color = couleur; $('jSec').textContent = sec;
  $('consigne').textContent = $('vueJauge').style.display === 'none' ? mot + ' · ' + sec : '';
  sonGuide($('son').checked);
  if (osc) { try { osc.frequency.setTargetAtTime(220 + 110 * s, AC.currentTime, 0.05); gain.gain.setTargetAtTime(0.015 + 0.085 * s, AC.currentTime, 0.08); } catch (e) { /* rien */ } }
}
$('btnVue').onclick = () => { praticien = !praticien; majVue(); };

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
$('pSuivant').onclick = () => finPhase();
$('pPasser').onclick = () => {
  const p = PHASES[etat.phase];
  if (etat.phase < CARDIO && etat.ceinture && !confirm('Passer « ' + p.id.replace('repos', 'repos ').replace('central', 'partie centrale').replace('calme', 'retour au calme') + ' » avant la fin ? La mesure sera moins fiable.')) return;
  finPhase();
};
$('pRefaire').onclick = () => lancerPhase(etat.phase);
$('btnAbandon').onclick = () => { if (confirm('Abandonner cette séance ? Ce qui a été saisi sera effacé.')) { liberer(); sonGuide(false); oublier(); etat = null; location.reload(); } };
$('retour').addEventListener('click', e => { if (etat && etat.depart && etat.ecran !== 'eFin' && !confirm('Quitter la séance en cours ? Vous pourrez la reprendre, mais la ceinture sera déconnectée.')) e.preventDefault(); });
window.addEventListener('beforeunload', e => { if (ble.voulu) { e.preventDefault(); e.returnValue = ''; } });

$('btnEnregistrer').onclick = () => {
  const a = lireMesures('1'), b = lireMesures('2'), faux = a.faux.concat(b.faux);
  if (faux.length) { erreur('err2', 'Valeur à corriger : ' + [...new Set(faux)].join(', ')); return; }
  const c = etat.champs;
  const s = {
    id: etat.id, date: etat.date, nom: String(c.nom || '').trim(), format: c.format === 'repos' ? 'repos' : 'respiration',
    rythme: parseFloat(String(c.rythme).replace(',', '.')) || 6, fait: c.fait || '',
    avant: Object.assign({ sommeil: note('sommeil'), stress: note('stress'), douleur: note('douleur1'), raideur: note('raideur1') }, a.out),
    apres: Object.assign({ douleur: note('douleur2'), raideur: note('raideur2') }, b.out),
    repos1: etat.ceinture ? S_.resumeRepos(etat.rr.repos1) : null, repos2: etat.ceinture ? S_.resumeRepos(etat.rr.repos2) : null,
    rr: etat.rr, exercice: $('exercice').value.trim(), remarques: $('remarques').value.trim()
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
  const z = $('resultat'); z.innerHTML = '<h2>Séance enregistrée</h2>';
  const c = S_.comparaison(s), av = s.avant, ap = s.apres;
  const ligne = (nom, x, y, u) => { if (x === null && y === null) return; rangee(z, nom, S_.f1(x) + ' > ' + S_.f1(y) + ' ' + u + (x !== null && y !== null ? '  (' + S_.signe(y - x) + ')' : '')); };
  ligne('Douleur', av.douleur, ap.douleur, ''); ligne('Raideur', av.raideur, ap.raideur, '');
  S_.MESURES.forEach(m => ligne(m.nom, av[m.cle], ap[m.cle], m.unite));
  if (s.repos1 && s.repos2) { ligne('RMSSD au repos', s.repos1.rm ?? null, s.repos2.rm ?? null, 'ms'); ligne('FC au repos', s.repos1.fc ?? null, s.repos2.fc ?? null, 'bpm'); }
  const p = document.createElement('p'); p.className = c.rm !== null && !c.fiable ? 'alerte' : 'note'; p.textContent = S_.lecture(s); z.appendChild(p);
  z.appendChild(bouton('📄 Rapport PDF de la séance', 'gros', () => pdf(() => S_.rapportSeance(s), 'seance_' + s.nom + '_' + s.date.slice(0, 10) + '.pdf')));
  z.appendChild(bouton('Nouvelle séance', 'gros', () => location.reload()));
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
      g.textContent = S_.jj(s.date) + ' · ' + (s.format === 'repos' ? 'repos calme' : 'respiration') + ' · raideur ' + S_.f0(s.avant.raideur) + ' > ' + S_.f0(s.apres.raideur) +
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
    etat = ec;
    CHAMPS.forEach(id => { if (etat.champs[id] !== undefined) $(id).value = etat.champs[id]; });
    $('accord').checked = true; $('zRythme').hidden = $('format').value === 'repos';
    ecranAllume();
    if (etat.ecran === 'ePhase') {
      // Une phase avec ceinture interrompue est à recommencer : la connexion a été perdue.
      etat.debut = null; dessinerPhase(); montrer('ePhase');
      $('chrono').textContent = mmss(PHASES[etat.phase].dur);
      $('pPasser').hidden = false;
      erreur('pErr', 'Séance reprise. ' + (etat.ceinture && etat.phase < CARDIO ? 'Reconnectez la ceinture puis recommencez cette étape.' : 'Appuyez sur « Recommencer cette étape ».'));
      if (etat.ceinture && etat.phase < CARDIO) { const b = document.createElement('button'); b.id = 'btnRebrancher'; b.textContent = 'Reconnecter la ceinture'; b.onclick = async () => { if (await connecter('pErr')) lancerPhase(etat.phase); }; $('pErr').after(b); }
    } else montrer(etat.ecran);
  } else {
    oublier(); nouvelleSeance(); montrer('eAccueil');
  }
  setInterval(tic, 250); guide();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
