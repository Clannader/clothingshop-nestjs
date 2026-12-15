/**
 * Create by oliver.wu 2026/12/15
 */
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserToken, UserTokenSchema } from '../../schema';
import { UserTokenSchemaService } from '../../services';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: UserToken.name, schema: UserTokenSchema },
    ]),
  ],
  providers: [UserTokenSchemaService],
  exports: [UserTokenSchemaService],
})
export class UserTokenSchemaModule {}
