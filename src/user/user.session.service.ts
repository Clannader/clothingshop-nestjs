/**
 * Create by CC on 2022/7/19
 */
import { Inject, Injectable } from '@nestjs/common';
import { RequestSession } from '@/common';
import { CodeEnum } from '@/common/enum';
import { CodeException } from '@/common/exceptions';
import { GlobalService } from '@/common/utils';
import * as jwt from 'jsonwebtoken';

import type { LanguageType } from '@/common';
import { ConfigService } from '@/common/config';

@Injectable()
export class UserSessionService {
  @Inject()
  private readonly globalService: GlobalService;

  @Inject()
  private readonly configService: ConfigService;

  deleteSession(req: RequestSession): Promise<void> {
    delete req.session;
    return new Promise((resolve) => {
      req.sessionStore.destroy(req.sessionID, () => {
        resolve();
      });
    });
  }

  verifyToken(language: LanguageType, token: string) {
    try {
      return jwt.verify(
        token,
        this.configService.get<string>('jwtSecret'),
        { algorithms: ['HS256'] }
      ) as any;
    } catch ({ name, message }) {
      if (name === 'TokenExpiredError') {
        throw new CodeException(
          CodeEnum.TOKEN_EXPIRED,
          this.globalService.lang(language, 'Token过期', 'user.tokenExpired'),
        );
      }
      throw new CodeException(
        CodeEnum.INVALID_TOKEN,
        this.globalService.lang(language, '无效的Token', 'user.tokenInvalid'),
      );
    }
  }
}
