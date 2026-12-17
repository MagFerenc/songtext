// ============================================================================
//  TEMPÓ A KETRON ÓRAJELÉBŐL (MIDI Clock) — a karaoke a Ketron ütéseit követi
// ----------------------------------------------------------------------------
//  Azon a gépen kell bekapcsolni, amelyikre a Ketron USB-n rá van dugva:
//  a Karaoke vezérlőben, VAGY a MIDI híd oldalon (ha a vezérlő pl. iPhone-on fut).
//
//  A Ketron ritmus közben negyedenként 24 órajelet küld. Ha a karaokét elindítják
//  (Start gomb / pedál), innentől nem a saját órája szerint megy, hanem ezeket az
//  ütéseket követi — így akkor is együtt marad a Ketronnal, ha ott más a tempó,
//  vagy menet közben tempót váltanak. Minden igazítás a Firebase 'karaoke'
//  állapotába megy, így a vezérlő és a nézők is követik.
//  Csak azoknál a daloknál, amelyekhez van mentett ritmus (MIDI ritmus panel) és
//  tempó adat — a többi dal a megszokott módon, a saját tempóján megy.
//  Alapból KI, gépenként megmarad. A Ketron Start/Stop gombját nem figyeli
//  (a Ketron a ritmusváltó parancsra magától indul, a karaokét a pedál indítja).
//
//  Egyszerre csak EGY eszköz követheti: ha valahol bekapcsolják, a többin magától kikapcsol
//  (Firebase 'karaokeOra'). Ha nem jön órajel, nem csinál semmit (a karaoke a saját tempóján megy).
//
//  KetronOra.init({ db, ui:{ clockChk, clockState }, key, where: 'vezérlő', hasRhythm: url => bool,
//                   getTiming?: () => timing|null, onStatus?: ({ following, bpm }) => void })
// ============================================================================
window.KetronOra = { init(o){
  const db = o.db, kRef = db.ref('karaoke'), ui = o.ui, KEY = o.key;
  // ez az eszköz (gépenként állandó, hogy újratöltéskor is a sajátjának ismerje fel a követést)
  // (gép + oldal: ugyanazon a gépen a vezérlő és a MIDI híd is két külön követőnek számít)
  const ME = (() => { try{ let v = localStorage.getItem('ketronOraId'); if(!v){ v = Math.random().toString(36).slice(2, 10); localStorage.setItem('ketronOraId', v); } return v; }catch(e){ return Math.random().toString(36).slice(2, 10); } })() + ':' + KEY;
  const claimRef = db.ref('karaokeOra'), WHERE = o.where || 'másik eszköz';
  let claim = null, claimKnown = false;
  let serverOffset = 0;
  db.ref('.info/serverTimeOffset').on('value', s => serverOffset = s.val() || 0);
  const evServer = ev => Date.now() - (performance.now() - ev.timeStamp) + serverOffset;   // az esemény pillanata szerveridőben

  let state = null;
  const rate    = () => (state && state.rate) || 1;
  const running = () => !!(state && state.startedAt && !state.pauseAt);
  const clockOn = () => ui.clockChk.checked;

  // ---- a dal időzítése (tempó) — ha az oldal nem adja meg, betöltjük (ugyanúgy, mint a nézők) ----
  let tKey = null, tVal = null;
  function loadTiming(){
    if(o.getTiming || !clockOn() || !state || !state.url) return;
    const full = !!state.full, gap = state.gap || 'none', key = state.url + '|' + full + '|' + gap;
    if(key === tKey) return;
    tKey = key; tVal = null;
    fetchLrc(state.url).then(lrc => {
      if(tKey !== key) return;
      if(!full) lrc = compressKaraoke(lrc, null, gap).lrc;
      tVal = parseFloat((lrc.meta || {}).tempo) > 0 ? (lrc.timing || karaokeTiming(lrc.meta)) : null;
    }).catch(e => console.warn('Ketron óra: a dal tempóját nem sikerült betölteni', e));
  }
  const timing = () => o.getTiming ? o.getTiming() : (state && tKey && tKey.indexOf(state.url + '|') === 0 ? tVal : null);

  // ---- órajel követése ----
  const clk = { run: false, sync: false, T: 0, n: 0, ticks: [], lastWrite: 0, lastOk: 0, bpm: 0 };
  // a követés állapota a vezérlőnek (pl. "🎹 128 BPM" a tempó helyén): csak ha az órajel tényleg jön és követi
  let stShown = '';
  function status(){
    const f = clk.run && running() && clockUse() && performance.now() - clk.lastOk < 1500;
    const k = f ? 'f' + Math.round(clk.bpm) : '';
    if(k !== stShown){ stShown = k; if(o.onStatus) o.onStatus({ following: f, bpm: f ? clk.bpm : null }); }
  }
  setInterval(status, 500);
  const clockUse = () => clockOn() && !!state && !!state.url && !!timing() && o.hasRhythm(state.url);
  function msg(t, warn){ ui.clockState.textContent = t; ui.clockState.style.color = warn ? '#f59e0b' : ''; }
  function otherCheck(){
    if(clockOn() && state && state.ora && state.ora !== ME) msg('— FIGYELEM: egy másik eszköz is a Ketront követi! Csak egy helyen legyen bekapcsolva.', true);
  }
  function clockTick(ev){
    if(!clk.run || !running() || !clockUse()) return;
    const TM = timing();
    if(clk.sync){ clk.sync = false; clk.n = 1; clk.T = karaokeTime(state, evServer(ev)) || 0; }   // onnan követjük, ahol a karaoke tart
    else { clk.n++; clk.T += 60 / TM.bpmAt(clk.T) / 24; }                                            // minden órajel 1/24 negyed
    clk.ticks.push(ev.timeStamp); if(clk.ticks.length > 25) clk.ticks.shift();
    if(clk.ticks.length < 25 || clk.n % 12) return;       // egy negyed után, félnegyedenként igazít
    const kBpm = 60000 / (clk.ticks[24] - clk.ticks[0]);
    if(!(kBpm > 20 && kBpm < 400)) return;
    const sb = TM.bpmAt(clk.T), rr = kBpm / sb;
    if(rr < 0.5 || rr > 1.5){ msg('— a Ketron tempója (' + Math.round(kBpm) + ') nagyon eltér a dalétól (' + Math.round(sb) + '), nem követem', true); clk.lastOk = 0; status(); return; }
    clk.lastOk = performance.now(); clk.bpm = kBpm; status();
    const r = Math.round(rr * 10000) / 10000, now = evServer(ev), cur = karaokeTime(state, now);
    const drift = cur == null ? 1 : cur - clk.T;
    if(!(state.ora && state.ora !== ME)) msg('— Ketron: ' + Math.round(kBpm) + ' BPM, eltérés ' + Math.round(drift * 1000) + ' ms');
    if(Math.abs(r - rate()) < 0.002 && Math.abs(drift) < 0.03) return;   // elég pontos, nincs mit írni
    if(now - clk.lastWrite < 450) return;                                  // legfeljebb kb. 2 igazítás / mp
    clk.lastWrite = now;
    kRef.update({ rate: r, startedAt: Math.round(now - clk.T * 1000 / r), minT: null, ora: ME });
  }

  // ---- MIDI bemenet (csak az órajel) ----
  let access = null;
  const onMidi = m => { if(m.data[0] === 0xF8) clockTick(m); };
  function bind(on){
    if(!access) return;
    access.inputs.forEach(i => i.onmidimessage = on ? onMidi : null);
    if(on && !access.inputs.size) msg('— nincs MIDI eszköz csatlakoztatva', true);
    else if(on && !clk.run) msg('— figyelve (' + access.inputs.size + ' eszköz); a karaoke Startja után követi a Ketront');
  }
  const lsPut = v => { try{ localStorage.setItem(KEY, v ? '1' : '0'); }catch(e){} };
  function turnOff(text, warn){ ui.clockChk.checked = false; lsPut(false); clk.run = false; bind(false); msg(text || '', warn); status(); }
  ui.clockChk.addEventListener('change', () => {
    const on = ui.clockChk.checked;
    lsPut(on); msg('');
    if(!on){ clk.run = false; bind(false); status(); if(claim && claim.id === ME) claimRef.remove(); return; }
    // ez az eszköz követi mostantól — ha máshol be volt kapcsolva, ott kikapcsol
    const other = claim && claim.id !== ME ? claim.hol : null;
    claimRef.set({ id: ME, hol: WHERE, at: firebase.database.ServerValue.TIMESTAMP });
    try{ claimRef.onDisconnect().remove(); }catch(e){}
    if(other) setTimeout(() => msg('— bekapcsolva itt; a(z) ' + other + ' követése kikapcsolt'), 1500);
    if(!navigator.requestMIDIAccess){ msg('— ez a böngésző nem támogatja (Chrome / Edge kell)', true); ui.clockChk.checked = false; return; }
    navigator.requestMIDIAccess().then(a => {
      access = a; bind(ui.clockChk.checked);
      a.onstatechange = () => bind(ui.clockChk.checked);
      loadTiming(); otherCheck();
    }).catch(() => { msg('— nincs engedély', true); ui.clockChk.checked = false; });
  });

  let wasRunning = false;
  kRef.on('value', s => {
    state = s.val(); otherCheck(); loadTiming();
    const r = running();
    // a karaoke elindult (Start / pedál): az órajelet innentől követjük
    if(r && !wasRunning && clockUse()){ clk.run = true; clk.sync = true; clk.ticks = []; clk.lastWrite = 0; }
    if(!r) clk.run = false;
    wasRunning = r;
  });
  // ha máshol kapcsolták be, itt kikapcsol
  claimRef.on('value', s => {
    claim = s.val();
    if(clockOn() && claim && claim.id !== ME) turnOff('— kikapcsolva: most a(z) ' + (claim.hol || 'másik eszköz') + ' követi a Ketront', true);
    if(!claimKnown){
      claimKnown = true;
      // induláskor a legutóbbi beállítás (alapból ki) — de csak ha nem egy másik eszköz követ éppen
      try{
        if(localStorage.getItem(KEY) === '1'){
          if(claim && claim.id !== ME) msg('— most a(z) ' + (claim.hol || 'másik eszköz') + ' követi a Ketront');
          else { ui.clockChk.checked = true; ui.clockChk.dispatchEvent(new Event('change')); }
        }
      }catch(e){}
    }
  });
} };
