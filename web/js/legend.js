// Reusable map legend driven by currently visible layers and active view mode.
import { esc } from './data.js';

export const TYPOLOGY_COLORS = [
  ['t5', '#b32400', 'Buildings very close to drain'],
  ['t8', '#6e0000', 'Drain passes inside private compound'],
  ['t1', '#c47f17', 'Road & footpath beside drain'],
  ['t3', '#9e5a00', 'Highway / Ring Road beside drain'],
  ['t6', '#1c5d8c', 'Lake & walking path beside drain'],
  ['t10', '#1f6a3a', 'Park / open ground beside drain'],
  ['t11', '#4d8a19', 'Farmland beside drain'],
  ['t12', '#7a5e3c', 'Open vacant plot beside drain'],
  ['other', '#5c4d3e', 'Other drain edge'],
];

const LABELS = {
  en: {
    legend: 'Map guide',
    tiers: 'Flood stress in simulation',
    tierNames: ['● Lower (<30)', '◆ Medium (30–49)', '▲ High (50–74)', '▲ Very High (75+)'],
    blocked: 'Blocked stretch (orange) · Downstream surge (purple)',
    basin: 'Vrishabhavati valley border',
    rivers: 'Main river stretches',
    primary_drains: 'Main storm drain (Raja Kaluve)',
    secondary_drains: 'Feeder street drains',
    lakes_existing: 'Lakes that exist today',
    lakes_lost: 'Lost / built-over lakes',
    wetlands: 'Wetlands',
    flood_prone: 'Known flood spot (city record)',
    vulnerable: 'At-risk low spot',
    bottlenecks: 'Blocked spot (waste / stagnant water)',
    wards: 'Wards (shaded by 2025 complaints)',
    subbasins: 'Bengaluru drainage areas',
    typology: 'What is built along the drain',
  },
  kn: {
    legend: 'ನಕ್ಷೆ ಸೂಚಿ',
    tiers: 'ಮಳೆ ಪರೀಕ್ಷೆಯ ಹಂತಗಳು',
    tierNames: ['● ಕಡಿಮೆ (<30)', '◆ ಮಧ್ಯಮ (30–49)', '▲ ಹೆಚ್ಚು (50–74)', '▲ ತೀವ್ರ (75+)'],
    blocked: 'ತಡೆಹಿಡಿದ ಭಾಗ · ಕೆಳಗಿನ ಹರಿವು ಪ್ರಭಾವ',
    basin: 'ವೃಷಭಾವತಿ ಕಣಿವೆ ಗಡಿ',
    rivers: 'ಮುಖ್ಯ ನದಿ ಪಾತ್ರ',
    primary_drains: 'ಮುಖ್ಯ ರಾಜಕಾಲುವೆ',
    secondary_drains: 'ಬೀದಿ ಕಾಲುವೆಗಳು',
    lakes_existing: 'ಇಂದಿಗೂ ಇರುವ ಕೆರೆಗಳು',
    lakes_lost: 'ಕಳೆದುಹೋದ / ಮುಚ್ಚಿದ ಕೆರೆಗಳು',
    wetlands: 'ತೇವಭೂಮಿಗಳು',
    flood_prone: 'ಪ್ರವಾಹ ಪೀಡಿತ ತಾಣ',
    vulnerable: 'ತಗ್ಗು / ಅಪಾಯದ ಸ್ಥಳ',
    bottlenecks: 'ಕಾಲುವೆ ತಡೆ (ತ್ಯಾಜ್ಯ / ನಿಂತ ನೀರು)',
    wards: 'ವಾರ್ಡ್‌ಗಳು (2025 ದೂರುಗಳು)',
    subbasins: 'ಬೆಂಗಳೂರು ಜಲಾನಯನ ಪ್ರದೇಶಗಳು',
    typology: 'ಕಾಲುವೆ ಅಂಚಿನಲ್ಲಿ ಏನಿದೆ',
  },
};

export function renderLegend(el, { visibleIds = [], mode = 'start', lang = 'en', collapsed = false }) {
  if (!el) return;
  const L = LABELS[lang] || LABELS.en;
  const vis = new Set(visibleIds);
  const items = [];

  const sw = (col, text) => `<div class="leg-item"><span class="leg-sw" style="background:${col}"></span><span>${esc(text)}</span></div>`;
  const ln = (col, text, h = 4) => `<div class="leg-item"><span class="leg-ln" style="background:${col};height:${h}px"></span><span>${esc(text)}</span></div>`;
  const pt = (col, text) => `<div class="leg-item"><span class="leg-pt" style="background:${col}"></span><span>${esc(text)}</span></div>`;

  if (mode === 'cascade') {
    items.push(`<div class="leg-group"><b>${esc(L.tiers)}</b>`);
    items.push(ln('#1f6a3a', L.tierNames[0], 5), ln('#9e5a00', L.tierNames[1], 5), ln('#b32400', L.tierNames[2], 5), ln('#700000', L.tierNames[3], 5));
    items.push(ln('#e08a00', L.blocked, 4));
    items.push('</div>');
  }

  if (vis.has('flood_prone')) items.push(pt('#b32400', L.flood_prone));
  if (vis.has('vulnerable')) items.push(pt('#c47f17', L.vulnerable));
  if (vis.has('bottlenecks')) items.push(pt('#8b1e3f', L.bottlenecks));

  if (vis.has('primary_drains')) items.push(ln('#2b6f9e', L.primary_drains, 3));
  if (vis.has('secondary_drains')) items.push(ln('#5a9bd4', L.secondary_drains, 2));
  if (vis.has('rivers') && mode !== 'cascade') items.push(ln('#1d4f91', L.rivers, 4));
  if (vis.has('basin')) items.push(ln('#9e5a00', L.basin, 3));

  if (vis.has('lakes_existing')) items.push(sw('#1d6fa5', L.lakes_existing));
  if (vis.has('lakes_lost')) items.push(sw('#8b4513', L.lakes_lost));
  if (vis.has('wetlands')) items.push(sw('#0096a0', L.wetlands));
  if (vis.has('subbasins')) items.push(sw('#2b6f9e', L.subbasins));
  if (vis.has('wards')) {
    items.push(`<div class="leg-group"><b>${esc(L.wards)}</b>
      <div class="leg-scale"><span>0</span><i style="background:linear-gradient(90deg,#f6e8c3,#fdd49e,#e08a00,#b3402f)"></i><span>50+</span></div></div>`);
  }

  if (vis.has('typology')) {
    items.push(`<div class="leg-group"><b>${esc(L.typology)}</b>`);
    for (const [, col, label] of TYPOLOGY_COLORS) items.push(ln(col, label, 3));
    items.push('</div>');
  }

  if (!items.length) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.innerHTML = `<button type="button" class="leg-head" id="leg-toggle" aria-expanded="${!collapsed}">${esc(L.legend)} ${collapsed ? '▸' : '▾'}</button>
    <div class="leg-body" ${collapsed ? 'hidden' : ''}>${items.join('')}</div>`;
}
