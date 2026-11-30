# Spike: GymMaster check-in QR

**Result:** not determined. Titan ships the fallback: scan the gym's QR once from a photo or screenshot, keep the decoded text in SecureStore, and re-render it. The gym test decides whether that works at the door.

## What the sources say

- The member portal shows no QR, barcode or card page (issue 1). Its account page shows a member number, but nothing ties that number to the QR.
- GymMaster's public manual documents QR check-in only in one direction. The door shows a QR on a screen, and the member app scans it with the phone camera. Sources:
  - [QR Code Access – Member Check-In](https://www.gymmaster.com/help/help_qrcode_access_member_check_in)
  - [Enable QR Code Access](https://www.gymmaster.com/user-manual/manual_access_manage_door_qr_enable_access/)
  - [Dynamic QR Code](https://www.gymmaster.com/user-manual/manual_access_manage_door_qr_enable_dynamic/)
  - [QR Code Hardware](https://www.gymmaster.com/user-manual/manual_access_manage_door_qr_enable_hardware/)
- In that flow:
  - the door's code changes every 60 seconds (the help article says "every couple of minutes")
  - the app checks the phone's location before it unlocks the door
  - the hardware is a screen and a relay-wired lock, with no scanner at the door
- The manual never describes a code that the member app shows for a door scanner to read. It doesn't say what any QR encodes.

## How sure

- Low. The user describes scanning in with a QR shown on the phone. If the gym's door has a scanner, it runs a setup the public manual doesn't cover, such as a reception scanner or a third-party reader. Its format is unknown: it could be a static member or card number, or a token that rotates.
- If the gym actually uses the documented flow (the phone scans the door), re-rendering a code won't help at all. Titan would have to scan the door's code and call the member app's API, and that API isn't mapped.

## What Titan does

- Today has a "Check in" button that opens a full-screen page.
- The first time, the page asks for a photo or screenshot of the official app's QR. `expo-camera`'s `scanFromURLAsync` decodes it; this works in Expo Go, and in Expo web through `BarcodeDetector`. The decoded text is saved in SecureStore under `gymmaster.checkin`.
- After that, the page draws the same text as a QR: black on white in both themes, with error correction M and a four-module quiet zone. It also turns brightness up and keeps the screen awake. It works offline.
- The image is never kept, only the decoded text. Nothing in the repo holds a real payload.

## What the gym test has to confirm

1. **Direction.** Does the official app show a QR for a scanner at the door, or does it ask you to scan a code on a screen? If it scans the door's code, stop here: this approach can't work.
2. **What it encodes.** Screenshot the official QR, then pick it in Titan. Is the decoded text a short number (static, which is good) or a long random-looking string (likely a token)? Don't paste the value anywhere public.
3. **Rotation.** Take two screenshots of the official QR about five minutes apart, or one today and one tomorrow. If they decode to different text, the code rotates and a saved copy will stop working. Look for a countdown or refresh in the official app as well.
4. **The door accepts Titan's copy.** Scan the door with Titan's re-rendered code, first on the iPhone and then on the Pixel. A redrawn code can differ in version or mask from the original but still carry the same text. A scanner reads only the text, so this should pass if the code is static.
5. **Both phones in one day.** Check that the door doesn't refuse a second entry, or one from the other phone, after the first.

## If it rotates

- Find out whether the official app fetches the code from an API or generates it on the device (TOTP-style, from a stored secret). Either needs the member app's traffic, which the web portal doesn't show.
- Until then, the saved copy only works within the rotation window, so this feature would be dropped.
