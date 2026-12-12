import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { createGameHost, type GameHost, type GameHostOptions } from '../../game/runtime/gameHost';
import {
  DEFAULT_LOCALE,
  type HudSnapshot,
  type LocaleCode
} from '../../game/runtime/contracts';
import { type UpgradeId } from '../../game/core/index';
import { createDefaultHudSnapshot } from '../../game/runtime/gameEngine';
import { BiomeToast } from '../components/BiomeToast';
import { GameplayHud } from '../screens/GameplayHud';
import { TitleScreen } from '../screens/TitleScreen';
import { PauseModal } from '../screens/PauseModal';
import { GameOverModal } from '../screens/GameOverModal';
import { ResearchStationModal } from '../screens/ResearchStationModal';
import { ControlZone } from '../hud/ControlZone';
import { FlowBanner } from '../hud/FlowBanner';
import { ActiveBonuses, PerkChoiceModal, SecretBanner } from '../hud/RunExtrasHud';
import type { BonusId } from '../../game/content/bonuses';
import type { GameEngineEvent } from '../../game/runtime/contracts';
import { LocaleProvider, translate } from '../i18n';
import { HudCenter } from '../hud/HudCenter';
import { BIOMES } from '../../game/core/biomes';
import { MenuPanels, type PanelId } from '../menu/Panels';
import { useMeta } from '../menu/useMeta';
import { useMonetization } from '../menu/useMonetization';
import { PrivacyDialog } from '../menu/PrivacyDialog';
import { AdLoadingOverlay } from '../components/AdLoadingOverlay';
import { enterFullscreen } from '../../platform/fullscreen';
import type { EvolutionId, GameModeId } from '../../game/meta/metaStore';

export interface GameHostShellProps {
  /**
   * Optional runtime overrides (primarily for testing or custom host injection).
   * Stored in a ref so parent rerenders never restart the gameplay runtime.
   */
  readonly hostOptions?: GameHostOptions;
  /**
   * Localization architecture hook prepared for Spanish-first ('es') UI and
   * future English ('en') support. Copy localization is deferred to a later phase.
   */
  readonly locale?: LocaleCode;
  /**
   * Optional callback invoked once the GameHost instance is mounted.
   */
  readonly onHostReady?: (host: GameHost) => void;
}

const INITIAL_HUD_SNAPSHOT: HudSnapshot = createDefaultHudSnapshot();

/**
 * Isolated memoized Canvas surface that never rerenders when React UI snapshots update.
 */
const GameCanvasSurface = memo(function GameCanvasSurface() {
  return (
    <canvas
      id="game-canvas"
      data-testid="game-canvas"
      aria-label="AMPHIBER-GO game viewport"
    />
  );
});

interface GameUiOverlayProps {
  readonly hostRef: { current: GameHost | null };
  readonly activeHost: GameHost | null;
}

/**
 * React UI Boundary consuming throttled `HudSnapshot` updates and discrete
 * `GameEngineEvent` transitions from `GameHost`.
 *
 * Guarantees:
 * - Never updates at 60 FPS (throttled in GameEngine, typically <= 10 Hz during gameplay).
 * - Never owns or duplicates gameplay simulation state.
 * - Isolated from `<GameCanvasSurface />` so HUD updates never touch the Canvas element.
 */
const GameUiOverlay = memo(function GameUiOverlay({
  hostRef,
  activeHost
}: GameUiOverlayProps) {
  const [snapshot, setSnapshot] = useState<HudSnapshot>(INITIAL_HUD_SNAPSHOT);
  const [flashingLifeIndex, setFlashingLifeIndex] = useState<number | null>(null);
  const [flashingUpgrade, setFlashingUpgrade] = useState<UpgradeId | null>(null);

  const lifeFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const upgradeFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!activeHost) return;

    const unsubSnapshot = activeHost.subscribeSnapshot((next) => {
      setSnapshot(next);
    });

    const unsubEvents = activeHost.subscribeEvents((event) => {
      if (event.type === 'damage') {
        setFlashingLifeIndex(event.lostLifeIndex);
        if (lifeFlashTimerRef.current) clearTimeout(lifeFlashTimerRef.current);
        lifeFlashTimerRef.current = setTimeout(() => {
          lifeFlashTimerRef.current = null;
          setFlashingLifeIndex(null);
        }, 420);
      } else if (event.type === 'upgradePurchased') {
        setFlashingUpgrade(event.upgradeId);
        if (upgradeFlashTimerRef.current) clearTimeout(upgradeFlashTimerRef.current);
        upgradeFlashTimerRef.current = setTimeout(() => {
          upgradeFlashTimerRef.current = null;
          setFlashingUpgrade(null);
        }, 340);
      } else if (event.type === 'modeChange' && event.mode === 'title') {
        if (lifeFlashTimerRef.current) {
          clearTimeout(lifeFlashTimerRef.current);
          lifeFlashTimerRef.current = null;
        }
        setFlashingLifeIndex(null);
      }
    });

    return () => {
      unsubSnapshot();
      unsubEvents();
      if (lifeFlashTimerRef.current) {
        clearTimeout(lifeFlashTimerRef.current);
        lifeFlashTimerRef.current = null;
      }
      if (upgradeFlashTimerRef.current) {
        clearTimeout(upgradeFlashTimerRef.current);
        upgradeFlashTimerRef.current = null;
      }
      setFlashingLifeIndex(null);
      setFlashingUpgrade(null);
    };
  }, [activeHost]);

  const handleStartDive = useCallback(() => {
    const engine = hostRef.current?.getEngine();
    if (engine?.isActionLocked()) return;
    if (engine?.getMetaStore()?.get().settings.fullscreen) enterFullscreen();
    hostRef.current?.startDive(true);
  }, [hostRef]);

  const handlePause = useCallback(() => {
    hostRef.current?.pauseGame();
  }, [hostRef]);

  const handleResume = useCallback(() => {
    hostRef.current?.resumeGame();
  }, [hostRef]);

  const handleReturnToTitle = useCallback(() => {
    hostRef.current?.returnToTitle();
  }, [hostRef]);

  const handleOpenShopFromTitle = useCallback(() => {
    hostRef.current?.openResearchStation('title');
  }, [hostRef]);

  const handleOpenShopFromGameOver = useCallback(() => {
    hostRef.current?.openResearchStation('gameover');
  }, [hostRef]);

  const handleCloseShop = useCallback(() => {
    hostRef.current?.closeResearchStation();
  }, [hostRef]);

  const handleBuyUpgrade = useCallback(
    (upgradeId: UpgradeId) => {
      hostRef.current?.buyUpgrade(upgradeId);
    },
    [hostRef]
  );

  const handleToggleMute = useCallback(() => {
    hostRef.current?.toggleMute(true);
  }, [hostRef]);

  const handleAbility = useCallback(() => {
    hostRef.current?.getEngine()?.activateAbility();
  }, [hostRef]);
  const handleSonarDown = useCallback(() => {
    hostRef.current?.getEngine()?.beginSonarButton();
  }, [hostRef]);
  const handleSonarUp = useCallback(() => {
    hostRef.current?.getEngine()?.endSonarButton();
  }, [hostRef]);

  const handleChoosePerk = useCallback(
    (id: BonusId) => {
      hostRef.current?.getEngine()?.choosePerk(id);
    },
    [hostRef]
  );
  const subscribeGameEvents = useCallback(
    (listener: (e: GameEngineEvent) => void) => activeHost?.subscribeEvents(listener),
    [activeHost]
  );
  const isPlaying = snapshot.mode === 'playing';
  const engine = activeHost?.getEngine() ?? null;
  const meta = useMeta(engine);
  const [panel, setPanel] = useState<PanelId | null>(null);
  const locale = snapshot.settings.locale;
  const biomeLabel = translate(locale, `biome.${snapshot.biomeIndex}`);
  const handleContinue = useCallback(() => {
    hostRef.current?.getEngine()?.resumeCheckpoint(true);
  }, [hostRef]);
  const handleSelectMode = useCallback((m: GameModeId) => hostRef.current?.getEngine()?.selectMode(m), [hostRef]);
  const handleSelectEvolution = useCallback((id: EvolutionId) => {
    hostRef.current?.getEngine()?.selectEvolution(id);
  }, [hostRef]);
  const handleClosePanel = useCallback(() => setPanel(null), []);
  const handleShowcaseSlot = useCallback((y: number) => hostRef.current?.getEngine()?.setTitleShowcaseY(y), [hostRef]);
  const handleOpenSettingsFromPause = useCallback(() => setPanel('settings'), []);
  const money = useMonetization(engine);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [rewardedFor, setRewardedFor] = useState<object | null>(null);
  const handleBuyPremium = useCallback(() => void money.buy('pass_premium_s1'), [money]);
  const handleRestore = useCallback(() => void money.restore(), [money]);
  const handlePrivacy = useCallback(() => setPrivacyOpen(true), []);
  const lastRewards = snapshot.rewards;
  const handleRewarded = useCallback(() => {
    if (!lastRewards) return;
    void money.rewardedDoublePearls(lastRewards.pearls).then((ok) => {
      if (ok) setRewardedFor(lastRewards);
    });
  }, [money, lastRewards]);

  return (
    <LocaleProvider locale={snapshot.settings.locale}>
      <HudCenter playing={isPlaying} depth={snapshot.depth} biomeIndex={snapshot.biomeIndex} boss={snapshot.boss} timeLeft={snapshot.timeLeft} />
      <ActiveBonuses run={snapshot.run} playing={isPlaying} />
      <SecretBanner run={snapshot.run} playing={isPlaying} subscribe={subscribeGameEvents} />
      <PerkChoiceModal offers={isPlaying ? snapshot.run.offers : null} perks={snapshot.run.perks} onChoose={handleChoosePerk} />
      <FlowBanner
        playing={snapshot.mode === 'playing'}
        phase={snapshot.flow.phase}
        next={snapshot.flow.next}
        event={snapshot.flow.event}
      />
      <ControlZone
        handedness={snapshot.settings.handedness}
        visible={snapshot.settings.showControlZone}
        abilityKind={snapshot.abilityKind}
        abilityCharge={snapshot.abilityCharge}
        abilityReady={snapshot.abilityReady}
        isCharging={snapshot.isCharging}
        chargeRatio={snapshot.chargeRatio}
        onAbility={handleAbility}
        onSonarDown={handleSonarDown}
        onSonarUp={handleSonarUp}
      />
      <BiomeToast
        visible={snapshot.biomeToast.visible}
        depthLabel={snapshot.biomeToast.depthLabel}
        biomeName={biomeLabel}
      />
      <GameplayHud
        depth={snapshot.depth}
        biomeName={biomeLabel}
        score={snapshot.score}
        stealthStreak={snapshot.stealthStreak}
        bestDepth={snapshot.bestDepth}
        lives={snapshot.lives}
        maxLives={snapshot.maxLives}
        energy={snapshot.energy}
        energyGhost={snapshot.energyGhost}
        isBlind={snapshot.isBlind}
        isCharging={snapshot.isCharging}
        chargeRatio={snapshot.chargeRatio}
        tutorialVisible={snapshot.tutorialVisible}
        muted={snapshot.muted}
        flashingLifeIndex={flashingLifeIndex}
        onToggleMute={handleToggleMute}
        onPause={handlePause}
        onReturnToTitle={handleReturnToTitle}
      />
      <TitleScreen
        bestDepth={snapshot.bestDepth}
        planktonBank={snapshot.planktonBank}
        hasAffordableUpgrade={snapshot.hasAffordableUpgrade}
        muted={snapshot.muted}
        meta={meta}
        onStartDive={handleStartDive}
        onOpenShop={handleOpenShopFromTitle}
        onToggleMute={handleToggleMute}
        onContinue={handleContinue}
        onSelectMode={handleSelectMode}
        onSelectEvolution={handleSelectEvolution}
        onOpenPanel={setPanel}
        onShowcaseSlot={handleShowcaseSlot}
      />
      <PauseModal
        onSettings={handleOpenSettingsFromPause}
        perks={snapshot.run.perks}
        biomeName={biomeLabel}
        depth={snapshot.depth}
        onResume={handleResume}
        onRestart={handleStartDive}
        onReturnToTitle={handleReturnToTitle}
      />
      <GameOverModal
        mode={snapshot.mode}
        lastRun={snapshot.lastRun}
        bestDepth={snapshot.bestDepth}
        planktonBank={snapshot.planktonBank}
        hasAffordableUpgrade={snapshot.hasAffordableUpgrade}
        rewards={snapshot.rewards}
        onRewardedBonus={money.provider.supportsAds ? handleRewarded : null}
        rewardedClaimed={rewardedFor !== null && rewardedFor === snapshot.rewards}
        biomeLabel={snapshot.lastRun ? translate(locale, `biome.${Math.max(0, BIOMES.findIndex((b) => b.id === snapshot.lastRun!.biomeId))}`) : undefined}
        runMode={snapshot.runMode}
        completed={snapshot.completed}
        onRestart={handleStartDive}
        onOpenShop={handleOpenShopFromGameOver}
        onReturnToTitle={handleReturnToTitle}
      />
      <ResearchStationModal
        planktonBank={snapshot.planktonBank}
        upgrades={snapshot.upgrades}
        shopReturnMode={snapshot.shopReturnMode}
        flashingUpgrade={flashingUpgrade}
        onBuyUpgrade={handleBuyUpgrade}
        onClose={handleCloseShop}
        onDiveNow={handleStartDive}
      />
      <MenuPanels
        panel={panel}
        meta={meta}
        engine={engine}
        onClose={handleClosePanel}
        onBuyPremium={money.provider.supportsPurchases ? handleBuyPremium : undefined}
        onPrivacy={handlePrivacy}
        onRestore={money.provider.supportsPurchases ? handleRestore : undefined}
      />
      <PrivacyDialog open={privacyOpen} meta={meta} api={money} onClose={() => setPrivacyOpen(false)} />
      <AdLoadingOverlay visible={money.adLoading} />
      {money.message && (
        <div className="run-toast rt-ok" role="status" onAnimationEnd={money.clearMessage}>
          <div className="rt-title">{translate(locale, money.message)}</div>
        </div>
      )}
    </LocaleProvider>
  );
});

/**
 * React Game Host Shell (Phase 0.3B Boundary).
 *
 * Architectural notes:
 * - Owns `<GameCanvasSurface />` in a memoized sibling that never rerenders on HUD updates.
 * - Mounts `GameHost` strictly once inside `useEffect(..., [])` with `uiMode: 'react'`,
 *   so Canvas rendering and simulation remain independent from React while React drives
 *   HUD, Title, Pause, Game Over, Research Station, and Biome Toast from throttled snapshots.
 * - Safe under React 19 StrictMode: mount -> dispose -> remount tears down RAF, listeners,
 *   Web Audio, CanvasRenderer, and SaveManager deterministically without losing progress.
 */
export function GameHostShell({
  hostOptions,
  locale = DEFAULT_LOCALE,
  onHostReady
}: GameHostShellProps) {
  const hostRef = useRef<GameHost | null>(null);
  const optionsRef = useRef<GameHostOptions | undefined>(hostOptions);
  const onHostReadyRef = useRef(onHostReady);
  const [activeHost, setActiveHost] = useState<GameHost | null>(null);

  optionsRef.current = hostOptions;
  onHostReadyRef.current = onHostReady;

  useEffect(() => {
    const host = createGameHost({
      uiMode: 'react',
      ...optionsRef.current
    });
    hostRef.current = host;
    host.mount();
    setActiveHost(host);
    onHostReadyRef.current?.(host);

    return () => {
      host.dispose();
      hostRef.current = null;
      setActiveHost(null);
    };
  }, []);

  return (
    <main data-game-host="amphiber-go" data-locale-ready={locale}>
      <GameCanvasSurface />
      <GameUiOverlay hostRef={hostRef} activeHost={activeHost} />
    </main>
  );
}
