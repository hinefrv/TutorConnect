/** Recognises the containers browsers record to, from the file's first bytes. */
export function isSupportedAudio(data: Buffer) {
  if (data.length < 12) return false;
  const ascii = (start: number, end: number) =>
    data.toString('latin1', start, end);
  return (
    data.readUInt32BE(0) === 0x1a45dfa3 || // WebM (Chrome, Edge, Android)
    ascii(0, 4) === 'OggS' || // Ogg (Firefox)
    ascii(4, 8) === 'ftyp' || // MP4 / M4A (Safari, iOS)
    (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') ||
    ascii(0, 3) === 'ID3' // MP3
  );
}
