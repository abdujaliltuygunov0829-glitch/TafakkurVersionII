// =============================================================================
// worker/src/__tests__/uzbekEval.test.ts
// Verifies full Uzbek Latin + Uzbek Cyrillic backend & evaluation readiness:
//   1. Valid short Uzbek Latin (~25 words, oʻ/gʻ/') passes prePass & substanceGate
//      AND grounded quotes match across apostrophe variants without mutating user text
//   2. Valid short Uzbek Cyrillic (~25 words, ў, қ, ғ, ҳ) passes prePass & substanceGate
//   3. Mixed Uzbek-Russian-English code-switched argument accepted cleanly
//   4. Uzbek junk/filler ("bilmayman", "билмайман", "тест", "ҳа") -> 422 INSUFFICIENT_ARGUMENT
//   5. hashCache produces distinct SHA-256 keys for en, uz-Latn, uz-Cyrl
//   6. GET /api/topics?locale=uz-Latn & uz-Cyrl returns translated rows & falls back to EN
// =============================================================================

import { describe, expect, it, vi } from 'vitest';
import { getDefaultEvaluationVersions } from '../../../shared/config/versions.js';
import { groundQuoteExcerpt } from '../ai/jsonGuard.js';
import type { AIProvider } from '../ai/types.js';
import {
  InMemoryTafakkurRepository,
  LOCAL_DEV_USER_ID,
} from '../db/inMemoryRepo.js';
import { clearWorkerIsolateCaches } from '../db/isolateCache.js';
import { computeEvaluationInputHash } from '../engine/hashCache.js';
import { runPrePass } from '../engine/prePass.js';
import {
  assessDebateEvaluationReadiness,
  assessTurnSubstance,
} from '../engine/substanceGate.js';
import type { WorkerBindings } from '../env.js';
import { createApp } from '../index.js';

const DEV_ENV = {
  ENVIRONMENT: 'local',
  DEV_NO_DB: 'true',
  ALLOWED_ORIGINS: 'http://localhost:5173',
} as WorkerBindings;

function createSpyAIProvider(): AIProvider {
  const spy = vi.fn().mockRejectedValue(new Error('LLM MUST NOT BE CALLED'));
  return {
    generateDebateTurn: spy,
    extractClaims: spy,
    evaluateLogic: spy,
    evaluateEvidence: spy,
    evaluatePushback: spy,
    evaluatePerspective: spy,
    compareSides: spy,
    generateReflection: spy,
    flushUsageLogs: vi.fn().mockResolvedValue(undefined),
  };
}

describe('Uzbek Latin & Uzbek Cyrillic backend hardening', () => {
  it('1. accepts concise Uzbek Latin (~25 words with oʻ/gʻ/\') and grounds quotes across apostrophe variants', () => {
    const uzLatnR1 =
      "Maktablarda smartfonlarni taqiqlash oʻquvchilarning diqqatini oshiradi, chunki doimiy bildirishnomalar darsdagi chuqur fikrlashni uzib qo'yadi va o'qituvchilarning nazorat yukini kamaytiradi.";
    const uzLatnR2 =
      "Toʻliq taqiq oʻrniga maktablar oʻquvchilarga raqamli oʻzini boshqarishni oʻrgatishi kerak, aks holda ular universitet va ishda chalgʻituvchi qurilmalarga tayyor boʻlmaydi.";
    const uzLatnSteelman =
      "Taqiq tarafdorlarining eng kuchli gʻoyasi shundaki, yoshlar diqqatini ushlab qolishga moʻljallangan algoritmlarga qarshi yakka oʻzi kurashishi adolatsiz yukdir.";

    const pre = runPrePass({
      turns: [
        {
          id: 't1',
          round: 'ROUND_1',
          turn_index: 1,
          speaker: 'user',
          position: 'POSITION_A',
          content: uzLatnR1,
        },
        {
          id: 't2',
          round: 'ROUND_2',
          turn_index: 2,
          speaker: 'user',
          position: 'POSITION_B',
          content: uzLatnR2,
        },
        {
          id: 't3',
          round: 'STEELMAN',
          turn_index: 3,
          speaker: 'user',
          position: 'POSITION_B',
          content: uzLatnSteelman,
        },
      ],
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
    });

    expect(pre.round_metrics.ROUND_1.user_word_count).toBeGreaterThanOrEqual(18);
    expect(assessTurnSubstance(uzLatnR1).ok).toBe(true);
    expect(assessTurnSubstance(uzLatnR2).ok).toBe(true);
    expect(assessTurnSubstance(uzLatnSteelman).ok).toBe(true);
    expect(assessDebateEvaluationReadiness(pre.indexed_turns).ok).toBe(true);

    // Apostrophe variant matching: LLM outputs ASCII `'`, user typed `ʻ` — matches AND preserves user's exact slice!
    const grounded = groundQuoteExcerpt(
      "o'quvchilarning diqqatini oshiradi",
      uzLatnR1,
    );
    expect(grounded).toBe('oʻquvchilarning diqqatini oshiradi');
  });

  it('2. accepts concise Uzbek Cyrillic (~25 words with ў, қ, ғ, ҳ) in prePass & substanceGate', () => {
    const uzCyrlR1 =
      'Мактабларда смартфонларни тақиқлаш ўқувчиларнинг диққатини оширади, чунки доимий билдиришномалар дарсдаги чуқур фикрлашни бузади ва ўқитувчиларнинг назорат юкини енгиллаштиради.';
    const uzCyrlR2 =
      'Тўлиқ тақиқ ўрнига мактаблар ўқувчиларга рақамли ўзини бошқаришни ўргатиши керак, акс ҳолда улар университетда чалғитувчи қурилмаларга тайёр бўлмайди.';
    const uzCyrlSteelman =
      'Тақиқ тарафдорларининг энг кучли ғояси шундаки, ўсмирлар диққатини тортишга қаратилган алгоритмларга қарши якка ўзи курашиши адолатсиз юкдир.';

    const pre = runPrePass({
      turns: [
        {
          id: 'c1',
          round: 'ROUND_1',
          turn_index: 1,
          speaker: 'user',
          position: 'POSITION_A',
          content: uzCyrlR1,
        },
        {
          id: 'c2',
          round: 'ROUND_2',
          turn_index: 2,
          speaker: 'user',
          position: 'POSITION_B',
          content: uzCyrlR2,
        },
        {
          id: 'c3',
          round: 'STEELMAN',
          turn_index: 3,
          speaker: 'user',
          position: 'POSITION_B',
          content: uzCyrlSteelman,
        },
      ],
      round1_exit_reason: 'user_normal',
      round2_exit_reason: 'user_normal',
      steelman_exit_reason: 'user_normal',
    });

    expect(pre.round_metrics.ROUND_1.user_word_count).toBeGreaterThanOrEqual(18);
    expect(assessTurnSubstance(uzCyrlR1).ok).toBe(true);
    expect(assessTurnSubstance(uzCyrlR2).ok).toBe(true);
    expect(assessTurnSubstance(uzCyrlSteelman).ok).toBe(true);
    expect(assessDebateEvaluationReadiness(pre.indexed_turns).ok).toBe(true);

    const grounded = groundQuoteExcerpt(
      'ўқувчиларнинг диққатини оширади',
      uzCyrlR1,
    );
    expect(grounded).toBe('ўқувчиларнинг диққатини оширади');
  });

  it('3. accepts mixed Uzbek-Russian-English code-switched arguments cleanly', () => {
    const mixed =
      "Agar startup yoki AI kompaniyalar copyright olmaydigan boʻlsa, ularning разработка ва инвестиция xarajatlari qoplanmaydi, shuning uchun human curation uchun aniq threshold kerak.";
    const res = assessTurnSubstance(mixed);
    expect(res.ok).toBe(true);
    expect(res.meaningfulWords).toBeGreaterThanOrEqual(15);
  });

  it('4. blocks Uzbek Latin & Cyrillic junk/filler turns with 422 INSUFFICIENT_ARGUMENT', async () => {
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => createSpyAIProvider(),
    });

    const topics = await repo.listActiveTopics();
    const debate = await repo.createDebate({
      userId: LOCAL_DEV_USER_ID,
      topicId: topics[0]!.id,
      assignedRound1Position: 'POSITION_A',
      locale: 'uz-Cyrl',
    });
    await repo.updateDebate(debate.id, LOCAL_DEV_USER_ID, { status: 'ROUND_1' });

    for (const junk of [
      'bilmayman',
      'билмайман',
      'тест',
      'ҳа',
      'йўқ',
      'ha',
      'yoʻq',
      'ок',
      'мен билмайман',
      'йцукенгш',
    ]) {
      expect(assessTurnSubstance(junk).ok, `Expected junk blocked: "${junk}"`).toBe(
        false,
      );
      const res = await app.request(
        `http://127.0.0.1:8787/api/debates/${debate.id}/turns`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: junk }),
        },
        DEV_ENV,
      );
      expect(res.status).toBe(422);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe('INSUFFICIENT_ARGUMENT');
    }
  });

  it('5. hashCache produces distinct SHA-256 keys for en, uz-Latn, and uz-Cyrl', async () => {
    const versions = getDefaultEvaluationVersions();
    const base = {
      topic_id: 'topic-1',
      assigned_round1_position: 'POSITION_A' as const,
      turns: [
        {
          round: 'ROUND_1' as const,
          turn_index: 1,
          speaker: 'user' as const,
          position: 'POSITION_A' as const,
          content: 'Shared canonical test argument for cache isolation.',
        },
      ],
      ...versions,
    };

    const hashEn = await computeEvaluationInputHash({ ...base, locale: 'en' });
    const hashLatn = await computeEvaluationInputHash({
      ...base,
      locale: 'uz-Latn',
    });
    const hashCyrl = await computeEvaluationInputHash({
      ...base,
      locale: 'uz-Cyrl',
    });

    expect(hashEn).toMatch(/^[0-9a-f]{64}$/);
    expect(hashEn).not.toBe(hashLatn);
    expect(hashEn).not.toBe(hashCyrl);
    expect(hashLatn).not.toBe(hashCyrl);
  });

  it('6. GET /api/topics?locale=uz-Latn & uz-Cyrl returns translated rows and falls back to English when missing', async () => {
    clearWorkerIsolateCaches();
    const repo = new InMemoryTafakkurRepository({ logUsageToConsole: false });
    const topics = await repo.listActiveTopics();
    const first = topics[0]!;
    const second = topics[1]!;

    repo.setTopicTranslation({
      topic_id: first.id,
      locale: 'uz-Latn',
      title: 'Sunʼiy intellekt yaratgan sanʼat asarlari mualliflik huquqiga ega boʻlishi kerakmi?',
      neutral_context: 'Oʻzbekcha neytral kontekst.',
      position_a_label: 'Inson boshqaruvi boʻlsa himoyalanishi kerak',
      position_b_label: 'Umumiy mulkda qolishi kerak',
      key_concepts_json: ['inson muallifligi', 'umumiy mulk'],
    });
    repo.setTopicTranslation({
      topic_id: first.id,
      locale: 'uz-Cyrl',
      title: 'Сунъий интеллект яратган санъат асарлари муаллифлик ҳуқуқига эга бўлиши керакми?',
      neutral_context: 'Ўзбекча нейтрал контекст.',
      position_a_label: 'Инсон бошқаруви бўлса ҳимояланиши керак',
      position_b_label: 'Умумий мулкда қолиши керак',
      key_concepts_json: ['инсон муаллифлиги', 'умумий мулк'],
    });

    const app = createApp({
      getRepo: () => repo,
      getAIProvider: () => createSpyAIProvider(),
    });

    const latnRes = await app.request(
      'http://127.0.0.1:8787/api/topics?locale=uz-Latn',
      { method: 'GET' },
      DEV_ENV,
    );
    expect(latnRes.status).toBe(200);
    const latnJson = (await latnRes.json()) as {
      locale: string;
      topics: Array<{ id: string; question: string }>;
    };
    expect(latnJson.locale).toBe('uz-Latn');
    expect(latnJson.topics.find((t) => t.id === first.id)?.question).toContain(
      'Sunʼiy intellekt',
    );
    // Missing translation falls back cleanly to English!
    expect(latnJson.topics.find((t) => t.id === second.id)?.question).toBe(
      second.title,
    );

    const cyrlRes = await app.request(
      'http://127.0.0.1:8787/api/topics?locale=uz-Cyrl',
      { method: 'GET' },
      DEV_ENV,
    );
    expect(cyrlRes.status).toBe(200);
    const cyrlJson = (await cyrlRes.json()) as {
      locale: string;
      topics: Array<{ id: string; question: string }>;
    };
    expect(cyrlJson.locale).toBe('uz-Cyrl');
    expect(cyrlJson.topics.find((t) => t.id === first.id)?.question).toContain(
      'Сунъий интеллект',
    );
    expect(cyrlJson.topics.find((t) => t.id === second.id)?.question).toBe(
      second.title,
    );
  });
});
