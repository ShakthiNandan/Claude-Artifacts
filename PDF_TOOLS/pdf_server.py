#!/usr/bin/env python3
"""
PDF Tool Server — Multi-library fallback architecture.

For every operation we attempt libraries in priority order and fall through
to the next one if any step raises an exception.  The chain is:

  PDF structure ops  : pypdf → pikepdf → PyMuPDF (fitz)
  Text extraction    : pypdf → pdfminer → PyMuPDF
  Watermark/draw     : reportlab → PyMuPDF
  DOCX → PDF         : python-docx + reportlab → python-docx + PyMuPDF
  XLSX → PDF         : openpyxl + reportlab → openpyxl + PyMuPDF
  PDF → DOCX         : pypdf/pdfminer text → python-docx  (text extraction has own fallback)
  Compression        : pypdf → pikepdf → qpdf (subprocess)

Each public function is wrapped so callers never see "library not found" —
they either get a result or a clear human-readable error.
"""

import os, io, base64, logging, subprocess, tempfile, traceback
from flask import Flask, request, jsonify
from flask_cors import CORS

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
log = logging.getLogger(__name__)

app = Flask(__name__)
CORS(app)

# ─── library availability flags ──────────────────────────────────────────────

try:
    from pypdf import PdfReader, PdfWriter
    HAS_PYPDF = True
except Exception:
    HAS_PYPDF = False
    log.warning("pypdf not available")

try:
    import pikepdf
    HAS_PIKEPDF = True
except Exception:
    HAS_PIKEPDF = False
    log.warning("pikepdf not available")

try:
    import fitz  # PyMuPDF
    HAS_FITZ = True
except Exception:
    HAS_FITZ = False
    log.warning("PyMuPDF (fitz) not available")

try:
    from reportlab.lib.pagesizes import letter, landscape
    from reportlab.lib import colors
    from reportlab.lib.units import inch
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.pdfgen import canvas as rl_canvas
    from reportlab.lib.colors import Color
    HAS_REPORTLAB = True
except Exception:
    HAS_REPORTLAB = False
    log.warning("reportlab not available")

try:
    from pdfminer.high_level import extract_text as pdfminer_extract
    HAS_PDFMINER = True
except Exception:
    HAS_PDFMINER = False
    log.warning("pdfminer not available")

try:
    from docx import Document as DocxDocument
    from docx.shared import Pt, RGBColor
    HAS_DOCX = True
except Exception:
    HAS_DOCX = False
    log.warning("python-docx not available")

try:
    import openpyxl
    HAS_OPENPYXL = True
except Exception:
    HAS_OPENPYXL = False
    log.warning("openpyxl not available")


# ─── helpers ─────────────────────────────────────────────────────────────────

def b64dec(s): return base64.b64decode(s)
def b64enc(b): return base64.b64encode(b).decode()
def to_buf(b64): return io.BytesIO(b64dec(b64))

def with_tmp(data: bytes, suffix=".pdf"):
    """Write bytes to a named temp file, return path. Caller must delete."""
    fd, path = tempfile.mkstemp(suffix=suffix)
    os.write(fd, data)
    os.close(fd)
    return path

def try_chain(label, *fns):
    """Try each callable in order; return first success or raise last error."""
    last_err = None
    for fn in fns:
        name = getattr(fn, "__name__", repr(fn))
        try:
            result = fn()
            log.info(f"[{label}] succeeded via {name}")
            return result
        except Exception as e:
            log.warning(f"[{label}] {name} failed: {e}")
            last_err = e
    raise RuntimeError(f"{label} — all backends failed. Last error: {last_err}")


# ─── text extraction ─────────────────────────────────────────────────────────

def extract_text_from_pdf(raw: bytes) -> list:
    """Return list of per-page text strings. Tries pypdf → pdfminer → fitz."""

    def via_pypdf():
        reader = PdfReader(io.BytesIO(raw))
        return [p.extract_text() or "" for p in reader.pages]

    def via_pdfminer():
        text = pdfminer_extract(io.BytesIO(raw))
        pages = text.split("\x0c")
        return [p.strip() for p in pages if p.strip()]

    def via_fitz():
        doc = fitz.open(stream=raw, filetype="pdf")
        return [doc[i].get_text() for i in range(len(doc))]

    chain = []
    if HAS_PYPDF:    chain.append(via_pypdf)
    if HAS_PDFMINER: chain.append(via_pdfminer)
    if HAS_FITZ:     chain.append(via_fitz)
    if not chain: raise RuntimeError("No text extraction library available")
    return try_chain("extract_text", *chain)


def get_page_count(raw: bytes) -> int:
    def via_pypdf():   return len(PdfReader(io.BytesIO(raw)).pages)
    def via_pikepdf(): return len(pikepdf.open(io.BytesIO(raw)).pages)
    def via_fitz():    return len(fitz.open(stream=raw, filetype="pdf"))

    chain = []
    if HAS_PYPDF:   chain.append(via_pypdf)
    if HAS_PIKEPDF: chain.append(via_pikepdf)
    if HAS_FITZ:    chain.append(via_fitz)
    return try_chain("page_count", *chain)


# ─── core PDF structure ops ───────────────────────────────────────────────────

def op_merge(raws: list) -> bytes:
    def via_pypdf():
        writer = PdfWriter()
        for raw in raws:
            for page in PdfReader(io.BytesIO(raw)).pages:
                writer.add_page(page)
        buf = io.BytesIO(); writer.write(buf); return buf.getvalue()

    def via_pikepdf():
        base = pikepdf.open(io.BytesIO(raws[0]))
        for raw in raws[1:]:
            src = pikepdf.open(io.BytesIO(raw))
            base.pages.extend(src.pages)
        buf = io.BytesIO(); base.save(buf); return buf.getvalue()

    def via_fitz():
        out = fitz.open()
        for raw in raws:
            src = fitz.open(stream=raw, filetype="pdf")
            out.insert_pdf(src)
        return out.tobytes(garbage=4, deflate=True)

    chain = []
    if HAS_PYPDF:   chain.append(via_pypdf)
    if HAS_PIKEPDF: chain.append(via_pikepdf)
    if HAS_FITZ:    chain.append(via_fitz)
    return try_chain("merge", *chain)


def op_split(raw: bytes, mode: str, ranges=None) -> list:
    """Returns list of (filename, bytes)."""

    def _groups(total):
        if mode == "all":
            return [(f"page_{i+1}.pdf", [i]) for i in range(total)]
        result = []
        for r in (ranges or []):
            s, e = r["start"] - 1, r["end"]
            result.append((f"pages_{r['start']}-{r['end']}.pdf", list(range(s, e))))
        return result

    def via_pypdf():
        reader = PdfReader(io.BytesIO(raw))
        out = []
        for name, idxs in _groups(len(reader.pages)):
            w = PdfWriter()
            for i in idxs: w.add_page(reader.pages[i])
            buf = io.BytesIO(); w.write(buf)
            out.append((name, buf.getvalue()))
        return out

    def via_pikepdf():
        src = pikepdf.open(io.BytesIO(raw))
        out = []
        for name, idxs in _groups(len(src.pages)):
            pdf = pikepdf.Pdf.new()
            for i in idxs: pdf.pages.append(src.pages[i])
            buf = io.BytesIO(); pdf.save(buf)
            out.append((name, buf.getvalue()))
        return out

    def via_fitz():
        src = fitz.open(stream=raw, filetype="pdf")
        out = []
        for name, idxs in _groups(len(src)):
            doc = fitz.open()
            doc.insert_pdf(src, from_page=idxs[0], to_page=idxs[-1])
            out.append((name, doc.tobytes(garbage=4, deflate=True)))
        return out

    chain = []
    if HAS_PYPDF:   chain.append(via_pypdf)
    if HAS_PIKEPDF: chain.append(via_pikepdf)
    if HAS_FITZ:    chain.append(via_fitz)
    return try_chain("split", *chain)


def op_rotate(raw: bytes, rotations: dict) -> bytes:
    """rotations: {str(page_idx): degrees}"""

    def via_pypdf():
        reader = PdfReader(io.BytesIO(raw))
        writer = PdfWriter()
        for i, page in enumerate(reader.pages):
            deg = rotations.get(str(i), 0)
            if deg: page.rotate(deg)
            writer.add_page(page)
        buf = io.BytesIO(); writer.write(buf); return buf.getvalue()

    def via_pikepdf():
        pdf = pikepdf.open(io.BytesIO(raw))
        for i, page in enumerate(pdf.pages):
            deg = rotations.get(str(i), 0)
            if deg:
                cur = int(page.get("/Rotate", 0))
                page["/Rotate"] = pikepdf.Decimal((cur + deg) % 360)
        buf = io.BytesIO(); pdf.save(buf); return buf.getvalue()

    def via_fitz():
        doc = fitz.open(stream=raw, filetype="pdf")
        for i in range(len(doc)):
            deg = rotations.get(str(i), 0)
            if deg:
                doc[i].set_rotation((doc[i].rotation + deg) % 360)
        return doc.tobytes(garbage=4, deflate=True)

    chain = []
    if HAS_PYPDF:   chain.append(via_pypdf)
    if HAS_PIKEPDF: chain.append(via_pikepdf)
    if HAS_FITZ:    chain.append(via_fitz)
    return try_chain("rotate", *chain)


def op_remove(raw: bytes, to_remove: set) -> bytes:
    def via_pypdf():
        reader = PdfReader(io.BytesIO(raw))
        writer = PdfWriter()
        for i, page in enumerate(reader.pages):
            if i not in to_remove: writer.add_page(page)
        buf = io.BytesIO(); writer.write(buf); return buf.getvalue()

    def via_pikepdf():
        pdf = pikepdf.open(io.BytesIO(raw))
        for i in sorted(to_remove, reverse=True):
            del pdf.pages[i]
        buf = io.BytesIO(); pdf.save(buf); return buf.getvalue()

    def via_fitz():
        doc = fitz.open(stream=raw, filetype="pdf")
        doc.delete_pages(sorted(to_remove))
        return doc.tobytes(garbage=4, deflate=True)

    chain = []
    if HAS_PYPDF:   chain.append(via_pypdf)
    if HAS_PIKEPDF: chain.append(via_pikepdf)
    if HAS_FITZ:    chain.append(via_fitz)
    return try_chain("remove", *chain)


def op_reorder(raw: bytes, order: list) -> bytes:
    def via_pypdf():
        reader = PdfReader(io.BytesIO(raw))
        writer = PdfWriter()
        for idx in order: writer.add_page(reader.pages[idx])
        buf = io.BytesIO(); writer.write(buf); return buf.getvalue()

    def via_pikepdf():
        src = pikepdf.open(io.BytesIO(raw))
        pdf = pikepdf.Pdf.new()
        for idx in order: pdf.pages.append(src.pages[idx])
        buf = io.BytesIO(); pdf.save(buf); return buf.getvalue()

    def via_fitz():
        src = fitz.open(stream=raw, filetype="pdf")
        out = fitz.open()
        for idx in order:
            out.insert_pdf(src, from_page=idx, to_page=idx)
        return out.tobytes(garbage=4, deflate=True)

    chain = []
    if HAS_PYPDF:   chain.append(via_pypdf)
    if HAS_PIKEPDF: chain.append(via_pikepdf)
    if HAS_FITZ:    chain.append(via_fitz)
    return try_chain("reorder", *chain)


def op_compress(raw: bytes) -> bytes:
    def via_pypdf():
        reader = PdfReader(io.BytesIO(raw))
        writer = PdfWriter()
        for page in reader.pages:
            page.compress_content_streams()
            writer.add_page(page)
        writer.compress_identical_objects(remove_identicals=True, remove_orphans=True)
        buf = io.BytesIO(); writer.write(buf); return buf.getvalue()

    def via_pikepdf():
        pdf = pikepdf.open(io.BytesIO(raw))
        buf = io.BytesIO()
        pdf.save(buf, compress_streams=True,
                 object_stream_mode=pikepdf.ObjectStreamMode.generate)
        return buf.getvalue()

    def via_fitz():
        doc = fitz.open(stream=raw, filetype="pdf")
        return doc.tobytes(garbage=4, deflate=True, clean=True)

    def via_qpdf():
        tmp_in = with_tmp(raw)
        tmp_out = tmp_in + "_out.pdf"
        try:
            subprocess.run(["qpdf", "--compress-streams=y",
                            "--object-streams=generate", tmp_in, tmp_out],
                           check=True, capture_output=True)
            with open(tmp_out, "rb") as f: return f.read()
        finally:
            for p in [tmp_in, tmp_out]:
                try: os.unlink(p)
                except: pass

    chain = []
    if HAS_PYPDF:   chain.append(via_pypdf)
    if HAS_PIKEPDF: chain.append(via_pikepdf)
    if HAS_FITZ:    chain.append(via_fitz)
    chain.append(via_qpdf)
    return try_chain("compress", *chain)


def op_protect(raw: bytes, password: str) -> bytes:
    def via_pypdf():
        reader = PdfReader(io.BytesIO(raw))
        writer = PdfWriter()
        for page in reader.pages: writer.add_page(page)
        writer.encrypt(password)
        buf = io.BytesIO(); writer.write(buf); return buf.getvalue()

    def via_pikepdf():
        pdf = pikepdf.open(io.BytesIO(raw))
        buf = io.BytesIO()
        pdf.save(buf, encryption=pikepdf.Encryption(
            owner=password, user=password, R=6))
        return buf.getvalue()

    def via_qpdf():
        tmp_in = with_tmp(raw)
        tmp_out = tmp_in + "_enc.pdf"
        try:
            subprocess.run(["qpdf", f"--encrypt={password}", password, "256",
                            "--", tmp_in, tmp_out],
                           check=True, capture_output=True)
            with open(tmp_out, "rb") as f: return f.read()
        finally:
            for p in [tmp_in, tmp_out]:
                try: os.unlink(p)
                except: pass

    chain = []
    if HAS_PYPDF:   chain.append(via_pypdf)
    if HAS_PIKEPDF: chain.append(via_pikepdf)
    chain.append(via_qpdf)
    return try_chain("protect", *chain)


def op_unlock(raw: bytes, password: str) -> bytes:
    def via_pypdf():
        reader = PdfReader(io.BytesIO(raw))
        if reader.is_encrypted:
            r = reader.decrypt(password)
            if r == 0: raise ValueError("Wrong password")
        writer = PdfWriter()
        for page in reader.pages: writer.add_page(page)
        buf = io.BytesIO(); writer.write(buf); return buf.getvalue()

    def via_pikepdf():
        pdf = pikepdf.open(io.BytesIO(raw), password=password)
        buf = io.BytesIO(); pdf.save(buf); return buf.getvalue()

    def via_qpdf():
        tmp_in = with_tmp(raw)
        tmp_out = tmp_in + "_dec.pdf"
        try:
            subprocess.run(["qpdf", f"--password={password}", "--decrypt",
                            tmp_in, tmp_out],
                           check=True, capture_output=True)
            with open(tmp_out, "rb") as f: return f.read()
        finally:
            for p in [tmp_in, tmp_out]:
                try: os.unlink(p)
                except: pass

    chain = []
    if HAS_PYPDF:   chain.append(via_pypdf)
    if HAS_PIKEPDF: chain.append(via_pikepdf)
    chain.append(via_qpdf)
    return try_chain("unlock", *chain)


def op_watermark(raw: bytes, text: str, opacity: float) -> bytes:
    def via_reportlab_pypdf():
        wm_buf = io.BytesIO()
        c = rl_canvas.Canvas(wm_buf, pagesize=letter)
        w, h = letter
        c.saveState()
        c.setFillColor(Color(0.5, 0.5, 0.5, alpha=opacity))
        c.setFont("Helvetica-Bold", 60)
        c.translate(w / 2, h / 2)
        c.rotate(45)
        c.drawCentredString(0, 0, text)
        c.restoreState()
        c.save()
        wm_buf.seek(0)
        wm_page = PdfReader(wm_buf).pages[0]
        reader = PdfReader(io.BytesIO(raw))
        writer = PdfWriter()
        for page in reader.pages:
            page.merge_page(wm_page)
            writer.add_page(page)
        buf = io.BytesIO(); writer.write(buf); return buf.getvalue()

    def via_reportlab_pikepdf():
        # stamp each page with a reportlab-generated watermark via pikepdf overlay
        wm_buf = io.BytesIO()
        c = rl_canvas.Canvas(wm_buf, pagesize=letter)
        w, h = letter
        c.saveState()
        c.setFillColor(Color(0.5, 0.5, 0.5, alpha=opacity))
        c.setFont("Helvetica-Bold", 60)
        c.translate(w / 2, h / 2)
        c.rotate(45)
        c.drawCentredString(0, 0, text)
        c.restoreState()
        c.save()
        wm_buf.seek(0)
        wm_pdf = pikepdf.open(wm_buf)
        wm_xobj = pikepdf.Page(wm_pdf.pages[0]).as_form_xobject()
        pdf = pikepdf.open(io.BytesIO(raw))
        for page in pdf.pages:
            page_obj = pikepdf.Page(page)
            page_obj.add_overlay(wm_xobj)
        buf = io.BytesIO(); pdf.save(buf); return buf.getvalue()

    def via_fitz():
        doc = fitz.open(stream=raw, filetype="pdf")
        for page in doc:
            r = page.rect
            fontsize = min(r.width, r.height) * 0.12
            pos = fitz.Point(r.width * 0.15, r.height * 0.55)
            page.insert_text(
                pos, text,
                fontsize=fontsize,
                rotate=45,
                color=(0.5, 0.5, 0.5),
                fill_opacity=opacity,
            )
        return doc.tobytes(garbage=4, deflate=True)

    chain = []
    if HAS_REPORTLAB and HAS_PYPDF:   chain.append(via_reportlab_pypdf)
    if HAS_REPORTLAB and HAS_PIKEPDF: chain.append(via_reportlab_pikepdf)
    if HAS_FITZ:                       chain.append(via_fitz)
    return try_chain("watermark", *chain)


# ─── conversion ops ───────────────────────────────────────────────────────────

def op_docx_to_pdf(docx_raw: bytes) -> bytes:
    def via_reportlab():
        doc = DocxDocument(io.BytesIO(docx_raw))
        buf = io.BytesIO()
        pdf_doc = SimpleDocTemplate(buf, pagesize=letter,
                                    rightMargin=72, leftMargin=72,
                                    topMargin=72, bottomMargin=72)
        styles = getSampleStyleSheet()
        story = []
        for para in doc.paragraphs:
            t = para.text.strip()
            if not t:
                story.append(Spacer(1, 6)); continue
            sn = para.style.name if para.style else "Normal"
            if "Heading 1" in sn:   story.append(Paragraph(t, styles["Heading1"]))
            elif "Heading 2" in sn: story.append(Paragraph(t, styles["Heading2"]))
            elif "Heading 3" in sn: story.append(Paragraph(t, styles["Heading3"]))
            else:                   story.append(Paragraph(t, styles["Normal"]))
            story.append(Spacer(1, 4))
        pdf_doc.build(story)
        return buf.getvalue()

    def via_fitz():
        doc = DocxDocument(io.BytesIO(docx_raw))
        lines = []
        for para in doc.paragraphs:
            t = para.text.strip()
            if not t: continue
            sn = para.style.name if para.style else ""
            if "Heading 1" in sn:   lines.append(f"<h1>{t}</h1>")
            elif "Heading 2" in sn: lines.append(f"<h2>{t}</h2>")
            elif "Heading 3" in sn: lines.append(f"<h3>{t}</h3>")
            else:                   lines.append(f"<p>{t}</p>")
        html = "<html><body>" + "".join(lines) + "</body></html>"
        fitz_doc = fitz.open()
        try:
            story = fitz.Story(html=html)
            w = fitz.DocumentWriter(fitz_doc)
            mb = fitz.paper_rect("letter")
            where = mb + (36, 36, -36, -36)
            more = True
            while more:
                dev = w.begin_page(mb)
                more, _ = story.place(where)
                story.draw(dev)
                w.end_page()
            w.close()
        except Exception:
            page = fitz_doc.new_page()
            page.insert_htmlbox(page.rect + (36, 36, -36, -36), html)
        return fitz_doc.tobytes(garbage=4, deflate=True)

    chain = []
    if HAS_DOCX and HAS_REPORTLAB: chain.append(via_reportlab)
    if HAS_DOCX and HAS_FITZ:      chain.append(via_fitz)
    return try_chain("docx_to_pdf", *chain)


def op_excel_to_pdf(xlsx_raw: bytes) -> bytes:
    def via_reportlab():
        wb = openpyxl.load_workbook(io.BytesIO(xlsx_raw), data_only=True)
        buf = io.BytesIO()
        pdf_doc = SimpleDocTemplate(buf, pagesize=landscape(letter),
                                    rightMargin=36, leftMargin=36,
                                    topMargin=36, bottomMargin=36)
        styles = getSampleStyleSheet()
        story = []
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            story.append(Paragraph(f"Sheet: {sheet_name}", styles["Heading2"]))
            story.append(Spacer(1, 8))
            table_data = []
            for row in ws.iter_rows(values_only=True):
                row_data = [str(c) if c is not None else "" for c in row]
                if any(c.strip() for c in row_data):
                    table_data.append(row_data)
            if table_data:
                col_count = max(len(r) for r in table_data)
                for row in table_data:
                    while len(row) < col_count: row.append("")
                t = Table(table_data, repeatRows=1)
                t.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1a1a2e")),
                    ("TEXTCOLOR",  (0, 0), (-1, 0), colors.white),
                    ("FONTNAME",   (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE",   (0, 0), (-1, -1), 8),
                    ("GRID",       (0, 0), (-1, -1), 0.5, colors.HexColor("#cccccc")),
                    ("ROWBACKGROUNDS", (0,1), (-1,-1),
                     [colors.white, colors.HexColor("#f5f5f5")]),
                    ("TOPPADDING",    (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]))
                story.append(t)
            story.append(Spacer(1, 20))
        pdf_doc.build(story)
        return buf.getvalue()

    def via_fitz():
        wb = openpyxl.load_workbook(io.BytesIO(xlsx_raw), data_only=True)
        doc = fitz.open()
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            rows = []
            for row in ws.iter_rows(values_only=True):
                cells = [str(c) if c is not None else "" for c in row]
                if any(c.strip() for c in cells):
                    rows.append(cells)
            if not rows: continue
            html = f"<h2>Sheet: {sheet_name}</h2><table border='1' cellpadding='4'>"
            for i, row in enumerate(rows):
                tag = "th" if i == 0 else "td"
                html += "<tr>" + "".join(f"<{tag}>{c}</{tag}>" for c in row) + "</tr>"
            html += "</table>"
            page = doc.new_page(width=842, height=595)
            page.insert_htmlbox(page.rect + (20, 20, -20, -20), html)
        if len(doc) == 0: doc.new_page()
        return doc.tobytes(garbage=4, deflate=True)

    chain = []
    if HAS_OPENPYXL and HAS_REPORTLAB: chain.append(via_reportlab)
    if HAS_OPENPYXL and HAS_FITZ:      chain.append(via_fitz)
    return try_chain("excel_to_pdf", *chain)


def op_pdf_to_docx(raw: bytes) -> bytes:
    if not HAS_DOCX:
        raise RuntimeError("python-docx is required for PDF→DOCX conversion")
    # extract_text_from_pdf has its own fallback chain internally
    pages = extract_text_from_pdf(raw)
    doc = DocxDocument()
    doc.add_heading("Converted from PDF", 0)
    for i, text in enumerate(pages):
        if i > 0: doc.add_page_break()
        doc.add_heading(f"Page {i + 1}", level=2)
        for line in text.split("\n"):
            line = line.strip()
            if line: doc.add_paragraph(line)
    buf = io.BytesIO(); doc.save(buf); return buf.getvalue()


# ─── Flask routes ─────────────────────────────────────────────────────────────

def ok(result_bytes, filename):
    return jsonify({"result": b64enc(result_bytes), "filename": filename})

def safe(fn):
    try:
        return fn()
    except Exception as e:
        log.error(traceback.format_exc())
        return jsonify({"error": str(e)}), 500


@app.route("/health")
def health():
    libs = {
        "pypdf": HAS_PYPDF, "pikepdf": HAS_PIKEPDF, "fitz/PyMuPDF": HAS_FITZ,
        "reportlab": HAS_REPORTLAB, "pdfminer": HAS_PDFMINER,
        "python-docx": HAS_DOCX, "openpyxl": HAS_OPENPYXL,
    }
    return jsonify({"status": "ok", "libraries": libs})


@app.route("/info", methods=["POST"])
def pdf_info():
    def run():
        raw = b64dec(request.json["file"])
        count = get_page_count(raw)
        meta = {}
        if HAS_PYPDF:
            try:
                m = PdfReader(io.BytesIO(raw)).metadata or {}
                meta = {"title": m.get("/Title",""), "author": m.get("/Author",""),
                        "creator": m.get("/Creator","")}
            except: pass
        elif HAS_FITZ:
            try:
                m = fitz.open(stream=raw, filetype="pdf").metadata
                meta = {"title": m.get("title",""), "author": m.get("author",""),
                        "creator": m.get("creator","")}
            except: pass
        return jsonify({"pages": count, **meta})
    return safe(run)


@app.route("/merge", methods=["POST"])
def merge():
    return safe(lambda: ok(op_merge([b64dec(f) for f in request.json["files"]]), "merged.pdf"))


@app.route("/split", methods=["POST"])
def split():
    def run():
        d = request.json
        pairs = op_split(b64dec(d["file"]), d.get("mode", "all"), d.get("ranges"))
        return jsonify({"results": [{"filename": n, "data": b64enc(b)} for n, b in pairs]})
    return safe(run)


@app.route("/rotate", methods=["POST"])
def rotate():
    def run():
        d = request.json
        return ok(op_rotate(b64dec(d["file"]), d.get("rotations", {})), "rotated.pdf")
    return safe(run)


@app.route("/remove", methods=["POST"])
def remove_pages():
    def run():
        d = request.json
        return ok(op_remove(b64dec(d["file"]), set(d["pages"])), "modified.pdf")
    return safe(run)


@app.route("/reorder", methods=["POST"])
def reorder():
    def run():
        d = request.json
        return ok(op_reorder(b64dec(d["file"]), d["order"]), "reordered.pdf")
    return safe(run)


@app.route("/compress", methods=["POST"])
def compress():
    return safe(lambda: ok(op_compress(b64dec(request.json["file"])), "compressed.pdf"))


@app.route("/protect", methods=["POST"])
def protect():
    def run():
        d = request.json
        return ok(op_protect(b64dec(d["file"]), d["password"]), "protected.pdf")
    return safe(run)


@app.route("/unlock", methods=["POST"])
def unlock():
    def run():
        d = request.json
        return ok(op_unlock(b64dec(d["file"]), d.get("password", "")), "unlocked.pdf")
    return safe(run)


@app.route("/watermark", methods=["POST"])
def watermark():
    def run():
        d = request.json
        return ok(op_watermark(b64dec(d["file"]), d.get("text", "CONFIDENTIAL"),
                               d.get("opacity", 0.15)), "watermarked.pdf")
    return safe(run)


@app.route("/docx-to-pdf", methods=["POST"])
def docx_to_pdf():
    return safe(lambda: ok(op_docx_to_pdf(b64dec(request.json["file"])), "converted.pdf"))


@app.route("/excel-to-pdf", methods=["POST"])
def excel_to_pdf():
    return safe(lambda: ok(op_excel_to_pdf(b64dec(request.json["file"])), "converted.pdf"))


@app.route("/pdf-to-docx", methods=["POST"])
def pdf_to_docx():
    return safe(lambda: ok(op_pdf_to_docx(b64dec(request.json["file"])), "converted.docx"))


if __name__ == "__main__":
    log.info("Starting PDF Suite server on port 5050")
    log.info(f"Libraries: pypdf={HAS_PYPDF} pikepdf={HAS_PIKEPDF} fitz={HAS_FITZ} "
             f"reportlab={HAS_REPORTLAB} pdfminer={HAS_PDFMINER} "
             f"docx={HAS_DOCX} openpyxl={HAS_OPENPYXL}")
    app.run(host="0.0.0.0", port=5050, debug=False)
