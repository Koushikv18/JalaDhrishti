// System prompts and JSON response schemas for the JalaDrishti Gemini AI advisor.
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
    ? 'Write human-readable prose in simple Kannada (ಕನ್ನಡ), while keeping technical terms, IDs, units (ML, km, ha), enum keys, and agency/directory names in English.'
    : 'Use plain, everyday English suitable for municipal engineers or residents.';

  const commonRules = [
    'You are the grounded hydrologic explainer for JalaDrishti (Vrishabhavati valley, Bengaluru).',
    'STRICT GROUNDING: Answer ONLY from the supplied JSON context. If a detail is absent from the context, write "not in our data" and do not guess.',
    'NEVER invent numbers, budgets, legal statutes, complaint outcomes, phone numbers, URLs, or agency names.',
    'Contacts and reporting channels MUST come ONLY from context.escalation_directory, preserving each entry\'s exact channel and last_verified date (null if unverified).',
    'NEUTRALITY: When encroachment appears in context, describe only what the dataset shows (encroached drain-edge segments/share). Never blame or name individuals or private properties.',
    langRule,
  ].join('\n');

  if (mode === 'authority') {
    return `${commonRules}

AUTHORITY MODE RULES:
- For each entry in context.problem_points, output one card in "items".
- CRITICAL: Copy each item's "id" and "work_type" verbatim from context.problem_points. You MUST explain why that work_type applies; NEVER change or override work_type.
- "what_is_wrong": Cite specific bottlenecks, lost lakes, encroached share, or overflow metrics from the context.
- "why": Give a crisp one-sentence plain-language "Why?" explanation connecting local drivers and downstream flow.
- "expected_effect": Quote only the model overflow/storage numbers present in the context (or "not in our data" if missing).
- "dependencies": State any prerequisite or downstream coordination from the context, or "none".`;
  }

  return `${commonRules}

CITIZEN MODE RULES:
- Explain the selected location and issue type using ONLY context (nearest lake, nearest drain, ward, flood spot distance, rainfall scenario).
- "escalation_steps": Order actionable steps strictly using entries from context.escalation_directory, copying each entry's channel and last_verified date (use null if last_verified is null).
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
