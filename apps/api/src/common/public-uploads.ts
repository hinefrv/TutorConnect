import { NestExpressApplication } from '@nestjs/platform-express';
import { NextFunction, Request, Response } from 'express';
import { resolveUploadsRoot } from './kyc-document-file';

// Avatars are the only public files. Identity documents and attachments are
// streamed by authorised endpoints instead, even rows saved under uploads/.
const AVATAR = /^\/avatars\/.+\.(jpe?g|png|webp|gif)$/i;

export function servePublicUploads(app: NestExpressApplication) {
  app.use(
    '/uploads',
    (request: Request, response: Response, next: NextFunction) => {
      if (!AVATAR.test(request.path)) {
        response.status(404).json({ statusCode: 404, message: 'Not Found' });
        return;
      }
      response.setHeader('cross-origin-resource-policy', 'cross-origin');
      next();
    },
  );
  app.useStaticAssets(resolveUploadsRoot(), { prefix: '/uploads/' });
}
