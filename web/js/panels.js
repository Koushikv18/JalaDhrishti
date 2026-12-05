// Shared UI panels: Start here, Rain & Complaints, plain feature cards, and What-if-it-rains simulator.
import { loadJSON, esc, fmt, pl, normWardName, stripWardNum, ptInGeom, minDistKm, interiorPoint, fuzzyMatchScore, nearestFeature } from './data.js';

const charts = [];
export const track = c => (charts.push(c), c);
export function destroyCharts() { while (charts.length) charts.pop().destroy(); }

export function barChart(canvas, labels, values, { label, color = '#1c5d8c', highlight = null, hiColor = '#9e5a00', unit = 'mm' } = {}) {
  const c = new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets: [{ label, data: values, backgroundColor: labels.map(l => (l === highlight ? hiColor : color)) }] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => `${fmt(x.raw)} ${unit}` } } }, scales: { x: { ticks: { maxTicksLimit: 9 } } } },
  });
  charts.push(c);
  return c;
}

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const scrollAnim = () => (reduceMotion() ? 'auto' : 'smooth');

export function extractWardCode(wardName) {
  const m = String(wardName || '').match(/^(\d+)\s*-/);
  if (m) return m[1];
  return normWardName(wardName).replace(/\s+/g, '-');
}

const START_COPY = {
  en: {
    headline: 'Is my area at risk of flooding?',
    sub: 'Check any Bengaluru street or ward in the Vrishabhavati valley in two taps.',
    locBtn: '📍 Use my location',
    locPrivacy: 'Only used on your phone to find your ward; nothing is uploaded.',
    locGoBtn: 'Share location now',
    locFinding: 'Finding your location…',
    locDenied: 'Location permission was blocked. No problem — search your area below or tap anywhere on the map.',
    locTimeout: 'Location check timed out indoors. Please search your area below or tap the map.',
    locNoGps: 'Location is unavailable on this device. Search your area below or tap the map instead.',
    tapBtn: '🗺️ Tap a spot on the map',
    tapHint: 'Tap anywhere on the map on the left (or above on phones) to see your flood risk card.',
    searchPh: 'Type area or ward (e.g. Kengeri, Chikkalasandra)…',
    searchEmpty: 'No match, try a nearby area like Kengeri, Rajajinagara, or Peenya.',
    tryLabel: 'Quick check:',
    meterLow: '● Lower',
    meterMed: '◆ Medium',
    meterHigh: '▲ High',
    highBadge: '▲ High chance of street waterlogging',
    medBadge: '◆ Medium chance of street waterlogging',
    lowBadge: '● Lower chance of street waterlogging',
    outBadge: 'Outside valley map',
    highSent: 'Water can collect quickly on streets here during heavy rain because several local problems overlap.',
    medSent: 'Moderate risk: certain low spots or choked drains can flood roads in a heavy downpour.',
    lowSent: 'Lower overall ward risk, though a single blocked street drain can still cause local puddles.',
    estNote: 'This is an estimate from maps and surveys, not an official flood warning. Validation showed the risk score does not match civic complaint counts.',
    whyTitle: 'Why we say this',
    doTitle: 'What you can do',
    doList: [
      'Call Bengaluru helpline 1533 if drains are blocked or water is rising.',
      'Call 112 right away if anyone is in danger or water enters homes.',
      'Keep drain grates near your gate clear of leaves and plastic.',
      'Park two-wheelers and cars on higher ground before a heavy storm.',
    ],
    waBtn: '💬 Share on WhatsApp',
    copyBtn: '🔗 Copy link',
    copiedBtn: '✓ Link copied',
    call1533: '📞 Call 1533',
    call112: '🚨 Call 112',
    againBtn: '🔍 Check another place',
    waMsg: (ward, tier, url) => `JalaDrishti flood check for ${ward}: ${tier}. Check details (map estimate): ${url}`,
    bFloodNear: (n, d) => n > 0
      ? `${n} known flood ${pl(n, 'spot has', 'spots have')} been recorded within 1.5 km (nearest is ${d} m away).`
      : `No official flood hotspot near this point (nearest mapped flood spot is ${d} m away).`,
    bBneckNear: n => n > 0
      ? `${n} blocked drain ${pl(n, 'spot', 'spots')} (silt, waste or past flooding) found within 1.5 km.`
      : 'No field-audited blocked drain spot found right beside this point.',
    bLostLakes: n => n > 0
      ? `${n} former lake ${pl(n, 'bed', 'beds')} within 1.5 km ${pl(n, 'has', 'have')} been lost or built over, removing natural water storage.`
      : 'No lost lake bed recorded near this spot.',
    bBuilt: p => `${p}% of ground here is covered by buildings and roads, leaving less soil to soak up rain.`,
    bComp: n => n > 0
      ? `Residents filed ${n} water and drain ${pl(n, 'complaint', 'complaints')} here between Jan and Jun 2025.`
      : 'Few civic water complaints recorded in this ward between Jan and Jun 2025.',
    outTitle: 'This spot is outside the Vrishabhavati valley',
    outBody: 'Our drain and lake surveys cover western and south-western Bengaluru. Tap inside the orange border or pick an area below:',
    simJumpBtn: 'Test what happens if it rains →',
    nextHeading: 'More ways to explore',
    cards: [
      { view: 'journey', title: 'The Story', sub: '6 short chapters explaining why Bengaluru streets flood' },
      { view: 'cascade', title: 'What if it rains?', sub: 'Compare normal, heavy, and extreme storms + top fixes' },
      { view: 'explorer', title: 'Explore the map', sub: 'Tap anywhere for nearest lake, drain and flood spot' },
    ],
    chips: [
      { key: 'Kengeri', label: 'Kengeri' },
      { key: 'Rajajinagara', label: 'Rajajinagara' },
      { key: 'Peenya', label: 'Peenya' },
      { key: 'Chikkalasandra', label: 'Chikkalasandra' },
    ],
    yourSpot: 'Your current spot',
  },
  kn: {
    headline: 'ನನ್ನ ಪ್ರದೇಶದಲ್ಲಿ ಪ್ರವಾಹದ ಅಪಾಯವಿದೆಯೇ?',
    sub: 'ವೃಷಭಾವತಿ ಕಣಿವೆಯ ಯಾವುದೇ ಬೀದಿ ಅಥವಾ ವಾರ್ಡ್ ಸ್ಥಿತಿಯನ್ನು ಎರಡೇ ಹಂತದಲ್ಲಿ ಪರಿಶೀಲಿಸಿ.',
    locBtn: '📍 ನನ್ನ ಸ್ಥಳ ಬಳಸಿ',
    locPrivacy: 'ನಿಮ್ಮ ವಾರ್ಡ್ ಹುಡುಕಲು ಮಾತ್ರ ನಿಮ್ಮ ಫೋನ್‌ನಲ್ಲಿ ಬಳಸಲಾಗುತ್ತದೆ; ಯಾವುದೇ ಮಾಹಿತಿ ಅಪ್‌ಲೋಡ್ ಆಗುವುದಿಲ್ಲ.',
    locGoBtn: 'ಈಗ ಸ್ಥಳ ಹಂಚಿಕೊಳ್ಳಿ',
    locFinding: 'ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಹುಡುಕಲಾಗುತ್ತಿದೆ…',
    locDenied: 'ಸ್ಥಳ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಚಿಂತಿಸಬೇಡಿ — ಕೆಳಗೆ ನಿಮ್ಮ ಏರಿಯಾ ಹುಡುಕಿ ಅಥವಾ ನಕ್ಷೆಯ ಮೇಲೆ ಒತ್ತಿ.',
    locTimeout: 'ಸ್ಥಳ ಮಾಹಿತಿ ತಡವಾಯಿತು. ದಯವಿಟ್ಟು ಕೆಳಗೆ ನಿಮ್ಮ ಏರಿಯಾ ಹುಡುಕಿ ಅಥವಾ ನಕ್ಷೆ ಒತ್ತಿ.',
    locNoGps: 'ಈ ಸಾಧನದಲ್ಲಿ ಲೊಕೇಶನ್ ಲಭ್ಯವಿಲ್ಲ. ಕೆಳಗೆ ಹುಡುಕಿ ಅಥವಾ ನಕ್ಷೆ ಒತ್ತಿ.',
    tapBtn: '🗺️ ನಕ್ಷೆಯಲ್ಲಿ ಸ್ಥಳ ಒತ್ತಿ',
    tapHint: 'ಸ್ಥಳೀಯ ಅಪಾಯ ತಿಳಿಯಲು ನಕ್ಷೆಯ ಮೇಲೆ ಎಲ್ಲಿಯಾದರೂ ಒತ್ತಿ.',
    searchPh: 'ಏರಿಯಾ ಅಥವಾ ವಾರ್ಡ್ ಹೆಸರು ಬರೆಯಿರಿ (ಉದಾ: ಕೆಂಗೇರಿ)…',
    searchEmpty: 'ಯಾವುದೇ ಫಲಿತಾಂಶವಿಲ್ಲ, ಕೆಂಗೇರಿ, ರಾಜಾಜಿನಗರ ಅಥವಾ ಪೀಣ್ಯ ಪ್ರಯತ್ನಿಸಿ.',
    tryLabel: 'ತ್ವರಿತ ಪರಿಶೀಲನೆ:',
    meterLow: '● ಕಡಿಮೆ',
    meterMed: '◆ ಮಧ್ಯಮ',
    meterHigh: '▲ ಹೆಚ್ಚು',
    highBadge: '▲ ಬೀದಿಯಲ್ಲಿ ನೀರು ನಿಲ್ಲುವ ಹೆಚ್ಚು ಅಪಾಯ',
    medBadge: '◆ ಬೀದಿಯಲ್ಲಿ ನೀರು ನಿಲ್ಲುವ ಮಧ್ಯಮ ಅಪಾಯ',
    lowBadge: '● ತುಲನಾತ್ಮಕವಾಗಿ ಕಡಿಮೆ ಅಪಾಯ',
    outBadge: 'ಕಣಿವೆ ಗಡಿಯ ಹೊರಗೆ',
    highSent: 'ಭಾರಿ ಮಳೆಯಲ್ಲಿ ಇಲ್ಲಿನ ರಸ್ತೆಗಳಲ್ಲಿ ನೀರು ಬೇಗನೆ ನಿಲ್ಲುವ ಸಾಧ್ಯತೆ ಹೆಚ್ಚಿದೆ.',
    medSent: 'ಮಧ್ಯಮ ಅಪಾಯ: ಭಾರಿ ಮಳೆಯಲ್ಲಿ ತಗ್ಗು ಪ್ರದೇಶಗಳು ಅಥವಾ ಕಟ್ಟಿದ ಕಾಲುವೆ ಬಳಿ ನೀರು ನಿಲ್ಲಬಹುದು.',
    lowSent: 'ವಾರ್ಡ್ ಮಟ್ಟದಲ್ಲಿ ಕಡಿಮೆ ಅಪಾಯವಿದೆ, ಆದರೂ ಬೀದಿ ಕಾಲುವೆ ಕಟ್ಟಿಕೊಂಡರೆ ನೀರು ನಿಲ್ಲಬಹುದು.',
    estNote: 'ಇದು ನಕ್ಷೆ ಮತ್ತು ಸಮೀಕ್ಷೆಯ ಅಂದಾಜು, ಅಧಿಕೃತ ಪ್ರವಾಹ ಎಚ್ಚರಿಕೆಯಲ್ಲ. ನಾಗರಿಕ ದೂರುಗಳ ಸಂಖ್ಯೆಗೆ ಈ ಅಂಕ ನೇರವಾಗಿ ಹೊಂದಿಕೆಯಾಗಿಲ್ಲ.',
    whyTitle: 'ಇದಕ್ಕೆ ಕಾರಣಗಳು',
    doTitle: 'ನೀವು ಏನು ಮಾಡಬಹುದು',
    doList: [
      'ಕಾಲುವೆ ಕಟ್ಟಿಕೊಂಡಿದ್ದರೆ ಅಥವಾ ನೀರು ನಿಂತರೆ ಬೆಂಗಳೂರು 1533 ಸಹಾಯವಾಣಿಗೆ ಕರೆ ಮಾಡಿ.',
      'ತುರ್ತು ಅಪಾಯವಿದ್ದರೆ ತಕ್ಷಣ 112 ಗೆ ಕರೆ ಮಾಡಿ.',
      'ಮನೆ ಮುಂದಿನ ಕಾಲುವೆ ಗ್ರೇಟಿಂಗ್‌ನಲ್ಲಿ ಎಲೆ ಮತ್ತು ಪ್ಲಾಸ್ಟಿಕ್ ಸೇರದಂತೆ ನೋಡಿಕೊಳ್ಳಿ.',
      'ಭಾರಿ ಮಳೆಗೆ ಮುನ್ನ ವಾಹನಗಳನ್ನು ಎತ್ತರದ ಜಾಗದಲ್ಲಿ ನಿಲ್ಲಿಸಿ.',
    ],
    waBtn: '💬 WhatsApp ಮೂಲಕ ಹಂಚಿ',
    copyBtn: '🔗 ಲಿಂಕ್ ನಕಲಿಸಿ',
    copiedBtn: '✓ ಲಿಂಕ್ ನಕಲಿಸಲಾಗಿದೆ',
    call1533: '📞 1533 ಗೆ ಕರೆ',
    call112: '🚨 112 ತುರ್ತು ಕರೆ',
    againBtn: '🔍 ಬೇರೆ ಸ್ಥಳ ಪರಿಶೀಲಿಸಿ',
    waMsg: (ward, tier, url) => `${ward} ಪ್ರವಾಹ ಅಂದಾಜು (${tier}) — JalaDrishti: ${url}`,
    bFloodNear: (n, d) => n > 0
      ? (n === 1 ? `1.5 ಕಿಮೀ ಒಳಗೆ 1 ಪ್ರವಾಹ ಪೀಡಿತ ತಾಣ ದಾಖಲಾಗಿದೆ (ಹತ್ತಿರದ್ದು ${d} ಮೀ ದೂರ).` : `1.5 ಕಿಮೀ ಒಳಗೆ ${n} ಪ್ರವಾಹ ಪೀಡಿತ ತಾಣಗಳು ದಾಖಲಾಗಿವೆ (ಹತ್ತಿರದ್ದು ${d} ಮೀ ದೂರ).`)
      : `ಸಮೀಪದಲ್ಲಿ ಪ್ರವಾಹ ತಾಣ ದಾಖಲಾಗಿಲ್ಲ (ಹತ್ತಿರದ್ದು ${d} ಮೀ ದೂರ).`,
    bBneckNear: n => n > 0
      ? (n === 1 ? '1.5 ಕಿಮೀ ಒಳಗೆ 1 ಕಾಲುವೆ ತಡೆ ಕಂಡುಬಂದಿದೆ.' : `1.5 ಕಿಮೀ ಒಳಗೆ ${n} ಕಾಲುವೆ ತಡೆಗಳು ಕಂಡುಬಂದಿವೆ.`)
      : 'ಈ ಸ್ಥಳದ ಪಕ್ಕದಲ್ಲಿ ಕಾಲುವೆ ತಡೆ ದಾಖಲಾಗಿಲ್ಲ.',
    bLostLakes: n => n > 0
      ? (n === 1 ? '1.5 ಕಿಮೀ ಒಳಗೆ 1 ಹಳೆಯ ಕೆರೆ ಜಾಗ ಕಣ್ಮರೆಯಾಗಿದೆ.' : `1.5 ಕಿಮೀ ಒಳಗೆ ${n} ಹಳೆಯ ಕೆರೆ ಜಾಗಗಳು ಕಣ್ಮರೆಯಾಗಿವೆ.`)
      : 'ಈ ಸ್ಥಳದ ಬಳಿ ಮುಚ್ಚಿದ ಕೆರೆ ದಾಖಲಾಗಿಲ್ಲ.',
    bBuilt: p => `ಇಲ್ಲಿನ ${p}% ಭೂಮಿ ಕಟ್ಟಡಗಳು ಮತ್ತು ರಸ್ತೆಗಳಿಂದ ಆವೃತವಾಗಿದೆ.`,
    bComp: n => n > 0
      ? (n === 1 ? 'ಜನವರಿ–ಜೂನ್ 2025ರಲ್ಲಿ ಇಲ್ಲಿ 1 ನೀರು/ಕಾಲುವೆ ದೂರು ದಾಖಲಾಗಿದೆ.' : `ಜನವರಿ–ಜೂನ್ 2025ರಲ್ಲಿ ಇಲ್ಲಿ ${n} ನೀರು/ಕಾಲುವೆ ದೂರುಗಳು ದಾಖಲಾಗಿವೆ.`)
      : 'ಜನವರಿ–ಜೂನ್ 2025ರಲ್ಲಿ ಈ ವಾರ್ಡ್‌ನಲ್ಲಿ ಕಡಿಮೆ ದೂರುಗಳು ದಾಖಲಾಗಿವೆ.',
    outTitle: 'ಈ ಸ್ಥಳ ವೃಷಭಾವತಿ ಕಣಿವೆಯ ಹೊರಗಿದೆ',
    outBody: 'ನಮ್ಮ ವಿವರವಾದ ಮಾಹಿತಿ ಪಶ್ಚಿಮ ಮತ್ತು ನೈಋತ್ಯ ಬೆಂಗಳೂರನ್ನು ಮಾತ್ರ ಒಳಗೊಂಡಿದೆ. ಕಿತ್ತಳೆ ಗಡಿಯೊಳಗೆ ಒತ್ತಿ ಅಥವಾ ಕೆಳಗಿನ ಏರಿಯಾ ನೋಡಿ:',
    simJumpBtn: 'ಮಳೆ ಬಂದರೆ ಏನಾಗುತ್ತದೆ ನೋಡಿ →',
    nextHeading: 'ಇನ್ನಷ್ಟು ನೋಡಿ',
    cards: [
      { view: 'journey', title: 'ಕಣಿವೆ ಕಥೆ', sub: 'ಬೆಂಗಳೂರಿನಲ್ಲಿ ಪ್ರವಾಹ ಏಕೆ ಬರುತ್ತದೆ (6 ಚಿಕ್ಕ ಅಧ್ಯಾಯಗಳು)' },
      { view: 'cascade', title: 'ಮಳೆ ಬಂದರೆ?', sub: 'ಸಾಮಾನ್ಯ, ಭಾರಿ ಮತ್ತು ಅತಿವೃಷ್ಟಿ ಮಳೆ ಪರೀಕ್ಷೆ' },
      { view: 'explorer', title: 'ನಕ್ಷೆ ನೋಡಿ', sub: 'ಹತ್ತಿರದ ಕೆರೆ, ಕಾಲುವೆ ಮತ್ತು ಪ್ರವಾಹ ಸ್ಥಳ ಹುಡುಕಿ' },
    ],
    chips: [
      { key: 'Kengeri', label: 'ಕೆಂಗೇರಿ' },
      { key: 'Rajajinagara', label: 'ರಾಜಾಜಿನಗರ' },
      { key: 'Peenya', label: 'ಪೀಣ್ಯ' },
      { key: 'Chikkalasandra', label: 'ಚಿಕ್ಕಲ್ಲಸಂದ್ರ' },
    ],
    yourSpot: 'ನಿಮ್ಮ ಪ್ರಸ್ತುತ ಸ್ಥಳ',
  },
};

function assessPoint(lngLat, loaded) {
  const pt = [lngLat.lng, lngLat.lat];
  const basinFC = loaded.get('basin');
  const wardsFC = loaded.get('wards');
  const nw = nearestFeature(pt, wardsFC, true);
  const inBasin = Boolean((basinFC?.features ?? []).some(f => ptInGeom(pt, f.geometry)));
  const wardP = nw?.inside ? nw.f.properties : null;
  const inVrish = inBasin || Boolean(wardP?.in_vrishabhavati);

  if (!inVrish) {
    return { outside: true, pt, wardName: wardP?.name || null };
  }

  const floodFC = loaded.get('flood_prone');
  const bneckFC = loaded.get('bottlenecks');
  const lostFC = loaded.get('lakes_lost');

  const countNear = (fc, km = 1.5) => {
    let n = 0;
    for (const f of fc?.features ?? []) {
      if (minDistKm(pt, f.geometry) <= km) n++;
    }
    return n;
  };
  const nearFlood = countNear(floodFC, 1.5);
  const nfObj = nearestFeature(pt, floodFC);
  const nearBneck = countNear(bneckFC, 1.5);
  const nearLost = countNear(lostFC, 1.5);

  const score = wardP?.local_risk_index ?? 30;
  const tier = score >= 50 ? 'high' : score >= 30 ? 'med' : 'low';
  return {
    outside: false,
    pt,
    wardP,
    wardName: wardP?.name || 'Vrishabhavati corridor',
    score,
    tier,
    nearFlood,
    nearestFloodM: nfObj ? Math.round(nfObj.distKm * 1000) : null,
    nearBneck,
    nearLost,
    builtPct: wardP?.built_up_pct ?? null,
    complaints: wardP?.water_complaints ?? 0,
  };
}

export function resolveWardFeature(chipKey, wardsFC) {
  const target = normWardName(chipKey);
  const feats = wardsFC?.features ?? [];
  const exact = feats.filter(f => normWardName(f.properties?.name) === target);
  const pick = exact.find(f => f.properties?.in_vrishabhavati) || exact[0] || feats.find(f => normWardName(f.properties?.name).includes(target));
  if (!pick) return null;
  const [lng, lat] = interiorPoint(pick.geometry);
  return { feature: pick, wardName: pick.properties.name, lng, lat };
}

export function renderStart(el, { loaded, map, lang = 'en', onNavigate, panelEl, initialSelection = null, onStateChange }) {
  const T = START_COPY[lang] || START_COPY.en;
  const wardsFC = loaded.get('wards');
  const chips = T.chips.map(c => {
    const resolved = resolveWardFeature(c.key, wardsFC);
    return resolved ? { ...c, ...resolved } : null;
  }).filter(Boolean);

  el.innerHTML = `<h2>${esc(T.headline)}</h2>
    <p class="muted">${esc(T.sub)}</p>
    <div class="start-actions">
      <button type="button" id="start-loc-btn" class="btn">${esc(T.locBtn)}</button>
      <button type="button" id="start-tap-btn" class="btn ghost">${esc(T.tapBtn)}</button>
    </div>
    <div class="start-search-wrap">
      <input id="start-search" class="start-search" type="search" placeholder="${esc(T.searchPh)}" autocomplete="off" aria-label="${esc(T.searchPh)}">
      <ul id="start-search-res" class="start-results" hidden role="listbox" aria-label="Area search matches"></ul>
    </div>
    <div class="chip-row" aria-label="${esc(T.tryLabel)}">
      <span class="muted" style="align-self:center;font-weight:600">${esc(T.tryLabel)}</span>
      ${chips.map((c, idx) => `<button type="button" class="chip-btn" data-quick="${idx}" data-ward="${esc(c.wardName)}">${esc(c.label)}</button>`).join('')}
    </div>
    <div id="start-status" aria-live="polite"></div>
    <div id="start-card" aria-live="polite"></div>
    <h3>${esc(T.nextHeading)}</h3>
    <div class="jump-cards">
      ${T.cards.map(c => `<button type="button" class="jump-card" data-jump="${c.view}">
        <span><b>${esc(c.title)}</b><small>${esc(c.sub)}</small></span>
        <span aria-hidden="true" style="font-size:20px;font-weight:700">→</span>
      </button>`).join('')}
    </div>`;

  const statusBox = el.querySelector('#start-status');
  const cardBox = el.querySelector('#start-card');
  const sInput = el.querySelector('#start-search');
  const sList = el.querySelector('#start-search-res');

  const showResultFor = (lngLat, { customPlace = null, updateHash = true } = {}) => {
    statusBox.innerHTML = '';
    const r = assessPoint(lngLat, loaded);
    onStateChange?.({ lngLat, customPlace, updateHash, outside: r.outside, wardName: r.wardName });
    map.flyTo({ center: [lngLat.lng, lngLat.lat], zoom: Math.max(map.getZoom(), 13), duration: reduceMotion() ? 0 : 700 });

    if (r.outside) {
      cardBox.innerHTML = `<div class="start-result" role="region" aria-labelledby="start-res-heading">
        <span class="risk-pill out">${esc(T.outBadge)}</span>
        <h3 id="start-res-heading" tabindex="-1" style="margin-top:8px">${esc(customPlace || r.wardName || T.outTitle)}</h3>
        <p>${esc(T.outBody)}</p>
        <div class="chip-row">
          ${chips.slice(0, 3).map((c, idx) => `<button type="button" class="chip-btn try-inside" data-quick="${idx}">${esc(c.label)}</button>`).join('')}
        </div>
        <p style="margin-top:8px"><button type="button" id="start-again-btn" class="btn ghost">${esc(T.againBtn)}</button></p>
      </div>`;
      cardBox.querySelectorAll('.try-inside').forEach(b => {
        b.onclick = () => {
          const c = chips[+b.dataset.quick];
          if (c) showResultFor({ lng: c.lng, lat: c.lat }, { customPlace: c.wardName, updateHash: true });
        };
      });
    } else {
      if (updateHash && r.wardP?.name) {
        const wCode = extractWardCode(r.wardP.name);
        if (location.hash !== `#ward=${encodeURIComponent(wCode)}`) {
          history.replaceState(null, '', `#ward=${encodeURIComponent(wCode)}`);
        }
      }
      const badgeTxt = r.tier === 'high' ? T.highBadge : r.tier === 'med' ? T.medBadge : T.lowBadge;
      const meterShort = r.tier === 'high' ? T.meterHigh : r.tier === 'med' ? T.meterMed : T.meterLow;
      const sentTxt = r.tier === 'high' ? T.highSent : r.tier === 'med' ? T.medSent : T.lowSent;
      const bullets = [
        T.bFloodNear(r.nearFlood, r.nearestFloodM ?? '–'),
        T.bBneckNear(r.nearBneck),
        T.bLostLakes(r.nearLost),
        r.builtPct != null ? T.bBuilt(r.builtPct) : null,
        T.bComp(r.complaints),
      ].filter(Boolean).slice(0, 4);

      const shareUrl = (() => {
        const u = new URL(location.href);
        if (r.wardP?.name) u.hash = `ward=${encodeURIComponent(extractWardCode(r.wardP.name))}`;
        return u.toString();
      })();
      const waHref = `https://wa.me/?text=${encodeURIComponent(T.waMsg(r.wardName, meterShort, shareUrl))}`;

      cardBox.innerHTML = `<div class="start-result" role="region" aria-labelledby="start-res-heading">
        <span class="risk-pill ${r.tier}">${esc(badgeTxt)}</span>
        <div class="risk-meter" role="img" aria-label="${esc(badgeTxt)}">
          <div class="meter-seg low ${r.tier === 'low' ? 'active' : ''}">${esc(T.meterLow)}</div>
          <div class="meter-seg med ${r.tier === 'med' ? 'active' : ''}">${esc(T.meterMed)}</div>
          <div class="meter-seg high ${r.tier === 'high' ? 'active' : ''}">${esc(T.meterHigh)}</div>
        </div>
        <h3 id="start-res-heading" tabindex="-1">${esc(customPlace && normWardName(customPlace) !== normWardName(r.wardName) ? `${customPlace} · ${r.wardName}` : r.wardName)}</h3>
        <p>${esc(sentTxt)}</p>
        <p class="muted" style="margin-top:4px">${esc(T.estNote)}</p>
        <h3 style="margin-bottom:4px">${esc(T.whyTitle)}</h3>
        <ul>${bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>
        <h3 style="margin-bottom:4px">${esc(T.doTitle)}</h3>
        <ul>${T.doList.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
        <div class="action-grid">
          <a class="btn call" href="tel:1533">${esc(T.call1533)}</a>
          <a class="btn ghost" href="tel:112">${esc(T.call112)}</a>
          <a class="btn wa" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">${esc(T.waBtn)}</a>
          <button type="button" id="start-copy-btn" class="btn ghost">${esc(T.copyBtn)}</button>
        </div>
        <div class="row" style="margin-bottom:0">
          <button type="button" id="start-to-sim" class="btn" style="flex:1">${esc(T.simJumpBtn)}</button>
          <button type="button" id="start-again-btn" class="btn ghost">${esc(T.againBtn)}</button>
        </div>
      </div>`;

      cardBox.querySelector('#start-to-sim')?.addEventListener('click', () => onNavigate('cascade'));
      cardBox.querySelector('#start-copy-btn')?.addEventListener('click', async btn => {
        const b = btn.currentTarget;
        try {
          await navigator.clipboard.writeText(shareUrl);
        } catch {
          /* fallback noop if clipboard blocked */
        }
        b.textContent = T.copiedBtn;
        setTimeout(() => { if (b.isConnected) b.textContent = T.copyBtn; }, 2200);
      });
    }

    cardBox.querySelector('#start-again-btn')?.addEventListener('click', () => {
      if (panelEl) panelEl.scrollTo({ top: 0, behavior: scrollAnim() });
      sInput.value = '';
      sList.hidden = true;
      sInput.focus();
    });

    const cardNode = cardBox.querySelector('.start-result');
    const headNode = cardBox.querySelector('#start-res-heading');
    if (cardNode) {
      cardNode.scrollIntoView({ behavior: scrollAnim(), block: 'start' });
      headNode?.focus({ preventScroll: true });
    }
  };

  el.querySelectorAll('.chip-btn[data-quick]').forEach(btn => {
    btn.onclick = () => {
      const c = chips[+btn.dataset.quick];
      if (c) showResultFor({ lng: c.lng, lat: c.lat }, { customPlace: c.wardName, updateHash: true });
    };
  });

  el.querySelector('#start-tap-btn').onclick = () => {
    statusBox.innerHTML = `<div class="what-box">${esc(T.tapHint)}</div>`;
    document.getElementById('map')?.focus?.();
  };

  el.querySelector('#start-loc-btn').onclick = () => {
    statusBox.innerHTML = `<div class="what-box">
      <p style="margin:0 0 8px">${esc(T.locPrivacy)}</p>
      <button type="button" id="start-loc-go" class="btn">${esc(T.locGoBtn)}</button>
    </div>`;
    statusBox.querySelector('#start-loc-go').onclick = () => {
      if (!navigator.geolocation) {
        statusBox.innerHTML = `<div class="notice">${esc(T.locNoGps)}</div>`;
        return;
      }
      statusBox.innerHTML = `<div class="what-box">${esc(T.locFinding)}</div>`;
      navigator.geolocation.getCurrentPosition(
        pos => {
          showResultFor(
            { lng: pos.coords.longitude, lat: pos.coords.latitude },
            { customPlace: T.yourSpot, updateHash: false }
          );
        },
        err => {
          const msg = err?.code === 1 ? T.locDenied : err?.code === 3 ? T.locTimeout : T.locNoGps;
          statusBox.innerHTML = `<div class="notice">${esc(msg)}</div>`;
        },
        { enableHighAccuracy: false, timeout: 8000 }
      );
    };
  };

  const searchLayers = ['wards', 'lakes_existing', 'lakes_lost', 'flood_prone', 'primary_drains', 'subbasins'];
  sInput.oninput = () => {
    const q = sInput.value.trim();
    sList.innerHTML = '';
    if (q.length < 2) { sList.hidden = true; return; }
    const scored = [];
    for (const lid of searchLayers) {
      const fc = loaded.get(lid);
      for (const f of fc?.features ?? []) {
        const name = f.properties?.name || f.properties?.Name || f.properties?.ward;
        if (!name) continue;
        const sc = fuzzyMatchScore(q, name);
        if (sc > 0) scored.push({ name, lid, f, sc: sc + (lid === 'wards' ? 5 : 0) });
      }
    }
    scored.sort((a, b) => b.sc - a.sc);
    const hits = scored.slice(0, 10);
    sList.hidden = false;
    if (!hits.length) {
      sList.innerHTML = `<li style="cursor:default"><small>${esc(T.searchEmpty)}</small></li>`;
      return;
    }
    sList.innerHTML = hits.map((h, idx) => `<li data-idx="${idx}" role="option" tabindex="0"><span>${esc(stripWardNum(h.name) || h.name)}</span><small>${h.lid === 'wards' ? 'Ward' : h.lid.replace(/_/g, ' ')}</small></li>`).join('');
    const pickIdx = idx => {
      const h = hits[idx];
      if (!h) return;
      const [lng, lat] = interiorPoint(h.f.geometry);
      sInput.value = h.name;
      sList.hidden = true;
      showResultFor({ lng, lat }, { customPlace: h.name, updateHash: true });
    };
    sList.onclick = e => { const li = e.target.closest('li[data-idx]'); if (li) pickIdx(+li.dataset.idx); };
    sList.onkeydown = e => { if (e.key === 'Enter') { const li = e.target.closest('li[data-idx]'); if (li) pickIdx(+li.dataset.idx); } };
  };

  el.querySelectorAll('.jump-card[data-jump]').forEach(btn => {
    btn.onclick = () => onNavigate(btn.dataset.jump);
  });

  if (initialSelection?.lngLat) {
    showResultFor(initialSelection.lngLat, {
      customPlace: initialSelection.customPlace ?? null,
      updateHash: Boolean(initialSelection.updateHash),
    });
  }

  return { showResultFor };
}

export async function renderReview(el, lang = 'en') {
  const [rain, gr, wardsFC] = await Promise.all([
    loadJSON('rain_summary.json'),
    loadJSON('grievances_summary.json'),
    loadJSON('wards.geojson'),
  ]);
  if (!rain && !gr) {
    el.innerHTML = '<div class="notice">Rain and complaints files could not load. Check your connection and try again.</div>';
    return;
  }
  const kn = lang === 'kn';
  const rows = rain?.rows || [];
  const elNino = rows.filter(r => r.el_nino === 'Y' && r.total != null);
  const laNina = rows.filter(r => r.la_nina === 'Y' && r.total != null);
  const neutral = rows.filter(r => r.el_nino !== 'Y' && r.la_nina !== 'Y' && r.total != null);
  const avg = arr => (arr.length ? arr.reduce((a, b) => a + b.total, 0) / arr.length : null);

  const wardArea = new Map((wardsFC?.features || []).map(f => [normWardName(f.properties.name), f.properties.area_km2]));
  const rankedWards = (gr?.vrish_wards || []).map((w, idx) => {
    const a = wardArea.get(normWardName(w.ward));
    return { ...w, rank: idx + 1, area_km2: a, per_km2: a ? w.water_drain / a : null };
  });

  el.innerHTML = `<h2>${kn ? 'ಮಳೆ ಮತ್ತು ದೂರುಗಳು' : 'Rain & Complaints'}</h2>
    <div class="what-box">
      <b>${kn ? 'ಇಲ್ಲಿ ಏನನ್ನು ನೋಡುತ್ತಿದ್ದೀರಿ?' : 'What am I looking at?'}</b>
      <p style="margin:4px 0 0">${kn
        ? 'ಬೆಂಗಳೂರಿನ 125 ವರ್ಷಗಳ ಮಳೆ ಮತ್ತು 2025ರ ಜನವರಿ–ಜೂನ್ ನಾಗರಿಕ ದೂರುಗಳ ಹೋಲಿಕೆ. <b>ಮುಖ್ಯ ಅಂಶ:</b> ಮೇ 2025ರಲ್ಲಿ ಅತಿ ಹೆಚ್ಚು ನೀರು ಮತ್ತು ಕಾಲುವೆ ದೂರುಗಳು (2,113) ದಾಖಲಾಗಿವೆ—ಹೆಚ್ಚಾಗಿ ರಸ್ತೆ ಪಕ್ಕದ ಕಾಲುವೆಗಳು ಮತ್ತು ನಿಂತ ನೀರಿನ ಬಗ್ಗೆ.'
        : '125 years of Bengaluru rainfall shown next to city civic complaints from Jan–Jun 2025. <b>Key finding:</b> May 2025 brought the sharpest spike in water &amp; drain complaints (2,113 across the city), mostly about street-side drains and standing water.'}</p>
    </div>
    ${rain ? `<h3>${kn ? 'ಎಲ್ ನಿನೊ / ಲಾ ನಿನಾ ವರ್ಷಗಳ ಮಳೆ' : 'Does El Niño or La Niña change total yearly rain?'} <span class="badge Observed">${kn ? 'ದಾಖಲಿತ' : 'Measured'}</span></h3>
      <p class="muted">${kn ? 'ವಾರ್ಷಿಕ ಸರಾಸರಿ ಮಳೆ ಮೂರು ಹವಾಮಾನ ಹಂತಗಳಲ್ಲಿಯೂ ಬಹುತೇಕ ಒಂದೇ ರೀತಿ ಇದೆ (ಸುಮಾರು 980–1,030 ಮಿಮೀ).' : 'Across 1901–2025, total yearly rainfall averages stay close in El Niño, La Niña, and neutral years — sudden heavy days cause street flooding more than the yearly total.'}</p>
      <div class="kpis">
        <div class="kpi"><b>${fmt(avg(elNino))} mm</b><span>El Niño avg (${elNino.length} yrs)</span></div>
        <div class="kpi"><b>${fmt(avg(laNina))} mm</b><span>La Niña avg (${laNina.length} yrs)</span></div>
        <div class="kpi"><b>${fmt(avg(neutral))} mm</b><span>Neutral avg (${neutral.length} yrs)</span></div>
        <div class="kpi"><b>${fmt(rain.lpa_mm)} mm</b><span>30-year average</span></div>
      </div>
      <div class="chartbox"><canvas id="c-enso"></canvas></div>` : ''}
    ${gr ? `<h3>${kn ? 'ತಿಂಗಳ ಮಳೆ ಮತ್ತು 2025ರ ನೀರಿನ ದೂರುಗಳು' : 'Monthly rain vs 2025 water &amp; drain complaints'} <span class="badge Derived">${kn ? 'ಹೋಲಿಕೆ' : 'Comparison'}</span></h3>
      <p class="muted">${kn
        ? `${fmt(gr.total_complaints)} ಒಟ್ಟು ದೂರುಗಳಲ್ಲಿ ${fmt(gr.water_drain_complaints)} ನೀರು, ಕಾಲುವೆ ಮತ್ತು ಕೆರೆ ದೂರುಗಳು.`
        : `Out of ${fmt(gr.total_complaints)} city complaints (Jan–Jun 2025), ${fmt(gr.water_drain_complaints)} were about water, drains, or lakes.`}</p>
      <div class="chartbox"><canvas id="c-gmonth"></canvas></div>
      <h3>${kn ? 'ಜನರು ಏನರ ಬಗ್ಗೆ ಹೆಚ್ಚು ದೂರು ನೀಡಿದ್ದಾರೆ?' : 'What people complained about most'}</h3>
      <table><thead><tr><th>${kn ? 'ಸಮಸ್ಯೆ' : 'Problem type'}</th><th>${kn ? 'ಸಂಖ್ಯೆ' : 'Complaints'}</th></tr></thead><tbody>
        ${gr.top_water_subcategories.map(r => `<tr><td>${esc(r.sub_category)} <small class="muted">(${esc(r.category)})</small></td><td><b>${fmt(r.count)}</b></td></tr>`).join('')}
      </tbody></table>
      <h3>${kn ? `ಕಣಿವೆ ವಾರ್ಡ್‌ಗಳ ಪಟ್ಟಿ (${rankedWards.length})` : `Valley wards with the most water complaints (${rankedWards.length} wards)`}</h3>
      <p class="muted">${kn ? 'ಯಾವುದೇ ವಾರ್ಡ್‌ಗೆ ಹಂಚಿಕೊಳ್ಳಬಹುದಾದ ಕಾರ್ಡ್ (PNG) ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ.' : 'Tap Save card to download a simple ward summary image you can share.'}</p>
      <div style="max-height:38vh;overflow:auto"><table><thead><tr><th>#</th><th>${kn ? 'ವಾರ್ಡ್' : 'Ward'}</th><th>${kn ? 'ದೂರುಗಳು' : 'Water'}</th><th>${kn ? 'ಪ್ರತಿ ಕಿಮೀ²' : '/km²'}</th><th>${kn ? 'ಕಾರ್ಡ್' : 'Share'}</th></tr></thead><tbody>
        ${rankedWards.map(w => `<tr><td>${w.rank}</td><td>${esc(w.ward)}</td><td><b>${fmt(w.water_drain)}</b></td><td>${w.per_km2 != null ? fmt(w.per_km2, 1) : '–'}</td><td><button type="button" class="btn ghost ward-png" data-ward="${esc(w.ward)}" data-wd="${w.water_drain}" data-tot="${w.total}" data-cl="${w.closed_pct}" style="min-height:44px;padding:6px 10px;font-size:.82rem">${kn ? 'ಕಾರ್ಡ್ ಉಳಿಸಿ' : 'Save card'}</button></td></tr>`).join('')}
      </tbody></table></div>` : ''}`;

  el.querySelectorAll('.ward-png').forEach(btn => {
    btn.onclick = () => downloadWardCard({
      ward: btn.dataset.ward,
      water_drain: +btn.dataset.wd,
      total: +btn.dataset.tot,
      closed_pct: +btn.dataset.cl,
    });
  });

  destroyCharts();
  if (rain) {
    barChart(el.querySelector('#c-enso'), ['El Niño', 'Neutral', 'La Niña', '30-yr average'], [avg(elNino), avg(neutral), avg(laNina), rain.lpa_mm], { label: 'mm/yr', color: '#1c5d8c' });
  }
  if (gr && rain) {
    const rainJanJun = rain.monthly_normal_mm.slice(0, gr.months.length);
    const c = new Chart(el.querySelector('#c-gmonth'), {
      data: {
        labels: gr.months,
        datasets: [
          { type: 'bar', label: 'Water & drain complaints', data: gr.monthly_water, backgroundColor: '#b32400', yAxisID: 'y' },
          { type: 'line', label: 'Usual rain (mm)', data: rainJanJun, borderColor: '#1c5d8c', backgroundColor: '#1c5d8c', tension: 0.25, yAxisID: 'y1' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        scales: {
          y: { position: 'left', title: { display: true, text: 'Complaints' } },
          y1: { position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'Rain (mm)' } },
        },
      },
    });
    charts.push(c);
  }
}

export function downloadWardCard({ ward, water_drain, total, closed_pct, corporation = 'BBMP / GBA' }) {
  const cv = document.createElement('canvas');
  cv.width = 760;
  cv.height = 400;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#f3ead8';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(24, 24, cv.width - 48, cv.height - 48);
  ctx.strokeStyle = '#9e5a00';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, cv.width - 48, cv.height - 48);

  ctx.fillStyle = '#2b1e12';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(`Vrishabhavati Ward Card · ${ward}`, 48, 78);
  ctx.fillStyle = '#594a3b';
  ctx.font = '16px sans-serif';
  ctx.fillText(`${corporation} · Citizen Complaints (Jan–Jun 2025)`, 48, 108);

  const cards = [
    ['Water & Drain Complaints', String(water_drain)],
    ['All Civic Complaints', String(total)],
    ['Marked Resolved', `${closed_pct ?? '–'}%`],
  ];
  cards.forEach(([lbl, val], idx) => {
    const x = 48 + idx * 224;
    ctx.fillStyle = '#f3ead8';
    ctx.fillRect(x, 140, 206, 120);
    ctx.fillStyle = '#1c5d8c';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(val, x + 16, 200);
    ctx.fillStyle = '#2b1e12';
    ctx.font = '14px sans-serif';
    ctx.fillText(lbl, x + 16, 234);
  });

  ctx.fillStyle = '#594a3b';
  ctx.font = '14px sans-serif';
  ctx.fillText('JalaDrishti · Plain-language Bengaluru Flood & Drain Guide', 48, 336);
  const a = document.createElement('a');
  a.download = `ward-${String(ward).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  a.href = cv.toDataURL('image/png');
  a.click();
}

export function featureCard(layer, props, nearest = null, lang = 'en') {
  const kn = lang === 'kn';
  const title = props.name || props.Name || props.ward || layer.name;
  const rows = Object.entries(props).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
  const wardBtn = layer.id === 'wards' && props.total_complaints != null
    ? `<p><button type="button" class="btn ghost" id="feat-ward-png">${kn ? 'ವಾರ್ಡ್ ಕಾರ್ಡ್ ಉಳಿಸಿ' : 'Save Ward Card'}</button></p>` : '';

  const dLabel = r => (!r ? '–' : r.inside ? (kn ? 'ಇದೇ ಸ್ಥಳದ ಒಳಗೆ' : 'right here') : `${fmt(r.distKm * 1000, 0)} m ${kn ? 'ದೂರ' : 'away'}`);
  const plainLines = [];
  if (layer.id === 'wards' && props.local_risk_index != null) {
    const t = props.local_risk_index >= 50 ? (kn ? 'ಹೆಚ್ಚು' : 'High') : props.local_risk_index >= 30 ? (kn ? 'ಮಧ್ಯಮ' : 'Medium') : (kn ? 'ಕಡಿಮೆ' : 'Lower');
    plainLines.push(kn
      ? `ಇದು <b>${esc(title)}</b> ವಾರ್ಡ್. ಇಲ್ಲಿ ಬೀದಿಯಲ್ಲಿ ನೀರು ನಿಲ್ಲುವ ಅಂದಾಜು <b>${t}</b> (ನಕ್ಷೆ ಅಂದಾಜು, ಅಧಿಕೃತ ಎಚ್ಚರಿಕೆಯಲ್ಲ). ಇಲ್ಲಿನ ${esc(props.built_up_pct)}% ಭೂಮಿ ಕಟ್ಟಡಗಳಿಂದ ಆವೃತವಾಗಿದೆ.`
      : `You tapped <b>${esc(title)}</b>. Estimated chance of water collecting on streets is <b>${t}</b> (from maps and surveys, not an official flood warning), and about ${esc(props.built_up_pct)}% of ground is paved or built up.`);
  } else if (layer.id === 'flood_prone' || layer.id === 'vulnerable' || layer.id === 'bottlenecks') {
    plainLines.push(kn
      ? `ಇದು ದಾಖಲಿತ <b>${esc(layer.name)}</b> ಸ್ಥಳ. ಮಳೆಗೆ ಮುನ್ನ ಕಸ ಅಥವಾ ತಡೆ ಕಂಡರೆ <b>1533</b> ಗೆ ತಿಳಿಸಿ.`
      : `This is a recorded <b>${esc(layer.name.toLowerCase())}</b> (${esc(props.location || props.issues || props.swd_number || 'city survey point')}). Call <b>1533</b> if drains here are blocked.`);
  } else if (layer.id === 'lakes_lost') {
    plainLines.push(kn
      ? `ಹಿಂದೆ ಇಲ್ಲಿ <b>${esc(title)}</b> ಕೆರೆ ಇತ್ತು (${props.area_ha ? `${fmt(props.area_ha, 1)} ಹೆಕ್ಟೇರ್` : 'ದಾಖಲಿತ ವಿಸ್ತೀರ್ಣ'}). ಈಗ ಇದು ಮುಚ್ಚಿಹೋಗಿದೆ.`
      : `<b>${esc(title)}</b> was once a lake (${props.area_ha ? `${fmt(props.area_ha, 1)} ha` : 'mapped bed'}). Now built over, rainwater has lost natural holding space here.`);
  } else if (layer.id === 'lakes_existing') {
    plainLines.push(kn
      ? `<b>${esc(title)}</b> ಇಂದಿಗೂ ಇರುವ ಕೆರೆ (${props.area_ha ? `${fmt(props.area_ha, 1)} ಹೆಕ್ಟೇರ್` : 'ದಾಖಲಿತ'}). ಮಳೆನೀರು ಹಿಡಿದಿಡಲು ಇದು ಸಹಾಯ ಮಾಡುತ್ತದೆ.`
      : `<b>${esc(title)}</b> is a surviving lake (${props.area_ha ? `${fmt(props.area_ha, 1)} ha` : 'mapped bed'}) helping slow down storm runoff.`);
  } else {
    plainLines.push(kn ? `ನೀವು <b>${esc(title)}</b> (${esc(layer.name)}) ಆಯ್ಕೆ ಮಾಡಿದ್ದೀರಿ.` : `You selected <b>${esc(title)}</b> (${esc(layer.name)}).`);
  }

  if (nearest) {
    plainLines.push(kn
      ? `ಹತ್ತಿರದ ಕೆರೆ <b>${esc(nearest.nl?.f?.properties?.name ?? '–')}</b> (${dLabel(nearest.nl)}). ಹತ್ತಿರದ ಪ್ರವಾಹ ತಾಣ <b>${esc(nearest.nf?.f?.properties?.name ?? '–')}</b> (${dLabel(nearest.nf)}).`
      : `The nearest lake is <b>${esc(nearest.nl?.f?.properties?.name ?? '–')}</b> (${dLabel(nearest.nl)}). The nearest known flood spot is <b>${esc(nearest.nf?.f?.properties?.name ?? '–')}</b> (${dLabel(nearest.nf)}).`);
  }

  return `<div class="stopcard" style="min-height:0">
    <h3 style="margin-bottom:4px">${esc(title)}</h3>
    ${plainLines.map(p => `<p style="margin:4px 0">${p}</p>`).join('')}
    ${wardBtn}
  </div>
  <details><summary>${kn ? 'ತಾಂತ್ರಿಕ ವಿವರಗಳು' : 'For researchers: technical record'}</summary><div><table><tbody>${rows}</tbody></table></div></details>`;
}

const stat = (v, label) => `<div class="kpi"><b>${v}</b><span>${label}</span></div>`;

function statsBlock(s, lcObj, z, kn = false) {
  if (!s) return '<p class="muted">Drainage statistics are not built yet.</p>';
  const built = lcObj?.['Built-up'] != null ? `${fmt(lcObj['Built-up'] * 100, 1)}%` : '–';
  return `<div class="kpis">${[
    stat(`${fmt(s.area_km2, 1)} km²`, kn ? 'ಒಟ್ಟು ವಿಸ್ತೀರ್ಣ' : 'drainage land area'),
    stat(s.rain_normal_mm == null ? '–' : `${fmt(s.rain_normal_mm)} mm`, kn ? 'ಸಾಮಾನ್ಯ ವಾರ್ಷಿಕ ಮಳೆ' : 'usual yearly rain'),
    stat(s.elev_mean_m == null ? '–' : `${fmt(s.elev_mean_m, 1)} m`, kn ? 'ಸರಾಸರಿ ಎತ್ತರ' : 'average height above sea'),
    stat(fmt(s.population), kn ? 'ಅಂದಾಜು ಜನಸಂಖ್ಯೆ' : 'estimated residents'),
    stat(built, kn ? 'ಕಟ್ಟಡ ಪ್ರದೇಶ' : 'paved & built-up land'),
    stat(z?.slope == null ? (s.cropland_pct == null ? '–' : `${fmt(s.cropland_pct, 1)}%`) : `${fmt(z.slope, 1)}°`, z?.slope == null ? 'farmland' : (kn ? 'ನೆಲದ ಇಳಿಜಾರು' : 'ground slope')),
  ].join('')}</div>`;
}

export function reachCard(p, trace, stats, zonal, lang = 'en') {
  const kn = lang === 'kn';
  const z = zonal?.watersheds?.[String(p.ws)];
  const stretchWord = n => pl(n, 'stretch', 'stretches');
  return `<div class="stopcard" style="min-height:0">
    <h3>${esc(kn ? `ನದಿ ಭಾಗ` : 'River stretch')}</h3>
    <p>${kn
      ? `ಈ ನದಿ ಭಾಗಕ್ಕೆ ಮೇಲಿನ <b>${trace.up}</b> ಭಾಗಗಳಿಂದ ಮಳೆನೀರು ಹರಿದು ಬರುತ್ತದೆ ಮತ್ತು ಕೆಳಗಿನ <b>${trace.down}</b> ಭಾಗಗಳ ಮೂಲಕ (${fmt(p.to_mouth_km, 1)} ಕಿಮೀ) ಹೊರಕ್ಕೆ ಸಾಗುತ್ತದೆ.`
      : `Rain enters this river stretch from <b>${trace.up} uphill ${stretchWord(trace.up)}</b> (orange) and flows onward through <b>${trace.down} downstream ${stretchWord(trace.down)}</b> (red, ${fmt(p.to_mouth_km, 1)} km to valley exit).`}</p>
    <p><span class="swatch up"></span>${kn ? `ಮೇಲ್ಹರಿವು (${trace.up})` : `From uphill (${trace.up})`} <span class="swatch down"></span>${kn ? `ಕೆಳಹರಿವು (${trace.down})` : `Flows downstream (${trace.down})`}</p>
  </div>
  <details><summary>${kn ? 'ಸಂಶೋಧಕರಿಗೆ: ಹರಿವಿನ ಅಂಕಿಅಂಶಗಳು' : 'For researchers: drainage area &amp; flow'}</summary><div>
    ${statsBlock(stats, z?.lc, z, kn)}
    <p class="muted">Estimated long-term flow: ${p.q_mod == null ? '–' : `${fmt(p.q_mod, 2)} m³/s`} (global model estimate, not a stream gauge).</p>
  </div></details>`;
}

export function watershedCard(p, z, upIds, upStats, includeUp, zonal, lang = 'en') {
  const kn = lang === 'kn';
  return `<div class="stopcard" style="min-height:0">
    <h3>${esc(p.name || (kn ? 'ಜಲಾನಯನ ಪ್ರದೇಶ' : 'Drainage area'))}</h3>
    <p>${kn
      ? `ಇದು <b>${fmt(p.area_km2, 1)} ಕಿಮೀ²</b> ವಿಸ್ತೀರ್ಣದ ಸ್ಥಳೀಯ ಜಲಾನಯನ ಪ್ರದೇಶ. ಮೇಲಿನ ${upIds.length - 1} ಪ್ರದೇಶಗಳ ನೀರೂ ಇಲ್ಲಿಗೆ ಬರುತ್ತದೆ.`
      : `This drainage area covers <b>${fmt(p.area_km2, 1)} km²</b> of land. Storm runoff from ${upIds.length - 1} uphill ${pl(upIds.length - 1, 'area', 'areas')} passes through here.`}</p>
    <label class="lrow"><input type="checkbox" id="incl-up" ${includeUp ? 'checked' : ''}> ${kn ? `ಮೇಲಿನ ಎಲ್ಲಾ ಪ್ರದೇಶಗಳನ್ನು ಸೇರಿಸಿ (${upIds.length - 1})` : `Include all uphill drainage areas (${upIds.length - 1})`}</label>
  </div>
  <details><summary>${kn ? 'ಸಂಶೋಧಕರಿಗೆ: ಹೆಚ್ಚಿನ ಅಂಕಿಅಂಶಗಳು' : 'For researchers: detailed numbers'}</summary><div>
    ${includeUp ? statsBlock(upStats, z?.lc, z, kn) : statsBlock({ area_km2: p.area_km2, rain_normal_mm: z?.rain?.normal, elev_mean_m: z?.elev?.mean, population: z?.pop }, z?.lc, z, kn)}
  </div></details>`;
}

// ---- What if it rains? (Cascade Physics preserved, plain-language presentation) ------------------
export function scsRunoffMm(rainMm, cn) {
  if (rainMm <= 0 || !cn || cn <= 0) return 0;
  const s = (25400 / cn) - 254;
  const ia = 0.2 * s;
  return rainMm <= ia ? 0 : ((rainMm - ia) ** 2) / (rainMm + 0.8 * s);
}

export function buildCascadeGraph(casc) {
  const byId = new Map(casc.nodes.map(n => [n.id, n]));
  const kids = new Map(casc.nodes.map(n => [n.id, []]));
  for (const n of casc.nodes) if (n.next && kids.has(n.next)) kids.get(n.next).push(n.id);
  const indeg = new Map(casc.nodes.map(n => [n.id, kids.get(n.id).length]));
  const queue = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  const topoOrder = [];
  for (let i = 0; i < queue.length; i++) {
    const u = queue[i];
    topoOrder.push(u);
    const nxt = byId.get(u)?.next;
    if (nxt && indeg.has(nxt)) {
      const rem = indeg.get(nxt) - 1;
      indeg.set(nxt, rem);
      if (rem === 0) queue.push(nxt);
    }
  }
  return { byId, kids, topoOrder };
}

export function simulateCascade(casc, graph, { rainMm, blockId = null, depthM = 1.0, restoredIds = new Set(), clearedIds = new Set(), desiltedIds = new Set() }) {
  const { byId, kids, topoOrder } = graph;
  const downHops = new Map();
  if (blockId && byId.has(blockId)) {
    let cur = byId.get(blockId).next, hop = 1;
    while (cur && byId.has(cur) && !downHops.has(cur)) {
      downHops.set(cur, hop++);
      cur = byId.get(cur).next;
    }
  }

  const routedM3 = new Map();
  const localM3 = new Map();
  const runoffMm = new Map();
  const storedM3 = new Map();
  const scores = new Map();

  for (const nid of topoOrder) {
    const n = byId.get(nid);
    const qMm = scsRunoffMm(rainMm, n.cn);
    const locM3 = qMm * (n.catch_km2 || 0) * 1000;
    const upM3 = (kids.get(nid) || []).reduce((acc, k) => acc + (routedM3.get(k) || 0), 0);

    const exRetFrac = Math.min(0.20, 0.02 * (n.existing_lakes || 0));
    const restoreCapM3 = restoredIds.has(nid) ? (n.lost_lake_ha || 0) * 10000 * depthM : 0;
    const grossM3 = locM3 + upM3;
    const retM3 = Math.min(grossM3 * 0.85, grossM3 * exRetFrac + restoreCapM3);
    const netM3 = Math.max(0, grossM3 - retM3);

    const effBottlenecks = clearedIds.has(nid) ? 0 : (n.bottlenecks || 0);
    const desiltFactor = desiltedIds.has(nid) ? 0.65 : 1.0;

    const q24M3s = netM3 / 86400;
    const volStress = 26.0 * Math.log1p(q24M3s / 4.0) * desiltFactor;
    const flatBonus = 5.0 / (1.0 + (n.slope_mpkm ?? 5.0) / 5.0);
    const bEff = effBottlenecks + 0.2 * Math.max(0, (n.audit_points || 0) - (n.bottlenecks || 0));
    const localStress = (
      11.0 * Math.log1p(bEff / 3.0)
      + 8.0 * Math.log1p(((n.flood_spots || 0) + 0.3 * (n.vulnerable_spots || 0)) / 3.0)
      + 5.0 * Math.log1p((n.typology_segments || 0) / 40.0)
    ) * Math.min(1.5, rainMm / 100);
    const blockSurge = nid === blockId ? 30.0 : downHops.has(nid) ? 18.0 * (0.72 ** (downHops.get(nid) - 1)) : 0.0;

    const raw = volStress + flatBonus + localStress + blockSurge;
    const score = Math.min(99, Math.round(100.0 * (1.0 - Math.exp(-raw / 55.0))));

    runoffMm.set(nid, qMm);
    localM3.set(nid, locM3);
    routedM3.set(nid, netM3);
    storedM3.set(nid, retM3);
    scores.set(nid, score);
  }
  return { runoffMm, localM3, routedM3, storedM3, scores };
}

function downstreamSet(byId, startId) {
  const s = new Set();
  let cur = startId;
  while (cur && byId.has(cur) && !s.has(cur)) {
    s.add(cur);
    cur = byId.get(cur).next;
  }
  return s;
}

function makeStretchResolver(riverFeatById, wardsFC, kn) {
  const cache = new Map();
  return n => {
    if (cache.has(n.id)) return cache.get(n.id);
    let label;
    if (n.wards?.length) {
      label = n.wards.slice(0, 2).map(stripWardNum).join(' & ');
    } else {
      const rf = riverFeatById.get(n.id);
      const cs = rf?.geometry?.coordinates || [];
      const mid = cs.length ? cs[Math.floor(cs.length / 2)] : [77.5, 12.95];
      const nw = wardsFC ? nearestFeature(mid, wardsFC, true) : null;
      const wName = nw?.f?.properties?.name ? stripWardNum(nw.f.properties.name) : (kn ? 'ವೃಷಭಾವತಿ ಕಣಿವೆ' : 'Vrishabhavati valley');
      label = kn ? `${wName} ಬಳಿ` : `Near ${wName}`;
    }
    cache.set(n.id, label);
    return label;
  };
}

function buildCandidates(casc, stretchLabel, kn) {
  const out = [];
  for (const n of casc.nodes) {
    const place = stretchLabel(n);
    if ((n.lost_lake_ha || 0) > 0) {
      const topName = n.lost_lake_top?.[0]?.name;
      out.push({
        key: `restore:${n.id}`, kind: 'restore', nodeId: n.id,
        label: kn
          ? `${topName || place} ಬಳಿ ಕಳೆದುಹೋದ ಕೆರೆ ಪುನರುಜ್ಜೀವನ (${fmt(n.lost_lake_ha, 1)} ಹೆ.)`
          : `Restore lost lakes near ${topName || place} (${fmt(n.lost_lake_ha, 1)} ha)`,
        reason: kn
          ? 'ಕೆರೆಗಳನ್ನು ಪುನರುಜ್ಜೀವನಗೊಳಿಸುವುದರಿಂದ ಮಳೆನೀರು ರಸ್ತೆಗಳಿಗೆ ಬರುವ ಮುನ್ನವೇ ಸಂಗ್ರಹವಾಗುತ್ತದೆ.'
          : 'Bringing back lost lake beds stores storm runoff before it reaches roads downstream.',
      });
    }
    if ((n.bottlenecks || 0) > 0) {
      const nb = n.bottlenecks;
      out.push({
        key: `clear:${n.id}`, kind: 'clear', nodeId: n.id,
        label: kn
          ? (nb === 1 ? `${place} ಬಳಿ 1 ಕಾಲುವೆ ತಡೆ ತೆರವು` : `${place} ಬಳಿ ${nb} ಕಾಲುವೆ ತಡೆಗಳನ್ನು ತೆರವುಗೊಳಿಸಿ`)
          : `Clear ${nb} blocked drain ${pl(nb, 'spot', 'spots')} near ${place}`,
        reason: kn
          ? 'ಕಸ ಮತ್ತು ತಡೆಗಳನ್ನು ತೆಗೆಯುವುದರಿಂದ ರಸ್ತೆಗಳಲ್ಲಿ ನೀರು ನಿಲ್ಲುವುದು ತಪ್ಪುತ್ತದೆ.'
          : 'Clearing solid waste and choked culverts stops water from backing up onto streets.',
      });
    }
    if (n.has_audit_data || (n.drains || 0) > 0) {
      out.push({
        key: `desilt:${n.id}`, kind: 'desilt', nodeId: n.id,
        label: kn ? `${place} ಬಳಿ ಕಾಲುವೆ ಹೂಳು ತೆಗೆಯಿರಿ` : `Desilt storm drain channel near ${place}`,
        reason: kn
          ? 'ಹೂಳು ತೆಗೆಯುವುದರಿಂದ ಮಳೆನೀರು ವೇಗವಾಗಿ ಹರಿದುಹೋಗಲು ಜಾಗವಾಗುತ್ತದೆ.'
          : 'Digging out accumulated mud gives stormwater more room to flow safely.',
      });
    }
  }
  return out;
}

const SUBVALLEY_STATIONS = [
  { id: 'peenya', name: 'Peenya (Upper)', lat: 13.028, lon: 77.519, reachId: 41350008 },
  { id: 'rajajinagar', name: 'Rajajinagara', lat: 12.960, lon: 77.544, reachId: 41350008 },
  { id: 'nayandahalli', name: 'Nayanda Halli', lat: 12.935, lon: 77.527, reachId: 41350007 },
  { id: 'kengeri', name: 'Kengeri (Lower)', lat: 12.902, lon: 77.481, reachId: 41350665 },
];
const FORECAST_CACHE_KEY = 'aqua_subvalley_forecast_v2';

function istDateStr(isoUtc) {
  const d = new Date(isoUtc);
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10);
}

async function fetchMetNoStation(st) {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${st.lat}&lon=${st.lon}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Weather API HTTP ${resp.status}`);
  const json = await resp.json();
  const ts = json?.properties?.timeseries;
  if (!Array.isArray(ts) || !ts.length) throw new Error('Empty forecast series');
  const byDay = new Map();
  let peakHrMm = 0, peakHrTime = null;
  for (const row of ts) {
    const day = istDateStr(row.time);
    const h1 = row.data?.next_1_hours?.details?.precipitation_amount;
    const h6 = row.data?.next_6_hours?.details?.precipitation_amount;
    if (typeof h1 === 'number') {
      if (h1 > peakHrMm) { peakHrMm = h1; peakHrTime = row.time; }
      byDay.set(day, (byDay.get(day) || 0) + h1);
    } else if (typeof h6 === 'number') {
      const hr = new Date(row.time).getUTCHours();
      if (hr % 6 === 0) byDay.set(day, (byDay.get(day) || 0) + h6);
    }
  }
  const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 7);
  return {
    id: st.id, name: st.name, reachId: st.reachId,
    peakHrMm: Math.round(peakHrMm * 10) / 10, peakHrTime,
    tomorrowMm: Math.round((days[1]?.[1] ?? days[0]?.[1] ?? 0) * 10) / 10,
    dailyTime: days.map(d => d[0]),
    dailySum: days.map(d => Math.round(d[1] * 10) / 10),
  };
}

async function fetchOpenMeteoFallback() {
  const lats = SUBVALLEY_STATIONS.map(s => s.lat).join(',');
  const lons = SUBVALLEY_STATIONS.map(s => s.lon).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&hourly=precipitation&daily=precipitation_sum&timezone=Asia%2FKolkata&forecast_days=7`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Open-Meteo HTTP ${resp.status}`);
  const json = await resp.json();
  const list = Array.isArray(json) ? json : [json];
  return SUBVALLEY_STATIONS.map((st, idx) => {
    const item = list[idx] || list[0];
    const hrs = item?.hourly?.precipitation || [];
    const peakHrMm = hrs.length ? Math.max(...hrs.filter(v => typeof v === 'number')) : 0;
    const dailyTime = item?.daily?.time || [];
    const dailySum = item?.daily?.precipitation_sum || [];
    return {
      id: st.id, name: st.name, reachId: st.reachId,
      peakHrMm: Math.round(peakHrMm * 10) / 10, peakHrTime: null,
      tomorrowMm: Math.round(Number(dailySum[1] ?? dailySum[0] ?? 0) * 10) / 10,
      dailyTime,
      dailySum: dailySum.map(v => Math.round(Number(v || 0) * 10) / 10),
    };
  });
}

async function fetchForecast() {
  try {
    const cached = JSON.parse(localStorage.getItem(FORECAST_CACHE_KEY) || 'null');
    if (cached && (Date.now() - cached.fetchedAt) < 30 * 60 * 1000 && Array.isArray(cached.stations) && cached.stations.length) {
      return { ...cached, fromCache: true };
    }
  } catch { /* ignore */ }
  let stations, provider;
  try {
    stations = await Promise.all(SUBVALLEY_STATIONS.map(fetchMetNoStation));
    provider = 'MET Norway (api.met.no)';
  } catch (metErr) {
    try {
      stations = await fetchOpenMeteoFallback();
      provider = 'Open-Meteo (api.open-meteo.com)';
    } catch (omErr) {
      throw new Error(`${metErr.message}; ${omErr.message}`);
    }
  }
  const ref = stations[2] || stations[0];
  const payload = {
    provider, stations,
    daily: { time: ref.dailyTime, precipitation_sum: ref.dailySum },
    maxTomorrowMm: Math.max(...stations.map(s => s.tomorrowMm)),
    maxPeakHrMm: Math.max(...stations.map(s => s.peakHrMm)),
    fetchedAt: Date.now(), fromCache: false,
  };
  try { localStorage.setItem(FORECAST_CACHE_KEY, JSON.stringify(payload)); } catch { /* ignore */ }
  return payload;
}

export async function renderCascade(el, map, lang = 'en') {
  const kn = lang === 'kn';
  const [casc, rivers, wardsFC] = await Promise.all([loadJSON('cascade.json'), loadJSON('rivers.geojson'), loadJSON('wards.geojson')]);
  if (!casc?.nodes?.length || !rivers?.features?.length) {
    el.innerHTML = '<div class="notice">Simulation data is not available right now. Check your connection and reload.</div>';
    return;
  }
  const graph = buildCascadeGraph(casc);
  const ls = casc.lake_storage;
  const lostHa = ls?.lost?.area_inside_basin_ha ?? 0;
  const lostBufHa = ls?.lost?.area_with_buffer_union_ha ?? 0;
  const riverFeatById = new Map(rivers.features.map(f => [f.properties.id, f]));
  const stretchLabel = makeStretchResolver(riverFeatById, wardsFC, kn);
  const sortedByArea = [...casc.nodes].sort((a, b) => stretchLabel(a).localeCompare(stretchLabel(b)));
  const candidates = buildCandidates(casc, stretchLabel, kn);
  const activeFixes = new Set();
  let forecastRainMm = null;
  let forecastMeta = null;

  const presets = [
    { mm: 40, name: kn ? 'ಸಾಮಾನ್ಯ ಮಳೆ ದಿನ' : 'Normal monsoon day', sub: '40 mm/day' },
    { mm: 90, name: kn ? 'ಭಾರಿ ಮಳೆ' : 'Heavy rain', sub: '90 mm/day' },
    { mm: 160, name: kn ? 'ಅತಿವೃಷ್ಟಿ ಮಳೆ' : 'Extreme storm', sub: '160 mm/day' },
  ];

  el.innerHTML = `<h2>${kn ? 'ಮಳೆ ಬಂದರೆ ಏನಾಗುತ್ತದೆ?' : 'What if it rains?'}</h2>
    <div class="what-box">
      <b>${kn ? 'ಇಲ್ಲಿ ಏನನ್ನು ನೋಡುತ್ತಿದ್ದೀರಿ?' : 'What am I looking at?'}</b>
      <p style="margin:4px 0 0">${kn
        ? 'ಬೆಂಗಳೂರಿನಲ್ಲಿ ಭಾರಿ ಮಳೆ ಸುರಿದರೆ ಅಥವಾ ಕಾಲುವೆ ಕಟ್ಟಿಕೊಂಡರೆ ನೀರು ಎಲ್ಲಿ ತುಂಬುತ್ತದೆ ಎಂಬ ಪರೀಕ್ಷೆ. <b>ಮುಖ್ಯ ಅಂಶ:</b> ಕೆಳಗಿನ 10 ಕಾಮಗಾರಿಗಳು ಪ್ರವಾಹ ಒತ್ತಡವನ್ನು ಅತಿ ಹೆಚ್ಚು ಕಡಿಮೆ ಮಾಡುತ್ತವೆ.'
        : 'A plain test of how much storm water drains down the valley in different rains, plus what happens if a drain gets blocked. <b>Key finding:</b> Restoring lost lakes and clearing key blocked spots cut downstream flood stress most.'}</p>
    </div>
    <p style="margin:4px 0"><button type="button" id="c-glossary-btn" class="term-help" aria-expanded="false">${kn ? '❓ ಈ ಪದಗಳ ಅರ್ಥವೇನು?' : '❓ What do Raja Kaluve and million litres mean?'}</button></p>
    <div id="c-glossary" class="term-note" hidden>
      <b>Raja Kaluve:</b> Bengaluru’s main open storm drains that carry rain from neighbourhoods toward lakes and the Vrishabhavati river.<br>
      <b>Million litres:</b> 1 million litres fills about 400 typical 2,500-litre rooftop water tanks.<br>
      <b>Street waterlogging chance:</b> Local ground risk (flat slope, dense buildings, blocked drains, lost lakes) separate from river flow.
    </div>
    <div class="preset-grid" role="group" aria-label="Rain scenario presets">
      ${presets.map(p => `<button type="button" class="preset-btn ${p.mm === 90 ? 'active' : ''}" data-mm="${p.mm}">${esc(p.name)}<small>${esc(p.sub)}</small></button>`).join('')}
    </div>
    <div class="row" style="align-items:center">
      <button type="button" id="c-forecast-btn" class="btn ghost">${kn ? 'ನಾಳೆಯ ಹವಾಮಾನ ಮುನ್ಸೂಚನೆ ಬಳಸಿ' : "Use tomorrow's forecast"}</button>
      <button type="button" id="c-manual-btn" class="btn ghost" hidden>${kn ? 'ಮರಳಿ ಆಯ್ಕೆಗೆ' : 'Back to rain presets'}</button>
    </div>
    <div id="c-forecast-box"></div>
    <details id="c-finetune"><summary>${kn ? 'ಮಳೆ ಪ್ರಮಾಣವನ್ನು ಸರಿಹೊಂದಿಸಿ' : 'Fine-tune rain depth'} (<span id="c-rain-val">90</span> mm/day)</summary><div>
      <input id="c-rain" type="range" min="40" max="200" step="10" value="90" style="width:100%" aria-label="Rainfall depth in millimetres per day">
    </div></details>
    <div style="margin:10px 0">
      <label for="c-block" style="font-weight:700;display:block;margin-bottom:4px">${kn ? 'ಒಂದು ಕಾಲುವೆ ಕಟ್ಟಿಕೊಂಡರೆ ಏನಾಗುತ್ತದೆ:' : 'What if a drain is blocked at…'}</label>
      <select id="c-block" style="width:100%;min-height:44px;padding:8px 10px;border-radius:8px;border:1.5px solid var(--ink);background:var(--card);color:var(--ink)">
        <option value="">${kn ? 'ಯಾವುದೇ ತಡೆ ಇಲ್ಲ (ಮುಕ್ತ ಹರಿವು)' : 'Nothing blocked (open drain)'}</option>
        ${sortedByArea.map(n => `<option value="${n.id}">${esc(stretchLabel(n))}</option>`).join('')}
      </select>
    </div>
    <div id="c-out"></div>
    <div class="notice" style="padding:10px 12px">
      <b id="c-lake-kpi">${kn ? 'ಕಳೆದುಹೋದ ಕೆರೆಗಳು ನೀರು ಹಿಡಿದಿಟ್ಟುಕೊಳ್ಳಬಹುದಿತ್ತು.' : 'Lost lakes could have held about – billion litres.'}</b>
      <div class="muted" id="c-lake-sub"></div>
      <label class="lrow" style="margin-top:6px">${kn ? 'ಕೆರೆ ಆಳ (ಅಂದಾಜು):' : 'If restored lake depth was:'} <b id="c-depth-val">1.0</b> m
        <input id="c-depth" type="range" min="0.5" max="2.0" step="0.1" value="1.0" aria-label="Assumed lake depth in metres">
      </label>
    </div>
    <details id="c-sensors-details" style="margin-top:10px"><summary>${kn ? 'ಸಂಶೋಧಕರಿಗೆ: ಲೆಕ್ಕಾಚಾರದ ವಿಧಾನ ಮತ್ತು ಸೆನ್ಸರ್ ಪರೀಕ್ಷೆ' : 'For researchers: how we calculated this &amp; sensor alerts'}</summary>
      <div>
        <p class="muted" style="margin-top:0"><b>Station choke alerts:</b> Simulate an 80% blocked drain alert at key stations along the main river:</p>
        <div class="row" style="gap:6px;margin:4px 0 10px" id="c-sensors">
          <button type="button" class="btn ghost sensor-btn" data-reach="41350008" style="font-size:.82rem">Rajajinagara &gt;80%</button>
          <button type="button" class="btn ghost sensor-btn" data-reach="41350007" style="font-size:.82rem">Nayanda Halli &gt;80%</button>
          <button type="button" class="btn ghost sensor-btn" data-reach="41350665" style="font-size:.82rem">Kengeri &gt;80%</button>
          <button type="button" class="btn ghost sensor-btn" data-reach="" style="font-size:.82rem">Clear alert</button>
        </div>
        <p class="muted"><b>SCS Curve Number (SCS-CN) runoff method:</b> Assumes Hydrologic Soil Group C and normal Antecedent Moisture Condition II from 10 m ESA WorldCover land cover (outer reaches outside <code>tif1.tif</code> use CN = ${casc.assumptions?.outside_wc_cn ?? 82}).</p>
        <ul class="muted" style="padding-left:18px;margin:6px 0">
          <li><b>Restore lost lake:</b> adds storage = <code>lost_lake_ha × 10,000 × depth_m</code> m³ at that stretch (capped at 85% of stretch inflow).</li>
          <li><b>Clear blocked spot:</b> removes high-severity audit bottlenecks along that river stretch.</li>
          <li><b>Desilt channel:</b> cuts volume-stage conveyance stress by 35%.</li>
          <li><b>Chance of water collecting on streets:</b> separate 0–99 local index from Copernicus slope, built-up %, bottlenecks/km², lost lakes, drain edge density, and known flood spots (zero upstream routing).</li>
        </ul>
        <table><thead><tr><th>Land cover</th><th>CN</th><th>Why</th></tr></thead><tbody>
          ${(casc.cn_table || []).map(r => `<tr><td>${esc(r.class)}</td><td><b>${r.cn}</b></td><td><small class="muted">${esc(r.rationale)}</small></td></tr>`).join('')}
        </tbody></table>
      </div>
    </details>`;

  const glossBtn = el.querySelector('#c-glossary-btn');
  const glossBox = el.querySelector('#c-glossary');
  glossBtn.onclick = () => {
    glossBox.hidden = !glossBox.hidden;
    glossBtn.setAttribute('aria-expanded', String(!glossBox.hidden));
  };

  const tierInfo = s => (
    s >= 75 ? { label: kn ? 'ತೀವ್ರ' : 'Very High', cls: 'crit', icon: '▲', col: '#700000' }
      : s >= 50 ? { label: kn ? 'ಹೆಚ್ಚು' : 'High', cls: 'high', icon: '▲', col: '#b32400' }
        : s >= 30 ? { label: kn ? 'ಮಧ್ಯಮ' : 'Medium', cls: 'mod', icon: '◆', col: '#9e5a00' }
          : { label: kn ? 'ಕಡಿಮೆ' : 'Lower', cls: 'low', icon: '●', col: '#1f6a3a' }
  );

  const zoomToReach = nid => {
    const rf = riverFeatById.get(nid);
    if (!rf) return;
    const cs = rf.geometry.coordinates;
    map.flyTo({ center: cs[Math.floor(cs.length / 2)], zoom: 13, duration: reduceMotion() ? 0 : 700 });
  };

  const run = () => {
    const sliderRain = +el.querySelector('#c-rain').value;
    const rain = forecastRainMm != null ? forecastRainMm : sliderRain;
    const depth = +el.querySelector('#c-depth').value;
    const blockId = +el.querySelector('#c-block').value || null;
    el.querySelector('#c-rain-val').textContent = forecastRainMm != null ? `${fmt(rain, 1)} (forecast)` : rain;
    el.querySelector('#c-depth-val').textContent = depth.toFixed(1);
    el.querySelectorAll('.preset-btn').forEach(b => b.classList.toggle('active', forecastRainMm == null && +b.dataset.mm === rain));

    const blIn = (lostHa * 10000 * depth * 1000) / 1e9;
    const blBuf = (lostBufHa * 10000 * depth * 1000) / 1e9;
    el.querySelector('#c-lake-kpi').textContent = kn
      ? `ಕಳೆದುಹೋದ ಕೆರೆಗಳು ಸುಮಾರು ${blIn.toFixed(2)} ಶತಕೋಟಿ ಲೀಟರ್ ನೀರು ಹಿಡಿದಿಟ್ಟುಕೊಳ್ಳಬಹುದಿತ್ತು.`
      : `Lost lakes could have held about ${blIn.toFixed(2)} billion litres.`;
    el.querySelector('#c-lake-sub').textContent = `${fmt(lostHa, 1)} ha inside the valley × ${depth.toFixed(1)} m depth (${blBuf.toFixed(2)} billion litres including valley edge).`;

    const refNormal = simulateCascade(casc, graph, { rainMm: 40, blockId: null, depthM: depth });
    const baseSim = simulateCascade(casc, graph, { rainMm: rain, blockId, depthM: depth });

    const restoredIds = new Set(), clearedIds = new Set(), desiltedIds = new Set();
    for (const k of activeFixes) {
      const [kind, idStr] = k.split(':');
      const id = +idStr;
      if (kind === 'restore') restoredIds.add(id);
      if (kind === 'clear') clearedIds.add(id);
      if (kind === 'desilt') desiltedIds.add(id);
    }
    const sim = activeFixes.size
      ? simulateCascade(casc, graph, { rainMm: rain, blockId, depthM: depth, restoredIds, clearedIds, desiltedIds })
      : baseSim;

    const ranked = candidates.map(c => {
      const rSet = c.kind === 'restore' ? new Set([c.nodeId]) : new Set();
      const cSet = c.kind === 'clear' ? new Set([c.nodeId]) : new Set();
      const dSet = c.kind === 'desilt' ? new Set([c.nodeId]) : new Set();
      const one = simulateCascade(casc, graph, { rainMm: rain, blockId, depthM: depth, restoredIds: rSet, clearedIds: cSet, desiltedIds: dSet });
      const ds = downstreamSet(graph.byId, c.nodeId);
      let riskDrop = 0;
      for (const id of ds) riskDrop += Math.max(0, (baseSim.scores.get(id) || 0) - (one.scores.get(id) || 0));
      const storedML = Math.max(0, (one.storedM3.get(c.nodeId) || 0) - (baseSim.storedM3.get(c.nodeId) || 0)) / 1000;
      return { ...c, riskDrop, storedML, dsCount: ds.size };
    }).sort((a, b) => (b.riskDrop - a.riskDrop) || (b.storedML - a.storedML)).slice(0, 10);

    if (map.getSource('cascade-net')) {
      map.getSource('cascade-net').setData({
        type: 'FeatureCollection',
        features: rivers.features.map(f => ({
          ...f,
          properties: { ...f.properties, score: sim.scores.get(f.properties.id) ?? 0, risk_color: tierInfo(sim.scores.get(f.properties.id) ?? 0).col },
        })),
      });
    }
    if (map.getSource('cascade-hops')) {
      const hopFeats = [];
      if (blockId && graph.byId.has(blockId)) {
        let cur = blockId, hop = 0;
        const seenH = new Set();
        while (cur && graph.byId.has(cur) && !seenH.has(cur)) {
          seenH.add(cur);
          const rf = riverFeatById.get(cur);
          if (rf) hopFeats.push({ ...rf, properties: { ...rf.properties, hop, hop_label: hop === 0 ? 'BLOCKED' : `Step ${hop}` } });
          cur = graph.byId.get(cur).next;
          hop++;
        }
      }
      map.getSource('cascade-hops').setData({ type: 'FeatureCollection', features: hopFeats });
    }

    const totalLocalML = [...sim.localM3.values()].reduce((a, b) => a + b, 0) / 1000;
    const outletNode = casc.nodes.find(n => n.next === 0) || casc.nodes.reduce((a, b) => (sim.routedM3.get(b.id) > sim.routedM3.get(a.id) ? b : a));
    const normalOutletML = Math.max(1, (refNormal.routedM3.get(outletNode.id) || 1) / 1000);
    const outletML = (sim.routedM3.get(outletNode.id) || 0) / 1000;
    const flowRatio = Math.max(1, outletML / normalOutletML);
    const kengeriNode = casc.nodes.find(n => (n.wards || []).some(w => w.toLowerCase().includes('kengeri'))) || outletNode;
    const kengeriML = (sim.routedM3.get(kengeriNode.id) || 0) / 1000;
    const kengeriNormML = Math.max(1, (refNormal.routedM3.get(kengeriNode.id) || 1) / 1000);
    const kengeriRatio = Math.max(1, kengeriML / kengeriNormML);

    const high = casc.nodes.filter(n => sim.scores.get(n.id) >= 50).sort((a, b) => sim.scores.get(b.id) - sim.scores.get(a.id));
    const affectedWards = [...new Set(high.flatMap(n => n.wards))];
    const topStretch = high[0] || [...casc.nodes].sort((a, b) => sim.scores.get(b.id) - sim.scores.get(a.id))[0];
    const topWardsTxt = affectedWards.length ? affectedWards.slice(0, 4).map(stripWardNum).join(', ') : stretchLabel(topStretch);
    const baseRiskSum = [...baseSim.scores.values()].reduce((a, b) => a + b, 0);
    const afterRiskSum = [...sim.scores.values()].reduce((a, b) => a + b, 0);
    const storedExtraML = ([...sim.storedM3.values()].reduce((a, b) => a + b, 0) - [...baseSim.storedM3.values()].reduce((a, b) => a + b, 0)) / 1000;

    let blockedBanner = '';
    if (blockId && graph.byId.has(blockId)) {
      const dsWards = [];
      let cur = blockId;
      const seenW = new Set();
      while (cur && graph.byId.has(cur) && !seenW.has(cur)) {
        seenW.add(cur);
        for (const w of graph.byId.get(cur).wards || []) {
          const cleanW = stripWardNum(w);
          if (!dsWards.includes(cleanW)) dsWards.push(cleanW);
        }
        cur = graph.byId.get(cur).next;
      }
      blockedBanner = `<div class="notice"><b>Blocked drain impact:</b> Extra backup flows downstream past <b>${esc(dsWards.slice(0, 5).join(', ') || stretchLabel(graph.byId.get(blockId)))}</b> (highlighted in orange/purple on the map).</div>`;
    }

    const stormWord = rain >= 140 ? (kn ? 'ಅತಿವೃಷ್ಟಿ ಮಳೆಯಲ್ಲಿ' : 'In an extreme storm') : rain >= 80 ? (kn ? 'ಭಾರಿ ಮಳೆಯಲ್ಲಿ' : 'In heavy rain') : (kn ? 'ಸಾಮಾನ್ಯ ಮಾನ್ಸೂನ್ ಮಳೆಯಲ್ಲಿ' : 'On a normal monsoon day');
    const highLabel = pl(high.length, 'river stretch is', 'river stretches are');
    const plainSummary = kn
      ? `${stormWord} (${fmt(rain, 0)} ಮಿಮೀ/ದಿನ), ಕೆಂಗೇರಿ ಬಳಿಯ ನದಿ ಹರಿವು ಸಾಮಾನ್ಯಕ್ಕಿಂತ ಸುಮಾರು <b>${fmt(kengeriRatio, 1)} ಪಟ್ಟು</b> ಹೆಚ್ಚಾಗುತ್ತದೆ (${fmt(kengeriML, 0)} ಮಿಲಿಯನ್ ಲೀಟರ್). ಒಟ್ಟು <b>${high.length} ನದಿ ಭಾಗಗಳು</b> ಹೆಚ್ಚು ಅಪಾಯದ ಹಂತದಲ್ಲಿವೆ.`
      : `${stormWord} (${fmt(rain, 0)} mm/day), the river stretch near Kengeri would carry about <b>${fmt(kengeriRatio, 1)} times</b> its normal monsoon flow (${fmt(kengeriML, 0)} million litres). <b>${high.length} ${highLabel}</b> at High risk.`;

    el.querySelector('#c-out').innerHTML = `
      <div class="stopcard" id="c-plain-summary" style="min-height:0">
        <p style="margin:0 0 6px;font-size:1rem">${plainSummary}</p>
        <p class="muted" style="margin:0"><b>${kn ? 'ಮೊದಲು ಗಮನಿಸಬೇಕಾದ ಪ್ರದೇಶಗಳು:' : 'Act first in:'}</b> ${esc(topWardsTxt)} — ${kn ? 'ಇಲ್ಲಿ ಹೆಚ್ಚು ನೀರು ಸೇರುತ್ತದೆ ಮತ್ತು ತಡೆಗಳಿವೆ.' : 'most upstream runoff and blocked spots meet here.'}</p>
      </div>
      ${blockedBanner}
      <div class="kpis">
        <div class="kpi"><b>${fmt(totalLocalML, 0)} ${kn ? 'ಮಿಲಿಯನ್ ಲೀ.' : 'million litres'}</b><span>${kn ? 'ಒಟ್ಟು ಮಳೆ ನೀರು' : 'total rain falling into drains'}</span></div>
        <div class="kpi"><b>${high.length} / ${casc.nodes.length}</b><span>${kn ? 'ಹೆಚ್ಚು ಅಪಾಯದ ಭಾಗಗಳು' : `${pl(high.length, 'stretch', 'stretches')} at High risk`}</span></div>
      </div>
      ${activeFixes.size ? `<div class="why-box">
        <b>Fixes tested (${activeFixes.size}):</b> Overall downstream stress drops by <b>${baseRiskSum - afterRiskSum} pts</b>${storedExtraML > 0 ? ` and <b>${fmt(storedExtraML, 1)} million litres</b> is held safely in lakes` : ''}.
        <button type="button" id="c-clear-fixes" class="btn ghost" style="margin-top:6px">Reset tested fixes</button>
      </div>` : ''}
      <h3>${kn ? 'ಮೊದಲು ಯಾವುದನ್ನು ಸರಿಪಡಿಸಬೇಕು? (ಟಾಪ್ 10)' : 'What should we fix first? (Top 10)'}</h3>
      <p class="muted">${kn ? 'ನಕ್ಷೆಯಲ್ಲಿ ನೋಡಲು ಒತ್ತಿ; ಪರಿಣಾಮ ನೋಡಲು ಬಾಕ್ಸ್ ಟಿಕ್ ಮಾಡಿ.' : 'Tick any fix to test how much it reduces flooding downstream. Tap the text to zoom the map.'}</p>
      <ol class="fix-list">
        ${ranked.map((r, idx) => {
          const on = activeFixes.has(r.key);
          const extra = r.storedML > 0
            ? `${fmt(r.storedML, 0)} million litres stored`
            : `Helps ${r.dsCount} downstream ${pl(r.dsCount, 'stretch', 'stretches')}`;
          return `<li class="fix-item" data-nid="${r.nodeId}">
            <input type="checkbox" data-fix="${esc(r.key)}" ${on ? 'checked' : ''} aria-label="Test fix ${idx + 1}: ${esc(r.label)}">
            <div class="fix-body">
              <div class="fix-top"><b>${idx + 1}. ${esc(r.label)}</b><span class="ok">−${r.riskDrop} pts</span></div>
              <div class="muted">${esc(r.reason)} (${esc(extra)})</div>
            </div>
          </li>`;
        }).join('')}
      </ol>
      <details style="margin-top:10px"><summary>${kn ? 'ಸಂಶೋಧಕರಿಗೆ: ವಿವರವಾದ ಅಂಕಿಅಂಶಗಳು' : 'For researchers: detailed flow &amp; street risk numbers'}</summary><div>
        <p class="muted">Compare <b>how much water flows through here</b> (upstream + local runoff in ML and m³/s) against <b>chance of water collecting on streets</b> (local slope, concrete cover, blocked spots).</p>
        <table><thead><tr><th>Area</th><th>Water flowing through</th><th>Flow risk</th><th>Street waterlogging</th></tr></thead><tbody>
          ${[...casc.nodes].sort((a, b) => sim.routedM3.get(b.id) - sim.routedM3.get(a.id)).slice(0, 8).map(n => {
            const s = sim.scores.get(n.id);
            const t = tierInfo(s);
            const lr = n.local_risk_index ?? '–';
            const lt = typeof lr === 'number' ? tierInfo(lr) : { label: '–', cls: 'muted', icon: '' };
            const rML = (sim.routedM3.get(n.id) || 0) / 1000;
            const rM3s = (sim.routedM3.get(n.id) || 0) / 86400;
            return `<tr class="click" data-nid="${n.id}"><td>${esc(stretchLabel(n))}</td><td><b>${fmt(rML, 0)} ML</b><br><small class="muted">${fmt(rM3s, 1)} m³/s</small></td><td class="${t.cls}"><span class="tier ${t.cls}">${t.icon} ${t.label} (${s})</span></td><td class="${lt.cls}"><span class="tier ${lt.cls}">${lt.icon} ${lt.label} (${lr})</span></td></tr>`;
          }).join('')}
        </tbody></table>
        <p class="muted" style="margin-top:8px"><b>Important note:</b> Uncalibrated map estimate (${fmt(flowRatio, 1)}× outlet volume vs 40 mm day), not an exact depth meter.</p>
      </div></details>`;

    el.querySelector('#c-clear-fixes')?.addEventListener('click', () => { activeFixes.clear(); run(); });
    el.querySelectorAll('input[data-fix]').forEach(cb => {
      cb.onclick = e => e.stopPropagation();
      cb.onchange = () => {
        if (cb.checked) activeFixes.add(cb.dataset.fix);
        else activeFixes.delete(cb.dataset.fix);
        run();
      };
    });
    el.querySelectorAll('.fix-item[data-nid], tr.click[data-nid]').forEach(node => {
      node.onclick = () => zoomToReach(+node.dataset.nid);
    });

    if (forecastMeta) {
      const fBox = el.querySelector('#c-forecast-box');
      if (forecastMeta.error) {
        fBox.innerHTML = `<div class="notice">Weather forecast unavailable right now (${esc(forecastMeta.error)}). Using your selected rainfall (${sliderRain} mm/day).</div>`;
      } else {
        const times = forecastMeta.daily.time || [];
        const sums = forecastMeta.daily.precipitation_sum || [];
        fBox.innerHTML = `<div class="notice">
          <b>Forecast ${fmt(forecastRainMm, 1)} mm tomorrow (peak ${fmt(forecastMeta.maxPeakHrMm, 1)} mm/hr):</b> watch <b>${esc(topWardsTxt)}</b>.
          <div class="muted" style="margin-top:4px">7-day outlook: ${sums.map((v, idx) => `${esc((times[idx] || '').slice(5))}: ${fmt(v, 1)} mm`).join(' · ')}</div>
          <div class="muted">Source: ${esc(forecastMeta.provider || 'Live weather')}</div>
        </div>`;
      }
    }
  };

  el.querySelectorAll('.preset-btn').forEach(btn => {
    btn.onclick = () => {
      forecastRainMm = null;
      el.querySelector('#c-manual-btn').hidden = true;
      el.querySelector('#c-rain').value = btn.dataset.mm;
      run();
    };
  });

  el.querySelector('#c-forecast-btn').onclick = async () => {
    const btn = el.querySelector('#c-forecast-btn');
    btn.disabled = true;
    btn.textContent = kn ? 'ಹವಾಮಾನ ತರಲಾಗುತ್ತಿದೆ…' : 'Checking forecast…';
    try {
      const res = await fetchForecast();
      forecastMeta = res;
      forecastRainMm = Number(res.maxTomorrowMm ?? res.daily?.precipitation_sum?.[1] ?? 0);
      el.querySelector('#c-manual-btn').hidden = false;
    } catch (err) {
      forecastRainMm = null;
      forecastMeta = { error: err?.message || 'offline' };
    } finally {
      btn.disabled = false;
      btn.textContent = kn ? 'ನಾಳೆಯ ಹವಾಮಾನ ಮುನ್ಸೂಚನೆ ಬಳಸಿ' : "Use tomorrow's forecast";
      run();
    }
  };
  el.querySelector('#c-manual-btn').onclick = () => {
    forecastRainMm = null;
    forecastMeta = null;
    el.querySelector('#c-forecast-box').innerHTML = '';
    el.querySelector('#c-manual-btn').hidden = true;
    run();
  };
  el.querySelector('#c-rain').oninput = () => {
    forecastRainMm = null;
    el.querySelector('#c-manual-btn').hidden = true;
    run();
  };
  el.querySelector('#c-depth').oninput = run;
  el.querySelector('#c-block').onchange = run;
  el.querySelectorAll('.sensor-btn').forEach(btn => {
    btn.onclick = () => {
      el.querySelector('#c-block').value = btn.dataset.reach || '';
      el.querySelectorAll('.sensor-btn').forEach(b => b.classList.toggle('active', b === btn && !!btn.dataset.reach));
      run();
    };
  });
  run();
}
