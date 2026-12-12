import {
  AlertCircle,
  ArrowUp,
  FileSpreadsheet,
  FileText,
  Film,
  ImagePlus,
  Loader2,
  Mic,
  Plus,
  Square,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { buildApiUrl, parseApiJson } from '../lib/apiClient';
import { BLUEPRINT_LIMITS } from '../lib/validation';
import type { AttachmentKind, AuthMode } from '../types/ventureos';

export interface ComposerSubmitPayload {
  rawInput: string;
  inputMode: 'text' | 'voice' | 'image' | 'multimodal';
  attachmentBase64?: string;
  attachmentMimeType: string;
  attachmentName?: string;
  attachmentKind?: AttachmentKind;
  attachmentPreview?: string;
}

interface ChatComposerProps {
  placeholder: string;
  mode?: AuthMode;
  getIdToken: () => Promise<string | null>;
  prefillText?: string;
  onConsumePrefill?: () => void;
  isSubmitting: boolean;
  onSubmitMessage: (payload: ComposerSubmitPayload) => Promise<void>;
  fixedBottom?: boolean;
}

function classifyAttachment(
  mime: string,
  fileName: string
): { kind: AttachmentKind; resolvedMime: string } | null {
  const lowerMime = mime.toLowerCase();
  const lowerName = fileName.toLowerCase();

  if (lowerMime === 'image/png' || lowerMime === 'image/jpeg' || lowerMime === 'image/webp') {
    return { kind: 'image', resolvedMime: lowerMime };
  }
  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return { kind: 'pdf', resolvedMime: 'application/pdf' };
  }
  if (
    lowerMime === 'text/csv' ||
    lowerMime === 'application/csv' ||
    lowerMime === 'text/tab-separated-values' ||
    lowerMime === 'text/plain' ||
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.tsv') ||
    lowerName.endsWith('.txt')
  ) {
    return {
      kind: 'spreadsheet',
      resolvedMime: lowerName.endsWith('.tsv')
        ? 'text/tab-separated-values'
        : lowerName.endsWith('.txt')
          ? 'text/plain'
          : 'text/csv',
    };
  }
  if (
    lowerMime === 'video/mp4' ||
    lowerMime === 'video/webm' ||
    lowerName.endsWith('.mp4') ||
    lowerName.endsWith('.webm')
  ) {
    return {
      kind: 'video',
      resolvedMime: lowerName.endsWith('.webm') ? 'video/webm' : 'video/mp4',
    };
  }
  return null;
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  placeholder,
  getIdToken,
  prefillText,
  onConsumePrefill,
  isSubmitting,
  onSubmitMessage,
  fixedBottom = true,
}) => {
  const [inputText, setInputText] = useState('');
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [attachmentBase64, setAttachmentBase64] = useState<string | null>(null);
  const [attachmentMimeType, setAttachmentMimeType] = useState<string>('image/jpeg');
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [attachmentKind, setAttachmentKind] = useState<AttachmentKind | null>(null);
  const [usedVoice, setUsedVoice] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (prefillText) {
      setInputText(prefillText);
      onConsumePrefill?.();
      setTimeout(() => textInputRef.current?.focus(), 40);
    }
  }, [prefillText, onConsumePrefill]);

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const classified = classifyAttachment(file.type || '', file.name);
    if (!classified) {
      setErrorMsg(
        'Please attach a photo/receipt (PNG, JPG, WebP), PDF, CSV/TSV/TXT spreadsheet, or short MP4/WebM clip.'
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > 4_000_000) {
      setErrorMsg('Please select a file smaller than 4MB.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setErrorMsg(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const [, base64] = dataUrl.split(',');
      if (base64) {
        setAttachmentBase64(base64);
        setAttachmentMimeType(classified.resolvedMime);
        setAttachmentName(file.name.slice(0, BLUEPRINT_LIMITS.ATTACHMENT_NAME_MAX));
        setAttachmentKind(classified.kind);
        setImagePreview(classified.kind === 'image' ? dataUrl : null);
      }
    };
    reader.readAsDataURL(file);
  };

  const clearAttachment = () => {
    setImagePreview(null);
    setAttachmentBase64(null);
    setAttachmentName(null);
    setAttachmentKind(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const toggleRecording = async () => {
    setErrorMsg(null);
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 200) {
          setErrorMsg('Recording was too short. Please try again.');
          return;
        }
        setIsTranscribing(true);
        try {
          const base64Audio = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const str = typeof reader.result === 'string' ? reader.result : '';
              const [, b64] = str.split(',');
              if (b64) resolve(b64);
              else reject(new Error('Could not encode audio recording.'));
            };
            reader.onerror = () => reject(new Error('Audio read error.'));
            reader.readAsDataURL(blob);
          });

          const token = await getIdToken();
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (token) headers.Authorization = `Bearer ${token}`;

          const resp = await fetch(buildApiUrl('/api/ai/transcribe'), {
            method: 'POST',
            headers,
            body: JSON.stringify({ audioBase64: base64Audio, mimeType }),
          });
          const data = await parseApiJson<{ transcript?: string; error?: string }>(
            resp,
            'Voice transcription failed.'
          );
          if (!resp.ok || !data.transcript) {
            throw new Error(data.error || 'Voice transcription failed.');
          }
          setInputText((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript ?? ''));
          setUsedVoice(true);
          setTimeout(() => textInputRef.current?.focus(), 40);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to transcribe audio.');
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorMsg('Microphone permission denied. You can type or attach a file.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed && !attachmentBase64) {
      setErrorMsg('Share an update or attach a photo, receipt, document, or data file first.');
      return;
    }

    setErrorMsg(null);
    const inputMode: ComposerSubmitPayload['inputMode'] =
      attachmentBase64 && (trimmed || usedVoice)
        ? 'multimodal'
        : attachmentBase64
          ? attachmentKind === 'image'
            ? 'image'
            : 'multimodal'
          : usedVoice
            ? 'voice'
            : 'text';

    const defaultFallbackText = attachmentName
      ? `Attached ${attachmentKind ?? 'file'}: ${attachmentName}`
      : 'Attached progress artifact.';

    const payload: ComposerSubmitPayload = {
      rawInput: trimmed || defaultFallbackText,
      inputMode,
      attachmentBase64: attachmentBase64 ?? undefined,
      attachmentMimeType,
      attachmentName: attachmentName ?? undefined,
      attachmentKind: attachmentKind ?? undefined,
      attachmentPreview: imagePreview ?? undefined,
    };

    setInputText('');
    setUsedVoice(false);
    clearAttachment();
    await onSubmitMessage(payload);
  };

  const wrapperClass = fixedBottom
    ? 'sticky bottom-0 z-20 w-full px-3 pt-1 pb-2.5 bg-gradient-to-t from-[#FAF8FF] via-[#FAF8FF]/95 to-transparent sm:px-6 sm:pb-3.5'
    : 'w-full';

  const renderAttachmentIcon = () => {
    if (attachmentKind === 'pdf') return <FileText className="h-4 w-4 text-[#6D28D9]" />;
    if (attachmentKind === 'spreadsheet')
      return <FileSpreadsheet className="h-4 w-4 text-emerald-700" />;
    if (attachmentKind === 'video') return <Film className="h-4 w-4 text-[#6D28D9]" />;
    return <ImagePlus className="h-4 w-4 text-[#6D28D9]" />;
  };

  return (
    <div className={wrapperClass}>
      <div className="mx-auto w-full max-w-2xl space-y-1.5">
        {attachmentBase64 && (
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFF5] bg-white p-1 shadow-sm max-w-full">
            {imagePreview ? (
              <img
                src={imagePreview}
                alt="Attachment preview"
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-lg object-cover shrink-0"
              />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F3EEFF] shrink-0">
                {renderAttachmentIcon()}
              </span>
            )}
            <span className="truncate max-w-[180px] text-xs font-medium text-zinc-700 pr-1">
              {attachmentName || 'File attached'}
            </span>
            <button
              type="button"
              onClick={clearAttachment}
              aria-label="Remove attachment"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-800 shadow-sm"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-1 rounded-full border border-[#E4DEF2] bg-white p-1 pl-1.5 sm:p-1.5 sm:pl-2 shadow-[0_4px_20px_rgba(91,33,182,0.08)]"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf,.pdf,.csv,.tsv,.txt,text/csv,text/plain,video/mp4,video/webm"
            onChange={handleFilePick}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Attach photo, receipt, PDF, CSV spreadsheet, or short video"
            aria-label="Attach photo, receipt, document, spreadsheet, or video"
            className="flex h-8 w-8 sm:h-8.5 sm:w-8.5 shrink-0 items-center justify-center rounded-full bg-[#F5F2FF] text-[#4C1D95] transition-colors hover:bg-[#EDE9FE]"
          >
            {attachmentBase64 ? renderAttachmentIcon() : <Plus className="h-4 w-4" />}
          </button>

          <input
            ref={textInputRef}
            type="text"
            maxLength={BLUEPRINT_LIMITS.CHECKIN_INPUT_MAX}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={placeholder}
            className="min-w-0 flex-1 bg-transparent px-2 py-1 text-[13.5px] sm:text-sm text-[#16132B] placeholder:text-[#8883A3] outline-none"
          />

          <button
            type="button"
            onClick={toggleRecording}
            disabled={isTranscribing}
            aria-label={isRecording ? 'Stop voice recording' : 'Record voice update'}
            className={`flex h-8 w-8 sm:h-8.5 sm:w-8.5 shrink-0 items-center justify-center rounded-full transition-colors ${
              isRecording
                ? 'bg-rose-100 text-rose-700'
                : 'text-[#6B6687] hover:bg-[#F5F2FF] hover:text-[#5B21B6]'
            }`}
          >
            {isTranscribing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#6D28D9]" />
            ) : isRecording ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Mic className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="submit"
            disabled={isSubmitting || isTranscribing}
            aria-label="Send update"
            className="flex h-8 w-8 sm:h-8.5 sm:w-8.5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#7C3AED] to-[#5B21B6] text-white shadow-sm transition-transform hover:brightness-105 active:scale-95 disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowUp className="h-3.5 w-3.5" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
