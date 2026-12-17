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
//  MidiPedal.init({ db, ui:{ chk, state, ch, cc }, key })
// ============================================================================
window.MidiPedal = { init(o){
  const db = o.db, kRef = db.ref('karaoke'), ui = o.ui, KEY = o.key;
  const SV = firebase.database.ServerValue;
  const D = typeof KARAOKE_SYNC_DELAY === 'number' ? KARAOKE_SYNC_DELAY : 400;
  const CLEAR = { pauseAt: null, pausedAt: null, minT: null };
  let serverOffset = 0, state = null, access = null, lastAt = 0;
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
    kRef.update({ startedAt: SV.TIMESTAMP, ...CLEAR, ...(state.szoveg ? { szak: 0 } : {}) });   // szöveges nézet: az első szakasztól
    return 'indítás';
  }

  // ---- beállítások (gépenként) ----
  const ls = (k, d) => { try{ const v = localStorage.getItem(KEY + k); return v === null ? d : v; }catch(e){ return d; } };
  const put = (k, v) => { try{ localStorage.setItem(KEY + k, v); }catch(e){} };
  ui.ch.value = ls('Ch', '1'); ui.cc.value = ls('Cc', '19');
  ui.ch.addEventListener('change', () => put('Ch', ui.ch.value));
  ui.cc.addEventListener('change', () => put('Cc', ui.cc.value));
  const msg = (t, warn) => { ui.state.textContent = t; ui.state.style.color = warn ? '#f59e0b' : ''; };

  const onMidi = m => {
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
  function bind(on){
    if(!access) return;
    access.inputs.forEach(i => { if(!i._mp){ i._mp = true; i.addEventListener('midimessage', e => { if(ui.chk.checked) onMidi(e); }); } });
    if(on) msg(access.inputs.size ? '— figyelve (' + access.inputs.size + ' MIDI eszköz) — nyomd meg a pedált' : '— nincs MIDI eszköz (párosítsd a pedált ezzel a géppel)', !access.inputs.size);
  }
  ui.chk.addEventListener('change', () => {
    put('', ui.chk.checked ? '1' : '0');
    if(!ui.chk.checked){ msg(''); return; }
    if(!navigator.requestMIDIAccess){ msg('— ez a böngésző nem támogatja (Chrome / Edge kell)', true); ui.chk.checked = false; return; }
    navigator.requestMIDIAccess().then(a => {
      access = a; bind(ui.chk.checked);
      a.addEventListener('statechange', () => bind(ui.chk.checked));
    }).catch(() => { msg('— nincs engedély', true); ui.chk.checked = false; });
  });
  if(ls('', '0') === '1'){ ui.chk.checked = true; ui.chk.dispatchEvent(new Event('change')); }   // alapból KI
} };
