"""Generate the 60-second RapideLoop soundtrack and sound design.

Everything here is original synthesis: soft harmonic pads, a low root,
sparse glass plucks, paper/UI ticks, whooshes and sub hits. The cue times
follow the 21-shot cut in docs/宣发/RapideLoop-60s产品介绍片制作文件.md.
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, sosfilt

SR = 48000
DURATION = 60
N = SR * DURATION
OUT_DIR = Path(__file__).parent / "out"
OUT_DIR.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(20261224)

# ---------------------------------------------------------------------------
# Utility helpers
# ---------------------------------------------------------------------------

def db_to_amp(db: float) -> float:
    return 10 ** (db / 20)


def pan_gains(pan: float) -> tuple[float, float]:
    theta = (max(-1.0, min(1.0, pan)) + 1.0) * math.pi / 4
    return math.cos(theta), math.sin(theta)


def add_mono(buffer: np.ndarray, signal: np.ndarray, start: float, gain: float = 1.0, pan: float = 0.0) -> None:
    start_index = int(round(start * SR))
    if start_index >= buffer.shape[0]:
        return
    end_index = min(buffer.shape[0], start_index + len(signal))
    if end_index <= start_index:
        return
    local = signal[: end_index - start_index]
    left, right = pan_gains(pan)
    buffer[start_index:end_index, 0] += local * gain * left
    buffer[start_index:end_index, 1] += local * gain * right


def add_stereo(buffer: np.ndarray, signal: np.ndarray, start: float, gain: float = 1.0) -> None:
    start_index = int(round(start * SR))
    if start_index >= buffer.shape[0]:
        return
    end_index = min(buffer.shape[0], start_index + signal.shape[0])
    if end_index <= start_index:
        return
    buffer[start_index:end_index] += signal[: end_index - start_index] * gain


def smooth_envelope(n: int, attack: float, release: float) -> np.ndarray:
    attack_n = max(1, min(n, int(attack * SR)))
    release_n = max(1, min(n, int(release * SR)))
    env = np.ones(n, dtype=np.float64)
    if attack_n > 1:
        ramp = 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, attack_n))
        env[:attack_n] = ramp
    if release_n > 1:
        ramp = 0.5 + 0.5 * np.cos(np.linspace(0, math.pi, release_n))
        env[-release_n:] = ramp
    return env


def lowpass(signal: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    sos = butter(order, cutoff, btype="low", fs=SR, output="sos")
    return sosfilt(sos, signal)


def highpass(signal: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    sos = butter(order, cutoff, btype="high", fs=SR, output="sos")
    return sosfilt(sos, signal)


def bandpass(signal: np.ndarray, low: float, high: float, order: int = 2) -> np.ndarray:
    sos = butter(order, [low, high], btype="band", fs=SR, output="sos")
    return sosfilt(sos, signal)


def seconds(length: float) -> np.ndarray:
    return np.arange(int(round(length * SR)), dtype=np.float64) / SR


# ---------------------------------------------------------------------------
# Buses
# ---------------------------------------------------------------------------

pad_bus = np.zeros((N, 2), dtype=np.float64)
bass_bus = np.zeros((N, 2), dtype=np.float64)
pluck_bus = np.zeros((N, 2), dtype=np.float64)
sfx_bus = np.zeros((N, 2), dtype=np.float64)
air_bus = np.zeros((N, 2), dtype=np.float64)

# ---------------------------------------------------------------------------
# Harmonic bed
# ---------------------------------------------------------------------------

# note name -> frequency (A4 = 440)
NOTE = {
    "D1": 36.708, "D2": 73.416, "A2": 110.0, "D3": 146.832, "F3": 174.614, "A3": 220.0, "E4": 329.628,
    "F2": 87.307, "C2": 65.406, "C3": 130.813, "C4": 261.626, "Bb1": 58.270, "Bb2": 116.541, "D4": 293.665,
    "A4": 440.0, "G3": 195.998, "E5": 659.255, "G4": 391.995, "F4": 349.228, "C5": 523.251,
    "D5": 587.330, "F5": 698.456, "G5": 783.991, "A5": 880.0, "D6": 1174.659, "C6": 1046.502
}

CHORDS = [
    (0.0, 10.2, ["D2", "A2", "D3", "F3", "A3", "E4"], "D2"),
    (10.2, 18.0, ["F2", "C3", "A3", "C4", "E4"], "F2"),
    (18.0, 23.2, ["Bb2", "F3", "D4", "A4"], "Bb1"),
    (23.2, 28.0, ["C3", "G3", "D4", "E4"], "C2"),
    (28.0, 34.0, ["D2", "A2", "D3", "F3", "C4", "E4"], "D2"),
    (34.0, 38.0, ["Bb2", "F3", "D4", "A4"], "Bb1"),
    (38.0, 43.0, ["F2", "C3", "A3", "C4", "E4"], "F2"),
    (43.0, 46.0, ["C3", "G3", "D4", "E4"], "C2"),
    (46.0, 54.0, ["F2", "C3", "A3", "C4", "G4"], "F2"),
    (54.0, 60.0, ["F2", "C3", "A3", "C4", "E4", "G4"], "F2"),
]


def make_pad(notes: list[str], start: float, end: float) -> None:
    segment_start = max(0.0, start - 0.32)
    segment_end = min(DURATION, end + 0.32)
    length = segment_end - segment_start
    t = seconds(length)
    envelope = smooth_envelope(len(t), min(1.25, length * 0.45), min(1.35, length * 0.45))
    for index, note in enumerate(notes):
        base = NOTE[note]
        for voice, detune in enumerate((-0.0017, 0.0017)):
            frequency = base * (1.0 + detune)
            phase = rng.uniform(0, math.tau)
            # warm additive harmonic pad: fundamental, a touch of octave and fifth
            tone = (
                np.sin(math.tau * frequency * t + phase)
                + 0.16 * np.sin(math.tau * frequency * 2 * t + phase * 0.7 + 0.6)
                + 0.065 * np.sin(math.tau * frequency * 3 * t + phase * 0.4 + 1.3)
                + 0.025 * np.sin(math.tau * frequency * 4 * t + phase * 0.2 + 0.2)
            )
            tone *= 1.0 + 0.055 * np.sin(math.tau * (0.075 + index * 0.012) * t + index)
            tone = lowpass(tone, 1500 if base < 250 else 1900, 2)
            tone *= envelope
            pan = -0.34 + (index / max(1, len(notes) - 1)) * 0.68 + (-0.10 if voice == 0 else 0.10)
            add_mono(pad_bus, tone, segment_start, 0.047, pan)


def make_bass(note: str, start: float, end: float) -> None:
    segment_start = max(0.0, start - 0.25)
    segment_end = min(DURATION, end + 0.25)
    t = seconds(segment_end - segment_start)
    envelope = smooth_envelope(len(t), 0.8, 0.95)
    f = NOTE[note]
    tone = (
        np.sin(math.tau * f * t)
        + 0.28 * np.sin(math.tau * 2 * f * t + 0.4)
        + 0.09 * np.sin(math.tau * 3 * f * t + 1.1)
    )
    tone = lowpass(tone, 210, 2)
    tone *= envelope
    add_stereo(bass_bus, np.stack([tone, tone], axis=1), segment_start, 0.14)


for chord_start, chord_end, notes, bass in CHORDS:
    make_pad(notes, chord_start, chord_end)
    make_bass(bass, chord_start, chord_end)

# Air / room tone: filtered noise with slow breathing, very low in the mix.
air_noise = rng.normal(0, 1, (N, 2))
air_noise[:, 0] = highpass(lowpass(air_noise[:, 0], 2600, 2), 180, 2)
air_noise[:, 1] = highpass(lowpass(air_noise[:, 1], 2600, 2), 180, 2)
air_envelope = 0.55 + 0.20 * np.sin(math.tau * 0.055 * np.arange(N) / SR + 0.8)
air_noise *= air_envelope[:, None]
air_bus += air_noise * 0.0075


# ---------------------------------------------------------------------------
# Plucks / glass tones
# ---------------------------------------------------------------------------

def add_pluck(start: float, frequency: float, gain: float, pan: float, decay: float = 0.7,
              bright: float = 0.75, duration: float = 2.4) -> None:
    t = seconds(duration)
    envelope = (1.0 - np.exp(-t / 0.006)) * np.exp(-t / decay)
    # glassy, slowly disintegrating partials
    tone = np.zeros_like(t)
    partials = [
        (1.0, 1.0, 1.0),
        (2.01, 0.24 * bright, 0.45),
        (3.02, 0.11 * bright, 0.26),
        (4.07, 0.055 * bright, 0.16),
        (5.12, 0.022 * bright, 0.10),
    ]
    for ratio, amplitude, short_decay in partials:
        tone += amplitude * np.sin(math.tau * frequency * ratio * t + ratio) * np.exp(-t * (1.0 - short_decay) * 0.7)
    tone *= envelope
    tone = lowpass(tone, 7000, 2)
    add_mono(pluck_bus, tone, start, gain, pan)
    add_mono(pluck_bus, tone, start + 0.014, gain * 0.16, -pan)


def add_tick(start: float, gain: float = 0.085, pan: float = 0.0, frequency: float = 2400.0,
             decay: float = 0.016, duration: float = 0.075) -> None:
    t = seconds(duration)
    envelope = np.exp(-t / decay)
    tone = (
        np.sin(math.tau * frequency * t)
        + 0.33 * np.sin(math.tau * frequency * 1.49 * t + 0.4)
        + 0.12 * np.sin(math.tau * frequency * 2.17 * t + 1.2)
    ) * envelope
    tone = highpass(tone, 900, 2)
    click = rng.normal(0, 1, len(t)) * np.exp(-t / 0.006)
    click = highpass(click, 1800, 2)
    add_mono(sfx_bus, tone + click * 0.35, start, gain, pan)


def add_confirm(start: float, gain: float = 0.11, pan: float = 0.0) -> None:
    add_tick(start, gain * 0.8, pan, 1800, 0.018, 0.09)
    add_tick(start + 0.055, gain * 0.65, pan, 2420, 0.016, 0.08)


def add_sub_hit(start: float, gain: float = 0.27, sweep_from: float = 78.0, sweep_to: float = 44.0,
                decay: float = 0.48, duration: float = 2.0) -> None:
    t = seconds(duration)
    f = sweep_to + (sweep_from - sweep_to) * np.exp(-t / 0.2)
    phase = math.tau * np.cumsum(f) / SR
    envelope = (1.0 - np.exp(-t / 0.005)) * np.exp(-t / decay)
    tone = np.sin(phase) * envelope
    add_stereo(sfx_bus, np.stack([tone, tone], axis=1), start, gain)
    # short, low-passed noisy transient
    noise = rng.normal(0, 1, len(t)) * np.exp(-t / 0.055)
    noise = lowpass(noise, 340, 2)
    add_stereo(sfx_bus, np.stack([noise, noise], axis=1), start, gain * 0.16)


def add_whoosh(start: float, duration: float, gain: float = 0.14, direction: str = "up",
               low: float = 260, high: float = 3600, pan: float = 0.0) -> None:
    t = seconds(duration)
    noise = rng.normal(0, 1, len(t))
    low_band = bandpass(noise, low, 1100, 2)
    high_band = bandpass(noise, 1100, high, 2)
    progress = np.clip(t / duration, 0, 1)
    # slow-moving spectral blend; direction flips the tilt.
    if direction == "down":
        progress = 1.0 - progress
    blend = 0.25 + 0.75 * progress
    tone = low_band * (1 - blend) + high_band * blend
    envelope = np.sin(math.pi * np.clip(t / duration, 0, 1)) ** 1.6
    add_mono(sfx_bus, tone * envelope, start, gain, pan)


def add_scan(start: float, duration: float, gain: float = 0.10, pan: float = 0.0) -> None:
    t = seconds(duration)
    noise = rng.normal(0, 1, len(t))
    tone = bandpass(noise, 1100, 5200, 2)
    flutter = 0.55 + 0.45 * np.sin(math.tau * 9.0 * t + 0.4) * np.sin(math.tau * 0.7 * t)
    envelope = np.sin(math.pi * np.clip(t / duration, 0, 1)) ** 1.4
    sweep = np.sin(math.tau * (180 + 160 * t / duration) * t) * 0.14
    add_mono(sfx_bus, (tone * flutter + sweep) * envelope, start, gain, pan)


def add_paper(start: float, duration: float, gain: float = 0.06, pan: float = 0.0) -> None:
    t = seconds(duration)
    noise = rng.normal(0, 1, len(t))
    tone = bandpass(noise, 700, 4800, 2)
    envelope = np.sin(math.pi * np.clip(t / duration, 0, 1)) ** 1.3
    flutter = 0.45 + 0.35 * np.sin(math.tau * 6.3 * t + 0.2) + 0.20 * np.sin(math.tau * 11.7 * t + 0.9)
    add_mono(sfx_bus, tone * flutter * envelope, start, gain, pan)


def add_riser(start: float, duration: float, gain: float = 0.1, end_frequency: float = 620.0,
              start_frequency: float = 180.0) -> None:
    t = seconds(duration)
    sweep = start_frequency * (end_frequency / start_frequency) ** (t / duration)
    phase = math.tau * np.cumsum(sweep) / SR
    envelope = (t / duration) ** 2
    tone = np.sin(phase) * envelope
    noise = rng.normal(0, 1, len(t)) * envelope
    noise = bandpass(noise, 700, 5200, 2)
    add_stereo(sfx_bus, np.stack([tone * 0.55 + noise * 0.45, tone * 0.55 + noise * 0.45], axis=1), start, gain)


# ---------------------------------------------------------------------------
# Sparse musical glass motif (chord tones, never a busy melody)
# ---------------------------------------------------------------------------

opening_notes = [
    (0.58, "D4", 0.11, -0.28), (1.02, "F4", 0.10, 0.16), (1.46, "A4", 0.10, -0.08), (1.90, "C5", 0.09, 0.27),
    (2.52, "E5", 0.075, 0.06)
]
for start, note, gain, pan in opening_notes:
    add_pluck(start, NOTE[note], gain, pan, decay=0.75, bright=0.7)

add_pluck(3.64, NOTE["F5"], 0.075, 0.2, decay=0.8, bright=0.7)
add_pluck(5.16, NOTE["A4"], 0.06, -0.2, decay=0.65, bright=0.55)
add_pluck(6.46, NOTE["D5"], 0.065, 0.15, decay=0.6, bright=0.6)
add_pluck(7.74, NOTE["C5"], 0.07, -0.12, decay=0.65, bright=0.65)
add_pluck(9.02, NOTE["F4"], 0.08, 0.1, decay=0.75, bright=0.6)

add_pluck(10.75, NOTE["D4"], 0.09, 0.0, decay=0.9, bright=0.5)
add_pluck(13.76, NOTE["A5"], 0.055, -0.2, decay=0.9, bright=0.55)
add_pluck(16.40, NOTE["F5"], 0.05, 0.2, decay=0.85, bright=0.55)

add_pluck(18.35, NOTE["D5"], 0.065, -0.15, decay=0.55, bright=0.6)
add_pluck(19.66, NOTE["C5"], 0.065, 0.15, decay=0.6, bright=0.6)
add_pluck(21.34, NOTE["F4"], 0.06, 0.0, decay=0.7, bright=0.55)

add_pluck(34.42, NOTE["A4"], 0.075, -0.1, decay=0.8, bright=0.55)
add_pluck(36.34, NOTE["F4"], 0.06, 0.1, decay=0.9, bright=0.5)

add_pluck(38.22, NOTE["F4"], 0.06, -0.1, decay=0.85, bright=0.5)
add_pluck(39.12, NOTE["C5"], 0.055, 0.1, decay=0.85, bright=0.5)

# D2: the loop resolves upward through the F major / add9 chord.
for start, note, gain, pan in [
    (50.72, "F4", 0.06, -0.25), (51.28, "A4", 0.055, 0.2), (51.92, "C5", 0.06, -0.1),
    (52.63, "E5", 0.07, 0.22), (53.25, "G5", 0.06, -0.14)
]:
    add_pluck(start, NOTE[note], gain, pan, decay=1.0, bright=0.6, duration=2.6)

# Brand bloom / end card
for start, note, gain, pan in [
    (54.22, "F5", 0.065, -0.12), (54.58, "C6", 0.045, 0.18), (57.42, "C5", 0.035, -0.16)
]:
    add_pluck(start, NOTE[note], gain, pan, decay=1.2, bright=0.55, duration=2.8)


# ---------------------------------------------------------------------------
# Severity tones (four short signals, decreasing in pitch and brightness)
# ---------------------------------------------------------------------------

def add_severity(level: int, start: float, gain_scale: float = 1.0) -> None:
    tone = {
        1: (NOTE["D6"], 0.55, 0.90, 0.25),
        2: (NOTE["A5"], 0.55, 0.62, 0.20),
        3: (NOTE["F5"], 0.48, 0.38, 0.16),
        4: (NOTE["D5"], 0.42, 0.20, 0.12),
    }[level]
    frequency, decay, bright, gain = tone
    add_pluck(start, frequency, gain * gain_scale, (-0.2, 0.18, -0.08, 0.12)[level - 1],
              decay=decay, bright=bright, duration=1.8)
    add_tick(start, 0.028 * gain_scale, (-0.2, 0.18, -0.08, 0.12)[level - 1], 1900, 0.014, 0.06)


# C1 (28.0–30.8)
for i, level in enumerate((1, 2, 3, 4)):
    add_severity(level, 28.0 + i * 0.7, 1.0)

# C5 (43.0–46.0): II / III / IV only.
for i, level in enumerate((2, 3, 4)):
    add_severity(level, 43.0 + i, 0.85)


# ---------------------------------------------------------------------------
# Cue-level sound design
# ---------------------------------------------------------------------------

# A1: paper air and a soft tonal arrival
add_paper(0.12, 0.95, 0.065, -0.15)
add_paper(2.1, 0.75, 0.04, 0.25)
add_whoosh(2.65, 0.7, 0.055, "up", 250, 2200, 0.08)

# A2 type beat
add_sub_hit(3.5, 0.18, 90, 52, 0.36, 1.2)
add_whoosh(4.1, 0.7, 0.055, "up", 300, 3000, 0.0)

# A3–A6: fast import and publish
add_whoosh(5.0, 0.6, 0.085, "up", 260, 3600, -0.1)
add_scan(5.2, 0.82, 0.075, 0.15)
for start in (6.31, 6.62, 6.93):
    add_tick(start, 0.047, 0.12, 2300, 0.014, 0.06)
add_confirm(7.62, 0.065, -0.1)
add_confirm(7.94, 0.065, 0.15)
for start in (8.98, 9.14, 9.3, 9.46):
    add_tick(start, 0.042, 0.05, 2100, 0.014, 0.06)
add_confirm(9.60, 0.075, 0.0)
add_whoosh(9.35, 0.85, 0.14, "up", 200, 4200, 0.0)

# A7/A8: 3D build
add_sub_hit(10.2, 0.27, 82, 46, 0.52, 2.2)
add_whoosh(10.22, 1.4, 0.10, "up", 180, 2800, 0.0)
add_whoosh(13.5, 1.8, 0.085, "up", 160, 2200, 0.0)
add_sub_hit(13.5, 0.16, 72, 48, 0.6, 2.0)

# B1/B2: 1F landing and queue
add_whoosh(18.0, 0.55, 0.14, "down", 220, 3800, 0.0)
add_whoosh(19.4, 0.5, 0.06, "up", 260, 2200, 0.0)
for start, pan in ((19.78, -0.2), (20.03, 0.15), (20.3, 0.0), (20.58, -0.1)):
    add_tick(start, 0.032, pan, 2100, 0.012, 0.055)

# B3/B4: the four-level turn and the dark rail
add_sub_hit(22.0, 0.20, 80, 48, 0.42, 1.5)
add_whoosh(22.0, 0.55, 0.07, "up", 240, 3600, 0.0)
add_sub_hit(23.2, 0.31, 78, 42, 0.62, 2.5)
add_whoosh(23.2, 0.85, 0.11, "down", 180, 3600, 0.0)
for start, level in ((24.42, 1), (24.82, 2), (25.22, 3), (25.62, 4)):
    add_tick(start, 0.04, 0.0, 1700 + (3 - level) * 80, 0.014, 0.055)
add_tick(26.38, 0.05, 0.0, 1500, 0.016, 0.06)

# C1 is handled by severity tones; the route / focus section starts here.
add_whoosh(28.0, 0.65, 0.075, "up", 260, 3200, 0.0)

# C2 focus and CTA
add_whoosh(30.8, 0.6, 0.09, "up", 260, 3600, 0.0)
add_confirm(31.34, 0.06, -0.2)
add_sub_hit(30.8, 0.13, 76, 46, 0.34, 1.2)

# C3 route draw and chip insert
add_whoosh(34.0, 0.55, 0.07, "up", 240, 3000, 0.0)
add_scan(34.55, 1.65, 0.085, 0.15)
add_confirm(37.18, 0.065, -0.12)
add_whoosh(37.18, 0.55, 0.075, "up", 300, 3600, 0.0)

# C4 flow inspector
add_whoosh(38.0, 0.9, 0.055, "up", 220, 2200, 0.0)
for start, pan in ((38.2, -0.15), (38.5, 0.0), (38.8, 0.15), (39.1, 0.0), (39.4, -0.1)):
    add_tick(start, 0.03, pan, 1900, 0.013, 0.055)
add_sub_hit(38.0, 0.10, 70, 46, 0.4, 1.4)

# D1 pullback / 3D revisit
add_whoosh(46.0, 1.8, 0.12, "down", 180, 3600, 0.0)
add_sub_hit(46.0, 0.18, 74, 46, 0.55, 2.0)

# D2 loop draw and shape settlement
add_whoosh(50.0, 0.8, 0.08, "up", 220, 2900, 0.0)
add_scan(50.35, 2.3, 0.065, 0.0)
add_confirm(53.44, 0.065, 0.0)

# E1/E2 brand close
add_whoosh(54.0, 1.2, 0.07, "up", 220, 2600, 0.0)
add_confirm(57.02, 0.04, 0.0)
add_sub_hit(54.0, 0.12, 64, 40, 0.65, 2.4)


# ---------------------------------------------------------------------------
# Space, mix and master
# ---------------------------------------------------------------------------

def make_reverb_ir(seconds_len: float = 2.4) -> np.ndarray:
    t = seconds(seconds_len)
    env = np.exp(-t / 0.55)
    ir = rng.normal(0, 1, (len(t), 2)) * env[:, None]
    for channel in range(2):
        ir[:, channel] = highpass(lowpass(ir[:, channel], 5200, 2), 170, 2)
    ir[: int(0.018 * SR)] *= np.linspace(0, 1, int(0.018 * SR))[:, None]
    ir /= max(1e-9, np.max(np.abs(ir)))
    return ir * 0.42


wet_send = pad_bus * 0.75 + pluck_bus * 0.55
ir = make_reverb_ir()
wet = np.stack([
    fftconvolve(wet_send[:, 0], ir[:, 0], mode="full")[:N],
    fftconvolve(wet_send[:, 1], ir[:, 1], mode="full")[:N]
], axis=1)

mix = (
    pad_bus * 0.92
    + bass_bus
    + pluck_bus * 0.92
    + sfx_bus
    + air_bus
    + wet * 0.38
)

# High-pass rumble, gentle fade at both ends, and peak normalization.
for channel in range(2):
    mix[:, channel] = highpass(mix[:, channel], 28, 2)

fade_in = int(0.28 * SR)
fade_out = int(1.4 * SR)
mix[:fade_in] *= np.linspace(0, 1, fade_in)[:, None] ** 2
mix[-fade_out:] *= np.linspace(1, 0, fade_out)[:, None] ** 1.7

peak = float(np.max(np.abs(mix)))
target_peak = db_to_amp(-1.2)
mix *= target_peak / peak

# TPDF dither, then 16-bit PCM.
dither = (rng.random(mix.shape) - rng.random(mix.shape)) / 32768.0
pcm = np.clip(np.round((mix + dither) * 32767.0), -32768, 32767).astype(np.int16)

out_path = OUT_DIR / "soundtrack.wav"
wavfile.write(out_path, SR, pcm)

rms = float(np.sqrt(np.mean(mix.astype(np.float64) ** 2)))
print(f"wrote {out_path}")
print(f"peak={peak:.4f} target_peak={target_peak:.4f} rms={rms:.4f} ({20 * math.log10(rms):.1f} dBFS)")
