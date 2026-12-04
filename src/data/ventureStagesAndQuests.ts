import type {
  FounderQuestLevelIndex,
  FounderQuestLevelName,
  VentureStageConfig,
  VentureStageIndex,
  VentureStageName,
} from '../types/ventureos';

export const VENTURE_STAGES: VentureStageConfig[] = [
  {
    id: 'stage-1',
    index: 1,
    name: 'Idea & Discovery',
    summary: 'Validate a painful customer problem with direct discovery interviews and an early prototype.',
    defaultMilestones: [
      'Complete 15 structured customer discovery interviews',
      'Synthesize top 3 validated pain points and ICP profile',
      'Ship clickable prototype or concierge MVP to first 5 testers',
    ],
    defaultActivities: [
      'Customer discovery interview',
      'Problem hypothesis synthesis',
      'Low-fidelity prototype walkthrough',
    ],
    evidenceRequirements: [
      'Interview notes or call recordings from 15 target users',
      'Problem-solution fit memo signed off by mentor',
    ],
    reviewCriteria: [
      'Clear evidence of recurring customer pain',
      'Defined target customer segment',
      'Human programme reviewer sign-off required to advance to Seed Stage',
    ],
    isPublic: true,
  },
  {
    id: 'stage-2',
    index: 2,
    name: 'Seed Stage',
    summary: 'Build a production MVP, prove early user retention, and establish initial revenue or LOIs.',
    defaultMilestones: [
      'Launch production MVP with 25+ active pilot users',
      'Achieve repeatable weekly active usage or first 3 paying pilots',
      'Establish unit economics baseline and pre-seed / seed data room',
    ],
    defaultActivities: [
      'MVP sprint shipping',
      'Pilot customer onboarding',
      'Retention cohort analysis',
    ],
    evidenceRequirements: [
      'Verified pilot usage metrics or signed customer LOIs',
      'Live product demo and retention cohort snapshot',
    ],
    reviewCriteria: [
      'Demonstrated user pull and repeat engagement',
      'Verified product stability and core value loop',
      'Human investment committee approval required',
    ],
    isPublic: true,
  },
  {
    id: 'stage-3',
    index: 3,
    name: 'Series A / Early Growth',
    summary: 'Lock in product-market fit, repeatable acquisition channels, and early core team leadership.',
    defaultMilestones: [
      'Validate repeatable GTM channel with predictable CAC payback',
      'Scale ARR milestones and net revenue retention above 100%',
      'Hire functional leads across product and growth',
    ],
    defaultActivities: [
      'Channel experiment review',
      'Enterprise pipeline qualification',
      'Key leadership hiring loop',
    ],
    evidenceRequirements: [
      'Audited ARR & CAC/LTV dashboard',
      'Customer case studies with measurable ROI',
    ],
    reviewCriteria: [
      'Sustained month-over-month revenue velocity',
      'Human partner sign-off required',
    ],
    isPublic: true,
  },
  {
    id: 'stage-4',
    index: 4,
    name: 'Series B / Expansion',
    summary: 'Expand into adjacent segments or geographies while hardening operational cadence.',
    defaultMilestones: [
      'Launch second product line or regional market expansion',
      'Formalize executive governance and quarterly operating reviews',
      'Scale multi-team engineering and GTM playbooks',
    ],
    defaultActivities: [
      'Market expansion readiness check',
      'Quarterly board pack preparation',
    ],
    evidenceRequirements: [
      'Multi-region P&L and cohort retention report',
      'Compliance and SOC2 readiness attestation',
    ],
    reviewCriteria: [
      'Proven multi-market repeatability',
      'Board & human reviewer approval required',
    ],
    isPublic: true,
  },
  {
    id: 'stage-5',
    index: 5,
    name: 'Series C and Beyond',
    summary: 'Drive category leadership, strategic M&A readiness, and institutional-grade financial controls.',
    defaultMilestones: [
      'Achieve durable free-cash-flow path and gross margin targets',
      'Establish independent audit committee and late-stage controls',
    ],
    defaultActivities: [
      'Category expansion initiative',
      'Institutional financial audit prep',
    ],
    evidenceRequirements: [
      'Audited multi-year financial statements',
      'Enterprise governance charter',
    ],
    reviewCriteria: [
      'Institutional scale and margin durability',
      'Human governance sign-off required',
    ],
    isPublic: true,
  },
  {
    id: 'stage-6',
    index: 6,
    name: 'IPO Readiness and Public Listing',
    summary: 'Complete S-1 readiness, SOX compliance, public-market investor relations, and listing execution.',
    defaultMilestones: [
      'Complete PCAOB audits and SOX 404 internal control testing',
      'Finalize S-1 registration narrative and underwriter roadshow',
    ],
    defaultActivities: [
      'SOX compliance verification',
      'Investor roadshow rehearsal',
    ],
    evidenceRequirements: [
      'PCAOB audit sign-off and legal counsel clearance',
      'Board listing resolution',
    ],
    reviewCriteria: [
      'Full regulatory, financial, and board approval',
    ],
    isPublic: true,
  },
];

export interface QuestLevelDefinition {
  index: FounderQuestLevelIndex;
  name: FounderQuestLevelName;
  minXp: number;
  nextXp: number;
  focus: string;
}

export const FOUNDER_QUEST_LEVELS: QuestLevelDefinition[] = [
  {
    index: 1,
    name: 'Problem Explorer',
    minXp: 0,
    nextXp: 250,
    focus: 'Build daily customer curiosity and log consistent founder check-ins.',
  },
  {
    index: 2,
    name: 'Validation Hunter',
    minXp: 250,
    nextXp: 700,
    focus: 'Turn assumptions into evidence-backed interviews and early commitments.',
  },
  {
    index: 3,
    name: 'Product Builder',
    minXp: 700,
    nextXp: 1500,
    focus: 'Ship relentlessly, close feedback loops, and resolve execution blockers.',
  },
  {
    index: 4,
    name: 'Market Challenger',
    minXp: 1500,
    nextXp: 2800,
    focus: 'Scale distribution experiments and build repeatable commercial momentum.',
  },
  {
    index: 5,
    name: 'Launch Captain',
    minXp: 2800,
    nextXp: 5000,
    focus: 'Lead teams with disciplined governance, mentorship, and category ambition.',
  },
];

export function getQuestLevelForXp(xp: number): QuestLevelDefinition {
  let current = FOUNDER_QUEST_LEVELS[0];
  for (const lvl of FOUNDER_QUEST_LEVELS) {
    if (xp >= lvl.minXp) {
      current = lvl;
    }
  }
  return current;
}

export function getStageByIndex(index: VentureStageIndex): VentureStageConfig {
  return VENTURE_STAGES.find((s) => s.index === index) ?? VENTURE_STAGES[0];
}

export function getStageNameByIndex(index: VentureStageIndex): VentureStageName {
  return getStageByIndex(index).name;
}
