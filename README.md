# Jeder Steuervorteil ab 40

Static website listing German tax breaks for people aged 40 to 70 (tax year 2026). Each break has what it saves, its deadline, the law it comes from and step-by-step instructions. Content is in German.

## Commands

Requires Node.js 20 or newer. No dependencies.

```bash
npm run check   # validate data/*.json (exits 1 on errors, warns about Impressum placeholders)
npm run build   # generate dist/
npm run serve   # preview dist/ at http://localhost:8080
```

Upload `dist/` to any static host (Netlify, Cloudflare Pages, GitHub Pages, a German web host). Folder URLs like `/aktivrente/` work without server configuration.

## Files

- `data/breaks.json`: all tax breaks. Add one by copying an entry.
- `data/myths.json`: the "Irrtümer" page.
- `data/topics.json`: topics (sections) and life situations (filter buttons).
- `site.config.json`: site name, URL, default tax rate, Impressum details, newsletter form URL.
- `src/build.mjs`: generator. `public/`: CSS, JS and favicon, copied as-is.

### Value types (`value.type` in breaks.json)

| type | meaning | shown as |
|---|---|---|
| `deduction` | reduces taxable income | amount × chosen tax rate |
| `exempt` | income that stays tax-free | amount × chosen tax rate |
| `credit` | comes straight off the tax bill (§ 35a, § 35c) | amount |
| `grant` | Zulage or Zuschuss | amount |
| `capital` | saves Abgeltungsteuer | amount × 26.375 % |
| `allowance` | Erbschaft-/Schenkungsteuer Freibetrag | amount, no rate |
| `none` | depends on the case | "je nach Fall" |

## Before going live

1. Fill in the operator details in `site.config.json` (Impressum, § 5 DDG) and the real `url`.
2. Have the content checked by a Steuerberater. The site must stay general information (StBerG).
3. Newsletter: set `newsletter_action` to the form URL of a provider with double opt-in and an EU data processing agreement (e.g. Brevo, CleverReach, rapidmail). Until then the box shows a contact e-mail.
4. Every January, update amounts, deadlines and `updated`, and run `npm run check`.

The site sets no cookies and loads nothing from third-party servers, so no cookie banner is needed as it stands.
