// The Story: six plain-language chapters following rain -> high ground -> lakes & drains -> river path -> flood spots -> 2025 complaints.
import { loadJSON, esc, fmt } from './data.js';
import { barChart, destroyCharts, track } from './panels.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const COPY = {
  en: {
    chCounter: (i, n) => `Chapter ${i + 1} of ${n}`,
    whyTitle: 'Why it matters to you:',
    back: '← Back',
    next: 'Next →',
    yrAvg: '30-year average rain',
    wetVsDry: (w, d) => `wettest (${w}) vs driest (${d})`,
    annRain: 'Yearly rainfall (1901–2025)',
    obs: 'Measured',
    moRain: 'Monthly rain in',
    vsNorm: 'vs 30-year normal',
    peakMo: (m, v, mul, n) => `Heaviest month: ${m} (${v} mm — ${mul}× the usual ${n} mm).`,
    valleysTitle: '5 Bengaluru drainage areas',
    ridgeTxt: 'High ridge (watershed border)',
    riverTxt: 'Vrishabhavati rivers',
    readMap: 'How to read this map',
    readMapBody: 'The dark red dashed line marks high ground (~930–965 m tall). Rain falling inside the orange border flows southwest into the Vrishabhavati and down to the Cauvery. N ↑ at bottom-left points North.',
    lostHeadline: b => `Lost lakes could have held about ${b} billion litres.`,
    lostSub: (ha, d) => `${ha} hectares of built-over lake beds inside the valley × ${d} m water depth.`,
    depthLbl: 'If restored lake depth was:',
    mapGuide: 'Map guide',
    surviving: 'Lakes alive today',
    lostLakes: 'Lost / built-over lakes',
    wetlands: 'Wetlands',
    mainDrains: 'Main storm drains (Raja Kaluves)',
    sideDrains: 'Feeder street drains',
    impact: 'People & water',
    impactBody: (b, p) => `Restoring lost lakes stops rainwater from rushing onto roads and refills underground borewells. At 135 litres per person a day (everyday home use), ${b} billion litres equals ${p} million person-days of drinking and washing water.`,
    sdgLine: 'Supports Clean Water, Flood-Safe Cities, and Climate Resilience (UN Goals 6, 11 & 13).',
    lakeTip: 'Tap any blue or brown lake on the map to see its name and size.',
    riverLen: 'river path in city',
    dropM: 'downhill drop',
    playJ: '▶ Play water journey',
    pauseJ: '⏸ Pause',
    nextStop: 'Next stop',
    seaBtn: 'Follow to the sea',
    pausedAt: (n, m, why) => `Paused at stop ${n} of ${m}: ${why}`,
    whyStop: 'Why we stop here:',
    elevNote: (km, el) => `${km} km from start · ${el} m high`,
    seaTitle: 'All the way to the Bay of Bengal',
    seaDesc: (tot, sea) => `Water leaves Bengaluru (${tot} km), meets the Arkavathi and Cauvery rivers, and travels another ${sea} km to the sea.`,
    floodInV: 'known flood spots in valley',
    vulnInV: 'at-risk low spots in valley',
    besideDrains: n => `What sits right next to drain walls? (${n} checks)`,
    colCity: 'water & drain complaints (city)',
    colValley: n => `in ${n} valley wards`,
    wardLeg: 'Complaints per ward (tap a ward on the map)',
    wardMatched: n => `${n} valley wards along main drains`,
    topWards: 'Wards with most water & drain complaints (Jan–Jun 2025)',
    thWard: 'Ward', thWd: 'Water / Drain', thTot: 'All Complaints',
    chapters: [
      {
        title: 'Rain falls across the valley (1901–2025)',
        layers: ['basin', 'lakes_existing', 'lakes_lost'],
        camera: { pitch: 0, bearing: 0 },
        text: 'Bengaluru gets about 1,077 mm of rain in an average year. Most of it falls in short, heavy bursts that fill street drains faster than the ground can drink it in.',
        why: 'When a whole month’s rain pours in one week, low-lying streets flood even if the whole year looks normal.',
      },
      {
        title: 'High ground splits where water goes',
        layers: ['subbasins', 'watersheds', 'rivers', 'slopes', 'basin'],
        camera: { pitch: 40, bearing: 0 },
        text: 'A high ridge runs along central Bengaluru. Rain on the eastern side flows toward Bellandur, while rain on our western side gathers into the Vrishabhavati and flows southwest.',
        why: 'Because the ridge is higher here, water rushes downhill fast toward lower western wards.',
      },
      {
        title: 'Missing lakes and main storm drains',
        layers: ['primary_drains', 'secondary_drains', 'lakes_existing', 'lakes_lost', 'wetlands', 'basin'],
        camera: { pitch: 25, bearing: 0 },
        text: 'Lakes and wetlands once slowed down rainwater like natural sponges. Today 80 main storm drains (Raja Kaluves) and 176 feeder drains rush rain past 47 surviving lakes—while 41 lake beds in this valley have been built over.',
        why: 'When lakes are buried under buildings, all that rainwater has nowhere to wait except on streets and in basements.',
      },
      {
        title: 'Follow a raindrop down the Vrishabhavati',
        layers: ['rivers', 'primary_drains', 'lakes_existing', 'flood_prone', 'basin'],
        camera: { pitch: 40, bearing: -15 },
        text: 'Watch rainwater travel from Peenya and Yeshwanthpur past Rajajinagar, Mysore Road, and Kengeri. Outside the city, it flows past Byramangala into the Arkavathi and Cauvery rivers all the way to the sea.',
        why: 'Garbage or a blockage upstream can back up water into neighbourhoods kilometres away.',
      },
      {
        title: 'Why streets flood at certain spots',
        layers: ['flood_prone', 'vulnerable', 'bottlenecks', 'typology', 'primary_drains', 'basin'],
        camera: { pitch: 0, bearing: 0 },
        text: 'Field surveys found 285 blocked spots where garbage, silt, and walls built right up to drain edges choke the water path. You can test clearing these spots next in "What if it rains?".',
        why: 'A few narrow pinch points often cause the same road or underpass to flood every monsoon.',
      },
      {
        title: 'Paved roads and 2025 citizen complaints',
        layers: ['wards', 'lakes_lost', 'flood_prone', 'basin'],
        camera: { pitch: 0, bearing: 0 },
        text: 'Tar and concrete leave very little open soil to soak up storms. From January to June 2025, Bengaluru residents filed 6,352 complaints about blocked street drains, waterlogging, and lakes.',
        why: 'Reporting a choked drain early on BBMP 1533 helps clear water before the next storm hits.',
      },
    ],
  },
  kn: {
    chCounter: (i, n) => `ಅಧ್ಯಾಯ ${i + 1} / ${n}`,
    whyTitle: 'ಇದು ನಿಮಗೆ ಏಕೆ ಮುಖ್ಯ:',
    back: '← ಹಿಂದಕ್ಕೆ',
    next: 'ಮುಂದೆ →',
    yrAvg: '30-ವರ್ಷದ ಸರಾಸರಿ ಮಳೆ',
    wetVsDry: (w, d) => `ಹೆಚ್ಚು (${w}) ಮತ್ತು ಕಡಿಮೆ (${d}) ಮಳೆ ವ್ಯತ್ಯಾಸ`,
    annRain: 'ವಾರ್ಷಿಕ ಮಳೆ (1901–2025)',
    obs: 'ದಾಖಲಿತ',
    moRain: 'ತಿಂಗಳ ಮಳೆ ·',
    vsNorm: 'ಸಾಮಾನ್ಯ ಸರಾಸರಿಗೆ ಹೋಲಿಕೆ',
    peakMo: (m, v, mul, n) => `ಅತ್ಯಧಿಕ ಮಳೆ ತಿಂಗಳು: ${m} (${v} ಮಿಮೀ — ಸಾಮಾನ್ಯ ${n} ಮಿಮೀಗಿಂತ ${mul} ಪಟ್ಟು).`,
    valleysTitle: 'ಬೆಂಗಳೂರಿನ 5 ಜಲಾನಯನ ಪ್ರದೇಶಗಳು',
    ridgeTxt: 'ಎತ್ತರದ ದಿಣ್ಣೆ ಗಡಿ',
    riverTxt: 'ವೃಷಭಾವತಿ ನದಿ ಪಾತ್ರ',
    readMap: 'ನಕ್ಷೆ ನೋಡುವ ವಿಧಾನ',
    readMapBody: 'ಕಡು ಕೆಂಪು ಗೆರೆಯು ಎತ್ತರದ ಭೂಪ್ರದೇಶವನ್ನು ತೋರಿಸುತ್ತದೆ. ಕಿತ್ತಳೆ ಗಡಿಯೊಳಗೆ ಬೀಳುವ ಮಳೆ ವೃಷಭಾವತಿ ಮೂಲಕ ಕಾವೇರಿ ನದಿಗೆ ಹರಿಯುತ್ತದೆ.',
    lostHeadline: b => `ಕಳೆದುಹೋದ ಕೆರೆಗಳು ಸುಮಾರು ${b} ಶತಕೋಟಿ ಲೀಟರ್ ನೀರು ಹಿಡಿದಿಟ್ಟುಕೊಳ್ಳಬಹುದಿತ್ತು.`,
    lostSub: (ha, d) => `ಕಣಿವೆಯೊಳಗಿನ ${ha} ಹೆಕ್ಟೇರ್ ಕೆರೆ ಜಾಗ × ${d} ಮೀಟರ್ ಆಳ.`,
    depthLbl: 'ಕೆರೆ ಆಳವನ್ನು ಬದಲಿಸಿ ನೋಡಿ:',
    mapGuide: 'ನಕ್ಷೆ ಸೂಚಿ',
    surviving: 'ಇಂದಿಗೂ ಇರುವ ಕೆರೆಗಳು',
    lostLakes: 'ಕಳೆದುಹೋದ ಕೆರೆಗಳು',
    wetlands: 'ತೇವಭೂಮಿಗಳು',
    mainDrains: 'ಮುಖ್ಯ ರಾಜಕಾಲುವೆಗಳು',
    sideDrains: 'ಬೀದಿ ಕಾಲುವೆಗಳು',
    impact: 'ಜನರಿಗೆ ಪ್ರಯೋಜನ',
    impactBody: (b, p) => `ಕೆರೆಗಳನ್ನು ಉಳಿಸುವುದರಿಂದ ಬೀದಿ ಪ್ರವಾಹ ತಪ್ಪುತ್ತದೆ ಮತ್ತು ಅಂತರ್ಜಲ ಹೆಚ್ಚುತ್ತದೆ. ದಿನಕ್ಕೆ ಒಬ್ಬರಿಗೆ 135 ಲೀಟರ್ ಬಳಕೆಯಂತೆ ${b} ಶತಕೋಟಿ ಲೀಟರ್ ನೀರು ${p} ಮಿಲಿಯನ್ ದಿನಗಳ ನೀರಿಗೆ ಸಮ.`,
    sdgLine: 'ಶುದ್ಧ ನೀರು, ಸುರಕ್ಷಿತ ನಗರ ಮತ್ತು ಹವಾಮಾನ ರಕ್ಷಣೆಗೆ ನೆರವಾಗುತ್ತದೆ (UN ಗುರಿ 6, 11 & 13).',
    lakeTip: 'ಹೆಸರು ಮತ್ತು ವಿಸ್ತೀರ್ಣ ನೋಡಲು ಯಾವುದೇ ಕೆರೆಯ ಮೇಲೆ ಒತ್ತಿ.',
    riverLen: 'ನಗರದಲ್ಲಿ ನದಿ ದೂರ',
    dropM: 'ಇಳಿಜಾರು ಎತ್ತರ ವ್ಯತ್ಯಾಸ',
    playJ: '▶ ನೀರಿನ ಪಯಣ ನೋಡಿ',
    pauseJ: '⏸ ನಿಲ್ಲಿಸಿ',
    nextStop: 'ಮುಂದಿನ ನಿಲ್ದಾಣ',
    seaBtn: 'ಸಮುದ್ರದವರೆಗಿನ ಪಥ',
    pausedAt: (n, m, why) => `ನಿಲ್ದಾಣ ${n}/${m} ರಲ್ಲಿ ನಿಂತಿದೆ: ${why}`,
    whyStop: 'ಇಲ್ಲಿ ಏಕೆ ನಿಲ್ಲುತ್ತಿದ್ದೇವೆ:',
    elevNote: (km, el) => `ಪ್ರಾರಂಭದಿಂದ ${km} ಕಿಮೀ · ${el} ಮೀ ಎತ್ತರ`,
    seaTitle: 'ಬಂಗಾಳ ಕೊಲ್ಲಿಯವರೆಗಿನ ಪಯಣ',
    seaDesc: (tot, sea) => `ನೀರು ನಗರದಿಂದ ಹೊರಟು (${tot} ಕಿಮೀ) ಅರ್ಕಾವತಿ ಮತ್ತು ಕಾವೇರಿ ಸೇರಿ ${sea} ಕಿಮೀ ದೂರದ ಸಮುದ್ರ ಸೇರುತ್ತದೆ.`,
    floodInV: 'ಕಣಿವೆಯಲ್ಲಿನ ಪ್ರವಾಹ ತಾಣಗಳು',
    vulnInV: 'ತಗ್ಗು / ಅಪಾಯದ ಸ್ಥಳಗಳು',
    besideDrains: n => `ಕಾಲುವೆ ಪಕ್ಕದಲ್ಲಿ ಏನಿದೆ? (${n} ಸ್ಥಳಗಳ ಪರಿಶೀಲನೆ)`,
    colCity: 'ನಗರದ ನೀರು ಮತ್ತು ಕಾಲುವೆ ದೂರುಗಳು',
    colValley: n => `${n} ಕಣಿವೆ ವಾರ್ಡ್‌ಗಳಲ್ಲಿ`,
    wardLeg: 'ವಾರ್ಡ್ ದೂರುಗಳು (ನಕ್ಷೆ ಒತ್ತಿ ನೋಡಿ)',
    wardMatched: n => `ಮುಖ್ಯ ಕಾಲುವೆ ಪಕ್ಕದ ${n} ವಾರ್ಡ್‌ಗಳು`,
    topWards: 'ಹೆಚ್ಚು ದೂರುಗಳಿರುವ ವಾರ್ಡ್‌ಗಳು (ಜನವರಿ–ಜೂನ್ 2025)',
    thWard: 'ವಾರ್ಡ್', thWd: 'ನೀರು/ಕಾಲುವೆ', thTot: 'ಒಟ್ಟು ದೂರುಗಳು',
    chapters: [
      {
        title: 'ಕಣಿವೆಯಲ್ಲಿ ಬೀಳುವ ಮಳೆ (1901–2025)',
        layers: ['basin', 'lakes_existing', 'lakes_lost'],
        camera: { pitch: 0, bearing: 0 },
        text: 'ಬೆಂಗಳೂರಿನಲ್ಲಿ ವರ್ಷಕ್ಕೆ ಸರಾಸರಿ 1,077 ಮಿಮೀ ಮಳೆ ಬೀಳುತ್ತದೆ. ಆದರೆ ಕೆಲವೇ ದಿನಗಳಲ್ಲಿ ಸುರಿಯುವ ಭಾರಿ ಮಳೆ ಕಾಲುವೆಗಳನ್ನು ತುಂಬಿ ಹರಿಸುತ್ತದೆ.',
        why: 'ಒಂದೇ ವಾರದಲ್ಲಿ ಹೆಚ್ಚು ಮಳೆ ಸುರಿದರೆ ತಗ್ಗು ಬೀದಿಗಳಲ್ಲಿ ನೀರು ನಿಲ್ಲುತ್ತದೆ.',
      },
      {
        title: 'ಎತ್ತರದ ಭೂಮಿ ನೀರಿನ ದಿಕ್ಕು ನಿರ್ಧರಿಸುತ್ತದೆ',
        layers: ['subbasins', 'watersheds', 'rivers', 'slopes', 'basin'],
        camera: { pitch: 40, bearing: 0 },
        text: 'ಬೆಂಗಳೂರಿನ ಮಧ್ಯದ ಎತ್ತರದ ಭಾಗವು ನೀರನ್ನು ಎರಡು ದಿಕ್ಕಿಗೆ ಹಂಚುತ್ತದೆ. ಪಶ್ಚಿಮ ಭಾಗದ ಮಳೆ ವೃಷಭಾವತಿ ಮೂಲಕ ದಕ್ಷಿಣಕ್ಕೆ ಹರಿಯುತ್ತದೆ.',
        why: 'ಇಳಿಜಾರಿನ ಕಾರಣ ನೀರು ವೇಗವಾಗಿ ತಗ್ಗು ವಾರ್ಡ್‌ಗಳತ್ತ ಬರುತ್ತದೆ.',
      },
      {
        title: 'ಕಳೆದುಹೋದ ಕೆರೆಗಳು ಮತ್ತು ರಾಜಕಾಲುವೆಗಳು',
        layers: ['primary_drains', 'secondary_drains', 'lakes_existing', 'lakes_lost', 'wetlands', 'basin'],
        camera: { pitch: 25, bearing: 0 },
        text: 'ಹಿಂದೆ ಕೆರೆಗಳು ಮಳೆನೀರನ್ನು ಹಿಡಿದಿಟ್ಟುಕೊಳ್ಳುತ್ತಿದ್ದವು. ಇಂದು 80 ಮುಖ್ಯ ರಾಜಕಾಲುವೆಗಳು ಮತ್ತು 176 ಬೀದಿ ಕಾಲುವೆಗಳ ನಡುವೆ 47 ಕೆರೆಗಳು ಮಾತ್ರ ಉಳಿದಿವೆ—41 ಕೆರೆಗಳು ಕಟ್ಟಡಗಳಡಿ ಮುಚ್ಚಿಹೋಗಿವೆ.',
        why: 'ಕೆರೆಗಳಿಲ್ಲದಿದ್ದರೆ ಹೆಚ್ಚುವರಿ ಮಳೆನೀರು ರಸ್ತೆಗಳು ಮತ್ತು ಮನೆಗಳಿಗೆ ನುಗ್ಗುತ್ತದೆ.',
      },
      {
        title: 'ವೃಷಭಾವತಿ ನದಿಯೊಂದಿಗೆ ಪಯಣ',
        layers: ['rivers', 'primary_drains', 'lakes_existing', 'flood_prone', 'basin'],
        camera: { pitch: 40, bearing: -15 },
        text: 'ಪೀಣ್ಯ ಮತ್ತು ಯಶವಂತಪುರದಿಂದ ಹೊರಟ ನೀರು ರಾಜಾಜಿನಗರ, ಮೈಸೂರು ರಸ್ತೆ, ಕೆಂಗೇರಿ ದಾಟಿ ಬೈರಮಂಗಲ ಮತ್ತು ಕಾವೇರಿ ಮೂಲಕ ಸಮುದ್ರ ಸೇರುತ್ತದೆ.',
        why: 'ಒಂದು ಕಡೆ ಕಾಲುವೆ ಕಟ್ಟಿಕೊಂಡರೆ ಹಲವು ಕಿಲೋಮೀಟರ್ ದೂರದಲ್ಲೂ ನೀರು ನಿಲ್ಲಬಹುದು.',
      },
      {
        title: 'ಪ್ರವಾಹ ತಾಣಗಳು ಮತ್ತು ಕಾಲುವೆ ತಡೆಗಳು',
        layers: ['flood_prone', 'vulnerable', 'bottlenecks', 'typology', 'primary_drains', 'basin'],
        camera: { pitch: 0, bearing: 0 },
        text: 'ಕ್ಷೇತ್ರ ಸಮೀಕ್ಷೆಯಲ್ಲಿ 285 ಕಡೆ ಕಸ, ಹೂಳು ಮತ್ತು ಕಾಲುವೆಗೆ ತಾಗಿದ ಕಟ್ಟಡಗಳಿಂದ ನೀರು ನಿಂತಿರುವುದು ಕಂಡುಬಂದಿದೆ. ಮುಂದಿನ ಟ್ಯಾಬ್‌ನಲ್ಲಿ ಇವನ್ನು ಸರಿಪಡಿಸಿ ಪರೀಕ್ಷಿಸಿ.',
        why: 'ಕೆಲವೇ ತಡೆಗಳನ್ನು ತೆರವುಗೊಳಿಸಿದರೆ ಪ್ರತಿ ಮಳೆಯಲ್ಲೂ ಮುಳುಗುವ ರಸ್ತೆಗಳನ್ನು ಉಳಿಸಬಹುದು.',
      },
      {
        title: 'ನಗರೀಕರಣ ಮತ್ತು 2025ರ ದೂರುಗಳು',
        layers: ['wards', 'lakes_lost', 'flood_prone', 'basin'],
        camera: { pitch: 0, bearing: 0 },
        text: 'ಕಾಂಕ್ರೀಟ್ ರಸ್ತೆಗಳು ನೀರನ್ನು ಇಂಗಿಸಲು ಬಿಡುವುದಿಲ್ಲ. ಜನವರಿ–ಜೂನ್ 2025ರಲ್ಲಿ ನಾಗರಿಕರು ನೀರು ನಿಲ್ಲುವಿಕೆ ಮತ್ತು ಕಾಲುವೆ ಸಮಸ್ಯೆಗಳ ಬಗ್ಗೆ 6,352 ದೂರುಗಳನ್ನು ನೀಡಿದ್ದಾರೆ.',
        why: 'BBMP 1533 ಸಹಾಯವಾಣಿಗೆ ಬೇಗ ದೂರು ನೀಡಿದರೆ ಮಳೆಗೆ ಮುನ್ನ ಕಾಲುವೆ ಸ್ವಚ್ಛಗೊಳಿಸಬಹುದು.',
      },
    ],
  },
};

export const CHAPTER_TITLES_KN = COPY.kn.chapters.map(c => c.title);

let raf = 0, epoch = 0;
const cleanups = [];
export function stopStory() {
  epoch++; cancelAnimationFrame(raf); raf = 0;
  cleanups.splice(0).forEach(fn => { try { fn(); } catch { /* map may already be gone */ } });
  destroyCharts();
}
function addTemp(map, id, data, layers, beforeId) {
  map.addSource(id, { type: 'geojson', data });
  const bef = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
  layers.forEach(l => map.addLayer({ source: id, ...l }, bef));
  cleanups.push(() => { layers.forEach(l => map.getLayer(l.id) && map.removeLayer(l.id)); map.getSource(id) && map.removeSource(id); });
  return map.getSource(id);
}
const pt = (c, props = {}) => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: c } }] });
const ln = c => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } }] });

export async function renderStory(el, api) {
  let i = api.state.chapter ?? 0;
  const [rain, S, gr] = await Promise.all([loadJSON('rain_summary.json'), loadJSON('story.json'), loadJSON('grievances_summary.json')]);
  const go = n => { i = Math.max(0, Math.min(COPY.en.chapters.length - 1, n)); api.state.chapter = i; draw(); };

  function draw() {
    stopStory();
    const kn = api.state.lang === 'kn';
    const T = COPY[api.state.lang] || COPY.en;
    const chList = T.chapters;
    const c = chList[i];
    const baseSpec = COPY.en.chapters[i];
    const missing = (baseSpec.layers || []).filter(id => id !== 'basin' && !api.available(id));

    el.innerHTML = `<div class="ch-counter" id="ch-counter">${esc(T.chCounter(i, chList.length))}</div>
      <div class="steps">${chList.map((_, k) => `<button type="button" data-k="${k}" class="${k < i ? 'done' : k === i ? 'cur' : ''}" aria-label="${esc(T.chCounter(k, chList.length))}"></button>`).join('')}</div>
      <h2>${esc(c.title)}</h2>
      <p>${esc(c.text)}</p>
      <div class="why-box"><b>${esc(T.whyTitle)}</b> ${esc(c.why)}</div>
      ${missing.length === baseSpec.layers.length ? `<div class="notice">${kn ? 'ನಕ್ಷೆ ಮಾಹಿತಿ ಇನ್ನೂ ಲೋಡ್ ಆಗಿಲ್ಲ.' : 'Map data not built yet.'}</div>` : ''}
      <div id="ch-body"></div>
      <div class="navrow">
        <button type="button" id="prev" ${i === 0 ? 'disabled' : ''}>${esc(T.back)}</button>
        <button type="button" id="next" ${i === chList.length - 1 ? 'disabled' : ''}>${esc(T.next)}</button>
      </div>`;

    el.querySelectorAll('.steps button').forEach(b => (b.onclick = () => go(+b.dataset.k)));
    el.querySelector('#prev').onclick = () => go(i - 1);
    el.querySelector('#next').onclick = () => go(i + 1);
    api.setScene(baseSpec.layers, baseSpec.camera);

    if (i === 0) rainChapter(el.querySelector('#ch-body'), rain, T, kn);
    if (i === 1) dividesChapter(el.querySelector('#ch-body'), api, T, kn);
    if (i === 2) drainsChapter(el.querySelector('#ch-body'), api, T, kn);
    if (i === 3) journeyChapter(el.querySelector('#ch-body'), api, S, T, kn);
    if (i === 4) floodChapter(el.querySelector('#ch-body'), T, kn);
    if (i === 5) grievanceChapter(el.querySelector('#ch-body'), gr, api, T, kn);
  }

  api.keys = e => { if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); };
  draw();
}

function rainChapter(box, d, T, kn = false) {
  if (!d) { box.innerHTML = `<div class="notice">${kn ? 'ಮಳೆ ಮಾಹಿತಿ ಇನ್ನೂ ಸಿದ್ಧವಾಗಿಲ್ಲ.' : 'Rainfall summary not built yet.'}</div>`; return; }
  const vals = d.basin_mean_mm.filter(v => v != null);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const wet = d.wettest_year, dry = d.driest_year;
  const latestYr = d.years.at(-1);

  box.innerHTML = `<div class="kpis">
      <div class="kpi"><b>${fmt(d.lpa_mm)} ${kn ? 'ಮಿಮೀ' : 'mm'}</b><span>${esc(T.yrAvg)}</span></div>
      <div class="kpi"><b>${fmt(wet.mm / dry.mm, 1)}×</b><span>${esc(T.wetVsDry(wet.year, dry.year))}</span></div>
    </div>
    <div class="ch-card">
      <div class="ch-card-head"><b>${esc(T.annRain)}</b><span class="badge Observed">${esc(T.obs)}</span></div>
      <div class="chartbox" style="height:160px;margin:4px 0"><canvas id="c-yr"></canvas></div>
      <div class="yr-pill" id="yr-label"></div>
      <input id="yr" type="range" min="${d.years[0]}" max="${latestYr}" value="${latestYr}" style="width:100%;accent-color:var(--amber)" aria-label="${kn ? `ವರ್ಷ ಆಯ್ಕೆ (${d.years[0]}–${latestYr})` : `Pick year from 1901 to ${latestYr}`}">
    </div>
    <div class="ch-card">
      <div class="ch-card-head"><b>${esc(T.moRain)} <span id="yr-mo-title">${latestYr}</span></b><span class="muted" style="font-size:12px">${esc(T.vsNorm)}</span></div>
      <div class="muted" id="yr-mo-note" style="font-size:13px;margin-bottom:4px"></div>
      <div class="chartbox" style="height:145px;margin:2px 0 0"><canvas id="c-yr-mo"></canvas></div>
    </div>`;

  const canvas = box.querySelector('#c-yr');
  const chart = barChart(canvas, d.years, d.basin_mean_mm, { label: kn ? 'ಮಿಮೀ' : 'mm', unit: kn ? 'ಮಿಮೀ' : 'mm', highlight: latestYr });
  const moLabels = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  const moChart = track(new Chart(box.querySelector('#c-yr-mo'), {
    type: 'bar',
    data: {
      labels: moLabels,
      datasets: [
        { type: 'bar', label: kn ? 'ಆಯ್ಕೆ ಮಾಡಿದ ವರ್ಷ (ಮಿಮೀ)' : 'Selected year (mm)', data: new Array(12).fill(0), backgroundColor: '#1c5d8c' },
        { type: 'line', label: kn ? '30-ವರ್ಷ ಸಾಮಾನ್ಯ (ಮಿಮೀ)' : '30-yr normal (mm)', data: d.monthly_normal_mm || [], borderColor: '#2b1e12', borderDash: [4, 3], pointRadius: 2, tension: 0.25 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: true, labels: { boxWidth: 10, font: { size: 12 } } } },
      scales: { y: { beginAtZero: true } },
    },
  }));

  const label = box.querySelector('#yr-label');
  const slider = box.querySelector('#yr');
  const moTitle = box.querySelector('#yr-mo-title');
  const moNote = box.querySelector('#yr-mo-note');
  const fullNames = kn ? ['ಜನವರಿ', 'ಫೆಬ್ರವರಿ', 'ಮಾರ್ಚ್', 'ಏಪ್ರಿಲ್', 'ಮೇ', 'ಜೂನ್', 'ಜುಲೈ', 'ಆಗಸ್ಟ್', 'ಸೆಪ್ಟೆಂಬರ್', 'ಅಕ್ಟೋಬರ್', 'ನವೆಂಬರ್', 'ಡಿಸೆಂಬರ್'] : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const show = y => {
    const idx = d.years.indexOf(y);
    const v = d.basin_mean_mm[idx];
    const enso = [d.el_nino?.[idx] === 'Y' ? (kn ? 'ಎಲ್ ನಿನೊ' : 'El Niño') : null, d.la_nina?.[idx] === 'Y' ? (kn ? 'ಲಾ ನಿನಾ' : 'La Niña') : null].filter(Boolean).join(' / ');
    label.textContent = kn
      ? `${y}: ${fmt(v, 1)} ಮಿಮೀ (125-ವರ್ಷ ಸರಾಸರಿಗಿಂತ ${v >= mean ? '+' : ''}${fmt(v - mean)})${enso ? ` · ${enso}` : ''}`
      : `${y}: ${fmt(v, 1)} mm (${v >= mean ? '+' : ''}${fmt(v - mean)} vs 125-yr avg)${enso ? ` · ${enso}` : ''}`;
    chart.data.datasets[0].backgroundColor = d.years.map(x => (x === y ? '#9e5a00' : '#1c5d8c'));
    chart.update('none');

    const monthly = d.rows?.[idx]?.monthly || [];
    moTitle.textContent = String(y);
    if (monthly.length === 12) {
      const norms = d.monthly_normal_mm || [];
      moChart.data.datasets[0].data = monthly;
      moChart.data.datasets[0].backgroundColor = monthly.map((mv, mi) => (mv != null && norms[mi] && mv >= 1.5 * norms[mi] ? '#9e5a00' : '#1c5d8c'));
      moChart.update('none');
      let pkI = 0;
      for (let mi = 1; mi < 12; mi++) if ((monthly[mi] ?? -1) > (monthly[pkI] ?? -1)) pkI = mi;
      const pkVal = monthly[pkI];
      const pkNorm = norms[pkI];
      moNote.textContent = pkVal != null && pkNorm ? T.peakMo(fullNames[pkI], fmt(pkVal, 1), fmt(pkVal / pkNorm, 1), fmt(pkNorm, 1)) : '';
    }
  };

  slider.oninput = () => show(+slider.value);
  show(latestYr);
}

async function dividesChapter(box, api, T, kn = false) {
  const [subs, divides] = await Promise.all([loadJSON('subbasins.geojson'), loadJSON('valley_divides.geojson')]);
  const map = api.map;
  if (divides?.features?.length) {
    addTemp(map, 'valley-divides-src', divides, [
      { id: 'valley-divides-line', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['case', ['==', ['get', 'vrish_divide'], true], '#8b0000', '#4a2c11'], 'line-width': ['case', ['==', ['get', 'vrish_divide'], true], 4, 2.5], 'line-dasharray': [2, 1] } },
    ]);
  }
  if (subs?.features?.length && map.getStyle()?.glyphs) {
    const labelPts = {
      type: 'FeatureCollection',
      features: [
        ...subs.features.map(f => ({
          type: 'Feature',
          properties: { label: f.properties.name.replace(' Valley', '') },
          geometry: { type: 'Point', coordinates: [f.properties.label_lon, f.properties.label_lat] },
        })),
        { type: 'Feature', properties: { label: 'N · North Bengaluru (high ridge)' }, geometry: { type: 'Point', coordinates: [77.54, 13.10] } },
        { type: 'Feature', properties: { label: 'S · South outlet (toward Cauvery)' }, geometry: { type: 'Point', coordinates: [77.47, 12.82] } },
      ],
    };
    addTemp(map, 'subbasin-labels-src', labelPts, [
      { id: 'subbasin-labels', type: 'symbol',
        layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-max-width': 12 },
        paint: { 'text-color': '#2b1e12', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.6 } },
    ]);
  }
  const valleys = kn
    ? [['ವೃಷಭಾವತಿ', '#c47f17'], ['ಹೆಬ್ಬಾಳ ನಾಗವಾರ', '#2b6f9e'], ['ಕೋರಮಂಗಲ ಚಲ್ಲಘಟ್ಟ', '#3a7d44'], ['ಅರ್ಕಾವತಿ', '#7a4fa0'], ['ಸುವರ್ಣಮುಖಿ', '#b3402f']]
    : [['Vrishabhavati', '#c47f17'], ['Hebbal Nagawara', '#2b6f9e'], ['Koramangala Challaghatta', '#3a7d44'], ['Arkavathi', '#7a4fa0'], ['Suvarnamukhi', '#b3402f']];
  box.innerHTML = `<div class="legend-box">
    <b>${esc(T.valleysTitle)}</b>
    <div class="legend-grid">
      ${valleys.map(([n, c]) => `<div class="leg-item"><span class="leg-sw" style="background:${c}"></span><span>${esc(n)}</span></div>`).join('')}
      <div class="leg-item"><span class="leg-ln" style="background:#8b0000"></span><span>${esc(T.ridgeTxt)}</span></div>
      <div class="leg-item"><span class="leg-ln" style="background:#1d4f91"></span><span>${esc(T.riverTxt)}</span></div>
    </div>
  </div>
  <div class="ch-card" style="margin-top:8px">
    <b>${esc(T.readMap)}</b>
    <p class="muted" style="margin:4px 0 0">${esc(T.readMapBody)}</p>
  </div>`;
}

async function drainsChapter(box, api, T) {
  const [pd, sd, casc, ex, lost, wet] = await Promise.all([
    loadJSON('primary_drains.geojson'), loadJSON('secondary_drains.geojson'), loadJSON('cascade.json'),
    loadJSON('lakes_existing.geojson'), loadJSON('lakes_lost.geojson'), loadJSON('wetlands.geojson'),
  ]);
  const map = api.map;
  const pdKm = (pd?.features ?? []).reduce((a, f) => a + (f.properties.length_m || 0) / 1000, 0);
  const sdKm = (sd?.features ?? []).reduce((a, f) => a + (f.properties.length_m || 0) / 1000, 0);
  const ls = casc?.lake_storage;
  const lostHa = ls?.lost?.area_inside_basin_ha ?? 0;
  const exHa = ls?.existing?.area_inside_basin_ha ?? 0;
  const lostCnt = ls?.lost?.count_inside_basin ?? 0;
  const exCnt = ls?.existing?.count_inside_basin ?? 0;

  const labelFeats = [
    ...(ex?.features ?? []).map(f => ({ type: 'Feature', properties: { name: f.properties.name, kind: 'Existing' }, geometry: { type: 'Point', coordinates: [f.properties.label_lon, f.properties.label_lat] } })),
    ...(lost?.features ?? []).map(f => ({ type: 'Feature', properties: { name: f.properties.name, kind: 'Lost' }, geometry: { type: 'Point', coordinates: [f.properties.label_lon, f.properties.label_lat] } })),
  ].filter(f => f.geometry.coordinates[0] != null && f.properties.name && !String(f.properties.name).toLowerCase().includes('unknown'));

  if (labelFeats.length && map.getStyle()?.glyphs) {
    addTemp(map, 'lake-labels-src', { type: 'FeatureCollection', features: labelFeats }, [
      { id: 'lake-labels', type: 'symbol', minzoom: 11.2,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-max-width': 10 },
        paint: { 'text-color': ['case', ['==', ['get', 'kind'], 'Lost'], '#6e2c00', '#0b3c5d'], 'text-halo-color': '#fffaf0', 'text-halo-width': 1.4 } },
    ]);
  }

  const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true });
  const lakeLayers = ['lakes_existing', 'lakes_lost', 'wetlands'].filter(id => map.getLayer(id));
  const onMove = e => {
    const hits = map.queryRenderedFeatures(e.point, { layers: lakeLayers });
    map.getCanvas().style.cursor = hits.length ? 'pointer' : '';
  };
  const onClick = e => {
    const hits = map.queryRenderedFeatures(e.point, { layers: lakeLayers });
    if (!hits.length) return;
    const h = hits[0], p = h.properties;
    const kind = h.layer.id === 'lakes_lost' ? T.lostLakes : h.layer.id === 'lakes_existing' ? T.surviving : T.wetlands;
    popup.setLngLat(e.lngLat).setHTML(`<b>${esc(p.name || kind)}</b><br><small>${esc(kind)}${p.area_ha ? ` · ${fmt(p.area_ha, 1)} ha` : ''}${p.year ? ` · ${esc(p.year)}` : ''}${p.status ? ` · ${esc(p.status)}` : ''}</small>`).addTo(map);
  };
  map.on('mousemove', onMove);
  map.on('click', onClick);
  cleanups.push(() => { map.off('mousemove', onMove); map.off('click', onClick); popup.remove(); map.getCanvas().style.cursor = ''; });

  box.innerHTML = `<div class="notice">
      <b id="st-lost-headline"></b>
      <div class="muted" id="st-lost-sub"></div>
      <label class="lrow" style="margin-top:6px">${esc(T.depthLbl)} <b id="st-depth-val">1.0</b> m
        <input id="st-depth" type="range" min="0.5" max="2.0" step="0.1" value="1.0" aria-label="If restored lake depth was in metres">
      </label>
    </div>
    <div class="legend-box">
      <b>${esc(T.mapGuide)}</b>
      <div class="legend-grid">
        <div class="leg-item"><span class="leg-sw" style="background:#1d6fa5"></span><span>${esc(T.surviving)} (${ex?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-sw" style="background:#8b4513"></span><span>${esc(T.lostLakes)} (${lost?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-sw" style="background:#0096a0"></span><span>${esc(T.wetlands)} (${wet?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-ln" style="background:#2b6f9e"></span><span>${esc(T.mainDrains)} (${pd?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-ln" style="background:#5a9bd4"></span><span>${esc(T.sideDrains)} (${sd?.features?.length ?? 0})</span></div>
      </div>
    </div>
    <div class="kpis">
      <div class="kpi"><b>${fmt(pd?.features?.length)}</b><span>${esc(T.mainDrains)} (${fmt(pdKm, 1)} km)</span></div>
      <div class="kpi"><b>${fmt(sd?.features?.length)}</b><span>${esc(T.sideDrains)} (${fmt(sdKm, 1)} km)</span></div>
      <div class="kpi"><b>${fmt(exCnt)}</b><span>${esc(T.surviving)} (${fmt(exHa, 1)} ha)</span></div>
      <div class="kpi"><b>${fmt(lostCnt)}</b><span>${esc(T.lostLakes)} (${fmt(lostHa, 1)} ha)</span></div>
    </div>
    <div class="stopcard" id="st-sdg"></div>
    <p class="muted">${esc(T.lakeTip)}</p>`;

  const updateDepth = () => {
    const d = +box.querySelector('#st-depth').value;
    box.querySelector('#st-depth-val').textContent = d.toFixed(1);
    const litresIn = lostHa * 10000 * d * 1000;
    const blIn = litresIn / 1e9;
    const peopleDays = litresIn / 135;
    box.querySelector('#st-lost-headline').textContent = T.lostHeadline(blIn.toFixed(2));
    box.querySelector('#st-lost-sub').textContent = T.lostSub(fmt(lostHa, 1), d.toFixed(1));
    box.querySelector('#st-sdg').innerHTML = `<h3>${esc(T.impact)}</h3>
      <p class="muted">${esc(T.impactBody(blIn.toFixed(2), fmt(peopleDays / 1e6, 1)))}</p>
      <p class="muted">${esc(T.sdgLine)}</p>`;
  };
  box.querySelector('#st-depth').oninput = updateDepth;
  updateDepth();
}

// ---- Chapter 4: droplet journey ----------------------------------------------------------------
const lerp = (a, b, t) => a + (b - a) * t;
function chaikin(coords, iters = 3) {
  let pts = coords;
  for (let k = 0; k < iters; k++) {
    if (pts.length < 3) break;
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      out.push([0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]]);
      out.push([0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

function at(km, d) {
  let lo = 0, hi = km.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; km[m] <= d ? (lo = m) : (hi = m); }
  const t = km[hi] === km[lo] ? 0 : Math.min(1, Math.max(0, (d - km[lo]) / (km[hi] - km[lo])));
  return [lo, t];
}

async function journeyChapter(box, api, S, T, kn = false) {
  const j = S?.journey;
  if (!j?.path?.length) { box.innerHTML = `<div class="notice">${kn ? 'ನದಿ ಪಯಣದ ಮಾಹಿತಿ ಇನ್ನೂ ಸಿದ್ಧವಾಗಿಲ್ಲ.' : 'River journey data is not built yet.'}</div>`; return; }
  const map = api.map, stops = j.stops, total = j.length_km;
  const rivers = await loadJSON('rivers.geojson');

  box.innerHTML = `<div class="kpis"><div class="kpi"><b>${fmt(total, 1)} km</b><span>${esc(T.riverLen)}</span></div><div class="kpi"><b>${fmt(j.drop_m)} m</b><span>${esc(T.dropM)}</span></div></div>
    <div class="chartbox"><canvas id="c-prof"></canvas></div>
    <div class="stopcard" id="stopcard" aria-live="polite"></div>
    <div class="row">${reduce ? '' : `<button type="button" class="btn" id="jplay">${esc(T.playJ)}</button>`}<button type="button" class="btn ghost" id="jnext">${esc(T.nextStop)}</button><button type="button" class="btn ghost" id="jsea">${esc(T.seaBtn)}</button></div>`;

  const smoothNetwork = {
    type: 'FeatureCollection',
    features: (rivers?.features ?? []).map(f => ({
      ...f,
      geometry: { type: 'LineString', coordinates: chaikin(f.geometry.coordinates, 2) },
    })),
  };
  const smoothMain = chaikin(j.path, 3);
  addTemp(map, 'journey-net', smoothNetwork, [
    { id: 'journey-casing', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#183046', 'line-width': ['interpolate', ['linear'], ['get', 'up_km2'], 15, 4.5, 190, 12], 'line-opacity': 0.85 } },
    { id: 'journey-channel', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#2b6f9e', 'line-width': ['interpolate', ['linear'], ['get', 'up_km2'], 15, 2.5, 190, 8.5], 'line-opacity': 0.95 } },
  ]);
  addTemp(map, 'journey-path', ln(smoothMain), [
    { id: 'journey-path', type: 'line', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1d5680', 'line-width': 4, 'line-opacity': 0.5 } },
    { id: 'journey-flow', type: 'line', layout: { 'line-cap': 'butt' }, paint: { 'line-color': '#9be2ff', 'line-width': 2.5, 'line-dasharray': [2, 3], 'line-opacity': 0.9 } },
  ]);

  if (!reduce) {
    const dashSeq = [[2, 3], [0, 1, 2, 2], [0, 2, 2, 1], [0, 3, 2, 0], [1, 3, 1, 0]];
    let dsIdx = 0;
    const flowTimer = setInterval(() => {
      if (map.getLayer('journey-flow')) {
        map.setPaintProperty('journey-flow', 'line-dasharray', dashSeq[dsIdx % dashSeq.length]);
        dsIdx++;
      }
    }, 140);
    cleanups.push(() => clearInterval(flowTimer));
  }

  const stopFC = {
    type: 'FeatureCollection',
    features: stops.map((s, idx) => ({
      type: 'Feature',
      properties: { num: String(s.num ?? idx + 1), title: s.title, label: `${s.num ?? idx + 1}. ${s.title}` },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
    })),
  };
  const stopLayers = [
    { id: 'journey-stops', type: 'circle', paint: { 'circle-radius': 9, 'circle-color': '#fffaf0', 'circle-stroke-color': '#2b1e12', 'circle-stroke-width': 2 } },
  ];
  if (map.getStyle()?.glyphs) {
    stopLayers.push({
      id: 'journey-stop-nums', type: 'symbol',
      layout: { 'text-field': ['get', 'num'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true },
      paint: { 'text-color': '#2b1e12' },
    });
    stopLayers.push({
      id: 'journey-stop-titles', type: 'symbol',
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-offset': [0, 1.4], 'text-anchor': 'top' },
      paint: { 'text-color': '#2b1e12', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.5 },
    });
  }
  addTemp(map, 'journey-stops', stopFC, stopLayers);

  const drop = addTemp(map, 'droplet', pt(j.path[0]), [
    { id: 'droplet-halo', type: 'circle', paint: { 'circle-radius': 14, 'circle-color': '#2b6f9e', 'circle-opacity': 0.25 } },
    { id: 'droplet', type: 'circle', paint: { 'circle-radius': 7, 'circle-color': '#2b9ae0', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } }]);
  const sea = addTemp(map, 'sea-route', ln([]), [
    { id: 'sea-route', type: 'line', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#663a8c', 'line-width': 3.5, 'line-dasharray': [2, 1.5] } }]);
  const wpLayers = [
    { id: 'sea-waypoints', type: 'circle', paint: { 'circle-radius': 6, 'circle-color': '#663a8c', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } },
  ];
  if (map.getStyle()?.glyphs) {
    wpLayers.push({
      id: 'sea-waypoint-labels', type: 'symbol',
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, -1.2], 'text-anchor': 'bottom' },
      paint: { 'text-color': '#4a226b', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.5 },
    });
  }
  const seaWp = addTemp(map, 'sea-waypoints-src', { type: 'FeatureCollection', features: [] }, wpLayers);

  const prof = j.profile.map(([x, y]) => ({ x, y }));
  const chart = track(new Chart(box.querySelector('#c-prof'), {
    type: 'line',
    data: { datasets: [
      { label: 'Height', data: prof, borderColor: '#1f6a3a', backgroundColor: '#1f6a3a33', fill: true, pointRadius: 0, tension: 0.2 },
      { label: 'Water drop', data: [prof[0]], borderColor: '#2b9ae0', backgroundColor: '#2b9ae0', pointRadius: 7, showLine: false },
    ] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => `${fmt(x.raw.y)} ${kn ? 'ಮೀ ಎತ್ತರ' : 'm high'} (${fmt(x.raw.x, 1)} ${kn ? 'ಕಿಮೀ' : 'km'})` } } },
      scales: { x: { type: 'linear', min: 0, max: total, title: { display: true, text: kn ? 'ನದಿ ಉದ್ದ (ಕಿಮೀ)' : 'Distance along river (km)' } }, y: { title: { display: true, text: kn ? 'ಎತ್ತರ (ಮೀ)' : 'Height above sea (m)' } } } },
  }));
  const elevAt = d => { const k = prof.findIndex(p => p.x >= d); if (k <= 0) return prof[0].y; return lerp(prof[k - 1].y, prof[k].y, (d - prof[k - 1].x) / ((prof[k].x - prof[k - 1].x) || 1)); };

  let d = 0, nextStop = 0, playing = false, last = 0, pauseUntil = 0;
  const place = (dist, follow) => {
    const [i, t] = at(j.km, dist), a = j.path[i], b = j.path[Math.min(i + 1, j.path.length - 1)];
    const c = [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
    drop.setData(pt(c));
    chart.data.datasets[1].data = [{ x: dist, y: elevAt(dist) }]; chart.update('none');
    if (follow) map.jumpTo({ center: c });
  };
  const card = box.querySelector('#stopcard');
  const showStop = (k, pausedMsg = false) => {
    const s = stops[k];
    const num = s.num ?? k + 1;
    const cleanWhy = String(s.why || s.sub).replace(/bottlenecks/gi, 'blocked spots').replace(/flood spots/gi, 'known flood spots');
    const pauseNote = pausedMsg ? `<div class="notice" style="padding:6px 8px;margin:4px 0"><b>${esc(T.pausedAt(num, stops.length, cleanWhy))}</b></div>` : '';
    card.innerHTML = `${pauseNote}<h3>${num}. ${esc(s.title)}</h3>
      <div class="muted">${esc(s.sub)}</div>
      <p><b>${esc(T.whyStop)}</b> ${esc(cleanWhy)}</p>
      <p class="muted">${esc(T.elevNote(fmt(s.km, 1), fmt(s.elev)))}</p>`;
  };
  const showSea = () => {
    const t = S.to_sea; if (!t?.path?.length) return;
    const contPath = [j.path[j.path.length - 1], ...t.path];
    sea.setData(ln(contPath));
    const wps = t.waypoints || [];
    seaWp.setData({
      type: 'FeatureCollection',
      features: wps.map(w => ({
        type: 'Feature',
        properties: { label: `${w.name} (${fmt(w.km, 1)} km)` },
        geometry: { type: 'Point', coordinates: [w.lon, w.lat] },
      })),
    });
    const xs = contPath.map(p => p[0]), ys = contPath.map(p => p[1]);
    map.fitBounds([[Math.min(...xs, ...j.path.map(p => p[0])), Math.min(...ys)], [Math.max(...xs), Math.max(...ys, ...j.path.map(p => p[1]))]], { padding: 40, pitch: 0, bearing: 0, duration: reduce ? 0 : 1800 });
    card.innerHTML = `<h3>${esc(T.seaTitle)}</h3>
      <p class="muted">${esc(T.seaDesc(fmt(total, 1), fmt(t.length_km)))}</p>
      ${wps.length ? `<ul class="muted" style="padding-left:18px;margin:4px 0">${wps.map(w => `<li><b>${esc(w.name)}</b>: ${fmt(w.km, 1)} km</li>`).join('')}</ul>` : ''}`;
  };

  const setPlaying = on => { playing = on; const b = box.querySelector('#jplay'); if (b) b.textContent = on ? T.pauseJ : T.playJ; };
  const frame = t => {
    if (!playing) return;
    const dt = Math.min(100, t - last); last = t;
    if (t >= pauseUntil) {
      d = Math.min(total, d + (dt / 1000) * (total / 18));
      const s = stops[nextStop];
      if (s && d >= s.km) { d = s.km; showStop(nextStop, true); nextStop++; pauseUntil = t + 2200; }
      place(d, true);
      if (d >= total && nextStop >= stops.length) { setPlaying(false); showSea(); return; }
    }
    raf = requestAnimationFrame(frame);
  };
  const reset = () => { d = 0; nextStop = 0; sea.setData(ln([])); seaWp.setData({ type: 'FeatureCollection', features: [] }); place(0, false); showStop(0, false); nextStop = 1; };
  const play = () => {
    if (playing) { setPlaying(false); cancelAnimationFrame(raf); return; }
    if (d >= total) reset();
    sea.setData(ln([])); seaWp.setData({ type: 'FeatureCollection', features: [] });
    map.easeTo({ center: j.path[Math.round(d / total * (j.path.length - 1))], zoom: 12, pitch: 45, duration: 800 });
    setPlaying(true); pauseUntil = performance.now() + 900; last = performance.now(); raf = requestAnimationFrame(frame);
  };
  const jump = () => {
    setPlaying(false); cancelAnimationFrame(raf);
    if (nextStop >= stops.length) { showSea(); nextStop = 0; return; }
    const s = stops[nextStop]; d = s.km; place(d, false); showStop(nextStop, false); nextStop++;
    map.easeTo({ center: [s.lon, s.lat], zoom: 12.5, duration: reduce ? 0 : 900 });
  };
  box.querySelector('#jplay')?.addEventListener('click', play);
  box.querySelector('#jnext').onclick = jump;
  box.querySelector('#jsea').onclick = () => { setPlaying(false); cancelAnimationFrame(raf); showSea(); };
  cleanups.push(() => { playing = false; });
  reset();
}

const PLAIN_TYP = {
  t5: 'Buildings right next to drain',
  t8: 'Drain inside private property',
  t1: 'Road & footpath beside drain',
  t3: 'Highway beside drain',
  t6: 'Lake path beside drain',
  t10: 'Open ground beside drain',
  t11: 'Farm land beside drain',
  t12: 'Empty plot beside drain',
};
const PLAIN_TYP_KN = {
  t5: 'ಕಾಲುವೆಗೆ ತಾಗಿದ ಕಟ್ಟಡಗಳು',
  t8: 'ಖಾಸಗಿ ಆವರಣದೊಳಗೆ ಕಾಲುವೆ',
  t1: 'ರಸ್ತೆ ಮತ್ತು ಪಾದಚಾರಿ ಮಾರ್ಗ',
  t3: 'ಹೆದ್ದಾರಿ ಪಕ್ಕದ ಕಾಲುವೆ',
  t6: 'ಕೆರೆ ದಂಡೆ ಮಾರ್ಗ',
  t10: 'ಉದ್ಯಾನ / ತೆರೆದ ಮೈದಾನ',
  t11: 'ಕೃಷಿ ಭೂಮಿ ಪಕ್ಕದ ಕಾಲುವೆ',
  t12: 'ಖಾಲಿ ನಿವೇಶನ ಪಕ್ಕದ ಕಾಲುವೆ',
};

async function floodChapter(box, T, kn = false) {
  const [fl, vl, tp] = await Promise.all([loadJSON('flood_prone.geojson'), loadJSON('vulnerable.geojson'), loadJSON('typology.geojson')]);
  const counts = {};
  for (const f of tp?.features ?? []) {
    const k = (kn ? PLAIN_TYP_KN[f.properties.code] : PLAIN_TYP[f.properties.code]) || f.properties.typology || (kn ? 'ಇತರೆ' : 'Other');
    counts[k] = (counts[k] || 0) + 1;
  }
  const topTyp = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const inV = fc => (fc?.features ?? []).filter(f => f.properties.in_vrishabhavati).length;
  box.innerHTML = `<div class="kpis">
      <div class="kpi"><b>${inV(fl)}</b><span>${esc(T.floodInV)}</span></div>
      <div class="kpi"><b>${inV(vl)}</b><span>${esc(T.vulnInV)}</span></div>
    </div>
    <div class="ch-card">
      <b>${esc(T.besideDrains(fmt(tp?.features?.length)))}</b>
      <div class="tbl-wrap"><table style="margin-top:6px"><tbody>${topTyp.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${fmt(v)}</b></td></tr>`).join('')}</tbody></table></div>
    </div>`;
}

function normWard(s) {
  return String(s || '').toLowerCase().replace(/^\d+\s*-\s*/, '').replace(/\bward\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

async function grievanceChapter(box, gr, api, T, kn = false) {
  if (!gr) { box.innerHTML = `<div class="notice">${kn ? 'ದೂರುಗಳ ಮಾಹಿತಿ ಇನ್ನೂ ಸಿದ್ಧವಾಗಿಲ್ಲ.' : 'Complaints summary not built yet.'}</div>`; return; }
  const map = api.map;
  const wardsFC = await loadJSON('wards.geojson');
  const matchedMap = new Map((gr.vrish_wards || []).map(w => [normWard(w.ward), w]));

  if (wardsFC?.features?.length) {
    const matchedFeats = wardsFC.features.filter(f => matchedMap.has(normWard(f.properties.name)));
    addTemp(map, 'matched-wards-src', { type: 'FeatureCollection', features: matchedFeats }, [
      { id: 'matched-wards-outline', type: 'line', paint: { 'line-color': '#2b1e12', 'line-width': 2.5 } },
    ]);
  }

  const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true });
  const onMove = e => {
    if (!map.getLayer('wards')) return;
    const hits = map.queryRenderedFeatures(e.point, { layers: ['wards'] });
    map.getCanvas().style.cursor = hits.length ? 'pointer' : '';
  };
  const onClick = e => {
    if (!map.getLayer('wards')) return;
    const hits = map.queryRenderedFeatures(e.point, { layers: ['wards'] });
    if (!hits.length) return;
    const p = hits[0].properties;
    const m = matchedMap.get(normWard(p.name));
    const rate = p.area_km2 ? (p.water_complaints || 0) / p.area_km2 : null;
    popup.setLngLat(e.lngLat).setHTML(`<b>${esc(p.name)}</b>${m ? ` <span class="badge Observed">${kn ? 'ಮುಖ್ಯ ಕಾಲುವೆ ಪಕ್ಕ' : 'Along main drain'}</span>` : ''}<br>
      <small>${kn ? 'ನೀರು/ಕಾಲುವೆ ದೂರುಗಳು:' : 'Water/drain complaints:'} <b>${fmt(m?.water_drain ?? p.water_complaints)}</b> (${rate != null ? `${fmt(rate, 1)}/km²` : '–'})<br>
      ${kn ? 'ಒಟ್ಟು ದೂರುಗಳು:' : 'All complaints:'} ${fmt(m?.total ?? p.total_complaints)}${m?.closed_pct != null ? ` · ${kn ? 'ಪರಿಹಾರ:' : 'Resolved:'} ${fmt(m.closed_pct, 1)}%` : ''}</small>`).addTo(map);
  };
  map.on('mousemove', onMove);
  map.on('click', onClick);
  cleanups.push(() => { map.off('mousemove', onMove); map.off('click', onClick); popup.remove(); map.getCanvas().style.cursor = ''; });

  box.innerHTML = `<div class="kpis">
      <div class="kpi"><b>${fmt(gr.water_drain_complaints)}</b><span>${esc(T.colCity)}</span></div>
      <div class="kpi"><b>${fmt(gr.vrish_ward_water_complaints)}</b><span>${esc(T.colValley(gr.vrish_wards.length))}</span></div>
    </div>
    <div class="legend-box">
      <b>${esc(T.wardLeg)}</b>
      <div class="leg-scale" style="margin-top:4px"><span>0</span><i style="background:linear-gradient(90deg,#f6e8c3,#fdd49e,#e08a00,#b3402f)"></i><span>50+</span></div>
      <div class="leg-item" style="margin-top:4px"><span class="leg-ln" style="background:#2b1e12;height:3px"></span><span>${esc(T.wardMatched(gr.vrish_wards.length))}</span></div>
    </div>
    <div class="ch-card">
      <b>${esc(T.topWards)}</b>
      <table style="margin-top:6px"><thead><tr><th>${esc(T.thWard)}</th><th>${esc(T.thWd)}</th><th>${esc(T.thTot)}</th></tr></thead><tbody>
        ${gr.vrish_wards.slice(0, 6).map(w => `<tr><td>${esc(w.ward)}</td><td><b>${fmt(w.water_drain)}</b></td><td>${fmt(w.total)}</td></tr>`).join('')}
      </tbody></table>
    </div>`;
}
