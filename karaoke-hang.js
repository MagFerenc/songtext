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
  // iPhone / iPad (az iPadOS asztali Safari-nak mutatja magát, ezért az érintőképernyőt is nézzük)
  const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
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
   *   navEnabled()— (nem kötelező) igaz, ha a keresés után a listát is hanggal lehet vezérelni
   *   onCommand(c, n) — 'up' | 'down' | 'nth' (n) | 'start' | 'cancel' | 'nav' (be/ki)
   */
  function attach({ input, button, vocabTexts, count, navEnabled, onCommand }){
    const none = { stopNav(){}, navActive: () => false };
    if(!button) return none;
    if(!SR){ button.hidden = true; button.style.display = 'none'; return none; }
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
      stopNav();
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
          alert(IOS
            ? 'A hangfelismerés nincs engedélyezve. iPhone-on: Beállítások → Általános → Billentyűzet → Diktálás bekapcsolása, és Beállítások → Safari → Mikrofon → Engedélyezés.'
            : 'A mikrofon nincs engedélyezve. A böngésző címsorában (🔒 / kamera-mikrofon ikon) engedélyezd a mikrofont ennek az oldalnak.');
        else if(e.error === 'network') alert('A hangfelismeréshez internet kell.');
      };
      rec.onend = () => {
        const wasEmpty = !gotResult;
        stop();
        if(wasEmpty && input.value && !count(norm(input.value))) setValue(bestQuery([input.value]));
        // találat van és be van kapcsolva → a lista hangvezérlése (fel / le / start / mégse)
        if(onCommand && navEnabled && navEnabled() && input.value && count(input.value) > 0) startNav();
      };
      oldPh = input.placeholder;
      input.placeholder = '🎤 Mondd: előadó, cím vagy szám…';
      setValue('');
      listening = true; button.classList.add('listening'); button.textContent = '⏺';
      try { rec.start(); } catch(err){ stop(); }
    }

    // ---- Lista hangvezérlése: a keresés után tovább figyel a parancsszavakra ----
    //   fel / le — a kijelölés mozgatása · „harmadik” / „három” — a 3. találat
    //   start — a kijelölt dal kiválasztása és indítása · mégse — kilépés
    //   „keresd …” — új keresés · 30 mp csend után magától kikapcsol
    const CMD = {
      up:     ['fel', 'fol', 'felfele', 'folfele', 'feljebb', 'foljebb', 'elozo', 'vissza', 'fen', 'fell'],
      down:   ['le', 'lefele', 'lejjebb', 'kovetkezo', 'tovabb', 'lent', 'lee'],
      start:  ['start', 'sztart', 'indit', 'inditsd', 'inditas', 'mehet', 'play', 'ezt', 'ok', 'oke', 'okay'],
      cancel: ['megse', 'vege', 'bezar', 'kilep', 'kilepes', 'cancel', 'megsem']
    };
    const ORD = ['elso', 'masodik', 'harmadik', 'negyedik', 'otodik', 'hatodik', 'hetedik', 'nyolcadik', 'kilencedik', 'tizedik'];
    const CARD = ['egy', 'ketto', 'harom', 'negy', 'ot', 'hat', 'het', 'nyolc', 'kilenc', 'tiz'];
    const cmdOf = w => { for(const k in CMD) if(CMD[k].includes(w)) return k; return null; };
    let nav = null, navTimer = null;
    function navTouch(){ clearTimeout(navTimer); navTimer = setTimeout(() => stopNav(), 30000); }
    // egy felismert mondatból a parancsok sorban („le le start” → 2× le, majd start)
    function handleCmd(alts){
      for(const a of alts){
        const t = norm(a);
        if(!t) continue;
        const ks = /^(keresd meg|keresd|keress ra|keress|kereses)\s+(.+)$/.exec(t);
        if(ks){ stopNav(); setValue(bestQuery([ks[2]])); if(count(input.value) > 0) startNav(); return true; }
        const words = t.split(' ');
        const n = ORD.indexOf(words[0]) >= 0 ? ORD.indexOf(words[0]) + 1
          : (words.length === 1 && CARD.indexOf(words[0]) >= 0) ? CARD.indexOf(words[0]) + 1
          : (words.length === 1 && /^\d{1,2}$/.test(words[0])) ? +words[0] : 0;
        if(n){ onCommand('nth', n); if(words.slice(1).some(w => cmdOf(w) === 'start')){ stopNav(); onCommand('start'); } return true; }
        const cmds = words.map(cmdOf);
        if(!cmds.length || cmds.some(c => !c)) continue;      // csak ha minden szó parancs (zaj kiszűrése)
        for(const c of cmds){
          if(c === 'start' || c === 'cancel'){ stopNav(); onCommand(c); return true; }
          onCommand(c);
        }
        return true;
      }
      return false;
    }
    // Azonnali feldolgozás: már a köztes (még nem végleges) felismerésből lépünk, szavanként.
    //   done = hány szót hajtottunk már végre ebből a mondatból, így a véglegesítéskor nem ismétlődik.
    // gyorsan mondva a felismerő összevonja: „lele” → le le, „felfel” → fel fel
    function splitRepeat(w){
      const out = []; let p = 0;
      while(p < w.length){
        const t = ['fel', 'fol', 'le'].find(x => w.startsWith(x, p));
        if(!t) return null;
        out.push(t); p += t.length;
      }
      return out.length > 1 ? out : null;
    }
    function cmdWord(w, alone){
      const c = cmdOf(w); if(c) return { c };
      const o = ORD.indexOf(w); if(o >= 0) return { c: 'nth', n: o + 1 };
      if(alone){
        const k = CARD.indexOf(w); if(k >= 0) return { c: 'nth', n: k + 1 };
        if(/^\d{1,2}$/.test(w)) return { c: 'nth', n: +w };
      }
      return null;
    }
    function startNav(){
      stopNav();
      const me = { on: true, r: null };
      nav = me;
      let done = 0;
      const run = (x) => {
        if(x.c === 'start' || x.c === 'cancel'){ stopNav(); onCommand(x.c); return false; }
        onCommand(x.c, x.n); navTouch(); return true;
      };
      function listen(){
        const r = new SR();
        me.r = r; done = 0;
        // iPhone / iPad (Safari, és az ottani Chrome is): folyamatos mód — ott jól működik, és így nem kér újra
        //   meg újra mikrofon-engedélyt. Androidon a folyamatos mód hibás (ismétli a korábbi szavakat),
        //   ezért ott mondatonként indul újra, szünet nélkül.
        r.lang = 'hu-HU'; r.continuous = IOS; r.interimResults = true; r.maxAlternatives = 5;
        let kTimer = null;
        r.onresult = e => {
          if(nav !== me) return;
          // A szöveg: Androidon (Chrome) csak az utolsó darab — a Chrome a korábbi darabokat ismételve is
          //   visszaküldi („le”, „le le” …), összefűzve sok „le” lenne belőle.
          //   iPhone-on a teljes eddigi szöveg, de a halmozódó (előzőt megismétlő) darabok nélkül.
          let full = '';
          if(!IOS) full = e.results[e.results.length - 1][0].transcript;
          else {
            const parts = [];
            for(let k = 0; k < e.results.length; k++) parts.push(norm(e.results[k][0].transcript));
            full = parts.filter((p, k) => !parts.slice(k + 1).some(q => q.length > p.length && q.startsWith(p))).join(' ');
          }
          const res = e.results[e.results.length - 1], fin = res.isFinal;
          const words = norm(full).split(' ').filter(Boolean)
            .flatMap(w => cmdOf(w) ? [w] : (splitRepeat(w) || [w]));
          if(done > words.length) done = words.length;   // a felismerő utólag összevont szavakat
          // „keresd …”: új keresés — ha a mondat véget ért, vagy 1,2 mp-ig nem változik a szöveg
          if(done < words.length && /^keres/.test(words[done])){
            clearTimeout(kTimer);
            const go = () => {
              const rest = words.slice(done).join(' ');
              done = words.length;
              const alts = [rest];
              if(e.results.length === 1) for(let k = 1; k < res.length; k++) alts.push(res[k].transcript);
              if(handleCmd(alts)) navTouch();
            };
            if(fin) go(); else if(words.length > done + 1) kTimer = setTimeout(() => { if(nav === me) go(); }, 1200);
            return;
          }
          let steps = 0;                        // biztonsági korlát: egy felismerésre legfeljebb 3 lépés
          for(let w = done; w < words.length; w++){
            const last = w === words.length - 1;
            const x = cmdWord(words[w], words.length === 1 && fin);
            if(!x){
              if(last && !fin) return;          // lehet, hogy még alakul (pl. „lej…” → „lejjebb”)
              // egyszavas, végleges, nem parancs: a felismerő többi változata hátha parancs („lé” → „le”)
              if(fin && done === 0 && words.length === 1 && e.results.length === 1){
                const alts = []; for(let k = 1; k < res.length; k++) alts.push(res[k].transcript);
                if(alts.length && handleCmd(alts)) navTouch();
              }
              done = w + 1; continue;           // nem parancs szó: kimarad, a többi parancs ettől még megy
            }
            done = w + 1;
            if((x.c === 'up' || x.c === 'down') && ++steps > 3) continue;
            if(!run(x) || nav !== me) return;
          }
        };
        r.onerror = e => { if(e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'network') stopNav(); };
        // mondat vége / csend: azonnal újra figyel, amíg a mód tart
        r.onend = () => { if(nav === me && me.on){ try { listen(); } catch(e){ stopNav(); } } };
        r.start();
      }
      button.classList.add('nav'); button.textContent = '🗣';
      button.title = 'Hangvezérlés: fel / le / start / mégse — koppints a kikapcsoláshoz';
      onCommand('nav', true);
      navTouch();
      try { listen(); } catch(e){ stopNav(); }
    }
    function stopNav(){
      clearTimeout(navTimer);
      const me = nav; if(!me) return;
      nav = null; me.on = false;
      try { me.r.abort(); } catch(e){}
      button.classList.remove('nav'); button.textContent = '🎤';
      button.title = 'Hangos keresés: mondd be az előadót, a címet vagy a számot';
      onCommand('nav', false);
    }

    // a gomb ne vegye el a fókuszt a keresőtől
    button.addEventListener('mousedown', e => e.preventDefault());
    button.addEventListener('click', () => {
      if(nav){ stopNav(); return; }                     // hangvezérlés közben: koppintás = kikapcsolás
      if(listening){ try { rec.stop(); } catch(e){} } else start();
    });
    return { stopNav, navActive: () => !!nav };
  }

  window.KaraokeHang = { supported: !!SR, attach, asNumber, norm };
})();
