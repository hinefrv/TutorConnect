import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UserRole, UserStatus } from '@prisma/client';
import { AssistantToolsService } from './assistant-tools.service';
import { SUGGESTION_MARKER } from './assistant.prompt';
import { ChatDto } from './dto/chat.dto';
import { SuggestionFilter } from './suggestion-filter';

const user = (role: UserRole) => ({
  id: 'user-1',
  email: 'a@test.local',
  role,
  status: UserStatus.ACTIVE,
});

describe('assistant tool permissions', () => {
  const bookings = { listMine: jest.fn().mockResolvedValue([]) };
  const service = new AssistantToolsService(
    {} as never,
    {} as never,
    {} as never,
    bookings as never,
    {} as never,
    {} as never,
  );
  const names = (role: UserRole | null) =>
    service
      .definitionsFor(role ? user(role) : null)
      .map((item) => item.name)
      .filter((name) => name.startsWith('get_my_'));

  it('offers personal tools according to the session role only', () => {
    expect(names(null)).toEqual([]);
    expect(names(UserRole.ADMIN)).toEqual([]);
    expect(names(UserRole.STUDENT)).toEqual([
      'get_my_bookings',
      'get_my_payments',
    ]);
    expect(names(UserRole.TUTOR)).toContain('get_my_tutor_account');
  });

  it('refuses a personal tool the caller was not offered', async () => {
    const result = await service.run(
      'get_my_bookings',
      {},
      { user: null, seenTutors: new Map() },
    );

    expect(result).toHaveProperty('error');
    expect(bookings.listMine).not.toHaveBeenCalled();
  });

  it('reads bookings for the session user, ignoring ids from the model', async () => {
    const student = user(UserRole.STUDENT);
    await service.run(
      'get_my_bookings',
      { studentId: 'someone-else' },
      { user: student, seenTutors: new Map() },
    );

    expect(bookings.listMine).toHaveBeenCalledWith(student);
  });
});

describe('SuggestionFilter', () => {
  const run = (chunks: string[]) => {
    let streamed = '';
    const filter = new SuggestionFilter((text) => (streamed += text));
    chunks.forEach((chunk) => filter.push(chunk));
    return { ...filter.finish(), streamed };
  };

  it('never streams the marker, even when split across chunks', () => {
    const text = `Xin chào\n${SUGGESTION_MARKER} A | B | C`;
    const result = run([...text]);

    expect(result.streamed).toBe('Xin chào\n');
    expect(result.suggestions).toEqual(['A', 'B', 'C']);
  });

  it('keeps ordinary brackets', () => {
    expect(run(['Xem [1] và [[']).streamed).toBe('Xem [1] và [[');
  });
});

describe('ChatDto', () => {
  const errors = async (body: unknown) =>
    (await validate(plainToInstance(ChatDto, body))).length;

  it('rejects forged roles, oversized input and too much history', async () => {
    const message = { role: 'user', content: 'hi' };

    expect(await errors({ messages: [message] })).toBe(0);
    expect(await errors({ messages: [{ ...message, role: 'system' }] })).toBe(
      1,
    );
    expect(
      await errors({ messages: [{ ...message, content: 'x'.repeat(4001) }] }),
    ).toBe(1);
    expect(await errors({ messages: Array(21).fill(message) })).toBe(1);
  });
});
