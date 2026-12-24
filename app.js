// HK 18 Go! — app.js (v8.4: S06 mission bar, mobile clue locator, stamp celebration modal)
// Depends on classic globals loaded from data.js:
// MAP_CANDIDATES, SPEEDS, D_P2, D_ACTIVE, ADDONS, LM

const KEY = 'hk18go_v8_state';

const CORE_COUNT = LM.length;
const ADDON_LIST = Object.values(ADDONS);
const ADDON_COUNT = ADDON_LIST.length;
const TOTAL_STOPS = CORE_COUNT + ADDON_COUNT;

const DEF = {
  lang: 'zh',
  persona: 'visitor',
  th: 'light',
  ts: 1,
  rm: false,
  ai: 'ask',
  sp: 1.0,
  voiceURI: '',
  found: {},
  lmStamps: {},
  addonStamps: {},
  stamps: {},
  fav: {},
  mapView: 'map',
  planDist: 'auto',
  planSubArea: 'auto',
  planWho: 'family',
  planTime: 'half',
  planVibe: 'heritage',
  planReady: false,
  planRoute: null
};

const loadState = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      const merged = Object.assign(JSON.parse(JSON.stringify(DEF)), raw);
      if (!SPEEDS.includes(Number(merged.sp))) merged.sp = 1.0;
      if (merged.planTime !== 'half' && merged.planTime !== 'full') merged.planTime = 'half';
      if (!['auto', 'cheung_chau', 'tai_o', 'mui_wo'].includes(merged.planSubArea)) merged.planSubArea = 'auto';
      return merged;
    }
  } catch (e) {}
  return JSON.parse(JSON.stringify(DEF));
};

const S = loadState();

const UI = {
  sc: 'S01',
  prevSc: 'S02',
  dc: 'CW',
  lmid: 'cw1',
  pinIdx: 0,
  lens: 0,
  modal: null,
  modalCtx: '',
  addonId: '',
  hintLv: 0,
  hintedPin: -1,
  mapIdx: 0,
  mapFailed: false,
  clrPassArmed: false,
  clrAllArmed: false,
  speakPlaying: false,
  voiceListening: false,
  voiceHeard: '',
  voices: [],
  regenSeed: 0,
  stampModalInfo: null,
  flashPinIdx: -1
};

const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch (e) {}
};

// Respect OS prefers-reduced-motion on first boot if user hasn't toggled yet
try {
  if (localStorage.getItem(KEY) === null && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    S.rm = true;
  }
} catch (e) {}

// ─── HELPERS ───
const T = (zh, en) => (S.lang === 'zh' ? zh : en);
const E = s => String(s || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const getD = id => D_ACTIVE.find(x => x.id === id);
const getLM = id => LM.find(x => x.id === id);
const getAddon = id => ADDONS[id] || null;
const getStop = id => getLM(id) || getAddon(id);

const getDLMs = d => {
  const dist = getD(d);
  return dist && dist.order ? dist.order.map(id => getLM(id)).filter(Boolean) : LM.filter(x => x.d === d);
};

const foundArr = lmid => {
  if (!Array.isArray(S.found[lmid])) S.found[lmid] = [];
  return S.found[lmid];
};

const isLMStamped = lmid => !!S.lmStamps[lmid];
const lmDone = lmid => foundArr(lmid).length >= 3 || isLMStamped(lmid);
const distDoneCount = did => getDLMs(did).filter(x => lmDone(x.id)).length;
const isDistrictStamped = did => !!S.stamps[did];
const stampedCount = () => D_ACTIVE.filter(d => isDistrictStamped(d.id)).length;
const canStampDistrict = did => !S.stamps[did] && distDoneCount(did) >= 3;
const totalAddonStamps = () => ADDON_LIST.filter(a => !!S.addonStamps[a.id]).length;
const totalLMStamps = () => LM.filter(x => isLMStamped(x.id)).length;

const todayISO = () => new Date().toISOString().slice(0, 10);

const syncDistrictAutoStamp = did => {
  if (!S.stamps[did] && distDoneCount(did) >= 3) {
    S.stamps[did] = todayISO();
  }
};

const hasURL = url => Boolean(url && String(url).trim());

const parseSourceMeta = url => {
  if (!hasURL(url)) {
    return { domain: '', nameZh: '待補官方連結', nameEn: 'Official URL pending' };
  }
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch (e) {
    const m = String(url || '').match(/https?:\/\/([^/]+)/i);
    host = m ? m[1].replace(/^www\./, '') : 'official-source';
  }
  if (host.includes('discoverhongkong.com')) {
    return {
      domain: host,
      nameZh: '香港旅遊發展局 Discover Hong Kong',
      nameEn: 'Discover Hong Kong (HKTB)'
    };
  }
  if (host.includes('gohk.gov.hk')) {
    return {
      domain: host,
      nameZh: '香港特別行政區政府 GoHK',
      nameEn: 'GoHK (HKSAR Government)'
    };
  }
  if (host.includes('amo.gov.hk')) {
    return {
      domain: host,
      nameZh: '古物古蹟辦事處（AMO）',
      nameEn: 'Antiquities and Monuments Office (AMO)'
    };
  }
  return { domain: host, nameZh: host, nameEn: host };
};

const sourceLinkPillHTML = url => {
  if (!hasURL(url)) {
    return `<span class="badge">${T('待補官方連結', 'Official URL pending')}</span>`;
  }
  const src = parseSourceMeta(url);
  return `<a class="scale-sm" href="${E(url)}" target="_blank" rel="noopener">${E(src.domain)} ↗</a>`;
};

const sourceNoteHTML = (url, creditZh, creditEn, compact = false) => {
  const hasCredit = Boolean((creditZh && creditZh.trim()) || (creditEn && creditEn.trim()));
  if (!hasURL(url)) {
    return `<div class="source-bar scale-sm">
      <div class="row between" style="gap:8px">
        <strong>${T('官方參考連結：', 'Official Reference: ')}<span class="badge">${T('待補官方連結', 'Official URL pending')}</span></strong>
      </div>
      ${hasCredit
        ? `<div class="muted">${E(T(creditZh, creditEn))}</div>`
        : (!compact ? `<div class="muted">${T('本地離線圖片僅供學術專題展示；官方參考連結將於核實後補上。', 'Local image asset is bundled for offline academic demo; verified official link pending.')}</div>` : '')}
    </div>`;
  }
  const src = parseSourceMeta(url);
  return `<div class="source-bar scale-sm">
    <div class="row between" style="gap:8px">
      <strong>${T('資料及官方頁面來源：', 'Official Source: ')}<a href="${E(url)}" target="_blank" rel="noopener">${E(T(src.nameZh, src.nameEn))} (${E(src.domain)}) ↗</a></strong>
    </div>
    ${hasCredit
      ? `<div class="muted">${E(T(creditZh, creditEn))}</div>`
      : (!compact ? `<div class="muted">${T('本地離線圖片僅供學術專題展示；請按上方官方連結核實最新資料及圖片原出處。', 'Local image asset is bundled for offline academic demo; please verify latest details and asset origins via the official link above.')}</div>` : '')}
  </div>`;
};

let toastTimer = null;
const showToast = msg => {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3200);
};

const focusMainHeading = () => {
  requestAnimationFrame(() => {
    const h = document.querySelector('main h1[tabindex="-1"]');
    if (h) {
      try {
        h.focus({ preventScroll: true });
      } catch (e) {
        h.focus();
      }
    }
  });
};

// ─── IMAGE FALLBACKS & MAP LOADER ───
window.__imgFallback = (img, cat, label) => {
  const tries = Number(img.dataset.t || '0');
  const raw = img.getAttribute('src') || '';
  if (tries === 0) {
    img.dataset.t = '1';
    if (raw.includes('/CW/')) {
      img.src = raw.replace('/CW/', '/C&W/');
      return;
    }
    if (raw.includes('/C&W/')) {
      img.src = raw.replace('/C&W/', '/CW/');
      return;
    }
    if (/^assets\/(ST|ISL|CW|YTM)\//i.test(raw)) {
      img.src = raw.replace(/^assets\/(ST|ISL|CW|YTM)\//i, 'assets/');
      return;
    }
  }
  const fb = document.createElement('div');
  fb.className = 'img-fallback ab-' + (cat || 'heritage');
  const ico = cat === 'photo' ? '📸' : cat === 'slow' ? '🌊' : '🏛';
  fb.setAttribute('role', 'img');
  fb.setAttribute('aria-label', label || '');
  fb.innerHTML = `<div style="font-size:1.75rem;line-height:1">${ico}</div><div style="font-weight:700;font-size:.86rem">${E(label || '')}</div>`;
  img.replaceWith(fb);
};

window.__bannerFallback = img => {
  if (!img.dataset.t) {
    img.dataset.t = '1';
    const raw = img.getAttribute('src') || '';
    if (raw.includes('/CW/')) {
      img.src = raw.replace('/CW/', '/C&W/');
      return;
    }
    if (raw.includes('/C&W/')) {
      img.src = raw.replace('/C&W/', '/CW/');
      return;
    }
  }
  img.style.display = 'none';
};

window.__mapErr = () => {
  UI.mapIdx++;
  if (UI.mapIdx < MAP_CANDIDATES.length) {
    const el = document.getElementById('hkMapImg');
    if (el) {
      el.src = MAP_CANDIDATES[UI.mapIdx];
      return;
    }
  }
  UI.mapFailed = true;
  render(true);
};

// ─── CURATED SPEECH SYNTHESIS (MAX 2 PER LANGUAGE + AUTO) ───
const NS = !('speechSynthesis' in window);
let speakTimer = null;

const loadVoices = () => {
  if (!NS) {
    try {
      UI.voices = speechSynthesis.getVoices() || [];
    } catch (e) {}
  }
};

if (!NS) {
  loadVoices();
  if (typeof speechSynthesis.onvoiceschanged !== 'undefined') {
    speechSynthesis.onvoiceschanged = () => {
      loadVoices();
      if (UI.sc === 'S10') render(true);
    };
  }
}

const cleanVoiceName = name => String(name || '')
  .replace(/Microsoft\s+/gi, '')
  .replace(/Google\s+/gi, '')
  .replace(/Apple\s+/gi, '')
  .replace(/\s+Online\s*\(Natural\)/gi, '')
  .replace(/\s*\(Natural\)/gi, '')
  .replace(/\s*-\s*(Chinese|Cantonese|Mandarin|English).*$/gi, '')
  .replace(/\s*\([^)]*\)/g, '')
  .trim()
  .slice(0, 18) || 'Voice';

const dedupePick2 = (list, preferFn) => {
  const sorted = [...list].sort((a, b) => {
    const offDiff = (b.localService ? 1 : 0) - (a.localService ? 1 : 0);
    if (offDiff !== 0) return offDiff;
    return (preferFn ? preferFn(b) - preferFn(a) : 0);
  });
  const picked = [];
  const seen = new Set();
  for (const v of sorted) {
    const key = cleanVoiceName(v.name).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(v);
    if (picked.length >= 2) break;
  }
  return picked;
};

const getCuratedVoices = () => {
  loadVoices();
  const all = UI.voices || [];

  const yueRaw = all.filter(v => /^(zh[-_]HK|yue)/i.test(v.lang) || /canton|hong\s*kong|sin[-\s]?ji|wan[-\s]?lung|hiu[-\s]?gaai|danny|tracy/i.test(v.name));
  const cmnRaw = all.filter(v => /^(zh[-_](TW|CN)|cmn)/i.test(v.lang) && !yueRaw.includes(v) && !/liaoning|shaanxi|sichuan|shandong|henan|hunan|wuu|nan/i.test(v.lang + ' ' + v.name));
  const engRaw = all.filter(v => /^en[-_](HK|GB|US|AU|CA)/i.test(v.lang) || /^en$/i.test(v.lang));

  const yue = dedupePick2(yueRaw, v => (/zh[-_]HK|yue/i.test(v.lang) ? 2 : 0));
  const cmn = dedupePick2(cmnRaw, v => (/zh[-_]TW/i.test(v.lang) ? 2 : /zh[-_]CN/i.test(v.lang) ? 1 : 0));
  const eng = dedupePick2(engRaw, v => (/en[-_]HK/i.test(v.lang) ? 3 : /en[-_]GB/i.test(v.lang) ? 2 : /en[-_]US/i.test(v.lang) ? 1 : 0));

  const formatOpt = (v, grpZh, grpEn) => {
    const cname = cleanVoiceName(v.name);
    const modeTag = v.localService ? T('離線', 'Offline') : T('網上', 'Online');
    return {
      voice: v,
      uri: v.voiceURI,
      labelZh: `${grpZh} · ${cname}（${modeTag}）`,
      labelEn: `${grpEn} · ${cname} (${modeTag})`
    };
  };

  return [
    ...yue.map(v => formatOpt(v, '廣東話', 'Cantonese')),
    ...cmn.map(v => formatOpt(v, '國語／普通話', 'Mandarin')),
    ...eng.map(v => formatOpt(v, 'English', 'English'))
  ];
};

const pickActiveVoice = langCode => {
  loadVoices();
  if (S.voiceURI) {
    const exact = UI.voices.find(v => v.voiceURI === S.voiceURI);
    if (exact) return exact;
  }
  const curated = getCuratedVoices();
  if (langCode.startsWith('zh')) {
    const yue = curated.find(c => /^(zh[-_]HK|yue)/i.test(c.voice.lang) || /canton|hong\s*kong/i.test(c.voice.name));
    if (yue) return yue.voice;
    const cmn = curated.find(c => /^zh/i.test(c.voice.lang));
    if (cmn) return cmn.voice;
  } else {
    const eng = curated.find(c => /^en/i.test(c.voice.lang));
    if (eng) return eng.voice;
  }
  return null;
};

const stopSpeech = () => {
  clearTimeout(speakTimer);
  try {
    if (!NS) speechSynthesis.cancel();
  } catch (e) {}
  UI.speakPlaying = false;
};

const speakText = (txt, lang) => {
  if (NS) {
    UI.speakPlaying = false;
    showToast(T('此裝置未支援離線語音朗讀，請直接閱讀下方文字故事。', 'Offline speech synthesis is unavailable here; please read the story text directly.'));
    return;
  }
  clearTimeout(speakTimer);
  try {
    speechSynthesis.cancel();
  } catch (e) {}
  UI.speakPlaying = true;
  speakTimer = setTimeout(() => {
    try {
      const u = new SpeechSynthesisUtterance(txt);
      const chosen = pickActiveVoice(lang);
      if (chosen) {
        u.voice = chosen;
        u.lang = chosen.lang;
      } else {
        u.lang = lang;
      }
      u.rate = Number(S.sp) || 1.0;
      u.onend = () => {
        UI.speakPlaying = false;
        render(true);
      };
      u.onerror = () => {
        UI.speakPlaying = false;
        showToast(T('瀏覽器未能啟動離線語音引擎，請直接閱讀故事文字。', 'Browser speech engine unavailable offline—please read the text card directly.'));
        render(true);
      };
      speechSynthesis.speak(u);
      const vName = chosen ? cleanVoiceName(chosen.name) : lang;
      showToast(T(`以 ${u.rate}x 朗讀（${vName}）`, `Reading at ${u.rate}x (${vName})`));
    } catch (e) {
      UI.speakPlaying = false;
      showToast(T('語音朗讀無法啟動，請直接閱讀文字內容。', 'Could not start speech narration; please read text directly.'));
    }
  }, 90);
};

// ─── WEIGHTED RULE-BASED AI ROUTE PLANNER + ISLAND SUB-AREAS + PLAYER AGENCY ───
const getDistrictPool = (did, subArea = 'auto') => {
  const all = [
    ...getDLMs(did).map(x => x.id),
    ...ADDON_LIST.filter(a => a.d === did).map(a => a.id)
  ];
  if (did === 'ISL' && subArea && subArea !== 'auto') {
    return all.filter(id => getStop(id)?.subArea === subArea);
  }
  return all;
};

const getStopCat = id => {
  const lm = getLM(id);
  if (lm) return lm.tags[0] || 'heritage';
  const ad = getAddon(id);
  return ad ? ad.cat : 'heritage';
};

const isHighSteps = stop => stop && (stop.steps === 'high' || stop.flat === false);

const scoreStopForPlan = (id, who, vibe, variant = 0) => {
  const stop = getStop(id);
  if (!stop) return -999;
  const isCore = !!getLM(id);
  const tags = stop.tags || [];
  let score = isCore ? 1 : 0; // Low baseline core-POI bonus so theme tags drive selection

  if (vibe === 'heritage') {
    if (tags.includes('heritage')) score += 9;
    if (tags.includes('street')) score += 2;
    if (tags.includes('waterfront')) score += 1;
  } else if (vibe === 'photo') {
    if (tags.includes('street')) score += 8;
    if (tags.includes('photo')) score += 6;
    if (tags.includes('waterfront')) score += 2;
  } else {
    // slow / waterfront
    if (tags.includes('waterfront')) score += 9;
    if (tags.includes('slow')) score += 7;
    if (tags.includes('street')) score -= 2;
  }

  if (who === 'senior') {
    if (stop.steps === 'high') score -= 35;
    else if (stop.steps === 'medium' || !stop.flat) score -= 18;
    else if (stop.flat && stop.steps === 'none') score += 5;
  } else if (who === 'family') {
    if (stop.steps === 'high') score -= 5;
    else if (stop.flat) score += 2;
  } else if (who === 'solo') {
    if (tags.includes('street') || tags.includes('photo')) score += 2;
  }

  // Deterministic variation for Regenerate without breaking theme priorities
  if (variant > 0) {
    const hash = id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    score += ((hash + variant * 3) % 3);
  }
  return score;
};

const buildWhyReason = (id, distId, who, vibe) => {
  const stop = getStop(id);
  if (!stop) return { zh: '同區精選站點', en: 'Curated in-district stop' };

  const slopeZh = stop.steps === 'high'
    ? '需行較多陡斜石級（如萬佛寺 400+ 級／石板街斜級）'
    : (!stop.flat ? '含部分斜坡或石級，請著防滑鞋' : '路面大致平坦好行');
  const slopeEn = stop.steps === 'high'
    ? 'involves steep stair climbs (e.g. 400+ steps / steep slabs)'
    : (!stop.flat ? 'includes moderate slopes/steps (wear grippy shoes)' : 'largely flat, step-friendly walking');

  const vibeMapZh = { heritage: '古蹟歷史文化', photo: '街景影相打卡', slow: '海濱／河畔慢活' };
  const vibeMapEn = { heritage: 'Heritage & History', photo: 'Scenic Photo Spots', slow: 'Waterfront / Calm' };

  const geoNote = {
    cw_pier: { zh: '位於堅尼地城西端海旁，可由中環／上環搭一小段港鐵或電車順遊。', en: 'At Kennedy Town’s western edge—pair via a brief MTR or tram hop from Central/Sheung Wan.' },
    ytm_wk: { zh: '位於西九文化區海濱，適合與尖沙咀海旁串連散步。', en: 'Waterfront lawn at West Kowloon—pairs cleanly with the Tsim Sha Tsui harbourfront.' },
    st_ttb: { zh: '位於沙田站後排頭村山坡（由沙田站步行約 10–15 分鐘至山腳），不跨往馬鞍山。', en: 'Behind Sha Tin Station via Pai Tau Village (~10–15 min walk to trailhead), staying strictly in Sha Tin.' },
    st_wonguk: { zh: '位於城門河畔圓洲角公園旁，由沙田公園沿河步行約 15–20 分鐘即達。（官方公告：由 2026 年 12 月 7 日起暫停開放進行保養工程，預計 2027 年第二季重開，只可於外圍公園散步觀賞）', en: 'Along the Shing Mun River beside Yuen Chau Kok Park (~15–20 min flat walk from Sha Tin Park). Official notice: interior closed from 7 Dec 2026 for maintenance (est. reopening Q2 2027); exterior & park remain viewable.' },
    isl2: { zh: '屬大嶼山梅窩海灣，同銀礦洞／瀑布組成半日單區慢活圈（不混入大澳）。', en: 'Located in Mui Wo (Lantau)—pairs cleanly with Silvermine Cave & Waterfall without mixing Tai O.' },
    isl1: { zh: '屬大嶼山大澳水鄉，與楊侯古廟及大澳文物酒店可村內步行串連。', en: 'Inside Tai O village—links on foot with Yeung Hau Temple and Tai O Heritage Hotel.' },
    isl_taio_temple: { zh: '緊鄰大澳棚屋水道，步行即可到達。', en: 'Walkable straight from Tai O stilt-house footbridges.' },
    isl_tohotel: { zh: '沿石仔埗街平坦海旁由棚屋步行約 15 分鐘即達。', en: 'A ~15-minute flat seaside walk along Shek Tsai Po Street from Tai O’s stilt houses.' },
    isl_smcave: { zh: '由梅窩銀礦灣沿平坦鄉村小徑及樹蔭路步入山谷。', en: 'Gentle shaded valley path inland from Mui Wo’s Silvermine Bay.' },
    isl3: { zh: '屬無私家車長洲小島，北帝廟、海傍與東灣泳灘可全程步行串連。', en: 'Car-free Cheung Chau island—Pak Tai Temple, promenade & Tung Wan Beach walk together.' },
    isl_cc_paktai: { zh: '位於長洲碼頭旁北社街，適合做長洲起點。', en: 'Minutes on foot from Cheung Chau pier along flat Pak She Street.' },
    isl_cc_beach: { zh: '穿過長洲平坦小巷即可到達東灣泳灘。', en: 'A brief flat alley walk across Cheung Chau from the waterfront.' }
  };

  const specific = geoNote[id];
  const compZh = who === 'senior'
    ? (stop.flat ? '符合「長輩／無障礙優先」篩選。' : '提醒：較多梯級，可視體力按「換一換」或略過。')
    : (who === 'family' ? '適合親子同行慢慢發掘。' : '適合獨遊深度觀察。');
  const compEn = who === 'senior'
    ? (stop.flat ? 'Matches Senior / Step-Free preference.' : 'Note: includes steps—replace or skip anytime if needed.')
    : (who === 'family' ? 'Great pace for families.' : 'Ideal for solo unhurried exploration.');

  return {
    zh: `配合「${vibeMapZh[vibe]}」主題；${slopeZh}。${compZh}${specific ? ' ' + specific.zh : ''}`,
    en: `Fits “${vibeMapEn[vibe]}” theme; ${slopeEn}. ${compEn}${specific ? ' ' + specific.en : ''}`
  };
};

function resolveIslandRoute(subAreaPref, who, time, vibe, variant = 0) {
  let sub = subAreaPref;
  let autoNoteZh = '';
  let autoNoteEn = '';

  if (sub === 'auto') {
    if (vibe === 'photo') sub = 'cheung_chau';
    else if (vibe === 'heritage') sub = 'tai_o';
    else sub = 'mui_wo';
  }

  const islNames = {
    cheung_chau: { zh: '長洲', en: 'Cheung Chau' },
    tai_o: { zh: '大澳', en: 'Tai O' },
    mui_wo: { zh: '梅窩', en: 'Mui Wo' }
  };

  if (sub === 'mui_wo') {
    const ids = ['isl2', 'isl_smcave'];
    autoNoteZh = time === 'full'
      ? '為切合真實交通，每日集中單一島嶼／村落（絕不將梅窩與大澳混成步行路線）。梅窩精選 2 個平緩慢活站點（銀礦灣 → 銀礦洞及銀礦瀑布），適合悠閒慢行。'
      : '已鎖定「梅窩」單一海灣慢活路線（銀礦灣 → 銀礦洞及銀礦瀑布），絕不跨區混入大澳或長洲。';
    autoNoteEn = time === 'full'
      ? 'For realistic island travel, each day stays on ONE island/village (never mixing Mui Wo and Tai O). Mui Wo offers 2 calm stops (Silvermine Bay → Cave & Waterfall).'
      : 'Locked to Mui Wo alone (Silvermine Bay → Silvermine Cave & Waterfall) without mixing Tai O or Cheung Chau.';
    return { sub, ids, warnZh: autoNoteZh, warnEn: autoNoteEn };
  }

  const baseOrder = sub === 'cheung_chau'
    ? ['isl_cc_paktai', 'isl3', 'isl_cc_beach']
    : ['isl_taio_temple', 'isl1', 'isl_tohotel'];

  let ids = [...baseOrder];
  const isManual3StopLock = subAreaPref !== 'auto' && time === 'full';

  if (subAreaPref === 'auto') {
    if (time === 'half') {
      ids = sub === 'cheung_chau' ? ['isl_cc_paktai', 'isl3'] : ['isl_taio_temple', 'isl1'];
    }
    autoNoteZh = `為切合真實離島交通，每日只集中單一島嶼／村落：已按主題配對「${islNames[sub].zh}」（絕不混搭梅窩與大澳）。`;
    autoNoteEn = `For realistic island travel, each day focuses on ONE island/village: paired with ${islNames[sub].en} for this theme (never mixing Mui Wo & Tai O).`;
  } else if (isManual3StopLock) {
    // Reorder starting stop & pacing advice to match the chosen theme
    if (sub === 'cheung_chau') {
      if (vibe === 'heritage') ids = ['isl_cc_paktai', 'isl3', 'isl_cc_beach'];
      else if (vibe === 'photo') ids = ['isl3', 'isl_cc_beach', 'isl_cc_paktai'];
      else ids = ['isl_cc_beach', 'isl3', 'isl_cc_paktai'];
    } else {
      if (vibe === 'heritage') ids = ['isl_taio_temple', 'isl1', 'isl_tohotel'];
      else if (vibe === 'photo') ids = ['isl1', 'isl_tohotel', 'isl_taio_temple'];
      else ids = ['isl_tohotel', 'isl1', 'isl_taio_temple'];
    }
    const paceMapZh = { heritage: '古蹟節奏（由歷史建築出發）', photo: '取景節奏（先赴開揚地標光線）', slow: '慢活節奏（由海濱休憩點展開）' };
    const paceMapEn = { heritage: 'heritage-first pacing', photo: 'photo-first lighting order', slow: 'relaxed waterfront-first pacing' };
    autoNoteZh = `${islNames[sub].zh}合共有 3 個站點；因你選擇全日 3 站，已包含全部 3 站並按「${paceMapZh[vibe]}」調整起點順序。`;
    autoNoteEn = `${islNames[sub].en} has 3 curated stops total; all 3 are included and reordered for ${paceMapEn[vibe]}.`;
  } else {
    // Manual lock + half day (2 stops)
    const pool = getDistrictPool('ISL', sub);
    ids = [...pool].sort((a, b) => scoreStopForPlan(b, who, vibe, variant) - scoreStopForPlan(a, who, vibe, variant)).slice(0, 2);
    autoNoteZh = `已鎖定「${islNames[sub].zh}」單島／單村半日步行圈，絕不跨島或搭巴士趕場。`;
    autoNoteEn = `Locked to a walkable half-day loop inside ${islNames[sub].en} with zero cross-island rushing.`;
  }

  return { sub, ids, warnZh: autoNoteZh, warnEn: autoNoteEn };
}

function computeBaselineStops(distPref, subAreaPref, who, time, vibe, variant = 0) {
  let distId = distPref;
  let pickedWhy = { zh: '', en: '' };
  if (distPref === 'auto') {
    if (vibe === 'slow') {
      distId = 'ST';
      pickedWhy = { zh: '按「海濱／河畔慢活」揀選沙田：城門河谷地勢平坦，適合分段慢行。', en: 'Matched Waterfront/Calm to flat Sha Tin valley for unhurried strolling.' };
    } else if (vibe === 'photo') {
      distId = 'YTM';
      pickedWhy = { zh: '按「街景影相打卡」揀選油尖旺：市集與維港天際線對比鮮明。', en: 'Matched Photo Spots to Yau Tsim Mong’s vivid market and harbour contrasts.' };
    } else {
      distId = 'CW';
      pickedWhy = { zh: '按「古蹟歷史文化」揀選中西區：舊中環步行圈古蹟集中。', en: 'Matched Heritage to Central & Western’s dense historic core.' };
    }
  } else {
    pickedWhy = { zh: '已鎖定喺你指定地區內編排，並可自由釘選、換站、排序或略過。', en: 'Locked to your selected district with full pin, replace, reorder & skip agency.' };
  }

  const targetCount = time === 'half' ? 2 : 3;
  let ids = [];
  let warnZh = '';
  let warnEn = '';
  let activeSubArea = 'auto';

  if (distId === 'ISL') {
    const islRes = resolveIslandRoute(subAreaPref, who, time, vibe, variant);
    ids = islRes.ids;
    warnZh = islRes.warnZh;
    warnEn = islRes.warnEn;
    activeSubArea = islRes.sub;
  } else {
    const pool = getDistrictPool(distId);
    const ranked = [...pool].sort((a, b) => scoreStopForPlan(b, who, vibe, variant) - scoreStopForPlan(a, who, vibe, variant));
    ids = ranked.slice(0, targetCount);

    if (who === 'senior' && ids.every(id => getStop(id)?.flat)) {
      const skippedSteep = pool.filter(id => isHighSteps(getStop(id)));
      if (skippedSteep.length) {
        const namesZh = skippedSteep.map(id => getStop(id).zh).join('、');
        const namesEn = skippedSteep.map(id => getStop(id).en).join(', ');
        warnZh = `已為長輩／無障礙優先自動避開多石級路段（${namesZh}），優先編排平坦好行站點。`;
        warnEn = `Automatically steered clear of steep steps (${namesEn}) for Senior / Step-Free comfort.`;
      }
    } else if (ids.some(id => getStop(id)?.steps === 'high')) {
      warnZh = '行程包含較多石級地標（如石板街或萬佛寺 400+ 級），請穿著防滑平底鞋並量力而為。';
      warnEn = 'Includes a steep stepped stop (e.g. Pottinger Street or 400+ steps at Ten Thousand Buddhas Monastery)—wear grippy flat shoes.';
    }

    if (distId === 'CW' && ids.includes('cw_pier') && !warnZh) {
      warnZh = '卑路乍灣海濱長廊位於堅尼地城西端，由中環／上環乘一小段港鐵或電車即可接駁。';
      warnEn = 'Belcher Bay Promenade sits at Kennedy Town’s western edge—take a short MTR or tram ride from Central/Sheung Wan.';
    } else if (distId === 'YTM' && ids.includes('ytm1') && (ids.includes('ytm3') || ids.includes('ytm_ave') || ids.includes('ytm_wk')) && !warnZh) {
      warnZh = '油麻地（果欄／玉器市場）與尖沙咀／西九海濱屬兩個步行圈，中間建議乘短途港鐵或巴士。';
      warnEn = 'Yau Ma Tei and Tsim Sha Tsui / West Kowloon form two walking clusters—allow a short MTR or bus hop between them.';
    }
  }

  return { distId, activeSubArea, pickedWhy, warnZh, warnEn, ids };
}

function generatePlanRoute(preservePinned = false) {
  const existing = S.planRoute;
  if (preservePinned && existing) {
    UI.regenSeed = (UI.regenSeed || 0) + 1;
  }
  const base = computeBaselineStops(S.planDist, S.planSubArea, S.planWho, S.planTime, S.planVibe, UI.regenSeed);
  const targetCount = base.distId === 'ISL' && base.activeSubArea === 'mui_wo'
    ? 2
    : (S.planTime === 'half' ? 2 : 3);

  let finalItems = [];
  if (preservePinned && existing && existing.distId === base.distId) {
    const pinnedItems = existing.items.filter(it => {
      if (!it.pinned) return false;
      if (base.distId === 'ISL') return getStop(it.id)?.subArea === base.activeSubArea;
      return true;
    });
    const pool = getDistrictPool(base.distId, base.distId === 'ISL' ? base.activeSubArea : 'auto');
    const candidateIds = [...base.ids, ...pool].filter(id => !pinnedItems.some(p => p.id === id));
    const uniqueCandidates = [...new Set(candidateIds)];

    finalItems = pinnedItems.slice(0, targetCount);
    let idx = 0;
    while (finalItems.length < targetCount && idx < uniqueCandidates.length) {
      const cid = uniqueCandidates[idx++];
      if (S.planWho === 'senior' && !getStop(cid)?.flat && uniqueCandidates.some(x => getStop(x)?.flat && !finalItems.some(f => f.id === x))) {
        continue;
      }
      finalItems.push({
        id: cid,
        pinned: false,
        skipped: false,
        why: buildWhyReason(cid, base.distId, S.planWho, S.planVibe)
      });
    }
  } else {
    finalItems = base.ids.map(id => ({
      id,
      pinned: false,
      skipped: false,
      why: buildWhyReason(id, base.distId, S.planWho, S.planVibe)
    }));
  }

  S.planRoute = {
    distId: base.distId,
    subArea: base.activeSubArea,
    pickedWhy: base.pickedWhy,
    warnZh: base.warnZh,
    warnEn: base.warnEn,
    estZh: finalItems.length <= 2 ? '預計約 2.5–3.5 小時（2 站悠閒節奏）' : '預計約 5–6 小時（3 站含休息時間）',
    estEn: finalItems.length <= 2 ? 'Est. ~2.5–3.5 hrs (2 relaxed stops)' : 'Est. ~5–6 hrs (3 stops incl. breaks)',
    items: finalItems
  };
  S.planReady = true;
  save();
}

function replacePlanStop(idx) {
  if (!S.planRoute || !S.planRoute.items[idx]) return;
  const distId = S.planRoute.distId;
  const subArea = distId === 'ISL' ? (S.planRoute.subArea || getStop(S.planRoute.items[idx].id)?.subArea || 'auto') : 'auto';
  const usedIds = new Set(S.planRoute.items.map(x => x.id));
  let candidates = getDistrictPool(distId, subArea).filter(id => !usedIds.has(id));
  if (S.planWho === 'senior') {
    const flatCands = candidates.filter(id => getStop(id)?.flat);
    if (flatCands.length) candidates = flatCands;
  }
  if (!candidates.length) {
    showToast(T(
      distId === 'ISL' ? '呢個島嶼／村落嘅全部站點已經喺行程入面啦（不跨島混搭）。' : '本區已經冇其他未加入嘅站點可以替換啦！',
      distId === 'ISL' ? 'All stops on this island/village are already shown (no cross-island mixing).' : 'All other stops in this district are already in your route!'
    ));
    return;
  }
  const pick = candidates[UI.regenSeed % candidates.length];
  UI.regenSeed++;
  S.planRoute.items[idx] = {
    id: pick,
    pinned: S.planRoute.items[idx].pinned,
    skipped: false,
    why: buildWhyReason(pick, distId, S.planWho, S.planVibe)
  };
  save();
  showToast(T('已換入新站點：' + getStop(pick).zh, 'Swapped in: ' + getStop(pick).en));
  render(true);
}

function movePlanStop(idx, dir) {
  if (!S.planRoute) return;
  const items = S.planRoute.items;
  const target = idx + dir;
  if (target < 0 || target >= items.length) return;
  const tmp = items[idx];
  items[idx] = items[target];
  items[target] = tmp;
  save();
  render(true);
}

function togglePinStop(idx) {
  if (!S.planRoute || !S.planRoute.items[idx]) return;
  S.planRoute.items[idx].pinned = !S.planRoute.items[idx].pinned;
  save();
  render(true);
}

function toggleSkipStop(idx) {
  if (!S.planRoute || !S.planRoute.items[idx]) return;
  S.planRoute.items[idx].skipped = !S.planRoute.items[idx].skipped;
  save();
  render(true);
}

function removePlanStop(idx) {
  if (!S.planRoute || !S.planRoute.items[idx]) return;
  if (S.planRoute.items.length <= 1) {
    showToast(T('至少保留 1 站；如果想重排請撳「重新生成路線」。', 'Keep at least 1 stop, or tap Regenerate for a fresh route.'));
    return;
  }
  S.planRoute.items.splice(idx, 1);
  save();
  render(true);
}

// ─── SVG STAMPS & TICKET ───
function landmarkStampSVG(code) {
  return `<svg viewBox="0 0 100 100" width="84" height="84" role="img" aria-label="${E(code)} stamp">
    <circle cx="50" cy="50" r="44" fill="var(--tl-bg)" stroke="var(--tl)" stroke-width="4"/>
    <circle cx="50" cy="50" r="36" fill="none" stroke="var(--tl)" stroke-width="1.6" stroke-dasharray="4 3"/>
    <path d="M33 52l12 12 24-26" fill="none" stroke="var(--tl)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="50" y="81" text-anchor="middle" font-size="11" font-weight="800" fill="var(--tl)" font-family="system-ui,sans-serif">${E(code)}</text>
  </svg>`;
}

let flashPinTimer = null;
function triggerFlashPin(idx) {
  UI.flashPinIdx = idx;
  if (flashPinTimer) clearTimeout(flashPinTimer);
  const box = document.getElementById('s06PhotoBox');
  if (box) {
    box.scrollIntoView({ behavior: S.rm ? 'auto' : 'smooth', block: 'center' });
    const btns = box.querySelectorAll('.pin');
    btns.forEach((b, i) => b.classList.toggle('flash', i === idx));
  }
  flashPinTimer = setTimeout(() => {
    UI.flashPinIdx = -1;
    const cur = document.getElementById('s06PhotoBox');
    if (cur) cur.querySelectorAll('.pin.flash').forEach(b => b.classList.remove('flash'));
  }, 2400);
}

function scrollToStoryCard() {
  const card = document.getElementById('s06StoryCard');
  if (card) {
    card.scrollIntoView({ behavior: S.rm ? 'auto' : 'smooth', block: 'start' });
  }
}

function visitPin(idx, fromPhotoOrBtn = true) {
  const lm = getLM(UI.lmid);
  if (!lm) return;
  UI.pinIdx = idx;
  if (UI.hintedPin === idx) UI.hintedPin = -1;
  const f = foundArr(lm.id);
  const isNew = !f.includes(idx);
  if (isNew) f.push(idx);
  let justStamped = false;
  let distAutoStamped = false;
  if (f.length >= 3 && !S.lmStamps[lm.id]) {
    const wasDistStamped = isDistrictStamped(lm.d);
    S.lmStamps[lm.id] = todayISO();
    syncDistrictAutoStamp(lm.d);
    distAutoStamped = !wasDistStamped && isDistrictStamped(lm.d);
    justStamped = true;
    UI.stampModalInfo = { lmId: lm.id, distAutoStamped, manual: false };
    UI.modalCtx = 'stampDone';
    UI.modal = true;
  } else if (isNew && fromPhotoOrBtn) {
    const left = Math.max(0, 3 - f.length);
    const pn = lm.pins[idx];
    showToast(T(
      `✓ 已搵到 ${f.length}/3：「${pn.tn[0]}」（仲差 ${left} 個即自動蓋章）`,
      `✓ Found ${f.length}/3: ${pn.tn[1]} (${left} more to unlock stamp)`
    ));
  }
  save();
  if (justStamped) {
    showToast(T('🎉 3/3 齊晒！已自動蓋章收藏', '🎉 3/3 complete—stamp collected!'));
  }
  render(true);
}

function stampSVG(id, on) {
  const c = on ? 'var(--tl)' : 'var(--i2)';
  const op = on ? '1' : '0.35';
  const icons = {
    CW: `<path d="M50 32c-10 0-16 6-16 14 0 6 5 10 12 10h8c5 0 8-3 8-7 0-4-3-7-7-7s-6 2-6 5" fill="none" stroke="${c}" stroke-width="3.2" stroke-linecap="round"/><path d="M30 66h12v-6h12v-6h16" fill="none" stroke="${c}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`,
    YTM: `<path d="M44 70V34h12v36M42 34h16M46 34l4-12 4 12M36 70h28" fill="none" stroke="${c}" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="50" cy="44" r="4" fill="none" stroke="${c}" stroke-width="2.5"/>`,
    ST: `<path d="M24 64c4-12 12-12 16 0 4-12 12-12 16 0 4-12 12-12 16 0" fill="none" stroke="${c}" stroke-width="3.2" stroke-linecap="round"/><path d="M34 46l16-14 16 14H34zM39 46v10h22V46" fill="none" stroke="${c}" stroke-width="2.8" stroke-linejoin="round"/>`,
    ISL: `<path d="M30 48h40l-6-12H36zM38 48v16M62 48v16M46 48v16M54 48v16" fill="none" stroke="${c}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/><path d="M24 68c8 5 18 5 26 0s18-5 26 0" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`
  };
  return `<svg viewBox="0 0 100 100" width="96" height="96" role="img" aria-label="${E(id)}" style="opacity:${op}">
    <circle cx="50" cy="50" r="45" fill="${on ? 'var(--tl-bg)' : 'none'}" stroke="${c}" stroke-width="3.5" stroke-dasharray="${on ? '0' : '6 5'}"/>
    <circle cx="50" cy="50" r="38" fill="none" stroke="${c}" stroke-width="1.5"/>${icons[id]}
    <text x="50" y="84" text-anchor="middle" font-size="11" font-weight="800" fill="${c}" font-family="system-ui,sans-serif">${E(id)}</text></svg>`;
}

function getThemeColors() {
  const cs = getComputedStyle(document.documentElement);
  const g = v => cs.getPropertyValue(v).trim();
  return { bg: g('--cd'), bd: g('--bd'), tl: g('--tl'), on: g('--on'), ink: g('--ink'), i2: g('--i2'), am: g('--am') };
}

function ticketSVG() {
  const c = getThemeColors();
  const n = stampedCount();
  const dots = D_ACTIVE.map((d, i) => {
    const cx = 290 + (i % 2) * 58;
    const cy = 78 + Math.floor(i / 2) * 56;
    const on = isDistrictStamped(d.id);
    return `<circle cx="${cx}" cy="${cy}" r="20" fill="${on ? c.tl : 'none'}" stroke="${c.tl}" stroke-width="2.5"/>
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="800" font-family="system-ui,sans-serif" fill="${on ? c.on : c.tl}">${d.id}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 175" width="100%" role="img" aria-label="HK 18 Go! Digital Souvenir Ticket">
    <rect x="2" y="2" width="396" height="171" rx="16" fill="${c.bg}" stroke="${c.bd}" stroke-width="3"/>
    <path d="M2 18a16 16 0 0 1 16-16h364a16 16 0 0 1 16 16v28H2V18z" fill="${c.tl}"/>
    <text x="20" y="30" font-family="Georgia,serif" font-size="16" font-weight="800" fill="${c.on}">HK 18 Go! · ${T('電子紀念車票', 'Digital Souvenir Ticket')}</text>
    <line x1="238" y1="54" x2="238" y2="162" stroke="${c.tl}" stroke-width="2" stroke-dasharray="5 5"/>
    <text x="20" y="74" font-family="system-ui,sans-serif" font-size="13" fill="${c.i2}">${T('已蓋印開放地區', 'Active District Stamps')}</text>
    <text x="20" y="122" font-family="Georgia,serif" font-size="44" font-weight="800" fill="${c.ink}">${n}/4</text>
    <text x="20" y="148" font-family="system-ui,sans-serif" font-size="11" fill="${c.tl}">${T(`核心景點 ${totalLMStamps()}/${CORE_COUNT} · 延伸站 ${totalAddonStamps()}/${ADDON_COUNT}`, `Core ${totalLMStamps()}/${CORE_COUNT} · Add-Ons ${totalAddonStamps()}/${ADDON_COUNT}`)}</text>
    ${dots}
  </svg>`;
}

// ─── RENDERERS ───
function headerHTML() {
  const navSc = (UI.sc === 'S04' || UI.sc === 'S06') ? 'S02' : UI.sc;
  return `<header class="hdr"><div class="hdr-in">
    <button class="brand" data-a="go:S01"><span class="brand-dot">18</span><span>HK 18 Go!</span></button>
    <nav class="top-nav" aria-label="${T('主導覽', 'Primary Navigation')}">
      <button class="nav-tab ${navSc === 'S02' ? 'on' : ''}" data-a="go:S02">${T('探索', 'Explore')}</button>
      <button class="nav-tab ${navSc === 'S09' ? 'on' : ''}" data-a="go:S09">${T('護照', 'Passport')} <span class="badge badge-tl">${stampedCount()}/4</span></button>
      <button class="nav-tab ${navSc === 'S10' ? 'on' : ''}" data-a="go:S10">${T('設定', 'Settings')}</button>
    </nav>
    <div class="hdr-right">
      <button class="pill-btn active-ai" data-a="persona" title="${T('切換本地人／旅客模式', 'Switch Local / Visitor mode')}">
        ${S.persona === 'visitor' ? T('✈ 旅客模式', '✈ Visitor Mode') : T('🏠 本地模式', '🏠 Local Mode')}
      </button>
      <button class="pill-btn" data-a="lang">${S.lang === 'zh' ? '中文 | EN' : 'EN | 中文'}</button>
      <button class="pill-btn" data-a="go:S10" aria-label="${T('設定與無障礙', 'Settings & Accessibility')}">⚙</button>
    </div>
  </div></header>`;
}

function mobNavHTML() {
  const navSc = (UI.sc === 'S04' || UI.sc === 'S06') ? 'S02' : UI.sc;
  return `<nav class="mob-nav" aria-label="${T('手機導覽', 'Mobile Navigation')}"><div class="mob-nav-in">
    <button class="mob-tab ${navSc === 'S02' ? 'on' : ''}" data-a="go:S02"><span>🗺</span><span>${T('探索', 'Explore')}</span></button>
    <button class="mob-tab ${navSc === 'S09' ? 'on' : ''}" data-a="go:S09"><span>🎫</span><span>${T('護照', 'Passport')} (${stampedCount()}/4)</span></button>
    <button class="mob-tab ${navSc === 'S10' ? 'on' : ''}" data-a="go:S10"><span>⚙</span><span>${T('設定', 'Settings')}</span></button>
  </div></nav>`;
}

function viewS01() {
  const quickCards = D_ACTIVE.map(d => {
    const done = distDoneCount(d.id);
    const st = isDistrictStamped(d.id);
    return `<button class="d-card" data-a="openD:${d.id}">
      <div class="d-thumb"><img src="${E(d.cover)}" alt="${E(T(d.zh, d.en))}" onerror="window.__imgFallback(this,'heritage','${E(T(d.zh, d.en))}')">
        <span class="badge ${st ? 'badge-tl' : ''}">${st ? T('✓ 已蓋印', '✓ Stamped') : `${done}/3`}</span></div>
      <div class="d-body"><strong class="scale-h2">${T(d.zh, d.en)}</strong>
        <span class="scale-sm muted">${T(d.tagZh, d.tagEn)}</span></div></button>`;
  }).join('');

  return `<main class="wrap fade-in">
    <section class="hero">
      <img src="assets/common/hero_harbour.png" alt="${T('維多利亞港與香港探索插畫', 'Victoria Harbour illustration')}" onerror="this.style.display='none'">
      <div class="hero-scrim"></div>
      <div class="hero-body">
        <span class="badge badge-tl">${T(`${CORE_COUNT} 個核心實景尋寶地標 ＋ ${ADDON_COUNT} 個同區延伸散步站（共 ${TOTAL_STOPS} 站）`, `${CORE_COUNT} Core Photo-Hunt Stops + ${ADDON_COUNT} Neighbourhood Add-Ons (${TOTAL_STOPS} Total)`)}</span>
        <h1 class="hero-title" tabindex="-1">HK 18 Go!</h1>
        <p class="scale-txt muted" style="margin:0 0 24px">${T('唔係背書考試，而係用真實香港相片、本地／旅客雙視角同聰明同區路線規劃，陪你慢行發掘十八區故事，逐站儲齊數碼護照印章。', 'Real Hong Kong photography paired with adaptive Local/Visitor perspectives and same-district route planning—built for unhurried exploration.')}</p>
        <div class="row">
          <button class="btn btn-pri ui-safe" data-a="go:S02">${T('開始探索 →', 'Start Exploring →')}</button>
          <button class="btn ui-safe" data-a="go:S09">${T('我的護照', 'My Passport')} (${stampedCount()}/4)</button>
        </div>
        <p class="scale-sm muted mt2">${T('純離線運作 · 無計時壓力 · 無追蹤 · 電腦與手機自動適配', '100% Offline-ready · Untimed · Zero tracking · Responsive desktop & phone')}</p>
      </div>
    </section>

    <section class="pillars">
      <div class="card"><div class="pillar-ico" style="background:var(--bl-bg);color:var(--bl)">🧭</div>
        <strong class="scale-h2">${T('可自訂嘅同區 AI 路線', 'Controllable In-District AI Routes')}</strong>
        <p class="scale-sm muted mt1" style="margin-bottom:0">${T('每站附「點解咁推薦？」原因，並可釘選、換一換、上下排序、略過或移除，主導權全交返畀你。', 'Every stop includes a clear “Why?” reason plus pin, replace, reorder, skip, and remove controls.')}</p></div>
      <div class="card"><div class="pillar-ico" style="background:var(--tl-bg);color:var(--tl)">🎙</div>
        <strong class="scale-h2">${T('實景尋寶與本地／旅客視角', 'Photo Hotspots & Dual Mode')}</strong>
        <p class="scale-sm muted mt1" style="margin-bottom:0">${T('相片上點擊 3 粒互動圓點解鎖故事、語音朗讀，並按模式切換拍攝角度／城市脈絡或禮儀問路短句。', 'Tap 3 overlaid photo hotspots to unlock stories, listen aloud, and switch between Local deep-dives and Visitor etiquette.')}</p></div>
      <div class="card"><div class="pillar-ico" style="background:var(--am-bg);color:var(--am)">🛡</div>
        <strong class="scale-h2">${T('誠實無障礙與無壓體驗', 'Accessible & Zero Dark Patterns')}</strong>
        <p class="scale-sm muted mt1" style="margin-bottom:0">${T('無倒數計時、無懲罰性連勝紀錄；支援 200% 字體放大、AAA 高對比主題、減少動態與完整出處披露。', 'Zero countdowns or punitive streaks—with 200% text scaling, AAA contrast, reduced motion, and transparent credits.')}</p></div>
    </section>

    <section class="mt3">
      <div class="row between mb1"><h2 class="scale-title">${T('立即選擇地區出發', 'Jump Straight Into a District')}</h2>
        <button class="btn btn-sm" data-a="go:S02">${T('睇 18 區地圖與路線工具 →', 'Open Map & Route Tool →')}</button></div>
      <div class="home-quick">${quickCards}</div>
    </section>
  </main>`;
}

function mapFallbackSVG() {
  return `<svg viewBox="0 0 600 420" style="width:100%;height:auto;display:block;background:#CBEAF6">
    <path d="M90 150 C140 70 300 45 430 70 C500 95 545 155 510 210 C455 215 390 205 330 225 C250 220 140 215 90 150Z" fill="#E6E1CF" stroke="#94A3B8" stroke-width="2"/>
    <path d="M275 215 C320 205 390 210 425 235 L410 265 L285 260 Z" fill="#EFE8D4" stroke="#94A3B8" stroke-width="2"/>
    <path d="M295 280 C340 268 410 278 440 315 C420 345 330 345 290 315Z" fill="#E9E4CE" stroke="#94A3B8" stroke-width="2"/>
    <path d="M60 300 C95 255 180 245 220 290 C210 345 120 365 65 340Z" fill="#ECF2B8" stroke="#94A3B8" stroke-width="2"/>
    <text x="345" y="274" font-size="13" fill="#0369A1" font-weight="700" text-anchor="middle">${T('維多利亞港', 'Victoria Harbour')}</text></svg>`;
}

function aiPlannerHTML() {
  const res = S.planReady && S.planRoute ? S.planRoute : null;
  const distObj = res ? getD(res.distId) : null;

  return `<section class="card ai-planner">
    <div class="row between">
      <div>
        <span class="badge badge-bl mb1">🧭 ${T(`規則式同區路線規劃 · ${TOTAL_STOPS} 個真實站點池`, `Rule-Based In-District Planner · ${TOTAL_STOPS} Real Spots Pool`)}</span>
        <h2 class="scale-title">${T('同區散步路線生成器（附可自訂控制）', 'In-District Route Planner (With Player Agency)')}</h2>
        <p class="scale-sm muted" style="margin:4px 0 0">${T('按主題、時間同同行對象自動組合，每站均可展開「點解咁推薦？」，並自由釘選、換站、排序、略過或移除。', 'Tailored by district, theme & companion—inspect each “Why?” reason and pin, replace, reorder, skip, or remove stops.')}</p>
      </div>
      <button class="btn btn-sm" data-a="why">${T('規劃邏輯說明', 'Planner Logic')}</button>
    </div>

    <div class="ai-controls">
      <div class="ai-field"><label for="pDist">${T('選擇地區', 'District')}</label>
        <select id="pDist" data-sel="planDist">
          <option value="auto" ${S.planDist === 'auto' ? 'selected' : ''}>${T('✨ 按主題幫我揀區', '✨ Auto-pick by theme')}</option>
          <option value="CW" ${S.planDist === 'CW' ? 'selected' : ''}>${T('中西區（荷李活道／海濱）', 'Central & Western')}</option>
          <option value="YTM" ${S.planDist === 'YTM' ? 'selected' : ''}>${T('油尖旺區（油麻地／維港）', 'Yau Tsim Mong')}</option>
          <option value="ST" ${S.planDist === 'ST' ? 'selected' : ''}>${T('沙田區（沙田站／城門河谷）', 'Sha Tin')}</option>
          <option value="ISL" ${S.planDist === 'ISL' ? 'selected' : ''}>${T('離島區（單一島嶼／村落）', 'Islands (1 island/day)')}</option>
        </select></div>

      ${S.planDist === 'ISL' ? `<div class="ai-field"><label for="pSub">${T('離島分區（每日單一島嶼）', 'Island / Village')}</label>
        <select id="pSub" data-sel="planSubArea">
          <option value="auto" ${S.planSubArea === 'auto' ? 'selected' : ''}>${T('✨ 自動按主題配對單一島嶼', '✨ Auto: 1 island per theme')}</option>
          <option value="cheung_chau" ${S.planSubArea === 'cheung_chau' ? 'selected' : ''}>${T('長洲 (Cheung Chau)', 'Cheung Chau')}</option>
          <option value="tai_o" ${S.planSubArea === 'tai_o' ? 'selected' : ''}>${T('大澳 (Tai O)', 'Tai O')}</option>
          <option value="mui_wo" ${S.planSubArea === 'mui_wo' ? 'selected' : ''}>${T('梅窩 (Mui Wo)', 'Mui Wo')}</option>
        </select></div>` : ''}

      <div class="ai-field"><label for="pWho">${T('同行對象', 'Who is going?')}</label>
        <select id="pWho" data-sel="planWho">
          <option value="family" ${S.planWho === 'family' ? 'selected' : ''}>${T('親子家庭', 'Family / Kids')}</option>
          <option value="solo" ${S.planWho === 'solo' ? 'selected' : ''}>${T('獨遊深度行', 'Solo Explorer')}</option>
          <option value="senior" ${S.planWho === 'senior' ? 'selected' : ''}>${T('長輩／無障礙優先', 'Seniors / Step-Free')}</option>
        </select></div>
      <div class="ai-field"><label for="pTime">${T('預計時間', 'Trip Length')}</label>
        <select id="pTime" data-sel="planTime">
          <option value="half" ${S.planTime === 'half' ? 'selected' : ''}>${T('半日慢遊（2 站）', 'Half Day (2 stops)')}</option>
          <option value="full" ${S.planTime === 'full' ? 'selected' : ''}>${T('全日深度遊（3 站）', 'Full Day (3 stops)')}</option>
        </select></div>
      <div class="ai-field"><label for="pVibe">${T('偏好主題', 'Theme / Vibe')}</label>
        <select id="pVibe" data-sel="planVibe">
          <option value="heritage" ${S.planVibe === 'heritage' ? 'selected' : ''}>${T('古蹟歷史文化', 'Heritage & History')}</option>
          <option value="photo" ${S.planVibe === 'photo' ? 'selected' : ''}>${T('街景影相打卡', 'Scenic Photo Spots')}</option>
          <option value="slow" ${S.planVibe === 'slow' ? 'selected' : ''}>${T('海濱／河畔慢活', 'Waterfront / Calm')}</option>
        </select></div>
      <button class="btn btn-bl" data-a="genRoute">✨ ${T('生成同區路線', 'Generate Route')}</button>
    </div>

    ${res && distObj ? `
      <div class="row between mb1">
        <div class="scale-sm" style="font-weight:700;color:var(--tl)">${T('建議地區：' + distObj.zh + ' — ' + res.pickedWhy.zh, 'District: ' + distObj.en + ' — ' + res.pickedWhy.en)}</div>
        <div class="row">
          <span class="badge badge-tl">⏱ ${T(res.estZh, res.estEn)}</span>
          <button class="btn btn-sm" data-a="regenRoute">🎲 ${T('重新生成（保留釘選）', 'Regenerate (Keep Pinned)')}</button>
        </div>
      </div>
      ${res.warnZh ? `<div class="ai-warn scale-sm">⚠ ${T(res.warnZh, res.warnEn)}</div>` : ''}
      <div class="ai-results">${res.items.map((item, i) => {
        const obj = getStop(item.id);
        if (!obj) return '';
        const isCore = !!getLM(item.id);
        const cat = getStopCat(item.id);
        const whyTxt = item.why ? T(item.why.zh, item.why.en) : T(buildWhyReason(item.id, res.distId, S.planWho, S.planVibe).zh, buildWhyReason(item.id, res.distId, S.planWho, S.planVibe).en);
        return `<div class="ai-stop ${item.pinned ? 'is-pinned' : ''} ${item.skipped ? 'is-skipped' : ''}">
          <div class="ai-stop-thumb">
            <img src="${E(obj.img)}" alt="${E(T(obj.zh, obj.en))}" onerror="window.__imgFallback(this,'${cat}','${E(T(obj.zh, obj.en))}')">
          </div>
          <div class="row between">
            <span class="badge badge-bl">${T('第 ' + (i + 1) + ' 站', 'Stop ' + (i + 1))}</span>
            <div class="row" style="gap:4px">
              ${item.pinned ? `<span class="badge badge-tl">📌 ${T('已釘選', 'Pinned')}</span>` : ''}
              ${item.skipped ? `<span class="badge badge-am">⏭ ${T('已略過', 'Skipped')}</span>` : ''}
              ${isHighSteps(obj) ? `<span class="badge badge-am">⚠ ${T('多石級', 'Steep Steps')}</span>` : ''}
              ${item.id === 'st_wonguk' ? `<span class="badge badge-am">⚠ ${T('暫停開放保養', 'Closed (Maint.)')}</span>` : ''}
              <span class="badge ${isCore ? 'badge-tl' : ''}">${isCore ? T('核心尋寶點', 'Core POI') : T('延伸站', 'Add-On')}</span>
            </div>
          </div>
          <strong class="scale-h2">${T(obj.zh, obj.en)}</strong>
          ${item.id === 'st_wonguk' ? `<div class="ai-warn scale-sm" style="margin:6px 0 0;padding:8px 10px">⚠ ${T('暫停開放保養（2026-12-07 起，預計 2027 Q2 重開）· 可於外圍公園散步觀賞', 'Closed for maintenance (from 7 Dec 2026, est. Q2 2027) · Exterior & riverside park remain viewable')}</div>` : ''}
          <details class="ai-why-box">
            <summary>${T('點解咁推薦？ ▾', 'Why this stop? ▾')}</summary>
            <div class="scale-sm muted mt1">${E(whyTxt)}</div>
          </details>
          <div class="ai-stop-actions">
            <button class="btn btn-sm ${item.pinned ? 'btn-pri' : ''}" data-a="pinStop:${i}" aria-pressed="${item.pinned}">${item.pinned ? T('📌 已釘選', '📌 Pinned') : T('📌 釘選', '📌 Pin')}</button>
            <button class="btn btn-sm" data-a="repStop:${i}">🔄 ${T('換一換', 'Replace')}</button>
            <button class="btn btn-sm" data-a="mvUp:${i}" ${i === 0 ? 'disabled' : ''} aria-label="${T('上移此站', 'Move up')}">⬆</button>
            <button class="btn btn-sm" data-a="mvDn:${i}" ${i === res.items.length - 1 ? 'disabled' : ''} aria-label="${T('下移此站', 'Move down')}">⬇</button>
            <button class="btn btn-sm" data-a="skipStop:${i}">${item.skipped ? T('↩ 恢復', '↩ Restore') : T('⏭ 略過', '⏭ Skip')}</button>
            <button class="btn btn-sm" data-a="rmStop:${i}" aria-label="${T('移除此站', 'Remove stop')}">✕ ${T('移除', 'Remove')}</button>
          </div>
          <div class="ai-stop-foot mt1">
            ${isCore
              ? `<button class="btn btn-sm btn-pri btn-block" data-a="openLM:${obj.id}">${T('進入實景尋寶 →', 'Open Photo Hunt →')}</button>`
              : `<button class="btn btn-sm btn-block" data-a="openAddon:${obj.id}">${T('睇延伸站簡介與蓋章', 'View Add-On & Stamp')}</button>`}
          </div>
        </div>`;
      }).join('')}</div>
      <p class="scale-sm muted mt2" style="margin-bottom:0">${T('註：所有路線均以本地規則離線編排，出發前請核實官方交通與開放時間。', 'Note: Routes run offline via local rules; verify official transit and opening hours before visiting.')}</p>` : ''}
  </section>`;
}

function phase2GridHTML() {
  return `<section class="p2-section">
    <div class="row between mb1">
      <div>
        <h2 class="scale-h2">${T(`第二期：其餘 ${D_P2.length} 區探索預覽（未開放實景尋寶）`, `Phase 2: ${D_P2.length} Upcoming Districts (Preview Only)`)}</h2>
        <p class="scale-sm muted" style="margin:2px 0 0">${T(`目前專注於 ${D_ACTIVE.length} 個開放地區嘅 ${TOTAL_STOPS} 個實景與延伸站；可先收藏以下期待地區。`, `Currently focused on ${TOTAL_STOPS} stops across ${D_ACTIVE.length} active districts; bookmark upcoming previews below.`)}</p>
      </div>
      <span class="badge">${T(`預覽清單 · ${D_P2.length} 區`, `Upcoming · ${D_P2.length} Districts`)}</span>
    </div>
    <div class="p2-grid">${D_P2.map(([id, en, zh, jp, te, tz]) => `
      <div class="p2-card">
        <div class="row between"><strong>${T(zh, en)}</strong><span class="badge">${id}</span></div>
        <div class="scale-sm muted">${E(jp)} · ${T(en, zh)}</div>
        <p class="scale-sm" style="margin:0">${T(tz, te)}</p>
        <div class="row between mt1" style="margin-top:auto">
          <span class="badge">${T('即將推出', 'Coming Soon')}</span>
          <button class="btn btn-sm ${S.fav[id] ? 'btn-am' : ''}" data-a="fav:${id}">${S.fav[id] ? '★ ' : '☆ '}${T('收藏', 'Save')}</button>
        </div>
      </div>`).join('')}</div>
  </section>`;
}

function viewS02() {
  const activeCards = D_ACTIVE.map(d => {
    const done = distDoneCount(d.id);
    const st = isDistrictStamped(d.id);
    return `<button class="d-card" data-a="openD:${d.id}">
      <div class="d-thumb"><img src="${E(d.cover)}" alt="${E(T(d.zh, d.en))}" onerror="window.__imgFallback(this,'heritage','${E(T(d.zh, d.en))}')">
        <span class="badge ${st ? 'badge-tl' : ''}">${st ? T('✓ 已蓋印', '✓ Stamped') : `${done}/3`}</span></div>
      <div class="d-body">
        <div class="row between" style="gap:6px"><strong class="scale-h2">${T(d.zh, d.en)}</strong><span class="badge">${d.id}</span></div>
        <span class="scale-sm muted">${E(d.jp)} · ${T(d.en, d.zh)}</span>
        <span class="scale-sm">${T(d.tagZh, d.tagEn)}</span>
        <div class="pbar mt1"><i style="width:${Math.round(done / 3 * 100)}%"></i></div>
      </div></button>`;
  }).join('');

  if (S.mapView === 'list') {
    const activeList = D_ACTIVE.map(d => {
      const done = distDoneCount(d.id);
      const st = isDistrictStamped(d.id);
      return `<button class="list-row" data-a="openD:${d.id}">
        <img src="${E(d.cover)}" alt="${E(T(d.zh, d.en))}" onerror="window.__imgFallback(this,'heritage','${E(T(d.zh, d.en))}')">
        <div style="min-width:0;flex:1">
          <div class="row between"><strong class="scale-h2">${T(d.zh, d.en)}</strong><span class="badge ${st ? 'badge-tl' : ''}">${st ? T('已蓋印', 'Stamped') : done + '/3'}</span></div>
          <div class="scale-sm muted">${E(d.jp)} · ${T(d.en, d.zh)}</div>
          <div class="pbar mt1"><i style="width:${Math.round(done / 3 * 100)}%"></i></div>
        </div></button>`;
    }).join('');

    return `<main class="wrap fade-in">
      <div class="row between mb3">
        <div><h1 class="scale-title" tabindex="-1">${T('探索香港十八區', 'Explore Hong Kong’s 18 Districts')}</h1>
          <p class="scale-sm muted" style="margin:4px 0 0">${T(`${D_ACTIVE.length} 個開放地區共 ${TOTAL_STOPS} 個實景與延伸站；下方附第二期 ${D_P2.length} 區預覽及路線規劃工具。`, `${D_ACTIVE.length} active districts (${TOTAL_STOPS} stops) plus ${D_P2.length} upcoming district previews and route planner.`)}</p></div>
        <div class="seg"><button data-a="view:map">${T('地圖', 'Map')}</button><button class="on" data-a="view:list">${T('列表', 'List')}</button></div>
      </div>
      <div class="list-active mb3">${activeList}</div>
      ${aiPlannerHTML()}
      ${phase2GridHTML()}
    </main>`;
  }

  const pins = D_ACTIVE.map(d => {
    const done = distDoneCount(d.id);
    return `<button class="map-pin ${d.pinCls}" style="left:${d.mapPos[0]}%;top:${d.mapPos[1]}%" data-a="openD:${d.id}" aria-label="${E(T(d.zh, d.en))}">
      <span class="map-dot"></span><span class="map-pin-lbl">${T(d.zh.replace('區', ''), d.id)} ${done}/3</span></button>`;
  }).join('');

  return `<main class="wrap fade-in">
    <div class="row between mb3">
      <div><h1 class="scale-title" tabindex="-1">${T('香港十八區實景地圖', 'Hong Kong 18-District Photo Map')}</h1>
        <p class="scale-sm muted" style="margin:4px 0 0">${T('目前為「' + (S.persona === 'visitor' ? '旅客模式' : '本地模式') + `」——點擊地圖圓點或卡片進入探索，下方設同區路線規劃及 ${D_P2.length} 區預覽。`, 'Mode: ' + (S.persona === 'visitor' ? 'Visitor Guide' : 'Local Mode') + ' — tap a map pin or district card below.')}</p></div>
      <div class="seg"><button class="on" data-a="view:map">${T('地圖', 'Map')}</button><button data-a="view:list">${T('列表', 'List')}</button></div>
    </div>
    <div class="explore-grid">
      <div class="card" style="padding:14px">
        <div class="map-stage">
          ${UI.mapFailed ? mapFallbackSVG() : `<img id="hkMapImg" src="${MAP_CANDIDATES[UI.mapIdx]}" alt="${T('香港十八區地圖', 'Hong Kong 18-district map')}" onerror="window.__mapErr()">`}
          ${pins}
        </div>
        <div class="row mt2">
          <span class="scale-sm muted">${T('快速進入：', 'Quick jump:')}</span>
          ${D_ACTIVE.map(d => `<button class="btn btn-sm" data-a="openD:${d.id}">${T(d.zh, d.en)} (${distDoneCount(d.id)}/3)</button>`).join('')}
        </div>
      </div>
      <div class="dist-cards">${activeCards}</div>
    </div>
    ${aiPlannerHTML()}
    ${phase2GridHTML()}
  </main>`;
}

function viewS04() {
  const d = getD(UI.dc);
  const lms = getDLMs(UI.dc);
  const done = distDoneCount(UI.dc);
  const distAddons = ADDON_LIST.filter(a => a.d === UI.dc);

  const cards = lms.map(lm => {
    const f = foundArr(lm.id).length;
    const stamped = isLMStamped(lm.id);
    const ok = lmDone(lm.id);
    return `<article class="lm-card">
      <div class="d-thumb" data-a="openLM:${lm.id}" role="button" tabindex="0" aria-label="${E(T('進入 ' + lm.zh, 'Open ' + lm.en))}">
        <img src="${E(lm.img)}" alt="${E(T(lm.zh, lm.en))}" onerror="window.__imgFallback(this,'${lm.tags[0] || 'heritage'}','${E(T(lm.zh, lm.en))}')">
        <span class="badge ${ok ? 'badge-tl' : ''}">${stamped ? T('✓ 已蓋章', '✓ Stamped') : ok ? T('✓ 3/3 已解鎖', '✓ 3/3 Unlocked') : `${f}/3`}</span></div>
      <div class="lm-card-body">
        <div><strong class="scale-h2">${T(lm.zh, lm.en)}</strong>
          <div class="scale-sm muted">${E(lm.jp)} · ${T(lm.en, lm.zh)}</div></div>
        <p class="scale-sm" style="margin:0">${T(lm.teaseZh, lm.teaseEn)}</p>
        <div class="scale-sm" style="color:var(--bl);background:var(--bl-bg);padding:9px 11px;border-radius:10px">
          ${S.persona === 'visitor' ? T(lm.visZh, lm.visEn) : T(lm.locZh, lm.locEn)}
        </div>
        <div class="lm-card-foot">
          <button class="btn btn-sm ${ok ? '' : 'btn-pri'}" data-a="openLM:${lm.id}">${ok ? T('重溫故事', 'Revisit') : T('開始尋寶 →', 'Explore →')}</button>
          ${sourceLinkPillHTML(lm.url)}
        </div>
      </div></article>`;
  }).join('');

  const addonCards = distAddons.map(a => {
    const adStamped = !!S.addonStamps[a.id];
    return `<article class="addon-card">
      <div class="d-thumb" data-a="openAddon:${a.id}" role="button" tabindex="0" aria-label="${E(T(a.zh, a.en))}">
        <img src="${E(a.img)}" alt="${E(T(a.zh, a.en))}" onerror="window.__imgFallback(this,'${a.cat}','${E(T(a.zh, a.en))}')">
        <span class="badge ${adStamped ? 'badge-tl' : a.cat === 'heritage' ? 'badge-am' : a.cat === 'photo' ? 'badge-bl' : 'badge-tl'}">${adStamped ? T('✓ 已蓋章', '✓ Stamped') : a.cat === 'heritage' ? T('古蹟延伸站', 'Heritage Add-On') : a.cat === 'photo' ? T('打卡延伸站', 'Photo Add-On') : T('慢活延伸站', 'Calm Add-On')}</span>
      </div>
      <div class="lm-card-body">
        <div>
          <div class="row between" style="gap:6px">
            <strong class="scale-h2">${T(a.zh, a.en)}</strong>
            ${isHighSteps(a) ? `<span class="badge badge-am">⚠ ${T('多石階', 'Steep Steps')}</span>` : ''}
          </div>
          <div class="scale-sm muted">${E(a.jp)} · ${T(a.en, a.zh)}</div>
        </div>
        <p class="scale-sm" style="margin:0">${T(a.descZh, a.descEn)}</p>
        ${(a.creditZh || a.creditEn) ? `<div class="photo-credit">${E(T(a.creditZh, a.creditEn))}</div>` : ''}
        <div class="lm-card-foot">
          <button class="btn btn-sm ${adStamped ? '' : 'btn-pri'}" data-a="openAddon:${a.id}">${adStamped ? T('查看／已蓋章', 'View · Stamped') : T('簡介與蓋章 →', 'Info & Stamp →')}</button>
          ${sourceLinkPillHTML(a.url)}
        </div>
      </div>
    </article>`;
  }).join('');

  return `<main class="wrap fade-in">
    <div class="sub-bar">
      <button class="btn btn-sm" data-a="go:S02">← ${T('返回地圖', 'Back to Map')}</button>
      <span class="badge">${done}/${lms.length} ${T('核心地標已解鎖', 'Core POIs Unlocked')}</span>
      <span class="badge badge-bl">${S.persona === 'visitor' ? T('✈ 已為旅客突顯禮儀提醒', '✈ Showing Visitor Etiquette') : T('🏠 已為本地人突顯深度視角', '🏠 Showing Local Angle')}</span>
    </div>
    <section class="d-banner">
      <img src="${E(d.cover)}" alt="${E(T(d.zh, d.en))}" onerror="window.__bannerFallback(this)">
      <div class="d-banner-in">
        <div><h1 class="scale-title" tabindex="-1" style="color:#fff">${T(d.zh, d.en)}</h1>
          <div class="scale-sm" style="opacity:.92">${E(d.jp)} · ${T(d.tagZh, d.tagEn)}</div></div>
        <div class="row">
          <button class="btn btn-sm" style="background:rgba(255,255,255,.94);color:#0F172A" data-a="sayD:${d.id}">🔊 ${T('聽發音', 'Pronounce')}</button>
        </div>
      </div>
    </section>
    <div class="route-strip">
      <div style="flex:1;min-width:220px"><strong class="scale-sm" style="color:${d.id === 'ISL' ? 'var(--am)' : 'var(--tl)'}">
        ${d.id === 'ISL' ? T('⚠ 交通與分島提醒', '⚠ Island Transit Notice') : T('🚶 同區真實動線說明', '🚶 Realistic District Flow')}</strong>
        <div class="scale-sm mt1">${T(d.routeNoteZh, d.routeNoteEn)}</div></div>
    </div>
    <h2 class="scale-h2 mb2">${T(`核心實景尋寶地標（${lms.length} 站）`, `Core Photo-Hunt Landmarks (${lms.length} Stops)`)}</h2>
    <div class="lm-grid">${cards}</div>
    ${done >= lms.length ? `<div class="card mt3 row between" style="border:2px solid var(--tl);background:var(--tl-bg)">
      <div><strong class="scale-h2" style="color:var(--tl)">🎉 ${T(`本區 ${lms.length} 個核心地標已經集齊！`, `All ${lms.length} core landmarks complete!`)}</strong>
        <div class="scale-sm">${isDistrictStamped(d.id) ? T('本區護照印章已蓋妥，可前往護照欣賞。', 'This district stamp is unlocked in your Passport.') : T('前往護照為本區蓋章！', 'Head to Passport to claim your district stamp!')}</div></div>
      <button class="btn btn-pri" data-a="go:S09">${T('前往我的護照 →', 'Open Passport →')}</button>
    </div>` : ''}
    <section class="mt3">
      <h2 class="scale-h2">${T(`同區順路延伸站（${distAddons.length} 站 · 可查看實景相片並蓋章收藏）`, `Nearby Neighbourhood Add-Ons (${distAddons.length} Stops · Photos & Stamps)`)}</h2>
      <div class="addon-strip-grid">${addonCards}</div>
    </section>
  </main>`;
}

function voiceSelectOptions() {
  const curated = getCuratedVoices();
  const autoLbl = T('自動挑選最佳語音（預設廣東話 / English）', 'Auto-pick best voice (Cantonese / English default)');
  return `<option value="" ${!S.voiceURI ? 'selected' : ''}>${autoLbl}</option>` + curated.map(c =>
    `<option value="${E(c.uri)}" ${S.voiceURI === c.uri ? 'selected' : ''}>${E(T(c.labelZh, c.labelEn))}</option>`
  ).join('');
}

function viewS06() {
  const lm = getLM(UI.lmid);
  const d = getD(lm.d);
  const f = foundArr(lm.id);
  const p = lm.pins[UI.pinIdx];
  const dlms = getDLMs(lm.d);
  const nextLM = dlms.find(x => !lmDone(x.id) && x.id !== lm.id);
  const allDistrictDone = distDoneCount(lm.d) >= dlms.length;
  const lmStamped = isLMStamped(lm.id);
  const lenses = [T('背景故事', 'Background'), T('睇點特色', 'Highlights'), T('街坊貼士', 'Local Tip')];
  const storyBody = S.lang === 'zh' ? p.z[UI.lens] : p.e[UI.lens];

  const pinsHTML = lm.pins.map((pn, idx) => {
    const isF = f.includes(idx);
    const isSel = idx === UI.pinIdx;
    const isH = idx === UI.hintedPin && !isF;
    const isFl = idx === UI.flashPinIdx;
    return `<button class="pin ${isF ? 'found' : ''} ${isSel ? 'sel' : ''} ${isH ? 'hinted' : ''} ${isFl ? 'flash' : ''}" style="left:${pn.x}%;top:${pn.y}%"
      data-a="pin:${idx}" aria-label="${E(T(`線索 ${idx + 1}：${pn.tn[0]}`, `Clue ${idx + 1}: ${pn.tn[1]}`))}">
      <span class="pin-core">${isF ? '✓' : idx + 1}</span></button>`;
  }).join('');

  const missionStepsHTML = lm.pins.map((pn, idx) => {
    const isF = f.includes(idx);
    const isSel = idx === UI.pinIdx;
    return `<button class="ms-step ${isF ? 'is-done' : ''} ${isSel ? 'is-sel' : ''}" data-a="pin:${idx}"
      aria-label="${E(T(`線索 ${idx + 1}：${pn.tn[0]}${isF ? '（已搵到）' : ''}`, `Clue ${idx + 1}: ${pn.tn[1]}${isF ? ' (found)' : ''}`))}">
      <span class="ms-dot">${isF ? '✓' : idx + 1}</span>
      <span class="ms-lbl">${T(`點 ${idx + 1}`, `Pin ${idx + 1}`)}</span>
    </button><span class="ms-arrow" aria-hidden="true">→</span>`;
  }).join('') + `<button class="ms-step ms-stamp ${lmStamped ? 'is-stamped' : ''}" data-a="${lmStamped ? 'go:S09' : 'stampLM:' + lm.id}"
    aria-label="${E(lmStamped ? T('已蓋章，前往護照查看', 'Stamped—open Passport') : T('收集此地標印章', 'Collect landmark stamp'))}">
    <span class="ms-dot">${lmStamped ? '✓' : '印'}</span>
    <span class="ms-lbl">${lmStamped ? T('去護照', 'Passport') : T('蓋印', 'Stamp')}</span>
  </button>`;

  const miniPinsHTML = lm.pins.map((pn, idx) => {
    const isSel = idx === UI.pinIdx;
    const isF = f.includes(idx);
    if (isSel) {
      return `<span class="mini-pin active ${isF ? 'found' : ''}" style="left:${pn.x}%;top:${pn.y}%" aria-hidden="true">${isF ? '✓' : idx + 1}</span>`;
    }
    return `<span class="mini-pin ghost ${isF ? 'found' : ''}" style="left:${pn.x}%;top:${pn.y}%" aria-hidden="true"></span>`;
  }).join('');

  const cluePills = lm.pins.map((pn, idx) => {
    const isF = f.includes(idx);
    const isSel = idx === UI.pinIdx;
    return `<button class="clue-pill ${isF ? 'found' : ''} ${isSel ? 'sel' : ''}" data-a="pin:${idx}">
      <span>${isF ? '✓' : idx + 1}.</span><span class="cp-t">${T(pn.tn[0], pn.tn[1])}</span></button>`;
  }).join('');

  const sibs = dlms.map(s => `<button class="sib-btn ${s.id === lm.id ? 'on' : ''}" data-a="openLM:${s.id}">
    <img src="${E(s.img)}" alt="" onerror="window.__imgFallback(this,'${s.tags[0] || 'heritage'}','${E(T(s.zh, s.en))}')">
    <div style="min-width:0;flex:1"><div class="scale-sm" style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${T(s.zh, s.en)}</div>
      <div class="muted" style="font-size:.76rem">${foundArr(s.id).length}/3 ${lmDone(s.id) ? '✓' : ''}</div></div></button>`).join('');

  const nearbyList = (lm.nearby || []).map(aid => getAddon(aid)).filter(Boolean);
  const phrasesHTML = (lm.phrases || []).map((ph, idx) => `
    <div class="phrase-item">
      <div style="min-width:0;flex:1">
        <div class="scale-sm" style="font-weight:700">${E(ph[0])}</div>
        <div class="muted" style="font-size:.78rem">${E(ph[1])}</div>
        <div class="scale-sm" style="color:var(--tl)">${E(ph[2])}</div>
      </div>
      <button class="btn btn-sm" data-a="sayPhrase:${idx}" aria-label="${T('讀出短句', 'Speak phrase')}">🔊</button>
    </div>`).join('');

  // Strictly read-only info/etiquette list (NEVER clickable buttons)
  const infoListHTML = (lm.prep || []).map(pr => `
    <li class="info-item">
      <span class="info-bullet" aria-hidden="true">•</span>
      <span class="scale-sm">${E(T(pr[0], pr[1]))}</span>
    </li>`).join('');

  const adaptiveContent = S.persona === 'visitor'
    ? `<p class="scale-sm" style="margin:0">${E(T(lm.visZh, lm.visEn))}</p>`
    : `<p class="scale-sm" style="margin:0 0 8px">${E(T(lm.locZh, lm.locEn))}</p>
       ${lm.localDeep ? `<div class="local-deep-box scale-sm">
         <div class="dl-row"><strong>${T('最佳時段：', 'Best Time: ')}</strong>${E(T(lm.localDeep.bestTimeZh, lm.localDeep.bestTimeEn))}</div>
         <div class="dl-row"><strong>${T('取景貼士：', 'Framing Angle: ')}</strong>${E(T(lm.localDeep.angleZh, lm.localDeep.angleEn))}</div>
         <div class="dl-row"><strong>${T('城市脈絡：', 'Urban Context: ')}</strong>${E(T(lm.localDeep.contextZh, lm.localDeep.contextEn))}</div>
       </div>` : ''}`;

  return `<main class="wrap fade-in">
    <div class="sub-bar">
      <button class="btn btn-sm" data-a="openD:${d.id}">← ${T('返回', 'Back to')} ${T(d.zh, d.en)}</button>
      <h1 class="scale-title" tabindex="-1">${T(lm.zh, lm.en)}</h1>
      <span class="badge ${f.length >= 3 ? 'badge-tl' : ''}">${T('已探索熱點', 'Explored')} ${f.length}/3</span>
      <span class="badge">${lm.flat ? T('♿ 平坦好行', '♿ Step-free / Flat') : T('⚠ 較斜石級', '⚠ Steep Stone Steps')}</span>
    </div>

    <section class="s06-mission" aria-label="${T('尋寶任務進度', 'Photo-hunt mission progress')}">
      <div class="s06-mission-top">
        <div class="s06-mission-copy">
          <span class="badge badge-tl">🎯 ${T('尋寶任務', 'Mission')}</span>
          <span class="scale-sm"><strong>${T('點解要撳呢啲圓點？', 'Goal: ')}</strong>${T('喺相片撳齊 3 個數字圓點，解鎖現場故事並自動蓋章儲入底部「護照」！', 'Tap all 3 numbered dots on the photo to unlock stories and collect this stamp in your Passport.')}</span>
        </div>
        <span class="badge ${lmStamped ? 'badge-tl' : 'badge-am'}">${lmStamped ? T('✓ 已蓋章・已入護照', '✓ Stamped') : T(`仲差 ${Math.max(0, 3 - f.length)} 個點`, `${Math.max(0, 3 - f.length)} left`)}</span>
      </div>
      <div class="mission-steps" role="group" aria-label="${T('三步尋寶與蓋章流程', 'Three clues to stamp tracker')}">${missionStepsHTML}</div>
    </section>

    <div class="hunt-grid">
      <div class="hunt-left">
        <div class="photo-box" id="s06PhotoBox" data-swipe="1">
          <img src="${E(lm.img)}" alt="${E(T(lm.zh, lm.en))}" onerror="window.__imgFallback(this,'${lm.tags[0] || 'heritage'}','${E(T(lm.zh, lm.en))}')">
          ${pinsHTML}
        </div>
        <div class="active-clue-bar" role="status" aria-live="polite">
          <div class="active-clue-text">
            <span class="badge ${f.includes(UI.pinIdx) ? 'badge-tl' : 'badge-am'}">${f.includes(UI.pinIdx) ? '✓' : UI.pinIdx + 1}</span>
            <span class="scale-sm"><strong>${T(`正查看第 ${UI.pinIdx + 1} 點：`, `Selected Pin ${UI.pinIdx + 1}: `)}</strong>${E(T(p.tn[0], p.tn[1]))}</span>
          </div>
          <button class="btn btn-sm btn-pri jump-story-btn" data-a="jumpStory">↓ ${T('睇呢個故事', 'Read Story')}</button>
        </div>
        <div class="mm-strip">
          <span class="scale-sm muted">${T('點擊相片閃爍圓點、鍵盤 ←/→ 或下方按鈕切換線索', 'Tap pulsing pins, ←/→ keys or buttons below')}</span>
          <div class="row">
            <button class="btn btn-sm btn-am" data-a="hint" ${S.ai === 'off' ? 'disabled' : ''}>💡 ${T('提示', 'Hint')}</button>
            <button class="btn btn-sm btn-bl" data-a="voicePanel">${T('🎙 語音指令', '🎙 Voice Cmd')}</button>
            <button class="btn btn-sm" data-a="why">${T('提示邏輯', 'How It Works')}</button>
          </div>
        </div>
        <div class="sibling-row">${sibs}</div>
        ${sourceNoteHTML(lm.url, lm.creditZh, lm.creditEn)}
      </div>

      <div class="hunt-right">
        <div class="pbar"><i style="width:${Math.round(f.length / 3 * 100)}%"></i></div>
        <div class="clue-pills" role="group" aria-label="${T('相片熱點鍵盤導覽', 'Accessible hotspot buttons')}">${cluePills}</div>

        <div class="stamp-action-box ${lmStamped ? '' : 'pending'}">
          <div class="row between">
            <div style="flex:1;min-width:190px">
              <strong class="scale-h2">${lmStamped ? T('✓ 已蓋章收藏此地標！', '✓ Landmark Stamp Collected!') : T(`印章收集（${f.length}/3）`, `Stamp Progress (${f.length}/3)`)}</strong>
              <div class="scale-sm" style="opacity:.94">${lmStamped
                ? T(`已於 ${S.lmStamps[lm.id]} 存入「護照」（本區完成 ${distDoneCount(lm.d)}/${dlms.length} 個地標）。`, `Saved on ${S.lmStamps[lm.id]} in your Passport (${distDoneCount(lm.d)}/${dlms.length} in this district).`)
                : T(`仲差 ${Math.max(0, 3 - f.length)} 個相片圓點即自動蓋章；儲齊同區 3 站可獲地區印章（存放於「護照」）。`, `Tap ${Math.max(0, 3 - f.length)} more photo pin(s) to auto-stamp. Collect 3 stops for the district stamp in Passport.`)}</div>
            </div>
            <button class="btn ${lmStamped ? '' : 'btn-pri'}" style="${lmStamped ? 'background:#fff;color:#0F766E' : ''}" data-a="stampLM:${lm.id}" ${lmStamped ? 'disabled' : ''}>
              ${lmStamped ? T('✓ 已蓋章', '✓ Stamped') : T('🖋 直接蓋章', '🖋 Stamp Now')}
            </button>
          </div>
          ${(lmStamped || f.length >= 3) ? `<div class="row">
            <button class="btn btn-sm" style="background:#fff;color:#0F766E" data-a="go:S09">${T('前往護照睇印章 →', 'Open Passport →')}</button>
            ${(!allDistrictDone && nextLM) ? `<button class="btn btn-sm" style="background:#fff;color:#0F766E" data-a="openLM:${nextLM.id}">${T('下一個地標：' + nextLM.zh + ' →', 'Next: ' + nextLM.en + ' →')}</button>` : ''}
          </div>` : ''}
        </div>

        <article class="story-card" id="s06StoryCard" data-swipe="1">
          <div class="row between mb1">
            <span class="badge ${f.includes(UI.pinIdx) ? 'badge-tl' : ''}">${T('熱點線索', 'Hotspot')} ${UI.pinIdx + 1}/3</span>
            ${sourceLinkPillHTML(lm.url)}
          </div>
          <div class="clue-locator" aria-label="${T('線索喺相片上嘅對應位置', 'Where this clue sits on the photo')}">
            <div class="clue-locator-img-wrap">
              <img src="${E(lm.img)}" alt="${E(T(`${lm.zh} 第 ${UI.pinIdx + 1} 號標記位置縮圖`, `${lm.en} marker ${UI.pinIdx + 1} location thumbnail`))}" onerror="window.__imgFallback(this,'${lm.tags[0] || 'heritage'}','${E(T(lm.zh, lm.en))}')">
              ${miniPinsHTML}
            </div>
            <div class="clue-locator-meta">
              <div class="scale-sm"><strong>📍 ${T(`標記位置：第 ${UI.pinIdx + 1} 號`, `Photo Marker #${UI.pinIdx + 1}`)}</strong></div>
              <div class="muted scale-sm">${T(`圖中亮圈對應「${p.tn[0]}」，唔使拉返上去靠記憶搵。`, `Highlighted ring shows “${p.tn[1]}” so you can check while reading.`)}</div>
              <button class="btn btn-sm btn-bl mt1" data-a="focusPhotoPin">↑ ${T('返大圖睇標記', 'Show on Photo')}</button>
            </div>
          </div>
          <h2 class="scale-title">${T(p.tn[0], p.tn[1])}</h2>
          <div class="lens-tabs" role="tablist">
            ${lenses.map((lb, i) => `<button class="lens-tab ${UI.lens === i ? 'on' : ''}" role="tab" aria-selected="${UI.lens === i}" data-a="lens:${i}">${lb}</button>`).join('')}
          </div>
          <p class="scale-txt" style="margin:0 0 18px">${E(storyBody)}</p>
          <div class="row between" style="padding-top:12px;border-top:1px solid var(--bd)">
            <div class="row">
              <button class="btn btn-sm btn-pri" data-a="sayPin">${UI.speakPlaying ? '■ ' + T('停止', 'Stop') : '▶ ' + T('朗讀故事', 'Listen')}</button>
              <button class="btn btn-sm btn-bl" data-a="speed">${S.sp}x ${S.sp === 0.5 ? T('慢', 'Slow') : S.sp === 1.6 ? T('快', 'Fast') : T('正常', 'Std')}</button>
            </div>
            <button class="btn btn-sm" data-a="nextPin">${T('下一個熱點 →', 'Next Hotspot →')}</button>
          </div>
        </article>

        <div class="adapt-box">
          <div class="row between mb1">
            <strong class="scale-sm" style="color:var(--bl)">✨ ${S.persona === 'visitor' ? T('旅客模式 · 禮儀提醒', 'Visitor Mode · Etiquette') : T('本地模式 · 深入觀察與拍攝', 'Local Mode · Deep-Dive')}</strong>
            <button class="btn btn-sm" data-a="persona">${T('切換模式', 'Switch Mode')}</button>
          </div>
          ${adaptiveContent}
        </div>
      </div>
    </div>

    <section class="hunt-extras ${S.persona === 'local' ? 'cols-2' : ''}">
      <div class="card">
        <strong class="scale-h2">📍 ${T('同區順路延伸站', 'Nearby Add-On Stops')}</strong>
        <p class="scale-sm muted" style="margin:4px 0 6px">${T('點擊查看該處實景相片、介紹及獨立蓋章：', 'Tap to inspect photos, details & collect stamps:')}</p>
        ${nearbyList.map(a => `<button class="mini-addon" data-a="openAddon:${a.id}">
          <img class="mini-addon-img" src="${E(a.img)}" alt="" onerror="window.__imgFallback(this,'${a.cat}','${E(T(a.zh, a.en))}')">
          <div style="min-width:0;flex:1">
            <div class="scale-sm" style="font-weight:700">${T(a.zh, a.en)}</div>
            <div class="muted" style="font-size:.78rem">${S.addonStamps[a.id] ? T('✓ 已蓋章', '✓ Stamped') : (a.cat === 'heritage' ? T('古蹟歷史', 'Heritage') : a.cat === 'photo' ? T('街景打卡', 'Photo') : T('海濱／河畔慢活', 'Waterfront'))}</div>
          </div>
          <span>→</span></button>`).join('')}
      </div>
      ${S.persona === 'visitor' ? `<div class="card">
        <strong class="scale-h2">💬 ${T('實用廣東話問路短句', 'Polite Cantonese Phrases')}</strong>
        <p class="scale-sm muted" style="margin:4px 0 6px">${T('撳右側喇叭即聽粵語讀音：', 'Tap the speaker icon to hear polite phrasing:')}</p>
        ${phrasesHTML}
      </div>` : ''}
      <div class="card">
        <strong class="scale-h2">ℹ ${S.persona === 'visitor' ? T('到訪注意事項與禮儀（唯讀）', 'Visitor Info & Etiquette (Read-Only)') : T('現場貼士與注意事項（唯讀）', 'On-site Tips & Etiquette (Read-Only)')}</strong>
        <p class="scale-sm muted" style="margin:4px 0 6px">${S.persona === 'visitor' ? T('出發及參觀前請留意以下實務建議：', 'Practical guidance to keep in mind during your visit:') : T('實地行過去／影相時順手留意：', 'Quick practical notes while visiting:')}</p>
        <ul class="info-list">${infoListHTML}</ul>
      </div>
    </section>
  </main>`;
}

function viewS09() {
  const cards = D_ACTIVE.map(d => {
    const done = distDoneCount(d.id);
    const st = isDistrictStamped(d.id);
    const ready = canStampDistrict(d.id);
    return `<div class="stamp-card ${st ? 'stamped' : ''}">
      ${stampSVG(d.id, st)}
      <strong class="scale-h2">${T(d.zh, d.en)}</strong>
      <span class="scale-sm muted">${st
        ? T('已蓋印（' + S.stamps[d.id] + '）', 'Stamped (' + S.stamps[d.id] + ')')
        : `${T('完成進度', 'Progress')}: ${done}/3 ${T('個核心地標', 'core POIs')}`}</span>
      ${ready ? `<button class="btn btn-pri btn-sm btn-block" data-a="stamp:${d.id}">🖋 ${T('按此蓋印！', 'Tap to Stamp!')}</button>`
        : `<button class="btn btn-sm btn-block" data-a="openD:${d.id}">${st ? T('重溫該區', 'Revisit District') : T('前往探索', 'Explore District')}</button>`}
    </div>`;
  }).join('');

  const gallery = LM.map(lm => {
    const ok = lmDone(lm.id);
    return `<button class="pc-tile ${ok ? '' : 'locked'}" data-a="openLM:${lm.id}">
      <div class="pc-img"><img src="${E(lm.img)}" alt="${E(T(lm.zh, lm.en))}" onerror="window.__imgFallback(this,'${lm.tags[0] || 'heritage'}','${E(T(lm.zh, lm.en))}')"></div>
      <div class="pc-cap"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${T(lm.zh, lm.en)}</span><span>${ok ? '✓' : '🔒'}</span></div>
    </button>`;
  }).join('');

  const addonStamps = ADDON_LIST.map(a => {
    const ok = !!S.addonStamps[a.id];
    return `<button class="mini-addon" style="margin-top:0;${ok ? 'border-color:var(--tl);background:var(--tl-bg)' : ''}" data-a="openAddon:${a.id}">
      <img class="mini-addon-img" src="${E(a.img)}" alt="" onerror="window.__imgFallback(this,'${a.cat}','${E(T(a.zh, a.en))}')">
      <div style="min-width:0;flex:1">
        <div class="scale-sm" style="font-weight:700">${T(a.zh, a.en)}</div>
        <div class="muted" style="font-size:.76rem">${ok ? T('✓ 已蓋章（' + S.addonStamps[a.id] + '）', '✓ Stamped (' + S.addonStamps[a.id] + ')') : T('未到訪蓋章', 'Not stamped yet')}</div>
      </div>
      <span>${ok ? '✓' : '→'}</span>
    </button>`;
  }).join('');

  return `<main class="wrap fade-in">
    <h1 class="scale-title" tabindex="-1">${T('我的香港護照', 'My HK Passport')}</h1>
    <p class="scale-txt muted mt1 mb3">${T(`無時間壓力、慢慢收集：完成每區 3 個核心地標即解鎖該區印章，亦可逐一收集 ${ADDON_COUNT} 個延伸散步站印章。`, `Collect at your own pace: complete 3 core POIs per district to stamp it, plus ${ADDON_COUNT} neighbourhood add-on stamps.`)}</p>
    <div class="pass-grid">
      <div class="ticket-wrap">
        <div class="scale-sm muted mb2">${T('電子紀念車票（右方 4 個圓圈對應 4 區進度）', 'Digital Souvenir Ticket (4 circles mirror the 4 districts)')}</div>
        ${ticketSVG()}
        <div class="row mt2">
          <button class="btn btn-pri" data-a="dlTicket">⬇ ${T('下載紀念車票', 'Download Ticket')}</button>
          <button class="btn btn-bl" data-a="copySum">⧉ ${T('複製進度文字', 'Copy Progress')}</button>
        </div>
      </div>
      <div class="stamps-grid">${cards}</div>
    </div>
    <section class="mt3">
      <h2 class="scale-h2">${T(`${CORE_COUNT} 張核心地標明信片收藏（${totalLMStamps()}/${CORE_COUNT} 已蓋章）`, `${CORE_COUNT} Core Landmark Postcards (${totalLMStamps()}/${CORE_COUNT} Stamped)`)}</h2>
      <div class="gallery-grid">${gallery}</div>
    </section>
    <section class="mt3">
      <h2 class="scale-h2">${T(`${ADDON_COUNT} 個延伸散步站印章（${totalAddonStamps()}/${ADDON_COUNT} 已蓋章）`, `${ADDON_COUNT} Neighbourhood Add-On Stamps (${totalAddonStamps()}/${ADDON_COUNT} Stamped)`)}</h2>
      <div class="addon-stamps-grid">${addonStamps}</div>
    </section>
    <section class="card mt3 row between" style="border-color:var(--am)">
      <div>
        <strong class="scale-h2">${T('重設護照收集進度', 'Reset Passport Progress')}</strong>
        <div class="scale-sm muted">${T('保留你的語言及無障礙設定，只清除所有已探索熱點與印章紀錄。', 'Keeps your accessibility settings while clearing explored hotspots and stamps.')}</div>
      </div>
      <button class="btn ${UI.clrPassArmed ? 'btn-am' : ''}" data-a="clrPass">
        ${UI.clrPassArmed ? T('再撳一次確認重設護照', 'Tap again to confirm reset') : T('↺ 重設護照進度', '↺ Reset Passport')}
      </button>
    </section>
  </main>`;
}

function viewS10() {
  const pct = Math.round(S.ts * 100);
  const allStops = [
    ...LM.map(x => ({ ...x, kind: T('核心地標', 'Core POI') })),
    ...ADDON_LIST.map(x => ({ ...x, kind: T('延伸站', 'Add-On') }))
  ];

  return `<main class="wrap fade-in">
    <div class="sub-bar">
      <button class="btn btn-sm" data-a="go:${UI.prevSc === 'S10' ? 'S02' : UI.prevSc}">← ${T('返回上一頁', 'Back')}</button>
      <h1 class="scale-title" tabindex="-1">${T('設定、無障礙及資料來源', 'Settings, Accessibility & Sources')}</h1>
    </div>
    <div class="set-grid">
      <section class="card">
        <h2 class="scale-h2 mb2">${T('語言與閱讀字體大小', 'Language & Reading Scale')}</h2>
        <div class="row mb2">
          <button class="opt-btn ${S.lang === 'zh' ? 'on' : ''}" data-a="setLang:zh">中文（香港粵語／繁體）</button>
          <button class="opt-btn ${S.lang === 'en' ? 'on' : ''}" data-a="setLang:en">English (Bilingual)</button>
        </div>
        <div class="row between mb1"><strong class="scale-sm">${T('內文字體比例：', 'Body scale:')}</strong><span class="badge badge-tl">${pct}%</span></div>
        <div class="row">${[1, 1.25, 1.5, 2].map(v => `<button class="opt-btn ${S.ts === v ? 'on' : ''}" data-a="ts:${v}">${Math.round(v * 100)}%</button>`).join('')}</div>
        <div class="preview-box"><div class="badge mb1">${T('即時放大預覽卡', 'Live Preview Card')}</div>
          <p class="scale-txt" style="margin:0">${T('文武廟約建於 1847 年，高懸盤香可燃燒多日。撳唔同百分比即時放大全站閱讀文字，同時保持版面流暢不爆框。', 'Man Mo Temple dates to around 1847. Toggle percentages above to watch readable body text scale smoothly without breaking layout.')}</p></div>
      </section>

      <section class="card">
        <h2 class="scale-h2 mb2">${T('主題對比與減少動態', 'Theme Contrast & Motion')}</h2>
        <div class="row mb3">
          <button class="opt-btn ${S.th === 'light' ? 'on' : ''}" data-a="th:light">${T('淺色', 'Light')}</button>
          <button class="opt-btn ${S.th === 'dark' ? 'on' : ''}" data-a="th:dark">${T('深色', 'Dark')}</button>
          <button class="opt-btn ${S.th === 'aaa' ? 'on' : ''}" data-a="th:aaa">${T('高對比 AAA', 'AAA Contrast')}</button>
        </div>
        <div class="row mb3"><button class="opt-btn ${S.rm ? 'on' : ''}" data-a="rm">${S.rm ? T('✓ 減少動態：開', '✓ Reduce Motion: ON') : T('減少動態：關', 'Reduce Motion: OFF')}</button></div>
        <h2 class="scale-h2 mb1">${T('尋寶提示頻率（預設按需開啟）', 'Hint Behaviour (Opt-In Default)')}</h2>
        <div class="row mb2">
          <button class="opt-btn ${S.ai === 'ask' ? 'on' : ''}" data-a="ai:ask">${T('按掣先顯示（預設）', 'Ask Only (Default)')}</button>
          <button class="opt-btn ${S.ai === 'smart' ? 'on' : ''}" data-a="ai:smart">${T('智能輔助', 'Smart Assist')}</button>
          <button class="opt-btn ${S.ai === 'off' ? 'on' : ''}" data-a="ai:off">${T('關閉提示', 'Off')}</button>
        </div>
      </section>

      <section class="card">
        <h2 class="scale-h2 mb2">${T('朗讀語音與變速測試', 'Narration Voice & Speed Test')}</h2>
        <div class="scale-sm muted mb1">${T('精選語音清單（每種語言最多顯示 2 個離線／常用語音，離線如不支援將改為文字提示）：', 'Curated voices (auto + max 2 per language, preferring offline voices):')}</div>
        <select class="select-in mb2" style="width:100%" data-sel="voiceURI" aria-label="${T('選擇朗讀語音', 'Select narration voice')}">${voiceSelectOptions()}</select>
        <div class="row mb2">
          ${SPEEDS.map(v => `<button class="opt-btn ${Number(S.sp) === v ? 'on' : ''}" data-a="setSp:${v}">${v}x ${v === 0.5 ? T('慢', 'Slow') : v === 1.6 ? T('快', 'Fast') : T('正常', 'Std')}</button>`).join('')}
          <button class="btn btn-pri btn-sm" data-a="testVoice">🔊 ${T('試聽', 'Test')}</button>
        </div>
      </section>

      <section class="card">
        <h2 class="scale-h2 mb2">${T('私隱聲明與學術專題披露', 'Privacy Notice & Academic Disclosure')} <span class="badge badge-code">CIS336</span></h2>
        <div class="privacy-box scale-sm mb2">
          <ul style="padding-left:18px;margin:0">
            <li>${T('本系統為聖方濟各大學 <span class="badge badge-code">CIS336</span> 課程非商業學術教學原型，全離線執行於本機瀏覽器。', 'Non-commercial academic educational prototype for Saint Francis University <span class="badge badge-code">CIS336</span>, running 100% offline in your browser.')}</li>
            <li>${T('私隱保護：不收集任何個人資料、不啟用 GPS 定位或相機、無廣告與無第三方分析追蹤器。', 'Privacy-first: Zero personal data collection, zero GPS/camera access, and zero ad or analytics trackers.')}</li>
            <li>${T('儲存方式：探索與無障礙偏好僅儲存在本機 localStorage（hk18go_v8_state）。', 'Storage: Progress and preferences stay strictly in local browser storage (hk18go_v8_state).')}</li>
          </ul>
        </div>
        <button class="btn ${UI.clrAllArmed ? 'btn-am' : ''}" data-a="clrAll">
          ${UI.clrAllArmed ? T('再撳一次確認清除所有本機資料', 'Tap again to confirm clearing all data') : T('清除所有本機資料及設定', 'Clear All Local Data')}
        </button>
      </section>
    </div>

    <section class="card mt3">
      <h2 class="scale-h2">${T(`圖片及資料來源清單（全部 ${allStops.length} 個站點）`, `Image & Data Sources (All ${allStops.length} Stops)`)}</h2>
      <p class="scale-sm muted mt1 mb2">${T(`以下列出 ${CORE_COUNT} 個核心地標及 ${ADDON_COUNT} 個延伸站嘅官方資料連結及已核實圖片署名（僅標明有公開機構署名之站點）。`, `Lists official source pages and verified institutional photo credits for all ${CORE_COUNT} core POIs and ${ADDON_COUNT} extension stops.`)}</p>
      <div class="sources-list">
        ${allStops.map((item, idx) => {
          const hasCred = Boolean((item.creditZh && item.creditZh.trim()) || (item.creditEn && item.creditEn.trim()));
          const urlOk = hasURL(item.url);
          const src = parseSourceMeta(item.url);
          return `<div class="source-row scale-sm">
            <div style="min-width:0;flex:1">
              <strong>${idx + 1}. ${E(T(item.zh, item.en))}</strong>
              <span class="badge" style="margin-left:6px">${item.kind} · ${E(item.d)}</span>
              <div class="muted mt1">${hasCred ? E(T(item.creditZh, item.creditEn)) : (urlOk ? T('請經官方連結核實本地圖片原出處（不虛構署名）', 'Verify local asset origin via official link (no fabricated credit)') : T('待補官方連結後再核實來源', 'Official reference link pending'))}</div>
            </div>
            <div>${urlOk
              ? `<a href="${E(item.url)}" target="_blank" rel="noopener">${E(T(src.nameZh, src.nameEn))} (${E(src.domain)}) ↗</a>`
              : `<span class="badge">${T('待補官方連結', 'Official URL pending')}</span>`}</div>
          </div>`;
        }).join('')}
      </div>
    </section>
  </main>`;
}

function modalHTML() {
  if (!UI.modal) return '';
  let badge = T('規則與私隱說明', 'Logic & Privacy');
  let content = '';

  if (UI.modalCtx === 'addon') {
    const a = getAddon(UI.addonId);
    if (!a) return '';
    const adStamped = !!S.addonStamps[a.id];
    badge = T('同區延伸散步站', 'Neighbourhood Add-On Stop');
    content = `
      <div class="ai-stop-thumb mb2">
        <img src="${E(a.img)}" alt="${E(T(a.zh, a.en))}" onerror="window.__imgFallback(this,'${a.cat}','${E(T(a.zh, a.en))}')">
      </div>
      <div class="row between" style="gap:8px">
        <h2 class="scale-title">${T(a.zh, a.en)}</h2>
        ${isHighSteps(a) ? `<span class="badge badge-am">⚠ ${T('多石階', 'Steep Steps')}</span>` : ''}
      </div>
      <div class="scale-sm muted mb2">${E(a.jp)} · ${T(a.en, a.zh)}</div>
      <p class="scale-txt" style="margin:0 0 12px">${T(a.descZh, a.descEn)}</p>
      <div style="background:var(--bl-bg);padding:12px 14px;border-radius:12px;border:1px solid var(--bl)" class="scale-sm mb2">
        <strong>${T('到訪資訊（唯讀）：', 'Visitor Info (Read-Only): ')}</strong>${E(T(a.tipZh, a.tipEn))}
      </div>
      ${sourceNoteHTML(a.url, a.creditZh, a.creditEn)}
      <div class="row mt2">
        <button class="btn ${adStamped ? '' : 'btn-pri'}" data-a="stampAddon:${a.id}" ${adStamped ? 'disabled' : ''}>
          ${adStamped ? T('✓ 已蓋章收藏（' + S.addonStamps[a.id] + '）', '✓ Stamp Collected (' + S.addonStamps[a.id] + ')') : T('🖋 標記已到訪・蓋章', '🖋 Collect Stamp')}
        </button>
        <button class="btn btn-sm" data-a="openD:${a.d}">${T('前往 ' + getD(a.d).zh + ' 主頁', 'Open ' + getD(a.d).en + ' Hub')}</button>
        <button class="btn btn-sm" data-a="closeModal">${T('關閉', 'Close')}</button>
      </div>`;
  } else if (UI.modalCtx === 'hint') {
    const lm = getLM(UI.lmid);
    const f = foundArr(lm.id);
    const nextUn = lm.pins.findIndex((_, i) => !f.includes(i));
    const p = nextUn >= 0 ? lm.pins[nextUn] : null;
    content = `<h2 class="scale-title mb2">💡 ${T('尋寶提示', 'Clue Hint')}</h2>
      ${nextUn < 0
        ? `<p class="scale-txt">${T('你已經探索晒呢張相嘅所有 3 個熱點！', 'All 3 hotspots on this photo have been explored!')}</p>`
        : `<ol class="scale-txt" style="padding-left:20px;margin:0 0 14px">
            <li>${T('仲有 ' + (3 - f.length) + ' 粒圓點未探索，搵下邊個位置未出現 ✓。', (3 - f.length) + ' hotspot(s) remain unvisited on the photo.')}</li>
            ${UI.hintLv >= 2 ? `<li>${T('目標提示：「' + p.tn[0] + '」附近（已用黃框標示）。', 'Look near “' + p.tn[1] + '” (highlighted in amber).')}</li>` : ''}
          </ol>
          <div class="row mb2">
            ${UI.hintLv < 2 ? `<button class="btn btn-am btn-sm" data-a="hintMore">${T('標示未探索位置', 'Highlight Target Pin')}</button>` : ''}
            <button class="btn btn-pri btn-sm" data-a="closeModal">${T('返去撳圓點', 'Back to Photo')}</button>
          </div>`}`;
  } else if (UI.modalCtx === 'voice') {
    badge = T('免觸控語音指令面板', 'Hands-Free Voice Panel');
    content = `<h2 class="scale-title mb2">🎙 ${T('語音指令操作', 'Voice Command Controls')}</h2>
      <p class="scale-sm">${T('行路唔方便單手撳細掣時，可用口頭指令或直接點按下列按鈕控制朗讀及切換線索：', 'Use spoken commands or tap any command button below to navigate stories:')}</p>
      <div class="row mb2">
        <button class="btn btn-pri btn-sm" data-a="vc:read">▶ ${T('「朗讀 / 讀故事」', '“Read”')}</button>
        <button class="btn btn-bl btn-sm" data-a="vc:next">→ ${T('「下一格 / 下一個」', '“Next”')}</button>
        <button class="btn btn-am btn-sm" data-a="vc:hint">💡 ${T('「提示 / 幫手」', '“Hint”')}</button>
        <button class="btn btn-sm" data-a="vc:stop">■ ${T('「停止」', '“Stop”')}</button>
      </div>
      <div style="background:var(--cd2);padding:12px 14px;border-radius:12px;border:1px solid var(--bd)" class="scale-sm mb2">
        <div class="row between">
          <span>${UI.voiceListening ? T('● 正在聆聽…請講出「朗讀」「下一格」「提示」或「停止」', '● Listening… say Read, Next, Hint, or Stop') : T('本機離線網頁如被瀏覽器限制咪高峰辨識，可直接撳上方指令按鈕。', 'If your browser blocks live mic on offline file:// pages, use the command buttons above.')}</span>
          <button class="btn btn-sm btn-bl" data-a="micLive">${UI.voiceListening ? T('聆聽中…', 'Listening…') : T('🎤 用咪試講', '🎤 Try Live Mic')}</button>
        </div>
        ${UI.voiceHeard ? `<div class="mt1" style="font-weight:700;color:var(--tl)">${T('系統聽到：', 'Heard: ')}「${E(UI.voiceHeard)}」</div>` : ''}
      </div>`;
  } else if (UI.modalCtx === 'stampDone' && UI.stampModalInfo) {
    const smLm = getLM(UI.stampModalInfo.lmId) || getLM(UI.lmid);
    const smD = getD(smLm.d);
    const smDlms = getDLMs(smLm.d);
    const smDone = distDoneCount(smLm.d);
    const smNext = smDlms.find(x => !lmDone(x.id) && x.id !== smLm.id);
    const distHit = UI.stampModalInfo.distAutoStamped;
    badge = T('印章已收藏', 'Stamp Unlocked');
    content = `
      <div class="stamp-modal-head">
        ${distHit ? stampSVG(smD.id, true) : landmarkStampSVG(smD.id)}
        <h2 class="scale-title mt1">${T('🎉 蓋章成功！', '🎉 Stamp Collected!')}</h2>
        <div class="scale-h2" style="color:var(--tl);margin-top:4px">${E(T(smLm.zh, smLm.en))}</div>
        <div class="scale-sm muted mt1">${T(`已於 ${S.lmStamps[smLm.id] || todayISO()} 存入底部「護照」分頁`, `Saved on ${S.lmStamps[smLm.id] || todayISO()} inside your Passport tab`)}</div>
      </div>
      <div class="stamp-modal-progress">
        <div class="row between mb1">
          <strong class="scale-sm">${E(T(smD.zh, smD.en))}${T(' 地區進度', ' Progress')}</strong>
          <span class="badge ${smDone >= smDlms.length ? 'badge-tl' : ''}">${smDone}/${smDlms.length} ${T('地標', 'POIs')}</span>
        </div>
        <div class="pbar"><i style="width:${Math.round(smDone / smDlms.length * 100)}%"></i></div>
        ${distHit
          ? `<div class="scale-sm mt2" style="font-weight:700;color:var(--tl)">🎊 ${T(`同區 3 個地標齊晒！「${smD.zh}」地區印章已自動解鎖！`, `All 3 stops done! The ${smD.en} District Stamp is unlocked!`)}</div>`
          : `<div class="scale-sm muted mt1">${T(`儲齊同區 3 個核心地標，就會自動解鎖「${smD.zh}」地區印章。`, `Complete all 3 core landmarks to unlock the ${smD.en} District Stamp.`)}</div>`}
      </div>
      <div class="row mt2" style="justify-content:center">
        <button class="btn btn-pri" data-a="go:S09">${T('前往護照睇印章 →', 'View in Passport →')}</button>
        ${smNext ? `<button class="btn btn-bl" data-a="openLM:${smNext.id}">${T(`下一個：${smNext.zh} →`, `Next: ${smNext.en} →`)}</button>` : ''}
        <button class="btn" data-a="closeModal">${T('留喺度繼續睇故事', 'Keep Reading')}</button>
      </div>`;
  } else {
    content = `<h2 class="scale-title mb2">🛡 ${T('本地規則與透明規劃說明', 'Rule-Based Logic & Transparency')}</h2>
      <p class="scale-sm">${T('本系統完全採用透明本地規則計算，無雲端黑盒追蹤或演算法操控：', 'All hints and routes run on transparent offline rules with zero cloud profiling:')}</p>
      <div style="background:var(--cd2);padding:14px 16px;border-radius:12px;border:1px solid var(--bd)" class="scale-sm">
        <strong>${T('路線依據：', 'Routing Criteria: ')}</strong>${T('以「街景 / 河海 / 古蹟」主題加權為主，配合無障礙樓梯篩選；離島區每日只鎖定單一島嶼／村落（長洲、大澳或梅窩），絕不硬拼梅窩與大澳。你可隨時釘選、換站、排序、略過或移除任何一站。', 'Weighted by street, waterfront, and heritage tags plus step-free filters. Islands routes stay strictly on ONE island/village per day (never mixing Mui Wo and Tai O), with full pin, replace, reorder, skip & remove controls.')}<br>
        <strong>${T('私隱保護：', 'Privacy Status: ')}</strong>${T('零 GPS / 零相機 / 零個人追蹤。', 'Zero GPS / Zero Camera / Zero Trackers.')}
      </div>`;
  }

  return `<div class="modal-ov"><div class="modal-box" role="dialog" aria-modal="true">
    <div class="row between mb2"><span class="badge badge-bl">${badge}</span>
      <button class="btn btn-sm" data-a="closeModal" aria-label="${T('關閉視窗', 'Close modal')}">✕</button></div>
    ${content}
  </div></div>`;
}

// ─── RENDER LOOP ───
function render(keepScroll = false) {
  const prevY = window.scrollY;
  document.documentElement.dataset.theme = S.th;
  document.documentElement.lang = S.lang === 'zh' ? 'zh-HK' : 'en';
  document.documentElement.style.setProperty('--ts', String(S.ts));
  document.body.className = S.rm ? 'rm' : '';

  let body = '';
  if (UI.sc === 'S01') body = viewS01();
  else if (UI.sc === 'S02') body = viewS02();
  else if (UI.sc === 'S04') body = viewS04();
  else if (UI.sc === 'S06') body = viewS06();
  else if (UI.sc === 'S09') body = viewS09();
  else if (UI.sc === 'S10') body = viewS10();

  document.getElementById('app').innerHTML = headerHTML() + body + mobNavHTML() + modalHTML();
  window.scrollTo(0, keepScroll ? prevY : 0);
  if (!keepScroll && !UI.modal) focusMainHeading();
}

// ─── VOICE INTENT & EVENTS ───
function executeVoiceIntent(cmd, fromMic = false) {
  const c = (cmd || '').trim().toLowerCase();
  UI.voiceHeard = cmd || '';
  if (!c) {
    if (fromMic) showToast(T('聽唔到任何聲音，可直接撳上方指令按鈕！', 'No speech captured—use the command buttons above.'));
    render(true);
    return false;
  }
  if (/hint|提|幫|搵|clue|help/.test(c)) {
    UI.modal = true;
    UI.modalCtx = 'hint';
    UI.hintLv = 2;
    UI.hintedPin = getLM(UI.lmid).pins.findIndex((_, j) => !foundArr(UI.lmid).includes(j));
    render(true);
    return true;
  } else if (/next|下|轉|繼/.test(c)) {
    UI.pinIdx = (UI.pinIdx + 1) % 3;
    const f = foundArr(UI.lmid);
    if (!f.includes(UI.pinIdx)) f.push(UI.pinIdx);
    if (f.length >= 3 && !S.lmStamps[UI.lmid]) {
      S.lmStamps[UI.lmid] = todayISO();
      syncDistrictAutoStamp(getLM(UI.lmid).d);
    }
    save();
    UI.modal = null;
    render(true);
    showToast(T('已切換至熱點 ' + (UI.pinIdx + 1), 'Switched to Hotspot ' + (UI.pinIdx + 1)));
    return true;
  } else if (/stop|停|收聲|靜|唔讀/.test(c)) {
    stopSpeech();
    UI.modal = null;
    render(true);
    showToast(T('已停止朗讀', 'Stopped narration'));
    return true;
  } else if (/read|讀|講|聽|播/.test(c)) {
    UI.modal = null;
    const p = getLM(UI.lmid).pins[UI.pinIdx];
    speakText(S.lang === 'zh' ? p.z[UI.lens] : p.e[UI.lens], S.lang === 'zh' ? 'zh-HK' : 'en-GB');
    render(true);
    return true;
  } else {
    showToast(T('聽到「' + cmd + '」，請試講「朗讀／下一格／提示／停止」。', 'Heard “' + cmd + '” — say Read, Next, Hint, or Stop.'));
    render(true);
    return false;
  }
}

document.addEventListener('change', e => {
  const sel = e.target.dataset && e.target.dataset.sel;
  if (sel) {
    S[sel] = e.target.value;
    if (sel === 'planDist') {
      if (S.planDist !== 'ISL') S.planSubArea = 'auto';
      save();
      render(true);
      return;
    }
    save();
  }
});

function handleAction(el) {
  const raw = el.dataset.a;
  if (!raw) return;
  const i = raw.indexOf(':');
  const act = i < 0 ? raw : raw.slice(0, i);
  const val = i < 0 ? '' : raw.slice(i + 1);

  if (act === 'go') {
    stopSpeech();
    if (val === 'S10' && UI.sc !== 'S10') UI.prevSc = UI.sc;
    UI.sc = val;
    UI.modal = null;
    UI.clrPassArmed = false;
    UI.clrAllArmed = false;
    render();
  } else if (act === 'lang') {
    S.lang = S.lang === 'zh' ? 'en' : 'zh';
    S.voiceURI = '';
    save();
    render(true);
  } else if (act === 'setLang') {
    S.lang = val;
    S.voiceURI = '';
    save();
    render(true);
  } else if (act === 'persona') {
    S.persona = S.persona === 'visitor' ? 'local' : 'visitor';
    save();
    showToast(S.persona === 'visitor' ? T('已切換至旅客模式：顯示禮儀及問路短句', 'Visitor Mode ON') : T('已切換至本地模式：顯示拍攝貼士及城市脈絡', 'Local Mode ON'));
    render(true);
  } else if (act === 'view') {
    S.mapView = val;
    save();
    render(true);
  } else if (act === 'genRoute') {
    const dp = document.getElementById('pDist');
    const sub = document.getElementById('pSub');
    const w = document.getElementById('pWho');
    const t = document.getElementById('pTime');
    const v = document.getElementById('pVibe');
    if (dp) S.planDist = dp.value;
    if (sub) S.planSubArea = sub.value;
    if (w) S.planWho = w.value;
    if (t) S.planTime = t.value;
    if (v) S.planVibe = v.value;
    UI.regenSeed = 0;
    generatePlanRoute(false);
    render(true);
    showToast(T('已為你生成 ' + getD(S.planRoute.distId).zh + ' 路線！', 'Generated ' + getD(S.planRoute.distId).en + ' route!'));
  } else if (act === 'regenRoute') {
    generatePlanRoute(true);
    render(true);
    showToast(T('已重新編排未釘選站點！', 'Regenerated unpinned stops!'));
  } else if (act === 'pinStop') {
    togglePinStop(+val);
  } else if (act === 'repStop') {
    replacePlanStop(+val);
  } else if (act === 'mvUp') {
    movePlanStop(+val, -1);
  } else if (act === 'mvDn') {
    movePlanStop(+val, 1);
  } else if (act === 'skipStop') {
    toggleSkipStop(+val);
  } else if (act === 'rmStop') {
    removePlanStop(+val);
  } else if (act === 'openD') {
    stopSpeech();
    UI.modal = null;
    UI.dc = val;
    UI.sc = 'S04';
    render();
  } else if (act === 'openLM') {
    stopSpeech();
    UI.modal = null;
    const lm = getLM(val);
    UI.dc = lm.d;
    UI.lmid = val;
    UI.pinIdx = 0;
    UI.lens = 0;
    UI.hintedPin = -1;
    UI.flashPinIdx = -1;
    UI.stampModalInfo = null;
    UI.sc = 'S06';
    render();
  } else if (act === 'openAddon') {
    UI.addonId = val;
    UI.modalCtx = 'addon';
    UI.modal = true;
    render(true);
  } else if (act === 'focusPhotoPin') {
    triggerFlashPin(UI.pinIdx);
  } else if (act === 'jumpStory') {
    scrollToStoryCard();
  } else if (act === 'pin') {
    stopSpeech();
    visitPin(+val, true);
  } else if (act === 'nextPin') {
    stopSpeech();
    visitPin((UI.pinIdx + 1) % 3, true);
  } else if (act === 'stampLM') {
    const lm = getLM(val);
    if (lm && !S.lmStamps[val]) {
      const wasDistStamped = isDistrictStamped(lm.d);
      S.lmStamps[val] = todayISO();
      syncDistrictAutoStamp(lm.d);
      const distAutoStamped = !wasDistStamped && isDistrictStamped(lm.d);
      save();
      UI.stampModalInfo = { lmId: lm.id, distAutoStamped, manual: true };
      UI.modalCtx = 'stampDone';
      UI.modal = true;
      showToast(T('✓ 已蓋章收藏：' + lm.zh, '✓ Stamp collected: ' + lm.en));
      render(true);
    }
  } else if (act === 'stampAddon') {
    const ad = getAddon(val);
    if (ad && !S.addonStamps[val]) {
      S.addonStamps[val] = todayISO();
      save();
      showToast(T('✓ 已標記到訪並蓋章：' + ad.zh, '✓ Stamped add-on stop: ' + ad.en));
      render(true);
    }
  } else if (act === 'lens') {
    stopSpeech();
    UI.lens = +val;
    render(true);
  } else if (act === 'fav') {
    S.fav[val] = !S.fav[val];
    save();
    render(true);
  } else if (act === 'stamp') {
    if (canStampDistrict(val)) {
      S.stamps[val] = todayISO();
      save();
      showToast(T('成功蓋印：' + getD(val).zh + '！', 'Stamped: ' + getD(val).en + '!'));
      render(true);
    }
  } else if (act === 'sayD') {
    speakText(getD(val).zh, 'zh-HK');
  } else if (act === 'sayPhrase') {
    const lm = getLM(UI.lmid);
    const ph = lm.phrases && lm.phrases[+val];
    if (ph) speakText(ph[0], 'zh-HK');
  } else if (act === 'sayPin') {
    if (UI.speakPlaying) {
      stopSpeech();
      render(true);
      return;
    }
    const p = getLM(UI.lmid).pins[UI.pinIdx];
    speakText(S.lang === 'zh' ? p.z[UI.lens] : p.e[UI.lens], S.lang === 'zh' ? 'zh-HK' : 'en-GB');
    render(true);
  } else if (act === 'speed') {
    const idx = SPEEDS.indexOf(Number(S.sp));
    S.sp = SPEEDS[(idx + 1) % SPEEDS.length];
    save();
    if (UI.speakPlaying) {
      const p = getLM(UI.lmid).pins[UI.pinIdx];
      speakText(S.lang === 'zh' ? p.z[UI.lens] : p.e[UI.lens], S.lang === 'zh' ? 'zh-HK' : 'en-GB');
    } else {
      showToast(T('已設為 ' + S.sp + 'x', 'Speed set to ' + S.sp + 'x'));
    }
    render(true);
  } else if (act === 'setSp') {
    S.sp = +val;
    save();
    render(true);
  } else if (act === 'testVoice') {
    speakText(S.lang === 'zh' ? '歡迎嚟到 HK 18 Go！文武廟約建於一八四七年。' : 'Welcome to HK 18 Go! Man Mo Temple dates back to around 1847.', S.lang === 'zh' ? 'zh-HK' : 'en-GB');
    render(true);
  } else if (act === 'voicePanel') {
    UI.voiceHeard = '';
    UI.voiceListening = false;
    UI.modalCtx = 'voice';
    UI.modal = true;
    render(true);
  } else if (act === 'micLive') {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      showToast(T('此瀏覽器不支援即時咪高峰辨識，請直接撳上方指令按鈕。', 'Live mic unavailable here—use the buttons above.'));
      return;
    }
    try {
      const r = new SR();
      r.lang = S.lang === 'zh' ? 'yue-Hant-HK' : 'en-GB';
      r.interimResults = false;
      r.maxAlternatives = 1;
      let gotResult = false;
      UI.voiceListening = true;
      UI.voiceHeard = '';
      render(true);
      r.onresult = ev => {
        gotResult = true;
        UI.voiceListening = false;
        executeVoiceIntent(ev.results[0][0].transcript, true);
      };
      r.onerror = ev => {
        UI.voiceListening = false;
        showToast(T('咪高峰未能辨識（' + ev.error + '），請直接撳上方按鈕。', 'Mic error (' + ev.error + ')—use buttons above.'));
        render(true);
      };
      r.onend = () => {
        UI.voiceListening = false;
        if (!gotResult) showToast(T('未收到語音文字，請使用上方指令按鈕。', 'No transcript returned—use buttons above.'));
        render(true);
      };
      r.start();
    } catch (err) {
      UI.voiceListening = false;
      showToast(T('無法啟動咪高峰，請直接撳上方指令按鈕。', 'Could not start mic—use buttons above.'));
      render(true);
    }
  } else if (act === 'vc') {
    executeVoiceIntent(val, false);
  } else if (act === 'hint') {
    UI.modal = true;
    UI.modalCtx = 'hint';
    UI.hintLv = S.ai === 'smart' ? 2 : 1;
    if (S.ai === 'smart') {
      UI.hintedPin = getLM(UI.lmid).pins.findIndex((_, j) => !foundArr(UI.lmid).includes(j));
    }
    render(true);
  } else if (act === 'hintMore') {
    UI.hintLv = 2;
    UI.hintedPin = getLM(UI.lmid).pins.findIndex((_, j) => !foundArr(UI.lmid).includes(j));
    render(true);
  } else if (act === 'why') {
    UI.modal = true;
    UI.modalCtx = 'why';
    render(true);
  } else if (act === 'closeModal') {
    UI.modal = null;
    UI.stampModalInfo = null;
    render(true);
  } else if (act === 'ts') {
    S.ts = +val;
    save();
    render(true);
  } else if (act === 'th') {
    S.th = val;
    save();
    render(true);
  } else if (act === 'rm') {
    S.rm = !S.rm;
    save();
    render(true);
  } else if (act === 'ai') {
    S.ai = val;
    save();
    render(true);
  } else if (act === 'dlTicket') {
    try {
      const svg = ticketSVG().replace('width="100%"', 'width="800" height="350"');
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'hk18go-souvenir-ticket.svg';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(T('已下載紀念車票！', 'Souvenir ticket downloaded!'));
    } catch (err) {
      showToast(T('未能觸發下載', 'Download blocked'));
    }
  } else if (act === 'copySum') {
    const msg = T(
      `HK 18 Go! — 開放地區印章 ${stampedCount()}/${D_ACTIVE.length} · 核心地標 ${totalLMStamps()}/${CORE_COUNT} · 延伸站 ${totalAddonStamps()}/${ADDON_COUNT}`,
      `HK 18 Go! — District Stamps ${stampedCount()}/${D_ACTIVE.length} · Core POIs ${totalLMStamps()}/${CORE_COUNT} · Add-Ons ${totalAddonStamps()}/${ADDON_COUNT}`
    );
    const ok = () => showToast(T('已複製進度文字！', 'Progress copied!'));
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(msg).then(ok, () => showToast(msg));
    } else {
      showToast(msg);
    }
  } else if (act === 'clrPass') {
    if (!UI.clrPassArmed) {
      UI.clrPassArmed = true;
      render(true);
      return;
    }
    S.found = {};
    S.lmStamps = {};
    S.addonStamps = {};
    S.stamps = {};
    UI.clrPassArmed = false;
    save();
    showToast(T('已重設所有印章與探索進度', 'Passport progress reset'));
    render(true);
  } else if (act === 'clrAll') {
    if (!UI.clrAllArmed) {
      UI.clrAllArmed = true;
      render(true);
      return;
    }
    try {
      localStorage.removeItem(KEY);
    } catch (e) {}
    Object.assign(S, JSON.parse(JSON.stringify(DEF)));
    UI.clrAllArmed = false;
    UI.clrPassArmed = false;
    showToast(T('已清除所有本機資料及設定', 'All local data cleared'));
    render();
  }
}

document.addEventListener('click', e => {
  if (e.target.classList && e.target.classList.contains('modal-ov')) {
    UI.modal = null;
    render(true);
    return;
  }
  const el = e.target.closest('[data-a]');
  if (el) handleAction(el);
});

// Keyboard + Swipe Support
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && UI.modal) {
    UI.modal = null;
    render(true);
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.getAttribute('role') === 'button' && e.target.dataset.a) {
    e.preventDefault();
    handleAction(e.target);
    return;
  }
  if (UI.sc === 'S06' && !UI.modal) {
    if (e.key === 'ArrowRight') {
      stopSpeech();
      visitPin((UI.pinIdx + 1) % 3, true);
    }
    if (e.key === 'ArrowLeft') {
      stopSpeech();
      visitPin((UI.pinIdx + 2) % 3, true);
    }
  }
});

let sx = 0;
let sy = 0;
document.addEventListener('touchstart', e => {
  if (e.target.closest('[data-swipe]')) {
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
  }
}, { passive: true });

document.addEventListener('touchend', e => {
  if (!e.target.closest('[data-swipe]') || UI.sc !== 'S06' || UI.modal) return;
  const dx = e.changedTouches[0].clientX - sx;
  const dy = e.changedTouches[0].clientY - sy;
  if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.6) {
    stopSpeech();
    visitPin(dx < 0 ? (UI.pinIdx + 1) % 3 : (UI.pinIdx + 2) % 3, true);
  }
}, { passive: true });

render();