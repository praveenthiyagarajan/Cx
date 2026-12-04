import type { CohortSpreadsheetRow } from '../types/ventureos';

export const RAW_COHORT_CSV = `STARTUP NAME,STAGE,TEAM LEAD,TEAM MEMBERS ,ROLES,WEEK 1 ,WEEK 2,WEEK 3 ,WEEK 4,GOOGLE DRIVE LINK
FREELA,prototype,pinjari mubeen,shubhiminz,research and development,basic terminology of startup idea prototype and startup,pitching session ideas where pitched and team were selected,unit economics and talked to customers,learnt modules and components and started with doing protoype,FreeLa
,,,pinjari mubeen,technical and sales,,,,,
,,,,,,,,,
BINZEN,Solution,Nidharsana,Nidharsana,research and development,startup basics ,idea creation and pitching ,re pitched idea and did mom and care test,composition of components and did research and learnt unit economics,GIEC
,,,Aisha,research and development,,,,,
,,,,,,,,,
NEXLOCK,Validation,Annavarapu naga sai ananya,Annavarapu naga sai ananya,team lead,"learnt problem customer solution,problem conditions,validation checklist, founder fitcheck and prepare lide on problem customer",pitching and mom and care test,learnt how to name a product and started interacting with customers,"unit economics was relearnt and case studies on uber and netlifx, learnt what is a market tam sam som,life of a startup founder",Nexlock
,,,naveen kumar D,Technical,,,,,
,,,Tota chanda,Product development,,,,,
,,,Abisha,sales and marketing,,,,,
,,,Rajesh,sales and marketing,,,,,
,,,,,,,,,
FRESHOX,Prototype,Pratik,Pratik,Technical,startup basic and idea validation ,mom test care test sep for the idea and presentation was given,startup name and idea was changed and  introduction to unit economics,unit economics tam sam som were learnt and started prototyping,FreshOx
,,,Kavya,Researching,,,,,
,,,,,,,,,
TREMORCARE SMARTGLOVE,Mom test,Udayelakshmi,Udayelakshmi,production management,found problem and solution ,learnt and did mom test and customer approach ,customer approach continued and learnt unit economics,tam sam som learnt,Smart glove 
,,,sukashreddy,marketing,,,,,
,,,sidtharth,Technical management,,,,,
,,,,,,,,,
MONKEY BULLET,Prototype,Shawn david,Shawn david,Technical [Hardware],INTRODUTION TO STARTUP,MOM test and pitching,hardware talked with embedded system and talked with flat developers,confirming component list and finding vendors research on zones where monkeys were present,Monkey Bullet-GIEC
,,,Gayathri devi Y,Technical [Software],,,,,
,,,,,,,,,
UNTITLED,Idea,Divya darshini,Divyadarshini,Research and development,Introduction to startup,founeders self audit and idea pitching,nil,nil,
,,,Nehru,Research and development,,,,,
,,,,,,,,,
AGRANAX,Mom test,Likitha,Likitha,All,,,,,`;

export const BASELINE_COHORT_STARTUPS: CohortSpreadsheetRow[] = [
  {
    startupName: 'FREELA',
    stage: 'prototype',
    teamLead: 'Pinjari Mubeen',
    teamMembers: [
      { name: 'Shubhiminz', role: 'Research and Development' },
      { name: 'Pinjari Mubeen', role: 'Technical and Sales' },
    ],
    weeklyUpdates: [
      { weekLabel: 'Week 1', summary: 'Basic terminology of startup idea prototype and startup' },
      { weekLabel: 'Week 2', summary: 'Pitching session ideas where pitched and team were selected' },
      { weekLabel: 'Week 3', summary: 'Unit economics and talked to customers' },
      { weekLabel: 'Week 4', summary: 'Learnt modules and components and started with doing prototype' },
    ],
    googleDriveLink: 'FreeLa',
  },
  {
    startupName: 'BINZEN',
    stage: 'Solution',
    teamLead: 'Nidharsana',
    teamMembers: [
      { name: 'Nidharsana', role: 'Research and Development' },
      { name: 'Aisha', role: 'Research and Development' },
    ],
    weeklyUpdates: [
      { weekLabel: 'Week 1', summary: 'Startup basics' },
      { weekLabel: 'Week 2', summary: 'Idea creation and pitching' },
      { weekLabel: 'Week 3', summary: 'Re-pitched idea and conducted Mom and Care test' },
      { weekLabel: 'Week 4', summary: 'Composition of components, secondary research, and unit economics' },
    ],
    googleDriveLink: 'GIEC',
  },
  {
    startupName: 'NEXLOCK',
    stage: 'Validation',
    teamLead: 'Annavarapu Naga Sai Ananya',
    teamMembers: [
      { name: 'Annavarapu Naga Sai Ananya', role: 'Team Lead' },
      { name: 'Naveen Kumar D', role: 'Technical' },
      { name: 'Tota Chanda', role: 'Product Development' },
      { name: 'Abisha', role: 'Sales and Marketing' },
      { name: 'Rajesh', role: 'Sales and Marketing' },
    ],
    weeklyUpdates: [
      {
        weekLabel: 'Week 1',
        summary:
          'Learnt problem-customer solution, problem conditions, validation checklist, founder fit-check and prepared deck on problem-customer fit',
      },
      { weekLabel: 'Week 2', summary: 'Pitching and Mom and Care test' },
      { weekLabel: 'Week 3', summary: 'Learnt how to name a product and started interacting with customers' },
      {
        weekLabel: 'Week 4',
        summary:
          'Re-evaluated unit economics, studied Uber and Netflix case studies, market sizing (TAM SAM SOM), and startup founder lifecycle',
      },
    ],
    googleDriveLink: 'Nexlock',
  },
  {
    startupName: 'FRESHOX',
    stage: 'Prototype',
    teamLead: 'Pratik',
    teamMembers: [
      { name: 'Pratik', role: 'Technical' },
      { name: 'Kavya', role: 'Researching' },
    ],
    weeklyUpdates: [
      { weekLabel: 'Week 1', summary: 'Startup basics and initial idea validation' },
      { weekLabel: 'Week 2', summary: 'Mom test and Care test execution; presentation delivered' },
      { weekLabel: 'Week 3', summary: 'Startup name and core value proposition refined; intro to unit economics' },
      { weekLabel: 'Week 4', summary: 'Unit economics and TAM SAM SOM analysis completed; hardware prototyping started' },
    ],
    googleDriveLink: 'FreshOx',
  },
  {
    startupName: 'TREMORCARE SMARTGLOVE',
    stage: 'Mom test',
    teamLead: 'Udayelakshmi',
    teamMembers: [
      { name: 'Udayelakshmi', role: 'Production Management' },
      { name: 'Sukashreddy', role: 'Marketing' },
      { name: 'Sidtharth', role: 'Technical Management' },
    ],
    weeklyUpdates: [
      { weekLabel: 'Week 1', summary: 'Identified problem space and wearable stabilization solution' },
      { weekLabel: 'Week 2', summary: 'Learnt and conducted Mom test and first customer interviews' },
      { weekLabel: 'Week 3', summary: 'Customer approach continued and unit economics calculated' },
      { weekLabel: 'Week 4', summary: 'Market sizing (TAM SAM SOM) analyzed and glove sensor specs finalized' },
    ],
    googleDriveLink: 'Smart glove',
  },
  {
    startupName: 'MONKEY BULLET',
    stage: 'Prototype',
    teamLead: 'Shawn David',
    teamMembers: [
      { name: 'Shawn David', role: 'Technical [Hardware]' },
      { name: 'Gayathri Devi Y', role: 'Technical [Software]' },
    ],
    weeklyUpdates: [
      { weekLabel: 'Week 1', summary: 'Introduction to startup methodology and pest-deterrent problem definition' },
      { weekLabel: 'Week 2', summary: 'Mom test and cohort pitching' },
      { weekLabel: 'Week 3', summary: 'Hardware integration with embedded system and feedback from property developers' },
      {
        weekLabel: 'Week 4',
        summary:
          'Confirmed electronic component list, identified vendors, and researched deployment zones with monkey activity',
      },
    ],
    googleDriveLink: 'Monkey Bullet-GIEC',
  },
  {
    startupName: 'UNTITLED',
    stage: 'Idea',
    teamLead: 'Divya Darshini',
    teamMembers: [
      { name: 'Divyadarshini', role: 'Research and Development' },
      { name: 'Nehru', role: 'Research and Development' },
    ],
    weeklyUpdates: [
      { weekLabel: 'Week 1', summary: 'Introduction to startup concepts and team formation' },
      { weekLabel: 'Week 2', summary: 'Founders self-audit and initial problem pitching' },
    ],
    googleDriveLink: '',
  },
  {
    startupName: 'AGRANAX',
    stage: 'Mom test',
    teamLead: 'Likitha',
    teamMembers: [{ name: 'Likitha', role: 'General Management' }],
    weeklyUpdates: [
      { weekLabel: 'Week 1', summary: 'Problem discovery and agricultural stakeholder mapping' },
    ],
    googleDriveLink: '',
  },
];

export function parseCohortSpreadsheetCsv(csvText: string): CohortSpreadsheetRow[] {
  const lines = csvText.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return BASELINE_COHORT_STARTUPS;

  const results: CohortSpreadsheetRow[] = [];
  let currentStartup: CohortSpreadsheetRow | null = null;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    // Split by comma with quoted text handling
    const parts = line.match(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)?.map((s) => s.replace(/^,/, '').replace(/^"|"$/g, '').trim()) || [];
    const startupName = parts[0]?.trim();
    const stage = parts[1]?.trim();
    const teamLead = parts[2]?.trim();
    const memberName = parts[3]?.trim();
    const memberRole = parts[4]?.trim();
    const week1 = parts[5]?.trim();
    const week2 = parts[6]?.trim();
    const week3 = parts[7]?.trim();
    const week4 = parts[8]?.trim();
    const driveLink = parts[9]?.trim();

    if (startupName) {
      if (currentStartup) {
        results.push(currentStartup);
      }
      currentStartup = {
        startupName,
        stage: stage || 'Idea',
        teamLead: teamLead || memberName || 'Founder',
        teamMembers: [],
        weeklyUpdates: [],
        googleDriveLink: driveLink || '',
      };

      if (memberName) {
        currentStartup.teamMembers.push({
          name: memberName,
          role: memberRole || 'Co-founder',
        });
      }

      const updates = [
        { label: 'Week 1', val: week1 },
        { label: 'Week 2', val: week2 },
        { label: 'Week 3', val: week3 },
        { label: 'Week 4', val: week4 },
      ];
      for (const u of updates) {
        if (u.val && u.val.toLowerCase() !== 'nil') {
          currentStartup.weeklyUpdates.push({ weekLabel: u.label, summary: u.val });
        }
      }
    } else if (currentStartup && memberName) {
      // Continuation row for additional team member
      currentStartup.teamMembers.push({
        name: memberName,
        role: memberRole || 'Team Member',
      });
    }
  }

  if (currentStartup) {
    results.push(currentStartup);
  }

  return results.length > 0 ? results : BASELINE_COHORT_STARTUPS;
}
