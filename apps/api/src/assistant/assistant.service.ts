import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { UserRole } from '@prisma/client';
import {
  addTokens,
  AiGateway,
  AiTicket,
  noTokens,
} from '../ai/ai-gateway.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  cost,
  DEFAULT_MODEL,
  supportsEffort,
} from '../intelligence/summarizer';
import { StudyContext, StudyIdentity } from '../study/study-identity';
import { SubjectsService } from '../subjects/subjects.service';
import { TutorSearchSort } from '../tutors/dto/discovery/search-tutors.dto';
import { TutorsService } from '../tutors/tutors.service';
import {
  AssistantToolsService,
  TutorCard,
  ToolContext,
} from './assistant-tools.service';
import { formatNow } from './assistant.format';
import { STUDY_PROMPT, SYSTEM_PROMPT } from './assistant.prompt';
import { ChatMessageDto } from './dto/chat.dto';
import {
  citedSources,
  SourceCard,
  STUDY_TOOLS,
  StudyToolContext,
  StudyToolsService,
} from './study-tools.service';
import { SuggestionFilter } from './suggestion-filter';

export type AssistantEvent =
  | { type: 'session'; role: string }
  | { type: 'status'; label: string }
  | { type: 'delta'; text: string }
  | { type: 'tutors'; items: TutorCard[] }
  | { type: 'suggestions'; items: string[] }
  | { type: 'sources'; items: SourceCard[] }
  | { type: 'error'; message: string }
  | { type: 'done' };

const MAX_TOOL_ROUNDS = 5;
const MAX_TOKENS = 4000;
const TOTAL_TIMEOUT_MS = 60_000;

const STATUS_LABELS: Record<string, string> = {
  search_tutors: 'Đang tìm gia sư phù hợp',
  get_tutor_details: 'Đang xem hồ sơ và đánh giá',
  get_tutor_availability: 'Đang kiểm tra lịch trống',
  get_tutor_statistics: 'Đang thống kê dữ liệu',
  list_subjects: 'Đang xem danh sách môn học',
  get_my_bookings: 'Đang xem lịch của bạn',
  get_my_payments: 'Đang xem thanh toán của bạn',
  get_my_tutor_account: 'Đang xem tài khoản gia sư',
  search_my_lessons: 'Đang tìm trong bài học và tài liệu',
  get_my_study_progress: 'Đang xem tiến độ học tập',
};

export type ChatSession = { ticket: AiTicket; study: StudyContext | null };

@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);
  private recentRequests: number[] = [];

  constructor(
    private readonly tools: AssistantToolsService,
    private readonly subjects: SubjectsService,
    private readonly tutors: TutorsService,
    private readonly gateway: AiGateway,
    private readonly identity: StudyIdentity,
    private readonly studyTools: StudyToolsService,
  ) {}

  /** Throws before the response stream starts, so the client gets a real status. */
  assertAvailable() {
    if (!process.env.ANTHROPIC_API_KEY?.trim()) {
      throw new ServiceUnavailableException('Trợ lý AI chưa được cấu hình.');
    }

    // Spending cap across all visitors; the per-IP limit is on the controller.
    const limit = Number(process.env.ASSISTANT_MAX_REQUESTS_PER_MINUTE) || 60;
    const cutoff = Date.now() - 60_000;
    this.recentRequests = this.recentRequests.filter((time) => time > cutoff);
    if (this.recentRequests.length >= limit) {
      throw new HttpException(
        'Trợ lý đang bận, bạn thử lại sau một phút nhé.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.recentRequests.push(Date.now());
  }

  /**
   * Reserves one question in this person's allowance. The study tools come only
   * with an account that has study data and while that feature is on.
   */
  async open(user: AuthenticatedUser | null): Promise<ChatSession> {
    const study =
      user && (await this.gateway.status('study_chat')) === null
        ? await this.identity.find(user)
        : null;
    const ticket = await this.gateway.begin(
      study ? 'study_chat' : 'chat',
      user?.id ?? null,
      cost(process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODEL, {
        ...noTokens(),
        inputTokens: 12_000,
        outputTokens: MAX_TOKENS,
      }),
    );
    return { ticket, study };
  }

  /** Starter questions built from what is actually in the database. */
  async starterSuggestions(user: AuthenticatedUser | null) {
    const [subjects, { items }] = await Promise.all([
      this.subjects.listSubjects(),
      this.tutors.searchPublicTutors({
        sort: TutorSearchSort.RATING_DESC,
        pageSize: 50,
      }),
    ]);
    const taught = subjects.filter((subject) =>
      items.some((t) => t.subjects.some((s) => s.subject.id === subject.id)),
    );
    const city = items.find((t) => t.locationCity)?.locationCity;
    const suggestions: string[] = [];

    if (user?.role === UserRole.STUDENT) {
      suggestions.push('Lịch học sắp tới của tôi?');
    }
    if (user?.role === UserRole.TUTOR) {
      suggestions.push('Tuần này tôi có lịch dạy nào?');
    }
    if (taught[0]) suggestions.push(`Tìm gia sư ${taught[0].name} giúp tôi`);
    if (taught[1]) {
      suggestions.push(`Học phí môn ${taught[1].name} khoảng bao nhiêu?`);
    }
    if (city) suggestions.push(`Gia sư đánh giá cao ở ${city}`);
    suggestions.push('Đặt lịch học như thế nào?');

    return suggestions.slice(0, 4);
  }

  async chat(
    history: ChatMessageDto[],
    user: AuthenticatedUser | null,
    session: ChatSession,
    emit: (event: AssistantEvent) => void,
    signal: AbortSignal,
  ) {
    const context: ToolContext = { user, seenTutors: new Map() };
    const timeout = AbortSignal.timeout(TOTAL_TIMEOUT_MS);
    const abort = AbortSignal.any([signal, timeout]);
    const filter = new SuggestionFilter((text) =>
      emit({ type: 'delta', text }),
    );

    const study: StudyToolContext | null = session.study && {
      context: session.study,
      userId: user!.id,
      sources: [],
    };
    const tokens = noTokens();
    let failure: unknown;

    emit({ type: 'session', role: user?.role ?? 'GUEST' });

    try {
      const messages = await this.buildMessages(history, context);
      const tools = [
        ...this.tools.definitionsFor(user),
        ...(study ? STUDY_TOOLS : []),
      ];
      const system = study
        ? `${SYSTEM_PROMPT}\n\n${STUDY_PROMPT}`
        : SYSTEM_PROMPT;

      for (let round = 0; ; round++) {
        const stream = this.gateway.anthropic().messages.stream(
          {
            model: session.ticket.model,
            max_tokens: MAX_TOKENS,
            system,
            tools,
            // The last round has to answer with what it already has.
            tool_choice: { type: round < MAX_TOOL_ROUNDS ? 'auto' : 'none' },
            ...(supportsEffort(session.ticket.model)
              ? { output_config: { effort: 'medium' as const } }
              : {}),
            cache_control: { type: 'ephemeral' },
            messages,
          },
          { signal: abort },
        );
        stream.on('text', (delta) => filter.push(delta));

        const response = await stream.finalMessage();
        const usage = response.usage;
        addTokens(tokens, usage);
        this.logger.log(
          `model=${response.model} round=${round} stop=${response.stop_reason} in=${usage.input_tokens} cacheRead=${usage.cache_read_input_tokens ?? 0} cacheWrite=${usage.cache_creation_input_tokens ?? 0} out=${usage.output_tokens}`,
        );

        if (response.stop_reason === 'refusal') {
          filter.push('Xin lỗi, mình không thể hỗ trợ yêu cầu này.');
          break;
        }

        const calls = response.content.filter(
          (block): block is Anthropic.ToolUseBlock => block.type === 'tool_use',
        );
        if (response.stop_reason !== 'tool_use' || !calls.length) {
          if (response.stop_reason === 'max_tokens') {
            filter.push('\n\n(Câu trả lời quá dài nên bị cắt bớt.)');
          }
          break;
        }

        // Thinking blocks must go back unchanged alongside the tool calls.
        messages.push({ role: 'assistant', content: response.content });
        for (const call of calls) {
          emit({
            type: 'status',
            label: STATUS_LABELS[call.name] ?? 'Đang tra cứu',
          });
        }
        messages.push({
          role: 'user',
          content: await Promise.all(
            calls.map((call) => this.runTool(call, context, study)),
          ),
        });
        filter.separate();
      }

      const { visible, suggestions } = filter.finish();
      const mentioned = mentionedTutors(visible, context.seenTutors);
      if (mentioned.length) emit({ type: 'tutors', items: mentioned });
      const cited = study ? citedSources(visible, study.sources) : [];
      if (cited.length) emit({ type: 'sources', items: cited });
      if (suggestions.length) {
        emit({ type: 'suggestions', items: suggestions });
      }
      emit({ type: 'done' });
    } catch (error) {
      // Leaving the page is not a failure of the service.
      if (signal.aborted) return;
      failure = error;
      emit({ type: 'error', message: this.describeError(error, timeout) });
    } finally {
      await this.gateway
        .finish(session.ticket, tokens, failure)
        .catch(() => this.logger.error('could not record AI usage'));
    }
  }

  private async runTool(
    call: Anthropic.ToolUseBlock,
    context: ToolContext,
    study: StudyToolContext | null,
  ): Promise<Anthropic.ToolResultBlockParam> {
    try {
      const input = (call.input ?? {}) as Record<string, unknown>;
      const result =
        study && STUDY_TOOLS.some((tool) => tool.name === call.name)
          ? await this.studyTools.run(call.name, input, study)
          : await this.tools.run(call.name, input, context);
      return {
        type: 'tool_result',
        tool_use_id: call.id,
        content: JSON.stringify(result),
      };
    } catch (error) {
      // Internal error text stays in the server log, away from the model.
      this.logger.error(
        `tool ${call.name} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return {
        type: 'tool_result',
        tool_use_id: call.id,
        content: 'Không truy xuất được dữ liệu lúc này.',
        is_error: true,
      };
    }
  }

  private async buildMessages(
    history: ChatMessageDto[],
    context: ToolContext,
  ): Promise<Anthropic.MessageParam[]> {
    const usable = history.filter((message) => message.content.trim());
    const first = usable.findIndex((message) => message.role === 'user');
    const trimmed = first < 0 ? [] : usable.slice(first);

    if (trimmed.at(-1)?.role !== 'user') {
      throw new Error('the last message must come from the user');
    }

    const shownIds = [
      ...new Set(
        [...trimmed].reverse().flatMap((message) => message.tutorIds ?? []),
      ),
    ].slice(0, 8);
    const shown = await this.tools.findPublicTutors(shownIds);
    shown.forEach((tutor) => context.seenTutors.set(tutor.id, tutor));

    const notes = [
      `Bây giờ: ${formatNow()}`,
      `Người dùng: ${context.user?.role ?? 'khách chưa đăng nhập'}`,
      shown.length
        ? `Gia sư đã hiển thị (mới nhất trước): ${shown.map((t, i) => `${i + 1}) ${t.fullName} [id ${t.id}]`).join('; ')}`
        : null,
    ].filter(Boolean);

    return trimmed.map((message, index) => ({
      role: message.role,
      content:
        index === trimmed.length - 1
          ? [
              {
                type: 'text' as const,
                text: `<context>\n${notes.join('\n')}\n</context>`,
              },
              { type: 'text' as const, text: message.content },
            ]
          : message.content,
    }));
  }

  private describeError(error: unknown, timeout: AbortSignal) {
    // Log type and status only: never request headers or conversation content.
    this.logger.error(
      error instanceof Anthropic.APIError
        ? `Claude API ${error.constructor.name} status=${error.status ?? 'n/a'} request=${error.requestID ?? 'n/a'}`
        : `assistant failed: ${error instanceof Error ? error.message : String(error)}`,
    );

    if (
      timeout.aborted ||
      error instanceof Anthropic.APIConnectionTimeoutError
    ) {
      return 'Câu trả lời mất quá nhiều thời gian. Bạn thử lại nhé.';
    }
    if (
      error instanceof Anthropic.RateLimitError ||
      (error instanceof Anthropic.APIError && error.status === 529)
    ) {
      return 'Trợ lý đang quá tải. Bạn thử lại sau ít phút.';
    }
    return 'Trợ lý tạm thời gặp sự cố. Bạn thử lại hoặc dùng trang Tìm gia sư nhé.';
  }
}

/** Cards for the tutors the answer actually names, in the order it names them. */
export function mentionedTutors(answer: string, seen: Map<string, TutorCard>) {
  return [...seen.values()]
    .map((tutor) => ({ tutor, at: answer.indexOf(tutor.fullName) }))
    .filter((item) => item.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((item) => item.tutor)
    .slice(0, 5);
}
