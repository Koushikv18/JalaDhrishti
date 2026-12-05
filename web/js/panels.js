// Shared UI panels: Start here, Rain & Complaints, plain feature cards, and What-if-it-rains simulator.
import { loadJSON, esc, fmt, pl, normWardName, stripWardNum, ptInGeom, minDistKm, interiorPoint, fuzzyMatchScore, nearestFeature } from './data.js';
import { scsRunoffMm, buildCascadeGraph, simulateCascade, aggregateInterventions, evaluateDrainDeficits, comparePipeVsCorridor } from './model.js';
import {
  buildInterventionCatalogue, optimisePlan, runBaselines, runBudgetSweep,
  planToCsv, CREW_TYPES, CREW_LABELS,
} from './plan.js';
import { buildAuthorityContext, buildCitizenContext, buildChatContext, buildGovernanceContext, requestAdvice } from './advisor.js';
import { buildOfflineFallback } from './advisor_fallback.js';
import { buildGovernanceBrief } from './governance.js';
import {
  MAINTENANCE_TYPES, MONSOON_PHASES, MONSOON_CHECKLIST_TEMPLATES,
  loadMaintenanceRecords, saveMaintenanceRecords, normalizeMaintenanceRecord,
  maintenanceRecordsToCsv, parseMaintenanceImport, buildWardReportedBlockages,
  computeReachCriticalityMap, computeInspectionPriority, normWardKey,
} from './maintenance.js';

export { scsRunoffMm, buildCascadeGraph, simulateCascade };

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
    chatTitle: 'Ask the AI helper',
    chatSub: 'Ask in plain words about this area’s flood risk, rain prep, or blocked drains.',
    chatChips: [
      'What should I do before heavy rain?',
      'Who do I call about a blocked drain?',
      'Is my street safe to park on?',
    ],
    chatPh: 'Ask a question about flooding or drains…',
    chatSend: 'Ask',
    chatStop: 'Stop',
    chatRetry: 'Retry',
    chatClear: 'Clear chat',
    chatCopy: 'Copy',
    chatCopied: '✓ Copied',
    chatWa: 'WhatsApp',
    chatTyping: 'Thinking…',
    chatDisclaimer: 'AI can make mistakes. For emergencies call 112.',
    chatOffline: 'The AI helper is offline right now. Here is general advice instead.',
    chatStopped: 'Stopped answering. You can ask again or tap Retry.',
    chatError: 'Could not reach the helper just now. Tap Retry or try again.',
    provNames: { gemini: 'Gemini', openai: 'OpenAI', offline: 'offline' },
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
    chatTitle: 'AI ಸಹಾಯಕರನ್ನು ಕೇಳಿ',
    chatSub: 'ಈ ಪ್ರದೇಶದ ಅಪಾಯ, ಮಳೆ ಸಿದ್ಧತೆ ಅಥವಾ ಕಾಲುವೆ ದೂರಿನ ಬಗ್ಗೆ ಸರಳವಾಗಿ ಕೇಳಿ.',
    chatChips: [
      'ಭಾರಿ ಮಳೆಗೆ ಮುನ್ನ ನಾನು ಏನು ಮಾಡಬೇಕು?',
      'ಕಾಲುವೆ ಕಟ್ಟಿದ್ದರೆ ಯಾರಿಗೆ ಕರೆ ಮಾಡಬೇಕು?',
      'ನನ್ನ ಬೀದಿಯಲ್ಲಿ ವಾಹನ ನಿಲ್ಲಿಸುವುದು ಸುರಕ್ಷಿತವೇ?',
    ],
    chatPh: 'ಪ್ರವಾಹ ಅಥವಾ ಕಾಲುವೆ ಬಗ್ಗೆ ಪ್ರಶ್ನೆ ಬರೆಯಿರಿ…',
    chatSend: 'ಕೇಳಿ',
    chatStop: 'ನಿಲ್ಲಿಸಿ',
    chatRetry: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
    chatClear: 'ಚಾಟ್ ತೆರವು',
    chatCopy: 'ನಕಲಿಸಿ',
    chatCopied: '✓ ನಕಲಿಸಲಾಗಿದೆ',
    chatWa: 'ವಾಟ್ಸಾಪ್',
    chatTyping: 'ಉತ್ತರ ಹುಡುಕುತ್ತಿದ್ದೇನೆ…',
    chatDisclaimer: 'AI ತಪ್ಪುಗಳನ್ನು ಮಾಡಬಹುದು. ತುರ್ತು ಸಂದರ್ಭದಲ್ಲಿ 112ಕ್ಕೆ ಕರೆ ಮಾಡಿ.',
    chatOffline: 'AI ಸಹಾಯಕ ಈಗ ಆಫ್‌ಲೈನ್ ಆಗಿದೆ. ಬದಲಿಗೆ ಸಾಮಾನ್ಯ ಸಲಹೆ ಇಲ್ಲಿದೆ.',
    chatStopped: 'ಉತ್ತರ ನಿಲ್ಲಿಸಲಾಗಿದೆ. ಮತ್ತೆ ಕೇಳಿ ಅಥವಾ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    chatError: 'ಸಹಾಯಕರನ್ನು ಸಂಪರ್ಕಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    provNames: { gemini: 'Gemini', openai: 'OpenAI', offline: 'ಆಫ್‌ಲೈನ್' },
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
  let dirEntriesPromise = null;
  const getDirEntries = () => (dirEntriesPromise ??= loadJSON('escalation_directory.json').then(d => d?.entries || []).catch(() => []));
  let activeChatCtrl = null;
  const chatLogsByWard = new Map();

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
        <div class="chat-box" id="start-ai-chat" aria-label="${esc(T.chatTitle)}">
          <div class="chat-head">
            <b>${esc(T.chatTitle)}</b>
            <button type="button" id="chat-clear-btn" class="btn ghost chat-clear-btn">${esc(T.chatClear)}</button>
          </div>
          <p class="muted" style="margin:2px 0 8px;font-size:.875rem">${esc(T.chatSub)}</p>
          <div class="chat-chips" role="group" aria-label="${esc(T.chatTitle)}">
            ${T.chatChips.map((q, qi) => `<button type="button" class="btn ghost chat-chip-btn" data-chat-q="${qi}">${esc(q)}</button>`).join('')}
          </div>
          <div id="chat-log" class="chat-log" role="log" aria-live="polite"></div>
          <div id="chat-status" class="chat-status" role="status" aria-live="polite" hidden>
            <span id="chat-status-txt">${esc(T.chatTyping)}</span>
            <button type="button" id="chat-stop-btn" class="btn ghost chat-stop-btn">${esc(T.chatStop)}</button>
          </div>
          <form id="chat-form" class="chat-form">
            <input id="chat-input" type="text" maxlength="350" placeholder="${esc(T.chatPh)}" aria-label="${esc(T.chatPh)}">
            <button type="submit" id="chat-send-btn" class="btn">${esc(T.chatSend)}</button>
          </form>
          <p class="chat-disclaimer">${esc(T.chatDisclaimer)}</p>
        </div>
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

      const wardKey = r.wardName;
      if (!chatLogsByWard.has(wardKey)) chatLogsByWard.set(wardKey, []);
      const chatMessages = chatLogsByWard.get(wardKey);

      const chatLogEl = cardBox.querySelector('#chat-log');
      const chatStatusEl = cardBox.querySelector('#chat-status');
      const chatInputEl = cardBox.querySelector('#chat-input');
      const chatSendBtn = cardBox.querySelector('#chat-send-btn');

      const renderChatLog = () => {
        if (!chatLogEl) return;
        chatLogEl.innerHTML = chatMessages.map((m, idx) => {
          if (m.role === 'user') {
            return `<div class="chat-msg user"><div class="chat-bubble">${esc(m.text)}</div></div>`;
          }
          const provTag = T.provNames?.[m.provider || 'offline'] || m.provider || 'offline';
          const copyText = [m.text, m.safetyReminder].filter(Boolean).join('\n');
          const msgWaHref = `https://wa.me/?text=${encodeURIComponent(`JalaDrishti (${r.wardName}): ${copyText}`)}`;
          return `<div class="chat-msg assistant ${m.error ? 'is-err' : ''}">
            <div class="chat-bubble">
              <div class="chat-msg-meta"><span class="chat-prov">${esc(provTag)}</span>${m.offlineBanner ? `<span class="chat-off-note">${esc(T.chatOffline)}</span>` : ''}</div>
              <p style="margin:4px 0">${esc(m.text)}</p>
              ${m.safetyReminder ? `<p class="muted" style="margin:4px 0 0;font-size:.82rem">${esc(m.safetyReminder)}</p>` : ''}
              <div class="chat-msg-actions">
                <button type="button" class="btn ghost chat-act-btn" data-copy-idx="${idx}">${esc(T.chatCopy)}</button>
                <a class="btn ghost chat-act-btn" href="${esc(msgWaHref)}" target="_blank" rel="noopener noreferrer">${esc(T.chatWa)}</a>
                ${m.retryQuestion ? `<button type="button" class="btn ghost chat-act-btn" data-retry-idx="${idx}">${esc(T.chatRetry)}</button>` : ''}
              </div>
            </div>
          </div>`;
        }).join('');

        chatLogEl.querySelectorAll('[data-copy-idx]').forEach(btn => {
          btn.onclick = async () => {
            const item = chatMessages[+btn.dataset.copyIdx];
            if (!item) return;
            try { await navigator.clipboard?.writeText([item.text, item.safetyReminder].filter(Boolean).join('\n')); } catch { /* ignore */ }
            btn.textContent = T.chatCopied;
            setTimeout(() => { if (btn.isConnected) btn.textContent = T.chatCopy; }, 1800);
          };
        });
        chatLogEl.querySelectorAll('[data-retry-idx]').forEach(btn => {
          btn.onclick = () => {
            const item = chatMessages[+btn.dataset.retryIdx];
            if (item?.retryQuestion) askAiHelper(item.retryQuestion, { forceRetry: true });
          };
        });
      };

      const askAiHelper = async (rawQ, { forceRetry = false } = {}) => {
        const q = String(rawQ || '').trim();
        if (!q) return;
        activeChatCtrl?.abort();
        activeChatCtrl = new AbortController();

        chatMessages.push({ role: 'user', text: q });
        renderChatLog();
        chatInputEl.value = '';
        chatSendBtn.disabled = true;
        chatStatusEl.hidden = false;

        let res = null;
        let wasAborted = false;
        let failedMsg = null;
        try {
          const directoryEntries = await getDirEntries();
          // Ground solely on visible card facts — NEVER send GPS coordinates or personal data
          const ctx = buildChatContext({
            wardName: r.wardName,
            riskTier: r.tier,
            riskScore: r.score,
            reasons: bullets,
            complaints: r.complaints,
            isOutside: false,
            directoryEntries,
          });
          const hist = chatMessages.filter(x => !x.error).slice(-7, -1).map(x => ({ role: x.role, text: x.text }));
          res = await requestAdvice({
            mode: 'chat',
            context: ctx,
            question: q,
            history: hist,
            language: lang === 'kn' ? 'kn' : 'en',
            signal: activeChatCtrl.signal,
            forceRetry,
          });
        } catch (err) {
          if (err?.name === 'AbortError') {
            wasAborted = true;
          } else {
            failedMsg = err?.message || T.chatError;
          }
        } finally {
          chatSendBtn.disabled = false;
          chatStatusEl.hidden = true;
          activeChatCtrl = null;
        }

        if (wasAborted) {
          chatMessages.push({ role: 'assistant', provider: 'offline', text: T.chatStopped, error: true, retryQuestion: q });
        } else if (failedMsg) {
          chatMessages.push({ role: 'assistant', provider: 'offline', text: T.chatError, error: true, retryQuestion: q });
        } else if (res) {
          const reply = res.advice?.reply || String(res.advice || '');
          const isOff = res.source === 'fallback' || res.provider === 'offline';
          chatMessages.push({
            role: 'assistant',
            provider: res.provider || (isOff ? 'offline' : 'gemini'),
            offlineBanner: isOff,
            text: reply,
            safetyReminder: res.advice?.safety_reminder || T.chatDisclaimer,
          });
        }
        renderChatLog();
      };

      renderChatLog();
      cardBox.querySelectorAll('.chat-chip-btn[data-chat-q]').forEach(btn => {
        btn.onclick = () => askAiHelper(T.chatChips[+btn.dataset.chatQ]);
      });
      cardBox.querySelector('#chat-stop-btn')?.addEventListener('click', () => activeChatCtrl?.abort());
      cardBox.querySelector('#chat-clear-btn')?.addEventListener('click', () => {
        activeChatCtrl?.abort();
        chatMessages.length = 0;
        renderChatLog();
      });
      cardBox.querySelector('#chat-form')?.addEventListener('submit', e => {
        e.preventDefault();
        askAiHelper(chatInputEl.value);
      });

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
    const kindLbl = lid => (lang === 'kn'
      ? { wards: 'ವಾರ್ಡ್', lakes_existing: 'ಕೆರೆ', lakes_lost: 'ಮುಚ್ಚಿದ ಕೆರೆ', flood_prone: 'ಪ್ರವಾಹ ತಾಣ', primary_drains: 'ಮುಖ್ಯ ಕಾಲುವೆ', subbasins: 'ಜಲಾನಯನ ಪ್ರದೇಶ' }[lid] || ''
      : { wards: 'Ward', lakes_existing: 'Lake', lakes_lost: 'Lost lake', flood_prone: 'Flood spot', primary_drains: 'Main drain', subbasins: 'Drainage area' }[lid] || '');
    sList.innerHTML = hits.map((h, idx) => `<li data-idx="${idx}" role="option" tabindex="0"><span>${esc(stripWardNum(h.name) || h.name)}</span><small>${esc(kindLbl(h.lid))}</small></li>`).join('');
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

const SUBCAT_KN = {
  'Road side drains': 'ರಸ್ತೆ ಪಕ್ಕದ ಕಾಲುವೆಗಳು',
  'water stagnation': 'ನೀರು ನಿಲ್ಲುವಿಕೆ',
  'Maintenance of SWD': 'ಮಳೆನೀರು ಕಾಲುವೆ ನಿರ್ವಹಣೆ',
  'Sewerage water left in SWD': 'ಕಾಲುವೆಗೆ ಒಳಚರಂಡಿ ನೀರು ಹರಿವು',
  'Water related issue': 'ನೀರು ಸಂಬಂಧಿತ ಸಮಸ್ಯೆ',
  'water leakage on road': 'ರಸ್ತೆಯಲ್ಲಿ ನೀರು ಸೋರಿಕೆ',
  'Garbage thrown in storm water drain': 'ಕಾಲುವೆಯಲ್ಲಿ ಕಸ ಎಸೆಯುವುದು',
  'Lake not maintained properly': 'ಕೆರೆ ಸರಿಯಾಗಿ ನಿರ್ವಹಿಸದಿರುವುದು',
  'Sewage inflow to lake': 'ಕೆರೆಗೆ ಕೊಳಚೆ ನೀರು ಹರಿವು',
  'Dumping of garbage into lake': 'ಕೆರೆಯಲ್ಲಿ ಕಸ ಸುರಿಯುವುದು',
  'Lake being encroached': 'ಕೆರೆ ಒತ್ತುವರಿ',
  'Lake fencing damaged': 'ಕೆರೆ ಬೇಲಿ ಹಾನಿ',
};
const CAT_KN = {
  'Road Maintenance(Engg)': 'ರಸ್ತೆ ನಿರ್ವಹಣೆ',
  'Storm  Water Drain(SWD)': 'ಮಳೆನೀರು ಕಾಲುವೆ',
  'Water Crisis': 'ನೀರಿನ ಸಮಸ್ಯೆ',
  'Lakes': 'ಕೆರೆಗಳು',
};

export async function renderReview(el, lang = 'en') {
  const kn = lang === 'kn';
  const [rain, gr, wardsFC] = await Promise.all([
    loadJSON('rain_summary.json'),
    loadJSON('grievances_summary.json'),
    loadJSON('wards.geojson'),
  ]);
  if (!rain && !gr) {
    el.innerHTML = `<div class="notice">${kn ? 'ಮಳೆ ಮತ್ತು ದೂರುಗಳ ಮಾಹಿತಿ ಲೋಡ್ ಆಗಲಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.' : 'Rain and complaints files could not load. Check your connection and try again.'}</div>`;
    return;
  }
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
      <p class="muted">${kn ? 'ವಾರ್ಷಿಕ ಸರಾಸರಿ ಮಳೆ ಮೂರು ಹವಾಮಾನ ಹಂತಗಳಲ್ಲಿಯೂ ಬಹುತೇಕ ಒಂದೇ ರೀತಿ ಇದೆ (ಸುಮಾರು 948–1,000 ಮಿಮೀ).' : 'Across 1901–2025, total yearly rainfall averages stay close in El Niño, La Niña, and neutral years — sudden heavy days cause street flooding more than the yearly total.'}</p>
      <div class="kpis">
        <div class="kpi"><b>${fmt(avg(elNino))} ${kn ? 'ಮಿಮೀ' : 'mm'}</b><span>${kn ? `ಎಲ್ ನಿನೊ ಸರಾಸರಿ (${elNino.length} ವರ್ಷ)` : `El Niño avg (${elNino.length} yrs)`}</span></div>
        <div class="kpi"><b>${fmt(avg(laNina))} ${kn ? 'ಮಿಮೀ' : 'mm'}</b><span>${kn ? `ಲಾ ನಿನಾ ಸರಾಸರಿ (${laNina.length} ವರ್ಷ)` : `La Niña avg (${laNina.length} yrs)`}</span></div>
        <div class="kpi"><b>${fmt(avg(neutral))} ${kn ? 'ಮಿಮೀ' : 'mm'}</b><span>${kn ? `ಸಾಮಾನ್ಯ ಸರಾಸರಿ (${neutral.length} ವರ್ಷ)` : `Neutral avg (${neutral.length} yrs)`}</span></div>
        <div class="kpi"><b>${fmt(rain.lpa_mm)} ${kn ? 'ಮಿಮೀ' : 'mm'}</b><span>${kn ? '30-ವರ್ಷದ ಸರಾಸರಿ' : '30-year average'}</span></div>
      </div>
      <div class="chartbox"><canvas id="c-enso"></canvas></div>` : ''}
    ${gr ? `<h3>${kn ? 'ತಿಂಗಳ ಮಳೆ ಮತ್ತು 2025ರ ನೀರಿನ ದೂರುಗಳು' : 'Monthly rain vs 2025 water &amp; drain complaints'} <span class="badge Derived">${kn ? 'ಹೋಲಿಕೆ' : 'Comparison'}</span></h3>
      <p class="muted">${kn
        ? `${fmt(gr.total_complaints)} ಒಟ್ಟು ದೂರುಗಳಲ್ಲಿ ${fmt(gr.water_drain_complaints)} ನೀರು, ಕಾಲುವೆ ಮತ್ತು ಕೆರೆ ದೂರುಗಳು.`
        : `Out of ${fmt(gr.total_complaints)} city complaints (Jan–Jun 2025), ${fmt(gr.water_drain_complaints)} were about water, drains, or lakes.`}</p>
      <div class="chartbox"><canvas id="c-gmonth"></canvas></div>
      <h3>${kn ? 'ಜನರು ಏನರ ಬಗ್ಗೆ ಹೆಚ್ಚು ದೂರು ನೀಡಿದ್ದಾರೆ?' : 'What people complained about most'}</h3>
      <div class="tbl-wrap"><table><thead><tr><th>${kn ? 'ಸಮಸ್ಯೆ' : 'Problem type'}</th><th>${kn ? 'ಸಂಖ್ಯೆ' : 'Complaints'}</th></tr></thead><tbody>
        ${gr.top_water_subcategories.map(r => {
          const subT = kn ? (SUBCAT_KN[r.sub_category] || r.sub_category) : r.sub_category;
          const catT = kn ? (CAT_KN[r.category] || r.category) : r.category;
          return `<tr><td>${esc(subT)} <small class="muted">(${esc(catT)})</small></td><td><b>${fmt(r.count)}</b></td></tr>`;
        }).join('')}
      </tbody></table></div>
      <h3>${kn ? `ಕಣಿವೆ ವಾರ್ಡ್‌ಗಳ ಪಟ್ಟಿ (${rankedWards.length})` : `Valley wards with the most water complaints (${rankedWards.length} wards)`}</h3>
      <p class="muted">${kn ? 'ಯಾವುದೇ ವಾರ್ಡ್‌ಗೆ ಹಂಚಿಕೊಳ್ಳಬಹುದಾದ ಕಾರ್ಡ್ (PNG) ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ.' : 'Tap Save card to download a simple ward summary image you can share.'}</p>
      <div class="tbl-wrap" style="max-height:38vh;overflow:auto"><table><thead><tr><th>#</th><th>${kn ? 'ವಾರ್ಡ್' : 'Ward'}</th><th>${kn ? 'ದೂರುಗಳು' : 'Water'}</th><th>${kn ? 'ಪ್ರತಿ ಕಿಮೀ²' : '/km²'}</th><th>${kn ? 'ಕಾರ್ಡ್' : 'Share'}</th></tr></thead><tbody>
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
    const ensoLbls = kn ? ['ಎಲ್ ನಿನೊ', 'ಸಾಮಾನ್ಯ', 'ಲಾ ನಿನಾ', '30-ವರ್ಷ ಸರಾಸರಿ'] : ['El Niño', 'Neutral', 'La Niña', '30-yr average'];
    barChart(el.querySelector('#c-enso'), ensoLbls, [avg(elNino), avg(neutral), avg(laNina), rain.lpa_mm], { label: kn ? 'ಮಿಮೀ/ವರ್ಷ' : 'mm/yr', unit: kn ? 'ಮಿಮೀ' : 'mm', color: '#1c5d8c' });
  }
  if (gr && rain) {
    const rainJanJun = rain.monthly_normal_mm.slice(0, gr.months.length);
    const c = new Chart(el.querySelector('#c-gmonth'), {
      data: {
        labels: gr.months,
        datasets: [
          { type: 'bar', label: kn ? 'ನೀರು ಮತ್ತು ಕಾಲುವೆ ದೂರುಗಳು' : 'Water & drain complaints', data: gr.monthly_water, backgroundColor: '#b32400', yAxisID: 'y' },
          { type: 'line', label: kn ? 'ಸಾಮಾನ್ಯ ಮಳೆ (ಮಿಮೀ)' : 'Usual rain (mm)', data: rainJanJun, borderColor: '#1c5d8c', backgroundColor: '#1c5d8c', tension: 0.25, yAxisID: 'y1' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        scales: {
          y: { position: 'left', title: { display: true, text: kn ? 'ದೂರುಗಳು' : 'Complaints' } },
          y1: { position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: kn ? 'ಮಳೆ (ಮಿಮೀ)' : 'Rain (mm)' } },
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
  <details><summary>${kn ? 'ತಾಂತ್ರಿಕ ವಿವರಗಳು' : 'For researchers: technical record'}</summary><div class="tbl-wrap"><table><tbody>${rows}</tbody></table></div></details>`;
}

const stat = (v, label) => `<div class="kpi"><b>${v}</b><span>${label}</span></div>`;

function statsBlock(s, lcObj, z, kn = false) {
  if (!s) return `<p class="muted">${kn ? 'ಜಲಾನಯನ ಅಂಕಿಅಂಶಗಳು ಇನ್ನೂ ಲಭ್ಯವಿಲ್ಲ.' : 'Drainage statistics are not built yet.'}</p>`;
  const built = lcObj?.['Built-up'] != null ? `${fmt(lcObj['Built-up'] * 100, 1)}%` : '–';
  return `<div class="kpis">${[
    stat(`${fmt(s.area_km2, 1)} km²`, kn ? 'ಒಟ್ಟು ವಿಸ್ತೀರ್ಣ' : 'drainage land area'),
    stat(s.rain_normal_mm == null ? '–' : `${fmt(s.rain_normal_mm)} mm`, kn ? 'ಸಾಮಾನ್ಯ ವಾರ್ಷಿಕ ಮಳೆ' : 'usual yearly rain'),
    stat(s.elev_mean_m == null ? '–' : `${fmt(s.elev_mean_m, 1)} m`, kn ? 'ಸರಾಸರಿ ಎತ್ತರ' : 'average height above sea'),
    stat(fmt(s.population), kn ? 'ಅಂದಾಜು ಜನಸಂಖ್ಯೆ' : 'estimated residents'),
    stat(built, kn ? 'ಕಟ್ಟಡ ಪ್ರದೇಶ' : 'paved & built-up land'),
    stat(z?.slope == null ? (s.cropland_pct == null ? '–' : `${fmt(s.cropland_pct, 1)}%`) : `${fmt(z.slope, 1)}°`, z?.slope == null ? (kn ? 'ಕೃಷಿ ಭೂಮಿ' : 'farmland') : (kn ? 'ನೆಲದ ಇಳಿಜಾರು' : 'ground slope')),
  ].join('')}</div>`;
}

export function reachCard(p, trace, stats, zonal, lang = 'en') {
  const kn = lang === 'kn';
  const z = zonal?.watersheds?.[String(p.ws)];
  const stretchWord = n => pl(n, 'stretch', 'stretches');
  return `<div class="stopcard" style="min-height:0">
    <h3>${esc(kn ? 'ನದಿ ಭಾಗ' : 'River stretch')}</h3>
    <p>${kn
      ? `ಈ ನದಿ ಭಾಗಕ್ಕೆ ಮೇಲಿನ <b>${trace.up}</b> ಭಾಗಗಳಿಂದ ಮಳೆನೀರು ಹರಿದು ಬರುತ್ತದೆ ಮತ್ತು ಕೆಳಗಿನ <b>${trace.down}</b> ಭಾಗಗಳ ಮೂಲಕ (${fmt(p.to_mouth_km, 1)} ಕಿಮೀ) ಹೊರಕ್ಕೆ ಸಾಗುತ್ತದೆ.`
      : `Rain enters this river stretch from <b>${trace.up} uphill ${stretchWord(trace.up)}</b> (orange) and flows onward through <b>${trace.down} downstream ${stretchWord(trace.down)}</b> (red, ${fmt(p.to_mouth_km, 1)} km to valley exit).`}</p>
    <p><span class="swatch up"></span>${kn ? `ಮೇಲ್ಹರಿವು (${trace.up})` : `From uphill (${trace.up})`} <span class="swatch down"></span>${kn ? `ಕೆಳಹರಿವು (${trace.down})` : `Flows downstream (${trace.down})`}</p>
  </div>
  <details><summary>${kn ? 'ಸಂಶೋಧಕರಿಗೆ: ಹರಿವಿನ ಅಂಕಿಅಂಶಗಳು' : 'For researchers: drainage area &amp; flow'}</summary><div>
    ${statsBlock(stats, z?.lc, z, kn)}
    <p class="muted">${kn
      ? `ಅಂದಾಜು ದೀರ್ಘಕಾಲೀನ ಹರಿವು: ${p.q_mod == null ? '–' : `${fmt(p.q_mod, 2)} m³/s`} (ಜಾಗತಿಕ ಮಾದರಿ ಅಂದಾಜು, ನದಿ ಮಾಪಕವಲ್ಲ).`
      : `Estimated long-term flow: ${p.q_mod == null ? '–' : `${fmt(p.q_mod, 2)} m³/s`} (global model estimate, not a stream gauge).`}</p>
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

// Cascade water-balance physics lives in ./model.js; Plan optimiser lives in ./plan.js

function downstreamSet(byId, startId) {
  const s = new Set();
  let cur = startId;
  while (cur && byId.has(cur) && !s.has(cur)) {
    s.add(cur);
    cur = byId.get(cur).next;
  }
  return s;
}

function buildStretchLabels(nodes, riverFeatById, wardsFC, kn) {
  const meta = nodes.map(n => {
    const rf = riverFeatById.get(n.id);
    const cs = rf?.geometry?.coordinates || [];
    const mid = cs.length ? cs[Math.floor(cs.length / 2)] : [77.5, 12.95];
    let base;
    if (n.wards?.length) {
      const clean = [...new Set(n.wards.map(stripWardNum))];
      base = clean.slice(0, 2).join(' – ');
    } else {
      const nw = wardsFC ? nearestFeature(mid, wardsFC, true) : null;
      const wName = nw?.f?.properties?.name ? stripWardNum(nw.f.properties.name) : (kn ? 'ವೃಷಭಾವತಿ ಕಣಿವೆ' : 'Vrishabhavati valley');
      base = kn ? `${wName} ಬಳಿ` : `Near ${wName}`;
    }
    return {
      n, midLon: mid[0], midLat: mid[1], base,
      isMain: n.name === 'Vrishabhavati River',
      isOutlet: n.next === 0,
    };
  });

  // Sort strictly from upstream to downstream
  meta.sort((a, b) => (a.n.up_km2 - b.n.up_km2) || (a.n.ord - b.n.ord) || (b.midLat - a.midLat) || (a.midLon - b.midLon));

  const groups = new Map();
  for (const m of meta) {
    if (!groups.has(m.base)) groups.set(m.base, []);
    groups.get(m.base).push(m);
  }

  const labels = new Map();
  const used = new Set();
  for (const m of meta) {
    const grp = groups.get(m.base);
    let lbl = m.base;
    if (grp.length > 1) {
      const idx = grp.indexOf(m);
      const areaKm = Math.round(m.n.up_km2);
      if (m.isOutlet) {
        lbl = kn ? `${m.base} (ಕಣಿವೆ ಹೊರಹರಿವು, ${areaKm} ಕಿಮೀ²)` : `${m.base} (valley outlet, ${areaKm} km²)`;
      } else if (m.isMain) {
        lbl = kn ? `${m.base} (ಮುಖ್ಯ ನದಿ, ${areaKm} ಕಿಮೀ²)` : `${m.base} (main river, ${areaKm} km²)`;
      } else {
        const sameAreaPeer = grp.find(o => o !== m && Math.round(o.n.up_km2) === areaKm);
        let roleEn = idx === 0 ? 'upstream side stream' : idx === grp.length - 1 ? 'lower side stream' : 'mid side stream';
        let roleKn = idx === 0 ? 'ಮೇಲ್ಭಾಗದ ಉಪ ಕಾಲುವೆ' : idx === grp.length - 1 ? 'ಕೆಳಭಾಗದ ಉಪ ಕಾಲುವೆ' : 'ಮಧ್ಯಭಾಗದ ಉಪ ಕಾಲುವೆ';
        if (sameAreaPeer) {
          const isWest = m.midLon <= sameAreaPeer.midLon;
          roleEn = isWest ? 'west side stream' : 'east side stream';
          roleKn = isWest ? 'ಪಶ್ಚಿಮ ಉಪ ಕಾಲುವೆ' : 'ಪೂರ್ವ ಉಪ ಕಾಲುವೆ';
        }
        lbl = kn ? `${m.base} (${roleKn}, ${areaKm} ಕಿಮೀ²)` : `${m.base} (${roleEn}, ${areaKm} km²)`;
      }
    }
    if (used.has(lbl)) {
      const side = m.midLat >= 12.92 ? (kn ? 'ಉತ್ತರ' : 'north') : (kn ? 'ದಕ್ಷಿಣ' : 'south');
      lbl = `${lbl.replace(/\)$/, `, ${side})`)}`;
    }
    used.add(lbl);
    labels.set(m.n.id, lbl);
  }

  return { orderedNodes: meta.map(m => m.n), stretchLabel: n => labels.get(n.id) || n.name };
}

function buildCandidates(casc, stretchLabel, kn) {
  const out = [];
  for (const n of casc.nodes) {
    const place = stretchLabel(n);
    if ((n.lost_lake_ha || 0) > 0) {
      const topName = n.lost_lake_top?.[0]?.name;
      const locNote = topName ? `${topName} · ${place}` : place;
      out.push({
        key: `restore:${n.id}`, kind: 'restore', nodeId: n.id,
        label: kn
          ? `${locNote} — ಕಳೆದುಹೋದ ಕೆರೆ ಪುನರುಜ್ಜೀವನ (${fmt(n.lost_lake_ha, 1)} ಹೆ.)`
          : `Restore lost lakes — ${locNote} (${fmt(n.lost_lake_ha, 1)} ha)`,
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
          ? (nb === 1 ? `${place} — 1 ಕಾಲುವೆ ತಡೆ ತೆರವು` : `${place} — ${nb} ಕಾಲುವೆ ತಡೆಗಳನ್ನು ತೆರವುಗೊಳಿಸಿ`)
          : `Clear ${nb} blocked drain ${pl(nb, 'spot', 'spots')} — ${place}`,
        reason: kn
          ? 'ಕಸ ಮತ್ತು ತಡೆಗಳನ್ನು ತೆಗೆಯುವುದರಿಂದ ರಸ್ತೆಗಳಲ್ಲಿ ನೀರು ನಿಲ್ಲುವುದು ತಪ್ಪುತ್ತದೆ.'
          : 'Clearing solid waste and choked culverts stops water from backing up onto streets.',
      });
    }
    if (n.has_audit_data || (n.drains || 0) > 0) {
      out.push({
        key: `desilt:${n.id}`, kind: 'desilt', nodeId: n.id,
        label: kn ? `${place} — ಕಾಲುವೆ ಹೂಳು ತೆಗೆಯಿರಿ` : `Desilt storm drain — ${place}`,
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

async function fetchJsonTimeout(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (resp.status === 429) throw new Error('Weather service rate-limited (try again shortly)');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('Request timed out');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMetNoStation(st) {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${st.lat}&lon=${st.lon}`;
  const json = await fetchJsonTimeout(url, 8000);
  const ts = json?.properties?.timeseries;
  if (!Array.isArray(ts) || !ts.length) throw new Error('Empty forecast series');
  const byDay = new Map();
  let peakHrMm = 0, peakHrTime = null;
  for (const row of ts) {
    const day = istDateStr(row.time);
    const h1 = row.data?.next_1_hours?.details?.precipitation_amount;
    const h6 = row.data?.next_6_hours?.details?.precipitation_amount;
    if (typeof h1 === 'number' && Number.isFinite(h1)) {
      if (h1 > peakHrMm) { peakHrMm = h1; peakHrTime = row.time; }
      byDay.set(day, (byDay.get(day) || 0) + h1);
    } else if (typeof h6 === 'number' && Number.isFinite(h6)) {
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
  const json = await fetchJsonTimeout(url, 8000);
  const list = Array.isArray(json) ? json : [json];
  return SUBVALLEY_STATIONS.map((st, idx) => {
    const item = list[idx] || list[0];
    const numHrs = (item?.hourly?.precipitation || []).filter(v => typeof v === 'number' && Number.isFinite(v));
    const peakHrMm = numHrs.length ? Math.max(...numHrs) : 0;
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

const FORECAST_TTL_MS = 3 * 60 * 60 * 1000;

async function fetchForecast() {
  try {
    const cached = JSON.parse(localStorage.getItem(FORECAST_CACHE_KEY) || 'null');
    if (cached && (Date.now() - cached.fetchedAt) < FORECAST_TTL_MS && Array.isArray(cached.stations) && cached.stations.length) {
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
  const [casc, rivers, wardsFC, interventionsData, rawAssumptions, drainCapData, obsCandData, retCandData, drainHealthData, connAuditData] = await Promise.all([
    loadJSON('cascade.json'),
    loadJSON('rivers.geojson'),
    loadJSON('wards.geojson'),
    loadJSON('interventions.json'),
    loadJSON('assumptions.json'),
    loadJSON('drain_capacity.geojson'),
    loadJSON('obstruction_candidates.geojson'),
    loadJSON('retention_candidates.geojson'),
    loadJSON('rajakaluve_health.geojson'),
    loadJSON('connectivity_audit.json'),
  ]);
  if (!casc?.nodes?.length || !rivers?.features?.length) {
    el.innerHTML = `<div class="notice">${kn ? 'ಮಳೆ ಪರೀಕ್ಷೆ ಮಾಹಿತಿ ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.' : 'Simulation data is not available right now. Check your connection and reload.'}</div>`;
    return;
  }
  const graph = buildCascadeGraph(casc);
  const ls = casc.lake_storage;
  const lostHa = ls?.lost?.area_inside_basin_ha ?? 0;
  const lostBufHa = ls?.lost?.area_with_buffer_union_ha ?? 0;
  const riverFeatById = new Map(rivers.features.map(f => [f.properties.id, f]));
  const { orderedNodes, stretchLabel } = buildStretchLabels(casc.nodes, riverFeatById, wardsFC, kn);
  const candidates = buildCandidates(casc, stretchLabel, kn);

  const reachPlace = reachId => {
    const n = graph.byId.get(Number(reachId));
    return n ? stretchLabel(n) : (kn ? 'ವೃಷಭಾವತಿ ಕಾಲುವೆ' : 'Vrishabhavati drain');
  };
  const actionVerb = type => {
    if (type === 'bottleneck_clearing') return kn ? 'ತಡೆಹಿಡಿದ ಕಾಲುವೆ ತೆರವು' : 'Clear blocked drain';
    if (type === 'lake_restoration') return kn ? 'ಕಳೆದುಹೋದ ಕೆರೆ ಪುನರುಜ್ಜೀವನ' : 'Restore lost lake';
    if (type === 'encroachment_removal') return kn ? 'ಅತಿಕ್ರಮಣ ತೆರವು' : 'Remove encroachment';
    if (type === 'retention_detention') return kn ? 'ನೀರು ಹಿಡಿದಿಡುವ ಕೆರೆ ನಿರ್ಮಾಣ' : 'Build detention pond';
    if (type === 'recharge_structure') return kn ? 'ಭೂಜಲ ಮರುಪೂರಣ ಗುಂಡಿ' : 'Build recharge trench';
    if (type === 'bioswale_strip') return kn ? 'ಬಯೋಸ್ವೇಲ್ ಪಟ್ಟಿ' : 'Install bioswale strip';
    if (type === 'drain_desilting') return kn ? 'ಕಾಲುವೆ ಹೂಳು ತೆಗೆಯುವಿಕೆ' : 'Desilt storm drain';
    if (type === 'width_restoration') return kn ? 'ಕಾಲುವೆ ಅಗಲ ಮರುಸ್ಥಾಪನೆ' : 'Restore drain width';
    if (type === 'drain_delining') return kn ? 'ಸಹಜ ಕಾಲುವೆ ತಳ ಮರುಸ್ಥಾಪನೆ' : 'Restore natural bed';
    if (type === 'buffer_restoration') return kn ? 'ಬಫರ್ ವಲಯ ಮರುಸ್ಥಾಪನೆ' : 'Restore vegetated buffer';
    if (type === 'link_reconnection') return kn ? 'ಕಡಿದ ಕಾಲುವೆ ಜೋಡಣೆ' : 'Reconnect drain link';
    if (type === 'obstruction_removal') return kn ? 'ಅಡಚಣೆ ತೆರವುಗೊಳಿಸಿ' : 'Clear crossing blockage';
    return kn ? 'ಕಾಲುವೆ ದುರಸ್ತಿ' : 'Drain repair';
  };
  const extractLakeName = rawName => {
    const cleaned = String(rawName || '')
      .replace(/\s*\(Reach\s+\d+\)\s*$/i, '')
      .replace(/^(Restore|Lake)\s+/i, '')
      .trim();
    if (!cleaned || /^nan\b/i.test(cleaned) || /drain|tributary/i.test(cleaned)) return '';
    return cleaned;
  };
  const humanPlanLabel = item => {
    const place = reachPlace(item.reach);
    if (item.type === 'lake_restoration') {
      const lake = extractLakeName(item.name);
      if (kn) return lake ? `${lake} ಕೆರೆ ಪುನರುಜ್ಜೀವನ (${place})` : `${place} ಬಳಿ ಕೆರೆ ಪುನರುಜ್ಜೀವನ`;
      return lake ? `Restore lost lake ${lake} (${place})` : `Restore lost lake near ${place}`;
    }
    if (item.type === 'encroachment_removal') {
      return kn ? `${place} ಕಾಲುವೆ ಅಂಚಿನ ಅತಿಕ್ರಮಣ ತೆರವು` : `Remove encroachment along drain near ${place}`;
    }
    return kn ? `${place} ಬಳಿ ತಡೆಹಿಡಿದ ಕಾಲುವೆ ತೆರವು` : `Clear blocked drain near ${place}`;
  };
  const activeFixes = new Set();
  let forecastRainMm = null;
  let forecastMeta = null;

  // Mutable placeholder assumptions state (every cost/duration/capacity/crew speed is an editable placeholder)
  const cloneAssumptions = () => JSON.parse(JSON.stringify(rawAssumptions || { items: [] }));
  let assumptionsState = cloneAssumptions();
  const aVal = (id, fb) => Number(assumptionsState.items?.find(x => x.id === id)?.value ?? fb);
  const encroachedReaches = new Set(
    (interventionsData?.candidates || []).filter(c => c.type === 'encroachment_removal').map(c => c.reach)
  );
  const encroachShareByReach = new Map();
  for (const n of casc.nodes) {
    const segs = interventionsData?.candidates?.find(c => c.type === 'encroachment_removal' && c.reach === n.id)?.encroached_segments || 0;
    const totSegs = Math.max(1, n.typology_segments || segs || 1);
    encroachShareByReach.set(n.id, segs > 0 ? Math.min(1, Math.max(0.35, segs / totSegs)) : 0);
  }
  const pinnedIds = new Set();
  const excludedIds = new Set();
  let lastPlan = null;
  let lastSim = null;
  let lastRanked = [];
  let planMapActive = false;
  let sweepChart = null;
  let overrideFilter = '';

  const initBudget = aVal('default_budget_lakh', 400);
  const initDeadline = aVal('default_deadline_days', 60);
  const initWorkdays = aVal('default_work_days_per_week', 6);
  const initWeather = aVal('default_weather_loss_pct', 15);
  const initPriority = aVal('default_priority_weight', 0);

  const presets = [
    { mm: 40, name: kn ? 'ಸಾಮಾನ್ಯ ಮಳೆ ದಿನ' : 'Normal monsoon day', sub: kn ? '40 ಮಿಮೀ/ದಿನ' : '40 mm/day' },
    { mm: 90, name: kn ? 'ಭಾರಿ ಮಳೆ' : 'Heavy rain', sub: kn ? '90 ಮಿಮೀ/ದಿನ' : '90 mm/day' },
    { mm: 160, name: kn ? 'ಅತಿವೃಷ್ಟಿ ಮಳೆ' : 'Extreme storm', sub: kn ? '160 ಮಿಮೀ/ದಿನ' : '160 mm/day' },
  ];

  const sensorIds = [41350008, 41350007, 41350665];
  el.innerHTML = `<h2>${kn ? 'ಮಳೆ ಬಂದರೆ ಏನಾಗುತ್ತದೆ?' : 'What if it rains?'}</h2>
    <div class="what-box">
      <b>${kn ? 'ಇಲ್ಲಿ ಏನನ್ನು ನೋಡುತ್ತಿದ್ದೀರಿ?' : 'What am I looking at?'}</b>
      <p style="margin:4px 0 0">${kn
        ? 'ಬೆಂಗಳೂರಿನಲ್ಲಿ ಭಾರಿ ಮಳೆ ಸುರಿದರೆ ಅಥವಾ ಕಾಲುವೆ ಕಟ್ಟಿಕೊಂಡರೆ ನೀರು ಎಲ್ಲಿ ತುಂಬುತ್ತದೆ ಎಂಬ ಪರೀಕ್ಷೆ. <b>ಮುಖ್ಯ ಅಂಶ:</b> ಕೆಳಗಿನ ಯೋಜನಾ ಸಲಕರಣೆ ಬಜೆಟ್ ಮತ್ತು ಸಮಯದೊಳಗೆ ಅತ್ಯುತ್ತಮ ಕಾಮಗಾರಿಗಳನ್ನು ಆಯ್ಕೆ ಮಾಡುತ್ತದೆ.'
        : 'A plain test of how much storm water drains down the valley in different rains, plus a constrained <b>Plan Generator</b> that schedules real interventions within budget, crews, lead times, and the monsoon deadline.'}</p>
    </div>
    <p style="margin:4px 0"><button type="button" id="c-glossary-btn" class="term-help" aria-expanded="false">${kn ? '❓ ಈ ಪದಗಳ ಅರ್ಥವೇನು?' : '❓ What do Raja Kaluve and million litres mean?'}</button></p>
    <div id="c-glossary" class="term-note" hidden>
      ${kn
        ? `<b>ರಾಜಕಾಲುವೆ:</b> ಬೀದಿಗಳ ಮಳೆನೀರನ್ನು ಕೆರೆಗಳು ಮತ್ತು ವೃಷಭಾವತಿ ನದಿಗೆ ಸಾಗಿಸುವ ಮುಖ್ಯ ಕಾಲುವೆಗಳು.<br>
           <b>ಮಿಲಿಯನ್ ಲೀಟರ್:</b> 1 ಮಿಲಿಯನ್ ಲೀಟರ್ ಎಂದರೆ ಸುಮಾರು 400 ಮನೆಗಳ 2,500-ಲೀಟರ್ ನೀರಿನ ಟ್ಯಾಂಕ್‌ಗಳಷ್ಟು ನೀರು.<br>
           <b>ಬೀದಿಯಲ್ಲಿ ನೀರು ನಿಲ್ಲುವ ಸಾಧ್ಯತೆ:</b> ನದಿ ಹರಿವಿನಿಂದ ಪ್ರತ್ಯೇಕವಾಗಿ, ಸ್ಥಳೀಯ ಇಳಿಜಾರು, ಕಟ್ಟಡ ಸಾಂದ್ರತೆ ಮತ್ತು ತಡೆಗಳಿಂದ ಆಗುವ ಅಂದಾಜು.`
        : `<b>Raja Kaluve:</b> Bengaluru’s main open storm drains that carry rain from neighbourhoods toward lakes and the Vrishabhavati river.<br>
           <b>Million litres:</b> 1 million litres fills about 400 typical 2,500-litre rooftop water tanks.<br>
           <b>Street waterlogging chance:</b> Local ground risk (flat slope, dense buildings, blocked drains, lost lakes) separate from river flow.`}
    </div>
    <div class="preset-grid" role="group" aria-label="${kn ? 'ಮಳೆ ಹಂತಗಳ ಆಯ್ಕೆ' : 'Rain scenario presets'}">
      ${presets.map(p => `<button type="button" class="preset-btn ${p.mm === 90 ? 'active' : ''}" data-mm="${p.mm}">${esc(p.name)}<small>${esc(p.sub)}</small></button>`).join('')}
    </div>
    <div class="row" style="align-items:center">
      <button type="button" id="c-forecast-btn" class="btn ghost">${kn ? 'ನಾಳೆಯ ಹವಾಮಾನ ಮುನ್ಸೂಚನೆ ಬಳಸಿ' : "Use tomorrow's forecast"}</button>
      <button type="button" id="c-manual-btn" class="btn ghost" hidden>${kn ? 'ಮರಳಿ ಆಯ್ಕೆಗೆ' : 'Back to rain presets'}</button>
    </div>
    <div id="c-forecast-box"></div>
    <details id="c-finetune"><summary>${kn ? 'ಮಳೆ ಪ್ರಮಾಣವನ್ನು ಸರಿಹೊಂದಿಸಿ' : 'Fine-tune rain depth'} (<span id="c-rain-val">90</span> ${kn ? 'ಮಿಮೀ/ದಿನ' : 'mm/day'})</summary><div>
      <input id="c-rain" type="range" min="40" max="200" step="10" value="90" style="width:100%" aria-label="${kn ? 'ಮಳೆ ಪ್ರಮಾಣ ಮಿಮೀಗಳಲ್ಲಿ' : 'Rainfall depth in millimetres per day'}">
    </div></details>
    <div style="margin:10px 0">
      <label for="c-block" style="font-weight:700;display:block;margin-bottom:2px">${kn ? 'ಒಂದು ಕಾಲುವೆ ಕಟ್ಟಿಕೊಂಡರೆ ಏನಾಗುತ್ತದೆ:' : 'What if a drain is blocked at…'}</label>
      <div class="muted" style="font-size:.82rem;margin-bottom:4px">${kn ? 'ಮೇಲ್ಭಾಗದಿಂದ ಕೆಳಭಾಗದ ಹರಿವಿನ ಕ್ರಮದಲ್ಲಿ ಪಟ್ಟಿ ಮಾಡಲಾಗಿದೆ' : 'Listed from upstream to downstream (smaller drains first → valley outlet)'}</div>
      <select id="c-block" style="width:100%;min-height:44px;padding:8px 10px;border-radius:8px;border:1.5px solid var(--ink);background:var(--card);color:var(--ink)">
        <option value="">${kn ? 'ಯಾವುದೇ ತಡೆ ಇಲ್ಲ (ಮುಕ್ತ ಹರಿವು)' : 'Nothing blocked (open drain)'}</option>
        ${orderedNodes.map(n => `<option value="${n.id}">${esc(stretchLabel(n))}</option>`).join('')}
      </select>
    </div>

    <section id="c-plan-panel" class="plan-card" aria-label="${kn ? 'ನಿರ್ಬಂಧಿತ ಯೋಜನೆ ತಯಾರಕ' : 'Constrained Plan Generator'}">
      <div class="ch-card-head">
        <h3 style="margin:0">${kn ? 'ಕೆಲಸಗಳ ಯೋಜನೆ (Plan Generator)' : 'Plan Generator'}</h3>
      </div>
      <p class="muted" style="margin:4px 0">${kn ? 'ನಿಮ್ಮ ಬಜೆಟ್, ತಂಡಗಳು ಮತ್ತು ಸಮಯದೊಳಗೆ ನೀರು ತುಂಬುವುದನ್ನು ತಡೆಯಲು ಅತ್ಯುತ್ತಮ ಕೆಲಸಗಳನ್ನು ಆಯ್ಕೆ ಮಾಡುತ್ತದೆ.' : 'Picks &amp; schedules lake restoration, blocked-drain clearing, and encroachment removal to reduce flooding within your limits.'}</p>
      <p class="muted plan-example-note" style="margin:4px 0 8px">${kn ? 'ಇಲ್ಲಿನ ವೆಚ್ಚ ಮತ್ತು ತಂಡಗಳ ಸಂಖ್ಯೆಗಳು ಉದಾಹರಣೆ ಮೌಲ್ಯಗಳಾಗಿವೆ. ನಿಮ್ಮ ಮಾಹಿತಿಗೆ ತಕ್ಕಂತೆ ಬದಲಾಯಿಸಿ.' : 'These cost and crew numbers are example values. Change them to your own.'}</p>
      <div class="plan-grid">
        <label title="example value"><span>${kn ? 'ಬಜೆಟ್ (ಲಕ್ಷ ರೂ.)' : 'Budget (Rs lakh)'}</span><input id="p-budget" title="example value" type="number" min="0" max="5000" step="10" value="${initBudget}"></label>
        <label title="example value"><span>${kn ? 'ಗಡುವು (ದಿನಗಳು)' : 'Deadline (days)'}</span><input id="p-deadline" title="example value" type="number" min="5" max="365" step="5" value="${initDeadline}"></label>
        <label title="example value"><span>${kn ? 'ವಾರದಲ್ಲಿ ಕೆಲಸದ ದಿನಗಳು' : 'Working days/week'}</span><input id="p-workdays" title="example value" type="number" min="1" max="7" step="1" value="${initWorkdays}"></label>
        <label title="example value"><span>${kn ? 'ಮಳೆ/ಅಡ್ಡಿ ನಷ್ಟ (%)' : 'Weather / access loss (%)'}</span><input id="p-weather" title="example value" type="number" min="0" max="80" step="5" value="${initWeather}"></label>
        <label title="example value"><span>${kn ? 'ಹೂಳು ತೆಗೆಯುವ ತಂಡಗಳು' : 'Desilting crews'}</span><input id="p-crew-desilting_crew" title="example value" type="number" min="0" max="20" step="1" value="${aVal('default_crews_desilting', 2)}"></label>
        <label title="example value"><span>${kn ? 'ಸಿವಿಲ್ ತಂಡಗಳು' : 'Civil crews'}</span><input id="p-crew-civil_crew" title="example value" type="number" min="0" max="20" step="1" value="${aVal('default_crews_civil', 2)}"></label>
        <label title="example value"><span>${kn ? 'ತಪಾಸಣಾ ತಂಡಗಳು' : 'Enforcement teams'}</span><input id="p-crew-enforcement_team" title="example value" type="number" min="0" max="20" step="1" value="${aVal('default_crews_enforcement', 2)}"></label>
        <label title="example value"><span>${kn ? 'ಕೆರೆ ಗುತ್ತಿಗೆದಾರರು' : 'Lake contractors'}</span><input id="p-crew-lake_contractor" title="example value" type="number" min="0" max="20" step="1" value="${aVal('default_crews_lake', 2)}"></label>
        <label title="example value"><span>${kn ? 'ತಗ್ಗು ಪ್ರದೇಶ ಆದ್ಯತೆ' : 'Flood-spot priority weight'}</span><input id="p-priority" type="number" min="0" max="10" step="0.5" value="${initPriority}"></label>
        <label style="justify-content:flex-end"><span>${kn ? 'ಮೇಲ್/ಕೆಳ ಕಣಿವೆ ಸಮತೋಲನ' : 'Upper/lower valley balance'}</span><span style="display:flex;align-items:center;gap:6px"><input id="p-spread" type="checkbox" style="width:auto"> ${kn ? 'ಎಲ್ಲಾ ಭಾಗಗಳಿಗೆ ಹಂಚಿ' : 'Spread across valley'}</span></label>
        <label title="example value" style="grid-column:1/-1"><span>${kn ? 'ಒಳಚರಂಡಿ ನೀರಿನ ಪಾಲು:' : 'Sewage share of drain capacity:'} <b id="c-sewage-val">${Math.round(aVal('sewage_share_pct', 0))}</b>%</span><input id="c-sewage" type="range" min="0" max="40" step="5" value="${Math.round(aVal('sewage_share_pct', 0))}"></label>
        <label title="example value" style="grid-column:1/-1"><span>${kn ? 'ರಾಜಕಾಲುವೆ ಮಾದರಿ:' : 'Treat rajakaluve as'}</span>
          <select id="c-corridor-mode">
            <option value="corridor" selected>Corridor (natural vegetated channel, n = 0.035)</option>
            <option value="pipe">Pipe (concrete-lined culvert/channel, n = 0.015)</option>
          </select>
        </label>
        <label title="example value" style="grid-column:1/-1;flex-direction:row;align-items:center;gap:8px"><input id="c-obs-toggle" type="checkbox" ${loadObsQueueState().applyToModel ? 'checked' : ''} style="width:auto"> <span>Apply confirmed field obstructions as capacity penalty (<b id="c-obs-count">0</b> confirmed)</span></label>
        <label title="example value" style="grid-column:1/-1;flex-direction:row;align-items:center;gap:8px"><input id="c-ret-include" type="checkbox" checked style="width:auto"> <span>Include Retention &amp; Recharge candidate sites in Plan Generator</span></label>
        <label title="example value" style="grid-column:1/-1;flex-direction:row;align-items:center;gap:8px"><input id="c-drain-iv-include" type="checkbox" checked style="width:auto"> <span>Include drain-level interventions (desilt, widen, de-line, buffer, reconnect, obstruction)</span></label>
      </div>
      <div class="row no-print" style="flex-wrap:wrap;gap:6px;margin:8px 0">
        <button id="p-run-btn" type="button" class="btn">${kn ? 'ಯೋಜನೆ ತಯಾರಿಸಿ / ನವೀಕರಿಸಿ' : 'Generate / Update Plan'}</button>
        <button id="p-ai-btn" type="button" class="btn">${kn ? 'AI ಸಲಹೆ' : 'AI advice'}</button>
        <button id="p-map-toggle" type="button" class="btn ghost" aria-pressed="false" title="${kn ? 'ಮೂಲ ಸ್ಥಿತಿ ಮತ್ತು ಯೋಜನೆಯ ನಂತರದ ನಕ್ಷೆ ಬದಲಿಸಿ' : 'Switch map lines between baseline and after this plan'}">${kn ? 'ನಕ್ಷೆ: ಮೂಲ ಸ್ಥಿತಿ' : 'Map: Baseline'}</button>
        <button id="p-csv-btn" type="button" class="btn ghost">${kn ? 'CSV ಉಳಿಸಿ' : 'Download CSV'}</button>
        <button id="p-print-btn" type="button" class="btn ghost">${kn ? 'ಪ್ರಿಂಟ್ ಮಾಡಿ' : 'Print plan'}</button>
      </div>
      <div id="p-ai-box" class="ai-box" aria-live="polite"></div>
      <details id="p-overrides-box" class="no-print"><summary>${kn ? 'ನಿರ್ದಿಷ್ಟ ಕೆಲಸಗಳನ್ನು ಸೇರಿಸಿ ಅಥವಾ ಕೈಬಿಡಿ' : 'Pin or skip specific jobs'} (<span id="p-ovr-count">0</span> ${kn ? 'ಆಯ್ಕೆ' : 'selected'})</summary>
        <div id="p-overrides-body"></div>
      </details>
      <details id="p-assumptions-box" class="no-print"><summary>${kn ? 'ಉದಾಹರಣೆ ದರಗಳು ಮತ್ತು ವೇಗ ಬದಲಿಸಿ' : 'Edit example rates, speeds &amp; capacities'} (<span id="p-assump-count">${(assumptionsState.items || []).length}</span>)</summary>
        <div id="p-assumptions-body"></div>
      </details>
      <div id="p-results" aria-live="polite"></div>
    </section>

    <div id="c-out"></div>
    <div class="notice" style="padding:10px 12px">
      <b id="c-lake-kpi">${kn ? 'ಕಳೆದುಹೋದ ಕೆರೆಗಳು ನೀರು ಹಿಡಿದಿಟ್ಟುಕೊಳ್ಳಬಹುದಿತ್ತು.' : 'Lost lakes could have held about – billion litres.'}</b>
      <div class="muted" id="c-lake-sub"></div>
      <label class="lrow" style="margin-top:6px" title="example value">${kn ? 'ಕೆರೆ ಆಳ (ಅಂದಾಜು):' : 'If restored lake depth was:'} <b id="c-depth-val">1.0</b> ${kn ? 'ಮೀ' : 'm'}
        <input id="c-depth" type="range" min="0.5" max="2.0" step="0.1" value="1.0" title="example value" aria-label="${kn ? 'ಕೆರೆ ಆಳ ಮೀಟರ್‌ಗಳಲ್ಲಿ' : 'Assumed lake depth in metres'}">
      </label>
    </div>
    <details id="c-sensors-details" style="margin-top:10px"><summary>${kn ? 'ಸಂಶೋಧಕರಿಗೆ: ಲೆಕ್ಕಾಚಾರದ ವಿಧಾನ ಮತ್ತು ಸೆನ್ಸರ್ ಪರೀಕ್ಷೆ' : 'For researchers: how we calculated this &amp; sensor alerts'}</summary>
      <div>
        <p class="muted" style="margin-top:0"><b>${kn ? 'ಕಾಲುವೆ ತಡೆ ಎಚ್ಚರಿಕೆ ಪರೀಕ್ಷೆ:' : 'Blocked-drain station alerts:'}</b> ${kn ? 'ಮುಖ್ಯ ನದಿಯ 3 ಕೇಂದ್ರಗಳಲ್ಲಿ 80% ತಡೆ ಉಂಟಾದರೆ ಏನಾಗುತ್ತದೆ ನೋಡಿ:' : 'Simulate an 80% blocked drain alert along the main river:'}</p>
        <div class="row" style="gap:6px;margin:4px 0 10px" id="c-sensors">
          ${sensorIds.map(sid => {
            const sn = graph.byId.get(sid);
            return `<button type="button" class="btn ghost sensor-btn" data-reach="${sid}" style="font-size:.82rem">${esc(stretchLabel(sn))} &gt;80%</button>`;
          }).join('')}
          <button type="button" class="btn ghost sensor-btn" data-reach="" style="font-size:.82rem">${kn ? 'ಎಚ್ಚರಿಕೆ ತೆರವು' : 'Clear alert'}</button>
        </div>
        <p class="muted"><b>SCS Curve Number (SCS-CN) runoff method:</b> Assumes Hydrologic Soil Group C and normal Antecedent Moisture Condition II from 10 m ESA WorldCover land cover (outer reaches outside <code>tif1.tif</code> use CN = ${casc.assumptions?.outside_wc_cn ?? 82}).</p>
        <ul class="muted" style="padding-left:18px;margin:6px 0">
          <li><b>Restore lost lake (placeholder):</b> adds storage = <code>lost_lake_ha × 10,000 × depth_m</code> m³ at that stretch (capped at max retention fraction of stretch inflow).</li>
          <li><b>Clear blocked spot (placeholder):</b> relieves high-severity audit bottleneck penalty on that river stretch capacity.</li>
          <li><b>Remove encroachment (placeholder):</b> clears encroached drain edge penalty (<code>t4</code>/<code>t8</code>) and unlocks dependent structural repairs.</li>
          <li><b>Desilt channel:</b> cuts volume-stage conveyance stress in single-fix exploration.</li>
          <li><b>Chance of water collecting on streets:</b> separate 0–99 local index from Copernicus slope, built-up %, bottlenecks/km², lost lakes, drain edge density, and known flood spots (zero upstream routing).</li>
        </ul>
        <div class="tbl-wrap"><table><thead><tr><th>Land cover</th><th>CN</th><th>Why</th></tr></thead><tbody>
          ${(casc.cn_table || []).map(r => `<tr><td>${esc(r.class)}</td><td><b>${r.cn}</b></td><td><small class="muted">${esc(r.rationale)}</small></td></tr>`).join('')}
        </tbody></table></div>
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

  const paintMapFromSim = sim => {
    if (map.getSource('cascade-net')) {
      map.getSource('cascade-net').setData({
        type: 'FeatureCollection',
        features: rivers.features.map(f => ({
          ...f,
          properties: { ...f.properties, score: sim.scores.get(f.properties.id) ?? 0, risk_color: tierInfo(sim.scores.get(f.properties.id) ?? 0).col },
        })),
      });
    }
  };

  const renderAssumptionsEditor = () => {
    const box = el.querySelector('#p-assumptions-body');
    const items = assumptionsState.items || [];
    el.querySelector('#p-assump-count').textContent = items.length;
    box.innerHTML = `
      <p class="muted" style="margin:0 0 6px">${kn ? 'ಈ ವೆಚ್ಚ ಮತ್ತು ಸಮಯದ ಅಂಕಿಗಳು ಉದಾಹರಣೆ ಮೌಲ್ಯಗಳಾಗಿವೆ.' : 'Example planning assumptions (change any value to test your own numbers).'} <button id="p-assump-reset" type="button" class="btn ghost" style="padding:2px 8px;font-size:11px;margin-left:6px">${kn ? 'ಮೂಲಕ್ಕೆ ಮರಳಿಸಿ' : 'Reset defaults'}</button></p>
      <div style="max-height:240px;overflow:auto">
        <table><thead><tr><th>${kn ? 'ಅಂದಾಜು ಅಂಶ' : 'Example assumption'}</th><th>${kn ? 'ಮೌಲ್ಯ' : 'Value'}</th><th>${kn ? 'ಘಟಕ' : 'Unit'}</th></tr></thead><tbody>
          ${items.map(it => `<tr>
            <td><small title="example value">${esc(it.name)}</small></td>
            <td><input type="number" step="any" data-assump-id="${esc(it.id)}" value="${it.value}" title="example value" style="width:70px;padding:2px 4px;font:inherit;border:1px solid var(--line);border-radius:4px"></td>
            <td><small class="muted">${esc(it.unit)}</small></td>
          </tr>`).join('')}
        </tbody></table>
      </div>`;
    box.querySelector('#p-assump-reset').onclick = () => {
      assumptionsState = cloneAssumptions();
      renderAssumptionsEditor();
      runPlan({ activateMap: true });
    };
    box.querySelectorAll('input[data-assump-id]').forEach(inp => {
      inp.onchange = () => {
        const target = assumptionsState.items.find(x => x.id === inp.dataset.assumpId);
        const v = Number(inp.value);
        if (target && Number.isFinite(v)) target.value = v;
        runPlan({ activateMap: true });
      };
    });
  };

  const renderOverridesEditor = () => {
    const body = el.querySelector('#p-overrides-body');
    const includeRet = Boolean(el.querySelector('#c-ret-include')?.checked);
    const includeDrainIv = Boolean(el.querySelector('#c-drain-iv-include')?.checked);
    const drainBundle = includeDrainIv ? { capacityFC: drainCapData, healthFC: drainHealthData, connectivityJson: connAuditData, obstructionFC: obsCandData } : null;
    const allCat = buildInterventionCatalogue(interventionsData, assumptionsState, includeRet ? retCandData : null, { maxRetentionSites: 120, drainBundle, maxPerDrainType: 15 });
    el.querySelector('#p-ovr-count').textContent = pinnedIds.size + excludedIds.size;
    const q = overrideFilter.trim().toLowerCase();
    const list = allCat
      .filter(c => {
        if (!q) return true;
        const lbl = humanPlanLabel(c).toLowerCase();
        return lbl.includes(q) || c.name.toLowerCase().includes(q) || String(c.reach).includes(q) || actionVerb(c.type).toLowerCase().includes(q);
      })
      .slice(0, 25);
    body.innerHTML = `
      <div class="row" style="gap:6px;margin:0 0 6px">
        <input id="p-ovr-search" type="text" placeholder="${kn ? 'ಪ್ರದೇಶ, ಕೆರೆ ಅಥವಾ ಕಾಲುವೆ ಹುಡುಕಿ…' : 'Search neighbourhood, lake or drain…'}" value="${esc(overrideFilter)}" style="flex:1;padding:6px 8px;border:1px solid var(--line);border-radius:6px;font:inherit">
        <button id="p-ovr-clear" type="button" class="btn ghost" style="padding:4px 8px;font-size:12px">${kn ? 'ತೆರವು' : 'Clear all'}</button>
      </div>
      <div style="max-height:180px;overflow:auto">
        <table><thead><tr><th>${kn ? 'ಕೆಲಸ' : 'Job'}</th><th>${kn ? 'ವೆಚ್ಚ' : 'Cost'}</th><th>${kn ? 'ಆಯ್ಕೆ' : 'Override'}</th></tr></thead><tbody>
          ${list.map(c => {
            const isPin = pinnedIds.has(c.id);
            const isEx = excludedIds.has(c.id);
            return `<tr>
              <td><small>${esc(humanPlanLabel(c))}</small> <small class="muted">(${esc(actionVerb(c.type))})</small></td>
              <td>₹${fmt(c.cost, 1)}L</td>
              <td style="white-space:nowrap">
                <button type="button" class="btn ghost p-pin-btn ${isPin ? 'active' : ''}" data-cid="${esc(c.id)}" style="padding:2px 6px;font-size:11px">${isPin ? (kn ? 'ಸೇರಿಸಿದೆ' : 'Pinned') : (kn ? 'ಸೇರಿಸಿ' : 'Pin')}</button>
                <button type="button" class="btn ghost p-ex-btn ${isEx ? 'active' : ''}" data-cid="${esc(c.id)}" style="padding:2px 6px;font-size:11px">${isEx ? (kn ? 'ಬಿಟ್ಟಿದೆ' : 'Skipped') : (kn ? 'ಬಿಡಿ' : 'Skip')}</button>
              </td>
            </tr>`;
          }).join('')}
        </tbody></table>
      </div>`;
    const searchInp = body.querySelector('#p-ovr-search');
    searchInp.oninput = () => { overrideFilter = searchInp.value; renderOverridesEditor(); el.querySelector('#p-ovr-search')?.focus(); };
    body.querySelector('#p-ovr-clear').onclick = () => { pinnedIds.clear(); excludedIds.clear(); renderOverridesEditor(); runPlan({ activateMap: true }); };
    body.querySelectorAll('.p-pin-btn').forEach(btn => {
      btn.onclick = () => {
        const cid = btn.dataset.cid;
        if (pinnedIds.has(cid)) pinnedIds.delete(cid);
        else { pinnedIds.add(cid); excludedIds.delete(cid); }
        renderOverridesEditor();
        runPlan({ activateMap: true });
      };
    });
    body.querySelectorAll('.p-ex-btn').forEach(btn => {
      btn.onclick = () => {
        const cid = btn.dataset.cid;
        if (excludedIds.has(cid)) excludedIds.delete(cid);
        else { excludedIds.add(cid); pinnedIds.delete(cid); }
        renderOverridesEditor();
        runPlan({ activateMap: true });
      };
    });
  };

  const readConstraints = () => {
    const sliderRain = +el.querySelector('#c-rain').value;
    const rainMm = forecastRainMm != null ? forecastRainMm : sliderRain;
    const depthM = +el.querySelector('#c-depth').value;
    const blockId = +el.querySelector('#c-block').value || null;
    return {
      rainMm,
      depthM,
      blockId,
      budgetLakh: Math.max(0, +el.querySelector('#p-budget').value || 0),
      deadlineDays: Math.max(1, +el.querySelector('#p-deadline').value || 1),
      workDaysPerWeek: Math.min(7, Math.max(1, +el.querySelector('#p-workdays').value || 6)),
      weatherLossPct: Math.min(80, Math.max(0, +el.querySelector('#p-weather').value || 0)),
      priorityWeight: Math.max(0, +el.querySelector('#p-priority').value || 0),
      sewageSharePct: Math.max(0, Math.min(40, +el.querySelector('#c-sewage').value || 0)),
      drainCapacityData: drainCapData || null,
      corridorMode: el.querySelector('#c-corridor-mode')?.value || 'corridor',
      confirmedObstructionsByReach: confirmedObstructionsByReach(obsCandData, {
        ...loadObsQueueState(),
        applyToModel: Boolean(el.querySelector('#c-obs-toggle')?.checked),
      }),
      subbasinSpread: el.querySelector('#p-spread').checked,
      crews: Object.fromEntries(CREW_TYPES.map(ct => [ct, Math.max(0, +el.querySelector(`#p-crew-${ct}`).value || 0)])),
      pinnedIds,
      excludedIds,
    };
  };

  const renderPlanResults = (plan, baselines, sweep) => {
    const out = el.querySelector('#p-results');
    const toggleBtn = el.querySelector('#p-map-toggle');
    toggleBtn.textContent = planMapActive ? (kn ? 'ನಕ್ಷೆ: ಯೋಜನೆಯ ನಂತರ' : 'Map: After Plan') : (kn ? 'ನಕ್ಷೆ: ಮೂಲ ಸ್ಥಿತಿ' : 'Map: Baseline');
    toggleBtn.classList.toggle('active', planMapActive);
    toggleBtn.setAttribute('aria-pressed', String(planMapActive));

    const optML = plan.overflowAvoidedML;
    const baseML = plan.baselineOverflowML;
    const pctCut = baseML > 0 ? Math.round((100 * optML) / baseML) : 0;
    const totalCrews = Object.values(plan.constraints.crews || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const pctVsBot = baselines.bottlenecksFirstAvoidedML > 0
      ? Math.round(100 * (optML - baselines.bottlenecksFirstAvoidedML) / baselines.bottlenecksFirstAvoidedML)
      : null;
    const pctVsRand = baselines.randomMeanAvoidedML > 0
      ? Math.round(100 * (optML - baselines.randomMeanAvoidedML) / baselines.randomMeanAvoidedML)
      : null;

    if (!plan.actions.length) {
      const emptyMsg = plan.constraints.rainMm && baseML <= 0.01
        ? (kn ? `${plan.constraints.rainMm} ಮಿಮೀ ಮಳೆಯಲ್ಲಿ ಕಾಲುವೆ ತುಂಬಿ ಹರಿಯುವುದಿಲ್ಲ.` : `At ${plan.constraints.rainMm} mm/day there is no channel overflow in the model, so no extra works are needed.`)
        : (kn ? 'ಈ ಮಿತಿಗಳಿಗೆ ಯಾವುದೇ ಯೋಜನೆ ಹೊಂದಿಕೆಯಾಗುವುದಿಲ್ಲ. ಹೆಚ್ಚಿನ ಬಜೆಟ್ ಅಥವಾ ದಿನಗಳನ್ನು ಪ್ರಯತ್ನಿಸಿ.' : 'No plan fits these limits. Try a bigger budget or more days.');
      out.innerHTML = `<div class="stopcard" id="p-plain-summary" style="min-height:0">
        <b>${esc(emptyMsg)}</b>
        ${plan.bindingConstraint?.message ? `<p class="muted" style="margin:6px 0 0">${esc(plan.bindingConstraint.message)}</p>` : ''}
      </div>`;
      return;
    }

    const top3Text = plan.actions.slice(0, 3).map((a, i) => `${i + 1}) ${humanPlanLabel(a)}`).join(' · ');
    const whyPctSentence = kn
      ? (pctCut < 15
        ? `ಈ ಬಜೆಟ್ ತುರ್ತು ತಡೆಗಳನ್ನು ಮಾತ್ರ ತೆರವುಗೊಳಿಸುತ್ತದೆ (${plan.actions.length} ಕೆಲಸಗಳು); ಭಾರಿ ಮಳೆಯ ನೀರನ್ನು ಇನ್ನಷ್ಟು ತಗ್ಗಿಸಲು ಕೆರೆಗಳ ಪುನರುಜ್ಜೀವನ ಮತ್ತು ದೊಡ್ಡ ಬಜೆಟ್ ಅಗತ್ಯ.`
        : `ಈ ಕೆಲಸಗಳು ${plan.schedule.makespanDays} ದಿನಗಳಲ್ಲಿ ಸುಮಾರು ${pctCut}% ಹೆಚ್ಚುವರಿ ನೀರನ್ನು ತಡೆಯುತ್ತವೆ.`)
      : (pctCut < 15
        ? `This budget handles ${plan.actions.length} priority jobs (${fmt(optML, 0)} ML) out of ${fmt(baseML, 0)} ML total valley overflow; cutting a larger share takes lost-lake storage or downstream widening.`
        : `These ${plan.actions.length} jobs cut about ${pctCut}% of overflow within ${plan.schedule.makespanDays} days, leaving ${fmt(plan.afterOverflowML, 0)} ML where extra lake capacity is still needed.`);

    const plainHeadline = kn
      ? `₹${fmt(plan.totalCostLakh, 0)} ಲಕ್ಷ (ಬಜೆಟ್ ₹${fmt(plan.constraints.budgetLakh, 0)} ಲಕ್ಷದಲ್ಲಿ) ಮತ್ತು ${totalCrews} ತಂಡಗಳೊಂದಿಗೆ ${plan.schedule.makespanDays} ದಿನಗಳಲ್ಲಿ <b>${plan.actions.length} ಕೆಲಸಗಳನ್ನು</b> ಮಾಡಬಹುದು. ಇದರಿಂದ ಮಳೆನೀರು ತುಂಬುವುದು <b>${pctCut}% ಕಡಿಮೆಯಾಗುತ್ತದೆ</b> (${fmt(optML, 0)} ML ಉಳಿತಾಯ). ಮುಖ್ಯ ಲಾಭ ಬರುವುದು: ${esc(top3Text)}.`
      : `With ₹${fmt(plan.totalCostLakh, 0)} lakh (of ₹${fmt(plan.constraints.budgetLakh, 0)} lakh) and ${totalCrews} crews, you can complete <b>${plan.actions.length} jobs in ${plan.schedule.makespanDays} days</b>. That would reduce overflow by <b>${pctCut}%</b> (${fmt(optML, 0)} ML, from ${fmt(baseML, 0)} to ${fmt(plan.afterOverflowML, 0)} ML). The biggest gains come from: ${esc(top3Text)}.`;

    const warnItems = plan.downstreamWarnings.slice(0, 3);
    const warnHtml = warnItems.length
      ? `<div class="notice plan-headsup">
          <b>${kn ? 'ಗಮನಿಸಿ (ಮುನ್ನೆಚ್ಚರಿಕೆ):' : 'Heads-up:'}</b>
          <ul style="margin:4px 0 0;padding-left:18px">${warnItems.map(w => {
            const targetPlace = reachPlace(w.reach);
            return kn
              ? `<li>ಮೇಲ್ಭಾಗದ ತಡೆ ತೆರವುಗೊಳಿಸಿದರೆ <b>${esc(targetPlace)}</b> ಕಡೆಗೆ +${fmt(w.increaseML, 1)} ML ನೀರು ಹೆಚ್ಚು ಬರಬಹುದು — ಅಲ್ಲಿಯೂ ಕಾಲುವೆ ಅಗಲಗೊಳಿಸುವುದನ್ನು ಪರಿಗಣಿಸಿ.</li>`
              : `<li>Clearing upstream spots first may send more water to <b>${esc(targetPlace)}</b> (+${fmt(w.increaseML, 1)} ML). Consider widening <b>${esc(targetPlace)}</b> too.</li>`;
          }).join('')}</ul>
        </div>`
      : '';

    const pinWarnHtml = plan.warnings?.length
      ? `<div class="notice">${plan.warnings.map(w => esc(w)).join('<br>')}</div>`
      : '';

    const crewUtilHtml = CREW_TYPES.map(ct => {
      const u = plan.crewUtilisation[ct];
      return `<div class="crew-util">
        <div style="display:flex;justify-content:space-between"><span><b>${esc(u.label)}</b> (${u.crews})</span><span>${fmt(u.busyCrewDays, 1)} / ${fmt(u.availableCrewDays, 1)} ${kn ? 'ತಂಡ-ದಿನಗಳು' : 'crew-days'} (${u.utilisationPct}%)</span></div>
        <div class="crew-bar"><i style="width:${u.utilisationPct}%"></i></div>
      </div>`;
    }).join('');

    const deadD = Math.max(1, plan.constraints.deadlineDays);
    const schedRowsHtml = plan.actions.slice(0, 14).map(a => {
      const leftPct = Math.min(100, (100 * a.start_day) / deadD);
      const widthPct = Math.max(4, Math.min(100 - leftPct, (100 * (a.end_day - a.start_day)) / deadD));
      return `<div class="gantt-row">
        <span class="gantt-lbl" title="${esc(humanPlanLabel(a))}">#${a.rank} ${esc(a.crew)}</span>
        <div class="gantt-track"><div class="gantt-seg" style="left:${leftPct}%;width:${widthPct}%">D${a.start_day}–${a.end_day}</div></div>
      </div>`;
    }).join('');

    const renderActionRow = (a, cls) => `<tr class="click ${cls}" data-lat="${a.lat}" data-lon="${a.lon}">
      <td><b>${a.rank}</b></td>
      <td>${esc(humanPlanLabel(a))}<br><small class="muted">${esc(actionVerb(a.type))}${a.downstream_increase_ML > 0 ? ` · ${kn ? 'ಕೆಳಗೆ' : 'shifts'} +${fmt(a.downstream_increase_ML, 1)} ML` : ''}</small></td>
      <td><small>${esc(a.crew)}</small></td>
      <td><small>${kn ? 'ದಿನ' : 'Day'} ${a.start_day}–${a.end_day}</small></td>
      <td>₹${fmt(a.cost, 1)}L</td>
      <td class="ok">−${fmt(a.overflow_avoided_ML, 1)} ML</td>
      <td class="no-print"><button type="button" class="btn ghost p-excl-action" data-cid="${esc(a.id)}" style="padding:2px 8px;min-height:36px;font-size:12px" title="${kn ? 'ಈ ಕೆಲಸ ಬಿಟ್ಟು ಮತ್ತೆ ಯೋಜಿಸಿ' : 'Skip job & replan'}">×</button></td>
    </tr>`;

    out.innerHTML = `
      <div class="stopcard" id="p-plain-summary" style="min-height:0">
        <p style="margin:0 0 6px;font-size:.98rem">${plainHeadline}</p>
        <p class="muted" style="margin:0">${esc(whyPctSentence)}</p>
      </div>
      <div class="kpis">
        <div class="kpi"><b>${fmt(optML, 1)} ML (${pctCut}%)</b><span>${kn ? 'ನೀರು ತುಂಬುವಿಕೆ ತಡೆದಿದ್ದು' : `overflow cut (${fmt(baseML, 0)} → ${fmt(plan.afterOverflowML, 0)} ML)`}</span></div>
        <div class="kpi"><b>₹${fmt(plan.totalCostLakh, 1)} / ₹${fmt(plan.constraints.budgetLakh, 0)} L</b><span>${plan.actions.length} ${kn ? 'ಕೆಲಸಗಳು' : 'jobs'} · ${plan.schedule.makespanDays} ${kn ? 'ದಿನ' : 'days'}</span></div>
      </div>
      ${plan.bindingConstraint?.message ? `<div class="notice"><b>${kn ? 'ಮಿತಿ:' : 'Why the plan stops here:'}</b> ${esc(plan.bindingConstraint.message)}</div>` : ''}
      ${warnHtml}
      ${pinWarnHtml}
      <h4>${kn ? `ಪ್ರಮುಖ ${Math.min(5, plan.actions.length)} ಕೆಲಸಗಳು (ಒಟ್ಟು ${plan.actions.length})` : `Top ${Math.min(5, plan.actions.length)} priority jobs (of ${plan.actions.length})`}</h4>
      <div id="p-avoided-share" class="muted" style="margin:0 0 6px"><b>${kn ? 'ನೀರು ತುಂಬುವಿಕೆ ತಡೆಯ ಪಾಲು:' : 'Overflow avoided share:'}</b> Lakes <b>${plan.avoidedShare?.lakesPct ?? 0}%</b> (${fmt(plan.avoidedShare?.lakesML ?? 0, 1)} ML) · Drains <b>${plan.avoidedShare?.drainsPct ?? 0}%</b> (${fmt(plan.avoidedShare?.drainsML ?? 0, 1)} ML) · Retention sites <b>${plan.avoidedShare?.retentionPct ?? 0}%</b> (${fmt(plan.avoidedShare?.retentionML ?? 0, 1)} ML)</div>
      <div style="overflow-x:auto">
        <table><thead><tr><th>#</th><th>${kn ? 'ಕೆಲಸ' : 'Job'}</th><th>${kn ? 'ತಂಡ' : 'Crew'}</th><th>${kn ? 'ಅವಧಿ' : 'Days'}</th><th>${kn ? 'ವೆಚ್ಚ' : 'Cost'}</th><th>${kn ? 'ಉಳಿತಾಯ' : 'Water saved'}</th><th class="no-print">${kn ? 'ಬಿಡಿ' : 'Skip'}</th></tr></thead><tbody>
          ${plan.actions.slice(0, 5).map(a => renderActionRow(a, 'p-action-row p-top-job')).join('')}
        </tbody></table>
      </div>
      <details id="p-full-details" style="margin-top:8px">
        <summary>${kn ? `ಪೂರ್ಣ ವೇಳಾಪಟ್ಟಿ, ತಂಡಗಳ ಬಳಕೆ ಮತ್ತು ಬಜೆಟ್ ಚಾರ್ಟ್ ನೋಡಿ (${plan.actions.length} ಕೆಲಸಗಳು)` : `See the full schedule (${plan.actions.length} jobs, crew use &amp; budget sweep)`}</summary>
        <div>
          <div class="stopcard" style="min-height:0;padding:8px 10px;margin:8px 0">
            <b>Plan vs simple baselines:</b> Optimiser avoids <b>${fmt(optML, 1)} ML</b> vs
            "Most bottlenecks first" (<b>${fmt(baselines.bottlenecksFirstAvoidedML, 1)} ML</b>${pctVsBot != null ? `, <b>${pctVsBot >= 0 ? '+' : ''}${pctVsBot}%</b>` : ''}) and
            avg of ${baselines.randomRuns} random feasible plans (seed ${baselines.seed}: <b>${fmt(baselines.randomMeanAvoidedML, 1)} ML</b>${pctVsRand != null ? `, <b>${pctVsRand >= 0 ? '+' : ''}${pctVsRand}%</b>` : ''}).
          </div>
          <div style="max-height:240px;overflow:auto">
            <table><thead><tr><th>#</th><th>${kn ? 'ಕೆಲಸ' : 'Job'}</th><th>${kn ? 'ತಂಡ' : 'Crew'}</th><th>${kn ? 'ಅವಧಿ' : 'Days'}</th><th>${kn ? 'ವೆಚ್ಚ' : 'Cost'}</th><th>${kn ? 'ಉಳಿತಾಯ' : 'Saved'}</th><th class="no-print">${kn ? 'ಬಿಡಿ' : 'Skip'}</th></tr></thead><tbody>
              ${plan.actions.map(a => renderActionRow(a, 'p-full-row')).join('')}
            </tbody></table>
          </div>
          <h4>Crew Utilisation &amp; Schedule (0–${deadD} days)</h4>
          ${crewUtilHtml}
          ${schedRowsHtml ? `<div style="margin:6px 0">${schedRowsHtml}${plan.actions.length > 14 ? `<small class="muted">Showing first 14 of ${plan.actions.length} scheduled jobs</small>` : ''}</div>` : ''}
          <h4>Budget Sweep (0 to ₹${fmt(plan.constraints.budgetLakh * 2, 0)} lakh)</h4>
          <div class="chartbox" style="height:170px"><canvas id="p-sweep-chart"></canvas></div>
        </div>
      </details>
      <details id="p-tech-details" class="tech-details" style="margin-top:6px">
        <summary>${kn ? 'ತಾಂತ್ರಿಕ ವಿವರಗಳು (Reach ID ಮತ್ತು ಕೋಡ್‌ಗಳು)' : 'Technical details (reach IDs, intervention codes &amp; schedule math)'}</summary>
        <div class="muted" style="padding-top:6px">
          ${plan.bindingConstraint?.technicalDetail ? `<p style="margin:0 0 6px">${esc(plan.bindingConstraint.technicalDetail)}</p>` : ''}
          <ul style="margin:0;padding-left:18px">
            ${plan.actions.slice(0, 10).map(a => `<li><code>${esc(a.type)}</code> · Reach ${a.reach} · ${esc(a.name)} (D${a.start_day}–${a.end_day})</li>`).join('')}
          </ul>
        </div>
      </details>`;

    out.querySelectorAll('.p-action-row, .p-full-row').forEach(tr => {
      tr.onclick = () => map.flyTo({ center: [+tr.dataset.lon, +tr.dataset.lat], zoom: 14, duration: reduceMotion() ? 0 : 700 });
    });
    out.querySelectorAll('.p-excl-action').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        excludedIds.add(btn.dataset.cid);
        pinnedIds.delete(btn.dataset.cid);
        renderOverridesEditor();
        runPlan({ activateMap: true });
      };
    });

    if (sweepChart) { sweepChart.destroy(); sweepChart = null; }
    const cv = out.querySelector('#p-sweep-chart');
    if (cv && typeof Chart !== 'undefined') {
      sweepChart = track(new Chart(cv, {
        type: 'line',
        data: {
          labels: sweep.map(pt => `₹${Math.round(pt.budgetLakh)}L`),
          datasets: [{
            label: 'Overflow avoided (ML)',
            data: sweep.map(pt => pt.overflowAvoidedML),
            borderColor: '#2b6f9e',
            backgroundColor: '#2b6f9e22',
            fill: true,
            tension: 0.2,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => `${fmt(x.raw, 1)} ML avoided` } } },
        },
      }));
      out.querySelector('#p-full-details')?.addEventListener('toggle', e => {
        if (e.currentTarget.open) sweepChart?.resize();
      });
    }
  };

  let lastBaselines = null;
  let lastSweep = null;
  const runPlan = ({ activateMap = false } = {}) => {
    const out = el.querySelector('#p-results');
    if (!interventionsData?.candidates?.length) {
      out.innerHTML = `<div class="notice">${kn ? 'ಯೋಜನಾ ದತ್ತಾಂಶ ಕಂಡುಬಂದಿಲ್ಲ.' : 'No interventions catalogue found.'}</div>`;
      return;
    }
    if (out) out.innerHTML = `<div class="notice" id="p-loading-msg">${kn ? 'ಉತ್ತಮ ಯೋಜನೆಯನ್ನು ಲೆಕ್ಕಹಾಕಲಾಗುತ್ತಿದೆ…' : 'Working out the best plan...'}</div>`;
    try {
      if (activateMap) planMapActive = true;
      const constraints = readConstraints();
      const includeRet = Boolean(el.querySelector('#c-ret-include')?.checked);
      const includeDrainIv = Boolean(el.querySelector('#c-drain-iv-include')?.checked);
      const drainBundle = includeDrainIv ? { capacityFC: drainCapData, healthFC: drainHealthData, connectivityJson: connAuditData, obstructionFC: obsCandData } : null;
      const cat = buildInterventionCatalogue(interventionsData, assumptionsState, includeRet ? retCandData : null, { maxRetentionSites: 120, drainBundle, maxPerDrainType: 15 });
      lastPlan = optimisePlan(casc, graph, cat, assumptionsState, constraints);
      lastBaselines = runBaselines(casc, graph, cat, assumptionsState, constraints, { randomRuns: 200, seed: 42 });
      lastSweep = runBudgetSweep(casc, graph, cat, assumptionsState, constraints, 10);
      renderPlanResults(lastPlan, lastBaselines, lastSweep);
      if (planMapActive) paintMapFromSim(lastPlan.afterSim);
    } catch (err) {
      console.error('Plan generation error:', err);
      if (out) {
        out.innerHTML = `<div class="notice">${kn ? 'ಯೋಜನೆ ತಯಾರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' : 'Could not compute the plan just now.'} <button type="button" id="p-retry-btn" class="btn ghost">${kn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry'}</button></div>`;
        out.querySelector('#p-retry-btn')?.addEventListener('click', () => runPlan({ activateMap }));
      }
    }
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
    el.querySelector('#c-lake-sub').textContent = kn
      ? `ಕಣಿವೆಯೊಳಗಿನ ${fmt(lostHa, 1)} ಹೆಕ್ಟೇರ್ × ${depth.toFixed(1)} ಮೀ ಆಳ (ಅಂಚು ಸೇರಿಸಿ ${blBuf.toFixed(2)} ಶತಕೋಟಿ ಲೀ.).`
      : `${fmt(lostHa, 1)} ha inside the valley × ${depth.toFixed(1)} m depth (${blBuf.toFixed(2)} billion litres including valley edge).`;

    const sewPct = Math.max(0, Math.min(40, +el.querySelector('#c-sewage').value || 0));
    el.querySelector('#c-sewage-val').textContent = sewPct;
    const obsStateNow = loadObsQueueState();
    const applyObsNow = Boolean(el.querySelector('#c-obs-toggle')?.checked);
    const confirmedMap = confirmedObstructionsByReach(obsCandData, { ...obsStateNow, applyToModel: applyObsNow });
    const confirmedCnt = Object.values(obsStateNow.statuses || {}).filter(s => s === 'confirmed obstruction').length;
    const obsCountEl = el.querySelector('#c-obs-count');
    if (obsCountEl) obsCountEl.textContent = confirmedCnt;
    const corridorMode = el.querySelector('#c-corridor-mode')?.value || 'corridor';
    const simOptsBase = {
      rainMm: rain,
      blockId,
      depthM: depth,
      assumptions: assumptionsState,
      encroachedReaches,
      drainCapacityData: drainCapData || null,
      sewageSharePct: sewPct,
      corridorMode,
      confirmedObstructionsByReach: confirmedMap,
    };
    const pipeVsCorr = comparePipeVsCorridor(casc, graph, simOptsBase);
    const refNormal = simulateCascade(casc, graph, { rainMm: 40, blockId: null, depthM: depth, assumptions: assumptionsState, encroachedReaches, drainCapacityData: drainCapData || null, sewageSharePct: sewPct });
    const baseSim = simulateCascade(casc, graph, simOptsBase);

    const restoredIds = new Set(), clearedIds = new Set(), desiltedIds = new Set();
    for (const k of activeFixes) {
      const [kind, idStr] = k.split(':');
      const id = +idStr;
      if (kind === 'restore') restoredIds.add(id);
      if (kind === 'clear') clearedIds.add(id);
      if (kind === 'desilt') desiltedIds.add(id);
    }
    const sim = activeFixes.size
      ? simulateCascade(casc, graph, { ...simOptsBase, restoredIds, clearedIds, desiltedIds })
      : baseSim;

    const ranked = candidates.map(c => {
      const rSet = c.kind === 'restore' ? new Set([c.nodeId]) : new Set();
      const cSet = c.kind === 'clear' ? new Set([c.nodeId]) : new Set();
      const dSet = c.kind === 'desilt' ? new Set([c.nodeId]) : new Set();
      const one = simulateCascade(casc, graph, { ...simOptsBase, restoredIds: rSet, clearedIds: cSet, desiltedIds: dSet });
      const ds = downstreamSet(graph.byId, c.nodeId);
      let riskDrop = 0;
      for (const id of ds) riskDrop += Math.max(0, (baseSim.scores.get(id) || 0) - (one.scores.get(id) || 0));
      const storedML = Math.max(0, (one.storedM3.get(c.nodeId) || 0) - (baseSim.storedM3.get(c.nodeId) || 0)) / 1000;
      return { ...c, riskDrop, storedML, dsCount: ds.size };
    }).sort((a, b) => (b.riskDrop - a.riskDrop) || (b.storedML - a.storedML)).slice(0, 10);

    paintMapFromSim(planMapActive && lastPlan ? lastPlan.afterSim : sim);
    lastSim = sim;
    lastRanked = ranked;
    if (map.getSource('cascade-hops')) {
      const hopFeats = [];
      if (blockId && graph.byId.has(blockId)) {
        let cur = blockId, hop = 0;
        const seenH = new Set();
        while (cur && graph.byId.has(cur) && !seenH.has(cur)) {
          seenH.add(cur);
          const rf = riverFeatById.get(cur);
          if (rf) hopFeats.push({ ...rf, properties: { ...rf.properties, hop, hop_label: hop === 0 ? (kn ? 'ತಡೆ' : 'BLOCKED') : (kn ? `ಹಂತ ${hop}` : `Step ${hop}`) } });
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
    const topStretch = high[0] || [...casc.nodes].sort((a, b) => sim.scores.get(b.id) - sim.scores.get(a.id))[0];
    const topWardsTxt = stretchLabel(topStretch);
    const baseRiskSum = [...baseSim.scores.values()].reduce((a, b) => a + b, 0);
    const afterRiskSum = [...sim.scores.values()].reduce((a, b) => a + b, 0);
    const storedExtraML = ([...sim.storedM3.values()].reduce((a, b) => a + b, 0) - [...baseSim.storedM3.values()].reduce((a, b) => a + b, 0)) / 1000;

    let blockedBanner = '';
    if (blockId && graph.byId.has(blockId)) {
      const dsNames = [];
      let cur = blockId;
      const seenW = new Set();
      while (cur && graph.byId.has(cur) && !seenW.has(cur)) {
        seenW.add(cur);
        dsNames.push(stretchLabel(graph.byId.get(cur)));
        cur = graph.byId.get(cur).next;
      }
      blockedBanner = kn
        ? `<div class="notice"><b>ತಡೆ ಪ್ರಭಾವ:</b> ಹೆಚ್ಚುವರಿ ನೀರು ಕೆಳಗಿನ <b>${esc(dsNames.slice(0, 3).join(' → '))}</b> ಭಾಗಗಳತ್ತ ಹರಿಯುತ್ತದೆ (ನಕ್ಷೆಯಲ್ಲಿ ಕಿತ್ತಳೆ/ನೇರಳೆ ಬಣ್ಣದಲ್ಲಿ ತೋರಿಸಿದೆ).</div>`
        : `<div class="notice"><b>Blocked drain impact:</b> Extra backup flows downstream past <b>${esc(dsNames.slice(0, 3).join(' → '))}</b> (highlighted in orange and purple on the map).</div>`;
    }

    const stormWord = rain >= 140 ? (kn ? 'ಅತಿವೃಷ್ಟಿ ಮಳೆಯಲ್ಲಿ' : 'In an extreme storm') : rain >= 80 ? (kn ? 'ಭಾರಿ ಮಳೆಯಲ್ಲಿ' : 'In heavy rain') : (kn ? 'ಸಾಮಾನ್ಯ ಮಾನ್ಸೂನ್ ಮಳೆಯಲ್ಲಿ' : 'On a normal monsoon day');
    const highLabel = pl(high.length, 'river stretch is', 'river stretches are');
    const plainSummary = kn
      ? `${stormWord} (${fmt(rain, 0)} ಮಿಮೀ/ದಿನ), ಕೆಂಗೇರಿ ಬಳಿಯ ನದಿ ಹರಿವು ಸಾಮಾನ್ಯಕ್ಕಿಂತ ಸುಮಾರು <b>${fmt(kengeriRatio, 1)} ಪಟ್ಟು</b> ಹೆಚ್ಚಾಗುತ್ತದೆ (${fmt(kengeriML, 0)} ಮಿಲಿಯನ್ ಲೀಟರ್). ಒಟ್ಟು <b>${high.length} ನದಿ ಭಾಗಗಳು</b> ಹೆಚ್ಚು ಅಪಾಯದ ಹಂತದಲ್ಲಿವೆ.`
      : `${stormWord} (${fmt(rain, 0)} mm/day), the river stretch near Kengeri would carry about <b>${fmt(kengeriRatio, 1)} times</b> its normal monsoon flow (${fmt(kengeriML, 0)} million litres). <b>${high.length} ${highLabel}</b> at High risk.`;

    el.querySelector('#c-out').innerHTML = `
      <div class="stopcard" id="c-plain-summary" style="min-height:0">
        <p style="margin:0 0 6px;font-size:1rem">${plainSummary}</p>
        <p class="muted" style="margin:0"><b>${kn ? 'ಮೊದಲು ಗಮನಿಸಬೇಕಾದ ಭಾಗ:' : 'Act first in:'}</b> ${esc(topWardsTxt)} — ${kn ? 'ಇಲ್ಲಿ ಹೆಚ್ಚು ನೀರು ಸೇರುತ್ತದೆ ಮತ್ತು ತಡೆಗಳಿವೆ.' : 'most upstream runoff and blocked spots meet here.'}</p>
      </div>
      ${blockedBanner}
      <div class="kpis">
        <div class="kpi"><b>${fmt(totalLocalML, 0)} ${kn ? 'ಮಿಲಿಯನ್ ಲೀ.' : 'million litres'}</b><span>${kn ? 'ಒಟ್ಟು ಮಳೆ ನೀರು' : 'total rain falling into drains'}</span></div>
        <div class="kpi"><b>${high.length} / ${casc.nodes.length}</b><span>${kn ? 'ಹೆಚ್ಚು ಅಪಾಯದ ಭಾಗಗಳು' : `${pl(high.length, 'stretch', 'stretches')} at High risk`}</span></div>
      </div>
      <div id="c-pipe-corridor-card" class="notice" style="padding:8px 10px;margin:6px 0">
        <b>Pipe vs. Corridor routing (active: <code>${esc(corridorMode)}</code>):</b>
        <div class="tbl-wrap" style="margin-top:4px"><table><thead><tr><th>Mode (Manning n placeholder)</th><th>Total Overflow</th><th>Downstream Peak</th><th>Arrival Time</th></tr></thead><tbody>
          <tr style="${corridorMode === 'pipe' ? 'font-weight:700' : ''}"><td>Pipe (lined n = ${aVal('manning_n_lined', 0.015)})</td><td>${fmt(pipeVsCorr.pipe.totalOverflowML, 1)} ML</td><td>${fmt(pipeVsCorr.pipe.downstreamPeakM3s, 1)} m³/s</td><td>${pipeVsCorr.pipe.arrivalTimeHours} h</td></tr>
          <tr style="${corridorMode === 'corridor' ? 'font-weight:700' : ''}"><td>Corridor (natural n = ${aVal('manning_n_natural', 0.035)})</td><td>${fmt(pipeVsCorr.corridor.totalOverflowML, 1)} ML</td><td>${fmt(pipeVsCorr.corridor.downstreamPeakM3s, 1)} m³/s</td><td>${pipeVsCorr.corridor.arrivalTimeHours} h</td></tr>
        </tbody></table></div>
      </div>
      ${activeFixes.size ? `<div class="why-box">
        ${kn
          ? `<b>ಪರೀಕ್ಷಿಸಿದ ಕಾಮಗಾರಿಗಳು (${activeFixes.size}):</b> ಕೆಳಹರಿವಿನ ಒತ್ತಡ <b>${baseRiskSum - afterRiskSum} ಅಂಕ</b> ಕಡಿಮೆಯಾಗಿದೆ${storedExtraML > 0 ? ` ಮತ್ತು <b>${fmt(storedExtraML, 1)} ಮಿಲಿಯನ್ ಲೀ.</b> ಕೆರೆಗಳಲ್ಲಿ ಸಂಗ್ರಹವಾಗುತ್ತದೆ` : ''}.`
          : `<b>Fixes tested (${activeFixes.size}):</b> Overall downstream stress drops by <b>${baseRiskSum - afterRiskSum} pts</b>${storedExtraML > 0 ? ` and <b>${fmt(storedExtraML, 1)} million litres</b> is held safely in lakes` : ''}.`}
        <button type="button" id="c-clear-fixes" class="btn ghost" style="margin-top:6px">${kn ? 'ಪರೀಕ್ಷಿಸಿದ ಕಾಮಗಾರಿಗಳನ್ನು ತೆರವುಗೊಳಿಸಿ' : 'Reset tested fixes'}</button>
      </div>` : ''}
      <h3>${kn ? 'ಮೊದಲು ಯಾವುದನ್ನು ಸರಿಪಡಿಸಬೇಕು? (ಟಾಪ್ 10)' : 'What should we fix first? (Top 10)'}</h3>
      <p class="muted">${kn ? 'ನಕ್ಷೆಯಲ್ಲಿ ನೋಡಲು ಒತ್ತಿ; ಪರಿಣಾಮ ನೋಡಲು ಬಾಕ್ಸ್ ಟಿಕ್ ಮಾಡಿ.' : 'Tick any fix to test how much it reduces flooding downstream. Tap the text to zoom the map.'}</p>
      <ol class="fix-list">
        ${ranked.map((r, idx) => {
          const on = activeFixes.has(r.key);
          const extra = r.storedML > 0
            ? (kn ? `${fmt(r.storedML, 0)} ಮಿಲಿಯನ್ ಲೀ. ಸಂಗ್ರಹ` : `${fmt(r.storedML, 0)} million litres stored`)
            : (kn ? `ಕೆಳಗಿನ ${r.dsCount} ಭಾಗಗಳಿಗೆ ನೆರವು` : `Helps ${r.dsCount} downstream ${pl(r.dsCount, 'stretch', 'stretches')}`);
          return `<li class="fix-item" data-nid="${r.nodeId}">
            <input type="checkbox" data-fix="${esc(r.key)}" ${on ? 'checked' : ''} aria-label="${esc(r.label)}">
            <div class="fix-body">
              <div class="fix-top"><b>${idx + 1}. ${esc(r.label)}</b><span class="ok">−${r.riskDrop} ${kn ? 'ಅಂಕ' : 'pts'}</span></div>
              <div class="muted">${esc(r.reason)} (${esc(extra)})</div>
            </div>
          </li>`;
        }).join('')}
      </ol>
      <details style="margin-top:10px"><summary>${kn ? 'ಸಂಶೋಧಕರಿಗೆ: ವಿವರವಾದ ಅಂಕಿಅಂಶಗಳು' : 'For researchers: detailed flow &amp; street risk numbers'}</summary><div class="tbl-wrap">
        <p class="muted">${kn ? 'ನದಿ ಹರಿವು (ML, m³/s) ಮತ್ತು ಬೀದಿಯಲ್ಲಿ ನೀರು ನಿಲ್ಲುವ ಅಂದಾಜನ್ನು ಹೋಲಿಸಿ.' : 'Compare <b>how much water flows through here</b> (upstream + local runoff in ML and m³/s) against <b>chance of water collecting on streets</b> (local slope, concrete cover, blocked spots).'}</p>
        <table><thead><tr><th>${kn ? 'ಪ್ರದೇಶ' : 'Area'}</th><th>${kn ? 'ಹರಿವು' : 'Water flowing through'}</th><th>${kn ? 'ಹರಿವಿನ ಅಪಾಯ' : 'Flow risk'}</th><th>${kn ? 'ಬೀದಿ ನೀರು' : 'Street waterlogging'}</th></tr></thead><tbody>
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
        <p class="muted" style="margin-top:8px"><b>${kn ? 'ಸೂಚನೆ:' : 'Important note:'}</b> ${kn ? `ಇದು ಮಾಪನಾಂಕ ರಹಿತ ನಕ್ಷೆ ಅಂದಾಜು (ಸಾಮಾನ್ಯ ದಿನದ ${fmt(flowRatio, 1)} ಪಟ್ಟು).` : `Uncalibrated map estimate (${fmt(flowRatio, 1)}× outlet volume vs 40 mm day), not an exact depth meter.`}</p>
      </div></details>`;

    el.querySelector('#c-clear-fixes')?.addEventListener('click', () => { activeFixes.clear(); planMapActive = false; run(); });
    el.querySelectorAll('input[data-fix]').forEach(cb => {
      cb.onclick = e => e.stopPropagation();
      cb.onchange = () => {
        planMapActive = false;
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
        fBox.innerHTML = `<div class="notice">
          ${kn
            ? `ಹವಾಮಾನ ಮುನ್ಸೂಚನೆ ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ (${esc(forecastMeta.error)}). ನೀವು ಆಯ್ಕೆ ಮಾಡಿದ ${sliderRain} ಮಿಮೀ/ದಿನ ಬಳಸಲಾಗುತ್ತಿದೆ.`
            : `Weather forecast unavailable right now (${esc(forecastMeta.error)}). Keeping your selected rainfall (${sliderRain} mm/day).`}
          <button type="button" id="c-forecast-retry" class="btn ghost" style="margin-left:6px;padding:4px 10px;min-height:36px">${kn ? 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ' : 'Retry forecast'}</button>
        </div>`;
        fBox.querySelector('#c-forecast-retry')?.addEventListener('click', () => el.querySelector('#c-forecast-btn')?.click());
      } else {
        const times = forecastMeta.daily.time || [];
        const sums = forecastMeta.daily.precipitation_sum || [];
        fBox.innerHTML = `<div class="notice">
          <b>${kn
            ? `ನಾಳೆ ${fmt(forecastRainMm, 1)} ಮಿಮೀ ಮಳೆ ಮುನ್ಸೂಚನೆ (ಗರಿಷ್ಠ ${fmt(forecastMeta.maxPeakHrMm, 1)} ಮಿಮೀ/ಗಂಟೆ):`
            : `Forecast ${fmt(forecastRainMm, 1)} mm tomorrow (peak ${fmt(forecastMeta.maxPeakHrMm, 1)} mm/hr):`}</b> ${esc(topWardsTxt)}.
          <div class="muted" style="margin-top:4px">${kn ? '7 ದಿನಗಳ ಮುನ್ಸೂಚನೆ:' : '7-day outlook:'} ${sums.map((v, idx) => `${esc((times[idx] || '').slice(5))}: ${fmt(v, 1)} mm`).join(' · ')}</div>
          <div class="muted">${kn ? 'ಮೂಲ:' : 'Source:'} ${esc(forecastMeta.provider || 'Live weather')}</div>
        </div>`;
      }
    }
  };

  renderAssumptionsEditor();
  renderOverridesEditor();

  let sliderTimer = null;
  const runDebounced = () => {
    clearTimeout(sliderTimer);
    sliderTimer = setTimeout(() => { run(); runPlan({ activateMap: false }); }, 150);
  };

  el.querySelectorAll('.preset-btn').forEach(btn => {
    btn.onclick = () => {
      clearTimeout(sliderTimer);
      forecastRainMm = null;
      el.querySelector('#c-manual-btn').hidden = true;
      el.querySelector('#c-rain').value = btn.dataset.mm;
      run();
      runPlan({ activateMap: false });
    };
  });

  el.querySelector('#c-forecast-btn').onclick = async () => {
    clearTimeout(sliderTimer);
    const btn = el.querySelector('#c-forecast-btn');
    btn.disabled = true;
    btn.textContent = kn ? 'ಹವಾಮಾನ ತರಲಾಗುತ್ತಿದೆ…' : 'Checking forecast…';
    try {
      const res = await fetchForecast();
      forecastMeta = res;
      forecastRainMm = Number(res.maxTomorrowMm ?? res.daily?.precipitation_sum?.[1] ?? 0);
      el.querySelector('#c-manual-btn').hidden = false;
    } catch (err) {
      console.warn('Forecast fetch failed:', err);
      forecastRainMm = null;
      forecastMeta = { error: err?.message || 'offline' };
    } finally {
      btn.disabled = false;
      btn.textContent = kn ? 'ನಾಳೆಯ ಹವಾಮಾನ ಮುನ್ಸೂಚನೆ ಬಳಸಿ' : "Use tomorrow's forecast";
      run();
      runPlan({ activateMap: false });
    }
  };
  el.querySelector('#c-manual-btn').onclick = () => {
    clearTimeout(sliderTimer);
    forecastRainMm = null;
    forecastMeta = null;
    el.querySelector('#c-forecast-box').innerHTML = '';
    el.querySelector('#c-manual-btn').hidden = true;
    run();
    runPlan({ activateMap: false });
  };
  el.querySelector('#c-rain').oninput = () => {
    forecastRainMm = null;
    el.querySelector('#c-manual-btn').hidden = true;
    el.querySelector('#c-rain-val').textContent = el.querySelector('#c-rain').value;
    runDebounced();
  };
  el.querySelector('#c-depth').oninput = () => {
    el.querySelector('#c-depth-val').textContent = (+el.querySelector('#c-depth').value).toFixed(1);
    runDebounced();
  };
  el.querySelector('#c-block').onchange = () => { clearTimeout(sliderTimer); run(); runPlan({ activateMap: false }); };
  el.querySelectorAll('.sensor-btn').forEach(btn => {
    btn.onclick = () => {
      clearTimeout(sliderTimer);
      el.querySelector('#c-block').value = btn.dataset.reach || '';
      el.querySelectorAll('.sensor-btn').forEach(b => b.classList.toggle('active', b === btn && !!btn.dataset.reach));
      run();
      runPlan({ activateMap: false });
    };
  });

  el.querySelector('#p-run-btn').onclick = () => { clearTimeout(sliderTimer); run(); runPlan({ activateMap: true }); };
  el.querySelector('#p-ai-btn').onclick = async () => {
    const aiBtn = el.querySelector('#p-ai-btn');
    const aiBox = el.querySelector('#p-ai-box');
    aiBtn.disabled = true;
    aiBox.innerHTML = `<div class="notice">${kn ? 'AI ಸಲಹೆ ಪಡೆಯಲಾಗುತ್ತಿದೆ…' : 'Generating structured advice from current model data…'}</div>`;
    const sliderRain = +el.querySelector('#c-rain').value;
    const rainMm = forecastRainMm != null ? forecastRainMm : sliderRain;
    const depthM = +el.querySelector('#c-depth').value;
    const blockId = +el.querySelector('#c-block').value || null;
    const humanPlan = lastPlan ? {
      ...lastPlan,
      actions: (lastPlan.actions || []).map(a => ({ ...a, name: humanPlanLabel(a) })),
    } : null;
    const ctx = buildAuthorityContext({
      rainMm,
      depthM,
      blockId,
      forecastMeta,
      sim: planMapActive && lastPlan ? lastPlan.afterSim : lastSim,
      nodes: casc.nodes,
      plan: humanPlan,
      ranked: lastRanked,
      encroachShareByReach,
      labelFn: stretchLabel,
    });
    let res;
    let errMsg = null;
    try {
      res = await requestAdvice({ mode: 'authority', context: ctx, language: kn ? 'kn' : 'en' });
    } catch (err) {
      errMsg = err?.message || 'AI proxy unavailable';
      res = buildOfflineFallback({ mode: 'authority', context: ctx, language: kn ? 'kn' : 'en' });
    } finally {
      aiBtn.disabled = false;
    }
    const items = res?.advice?.items || [];
    const provTag = res.provider === 'openai' ? 'OpenAI' : res.provider === 'offline' ? (kn ? 'ಆಫ್‌ಲೈನ್' : 'offline') : 'Gemini';
    const isFallback = res.source === 'fallback' || res.provider === 'offline';
    aiBox.innerHTML = `
      <div class="notice" style="margin:6px 0">
        ${isFallback
          ? `<b>${esc(res.banner || (kn ? 'ಟೆಂಪ್ಲೇಟ್ ಸಲಹೆ (AI ಲಭ್ಯವಿಲ್ಲ)' : 'Template advice (AI unavailable)'))}</b> <small class="muted">(${esc(provTag)})</small>${errMsg ? ` <small class="muted">(${esc(errMsg)})</small>` : ''}<br>
             <span class="muted">${kn ? 'AI ಸಹಾಯಕ ಈಗ ಆಫ್‌ಲೈನ್ ಆಗಿದೆ. ಬದಲಿಗೆ ಸಾಮಾನ್ಯ ಸಲಹೆ ಇಲ್ಲಿದೆ.' : 'The AI helper is offline right now. Here is general advice instead.'}</span><br>`
          : `<b>${kn ? 'AI ಸಲಹೆ' : 'AI advisor'}</b> <small class="muted">(${esc(provTag)}${res.model ? ` · ${esc(res.model)}` : ''})</small><br>`}
        <span>${kn ? 'ನಮ್ಮ ಮಾದರಿ ಮತ್ತು ದತ್ತಾಂಶದಿಂದ AI-ರಚಿತವಾಗಿದೆ. ಕ್ರಮ ಕೈಗೊಳ್ಳುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ.' : 'AI-generated from our model and data. Check before acting.'}</span>
      </div>
      ${res?.advice?.summary_line ? `<p class="muted" style="margin:4px 0">${esc(res.advice.summary_line)}</p>` : ''}
      ${items.map(it => `<div class="ai-card">
        <div class="ai-card-head">
          <b>${esc(it.reach_or_location || it.id)}</b>
          <span>
            <span class="badge Derived">${esc(it.work_type)}</span>
            <span class="badge ${it.effort_tier === 'high' ? 'Reference' : it.effort_tier === 'medium' ? 'Estimated' : 'Observed'}">${esc(it.effort_tier)} effort</span>
          </span>
        </div>
        <p style="margin:4px 0"><b>What is wrong:</b> ${esc(it.what_is_wrong)}</p>
        <p style="margin:4px 0"><b>Why?</b> ${esc(it.why)}</p>
        <div class="ai-meta">
          <span><b>Urgency:</b> ${esc(it.urgency)}</span>
          <span><b>Effect:</b> ${esc(it.expected_effect)}</span>
          <span><b>Dependencies:</b> ${esc(it.dependencies)}</span>
          <span><b>Side effects:</b> ${esc(it.side_effects)}</span>
        </div>
      </div>`).join('')}`;
  };
  el.querySelector('#p-map-toggle').onclick = () => {
    planMapActive = !planMapActive;
    if (lastPlan && lastBaselines && lastSweep) renderPlanResults(lastPlan, lastBaselines, lastSweep);
    run();
  };
  el.querySelector('#p-csv-btn').onclick = () => {
    if (!lastPlan) runPlan({ activateMap: false });
    const csv = planToCsv(lastPlan);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `vrishabhavati_plan_${Math.round(lastPlan.constraints.rainMm)}mm.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  el.querySelector('#p-print-btn').onclick = () => window.print();
  el.querySelectorAll('#c-plan-panel .plan-grid input, #c-plan-panel .plan-grid select').forEach(inp => {
    inp.onchange = () => {
      if (inp.id === 'c-obs-toggle') {
        const curObs = loadObsQueueState();
        curObs.applyToModel = Boolean(inp.checked);
        saveObsQueueState(curObs);
      }
      if (inp.id === 'c-sewage' || inp.id === 'c-obs-toggle' || inp.id === 'c-corridor-mode') run();
      runPlan({ activateMap: true });
    };
  });

  run();
  runPlan({ activateMap: false });
}

export async function renderReport(el, { map, loaded, lang = 'en' } = {}) {
  const kn = lang === 'kn';
  const [dirData, rain] = await Promise.all([
    loadJSON('escalation_directory.json'),
    loadJSON('rain_summary.json'),
  ]);
  const directoryEntries = dirData?.entries || [];
  let selectedPt = { lat: 12.94, lon: 77.515 };
  let selectedNearest = {
    ward: 'Tap map to auto-detect ward',
    subbasin: 'Vrishabhavati valley',
    drain: 'Tap map to match nearest drain',
    lake: 'Tap map to match nearest lake',
    floodSpot: 'Tap map to check flood spot',
  };

  const issueOptions = [
    { val: 'Blocked drain', lbl: kn ? 'ಕಾಲುವೆ ತಡೆಹಿಡಿದಿದೆ' : 'Blocked drain' },
    { val: 'Flooding now', lbl: kn ? 'ಈಗ ಪ್ರವಾಹ / ನೀರು ನುಗ್ಗುತ್ತಿದೆ' : 'Flooding now' },
    { val: 'Encroached drain', lbl: kn ? 'ಕಾಲುವೆ ಅಂಚಿನ ಅತಿಕ್ರಮಣ' : 'Encroached drain' },
    { val: 'Lake dumping / encroachment', lbl: kn ? 'ಕೆರೆಯಲ್ಲಿ ಕಸ / ಅತಿಕ್ರಮಣ' : 'Lake dumping / encroachment' },
    { val: 'Damaged culvert', lbl: kn ? 'ಹಾನಿಗೊಳಗಾದ ಮೋರಿ / ಸೇತುವೆ' : 'Damaged culvert' },
  ];

  el.innerHTML = `<h2>${kn ? 'ಸಮಸ್ಯೆ ವರದಿ ಮಾಡಿ' : 'Report an issue'}</h2>
    <div class="what-box">
      <b>${kn ? 'ನಾಗರಿಕ ಸಹಾಯ:' : 'Citizen escalation guide'}</b>
      <p style="margin:4px 0 0">${kn
        ? 'ನಕ್ಷೆಯ ಮೇಲೆ ಯಾವುದೇ ಸ್ಥಳವನ್ನು ಒತ್ತಿ, ಸಮಸ್ಯೆಯ ಪ್ರಕಾರ ಆಯ್ಕೆಮಾಡಿ ಮತ್ತು ಹಂತಹಂತದ ದೂರು ಯೋಜನೆ ಹಾಗೂ ಕರಡು ಪತ್ರ ಪಡೆಯಿರಿ.'
        : 'Tap any spot on the map, pick the issue type, and get an ordered escalation checklist plus an editable complaint draft.'}</p>
    </div>
    <div id="r-loc-box" class="stopcard" style="min-height:0;padding:8px 10px"></div>
    <div style="margin:8px 0">
      <label for="r-issue" style="font-weight:700;display:block;margin-bottom:4px">${kn ? 'ಸಮಸ್ಯೆಯ ಪ್ರಕಾರ:' : 'Issue type'}</label>
      <select id="r-issue" style="width:100%;min-height:44px;padding:8px;border:1.5px solid var(--ink);border-radius:8px;background:var(--card);color:var(--ink);font:inherit">
        ${issueOptions.map(o => `<option value="${esc(o.val)}">${esc(o.lbl)}</option>`).join('')}
      </select>
    </div>
    <div style="margin:8px 0">
      <label for="r-desc" style="font-weight:700;display:block;margin-bottom:4px">${kn ? 'ವಿವರಣೆ (ಐಚ್ಛಿಕ):' : 'Description (optional)'}</label>
      <textarea id="r-desc" rows="2" placeholder="${kn ? 'ಉದಾ: ಮಳೆನೀರು ಮೋರಿ ಹತ್ತಿರ ನಿಂತಿದೆ…' : 'e.g. Water backing up behind culvert near bus stop…'}" style="width:100%;padding:8px;border:1px solid var(--line);border-radius:8px;font:inherit"></textarea>
    </div>
    <div style="margin:8px 0">
      <label style="font-weight:700;display:block;margin-bottom:4px">${kn ? 'ಫೋಟೋ ಲಗತ್ತು (ನಮೂನೆ):' : 'Photo attachment (placeholder)'}</label>
      <input id="r-photo" type="file" accept="image/*" style="font-size:12px">
      <div class="muted" id="r-photo-note" style="font-size:11px">Placeholder only — photos stay local in your browser preview and are not uploaded.</div>
    </div>
    <button id="r-submit-btn" type="button" class="btn" style="width:100%">${kn ? 'ದೂರು ಯೋಜನೆ ಮತ್ತು ಕರಡು ಪಡೆಯಿರಿ' : 'Get escalation plan & draft'}</button>
    <div id="r-out" class="ai-box" aria-live="polite"></div>`;

  const renderLocBox = () => {
    const n = selectedNearest;
    el.querySelector('#r-loc-box').innerHTML = `
      <b>${kn ? 'ಆಯ್ದ ಸ್ಥಳ:' : 'Selected location:'}</b> ${selectedPt.lat.toFixed(4)}°N, ${selectedPt.lon.toFixed(4)}°E<br>
      <small class="muted">${kn ? 'ವಾರ್ಡ್:' : 'Ward:'} <b>${esc(n.ward || 'not in our data')}</b> · ${kn ? 'ಕಾಲುವೆ:' : 'Drain:'} ${esc(n.drain || 'not in our data')}</small>`;
  };
  renderLocBox();

  el.querySelector('#r-photo').onchange = e => {
    const f = e.target.files?.[0];
    el.querySelector('#r-photo-note').textContent = f
      ? `Selected locally: ${f.name} (placeholder only — not uploaded)`
      : 'Placeholder only — photos stay local in your browser preview and are not uploaded.';
  };

  const generateReport = async () => {
    const btn = el.querySelector('#r-submit-btn');
    const out = el.querySelector('#r-out');
    const issueType = el.querySelector('#r-issue').value;
    const description = el.querySelector('#r-desc').value.trim();
    const floodingNow = issueType === 'Flooding now';

    btn.disabled = true;
    out.innerHTML = `<div class="notice">${kn ? 'ದೂರು ಹಂತಗಳನ್ನು ತಯಾರಿಸಲಾಗುತ್ತಿದೆ…' : 'Preparing escalation steps & complaint draft…'}</div>`;

    const ctx = buildCitizenContext({
      lat: selectedPt.lat,
      lon: selectedPt.lon,
      issueType,
      description,
      floodingNow,
      nearest: selectedNearest,
      rainMm: rain?.rows?.[rain.rows.length - 1]?.total ?? null,
      directoryEntries,
    });

    let res;
    let errMsg = null;
    try {
      res = await requestAdvice({ mode: 'citizen', context: ctx, language: kn ? 'kn' : 'en' });
    } catch (err) {
      errMsg = err?.message || 'AI proxy unavailable';
      res = buildOfflineFallback({ mode: 'citizen', context: ctx, language: kn ? 'kn' : 'en' });
    } finally {
      btn.disabled = false;
    }

    const adv = res.advice || {};
    const steps = Array.isArray(adv.escalation_steps) ? adv.escalation_steps : [];
    const provTag = res.provider === 'openai' ? 'OpenAI' : res.provider === 'offline' ? (kn ? 'ಆಫ್‌ಲೈನ್' : 'offline') : 'Gemini';
    const isFallback = res.source === 'fallback' || res.provider === 'offline';
    out.innerHTML = `
      <div class="notice" style="margin:8px 0">
        ${isFallback
          ? `<b>${esc(res.banner || (kn ? 'ಟೆಂಪ್ಲೇಟ್ ಸಲಹೆ (AI ಲಭ್ಯವಿಲ್ಲ)' : 'Template advice (AI unavailable)'))}</b> <small class="muted">(${esc(provTag)})</small>${errMsg ? ` <small class="muted">(${esc(errMsg)})</small>` : ''}<br>
             <span class="muted">${kn ? 'AI ಸಹಾಯಕ ಈಗ ಆಫ್‌ಲೈನ್ ಆಗಿದೆ. ಬದಲಿಗೆ ಸಾಮಾನ್ಯ ಸಲಹೆ ಇಲ್ಲಿದೆ.' : 'The AI helper is offline right now. Here is general advice instead.'}</span><br>`
          : `<b>${kn ? 'AI ಸಲಹೆ' : 'AI advisor'}</b> <small class="muted">(${esc(provTag)}${res.model ? ` · ${esc(res.model)}` : ''})</small><br>`}
        <span>${kn ? 'ನಮ್ಮ ಮಾದರಿ ಮತ್ತು ದತ್ತಾಂಶದಿಂದ AI-ರಚಿತವಾಗಿದೆ. ಕ್ರಮ ಕೈಗೊಳ್ಳುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ.' : 'AI-generated from our model and data. Check before acting.'}</span>
      </div>
      <div class="stopcard" style="min-height:0;padding:8px 10px">
        <b>What we know about this location:</b>
        <p style="margin:4px 0 0">${esc(adv.what_we_know_about_this_location || 'not in our data')}</p>
      </div>
      ${adv.safety_note ? `<div class="notice" style="border-color:var(--red);background:#fdecea"><b>Safety:</b> ${esc(adv.safety_note)}</div>` : ''}
      <h3>${kn ? 'ದೂರು ಸಲ್ಲಿಕೆ ಹಂತಗಳು' : 'Escalation steps'}</h3>
      ${steps.map(s => {
        const unver = !s.last_verified;
        return `<div class="step-card">
          <div class="ai-card-head">
            <b>Step ${s.step}: ${esc(s.authority)}</b>
            ${unver ? '<span class="badge Placeholder">unverified</span>' : `<small class="muted">Verified: ${esc(s.last_verified)}</small>`}
          </div>
          <div style="font-size:13px"><b>Channel:</b> ${esc(s.channel)}</div>
          <div class="muted"><b>Attach:</b> ${esc(s.what_to_attach)} · <b>Follow up after:</b> ${s.follow_up_after_days} day(s)</div>
        </div>`;
      }).join('')}
      <h3>${kn ? 'ಕರಡು ದೂರು (ತಿದ್ದುಪಡಿ ಮಾಡಬಹುದು)' : 'Draft complaint (editable)'}</h3>
      <textarea id="r-draft" class="ai-draft">${esc(adv.draft_complaint || '')}</textarea>
      <div class="row" style="margin:6px 0">
        <button id="r-copy-btn" type="button" class="btn ghost">${kn ? 'ನಕಲಿಸಿ' : 'Copy complaint'}</button>
      </div>`;

    out.querySelector('#r-copy-btn').onclick = async () => {
      const txt = out.querySelector('#r-draft').value;
      const copyBtn = out.querySelector('#r-copy-btn');
      try {
        await navigator.clipboard?.writeText(txt);
      } catch {
        out.querySelector('#r-draft').select();
      }
      copyBtn.textContent = kn ? 'ನಕಲಿಸಲಾಗಿದೆ!' : 'Copied!';
      setTimeout(() => { copyBtn.textContent = kn ? 'ನಕಲಿಸಿ' : 'Copy complaint'; }, 1500);
    };
  };

  el.querySelector('#r-submit-btn').onclick = generateReport;

  return {
    setLocation(lngLat, ctx) {
      selectedPt = { lat: lngLat.lat, lon: lngLat.lng };
      selectedNearest = {
        ward: ctx?.nw?.f?.properties?.name || 'not in our data',
        subbasin: ctx?.ns?.f?.properties?.name || 'Vrishabhavati valley',
        drain: ctx?.nd ? `${ctx.nd.f.properties.name || 'Drain'} (${Math.round(ctx.nd.distKm * 1000)} m)` : 'not in our data',
        drainM: ctx?.nd ? Math.round(ctx.nd.distKm * 1000) : null,
        lake: ctx?.nl ? `${ctx.nl.f.properties.name || 'Lake'} (${Math.round(ctx.nl.distKm * 1000)} m)` : 'not in our data',
        lakeM: ctx?.nl ? Math.round(ctx.nl.distKm * 1000) : null,
        floodSpot: ctx?.nf ? `${ctx.nf.f.properties.name || 'Flood spot'} (${Math.round(ctx.nf.distKm * 1000)} m)` : 'not in our data',
        floodM: ctx?.nf ? Math.round(ctx.nf.distKm * 1000) : null,
      };
      renderLocBox();
    },
  };
}

export function drainTraceCard(p, counts, lang = 'en') {
  const kn = lang === 'kn';
  const lakes = (p.connected_lake_ids || []).length ? `${p.connected_lake_ids.length} lake(s)` : 'no record';
  const upCnt = Math.max(0, (counts?.up ?? 1) - 1);
  const dnCnt = Math.max(0, (counts?.down ?? 1) - 1);
  return `<div class="stopcard" style="min-height:0">
    <h3>${esc(p.name || p.id)}</h3>
    <p style="margin:4px 0">
      <span class="badge Derived">${esc(p.class)}</span>
      <span class="badge ${p.data_confidence === 'low' ? 'Estimated' : 'Observed'}">${esc(p.data_confidence || 'medium')} confidence</span>
    </p>
    <p style="margin:6px 0">${kn
      ? `<b>${upCnt}</b> ಮೇಲ್ಭಾಗದ ಕಾಲುವೆಗಳು ಇಲ್ಲಿಗೆ ಬರುತ್ತವೆ · <b>${dnCnt}</b> ಕೆಳಭಾಗದ ಸಂಪರ್ಕಗಳು.`
      : `<b>${upCnt}</b> upstream segment(s) drain into this segment, continuing down through <b>${dnCnt}</b> downstream segment(s).`}</p>
    <p class="muted" style="margin:4px 0">ID: <code>${esc(p.id)}</code> · Length: <b>${fmt(p.length_m, 0)} m</b> · Connected lakes: <b>${esc(lakes)}</b></p>
    <p class="muted" style="margin:4px 0">Owner agency: <b>${esc(p.owner_agency || 'unknown - verify')}</b> · Last inspected: <b>${p.last_inspected ? esc(p.last_inspected) : 'no record'}</b></p>
    <p class="muted" style="margin:4px 0">Source: ${esc(p.source || 'not in our data')}${p.ward ? ` · Ward: ${esc(p.ward)}` : ''}</p>
  </div>`;
}

const OBS_QUEUE_KEY = 'jala_obs_queue_v1';

export function loadObsQueueState() {
  try {
    const raw = localStorage.getItem(OBS_QUEUE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        statuses: (parsed && typeof parsed.statuses === 'object' && parsed.statuses) ? parsed.statuses : {},
        notes: (parsed && typeof parsed.notes === 'object' && parsed.notes) ? parsed.notes : {},
        applyToModel: Boolean(parsed?.applyToModel),
      };
    }
  } catch { /* ignore storage errors */ }
  return { statuses: {}, notes: {}, applyToModel: false };
}

export function saveObsQueueState(state) {
  try {
    localStorage.setItem(OBS_QUEUE_KEY, JSON.stringify({
      statuses: state?.statuses || {},
      notes: state?.notes || {},
      applyToModel: Boolean(state?.applyToModel),
    }));
  } catch { /* ignore storage errors */ }
}

export function confirmedObstructionsByReach(obsFC, queueState) {
  const counts = {};
  if (!obsFC?.features?.length || !queueState?.applyToModel) return counts;
  const statuses = queueState.statuses || {};
  for (const f of obsFC.features) {
    const p = f.properties || {};
    const st = statuses[p.id] || p.status || 'needs field verification';
    if (st === 'confirmed obstruction' && p.reach_id != null) {
      const rk = String(p.reach_id);
      counts[rk] = (counts[rk] || 0) + 1;
    }
  }
  return counts;
}

export async function renderRegistry(el, { map, lang = 'en', onTraceDrain, onShowLayer } = {}) {
  const kn = lang === 'kn';
  const [reg, miss, settles, assump, healthFC, connJson, bufFC, capFC, obsFC, retFC] = await Promise.all([
    loadJSON('drain_registry.geojson'),
    loadJSON('missing_roadside_drains.geojson'),
    loadJSON('settlements.geojson'),
    loadJSON('assumptions.json'),
    loadJSON('rajakaluve_health.geojson'),
    loadJSON('connectivity_audit.json'),
    loadJSON('buffer_pressure.geojson'),
    loadJSON('drain_capacity.geojson'),
    loadJSON('obstruction_candidates.geojson'),
    loadJSON('retention_candidates.geojson'),
  ]);
  if (!reg?.features?.length) {
    el.innerHTML = '<div class="notice">Drain registry not built yet. Run <code>python pipeline/build_drain_registry.py</code>.</div>';
    return;
  }

  const feats = reg.features;
  const subList = [...new Set(feats.map(f => f.properties.subbasin).filter(Boolean))].sort();
  const linkedCnt = feats.filter(f => f.properties.downstream_id != null).length;
  const noOwnerCnt = feats.filter(f => !f.properties.owner_agency || f.properties.owner_agency.includes('unknown')).length;
  const noInspCnt = feats.filter(f => f.properties.last_inspected == null).length;
  const regPlaceholders = (assump?.items || []).filter(i => ['registry', 'health', 'capacity', 'obstructions', 'retention'].includes(i.category));
  const defBufW = Number(assump?.items?.find(i => i.id === 'buffer_pressure_width_m')?.value ?? 50);

  el.innerHTML = `<h2>${kn ? 'ಕಾಲುವೆ ಜಾಲದ ಪಟ್ಟಿ (Registry)' : 'Drain Registry & Hydraulic Audit'}</h2>
    <div class="what-box">
      <b>${kn ? 'ಪೂರ್ಣ ಕಾಲುವೆ ನೋಂದಣಿ:' : 'Unified storm-drain network & carrying capacity'}</b>
      <p style="margin:4px 0 0">${kn
        ? 'ಎಲ್ಲಾ ಪ್ರಾಥಮಿಕ ಮತ್ತು ದ್ವಿತೀಯ ಕಾಲುವೆಗಳ ಸಂಪರ್ಕ ಪಟ್ಟಿ, ಆರೋಗ್ಯ ಸೂಚ್ಯಂಕ, ಸಾಮರ್ಥ್ಯ ಕೊರತೆ, ಸಂಪರ್ಕ ತಪಾಸಣೆ ಮತ್ತು ಬಫರ್ ಒತ್ತಡ.'
        : 'Browse the downhill drain DAG, inspect health stress & Manning capacity deficits, review connectivity breaks, and test buffer pressure widths.'}</p>
    </div>
    <div class="row no-print" style="flex-wrap:wrap;gap:6px;margin:8px 0" id="reg-subtabs">
      <button type="button" class="btn ghost reg-tab active" data-tab="table" style="padding:5px 10px;font-size:12px">Registry</button>
      <button type="button" class="btn ghost reg-tab" data-tab="health" style="padding:5px 10px;font-size:12px">Health Index</button>
      <button type="button" class="btn ghost reg-tab" data-tab="capacity" style="padding:5px 10px;font-size:12px">Capacity Deficit</button>
      <button type="button" class="btn ghost reg-tab" data-tab="conn" style="padding:5px 10px;font-size:12px">Connectivity</button>
      <button type="button" class="btn ghost reg-tab" data-tab="buffer" style="padding:5px 10px;font-size:12px">Buffer Pressure</button>
      <button type="button" class="btn ghost reg-tab" data-tab="queue" style="padding:5px 10px;font-size:12px">Verification Queue</button>
      <button type="button" class="btn ghost reg-tab" data-tab="retention" style="padding:5px 10px;font-size:12px">Retention &amp; Recharge</button>
    </div>

    <div id="reg-pane-table">
      <div class="kpis">
        <div class="kpi"><b>${feats.length}</b><span>mapped drain segments (${linkedCnt} snapped links)</span></div>
        <div class="kpi"><b>${(settles?.features || []).length}</b><span>settlement clusters · ${(miss?.features || []).length} OSM road gaps</span></div>
      </div>
      <div class="notice" style="padding:8px 10px">
        <b>Coverage gaps:</b> Owner unknown: <b>${noOwnerCnt}/${feats.length}</b> · Inspection date missing (<code>no record</code>): <b>${noInspCnt}/${feats.length}</b>.
        ${(miss?.features || []).length === 0 ? '<br><small class="muted">OSM roadside/highway layer: offline/unreachable during build — skipped (no fabricated road gaps).</small>' : ''}
      </div>
      <div class="plan-grid">
        <label><span>Search ID, name or ward</span><input id="reg-q" type="search" placeholder="e.g. P_0001, V200, Kengeri"></label>
        <label><span>Class</span>
          <select id="reg-cls">
            <option value="">All classes (${feats.length})</option>
            <option value="primary">primary (${feats.filter(f => f.properties.class === 'primary').length})</option>
            <option value="secondary">secondary (${feats.filter(f => f.properties.class === 'secondary').length})</option>
            <option value="tertiary_or_roadside">tertiary_or_roadside (${feats.filter(f => f.properties.class === 'tertiary_or_roadside').length})</option>
          </select>
        </label>
        <label><span>Sub-basin</span>
          <select id="reg-sub">
            <option value="">All sub-basins</option>
            ${subList.map(sb => `<option value="${sb}">${sb}</option>`).join('')}
          </select>
        </label>
        <label style="justify-content:flex-end"><span>Lake connection</span><span><input id="reg-lake" type="checkbox" style="width:auto;vertical-align:middle"> Connected to lake</span></label>
      </div>
      <div class="row" style="flex-wrap:wrap;gap:6px;margin:8px 0">
        <button id="reg-csv-btn" type="button" class="btn">Export CSV</button>
        <button id="reg-gj-btn" type="button" class="btn ghost">Export GeoJSON</button>
      </div>
      <details style="margin:6px 0"><summary>Registry &amp; health placeholders (${regPlaceholders.length}) <span class="badge Placeholder">placeholder</span></summary><div>
        <table><thead><tr><th>Parameter</th><th>Value</th><th>Unit</th></tr></thead><tbody>
          ${regPlaceholders.map(it => `<tr><td><small>${esc(it.name)}</small> <span class="badge Placeholder">placeholder</span></td><td><b>${it.value}</b></td><td><small class="muted">${esc(it.unit)}</small></td></tr>`).join('')}
        </tbody></table>
      </div></details>
      <div id="reg-table-wrap"></div>
    </div>

    <div id="reg-pane-health" hidden></div>
    <div id="reg-pane-capacity" hidden></div>
    <div id="reg-pane-conn" hidden></div>
    <div id="reg-pane-buffer" hidden></div>
    <div id="reg-pane-queue" hidden></div>
    <div id="reg-pane-retention" hidden></div>`;

  // Render (a) Rajakaluve Health Index
  const renderHealthPane = () => {
    const elH = el.querySelector('#reg-pane-health');
    const hFeats = healthFC?.features || [];
    if (!hFeats.length) {
      elH.innerHTML = '<div class="notice">Health index not built yet. Run <code>python pipeline/build_drain_health.py</code>.</div>';
      return;
    }
    const ranked = [...hFeats].sort((a, b) => b.properties.stress_index - a.properties.stress_index);
    const critN = ranked.filter(f => f.properties.health_tier === 'Critical').length;
    const highN = ranked.filter(f => f.properties.health_tier === 'High').length;
    elH.innerHTML = `
      <div class="kpis">
        <div class="kpi"><b>${critN} / ${highN}</b><span>Critical / High stress segments</span></div>
        <div class="kpi"><b>${ranked.length}</b><span>segments scored (0–1 equal weight)</span></div>
      </div>
      <p class="muted">Equal-weight average of three <code>0–1</code> scaled stress parts inside <b>${hFeats[0].properties.buffer_width_m} m</b> (<span class="badge Placeholder">placeholder</span>): (1) encroached edge share (<code>typology</code>), (2) bottlenecks/km, (3) built-up share.</p>
      <div style="max-height:44vh;overflow:auto">
        <table><thead><tr><th>Segment</th><th>Health</th><th>Encr / Bneck / Built</th></tr></thead><tbody>
          ${ranked.slice(0, 60).map(f => {
            const p = f.properties;
            const cls = p.health_tier === 'Critical' ? 'crit' : p.health_tier === 'High' ? 'high' : p.health_tier === 'Moderate' ? 'mod' : 'low';
            return `<tr class="click h-row" data-rid="${esc(p.id)}">
              <td><b>${esc(p.id)}</b> · ${esc(p.name)}<br><small class="muted">${esc(p.ward || 'not in our data')}</small></td>
              <td class="${cls}"><b>${p.health_score}/100</b><span class="tier ${cls}">${esc(p.health_tier)}</span><br><small class="muted">stress ${p.stress_index}</small></td>
              <td><small>${Math.round(p.encroached_share * 100)}% / ${p.bottlenecks_per_km}/km / ${Math.round(p.built_up_share * 100)}%</small></td>
            </tr>`;
          }).join('')}
        </tbody></table>
      </div>`;
    elH.querySelectorAll('.h-row').forEach(tr => {
      tr.onclick = () => {
        const f = ranked.find(x => x.properties.id === tr.dataset.rid);
        if (!f) return;
        const cs = f.geometry.coordinates;
        map.flyTo({ center: cs[Math.floor(cs.length / 2)], zoom: 14 });
        if (onTraceDrain) onTraceDrain(f.properties.id);
      };
    });
  };

  // Render (b) Connectivity Audit (counts + 5 clickable examples each)
  const renderConnPane = () => {
    const elC = el.querySelector('#reg-pane-conn');
    if (!connJson?.counts) {
      elC.innerHTML = '<div class="notice">Connectivity audit not built yet. Run <code>python pipeline/build_drain_health.py</code>.</div>';
      return;
    }
    const c = connJson.counts;
    const ex = connJson.examples || {};
    const section = (title, list) => `
      <h4>${esc(title)} (showing ${list.length} example${list.length === 1 ? '' : 's'})</h4>
      ${list.length ? `<div style="margin-bottom:8px"><table><thead><tr><th>Feature</th><th>Evidence / distance</th></tr></thead><tbody>
        ${list.map(it => `<tr class="click conn-row" data-lat="${it.lat}" data-lon="${it.lon}">
          <td><b>${esc(it.name)}</b>${it.ward ? `<br><small class="muted">${esc(it.ward)}</small>` : ''}</td>
          <td><small>${esc(it.detail)}</small></td>
        </tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">None found in current audit.</p>'}`;

    elC.innerHTML = `
      <div class="kpis">
        <div class="kpi"><b>${c.orphan_lakes}</b><span>orphan existing lakes</span></div>
        <div class="kpi"><b>${c.dead_end_drains} / ${c.broken_links}</b><span>dead-end drains / broken links</span></div>
      </div>
      <p class="muted">Tap any example below to fly to the junction on the map for verification.</p>
      ${section('Orphan existing lakes', ex.orphan_lakes || [])}
      ${section('Dead-end drains', ex.dead_end_drains || [])}
      ${section('Broken / cyclic links', ex.broken_links || [])}`;
    elC.querySelectorAll('.conn-row').forEach(tr => {
      tr.onclick = () => map.flyTo({ center: [+tr.dataset.lon, +tr.dataset.lat], zoom: 15 });
    });
  };

  // Render (c) Buffer Pressure view with editable width + legal challenge notice
  const renderBufferPane = () => {
    const elB = el.querySelector('#reg-pane-buffer');
    const bFeats = bufFC?.features || [];
    if (!bFeats.length) {
      elB.innerHTML = '<div class="notice">Buffer pressure data not built yet. Run <code>python pipeline/build_drain_health.py</code>.</div>';
      return;
    }
    elB.innerHTML = `
      <div class="notice" style="border-color:var(--red);background:#fdecea">
        <b>Legal caveat:</b> Buffer rules are under legal challenge and may change. Width below is an editable placeholder scenario, not an enforceable boundary.
      </div>
      <label class="lrow" style="margin:8px 0">Buffer width (<span class="badge Placeholder">placeholder</span>): <b id="buf-w-val">${Math.round(defBufW)}</b> m
        <input id="buf-w-slider" type="range" min="15" max="100" step="5" value="${Math.round(defBufW)}" style="width:140px;margin-left:auto">
      </label>
      <div id="buf-out"></div>`;

    const stops = [15, 30, 50, 75, 100];
    const interpMetric = (widthsObj, targetW) => {
      const w = Math.max(15, Math.min(100, targetW));
      let lo = 15, hi = 100;
      for (let i = 0; i < stops.length - 1; i++) {
        if (w >= stops[i] && w <= stops[i + 1]) { lo = stops[i]; hi = stops[i + 1]; break; }
      }
      const a = widthsObj?.[`w${lo}`] || { built_share: 0, built_ha: 0, bottlenecks: 0 };
      const b = widthsObj?.[`w${hi}`] || a;
      const t = hi === lo ? 0 : (w - lo) / (hi - lo);
      return {
        built_share: a.built_share + t * (b.built_share - a.built_share),
        built_ha: a.built_ha + t * (b.built_ha - a.built_ha),
        bottlenecks: Math.round(a.bottlenecks + t * (b.bottlenecks - a.bottlenecks)),
      };
    };

    const updateBuf = () => {
      const w = +elB.querySelector('#buf-w-slider').value;
      elB.querySelector('#buf-w-val').textContent = w;
      let totalBuiltHa = 0;
      let highPressCnt = 0;
      const scored = bFeats.map(f => {
        const m = interpMetric(f.properties.widths, w);
        totalBuiltHa += m.built_ha;
        if (m.built_share >= 0.5) highPressCnt++;
        const col = m.built_share >= 0.7 ? '#8b0000' : m.built_share >= 0.5 ? '#d7301f' : m.built_share >= 0.25 ? '#c47f17' : '#2b6f9e';
        return { f, ...m, col };
      }).sort((x, y) => y.built_share - x.built_share || y.built_ha - x.built_ha);

      if (map.getSource('buffer_pressure')) {
        map.getSource('buffer_pressure').setData({
          type: 'FeatureCollection',
          features: scored.map(x => ({ ...x.f, properties: { ...x.f.properties, pressure_color: x.col } })),
        });
      }

      elB.querySelector('#buf-out').innerHTML = `
        <div class="kpis">
          <div class="kpi"><b>${fmt(totalBuiltHa, 1)} ha</b><span>built-up area inside ${w} m buffer</span></div>
          <div class="kpi"><b>${highPressCnt} / ${scored.length}</b><span>segments &gt;= 50% built-up</span></div>
        </div>
        <div style="max-height:38vh;overflow:auto">
          <table><thead><tr><th>Drain segment</th><th>Built-up at ${w} m</th><th>Area / Bnecks</th></tr></thead><tbody>
            ${scored.slice(0, 60).map(x => {
              const p = x.f.properties;
              const cls = x.built_share >= 0.5 ? 'crit' : x.built_share >= 0.25 ? 'mod' : 'low';
              return `<tr class="click buf-row" data-rid="${esc(p.id)}">
                <td><b>${esc(p.id)}</b> · ${esc(p.name)}<br><small class="muted">${esc(p.ward || 'not in our data')}</small></td>
                <td class="${cls}"><b>${Math.round(x.built_share * 100)}%</b></td>
                <td><small>${fmt(x.built_ha, 1)} ha · ${x.bottlenecks} bnecks</small></td>
              </tr>`;
            }).join('')}
          </tbody></table>
        </div>`;
      elB.querySelectorAll('.buf-row').forEach(tr => {
        tr.onclick = () => {
          const item = scored.find(x => x.f.properties.id === tr.dataset.rid);
          if (!item) return;
          const cs = item.f.geometry.coordinates;
          map.flyTo({ center: cs[Math.floor(cs.length / 2)], zoom: 14 });
        };
      });
    };
    elB.querySelector('#buf-w-slider').oninput = updateBuf;
    updateBuf();
  };

  const renderCapacityPane = () => {
    const elCap = el.querySelector('#reg-pane-capacity');
    if (!capFC?.features?.length) {
      elCap.innerHTML = '<div class="notice">Capacity dataset not built yet. Run <code>python pipeline/build_drain_capacity.py</code>.</div>';
      return;
    }
    elCap.innerHTML = `
      <div class="notice" style="padding:8px 10px">
        <b>Indicative only until real cross-sections are surveyed.</b> Cross-sections, lining Manning <i>n</i>, Rational <i>C</i>, and sewage share are placeholders; sensitivity runs ±30% roughness &amp; cross-section variants.
      </div>
      <div class="plan-grid">
        <label><span>Rainfall scenario: <b id="cap-rain-val">90</b> mm/day</span><input id="cap-rain" type="range" min="40" max="200" step="10" value="90"></label>
        <label><span>Sewage share of capacity: <b id="cap-sewage-val">0</b>% <span class="badge Placeholder">placeholder</span></span><input id="cap-sewage" type="range" min="0" max="40" step="5" value="0"></label>
      </div>
      <div id="cap-out"></div>`;

    const updateCap = () => {
      const rainMm = +elCap.querySelector('#cap-rain').value;
      const sewageSharePct = +elCap.querySelector('#cap-sewage').value;
      elCap.querySelector('#cap-rain-val').textContent = rainMm;
      elCap.querySelector('#cap-sewage-val').textContent = sewageSharePct;

      const evalRes = evaluateDrainDeficits(capFC, { rainMm, sewageSharePct, assumptions: assump });
      const segs = evalRes.segments;
      const robN = segs.filter(s => s.deficit_label === 'robust').length;
      const posN = segs.filter(s => s.deficit_label === 'possible').length;
      const sumDem = segs.reduce((a, s) => a + s.demand_m3s, 0);
      const sumCap = segs.reduce((a, s) => a + s.capacity_m3s, 0);
      const exceeded = segs.filter(s => s.deficit_label !== 'none').sort((a, b) => b.deficit_ratio - a.deficit_ratio);

      if (map.getSource('capacity_deficit')) {
        const byIdSeg = new Map(segs.map(s => [s.id, s]));
        map.getSource('capacity_deficit').setData({
          type: 'FeatureCollection',
          features: capFC.features.map(f => {
            const s = byIdSeg.get(f.properties.id);
            return s ? { ...f, properties: { ...f.properties, deficit_color: s.deficit_color, deficit_label: s.deficit_label, deficit_ratio: s.deficit_ratio } } : f;
          }),
        });
      }

      elCap.querySelector('#cap-out').innerHTML = `
        <div class="kpis">
          <div class="kpi"><b>${robN} / ${posN}</b><span>robust / possible deficit segments (±30% test)</span></div>
          <div class="kpi"><b>${fmt(sumDem, 0)} / ${fmt(sumCap, 0)} m³/s</b><span>summed peak demand vs Manning capacity</span></div>
        </div>
        <p class="muted">Method: <code>${esc(segs[0]?.catchment_method || 'nearest_drain_in_subbasin')}</code>. Showing <b>${exceeded.length}</b> segments where Rational peak runoff exceeds capacity (or -30% variant):</p>
        <div style="max-height:38vh;overflow:auto">
          <table><thead><tr><th>Segment (slope / lining)</th><th>Demand / Cap</th><th>Deficit (±30%)</th></tr></thead><tbody>
            ${exceeded.slice(0, 60).map(s => {
              const cls = s.deficit_label === 'robust' ? 'crit' : 'mod';
              return `<tr class="click cap-row" data-rid="${esc(s.id)}">
                <td><b>${esc(s.id)}</b> · ${esc(s.name)}<br><small class="muted">${esc(s.ward || 'not in our data')} · S=${s.slope} · ${esc(s.lining_type)}</small></td>
                <td><b>${fmt(s.demand_m3s, 1)}</b> / ${fmt(s.capacity_m3s, 1)} m³/s<br><small class="muted">[${fmt(s.capacity_low_m3s, 1)}–${fmt(s.capacity_high_m3s, 1)}]</small></td>
                <td class="${cls}"><b>${s.deficit_ratio}×</b><span class="tier ${cls}">${esc(s.deficit_label)}</span></td>
              </tr>`;
            }).join('')}
          </tbody></table>
        </div>`;

      elCap.querySelectorAll('.cap-row').forEach(tr => {
        tr.onclick = () => {
          const f = capFC.features.find(x => x.properties.id === tr.dataset.rid);
          if (!f) return;
          const cs = f.geometry.coordinates;
          map.flyTo({ center: cs[Math.floor(cs.length / 2)], zoom: 14 });
          if (onTraceDrain) onTraceDrain(f.properties.id);
        };
      });
    };
    elCap.querySelector('#cap-rain').oninput = updateCap;
    elCap.querySelector('#cap-sewage').oninput = updateCap;
    updateCap();
  };

  const renderQueuePane = () => {
    const elQ = el.querySelector('#reg-pane-queue');
    if (!obsFC?.features?.length) {
      elQ.innerHTML = '<div class="notice">Obstruction candidates not built yet. Run <code>python pipeline/build_obstructions.py</code>.</div>';
      return;
    }
    let qState = loadObsQueueState();
    const meta = obsFC.metadata || {};
    const allObs = obsFC.features;

    elQ.innerHTML = `
      <div class="notice" style="padding:8px 10px">
        <b>Field verification &amp; uncomputed data gaps:</b> Crossings without bridge/culvert OSM tags are labelled <code>crossing, structure unknown</code>.
        <ul style="margin:4px 0 0;padding-left:18px">
          <li><b>Checklist data gap — Inlet adequacy:</b> not computed (no kerb inlet, grating, or catch-pit inventory in our datasets — record on field inspection).</li>
        </ul>
      </div>
      <div id="obs-kpis"></div>
      <label class="lrow" style="margin:6px 0"><input id="obs-apply-toggle" type="checkbox" ${qState.applyToModel ? 'checked' : ''} style="width:auto"> <span>Apply confirmed obstructions as capacity penalty in Simulator &amp; Plan model <span class="badge Placeholder">placeholder</span></span></label>
      <div class="plan-grid">
        <label style="grid-column:1/-1"><span>Search road, drain ID or ward</span><input id="obs-q" type="text" placeholder="e.g. Karantha, OBS_0001, S_0143, Kengeri"></label>
        <label><span>Status</span>
          <select id="obs-status-filter">
            <option value="">All statuses</option>
            <option value="needs field verification">To verify (needs field verification)</option>
            <option value="verified OK">Verified OK</option>
            <option value="confirmed obstruction">Confirmed obstruction</option>
          </select>
        </label>
        <label><span>Flag / Structure</span>
          <select id="obs-flag-filter">
            <option value="">All flags</option>
            <option value="within_30m_audited_culvert">Within 30 m of audited culvert</option>
            <option value="built_up_on_centreline">Built-up centreline (possibly covered)</option>
            <option value="on_capacity_deficit_segment">On capacity-deficit segment</option>
            <option value="crossing, structure unknown">Structure: crossing, structure unknown</option>
            <option value="bridge">Structure: bridge</option>
          </select>
        </label>
      </div>
      <div class="row no-print" style="flex-wrap:wrap;gap:6px;margin:8px 0">
        <button id="obs-export-btn" type="button" class="btn ghost">Export Queue JSON</button>
        <button id="obs-import-btn" type="button" class="btn ghost">Import Queue JSON</button>
        <input id="obs-import-file" type="file" accept=".json,application/json" hidden>
      </div>
      <div id="obs-list-wrap" style="max-height:42vh;overflow:auto"></div>`;

    const syncMapAndKpis = () => {
      const counts = { verify: 0, ok: 0, confirmed: 0 };
      const updatedFeats = allObs.map(f => {
        const p = f.properties;
        const st = qState.statuses[p.id] || p.status || 'needs field verification';
        if (st === 'confirmed obstruction') counts.confirmed++;
        else if (st === 'verified OK') counts.ok++;
        else counts.verify++;
        return { ...f, properties: { ...p, status: st, field_notes: qState.notes[p.id] || '' } };
      });
      if (map.getSource('obstruction_candidates')) {
        map.getSource('obstruction_candidates').setData({ type: 'FeatureCollection', features: updatedFeats });
      }
      elQ.querySelector('#obs-kpis').innerHTML = `
        <div class="kpis">
          <div class="kpi"><b>${allObs.length}</b><span>flagged candidates (${meta.deduplicated_crossings ?? allObs.length} road crossings)</span></div>
          <div class="kpi"><b>${counts.verify} / ${counts.ok} / ${counts.confirmed}</b><span>to verify / verified OK / confirmed</span></div>
        </div>
        <p class="muted" style="margin:2px 0 6px">Crossings breakdown: <b>${meta.structure_breakdown_all_crossings?.bridge ?? 0}</b> bridge · <b>${meta.structure_breakdown_all_crossings?.culvert ?? 0}</b> culvert · <b>${meta.structure_breakdown_all_crossings?.['crossing, structure unknown'] ?? 0}</b> crossing, structure unknown.</p>`;
    };

    const renderQueueTable = () => {
      syncMapAndKpis();
      const q = elQ.querySelector('#obs-q').value.trim().toLowerCase();
      const stFilt = elQ.querySelector('#obs-status-filter').value;
      const flFilt = elQ.querySelector('#obs-flag-filter').value;
      const filtered = allObs.filter(f => {
        const p = f.properties;
        const st = qState.statuses[p.id] || p.status || 'needs field verification';
        if (stFilt && st !== stFilt) return false;
        if (flFilt) {
          if (flFilt === 'crossing, structure unknown' || flFilt === 'bridge') {
            if (p.structure_type !== flFilt) return false;
          } else if (!(p.flags || []).includes(flFilt)) {
            return false;
          }
        }
        if (q) {
          const hay = `${p.id} ${p.drain_id} ${p.drain_name} ${p.road_name} ${p.ward} ${p.reason}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const shown = filtered.slice(0, 80);
      elQ.querySelector('#obs-list-wrap').innerHTML = `
        <p class="muted" style="margin:4px 0">Showing <b>${shown.length}</b> of <b>${filtered.length}</b> matching candidates:</p>
        <table><thead><tr><th>Candidate &amp; Evidence</th><th>Status &amp; Field Notes</th></tr></thead><tbody>
          ${shown.map(f => {
            const p = f.properties;
            const st = qState.statuses[p.id] || p.status || 'needs field verification';
            const note = qState.notes[p.id] || '';
            return `<tr class="obs-row" data-oid="${esc(p.id)}">
              <td class="click obs-fly" data-oid="${esc(p.id)}">
                <b>${esc(p.id)}</b> · <code>${esc(p.drain_id)}</code> · <span class="badge">${esc(p.structure_type)}</span><br>
                <b>${esc(p.road_name)}</b> <small class="muted">(${esc(p.ward)})</small><br>
                <small class="muted">${esc(p.reason)}</small><br>
                <small class="muted">Gaps: ${esc((p.checklist_gaps || ['inlet adequacy']).join(', '))}</small>
              </td>
              <td>
                <select class="obs-status-sel" data-oid="${esc(p.id)}" aria-label="Verification status for ${esc(p.id)}" style="width:100%;margin-bottom:4px">
                  <option value="needs field verification" ${st === 'needs field verification' ? 'selected' : ''}>To verify</option>
                  <option value="verified OK" ${st === 'verified OK' ? 'selected' : ''}>Verified OK</option>
                  <option value="confirmed obstruction" ${st === 'confirmed obstruction' ? 'selected' : ''}>Confirmed obstruction</option>
                </select>
                <input class="obs-note-inp" type="text" data-oid="${esc(p.id)}" value="${esc(note)}" placeholder="Field notes..." aria-label="Notes for ${esc(p.id)}" style="width:100%">
              </td>
            </tr>`;
          }).join('')}
        </tbody></table>`;

      elQ.querySelectorAll('.obs-fly').forEach(td => {
        td.onclick = () => {
          const f = allObs.find(x => x.properties.id === td.dataset.oid);
          if (!f) return;
          map.flyTo({ center: f.geometry.coordinates, zoom: 15 });
          if (onTraceDrain) onTraceDrain(f.properties.drain_id);
        };
      });
      elQ.querySelectorAll('.obs-status-sel').forEach(sel => {
        sel.onchange = () => {
          qState.statuses[sel.dataset.oid] = sel.value;
          saveObsQueueState(qState);
          syncMapAndKpis();
        };
      });
      elQ.querySelectorAll('.obs-note-inp').forEach(inp => {
        inp.onchange = () => {
          qState.notes[inp.dataset.oid] = inp.value;
          saveObsQueueState(qState);
        };
      });
    };

    elQ.querySelector('#obs-apply-toggle').onchange = e => {
      qState.applyToModel = Boolean(e.target.checked);
      saveObsQueueState(qState);
    };
    elQ.querySelector('#obs-q').oninput = renderQueueTable;
    elQ.querySelector('#obs-status-filter').onchange = renderQueueTable;
    elQ.querySelector('#obs-flag-filter').onchange = renderQueueTable;

    elQ.querySelector('#obs-export-btn').onclick = () => {
      const payload = {
        exported_at: new Date().toISOString(),
        applyToModel: Boolean(qState.applyToModel),
        checklist_gaps: ['inlet adequacy'],
        items: allObs.map(f => {
          const p = f.properties;
          return {
            id: p.id,
            drain_id: p.drain_id,
            reach_id: p.reach_id,
            structure_type: p.structure_type,
            status: qState.statuses[p.id] || p.status || 'needs field verification',
            notes: qState.notes[p.id] || '',
          };
        }),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'obstruction_verification_queue.json';
      a.click();
      URL.revokeObjectURL(a.href);
    };

    const fileInput = elQ.querySelector('#obs-import-file');
    elQ.querySelector('#obs-import-btn').onclick = () => fileInput.click();
    fileInput.onchange = async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const items = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : []);
        for (const it of items) {
          if (!it?.id) continue;
          if (['needs field verification', 'verified OK', 'confirmed obstruction'].includes(it.status)) {
            qState.statuses[it.id] = it.status;
          }
          if (typeof it.notes === 'string') qState.notes[it.id] = it.notes;
        }
        if (typeof parsed?.applyToModel === 'boolean') {
          qState.applyToModel = parsed.applyToModel;
          elQ.querySelector('#obs-apply-toggle').checked = qState.applyToModel;
        }
        saveObsQueueState(qState);
        renderQueueTable();
      } catch { /* ignore invalid JSON */ }
      fileInput.value = '';
    };

    renderQueueTable();
  };

  const renderRetentionPane = () => {
    const elRet = el.querySelector('#reg-pane-retention');
    if (!retFC?.features?.length) {
      elRet.innerHTML = '<div class="notice">Retention &amp; recharge sites not built yet. Run <code>python pipeline/build_retention_candidates.py</code>.</div>';
      return;
    }
    const meta = retFC.metadata || {};
    const allSites = retFC.features;

    elRet.innerHTML = `
      <div class="what-box" style="margin-bottom:8px">
        <b>Co-benefit — Stormwater as a resource:</b>
        <p style="margin:4px 0 0">Detaining and infiltrating clean stormwater off-channel cuts downstream flood peaks while recharging shallow aquifers and irrigating urban blue-green spaces. All depths, infiltration factors, and fills/yr are <b>indicative placeholders</b>.</p>
      </div>
      <div class="kpis">
        <div class="kpi"><b>${allSites.length}</b><span>open non-built sites (${fmt(meta.total_open_area_ha, 1)} ha, ESZ: ${meta.in_ecosensitive_zone ?? 0})</span></div>
        <div class="kpi"><b>${fmt(meta.total_storage_ml, 1)} ML · ${fmt(meta.total_indicative_recharge_ml_yr, 1)} ML/yr</b><span>indicative detention storage &amp; annual recharge <span class="badge Placeholder">placeholder</span></span></div>
      </div>
      <div class="notice" style="padding:8px 10px;margin:6px 0">
        <b>Mandatory safety gates on every site:</b>
        <ul style="margin:4px 0 0;padding-left:18px">
          <li>Recharge <b>only from clean stormwater</b>.</li>
          <li><b>Water quality unknown, test before recharge</b> when the inflow drain may carry sewage or greywater.</li>
          <li><b>Needs hydrogeological check (water table and soil)</b> — no groundwater depth or soil infiltration data exists in this model.</li>
        </ul>
      </div>
      <div class="plan-grid">
        <label style="grid-column:1/-1"><span>Search site, ward or drain</span><input id="ret-q" type="text" placeholder="e.g. Lake, Park, Peenya, RET_0001"></label>
        <label><span>Land type</span>
          <select id="ret-lt">
            <option value="">All land types (${allSites.length})</option>
            <option value="lost_lake_bed">Lost lake bed (${meta.by_land_type?.lost_lake_bed ?? 0})</option>
            <option value="park">Park (${meta.by_land_type?.park ?? 0})</option>
            <option value="wc_grassland">WorldCover grassland (${meta.by_land_type?.wc_grassland ?? 0})</option>
            <option value="wc_bare">WorldCover bare/open (${meta.by_land_type?.wc_bare ?? 0})</option>
            <option value="wc_shrub">WorldCover shrubland (${meta.by_land_type?.wc_shrub ?? 0})</option>
          </select>
        </label>
        <label><span>Suggested design</span>
          <select id="ret-st">
            <option value="">All designs</option>
            <option value="detention or retention pond">Detention / retention pond (${meta.by_suggested_type?.['detention or retention pond'] ?? 0})</option>
            <option value="recharge well or trench">Recharge well / trench (${meta.by_suggested_type?.['recharge well or trench'] ?? 0})</option>
            <option value="bioswale or porous strip">Bioswale / porous strip (${meta.by_suggested_type?.['bioswale or porous strip'] ?? 0})</option>
          </select>
        </label>
      </div>
      <div id="ret-table-wrap" style="max-height:42vh;overflow:auto;margin-top:6px"></div>`;

    const renderRetList = () => {
      const q = elRet.querySelector('#ret-q').value.trim().toLowerCase();
      const lt = elRet.querySelector('#ret-lt').value;
      const st = elRet.querySelector('#ret-st').value;
      const filtered = allSites.filter(f => {
        const p = f.properties;
        if (lt && p.land_type !== lt) return false;
        if (st && p.suggested_type !== st) return false;
        if (q) {
          const hay = `${p.id} ${p.name} ${p.ward} ${p.nearest_drain_id || ''} ${p.suggested_type}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const shown = filtered.slice(0, 80);
      elRet.querySelector('#ret-table-wrap').innerHTML = `
        <p class="muted" style="margin:4px 0">Showing <b>${shown.length}</b> of <b>${filtered.length}</b> scored candidates (sorted by closeness, model overflow drop, open area, land type &amp; slope):</p>
        <table><thead><tr><th>Site &amp; Suggested Design</th><th>Storage / Recharge (Indicative)</th><th>Score &amp; Safety</th></tr></thead><tbody>
          ${shown.map(f => {
            const p = f.properties;
            const cls = p.composite_score >= 65 ? 'crit' : p.composite_score >= 45 ? 'mod' : 'low';
            return `<tr class="click ret-row" data-sid="${esc(p.id)}">
              <td>
                <b>${esc(p.id)}</b> · ${esc(p.name)}<br>
                <span class="badge">${esc(p.suggested_type)}</span> <small class="muted">${esc(p.land_type)} · ${p.open_area_ha} ha open · slope ${p.slope_deg}°</small><br>
                <small class="muted">${esc(p.ward)} · ${p.dist_to_deficit_m} m to deficit/overflow${p.in_ecosensitive_zone ? ` · <b>${esc(p.ecosensitive_flag)}</b>` : ''}</small>
              </td>
              <td>
                <b>${fmt(p.storage_ml, 2)} ML</b> storage<br>
                <small class="muted">${fmt(p.indicative_recharge_ml_yr, 2)} ML/yr recharge · model -${fmt(p.model_overflow_reduction_ml, 2)} ML ov</small>
              </td>
              <td class="${cls}">
                <b>${p.composite_score}</b>/100<br>
                <small class="muted">${esc((p.safety_flags || []).join('; '))}</small>
              </td>
            </tr>`;
          }).join('')}
        </tbody></table>`;

      elRet.querySelectorAll('.ret-row').forEach(tr => {
        tr.onclick = () => {
          const f = allSites.find(x => x.properties.id === tr.dataset.sid);
          if (!f) return;
          map.flyTo({ center: [f.properties.lon, f.properties.lat], zoom: 15 });
          if (onTraceDrain && f.properties.nearest_drain_id) onTraceDrain(f.properties.nearest_drain_id);
        };
      });
    };

    elRet.querySelector('#ret-q').oninput = renderRetList;
    elRet.querySelector('#ret-lt').onchange = renderRetList;
    elRet.querySelector('#ret-st').onchange = renderRetList;
    renderRetList();
  };

  renderHealthPane();
  renderCapacityPane();
  renderConnPane();
  renderBufferPane();
  renderQueuePane();
  renderRetentionPane();

  el.querySelectorAll('.reg-tab').forEach(btn => {
    btn.onclick = async () => {
      const tab = btn.dataset.tab;
      el.querySelectorAll('.reg-tab').forEach(b => b.classList.toggle('active', b === btn));
      for (const t of ['table', 'health', 'capacity', 'conn', 'buffer', 'queue', 'retention']) {
        el.querySelector(`#reg-pane-${t}`).hidden = t !== tab;
      }
      if (onShowLayer) {
        await onShowLayer(
          tab === 'health' ? 'rajakaluve_health'
            : tab === 'capacity' ? 'capacity_deficit'
              : tab === 'conn' ? 'connectivity_audit'
                : tab === 'buffer' ? 'buffer_pressure'
                  : tab === 'queue' ? 'obstruction_candidates'
                    : tab === 'retention' ? 'retention_candidates'
                      : 'drain_registry'
        );
      }
    };
  });

  let currentList = feats;
  const csvCell = v => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const applyFilter = () => {
    const q = el.querySelector('#reg-q').value.trim().toLowerCase();
    const cls = el.querySelector('#reg-cls').value;
    const sub = el.querySelector('#reg-sub').value;
    const onlyLake = el.querySelector('#reg-lake').checked;

    currentList = feats.filter(f => {
      const p = f.properties;
      if (cls && p.class !== cls) return false;
      if (sub && String(p.subbasin) !== sub) return false;
      if (onlyLake && !(p.connected_lake_ids && p.connected_lake_ids.length)) return false;
      if (q) {
        const hay = `${p.id} ${p.name} ${p.drain_num || ''} ${p.ward || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const show = currentList.slice(0, 80);
    el.querySelector('#reg-table-wrap').innerHTML = `
      <p class="muted">Showing <b>${show.length}</b> of <b>${currentList.length}</b> segments. Click a row to zoom &amp; trace upstream/downstream.</p>
      <div style="max-height:36vh;overflow:auto">
        <table><thead><tr><th>ID / Class</th><th>Drain / Ward</th><th>Links</th><th>Status</th></tr></thead><tbody>
          ${show.map(f => {
            const p = f.properties;
            const upN = (p.upstream_ids || []).length;
            return `<tr class="click reg-row" data-rid="${esc(p.id)}">
              <td><b>${esc(p.id)}</b><br><small class="muted">${esc(p.class)}</small></td>
              <td>${esc(p.name)}<br><small class="muted">${esc(p.ward || 'not in our data')} · ${fmt(p.length_m, 0)} m</small></td>
              <td><small>↑${upN} · ↓${esc(p.downstream_id || 'outlet')}</small></td>
              <td><small class="muted">${esc(p.owner_agency)}<br>insp: ${p.last_inspected || 'no record'}</small></td>
            </tr>`;
          }).join('')}
        </tbody></table>
      </div>`;

    el.querySelectorAll('.reg-row').forEach(tr => {
      tr.onclick = () => {
        const f = feats.find(x => x.properties.id === tr.dataset.rid);
        if (!f) return;
        const cs = f.geometry.coordinates;
        const mid = cs[Math.floor(cs.length / 2)];
        map.flyTo({ center: mid, zoom: 14 });
        if (onTraceDrain) onTraceDrain(f.properties.id);
      };
    });
  };

  el.querySelector('#reg-q').oninput = applyFilter;
  el.querySelector('#reg-cls').onchange = applyFilter;
  el.querySelector('#reg-sub').onchange = applyFilter;
  el.querySelector('#reg-lake').onchange = applyFilter;

  el.querySelector('#reg-csv-btn').onclick = () => {
    const hdr = ['id', 'class', 'name', 'length_m', 'subbasin', 'ward', 'upstream_count', 'downstream_id', 'connected_lakes', 'owner_agency', 'last_inspected', 'source', 'data_confidence'];
    const lines = [hdr.join(',')];
    for (const f of currentList) {
      const p = f.properties;
      lines.push([
        p.id, p.class, p.name, p.length_m, p.subbasin, p.ward,
        (p.upstream_ids || []).length, p.downstream_id || '', (p.connected_lake_ids || []).length,
        p.owner_agency, p.last_inspected || 'no record', p.source, p.data_confidence,
      ].map(csvCell).join(','));
    }
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'vrishabhavati_drain_registry.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  el.querySelector('#reg-gj-btn').onclick = () => {
    const fc = { type: 'FeatureCollection', features: currentList };
    const blob = new Blob([JSON.stringify(fc)], { type: 'application/geo+json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'vrishabhavati_drain_registry.geojson';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  applyFilter();
}

export async function renderMaintenance(el, { map, lang = 'en', onTraceDrain } = {}) {
  const kn = lang === 'kn';
  const [reg, healthFC, capFC, wardsFC, casc, assump] = await Promise.all([
    loadJSON('drain_registry.geojson'),
    loadJSON('rajakaluve_health.geojson'),
    loadJSON('drain_capacity.geojson'),
    loadJSON('wards.geojson'),
    loadJSON('cascade.json'),
    loadJSON('assumptions.json'),
  ]);
  if (!reg?.features?.length || !casc?.nodes?.length) {
    el.innerHTML = '<div class="notice">Maintenance view requires Drain Registry and Cascade data.</div>';
    return;
  }

  const healthById = new Map((healthFC?.features || []).map(f => [f.properties.id, f.properties]));
  const capById = new Map((capFC?.features || []).map(f => [f.properties.id, f.properties]));
  const geomById = new Map(reg.features.map(f => [f.properties.id, f.geometry]));

  const segments = reg.features.map(f => {
    const p = f.properties;
    const h = healthById.get(p.id) || {};
    const c = capById.get(p.id) || {};
    return {
      ...p,
      health_index: h.stress_index ?? h.health_index ?? 0,
      bottlenecks_count: h.bottlenecks_count ?? 0,
      reach_id: c.reach_id ?? null,
    };
  });

  const graph = buildCascadeGraph(casc);
  const { deltaByReach } = computeReachCriticalityMap(casc, graph, {
    rainMm: 90,
    assumptions: assump,
    drainCapacityData: capFC,
  });
  const wardBlockages = buildWardReportedBlockages(wardsFC);
  let records = loadMaintenanceRecords();
  const todayIso = new Date().toISOString().slice(0, 10);

  el.innerHTML = `<h2>${kn ? 'ಕಾಲುವೆ ನಿರ್ವಹಣೆ ಮತ್ತು ತಪಾಸಣೆ' : 'Maintenance & Inspection Priority'}</h2>
    <div class="what-box">
      <b>${kn ? 'ಪೂರ್ವ ಮತ್ತು ನಂತರದ ಮಳೆಗಾಲ ನಿರ್ವಹಣೆ:' : 'What is this view?'}</b>
      <p style="margin:4px 0 0">${kn
        ? 'ನಿರ್ವಹಣಾ ದಾಖಲೆಗಳು (desilting, waste removal, wall repair, vegetation) ಬ್ರೌಸರ್‌ನ localStorage ನಲ್ಲಿ ಉಳಿಯುತ್ತವೆ (ಬ್ಯಾಕ್‌ಎಂಡ್ ಇಲ್ಲದೆ JSON/CSV ರಫ್ತು-ಆಮದು ಲಭ್ಯ). ದೂರು ಅವಧಿ: ಜನವರಿ–ಜೂನ್ 2025.'
        : 'Log drain maintenance offline in browser localStorage (no backend required; export/import JSON or CSV), inspect Jan–Jun 2025 ward blockages and complaints, and rank the Top 20 segments by risk-based inspection priority.'}</p>
    </div>

    <div id="maint-finding" class="notice" style="padding:8px 10px"></div>

    <section class="plan-box" style="margin-top:8px">
      <h3>1. Top 20 Inspection Priority Ranking</h3>
      <p class="muted" style="margin:2px 0 6px">Formula: <code>downstream criticality (model overflow increase if blocked) × condition (health index) × reports (audit bottlenecks + Jan–Jun 2025 complaints) × days since inspection (unknown = max)</code>.</p>
      <div id="maint-top20-wrap" style="max-height:38vh;overflow:auto"></div>
    </section>

    <section class="plan-box" style="margin-top:10px">
      <h3>2. Maintenance Logbook (Offline localStorage · JSON / CSV)</h3>
      <form id="maint-form" class="plan-grid no-print">
        <label style="grid-column:1/-1"><span>Drain segment</span>
          <select id="maint-drain">
            ${segments.map(s => `<option value="${esc(s.id)}" data-ward="${esc(s.ward || '')}">${esc(s.id)} · ${esc(s.name)} (${esc(s.ward || 'not in our data')})</option>`).join('')}
          </select>
        </label>
        <label><span>Work type</span>
          <select id="maint-type">
            ${MAINTENANCE_TYPES.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
          </select>
        </label>
        <label><span>Monsoon flag</span>
          <select id="maint-phase">
            ${MONSOON_PHASES.map(ph => `<option value="${esc(ph)}">${esc(ph)}</option>`).join('')}
          </select>
        </label>
        <label><span>Date</span><input id="maint-date" type="date" value="${todayIso}" required></label>
        <label><span>Inspector</span><input id="maint-inspector" type="text" placeholder="e.g. Ward AE / Team A" required></label>
        <label><span>Before condition</span><input id="maint-before" type="text" placeholder="e.g. heavily silted / waste choked"></label>
        <label><span>After condition</span><input id="maint-after" type="text" placeholder="e.g. flowing / clear"></label>
        <label style="grid-column:1/-1"><span>Notes</span><input id="maint-notes" type="text" placeholder="Observations, debris volume, follow-up..."></label>
        <div class="row" style="grid-column:1/-1;gap:6px;flex-wrap:wrap">
          <button id="maint-save-btn" type="submit" class="btn">Save Maintenance Record</button>
          <button id="maint-export-json" type="button" class="btn ghost">Export JSON</button>
          <button id="maint-export-csv" type="button" class="btn ghost">Export CSV</button>
          <button id="maint-import-btn" type="button" class="btn ghost">Import JSON / CSV</button>
          <input id="maint-import-file" type="file" accept=".json,.csv,application/json,text/csv" hidden>
        </div>
      </form>
      <div id="maint-records-wrap" style="margin-top:8px;max-height:28vh;overflow:auto"></div>
    </section>

    <section class="plan-box" style="margin-top:10px">
      <h3>3. Reported Blockages &amp; Complaints per Ward</h3>
      <p class="muted" style="margin:2px 0 6px"><b>Complaint period: Jan–Jun 2025</b> (BBMP grievance records for water, storm-drain, and lake categories + audit bottleneck points).</p>
      <div class="plan-grid no-print" style="margin-bottom:6px">
        <label style="grid-column:1/-1"><span>Filter ward</span><input id="maint-ward-q" type="text" placeholder="Search ward name..."></label>
      </div>
      <div id="maint-wards-wrap" style="max-height:30vh;overflow:auto"></div>
    </section>

    <section class="plan-box" style="margin-top:10px">
      <h3>4. Pre- / Post-Monsoon Checklists &amp; Printable Ward Sheet</h3>
      <div id="maint-checklists">
        <details open><summary>${esc(MONSOON_CHECKLIST_TEMPLATES.pre.title)}</summary>
          <ol style="margin:6px 0;padding-left:20px">${MONSOON_CHECKLIST_TEMPLATES.pre.items.map(it => `<li>${esc(it)}</li>`).join('')}</ol>
        </details>
        <details style="margin-top:6px"><summary>${esc(MONSOON_CHECKLIST_TEMPLATES.post.title)}</summary>
          <ol style="margin:6px 0;padding-left:20px">${MONSOON_CHECKLIST_TEMPLATES.post.items.map(it => `<li>${esc(it)}</li>`).join('')}</ol>
        </details>
      </div>
      <div class="row no-print" style="gap:6px;flex-wrap:wrap;margin-top:8px">
        <select id="maint-print-ward" aria-label="Select ward for printable inspection sheet" style="flex:1 1 200px">
          ${wardBlockages.map(w => `<option value="${esc(w.ward)}">${esc(w.ward)} (${w.reported_blockages_total} reports)</option>`).join('')}
        </select>
        <button id="maint-print-btn" type="button" class="btn">Print Ward Sheet</button>
      </div>
      <div id="maint-ward-sheet" class="notice" style="margin-top:8px;padding:8px 10px"></div>
    </section>`;

  let latestPriority = null;

  const renderWardPrintSheet = () => {
    const selWard = el.querySelector('#maint-print-ward').value;
    const wb = wardBlockages.find(w => w.ward === selWard) || wardBlockages[0];
    if (!wb || !latestPriority) return;
    const wKey = normWardKey(wb.ward);
    const wardSegs = latestPriority.ranked.filter(s => normWardKey(s.ward).includes(wKey)).slice(0, 10);
    el.querySelector('#maint-ward-sheet').innerHTML = `
      <b>Printable Ward Inspection Sheet · ${esc(wb.ward)}</b>
      <div class="muted">Complaint period: Jan–Jun 2025 · Audit bottlenecks: <b>${wb.audit_bottlenecks}</b> · Water: <b>${wb.water_only_complaints}</b> · Drain: <b>${wb.drain_complaints}</b> · Lake: <b>${wb.lake_complaints}</b> · Basin segments without inspection record: <b>${latestPriority.noInspectionCount}/${latestPriority.totalSegments}</b></div>
      ${wardSegs.length ? `<div class="tbl-wrap" style="margin-top:6px"><table><thead><tr><th>Drain</th><th>Priority</th><th>Status</th><th>Sign-off (Date / Inspector / Notes)</th></tr></thead><tbody>
        ${wardSegs.map(s => `<tr><td><b>${esc(s.id)}</b> · ${esc(s.name)}</td><td><b>${s.priority_score}</b></td><td>${esc(s.due_flag)}</td><td>___________________________</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">No municipal drain segments intersect this ward boundary in drain_registry.geojson.</p>'}`;
  };

  const renderPriorityAndLogs = () => {
    latestPriority = computeInspectionPriority(segments, {
      criticalityByReach: deltaByReach,
      wardsFC,
      records,
      assumptions: assump,
      referenceDate: todayIso,
    });
    const pr = latestPriority;
    el.querySelector('#maint-finding').innerHTML = `
      <b>Audit finding — Missing inspection records:</b> <b>${pr.noInspectionCount} / ${pr.totalSegments}</b> segments have <b>no inspection record</b> (counts as max ${pr.unknownMaxDays} days <span class="badge Placeholder">placeholder</span>).
      <b>${pr.overdueCount}</b> overdue · <b>${pr.dueCount}</b> due soon · <b>${records.length}</b> local maintenance logs saved.`;

    el.querySelector('#maint-top20-wrap').innerHTML = `
      <table><thead><tr><th># &amp; Segment</th><th>Factor Contributions (Crit · Cond · Reports · Days)</th><th>Priority &amp; Flag</th></tr></thead><tbody>
        ${pr.top20.map((s, idx) => {
          const badgeCls = s.due_flag === 'overdue' ? 'crit' : s.due_flag === 'due' ? 'mod' : 'low';
          return `<tr class="click maint-p-row" data-did="${esc(s.id)}">
            <td><b>#${idx + 1} ${esc(s.id)}</b><br><small class="muted">${esc(s.name)} · ${esc(s.ward)}</small></td>
            <td><small>
              Crit: <b>+${s.criticality_ml} ML</b><br>
              Cond: <b>${s.condition_factor}</b> (H=${s.health_index})<br>
              Reports: <b>${s.reports_factor}</b> (${s.audit_bottlenecks} bnecks + ${s.ward_complaints} Jan–Jun 2025)<br>
              Days: <b>${s.days_since_inspection} d</b> ${s.is_unknown_inspection ? '(unknown → max)' : `(logged ${esc(s.last_inspection_date)})`}
            </small></td>
            <td class="${badgeCls}"><b>${fmt(s.priority_score, 1)}</b><br><span class="tier ${badgeCls}">${esc(s.due_flag)}</span></td>
          </tr>`;
        }).join('')}
      </tbody></table>`;

    el.querySelectorAll('.maint-p-row').forEach(tr => {
      tr.onclick = () => {
        const geom = geomById.get(tr.dataset.did);
        if (geom?.coordinates?.length) {
          map.flyTo({ center: geom.coordinates[Math.floor(geom.coordinates.length / 2)], zoom: 14 });
        }
        if (onTraceDrain) onTraceDrain(tr.dataset.did);
      };
    });

    el.querySelector('#maint-records-wrap').innerHTML = records.length ? `
      <table><thead><tr><th>Work &amp; Segment</th><th>Condition (Before → After)</th><th>Action</th></tr></thead><tbody>
        ${records.map(r => `<tr>
          <td><b>${esc(r.drain_id)}</b> · <span class="badge">${esc(r.type)}</span> <span class="badge">${esc(r.monsoon_phase)}</span><br><small class="muted">${esc(r.date)} · ${esc(r.inspector)}</small></td>
          <td><small>${esc(r.before_condition || '—')} → ${esc(r.after_condition || '—')}${r.notes ? `<br>${esc(r.notes)}` : ''}</small></td>
          <td><button type="button" class="btn ghost maint-del-btn" data-id="${esc(r.id)}" style="padding:3px 7px;font-size:11px">Delete</button></td>
        </tr>`).join('')}
      </tbody></table>` : '<p class="muted">No local maintenance records logged yet.</p>';

    el.querySelectorAll('.maint-del-btn').forEach(btn => {
      btn.onclick = () => {
        records = records.filter(r => r.id !== btn.dataset.id);
        saveMaintenanceRecords(records);
        renderPriorityAndLogs();
      };
    });

    renderWardPrintSheet();
  };

  const renderWardTable = () => {
    const q = el.querySelector('#maint-ward-q').value.trim().toLowerCase();
    const list = q ? wardBlockages.filter(w => w.ward.toLowerCase().includes(q)) : wardBlockages;
    el.querySelector('#maint-wards-wrap').innerHTML = `
      <table><thead><tr><th>Ward</th><th>Audit Blockages</th><th>Complaints (Jan–Jun 2025)</th><th>Total</th></tr></thead><tbody>
        ${list.slice(0, 60).map(w => `<tr>
          <td><b>${esc(w.ward)}</b></td>
          <td>${w.audit_bottlenecks} <small class="muted">(${w.audit_bottlenecks_high} High)</small></td>
          <td><small>Water: <b>${w.water_only_complaints}</b> · Drain: <b>${w.drain_complaints}</b> · Lake: <b>${w.lake_complaints}</b></small></td>
          <td><b>${w.reported_blockages_total}</b></td>
        </tr>`).join('')}
      </tbody></table>`;
  };

  el.querySelector('#maint-form').onsubmit = e => {
    e.preventDefault();
    const dSel = el.querySelector('#maint-drain');
    const wardTxt = dSel.options[dSel.selectedIndex]?.dataset.ward || '';
    const rec = normalizeMaintenanceRecord({
      id: `MAINT_${Date.now()}`,
      drain_id: dSel.value,
      ward: wardTxt,
      type: el.querySelector('#maint-type').value,
      monsoon_phase: el.querySelector('#maint-phase').value,
      date: el.querySelector('#maint-date').value,
      inspector: el.querySelector('#maint-inspector').value,
      before_condition: el.querySelector('#maint-before').value,
      after_condition: el.querySelector('#maint-after').value,
      notes: el.querySelector('#maint-notes').value,
    });
    if (rec) {
      records = [rec, ...records];
      saveMaintenanceRecords(records);
      el.querySelector('#maint-notes').value = '';
      renderPriorityAndLogs();
    }
  };

  el.querySelector('#maint-export-json').onclick = () => {
    const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), records }, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'vrishabhavati_maintenance_records.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  el.querySelector('#maint-export-csv').onclick = () => {
    const blob = new Blob([maintenanceRecordsToCsv(records)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'vrishabhavati_maintenance_records.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const impFile = el.querySelector('#maint-import-file');
  el.querySelector('#maint-import-btn').onclick = () => impFile.click();
  impFile.onchange = async () => {
    const f = impFile.files?.[0];
    if (!f) return;
    try {
      const imported = parseMaintenanceImport(await f.text());
      if (imported.length) {
        records = [...imported, ...records];
        saveMaintenanceRecords(records);
        renderPriorityAndLogs();
      }
    } catch { /* ignore invalid import */ }
    impFile.value = '';
  };

  el.querySelector('#maint-ward-q').oninput = renderWardTable;
  el.querySelector('#maint-print-ward').onchange = renderWardPrintSheet;
  el.querySelector('#maint-print-btn').onclick = () => {
    renderWardPrintSheet();
    window.print();
  };

  renderWardTable();
  renderPriorityAndLogs();
}

export async function renderGovernance(el, { map, lang = 'en' } = {}) {
  const kn = lang === 'kn';
  const [
    registryFC, missingDrainsFC, connectivityJson, capacityFC,
    obstructionsFC, bufferFC, retentionFC, bottlenecksFC, wardsFC,
  ] = await Promise.all([
    loadJSON('drain_registry.geojson'),
    loadJSON('missing_roadside_drains.geojson'),
    loadJSON('connectivity_audit.json'),
    loadJSON('drain_capacity.geojson'),
    loadJSON('obstruction_candidates.geojson'),
    loadJSON('buffer_pressure.geojson'),
    loadJSON('retention_candidates.geojson'),
    loadJSON('bottlenecks.geojson'),
    loadJSON('wards.geojson'),
  ]);

  if (!registryFC?.features?.length) {
    el.innerHTML = '<div class="notice">Governance brief requires Stage 1–6 datasets. Run the pipeline scripts first.</div>';
    return;
  }

  const maintenanceRecords = loadMaintenanceRecords();
  const brief = buildGovernanceBrief({
    registryFC,
    missingDrainsFC,
    connectivityJson,
    capacityFC,
    obstructionsFC,
    bufferFC,
    retentionFC,
    bottlenecksFC,
    wardsFC,
    maintenanceRecords,
  });

  const sc = brief.scorecard;
  const f = brief.findings;
  const ret = f.retention_potential;
  const govCtx = buildGovernanceContext(brief);

  el.innerHTML = `<h2>${kn ? 'ಜವಾಬ್ದಾರಿ, ಸಂಪನ್ಮೂಲ ಮತ್ತು ಆಡಳಿತ ವರದಿ' : 'Accountability, Stormwater Resource &amp; Governance Brief'}</h2>
    <div class="what-box">
      <b>${kn ? 'ರಾಜಕಾಲುವೆ ಆಡಳಿತ ಸಾರಾಂಶ:' : 'What is this view?'}</b>
      <p style="margin:4px 0 0">${kn
        ? 'ಪ್ರತಿ ಉಪ-ಜಲಾನಯನ ಪ್ರದೇಶದ ಜವಾಬ್ದಾರಿ ಕಾರ್ಡ್, ಮಳೆನೀರು ಸಂಪನ್ಮೂಲ ಸಾಮರ್ಥ್ಯ ಮತ್ತು ಮುದ್ರಿಸಬಹುದಾದ ಆಡಳಿತ ವರದಿ (ಲೆಕ್ಕಾಚಾರದ ಅಂಕಿಗಳಿಂದ ಮಾತ್ರ ನಿರ್ಮಿಸಲಾಗಿದೆ).'
        : 'Sub-basin accountability scorecard (explicitly marking unknown owners and missing inspections as unknown), stormwater-as-a-resource detention and recharge totals, and a printable Governance Brief built strictly from computed numbers.'}</p>
    </div>

    <section id="gov-scorecard" class="plan-box" style="margin-top:8px">
      <h3>1. Sub-Basin Accountability Scorecard</h3>
      <p class="muted" style="margin:2px 0 6px">Owner agency and 12-month inspection coverage per HydroBASINS sub-basin vs. mapping and connectivity gaps (unknown shown explicitly as <code>unknown</code>).</p>
      <div class="tbl-wrap">
        <table>
          <thead><tr><th>Sub-basin</th><th>Mapped (km)</th><th>Owner assigned</th><th>Inspected (last 12 mo)</th><th>Coverage &amp; data gaps</th></tr></thead>
          <tbody>
            ${[...sc.rows, sc.total].map(r => `<tr style="${r.subbasin === 'total' ? 'font-weight:700;background:#f7f4ec' : ''}">
              <td><b>${esc(r.label)}</b></td>
              <td>${r.segments} (${r.length_km} km)</td>
              <td><span class="badge">${esc(r.owner_status)}</span></td>
              <td><span class="badge">${esc(r.inspection_status)}</span></td>
              <td><small>${r.primary_count} primary, ${r.secondary_count} secondary · ${esc(r.mapped_tertiary_status)}</small></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <p class="muted" style="margin:6px 0 0">Connectivity breaks across basin: <b>${sc.connectivity_gaps.orphan_lakes}</b> orphan existing lakes · <b>${sc.connectivity_gaps.dead_end_drains}</b> dead-end drains · <b>${sc.connectivity_gaps.broken_links}</b> broken links.</p>
    </section>

    <section id="gov-resource-panel" class="plan-box" style="margin-top:10px">
      <h3>2. Stormwater as a Resource</h3>
      <p class="muted" style="margin:2px 0 6px">Aggregate off-channel detention storage and indicative shallow groundwater recharge across all <b>${ret.candidates_total}</b> non-built candidate sites (<b>${fmt(ret.open_area_ha, 1)} ha</b> open land).</p>
      <div class="kpis">
        <div class="kpi"><b>${fmt(ret.total_storage_ml_placeholder, 1)} ML <span class="badge Placeholder">placeholder</span></b><span>total detention storage (depth placeholders 0.6–1.5 m)</span></div>
        <div class="kpi"><b>${fmt(ret.indicative_recharge_ml_yr_placeholder, 1)} ML/yr <span class="badge Placeholder">placeholder</span></b><span>indicative annual recharge (infiltration 0.25 × 12 fills/yr)</span></div>
      </div>
      <div class="tbl-wrap" style="margin-top:6px">
        <table>
          <thead><tr><th>Site design / land breakdown</th><th>Count</th><th>Notes &amp; safety gate</th></tr></thead>
          <tbody>
            <tr><td>Detention / retention ponds (large flat sites)</td><td><b>${ret.by_suggested_type['detention or retention pond'] ?? 0}</b></td><td><small>Co-benefit: peak shaving + urban water reuse</small></td></tr>
            <tr><td>Recharge wells / trenches (small open sites)</td><td><b>${ret.by_suggested_type['recharge well or trench'] ?? 0}</b></td><td><small>Recharge ONLY from verified clean stormwater</small></td></tr>
            <tr><td>Bioswales / porous strips (narrow along drains)</td><td><b>${ret.by_suggested_type['bioswale or porous strip'] ?? 0}</b></td><td><small>Needs water quality &amp; hydrogeological check first</small></td></tr>
          </tbody>
        </table>
      </div>
      <p class="muted" style="margin:6px 0 0">Sources: <b>${ret.by_land_type.lost_lake_bed ?? 0}</b> lost lake beds · <b>${ret.by_land_type.park ?? 0}</b> parks · <b>${(ret.by_land_type.wc_grassland ?? 0) + (ret.by_land_type.wc_bare ?? 0) + (ret.by_land_type.wc_shrub ?? 0)}</b> WorldCover open parcels. <b>All volumes are indicative placeholders.</b></p>
    </section>

    <section id="gov-brief" class="plan-box" style="margin-top:10px">
      <h3>3. Printable Stormwater Governance Brief</h3>
      <p class="muted" style="margin:2px 0 6px">Built strictly from computed basin metrics (${esc(brief.generated_at)}):</p>
      <div class="tbl-wrap">
        <table>
          <thead><tr><th>Metric group</th><th>Computed finding</th></tr></thead>
          <tbody>
            <tr><td><b>Registry coverage</b></td><td>${f.registry_coverage.total_segments} segments (${f.registry_coverage.length_km} km: ${f.registry_coverage.primary} primary, ${f.registry_coverage.secondary} secondary, ${f.registry_coverage.tertiary_or_roadside} tertiary/roadside); ${f.registry_coverage.orphan_lakes} orphan lakes, ${f.registry_coverage.dead_end_drains} dead-ends, ${f.registry_coverage.broken_links} broken links.</td></tr>
            <tr><td><b>Capacity deficits (90 mm/day)</b></td><td>${f.capacity_deficits.robust_deficits_90mm} robust + ${f.capacity_deficits.possible_deficits_90mm} possible deficit segments out of ${f.capacity_deficits.segments_evaluated}; summed peak demand ${fmt(f.capacity_deficits.sum_demand_90mm_m3s, 1)} m³/s vs. indicative capacity ${fmt(f.capacity_deficits.sum_capacity_m3s, 1)} m³/s.</td></tr>
            <tr><td><b>Obstruction candidates</b></td><td>${f.obstruction_candidates.total_candidates} candidates (${f.obstruction_candidates.deduplicated_crossings} road crossings, ${f.obstruction_candidates.structure_unknown} <code>crossing, structure unknown</code>, ${f.obstruction_candidates.within_30m_audit} within 30 m of audited obstructions, ${f.obstruction_candidates.built_up_centreline} with built-up centreline overlap); inlet adequacy uncomputed.</td></tr>
            <tr><td><b>Maintenance &amp; buffer gaps</b></td><td>Owner assigned: ${f.maintenance_gaps.owner_assigned_pct}% (${f.maintenance_gaps.owner_unknown_count} unknown); inspected last 12 mo: ${f.maintenance_gaps.inspected_12m_pct}% (${f.maintenance_gaps.no_inspection_count} no record); ${f.maintenance_gaps.audit_bottlenecks} audit bottlenecks + ${f.maintenance_gaps.ward_water_complaints_jan_jun_2025} Jan–Jun 2025 ward water/drain/lake complaints; ${f.buffer_pressure.high_pressure_50pct_built}/${f.buffer_pressure.evaluated_segments} segments &gt;=50% built in 50 m placeholder buffer.</td></tr>
            <tr><td><b>Retention potential</b></td><td>${f.retention_potential.candidates_total} candidate sites (${fmt(f.retention_potential.open_area_ha, 1)} ha) with ${fmt(f.retention_potential.total_storage_ml_placeholder, 1)} ML indicative detention and ${fmt(f.retention_potential.indicative_recharge_ml_yr_placeholder, 1)} ML/yr indicative recharge (placeholders).</td></tr>
          </tbody>
        </table>
      </div>
      <h4 style="margin:10px 0 4px">Six Recommended Policy &amp; Operational Actions</h4>
      <ol id="gov-actions-list" style="padding-left:18px;margin:4px 0">
        ${brief.recommended_actions.map(act => `<li style="margin-bottom:6px">
          <b>${esc(act.title)}</b>: ${esc(act.action)}<br>
          <small class="muted">Linked finding: ${esc(act.finding_link)}</small>
        </li>`).join('')}
      </ol>
      <div class="row no-print" style="flex-wrap:wrap;gap:6px;margin-top:8px">
        <button id="gov-print-btn" type="button" class="btn">Print Governance Brief</button>
        <button id="gov-ai-btn" type="button" class="btn ghost">${kn ? 'AI ಸಾರಾಂಶ' : 'AI Governance Summary'}</button>
      </div>
      <div id="gov-ai-box" class="ai-box" aria-live="polite" style="margin-top:8px"></div>
    </section>`;

  el.querySelector('#gov-print-btn').onclick = () => window.print();
  el.querySelector('#gov-ai-btn').onclick = async () => {
    const aiBox = el.querySelector('#gov-ai-box');
    aiBox.innerHTML = `<div class="muted">${kn ? 'ವರದಿ ವಿಶ್ಲೇಷಣೆ ಸಿದ್ಧವಾಗುತ್ತಿದೆ…' : 'Synthesising grounded governance summary from computed numbers…'}</div>`;
    let adviceRes = null;
    let isFallback = false;
    try {
      adviceRes = await requestAdvice({
        mode: 'authority',
        context: govCtx,
        question: 'Summarise this Stormwater Governance Brief using ONLY the supplied computed numbers.',
        language: lang,
      });
    } catch {
      isFallback = true;
      adviceRes = buildOfflineFallback('authority', govCtx, lang);
    }
    const items = adviceRes?.advice?.items || [];
    aiBox.innerHTML = `
      <div class="notice" style="padding:8px 10px">
        <b>${isFallback ? 'Template governance summary (AI proxy unavailable)' : 'AI-generated from computed governance numbers. Check before acting.'}</b>
        ${adviceRes?.advice?.summary_line ? `<p style="margin:4px 0">${esc(adviceRes.advice.summary_line)}</p>` : ''}
        <ul style="margin:4px 0 0;padding-left:18px">
          ${items.map(it => `<li><b>${esc(it.reach_or_location)}</b> (<code>${esc(it.work_type)}</code>): ${esc(it.what_is_wrong || it.why || '')}</li>`).join('')}
        </ul>
      </div>`;
  };
}
