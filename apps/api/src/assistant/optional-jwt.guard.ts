import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * Attaches the user when the request carries a valid session and otherwise lets
 * it through as a guest. Personal tools are only offered when a user is attached.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  async canActivate(context: ExecutionContext) {
    try {
      await super.canActivate(context);
    } catch {
      // Missing, expired or suspended session: continue as a guest.
    }
    return true;
  }
}
