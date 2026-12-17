// ============================================================================
//  MIDI LÁBPEDÁL — a karaoke Start / Szünet / Folytatás a pedálról (pl. CC 19)
// ----------------------------------------------------------------------------
//  Ha a Bluetooth-os pedál MIDI üzemmódban EHHEZ a géphez (pl. a MIDI híd laptophoz)
//  van párosítva: minden pedálnyomás (a pedál felváltva 127-et és 0-t küld — mindkettő
//  egy-egy nyomás) ugyanaz, mint a karaoke vezérlő Start gombja:
//      áll → indul,  megy → szünet,  szünet → folytatás.
//  Szöveges nézetben, ha már megy: következő szakasz; az utolsó szakasz után: a dal vége (Stop).
//  A Ketron indítása / leállítása ebből már magától jön (ritmus-panel, midi-ritmus.js).
//  Alapból KI; a csatorna és a vezérlő száma állítható; gépenként megmarad.
//
//  BETANÍTOTT GOMB (opcionális): bármilyen más MIDI-eszköz egy gombja (pl. egy Bluetooth-os pedál,
//  ami SysEx-et küld: F0 26 79 03 0F 7F F7). Ugyanazt csinálja, mint a pedál. Az üzenet betanítható.
//
//  MidiPedal.init({ db, ui:{ chk, state, ch, cc, kChk?, kMsg?, kLearn?, kState? }, key })
// ============================================================================
window.MidiPedal = { init(o){
  const db = o.db, kRef = db.ref('karaoke'), ui = o.ui, KEY = o.key;
  const SV = firebase.database.ServerValue;
  const D = typeof KARAOKE_SYNC_DELAY === 'number' ? KARAOKE_SYNC_DELAY : 400;
  const CLEAR = { pauseAt: null, pausedAt: null, minT: null };
  let serverOffset = 0, state = null, access = null, lastAt = 0, learning = false;
  db.ref('.info/serverTimeOffset').on('value', s => serverOffset = s.val() || 0);
  // szöveges nézet: a dal szakaszainak száma (ugyanúgy bontva, mint a vezérlőn)
  let stUrl = null, stN = null;
  function stanzaCount(){
    if(!state || !state.url) return null;
    if(stUrl !== state.url){
      const url = stUrl = state.url; stN = null;
      if(typeof fetchLrc === 'function' && typeof karaokeStanzas === 'function')
        fetchLrc(url).then(l => { if(stUrl === url) stN = karaokeStanzas(l).length; }).catch(() => {});
    }
    return stN;
  }
  kRef.on('value', s => { state = s.val(); if(state && state.szoveg) stanzaCount(); });
  const serverNow = () => Date.now() + serverOffset;
  const rate    = () => (state && state.rate) || 1;
  const running = () => !!(state && state.startedAt && !state.pauseAt);
  const paused  = () => !!(state && state.startedAt && state.pauseAt);

  // ugyanaz, mint a Karaoke vezérlő Start gombja: áll → indul, megy → szünet, szünet → folytatás
  function toggle(){
    if(!state || !state.url) return 'nincs kiválasztott karaoke dal';
    if(state.szoveg && running()){
      const n = stanzaCount(), c = typeof state.szak === 'number' ? state.szak : -1;
      if(n === null) return 'a dal még töltődik';
      if(c >= n - 1){ kRef.update({ startedAt: null, ...CLEAR }); return 'dal vége'; }
      kRef.update({ szak: c + 1 }); return 'következő szakasz';
    }
    if(running()){
      const at = serverNow() + D;
      kRef.update({ pauseAt: at, pausedAt: (at - state.startedAt) / 1000 * rate(), minT: null });
      return 'szünet';
    }
    if(paused()){
      const p = karaokeTime(state, serverNow());
      kRef.update({ startedAt: Math.round(serverNow() + D - p * 1000 / rate()), pauseAt: null, pausedAt: null, minT: p });
      return 'folytatás';
    }
    if(state.szoveg){ kRef.update({ startedAt: SV.TIMESTAMP, ...CLEAR, ketronAt: null, szak: 0 }); return 'indítás'; }   // szöveges nézet: az első szakasztól
    startWithIntro(state.url, !!state.full, state.gap || 'none', rate());
    return 'indítás';
  }
  // indítás ugyanúgy, mint a vezérlő Start gombja: 5 mp visszaszámlálás, és a ritmus úgy indul (ketronAt),
  // hogy a dalhoz beállított intro a visszaszámlálás végén érjen véget. Ha nincs intro megadva: azonnal.
  function startWithIntro(url, full, gap, r){
    const key = encodeURIComponent(url).replace(/\./g, '%2E'), CD = typeof KARAOKE_COUNTDOWN === 'number' ? KARAOKE_COUNTDOWN : 5;
    Promise.all([fetchLrc(url), db.ref('midiRitmus/dal/' + key + '/intro').once('value').then(x => x.val()).catch(() => null)])
      .then(([raw, N]) => {
        if(typeof N !== 'number' || !raw.lines.length) throw 0;
        const shown = full ? raw : compressKaraoke(raw, null, gap).lrc;
        if(!shown.lines.length) throw 0;
        const TM = raw.timing || karaokeTiming(raw.meta), l0 = raw.lines[0];
        const anc = karaokeLineAnchor(TM, l0), d = l0.syl[0].t - anc;
        const A = shown.lines[0].syl[0].t - d, I = N * TM.barSec(Math.max(0, anc - 0.01)) / r;
        const F = serverNow() + Math.max(CD - d / r, I) * 1000;
        kRef.update({ startedAt: Math.round(F - A / r * 1000), ketronAt: Math.round(F - I * 1000), ...CLEAR });
      }).catch(() => kRef.update({ startedAt: SV.TIMESTAMP, ketronAt: null, ...CLEAR }));
  }


  // ---- beállítások (gépenként) ----
  const ls = (k, d) => { try{ const v = localStorage.getItem(KEY + k); return v === null ? d : v; }catch(e){ return d; } };
  const put = (k, v) => { try{ localStorage.setItem(KEY + k, v); }catch(e){} };
  ui.ch.value = ls('Ch', '1'); ui.cc.value = ls('Cc', '19');
  ui.ch.addEventListener('change', () => put('Ch', ui.ch.value));
  ui.cc.addEventListener('change', () => put('Cc', ui.cc.value));
  const msg = (t, warn) => { ui.state.textContent = t; ui.state.style.color = warn ? '#f59e0b' : ''; };
  const kmsg = (t, warn) => { if(ui.kState){ ui.kState.textContent = t; ui.kState.style.color = warn ? '#f59e0b' : ''; } };
  const HEX = d => Array.from(d).map(x => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  const norm = t => (t || '').toUpperCase().replace(/[^0-9A-F]/g, '').replace(/(..)(?=.)/g, '$1 ');
  const DEF_KBD = 'F0 26 79 03 0F 7F F7';
  if(ui.kMsg){
    ui.kMsg.value = ls('KbdMsg', DEF_KBD);
    ui.kMsg.addEventListener('change', () => { ui.kMsg.value = norm(ui.kMsg.value); put('KbdMsg', ui.kMsg.value); });
  }
  const kbdOn = () => !!(ui.kChk && ui.kChk.checked);
  // betanított gomb: tanítás vagy nyomás (= pedálnyomás)
  function onKbd(d){
    if(d[0] === 0xF8 || d[0] === 0xFE) return false;          // órajel, active sensing
    const h = HEX(d);
    if(learning){
      learning = false; ui.kMsg.value = h; put('KbdMsg', h);
      if(ui.kLearn) ui.kLearn.textContent = '🎓 Tanítás';
      kmsg('— megtanulva: ' + h); return true;
    }
    if(!kbdOn() || !ui.kMsg || h !== norm(ui.kMsg.value)) return false;
    const now = performance.now();
    if(now - lastAt < 250) return true;                         // pergés ellen
    lastAt = now;
    const r = toggle();
    kmsg('— gomb → ' + r, r.indexOf('nincs') === 0);
    return true;
  }

  const onMidi = m => {
    if(!ui.chk.checked) return;
    const [st, num, val] = m.data, type = st & 0xF0, ch = (st & 0x0F) + 1;
    if(type !== 0xB0) return;                                   // csak vezérlő (CC) üzenet
    const wantCh = parseInt(ui.ch.value, 10) || 1, wantCc = parseInt(ui.cc.value, 10);
    const label = 'csatorna ' + ch + ', CC ' + num + ' = ' + val;
    if(ch !== wantCh || num !== wantCc){ msg('— jött: ' + label + ' (nem ez van beállítva)'); return; }
    const now = performance.now();
    if(now - lastAt < 250) return;                              // pergés ellen
    lastAt = now;
    const r = toggle();
    msg('— pedál (' + label + ') → ' + r, r.indexOf('nincs') === 0);
  };
  function bind(){
    if(!access) return;
    access.inputs.forEach(i => { if(!i._mp){ i._mp = true; i.addEventListener('midimessage', e => { if(!onKbd(e.data)) onMidi(e); }); } });
    const n = access.inputs.size;
    if(ui.chk.checked) msg(n ? '— figyelve (' + n + ' MIDI eszköz) — nyomd meg a pedált' : '— nincs MIDI eszköz (párosítsd a pedált ezzel a géppel)', !n);
    if(kbdOn() && !learning) kmsg(n ? '— figyelve (' + n + ' MIDI bemenet)' : '— nincs MIDI bemenet', !n);
  }
  // MIDI-hozzáférés (SysEx-szel, hogy a keyboard SysEx-üzenetei is beérjenek)
  let asking = null;
  function ensureAccess(){
    if(access) return Promise.resolve(access);
    if(!navigator.requestMIDIAccess) return Promise.reject(new Error('nincs'));
    return asking || (asking = navigator.requestMIDIAccess({ sysex: true }).catch(() => navigator.requestMIDIAccess()).then(a => {
      access = a; a.addEventListener('statechange', bind); return a;
    }).finally(() => { asking = null; }));
  }
  ui.chk.addEventListener('change', () => {
    put('', ui.chk.checked ? '1' : '0');
    if(!ui.chk.checked){ msg(''); return; }
    ensureAccess().then(bind).catch(e => { msg(e.message === 'nincs' ? '— ez a böngésző nem támogatja (Chrome / Edge kell)' : '— nincs engedély', true); ui.chk.checked = false; });
  });
  if(ls('', '0') === '1'){ ui.chk.checked = true; ui.chk.dispatchEvent(new Event('change')); }   // alapból KI
  if(ui.kChk){
    ui.kChk.addEventListener('change', () => {
      put('Kbd', ui.kChk.checked ? '1' : '0');
      if(!ui.kChk.checked){ kmsg(''); return; }
      ensureAccess().then(bind).catch(() => { kmsg('— a MIDI nem érhető el (Chrome / Edge kell)', true); ui.kChk.checked = false; });
    });
    if(ls('Kbd', '0') === '1'){ ui.kChk.checked = true; ui.kChk.dispatchEvent(new Event('change')); }
  }
  if(ui.kLearn) ui.kLearn.addEventListener('click', () => {
    if(learning){ learning = false; ui.kLearn.textContent = '🎓 Tanítás'; kmsg(''); return; }
    ensureAccess().then(a => { bind(); learning = true; ui.kLearn.textContent = '✖ Mégse'; kmsg('— nyomd meg a gombot a keyboardon…'); })
      .catch(() => kmsg('— a MIDI nem érhető el (Chrome / Edge kell)', true));
  });
} };
