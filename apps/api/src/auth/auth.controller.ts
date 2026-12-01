import { BadRequestException, Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from './auth.decorators';
import { AuthService } from './auth.service';
import { LoginDto } from './login.dto';

@ApiTags('Auth')
@Controller('v1/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ operationId: 'login' })
  login(@Body() data: LoginDto) {
    const account = data.account ?? data.email;
    if (!account?.trim() || (data.account !== undefined && data.email !== undefined)) throw new BadRequestException('请输入一个工号或系统账号');
    return this.auth.loginLocal(account, data.password, data.tenantSlug);
  }
}
