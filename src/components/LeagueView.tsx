import { Award, Flame, Medal, Target, Trophy, Users } from 'lucide-react';
import React, { useState } from 'react';
import {
  SEEDED_CHALLENGES,
  SEEDED_LEAGUE_INDIVIDUALS,
  SEEDED_LEAGUE_TEAMS,
} from '../data/demoSeed';
import { FOUNDER_QUEST_LEVELS } from '../data/ventureStagesAndQuests';
import type { LeagueParticipant, WorkspaceState } from '../types/ventureos';

interface LeagueViewProps {
  workspace: WorkspaceState;
}

type LeagueTab = 'individuals' | 'teams' | 'challenges' | 'achievements';

export const LeagueView: React.FC<LeagueViewProps> = ({ workspace }) => {
  const [subTab, setSubTab] = useState<LeagueTab>('individuals');
  const { founder, activeVenture, achievements, xpTransactions } = workspace;

  if (!founder) return null;

  const currentUserEntry: LeagueParticipant = {
    id: founder.id,
    name: founder.name,
    ventureName: activeVenture?.name ?? 'Your Venture',
    questLevelName: founder.questLevelName,
    xp: founder.questXp,
    streakDays: founder.streakDays,
    isCurrentUser: true,
    isDemoData: false,
  };

  const individualRankings = [...SEEDED_LEAGUE_INDIVIDUALS, currentUserEntry].sort(
    (a, b) => b.xp - a.xp
  );

  const teamRankings = [
    ...SEEDED_LEAGUE_TEAMS,
    ...(activeVenture
      ? [
          {
            id: `team_${activeVenture.id}`,
            ventureId: activeVenture.id,
            name: activeVenture.name,
            totalXp: founder.questXp + 180,
            streakDays: founder.streakDays,
            stageName: activeVenture.stageName,
            isPublic: true,
            isDemoData: false,
          },
        ]
      : []),
  ].sort((a, b) => b.totalXp - a.totalXp);

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-medium text-zinc-500">
              Sample Cohort Directory · Your live XP alongside cohort peers
            </p>
            <h1 className="mt-1 text-2xl font-bold text-zinc-900">Founder League</h1>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-[#5B21B6]" />
              <span className="font-mono text-sm font-semibold tabular-nums text-zinc-900">
                {founder.streakDays}d streak
              </span>
            </div>
            <div className="h-5 w-px bg-zinc-200" aria-hidden="true" />
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-[#5B21B6]" />
              <span className="font-mono text-sm font-semibold tabular-nums text-zinc-900">
                {founder.questXp} XP
              </span>
            </div>
          </div>
        </div>

        {/* Segmented Control */}
        <div className="mt-5 grid grid-cols-2 gap-1 rounded-2xl bg-[#F2ECFF] p-1 sm:grid-cols-4">
          {(
            [
              { id: 'individuals', label: 'Founders' },
              { id: 'teams', label: 'Teams' },
              { id: 'challenges', label: 'Challenges' },
              { id: 'achievements', label: 'Quest & XP' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[40px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                subTab === tab.id
                  ? 'bg-white text-[#4C1D95] shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {subTab === 'individuals' && (
        <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-zinc-900">Individual Rankings</h2>
            <span className="text-xs text-zinc-500">Sample cohort peers</span>
          </div>

          <div className="mt-4 divide-y divide-zinc-100">
            {individualRankings.map((person, idx) => (
              <div
                key={person.id}
                className={`flex items-center justify-between gap-3 py-3.5 px-3 -mx-3 rounded-2xl ${
                  person.isCurrentUser ? 'bg-[#EDE9FE]/55' : ''
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-6 text-center font-mono text-sm font-semibold tabular-nums text-zinc-500 shrink-0">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-zinc-900">
                      {person.name} {person.isCurrentUser ? '(You)' : ''}
                    </p>
                    <p className="truncate text-xs text-zinc-500">
                      {person.ventureName} · {person.questLevelName}
                      {person.isDemoData ? ' · Sample peer' : ''}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className="font-mono text-sm font-semibold tabular-nums text-[#4C1D95]">
                    {person.xp} XP
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-zinc-500">
                    {person.streakDays}d streak
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {subTab === 'teams' && (
        <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-zinc-900">Venture Team Rankings</h2>
            <Users className="h-4 w-4 text-zinc-400" />
          </div>
          <div className="mt-4 divide-y divide-zinc-100">
            {teamRankings.map((team, idx) => (
              <div
                key={team.id}
                className={`flex items-center justify-between gap-3 py-3.5 px-3 -mx-3 rounded-2xl ${
                  !team.isDemoData ? 'bg-[#EDE9FE]/55' : ''
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-6 text-center font-mono text-sm font-semibold tabular-nums text-zinc-500">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-zinc-900">
                      {team.name} {!team.isDemoData ? '(Your Venture)' : ''}
                    </p>
                    <p className="truncate text-xs text-zinc-500">
                      {team.stageName}
                      {team.isDemoData ? ' · Sample team' : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-sm font-semibold tabular-nums text-[#4C1D95]">
                    {team.totalXp} XP
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-zinc-500">
                    {team.streakDays}d streak
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {subTab === 'challenges' && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {SEEDED_CHALLENGES.map((chal) => {
            const livePct =
              chal.id === 'chal_discovery_sprint'
                ? Math.min(100, Math.round(((activeVenture?.customerDiscoveryCount ?? 0) / 10) * 100))
                : chal.id === 'chal_weekly_streak'
                  ? Math.min(100, Math.round((founder.streakDays / 7) * 100))
                  : chal.progressPct;
            const statusText =
              chal.id === 'chal_discovery_sprint'
                ? `${activeVenture?.customerDiscoveryCount ?? 0}/10 interviews`
                : chal.id === 'chal_weekly_streak'
                  ? `${founder.streakDays}/7 days`
                  : chal.endsIn;
            return (
              <div
                key={chal.id}
                className="rounded-3xl border border-[#EAE4F7] bg-white p-5 space-y-3"
              >
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#5B21B6]">
                    <Target className="h-3.5 w-3.5" />
                    Cohort Challenge
                  </span>
                  <span className="font-mono tabular-nums">+{chal.xpReward} XP</span>
                </div>
                <h3 className="text-base font-semibold text-zinc-900">{chal.title}</h3>
                <p className="text-xs leading-relaxed text-zinc-600">{chal.description}</p>
                <div>
                  <div className="flex justify-between text-[11px] text-zinc-500">
                    <span>
                      {statusText} · {chal.endsIn}
                    </span>
                    <span className="font-mono tabular-nums">{livePct}%</span>
                  </div>
                  <div className="mt-1.5 h-2 w-full rounded-full bg-[#F2ECFF] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#6D28D9] transition-all duration-300"
                      style={{ width: `${livePct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {subTab === 'achievements' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-semibold text-zinc-900">Founder Quest Ladder</h2>
            <p className="text-xs text-zinc-600">
              Your personal Founder Quest tracks consistency and craft separately from your startup’s
              lifecycle stage.
            </p>
            <div className="space-y-2.5">
              {FOUNDER_QUEST_LEVELS.map((lvl) => {
                const unlocked = founder.questXp >= lvl.minXp;
                const current = founder.questLevelIndex === lvl.index;
                return (
                  <div
                    key={lvl.index}
                    className={`rounded-2xl p-3.5 border ${
                      current
                        ? 'border-[#5B21B6] bg-[#EDE9FE]/50'
                        : unlocked
                          ? 'border-zinc-200 bg-[#FAF8FF]'
                          : 'border-zinc-100 bg-white opacity-70'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-zinc-900">
                        Level {lvl.index} · {lvl.name}
                      </p>
                      <span className="font-mono text-xs tabular-nums text-zinc-500">
                        {lvl.minXp}+ XP
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-zinc-600">{lvl.focus}</p>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-6">
            <div className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
              <h2 className="text-base font-semibold text-zinc-900">Achievements</h2>
              {achievements.length === 0 ? (
                <p className="mt-3 text-sm text-zinc-500">
                  Complete check-ins and missions to unlock your first Founder Quest achievement.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {achievements.map((ach) => (
                    <div key={ach.id} className="flex items-start gap-3 rounded-2xl bg-[#FAF8FF] p-3">
                      <Award className="h-5 w-5 text-[#5B21B6] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold text-zinc-900">{ach.title}</p>
                        <p className="text-xs text-zinc-600">{ach.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
              <h2 className="text-base font-semibold text-zinc-900">Recent XP Ledger</h2>
              {xpTransactions.length === 0 ? (
                <p className="mt-3 text-sm text-zinc-500">No XP entries recorded yet.</p>
              ) : (
                <div className="mt-3 divide-y divide-zinc-100">
                  {xpTransactions.slice(0, 5).map((tx) => (
                    <div key={tx.id} className="flex items-center justify-between py-2.5 text-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <Medal className="h-4 w-4 text-[#5B21B6] shrink-0" />
                        <span className="truncate text-zinc-800">{tx.reason}</span>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#4C1D95] shrink-0">
                        +{tx.amount} XP
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
