import { useEffect, useState } from 'react';
import { Flag } from 'lucide-react';
import { api, ApiClientError } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import { Modal, Spinner } from '@/components/ui';

export interface ReportTarget {
  type: 'USER' | 'MESSAGE';
  userId?: string;
  messageId?: string;
  name: string;
  preview?: string | null;
}

const REASONS = [
  'Harassment or bullying',
  'Spam or scam',
  'Inappropriate content',
  'Hate speech or threats',
  'Impersonation',
  'Something else',
];

export default function ReportModal({ target, onClose }: { target: ReportTarget | null; onClose: () => void }) {
  const toast = useAppStore((s) => s.toast);
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (target) {
      setReason(REASONS[0]);
      setDetails('');
      setError(null);
    }
  }, [target]);

  const submit = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await api('/api/reports', {
        method: 'POST',
        body: {
          targetType: target.type,
          targetUserId: target.type === 'USER' ? target.userId : undefined,
          messageId: target.type === 'MESSAGE' ? target.messageId : undefined,
          reason,
          details: details.trim() || undefined,
        },
      });
      toast('Report submitted. Our moderation team will take a look.', 'success');
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not submit your report. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title="Report"
      subtitle={
        target?.type === 'MESSAGE'
          ? `Let us know what’s wrong with this message from ${target.name}.`
          : `Tell us what happened with ${target?.name || 'this person'}. Reports are confidential.`
      }
      size="md"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn-danger" onClick={() => void submit()} disabled={busy}>
            {busy ? <Spinner size={15} /> : <Flag size={15} />}
            {busy ? 'Submitting…' : 'Submit report'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {target?.preview && (
          <div className="rounded-2xl border border-line bg-surface2 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Reported message</p>
            <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-soft">{target.preview}</p>
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger" role="alert">
            {error}
          </div>
        )}
        <div>
          <label className="label" htmlFor="report-reason">
            What’s going on?
          </label>
          <select id="report-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="report-details">
            More details <span className="normal-case tracking-normal text-muted">(optional)</span>
          </label>
          <textarea
            id="report-details"
            className="input min-h-[96px] resize-none"
            maxLength={1000}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Anything that helps our team understand the situation…"
          />
          <p className="mt-1 text-right text-[11px] text-muted">{details.length}/1000</p>
        </div>
      </div>
    </Modal>
  );
}
