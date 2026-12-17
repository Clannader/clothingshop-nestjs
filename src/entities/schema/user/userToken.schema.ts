/**
 * Create by oliver.wu 2026/12/15
 * 用户Token表
 */
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Model, HydratedDocument } from 'mongoose';
import { saveUserNameExp } from '@/common';

@Schema()
export class UserToken {
  @Prop({
    type: String,
    required: true,
    trim: true,
    match: saveUserNameExp,
  })
  adminId: string; // 登录时的管理员ID,唯一

  @Prop({
    type: String,
    required: true,
    trim: true,
  })
  adminName: string; // 管理员的名字

  @Prop({
    type: [String],
    required: true,
  })
  shopId: string[]; // 所属的店铺ID集合或者店铺组

  @Prop({
    type: [String],
    default: [],
  })
  rights: string[]; // 权限代码集合或者权限组

  @Prop({
    type: String,
  })
  email: string; // 邮箱地址,修改逻辑可以为空,但是不能重复,并且符合邮箱格式

  @Prop({
    type: String,
  })
  tokenId: string; // Token Id

  @Prop({
    type: String,
  })
  tokenName: string; // Token 名字

  @Prop({
    type: String,
  })
  digest: string; // Token Digest

  @Prop({
    type: String,
  })
  prefix: string; // Token 前缀

  @Prop({
    type: Date,
  })
  createDate: Date; // Token创建时间

  @Prop({
    type: Date,
  })
  expireTime: Date; // Token有效期

  @Prop({
    type: Date,
  })
  modifyDate: Date; // 上一次修改Token的时间

  @Prop({
    type: Date,
  })
  loginTime: Date; // Token登录时间
}
export type UserTokenDocument = HydratedDocument<UserToken>;
export const UserTokenSchema = SchemaFactory.createForClass(UserToken);

UserTokenSchema.statics.getAliasName = function () {
  return 'CmsUserToken';
};

export interface UserTokenModel extends Model<UserToken> {
  getAliasName(): string;
}
