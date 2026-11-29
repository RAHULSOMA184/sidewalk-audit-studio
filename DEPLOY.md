# Sidewalk Audit Studio v1.2 — deployment

This is the **unchanged v1.2 UI and measurement workflow** with minimal hosting support: `PORT`/`0.0.0.0` binding and HTTP Basic authentication. The original local v1.2 ZIP remains unchanged.

1. Create a **private** GitHub repository. Upload the contents of this folder at repository root (including `server.py`, `render.yaml`, `requirements.txt`, `index.html`, `app.js`, `geo.js`, and `style.css`). Do **not** commit `projects/` uploads, API keys, or personal data.
2. On Render: **New → Blueprint**, connect the repository and select the `render.yaml` blueprint. If asked, configure `STUDIO_USER` and `STUDIO_PASSWORD` with your chosen login and a strong unique password. Deploy.
3. Open the `https://...onrender.com` URL. Browser will prompt for credentials. Upload a *public* test PDF, verify sheet navigation, line measurement, exports, aerial overlay and Street View.
4. In Google Cloud Console, restrict your Maps JavaScript API key to **Websites (HTTP referrers)** including `https://YOUR-SERVICE.onrender.com/*`. Enable Maps JavaScript API, billing, and Geocoding API if search requires it. Enter the key in the app (do not commit it to GitHub).

## Important limitations

- Render free instances can sleep; cold starts may take time. Uploaded PDFs and cached page images are stored on the service's **ephemeral disk** and may disappear on redeploy/restart. Export your project JSON regularly; upload PDFs again after a reset. For persistence, use a persistent disk on a supported paid service and change the project storage location, or implement external object storage.
- HTTP Basic auth provides a **single shared demo password**, not individual user accounts or audit logs. Do not use this demo deployment for restricted/internal MassDOT plans or confidential data without organizational security approval.
- The app stores measurements in each user's browser; CSV/JSON export is needed to preserve them across browsers.
- Test Google Maps and panorama controls in the deployed browser; API key restrictions must include the exact deployed hostname.
- `start_windows.bat` continues to run the application locally on port 8903.
