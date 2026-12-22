"""Smoke test for the finger window effect, no camera or display needed.

Builds a synthetic scene: static room background + a moving "person".
Applies the window mask and checks:
  1. inside the window the pixels equal the empty background (person gone),
  2. outside the window the person is still visible,
  3. the window edge is soft (feathered), not hard.
Writes test_out/smoke.mp4 and test_out/frame_locked.png for a visual check.
"""

import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from window_effect import composite, feather_mask  # noqa: E402

W, H = 640, 360
RECT = (180, 70, 460, 290)
BG = np.full((H, W, 3), (70, 60, 50), np.uint8)
cv2.rectangle(BG, (40, 40), (140, 140), (120, 100, 80), -1)   # shelf
cv2.rectangle(BG, (480, 200), (600, 330), (90, 80, 120), -1)  # box

PX, PY, PW = 200, 110, 70  # person box inside the window
RED = (30, 30, 220)


def make_person_frame(t):
    frame = BG.copy()
    # A red "person" walks slowly across the room, mostly inside the window.
    x = PX + int((t * 20) % 200)
    cv2.rectangle(frame, (x, PY), (x + PW, 320), RED, -1)
    cv2.circle(frame, (x + PW // 2, PY - 20), 28, RED, -1)
    return frame


def main():
    os.makedirs("test_out", exist_ok=True)
    ok = True

    # --- 1: inside the window the person is gone ---
    frame = make_person_frame(0)  # person at x=200..270, inside RECT (180..460)
    out = composite(frame, BG, RECT, blur=9)
    inner = out[150:250, 240:400]
    diff_in = int(np.abs(inner.astype(int) - BG[150:250, 240:400].astype(int)).max())
    print("inside window: max diff to empty room =", diff_in)
    if diff_in > 2:
        ok = False
        print("FAIL: person is still visible inside the window")

    # --- 2: outside the window the person stays visible ---
    # person box at t=9.75 is x=395..465, so it sticks out right of RECT edge 460..465
    frame_out = make_person_frame(9.75)
    out2 = composite(frame_out, BG, RECT, blur=9)
    tail = out2[150:250, 461:465]
    red_tail = ((tail[:, :, 2] > 150) & (tail[:, :, 0] < 80)).mean()
    print("person visible right of window (red share) =", round(float(red_tail), 3))
    if red_tail < 0.5:
        ok = False
        print("FAIL: person is hidden outside the window")

    # --- 3: soft edge ---
    m = feather_mask((H, W), RECT, blur=9)
    row = m[150, 170:230]
    soft = int(((row > 0.05) & (row < 0.95)).sum())
    print("feathered edge pixels on the left side ~", soft)
    if soft < 5:
        ok = False
        print("FAIL: window edge is hard")

    # --- visual check files ---
    cv2.imwrite("test_out/frame_locked.png", out)
    vw = cv2.VideoWriter("test_out/smoke.mp4", cv2.VideoWriter_fourcc(*"mp4v"), 24, (W, H))
    for i in range(72):
        f = make_person_frame(i / 24.0)
        if i < 12:
            vw.write(f)  # empty room capture phase
        else:
            vw.write(composite(f, BG, RECT, blur=9, frame_line=3))
    vw.release()
    print("wrote test_out/smoke.mp4, test_out/frame_locked.png")
    print("PASS" if ok else "FAIL")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
