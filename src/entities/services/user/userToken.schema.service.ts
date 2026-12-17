/**
 * Create by oliver.wu 2026/12/15
 */
/**
 * Create by oliver.wu 2024/9/19
 */
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';

import { UserToken } from '../../schema';
import type { UserTokenModel } from '../../schema';

@Injectable()
export class UserTokenSchemaService {
  @InjectModel(UserToken.name)
  private readonly userTokenModel: UserTokenModel;

  getModel() {
    return this.userTokenModel;
  }
}
