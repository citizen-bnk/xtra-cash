import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpException, Param, ParseUUIDPipe, Post, Query, ServiceUnavailableException } from '@nestjs/common';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';

@Controller('admin/developers')
@Roles('ADMIN', 'SUPER_ADMIN')
export class DeveloperOperationsController {
  @Get()
  list(@CurrentUser() user: AuthUser, @Query('q') q?: string, @Query('after') after?: string) {
    const query = new URLSearchParams();
    if (typeof q === 'string') query.set('q', q.slice(0, 160));
    if (typeof after === 'string') query.set('after', after);
    return this.forward(user, '?' + query);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.forward(user, '/' + id);
  }

  @Post(':id')
  @HttpCode(200)
  command(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() payload: Record<string, unknown>) {
    if (!payload || typeof payload.action !== 'string') throw new BadRequestException('Choose a developer operation.');
    return this.forward(user, '/' + id, payload);
  }

  private async forward(user: AuthUser, suffix: string, payload?: Record<string, unknown>) {
    if (user.supportSessionId) throw new ForbiddenException('Use your own staff session for developer operations.');
    const secret = process.env.XTRA_OPERATIONS_SECRET;
    if (!secret || secret.length < 43) throw new ServiceUnavailableException('Developer operations are awaiting configuration.');
    const origin = process.env.XTRA_API_ORIGIN || 'https://operations-api.xtra-cash.com';
    let response: Response;
    try {
      response = await fetch(new URL('/operations/developers' + suffix, origin), {
        method: payload === undefined ? 'GET' : 'POST',
        headers: {
          authorization: 'Bearer ' + secret,
          'x-operations-actor': user.id,
          'x-operations-role': user.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
          'content-type': 'application/json',
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new ServiceUnavailableException('Could not reach XTRA-API.');
    }
    if ([401, 500, 502, 503, 504].includes(response.status)) {
      throw new ServiceUnavailableException('Developer operations are temporarily unavailable.');
    }
    const result: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message = result && typeof result === 'object' && 'message' in result && typeof result.message === 'string'
        ? result.message : 'Could not complete the operation.';
      throw new HttpException(message, response.status);
    }
    if (!result) throw new ServiceUnavailableException('XTRA-API returned an unexpected response.');
    return result;
  }
}
