import type { AttendanceRecord, Venture, WorkspaceState } from '../types/ventureos';
import { BASELINE_COHORT_STARTUPS } from './cohortBaselineData';

export function formatCurrencyInr(amountPaise: number, symbol = '₹'): string {
  const safe = Number.isFinite(amountPaise) ? amountPaise : 0;
  const rupees = safe / 100;
  const hasPaise = Math.round(safe) % 100 !== 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0,
  }).format(rupees);
  return `${symbol}${formatted}`;
}

export function formatRupeesWhole(amountInr: number, symbol = '₹'): string {
  const safe = Number.isFinite(amountInr) ? amountInr : 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
  }).format(safe);
  return `${symbol}${formatted}`;
}

export interface VentureAttendanceSummary {
  total: number;
  present: number;
  absent: number;
  excused: number;
  ratePct: number | null;
}

export function computeAttendanceStats(
  records: AttendanceRecord[],
  ventureId?: string
): VentureAttendanceSummary {
  const filtered = ventureId ? records.filter((r) => r.ventureId === ventureId) : records;
  const total = filtered.length;
  const present = filtered.filter((r) => r.status === 'present').length;
  const absent = filtered.filter((r) => r.status === 'absent').length;
  const excused = filtered.filter((r) => r.status === 'excused').length;
  const ratePct = total > 0 ? Math.round((present / total) * 100) : null;
  return { total, present, absent, excused, ratePct };
}

export function getAllPortfolioVentures(workspace: WorkspaceState): Venture[] {
  const map = new Map<string, Venture>();
  for (const v of [...workspace.portfolioVentures, ...workspace.ventures]) {
    map.set(v.id, v);
  }
  for (const b of BASELINE_COHORT_STARTUPS) {
    const slug = b.startupName.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 24);
    const id = `v_${slug}`;
    if (!map.has(id)) {
      const rawStage = (b.stage || '').toLowerCase();
      const stageIndex = rawStage.includes('prototype') || rawStage.includes('seed') ? 2 : 1;
      const stageName = stageIndex === 2 ? 'Seed Stage' : 'Idea & Discovery';
      map.set(id, {
        id,
        ownerId: workspace.founder?.userId || 'lead_founder',
        name: b.startupName,
        tagline: `${b.startupName} — Team Lead: ${b.teamLead}`,
        industry: 'Technology & Innovation',
        problemStatement: `Cohort startup tracking since July. Team Lead: ${b.teamLead}.`,
        stageIndex,
        stageName,
        stageGateStatus: 'active',
        customerDiscoveryCount: Math.max(12, b.weeklyUpdates.length * 4),
        productProgressPct: stageIndex === 2 ? 45 : 25,
        businessSummary: `Weekly progression across ${b.weeklyUpdates.length} logged phases.`,
        organisationId: workspace.organisationId,
        programmeId: workspace.programmeId,
        founderName: b.teamLead,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      });
    }
  }
  return Array.from(map.values());
}

export function computeInactiveVentures(workspace: WorkspaceState, staleDays = 7): Venture[] {
  const ventures = getAllPortfolioVentures(workspace);
  const cutoff = Date.now() - staleDays * 24 * 60 * 60 * 1000;
  return ventures.filter((v) => {
    const latestCheckIn = workspace.checkIns.find((c) => c.ventureId === v.id);
    const latestActivity = workspace.activities.find((a) => a.ventureId === v.id);
    const latestTs = Math.max(
      latestCheckIn ? new Date(latestCheckIn.createdAt).getTime() : 0,
      latestActivity ? new Date(latestActivity.createdAt).getTime() : 0,
      new Date(v.updatedAt).getTime() || 0
    );
    return !Number.isFinite(latestTs) || latestTs < cutoff;
  });
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildOperationsCsvContent(workspace: WorkspaceState): string {
  const ventures = getAllPortfolioVentures(workspace);
  const headers = [
    'Startup',
    'Founder',
    'Stage',
    'Stage Gate',
    'Discovery Interviews',
    'Product Progress %',
    'Total Check-ins',
    'Attendance Sessions',
    'Attendance Rate %',
    'Pending Evidence',
    'Verified Evidence',
    'Approved Spend (INR)',
    'Pending Spend (INR)',
    'Open Tasks',
    'Last Updated',
  ];

  const rows = ventures.map((v) => {
    const att = computeAttendanceStats(workspace.attendanceRecords, v.id);
    const checkInsCount = workspace.checkIns.filter((c) => c.ventureId === v.id).length;
    const pendingEv = workspace.evidence.filter(
      (e) => e.ventureId === v.id && e.verificationStatus === 'pending_verification'
    ).length;
    const verifiedEv = workspace.evidence.filter(
      (e) => e.ventureId === v.id && e.verificationStatus === 'verified'
    ).length;
    const approvedSpendPaise =
      workspace.expenses
        .filter((e) => e.ventureId === v.id && e.approvalStatus === 'approved')
        .reduce((s, e) => s + e.amountCents, 0) +
      workspace.invoices
        .filter((i) => i.ventureId === v.id && i.approvalStatus === 'approved')
        .reduce((s, i) => s + i.amountCents, 0);
    const pendingSpendPaise =
      workspace.expenses
        .filter((e) => e.ventureId === v.id && e.approvalStatus === 'pending_human_approval')
        .reduce((s, e) => s + e.amountCents, 0) +
      workspace.invoices
        .filter((i) => i.ventureId === v.id && i.approvalStatus === 'pending_human_approval')
        .reduce((s, i) => s + i.amountCents, 0);
    const openTasks = workspace.tasks.filter(
      (t) => t.ventureId === v.id && (t.status === 'todo' || t.status === 'in_progress')
    ).length;

    return [
      v.name,
      v.founderName ?? 'Founder',
      `Stage ${v.stageIndex}: ${v.stageName}`,
      v.stageGateStatus === 'pending_review' ? 'Pending Review' : 'Active',
      v.customerDiscoveryCount,
      v.productProgressPct,
      checkInsCount,
      att.total,
      att.ratePct === null ? 'N/A' : `${att.ratePct}%`,
      pendingEv,
      verifiedEv,
      (approvedSpendPaise / 100).toFixed(2),
      (pendingSpendPaise / 100).toFixed(2),
      openTasks,
      v.updatedAt.slice(0, 10),
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
}

export function downloadOperationsCsv(workspace: WorkspaceState): void {
  const csv = buildOperationsCsvContent(workspace);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const slug = (workspace.programmeSettings?.ventureCentreName || 'campusx')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  triggerFileDownload(`${slug || 'campusx'}-operations-${dateStamp}.csv`, csv, 'text/csv;charset=utf-8;');
}

export function buildExecutiveBriefMarkdown(workspace: WorkspaceState): string {
  const settings = workspace.programmeSettings;
  const symbol = settings?.currencySymbol || '₹';
  const ventures = getAllPortfolioVentures(workspace);
  const inactive = computeInactiveVentures(workspace, 7);
  const att = computeAttendanceStats(workspace.attendanceRecords);
  const approvedSpend =
    workspace.expenses
      .filter((e) => e.approvalStatus === 'approved')
      .reduce((s, e) => s + e.amountCents, 0) +
    workspace.invoices
      .filter((i) => i.approvalStatus === 'approved')
      .reduce((s, i) => s + i.amountCents, 0);
  const pendingSpend =
    workspace.expenses
      .filter((e) => e.approvalStatus === 'pending_human_approval')
      .reduce((s, e) => s + e.amountCents, 0) +
    workspace.invoices
      .filter((i) => i.approvalStatus === 'pending_human_approval')
      .reduce((s, i) => s + i.amountCents, 0);
  const pendingGates = ventures.filter((v) => v.stageGateStatus === 'pending_review');
  const openDirectives = workspace.handoffDirectives.filter((d) => d.status !== 'done');
  const dateLabel = new Date().toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const lines: string[] = [
    `# ${settings?.ventureCentreName || 'GIEC Venture Centre'} — Executive Brief`,
    `**Cohort:** ${settings?.cohortName || 'CampusX Builder Cohort'}  `,
    `**Generated:** ${dateLabel}`,
    '',
    '## Portfolio Snapshot',
    `- **Active Startups:** ${ventures.length}`,
    `- **Inactive Teams (>7 days):** ${inactive.length}${inactive.length > 0 ? ` (${inactive.map((v) => v.name).join(', ')})` : ''}`,
    `- **Attendance Rate:** ${att.ratePct === null ? 'No sessions logged yet' : `${att.ratePct}% (${att.present}/${att.total} present)`}`,
    `- **Approved Expenditure:** ${formatCurrencyInr(approvedSpend, symbol)}`,
    `- **Pending Bill Approvals:** ${formatCurrencyInr(pendingSpend, symbol)}`,
    `- **Pending Stage-Gate Reviews:** ${pendingGates.length}`,
    `- **Open Follow-up Directives:** ${openDirectives.length}`,
    '',
    '## Startup Status Breakdown',
  ];

  if (ventures.length === 0) {
    lines.push('_No startups registered in this cohort yet._');
  } else {
    for (const v of ventures) {
      const vAtt = computeAttendanceStats(workspace.attendanceRecords, v.id);
      const vPendingEv = workspace.evidence.filter(
        (e) => e.ventureId === v.id && e.verificationStatus === 'pending_verification'
      ).length;
      lines.push(
        `- **${v.name}** (${v.founderName ?? 'Founder'}) — Stage ${v.stageIndex}: ${v.stageName} · Discovery: ${v.customerDiscoveryCount} · Product: ${v.productProgressPct}% · Attendance: ${vAtt.ratePct === null ? 'N/A' : `${vAtt.ratePct}%`} · Pending Evidence: ${vPendingEv}`
      );
    }
  }

  if (openDirectives.length > 0) {
    lines.push('', '## Open Directives & Follow-ups');
    for (const d of openDirectives) {
      lines.push(
        `- **[${d.targetRole.toUpperCase()}]** ${d.title}${d.ventureName ? ` (${d.ventureName})` : ''} — ${d.detail} _(${d.status})_`
      );
    }
  }

  return lines.join('\n');
}

export function downloadExecutiveBriefMarkdown(workspace: WorkspaceState): void {
  const md = buildExecutiveBriefMarkdown(workspace);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const slug = (workspace.programmeSettings?.ventureCentreName || 'giec-venture-centre')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  triggerFileDownload(`${slug || 'venture-centre'}-brief-${dateStamp}.md`, md, 'text/markdown;charset=utf-8;');
}
