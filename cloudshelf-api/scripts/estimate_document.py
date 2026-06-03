import argparse
import math
import re
from io import BytesIO
from pathlib import Path


def extract_text(file_path: Path) -> tuple[str, str]:
    suffix = file_path.suffix.lower()
    raw = file_path.read_bytes()

    if suffix == ".pdf":
        try:
            from pypdf import PdfReader

            reader = PdfReader(BytesIO(raw))
            text = "\n".join(page.extract_text() or "" for page in reader.pages)
            return text, f"actual PDF text extraction, pages={len(reader.pages)}"
        except Exception as exc:
            estimated_chars = max(1, int(len(raw) * 0.35))
            return "x" * estimated_chars, f"size-based PDF estimate, pypdf unavailable or failed: {exc}"

    return raw.decode("utf-8", errors="ignore"), "actual text extraction"


def count_chunks(text: str, chunk_size: int, overlap: int) -> int:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return 0
    if chunk_size <= overlap:
        raise ValueError("chunk size must be greater than overlap")
    return max(1, math.ceil(max(0, len(cleaned) - overlap) / (chunk_size - overlap)))


def estimate_seconds(chunks: int) -> tuple[int, int]:
    # The worker embeds chunks sequentially. This intentionally stays broad
    # because Bedrock latency varies by region load and account limits.
    low = max(10, int(chunks * 0.35))
    high = max(20, int(chunks * 1.2))
    return low, high


def main() -> None:
    parser = argparse.ArgumentParser(description="Estimate CloudShelf document chunking cost/time.")
    parser.add_argument("file", type=Path)
    parser.add_argument("--chunk-size", default=1200, type=int)
    parser.add_argument("--overlap", default=180, type=int)
    args = parser.parse_args()

    text, mode = extract_text(args.file)
    cleaned = re.sub(r"\s+", " ", text).strip()
    chunks = count_chunks(text, args.chunk_size, args.overlap)
    low, high = estimate_seconds(chunks)

    print(f"file: {args.file}")
    print(f"mode: {mode}")
    print(f"characters: {len(cleaned)}")
    print(f"estimated_chunks: {chunks}")
    print(f"estimated_embedding_calls: {chunks}")
    print(f"rough_worker_time: {low}-{high}s")


if __name__ == "__main__":
    main()
