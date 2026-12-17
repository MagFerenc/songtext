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
//  KEYBOARD START GOMB (opcionális): ha a keyboard a saját Start gombjánál MIDI-üzenetet küld
//  (pl. Ketron: F0 26 79 03 0F 7F F7), az is indíthatja a karaoke-t. Az üzenet betanítható.
//  Ilyenkor a ritmus már a keyboardon megy, ezért a szöveg a beállított intro után indul,
//  és a ritmus-panel NEM küld vissza Start/Stop parancsot (kbdAt jelzés a karaoke állapotban).
//      áll → indul,  megy → szünet (szöveges nézetben: dal vége),  szünet → folytatás.
//
//  MidiPedal.init({ db, ui:{ chk, state, ch, cc, kChk?, kMsg?, kLearn?, kState? }, key })
// ============================================================================
window.MidiPedal = { init(o){
  const db = o.db, kRef = db.ref('karaoke'), ui = o.ui, KEY = o.key;
  const SV = firebase.database.ServerValue;
  const D = typeof KARAOKE_SYNC_DELAY === 'number' ? KARAOKE_SYNC_DELAY : 400;
  const CLEAR = { pauseAt: null, pausedAt: null, minT: null };
  let serverOffset = 0, state = null, access = null, lastAt = 0, lastOut = -1e9, learning = false;
  // a saját kimenő MIDI-üzeneteink ideje: a keyboard erre visszaküldheti a saját Start-jelét — azt nem vesszük gombnyomásnak
  if(window.MIDIOutput && MIDIOutput.prototype.send && !MIDIOutput.prototype._mpWrapped){
    const orig = MIDIOutput.prototype.send;
    MIDIOutput.prototype.send = function(){ window.__midiOutAt = performance.now(); return orig.apply(this, arguments); };
    MIDIOutput.prototype._mpWrapped = true;
  }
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
    kRef.update({ startedAt: SV.TIMESTAMP, ...CLEAR, kbdAt: null, ketronAt: null, ...(state.szoveg ? { szak: 0 } : {}) });   // szöveges nézet: az első szakasztól
    return 'indítás';
  }

  // ---- a keyboard Start gombja: a ritmus már megy a keyboardon, a karaoke ehhez igazodik ----
  function kbdToggle(){
    if(!state || !state.url) return Promise.resolve('nincs kiválasztott karaoke dal');
    const T0 = serverNow(), mark = { kbdAt: T0 };        // kbdAt: a ritmus-panel most ne küldjön semmit a keyboardnak
    if(running()){
      if(state.szoveg){ kRef.update({ startedAt: null, ...CLEAR, ...mark }); return Promise.resolve('dal vége'); }
      const at = T0;
      kRef.update({ pauseAt: at, pausedAt: (at - state.startedAt) / 1000 * rate(), minT: null, ...mark });
      return Promise.resolve('szünet');
    }
    if(paused()){
      const p = karaokeTime(state, T0);
      kRef.update({ startedAt: Math.round(T0 - p * 1000 / rate()), pauseAt: null, pausedAt: null, minT: p, ...mark });
      return Promise.resolve('folytatás');
    }
    if(state.szoveg){ kRef.update({ startedAt: SV.TIMESTAMP, ...CLEAR, ketronAt: null, szak: 0, ...mark }); return Promise.resolve('indítás'); }
    // a szöveg az intro végén induljon: ugyanaz a számítás, mint a vezérlőn, csak a ritmus már most (T0) elindult
    const url = state.url, full = !!state.full, gap = state.gap || 'none', r = rate();
    const key = encodeURIComponent(url).replace(/\./g, '%2E');
    return Promise.all([fetchLrc(url), db.ref('midiRitmus/dal/' + key + '/intro').once('value').then(x => x.val()).catch(() => null)])
      .then(([raw, N]) => {
        let startedAt = T0;                                   // nincs intro megadva: a dal a ritmussal együtt indul (régi működés)
        if(typeof N === 'number' && raw.lines.length){
          const shown = full ? raw : compressKaraoke(raw, null, gap).lrc;
          const TM = raw.timing || karaokeTiming(raw.meta), l0 = raw.lines[0];
          const anc = karaokeLineAnchor(TM, l0), d = l0.syl[0].t - anc;
          const A = shown.lines[0].syl[0].t - d, I = N * TM.barSec(Math.max(0, anc - 0.01)) / r;
          startedAt = Math.round(T0 + I * 1000 - A / r * 1000);
        }
        kRef.update({ startedAt, ...CLEAR, ketronAt: T0, ...mark });
        return 'indítás' + (typeof N === 'number' ? ' (intro ' + N + ' ütem)' : '');
      }).catch(() => { kRef.update({ startedAt: T0, ...CLEAR, ketronAt: null, ...mark }); return 'indítás'; });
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
  // keyboard-üzenet: tanítás vagy indítás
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
    if(now - (window.__midiOutAt || -1e9) < 2000){ kmsg('— jött: ' + h + ' — kihagyva (mi küldtünk épp parancsot a keyboardnak)'); return true; }
    if(now - lastAt < 600) return true;                         // dupla jel ellen
    lastAt = now;
    kbdToggle().then(r => kmsg('— keyboard Start → ' + r, r.indexOf('nincs') === 0));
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
