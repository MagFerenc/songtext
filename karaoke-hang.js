// ============================================================
// HANGOS KERESÉS a karaoke vezérlőhöz és a kedvencek oldalhoz
//
// A 🎤 gombra koppintva a böngésző beszédfelismerője (Web Speech API, magyarul)
// meghallgatja, mit mondasz, és beírja a keresőbe — pl. „Neoton”,
// „Szeress úgy is”, „négyszázegy” (→ 401), „ká tizenkettő” (→ K12).
//
// - Chrome / Edge (gépen és Androidon) és iPhone Safari tudja; Firefox nem —
//   ahol nem megy, ott a 🎤 gomb nem jelenik meg.
// - Internet kell hozzá (a Chrome a Google szerverein ismeri fel a hangot).
// - Ha a felismerő kicsit mást ír (pl. „neon ton”), a dalok címeiből és
//   előadóiból a leginkább hasonlító szót keresi meg helyette.
// ============================================================
(function(){
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const norm = x => (x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();

  // ---- magyar számnevek → szám (csak ha a teljes mondat egy szám) ----
  const NUMW = [
    ['kilencven', 90], ['nyolcvan', 80], ['harminc', 30], ['negyven', 40], ['hetven', 70], ['hatvan', 60],
    ['otven', 50], ['huszon', 20], ['kilenc', 9], ['nyolc', 8], ['tizen', 10], ['ketto', 2], ['harom', 3],
    ['husz', 20], ['negy', 4], ['ezer', 1000], ['szaz', 100], ['egy', 1], ['ket', 2], ['hat', 6], ['het', 7],
    ['tiz', 10], ['ot', 5], ['nulla', 0]
  ].sort((a, b) => b[0].length - a[0].length);
  function wordsToNum(s){
    s = s.replace(/\s+/g, '');
    if(!s) return null;
    if(/^\d+$/.test(s)) return s;
    let p = 0, total = 0, cur = 0, any = false;
    while(p < s.length){
      if(/\d/.test(s[p])){ const m = /^\d+/.exec(s.slice(p)); cur += +m[0]; p += m[0].length; any = true; continue; }
      const w = NUMW.find(([t]) => s.startsWith(t, p));
      if(!w) return null;
      const v = w[1]; p += w[0].length; any = true;
      if(v === 100) cur = (cur || 1) * 100;
      else if(v === 1000){ total += (cur || 1) * 1000; cur = 0; }
      else cur += v;
    }
    return any ? String(total + cur) : null;
  }
  // „401”, „négyszázegy”, „ká 12”, „kedvenc tizenkettő” → „401” / „K12”; különben null
  function asNumber(text){
    let s = norm(text), k = false;
    const m = /^(kedvenc szam|kedvenc|ka|k)\s*(.*)$/.exec(s);
    if(m && m[2]){ const n = wordsToNum(m[2]); if(n !== null) return 'K' + n; }
    const n = wordsToNum(s);
    return n !== null ? n : null;
  }

  // ---- hasonlóság (szerkesztési távolság) ----
  function lev(a, b, max){
    if(Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for(let i = 1; i <= a.length; i++){
      const cur = [i]; let best = i;
      for(let j = 1; j <= b.length; j++){
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if(cur[j] < best) best = cur[j];
      }
      if(best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  const FILLER = /^(keresd meg|keress ra|keresd|keress|kerem|legyszi|legyen|jatszd|inditsd)\s+/;

  /**
   * KaraokeHang.attach({ input, button, vocabTexts, count })
   *   input       — a kereső mező
   *   button      — a 🎤 gomb (ha nincs felismerő, elrejti)
   *   vocabTexts  — szövegek (cím, előadó, mappa), ezekből készül a szókincs a javításhoz
   *   count(q)    — hány találatot ad a keresés erre a szövegre (0 = semmit)
   */
  function attach({ input, button, vocabTexts, count }){
    if(!button) return;
    if(!SR){ button.hidden = true; button.style.display = 'none'; return; }
    let vocab = null;
    const getVocab = () => {
      if(vocab) return vocab;
      const set = new Set();
      for(const t of vocabTexts()) for(const w of norm(t).split(' ')) if(w.length >= 3 && !/^\d+$/.test(w)) set.add(w);
      return (vocab = [...set]);
    };
    function fixWord(w){
      if(count(w) > 0) return w;
      const max = w.length <= 4 ? 1 : w.length <= 8 ? 2 : 3;
      let best = null, bd = max + 1;
      for(const v of getVocab()){ const d = lev(w, v, Math.min(max, bd)); if(d < bd){ bd = d; best = v; if(d === 0) break; } }
      return best;
    }
    // a felismert szövegből (több változatból) a legjobb keresőszöveg
    function bestQuery(alts){
      // szám vagy K szám: akkor is ez marad, ha (még) nincs ilyen dal — csak ha a szöveg maga nem egy dal címe
      for(const a of alts){ const n = asNumber(a); if(n !== null && count(n) > 0) return n; }
      { const n = asNumber(alts[0] || ''); if(n !== null && !(count(norm(alts[0])) > 0)) return n; }
      const cleaned = alts.map(a => norm(a).replace(FILLER, '')).filter(Boolean);
      for(const q of cleaned) if(count(q) > 0) return q;
      // szavanként javítva; két szomszédos szó összevonva is („neon ton” → „neoton”)
      const fixAll = t => {
        const out = [];
        for(const w of t){ const f = count(w) > 0 ? w : fixWord(w); if(f) out.push(f); }
        return out;
      };
      const solos = [];
      for(const q of cleaned){
        let t = q.split(' ');
        if(t.length > 1) t = t.filter(w => w !== 'a' && w !== 'az');
        const variants = [t];
        for(let i = 0; i + 1 < t.length; i++) variants.push([...t.slice(0, i), t[i] + t[i + 1], ...t.slice(i + 2)]);
        for(const v of variants){
          // összevont szónál csak akkor fogadjuk el, ha az összevont szó maga is (javítva) találatos
          const out = fixAll(v);
          if(out.length !== v.length) continue;
          const fq = out.join(' ');
          if(count(fq) > 0) return fq;
        }
        for(const w of fixAll(t)) solos.push(w);
      }
      // ha együtt nem ad találatot, a leghosszabb önálló találatos szó
      const solo = solos.filter(w => count(w) > 0).sort((a, b) => b.length - a.length)[0];
      if(solo) return solo;
      const n = asNumber(alts[0] || '');
      return n !== null ? n : (alts[0] || '');
    }

    let rec = null, listening = false, gotResult = false, oldPh = '';
    const setValue = v => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); };
    function stop(){ listening = false; button.classList.remove('listening'); button.textContent = '🎤'; input.placeholder = oldPh; }
    function start(){
      rec = new SR();
      rec.lang = 'hu-HU';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 5;
      gotResult = false;
      rec.onresult = e => {
        const r = e.results[e.results.length - 1];
        if(!r.isFinal){ input.value = r[0].transcript; return; }
        gotResult = true;
        const alts = [];
        for(let i = 0; i < r.length; i++) alts.push(r[i].transcript);
        setValue(bestQuery(alts));
      };
      rec.onerror = e => {
        stop();
        if(e.error === 'not-allowed' || e.error === 'service-not-allowed')
          alert('A mikrofon nincs engedélyezve. A böngésző címsorában (🔒 / kamera-mikrofon ikon) engedélyezd a mikrofont ennek az oldalnak.');
        else if(e.error === 'network') alert('A hangfelismeréshez internet kell.');
      };
      rec.onend = () => {
        const wasEmpty = !gotResult;
        stop();
        if(wasEmpty && input.value && !count(norm(input.value))) setValue(bestQuery([input.value]));
      };
      oldPh = input.placeholder;
      input.placeholder = '🎤 Mondd: előadó, cím vagy szám…';
      setValue('');
      listening = true; button.classList.add('listening'); button.textContent = '⏺';
      try { rec.start(); } catch(err){ stop(); }
    }
    // a gomb ne vegye el a fókuszt a keresőtől
    button.addEventListener('mousedown', e => e.preventDefault());
    button.addEventListener('click', () => { if(listening){ try { rec.stop(); } catch(e){} } else start(); });
  }

  window.KaraokeHang = { supported: !!SR, attach, asNumber, norm };
})();
