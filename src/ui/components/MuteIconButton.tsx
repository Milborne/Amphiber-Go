import { memo, type MouseEvent } from 'react';

export interface MuteIconButtonProps {
  readonly id: string;
  readonly muted?: boolean;
  readonly onToggle?: () => void;
  readonly tabIndex?: number;
}

export const MuteIconButton = memo(function MuteIconButton({
  id,
  muted = false,
  onToggle,
  tabIndex
}: MuteIconButtonProps) {
  const handleClick = (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    e.currentTarget.blur();
    onToggle?.();
  };

  return (
    <button
      type="button"
      className="icon-btn"
      id={id}
      aria-pressed={muted ? 'true' : 'false'}
      aria-label={muted ? 'Unmute sound' : 'Mute sound'}
      title="Mute (M)"
      tabIndex={tabIndex}
      onClick={handleClick}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path className="snd-on" d="M11 5L6 9H3v6h3l5 4V5z" />
        <path
          className="snd-waves"
          d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"
          style={muted ? { display: 'none' } : undefined}
        />
        <path
          className="snd-off"
          d="M16 9l5 6M21 9l-5 6"
          style={muted ? undefined : { display: 'none' }}
        />
      </svg>
    </button>
  );
});
