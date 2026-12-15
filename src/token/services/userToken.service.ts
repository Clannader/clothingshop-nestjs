/**
 * Create by oliver.wu 2026/12/15
 */
import { Injectable, Inject } from '@nestjs/common';
import { CommonResult, DeleteResultDto } from '@/common/dto';
import { UserTokenSchemaService } from '@/entities/services';
import { UserToken, UserTokenDocument } from '@/entities/schema';

@Injectable()
export class UserTokenService {
  generateToken() {}

  deleteToken() {}

  modifyToken() {}
}
