import { REPORT_REASONS, REPORT_REASON_LABELS, type ReportReason } from '@opengraffiti/shared';
import { useId, useState } from 'react';
import { errorMessage } from '../api/client';
import { useReport } from '../api/moderation';
import { Button, FormAlert } from '../ui/forms';

/** Signalement d'un graff : un motif, un commentaire facultatif. */
export function ReportForm({ versionId, onClose }: { versionId: string; onClose: () => void }) {
  const report = useReport(versionId);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [comment, setComment] = useState('');
  const commentId = useId();

  if (report.isSuccess) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-concrete-700 p-3 text-sm">
        <FormAlert tone="success">Merci, ton signalement est transmis à la modération.</FormAlert>
        <Button variant="ghost" onClick={onClose}>
          Fermer
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-xl border border-concrete-700 p-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (reason === null) return;
        const trimmed = comment.trim();
        report.mutate(trimmed === '' ? { reason } : { reason, comment: trimmed });
      }}
    >
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 font-semibold">Pourquoi signales-tu ce graff ?</legend>
        {REPORT_REASONS.map((value) => (
          <label key={value} className="flex items-center gap-2">
            <input
              type="radio"
              name="reason"
              value={value}
              checked={reason === value}
              onChange={() => {
                setReason(value);
              }}
              className="accent-neon-magenta"
            />
            {REPORT_REASON_LABELS[value]}
          </label>
        ))}
      </fieldset>
      <label htmlFor={commentId} className="text-concrete-400">
        Précisions (facultatif)
      </label>
      <textarea
        id={commentId}
        value={comment}
        maxLength={500}
        rows={3}
        onChange={(event) => {
          setComment(event.target.value);
        }}
        className="rounded-lg border border-concrete-700 bg-concrete-900 p-2"
      />
      {report.isError && <FormAlert tone="error">{errorMessage(report.error)}</FormAlert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={reason === null || report.isPending}>
          Envoyer
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
