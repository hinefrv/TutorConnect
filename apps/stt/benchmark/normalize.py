"""Text normalisation used only for scoring, identically for every model.

Vietnamese tone marks and letters are kept: a wrong accent is a wrong word.
"""

import re
import unicodedata

DIGITS = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"]
TONES = "̣̀́̃̉"  # huyền, sắc, ngã, hỏi, nặng


def _under_thousand(number: int, full: bool) -> list[str]:
    hundreds, rest = divmod(number, 100)
    tens, ones = divmod(rest, 10)
    words = []
    if hundreds or full:
        words += [DIGITS[hundreds], "trăm"]
    if tens == 0:
        if ones:
            words += (["linh"] if words else []) + [DIGITS[ones]]
        return words
    words += ["mười"] if tens == 1 else [DIGITS[tens], "mươi"]
    if ones:
        if ones == 1 and tens > 1:
            words.append("mốt")
        elif ones == 5:
            words.append("lăm")
        else:
            words.append(DIGITS[ones])
    return words


def number_to_words(number: int) -> str:
    if number == 0:
        return DIGITS[0]
    if number >= 10**12:
        return " ".join(DIGITS[int(d)] for d in str(number))
    words: list[str] = []
    for size, name in ((10**9, "tỷ"), (10**6, "triệu"), (1000, "nghìn"), (1, "")):
        group, number = divmod(number, size)
        if group:
            words += _under_thousand(group, full=bool(words))
            if name:
                words.append(name)
    return " ".join(words)


def _tone_last(word: str) -> str:
    """Spells "hoà/hòa", "thuỷ/thủy", "khoẻ/khỏe" the same way."""
    decomposed = unicodedata.normalize("NFD", word)
    tone = next((c for c in decomposed if c in TONES), "")
    bare = decomposed.replace(tone, "") if tone else decomposed
    match = re.search(r"(oa|oe|uy)$", bare)
    if not tone or not match or bare[: match.start()].endswith("q"):
        return word
    return unicodedata.normalize("NFC", bare + tone)


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFC", text).lower()
    text = re.sub(r"(?<=\d)[.\s](?=\d{3}\b)", "", text)  # 300.000 -> 300000
    text = text.replace("%", " phần trăm ")
    text = re.sub(r"\d+", lambda m: f" {number_to_words(int(m.group()))} ", text)
    text = re.sub(r"[^\w\s]|_", " ", text)
    words = [_tone_last(word) for word in text.split()]
    # Regional variants of the same spoken word.
    same = {"ngàn": "nghìn", "lẻ": "linh", "tỉ": "tỷ"}
    return " ".join(same.get(word, word) for word in words)
