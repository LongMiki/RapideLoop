from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg

HERE = Path(__file__).parent
OUT = HERE / "out"
FRAMES = OUT / "frames-4k"
AUDIO = OUT / "soundtrack.wav"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()


def run(command: list[str]) -> None:
    print(" ".join(command))
    subprocess.run(command, check=True)


def main() -> None:
    if not FRAMES.exists() or not AUDIO.exists():
        raise SystemExit("Run the frame render and audio generation first.")
    master = OUT / "RapideLoop-60s-4K.mp4"
    preview = OUT / "RapideLoop-60s-1080p.mp4"
    common_video = [
        "-c:v", "libx264", "-preset", "slow", "-crf", "17",
        "-pix_fmt", "yuv420p", "-color_range", "tv",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
    ]
    run([
        FFMPEG, "-y",
        "-framerate", "30", "-start_number", "0", "-i", str(FRAMES / "frame-%05d.jpg"),
        "-i", str(AUDIO),
        *common_video,
        "-c:a", "aac", "-b:a", "256k", "-ar", "48000",
        "-movflags", "+faststart", "-shortest",
        "-metadata", "title=RapideLoop 产品介绍",
        "-metadata", "comment=60s product film · demo data · local-first",
        str(master),
    ])
    run([
        FFMPEG, "-y", "-i", str(master),
        "-vf", "scale=1920:1080:flags=lanczos",
        *common_video,
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-movflags", "+faststart",
        "-metadata", "title=RapideLoop 产品介绍",
        "-metadata", "comment=60s product film · demo data · local-first",
        str(preview),
    ])
    print("wrote", master)
    print("wrote", preview)


if __name__ == "__main__":
    main()
