# Demo clip checklist

For recording the portfolio clip and the social cut-downs. Record the deployed
site, not `pnpm dev`: that way the clip shows the real build, headers and
loading.

## Before you record

**Room and camera**
- [ ] Light your face and hands from the front with a soft source (a window in front of you, or a lamp bounced off a wall). Don't sit with a window behind you: backlit hands track badly and the effects lose contrast.
- [ ] Use a plain, darker background. The effects are bright cel shapes, and they read best against something calm.
- [ ] Wear plain sleeves that contrast with your skin; avoid rings and watches that break up the hand outline.
- [ ] Frame from the chest up, with room above your head. Flames and explosions go up and out, and the charge lines reach about two hand-widths from the fist.
- [ ] Keep your hands 40–70 cm from the camera. Too close and the fingertips leave the frame.

**Browser**
- [ ] Use a desktop Chromium browser in full screen (F11), zoom at 100%, no other tabs visible.
- [ ] Turn off extensions that draw on pages.
- [ ] Leave `?debug` off for the hero take. The perf readout is for the numbers take below.
- [ ] Keep mirroring on (the default). It feels natural on camera.
- [ ] Don't want your face in it? Use the back camera on a phone (the switch button, top right), or hide the picture in Settings: drawn hands follow yours instead.
- [ ] Hide the cursor, or park it off-screen, once the camera is on (on the homepage it turns into the effect by itself).
- [ ] The coach along the bottom shows each move until you have done it. For a clean take, press Skip: it stays away until you reload. Leave it in for one take: it shows how anyone learns the moves.

**Capture**
- [ ] Record at 1920×1080, 60 fps (OBS: Display or Window Capture, CQP/CRF around 18, keyframe every 2 s).
- [ ] Do a 10-second test take and play it back at full screen. Check that lightning and particle streaks aren't smeared into blocks; if they are, raise the bitrate.
- [ ] Capture the browser's own audio: the effects have sound (off at first: press A). Mute notifications first, and keep any music in the edit low enough that the charge and the explosion still lead.

## Shot list (hero take, about 60 s)

Practise each move a few times first. Charging takes about a second of holding a fist.

0. **The title (2–4 s, before anything else).** On the homepage, move the Rasengan in among the letters, press and hold for a second or two, let go: the screen flashes and the name flies apart. Then press Start camera. It needs no camera, so take as many tries as you like.
1. **Cold open, Rasengan (0–6 s).** Open your palm to form it, hold a fist for 1–2 s so it swells, then open your hand to explode it with the flash and shake. This is the hook, so it goes first.
2. **Fire (6–20 s).** Press 2.
   - Open palm: the swirling flame.
   - Turn the palm slowly sideways: the flame moves to rest on top of your hand. Turn it back.
   - Pinch: the flamethrower. Sweep it across the frame.
   - Hold a fist for 1–2 s (watch the lines spiral in), then open to explode.
3. **Blue fire (20–26 s).** Press 3. One charge and explode only; it shows the palette change.
4. **Chidori (26–36 s).** Press 4.
   - Open your hand and spread your fingers: a ball of lightning, and arcs between the fingertips.
   - Pinch: a forked bolt.
   - Charge with a fist and burst.
5. **Particles (36–45 s).** Press 5. Wave your fingers: the stars follow. Fist for 1–2 s, then open, and keep your hand still while it all gets pulled back in (about 2.5 s).
6. **Spells (45–60 s).** Press 6. Keep your hand low in the frame: the wand reaches well above it.
   - Point two fingers: the wand appears, lit. Wave it slowly so the line of light shows.
   - Draw a circle, about a head wide, in one to two seconds: the shield.
   - Move to one side and flick toward the shield: the red bolt bounces off it. This is the shot people will replay.
   - With a friend: one draws the shield, the other fires. The tracker follows two hands, so one each.
   - Between any two effects: raise a fingertip to the row at the top and rest it on the next one, instead of walking to the keyboard. It fills up, then switches.
7. **End card.** Hold on the empty scene, then cut to a title card with the caption and URL.

## Extra takes for the case study page

- [ ] **Designed fallback state:** in a fresh profile, open the site, press "Start camera" and choose Block. Record the "The camera is blocked." screen, then press "Play without a camera": the title comes back, and the mouse is the hand.
- [ ] **Reduced motion:** turn on the OS setting (macOS: Accessibility › Display › Reduce motion; Windows: Settings › Accessibility › Visual effects › Animation effects off), reload, and repeat a charge and release. There is no flash or shake, and the motion is calmer.
- [ ] **Numbers take:** open the site with `?debug` and play for 30 s on each effect. Note the render FPS, tracker FPS, inference ms and quality tier from the readout, plus the device, browser and GPU, and add them to `docs/CASE_STUDY.md` under real-device numbers. Don't put numbers in captions unless they came from this take.

## Cuts and lengths

| Cut | Length | Aspect | Contents |
| --- | --- | --- | --- |
| Portfolio hero (autoplay, muted, looped) | 20–30 s | 16:9, 1920×1080 | Shots 1, 2 (sideways and explode), 4 (charge and burst) |
| Portfolio walkthrough | 60–90 s | 16:9 | Full shot list plus fallback and reduced-motion takes, with captions |
| Social post | 15–20 s | 9:16, 1080×1920 (crop the centre) | The title blast first (shot 0), then the shield and the ricochet (shot 6), shot 1, the Chidori burst, end card |
| Lab index loop | 6–10 s | as the lab's other loops | One charge and explode, or the ricochet. Save as `public/thumbs/hand-playground.webm` in mitolu-labs |
| Loop / GIF-style | 4–6 s | 1:1 or 9:16 | One charge and explode, trimmed to loop cleanly |

For 9:16, check before cropping that the effects stay inside the middle third; record a separate take with your hands closer together if they don't.

## Captions

Use plain, true statements:

- "Runs in your browser. No video is uploaded." (Tracking is MediaPipe, on-device, and the site's CSP allows no requests to other servers.)
- "Hand tracking: MediaPipe Hand Landmarker. Effects: custom GLSL shaders in React Three Fiber."
- On any replay footage: "Synthetic demo data", because the bundled replay is generated, not recorded.

Avoid FPS or latency claims unless they came from the numbers take, with the device named.

## After recording

- [ ] Watch the clip once at full screen and once on a phone.
- [ ] Note in `docs/CASE_STUDY.md` anything that looked wrong with real hands: flicker between palm and held flame, missed fists, effects leaving the frame.
- [ ] Export H.264 MP4 (hero ≤ 8 MB so it autoplays quickly) plus a WebM or AV1 version if your portfolio site supports it.
