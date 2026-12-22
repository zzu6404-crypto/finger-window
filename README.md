# Finger-Fenster

Nachbau des Reels von robo.fox: Du zeichnest mit dem Zeigefinger ein Fenster in die Luft.
Im Fenster läuft ein Foto deines leeren Zimmers. Dort verschwindest du.

**Download:** [APK in den Releases](../../releases/latest) (`finger-window.apk`)

Zwei Versionen in einem Repo:

| Wo | Was |
| --- | --- |
| `app/` | Web-App mit Kamera + MediaPipe Hand-Tracking (Grundlage der Android-App) |
| `android/` | Android-Hülle (WebView + lokaler Asset-Server + Kamera-Rechte) |
| `dist/finger-window.apk` | fertige Android-App zum Installieren (Android 7+) |
| `window_effect.py` | Desktop-Version mit Python, OpenCV und MediaPipe |

## Android-App installieren

1. APK von der Release-Seite herunterladen (oder `dist/finger-window.apk`).
2. APK öffnen, Installation aus unbekannten Quellen erlauben.
3. Beim ersten Start Kamerazugriff erlauben.

Bedienung in der App:

1. Beim Start läuft ein Countdown von 3 Sekunden. Stelle dich kurz aus dem Bild,
   damit der leere Raum aufgenommen wird.
2. Hebe den Zeigefinger: Der Punkt setzt die erste Ecke des Fensters.
   Bewege den Finger: Das Fenster wächst zur zweiten Ecke.
3. Zwicke Daumen und Zeigefinger zusammen: Das Fenster wird festgehalten.
4. Gehe durch das Fenster. Im Fenster siehst du den leeren Raum, also bist du dort weg.

Knöpfe unten: **Raum aufnehmen** (neuer Countdown), **Neu zeichnen**, **Bild speichern**.
Ziehen mit dem Finger auf dem Display funktioniert auch, falls die Hand-Erkennung nicht greift.

## Web-App am Rechner testen

```bash
cd app && python3 -m http.server 8080
# Chrome öffnen: http://localhost:8080
# ohne Kamera, mit Demo-Szene: http://localhost:8080/?sim=1
```

## Desktop-Version (Python)

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python window_effect.py          # Kamera 0
.venv/bin/python window_effect.py --mouse  # Fenster mit der Maus ziehen
```

Tasten: `R` neu zeichnen, `B` Hintergrund neu, `S` Bild speichern, `Q` beenden.

## APK selbst bauen

Voraussetzungen: JDK 17, Android SDK mit `platforms;android-34` und `build-tools;34.0.0`.

```bash
./scripts/fetch-libs.sh          # MediaPipe-Dateien nach app/lib laden (falls nicht vorhanden)
ANDROID_SDK_ROOT=~/Android/Sdk ./android/build.sh
```

Der Build nutzt nur `aapt2`, `javac`, `d8`, `zipalign` und `apksigner` (kein Gradle).
Die APK wird mit einem Debug-Schlüssel signiert (`android/debug.keystore`) und ist
nur zum Sideloading gedacht, nicht für den Play Store.

## Wie es funktioniert

- **MediaPipe Hand Landmarker** (WASM, lokal in `app/lib/`) liefert 21 Punkte pro Hand.
  Der Zeigefinger ist Punkt 8, der Daumen Punkt 4. Liegen beide nah beieinander
  (Abstand kleiner als 32 % der Handflächengröße), gilt das als Zwick-Befehl.
- Das Fenster ist ein Rechteck aus erster Ecke (Finger setzt auf) und aktueller Fingerspitze.
- **Maske**: abgerundetes Rechteck, mit Gauß-Blur weichgezeichnet, damit die Kante nicht flimmert.
- **Kombinieren**: `Bild * (1 - Maske) + leerer Raum * Maske`. Nur im Fenster kommt der leere Raum durch.
- Die Android-Hülle startet einen kleinen HTTP-Server auf `127.0.0.1` und liefert die Dateien
  aus `assets/`. Dadurch läuft die Seite als sicherer Ursprung und der WebView erlaubt die Kamera.

## Prüfen

```bash
.venv/bin/python tools/smoke_test.py
```

Testet die Python-Maske (Person im Fenster weg, außerhalb sichtbar, weiche Kante)
und schreibt `test_out/smoke.mp4`.

Die Web-App hat einen Kamera-freien Demo-Modus (`?sim=1`): eine gezeichnete Szene mit
einer laufenden „Person“, ein simulierter Finger zieht das Fenster auf und zwickt.
