# Sidewalk Audit Studio v1.2 — Team showcase build

Launch using `start_windows.bat` (Windows) or `bash start_mac_linux.sh` (Mac/Linux). Visit http://localhost:8903. Python and packages in `requirements.txt` are required.

## Changes since v1.1
- Top view and Street View are separately named. The Street View toolbar tool drops a camera; Top view opens the map.
- First/last navigation buttons (« and »).
- Top view defaults to hybrid satellite imagery with labels and includes an address search powered by Google Maps geocoding.
- Street View displays Google's available capture date (often YYYY-MM) and a **See more dates in Google Maps** link. **Historical date selection is not supported by the embedded Maps JavaScript Street View API.** Where available, use Google's dated imagery timeline in the linked Google Maps page.
- Recommended original-vector rendering: the server extracts SVG paths from the PDF with original line colors and strokes, displayed as a scalable layer behind the interactive measurement canvas. Switch off `Preserve original vector linework` if a PDF includes unsupported SVG objects. The uploaded PDF is never edited. Exports still use the high-resolution raster representation.

## Google Maps prerequisites
A browser-restricted Google Maps JavaScript API key with billing enabled and the Google Maps JavaScript API enabled. The built-in search uses the Maps JavaScript Geocoder; depending on your Google Cloud project, enable the Geocoding API as well.

## Limitations
The app does not fetch historical panorama imagery through undocumented Google APIs. SVG vector rendering may differ from Adobe/Bluebeam for certain fonts, PDF transparency groups or specialized line effects; the original raster mode is available as a fallback. Street View dates may be unavailable for some panoramas.
