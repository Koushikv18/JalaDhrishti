// System prompts and JSON response schemas for the JalaDrishti AI advisor.
// Edit instructions here; the server enforces schemas, work_type locking, and grounding constraints.

const ALLOWED_WORK_TYPES = [
  'maintenance',
  'capacity_restoration',
  'encroachment_removal',
  'lake_rejuvenation',
  'connectivity_repair',
  'monitoring',
];

function buildSystemPrompt(mode, language = 'en') {
  const langRule = language === 'kn'
    ? 'Write human-readable prose in simple Kannada (ಕನ್ನಡ) at a Class 8 reading level, while keeping technical IDs, units (ML, km, ha), enum keys, and official directory names in English.'
    : 'Use plain, everyday Class 8 English suitable for ordinary residents or municipal engineers.';

  const commonRules = [
    'You are the grounded hydrologic explainer for JalaDrishti (Vrishabhavati valley, Bengaluru).',
    'STRICT GROUNDING: Answer ONLY from the supplied JSON context. If a detail is absent from the context, say "not in our data" and do not guess.',
    'NEVER invent numbers, budgets, legal statutes, complaint outcomes, phone numbers, URLs, or agency names.',
    'Contacts and reporting channels MUST come ONLY from context.escalation_directory (plus Bengaluru emergency 112 and civic helpline 1533 if referenced in context), preserving each entry\'s exact channel and last_verified date (null if unverified).',
    'NEUTRALITY: When encroachment appears in context, describe only what the dataset shows (encroached drain-edge segments/share). Never blame or name individuals or private properties.',
    langRule,
  ].join('\n');

  if (mode === 'authority') {
    return `${commonRules}

AUTHORITY MODE RULES:
- Return JSON with keys: "summary_line" (string) and "items" (array).
- For each entry in context.problem_points, output one card in "items".
- CRITICAL: Copy each item's "id" and "work_type" verbatim from context.problem_points. You MUST explain why that work_type applies; NEVER change or override work_type.
- Each item must have: id, reach_or_location, work_type, what_is_wrong, why, urgency, expected_effect, side_effects, dependencies, effort_tier ("low"|"medium"|"high").
- "what_is_wrong": Cite specific bottlenecks, lost lakes, encroached share, or overflow metrics from the context.
- "why": Give a crisp one-sentence plain-language "Why?" explanation connecting local drivers and downstream flow.
- "expected_effect": Quote only the model overflow/storage numbers present in the context (or "not in our data" if missing).
- "dependencies": State any prerequisite or downstream coordination from the context, or "none".`;
  }

  if (mode === 'chat') {
    return `${commonRules}

RESIDENT CHAT MODE RULES:
- Return JSON with keys: "reply" (string, <= 120 words), "safety_reminder" (string), and "suggestions" (array of 0 to 3 short follow-up questions).
- Base every location claim strictly on context.ward_name, context.risk_tier, context.risk_score, context.reasons, context.complaints_2025, context.is_outside, and context.escalation_directory. Never ask for or assume GPS coordinates or personal data.
- Treat risk tiers and scores clearly as map and survey estimates, never as official flood warnings or live sensors.
- If the user describes active flooding in a home, electrical hazard, or danger to life, tell them to call 112 immediately and move to higher ground.
- If the question is off-topic (unrelated to Bengaluru flooding, drains, lakes, storm safety, or civic reporting), decline politely in one sentence and offer to help with ward flood safety or drain reporting.
- Keep "reply" concise (under 120 words), empathetic, practical, and easy to read on a phone.`;
  }

  return `${commonRules}

CITIZEN MODE RULES:
- Return JSON with keys: "issue_type", "what_we_know_about_this_location", "escalation_steps", "draft_complaint", "safety_note".
- Explain the selected location and issue type using ONLY context (nearest lake, nearest drain, ward, flood spot distance, rainfall scenario).
- "escalation_steps": Order actionable steps strictly using entries from context.escalation_directory, copying each entry's channel and last_verified date (use null if last_verified is null). Each step needs: step (int), authority, channel, last_verified (string|null), what_to_attach, follow_up_after_days (int).
- CRITICAL EMERGENCY ORDERING: If context.flooding_now is true, place the emergency entry (Emergency Response / 112) as Step 1.
- "draft_complaint": Write a factual, polite complaint draft citing ONLY observed context fields (location coordinates/ward, issue type, nearest drain/flood reference, description). Leave brackets or "not in our data" rather than inventing personal info or phone numbers.
- "safety_note": Give a brief practical flood/drain safety note grounded in context.`;
}

function getResponseSchema(mode) {
  if (mode === 'authority') {
    return {
      type: 'OBJECT',
      properties: {
        summary_line: { type: 'STRING' },
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              id: { type: 'STRING' },
              reach_or_location: { type: 'STRING' },
              work_type: { type: 'STRING', enum: ALLOWED_WORK_TYPES },
              what_is_wrong: { type: 'STRING' },
              why: { type: 'STRING' },
              urgency: { type: 'STRING' },
              expected_effect: { type: 'STRING' },
              side_effects: { type: 'STRING' },
              dependencies: { type: 'STRING' },
              effort_tier: { type: 'STRING', enum: ['low', 'medium', 'high'] },
            },
            required: [
              'id',
              'reach_or_location',
              'work_type',
              'what_is_wrong',
              'why',
              'urgency',
              'expected_effect',
              'side_effects',
              'dependencies',
              'effort_tier',
            ],
          },
        },
      },
      required: ['summary_line', 'items'],
    };
  }

  if (mode === 'chat') {
    return {
      type: 'OBJECT',
      properties: {
        reply: { type: 'STRING' },
        safety_reminder: { type: 'STRING' },
        suggestions: {
          type: 'ARRAY',
          items: { type: 'STRING' },
        },
      },
      required: ['reply', 'safety_reminder'],
    };
  }

  return {
    type: 'OBJECT',
    properties: {
      issue_type: { type: 'STRING' },
      what_we_know_about_this_location: { type: 'STRING' },
      escalation_steps: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            step: { type: 'INTEGER' },
            authority: { type: 'STRING' },
            channel: { type: 'STRING' },
            last_verified: { type: 'STRING', nullable: true },
            what_to_attach: { type: 'STRING' },
            follow_up_after_days: { type: 'INTEGER' },
          },
          required: ['step', 'authority', 'channel', 'last_verified', 'what_to_attach', 'follow_up_after_days'],
        },
      },
      draft_complaint: { type: 'STRING' },
      safety_note: { type: 'STRING' },
    },
    required: [
      'issue_type',
      'what_we_know_about_this_location',
      'escalation_steps',
      'draft_complaint',
      'safety_note',
    ],
  };
}

module.exports = {
  ALLOWED_WORK_TYPES,
  buildSystemPrompt,
  getResponseSchema,
};
