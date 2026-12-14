import { resolve } from 'path';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NextFunction, Request, Response } from 'express';
import { resolveUploadsRoot } from './kyc-document-file';

// Avatars are the only public files. Identity documents and attachments are
// streamed by authorised endpoints instead, even rows saved under uploads/.
const AVATAR = /^\/avatars\/[a-zA-Z0-9._-]+\.(jpe?g|png|webp|gif)$/i;

export function servePublicUploads(app: NestExpressApplication) {
  app.use(
    '/uploads',
    (request: Request, response: Response, next: NextFunction) => {
      if (!AVATAR.test(request.path)) {
        response.status(404).json({ statusCode: 404, message: 'Not Found' });
        return;
      }
      response.setHeader('x-content-type-options', 'nosniff');
      response.setHeader('cross-origin-resource-policy', 'cross-origin');
      next();
    },
  );
  // Mount only the avatars directory so path-encoding or dot-segment bypasses
  // can never reach other subdirectories under uploads/.
  app.useStaticAssets(resolve(resolveUploadsRoot(), 'avatars'), {
    prefix: '/uploads/avatars/',
  });
}
