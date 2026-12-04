import { Calendar, CheckCircle2, MessageSquare, User, X } from 'lucide-react';
import React, { useState } from 'react';
import { SEEDED_MENTORS } from '../data/demoSeed';
import { BLUEPRINT_LIMITS } from '../lib/validation';
import type { Mentor, MentorshipSession, WorkspaceState } from '../types/ventureos';

interface MentorshipViewProps {
  workspace: WorkspaceState;
  onBookSession: (mentor: Mentor, topic: string) => Promise<void>;
  onLogSessionFeedback: (input: {
    sessionId: string;
    mentorName: string;
    summary: string;
    followUpActions: string[];
  }) => Promise<void>;
  isBusy: boolean;
}

export const MentorshipView: React.FC<MentorshipViewProps> = ({
  workspace,
  onBookSession,
  onLogSessionFeedback,
  isBusy,
}) => {
  const [selectedMentor, setSelectedMentor] = useState<Mentor | null>(null);
  const [topic, setTopic] = useState('');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const [feedbackSession, setFeedbackSession] = useState<MentorshipSession | null>(null);
  const [feedbackSummary, setFeedbackSummary] = useState('');
  const [followUpRaw, setFollowUpRaw] = useState('');

  const activeVenture = workspace.activeVenture;
  if (!activeVenture) return null;

  const sessions = workspace.mentorshipSessions.filter((s) => s.ventureId === activeVenture.id);
  const feedbackList = workspace.feedbackList.filter((f) => f.ventureId === activeVenture.id);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMentor || !topic.trim()) return;
    await onBookSession(selectedMentor, topic.trim());
    setTopic('');
    setSelectedMentor(null);
  };

  const handleFeedbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackSession || !feedbackSummary.trim()) return;
    const mentor = SEEDED_MENTORS.find((m) => m.id === feedbackSession.mentorId);
    const followUpActions = followUpRaw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 5);
    await onLogSessionFeedback({
      sessionId: feedbackSession.id,
      mentorName: mentor?.name ?? 'Mentor',
      summary: feedbackSummary.trim(),
      followUpActions,
    });
    setFeedbackSummary('');
    setFollowUpRaw('');
    setFeedbackSession(null);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
        <p className="text-xs font-medium text-zinc-500">
          Mentorship Network · Sample cohort mentors
        </p>
        <h1 className="mt-1 text-2xl font-bold text-zinc-900">
          Assigned Mentors & Sessions
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Book office hours for {activeVenture.name} and turn session notes into venture tasks.
        </p>
      </section>

      {/* Mentor Profiles */}
      <section className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {SEEDED_MENTORS.map((mentor) => {
          const imgFailed = failedImages[mentor.id];
          return (
            <article
              key={mentor.id}
              className="rounded-3xl border border-[#EAE4F7] bg-white p-5 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center gap-3.5">
                  {imgFailed ? (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#EDE9FE] text-[#4C1D95]">
                      <User className="h-6 w-6" />
                    </div>
                  ) : (
                    <img
                      src={mentor.photoUrl}
                      alt={mentor.name}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [mentor.id]: true }))
                      }
                      className="h-14 w-14 shrink-0 rounded-2xl object-cover border border-zinc-200/60"
                    />
                  )}
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold text-zinc-900">
                      {mentor.name}
                    </h2>
                    <p className="truncate text-xs text-zinc-500">{mentor.roleTitle}</p>
                  </div>
                </div>

                <p className="mt-3 text-xs font-medium text-[#5B21B6]">{mentor.specialty}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">{mentor.bio}</p>
              </div>

              <div className="mt-5 pt-3 border-t border-zinc-100 flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-500">{mentor.availability}</span>
                <button
                  type="button"
                  onClick={() => setSelectedMentor(mentor)}
                  className="min-h-[40px] rounded-xl bg-[#EDE9FE] px-3.5 py-2 text-xs font-semibold text-[#4C1D95] hover:bg-[#DDD6FE] whitespace-nowrap"
                >
                  Book session
                </button>
              </div>
            </article>
          );
        })}
      </section>

      {/* Sessions & Feedback */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2 text-base font-semibold text-zinc-900">
            <Calendar className="h-4 w-4 text-[#5B21B6]" />
            <h2>Mentorship Sessions</h2>
          </div>

          {sessions.length === 0 ? (
            <p className="mt-4 text-sm text-zinc-500">
              No sessions scheduled yet. Select a mentor above to request an office-hours slot.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {sessions.map((sess) => {
                const mentor = SEEDED_MENTORS.find((m) => m.id === sess.mentorId);
                return (
                  <div key={sess.id} className="rounded-2xl bg-[#FAF8FF] p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium text-zinc-900">{sess.topic}</p>
                      <span className="text-xs font-medium capitalize text-[#5B21B6] shrink-0">
                        {sess.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-zinc-500">
                        {mentor?.name ?? 'Mentor'} · {sess.scheduledFor}
                      </p>
                      {sess.status === 'scheduled' && (
                        <button
                          type="button"
                          onClick={() => setFeedbackSession(sess)}
                          className="rounded-lg bg-white border border-[#DDD6FE] px-2.5 py-1 text-[11px] font-semibold text-[#4C1D95] hover:bg-[#EDE9FE]"
                        >
                          Log notes & follow-ups
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2 text-base font-semibold text-zinc-900">
            <MessageSquare className="h-4 w-4 text-[#5B21B6]" />
            <h2>Mentor Feedback & Follow-ups</h2>
          </div>

          {feedbackList.length === 0 ? (
            <p className="mt-4 text-sm text-zinc-500">
              Session takeaways and follow-up actions from your mentors will appear here and sync to
              Venture tasks.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {feedbackList.map((fb) => (
                <div key={fb.id} className="rounded-2xl bg-[#FAF8FF] p-4 space-y-2.5">
                  <p className="text-xs font-medium text-[#4C1D95]">{fb.mentorName}</p>
                  <p className="text-sm leading-relaxed text-zinc-800">{fb.summary}</p>
                  {fb.followUpActions.length > 0 && (
                    <ul className="space-y-1 pt-1">
                      {fb.followUpActions.map((act, i) => (
                        <li key={i} className="flex items-center gap-2 text-xs text-zinc-600">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#5B21B6] shrink-0" />
                          <span>{act}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Book Session Modal */}
      {selectedMentor && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-950/40 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={handleBook}
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-zinc-900">
                Book with {selectedMentor.name}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedMentor(null)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs text-zinc-500">
              Slot: {selectedMentor.availability} · {selectedMentor.specialty}
            </p>

            <div>
              <label htmlFor="session-topic" className="block text-sm font-medium text-zinc-800">
                What do you want to work through?
              </label>
              <input
                id="session-topic"
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.TITLE_MAX}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Reviewing pilot contract pricing"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[46px] rounded-2xl bg-[#6D28D9] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#4C1D95] disabled:opacity-60"
            >
              {isBusy ? 'Booking...' : 'Confirm Session Request'}
            </button>
          </form>
        </div>
      )}

      {/* Log Session Feedback & Follow-ups Modal */}
      {feedbackSession && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-950/40 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={handleFeedbackSubmit}
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-zinc-900">Log Session Notes</h2>
              <button
                type="button"
                onClick={() => setFeedbackSession(null)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100"
                aria-label="Close feedback modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs text-zinc-500">Topic: {feedbackSession.topic}</p>

            <div>
              <label htmlFor="fb-summary" className="block text-xs font-semibold text-zinc-700">
                Session Summary & Takeaways
              </label>
              <textarea
                id="fb-summary"
                rows={3}
                required
                maxLength={800}
                value={feedbackSummary}
                onChange={(e) => setFeedbackSummary(e.target.value)}
                placeholder="Key mentor insights, risks flagged, and validation takeaways..."
                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="fb-followups" className="block text-xs font-semibold text-zinc-700">
                Follow-up Actions (one per line — synced to Venture Tasks)
              </label>
              <textarea
                id="fb-followups"
                rows={3}
                value={followUpRaw}
                onChange={(e) => setFollowUpRaw(e.target.value)}
                placeholder={'Interview 5 enterprise procurement leads\nPrepare unit economics sheet'}
                className="mt-1 w-full rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[46px] rounded-2xl bg-[#6D28D9] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#4C1D95] disabled:opacity-60"
            >
              {isBusy ? 'Saving...' : 'Complete Session & Sync Tasks'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
