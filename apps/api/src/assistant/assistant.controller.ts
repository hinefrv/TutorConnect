import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { RateLimit } from '../common/decorators/rate-limit.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { AssistantService } from './assistant.service';
import { ChatDto } from './dto/chat.dto';
import { OptionalJwtAuthGuard } from './optional-jwt.guard';

type MaybeAuthenticatedRequest = Request & { user?: AuthenticatedUser | false };

@Controller('assistant')
@UseGuards(OptionalJwtAuthGuard)
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get('suggestions')
  async suggestions(@Req() request: MaybeAuthenticatedRequest) {
    return {
      items: await this.assistant.starterSuggestions(request.user || null),
    };
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 15, windowMs: 60_000 })
  @Post('chat')
  async chat(
    @Body() dto: ChatDto,
    @Req() request: MaybeAuthenticatedRequest,
    @Res() response: Response,
  ) {
    this.assistant.assertAvailable();
    // Switches, limits and budget also answer with a real status.
    const session = await this.assistant.open(request.user || null);

    const disconnected = new AbortController();
    response.on('close', () => disconnected.abort());
    response.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    });

    await this.assistant.chat(
      dto.messages,
      request.user || null,
      session,
      (event) => {
        if (!response.writableEnded) {
          response.write(`data: ${JSON.stringify(event)}\n\n`);
        }
      },
      disconnected.signal,
    );
    response.end();
  }
}
