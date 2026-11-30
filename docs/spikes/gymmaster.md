# Spike: GymMaster member portal

**Result:** go for visit import (issue 7). The QR check-in (issue 11) is still open.

## Login

- `POST https://<gym>.gymmasteronline.com/portal/login`, form-encoded, with fields `email` and `password`.
- No CSRF token. The form also has hidden fields `facebook_userid`, `firstname` and `surname`, which are left empty.
- On success it sets the `portalsession` cookie (`Secure; HttpOnly; SameSite=Lax`) and redirects to `/portal/account/`.
- Detect an expired session when a data request returns HTML (the login page) instead of JSON, then log in again with the stored credentials.
- How long a session lasts is not measured yet.
- Logging in to the web portal does not sign out the official iPhone app, so Titan's login can sit alongside it.

## Visit history

- `GET /portal/account/visithistory/list?page=N&startdate=YYYY-MM-DD&enddate=YYYY-MM-DD` returns JSON. Empty dates mean all time.
- Results come 20 per page, newest first. Pages start at 1.
- Response shape:

```json
{
  "error": null,
  "pagecount": 1,
  "visits": [
    {
      "occurred": "5 Jan 2026 7:00 am",
      "occurred_iso": "2026-01-05T07:00:00.000000",
      "doorname": "<door>",
      "len": "",
      "status": "Granted",
      "counted": true,
      "pname": "<membership name>"
    }
  ]
}
```

- `occurred_iso` is gym-local time with no offset. Treat it as the time zone set in the app.
- `len` is empty, so visit length isn't recorded. A visit proves attendance, not duration.
- History goes back to the start of the membership, so it can feed the year-end recap.
- Import only visits with `status: "Granted"`.

## Other portal pages (not used)

- `/portal/account/workout_results`
- `/portal/account/measurement`
- `/portal/account/history`

## App plan

- Store email, password and subdomain in SecureStore.
- Log in with `fetch` and let the native cookie store keep `portalsession`.
- First sync pulls every page. Later syncs pull from the last stored visit date forward.
- Each visit becomes an `Evidence` row with `source: gymmaster`, `kind: visit` and `externalId: occurred_iso`.

## Open

- What does the QR shown in the member app encode? The portal shows no QR. To find out, decode a screenshot of the app's QR, and compare two screenshots taken minutes apart to see whether it rotates.
