/**
 * Create by CC on 2022/8/9
 */
import type { StringValue } from 'ms';
import { Injectable, Inject } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { CmsSession, LanguageType } from '@/common';
import { CodeEnum } from '@/common/enum';
import { CodeException } from '@/common/exceptions';
import { GlobalService } from '@/common/utils';

@Injectable()
export class TokenService {
  @Inject()
  private readonly jwtService: JwtService;

  @Inject()
  private readonly globalService: GlobalService;

  /**
   * 生成token
   * @param session
   * @param expired
   */
  generateToken(session: CmsSession, expired: StringValue | number) {
    return this.jwtService.sign(session, {
      expiresIn: expired,
      algorithm: 'HS256',
      notBefore: 0, // 字段nbf
      issuer: 'http://localhost:5000', // 签发者,字段iss
      audience: 'CN.API', // 接收方（哪个服务用这个 token）,字段aud
      subject: session.adminId, // 主体（通常是用户 ID）,字段sub
    });
  }

  /**
   * 校验token
   * @param language
   * @param token
   */
  verifyToken(language: LanguageType, token: string) {
    try {
      return this.jwtService.verify(token, { algorithms: ['HS256'] });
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
