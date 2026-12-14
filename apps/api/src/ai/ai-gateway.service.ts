import { Injectable, Logger } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import {
  cost,
  DEFAULT_MODEL,
  supportsEffort,
} from '../intelligence/summarizer';
import {
  AiFeature,
  AiSettings,
  readAiSettings,
} from '../intelligence/summary-queue';
import { PrismaService } from '../prisma/prisma.service';
import { lockKey } from '../programs/program-policy';
import { AiError, failureOf } from './ai-errors';

const DAY = 86_400_000;

export type Tokens = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

export const noTokens = (): Tokens => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});

export function addTokens(sum: Tokens, usage: Anthropic.Usage) {
  sum.inputTokens += usage.input_tokens;
  sum.outputTokens += usage.output_tokens;
  sum.cacheReadTokens += usage.cache_read_input_tokens ?? 0;
  sum.cacheWriteTokens += usage.cache_creation_input_tokens ?? 0;
}

export const modelFor = (settings: AiSettings) =>
  settings.model || process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODEL;

export type AiTicket = {
  id: string;
  model: string;
  startedAt: number;
};

/**
 * The one way to spend money on the model: switches, per-person limits and the
 * monthly budget are checked before a call, and every call is recorded.
 */
@Injectable()
export class AiGateway {
  private readonly logger = new Logger(AiGateway.name);
  private client?: Anthropic;

  constructor(private readonly prisma: PrismaService) {}

  anthropic() {
    this.client ??= new Anthropic({ timeout: 90_000, maxRetries: 1 });
    return this.client;
  }

  /** Whether a feature can be used at all, without reserving anything. */
  async status(feature: AiFeature) {
    const settings = await readAiSettings(this.prisma);
    if (!settings.enabled || !settings.features[feature]) return 'disabled';
    return process.env.ANTHROPIC_API_KEY?.trim() ? null : 'not_configured';
  }

  /** Takes a place in the person's limit and in the budget, or refuses. */
  async begin(
    feature: AiFeature,
    userId: string | null,
    estimateUsd: number,
  ): Promise<AiTicket> {
    const blocked = await this.status(feature);
    if (blocked) throw new AiError(blocked);
    const settings = await readAiSettings(this.prisma);
    const model = modelFor(settings);

    const row = await this.prisma.$transaction(async (tx) => {
      // Two requests at once must not both take the last place.
      await lockKey(tx, 'ai-allowance');
      const since = new Date(Date.now() - DAY);
      const used = await tx.aiUsage.count({
        where: {
          feature,
          userId,
          status: { in: ['OK', 'PENDING'] },
          createdAt: { gt: since },
        },
      });
      const limit = userId
        ? settings.dailyLimits[feature]
        : settings.guestDailyLimit;
      if (used >= limit) throw new AiError('quota');

      const now = new Date();
      const spent = await tx.aiUsage.aggregate({
        where: {
          createdAt: { gte: new Date(now.getFullYear(), now.getMonth(), 1) },
        },
        _sum: { costUsd: true },
      });
      if ((spent._sum.costUsd ?? 0) + estimateUsd > settings.monthlyBudgetUsd) {
        throw new AiError('budget');
      }
      return tx.aiUsage.create({
        data: {
          userId,
          feature,
          model,
          status: 'PENDING',
          inputTokens: 0,
          outputTokens: 0,
          costUsd: estimateUsd,
        },
      });
    });
    return { id: row.id, model, startedAt: Date.now() };
  }

  /** Replaces the reservation with what was really used. */
  async finish(ticket: AiTicket, tokens: Tokens, failure?: unknown) {
    const code = failure === undefined ? null : failureOf(failure);
    await this.prisma.aiUsage.update({
      where: { id: ticket.id },
      data: {
        ...tokens,
        costUsd: cost(ticket.model, tokens),
        status: code === null ? 'OK' : code === 'timeout' ? 'TIMEOUT' : 'ERROR',
        errorCode: code,
        latencyMs: Date.now() - ticket.startedAt,
      },
    });
    if (code) this.logger.warn(`AI call failed: ${code}`);
  }

  /** One question, one answer in the shape of the schema. */
  async structured<T>(input: {
    feature: AiFeature;
    userId: string;
    system: string;
    prompt: string;
    schema: Record<string, unknown>;
    maxTokens: number;
  }): Promise<{ value: T; model: string }> {
    const settings = await readAiSettings(this.prisma);
    const ticket = await this.begin(
      input.feature,
      input.userId,
      // High on purpose: it only holds the budget until the call is over.
      cost(modelFor(settings), {
        ...noTokens(),
        inputTokens: Math.ceil((input.system + input.prompt).length / 2),
        outputTokens: Math.ceil(input.maxTokens / 2),
      }),
    );
    const tokens = noTokens();
    try {
      const response = await this.anthropic().messages.create({
        model: ticket.model,
        max_tokens: input.maxTokens,
        system: input.system,
        messages: [{ role: 'user', content: input.prompt }],
        output_config: {
          ...(supportsEffort(ticket.model)
            ? { effort: 'medium' as const }
            : {}),
          format: { type: 'json_schema', schema: input.schema },
        },
      });
      addTokens(tokens, response.usage);
      if (response.stop_reason === 'refusal') throw new AiError('refused');
      if (response.stop_reason === 'max_tokens') {
        throw new AiError('bad_output');
      }
      const text = response.content
        .map((block) => (block.type === 'text' ? block.text : ''))
        .join('');
      let value: T;
      try {
        value = JSON.parse(text) as T;
      } catch {
        throw new AiError('bad_output');
      }
      await this.finish(ticket, tokens);
      return { value, model: ticket.model };
    } catch (error) {
      await this.finish(ticket, tokens, error);
      throw error instanceof AiError ? error : new AiError(failureOf(error));
    }
  }
}
