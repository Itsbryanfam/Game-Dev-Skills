"""Token counting used to length-match placebos. Uses tiktoken when installed."""

import re

_enc = None


def _encoder():
    global _enc
    if _enc is None:
        try:
            import tiktoken

            _enc = tiktoken.get_encoding("o200k_base")
        except Exception:
            _enc = False
    return _enc


def count_tokens(text: str) -> int:
    enc = _encoder()
    if enc:
        return len(enc.encode(text))
    # Fallback: roughly one token per word piece of up to 4 characters.
    return sum(max(1, (len(w) + 3) // 4) for w in re.findall(r"\w+|[^\w\s]", text))


def tokenizer_name() -> str:
    return "tiktoken/o200k_base" if _encoder() else "approx-wordpiece"
