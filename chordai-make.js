// ============================================================
// CHORD AI → KARAOKE (a ChordAIProba.html "Karaoke készítése" füle)
// (Ezt a fájlt nem kell szerkeszteni.)
//
// A Chord AI két exportjából készít karaoke dalt:
//   - MIDI: a felvétel kísérete hangjegyekben, a felvétel időzítésével (szöveg nincs benne)
//   - .txt / .chordpro: a szöveg, benne az akkordok helyével
// A MIDI-ből kiolvassuk, mikor melyik akkord szól; a szöveg akkordjait sorban ehhez illesztjük,
// így minden akkordos szó kap egy pontos időt. A többi szó ideje becsült (a szomszédokból),
// ezért a dal [highlight:line] jelölést kap: lejátszáskor soronként sárgul, nem szótagonként.
// Mentés: Karaoke/960-ChordAI/ mappába, a karaoke-songs.js-be "chordai: true" jelöléssel.
// ============================================================
const MK_FOLDER = 'Karaoke/960-ChordAI';
const MK_FROM = 96001, MK_TO = 96999;
let MID = null, MIDNAME = '', MK = null, OVR = {}, OVRN = -1;

// ---------- MIDI beolvasása (hangok kezdete másodpercben, tempóváltással együtt) ----------
function mkParseMidi(buf){
  const d = new DataView(buf); let p = 0;
  const str = n => { let s = ''; for(let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); p += n; return s; };
  const u32 = () => { const v = d.getUint32(p); p += 4; return v; }, u16 = () => { const v = d.getUint16(p); p += 2; return v; };
  if(str(4) !== 'MThd') throw new Error('Ez nem MIDI fájl.');
  const hl = u32(); u16(); const nt = u16(), div = u16(); p += hl - 6;
  if(div & 0x8000) throw new Error('Ez a MIDI időkódos (SMPTE) — nem támogatott.');
  const ev = [], tempos = [];
  for(let k = 0; k < nt && p < d.byteLength; k++){
    if(str(4) !== 'MTrk'){ break; }
    const len = u32(), end = p + len; let tick = 0, run = 0;
    const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = (v << 7) | (b & 0x7f); } while(b & 0x80); return v; };
    while(p < end){
      tick += vlq();
      let st = d.getUint8(p);
      if(st < 0x80) st = run; else { p++; if(st < 0xf0) run = st; }
      if(st === 0xff){ const ty = d.getUint8(p++), l = vlq();
        if(ty === 0x51 && l === 3) tempos.push({ tick, us: (d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2) });
        p += l; }
      else if(st === 0xf0 || st === 0xf7){ p += vlq(); }
      else { const hi = st & 0xf0, a = d.getUint8(p++), b = (hi === 0xc0 || hi === 0xd0) ? 0 : d.getUint8(p++);
        if(hi === 0x90 && b > 0 && (st & 0x0f) !== 9) ev.push({ tick, n: a }); }   // 10. csatorna (dob) nem kell
    }
    p = end;
  }
  tempos.sort((a, b) => a.tick - b.tick);
  if(!tempos.length || tempos[0].tick > 0) tempos.unshift({ tick: 0, us: 500000 });
  let acc = 0; tempos.forEach((x, i) => { if(i) acc += (x.tick - tempos[i - 1].tick) * tempos[i - 1].us / div / 1e6; x.sec = acc; });
  const sec = tick => { let s = tempos[0]; for(const x of tempos){ if(x.tick <= tick) s = x; else break; } return s.sec + (tick - s.tick) * s.us / div / 1e6; };
  return ev.map(e => ({ t: sec(e.tick), n: e.n })).sort((a, b) => a.t - b.t);
}

// ---------- akkordok a MIDI hangjaiból: ütésenként a legjobban illő dúr / moll / 7-es akkord ----------
function mkMidiChords(notes, beat){
  const T = [];
  for(let r = 0; r < 12; r++) for(const [q, iv] of [['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]]])
    T.push({ r, q, set: new Set(iv.map(i => (r + i) % 12)) });
  const end = notes.length ? notes[notes.length - 1].t + 0.01 : 0, out = [];
  let k = 0;
  for(let x = 0; x < end; x += beat){
    const h = new Array(12).fill(0); let any = false;
    while(k < notes.length && notes[k].t < x) k++;
    for(let j = k; j < notes.length && notes[j].t < x + beat; j++){ h[notes[j].n % 12] += 1 + (notes[j].n < 48 ? 2 : 0); any = true; }   // a basszus többet ér
    if(!any) continue;
    const tot = h.reduce((a, b) => a + b, 0);
    let best = null, bs = -1e9;
    for(const c of T){
      let inS = 0; for(const pc of c.set) inS += h[pc];
      const sc = inS - 0.6 * (tot - inS) - (c.set.size === 4 ? 0.1 * tot : 0);
      if(sc > bs){ bs = sc; best = c; }
    }
    const last = out[out.length - 1];
    if(!last || last.r !== best.r || (last.q === 'm') !== (best.q === 'm')) out.push({ t: x, r: best.r, minor: best.q === 'm', q: best.q, set: best.set });
  }
  // pontosítás: a váltás ott van, ahol az új akkord első hangja (lehetőleg az alaphangja) megszólal
  // (az ütésnyi ablak eleje helyett), legfeljebb fél ütéssel korábban / később
  out.forEach((c, i) => {
    const lo = Math.max(i ? out[i - 1].t + 0.05 : 0, c.t - beat * 0.5), hi = c.t + beat * 0.5;
    let root = null, any = null;
    for(const nt of notes){ if(nt.t < lo) continue; if(nt.t > hi) break;
      if(root === null && nt.n % 12 === c.r) root = nt.t;
      if(any === null && c.set.has(nt.n % 12)) any = nt.t; }
    const t = root !== null ? root : any; if(t !== null) c.t = t;
  });
  return out;
}

// ---------- a szöveg akkordjainak illesztése a MIDI akkordváltásaihoz ----------
function mkAlign(tc, mc){
  // tc: a szöveg akkordjai ({r, minor}); mc: MIDI váltások ({t, r, minor}); minden eltolást (0–11) kipróbál
  let best = null;
  for(let s = 0; s < 12; s++){
    const n = tc.length, m = mc.length;
    const S = Array.from({ length: n + 1 }, () => new Float32Array(m + 1)), P = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
    for(let i = 1; i <= n; i++){ S[i][0] = -i; P[i][0] = 1; }
    for(let j = 1; j <= m; j++){ S[0][j] = -0.4 * j; P[0][j] = 2; }
    const sc = (a, b) => (a.r + s) % 12 === b.r ? (a.minor === b.minor ? 2 : 0.5) : -2;
    for(let i = 1; i <= n; i++) for(let j = 1; j <= m; j++){
      const dg = S[i - 1][j - 1] + sc(tc[i - 1], mc[j - 1]), up = S[i - 1][j] - 1, lf = S[i][j - 1] - 0.4;
      if(dg >= up && dg >= lf){ S[i][j] = dg; P[i][j] = 0; } else if(up >= lf){ S[i][j] = up; P[i][j] = 1; } else { S[i][j] = lf; P[i][j] = 2; }
    }
    if(best && S[n][m] <= best.score) continue;
    const t = new Array(n).fill(null); let i = n, j = m, hit = 0;
    while(i > 0 && j > 0){
      const p = P[i][j];
      if(p === 0){ if((tc[i - 1].r + s) % 12 === mc[j - 1].r){ t[i - 1] = mc[j - 1].t; hit++; } i--; j--; }
      else if(p === 1) i--; else j--;
    }
    best = { score: S[n][m], shift: s, t, hit };
  }
  return best;
}

const mkSyl = w => Math.max(1, (w.toLowerCase().match(/[aáeéiíoóöőuúüű]/g) || []).length);   // magyarban minden magánhangzó egy szótag

// ---------- a karaoke elkészítése ----------
function mkBuild(){
  MK = null;
  if(!AI || !AI.lines.length || !MID || !MID.length) return;
  const tempo0 = parseFloat(AI.meta.tempo) > 0 ? parseFloat(AI.meta.tempo) : 100;
  const mc = mkMidiChords(MID, 60 / tempo0);
  // a szöveg akkordjai sorban (az egymás után ismétlődő ugyanazon akkord csak egyszer számít)
  const occ = [];
  AI.lines.forEach((L, li) => L.forEach((g, gi) => { if(g.c && g.c !== 'N.C.'){ const p = hnParse(g.c); if(p) occ.push({ li, gi, c: g.c, r: p.r, minor: hnMinorQ(p.q) }); } }));
  const grp = []; occ.forEach(o => { const l = grp[grp.length - 1]; if(l && l.r === o.r && l.minor === o.minor) o.g = l; else { grp.push(o); o.g = o; } });
  const al = mkAlign(grp, mc);
  grp.forEach((g, i) => g.t = al.t[i]);
  // a nem illeszthető akkordok ideje: a szomszédok között egyenletesen
  const idx = grp.map((g, i) => g.t !== null ? i : -1).filter(i => i >= 0);
  if(!idx.length){ MK = { err: 'A MIDI és a szöveg akkordjai nem illeszthetők össze — biztosan ugyanannak a dalnak a két fájlja?' }; return; }
  const step = idx.length > 1 ? (grp[idx[idx.length - 1]].t - grp[idx[0]].t) / (idx[idx.length - 1] - idx[0]) : 60 / tempo0 * 4;
  grp.forEach((g, i) => {
    if(g.t !== null) return;
    const a = [...idx].reverse().find(k => k < i), b = idx.find(k => k > i);
    g.t = a === undefined ? grp[b].t - (b - i) * step : b === undefined ? grp[a].t + (i - a) * step : grp[a].t + (grp[b].t - grp[a].t) * (i - a) / (b - a);
    g.est = true;
  });
  // ismétlődő akkord a szövegben (pl. sor végén és a következő sor elején ugyanaz): az első idejét kapja, de pontatlan
  occ.forEach(o => { if(o.g !== o){ o.t = null; } else o.t = o.g.t; });

  // ---------- szavak és idejük ----------
  const W = [];
  AI.lines.forEach((L, li) => {
    let cur = null, pend = null;
    L.forEach((g, gi) => {
      const o = occ.find(x => x.li === li && x.gi === gi);
      if(g.s === '') return;                                   // csupasz akkord (sor végén) — nem szóhoz tartozik
      let first = true;
      g.s.split(/(\s+)/).forEach(part => {
        if(!part) return;
        if(/^\s+$/.test(part)){ if(cur) cur.txt += part; cur = null; return; }
        const atStart = !cur;
        if(!cur){ cur = { txt: '', li, anchor: null }; W.push(cur); }
        cur.txt += part;
        if(first && o && o.t !== null && atStart && cur.anchor === null) cur.anchor = o.t;
        first = false;
      });
    });
  });
  W.forEach(w => { w.syl = mkSyl(w.txt); w.t = w.anchor; });
  // szótagnyi idő: az egy sorban lévő akkordos szavak közötti időből
  const rates = [];
  for(let i = 0; i + 1 < W.length; i++){
    if(W[i].anchor === null) continue;
    let j = i + 1, n = W[i].syl; while(j < W.length && W[j].anchor === null && W[j].li === W[i].li){ n += W[j].syl; j++; }
    if(j < W.length && W[j].li === W[i].li && W[j].anchor !== null && W[j].anchor > W[i].anchor) rates.push((W[j].anchor - W[i].anchor) / n);
  }
  rates.sort((a, b) => a - b);
  const d = Math.min(0.7, Math.max(0.2, rates.length ? rates[rates.length >> 1] : 30 / tempo0));
  const byLine = new Map(); W.forEach((w, i) => { if(!byLine.has(w.li)) byLine.set(w.li, []); byLine.get(w.li).push(i); });
  const lines = [...byLine.keys()];
  // 1. sorokon belül: akkordos szavak között egyenletesen, előtte / utána szótagonként d
  const nw = i => norm(W[i].txt);
  lines.forEach(li => {
    const ix = byLine.get(li), an = ix.filter(i => W[i].anchor !== null);
    if(!an.length) return;
    const k0 = ix.indexOf(an[0]);
    if(k0 > 0){
      // ismétlődő sor (pl. refrén): ha egy másik sor ugyanígy kezdődik, és ott az első szónak is van pontos ideje,
      // onnan vesszük át, mennyivel előzi meg a sor eleje az első akkordos szót
      let off = null;
      for(const l2 of lines){ const j = byLine.get(l2); if(l2 === li || j.length <= k0) continue;
        if(W[j[0]].anchor === null || W[j[k0]].anchor === null) continue;
        let same = true; for(let k = 0; k <= k0; k++) if(nw(j[k]) !== nw(ix[k])){ same = false; break; }
        if(same){ off = W[j[k0]].anchor - W[j[0]].anchor; break; } }
      if(off !== null && off > 0){
        const st = W[an[0]].t - off, step = off / ix.slice(0, k0).reduce((a, i) => a + W[i].syl, 0);
        let t = st; for(let k = 0; k < k0; k++){ W[ix[k]].t = t; t += W[ix[k]].syl * step; }
        W[ix[0]].repeat = true;
      }else for(let k = k0 - 1; k >= 0; k--){ const i = ix[k]; W[i].t = W[ix[k + 1]].t - W[i].syl * d; }
    }
    for(let a = 0; a + 1 < an.length; a++){
      const A = an[a], B = an[a + 1], tot = ix.slice(ix.indexOf(A), ix.indexOf(B)).reduce((s, i) => s + W[i].syl, 0);
      let acc = 0; for(let k = ix.indexOf(A) + 1; k < ix.indexOf(B); k++){ acc += W[ix[k - 1]].syl; W[ix[k]].t = W[A].t + (W[B].t - W[A].t) * acc / tot; }
    }
    for(let k = ix.indexOf(an[an.length - 1]) + 1; k < ix.length; k++){ const i = ix[k]; W[i].t = W[ix[k - 1]].t + W[ix[k - 1]].syl * d; }
  });
  // 2. akkord nélküli sorok: az előző sor vége és a következő sor eleje között
  lines.forEach((li, n) => {
    const ix = byLine.get(li); if(W[ix[0]].t !== null) return;
    const prev = n ? byLine.get(lines[n - 1]) : null, nextL = lines.slice(n + 1).find(l => W[byLine.get(l)[0]].t !== null);
    const from = prev ? W[prev[prev.length - 1]].t + W[prev[prev.length - 1]].syl * d + d : 0;
    const to = nextL !== undefined ? W[byLine.get(nextL)[0]].t - d : from + ix.reduce((s, i) => s + W[i].syl, 0) * d + 1;
    const need = ix.reduce((s, i) => s + W[i].syl, 0) * d, st = Math.max(from, Math.min(to - need, from + (to - from - need) / 2));
    let t = st; ix.forEach(i => { W[i].t = t; t += W[i].syl * d; });
  });
  // 3. kézi sor-idők (eltolja a sor szavait)
  if(OVRN !== lines.length){ OVR = {}; OVRN = lines.length; }
  lines.forEach((li, n) => { if(OVR[n] === undefined) return; const ix = byLine.get(li), dt = OVR[n] - W[ix[0]].t; ix.forEach(i => W[i].t += dt); });
  // 4. sorrend biztosítása (minden szó legalább 0,1 mp-cel az előző után)
  for(let i = 1; i < W.length; i++) if(W[i].t < W[i - 1].t + 0.1) W[i].t = W[i - 1].t + 0.1;
  const off = Math.min(0, W[0].t); if(off < 0) W.forEach(w => w.t -= off);

  // ---------- tempó: amelyik ütésrácsra a legjobban esnek az akkordváltások ----------
  const ct = grp.filter(g => !g.est).map(g => g.t);
  let tempo = tempo0, tb = -1e9;
  for(let T = tempo0 * 0.85; T <= tempo0 * 1.15; T += 0.1){
    const b = 60 / T; let sc = 0; for(const t of ct) sc += Math.cos(2 * Math.PI * (t - ct[0]) / b);
    if(sc > tb){ tb = sc; tempo = T; }
  }
  tempo = Math.round(tempo * 10) / 10;

  // ---------- akkordok a felvétel hangnemében (a MIDI-é), angol jelöléssel ----------
  const shifted = grp.map(g => ({ t: g.t, c: g.c }));
  const key = hnDetectKey(shifted.map(x => ({ t: x.t, c: engChord(x.c, al.shift, null) })), 0);
  const chords = [];
  occ.forEach(o => { const t = o.t !== null ? o.t : null; if(t === null) return; chords.push({ t: Math.max(0, t - (off < 0 ? off : 0)), c: engChord(o.c, al.shift, key), est: !!o.g.est }); });
  chords.sort((a, b) => a.t - b.t);
  const chOut = chords.filter((c, i) => !i || c.c !== chords[i - 1].c);

  // ---------- LRC ----------
  const f = t => { const cs = Math.max(0, Math.round(t * 100)); return String(Math.floor(cs / 6000)).padStart(2, '0') + ':' + ((cs % 6000) / 100).toFixed(2).padStart(5, '0'); };
  const len = Math.max(W[W.length - 1].t + 6, MID[MID.length - 1].t + 1);
  const LL = lines.map((li, n) => ({ n, li, ix: byLine.get(li), t: W[byLine.get(li)[0]].t, exact: W[byLine.get(li)[0]].anchor !== null, rep: !!W[byLine.get(li)[0]].repeat, ovr: OVR[n] !== undefined }));
  const title = $('mkTitle').value.trim() || 'Chord AI dal', artist = $('mkArtist').value.trim();
  const lrc = ['[ti:' + title + ']', ...(artist ? ['[ar:' + artist + ']'] : []), '[length:' + f(len) + ']', '[tempo:' + tempo + ']', '[meter:' + (AI.meta.time || '4/4') + ']',
    '[highlight:line]', '[by:Chord AI (felvételből) → LRC — soronként, a szótagok ideje becsült]',
    ...LL.map(L => '[' + f(L.t) + ']' + L.ix.map(i => '<' + f(W[i].t) + '>' + W[i].txt.replace(/\s+$/, ' ')).join('').replace(/\s+$/, ''))].join('\n') + '\n';
  const chordTxt = ['[ti:' + title + ' — akkordok]', '[by:Chord AI akkordok (a felvételből)]', ...chOut.map(c => '[' + f(c.t) + ']' + c.c)].join('\n') + '\n';
  MK = { W, LL, chords: chOut, lrc, chordTxt, tempo, shift: al.shift, key, hit: al.hit, total: grp.length, mcN: mc.length, d, len };
}

// ---------- kirajzolás ----------
let mkView = null, mkT = 0, mkRun = false, mkStart = 0;
function renderMake(){
  const st = [];
  st.push(AI && AI.lines.length ? '✔ Szöveg: <b>' + esc(AI.title || fileName || '') + '</b> · ' + AI.lines.length + ' sor, ' + AI.flat.length + ' akkord' : '<span class="warn">✘ Még nincs szöveg (.txt / .chordpro)</span>');
  st.push(MID ? '✔ MIDI: ' + esc(MIDNAME) + ' · ' + MID.length + ' hang, ' + Math.round(MID[MID.length - 1].t) + ' mp' : '<span class="warn">✘ Még nincs MIDI (a Chord AI-ból exportált .mid)</span>');
  if(MK && MK.err) st.push('<span class="no">' + esc(MK.err) + '</span>');
  else if(MK){
    const pct = Math.round(MK.hit / MK.total * 100);
    st.push('Akkordok illesztése: <b class="' + (pct >= 85 ? 'ok' : pct >= 65 ? 'warn' : 'no') + '">' + MK.hit + ' / ' + MK.total + '</b> akkordváltás megtalálva a MIDI-ben (' + pct + '%)'
      + (pct < 65 ? ' — <span class="no">kevés, az időzítés pontatlan lesz</span>' : ''));
    st.push('Tempó: <b>' + MK.tempo + '</b> BPM' + (AI.meta.tempo ? ' <span class="mut">(Chord AI: ' + esc(AI.meta.tempo) + ')</span>' : '')
      + ' · hangnem (a felvételé): <b>' + hnKeyName(MK.key) + '</b>'
      + (hnNorm(MK.shift) ? ' <span class="mut">— a Chord AI szövege ' + Math.abs(hnNorm(MK.shift)) + ' félhanggal ' + (hnNorm(MK.shift) > 0 ? 'mélyebben' : 'magasabban')
        + ' írja az akkordokat (valószínűleg kapodaszter-beállítás); a felvétel hangnemébe raktam őket</span>' : ''));
    st.push('<span class="mut">' + MK.LL.filter(L => L.exact).length + ' sor kezdete pontos (akkorddal kezdődik), ' + MK.LL.filter(L => L.rep).length + ' egy ugyanígy kezdődő sorból, ' + MK.LL.filter(L => !L.exact && !L.rep).length + ' becsült.</span>');
  }
  $('mkStat').innerHTML = st.join('<br>');
  const tb = $('mkLines'); tb.innerHTML = '';
  if(MK && !MK.err){
    const fmt1 = t => (Math.round(t * 10) / 10).toFixed(1);
    MK.LL.forEach(L => {
      const tr = tb.insertRow(); tr.dataset.n = L.n;
      const td = tr.insertCell(); td.className = 'tm';
      const inp = document.createElement('input'); inp.value = fmt1(L.t); if(L.ovr) inp.className = 'ovr';
      inp.onchange = () => { const v = parseFloat(inp.value.replace(',', '.')); if(v >= 0){ OVR[L.n] = v; mkRebuild(); } };
      const b1 = document.createElement('button'); b1.textContent = '−'; b1.onclick = () => { OVR[L.n] = Math.max(0, L.t - 0.5); mkRebuild(); };
      const b2 = document.createElement('button'); b2.textContent = '+'; b2.onclick = () => { OVR[L.n] = L.t + 0.5; mkRebuild(); };
      const b3 = document.createElement('button'); b3.textContent = '▶'; b3.title = 'lejátszás innen'; b3.onclick = () => { mkSeek(Math.max(0, L.t - 2)); if(!mkRun) mkToggle(); };
      td.append(inp, ' ', b1, b2, b3);
      if(L.ovr){ const b4 = document.createElement('button'); b4.textContent = '↺'; b4.title = 'vissza a számolt időre'; b4.onclick = () => { delete OVR[L.n]; mkRebuild(); }; td.append(b4); }
      const tx = tr.insertCell();
      tx.innerHTML = L.ix.map(i => esc(MK.W[i].txt)).join('') + ' <span class="src">' + (L.ovr ? 'kézi' : L.exact ? 'akkord' : L.rep ? 'ismétlésből' : 'becsült') + '</span>';
    });
  }
  // mentés
  $('mkSaveBtn').disabled = !(MK && !MK.err) || !$('mkTitle').value.trim();
  $('mkDlBtn').disabled = !(MK && !MK.err);
  $('mkLogin').classList.toggle('hidden', !!mkToken());
  $('mkWhere').innerHTML = MK && !MK.err ? 'Ide kerül: <code>' + esc(MK_FOLDER) + '/</code>, ' + MK_FROM + '-tól számozva, „Chord AI” jelöléssel. '
    + 'A javított szöveg is mellé kerül (.chordai.txt), hogy később újra elő lehessen venni.' : '';
  mkLoadView();
}
function mkRebuild(){ mkBuild(); renderMake(); }
function mkLoadView(){
  if(!mkView) mkView = KaraokeView($('mkKv'), { next: 3 });
  if(!MK || MK.err){ mkView.clear(); return; }
  const p = parseLrc(MK.lrc);
  mkView.load(p);
  mkView.setChords(MK.chords.map(c => ({ t: c.t, c: hnChord(c.c, 0, MK.key) })));
  $('mkPos').max = MK.len; mkView.render(mkT || null);
}
function mkSeek(t){ mkT = t; mkStart = performance.now() - t * 1000; $('mkPos').value = t; if(mkView && MK) mkView.render(t); }
function mkToggle(){ mkRun = !mkRun; mkStart = performance.now() - mkT * 1000; $('mkPlay').textContent = mkRun ? '⏸ Szünet' : '▶ Lejátszás'; }
function mkTick(){
  if(mkRun && MK && mkView){
    mkT = (performance.now() - mkStart) / 1000;
    if(mkT > MK.len){ mkRun = false; $('mkPlay').textContent = '▶ Lejátszás'; }
    mkView.render(mkT); $('mkPos').value = mkT;
    $('mkTime').textContent = Math.floor(mkT / 60) + ':' + String(Math.floor(mkT % 60)).padStart(2, '0');
    const cur = MK.LL.filter(L => L.t <= mkT).pop();
    document.querySelectorAll('#mkLines tr').forEach(tr => tr.classList.toggle('cur', !!cur && +tr.dataset.n === cur.n));
  }
  requestAnimationFrame(mkTick);
}
requestAnimationFrame(mkTick);
$('mkPlay').onclick = mkToggle;
$('mkRew').onclick = () => mkSeek(0);
$('mkPos').oninput = () => mkSeek(parseFloat($('mkPos').value));

// ---------- fájlok ----------
async function mkFiles(files, fromDrop){
  // csak szöveget húztak rá, és nem a készítés fülön vagyunk: összehasonlításhoz töltjük be
  if(fromDrop && mode !== 'make' && !files.some(f => /\.(mid|midi)$/i.test(f.name))){
    const f = files.find(f => /\.(txt|chordpro|cho)$/i.test(f.name)); if(f) f.text().then(t => loadAI(t, f.name)); return;
  }
  for(const f of files){
    if(/\.(mid|midi)$/i.test(f.name)){
      try{ MID = mkParseMidi(await f.arrayBuffer()); MIDNAME = f.name; }catch(e){ alert('A MIDI-t nem sikerült beolvasni: ' + e.message); }
    }else if(/\.(txt|chordpro|cho)$/i.test(f.name)){
      const t = await f.text(); rawText = t; fileName = f.name;
      try{ const saved = localStorage.getItem('chordai:' + fileName); if(saved) rawText = saved; }catch(e){}
      AI = parseChordAI(rawText); cur = 0; OVR = {};
    }
  }
  if(AI && AI.title && !$('mkTitle').value){
    let t = AI.title.replace(/\(.*?\)/g, '').trim(), a = '';
    const i = t.indexOf(' - '); if(i > 0){ a = t.slice(0, i).trim(); t = t.slice(i + 3).trim(); }
    $('mkTitle').value = t.replace(/\s+/g, ' '); $('mkArtist').value = a.replace(/\s+/g, ' ');
  }
  mode = 'make'; setTab(); mkBuild(); render();
}
$('mkDrop').onclick = () => $('mkFile').click();
$('mkFile').onchange = e => { mkFiles([...e.target.files]); e.target.value = ''; };
['dragover', 'dragenter'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); $('mkDrop').classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); $('mkDrop').classList.remove('over'); }));
document.addEventListener('drop', e => { const fs = [...(e.dataTransfer.files || [])]; if(fs.length) mkFiles(fs, true); });
['mkTitle', 'mkArtist'].forEach(id => $(id).oninput = () => { mkBuild(); $('mkSaveBtn').disabled = !(MK && !MK.err) || !$('mkTitle').value.trim(); });
$('mkDlBtn').onclick = () => {
  const stem = mkSafe(($('mkArtist').value ? $('mkArtist').value + ' - ' : '') + $('mkTitle').value) || 'chordai';
  download(stem + '.lrc', MK.lrc); setTimeout(() => download(stem + '.akkord.lrc', MK.chordTxt), 400);
};

// ---------- mentés a GitHubra (mint a Karaoke dal feltöltése lapon) ----------
let OWNER = 'MagFerenc', REPO = 'songtext', BRANCH = 'main';
if(/\.github\.io$/i.test(location.hostname)){ const seg = location.pathname.split('/').filter(Boolean); if(seg.length > 1 || !/\.html$/i.test(seg[0] || '')) REPO = seg[0]; }
const mkToken = () => { try{ return localStorage.getItem('ghToken') || ''; }catch(e){ return ''; } };
const mkSafe = x => (x || '').replace(/[\\\/:*?"<>|#%]/g, '').replace(/\s+/g, ' ').trim();
async function gh(path, opt = {}){
  const tok = mkToken() || $('mkTok').value.trim();
  const r = await fetch('https://api.github.com' + path, { ...opt, cache: 'no-store', headers: { 'Authorization': 'Bearer ' + tok, 'Accept': opt.accept || 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
  if(!r.ok){ const t = await r.text(); const e = new Error('GitHub ' + r.status + ': ' + t.slice(0, 200)); e.status = r.status; throw e; }
  return opt.accept === 'application/vnd.github.raw+json' ? r.text() : r.json();
}
const encPath = p => p.split('/').map(encodeURIComponent).join('/');
const getRaw = (path, ref) => gh(`/repos/${OWNER}/${REPO}/contents/${encPath(path)}?ref=${encodeURIComponent(ref)}`, { accept: 'application/vnd.github.raw+json' });
const evalList = (txt, name) => new Function(txt + '\n;return ' + name + ';')();
function mkInsertEntry(text, line){
  const L = text.split('\n'), start = L.findIndex(l => /KARAOKE_SONGS\s*=\s*\[/.test(l));
  let end = -1; for(let i = L.length - 1; i > start; i--) if(/^\s*\];?\s*$/.test(L[i])){ end = i; break; }
  if(start < 0 || end < 0) throw new Error('A karaoke-songs.js szerkezete nem a megszokott — nem merem módosítani.');
  let last = -1; for(let i = start + 1; i < end; i++) if(/^\s*\{\s*id:/.test(L[i])) last = i;
  if(last >= 0 && !/\}\s*,\s*(\/\/.*)?$/.test(L[last])) L[last] = L[last].replace(/\}(\s*(\/\/.*)?)$/, '},$1');
  L.splice(last >= 0 ? last + 1 : start + 1, 0, line);
  return L.join('\n');
}
let mkSaved = null;   // ebben a menetben már elmentett dal: {id, path} — újabb mentés ezt frissíti
const mkLog = t => { $('mkLog').innerHTML += t + '\n'; };
async function mkSave(attempt = 1){
  if(!MK || MK.err) return;
  $('mkSaveBtn').disabled = true; if(attempt === 1) $('mkLog').innerHTML = '';
  try{
    const tokIn = $('mkTok').value.trim();
    if(!mkToken() && !tokIn) throw new Error('Add meg a GitHub kulcsot.');
    const repo = await gh(`/repos/${OWNER}/${REPO}`);
    if(!repo.permissions || !repo.permissions.push) throw new Error('Ezzel a kulccsal nincs írási jog a repóhoz.');
    BRANCH = repo.default_branch || 'main';
    if(tokIn) try{ localStorage.setItem('ghToken', tokIn); }catch(e){}
    const ref = await gh(`/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`), head = ref.object.sha, commit = await gh(`/repos/${OWNER}/${REPO}/git/commits/${head}`);
    let txt = await getRaw('karaoke-songs.js', head); const list = evalList(txt, 'KARAOKE_SONGS');
    const title = $('mkTitle').value.trim(), artist = $('mkArtist').value.trim();
    let id, path, isNew = !(mkSaved && list.some(s => s.id === mkSaved.id && s.url === mkSaved.path));
    if(isNew){
      const used = new Set(list.map(s => s.id)); id = MK_FROM; while(used.has(id)) id++;
      if(id > MK_TO) throw new Error('Betelt a 960-ChordAI mappa számtartománya.');
      path = MK_FOLDER + '/' + id + '-' + mkSafe(artist ? artist + ' - ' + title : title) + '.lrc';
      if(list.some(s => s.url === path)) throw new Error('Ilyen nevű fájl már van: ' + path);
      txt = mkInsertEntry(txt, '  { id: ' + id + ', title: ' + JSON.stringify(title) + ', artist: ' + JSON.stringify(artist) + ', url: ' + JSON.stringify(path) + ', chordai: true }');
      const after = evalList(txt, 'KARAOKE_SONGS');
      if(after.length !== list.length + 1 || !after.some(s => s.id === id && s.url === path)) throw new Error('A karaoke-songs.js módosítása nem ellenőrizhető — nem mentettem semmit.');
    }else{ id = mkSaved.id; path = mkSaved.path; }
    const tree = [
      { path, mode: '100644', type: 'blob', content: MK.lrc },
      { path: path.replace(/\.lrc$/, '.akkord.lrc'), mode: '100644', type: 'blob', content: MK.chordTxt },
      { path: path.replace(/\.lrc$/, '.chordai.txt'), mode: '100644', type: 'blob', content: rawText }
    ];
    if(isNew){
      tree.push({ path: 'karaoke-songs.js', mode: '100644', type: 'blob', content: txt });
      const v = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
      for(const f of ['ControllerKaraoke.html', 'KedvencekKaraoke.html']){
        try{ const h = await getRaw(f, head), h2 = h.replace(/karaoke-songs\.js\?v=\d+/g, 'karaoke-songs.js?v=' + v); if(h2 !== h) tree.push({ path: f, mode: '100644', type: 'blob', content: h2 }); }catch(e){}
      }
    }
    mkLog('Mentés…');
    const nt = await gh(`/repos/${OWNER}/${REPO}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: commit.tree.sha, tree }) });
    const msg = 'Chord AI karaoke: ' + id + ' ' + title + (artist ? ' — ' + artist : '') + (isNew ? ' (új)' : ' (javítás)') + '\n\nMentve a ChordAIProba.html lapról.';
    const nc = await gh(`/repos/${OWNER}/${REPO}/git/commits`, { method: 'POST', body: JSON.stringify({ message: msg, tree: nt.sha, parents: [head] }) });
    try{ await gh(`/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: nc.sha, force: false }) }); }
    catch(e){ if(e.status === 422 && attempt < 3){ mkLog('Közben más is módosított — újrapróbálom…'); return mkSave(attempt + 1); } throw e; }
    mkSaved = { id, path };
    mkLog('<span class="ok">✔ Elmentve: ' + id + ' · ' + esc(title) + '</span>\n' + esc(path) + '\nKb. 1–2 perc múlva megjelenik a <a href="ControllerKaraoke.html" target="_blank">karaoke vezérlőben</a> (a 960 ChordAI mappában).'
      + '\nHa itt még javítasz, a következő mentés ugyanezt a dalt frissíti.');
  }catch(e){
    mkLog('<span class="no">✘ ' + esc(e.status === 401 ? 'Hibás vagy lejárt GitHub kulcs.' : e.message) + '</span>');
    if(e.status === 401) try{ localStorage.removeItem('ghToken'); }catch(_){}
  }
  renderMake();
}
$('mkSaveBtn').onclick = () => mkSave();
