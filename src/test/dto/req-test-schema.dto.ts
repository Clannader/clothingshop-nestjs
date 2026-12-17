// import { TestSchemaDto } from './test-schema.dto';
import { Expose } from 'class-transformer';
import { IsDefined, IsNumber, IsString } from 'class-validator';

export class ReqTestSchemaDto {
  /**
   * 测试字段
   */
  @Expose()
  @IsDefined()
  @IsString()
  testField: string;

  /**
   * 测试字段2
   */
  @Expose()
  @IsDefined()
  @IsString()
  sessionId: string;

  /**
   * 测试数字
   */
  @Expose()
  @IsDefined()
  @IsNumber()
  testNumber: number;

  /**
   * 测试对象
   * 如果是post 请求就可以转换成对象,如果是get 请求那么就会把对象的字段拆分
   */
  // testObject: TestSchemaDto;
}
