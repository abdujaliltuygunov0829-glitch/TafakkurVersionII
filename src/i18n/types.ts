// =============================================================================
// src/i18n/types.ts — Strictly Typed Multilingual UI Contract
// Zero runtime dependencies; compile-time key parity across en, uz-Latn, uz-Cyrl.
// =============================================================================

import type {
  AchievementCode,
  AchievementRarity,
  ArgumentQualification,
  DebateRound,
  DebateStatus,
  Locale,
  ReadinessFlag,
  SkillBand,
  SkillDimension,
  TopicCategory,
  TopicDifficulty,
} from '../../shared/types/domain.js';

export type { Locale };
export { SUPPORTED_LOCALES } from '../../shared/types/domain.js';

// Publicly exposed UI locales. Uzbek Cyrillic (`uz-Cyrl`) stays fully supported
// in the backend, DB (`008_topic_translations.sql`), and i18n dictionaries so it
// can be re-enabled later with a single config change.
export const PUBLIC_LOCALES = ['en', 'uz-Latn'] as const;
export type PublicLocale = (typeof PUBLIC_LOCALES)[number];

export function isPublicLocale(value: unknown): value is PublicLocale {
  return value === 'en' || value === 'uz-Latn';
}

export function normalizePublicLocale(value: unknown): PublicLocale {
  if (value === 'uz-Latn' || value === 'uz-Cyrl') return 'uz-Latn';
  return 'en';
}

export interface SkillDimensionCopy {
  readonly label: string;
  readonly note: string;
  readonly strong: string;
  readonly growth: string;
}

export interface AchievementCopy {
  readonly name: string;
  readonly description: string;
}

export interface I18nDictionary {
  readonly app: {
    readonly entering: string;
    readonly sessionExpired: string;
    readonly languageLabel: string;
    readonly localeShort: Readonly<Record<Locale, string>>;
    readonly localeNames: Readonly<Record<Locale, string>>;
    readonly localeDescriptions: Readonly<Record<Locale, string>>;
  };
  readonly nav: {
    readonly home: string;
    readonly community: string;
    readonly debate: string;
    readonly journal: string;
    readonly profile: string;
    readonly mobileHome: string;
    readonly mobileCommunity: string;
    readonly mobileDebate: string;
    readonly mobileJournal: string;
    readonly mobileProfile: string;
    readonly menu: string;
    readonly close: string;
    readonly signOut: string;
    readonly openMenu: string;
    readonly collapseMenu: string;
    readonly openMenuHint: string;
    readonly collapseMenuHint: string;
    readonly demoMock: string;
    readonly replayIntroHint: string;
    readonly mainNavigation: string;
    readonly languageMenuLabel: string;
  };
  readonly stances: {
    readonly for: string;
    readonly against: string;
    readonly steelman: string;
    readonly arguingFor: string;
    readonly arguingAgainst: string;
  };
  readonly categories: Readonly<Record<TopicCategory, string>>;
  readonly difficulties: Readonly<Record<TopicDifficulty, string>>;
  readonly readiness: Readonly<Record<ReadinessFlag, string>>;
  readonly rounds: Readonly<Record<DebateRound, string>>;
  readonly skillDimensions: Readonly<Record<SkillDimension, SkillDimensionCopy>>;
  readonly skillBands: Readonly<Record<SkillBand, string>>;
  readonly qualifications: Readonly<Record<ArgumentQualification, string>>;
  readonly rarities: Readonly<Record<AchievementRarity, string>>;
  readonly achievements: Readonly<Record<AchievementCode, AchievementCopy>>;
  readonly auth: {
    readonly headline: string;
    readonly subtitle: string;
    readonly beginFirst: string;
    readonly signInHint: string;
    readonly enterMockStudio: string;
    readonly enterNoDbStudio: string;
    readonly mockModeBadge: string;
    readonly noDbModeBadge: string;
    readonly mockModeDesc: string;
    readonly enterLocalStudio: string;
    readonly tabMagic: string;
    readonly tabSignIn: string;
    readonly tabSignUp: string;
    readonly authMethodAria: string;
    readonly emailLabel: string;
    readonly emailPlaceholder: string;
    readonly passwordLabel: string;
    readonly passwordPlaceholderSignup: string;
    readonly passwordPlaceholderSignin: string;
    readonly working: string;
    readonly sendMagicLink: string;
    readonly signInCta: string;
    readonly createAccountCta: string;
    readonly orDivider: string;
    readonly continueGoogle: string;
    readonly magicLinkSent: string;
    readonly accountCreatedConfirm: string;
    readonly accountCreatedEntering: string;
    readonly footerPrivacy: string;
    readonly footerCycle: string;
  };
  readonly home: {
    readonly eyebrow: string;
    readonly weekProgress: (done: number, goal: number) => string;
    readonly rhythmSuffix: (weeks: number) => string;
    readonly retry: string;
    readonly headline: string;
    readonly subtitle: string;
    readonly completedSessions: (count: number) => string;
    readonly weeklyTarget: string;
    readonly rhythmLabel: (weeks: number) => string;
    readonly resumeActive: string;
    readonly hubAria: string;
    readonly loadError: string;
    readonly stageLabels: Readonly<Partial<Record<DebateStatus, string>>>;
    readonly routes: {
      readonly debate: { readonly eyebrow: string; readonly title: string; readonly description: string };
      readonly journal: { readonly eyebrow: string; readonly title: string; readonly description: string };
      readonly profile: { readonly eyebrow: string; readonly title: string; readonly description: string };
      readonly community: { readonly eyebrow: string; readonly title: string; readonly description: string };
    };
    readonly quoteText: string;
    readonly quoteAuthor: string;
    readonly quoteSource: string;
  };
  readonly debate: {
    readonly eyebrow: string;
    readonly propositionsCount: (count: number) => string;
    readonly retry: string;
    readonly loadingAria: string;
    readonly loadErrorTitle: string;
    readonly loadErrorFallback: string;
    readonly startErrorFallback: string;
    readonly todaysQuestion: string;
    readonly statusInProgress: string;
    readonly statusCompletedToday: string;
    readonly statusCompleted: string;
    readonly statusNotStarted: string;
    readonly openThinkingReport: string;
    readonly startAnotherSession: string;
    readonly starting: string;
    readonly preparingArena: string;
    readonly continueSession: string;
    readonly startDebate: string;
    readonly inProgressHeading: (count: number) => string;
    readonly allInJournal: string;
    readonly curatedProposition: string;
    readonly resume: string;
    readonly allPropositions: string;
    readonly chooseAnyQuestion: string;
    readonly searchPlaceholder: string;
    readonly searchAria: string;
    readonly clearSearchAria: string;
    readonly filterCategoryAria: string;
    readonly allCategories: string;
    readonly filterDifficultyAria: string;
    readonly anyDifficulty: string;
    readonly showingCount: (shown: number, total: number) => string;
    readonly noMatches: string;
    readonly resetFilters: string;
    readonly todaysPick: string;
    readonly continueBtn: string;
    readonly startBtn: string;
    readonly stageLabels: Readonly<Partial<Record<DebateStatus, string>>>;
  };
  readonly arena: {
    readonly sessionProgressAria: string;
    readonly leaveSessionAria: string;
    readonly leaveTitle: string;
    readonly leaveBody: string;
    readonly leaveStay: string;
    readonly leaveForNow: string;
    readonly leaveAbandon: string;
    readonly leavingAbandon: string;
    readonly loadingAria: string;
    readonly notFound: string;
    readonly returnHome: string;
    readonly todaysQuestion: string;
    readonly startByArguingPrefix: string;
    readonly step1: string;
    readonly step2: string;
    readonly step3: string;
    readonly introNote: string;
    readonly enteringRound1: string;
    readonly beginRound1: string;
    readonly pausedEyebrow: string;
    readonly pausedBody: string;
    readonly backToJournal: string;
    readonly resuming: string;
    readonly resumeDebate: string;
    readonly insufficientEyebrow: string;
    readonly insufficientTitle: string;
    readonly startFreshSession: string;
    readonly openJournal: string;
    readonly steelmanMission: string;
    readonly defending: string;
    readonly round1PointsSummary: (count: number) => string;
    readonly steelmanPrompt: string;
    readonly openingPrompt: string;
    readonly thinkingAria: string;
    readonly retryCoachReply: string;
    readonly safetyCeilingNotice: string;
    readonly roundCompleteNotice: Readonly<Record<DebateRound, string>>;
    readonly optionalAdvanceHint: string;
    readonly finishRound1Cta: string;
    readonly finishRound2Cta: string;
    readonly finishSteelmanCta: string;
    readonly advancing: string;
    readonly minOneArgumentHint: string;
    readonly startersDebate: readonly [string, string];
    readonly startersSteelman: readonly [string, string];
    readonly placeholderLimitReached: string;
    readonly placeholderSteelman: string;
    readonly placeholderDebate: string;
    readonly warningTitle: string;
    readonly warningFallback: string;
    readonly keepArguing: string;
    readonly finishAnyway: string;
    readonly savedWithoutReply: string;
    readonly evalPausedFallback: string;
    readonly evalStageFailedFallback: string;
    readonly evalRetryInSec: (seconds: number) => string;
    readonly evalSyncingStep: string;
    readonly evalNetworkHiccup: (seconds: number) => string;
    readonly evalTakingLonger: string;
    readonly evalUnavailableFallback: string;
    readonly startRoundError: string;
    readonly sendTurnError: string;
    readonly finishRoundError: string;
    readonly abandonError: string;
    readonly resumeError: string;
  };
  readonly switchSequence: {
    readonly label: string;
    readonly roundProgressAria: (roundNum: 1 | 2) => string;
    readonly theQuestion: string;
    readonly round1Complete: string;
    readonly youArgued: string;
    readonly nowArguePrefix: string;
    readonly cannotRepeat: string;
    readonly yourNewPosition: string;
    readonly destroyIt: string;
    readonly buildCaseForIt: string;
    readonly round2Label: string;
    readonly footerAfter: string;
    readonly footerBefore: string;
    readonly enteringRound2: string;
    readonly startRound2: string;
    readonly switchSides: string;
  };
  readonly evaluationTheater: {
    readonly stages: {
      readonly claim_extraction: string;
      readonly eval_logic: string;
      readonly eval_evidence: string;
      readonly eval_pushback: string;
      readonly eval_perspective: string;
      readonly cross_side: string;
      readonly reflection_writer: string;
    };
    readonly readingRounds: string;
    readonly stageOf: (current: number, total: number, pct: number) => string;
    readonly pausedTitle: string;
    readonly pausedFallback: string;
    readonly savedCheckpoint: (done: number, total: number) => string;
    readonly retryEvaluation: string;
  };
  readonly report: {
    readonly loadingAria: string;
    readonly returnHome: string;
    readonly loadError: string;
    readonly completeError: string;
    readonly unscored: string;
    readonly whatNoticed: string;
    readonly round1Heading: string;
    readonly round2Heading: string;
    readonly steelmanHeading: string;
    readonly tryNextHeading: string;
    readonly backToHome: string;
    readonly saving: string;
    readonly completeAndHome: string;
    readonly openJournal: string;
    readonly backToJournal: string;
    readonly rareAchievementUnlocked: string;
    readonly achievementsUnlocked: (count: number) => string;
    readonly moveQualifications: string;
    readonly noMoveAnnotations: string;
    readonly sixDimensions: string;
    readonly annotatedMoveReview: string;
    readonly noTurnAnnotations: string;
    readonly omissionLabel: string;
  };
  readonly journal: {
    readonly title: string;
    readonly intro: string;
    readonly filterAria: string;
    readonly filterAll: (count: number) => string;
    readonly filterActive: (count: number) => string;
    readonly filterCompleted: (count: number) => string;
    readonly filterPaused: (count: number) => string;
    readonly retry: string;
    readonly loadingAria: string;
    readonly emptyTitle: string;
    readonly emptyFilteredTitle: string;
    readonly emptyDesc: string;
    readonly emptyFilteredDesc: string;
    readonly goToTodaysQuestion: string;
    readonly curatedProposition: string;
    readonly openReport: string;
    readonly resuming: string;
    readonly continueBtn: string;
    readonly arguedForThenAgainst: string;
    readonly arguedAgainstThenFor: string;
    readonly reportReadySuffix: string;
    readonly completedSuffix: string;
    readonly pausedSummary: string;
    readonly evaluatingSummary: string;
    readonly inProgressSummary: (stage: string) => string;
    readonly loadError: string;
    readonly resumeError: string;
  };
  readonly profile: {
    readonly loadingAria: string;
    readonly loadErrorTitle: string;
    readonly loadErrorFallback: string;
    readonly retry: string;
    readonly title: string;
    readonly settingsAria: string;
    readonly howYouThink: string;
    readonly insightTagStrength: string;
    readonly insightTagConsistent: string;
    readonly insightTagFocus: string;
    readonly emptyTendencies: string;
    readonly startTodaysQuestion: string;
    readonly basedOnSessions: (count: number) => string;
    readonly sessionsShort: (count: number) => string;
    readonly privacySummary: string;
    readonly level: string;
    readonly xpToNextLevel: (xp: number, nextLevel: number) => string;
    readonly totalXp: string;
    readonly earnedAcrossSessions: (count: number) => string;
    readonly debates: string;
    readonly weeklyProgressShort: (done: number, goal: number) => string;
    readonly observedDimensions: string;
    readonly howScoringWorks: string;
    readonly notYetObserved: string;
    readonly achievements: string;
    readonly unlockedRatio: (unlocked: number, total: number) => string;
    readonly noneUnlockedTitle: string;
    readonly noneUnlockedDesc: string;
    readonly moreToDiscover: (count: number) => string;
    readonly careerMoves: string;
    readonly totalMovesCount: (count: number) => string;
    readonly sessionHistoryTitle: string;
    readonly sessionHistoryDesc: string;
    readonly openJournal: string;
  };
  readonly settings: {
    readonly backToProfile: string;
    readonly title: string;
    readonly languageSection: string;
    readonly languageDescription: string;
    readonly revisedAlphabetNote: string;
    readonly trainingPrefs: string;
    readonly handleLabel: string;
    readonly handlePlaceholder: string;
    readonly timezoneLabel: string;
    readonly weeklyGoalLabel: string;
    readonly prefsSaved: string;
    readonly prefsSaveError: string;
    readonly saving: string;
    readonly savePrefs: string;
    readonly writingDeskSection: string;
    readonly writingDeskDesc: string;
    readonly defaultComposerLabel: string;
    readonly composerTypewriterTitle: string;
    readonly composerTypewriterDesc: string;
    readonly composerStandardTitle: string;
    readonly composerStandardDesc: string;
    readonly soundProfileLabel: string;
    readonly soundClassic: string;
    readonly soundSoft: string;
    readonly soundMuted: string;
    readonly volumeLabel: string;
    readonly privacySection: string;
    readonly privacyDesc: string;
    readonly exportError: string;
    readonly exporting: string;
    readonly exportData: string;
    readonly signOut: string;
    readonly deleteAccount: string;
    readonly deleteModalTitle: string;
    readonly deleteModalDesc: string;
    readonly cancel: string;
    readonly deleting: string;
    readonly confirmDelete: string;
    readonly deleteError: string;
    readonly scoringGuideSection: string;
    readonly scoringGuideIntro: string;
    readonly scoringGuideHabitsNote: string;
    readonly scoringGuideDimensionsHeading: string;
    readonly scoringGuideTiersHeading: string;
    readonly scoringGuideMovesHeading: string;
    readonly scoringGuideTierDescriptions: Readonly<Record<SkillBand, string>>;
    readonly scoringGuideMoveDescriptions: Readonly<Record<ArgumentQualification, string>>;
  };
  readonly community: {
    readonly eyebrow: string;
    readonly title: string;
    readonly body1: string;
    readonly body2: string;
    readonly exploreDebates: string;
    readonly openJournal: string;
    readonly whatsPlanned: string;
    readonly planned: readonly [
      { readonly title: string; readonly detail: string },
      { readonly title: string; readonly detail: string },
      { readonly title: string; readonly detail: string },
    ];
  };
  readonly dates: {
    readonly today: string;
    readonly yesterday: string;
    readonly daysAgo: (days: number) => string;
  };
}
