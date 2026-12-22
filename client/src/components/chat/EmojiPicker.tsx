import { useState } from 'react';
import { EMOJI_GROUPS } from '@/lib/utils';
import { cn } from '@/lib/utils';

export default function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [group, setGroup] = useState(0);
  const active = EMOJI_GROUPS[group];
  return (
    <div className="w-[304px]">
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-1.5">
        {EMOJI_GROUPS.map((g, i) => (
          <button
            key={g.label}
            type="button"
            onClick={() => setGroup(i)}
            className={cn(
              'shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold transition',
              i === group ? 'bg-primary-soft text-primary' : 'text-muted hover:bg-surface2 hover:text-ink',
            )}
          >
            {g.label}
          </button>
        ))}
      </div>
      <div className="scroll-thin mt-1 grid max-h-[228px] grid-cols-8 gap-0.5 overflow-y-auto pr-0.5">
        {active.emojis.map((emoji, i) => (
          <button
            key={`${emoji}-${i}`}
            type="button"
            onClick={() => onPick(emoji)}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[21px] leading-none transition hover:scale-110 hover:bg-surface2 active:scale-95"
            aria-label={`Insert ${emoji}`}
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
