/**
 * Create by oliver.wu 2026/12/15
 */
import { Module } from '@nestjs/common';
import { UserTokenService } from '../services';
import { UserTokenSchemaModule } from '@/entities/modules';
import { UserTokenController } from '../controllers';

@Module({
  imports: [UserTokenSchemaModule],
  controllers: [UserTokenController],
  providers: [UserTokenService],
  exports: [UserTokenService],
})
export class UserTokenModule {}
