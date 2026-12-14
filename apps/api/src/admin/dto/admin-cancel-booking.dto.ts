import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { SanitizeText } from '../../common/sanitize';

export class AdminCancelBookingDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  @SanitizeText()
  reason!: string;
}
