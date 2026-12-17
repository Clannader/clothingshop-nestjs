/**
 * Create by CC on 2022/7/26
 */
import { Module } from '@nestjs/common';
import { UserModule } from './user';
import { SystemModule } from './system';
import { LoginModule } from './login';
import { TestModule } from './test';
import { UploadFileModule } from './file';
import { GatewayModule } from './gateway';
import { DatabaseModule } from './database';
import { SamlAuthModule } from './saml';
import { ServerLogModule } from './logs';
import { RightsCodesModule, RightsGroupModule } from './rights';
import { SubRecordModule } from './subRecord';
import { MqttModule, MqttTestingModule } from './mqtt';
import { EmailModule } from './email';
import { UserTokenModule } from './token';

@Module({
  imports: [
    UserModule,
    SystemModule,
    LoginModule,
    TestModule,
    UploadFileModule,
    GatewayModule,
    DatabaseModule,
    SamlAuthModule,
    ServerLogModule,
    RightsCodesModule,
    RightsGroupModule,
    SubRecordModule,
    MqttModule,
    MqttTestingModule,
    EmailModule,
    UserTokenModule,
  ],
})
export class SwaggerModule {}
