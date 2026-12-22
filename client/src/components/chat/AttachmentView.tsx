import { useState } from 'react';
import {
  Download,
  File,
  FileArchive,
  FileSpreadsheet,
  FileText,
  FileType2,
  Music,
  Presentation,
} from 'lucide-react';
import type { MessageAttachment } from '@/types';
import { downloadWithProgress } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import { cn, extensionOf, formatBytes } from '@/lib/utils';
import { Spinner } from '@/components/ui';

function docStyle(fileName: string) {
  const ext = extensionOf(fileName);
  if (ext === 'pdf') return { Icon: FileText, tint: 'bg-danger-soft text-danger' };
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) return { Icon: FileType2, tint: 'bg-primary-soft text-primary' };
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return { Icon: FileSpreadsheet, tint: 'bg-success-soft text-success' };
  if (['ppt', 'pptx', 'odp'].includes(ext)) return { Icon: Presentation, tint: 'bg-warning-soft text-warning' };
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return { Icon: FileArchive, tint: 'bg-accent-soft text-accent' };
  if (['txt', 'md', 'log'].includes(ext)) return { Icon: FileText, tint: 'bg-surface3 text-soft' };
  return { Icon: File, tint: 'bg-surface3 text-soft' };
}

export function useFileDownload() {
  const toast = useAppStore((s) => s.toast);
  const [active, setActive] = useState<{ id: string; progress: number | null } | null>(null);
  const download = async (att: Pick<MessageAttachment, 'fileId' | 'fileName' | 'url'>) => {
    if (active?.id === att.fileId) return;
    setActive({ id: att.fileId, progress: 0 });
    try {
      await downloadWithProgress(`${att.url}?download=1`, att.fileName, (p) => setActive({ id: att.fileId, progress: p }));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Download failed. Please try again.', 'error');
    } finally {
      setActive(null);
    }
  };
  return { download, activeId: active?.id ?? null, progress: active?.progress ?? null };
}

function ImageAttachment({
  attachment,
  isOwn,
  onOpenImage,
}: {
  attachment: MessageAttachment;
  isOwn: boolean;
  onOpenImage: (url: string, alt: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  const src = attachment.thumbnailUrl || attachment.url;
  const ratio = attachment.width && attachment.height ? attachment.width / attachment.height : null;
  return (
    <button
      type="button"
      onClick={() => onOpenImage(attachment.url, attachment.fileName)}
      className={cn(
        'group/img relative block w-full overflow-hidden rounded-2xl bg-surface3 text-left focus-visible:outline-none',
        isOwn ? 'ring-1 ring-white/15' : 'ring-1 ring-line',
      )}
      style={{ maxWidth: 330 }}
      title="Open image"
    >
      {failed ? (
        <span className="flex h-40 w-56 flex-col items-center justify-center gap-1.5 text-xs font-semibold text-muted">
          <File size={22} /> Preview unavailable
        </span>
      ) : (
        <img
          src={src}
          alt={attachment.fileName}
          loading="lazy"
          draggable={false}
          onError={() => setFailed(true)}
          className="block max-h-[340px] w-full object-cover transition duration-300 group-hover/img:scale-[1.03]"
          style={ratio ? { aspectRatio: `${attachment.width} / ${attachment.height}` } : { width: 'auto', maxWidth: '100%' }}
        />
      )}
      <span className="pointer-events-none absolute inset-0 bg-black/0 transition group-hover/img:bg-black/10" />
      <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-semibold text-white opacity-0 backdrop-blur transition group-hover/img:opacity-100">
        {formatBytes(attachment.size)}
      </span>
    </button>
  );
}

export function AttachmentView({
  attachment,
  isOwn,
  onOpenImage,
}: {
  attachment: MessageAttachment;
  isOwn: boolean;
  onOpenImage: (url: string, alt: string) => void;
}) {
  const { download, activeId, progress } = useFileDownload();
  const downloading = activeId === attachment.fileId;

  if (attachment.kind === 'IMAGE') {
    return <ImageAttachment attachment={attachment} isOwn={isOwn} onOpenImage={onOpenImage} />;
  }

  if (attachment.kind === 'VIDEO') {
    return (
      <div className="w-full overflow-hidden rounded-2xl bg-black" style={{ maxWidth: 360 }}>
        <video
          src={attachment.url}
          poster={attachment.thumbnailUrl || undefined}
          controls
          playsInline
          preload="metadata"
          className="max-h-[340px] w-full bg-black object-contain"
        />
        <div className={cn('flex items-center justify-between gap-2 px-3 py-2 text-xs', isOwn ? 'bg-black/25 text-white/85' : 'bg-surface2 text-soft')}>
          <span className="truncate font-medium">{attachment.fileName}</span>
          <button
            type="button"
            onClick={() => void download(attachment)}
            disabled={downloading}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold transition',
              isOwn ? 'bg-white/15 hover:bg-white/25' : 'bg-surface hover:bg-surface3',
            )}
          >
            {downloading ? <Spinner size={12} /> : <Download size={12} />}
            {downloading ? `${progress ?? 0}%` : formatBytes(attachment.size)}
          </button>
        </div>
      </div>
    );
  }

  if (attachment.kind === 'AUDIO') {
    return (
      <div
        className={cn(
          'w-full rounded-2xl px-3 py-2.5',
          isOwn ? 'bg-black/20 text-white' : 'border border-line bg-surface2 text-ink',
        )}
        style={{ maxWidth: 320 }}
      >
        <div className="flex items-center gap-2.5">
          <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', isOwn ? 'bg-white/15 text-white' : 'bg-primary-soft text-primary')}>
            <Music size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold">{attachment.fileName}</p>
            <p className={cn('text-[11px]', isOwn ? 'text-white/70' : 'text-muted')}>{formatBytes(attachment.size)} · Audio</p>
          </div>
          <button
            type="button"
            onClick={() => void download(attachment)}
            disabled={downloading}
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition',
              isOwn ? 'bg-white/15 hover:bg-white/25' : 'bg-surface hover:bg-surface3',
            )}
            aria-label={`Download ${attachment.fileName}`}
            title="Download"
          >
            {downloading ? <span className="text-[9px] font-bold">{progress ?? 0}%</span> : <Download size={14} />}
          </button>
        </div>
        <audio controls preload="metadata" src={attachment.url} className="mt-2 h-9 w-full" style={{ colorScheme: isOwn ? 'dark' : 'light' }} />
      </div>
    );
  }

  // Documents & other files
  const { Icon, tint } = docStyle(attachment.fileName);
  return (
    <div
      className={cn(
        'flex w-full items-center gap-3 rounded-2xl p-2.5 pr-2',
        isOwn ? 'bg-black/20 text-white' : 'border border-line bg-surface2 text-ink',
      )}
      style={{ minWidth: 220, maxWidth: 320 }}
    >
      <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', isOwn ? 'bg-white/15 text-white' : tint)}>
        <Icon size={21} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 break-anywhere text-[13px] font-bold leading-snug">{attachment.fileName}</p>
        <p className={cn('mt-0.5 text-[11px] font-medium uppercase tracking-wide', isOwn ? 'text-white/70' : 'text-muted')}>
          {extensionOf(attachment.fileName) || 'file'} · {formatBytes(attachment.size)}
        </p>
      </div>
      <button
        type="button"
        onClick={() => void download(attachment)}
        disabled={downloading}
        className={cn(
          'relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl transition',
          isOwn ? 'bg-white/15 hover:bg-white/25' : 'bg-surface hover:bg-surface3',
        )}
        aria-label={`Download ${attachment.fileName}`}
        title="Download"
      >
        {downloading ? (
          <>
            <span className="absolute inset-x-0 bottom-0 bg-primary/25 transition-all" style={{ height: `${progress ?? 0}%` }} />
            <span className="relative text-[9px] font-bold">{progress ?? 0}%</span>
          </>
        ) : (
          <Download size={16} />
        )}
      </button>
    </div>
  );
}
