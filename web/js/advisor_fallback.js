// Offline template advice generator when Gemini proxy is unreachable or returns an error.
// Uses only deterministic work_type rules, numbers, and escalation_directory already present in context.

export const FALLBACK_BANNER = {
  en: 'Template advice (AI unavailable)',
  kn: 'ಟೆಂಪ್ಲೇಟ್ ಸಲಹೆ (AI ಲಭ್ಯವಿಲ್ಲ)',
};

const WORK_LABELS_EN = {
  maintenance: 'Clear blocked drains & silt accumulation',
  capacity_restoration: 'Expand bottlenecked channel capacity',
  encroachment_removal: 'Clear encroached drain-edge obstructions per survey',
  lake_rejuvenation: 'Restore lost lake retention basin',
  connectivity_repair: 'Restore cut/blocked reach flow connection',
  monitoring: 'Collect local field audit & depth monitoring data',
};

const WORK_LABELS_KN = {
  maintenance: 'ತಡೆಹಿಡಿದ ಕಾಲುವೆ ಮತ್ತು ಹೂಳು ಸ್ವಚ್ಛಗೊಳಿಸುವುದು',
  capacity_restoration: 'ಕಾಲುವೆ ಹರಿವಿನ ಸಾಮರ್ಥ್ಯ ಹೆಚ್ಚಿಸುವುದು',
  encroachment_removal: 'ಸಮೀಕ್ಷೆಯಂತೆ ಕಾಲುವೆ ಅಂಚಿನ ಅಡೆತಡೆ ತೆರವುಗೊಳಿಸುವುದು',
  lake_rejuvenation: 'ಕಳೆದುಹೋದ ಕೆರೆ ಸಂಗ್ರಹ ಸಾಮರ್ಥ್ಯ ಪುನರುಜ್ಜೀವನ',
  connectivity_repair: 'ಕಡಿತಗೊಂಡ ಕಾಲುವೆ ಸಂಪರ್ಕ ಸರಿಪಡಿಸುವುದು',
  monitoring: 'ಕ್ಷೇತ್ರ ತಪಾಸಣೆ ಮತ್ತು ಆಳದ ದತ್ತಾಂಶ ಸಂಗ್ರಹಣೆ',
};

export function buildAuthorityFallback(context, language = 'en') {
  const kn = language === 'kn';
  const pts = Array.isArray(context?.problem_points) ? context.problem_points : [];
  const rain = context?.scenario?.rain_mm ?? 'not in our data';

  const items = pts.map(pt => {
    const wt = pt.work_type || 'monitoring';
    const ovTxt = pt.overflow_ml != null ? `${pt.overflow_ml} ML` : 'not in our data';
    const capTxt = pt.capacity_ml != null ? `${pt.capacity_ml} ML` : 'not in our data';
    const bTxt = pt.bottlenecks ?? 'not in our data';
    const lakeTxt = pt.lost_lake_ha ?? 'not in our data';
    const encTxt = pt.encroached_edge_share != null ? `${Math.round(pt.encroached_edge_share * 100)}%` : 'not in our data';

    const wrong = kn
      ? `${pt.reach_or_location}: ${rain} mm/day ಮಳೆಯಲ್ಲಿ overflow ${ovTxt} (ಸಾಮರ್ಥ್ಯ ${capTxt}); ತಡೆಗಳು ${bTxt}, ಕಳೆದ ಕೆರೆ ${lakeTxt} ha, encroached share ${encTxt}.`
      : `${pt.reach_or_location}: under ${rain} mm/day, model overflow is ${ovTxt} (capacity ${capTxt}); bottlenecks: ${bTxt}, lost lake area: ${lakeTxt} ha, encroached edge share: ${encTxt}.`;

    const why = kn
      ? `${WORK_LABELS_KN[wt] || WORK_LABELS_KN.monitoring} (${wt}) — ದತ್ತಾಂಶದ ಅಂಶಗಳ ಆಧಾರದ ಮೇಲೆ ಆಯ್ಕೆ ಮಾಡಲಾಗಿದೆ.`
      : `${WORK_LABELS_EN[wt] || WORK_LABELS_EN.monitoring} (${wt}) selected directly by rule from observed reach drivers.`;

    const urgency = (pt.overflow_ml || 0) >= 500 || (pt.bottlenecks || 0) >= 5
      ? (kn ? 'ಹೆಚ್ಚು (High)' : 'High')
      : (pt.overflow_ml || 0) > 0 ? (kn ? 'ಮಧ್ಯಮ (Medium)' : 'Medium') : (kn ? 'ಕಡಿಮೆ (Low)' : 'Low');

    const effect = pt.plan_avoided_ml != null
      ? (kn
        ? `ಯೋಜನೆಯ ಪ್ರಕಾರ ಸುಮಾರು ${pt.plan_avoided_ml} ML overflow ಕಡಿಮೆಯಾಗುತ್ತದೆ.`
        : `Model estimate: avoids about ${pt.plan_avoided_ml} ML overflow under current scenario.`)
      : (kn
        ? `ಹರಿವು ಮತ್ತು ಸ್ಥಳೀಯ overflow (${ovTxt}) ಕಡಿಮೆ ಮಾಡಲು ಸಹಾಯಕ.`
        : `Targets local excess above ${capTxt} capacity (baseline reach overflow ${ovTxt}).`);

    const sideEffects = pt.downstream_increase_ml > 0
      ? (kn
        ? `ಎಚ್ಚರಿಕೆ: ಕೆಳಭಾಗದ ಹರಿವು +${pt.downstream_increase_ml} ML ಹೆಚ್ಚಾಗಬಹುದು.`
        : `Caution: clearing here can pass +${pt.downstream_increase_ml} ML downstream until lower pinches are widened.`)
      : (kn ? 'ಕೆಳಭಾಗದಲ್ಲಿ ಹೆಚ್ಚಿನ ಒತ್ತಡ ಕಂಡುಬಂದಿಲ್ಲ.' : 'No downstream overflow increase flagged in current run.');

    const tier = wt === 'lake_rejuvenation' || wt === 'encroachment_removal' ? 'high'
      : wt === 'maintenance' ? 'medium' : 'low';

    return {
      id: String(pt.id),
      reach_or_location: String(pt.reach_or_location || pt.id),
      work_type: wt,
      what_is_wrong: wrong,
      why,
      urgency,
      expected_effect: effect,
      side_effects: sideEffects,
      dependencies: pt.prerequisite ? String(pt.prerequisite) : 'none',
      effort_tier: tier,
    };
  });

  return {
    source: 'fallback',
    banner: FALLBACK_BANNER[kn ? 'kn' : 'en'],
    advice: {
      summary_line: kn
        ? `${rain} mm/day ಸನ್ನಿವೇಶದಲ್ಲಿ ${items.length} ಸಮಸ್ಯಾತ್ಮಕ ಭಾಗಗಳಿಗೆ ನಿಯಮಾಧಾರಿತ ಸಲಹೆ.`
        : `Rule-based template summary for ${items.length} priority points at ${rain} mm/day.`,
      items,
    },
  };
}

export function buildCitizenFallback(context, language = 'en') {
  const kn = language === 'kn';
  const loc = context?.location || {};
  const dir = Array.isArray(context?.escalation_directory) ? context.escalation_directory : [];
  const issue = context?.issue_type || 'Drainage / flooding issue';
  const floodNow = Boolean(context?.flooding_now);

  const byId = new Map(dir.map(e => [e.id, e]));
  const pickOrder = floodNow
    ? ['emergency_112', 'civic_app', 'ward_engineer', 'greater_bengaluru_authority', 'lake_authority', 'lokayukta']
    : (String(issue).toLowerCase().includes('lake')
      ? ['lake_authority', 'civic_app', 'ward_engineer', 'greater_bengaluru_authority', 'lokayukta', 'national_green_tribunal']
      : ['civic_app', 'ward_engineer', 'greater_bengaluru_authority', 'lokayukta']);

  const orderedEntries = pickOrder.map(id => byId.get(id)).filter(Boolean);
  const attachText = kn
    ? 'ಸ್ಥಳದ GPS ನಿರ್ದೇಶಾಂಕಗಳು, ಫೋಟೋ ಮತ್ತು ನೀರಿನ ಮಟ್ಟದ ಟಿಪ್ಪಣಿ'
    : 'Location coordinates, clear photo of the spot, and time observed';

  const escalation_steps = orderedEntries.map((e, idx) => ({
    step: idx + 1,
    authority: e.name,
    channel: e.channel || 'UNVERIFIED - fill in',
    last_verified: e.last_verified ?? null,
    what_to_attach: attachText,
    follow_up_after_days: e.id === 'emergency_112' ? 0 : idx === 0 ? 3 : 7,
  }));

  const wardTxt = loc.ward || 'not in our data';
  const subTxt = loc.subbasin || 'not in our data';
  const drainTxt = loc.nearest_drain || 'not in our data';
  const lakeTxt = loc.nearest_lake || 'not in our data';
  const floodSpotTxt = loc.nearest_flood_spot || 'not in our data';

  const whatKnown = kn
    ? `ವಾರ್ಡ್: ${wardTxt}; ಜಲಾನಯನ ಪ್ರದೇಶ: ${subTxt}; ಹತ್ತಿರದ ಕಾಲುವೆ: ${drainTxt}; ಹತ್ತಿರದ ಕೆರೆ: ${lakeTxt}; ಹತ್ತಿರದ ಪ್ರವಾಹ ತಾಣ: ${floodSpotTxt}.`
    : `Ward: ${wardTxt}; Sub-basin: ${subTxt}; Nearest drain: ${drainTxt}; Nearest lake: ${lakeTxt}; Nearest known flood spot: ${floodSpotTxt}.`;

  const coords = loc.lat != null && loc.lon != null ? `${loc.lat}, ${loc.lon}` : 'not in our data';
  const descTxt = context?.description ? ` Details: ${context.description}` : '';

  const draft = kn
    ? `ವಿಷಯ: ${issue} ದೂರು - ವಾರ್ಡ್: ${wardTxt} (${coords})\n\nಮಾನ್ಯರೇ,\nನಾನು ವಾರ್ಡ್ ${wardTxt} (${subTxt}) ಪ್ರದೇಶದ (${coords}) ಬಳಿ "${issue}" ಸಮಸ್ಯೆಯನ್ನು ವರದಿ ಮಾಡುತ್ತಿದ್ದೇನೆ. ಹತ್ತಿರದ ಕಾಲುವೆ ಉಲ್ಲೇಖ: ${drainTxt}.${descTxt}\nದಯವಿಟ್ಟು ಪರಿಶೀಲಿಸಿ ಸೂಕ್ತ ಕ್ರಮ ಕೈಗೊಳ್ಳಲು ವಿನಂತಿ.\nದೂರು ಸಂಖ್ಯೆ / ಸಂಪರ್ಕ: [ನಿಮ್ಮ ವಿವರ]`
    : `Subject: Report of ${issue} near ${wardTxt} (${coords})\n\nTo the Concerned Officer,\nI am reporting "${issue}" near coordinates ${coords} (Ward: ${wardTxt}, Sub-basin: ${subTxt}; nearest mapped drain: ${drainTxt}).${descTxt}\nPlease inspect the location and share an action ticket number.\nSubmitted via JalaDrishti citizen guide.`;

  const safety = floodNow
    ? (kn
      ? 'ತಕ್ಷಣದ ಸುರಕ್ಷತೆ: ಹರಿಯುವ ನೀರು ಮತ್ತು ತೆರೆದ ಮ್ಯಾನ್‌ಹೋಲ್‌ಗಳಿಂದ ದೂರವಿರಿ; ವಿದ್ಯುತ್ ಕಂಬಗಳನ್ನು ಮುಟ್ಟಬೇಡಿ.'
      : 'Immediate safety: Stay clear of fast-flowing drain water, submerged manholes, and downed power lines.')
    : (kn
      ? 'ಸುರಕ್ಷತೆ: ನಿಂತ ನೀರಿನಲ್ಲಿ ವಿದ್ಯುತ್ ತಂತಿಗಳು ಅಥವಾ ತೆರೆದ ಗುಂಡಿಗಳ ಬಗ್ಗೆ ಎಚ್ಚರವಿರಿ.'
      : 'Safety note: Watch for open manholes and electrical hazards around standing storm water.');

  return {
    source: 'fallback',
    banner: FALLBACK_BANNER[kn ? 'kn' : 'en'],
    advice: {
      issue_type: issue,
      what_we_know_about_this_location: whatKnown,
      escalation_steps,
      draft_complaint: draft,
      safety_note: safety,
    },
  };
}

export function buildOfflineFallback({ mode, context, language = 'en' }) {
  return mode === 'citizen'
    ? buildCitizenFallback(context, language)
    : buildAuthorityFallback(context, language);
}
