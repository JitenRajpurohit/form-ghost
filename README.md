# Fillcall

Fillcall is a browser extension that fills a web form when you ask. You can save a profile, save your own questions and answers, or record a form once and play it back later.

Your details are encrypted in this browser with a passphrase you choose. Fillcall does not create an account, and it does not upload the vault. Password and card fields are left empty.

## Load it in Chrome or Edge

1. Open `chrome://extensions` or `edge://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked**.
4. Select this project folder, the one that contains `manifest.json`.
5. Pin Fillcall if you want the popup nearby.

## First use

1. Open the Fillcall popup.
2. Create a passphrase of at least 8 characters.
3. Add your details, then click **Save**.

If you used an earlier Fillcall build, creating the vault encrypts the details already stored in this browser.

The passphrase is not saved. If you forget it, the vault cannot be recovered. **Lock** closes the vault until you enter the passphrase again.

## Fill a form

1. Open the page with the form.
2. Unlock Fillcall if needed.
3. Click **Fill this page**, press `Alt+Shift+F`, or right-click and choose **Fill this page with Fillcall**.

Fillcall fills in this order:

1. A recording saved for that same page address
2. The active profile's name, contact, address, and work details
3. Your saved questions, when **Match saved questions on new forms** is on

A small local model, about 8 MB, helps match a form question to an answer you already saved. It does not invent answers, and it does not send the question anywhere. Save the question in wording close to the form when you can.

## Save your own questions

Open the **Questions** tab, enter the question and the answer, and save it. Use this for prompts that are not ordinary contact fields, such as "Which studio are you applying to?"

## Record a form

1. Open the form and click **Start recording**.
2. Fill the form yourself, including dropdowns and checkboxes.
3. Click **Stop and save**.

The next time that page is open, **Fill this page** restores the recorded values. Button clicks are stored, and they are replayed only if you turn on **Replay recorded button clicks**.

## Profiles

You can keep more than one profile, duplicate a profile, and limit a profile to URLs that contain a site name. If a profile has a URL match, Fillcall uses that profile on those pages.

## Backup

**Export vault** downloads the encrypted vault. **Import vault** restores that file. The same passphrase is required to open it. Nothing is synced to another device unless you move that file yourself.

## Try the practice form

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Open [http://127.0.0.1:4173/demo/](http://127.0.0.1:4173/demo/). Save a question such as "Which studio are you applying to?", then fill the page. Password and card fields should stay blank.

## Check the matcher and vault

```bash
node --test tests/fill-engine.test.mjs tests/vault-matcher.test.mjs
```

The matcher uses a quantized copy of the MIT-licensed `potion-base-8M` embedding table. See `model/LICENSE.txt`.
