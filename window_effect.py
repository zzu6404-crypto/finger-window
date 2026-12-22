"""Finger window: draw a window in the air with your index finger.

Inside the window you see a pre-recorded shot of the empty room, so you
disappear while you stand behind it.
"""

import argparse
import os
import time

import cv2
import numpy as np

# ---------------------------------------------------------------------------
# Core effect (no camera, no GUI): easy to test on its own
# ---------------------------------------------------------------------------

def normalize_rect(rect, w, h):
    """Clamp a rect (x1, y1, x2, y2) to the image and sort the corners."""
    x1, x2 = sorted((int(rect[0]), int(rect[2])))
    y1, y2 = sorted((int(rect[1]), int(rect[3])))
    x1, x2 = max(0, min(w, x1)), max(0, min(w, x2))
    y1, y2 = max(0, min(h, y1)), max(0, min(h, y2))
    return x1, y1, x2, y2


def feather_mask(shape, rect, blur=9):
    """Return a soft float mask (0..1) for the window rectangle.

    shape: (height, width). rect: (x1, y1, x2, y2) in pixels, any corner order.
    The mask is blurred so the window edge does not flicker.
    """
    h, w = shape[:2]
    mask = np.zeros((h, w), np.float32)
    x1, y1, x2, y2 = normalize_rect(rect, w, h)
    if x2 - x1 < 2 or y2 - y1 < 2:
        return mask
    mask[y1:y2, x1:x2] = 1.0
    if blur > 0:
        k = int(blur) * 2 + 1
        mask = cv2.GaussianBlur(mask, (k, k), blur / 2.0)
    return mask


def composite(frame, background, rect, blur=9, frame_line=0):
    """Put the background inside the window rect onto frame.

    Returns a new BGR image. frame_line > 0 draws a thin window frame.
    """
    if rect is None:
        return frame.copy()
    h, w = frame.shape[:2]
    if background.shape[:2] != (h, w):
        background = cv2.resize(background, (w, h))
    mask = feather_mask((h, w), rect, blur)[..., None]
    out = (frame.astype(np.float32) * (1.0 - mask)
           + background.astype(np.float32) * mask).astype(np.uint8)
    if frame_line > 0:
        x1, y1, x2, y2 = normalize_rect(rect, w, h)
        cv2.rectangle(out, (x1, y1), (x2, y2), (245, 245, 245), int(frame_line))
    return out


# ---------------------------------------------------------------------------
# Hand tracking: index fingertip and pinch to lock the window
# ---------------------------------------------------------------------------

class FingerTracker:
    """Find the index fingertip and a pinch gesture with MediaPipe Hands."""

    def __init__(self):
        import mediapipe as mp
        if not hasattr(mp, "solutions"):
            raise SystemExit(
                "Diese MediaPipe-Version hat keine Hand-Erkennung (mp.solutions).\n"
                "Bitte installieren: .venv/bin/pip install -r requirements.txt\n"
                "Oder ohne Hand-Erkennung starten: python window_effect.py --mouse"
            )
        self._hands = mp.solutions.hands.Hands(
            max_num_hands=1,
            model_complexity=0,
            min_detection_confidence=0.6,
            min_tracking_confidence=0.5,
        )

    def process(self, frame_bgr):
        """Return (tip, pinch) or (None, False).

        tip: (x, y) of the index fingertip in frame pixels.
        pinch: True when thumb and index tip are close together.
        """
        h, w = frame_bgr.shape[:2]
        rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        res = self._hands.process(rgb)
        if not res.multi_hand_landmarks:
            return None, False
        lm = res.multi_hand_landmarks[0].landmark
        ix, iy = lm[8].x * w, lm[8].y * h
        tx, ty = lm[4].x * w, lm[4].y * h
        # Distance relative to palm size, so it works near and far from the camera.
        palm = float(np.hypot((lm[5].x - lm[0].x) * w, (lm[5].y - lm[0].y) * h)) + 1e-6
        pinch = float(np.hypot(ix - tx, iy - ty)) / palm < 0.32
        return (int(ix), int(iy)), bool(pinch)

    def close(self):
        self._hands.close()


def open_source(camera, source):
    if source:
        cap = cv2.VideoCapture(source)
    else:
        cap = cv2.VideoCapture(camera)
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
    if not cap.isOpened():
        raise SystemExit("Kamera/Video konnte nicht geoeffnet werden.")
    return cap


def put(img, text, y, color=(255, 255, 255)):
    cv2.putText(img, text, (20, y), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 4, cv2.LINE_AA)
    cv2.putText(img, text, (20, y), cv2.FONT_HERSHEY_SIMPLEX, 0.8, color, 2, cv2.LINE_AA)


def run(args):
    cap = open_source(args.camera, args.source)
    tracker = None if args.mouse else FingerTracker()

    # Small state machine:
    #   capture -> empty room is stored after a 3 s countdown
    #   draw    -> anchor = first corner, tip = current corner
    #   locked  -> window stays, you can walk through it
    state = "capture"
    background = None
    anchor = None
    tip = None
    mouse_down = False
    countdown_start = time.time()

    WIN = "Finger-Fenster"
    if not args.headless:
        cv2.namedWindow(WIN, cv2.WINDOW_NORMAL)

        def on_mouse(event, x, y, flags, _):
            nonlocal mouse_down, anchor, tip, state
            if state != "draw":
                return
            if event == cv2.EVENT_LBUTTONDOWN:
                mouse_down = True
                anchor = (x, y)
                tip = (x, y)
            elif event == cv2.EVENT_MOUSEMOVE and mouse_down:
                tip = (x, y)
            elif event == cv2.EVENT_LBUTTONUP and mouse_down:
                mouse_down = False
                tip = (x, y)
                state = "locked"

        cv2.setMouseCallback(WIN, on_mouse)

    while True:
        ok, frame = cap.read()
        if not ok:
            if args.source:
                break
            continue
        if not args.no_mirror:
            frame = cv2.flip(frame, 1)
        h, w = frame.shape[:2]

        if state == "capture":
            left = 3.0 - (time.time() - countdown_start)
            if left > 0:
                put(frame, f"Leeren Raum aufnehmen in {left:.1f}s ...", 40, (0, 255, 255))
            else:
                background = frame.copy()
                state = "draw"
                print("Hintergrund gespeichert. Zeichne das Fenster.")
            if args.headless and background is None and args.frames:
                args.frames -= 1
                if args.frames <= 0:
                    break
            if not args.headless:
                cv2.imshow(WIN, frame)
        else:
            if not args.mouse:
                t, pinch = tracker.process(frame)
                if t is not None:
                    tip = t
                if state == "draw":
                    if tip is not None and anchor is None:
                        anchor = tip
                    if tip is not None and pinch and anchor is not None:
                        state = "locked"
                        print("Fenster festgehalten.")

            rect = None
            if state in ("draw", "locked") and anchor is not None and tip is not None:
                rect = (anchor[0], anchor[1], tip[0], tip[1])

            out = composite(frame, background, rect, blur=args.blur, frame_line=args.frame_line)

            if state == "draw":
                if tip is not None:
                    cv2.circle(out, tip, 8, (0, 255, 0), -1)
                if anchor is not None:
                    cv2.circle(out, anchor, 6, (0, 200, 255), -1)
                hint = "Maus ziehen = Fenster" if args.mouse else "Finger aufsetzen und aufziehen, zwick = festhalten"
                put(out, hint, h - 20, (0, 255, 0))
            else:
                put(out, "Fenster fest. R = neu zeichnen, B = Hintergrund neu", h - 20, (0, 255, 255))
            frame = out

            if not args.headless:
                cv2.imshow(WIN, frame)

        if args.headless:
            if args.frames:
                args.frames -= 1
                if args.frames <= 0:
                    break
            continue

        key = cv2.waitKey(1) & 0xFF
        if key in (27, ord("q")):
            break
        elif key == ord("r"):
            state, anchor, tip, mouse_down = "draw", None, None, False
        elif key == ord("b"):
            state, anchor, tip, mouse_down = "capture", None, None, False
            background = None
            countdown_start = time.time()
        elif key == ord("s"):
            os.makedirs("test_out", exist_ok=True)
            cv2.imwrite("test_out/shot.png", frame)
            print("Gespeichert: test_out/shot.png")

    cap.release()
    if tracker:
        tracker.close()
    if not args.headless:
        cv2.destroyAllWindows()


def main():
    p = argparse.ArgumentParser(description="Finger-Fenster: mit dem Finger ein Fenster in den leeren Raum zeichnen.")
    p.add_argument("--camera", type=int, default=0, help="Kamera-Index (Standard 0)")
    p.add_argument("--source", help="Video-Datei statt Kamera")
    p.add_argument("--mouse", action="store_true", help="Fenster mit der Maus ziehen statt mit dem Finger")
    p.add_argument("--blur", type=int, default=9, help="Weichzeichnen der Fensterkante in Pixeln")
    p.add_argument("--frame-line", type=int, default=0, help="Dicke des Fensterrahmens in Pixeln (0 = kein Rahmen)")
    p.add_argument("--no-mirror", action="store_true", help="Bild nicht spiegeln")
    p.add_argument("--headless", action="store_true", help="Kein Fenster anzeigen (nur fuer Tests)")
    p.add_argument("--frames", type=int, default=0, help="Mit --headless: nach N Bildern beenden")
    run(p.parse_args())


if __name__ == "__main__":
    main()
