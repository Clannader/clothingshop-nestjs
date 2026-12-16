/**
 * Create by oliver.wu 2026/12/15
 */
import { Controller, Post, UseGuards, Inject } from '@nestjs/common';
import { ApiOperation } from '@andybeat/swagger';
import {
  ApiCommon,
  ApiCustomResponse,
  ApiTagsController,
} from '@/common/decorator';
import { UserTokenService } from '../services';
import { SessionGuard } from '@/guard';
import { RespUserTokenGenerateDto } from '../dto';

@ApiCommon()
@UseGuards(SessionGuard)
@Controller('/cms/api/userToken')
@ApiTagsController('UserTokenController', '获取用户凭证')
export class UserTokenController {
  @Inject()
  private readonly userTokenService: UserTokenService;

  @Post('/generate')
  @ApiOperation({
    summary: '生成一个用户凭证',
    description: '生成一个用户凭证',
  })
  @ApiCustomResponse({
    type: RespUserTokenGenerateDto,
  })
  generateToken() {
    // TODO 可能要写一个Guards,无法使用Token验证获取token
    const resp = new RespUserTokenGenerateDto();
    resp.token = this.userTokenService.generateToken();
    return resp;
  }
}
