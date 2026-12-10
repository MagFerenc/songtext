// ============================================================================
//  KETRON FIGYELÉSE — MIDI Start / Stop és órajel (MIDI Clock) a karaokéhoz
// ----------------------------------------------------------------------------
//  Azon a gépen kell bekapcsolni, amelyikre a Ketron USB-n rá van dugva:
//  a Karaoke vezérlőben, VAGY a MIDI híd oldalon (ha a vezérlő pl. iPhone-on fut).
//
//  • Start/Stop: a Ketron Start gombja elindítja a karaokét, a Stop megállítja.
//  • Tempó a Ketron órajeléből: a karaoke a Ketron ütéseit követi (negyedenként 24 jel),
//    így akkor is együtt marad vele, ha ott más a tempó vagy menet közben váltanak.
//    Csak azoknál a daloknál, amelyekhez van mentett ritmus és tempó adat — a többi dal
//    a megszokott módon, a saját tempóján megy.
//  Minden igazítás a Firebase 'karaoke' állapotába megy, így a vezérlő és a nézők is követik.
//  Mindkét beállítás alapból KI, és gépenként megmarad.
//
//  KetronOra.init({ db, ui:{startChk,startState,clockChk,clockState}, keys:{start,clock},
//                   hasRhythm: url => bool, getTiming?: () => timing|null })
// ============================================================================
window.KetronOra = { init(o){
  const db = o.db, kRef = db.ref('karaoke'), ui = o.ui, keys = o.keys;
  const D = typeof KARAOKE_SYNC_DELAY === 'number' ? KARAOKE_SYNC_DELAY : 400;
  const SV = firebase.database.ServerValue;
  const CLEAR = { pauseAt: null, pausedAt: null, minT: null, kStart: null };
  const ME = Math.random().toString(36).slice(2, 10);       // ez a példány (ha két helyen is figyelnék a Ketront)
  let serverOffset = 0;
  db.ref('.info/serverTimeOffset').on('value', s => serverOffset = s.val() || 0);
  const serverNow = () => Date.now() + serverOffset;
  const evServer = ev => Date.now() - (performance.now() - ev.timeStamp) + serverOffset;   // az esemény pillanata szerveridőben

  let state = null;
  const rate    = () => (state && state.rate) || 1;
  const running = () => !!(state && state.startedAt && !state.pauseAt);
  const paused  = () => !!(state && state.startedAt && state.pauseAt);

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

  // ---- vezérlő-parancsok (ugyanaz, mint a Karaoke vezérlő gombjai) ----
  function restart(){ if(state && state.url) kRef.update({ startedAt: SV.TIMESTAMP, ora: null, ...CLEAR, kStart: true }); }
  function pause(){
    if(!running()) return;
    const at = serverNow() + D;
    kRef.update({ pauseAt: at, pausedAt: (at - state.startedAt) / 1000 * rate(), minT: null });
  }
  function resume(){
    if(!paused()) return;
    const p = karaokeTime(state, serverNow());
    kRef.update({ startedAt: Math.round(serverNow() + D - p * 1000 / rate()), pauseAt: null, pausedAt: null, minT: p });
  }

  // ---- órajel követése ----
  const clk = { run: false, T: 0, n: 0, ticks: [], lastWrite: 0, sync: false };
  const clockOn = () => ui.clockChk.checked && ui.startChk.checked;
  const clockUse = () => clockOn() && !!state && !!state.url && !!timing() && o.hasRhythm(state.url);
  function msg(t, warn){ ui.clockState.textContent = t; ui.clockState.style.color = warn ? '#f59e0b' : ''; }
  function otherCheck(){
    if(clockOn() && state && state.ora && state.ora !== ME) msg('— FIGYELEM: egy másik eszköz is a Ketront követi! Csak egy helyen legyen bekapcsolva.', true);
  }
  function clockStart(ev){
    clk.run = true; clk.T = 0; clk.n = 0; clk.ticks = []; clk.lastWrite = 0;
    kRef.update({ startedAt: Math.round(evServer(ev)), ora: ME, ...CLEAR, kStart: true });   // pontos indulás a Start pillanatától
    msg('— Start érkezett, figyelem az órajelet…');
  }
  function clockContinue(){
    if(!clockUse()) return;
    clk.run = true; clk.n = 0; clk.ticks = [];
    clk.T = (state && typeof state.pausedAt === 'number') ? state.pausedAt : (karaokeTime(state, serverNow()) || 0);
  }
  function clockTick(ev){
    if(!clk.run || !running() || !clockUse()) return;
    const TM = timing();
    if(clk.sync){ clk.sync = false; clk.n = 1; clk.T = karaokeTime(state, evServer(ev)) || 0; }   // a vezérlő indította: onnan követjük, ahol a karaoke tart
    else if(clk.n++ > 0) clk.T += 60 / TM.bpmAt(clk.T) / 24;   // az első órajel a Start ütése, utána mindegyik 1/24 negyed
    clk.ticks.push(ev.timeStamp); if(clk.ticks.length > 25) clk.ticks.shift();
    if(clk.ticks.length < 25 || clk.n % 12) return;       // egy negyed után, félnegyedenként igazít
    const kBpm = 60000 / (clk.ticks[24] - clk.ticks[0]);
    if(!(kBpm > 20 && kBpm < 400)) return;
    const sb = TM.bpmAt(clk.T), rr = kBpm / sb;
    if(rr < 0.5 || rr > 1.5){ msg('— a Ketron tempója (' + Math.round(kBpm) + ') nagyon eltér a dalétól (' + Math.round(sb) + '), nem követem', true); return; }
    const r = Math.round(rr * 10000) / 10000, now = evServer(ev), cur = karaokeTime(state, now);
    const drift = cur == null ? 1 : cur - clk.T;
    if(!(state.ora && state.ora !== ME)) msg('— Ketron: ' + Math.round(kBpm) + ' BPM, eltérés ' + Math.round(drift * 1000) + ' ms');
    if(Math.abs(r - rate()) < 0.002 && Math.abs(drift) < 0.03) return;   // elég pontos, nincs mit írni
    if(now - clk.lastWrite < 450) return;                                  // legfeljebb kb. 2 igazítás / mp
    clk.lastWrite = now;
    kRef.update({ rate: r, startedAt: Math.round(now - clk.T * 1000 / r), minT: null, ora: ME });
  }

  // ---- MIDI bemenet ----
  let access = null;
  const onMidi = m => {
    const s = m.data[0];
    if(s === 0xF8) clockTick(m);
    else if(s === 0xFA){ if(clockUse()) clockStart(m); else restart(); }   // Start (elejéről)
    else if(s === 0xFB){ resume(); clockContinue(); }                       // Continue (folytatás)
    else if(s === 0xFC){ clk.run = false; pause(); }                        // Stop → szünet
  };
  function bind(on){
    if(!access) return;
    access.inputs.forEach(i => i.onmidimessage = on ? onMidi : null);
    const n = access.inputs.size;
    ui.startState.textContent = on ? (n ? '— ' + n + ' eszköz figyelve' : '— nincs MIDI eszköz csatlakoztatva') : '';
  }
  const lsOn = k => { try{ return localStorage.getItem(k) === '1'; }catch(e){ return false; } };
  const lsPut = (k, v) => { try{ localStorage.setItem(k, v ? '1' : '0'); }catch(e){} };

  ui.clockChk.addEventListener('change', () => {
    lsPut(keys.clock, ui.clockChk.checked); msg('');
    if(ui.clockChk.checked && !ui.startChk.checked){ ui.startChk.checked = true; ui.startChk.dispatchEvent(new Event('change')); }
    loadTiming(); otherCheck();
  });
  ui.startChk.addEventListener('change', () => {
    const on = ui.startChk.checked;
    lsPut(keys.start, on);
    if(!on){ clk.run = false; if(ui.clockChk.checked){ ui.clockChk.checked = false; lsPut(keys.clock, false); msg(''); } bind(false); return; }
    if(!navigator.requestMIDIAccess){ ui.startState.textContent = '— ez a böngésző nem támogatja (Chrome / Edge kell)'; ui.startChk.checked = false; return; }
    navigator.requestMIDIAccess().then(a => {
      access = a; bind(ui.startChk.checked);
      a.onstatechange = () => bind(ui.startChk.checked);
    }).catch(() => { ui.startState.textContent = '— nincs engedély'; ui.startChk.checked = false; });
  });
  let wasRunning = false;
  kRef.on('value', s => {
    state = s.val(); otherCheck(); loadTiming();
    const r = running();
    // ha a karaokét a vezérlő indította (és a Ketront mi indítottuk el), az órajelet innentől követjük
    if(r && !wasRunning && !(state && state.kStart) && clockUse()){ clk.run = true; clk.sync = true; clk.ticks = []; clk.lastWrite = 0; }
    if(!r) clk.run = false;
    wasRunning = r;
  });
  // induláskor a legutóbbi beállítás (alapból mindkettő ki)
  if(lsOn(keys.clock)) ui.clockChk.checked = true;
  if(lsOn(keys.start) || ui.clockChk.checked){ ui.startChk.checked = true; ui.startChk.dispatchEvent(new Event('change')); }
} };
