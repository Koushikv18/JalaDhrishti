// Reusable map legend driven by currently visible layers and active view mode.
import { esc } from './data.js';

export const TYPOLOGY_COLORS = [
  ['t5', '#d7301f', 'Property adjacent w/ setback (t5)'],
  ['t8', '#8b0000', 'Inside private property / campus (t8)'],
  ['t1', '#e08a00', 'Road adjacent w/ footpath (t1)'],
  ['t3', '#b35a00', 'Ring road / highway adjacent (t3)'],
  ['t6', '#1d6fa5', 'Lake adjacent w/ pathway (t6)'],
  ['t10', '#3a7d44', 'Open space adjacent (t10)'],
  ['t11', '#66a61e', 'Agricultural land adjacent (t11)'],
  ['t12', '#8c6d46', 'Vacant land adjacent (t12)'],
  ['other', '#7a6a58', 'Other / unclassified edge (t2, t4)'],
];

const LABELS = {
  en: {
    legend: 'Legend',
    tiers: 'Simulator Priority Tiers',
    tierNames: ['Low (<30)', 'Moderate (30–49)', 'High (50–74)', 'Critical (75+)'],
    blocked: 'Blocked reach (amber) · Downstream hop surge (purple)',
    basin: 'Vrishabhavati valley boundary',
    rivers: 'Vrishabhavati river network (HydroRIVERS)',
    primary_drains: 'Primary drains (Raja Kaluves)',
    secondary_drains: 'Secondary drains (feeder channels)',
    lakes_existing: 'Existing lakes',
    lakes_lost: 'Lost / encroached lakes',
    wetlands: 'Wetlands',
    flood_prone: 'Flood-prone hotspot (BBMP mapped flooding)',
    vulnerable: 'Vulnerable spot (KGIS flood-vulnerable location)',
    bottlenecks: 'Audit bottleneck (stagnation, solid waste, flood history)',
    wards: 'GBA wards (shaded by water/drain complaints)',
    subbasins: 'Bengaluru valley sub-basins',
    typology: 'Drain-edge typology',
  },
  kn: {
    legend: 'ನಕ್ಷೆ ಸೂಚಿ (Legend)',
    tiers: 'ಸಿಮ್ಯುಲೇಟರ್ ಆದ್ಯತಾ ಹಂತಗಳು',
    tierNames: ['ಕಡಿಮೆ (<30)', 'ಮಧ್ಯಮ (30–49)', 'ಹೆಚ್ಚು (50–74)', 'ಗಂಭೀರ (75+)'],
    blocked: 'ತಡೆಹಿಡಿದ ಕಾಲುವೆ · ಕೆಳಹರಿವು ಪ್ರಭಾವ',
    basin: 'ವೃಷಭಾವತಿ ಕಣಿವೆ ಗಡಿ',
    rivers: 'ವೃಷಭಾವತಿ ನದಿ ಜಾಲ',
    primary_drains: 'ಪ್ರಮುಖ ರಾಜಕಾಲುವೆಗಳು',
    secondary_drains: 'ದ್ವಿತೀಯ ಕಾಲುವೆಗಳು',
    lakes_existing: 'ಇರುವ ಕೆರೆಗಳು',
    lakes_lost: 'ಕಳೆದುಹೋದ / ಒತ್ತುವರಿ ಕೆರೆಗಳು',
    wetlands: 'ತೇವಭೂಮಿಗಳು',
    flood_prone: 'ಪ್ರವಾಹ ಪೀಡಿತ ತಾಣ (BBMP)',
    vulnerable: 'ದುರ್ಬಲ ತಾಣ (KGIS)',
    bottlenecks: 'ತಪಾಸಣಾ ತಡೆ (ತ್ಯಾಜ್ಯ / ನಿಂತ ನೀರು)',
    wards: 'ವಾರ್ಡ್‌ಗಳು (ನೀರು/ಕಾಲುವೆ ದೂರುಗಳು)',
    subbasins: 'ಬೆಂಗಳೂರು ಕಣಿವೆ ಉಪ-ಜಲಾನಯನ',
    typology: 'ಕಾಲುವೆ ಅಂಚಿನ ವರ್ಗೀಕರಣ',
  },
};

export function renderLegend(el, { visibleIds = [], mode = 'explorer', lang = 'en', collapsed = false }) {
  if (!el) return;
  const L = LABELS[lang] || LABELS.en;
  const vis = new Set(visibleIds);
  const items = [];

  const sw = (col, text) => `<div class="leg-item"><span class="leg-sw" style="background:${col}"></span><span>${esc(text)}</span></div>`;
  const ln = (col, text, h = 4) => `<div class="leg-item"><span class="leg-ln" style="background:${col};height:${h}px"></span><span>${esc(text)}</span></div>`;
  const pt = (col, text) => `<div class="leg-item"><span class="leg-pt" style="background:${col}"></span><span>${esc(text)}</span></div>`;

  if (mode === 'cascade') {
    items.push(`<div class="leg-group"><b>${esc(L.tiers)}</b>`);
    items.push(ln('#3a7d44', L.tierNames[0], 5), ln('#c47f17', L.tierNames[1], 5), ln('#d7301f', L.tierNames[2], 5), ln('#8b0000', L.tierNames[3], 5));
    items.push(ln('#e08a00', L.blocked, 4));
    items.push('</div>');
  }

  if (vis.has('flood_prone')) items.push(pt('#d7301f', L.flood_prone));
  if (vis.has('vulnerable')) items.push(pt('#e08a00', L.vulnerable));
  if (vis.has('bottlenecks')) items.push(pt('#8b1e3f', L.bottlenecks));

  if (vis.has('primary_drains')) items.push(ln('#2b6f9e', L.primary_drains, 3));
  if (vis.has('secondary_drains')) items.push(ln('#5a9bd4', L.secondary_drains, 2));
  if (vis.has('rivers') && mode !== 'cascade') items.push(ln('#1d4f91', L.rivers, 4));
  if (vis.has('basin')) items.push(ln('#c47f17', L.basin, 3));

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
  el.innerHTML = `<button type="button" class="leg-head" id="leg-toggle">${esc(L.legend)} ${collapsed ? '▸' : '▾'}</button>
    <div class="leg-body" ${collapsed ? 'hidden' : ''}>${items.join('')}</div>`;
}
