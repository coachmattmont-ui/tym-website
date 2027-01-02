#!/usr/bin/env python3
"""Regenerate the printable smart home prewire checklist PDF.

Reads the checklist table from the prewire guide so the PDF stays in sync
when that table changes.
"""

from __future__ import annotations

import html
import re
from pathlib import Path

from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[1]
GUIDE = ROOT / "learn/what-to-prewire-smart-home/index.html"
LOGO = Path(__file__).resolve().parent / "tym-logo-footer.png"
OUT = ROOT / "downloads/smart-home-prewire-checklist.pdf"
GUIDE_URL = "https://tymhomes.com/learn/what-to-prewire-smart-home/"

pdfmetrics.registerFont(TTFont("DejaVu", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))
pdfmetrics.registerFont(TTFont("DejaVuBold", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"))


def cell_text(raw: str) -> str:
    text = re.sub(r"<[^>]+>", "", raw)
    return html.unescape(text).strip()


def checklist_rows() -> list[tuple[str, str, str]]:
    page = GUIDE.read_text()
    table = re.search(r'<div class="prewire-table">\s*<table>(.*?)</table>', page, re.S)
    if not table:
        raise SystemExit("checklist table not found")
    rows = []
    for row in re.findall(r"<tr>(.*?)</tr>", table.group(1), re.S):
        cells = [cell_text(cell) for cell in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, re.S)]
        if len(cells) == 3 and cells[0] != "Category":
            rows.append((cells[0], cells[1], cells[2]))
    if not rows:
        raise SystemExit("checklist table has no rows")
    return rows


def wrap(text: str, font: str, size: float, width: float) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        trial = word if not current else current + " " + word
        if pdfmetrics.stringWidth(trial, font, size) <= width:
            current = trial
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines or [""]


def draw_watermark(c: canvas.Canvas, width: float, height: float) -> None:
    c.saveState()
    c.setFillColorRGB(0.55, 0.55, 0.55)
    try:
        c.setFillAlpha(0.08)
    except Exception:
        pass
    c.translate(width / 2, height / 2)
    c.rotate(32)
    c.setFont("DejaVuBold", 92)
    c.drawCentredString(0, 0, "TYM")
    c.restoreState()


def draw_footer(c: canvas.Canvas, width: float) -> None:
    c.setStrokeColorRGB(0.75, 0.75, 0.75)
    c.setLineWidth(0.4)
    c.line(0.6 * inch, 0.62 * inch, width - 0.6 * inch, 0.62 * inch)
    if LOGO.exists():
        c.drawImage(str(LOGO), 0.6 * inch, 0.28 * inch, width=1.35 * inch, height=0.28 * inch, mask="auto", preserveAspectRatio=True)
    c.setFillColorRGB(0.15, 0.15, 0.15)
    c.setFont("DejaVu", 8)
    c.drawRightString(width - 0.6 * inch, 0.38 * inch, "tymhomes.com")
    c.setFont("DejaVu", 7.5)
    c.drawString(0.6 * inch, 0.14 * inch, GUIDE_URL)


def build() -> None:
    rows = checklist_rows()
    width, height = letter
    OUT.parent.mkdir(parents=True, exist_ok=True)
    c = canvas.Canvas(str(OUT), pagesize=letter)
    c.setTitle("Smart Home Prewire Checklist")
    c.setAuthor("Tym")
    c.setSubject(GUIDE_URL)

    left = 0.55 * inch
    right = width - 0.55 * inch
    table_width = right - left
    cols = [1.7 * inch, 2.55 * inch, table_width - 1.7 * inch - 2.55 * inch]
    top = height - 0.62 * inch

    def new_page() -> float:
        draw_watermark(c, width, height)
        draw_footer(c, width)
        c.setFillColorRGB(0, 0, 0)
        c.setFont("DejaVuBold", 16)
        c.drawString(left, height - 0.58 * inch, "Smart Home Prewire Checklist")
        c.setFont("DejaVu", 8.5)
        c.drawString(left, height - 0.76 * inch, "Printable cable list from the Tym prewire guide.")
        return height - 1.02 * inch

    y = new_page()
    header_h = 18
    c.setFillColorRGB(0.94, 0.94, 0.94)
    c.rect(left, y - header_h, table_width, header_h, fill=1, stroke=0)
    c.setFillColorRGB(0, 0, 0)
    c.setFont("DejaVuBold", 8)
    x = left
    for label, col in zip(("Category", "Cable type", "Quantity"), cols):
        c.drawString(x + 4, y - 12, label)
        x += col
    y -= header_h

    font_size = 7.6
    leading = 9.2
    for category, cable, quantity in rows:
        wrapped = [
            wrap(category, "DejaVu", font_size, cols[0] - 8),
            wrap(cable, "DejaVu", font_size, cols[1] - 8),
            wrap(quantity, "DejaVu", font_size, cols[2] - 8),
        ]
        row_h = max(len(lines) for lines in wrapped) * leading + 6
        if y - row_h < 0.78 * inch:
            c.showPage()
            y = new_page()
        c.setStrokeColorRGB(0.82, 0.82, 0.82)
        c.setLineWidth(0.3)
        c.line(left, y - row_h, right, y - row_h)
        c.setFillColorRGB(0, 0, 0)
        c.setFont("DejaVu", font_size)
        x = left
        for lines, col in zip(wrapped, cols):
            text_y = y - 11
            for line in lines:
                c.drawString(x + 4, text_y, line)
                text_y -= leading
            x += col
        y -= row_h

    c.save()
    size = OUT.stat().st_size
    if size >= 300 * 1024:
        raise SystemExit(f"PDF is {size} bytes; keep it under 300 KB")
    print(f"wrote {OUT} ({size} bytes, {len(rows)} rows)")


if __name__ == "__main__":
    build()
