import {
  Building2,
  Check,
  Edit2,
  ExternalLink,
  FileCheck,
  FileText,
  FolderLock,
  Globe,
  Instagram,
  Linkedin,
  Plus,
  Save,
  ShieldAlert,
  Upload,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type {
  CompanyDocument,
  CompanyDocumentType,
  Founder,
  Venture,
  VentureMembership,
} from '../types/ventureos';

interface CompanyVaultModalProps {
  open: boolean;
  onClose: () => void;
  venture: Venture | null;
  founder: Founder | null;
  documents: CompanyDocument[];
  memberships?: VentureMembership[];
  onUploadDocument: (input: {
    ventureId: string;
    ventureName?: string;
    title: string;
    docType: CompanyDocumentType;
    fileUrl?: string;
    driveUrl?: string;
    notes?: string;
  }) => Promise<void>;
  onUpdateVenture: (ventureId: string, updates: Partial<Venture>) => Promise<void>;
  onUpdateFounder: (updates: Partial<Founder>) => Promise<void>;
  onAddTeamMember?: (input: {
    ventureId: string;
    memberName: string;
    memberEmail?: string;
    functionalRole?: string;
    role: 'lead_founder' | 'cofounder' | 'advisor';
  }) => Promise<void>;
  onToggleTeamMemberStatus?: (membershipId: string) => Promise<void>;
  initialTab?: 'documents' | 'identity' | 'team';
  isBusy?: boolean;
}

const DOC_TYPE_LABELS: Record<CompanyDocumentType, string> = {
  incorporation: 'Incorporation & MCA',
  ip_patent: 'IP & Patent Filing',
  gst_msme: 'GST / MSME / Tax',
  founder_agreement: 'Founder Agreement',
  pitch_deck: 'Pitch Deck & Collateral',
  other: 'Corporate Document',
};

export const CompanyVaultModal: React.FC<CompanyVaultModalProps> = ({
  open,
  onClose,
  venture,
  founder,
  documents,
  memberships = [],
  onUploadDocument,
  onUpdateVenture,
  onUpdateFounder,
  onAddTeamMember,
  onToggleTeamMemberStatus,
  initialTab = 'documents',
  isBusy = false,
}) => {
  const [activeTab, setActiveTab] = useState<'documents' | 'identity' | 'team'>(initialTab);

  // New Document Form
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<CompanyDocumentType>('incorporation');
  const [driveUrl, setDriveUrl] = useState('');
  const [docNotes, setDocNotes] = useState('');
  const [showAddDocForm, setShowAddDocForm] = useState(false);
  const [docFeedback, setDocFeedback] = useState<string | null>(null);

  // Team Member Form
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberFunctionalRole, setMemberFunctionalRole] = useState('');
  const [memberRole, setMemberRole] = useState<'lead_founder' | 'cofounder' | 'advisor'>('cofounder');
  const [teamFeedback, setTeamFeedback] = useState<string | null>(null);
  const [teamError, setTeamError] = useState<string | null>(null);

  // Profile Identity Form
  const [startupName, setStartupName] = useState(venture?.name || '');
  const [startupTagline, setStartupTagline] = useState(venture?.tagline || '');
  const [startupLogoUrl, setStartupLogoUrl] = useState(venture?.logoUrl || '');
  const [founderAvatarUrl, setFounderAvatarUrl] = useState(founder?.avatarUrl || '');
  const [founderLinkedin, setFounderLinkedin] = useState(founder?.socials?.linkedin || '');
  const [founderInstagram, setFounderInstagram] = useState(founder?.socials?.instagram || '');
  const [identityFeedback, setIdentityFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setStartupName(venture?.name || '');
    setStartupTagline(venture?.tagline || '');
    setStartupLogoUrl(venture?.logoUrl || '');
    setFounderAvatarUrl(founder?.avatarUrl || '');
    setFounderLinkedin(founder?.socials?.linkedin || '');
    setFounderInstagram(founder?.socials?.instagram || '');
    setDocFeedback(null);
    setIdentityFeedback(null);
    setTeamFeedback(null);
    setTeamError(null);
  }, [open, initialTab, venture, founder]);

  if (!open || !venture) return null;

  const ventureDocs = documents.filter((d) => d.ventureId === venture.id);
  const ventureMembers = memberships.filter((m) => m.ventureId === venture.id);
  const activeVentureMembers = ventureMembers.filter((m) => m.status === 'active');

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddTeamMember || !memberName.trim()) return;
    setTeamFeedback(null);
    setTeamError(null);
    try {
      await onAddTeamMember({
        ventureId: venture.id,
        memberName: memberName.trim(),
        memberEmail: memberEmail.trim() || undefined,
        functionalRole: memberFunctionalRole.trim() || undefined,
        role: memberRole,
      });
      setMemberName('');
      setMemberEmail('');
      setMemberFunctionalRole('');
      setMemberRole('cofounder');
      setTeamFeedback('Team member added to startup.');
      setTimeout(() => setTeamFeedback(null), 3000);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Could not add team member.');
    }
  };

  const handleDocSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim()) return;
    setDocFeedback(null);
    try {
      await onUploadDocument({
        ventureId: venture.id,
        ventureName: venture.name,
        title: docTitle.trim(),
        docType,
        driveUrl: driveUrl.trim() || undefined,
        notes: docNotes.trim() || undefined,
      });
      setDocTitle('');
      setDriveUrl('');
      setDocNotes('');
      setShowAddDocForm(false);
      setDocFeedback('Document added to company vault.');
      setTimeout(() => setDocFeedback(null), 3000);
    } catch (err) {
      setDocFeedback(err instanceof Error ? err.message : 'Could not add document.');
    }
  };

  const handleIdentitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIdentityFeedback(null);
    try {
      await onUpdateVenture(venture.id, {
        name: startupName.trim() || venture.name,
        tagline: startupTagline.trim() || venture.tagline,
        logoUrl: startupLogoUrl.trim() || undefined,
      });

      if (founder) {
        await onUpdateFounder({
          avatarUrl: founderAvatarUrl.trim() || undefined,
          socials: {
            linkedin: founderLinkedin.trim() || undefined,
            instagram: founderInstagram.trim() || undefined,
          },
        });
      }
      setIdentityFeedback('Startup profile and socials updated successfully.');
      setTimeout(() => setIdentityFeedback(null), 3000);
    } catch (err) {
      setIdentityFeedback(err instanceof Error ? err.message : 'Could not update profile.');
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#16132B]/60 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto">
      <div className="relative w-full max-w-2xl rounded-2xl sm:rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-7 shadow-2xl space-y-6 my-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#F1ECFA] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EDE9FE] text-[#5B21B6]">
              <FolderLock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[#16132B]">
                {venture.name} Company Vault
              </h2>
              <p className="text-xs text-[#6B6687]">
                Corporate documents, startup identity, and verified Drive archives
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close vault"
            className="rounded-lg p-1 text-[#6B6687] hover:bg-[#F5F2FF] hover:text-[#16132B]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex rounded-xl bg-[#F5F2FF] p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('documents')}
            className={`flex-1 rounded-lg py-2 transition-all ${
              activeTab === 'documents'
                ? 'bg-white text-[#4C1D95] shadow-xs font-bold'
                : 'text-[#6B6687] hover:text-[#16132B]'
            }`}
          >
            Documents ({ventureDocs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('team')}
            className={`flex-1 rounded-lg py-2 transition-all ${
              activeTab === 'team'
                ? 'bg-white text-[#4C1D95] shadow-xs font-bold'
                : 'text-[#6B6687] hover:text-[#16132B]'
            }`}
          >
            Team Members ({ventureMembers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('identity')}
            className={`flex-1 rounded-lg py-2 transition-all ${
              activeTab === 'identity'
                ? 'bg-white text-[#4C1D95] shadow-xs font-bold'
                : 'text-[#6B6687] hover:text-[#16132B]'
            }`}
          >
            Profile &amp; Socials
          </button>
        </div>

        {/* Tab 1: Documents Vault */}
        {activeTab === 'documents' && (
          <div className="space-y-4">
            {/* Google Drive Access Notice */}
            <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3.5 flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700" />
              <div className="text-xs text-indigo-950 leading-relaxed">
                <p className="font-semibold text-indigo-900">Google Drive Sharing Requirement</p>
                <p className="text-[11px] text-indigo-800/90 mt-0.5">
                  Large files, pitch decks, and incorporation documents should be attached via Google Drive with default view access granted to{' '}
                  <strong className="underline">thiyagarajanpraveen@gmail.com</strong> for incubator compliance.
                </p>
              </div>
            </div>

            {/* Actions Bar */}
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                Archived Documents
              </h3>
              <button
                type="button"
                onClick={() => setShowAddDocForm((s) => !s)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#6D28D9] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#5B21B6] transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Upload / Add Document</span>
              </button>
            </div>

            {docFeedback && (
              <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 p-2.5 rounded-xl border border-emerald-200">
                {docFeedback}
              </p>
            )}

            {/* Upload Document Form */}
            {showAddDocForm && (
              <form
                onSubmit={handleDocSubmit}
                className="rounded-2xl border border-[#DDD6FE] bg-[#FAF8FF] p-4 space-y-3"
              >
                <h4 className="text-xs font-bold text-[#16132B]">Add Corporate Document / Drive Link</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-semibold text-[#524C6B]">Document Title</label>
                    <input
                      type="text"
                      required
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="e.g. Certificate of Incorporation"
                      className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#524C6B]">Category</label>
                    <select
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as CompanyDocumentType)}
                      className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                    >
                      {Object.entries(DOC_TYPE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#524C6B]">
                    Google Drive Folder / Document Link
                  </label>
                  <input
                    type="url"
                    value={driveUrl}
                    onChange={(e) => setDriveUrl(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                  />
                  <p className="mt-1 text-[10.5px] text-[#6B6687]">
                    Default access is recorded for thiyagarajanpraveen@gmail.com
                  </p>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#524C6B]">Notes / Filing Reference</label>
                  <input
                    type="text"
                    value={docNotes}
                    onChange={(e) => setDocNotes(e.target.value)}
                    placeholder="e.g. Registered in MCA Chennai, filed July 2026"
                    className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddDocForm(false)}
                    className="rounded-xl border border-[#DDD6FE] bg-white px-3 py-1.5 text-xs font-semibold text-[#6B6687] hover:bg-[#F5F2FF]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="rounded-xl bg-[#6D28D9] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#5B21B6] disabled:opacity-60"
                  >
                    Save to Vault
                  </button>
                </div>
              </form>
            )}

            {/* Documents List */}
            {ventureDocs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#DDD6FE] p-8 text-center space-y-2">
                <FileText className="mx-auto h-8 w-8 text-[#A78BFA]" />
                <p className="text-xs font-bold text-[#16132B]">No documents vaulted yet</p>
                <p className="text-[11px] text-[#6B6687] max-w-sm mx-auto">
                  Upload your Certificate of Incorporation, IP filings, GST certificates, or Google Drive project folders.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#F1ECFA] rounded-2xl border border-[#EAE4F7] bg-white overflow-hidden shadow-2xs">
                {ventureDocs.map((doc) => (
                  <div key={doc.id} className="p-3.5 flex items-center justify-between gap-3 text-xs hover:bg-[#FAF8FF] transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EDE9FE] text-[#5B21B6]">
                        <FileCheck className="h-4.5 w-4.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-bold text-[#16132B] truncate">{doc.title}</p>
                          <span className="rounded bg-[#EDE9FE] px-2 py-0.5 text-[10px] font-semibold text-[#5B21B6]">
                            {DOC_TYPE_LABELS[doc.docType]}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6B6687] truncate">
                          Default access: {doc.defaultAccessEmail} · Added {new Date(doc.createdAt).toLocaleDateString()}
                        </p>
                        {doc.notes && <p className="text-[11px] text-[#524C6B] italic">{doc.notes}</p>}
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      {doc.driveUrl ? (
                        <a
                          href={doc.driveUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE]"
                        >
                          <span>Open Drive</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-[11px] font-semibold text-emerald-700">Archived</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Profile & Social Identity */}
        {activeTab === 'identity' && (
          <form onSubmit={handleIdentitySubmit} className="space-y-4">
            {identityFeedback && (
              <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 p-2.5 rounded-xl border border-emerald-200">
                {identityFeedback}
              </p>
            )}

            <div className="rounded-2xl border border-[#EAE4F7] bg-[#FAF8FF] p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                Startup Details
              </h3>

              <div>
                <label className="text-[11px] font-semibold text-[#524C6B]">Startup Name</label>
                <input
                  type="text"
                  required
                  value={startupName}
                  onChange={(e) => setStartupName(e.target.value)}
                  placeholder="Startup name"
                  className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs font-bold text-[#16132B] outline-none focus:border-[#6D28D9]"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[#524C6B]">Tagline / Pitch</label>
                <input
                  type="text"
                  value={startupTagline}
                  onChange={(e) => setStartupTagline(e.target.value)}
                  placeholder="One-line summary"
                  className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[#524C6B]">Startup Logo URL</label>
                <input
                  type="url"
                  value={startupLogoUrl}
                  onChange={(e) => setStartupLogoUrl(e.target.value)}
                  placeholder="https://... logo image URL"
                  className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                />
              </div>
            </div>

            <div className="rounded-2xl border border-[#EAE4F7] bg-[#FAF8FF] p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                Founder Profile & Socials
              </h3>

              <div>
                <label className="text-[11px] font-semibold text-[#524C6B]">Founder Profile Picture URL</label>
                <input
                  type="url"
                  value={founderAvatarUrl}
                  onChange={(e) => setFounderAvatarUrl(e.target.value)}
                  placeholder="https://... profile avatar image URL"
                  className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#524C6B]">
                    <Linkedin className="h-3.5 w-3.5 text-[#0077B5]" />
                    <span>LinkedIn Profile URL</span>
                  </label>
                  <input
                    type="url"
                    value={founderLinkedin}
                    onChange={(e) => setFounderLinkedin(e.target.value)}
                    placeholder="https://linkedin.com/in/..."
                    className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                  />
                </div>

                <div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#524C6B]">
                    <Instagram className="h-3.5 w-3.5 text-[#E1306C]" />
                    <span>Instagram Handle</span>
                  </label>
                  <input
                    type="text"
                    value={founderInstagram}
                    onChange={(e) => setFounderInstagram(e.target.value)}
                    placeholder="@founderhandle"
                    className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#EAE4F7] bg-[#FAF8FF] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                  <Users className="h-3.5 w-3.5 text-[#6D28D9]" />
                  <span>Startup Team ({activeVentureMembers.length})</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('team')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5B21B6] hover:bg-[#EDE9FE] transition-colors"
                >
                  <UserPlus className="h-3 w-3" />
                  <span>Manage Team</span>
                </button>
              </div>
              {activeVentureMembers.length === 0 ? (
                <p className="text-[11px] text-[#6B6687]">
                  No team members listed yet. Use Manage Team to add co-founders, builders, or advisors.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeVentureMembers.map((member) => (
                    <div
                      key={member.id}
                      className="rounded-xl border border-[#EAE4F7] bg-white px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-[#16132B] truncate">
                          {member.memberName || 'Team Member'}
                        </span>
                        <span className="rounded bg-[#EDE9FE] px-1.5 py-0.5 text-[10px] font-semibold text-[#5B21B6]">
                          {member.role === 'lead_founder'
                            ? 'Lead Founder'
                            : member.role === 'cofounder'
                              ? 'Co-Founder'
                              : 'Advisor'}
                        </span>
                      </div>
                      {(member.functionalRole || member.memberEmail) && (
                        <p className="mt-0.5 text-[11px] text-[#6B6687] truncate">
                          {[member.functionalRole, member.memberEmail].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#6D28D9] px-5 py-2 text-xs font-bold text-white hover:bg-[#5B21B6] transition-colors disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                <span>Save Profile Changes</span>
              </button>
            </div>
          </form>
        )}

        {/* Tab 3: Team Members */}
        {activeTab === 'team' && (
          <div className="space-y-4">
            {onAddTeamMember && (
              <form
                onSubmit={handleAddMemberSubmit}
                className="rounded-2xl border border-[#DDD6FE] bg-[#FAF8FF] p-4 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-[#6D28D9]" />
                  <h3 className="text-xs font-bold text-[#16132B]">
                    Add Team Member to {venture.name}
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold text-[#524C6B]">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={memberName}
                      onChange={(e) => setMemberName(e.target.value)}
                      placeholder="e.g. Karthik Reddy"
                      className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#524C6B]">Email (Optional)</label>
                    <input
                      type="email"
                      value={memberEmail}
                      onChange={(e) => setMemberEmail(e.target.value)}
                      placeholder="teammate@gmail.com"
                      className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#524C6B]">
                      Functional Role (Optional)
                    </label>
                    <input
                      type="text"
                      value={memberFunctionalRole}
                      onChange={(e) => setMemberFunctionalRole(e.target.value)}
                      placeholder="e.g. CTO, Product Design, Growth"
                      className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#524C6B]">Team Role</label>
                    <select
                      value={memberRole}
                      onChange={(e) =>
                        setMemberRole(e.target.value as 'lead_founder' | 'cofounder' | 'advisor')
                      }
                      className="mt-1 w-full rounded-xl border border-[#EAE4F7] bg-white px-3 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                    >
                      <option value="cofounder">Co-Founder / Team Member</option>
                      <option value="advisor">Advisor / Mentor</option>
                      <option value="lead_founder">Lead Founder</option>
                    </select>
                  </div>
                </div>
                {teamFeedback && (
                  <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 p-2 rounded-xl border border-emerald-200">
                    {teamFeedback}
                  </p>
                )}
                {teamError && (
                  <p className="text-xs font-semibold text-rose-700 bg-rose-50 p-2 rounded-xl border border-rose-200">
                    {teamError}
                  </p>
                )}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isBusy || !memberName.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#6D28D9] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#5B21B6] transition-colors disabled:opacity-60"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Team Member</span>
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2 max-h-64 overflow-y-auto">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                Current Startup Team ({ventureMembers.length})
              </h4>
              {ventureMembers.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DDD6FE] bg-[#FAF8FF] p-6 text-center">
                  <Users className="mx-auto h-6 w-6 text-[#9B95B6]" />
                  <p className="mt-2 text-xs text-[#6B6687]">
                    No team members added yet. Add your co-founders, builders, or advisors above.
                  </p>
                </div>
              ) : (
                ventureMembers.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#EAE4F7] bg-white px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-[#16132B]">
                          {member.memberName || 'Team Member'}
                        </span>
                        <span className="rounded bg-[#EDE9FE] px-1.5 py-0.5 text-[10px] font-semibold text-[#5B21B6]">
                          {member.role === 'lead_founder'
                            ? 'Lead Founder'
                            : member.role === 'cofounder'
                              ? 'Co-Founder'
                              : 'Advisor'}
                        </span>
                        {member.functionalRole && (
                          <span className="rounded bg-[#FAF8FF] border border-[#EAE4F7] px-1.5 py-0.5 text-[10px] font-medium text-[#524C6B]">
                            {member.functionalRole}
                          </span>
                        )}
                      </div>
                      {member.memberEmail && (
                        <p className="mt-0.5 text-[11px] text-[#6B6687] truncate">
                          {member.memberEmail}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          member.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-zinc-100 text-zinc-600'
                        }`}
                      >
                        {member.status}
                      </span>
                      {onToggleTeamMemberStatus && member.role !== 'lead_founder' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void onToggleTeamMemberStatus(member.id)}
                          className="rounded-lg border border-[#DDD6FE] bg-[#FAF8FF] px-2 py-1 text-[11px] font-semibold text-[#5B21B6] hover:bg-[#EDE9FE] disabled:opacity-60"
                        >
                          {member.status === 'active' ? 'Deactivate' : 'Restore'}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
