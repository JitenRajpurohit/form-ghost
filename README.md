# Form Ghost

Form Ghost is a browser extension that fills a web form when you ask. You can save a profile, save your own questions and answers, or record a form once and play it back later.

Your details are encrypted in this browser with a passphrase you choose. Form Ghost does not create an account. Password and card fields are left empty.

## Load it in Chrome or Edge

1. Open `chrome://extensions` or `edge://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked**.
4. Select this project folder, the one that contains `manifest.json`.
5. Pin Form Ghost if you want the popup nearby.

Chrome asks for access to websites so Form Ghost can record a form, wait for the next step, and fill the page you open. The extension uses that access only for those actions.

## First use

1. Open the Form Ghost popup.
2. Create a passphrase of at least 8 characters.
3. Add your details, or upload a resume on the **Resume** tab, then click **Save**.

If you used an earlier Form Ghost build, creating the vault encrypts the details already stored in this browser.

The passphrase is not saved. If you forget it, the vault cannot be recovered. **Lock** closes the vault until you enter the passphrase again.

## Fill a form

1. Open the page with the form.
2. Unlock Form Ghost if needed.
3. Click **Fill this page**, press `Alt+Shift+F`, or right-click and choose **Fill this page with Form Ghost**.

Form Ghost fills in this order:

1. A recording saved for that same page address, including recorded Next clicks when click replay is on
2. The active profile's name, contact, address, and work details, unless **Recognize and fill new forms** is off
3. Your saved questions, when **Match saved questions on new forms** is on

A small local model, about 8 MB, helps match a form question to an answer you already saved. It does not invent answers, and it does not send the question anywhere. Save the question in wording close to the form when you can.

Fill speed, the pause between fields, and the wait for a loading page are in **Settings**.

## Upload a resume

1. Open the **Resume** tab.
2. Click **Upload resume** and choose a PDF, Word `.docx`, or text file.
3. Edit any extracted value that looks wrong, and add a field if the resume has something Form Ghost did not pick up.
4. Click **Save extracted details**.

The file is read in this browser and is not uploaded. Skills, education, a summary, LinkedIn, GitHub, and fields you add are saved as questions so later forms can reuse them. A scanned PDF with no text cannot be read. Check the fields before saving, because resume layouts vary.

## Save your own questions

Open the **Questions** tab, enter the question and the answer, and save it. Use this for prompts that are not ordinary contact fields, such as "Which studio are you applying to?"

## Record a form

1. Open the form and click **Start recording**.
2. Fill the form yourself, including dropdowns, checkboxes, and later steps.
3. Click **Stop and save**.

The next time that page is open, **Fill this page** restores the recorded values. Button clicks are stored. They are replayed when **Replay recorded button clicks** is on. The final submit button is clicked only if **Also click the final submit button** is on.

## Profiles

You can keep more than one profile, duplicate a profile, and limit a profile to URLs that contain a site name. If a profile has a URL match, Form Ghost uses that profile on those pages. Turn on **Fill matching sites when the page opens** if those pages should fill without a click.

## Backup and sync

**Export vault** downloads the encrypted vault. **Import vault** restores that file. The same passphrase is required to open it.

**Export CSV** and **Import CSV** move profiles, questions, and recordings as plain text. Keep a CSV file private.

When **Sync the encrypted vault with Chrome** is on, Form Ghost copies the encrypted vault through Chrome sync to other Chrome browsers signed into the same profile. The other browser still needs the passphrase. If the vault is too large for Chrome sync, export the encrypted file instead.

## Try the practice form

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Open [http://127.0.0.1:4173/demo/](http://127.0.0.1:4173/demo/). Save a question such as "Which studio are you applying to?", then fill the page. Password and card fields should stay blank. **Next** reveals a second step after a short pause.

## Check the matcher, vault, and backup

```bash
node --test tests/fill-engine.test.mjs tests/vault-matcher.test.mjs tests/csv-sync.test.mjs tests/resume.test.mjs
```

The matcher uses a quantized copy of the MIT-licensed `potion-base-8M` embedding table. See `model/LICENSE.txt`.

PDF text is read with Mozilla pdf.js 6.5.438, licensed under Apache-2.0. See `vendor/pdfjs/LICENSE`.
