type Tone = 'ok' | 'pending' | 'error';

const toneClass: Record<Tone, string> = {
  ok: 'bg-neon-cyan shadow-[0_0_8px] shadow-neon-cyan',
  pending: 'bg-neon-yellow animate-pulse',
  error: 'bg-neon-magenta shadow-[0_0_8px] shadow-neon-magenta',
};

export function StatusDot({ tone, label }: { tone: Tone; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-concrete-400">
      <span aria-hidden="true" className={`size-2 rounded-full ${toneClass[tone]}`} />
      {label}
    </span>
  );
}
