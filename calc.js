/* Calculs de la VFC en direct : port JavaScript de vfc_direct.py (Etat) et de vfc_polar.corriger_artefacts.
   Même logique, mêmes seuils, mêmes noms de champs que la version Python (pour que l'interface soit identique). */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ utilitaires numériques
  const sum = a => a.reduce((x, y) => x + y, 0);
  const mean = a => sum(a) / a.length;
  function median(a) {
    if (!a.length) return NaN;
    const s = Array.from(a).sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function percentile(a, p) {            // interpolation linéaire, comme numpy
    const s = Array.from(a).sort((x, y) => x - y), k = (s.length - 1) * p / 100;
    const f = Math.floor(k), c = Math.min(f + 1, s.length - 1);
    return s[f] + (s[c] - s[f]) * (k - f);
  }
  function std(a) { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) * (x - m)))); }
  const last = (a, n) => a.slice(Math.max(0, a.length - n));

  function resoudre(A, b) {              // élimination de Gauss avec pivot partiel (A: n x n)
    const n = b.length;
    const M = A.map((r, i) => r.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (p !== c) { const t = M[p]; M[p] = M[c]; M[c] = t; }
      const piv = M[c][c];
      for (let r = c + 1; r < n; r++) {
        const f = M[r][c] / piv;
        if (f !== 0) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n];
      for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
      x[r] = s / M[r][r];
    }
    return x;
  }

  // Spline cubique « not-a-knot » (comportement par défaut de scipy.interpolate.CubicSpline)
  function splineCubique(x, y) {
    const n = x.length;
    if (n < 4) return xs => xs.map(v => interp(v, x, y));
    const h = [];
    for (let i = 0; i < n - 1; i++) h.push(x[i + 1] - x[i]);
    const A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
    A[0][0] = -h[1]; A[0][1] = h[1] + h[0]; A[0][2] = -h[0];
    A[n - 1][n - 3] = -h[n - 2]; A[n - 1][n - 2] = h[n - 2] + h[n - 3]; A[n - 1][n - 1] = -h[n - 3];
    for (let i = 1; i < n - 1; i++) {
      A[i][i - 1] = h[i - 1]; A[i][i] = 2 * (h[i - 1] + h[i]); A[i][i + 1] = h[i];
      b[i] = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1]);
    }
    const Mm = resoudre(A, b);
    return xs => {
      const out = new Array(xs.length);
      let i = 0;
      for (let k = 0; k < xs.length; k++) {
        const v = xs[k];
        while (i < n - 2 && v > x[i + 1]) i++;
        const hh = h[i], a = x[i + 1] - v, c = v - x[i];
        out[k] = Mm[i] * a * a * a / (6 * hh) + Mm[i + 1] * c * c * c / (6 * hh)
               + (y[i] / hh - Mm[i] * hh / 6) * a + (y[i + 1] / hh - Mm[i + 1] * hh / 6) * c;
      }
      return out;
    };
  }

  function interp(v, xp, fp) {           // np.interp (xp croissant)
    if (v <= xp[0]) return fp[0];
    if (v >= xp[xp.length - 1]) return fp[fp.length - 1];
    let lo = 0, hi = xp.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xp[m] <= v) lo = m; else hi = m; }
    return fp[lo] + (fp[hi] - fp[lo]) * (v - xp[lo]) / (xp[hi] - xp[lo]);
  }

  function retirerTendance2(tt, x) {     // x - polyval(polyfit(tt, x, 2), tt)
    const n = tt.length, m = mean(tt), sc = (tt[n - 1] - tt[0]) || 1;
    const u = tt.map(t => (t - m) / sc);
    const S = new Array(5).fill(0), T = new Array(3).fill(0);
    for (let i = 0; i < n; i++) {
      let p = 1;
      for (let k = 0; k < 5; k++) { S[k] += p; if (k < 3) T[k] += p * x[i]; p *= u[i]; }
    }
    const c = resoudre([[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]], T);
    return x.map((v, i) => v - (c[0] + c[1] * u[i] + c[2] * u[i] * u[i]));
  }

  // ------------------------------------------------------------------ artefacts (vfc_polar.corriger_artefacts)
  function corrigerArtefacts(rr, seuil = 0.20, fenetre = 5) {
    const n = rr.length, demi = fenetre >> 1;
    const mauvais = rr.map(v => v < 300 || v > 2000);
    for (let i = 0; i < n; i++) {
      const vois = rr.slice(Math.max(0, i - demi), i + demi + 1);
      const bons = vois.filter(v => v >= 300 && v <= 2000);
      const med = bons.length ? median(bons) : median(rr);
      if (Math.abs(rr[i] - med) / med > seuil) mauvais[i] = true;
    }
    for (let i = 1; i < n - 1; i++) {
      const v = rr.slice(Math.max(0, i - demi), i + demi + 1);
      const med = median(v);
      if (Math.abs(rr[i] - (rr[i - 1] + rr[i + 1]) / 2) / med > 0.12 &&
          Math.abs(rr[i - 1] - rr[i + 1]) / med < 0.06) mauvais[i] = true;
    }
    if (mauvais.every(Boolean)) return null;
    const idx = [], val = [];
    for (let i = 0; i < n; i++) if (!mauvais[i]) { idx.push(i); val.push(rr[i]); }
    const out = rr.map((v, i) => mauvais[i] ? interp(i, idx, val) : v);
    return { rr: out, pct: 100 * mauvais.filter(Boolean).length / n };
  }


  // ------------------------------------------------------------------ indicateurs détaillés d'un segment (rapport)
  // rr : intervalles bruts (ms). Renvoie temps domaine (moyenne, SDNN, RMSSD, pNN50) et fréquences (LF, HF, LF/HF, pic).
  // Détendance « smoothness priors » (Tarvainen 2002), comme Kubios : tendance z = (I + lambda^2 D2'D2)^-1 x.
  // Système pentadiagonal symétrique défini positif : Cholesky en bande (largeur 2).
  function tendanceSmoothn(x, lambda) {
    const n = x.length; if (n < 5) return x.slice();
    const l2 = lambda * lambda;
    const a0 = new Array(n).fill(1), a1 = new Array(n).fill(0), a2 = new Array(n).fill(0);   // diag, sous-diag 1, sous-diag 2
    for (let r = 0; r < n - 2; r++) {                      // ligne r de D2 : [1,-2,1] aux colonnes r, r+1, r+2
      a0[r] += l2; a0[r + 1] += 4 * l2; a0[r + 2] += l2;
      a1[r + 1] += -2 * l2; a1[r + 2] += -2 * l2;          // couples (r,r+1) et (r+1,r+2) -> stockés sur la ligne la plus basse
      a2[r + 2] += l2;                                     // couple (r,r+2)
    }
    const d = new Array(n), l1 = new Array(n).fill(0), l2b = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      if (i >= 2) { l2b[i] = a2[i] / d[i - 2]; }
      if (i >= 1) {
        let v = a1[i]; if (i >= 2) v -= l2b[i] * l1[i - 1] * d[i - 2]; l1[i] = v / d[i - 1];
      }
      let dd = a0[i]; if (i >= 1) dd -= l1[i] * l1[i] * d[i - 1]; if (i >= 2) dd -= l2b[i] * l2b[i] * d[i - 2];
      d[i] = dd;
    }
    const y = new Array(n);
    for (let i = 0; i < n; i++) { let v = x[i]; if (i >= 1) v -= l1[i] * y[i - 1]; if (i >= 2) v -= l2b[i] * y[i - 2]; y[i] = v; }
    const z = new Array(n);
    for (let i = n - 1; i >= 0; i--) { let v = y[i] / d[i]; if (i + 1 < n) v -= l1[i + 1] * z[i + 1]; if (i + 2 < n) v -= l2b[i + 2] * z[i + 2]; z[i] = v; }
    return z;
  }

  // Densité spectrale (fenêtre de Hann) dans 0,04-0,40 Hz ; Welch (fenêtres de 300 s, recouvrement 50 %) au-delà de 360 s, comme Kubios.
  function bandesSpectre(x, fs) {
    const NW = Math.round(300 * fs), N = x.length;
    let fen;
    if (N > 1.2 * NW) { fen = []; for (let a = 0; a + NW <= N; a += NW / 2) fen.push(x.slice(a, a + NW)); } else fen = [x];
    let lf = 0, hf = 0, tot = 0;
    for (const seg0 of fen) {
      const M = seg0.length, m = mean(seg0), seg = seg0.map(v => v - m);
      let sw2 = 0; const w = new Array(M);
      for (let i = 0; i < M; i++) { w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / M); sw2 += w[i] * w[i]; }
      const df = fs / M;
      for (let k = 1; k <= Math.floor(M / 2); k++) {
        const f = k * df; if (f < 0.04 || f > 0.40) continue;
        let re = 0, im = 0;
        for (let i = 0; i < M; i++) { const a = -2 * Math.PI * k * i / M, v = seg[i] * w[i]; re += v * Math.cos(a); im += v * Math.sin(a); }
        const dens = (re * re + im * im) / (fs * sw2) * ((k === M / 2) ? 1 : 2) * df / fen.length;
        tot += dens; if (f < 0.15) lf += dens; else hf += dens;
      }
    }
    return { lf, hf, tot };
  }

  function indicateursSegment(rrBrut, fs = 4.0, seuil = 0.20) {
    const n0 = rrBrut.length;
    if (n0 < 20) return null;
    const c = corrigerArtefacts(rrBrut, seuil);
    if (!c) return null;
    const rr = c.rr, n = rr.length;
    const moy = mean(rr);
    const sdnn = Math.sqrt(sum(rr.map(v => (v - moy) * (v - moy))) / (n - 1));
    const d = []; for (let i = 1; i < n; i++) d.push(rr[i] - rr[i - 1]);
    const rmssd = Math.sqrt(mean(d.map(v => v * v)));
    const pnn50 = 100 * d.filter(v => Math.abs(v) > 50).length / d.length;
    const out = { n: n0, pct_corriges: c.pct, duree: sum(rr) / 1000, fc: 60000 / moy, nn: moy, sdnn, rmssd, pnn50,
                  lf: null, hf: null, lf_hf: null, pic: null, p_lf_pct: null,
                  sdnn_d: null, lf_d: null, hf_d: null, lf_hf_d: null, p_lf_pct_d: null };
    if (out.duree >= 60) {
      const t = new Array(n); let cum = 0;
      for (let i = 0; i < n; i++) { cum += rr[i]; t[i] = cum / 1000; }
      const t0 = t[0]; for (let i = 0; i < n; i++) t[i] -= t0;
      const tt = []; for (let k = 0; k / fs < t[n - 1]; k++) tt.push(k / fs);
      const xb = splineCubique(t, rr)(tt);
      // --- version « détendue » (smoothness priors, lambda 500 à 4 Hz) : définition de Kubios pour SDNN et spectre
      const tend = tendanceSmoothn(xb, 500), xdd = xb.map((v, i) => v - tend[i]);
      const aux = new Array(n);
      for (let i = 0; i < n; i++) {                        // valeur détendue aux instants des battements (interp. linéaire)
        const u = Math.min(t[i] * fs, xdd.length - 1), k = Math.floor(u), fr = u - k;
        aux[i] = k + 1 < xdd.length ? xdd[k] * (1 - fr) + xdd[k + 1] * fr : xdd[k];
      }
      const ma = mean(aux); out.sdnn_d = Math.sqrt(sum(aux.map(v => (v - ma) * (v - ma))) / (n - 1));
      if (out.duree >= 90) {
        const sb = bandesSpectre(xdd, fs);
        out.lf_d = sb.lf; out.hf_d = sb.hf; out.lf_hf_d = sb.hf > 0 ? sb.lf / sb.hf : null; out.p_lf_pct_d = sb.tot > 0 ? 100 * sb.lf / sb.tot : null;
        // --- version « brute » (tendance quadratique retirée) : conservée pour la continuité de l'historique et du test de résonance
        let x = retirerTendance2(tt, xb);
        const N = x.length; let sw2 = 0; const w = new Array(N);
        for (let i = 0; i < N; i++) { w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); sw2 += w[i] * w[i]; }
        const df = fs / N; let lf = 0, hf = 0, tot = 0, pk = 0, pf = 0;
        for (let k = 1; k <= Math.floor(N / 2); k++) {
          const f = k * df; if (f < 0.04 || f > 0.40) continue;
          let re = 0, im = 0;
          for (let i = 0; i < N; i++) { const a = -2 * Math.PI * k * i / N, v = x[i] * w[i]; re += v * Math.cos(a); im += v * Math.sin(a); }
          const dens = (re * re + im * im) / (fs * sw2) * ((k === N / 2) ? 1 : 2);
          tot += dens * df; if (f < 0.15) lf += dens * df; else hf += dens * df;
          if (dens > pk) { pk = dens; pf = f; }
        }
        out.lf = lf; out.hf = hf; out.lf_hf = hf > 0 ? lf / hf : null; out.pic = pf * 60; out.p_lf_pct = tot > 0 ? 100 * lf / tot : null;
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ oscillation liée à la respiration
  function analyseOscillation(seg, fs = 4.0) {
    const n = seg.length;
    const t = new Array(n);
    let c = 0;
    for (let i = 0; i < n; i++) { c += seg[i]; t[i] = c / 1000; }
    const t0 = t[0];
    for (let i = 0; i < n; i++) t[i] -= t0;
    if (t[n - 1] < 40) return null;
    const hr = seg.map(v => 60000 / v);
    const tt = [];
    for (let k = 0; k * (1 / fs) < t[n - 1]; k++) tt.push(k / fs);
    let x = splineCubique(t, hr)(tt);
    x = retirerTendance2(tt, x);
    const N = x.length;
    let sw2 = 0;
    const w = new Array(N);
    for (let i = 0; i < N; i++) { w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); sw2 += w[i] * w[i]; }
    const df = fs / N;
    const fr = [], P = [];
    for (let k = 1; k <= Math.floor(N / 2); k++) {
      const f = k * df;
      if (f < 0.04 - 1e-12 || f > 0.40 + 1e-12) continue;
      let re = 0, im = 0;
      for (let i = 0; i < N; i++) {
        const a = -2 * Math.PI * k * i / N, v = x[i] * w[i];
        re += v * Math.cos(a); im += v * Math.sin(a);
      }
      const dens = (re * re + im * im) / (fs * sw2) * ((k === N / 2) ? 1 : 2);
      fr.push(f); P.push(dens);
    }
    if (!P.length) return null;
    const tot = sum(P);
    if (tot <= 0) return null;
    const variance = tot * df;
    let ip = 0;
    for (let i = 1; i < P.length; i++) if (P[i] > P[ip]) ip = i;
    const fpic = fr[ip];
    let proche = 0;
    for (let i = 0; i < P.length; i++) if (Math.abs(fr[i] - fpic) <= 0.03) proche += P[i];
    return { amp: 2 * Math.sqrt(2 * variance), resp: fpic * 60, coh: proche / tot };
  }

  // ------------------------------------------------------------------ repères d'âge, profils
  // Repères du livre (tableaux 11.1 et 11.2, mesure de 5 min au repos) : bornes basse et haute du RMSSD, par décennie.
  const NORMES_LIVRE = {
    homme: [[20, 29, 45, 65], [30, 39, 35, 55], [40, 49, 30, 50], [50, 59, 25, 45], [60, 69, 20, 40], [70, 79, 15, 35]],
    femme: [[20, 29, 50, 70], [30, 39, 40, 60], [40, 49, 35, 55], [50, 59, 28, 48], [60, 69, 22, 42], [70, 79, 18, 38]],
  };
  function normeRmssd(age, sexe) {
    const ligne = t => t.find(([a, b]) => a <= age && age <= b);
    const h = ligne(NORMES_LIVRE.homme), f = ligne(NORMES_LIVRE.femme);
    if (!h || !f) return null;
    let bas, haut;
    if (sexe === 'homme') [, , bas, haut] = h;
    else if (sexe === 'femme') [, , bas, haut] = f;
    else { bas = (h[2] + f[2]) / 2; haut = (h[3] + f[3]) / 2; }   // non précisé : moyenne des deux repères
    return { moy: (bas + haut) / 2, bas, haut, tranche: h[0] + '-' + h[1] + ' ans', source: 'livre' };
  }

  // ------------------------------------------------------------------ paquet Bluetooth « Heart Rate Measurement »
  function lirePaquetFC(dv) {            // dv : DataView -> [fc, [RR en ms]]
    const flags = dv.getUint8(0);
    let i = 1, hr;
    if (flags & 0x01) { hr = dv.getUint16(i, true); i += 2; } else { hr = dv.getUint8(i); i += 1; }
    if (flags & 0x08) i += 2;
    const rr = [];
    if (flags & 0x10) while (i + 1 < dv.byteLength) { rr.push(dv.getUint16(i, true) * 1000 / 1024); i += 2; }
    return [hr, rr];
  }

  // ------------------------------------------------------------------ État partagé
  class Etat {
    constructor(calib = 90, fenetre = 60, ref = null, horloge = null) {
      this.horloge = horloge || (() => Date.now() / 1000);
      this.calib = calib; this.fenetre = Math.max(45, fenetre);
      this.t = []; this.rr = []; this.t_cum = 0; this.debut_segment = 0;
      this.hr = null; this.dernier_paquet = null;
      this.statut = 'Démarrage…'; this.connecte = false;
      this.t0 = this.horloge();
      this.ref = ref; this.ref_imposee = ref !== null;
      this.calib_debut = null; this.calib_vals = [];
      this.rm_recent = []; this.rm_aff = null; this.hr_aff = null;
      this.hm_recent = []; this.hm_aff = null;
      this.amp_recent = []; this.amp_aff = null; this.coh_aff = null; this.resp_aff = null;
      this.ref_amp = null; this.calib_amps = [];
      this.ref_hr = null; this.calib_hrs = [];
      this.profil = null; this.demarre = false;
      this.exercice = false;
      this.flags = { M: [], S: [], F: [] };
      this.hist = []; this.exo_periodes = [];
      this.hr_lisse = [];
      this.rc_etat = 'repos'; this.rc = null; this.recups = [];
      this.cyc_guide = 6.0; this.coh_raw = []; this.coh_niv = 0;
      this.calib_cible = calib; this.calib_ext = 0;
      this.ref_fiable = null; this.ref_raisons = []; this.calib_msg = null; this.ref_affinee = false; this.ref_note = null;
      this.install_dur = 120.0; this.install_etat = null;
      this.install_debut = null; this.install_blocs = []; this.install_buf = []; this.install_avert = null;
    }

    nouveau_segment() { this.debut_segment = this.rr.length; }

    ajouter(hr, rrListe) {
      this.hr = hr; this.dernier_paquet = this.horloge();
      for (const v of rrListe) {
        if (v >= 300 && v <= 2000) { this.t_cum += v / 1000; this.t.push(this.t_cum); this.rr.push(v); }
      }
    }

    recalibrer() {
      this.ref = null; this.ref_imposee = false;
      this.calib_debut = null; this.calib_vals = [];
      this.ref_amp = null; this.calib_amps = [];
      this.ref_hr = null; this.calib_hrs = [];
      this.calib_cible = this.calib; this.calib_ext = 0;
      this.ref_fiable = null; this.ref_raisons = []; this.calib_msg = null; this.ref_affinee = false; this.ref_note = null;
      this.install_etat = null; this.install_dur = Math.min(this.install_dur, 30.0);
      this.install_debut = null; this.install_blocs = []; this.install_buf = []; this.install_avert = null;
      this.flags = { M: [], S: [], F: [] };
      this._clore_recup(); this.rc_etat = 'repos';
    }

    definir_mode(exercice, cyc = null) {
      if (cyc !== null && cyc >= 3.0 && cyc <= 12.0) this.cyc_guide = cyc;
      if (exercice !== this.exercice) {
        this.exercice = exercice; this.flags.M = [];
        if (exercice) this._affiner_reference();
        if (this.t0 !== null && this.t0 !== undefined) {
          const t = this.horloge() - this.t0;
          if (exercice) this.exo_periodes.push([t, null]);
          else if (this.exo_periodes.length && this.exo_periodes[this.exo_periodes.length - 1][1] === null) this.exo_periodes[this.exo_periodes.length - 1][1] = t;
        }
      }
    }


    // ---- référence affinée au lancement de l'exercice : la minute la plus calme d'avant ----
    _affiner_reference() {
      if (this.ref === null || this.ref_imposee || this.ref_affinee || this.t0 === null) return;
      const L = 30;
      const h = this.hist.filter(x => x[1] !== null && x[2] !== null);
      if (h.length < L + 15) return;
      let meilleur = null;
      for (let i = 0; i + L <= h.length; i++) {
        const bloc = h.slice(i, i + L), hrs = bloc.map(b => b[2]);
        const tiers = [0, 10, 20].map(k => mean(hrs.slice(k, k + 10)));
        if (Math.max(...tiers) - Math.min(...tiers) > Etat.SEUIL_INSTALL) continue;
        const m = mean(hrs);
        if (meilleur === null || m < meilleur[0]) meilleur = [m, bloc];
      }
      if (meilleur === null) return;
      const bloc = meilleur[1];
      const amps = bloc.map(b => b[3]).filter(a => a !== null && !Number.isNaN(a));
      const ancien = [this.ref, this.ref_hr];
      this.ref = median(bloc.map(b => b[1]));
      this.ref_hr = median(bloc.map(b => b[2]));
      if (amps.length) this.ref_amp = median(amps);
      this.ref_affinee = true;
      this.ref_note = 'Référence affinée au lancement de l\'exercice : minute la plus calme d\'avant (FC ' + Math.round(this.ref_hr) +
        ' bpm, RMSSD ' + Math.round(this.ref) + ' ms ; provisoire : ' + Math.round(ancien[1] || 0) + ' bpm, ' + Math.round(ancien[0]) + ' ms).';
    }

    _criteres() {
      let M = null, S = null, F = null;
      if (this.coh_aff !== null) S = this.coh_aff >= 0.5;
      if (this.exercice) {
        if (this.amp_aff !== null && this.ref_amp) M = this.amp_aff >= 1.3 * this.ref_amp;
      } else if (this.rm_aff !== null && this.ref) M = this.rm_aff >= 1.2 * this.ref;
      if (this.hm_aff !== null && this.ref_hr !== null) F = this.hm_aff <= this.ref_hr - 2;
      return [M, S, F];
    }

    demarrer(profil) { this.profil = profil; this.t0 = this.horloge(); this.hist = []; this.exo_periodes = []; this.demarre = true; }

    _verdict() {
      const stables = {};
      for (const k of ['M', 'S', 'F']) {
        const v = this.flags[k];
        stables[k] = v.length >= 4 ? (sum(v.map(Number)) / v.length >= 0.7) : null;
      }
      const dispo = Object.values(stables).filter(x => x !== null);
      const n = dispo.filter(Boolean).length;
      let niveau;
      if (this.rm_aff === null || (this.ref !== null && dispo.length < 2)) niveau = 'attente';
      else if (this.ref === null) niveau = 'calibrage';
      else niveau = n === 3 ? 'net' : (n === 2 ? 'probable' : (n === 1 ? 'progres' : 'non'));
      return [stables, niveau];
    }

    segment_fenetre() {
      const t = this.t.slice(this.debut_segment), rr = this.rr.slice(this.debut_segment);
      if (rr.length < 30) return null;
      const fin = t[t.length - 1];
      let i = t.findIndex(x => x >= fin - this.fenetre);
      if (i < 0) i = 0;
      let seg = rr.slice(i);
      if (seg.length < 30 || (t[t.length - 1] - t[i]) < Math.min(40, this.fenetre * 0.7)) return null;
      const r = corrigerArtefacts(seg);
      return r ? r.rr : null;
    }

    // ---- suivi de récupération après effort ----
    _clore_recup() {
      if (this.rc !== null && this.rc.ticks > 0) this.recups.push(this.rc);
      this.rc = null;
    }

    _suivre_recup(t) {
      if (this.ref_hr === null || this.hr_aff === null) return;
      this.hr_lisse = last(this.hr_lisse.concat([this.hr_aff]), 5);
      const h = median(this.hr_lisse);
      let rc = this.rc;
      if (this.rc_etat === 'recup') rc.fc_min = Math.min(rc.fc_min, h);
      const nouvel = h >= this.ref_hr + Etat.SEUIL_EFFORT && (
        this.rc_etat === 'repos' || (this.rc_etat === 'recup' && h >= rc.fc_min + Etat.GAIN_FC));
      if (nouvel) {
        if (this.rc_etat === 'recup') this._clore_recup();
        this.rc_etat = 'effort';
        this.rc = { t_pic: t, fc_pic: h, fc_min: h, t20: null, t_ref: null, t_rm: null, rm_bas: false, ticks: 0, ticks_guide: 0 };
      } else if (this.rc_etat === 'effort') {
        if (h > rc.fc_pic) { rc.t_pic = t; rc.fc_pic = h; }
        else if (h <= rc.fc_pic - 5) { this.rc_etat = 'recup'; rc.fc_min = h; }
      }
      if (this.rc_etat === 'recup') {
        rc = this.rc;
        rc.ticks += 1; rc.ticks_guide += this.exercice ? 1 : 0;
        if (rc.t20 === null && h <= rc.fc_pic - Etat.GAIN_FC) rc.t20 = t - rc.t_pic;
        if (rc.t_ref === null && h <= this.ref_hr + Etat.MARGE_REF) rc.t_ref = t - rc.t_pic;
        if (this.ref && this.rm_aff !== null) {
          if (this.rm_aff < this.ref) rc.rm_bas = true;
          else if (rc.rm_bas && rc.t_rm === null) rc.t_rm = t - rc.t_pic;
        }
        if (rc.t_ref !== null && rc.t_rm !== null) { this._clore_recup(); this.rc_etat = 'repos'; }
      }
    }

    _resume_recup(rc) {
      if (rc === null) return null;
      const guide = rc.ticks > 0 && rc.ticks_guide / rc.ticks >= 0.5;
      return { fc_pic: Math.round(rc.fc_pic), t20: rc.t20, t_ref: rc.t_ref, t_rm: rc.t_rm, mode: guide ? 'guidée' : 'normale' };
    }

    toutes_recups() {
      const liste = this.recups.map(r => this._resume_recup(r));
      if (this.rc_etat === 'recup' && this.rc) liste.push(this._resume_recup(this.rc));
      return liste;
    }

    // ---- phase d'installation avant le calibrage ----
    passer_installation() {
      if ((this.install_etat === null || this.install_etat === 'actif') && this.ref === null) this.install_etat = 'passe';
    }

    _suivre_install(now) {
      if (this.ref !== null || this.install_etat === 'fini' || this.install_etat === 'passe') return;
      if (this.install_etat === null) {
        if (this.install_dur <= 0) { this.install_etat = 'passe'; return; }
        if (this.hr_aff === null) return;
        this.install_etat = 'actif'; this.install_debut = now;
      }
      if (this.hr_aff !== null) this.install_buf.push(this.hr_aff);
      if (this.install_buf.length >= 5) {
        this.install_blocs = last(this.install_blocs.concat([mean(this.install_buf)]), 3);
        this.install_buf = [];
      }
      const ecoule = now - this.install_debut;
      const stable = this.install_blocs.length === 3 &&
        Math.max(...this.install_blocs) - Math.min(...this.install_blocs) <= Etat.SEUIL_INSTALL;
      if (ecoule >= this.install_dur && stable) this.install_etat = 'fini';
      else if (ecoule >= this.install_dur + Etat.MAX_ATTENTE) {
        this.install_etat = 'fini';
        this.install_avert = "la fréquence cardiaque ne s'était pas stabilisée avant le calibrage";
      }
    }

    // ---- fiabilité de la référence ----
    _raisons_calibrage() {
      const raisons = [];
      if (this.exercice) raisons.push("l'exercice respiratoire était activé");
      const hm = this.calib_hrs;
      if (hm.length >= 20 && (Math.max(...hm) - Math.min(...hm) > Etat.SEUIL_FC_ECART ||
          Math.abs(median(last(hm, 8)) - median(hm.slice(0, 8))) > Etat.SEUIL_FC_DERIVE))
        raisons.push('la fréquence cardiaque a beaucoup varié (mouvement, parole ou effort)');
      const rm = this.calib_vals;
      if (rm.length >= 10 && percentile(rm, 90) > Etat.SEUIL_RM_RATIO * Math.max(1e-6, percentile(rm, 10)))
        raisons.push("le RMSSD n'était pas stable");
      return raisons;
    }

    _fenetre_stable() {
      const n = this.calib_vals.length, w = 30;
      if (n <= w) return Array.from({ length: n }, (_, i) => i);
      const hm = this.calib_hrs.slice(0, n);
      let best = Infinity, deb = 0;
      for (let i = 0; i <= n - w; i++) { const s = std(hm.slice(i, i + w)); if (s < best) { best = s; deb = i; } }
      return Array.from({ length: w }, (_, i) => deb + i);
    }

    _finaliser_calibrage() {
      const raisons = this._raisons_calibrage();
      if (raisons.length && this.calib_ext < Etat.MAX_PROLONG) {
        this.calib_ext += 1; this.calib_cible += Etat.PAS_PROLONG;
        this.calib_msg = 'Calibrage prolongé : ' + raisons[0] + '. Restez immobile, respirez normalement.';
        return;
      }
      const idx = this._fenetre_stable();
      const pick = L => idx.filter(i => i < L.length).map(i => L[i]);
      this.ref = median(pick(this.calib_vals));
      let amps = pick(this.calib_amps).filter(a => !Number.isNaN(a));
      if (!amps.length) amps = this.calib_amps.filter(a => !Number.isNaN(a));
      const hrs = pick(this.calib_hrs);
      this.ref_amp = amps.length ? median(amps) : null;
      this.ref_hr = hrs.length ? median(hrs) : null;
      const avert = [];
      if (this.ref > Etat.RM_TRES_ELEVE) avert.push('RMSSD de référence très élevé (' + Math.round(this.ref) + ' ms)');
      if (this.install_avert) avert.push(this.install_avert);
      this.ref_fiable = raisons.length === 0;
      this.ref_raisons = raisons.concat(avert);
      this.calib_msg = null;
    }

    // ---- carte « Cohérence » ----
    _etat_coherence() {
      if (this.coh_aff === null || this.resp_aff === null) { this.coh_raw = []; this.coh_niv = 0; return; }
      const cible = this.exercice ? this.cyc_guide : 6.0, ecart = Math.abs(this.resp_aff - cible);
      let x;
      if (this.coh_aff >= 0.5 && ecart <= 1.5) x = 2;
      else if (this.coh_aff >= 0.3 && ecart <= 2.5) x = 1;
      else x = 0;
      this.coh_raw = last(this.coh_raw.concat([x]), 15);
      const r = this.coh_raw;
      if (r.length >= 15 && Math.min(...r) > this.coh_niv) this.coh_niv = Math.min(...r);
      else if (r.length >= 8 && Math.max(...last(r, 8)) < this.coh_niv) this.coh_niv = Math.max(...last(r, 8));
    }

    _courbe(duree = 360) {
      const t = this.t.slice(this.debut_segment), rr = this.rr.slice(this.debut_segment);
      if (rr.length < 10) return null;
      const fin = t[t.length - 1];
      let i = t.findIndex(x => x >= fin - duree);
      if (i < 0) i = 0;
      const tt = t.slice(i); let r = rr.slice(i);
      if (r.length < 10) return null;
      const n = r.length, pad = [r[0], r[0]].concat(r, [r[n - 1], r[n - 1]]);
      r = r.map((_, k) => median(pad.slice(k, k + 5)));
      const hr = r.map(v => 60000 / v);
      const grille = [];
      for (let k = 0; tt[0] + k * 0.5 < fin; k++) grille.push(tt[0] + k * 0.5);
      const y0 = grille.map(g => interp(g, tt, hr));
      const m = y0.length;
      const y = y0.map((_, k) => (y0[Math.max(0, k - 1)] + y0[k] + y0[Math.min(m - 1, k + 1)]) / 3);
      return { t: grille.map(g => Math.round((g - fin) * 10) / 10), hr: y.map(v => Math.round(v * 10) / 10) };
    }

    // ---- mise à jour périodique (toutes les 2 s) ----
    mettre_a_jour() {
      const now = this.horloge();
      const seg = this.segment_fenetre();
      const rm = seg ? Math.sqrt(mean(seg.slice(1).map((v, i) => (v - seg[i]) * (v - seg[i])))) : null;
      const osc = seg ? analyseOscillation(seg) : null;
      const hm = seg ? 60000 / mean(seg) : null;
      this.hr_aff = (this.dernier_paquet && now - this.dernier_paquet < 6) ? this.hr : null;
      this._suivre_install(now);
      if (rm === null) {
        this.rm_recent = []; this.rm_aff = null;
        this.amp_recent = []; this.amp_aff = null; this.coh_aff = null; this.resp_aff = null;
        this.hm_recent = []; this.hm_aff = null;
        this.flags = { M: [], S: [], F: [] };
        this.coh_raw = []; this.coh_niv = 0;
      } else {
        this.hm_recent = last(this.hm_recent.concat([hm]), 3); this.hm_aff = mean(this.hm_recent);
        this.rm_recent = last(this.rm_recent.concat([rm]), 3); this.rm_aff = mean(this.rm_recent);
        if (osc) {
          this.amp_recent = last(this.amp_recent.concat([osc.amp]), 3); this.amp_aff = mean(this.amp_recent);
          this.coh_aff = osc.coh; this.resp_aff = osc.resp;
        }
        if (this.ref === null && (this.install_etat === 'fini' || this.install_etat === 'passe')) {
          if (this.calib_debut === null) this.calib_debut = now;
          this.calib_vals.push(rm);
          this.calib_amps.push(osc ? osc.amp : NaN);
          this.calib_hrs.push(hm);
          if (now - this.calib_debut >= this.calib_cible) this._finaliser_calibrage();
        }
        if (this.ref !== null) {
          const c = this._criteres();
          ['M', 'S', 'F'].forEach((k, j) => { if (c[j] !== null) this.flags[k] = last(this.flags[k].concat([c[j]]), 8); });
        }
      }
      this._etat_coherence();
      this._suivre_recup(Math.round((now - this.t0) * 10) / 10);
      this.hist.push([Math.round((now - this.t0) * 10) / 10, this.rm_aff, this.hr_aff, this.amp_aff, this.coh_aff, this._verdict()[1]]);
    }

    instantane() {
      const now = this.horloge();
      const rm = this.rm_aff, ref = this.ref, hr = this.hr_aff;
      let restant = null, ratio = null, etat;
      if (rm === null) etat = 'attente';
      else if (ref === null) { etat = 'calibrage'; restant = Math.max(0, this.calib_cible - (now - (this.calib_debut || now))); }
      else { ratio = rm / ref; etat = ratio >= 1.20 ? 'calme' : (ratio >= 0.85 ? 'stable' : 'active'); }
      const ratio_amp = (this.amp_aff !== null && this.ref_amp) ? this.amp_aff / this.ref_amp : null;
      const [stables, niveau] = this._verdict();
      const tmax = now - this.t0;
      const hist = this.hist.filter(h => h[0] >= tmax - 305);
      const profil = this.profil;
      const norme = profil ? normeRmssd(profil.age, profil.sexe) : null;
      const ins = this.install_etat === 'actif';
      return {
        profil, norme, verdict: { niveau, criteres: stables }, statut: this.statut, connecte: this.connecte, hr,
        rmssd: rm, ref, ratio, etat, amp: this.amp_aff, ref_amp: this.ref_amp, ratio_amp,
        resp: this.resp_aff, coherence: this.coh_aff, hr_moy: this.hm_aff, ref_hr: this.ref_hr,
        coh_niv: this.coh_aff !== null ? this.coh_niv : null, cyc: this.cyc_guide, courbe: this._courbe(),
        install: { etat: this.ref === null ? this.install_etat : null,
                   restant: ins ? Math.max(0, this.install_dur - (now - this.install_debut)) : null,
                   stable: this.install_blocs.length === 3 &&
                           Math.max(...this.install_blocs) - Math.min(...this.install_blocs) <= Etat.SEUIL_INSTALL },
        ref_note: this.ref_note, ref_fiable: this.ref_fiable, ref_raisons: this.ref_raisons.slice(), calib_msg: this.calib_msg,
        recup: { etat: this.rc_etat,
                 en_cours: (this.rc_etat === 'effort' || this.rc_etat === 'recup') ? this._resume_recup(this.rc) : null,
                 ecoule: (this.rc && this.rc_etat === 'recup') ? Math.round(tmax - this.rc.t_pic) : null,
                 liste: this.recups.slice(-3).map(r => this._resume_recup(r)) },
        calib_restant: restant, duree: Math.round(tmax * 10) / 10, hist,
      };
    }
  }
  Etat.SEUIL_EFFORT = 25; Etat.GAIN_FC = 20; Etat.MARGE_REF = 10;
  Etat.SEUIL_INSTALL = 5.0; Etat.MAX_ATTENTE = 180.0;
  Etat.SEUIL_FC_ECART = 12.0; Etat.SEUIL_FC_DERIVE = 10.0; Etat.SEUIL_RM_RATIO = 1.8;
  Etat.MAX_PROLONG = 2; Etat.PAS_PROLONG = 30; Etat.RM_TRES_ELEVE = 80.0;

  // ------------------------------------------------------------------ export CSV (mêmes formats que le programme PC)
  const fr = (x, d = 1) => x === null || x === undefined || Number.isNaN(x) ? '' : x.toFixed(d).replace('.', ',');
  const medv = L => { const v = L.filter(x => x !== null && x !== undefined); return v.length ? median(v) : null; };
  const pad2 = n => String(n).padStart(2, '0');
  function exporterSeance(etat, date = new Date()) {
    const profil = etat.profil;
    const qui = (profil.nom.trim().split('').filter(c => /[\p{L}\p{N} \-_]/u.test(c)).join('').slice(0, 30).trim().replace(/ /g, '_')) || 'personne';
    const stamp = date.getFullYear() + pad2(date.getMonth() + 1) + pad2(date.getDate()) + '_' + pad2(date.getHours()) + pad2(date.getMinutes());
    const hist = etat.hist;
    const rrTxt = etat.rr.map(v => v.toFixed(1)).join('\n');
    let hTxt = 'temps_s;rmssd_ms;fc_bpm;oscillation_bpm;synchro_pct;niveau\n';
    for (const [t, r, h, am, co, niv] of hist)
      hTxt += t + ';' + (r === null ? '' : (Math.round(r * 10) / 10)) + ';' + (h === null ? '' : h) + ';' +
              (am === null ? '' : (Math.round(am * 10) / 10)) + ';' + (co === null ? '' : Math.round(co * 100)) + ';' + niv + '\n';
    const jugees = hist.map(h => h[5]).filter(n => ['non', 'progres', 'probable', 'net'].includes(n));
    const pct = cible => jugees.length ? 100 * jugees.filter(n => cible.includes(n)).length / jugees.length : null;
    const fcs = hist.map(h => h[2]).filter(x => x !== null);
    const co = medv(hist.map(h => h[4]));
    const rcs = etat.toutes_recups(), d = rcs.length ? rcs[rcs.length - 1] : null;
    const ligne = [date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()) + ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes()),
      profil.nom, String(profil.age), { femme: 'F', homme: 'H' }[profil.sexe] || '',
      fr(hist.length ? hist[hist.length - 1][0] / 60 : null), fr(fcs.length ? mean(fcs) : null, 0),
      fr(medv(hist.map(h => h[1]))), fr(medv(hist.map(h => h[3]))), fr(co === null ? null : 100 * co, 0),
      fr(pct(['net']), 0), fr(pct(['net', 'probable']), 0),
      String(rcs.length), d ? d.mode : '', d ? String(d.fc_pic) : '', d ? fr(d.t20, 0) : '', d ? fr(d.t_ref, 0) : '', d ? fr(d.t_rm, 0) : '',
      etat.ref_fiable ? 'oui' : (etat.ref_fiable === false ? 'non' : '')].join(';');
    return { qui, stamp, rrTxt, hTxt, ligne };
  }
  const ENTETE_SEANCES = 'date;prenom;age;sexe;duree_min;fc_moy_bpm;rmssd_median_ms;oscillation_mediane_bpm;synchro_mediane_pct;' +
    'pct_temps_apaisement_net;pct_temps_apaisement_net_ou_probable;nb_recuperations;derniere_recup_mode;derniere_recup_fc_pic;' +
    'derniere_recup_perte20bpm_s;derniere_recup_retour_fc_s;derniere_recup_retour_rmssd_s;reference_fiable';

  const API = { Etat, corrigerArtefacts, indicateursSegment, analyseOscillation, splineCubique, normeRmssd, lirePaquetFC, exporterSeance, ENTETE_SEANCES };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.VFC = API;
})(typeof self !== 'undefined' ? self : this);
