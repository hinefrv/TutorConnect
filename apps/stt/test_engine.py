"""Run with: python -m unittest -v   (set STT_TEST_AUDIO to a speech file for the offline test)."""

import io
import os
import socket
import unittest
import wave
from unittest import mock

import numpy as np

import engine


def wav(samples: np.ndarray) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(engine.SAMPLE_RATE)
        file.writeframes(samples.astype(np.int16).tobytes())
    return buffer.getvalue()


class EngineTest(unittest.TestCase):
    def assert_code(self, data: bytes, code: str):
        with self.assertRaises(engine.AudioError) as caught:
            engine.transcribe(data)
        self.assertEqual(caught.exception.code, code)

    def test_silence_has_no_speech(self):
        self.assert_code(wav(np.zeros(3 * engine.SAMPLE_RATE)), "no_speech")

    def test_noise_has_no_speech(self):
        noise = np.random.default_rng(1).normal(0, 800, 3 * engine.SAMPLE_RATE)
        self.assert_code(wav(noise), "no_speech")

    def test_rejects_files_that_are_not_audio(self):
        self.assert_code(b"this is not audio" * 100, "unreadable")

    def test_rejects_long_recordings(self):
        self.assert_code(wav(np.zeros(int((engine.MAX_SECONDS + 2) * engine.SAMPLE_RATE))), "too_long")

    @unittest.skipUnless(os.getenv("STT_TEST_AUDIO"), "STT_TEST_AUDIO is not set")
    def test_transcribes_without_any_network_connection(self):
        def refuse(*args, **kwargs):
            raise AssertionError(f"speech recognition tried to connect: {args}")

        with open(os.environ["STT_TEST_AUDIO"], "rb") as file:
            data = file.read()
        with mock.patch.object(socket.socket, "connect", refuse), mock.patch.object(
            socket.socket, "connect_ex", refuse
        ), mock.patch.object(socket, "getaddrinfo", refuse):
            engine._model = None  # load from the local cache while offline too
            result = engine.transcribe(data)
        self.assertEqual(result["language"], "vi")
        self.assertGreater(len(result["text"].split()), 5)


if __name__ == "__main__":
    unittest.main()
