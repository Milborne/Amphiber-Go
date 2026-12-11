import { memo } from 'react';

export interface BiomeToastProps {
  readonly visible?: boolean;
  readonly depthLabel?: string;
  readonly biomeName?: string;
}

export const BiomeToast = memo(function BiomeToast({
  visible = false,
  depthLabel = '500 METERS',
  biomeName = 'Green Kelp Forest'
}: BiomeToastProps) {
  return (
    <div
      id="biome-toast"
      className={visible ? 'visible' : undefined}
      aria-live="polite"
    >
      <div className="biome-toast-kicker" id="biome-toast-depth">
        {depthLabel}
      </div>
      <div className="biome-toast-name" id="biome-toast-name">
        {biomeName}
      </div>
    </div>
  );
});
