import {
  Controller,
  HttpCode,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { OptionalJwtAuthGuard } from '../assistant/optional-jwt.guard';
import { RateLimit } from '../common/decorators/rate-limit.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { MAX_AUDIO_BYTES, speechError, SpeechService } from './speech.service';

/** Open to the same people as the chatbot, including guests. */
@Controller('speech')
@UseGuards(OptionalJwtAuthGuard)
export class SpeechController {
  constructor(private readonly speech: SpeechService) {}

  @Post('transcriptions')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  // Without a storage option multer keeps the upload in memory, never on disk.
  @UseInterceptors(
    FileInterceptor('audio', {
      limits: { fileSize: MAX_AUDIO_BYTES, files: 1, fields: 0 },
    }),
  )
  transcribe(@UploadedFile() file?: { buffer: Buffer }) {
    if (!file?.buffer.length) throw speechError('no_speech');
    return this.speech.transcribe(file.buffer);
  }
}
