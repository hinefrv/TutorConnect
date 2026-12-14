import { NestExpressApplication } from '@nestjs/platform-express';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Anthropic from '@anthropic-ai/sdk';
import { readdirSync, readFileSync } from 'fs';
import request from 'supertest';
import { App } from 'supertest/types';
import { MAX_AUDIO_BYTES } from './speech.service';
import { SpeechModule } from './speech.module';

const wav = Buffer.concat([
  Buffer.from('RIFF\0\0\0\0WAVE', 'latin1'),
  Buffer.alloc(64),
]);

describe('speech to text endpoint', () => {
  let app: INestApplication;
  let fetchMock: jest.SpyInstance;
  let client = 0;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SpeechModule],
    }).compile();
    app = moduleRef.createNestApplication();
    // The tests pose as different clients, as a trusted proxy would report them.
    (app as NestExpressApplication).set('trust proxy', 1);
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        Response.json({ text: 'xin chào', language: 'vi', duration: 1.2 }),
      );
  });
  afterEach(() => {
    delete process.env.STT_API_KEY;
    delete process.env.STT_API_URL;
    delete process.env.STT_CLOUD_MODEL;
    jest.restoreAllMocks();
  });

  // Each test is its own client so the rate limit does not leak between them.
  const send = (audio: Buffer, ip = `10.0.0.${++client}`) =>
    request(app.getHttpServer() as App)
      .post('/speech/transcriptions')
      .set('x-forwarded-for', ip)
      .attach('audio', audio, 'voice.wav');

  it('returns the transcript and only talks to the local speech service', async () => {
    const anthropic = jest.spyOn(Anthropic.prototype, 'request');

    const response = await send(wav).expect(200);

    expect(response.body).toEqual({
      text: 'xin chào',
      language: 'vi',
      duration: 1.2,
    });
    expect(anthropic).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      'http://127.0.0.1:8001/transcribe',
    ]);
  });

  it('has no source dependency on the language model', () => {
    const sources = readdirSync(__dirname)
      .filter((name) => !name.endsWith('.spec.ts'))
      .map((name) => readFileSync(`${__dirname}/${name}`, 'utf8'))
      .join('\n');

    expect(sources).not.toMatch(/anthropic|assistant\.service/i);
  });

  it('rejects files that are not audio before calling the service', async () => {
    await send(Buffer.from('just some plain text, not audio')).expect(415);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects oversized uploads', async () => {
    await send(Buffer.alloc(MAX_AUDIO_BYTES + 1)).expect(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('passes on "no speech" with a message the user understands', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ detail: 'no_speech' }, { status: 422 }),
    );

    const response = await send(wav).expect(422);

    expect((response.body as { message: string }).message).toContain(
      'Không nghe thấy',
    );
  });

  it('answers 503 when the speech service is down', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await send(wav).expect(503);
  });

  it('limits how often one client can ask', async () => {
    for (let i = 0; i < 10; i += 1) {
      fetchMock.mockResolvedValue(Response.json({ text: 'a' }));
      await send(wav, '10.9.9.9').expect(200);
    }
    await send(wav, '10.9.9.9').expect(429);
  });

  it('uses cloud Whisper API when STT_API_KEY is configured', async () => {
    process.env.STT_API_KEY = 'gsk_test_key';
    process.env.STT_API_URL =
      'https://api.groq.com/openai/v1/audio/transcriptions';
    process.env.STT_CLOUD_MODEL = 'whisper-large-v3-turbo';
    fetchMock.mockResolvedValue(
      Response.json({
        text: '  Tìm gia sư Toán lớp 10  ',
        language: 'Vietnamese',
        duration: 2.5,
        segments: [
          {
            start: 0,
            end: 2.5,
            text: 'Tìm gia sư Toán lớp 10',
            avg_logprob: -0.2,
            no_speech_prob: 0.01,
          },
        ],
      }),
    );

    const response = await send(wav).expect(200);

    expect(response.body).toEqual({
      text: 'Tìm gia sư Toán lớp 10',
      language: 'vi',
      duration: 2.5,
    });
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(calledUrl).toBe(
      'https://api.groq.com/openai/v1/audio/transcriptions',
    );
    expect((calledInit.headers as Record<string, string>).authorization).toBe(
      'Bearer gsk_test_key',
    );
    expect(calledInit.body).toBeInstanceOf(FormData);
  });

  it('maps empty cloud transcript to 422 and upstream rate limit to 429', async () => {
    process.env.STT_API_KEY = 'gsk_test_key';
    process.env.STT_API_URL =
      'https://api.groq.com/openai/v1/audio/transcriptions';
    fetchMock.mockResolvedValueOnce(
      Response.json({ text: '   ', duration: 1 }),
    );
    await send(wav).expect(422);

    fetchMock.mockResolvedValueOnce(
      Response.json({ error: { message: 'rate limit' } }, { status: 429 }),
    );
    await send(wav).expect(429);
  });
});
