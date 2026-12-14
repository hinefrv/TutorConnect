import { Controller, Get, RequestMethod } from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';

// Nest keeps route information under these metadata keys.
const PATH = 'path';
const METHOD = 'method';
const GUARDS = '__guards__';

type Target = new (...args: unknown[]) => unknown;
type Handler = (...args: unknown[]) => unknown;

/**
 * The route list is read from the running controllers, so it cannot fall behind
 * the code. It says who may call each route; checks on individual records
 * (ownership, family permissions) live in the services.
 */
@Controller('docs')
export class DocsController {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  @Get('openapi.json')
  openApi() {
    const paths: Record<string, Record<string, object>> = {};
    for (const wrapper of this.discovery.getControllers()) {
      const instance = wrapper.instance as object | null;
      const type = wrapper.metatype as Target | null;
      if (!instance || !type) continue;
      const prototype = Object.getPrototypeOf(instance) as Record<
        string,
        Handler
      >;
      const tag = type.name.replace(/Controller$/, '');
      for (const name of this.scanner.getAllMethodNames(prototype)) {
        const handler = prototype[name];
        const method = this.reflector.get<RequestMethod>(METHOD, handler);
        if (method === undefined) continue;
        const path = [type, handler]
          .flatMap((target) =>
            String(this.reflector.get<string>(PATH, target) ?? '').split('/'),
          )
          .filter(Boolean)
          .map((part) => part.replace(/^:(.+)$/, '{$1}'))
          .join('/');
        const guards = [type, handler].flatMap(
          (target) => this.reflector.get<Target[]>(GUARDS, target) ?? [],
        );
        const names = guards.map((guard) => guard.name);
        const roles = this.reflector.getAllAndOverride<string[] | undefined>(
          ROLES_KEY,
          [handler, type],
        );
        const access = roles?.length
          ? roles.join(', ')
          : names.includes('JwtAuthGuard')
            ? 'signed-in'
            : names.includes('OptionalJwtAuthGuard')
              ? 'public, more when signed in'
              : 'public';
        paths[`/${path}`] ??= {};
        paths[`/${path}`][RequestMethod[method].toLowerCase()] = {
          tags: [tag],
          operationId: `${tag}.${name}`,
          security: names.includes('JwtAuthGuard') ? [{ bearer: [] }] : [],
          'x-access': access,
          'x-rate-limited': names.includes('RateLimitGuard'),
          responses: { default: { description: 'JSON' } },
        };
      }
    }
    return {
      openapi: '3.0.0',
      info: { title: 'TutorConnect API', version: '0.1.0' },
      servers: [{ url: '/api/v1' }],
      components: {
        securitySchemes: {
          bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
      paths,
    };
  }
}
