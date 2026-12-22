/* Vue praticien de la séance : les graphes de la page Cohérence cardiaque (copiés de index.html). */
'use strict';
const VueCoherence = (() => {
/* ---------- graphes ---------- */
function tracer(cv,pts,couleur,ref,zeroBase,bornes,bande){
  const dpr=window.devicePixelRatio||1, W=cv.clientWidth, H=cv.clientHeight;
  cv.width=W*dpr; cv.height=H*dpr;
  const c=cv.getContext('2d'); c.scale(dpr,dpr); c.clearRect(0,0,W,H);
  const g={l:42,r:8,t:8,b:22};
  c.font='12px system-ui,sans-serif'; c.fillStyle='#98a2b0'; c.strokeStyle='#2a323d';
  if(pts.length<2){c.fillText('en attente de données…',g.l+10,H/2);return;}
  const tmax=pts[pts.length-1][0], span=Math.max(60,Math.min(300,tmax)), tmin=tmax-span;
  let vals=pts.map(p=>p[1]); if(ref)vals.push(ref); if(bande)vals.push(bande.bas,bande.haut);
  let vmin=Math.min(...vals), vmax=Math.max(...vals), m=(vmax-vmin)*0.2||2;
  vmin-=m; vmax+=m; if(zeroBase)vmin=Math.max(0,vmin); if(bornes){vmin=bornes[0];vmax=bornes[1];}
  const X=t=>g.l+(t-tmin)/span*(W-g.l-g.r), Y=v=>H-g.b-(v-vmin)/(vmax-vmin)*(H-g.t-g.b);
  for(let i=0;i<=4;i++){const v=vmin+(vmax-vmin)*i/4,y=Y(v);
    c.beginPath();c.moveTo(g.l,y);c.lineTo(W-g.r,y);c.stroke();c.fillText(Math.round(v),4,y+4);}
  c.fillText('il y a '+Math.round(span)+' s',g.l,H-5); c.fillText('maintenant',W-g.r-62,H-5);
  if(bande){const y1=Y(bande.haut),y2=Y(bande.bas); c.fillStyle='rgba(120,120,120,0.14)';
    c.fillRect(g.l,y1,W-g.l-g.r,y2-y1); c.fillStyle='#98a2b0'; c.fillText('habituel pour l\'âge',g.l+6,y1+14);}
  if(ref){c.setLineDash([6,5]);c.strokeStyle='#98a2b0';c.beginPath();c.moveTo(g.l,Y(ref));
    c.lineTo(W-g.r,Y(ref));c.stroke();c.setLineDash([]);}
  c.strokeStyle=couleur;c.lineWidth=2.5;c.lineJoin='round';c.beginPath();
  pts.forEach((p,i)=>{const x=X(p[0]),y=Y(p[1]);i?c.lineTo(x,y):c.moveTo(x,y);});c.stroke();
}

/* ---------- carte Cohérence ---------- */
const NOM_COH=['Le cœur cherche son rythme','Le cœur commence à suivre','Le cœur suit le rythme'];
const COL_COH=['#98a2b0','#6f9fe0','#5fb89a'];
function tracerCoh(cv,cb,cyc,simple){
  const dpr=window.devicePixelRatio||1, W=cv.clientWidth, H=cv.clientHeight;
  cv.width=W*dpr; cv.height=H*dpr;
  const c=cv.getContext('2d'); c.scale(dpr,dpr); c.clearRect(0,0,W,H);
  const g={l:simple?10:42,r:10,t:simple?14:26,b:simple?8:22}, SPAN=360;
  c.font='12px system-ui,sans-serif'; c.fillStyle='#98a2b0'; c.strokeStyle='#2a323d';
  if(!cb||cb.t.length<4){c.fillText('en attente de données…',g.l+10,H/2);return;}
  const hr=cb.hr, t=cb.t;
  let lo=Math.min(...hr), hi=Math.max(...hr);
  if(hi-lo<20){const m=(20-(hi-lo))/2; lo-=m; hi+=m;}          // pas de zoom excessif sur du bruit
  lo=Math.floor((lo-2)/5)*5; hi=Math.ceil((hi+2)/5)*5;
  const X=s=>g.l+(s+SPAN)/SPAN*(W-g.l-g.r), Y=v=>H-g.b-(v-lo)/(hi-lo)*(H-g.t-g.b);
  if(!simple){for(let v=lo;v<=hi;v+=5){const y=Y(v);c.beginPath();c.moveTo(g.l,y);c.lineTo(W-g.r,y);c.stroke();c.fillText(v,6,y+4);}
    c.fillText('il y a 6 min',g.l,H-5); c.fillText('maintenant',W-g.r-62,H-5);}
  // repères du rythme du guide (dernière minute) : une vague attendue par cycle
  const T=60/Math.max(3,cyc||6);
  c.save(); c.setLineDash([3,4]); c.strokeStyle='#3a4350';
  for(let k=0;k*T<=60;k++){const x=X(-k*T); c.beginPath(); c.moveTo(x,g.t-6); c.lineTo(x,H-g.b); c.stroke();}
  c.restore();
  if(!simple){c.fillStyle='#98a2b0'; c.textAlign='right';
    c.fillText('pointillés : 1 cycle = '+T.toFixed(0)+' s',W-g.r,g.t-10); c.textAlign='left';}
  // courbe
  c.strokeStyle='#c2410c'; c.lineWidth=simple?3.5:2.5; c.lineJoin='round'; c.beginPath();
  hr.forEach((v,i)=>{const x=X(t[i]),y=Y(v); i?c.lineTo(x,y):c.moveTo(x,y);}); c.stroke();
  // amplitude de la dernière vague (30 dernières secondes)
  let i0=t.findIndex(s=>s>=-30); if(i0<0)i0=0;
  if(t.length-i0>=20){
    let imin=i0,imax=i0; for(let i=i0;i<t.length;i++){if(hr[i]<hr[imin])imin=i; if(hr[i]>hr[imax])imax=i;}
    const amp=hr[imax]-hr[imin];
    if(amp>=3){
      const x=X(t[imin])-14, y1=Y(hr[imax]), y2=Y(hr[imin]);
      c.strokeStyle='#c3cad4'; c.fillStyle='#c3cad4'; c.lineWidth=1.5;
      c.beginPath(); c.moveTo(x,y1); c.lineTo(x,y2); c.stroke();
      [[y1,1],[y2,-1]].forEach(([y,d])=>{c.beginPath(); c.moveTo(x,y); c.lineTo(x-4,y+6*d); c.lineTo(x+4,y+6*d); c.closePath(); c.fill();});
      if(!simple){c.font='13px system-ui,sans-serif'; c.fillStyle='#c3cad4';
        c.fillText('↕ amplitude de la dernière vague : '+amp.toFixed(0)+' bpm',g.l+8,g.t+14);}
    }
  }
}
const NIVEAUX = { net: 'Apaisement net', probable: 'Apaisement probable', progres: 'En progression', non: 'Pas encore apaisé', attente: 'En attente…', calibrage: 'Calibrage de la référence…' };
function afficher(d, exercice) {
  const el = id => document.getElementById(id), niv = d.verdict.niveau;
  el('cBan').className = niv; el('cTitre').textContent = NIVEAUX[niv];
  const L = { M: exercice ? 'Oscillation de la FC ≥ 130 % de la référence' : 'RMSSD ≥ 120 % de la référence', S: 'Synchronisation avec la respiration ≥ 50 %', F: 'FC moyenne ≥ 2 bpm sous la référence' };
  el('cCrit').textContent = ''; Object.keys(L).forEach(k => { const x = d.verdict.criteres[k], l = document.createElement('div'); l.textContent = (x === true ? '✓ ' : x === false ? '○ ' : '– ') + L[k]; el('cCrit').appendChild(l); });
  const n = d.coh_niv, lab = el('cohLabel');
  lab.textContent = n == null ? 'Mesure en cours…' : NOM_COH[n]; lab.style.color = COL_COH[n == null ? 0 : n];
  el('cohNum').textContent = d.amp != null && d.coherence != null && d.resp != null ? 'Oscillation ' + d.amp.toFixed(0) + ' bpm · synchronisation ' + Math.round(d.coherence * 100) + ' % · cœur à ' + d.resp.toFixed(1) + ' cycles/min' + (exercice ? ' (guide : ' + (d.cyc || 6).toFixed(1) + ')' : '') : '';
  const det = [];
  if (d.rmssd != null) det.push('RMSSD ' + d.rmssd.toFixed(0) + ' ms' + (d.ratio != null ? ' (' + Math.round(d.ratio * 100) + ' % de la référence)' : ''));
  if (d.hr != null) det.push('FC ' + Math.round(d.hr) + ' bpm');
  el('cDetail').textContent = det.join(' · ');
  tracerCoh(el('gC'), d.courbe, d.cyc, false);
  const col = (i, k) => d.hist.filter(h => h[i] != null).map(h => [h[0], h[i] * k]);
  tracer(el('gA'), col(3, 1), '#a78bfa', d.ref_amp, true);
  tracer(el('gS'), col(4, 100), '#3fb3cf', null, false, [0, 100]);
  tracer(el('gR'), col(1, 1), '#5fb89a', d.ref, true);
  tracer(el('gF'), col(2, 1), '#c2410c', null, false);
}
return { afficher };
})();
