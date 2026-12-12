# AMPHIBER-GO — Phase 0.4A Design Foundation
## Game Identity, Core Gameplay Loop & First-Session Experience

**Status:** Design & Documentation Phase (Approval Gate — No Gameplay or Visual Code Modified)  
**Baseline:** Post-Phase 0.3C (Runtime Boundary Hardening & Legacy Adapter Containment)  
**Repository Deliverable:** `docs/game-design/phase-04a-design-foundation.md`

---

## Table of Contents

1. [Current Game Audit](#1-current-game-audit)
2. [Game Identity and Creative Direction](#2-game-identity-and-creative-direction)
3. [Core Gameplay Loop](#3-core-gameplay-loop)
4. [Character Evolution System](#4-character-evolution-system)
5. [Biome and World Roadmap](#5-biome-and-world-roadmap)
6. [First-Session Experience](#6-first-session-experience)
7. [Progression and Reward Philosophy](#7-progression-and-reward-philosophy)
8. [UI and Visual Experience Direction](#8-ui-and-visual-experience-direction)
9. [Technical Feasibility and Architecture Mapping](#9-technical-feasibility-and-architecture-mapping)
10. [Proposed Development Roadmap](#10-proposed-development-roadmap)
11. [Open Questions and Decisions Requiring Approval](#11-open-questions-and-decisions-requiring-approval)

---

## 1. Current Game Audit

This audit is based strictly on direct inspection of the active repository (`src/`, `public/`, `index.html`, `metadata.json`, `package.json`) after Phase 0.3C. It separates verified runtime behavior from proposals found in earlier planning artifacts.

### 1.1 Existing Playable Loop & Mechanics (Verified in Code)

AMPHIBER-GO is currently a playable, vertical-scrolling 2D underwater sonar survival arcade game rendered on HTML5 Canvas 2D with a React UI overlay and procedural Web Audio synthesis.

- **Core Controls (`src/game/input/inputController.ts`, `src/game/core/player.ts`)**:
  - **Movement**: Fluid underwater inertia with exponential water drag (`WATER_DRAG_RATE: 5.4`). Supports keyboard (`WASD` / Arrow keys) and pointer/touch steering (spring-followed cursor/finger with a `-34px` touch Y-offset for visibility).
  - **Quick Sonar Pulse**: Short tap/click or quick `Space` press emits an expanding echo ring (`cost: 18` energy, `revealDuration: 2.75s`, `radius: 0.38 × minViewportDim`).
  - **Charged Sonar Pulse**: Holding stationary pointer (> `0.24s`, up to `0.95s` full charge; cancels automatically if dragged > `18px`) or holding `Space` emits a wider, longer-lasting echo ring (`cost: up to 44` energy, `revealDuration: up to 6.2s`, `radius: up to 0.80 × minViewportDim`).
  - **Multi-Touch**: Second finger tap fires an instant quick sonar pulse while the primary finger continues steering.
  - **Shortcuts**: `P` / `Esc` pauses/resumes (`Esc` also closes Research Station), `R` restarts immediately during play/pause, `M` toggles mute, `Space` / `Enter` starts or restarts from Title/Game Over.
- **Sonar & Stealth Economy (`src/game/core/sonar.ts`, `src/game/runtime/gameEngine.ts`)**:
  - Max energy is `100`, regenerating passively at `5.8/s` (before upgrades). Below `14` energy (`MIN_PULSE_ENERGY`), the player enters **Blind** state and pulse attempts play an empty click + `"Low Echo"` floating text.
  - Collecting **Plankton** restores `+16` energy (base) and awards `15` base points.
  - **Stealth Streak**: Collecting plankton after at least `3.2s` (`STEALTH_WINDOW_SEC`) without emitting a sonar pulse activates a stealth multiplier (`×2` up to `×5`), awarding up to `75` points per pickup and triggering ascending pentatonic chimes. Emitting a pulse or taking damage resets `stealthStreak` to `1`.
  - **Safe Gap Beacon**: Emitting a sonar pulse places a brief glowing chevron (`gapBeacon`) ahead at the corridor centerline.
- **World Generation & Difficulty (`src/game/core/difficulty.ts`, `src/game/core/worldGen.ts`, `src/game/core/random.ts`)**:
  - Deterministic per-run seeded PRNG (`createSeededRng`, Mulberry32) generates continuous vertical tunnel slices (`SLICE_HEIGHT: 44px`).
  - Scroll speed rises linearly from `205 px/s` to `385 px/s`; corridor width narrows from `50%` to `25%` of viewport width over `1800m` (with a safe opening boost `< 160m` and center pull `< 90m` so runs survive the first seconds without input).
  - **Lateral Currents**: Horizontal push bands (`CurrentEntity`) appear past `130m`, scaling from `14%` to `56%` spawn chance and applying lateral acceleration (`CURRENT_FORCE_MULT: 3.1`).
- **Sound-Reactive Hazards (`src/game/core/hazards.ts`, `src/game/runtime/gameEngine.ts`)**:
  - Spawn past `75m` with 3 working archetypes:
    1. **Jellyfish (`jellyfish`)**: Drifts gently until struck by a sonar wave; telegraphs (`0.32s` expanding ring), then swims toward the pulse origin (`agitation: 1.45` on charged pulses).
    2. **Sleeper Fish (`sleeper`)**: Dormant until struck by a sonar wave; quivers during a `0.44s` telegraph, then dashes rapidly toward/across the noise vector for `1.45s`.
    3. **Screeching Coral (`coral`)**: Wall-mounted; when struck by a player sonar wave, telegraphs (`0.22s`) and emits a large secondary coral pulse (`0.62 × minDim`, `4.5s` cooldown) that awakens nearby jellyfish/sleepers (coral waves ignore other coral to prevent infinite chains).
- **Damage, Juice & Game Over (`src/game/core/player.ts`, `src/game/runtime/gameEngine.ts`, `src/render/canvasRenderer.ts`)**:
  - Base `3` lives, `1.6s` invulnerability frames (blinking), `0.055s` hitstop freeze, `trauma²` camera shake, knockback impulse, red peripheral low-health vignette at `1` life, and a `0.55s` dramatic defeat beat before Game Over.
- **Biomes (`src/game/core/biomes.ts`)**:
  - 4 defined biomes shifting every `500m` (`BIOME_INTERVAL_METERS`), cycling modulo 4 after `2000m`:
    1. `reef` — **Turquoise Reef** (`0m`)
    2. `kelp` — **Green Kelp Forest** (`500m`) — adds procedural swaying kelp strokes on alternating slices
    3. `rift` — **Reddish Volcanic Rift** (`1000m`)
    4. `abyss` — **Violet Abyss** (`1500m`)
  - Biomes smoothly lerp 6 RGB palette channels, retune the ambient Web Audio drone (`droneFreq`, `droneFilter`), trigger a `BiomeToast`, and adjust hazard spawn weight distributions (`selectHazardType`).
- **Progression & Persistence (`src/game/core/upgrades.ts`, `src/platform/saveManager.ts`)**:
  - **Plankton Points** collected during runs deposit directly into persistent `planktonBank` (debounced writes via `SaveManager`, flushed on run end/pause/exit).
  - **Research Station** offers 3 permanent linear upgrades:
    - *Sonar Power* (Lv `0–5`, costs `[45, 95, 165, 260, 390]`): `+12%` radius, `+14%` reveal duration per level.
    - *Energy Regen* (Lv `0–5`, costs `[40, 85, 150, 240, 360]`): `+22%` passive regen, `+2` plankton energy per level.
    - *Hull Armor* (Lv `0–3`, costs `[75, 180, 340]`): `+1` max life (up to 6), `+0.25s` invulnerability per level.
  - **Save Schema v2** (`amphiber_profile_v2`): Stores `progress` (`bestDepth`, `bestScore`, `planktonBank`), `upgrades` (`sonar`, `regen`, `armor`), and `settings` (`muted`), with last-known-good backup, corruption preservation, future-schema read-only lock, and idempotent v1 legacy migration.

### 1.2 Visual Assets, Character & UI Audit

- **Visual Assets Inventory**:
  - **Zero raster images, sprite sheets, or external audio files exist in the repository.**
  - All in-game visuals are procedural Canvas 2D paths in `src/render/canvasRenderer.ts`.
  - All UI icons and the title logo are inline SVGs in `src/ui/screens/*` and `src/ui/components/*`.
  - The sole non-code file in `public/assets/` is `public/assets/aistudio/GDD_Amphiber_Echo_del_Abismo_8b4a5a2c.pdf`, an earlier Spanish-language GDD (v1.0, Dec 10, 2026) written **prior to Phases 0.1–0.3C** when the prototype was still a monolithic `index.html`. Its proposals are valuable creative context, **not** implemented features.
- **Current Character & Creature Visuals**:
  - **Player**: A minimalist glowing cyan teardrop (`bezierCurveTo`) with a white core dot and two waving cilia lines. It has squash-and-stretch on pulse/hit and orientation rotation, **but no face, no eyes, no mouth, and no emotional reactions**.
  - **Hazards**: Abstract glowing neon vector shapes—minimal bell/tentacles for jellyfish, geometric fish outline with a single line/dot eye for sleeper, four glowing sticks with round tips for coral. Readable in darkness, but lacking cartoon charm or distinct character silhouettes.
- **Current React UI (`src/ui/`, `src/index.css`)**:
  - 5 screens/modals (`TitleScreen`, `GameplayHud`, `PauseModal`, `GameOverModal`, `ResearchStationModal`) + 2 shared components (`BiomeToast`, `MuteIconButton`), orchestrated cleanly by `GameHostShell`.
  - **Strengths**: Accessible ARIA dialogs/labels, crisp tabular numerals, mobile-safe padding, clean throttled snapshot isolation (`<= 10 Hz`, canvas never rerenders), zero backdrop-blur performance overhead.
  - **Limitations**: Dark sci-fi telemetry aesthetic (thin neon borders, clinical copy like `"Hull Armor"`, `"Permanent bio-acoustic upgrades"`, `"Lost to the Deep"`). Screen visibility relies on `body[data-state="..."]` CSS selectors in `src/index.css` shared with the opt-in legacy adapter.

### 1.3 Architecture Capability Review

The Phase 0.1–0.3C architecture is remarkably clean and well-positioned for Phase 0.4B+ expansion:

| Subsystem | Files | Readiness for Future Features |
|---|---|---|
| Pure Rules Core | `src/game/core/*` | **High** — Zero DOM/Canvas dependencies; ideal home for Form definitions, Ability rules, Biome hazard tables, and pure unit tests. |
| Entity Pools | `src/game/entities/pools.ts` | **High** — Zero-GC circular pools (`420` particles, `18` texts, `14` pulses); easily extended for cartoon bubbles, expression bursts, or decoy pulses. |
| Input State Machine | `src/game/input/inputController.ts` | **High** — Cleanly separates drag vs. tap vs. charge; needs 1 new discrete action trigger (Active Form Ability) for keyboard + touch button. |
| Simulation Engine | `src/game/runtime/gameEngine.ts` | **High** — Owns simulation, seeded RNG, snapshots, and events; already defines an extensible `AbilityId` union in `contracts.ts`. |
| Canvas 2D Renderer | `src/render/canvasRenderer.ts` | **Medium-High** — Read-only `CanvasRenderFrameState` contract is pristine; needs layered cartoon drawing helpers (outlines, eyes/expressions, parallax backdrop, form variants). |
| Procedural Audio | `src/audio/soundEngine.ts` | **High** — Reusable Web Audio graph with reverb and biome drone; ready for cartoon foley ("boing", bubble pops, form ability signatures). |
| Save Persistence | `src/platform/saveManager.ts` | **High** — Versioned schema v2 with backup & future-version lock; cleanly supports a v2 → v3 migration when evolution/unlocks are added. |
| React UI & Host | `src/ui/*`, `src/game/runtime/gameHost.ts` | **High** — StrictMode-safe host + throttled snapshot boundary; new screens mount cleanly in React without touching `legacyDomAdapter.ts`. |

### 1.4 Four-Tier Feature Status Classification

| Status Category | Confirmed Items |
|---|---|
| **1. Exists & Works** | Seeded procedural tunnel descent; keyboard/mouse/touch/multi-touch controls; tap & charged sonar pulses; stealth streak (`×2`–`×5`); plankton energy/score pickups; lateral currents; 3 sound-reactive hazards (Jellyfish, Sleeper, Coral); 4 cycling palette/audio biomes (`500m` intervals, kelp strands on biome 1); 3 Research Station stat upgrades (`sonar`, `regen`, `armor`); hitstop/shake/invuln/defeat beat; `SaveManager` v2 with v1 migration; procedural Web Audio with mute; React UI (`Title`, `HUD`, `Pause`, `GameOver`, `ResearchStation`, `BiomeToast`). |
| **2. Partially Exists** | **Localization**: `LocaleCode` (`'es' | 'en'`) and `DEFAULT_LOCALE = 'es'` exist in `contracts.ts` and `data-locale-ready` on `<main>`, but all UI copy is currently hardcoded English. **Extensible Abilities**: `AbilityId` in `contracts.ts` anticipates future form abilities (`'sonar_tap' | 'sonar_charged' | (string & {})`), but only sonar exists. **Onboarding**: `tutorialTimer` (`3.2s`) shows a single static text banner rather than interactive gesture discovery. **Biome Differentiation**: 4 biomes change palette, drone pitch, hazard weights, and kelp lines, but share identical traversal rules and loop infinitely after `2000m`. |
| **3. Only Proposed** | Expressive cartoon protagonist ("Amphi") with goofy eyes and reactions; Character Evolution forms (Resonator, Shellback, Eel-Zip, Mimic) with active/passive abilities; mid-run DNA mutations; new enemies (Drum Urchin, Puffer Guard, Decoy Squid, Padlock Crab, Abyssal Leviathan); Biomes 5–7 (Crystal Cavern, Sunken Ruins, Abyssal Heart); secondary modes (Expeditions, Time Trial, Calm Reef, Daily Challenge); Ocean Log / Field Guide; Habitat Main Menu; Season Pass / cosmetics / rewarded ads. |
| **4. Requires New Architecture / Content** | Expression & procedural cartoon character rigging layer in `CanvasRenderer` (or hybrid sprite pipeline); Form/Ability data catalog + cooldown state in `core/` and `GameEngine`; Active Ability input binding (mobile HUD button + keyboard key); Biome-specific obstacle & environmental hazard modules in `worldGen.ts`; Interactive onboarding state tracker; Save Schema v3 migration (`unlockedForms`, `equippedForm`, `discoveredBiomes`, `onboardingCompleted`, `specimens`); Localization string dictionary (`es` / `en`). |

### 1.5 Naming & Branding Audit (No Changes Made in Phase 0.4A)

A real naming split currently exists across repository layers:

| Location | Current Identifier / Display Name | Notes |
|---|---|---|
| `metadata.json` | `AMPHIBER-GO` | Authoritative AI Studio applet name (do not rename without explicit decision). |
| `index.html` | `AMPHIBER-GO` | `<title>`, `og:title`, and description. |
| `src/ui/screens/TitleScreen.tsx` | `AMPHIBER` / `GO` | Rendered SVG emblem; tagline `"Listen to the dark"`; CTA `"Dive Into the Abyss"`. |
| `src/ui/game/GameHostShell.tsx` | `data-game-host="amphiber-go"` | Runtime host attribute. |
| `src/platform/saveManager.ts` | `amphiber_profile_v2` (current) / `abyssal_echo_*_v1` (legacy) | Legacy v1 keys must remain readable for backwards migration even after branding locks. |
| `src/audio/soundEngine.ts` | `AUDIO_STORAGE_KEY = 'abyssal_echo_muted'`, export `AbyssalAudio` | Legacy audio alias/key still present. |
| `src/game/abyssal.test.ts` | Filename `abyssal.test.ts` | Legacy test filename. |
| `package.json` | `"name": "react-example"` | Unchanged starter template package name. |
| `public/assets/aistudio/GDD_*.pdf` | `AMPHIBER: Echo del Abismo` | Earlier Spanish GDD proposal referencing pre-refactor `Abyssal Echo`. |

**Branding Recommendation (Pending Approval):**
- Keep **`AMPHIBER-GO`** as the unified primary brand name (snappy, memorable, matches `metadata.json`, `index.html`, `TitleScreen.tsx`, and `amphiber_profile_v2`), optionally paired with a playful subtitle for marketing/storefronts if desired (e.g., *AMPHIBER-GO: Echoes of the Deep* / *AMPHIBER-GO: Eco del Abismo*).
- Keep the protagonist's nickname as **Amphi**—short, affectionate, and naturally tied to the title across both English and Spanish.
- Do **not** alter `metadata.json`, `TitleScreen.tsx`, or storage keys until explicit approval is granted (see Section 11).

---

## 2. Game Identity and Creative Direction

### 2.1 Core Creative Pillar: *"Bioluminescent Storybook Cartoon"*

AMPHIBER-GO should evolve from an abstract dark-sci-fi sonar prototype into a **charming, expressive underwater cartoon adventure**—imagine a sunlit coral storybook diving gradually into a theatrical, goofy-eyed midnight ocean.

- **Tone**: Playful, curious, slightly clumsy, and suspenseful without ever feeling grim or horror-coded. Darkness is a theatrical stage for glowing surprises and visual comedy, not a sterile void.
- **Anti-Template Discipline**:
  - **No generic blob/slime mascot**: Amphi should be a recognizable little amphibious sea-critter (rounded chubby body, expressive gill-frills/ear-fins, elastic tail, stubby flippers, and large asymmetric cartoon eyes).
  - **No dark sci-fi telemetry UI**: Replace thin glowing wireframes and clinical submarine jargon ("Hull Armor", "Bio-acoustic") with tactile, bubbly, rounded cartoon craft—coral-stamped badges, spongy gel gauges, and illustrated icons.
  - **No generic mobile clutter**: No floating red-dot grids, no pop-up store banners, no 5-currency top bars.

### 2.2 Preserve, Improve, Replace Matrix

| Preserve (Core Strengths) | Improve (Elevate Craft) | Replace (Outdated Prototype Feel) |
|---|---|---|
| High-contrast dark-ocean readability where sonar illuminates the world | Layered ocean backgrounds (soft parallax rock silhouettes, floating bubbles, caustic light shafts near `0m`) | Faceless glowing teardrop player shape |
| Organic, wobbling sonar rings & sound-reactive hazard tension | Thick dark-navy outer cartoon strokes + luminous inner jelly fills so characters pop both in light and dark | Abstract geometric enemy outlines without faces or personality |
| Fluid underwater inertia, squash-and-stretch, hitstop & trauma shake | Exaggerated anticipation/follow-through animations (cheek puff on sonar, dizzy spiral eyes on bonk) | Clinical sci-fi tone & copy ("Hull Armor", "Lost to the Deep") |
| Procedural Web Audio reverb, pentatonic plankton chimes & biome drone | Add tactile cartoon foley layers (bubble pops, rubbery "boing", sleepy snore bubbles, startled squeaks) | Flat neon-wireframe modal styling across screens |
| Clean 60 FPS Canvas + throttled React UI boundary | Expressive animated character portraits & visual-first UI cards | Static `3.2s` text-only tutorial banner |

### 2.3 Character Personality & Expression System

Amphi's face is the emotional anchor of the entire game. Even at small mobile sizes, **big high-contrast sclera + dynamic pupils + simple brows/mouth** read instantly.

- **Asymmetric Goofy Eyes**: One slightly larger eye or independent pupil micro-lag gives immediate cartoon charm without looking like a generic emoji.
- **Contextual Gaze Tracking**: Pupils dynamically glance toward the nearest collectible plankton, the direction of motion, or the closest awakened hazard.
- **7 Core Expression States** (driven directly by simulation state in `GameEngine` → `CanvasRenderFrameState`):
  1. `curious` (default glide): Wide bright eyes, gentle smile, rhythmic gill-fin flutter.
  2. `puffing` (charging sonar): Cheeks inflate, one eye squints tightly in concentration, body compresses.
  3. `ping_pop` (sonar release): Mouth forms an `"O"`, eyes pop wide for `0.25s`, dramatic squash-stretch recoil.
  4. `smug_stealth` (`stealthStreak >= 2`): Cheeky half-lidded eyes, sneaky grin, quiet tiny bubble trail.
  5. `startled` (awakened hazard within close range): Pinprick pupils, raised brows, tiny sweat/bubble droplets.
  6. `bonked` (`hitFlash > 0` / invulnerable): Cross-eyed or spiral dizzy eyes, rubbery wobble, tiny floating stars.
  7. `blind_nervous` (`energy < MIN_PULSE_ENERGY`): Squinting eyes darting left and right in the dark.

### 2.4 Giving Existing Hazards Distinct Personality (Before Adding New Ones)

| Existing Hazard | Current Visual | Proposed Cartoon Personality & Readable Telegraph |
|---|---|---|
| **Curious Jellyfish** (`jellyfish`) | Translucent glowing dome + 4 thin lines | **Wobbly Dessert-Bell Jelly** with oversized droopy eyes that snap wide open and stare hungrily at the sonar ring origin—like a dog chasing a frisbee. Tentacles flutter excitedly when alerted. |
| **Snoozing Sleeper Fish** (`sleeper`) | Angular fish polygon with a dash eye | **Grumpy Pajama-Fish** floating sideways with droopy closed eyelids and tiny rising `"z"` / bubble snores. When hit by sonar, eyes spring huge and bloodshot-wide, fins flare angrily during the `0.44s` quiver, then it zips forward in a comic torpedo dash. |
| **Screeching Coral** (`coral`) | 4 glowing sticks with dot tips | **Drama-Queen Trumpet Coral** with pursed lips and dramatic eyebrows. When pinged, it inhales dramatically (puffing up during `0.22s` telegraph) and lets out a loud cartoon horn-blast ring—then looks sheepish while on cooldown. |

---

## 3. Core Gameplay Loop

The primary loop preserves what already makes AMPHIBER-GO uniquely fun—**sonar is simultaneously your flashlight, your compass, and your biggest risk**—while wrapping it in clear short-term thrills and meaningful long-term evolution.

### 3.1 Primary Loop Diagram

```text
  ┌─────────────────────────────────────────────────────────────────────┐
  │                    PRE-DIVE: AMPHI'S REEF NOOK                      │
  │   Select Form (when unlocked) · Quick-check Research/Milestones     │
  └──────────────────────────────────┬──────────────────────────────────┘
                                     │ 1-Tap "Dive!"
                                     ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │                       IN-DIVE CORE LOOP (2–5 min)                   │
  │                                                                     │
  │   [1. Glide & Explore] ──► [2. Sonar vs. Stealth Choice]            │
  │          ▲                           │                              │
  │          │                 ┌─────────┴──────────┐                   │
  │          │                 ▼                    ▼                   │
  │          │          (Emit Echo)          (Stay Silent)              │
  │          │     Reveal walls, currents,   Build Stealth Streak       │
  │          │     plankton & hazards —      (×2..×5 Plankton) &        │
  │          │     BUT wake/attract them!    keep creatures asleep      │
  │          │                 └─────────┬──────────┘                   │
  │          │                           ▼                              │
  │          │             [3. Read Telegraphs & React]                 │
  │          │        Dodge, ride currents, or trigger Form Ability     │
  │          │                           │                              │
  │          │                           ▼                              │
  │          │       [4. Collect Plankton & Hit 500m Biome Gates]       │
  │          └───── Refill energy, earn Biolight/Specimens, enter       │
  │                 new biome with distinct rules & hazards             │
  └──────────────────────────────────┬──────────────────────────────────┘
                                     │ Out of Hearts (Humorous Bonk Out)
                                     ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │                 RETURN & PROGRESSION MOMENT (15–30s)                │
  │  Depth & Biome Summary · Bank Plankton · Advance Evolution/Log      │
  │  ──► Unlock/Refit at Research & Evolution Lab ──► Next Dive!        │
  └─────────────────────────────────────────────────────────────────────┘
```

### 3.2 Loop Breakdown

- **What the player does repeatedly (Second-to-Second)**:
  1. Steers Amphi smoothly through winding underwater corridors and lateral currents.
  2. Decides *when* and *how hard* to ping: a quick tap to peek ahead, a charged hold to map a wide stretch, or total silence to slip past sleepers and chain stealth plankton.
  3. Reads visual + audio hazard telegraphs and reacts via positioning or (once evolved) a single-button Form Active Ability.
  4. Scoops up glowing plankton clusters to sustain echo energy and grow the persistent bank.
- **What makes each dive feel distinct**:
  - Seeded procedural layouts combine corridor curvature, current bands, and sound-reactive chains (e.g., accidentally triggering Screeching Coral that wakes two Sleepers!).
  - Reaching a new `500m` biome shifts color palette, ambient soundscape, hazard mix, and (in Phase 0.6+) environmental mechanics.
  - Choosing a different Evolutionary Form alters how you solve the exact same hazards (mapping early vs. shoving threats vs. zipping through tight gaps).
- **Short-term rewards (In-Run Dopamine)**:
  - Immediate visual payoff of a sonar wave painting dark coral walls and hidden plankton in glowing cartoon hues.
  - Escalating pentatonic chimes and golden floating `+30 / +45 / +75 STEALTH ×5` popups.
  - Expressive Amphi reactions (smug stealth grin, startled dodge, celebratory spin on crossing a `500m` biome boundary).
- **Long-term goals (Why Players Return)**:
  - Unlocking and mastering the distinct Evolutionary Forms.
  - Pushing deeper to discover new biomes and fill out the illustrated Ocean Log (biomes + goofy creature entries).
  - Improving personal Best Depth / Best Score and completing Research Station bio-adaptations.
- **How difficulty & variety increase**:
  - *Depth `0–250m`*: Wide corridor, gentle scroll speed, single hazard encounters, abundant plankton.
  - *Depth `250–500m`*: Currents enter, first simple hazard combinations (e.g., current + jellyfish).
  - *Depth `500m+`*: Each biome introduces a signature environmental rule and shifts creature behaviors before ramping raw speed/density—prioritizing **behavioral variety over bullet-hell clutter**.
- **How new mechanics enter without overwhelming players**:
  - **One new concept per milestone**: Movement & Tap Sonar (Dive 1) → Charged Sonar & Stealth Streak (natural discovery in Dive 1–2) → Research Station (after Dive 1) → First Evolution & Active Ability (after first depth/specimen milestone, ~Dive 2–3) → Deeper Biome Rules (`500m+`).

---

## 4. Character Evolution System

Evolution is the signature identity pillar of AMPHIBER-GO: Amphi visibly transforms, gains a new silhouette and personality quirk, and unlocks a distinct way to play with sound and movement.

### 4.1 Design Principles

1. **Small, Memorable Initial Roster**: Start with **1 Starter Form + 3 Core Evolutions** (plus 1 clearly reserved future expansion slot). No bloated 20-form matrix.
2. **One Active + One Passive per Form**: Simple to understand in 3 seconds; every active uses a single dedicated button (`Shift` / mobile thumb button) with a clear visual cooldown ring.
3. **Horizontal Specialization (Meaningful Trade-Offs)**: Every form has a real strength *and* a gentle trade-off so no single form strictly obsoletes the others—including the starter Larva.
4. **No Biome Hard-Locks**: Every biome and corridor must remain 100% navigable by every form (including base Larva). Forms create *different solutions*, never mandatory keys.

### 4.2 Initial Evolutionary Roster

| Form | Role & Visual Personality | Active Ability (1 Button) | Passive Trait | Gameplay Advantage & Trade-Off |
|---|---|---|---|---|
| **0. Amphi Larva** *(Starter)* | Chubby cyan sea-critter with oversized curious eyes, fluttering gill-frills, and bobbing tail. | *None in Dive 1* (pure Tap/Charged Sonar keeps onboarding effortless). Once Evolution unlocks, gains **Quiet Squeak** (tiny ultra-low-cost micro-ping that reveals close walls without waking Sleepers). | **Adaptive Balance**: Lowest base sonar energy cost (`-15%`) and clean, forgiving handling. | **Advantage**: Best pure stealth-echo economy & baseline control. **Trade-Off**: No burst movement or defensive shove. Remains relevant for Classic/Stealth purists! |
| **1. Resonator** *(Echo-Bulb / Resonador)* | Wide lantern-cheeked body, antenna-like ear fins that perk up, big eyes that briefly drift apart when listening. | **Harmonic Double-Ping** *(Cooldown ~7s)*: Fires a wide scouting wave followed `0.45s` later by a soft inner harmonic ring that highlights plankton/currents *without* further agitating hazards. | **Echo Memory**: Revealed walls, currents, and hazards linger `+35%` longer before fading. | **Advantage**: Unmatched route planning & low-blindness safety. **Trade-Off**: Slightly larger visual/collision footprint (`+1.5px`) and gentler lateral top acceleration. |
| **2. Shellback** *(Bubble-Shell / Caparazón)* | Plump spotted coral-shell critter with determined thick eyebrows and a proud `"I got this!"` grin. | **Bubble Boing** *(Cooldown ~8s)*: Inflates a bouncy gel ring that shoves nearby Jellyfish/Sleepers backward and cancels an incoming Coral wave on contact. | **Cushion Gel**: Absorbs the first hit in each `500m` biome zone with a comic rubber bounce (no life lost) and slightly reduces knockback. | **Advantage**: Forgiving survival and active crowd control. **Trade-Off**: Heavier inertia (slower turn response) and `-15%` base sonar radius. |
| **3. Eel-Zip** *(Noodle-Spark / Anguilín)* | Stretchy ribbon-like eel body with widely spaced hyperactive eyes and a sparkling bubble tail. | **Zip Dash** *(Cooldown ~5.5s)*: Short, snappy directional dash (`0.22s`) that cuts straight across lateral currents and slips through tight openings with brief graze forgiveness. | **Slipstream Magnet**: Faster acceleration and a subtle `+28px` plankton attraction radius. | **Advantage**: High speed, thrilling current-cutting, effortless plankton farming. **Trade-Off**: Max armor cap reduced by 1 heart (cannot stack full tank HP) and `-15%` sonar reveal duration. |
| *(Future Slot — Phase 0.7+)* **4. Mimic** *(Mimético)* | Translucent jelly-trickster with mismatched eyes and a goofy wobble shadow. | **Echo Decoy**: Drops a fake singing bubble that lures Jellyfish/Sleepers away from Amphi. | **Sneaky Silence**: Stealth streak builds faster (`2.4s` window) and survives one tap-ping per streak. | *Explicitly deferred until the initial 3 forms are playtested and balanced.* |

### 4.3 Evolution Unlock, Switching & Biome Synergy Rules

- **How Forms Unlock (Recommended — Milestone + Plankton)**:
  - **First Evolution Unlock (Early Hook)**: Reaching **`250m` depth** (typically Dive 2–4) awards Amphi's first **Evolution Sample**, unlocking the Evolution Lab and letting the player pick their first branch for a modest Plankton cost (`60 pts`).
  - **Remaining 2 Branches**: Unlocked via accessible exploration milestones (e.g., reaching `500m` Kelp Forest for Branch 2; collecting `40` cumulative plankton or reaching `1000m` Rift for Branch 3) + Plankton activation. Zero paywalls, zero RNG gacha.
- **How Forms Interact with Biomes (Soft Synergies)**:
  - *Turquoise Reef*: All forms feel great; Larva teaches fundamentals cleanly.
  - *Kelp Forest*: **Eel-Zip** slices through strong lateral currents; **Resonator** reads sleeper positions early through swaying kelp.
  - *Volcanic Rift*: **Shellback** shrugs off stray bursts and cancels coral chains; **Eel-Zip** dashes past thermal vent cycles.
  - *Violet Abyss*: **Resonator** counters deep darkness & echo illusions; **Larva / Stealth** shines by slipping past dense sleepers.
- **Gradual Ability Introduction**:
  - Active Ability UI button is **completely hidden** while playing Base Larva on Dive 1.
  - The moment a player equips their first evolved form, a clean 1-button ability icon appears in the bottom-right corner with a 1-second animated cue on first dive.

### 4.4 Open Structural Alternatives (For Explicit Approval)

Because existing code does not enforce a single evolution model, three viable options are presented:

| Option | Model Description | Pros | Cons | Recommendation |
|---|---|---|---|---|
| **Option A: Permanent Unlock + Pre-Dive Loadout** | Forms unlock permanently via milestones/plankton; player chooses which form to dive with in the Evolution screen before each run. | Clear identity & attachment; simple HUD; easy to balance & compare runs; supports form-specific cosmetics. | Form stays fixed for the whole dive (unless paired with small mutators). | **Recommended for Phase 0.5 MVP** |
| **Option B: In-Run Branching Only** | Every dive starts as Base Larva and evolves mid-run at `500m` DNA gates, resetting each run. | High roguelite run variety; keeps Larva guaranteed at `0–500m`. | Players spend early minutes without their favorite form; weaker pre-dive attachment. | Viable alternative if pure roguelite is preferred |
| **Option C: Hybrid (Pre-Dive Form + Optional 500m DNA Perks)** | Pick permanent unlocked Form before diving (Option A), AND optionally pick 1 of 3 lightweight temporary run mutators at `500m` biome gates (Phase 0.7). | Best of both worlds: instant form identity + exciting mid-run build variety. | Higher scope if built all at once. | **Recommended Long-Term Target** (Option A in Phase 0.5 → add DNA perks in Phase 0.7) |

---

## 5. Biome and World Roadmap

### 5.1 Review of Current Biome Implementation (`src/game/core/biomes.ts`)

Today, all 4 biomes are defined as data objects in `BIOMES` transitioning every `500m`:
- **What changes today**: 6 interpolated RGB colors (`bgTop`, `bgBottom`, `wallColor`, `accentColor`, `hazardColor`, `currentColor`), Web Audio drone pitch/filter, hazard spawn weights (`selectHazardType`), and decorative kelp strokes on `biomeIdx === 1`.
- **Current limitation**: After `2000m`, `getBiomeIndex` wraps via `idx % BIOMES.length`, repeating Turquoise Reef visually without distinct mechanical rules. All 4 biomes currently play almost identically apart from faster scroll speed and narrower walls.

### 5.2 Proposed Phased Biome Roadmap

Rather than creating 10 shallow color swaps, the roadmap prioritizes **deepening the 4 existing biomes first** so every `500m` transition feels like entering a genuinely new cartoon underwater world, followed by **2 signature expansion biomes** (`2000m–3000m`) and an **Endless Deep Current Remix** (`3000m+`).

| Phase | Depth Band | Biome | Visual Palette & Atmosphere | Signature Environmental Mechanic | Creatures / Hazards | Reason to Explore |
|---|---|---|---|---|---|---|
| **Tier 1 (Rework Existing 4)** | `0–500m` | **1. Turquoise Reef** | Bright turquoise-to-deep-teal gradient, rounded coral arches, drifting sunbeams & playful bubble streams. | **Learning Reef**: Wide organic walls, gentle bubble lift pockets, forgiving currents past `130m`. | Curious Jellyfish (primary), Screeching Coral, sparse Snoozing Sleepers. | Safe mastery zone, stealth streak farming, early Evolution Sample milestone (`250m`). |
| **Tier 1 (Rework Existing 4)** | `500–1000m` | **2. Emerald Kelp Forest** | Warm emerald & chartreuse glow, layered swaying kelp ribbons, dappled underwater shadows. | **Swaying Kelp Curtains**: Soft frond curtains gently obscure sightlines until pinged or brushed aside; stronger lateral current bands. | Snoozing Sleepers (primary), Curious Jellyfish, *(new in Phase 0.6)* **Puffer Guard** (inflates rhythmically to block a lane). | First major traversal shift; rewards timing, Eel-Zip agility, or Resonator scouting. |
| **Tier 1 (Rework Existing 4)** | `1000–1500m` | **3. Volcanic Thermal Rift** | Deep charcoal basalt, glowing tangerine/coral-red fissures, rising ember bubbles & warm shimmer. | **Thermal Steam Vents**: Wall/floor vents telegraph with bubbling glow, then fire brief vertical/angled steam columns that push or bonk careless swimmers. | Screeching Coral (primary), Sleepers, *(new in Phase 0.6)* **Drum Urchin** (shrinks in silence, puffs spiky when hit by sonar). | High-tension acoustic puzzle zone where *silence* literally shrinks hazards. |
| **Tier 1 (Rework Existing 4)** | `1500–2000m` | **4. Violet Twilight Abyss** | Rich indigo-violet theatrical dark, huge distant cartoon leviathan silhouettes blinking in the parallax backdrop, bioluminescent spores. | **Echo Mirage**: Deeper darkness (reduced passive proximity glow) + occasional acoustic mirage glints that only a Charged Ping or sharp eyes clarify. | Aggressive Jellyfish, Sleepers, *(new in Phase 0.6)* **Decoy Squid** (winks and drops fake plankton glints/pings). | Climax of the 4-biome core dive; rich Plankton & Specimen rewards. |
| **Tier 2 (Expansion)** | `2000–2500m` | **5. Crystal Echo Cavern** | Pastel-cyan & rose-quartz faceted cartoon prisms, musical crystalline chime ambience. | **Acoustic Reflection**: Polished crystal wall segments **bounce sonar waves** inward, revealing hidden alcoves and bonus plankton caches around corners. | Resonant Crystal Shards, Jellyfish, Screeching Coral. | Turns sonar geometry into a playful puzzle; huge score opportunities. |
| **Tier 2 (Expansion)** | `2500–3000m` | **6. Sunken Cartoon Ruins** | Weathered seafoam stone, goofy fish-faced statues, broken glowing lanterns, ancient archways. | **Sonic Gates**: Ancient shell-doors briefly open when struck by a sonar ping, revealing shortcuts or treasure pockets. | **Padlock Crab** (side-steps guarding narrow ruins), Sleepers, Coral. | High-skill adventure climax with distinct visual storytelling. |
| **Tier 2 (Endgame)** | `3000m+` | **Endless Deep Remix** | Cycles through biomes with an intensified "Abyssal Current" atmospheric tint & badge. | Combines biome rules at elevated speed/hazard pairings rather than plain color repetition. | All unlocked biome creatures with crisp, fair spacing rules. | Infinite leaderboard/personal-best chasing for veteran players. |

### 5.3 Procedural Fairness Guarantees

- Every procedural corridor slice must maintain a guaranteed minimum navigable clearance (`>= 3.2× player hitbox`) even when environmental obstacles (Puffer Guards, Steam Vents, Kelp Curtains) are present.
- Never co-spawn two mutually exclusive hazards in the same slice (e.g., an active steam vent blocking the sole exit from an awakened Sleeper dash).
- Every environmental mechanic must telegraph visually (animation + shape change, never color-only) at least `0.35s–0.6s` before becoming hazardous.

---

## 6. First-Session Experience

Players of all ages should understand AMPHIBER-GO within **45 seconds of tapping Play**—through reactive animations, visual affordances, and Amphi's goofy face—without reading a single modal tutorial.

### 6.1 Step-by-Step First-Session Choreography (Dive 1 → Dive 2)

| Beat | Timing | What Happens on Screen | What the Player Learns Naturally |
|---|---|---|---|
| **1. Opening Screen** | `0s` | Amphi floats playfully in sunlit-to-deep turquoise water, blinking and glancing toward the pointer/tap. Only the Title Emblem, Mute toggle, and **one big primary CTA ("Dive!")** appear on Dive 0 (Research Station & Evolution buttons stay hidden until earned). | Instant charm, zero friction, 1-tap start. |
| **2. Starting Dive 1** | `0–3s` | Seamless camera descent from the title water straight into the wide Turquoise Reef opening (`gapWidth` boosted `< 160m`). A soft welcoming echo ring ripples outward automatically, painting the reef walls. | "I'm diving downward and glowing rings reveal the cave!" |
| **3. First Movement** | `3–10s` | A gentle curving trail of 3 golden Plankton motes drifts directly ahead. A subtle translucent finger/key motion cue fades away the instant the player steers. Amphi stretches elastically, turns toward motion, and smiles brightly as motes pop with ascending musical chimes. | "Dragging / WASD moves me smoothly, and golden plankton is good!" |
| **4. First Sonar Interaction** | `10–18s` | The initial reveal fades and darkness thickens slightly around a gentle tunnel bend. A soft pulsing ripple icon appears briefly next to Amphi (`Tap / Space`). When the player taps, Amphi puffs cheeks and fires an echo ring illuminating the safe bend + a glowing chevron beacon. | "Tapping emits sonar so I can see the path ahead." |
| **5. First Reward & Stealth Hint** | `18–26s` | A cluster of plankton sits in a safely visible stretch. Collecting it refills the bottom Echo Arc visibly. If the player glides silently (`> 3.2s`) into the next cluster, Amphi flashes a cheeky stealth grin and golden `+30 STEALTH ×2` pops with a higher chime. | "Plankton fuels my sonar—and sneaking quietly pays extra!" |
| **6. First Meaningful Challenge** | `26–45s` | First solo **Curious Jellyfish** appears ahead in a wide corridor. When the player's sonar hits it, the Jellyfish's huge eyes snap open toward the ping origin with a clear telegraph ring before lazily pulsing toward that spot—leaving ample room to swim around. | "Whoa—my sonar reveals dangers AND gets their attention!" |
| **7. First Return / Progression Moment** | End of Dive 1 (~`45–90s`) | After losing 3 hearts (with comic dizzy eyes on each bonk, never frustrating instant-death chains), Game Over shows Amphi rubbing its head, Depth Reached, Plankton banked, and a celebratory unlock toast: **Research Station Unlocked!** (with enough Plankton from Dive 1—or a small Dive-1 welcome bonus—to afford the first `40–45 pt` upgrade right away, OR a clear progress bar toward the `250m` First Evolution). | "Even a short dive moved me forward—I earned something real!" |
| **8. Motivation for Dive 2** | Post-Dive 1 | One-tap **"Dive Again"** sits front and center alongside the glowing **"Research Station · Upgrade Ready"** button and a single clear goal indicator (e.g., *"Reach 250m to unlock your first Evolution!"*). | Immediate curiosity + tangible short-term goal drives instant replay. |

### 6.2 Progressive Disclosure Matrix (Preventing Information Overload)

| Element | Dive 0 / First Launch | During Dive 1 | After Dive 1 | After First Evolution (`250m`+) | After First Biome Discovery (`500m`+) |
|---|---|---|---|---|---|
| Play / Dive CTA + Mute | **Visible** | — | **Visible** | **Visible** | **Visible** |
| Depth, Lives, Echo Arc | — | **Visible** | — | **Visible** | **Visible** |
| Charged Sonar Visual Cue | Hidden | Auto-discovered on hold (gentle hint only in Dive 2 if never tried) | Optional tip on Game Over | Subtle ring | Subtle ring |
| Research Station Button | **Hidden** (reduces launch clutter) | Hidden | **Revealed** ("Upgrade Ready" glow) | **Visible** | **Visible** |
| Evolution Lab & Form Selector | **Hidden** | Hidden | Teased as next milestone (`250m`) | **Unlocked & Visible** | **Visible** |
| Active Form Ability Button (HUD) | Hidden | **Hidden** | Hidden (for Larva) | **Visible when Evolved Form equipped** | **Visible** |
| Ocean Log / Biome & Creature Guide | **Hidden** | Hidden | Hidden | Optional icon | **Unlocked & Visible** |
| Secondary Modes / Future Cosmetics | **Hidden** | Hidden | Hidden | Hidden | Revealed only in Phase 0.8+ |

---

## 7. Progression and Reward Philosophy

### 7.1 Connecting the Progression Layers

```text
  [Skillful Seconds]        [Single Dive (2–5 min)]       [Multi-Session Meta]
  Stealth ×2..×5 chimes  ─► Plankton Bank + Depth     ─►  1. Research Station (capped
  Clean dodges              Biome discovery (500m)           bio-adaptations)
  Energy management         Evolution milestones          2. Character Evolution Forms
                                                          3. Ocean Log completion
                                                          4. Personal Best & Mastery
                                                          5. Future Cosmetics/Habitat
```

### 7.2 Anti-Grind Economy Design

- **Primary Earned Currency — Plankton Points (or *Biolight / Bioluz* if renamed)**:
  - Earned organically every dive from plankton pickups and stealth streaks.
  - Tuned so a typical 1–2 minute early dive yields `45–90 pts`—meaning the player can afford their **first Research Station upgrade after Dive 1**, avoiding dead early sessions.
- **Milestone Progression — Evolution Samples / Depth Gates (Not a Grindy Second Shop Currency)**:
  - Evolution forms unlock through **playing and exploring** (e.g., reaching `250m`, discovering Kelp Forest at `500m`, collecting cumulative plankton), never through repetitive currency farming or lootboxes.
- **Preventing Pure Number-Inflation Upgrades**:
  - The current 3 Research Station upgrades (`sonar`, `regen`, `armor`) work well as early-game empowerment, **but** unchecked stat scaling (especially up to 6 lives via `Hull Armor`) risks flattening late-game tension.
  - **Recommended Evolution of Research Station**:
    - Keep the 3 existing upgrades with **clear, balanced ceilings** (evaluating whether `Hull Armor` should cap at `+2` lives = `5` total rather than `6`, or convert Lv 3 into a mechanical perk like faster invulnerability recovery).
    - Add **Form Mastery Refinements** (Phase 0.5+) and **optional mid-run DNA Mutators** (Phase 0.7+) that offer *choices* (e.g., wider ping vs. quieter ping, bigger plankton magnet vs. faster dash cooldown) rather than endless `+5%` stat bars.

### 7.3 Future Monetization & Live-Ops Hooks (Design-Only — Zero Implementation Now)

Nothing related to ads, IAP, premium currencies, or battle passes will be implemented in Phase 0.4–0.6. However, defining ethical boundaries now ensures the architecture never paints the game into a pay-to-win corner:

1. **Free-Player Guarantee**: 100% of playable Evolutionary Forms, Biomes, Abilities, Research upgrades, and core Game Modes remain permanently earnable through gameplay alone.
2. **Cosmetic-Only Monetization Surface (Future Phase 0.8+)**:
   - Character palettes, goofy eye styles, hats/accessories (tiny snorkel, coral crown, kelp bow), custom sonar ring visuals, and Reef Nook habitat decorations.
   - Optional Season Track with a generous free lane and cosmetic-only premium lane (no power stats, no competitive leaderboard advantages).
3. **Voluntary-Only Ads (If Ever Added for Mobile)**:
   - Strictly opt-in post-dive bonus (e.g., "+25% Plankton Bank" on Game Over, daily cap) or optional cosmetic chest.
   - **Never** forced interstitials, **never** mid-dive interruptions, **never** paid revives on competitive/seeded runs.
4. **Clean Technical Isolation**: When/if needed later, platform billing and ad adapters belong exclusively in a future `src/platform/monetization/` adapter layer—never inside `src/game/core/` or `GameEngine`.

---

## 8. UI and Visual Experience Direction

### 8.1 Evaluation of Current React UI (`src/ui/`)

- **Keep**: `GameHostShell` isolated `<GameCanvasSurface />` + `<GameUiOverlay />` split; throttled `HudSnapshot` (`<= 10 Hz`); zero `backdrop-filter` blur for mobile GPU efficiency; accessible `<dialog>` semantics and keyboard shortcuts; responsive `env(safe-area-inset-*)` mobile spacing.
- **Transform Visually (in Phase 0.4C+)**: Shift from thin dark-cyan sci-fi panels to a **tactile cartoon underwater UI**—chunky rounded corners, soft deep-ocean card frames with subtle coral/bubble highlights, playful rounded display typography paired with crisp tabular numbers for depth/score, and expressive illustrated icons.

### 8.2 Proposed Interface Structure (All 7 Core Surfaces)

| Screen / Surface | Primary Purpose | Essential Information & Hierarchy | Cartoon Underwater Direction |
|---|---|---|---|
| **1. Main Menu ("Amphi's Reef Nook")** | Immediate joy & 1-tap entry into a dive | **Hero**: Live animated Amphi swimming on canvas (reacts to pointer/tap). **Primary CTA**: Bold rounded `"Dive!"` button. **Secondary (Progressive)**: Form badge, Research Station, Ocean Log (revealed as unlocked). **Top**: Best Depth + Plankton Bank + Mute. | Feels like peering into Amphi's cozy glowing reef corner rather than a dark settings overlay. |
| **2. Gameplay HUD** | Unobstructed awareness during action | **Top-Left**: Large crisp Depth (`m`) + short Biome name + subtle Stealth badge (only when `×2+`). **Top-Right**: Expressive Bubble-Heart vitality icons + compact Pause/Mute buttons. **Bottom-Center**: Smooth curved Echo Energy gauge. **Bottom-Right (Evolved only)**: Single circular Form Ability button with radial cooldown. | Zero currencies, zero shop badges, zero mission trackers during active play. Keep center 75% of screen completely open. |
| **3. Pause Screen** | Safe breathing room without visual shock | Current Biome + Depth + playful 1-line cartoon quip (e.g., *"Hold on—counting bubbles..."*). Actions: **Resume** (primary), **Restart**, **Main Menu**, Audio toggle. | Clean rounded bubble-card over dimmed paused canvas; preserves exact freeze state. |
| **4. Game-Over Screen** | Rewarding closure & instant replay urge | Amphi cartoon reaction portrait + Depth Hero (with celebratory badge on New Best) + compact 3-stat strip (Best / Score / Plankton) + **single Next Milestone progress bar** (e.g., next Evolution or affordable upgrade). Actions: **Dive Again** (primary, also tap-outside/Space), **Research / Evolution** (if ready), **Main Menu**. | Turns every wipeout into a funny beat + visible forward momentum instead of a somber `"Lost to the Deep"` screen. |
| **5. Evolution Lab** *(New in Phase 0.5)* | Compare, unlock & equip Evolutionary Forms | Animated preview of selected form, personality blurb (1 sentence), Active & Passive icons with 1-line descriptions, simple 3-bar visual profile (Sonar / Speed / Cushion), Unlock/Equip CTA + quick `"Try in Dive"` button. | Visual-first cards—no encyclopedia walls of text. Clearly distinguishes equipped, unlocked, and next-to-unlock forms. |
| **6. Biome Discovery & Ocean Log** *(New in Phase 0.6)* | Celebrate curiosity & world progression | **In-Dive**: Lightweight non-blocking `BiomeToast` with illustrated biome emblem on `500m` entry. **Menu Log**: Two clean tabs (*Biomes* & *Creatures*) showing silhouette-to-color discovery cards with 1-line behavior tips and goofy field notes. | Rewards encountering each biome/creature for the first time with a collectible storybook sticker feel. |
| **7. Research Station** | Spend Plankton on permanent bio-adaptations | Clear Plankton Bank header + compact list of capped bio-adaptations with visual pip bars, clear before→after effect previews, and immediate `"Dive Now"` footer button. | Restyle from cold sci-fi lab to a cheerful underwater tide-pool workshop; optionally unify as a sibling tab beside Evolution Lab (`Lab: Evolution | Upgrades`) to minimize menu fragmentation. |

### 8.3 UI Complexity Scaling Rule

- **First Launch**: 1 primary button + 1 mute button.
- **After Dive 1**: 1 primary button + 1 secondary button (Research Station) + Best Depth/Bank summary.
- **Mid-Game (All Core Systems Unlocked)**: 1 primary CTA + at most **3 compact bottom-dock destinations** (`Evolution`, `Research`, `Ocean Log`) + top bar capped at **2 numeric counters** (Best Depth & Plankton Bank). Never introduce nested sub-menus more than 1 layer deep.

---

## 9. Technical Feasibility and Architecture Mapping

Every proposed major feature maps directly onto the Phase 0.3C modular architecture without introducing unnecessary frameworks, heavy dependencies, or 60 FPS React overhead.

### 9.1 Feature-to-Architecture Feasibility Matrix

| Proposed Feature | Existing Supporting Module(s) | Extend Existing vs. New Module | Save Schema Impact | Assets / Audio / UI Needed | Complexity & Risk |
|---|---|---|---|---|---|
| **Cartoon Amphi Rig & Expression State Machine** | `src/game/core/player.ts`, `src/game/runtime/gameEngine.ts`, `src/render/canvasRenderer.ts` | **Extend** `PlayerState` with `expression`, `expressionTimer`, `lookTargetX/Y`; **New helper module** `src/render/characterArt.ts` (keeps `canvasRenderer.ts` clean & modular) | None | Procedural Canvas 2D cartoon vector layers (thick outlines, eyes, pupils, brows, fins); optional cartoon foley in `soundEngine.ts` | **Low-Medium** · Low risk; stays 60 FPS with zero per-frame allocations |
| **Expressive Rework of Existing 3 Hazards** | `src/render/canvasRenderer.ts`, `src/game/core/worldGen.ts` | **New helper module** `src/render/hazardArt.ts` consumed by `CanvasRenderer` | None | Cartoon eyes, snore bubbles, trumpet coral puff animation; playful foley variants in `soundEngine.ts` | **Low** · Low risk; purely visual/audio elevation on existing collision boxes |
| **First-Session Interactive Onboarding** | `src/game/runtime/gameEngine.ts` (`tutorialTimer`, `appendOpeningPlankton`), `src/game/core/difficulty.ts`, `src/ui/screens/GameplayHud.tsx` | **New pure module** `src/game/core/onboarding.ts` tracking gesture milestones (`moved`, `pinged`, `collected`, `charged`) + progressive UI flags in `HudSnapshot` | **Yes (v3)**: `onboarding: { completedFirstDive, seenStation, seenEvolution }` | Lightweight diegetic canvas/HUD gesture cues; progressive visibility props in `TitleScreen` & `GameplayHud` | **Medium** · Medium risk (must remain skippable and never block `?autostart=1` tests) |
| **Character Evolution System (Larva + 3 Forms + Active Ability)** | `src/game/core/types.ts`, `src/game/core/sonar.ts`, `src/game/core/player.ts`, `src/game/input/inputController.ts`, `src/game/runtime/gameEngine.ts`, `src/game/runtime/contracts.ts` (`AbilityId` already prepared!) | **New pure module** `src/game/core/forms.ts` (form catalog, modifiers, active cooldowns, unlock rules); **Extend** `InputController` (`KeyShift` / `triggerFormAbility()`), `GameEngine`, `HudSnapshot`, `CanvasRenderer` | **Yes (v3)**: `evolution: { equippedForm, unlockedForms, specimens }` | Form silhouettes & ability VFX in `characterArt.ts` / `pools.ts`; 3 ability audio signatures in `soundEngine.ts`; **New React screen** `EvolutionModal.tsx` + HUD ability button | **Medium-High** · Medium risk (balance across forms & mobile button ergonomics) |
| **Biome Mechanics & 2–3 New Hazards (Phase 0.6)** | `src/game/core/biomes.ts`, `src/game/core/worldGen.ts`, `src/game/core/hazards.ts`, `src/game/runtime/gameEngine.ts` | **Extend** `biomes.ts` with mechanic descriptors; **Extend** `worldGen.ts` & `hazards.ts` with `puffer`, `urchin`, `decoy_squid`, `steam_vent`, `kelp_curtain`; **Extend** `hazardArt.ts` & `CanvasRenderer` | **Yes (v3)**: `discovery: { biomes: BiomeId[], hazards: HazardType[] }` | New creature & environmental renderers; biome-specific ambient audio layers; **New React screen** `OceanLogModal.tsx` | **High** · Medium-High risk (fairness validation in procedural generation; mitigated via seeded unit tests) |
| **Cartoon UI Restyle & Localization (`es` / `en`)** | `src/ui/screens/*`, `src/ui/components/*`, `src/index.css`, `src/game/runtime/contracts.ts` (`LocaleCode`) | **New module** `src/ui/i18n/strings.ts` + CSS design tokens in `src/index.css`; **Extend** React screens only | Optional (v3): `settings.locale` | Rounded cartoon typography, SVG badges, illustrated biome/form icons | **Medium** · Low risk; zero simulation impact |
| **Mid-Run DNA Mutations & Biomes 5–6 (Phase 0.7)** | `src/game/runtime/gameEngine.ts`, `src/game/core/worldGen.ts`, `src/game/core/biomes.ts` | **New pure module** `src/game/core/mutations.ts` + temporary pause-choice mode (`'mutation'` in `GameMode`) | Minimal (optional discovery log entries) | DNA bubble entity, 3-card React overlay, reflective crystal/sonic gate logic | **High** · Medium risk (pacing interruption must feel snappy < 3s) |

### 9.2 Save Schema v2 → v3 Migration Strategy

`src/platform/saveManager.ts` already provides `PROFILE_SCHEMA_VERSION = 2`, strict validation, `last_good` backup recovery, and future-schema write locks. When Phase 0.4C/0.5 requires new persistent fields:
- Bump `PROFILE_SCHEMA_VERSION` to `3` (`amphiber_profile_v3` or in-place versioned upgrade with v2 fallback reader—preserving v1 and v2 read-only backups).
- Keep all existing v2 fields (`progress`, `upgrades`, `settings.muted`) 100% lossless on migration.
- Add strictly validated optional/defaulted blocks:
  - `onboarding`: `{ firstDiveCompleted, stationVisited, evolutionUnlocked }`
  - `evolution`: `{ equippedForm, unlockedForms, specimens }`
  - `discovery`: `{ biomes, hazards }`
  - `settings.locale`: `'en' | 'es'`

### 9.3 Architectural Guardrails

- **No New Runtime Dependencies Needed**: React 19, Tailwind CSS v4, Lucide icons, Motion (`motion` is already installed in `package.json` for playful UI springs if desired), Canvas 2D, and Web Audio already cover 100% of planned phases.
- **Freeze `legacyDomAdapter.ts`**: Per Phase 0.3C containment, `legacyDomAdapter.ts` is strictly an opt-in backwards-compatibility shim for the Phase 0.3C 64-ID surface. All new UI screens (Evolution Lab, Ocean Log, Active Ability HUD button, Cartoon UI restyle) must be implemented exclusively in React (`uiMode: 'react'`).
- **Keep `src/game/core/` 100% Pure & Unit-Tested**: Every new rule (form modifiers, active cooldowns, unlock thresholds, new hazard reactions, biome clearance invariants) must live in pure TypeScript modules tested with `node:test` + `tsx`.

---

## 10. Proposed Development Roadmap

The roadmap is structured into small, shippable, verifiable milestones. Each phase delivers a playable, testable improvement without destabilizing the core loop.

### 10.1 Phase Dependency Overview

```text
  [Phase 0.4A: Design Foundation (THIS DOC)]
                      │ (User Approval Gate)
                      ▼
  [Phase 0.4B: Identity, Cartoon Character & Existing Hazard Art]
                      │
                      ▼
  [Phase 0.4C: First-Session Onboarding & Cartoon UI Restyle]
                      │
                      ▼
  [Phase 0.5: Character Evolution MVP (Larva + 3 Forms + Save v3)]
                      │
                      ▼
  [Phase 0.6: Biome Mechanics (Deepen 4 Biomes) + New Hazards + Ocean Log]
                      │
                      ▼
  [Phase 0.7: Run Mutators (500m DNA Bubbles) + Biomes 5–6 + Endless Remix]
                      │
                      ▼
  [Phase 0.8: Secondary Modes (Daily Seed / Expeditions) & Cosmetic Hooks]
```

### 10.2 Detailed Incremental Roadmap & Acceptance Criteria

#### Phase 0.4B — Cartoon Identity & Visual Vertical Slice *(Priority: P0)*
- **Scope**:
  - Apply approved branding/title/language decisions.
  - Replace the faceless teardrop with **Cartoon Amphi** (`src/render/characterArt.ts`): thick outline + glowing gel fill, fins/tail, asymmetric goofy eyes, gaze tracking, and all 7 contextual expression states.
  - Give the 3 existing hazards (`jellyfish`, `sleeper`, `coral`) expressive cartoon silhouettes, faces, and exaggerated telegraphs (`src/render/hazardArt.ts`).
  - Add subtle parallax depth silhouettes & cartoon bubble ambience to Biome 1 (Turquoise Reef) + light cartoon foley additions in `SoundEngine`.
- **Dependencies**: User approval on Title/Branding, Language, and Art Pipeline (Section 11).
- **Acceptance Criteria**:
  - Existing gameplay physics, sonar math, collisions, and all unit tests remain 100% intact.
  - Amphi visibly changes expression on glide, sonar charge, sonar release, stealth streak, damage bonk, and blind state at 60 FPS with zero per-frame allocations.
  - All 3 existing hazards remain instantaneously distinguishable in both dark and sonar-lit states on desktop (`1440×900`) and mobile (`390×844`).

#### Phase 0.4C — First-Session Experience & Cartoon UI Cohesion *(Priority: P0)*
- **Scope**:
  - Implement progressive disclosure onboarding (`src/game/core/onboarding.ts`) replacing the static `3.2s` text banner with interactive gesture cues (move → tap sonar → collect plankton → optional charge hint).
  - Restyle `TitleScreen` ("Amphi's Reef Nook"), `GameplayHud`, `PauseModal`, `GameOverModal`, `ResearchStationModal`, and `BiomeToast` into cohesive underwater cartoon styling.
  - Add Save Schema v3 migration (`SaveManager`) for onboarding flags while preserving 100% of v1/v2 saves.
  - Wire i18n string table if Spanish/bilingual localization is approved.
- **Dependencies**: Phase 0.4B.
- **Acceptance Criteria**:
  - A fresh player (`localStorage` cleared) sees a clean, uncluttered Title Screen, starts in 1 tap, and discovers movement, sonar, and plankton pickup within 45 seconds without reading a tutorial wall.
  - `?autostart=1` continues to enter gameplay cleanly without modal blockers.
  - Existing v1 and v2 save profiles migrate seamlessly with zero data loss.

#### Phase 0.5 — Character Evolution System MVP *(Priority: P0/P1)*
- **Scope**:
  - Implement pure `src/game/core/forms.ts` defining **Amphi Larva**, **Resonator**, **Shellback**, and **Eel-Zip** (active abilities, passives, trade-offs, unlock milestones).
  - Add single Active Ability input (`Shift` / HUD button) with cooldown state in `InputController`, `GameEngine`, and `HudSnapshot`.
  - Render distinct silhouettes, facial quirks, and ability VFX for all 4 forms in `characterArt.ts` and `pools.ts`.
  - Build `EvolutionModal.tsx` (animated preview, 1-line abilities, unlock/equip flow) and extend Save Schema v3 for `evolution` state.
  - Rebalance Research Station upgrades with sensible caps so forms remain the star of progression.
- **Dependencies**: Phase 0.4C.
- **Acceptance Criteria**:
  - All 4 forms have distinct visual silhouettes, distinct active/passive gameplay feel, and pass deterministic seeded simulation tests.
  - Base Larva and all 3 evolutions can clear `0–1500m+` without soft-locks; no form dominates all stats simultaneously.
  - Active Ability button only appears when an ability-bearing form is equipped and is comfortably reachable on `390×844` touch screens.

#### Phase 0.6 — Biome Mechanics, New Hazards & Ocean Log *(Priority: P1)*
- **Scope**:
  - Upgrade the 4 existing biomes with their signature mechanics: Reef bubble currents, Kelp swaying curtains, Rift rhythmic thermal steam vents, and Abyssal echo mirages.
  - Introduce 3 new expressive cartoon hazards phased into Biomes 2–4: **Puffer Guard** (Kelp), **Drum Urchin** (Rift), and **Decoy Squid** (Abyss).
  - Add Biome & Creature discovery tracking to Save v3 and build `OceanLogModal.tsx` (illustrated field guide).
- **Dependencies**: Phase 0.5.
- **Acceptance Criteria**:
  - Each of the 4 biomes exhibits at least one unique mechanical interaction and audio/visual signature beyond palette swaps.
  - Procedural generator unit tests prove minimum safe corridor clearance across 1,000+ deterministic seeds per biome.
  - Discovering a new biome or creature updates the Ocean Log persistently.

#### Phase 0.7 — Run Mutators & World Expansion *(Priority: P2)*
- **Scope**:
  - Optional mid-run **DNA Bubble** 3-choice temporary mutators at `500m` biome milestones (if Option C Hybrid is approved).
  - Add **Biome 5 (Crystal Echo Cavern — sonar wall reflections)** and **Biome 6 (Sunken Cartoon Ruins — sonic gates & Padlock Crab)**, plus **Endless Deep Remix** past `3000m`.
  - Add **Form 4 (Mimic)** as a stealth/decoy expansion form.
- **Dependencies**: Phase 0.6.
- **Acceptance Criteria**:
  - Mid-run mutation selection takes `< 3 seconds`, can be skipped, and never breaks pause/resume or audio state.
  - Sonar reflections in Crystal Cavern and Sonic Gates in Sunken Ruins function deterministically and at 60 FPS.

#### Phase 0.8 — Secondary Modes & Cosmetic Hooks *(Priority: P2)*
- **Scope**:
  - Leverage existing `createSeededRng` to add a **Daily Seeded Dive** mode.
  - Add optional **Calm Reef / Exploration** or short structured **Expeditions** (if desired).
  - Add cosmetic customization hooks (palettes, eye styles, sonar ring themes) earned via mastery milestones, leaving clean adapter seams for any future platform storefront.
- **Dependencies**: Phase 0.7.

### 10.3 Risk & Complexity Register

| Risk | Severity | Mitigation |
|---|---|---|
| **Visual clutter reduces sonar readability** | High | Maintain high luminance contrast between dark ocean background, bright outline-framed cartoon entities, and uncluttered center playfield. |
| **Over-scoping character art/animations** | High | Build a modular procedural cartoon rig (shared eye/expression + body-part primitives in `characterArt.ts`) before considering hand-drawn sprite sheets. |
| **Active ability adds mobile thumb clutter** | Medium | Single ability button only; hidden during Dive 1; positioned in bottom-right thumb zone away from the bottom-center Echo Arc. |
| **New biome hazards create unavoidable hits** | High | Enforce corridor clearance invariants in `worldGen.ts` and test 1,000+ fixed seeds via `node:test` before visual tuning. |
| **Save schema regressions wipe player progress** | High | Extend `SaveManager`'s existing backup/validation pipeline; write explicit v1→v3 and v2→v3 migration unit tests. |
| **Sonar feels punishing instead of fun** | Medium | Preserve generous telegraphs (`>= 0.3s`), clear gaze/ring cues on alerted enemies, and multiple counterplay options per hazard. |

---

## 11. Open Questions and Decisions Requiring Approval

Before starting **Phase 0.4B**, please confirm your preferred direction on the following decisions:

| # | Decision Topic | Options | Recommended Default |
|---|---|---|---|
| **D1** | **Official Display Title & Branding** | **A.** Keep **`AMPHIBER-GO`** everywhere (matches `metadata.json` & `TitleScreen.tsx`).<br>**B.** Adopt **`AMPHIBER: Echo del Abismo`** (from the Spanish GDD PDF).<br>**C.** Hybrid: **`AMPHIBER-GO`** with a localized subtitle (*Echoes of the Deep* / *Eco del Abismo*). | **A** (or **C** for marketing subtitle) — preserves `metadata.json` continuity and clean short branding. |
| **D2** | **Primary UI Language** | **A.** English-first (`en`) with optional Spanish (`es`) toggle.<br>**B.** Spanish-first (`es`, matching `DEFAULT_LOCALE = 'es'` in `contracts.ts` and the PDF GDD) with English (`en`) toggle.<br>**C.** English-only for now, defer localization until Phase 0.7. | **B** if Spanish-speaking audience is primary (already hinted in `contracts.ts`), otherwise **A** with bilingual dictionary in Phase 0.4C. |
| **D3** | **Art Pipeline for Cartoon Style** | **A.** **Procedural Canvas 2D Cartoon Rig** (thick strokes, layered vector shapes, dynamic pupils, squash-stretch — ultra-crisp at any DPR, zero asset-loading latency, easy form/palette swaps).<br>**B.** **Hybrid** (procedural Canvas 2D for animated gameplay characters/waves + illustrated raster/SVG assets for menus, badges, and Ocean Log cards). | **A** for Phase 0.4B gameplay entities, transitioning to **B** for Ocean Log / Menu embellishments in Phase 0.4C–0.6. |
| **D4** | **Evolution Switching Model** | **A.** Permanent unlocks, selectable pre-dive.<br>**B.** In-run branching at `500m` gates only.<br>**C.** Hybrid: permanent pre-dive Form (Phase 0.5) + optional temporary `500m` DNA perks (Phase 0.7). | **C (staged: A in Phase 0.5, DNA perks in Phase 0.7)**. |
| **D5** | **Research Station Upgrade Direction** | **A.** Keep current 3 stat upgrades (`Sonar Power`, `Energy Regen`, `Hull Armor`) with tightened caps alongside Evolution.<br>**B.** Refactor Research Station into form-linked lateral traits / bio-adaptations once Evolution arrives. | **A** for Phase 0.4C–0.5 (preserves existing progression smoothly), expanding with lateral form refinements in Phase 0.5+. |
| **D6** | **Biome Expansion Pacing** | **A.** Deepen the **4 existing biomes** first with unique mechanics & new hazards (Phase 0.6), then add Biomes 5–6 (Phase 0.7).<br>**B.** Jump directly to 6 biomes in one milestone. | **A** — higher quality, lower risk, faster playable validation. |
| **D7** | **Primary Currency Name** | **A.** Keep **`Plankton Points`** (`Plankton pts`).<br>**B.** Rename to **`Biolight` / `Bioluz`** (from the GDD PDF) while keeping plankton as the in-world collectible. | **A** for simplicity (directly matches what you collect on screen), or **B** if aligning with Spanish GDD terminology. |
| **D8** | **Legacy DOM Adapter (`legacyDomAdapter.ts`)** | **A.** Freeze at the Phase 0.3C surface; build all Phase 0.4B+ UI strictly in React (`uiMode: 'react'`).<br>**B.** Remove `legacyDomAdapter.ts` entirely once Phase 0.4C React UI ships. | **A** during Phase 0.4B–0.5 to avoid touching Phase 0.3C tests, then evaluate **B** later. |

---

*End of Phase 0.4A Design Foundation. No gameplay logic, visual assets, screens, save schemas, or dependencies were altered in this phase. Awaiting explicit approval before initiating Phase 0.4B.*
