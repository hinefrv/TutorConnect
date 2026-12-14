export type AudioFormat = {
  ext: 'webm' | 'ogg' | 'm4a' | 'wav' | 'mp3';
  mime: string;
};

/** Recognises the containers browsers record to, from the file's first bytes. */
export function detectAudioFormat(data: Buffer): AudioFormat | null {
  if (data.length < 12) return null;
  const ascii = (start: number, end: number) =>
    data.toString('latin1', start, end);
  if (data.readUInt32BE(0) === 0x1a45dfa3) {
    return { ext: 'webm', mime: 'audio/webm' }; // Chrome, Edge, Android
  }
  if (ascii(0, 4) === 'OggS') {
    return { ext: 'ogg', mime: 'audio/ogg' }; // Firefox
  }
  if (ascii(4, 8) === 'ftyp') {
    return { ext: 'm4a', mime: 'audio/mp4' }; // Safari, iOS
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') {
    return { ext: 'wav', mime: 'audio/wav' };
  }
  if (
    ascii(0, 3) === 'ID3' ||
    (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)
  ) {
    return { ext: 'mp3', mime: 'audio/mpeg' };
  }
  return null;
}

export function isSupportedAudio(data: Buffer) {
  return detectAudioFormat(data) !== null;
}
