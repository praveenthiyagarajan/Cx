import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit2,
  Maximize2,
  Minimize2,
  Plus,
  Presentation,
  Save,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { generateInitialPitchDeck } from '../services/ventureRepository';
import type {
  PitchDeck,
  PitchSlide,
  PitchSlideCategory,
  Venture,
} from '../types/ventureos';

interface PitchDeckMakerProps {
  open: boolean;
  onClose: () => void;
  venture: Venture | null;
  pitchDeck: PitchDeck | null;
  onUpdateDeck?: (updated: PitchDeck) => Promise<void>;
  isBusy?: boolean;
}

const CATEGORY_LABELS: Record<PitchSlideCategory, { label: string; icon: string }> = {
  title: { label: 'Title & Overview', icon: '🚀' },
  problem: { label: 'Problem & Pain', icon: '⚠️' },
  solution: { label: 'Solution & Value', icon: '💡' },
  market: { label: 'Market Opportunity', icon: '🎯' },
  discovery: { label: 'Customer Discovery', icon: '🔍' },
  product_progress: { label: 'Prototype & Build', icon: '🛠️' },
  traction: { label: 'Traction & Unit Economics', icon: '📈' },
  team: { label: 'Founding Team', icon: '👥' },
  milestones_ask: { label: 'Roadmap & Ask', icon: '🏁' },
};

export const PitchDeckMaker: React.FC<PitchDeckMakerProps> = ({
  open,
  onClose,
  venture,
  pitchDeck,
  onUpdateDeck,
  isBusy = false,
}) => {
  const deck = useMemo(() => {
    if (pitchDeck) return pitchDeck;
    if (venture) return generateInitialPitchDeck(venture);
    return null;
  }, [pitchDeck, venture]);

  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editedTitle, setEditedTitle] = useState('');
  const [editedSubtitle, setEditedSubtitle] = useState('');
  const [editedBullets, setEditedBullets] = useState<string[]>([]);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setActiveSlideIndex(0);
      setIsEditing(false);
    }
  }, [open, venture?.id]);

  if (!open || !deck) return null;

  const currentSlide: PitchSlide | undefined = deck.slides[activeSlideIndex] ?? deck.slides[0];

  const handleStartEdit = () => {
    if (!currentSlide) return;
    setEditedTitle(currentSlide.title);
    setEditedSubtitle(currentSlide.subtitle || '');
    setEditedBullets([...currentSlide.bulletPoints]);
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!currentSlide || !onUpdateDeck) return;
    const updatedSlides = deck.slides.map((s, idx) =>
      idx === activeSlideIndex
        ? {
            ...s,
            title: editedTitle.trim() || s.title,
            subtitle: editedSubtitle.trim() || undefined,
            bulletPoints: editedBullets.filter((b) => b.trim().length > 0),
          }
        : s
    );
    const updatedDeck: PitchDeck = {
      ...deck,
      slides: updatedSlides,
      version: deck.version + 1,
      updatedAt: new Date().toISOString(),
    };
    await onUpdateDeck(updatedDeck);
    setIsEditing(false);
  };

  const handleCopyMarkdown = () => {
    const lines = [
      `# ${deck.ventureName} — Pitch Deck (Stage ${deck.currentStageIndex}: ${deck.currentStageName})`,
      `*${deck.tagline}*`,
      '',
      ...deck.slides.map((s) => [
        `## Slide ${s.slideNumber}: ${s.title}`,
        s.subtitle ? `*${s.subtitle}*` : '',
        '',
        ...s.bulletPoints.map((b) => `- ${b}`),
        ...(s.highlightMetrics?.map((m) => `  **${m.label}**: ${m.value} ${m.unit || ''}`) || []),
        s.keyTakeaway ? `> Takeaway: ${s.keyTakeaway}` : '',
        '',
      ].filter(Boolean).join('\n')),
    ];
    navigator.clipboard.writeText(lines.join('\n'));
    setCopyFeedback('Copied deck markdown!');
    setTimeout(() => setCopyFeedback(null), 2500);
  };

  const handleDownloadJson = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(deck, null, 2));
    const dl = document.createElement('a');
    dl.setAttribute('href', dataStr);
    dl.setAttribute('download', `${deck.ventureName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_pitchdeck.json`);
    document.body.appendChild(dl);
    dl.click();
    dl.remove();
  };

  return (
    <div
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-[#0B0914]/85 backdrop-blur-md p-2 sm:p-6 transition-all ${
        isFullscreen ? 'p-0' : ''
      }`}
    >
      <div
        className={`relative flex flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-[#3B2D60] bg-[#120F24] text-white shadow-2xl transition-all ${
          isFullscreen ? 'h-full w-full rounded-none border-none' : 'h-[92vh] w-full max-w-5xl'
        }`}
      >
        {/* Top Action Header */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-[#2A2347] bg-[#181430] px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#6D28D9] text-white shadow-xs">
              <Presentation className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-white truncate">{deck.ventureName} Pitch Deck</h2>
                <span className="hidden sm:inline-flex rounded-full bg-[#6D28D9]/30 px-2 py-0.5 text-[10px] font-semibold text-[#C4B5FD] border border-[#7C3AED]/40">
                  Stage {deck.currentStageIndex} · {deck.currentStageName}
                </span>
              </div>
              <p className="text-[10px] text-[#A78BFA] truncate">
                Auto-synced with chat check-ins · v{deck.version}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyMarkdown}
              title="Copy deck markdown summary"
              className="inline-flex items-center gap-1 rounded-lg border border-[#3B2D60] bg-[#1E193B] px-2.5 py-1 text-xs font-semibold text-[#DDD6FE] hover:bg-[#2A2347] transition-colors"
            >
              <Copy className="h-3 w-3" />
              <span className="hidden sm:inline">{copyFeedback || 'Copy Markdown'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              title="Export deck JSON"
              className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-[#3B2D60] bg-[#1E193B] px-2.5 py-1 text-xs font-semibold text-[#DDD6FE] hover:bg-[#2A2347] transition-colors"
            >
              <Download className="h-3 w-3" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((f) => !f)}
              title={isFullscreen ? 'Exit Fullscreen' : 'Present Fullscreen'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#3B2D60] bg-[#1E193B] text-[#DDD6FE] hover:bg-[#2A2347] transition-colors"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close pitch deck"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A78BFA] hover:bg-[#2A2347] hover:text-white transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Slide Thumbnail Rail */}
        <nav
          aria-label="Pitch deck slides rail"
          className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-[#2A2347] bg-[#0E0C1C] px-4 py-2.5 no-scrollbar"
        >
          {deck.slides.map((s, idx) => {
            const active = idx === activeSlideIndex;
            const meta = CATEGORY_LABELS[s.category] || { label: s.title, icon: '📄' };
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setActiveSlideIndex(idx);
                  setIsEditing(false);
                }}
                className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${
                  active
                    ? 'bg-[#6D28D9] text-white shadow-md shadow-[#6D28D9]/30'
                    : 'bg-[#181430] text-[#A78BFA] hover:bg-[#251F45] hover:text-white border border-[#2A2347]'
                }`}
              >
                <span className="text-xs">{meta.icon}</span>
                <span className="whitespace-nowrap">{s.slideNumber}. {meta.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Slide Stage Theater Canvas */}
        <div className="relative flex-1 overflow-y-auto p-4 sm:p-10 flex items-center justify-center bg-radial from-[#1A1438] via-[#120F24] to-[#0A0816]">
          {currentSlide && (
            <div className="relative w-full max-w-3xl rounded-2xl sm:rounded-3xl border border-[#4C3B7A]/50 bg-gradient-to-b from-[#1E1840] to-[#14102C] p-6 sm:p-10 shadow-2xl space-y-6">
              {/* Slide Meta Kicker */}
              <div className="flex items-center justify-between border-b border-[#3B2D60]/60 pb-4">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-[#6D28D9]/40 px-2.5 py-1 text-xs font-bold text-[#E9D5FF] uppercase tracking-wider">
                    Slide {currentSlide.slideNumber} of {deck.slides.length}
                  </span>
                  <span className="text-xs text-[#A78BFA]">
                    {CATEGORY_LABELS[currentSlide.category]?.label || currentSlide.category}
                  </span>
                </div>

                {!isEditing ? (
                  <button
                    type="button"
                    onClick={handleStartEdit}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#3B2D60] bg-[#251F45] px-2.5 py-1 text-xs font-semibold text-[#C4B5FD] hover:bg-[#342B60]"
                  >
                    <Edit2 className="h-3 w-3" />
                    <span>Edit Slide</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditing(false)}
                      className="rounded-lg border border-[#3B2D60] px-2.5 py-1 text-xs text-[#A78BFA] hover:bg-[#251F45]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleSaveEdit}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#6D28D9] px-2.5 py-1 text-xs font-bold text-white hover:bg-[#5B21B6]"
                    >
                      <Save className="h-3 w-3" />
                      <span>Save</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Title & Subtitle */}
              {!isEditing ? (
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                    {currentSlide.title}
                  </h1>
                  {currentSlide.subtitle && (
                    <p className="mt-2 text-sm sm:text-base leading-relaxed text-[#C4B5FD]">
                      {currentSlide.subtitle}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-semibold uppercase text-[#A78BFA]">Title</label>
                    <input
                      type="text"
                      value={editedTitle}
                      onChange={(e) => setEditedTitle(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#4C3B7A] bg-[#0E0C1C] px-3 py-2 text-sm font-bold text-white outline-none focus:border-[#7C3AED]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold uppercase text-[#A78BFA]">Subtitle</label>
                    <input
                      type="text"
                      value={editedSubtitle}
                      onChange={(e) => setEditedSubtitle(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#4C3B7A] bg-[#0E0C1C] px-3 py-2 text-xs text-[#C4B5FD] outline-none focus:border-[#7C3AED]"
                    />
                  </div>
                </div>
              )}

              {/* Bullet Points */}
              <div className="space-y-3 pt-2">
                {!isEditing ? (
                  <ul className="space-y-2.5">
                    {currentSlide.bulletPoints.map((bullet, i) => (
                      <li key={i} className="flex items-start gap-2.5 text-xs sm:text-sm text-[#E2D9FC] leading-relaxed">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#A78BFA]" />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="space-y-2">
                    <label className="text-[11px] font-semibold uppercase text-[#A78BFA]">Bullet Points</label>
                    {editedBullets.map((bullet, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={bullet}
                          onChange={(e) => {
                            const copy = [...editedBullets];
                            copy[i] = e.target.value;
                            setEditedBullets(copy);
                          }}
                          className="flex-1 rounded-xl border border-[#4C3B7A] bg-[#0E0C1C] px-3 py-1.5 text-xs text-[#E2D9FC] outline-none focus:border-[#7C3AED]"
                        />
                        <button
                          type="button"
                          onClick={() => setEditedBullets(editedBullets.filter((_, idx) => idx !== i))}
                          className="text-rose-400 hover:text-rose-300 p-1"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setEditedBullets([...editedBullets, ''])}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#A78BFA] hover:text-white"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add point</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Highlight Metrics */}
              {currentSlide.highlightMetrics && currentSlide.highlightMetrics.length > 0 && (
                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#3B2D60]/50">
                  {currentSlide.highlightMetrics.map((metric, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-[#4C3B7A] bg-[#171333] p-3 text-center"
                    >
                      <p className="font-mono text-xl sm:text-2xl font-black text-white">
                        {metric.value}
                      </p>
                      <p className="mt-0.5 text-[11px] font-semibold uppercase text-[#A78BFA]">
                        {metric.label} {metric.unit ? `(${metric.unit})` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Key Takeaway Banner */}
              {currentSlide.keyTakeaway && (
                <div className="rounded-xl border border-[#6D28D9]/40 bg-[#6D28D9]/15 px-4 py-3">
                  <p className="text-xs font-medium text-[#E9D5FF] leading-relaxed">
                    <strong className="font-bold text-white">Executive Takeaway:</strong>{' '}
                    {currentSlide.keyTakeaway}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Slide Controller Navigation */}
        <footer className="flex h-14 shrink-0 items-center justify-between border-t border-[#2A2347] bg-[#181430] px-4 sm:px-6">
          <button
            type="button"
            disabled={activeSlideIndex === 0}
            onClick={() => {
              setActiveSlideIndex((i) => Math.max(0, i - 1));
              setIsEditing(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#3B2D60] bg-[#1E193B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2A2347] disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>Previous</span>
          </button>

          <span className="text-xs font-semibold text-[#A78BFA]">
            Slide {activeSlideIndex + 1} of {deck.slides.length}
          </span>

          <button
            type="button"
            disabled={activeSlideIndex === deck.slides.length - 1}
            onClick={() => {
              setActiveSlideIndex((i) => Math.min(deck.slides.length - 1, i + 1));
              setIsEditing(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#6D28D9] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#5B21B6] disabled:opacity-40"
          >
            <span>Next</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </footer>
      </div>
    </div>
  );
};
