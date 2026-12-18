import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  Logger,
  Post,
  ServiceUnavailableException,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto, PasswordDto, TokenDto } from './auth.dto';

@Controller('internal/auth')
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: () =>
      new HttpException({ code: 'VALIDATION_FAILED' }, 400),
  }),
)
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(private readonly auth: AuthService) {}

  private async run<T>(operation: () => Promise<T>) {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      // Dependency failures and bugs both surface as 503; the log keeps them apart.
      this.logger.error(error);
      throw new ServiceUnavailableException();
    }
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() body: LoginDto) {
    return this.run(() => this.auth.login(body.identifier, body.password));
  }

  @Post('resolve')
  @HttpCode(200)
  resolve(@Body() body: TokenDto) {
    return this.run(() => this.auth.resolve(body.token));
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Body() body: TokenDto) {
    return this.run(() => this.auth.logout(body.token));
  }

  @Post('password')
  @HttpCode(200)
  password(@Body() body: PasswordDto) {
    return this.run(() =>
      this.auth.password(body.token, body.currentPassword, body.newPassword),
    );
  }
}
