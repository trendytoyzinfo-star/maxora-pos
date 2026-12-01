import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Observable } from 'rxjs';
import { supportRequestAllowed } from './support-access-rules';

/**
 * Global. Does nothing for normal users. When the logged-in restaurant user
 * came from a support session (req.user.support), only read requests and the
 * exit/logout calls go through; everything else is refused with 403.
 */
@Injectable()
export class SupportReadOnlyInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<{
      method: string;
      originalUrl?: string;
      url: string;
      user?: { support?: unknown };
    }>();
    if (req.user?.support && !supportRequestAllowed(req.method, req.originalUrl ?? req.url)) {
      throw new ForbiddenException({
        message: 'Support access is read-only.',
        code: 'SUPPORT_READ_ONLY',
      });
    }
    return next.handle();
  }
}
