<div align="center">
<img src="https://github.com/user-attachments/assets/c10795ff-aeb5-47f8-b2e7-82880c1c63a7"/>
</br>
  <h1>RedReport Campus Safety Network</h1>
  <h3>You don't have to suffer alone</h3>
</br>
  
<a> [![Contributors][contributors-shield]][contributors-url] </a>
<a> [![Issues][issues-shield]][issues-url]</a>
</br>

<a> [![project_license][license-shield]][license-url] </a>
</br>
</div>
<h2>Contributors</h2>
<div align="center">
<a href="https://github.com/notredame-cs4good">
  <img src="https://wsrv.nl/?url=https://avatars.githubusercontent.com/u/284102077&w=90&h=90&fit=cover&mask=circle"  alt="Profile Page">
</a>
<br>
<br>
<a  href="https://github.com/Redreport-Team/Redreport/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=Redreport-Team/Redreport" />
</a>
</div>

## What is RedReport?
RedReport is an anonymous crowdsourced reporting tool, building safe communities by addressing the fear of speaking up.

The platforms allows members of a community to anonymously file public report stripped of personal data of themselves and the perpetrator.
In an environment were fear of fake reports excuse invasive probing into a victim's personal life, RedReport positions itself as a safe spake to make your voice heard, warning your community of offenses occuring in your area.

## Current Version

RedReport operates in Notre Dame's Tricampus community covering the campuses of Holy Cross College, Saint Mary's College and the University of Notre Dame in South Bend, IN.

## Live Version

[![Website](https://img.shields.io/website?url=https%3A%2F%2Fredreport.app%2F&up_message=Live&down_message=Down&style=for-the-badge&label=Reporting%20Tool)](https://redreport.app/)

## Screenshots

### V1.0.0

<img width="1874" height="813" alt="HomePage" src="https://github.com/user-attachments/assets/3d2021a8-2853-410e-9865-2b4e75987e7e" />
<img width="1867" height="813" alt="Map" src="https://github.com/user-attachments/assets/1c78c1fa-8e79-4fe8-90d8-2b8fff6a14df" />

## Associated Research

Larrain, Gaspar (2025). Underreporting Might be for the Better Technological Innovation Blueprint regarding Sexual Assault: Understanding. University of Notre Dame. Dataset. https://doi.org/10.7274/29577557.v1

[contributors-shield]: https://img.shields.io/github/contributors/Redreport-Team/RedReport.svg?style=for-the-badge
[contributors-url]: https://github.com/Redreport-Team/Redreport/graphs/contributors
[issues-shield]: https://img.shields.io/github/issues/Redreport-Team/RedReport.svg?style=for-the-badge
[issues-url]: https://github.com/Redreport-Team/RedReport/issues
[license-shield]: https://badgen.net/static/license/CC%20BY-NC-SA%203.0/yellow
[license-url]: https://github.com/Redreport-Team/RedReport/blob/main/LICENSE


## OpenRouter support writer

The `/support` page includes the campus safety resources and a message-drafting helper. The helper calls a Cloudflare Worker at `/api/draft-support-message`; the OpenRouter key stays in the Worker environment and never enters the Vite bundle. The helper uses the OpenRouter API with the `openai/gpt-6.2-sol` model slug. Notes are sent to OpenRouter to make an editable draft; the app does not submit reports or contact anyone.

### Local development

1. Create an OpenRouter key at <https://openrouter.ai/keys>.
2. Create a root-level `.dev.vars` file containing `OPENROUTER_API_KEY=your_key`. `.dev.vars` is Git-ignored; do not commit the key.
3. In one terminal run `npm run api:dev`.
4. In another terminal run `npm run dev`, then open <http://localhost:5173/support>.

Vite proxies `/api` to the local Worker. If `OPENROUTER_API_KEY` is unset, the Worker returns a configuration error and the page displays it without losing the notes.

### Deploy the API

Deploy the Worker with `npm run api:deploy`, then set its secret with `npx wrangler secret put OPENROUTER_API_KEY --config wrangler.openrouter.toml`. The Worker allows the configured `FRONTEND_ORIGIN` (`https://redreport.app`) and local Vite origin. For the production site, set `VITE_OPENROUTER_API_URL` to the deployed Worker origin when building the static app, for example `https://redreport-openrouter.<your-account>.workers.dev`. Configure an appropriate Cloudflare rate limit and a spending limit on the OpenRouter key before publishing the endpoint; browser CORS rules do not prevent non-browser clients from calling a public Worker.
