import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Request, Response } from 'express';
import type { PrismaService } from '../../prisma/prisma.service';
import { recordSystemEvent } from '../system-events';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(private readonly prisma?: PrismaService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request & { requestId?: string }>();
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;
    const message = this.resolveMessage(exceptionResponse, exception);

    if (this.prisma && status >= 500) {
      // The class name only: an error message can quote user data.
      void recordSystemEvent(this.prisma, {
        kind: 'ERROR',
        status,
        method: request.method,
        path: request.path,
        message: exception instanceof Error ? exception.name : 'unknown error',
      });
    }

    response.status(status).json({
      success: false,
      statusCode: status,
      error: HttpStatus[status] ?? 'Error',
      message,
      path: request.originalUrl,
      requestId: request.requestId,
      timestamp: new Date().toISOString(),
    });
  }

  private resolveMessage(response: string | object | null, exception: unknown) {
    if (typeof response === 'string') {
      return response;
    }

    if (response && 'message' in response) {
      return response.message;
    }

    if (exception instanceof Error && process.env.NODE_ENV !== 'production') {
      return exception.message;
    }

    return 'Internal server error';
  }
}
