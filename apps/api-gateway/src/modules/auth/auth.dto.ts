import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @IsString()
  @MinLength(1)
  @MaxLength(254)
  @ApiProperty({
    example: 'EMP-000002',
    description: 'NIK (case-insensitive, leading zeros optional) or email.',
  })
  identifier!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  @ApiProperty({ example: 'FictionalPassword123!', maxLength: 128 })
  password!: string;
}

export class PasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  @ApiProperty({ example: 'FictionalPassword123!' })
  currentPassword!: string;

  @IsString()
  @ApiProperty({
    example: 'AnotherFictionalPassword123!',
    minLength: 8,
    maxLength: 128,
    description: 'Must differ from the current password.',
  })
  newPassword!: string;
}
