# PDF Suite — Setup Guide

A full ilovepdf-style PDF toolkit with a React frontend and Python backend.
Every operation uses a **multi-library fallback chain** — if one library fails, the next is tried automatically.

## Files

| File | Purpose |
|------|---------|
| `pdf_server.py` | Python Flask API — all PDF operations with fallback chains |
| `pdf-suite.jsx` | React frontend — the UI artifact |

---

## Quick Start

### 1. Install Python dependencies

**All libraries (recommended — enables full fallback coverage):**
```bash
pip install flask flask-cors pypdf pikepdf pymupdf reportlab pdfminer.six python-docx openpyxl pillow
```

**Minimum viable install (at least one chain per operation):**
```bash
pip install flask flask-cors pypdf reportlab python-docx openpyxl
```

### 2. Start the backend server

```bash
python pdf_server.py
```

Server runs on **http://localhost:5050**

### 3. Open the React artifact

Open `pdf-suite.jsx` in the Claude artifact viewer.
Hit `/health` to confirm which libraries are active.

---

## Fallback Architecture

Every operation tries multiple backends in order. If one throws any exception, the next is attempted automatically. The server logs which backend succeeded.

| Operation | Primary | Fallback 1 | Fallback 2 | Fallback 3 |
|-----------|---------|------------|------------|------------|
| Merge | pypdf | pikepdf | PyMuPDF | — |
| Split | pypdf | pikepdf | PyMuPDF | — |
| Rotate | pypdf | pikepdf | PyMuPDF | — |
| Remove pages | pypdf | pikepdf | PyMuPDF | — |
| Reorder | pypdf | pikepdf | PyMuPDF | — |
| Compress | pypdf | pikepdf | PyMuPDF | qpdf (CLI) |
| Protect | pypdf | pikepdf | qpdf (CLI) | — |
| Unlock | pypdf | pikepdf | qpdf (CLI) | — |
| Watermark | reportlab+pypdf | reportlab+pikepdf | PyMuPDF | — |
| Text extract | pypdf | pdfminer | PyMuPDF | — |
| DOCX to PDF | python-docx+reportlab | python-docx+PyMuPDF | — | — |
| XLSX to PDF | openpyxl+reportlab | openpyxl+PyMuPDF | — | — |
| PDF to DOCX | text extract chain + python-docx | — | — | — |

---

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Server health + library availability |
| POST | `/info` | Get page count and metadata |
| POST | `/merge` | Merge multiple PDFs |
| POST | `/split` | Split by page or ranges |
| POST | `/rotate` | Rotate specific pages |
| POST | `/remove` | Remove pages |
| POST | `/reorder` | Reorder pages |
| POST | `/compress` | Compress PDF |
| POST | `/protect` | Password protect |
| POST | `/unlock` | Remove password |
| POST | `/watermark` | Add text watermark |
| POST | `/docx-to-pdf` | Word to PDF |
| POST | `/excel-to-pdf` | Excel to PDF |
| POST | `/pdf-to-docx` | PDF to Word |

All endpoints accept and return base64-encoded file data as JSON.
