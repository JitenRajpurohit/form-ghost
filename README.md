# Fillcall

Fillcall is a browser extension that saves your personal details and fills them into a web form when you ask. It does not fill pages on its own.

Your details stay in the browser. Nothing is uploaded. Password and card fields are left empty.

## Load it in Chrome or Edge

1. Open `chrome://extensions` or `edge://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked**.
4. Select this project folder (the one that contains `manifest.json`).
5. Pin Fillcall to the toolbar if you want the popup one click away.

## Use it

1. Click the Fillcall icon.
2. Enter your name, contact details, address, and work details.
3. Click **Save details**.
4. Open a page with a form.
5. Click **Fill this page**, or press `Alt+Shift+F`.

Fillcall matches fields by autocomplete hints, labels, names, and placeholders. Empty matching fields are filled. Fields that already have a value are left alone unless you turn on **Replace fields that already have a value**.

You can export the saved details to a JSON file, import that file later, or clear them from the popup.

## Try the practice form

From this folder:

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Then open [http://127.0.0.1:4173/demo/](http://127.0.0.1:4173/demo/), call Fillcall, and submit the form to see what was filled.

The practice form includes password and card fields so you can confirm those stay blank.

## What gets filled

- Name, email, phone, username, website, birthday
- Street, apartment, city, state, postal code, country
- Company and job title

State and country dropdowns are matched by abbreviation or full name, for example `CA` and `California`, or `US` and `United States`.

## Limits

- The browser blocks filling on its own pages, such as `chrome://extensions`.
- A field with an unusual label may be skipped. Add a clearer label, name, or `autocomplete` value on forms you control.
- Some embedded frames from other sites may not be reachable. Reload the page and fill again.

## Check the matcher

```bash
node --test tests/fill-engine.test.mjs
```
