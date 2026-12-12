import { GameHostShell } from './ui/game/GameHostShell';
import type { GameHost } from './game/runtime/gameHost';

function exposeDebugHost(host: GameHost): void {
  // Development-only handle for automated visual QA (stripped from production builds).
  if (import.meta.env && import.meta.env.DEV && typeof window !== 'undefined') {
    (window as unknown as { __amphiberHost?: GameHost }).__amphiberHost = host;
  }
}

export default function App() {
  return <GameHostShell onHostReady={exposeDebugHost} />;
}
