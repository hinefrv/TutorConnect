import { HttpException, HttpStatus } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';

const FAILURES = {
  disabled: [HttpStatus.SERVICE_UNAVAILABLE, 'Chức năng AI này đang tắt.'],
  not_configured: [
    HttpStatus.SERVICE_UNAVAILABLE,
    'Trợ lý AI chưa được cấu hình.',
  ],
  quota: [
    HttpStatus.TOO_MANY_REQUESTS,
    'Bạn đã dùng hết lượt AI của chức năng này trong 24 giờ.',
  ],
  budget: [
    HttpStatus.TOO_MANY_REQUESTS,
    'Hệ thống đã dùng hết ngân sách AI của tháng này.',
  ],
  busy: [HttpStatus.TOO_MANY_REQUESTS, 'Dịch vụ AI đang quá tải, thử lại sau.'],
  timeout: [HttpStatus.GATEWAY_TIMEOUT, 'AI phản hồi quá lâu, thử lại nhé.'],
  unavailable: [HttpStatus.BAD_GATEWAY, 'Dịch vụ AI đang gặp sự cố.'],
  refused: [HttpStatus.UNPROCESSABLE_ENTITY, 'AI từ chối yêu cầu này.'],
  bad_output: [
    HttpStatus.BAD_GATEWAY,
    'AI trả về kết quả không dùng được, thử lại nhé.',
  ],
} as const;

export type AiFailure = keyof typeof FAILURES;

export class AiError extends HttpException {
  constructor(readonly code: AiFailure) {
    super(FAILURES[code][1], FAILURES[code][0]);
  }
}

/** What went wrong with a call, in terms safe to log and to show. */
export function failureOf(error: unknown): AiFailure {
  if (error instanceof AiError) return error.code;
  if (
    error instanceof Anthropic.APIConnectionTimeoutError ||
    error instanceof Anthropic.APIUserAbortError ||
    (error instanceof Error && error.name === 'TimeoutError')
  ) {
    return 'timeout';
  }
  if (error instanceof Anthropic.AuthenticationError) return 'not_configured';
  if (
    error instanceof Anthropic.RateLimitError ||
    (error instanceof Anthropic.APIError && error.status === 529)
  ) {
    return 'busy';
  }
  return 'unavailable';
}
