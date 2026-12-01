"""Build the Turkish, table-free MySQL assignment PDF from its Markdown source.

Usage: python tools/build_mysql_assignment_pdf.py
Documentation-only dependency: reportlab (not required by the web app).
"""

from __future__ import annotations

import argparse
import re
from html import escape
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "docs/mysql-is-dagilimi.md"
OUTPUT = ROOT / "output/pdf/ukus-mysql-is-dagilimi.pdf"
INK = colors.HexColor("#243148")
MUTED = colors.HexColor("#69758A")
ACCENT = colors.HexColor("#626BA3")


def font_file(names: list[str]) -> Path:
    directories = [
        Path("C:/Windows/Fonts"),
        Path("/usr/share/fonts/truetype/dejavu"),
        Path("/usr/share/fonts/truetype/liberation2"),
    ]
    for directory in directories:
        for name in names:
            path = directory / name
            if path.is_file():
                return path
    raise FileNotFoundError(f"Install a Turkish-capable font; searched: {names}")


def register_fonts() -> None:
    pdfmetrics.registerFont(
        TTFont("Body", str(font_file(["arial.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf"])))
    )
    pdfmetrics.registerFont(
        TTFont("BodyBold", str(font_file(["arialbd.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf"])))
    )
    pdfmetrics.registerFont(
        TTFont("Code", str(font_file(["consola.ttf", "DejaVuSansMono.ttf", "LiberationMono-Regular.ttf"])))
    )
    pdfmetrics.registerFontFamily("Body", normal="Body", bold="BodyBold", italic="Body", boldItalic="BodyBold")


def markup(text: str) -> str:
    result = escape(text)
    result = re.sub(r"`([^`]+)`", r'<font name="Code" size="9.1">\1</font>', result)
    result = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", result)
    result = re.sub(r"\[([^\]]+)\]\((https://[^)]+)\)", r'<link href="\2" color="#626BA3">\1</link>', result)
    return result.replace("\u2011", "-").replace("\u2013", "-").replace("\u2014", "-")


def build(output: Path = OUTPUT) -> None:
    register_fonts()
    source = SOURCE.read_text(encoding="utf-8")
    pages = source.split("<!-- pagebreak -->")
    expected = [8, 6, 5]
    ownership = []
    for page, count in zip(pages[1:4], expected, strict=False):
        names = re.findall(r"^- \*\*(\w+):\*\*", page, re.M)
        assert len(names) == count, f"Incorrect assignment count: {names}"
        ownership.extend(names)
    assert len(ownership) == len(set(ownership)) == 19
    assert not re.search(r"^\s*\|", source, re.M), "The document must not contain tables."

    styles = {
        "title": ParagraphStyle(
            "Title", fontName="BodyBold", fontSize=24, leading=28, textColor=INK, spaceAfter=9, keepWithNext=True
        ),
        "h2": ParagraphStyle(
            "Heading",
            fontName="BodyBold",
            fontSize=12.2,
            leading=16,
            textColor=INK,
            spaceBefore=10,
            spaceAfter=6,
            keepWithNext=True,
        ),
        "body": ParagraphStyle(
            "Body", fontName="Body", fontSize=10.2, leading=14.4, textColor=INK, spaceAfter=7, alignment=TA_LEFT
        ),
        "bullet": ParagraphStyle(
            "Bullet",
            fontName="Body",
            fontSize=10,
            leading=14.2,
            textColor=INK,
            spaceAfter=5,
            leftIndent=12,
            firstLineIndent=0,
            bulletIndent=0,
        ),
        "reference": ParagraphStyle(
            "Reference",
            fontName="Body",
            fontSize=9,
            leading=12,
            textColor=MUTED,
            spaceAfter=4,
            leftIndent=12,
            bulletIndent=0,
        ),
        "subtitle": ParagraphStyle(
            "Subtitle", fontName="Body", fontSize=10.7, leading=15, textColor=MUTED, spaceAfter=10
        ),
    }
    story = []
    for index, page in enumerate(pages):
        if index:
            story.append(PageBreak())
        paragraphs = [block.strip() for block in re.split(r"\n\s*\n", page.strip()) if block.strip()]
        after_title = False
        for block in paragraphs:
            if block.startswith("# "):
                story.append(Paragraph(markup(block[2:]), styles["title"]))
                after_title = True
            elif block.startswith("## "):
                story.append(Paragraph(markup(block[3:]), styles["h2"]))
                after_title = False
            elif block.startswith("- "):
                for line in block.splitlines():
                    assert line.startswith("- "), line
                    style = styles["reference"] if re.match(r"^- \[\d+\]", line) else styles["bullet"]
                    story.append(Paragraph(markup(line[2:]), style, bulletText="-"))
                after_title = False
            else:
                story.append(
                    Paragraph(
                        markup(" ".join(block.splitlines())), styles["subtitle"] if after_title else styles["body"]
                    )
                )
                after_title = False

    output.parent.mkdir(parents=True, exist_ok=True)
    doc = SimpleDocTemplate(
        str(output),
        pagesize=A4,
        leftMargin=53,
        rightMargin=53,
        topMargin=72,
        bottomMargin=50,
        title="UKUŞ AI - MySQL görev dağılımı",
        author="UKUŞ AI - BİL 372 ekibi",
        subject="19 tablonun üç kişiye dağılımı, bağımlılıklar ve kabul ölçütleri",
    )

    def chrome(canvas, document):
        width, height = A4
        canvas.saveState()
        canvas.setFillColor(INK)
        canvas.setFont("BodyBold", 12)
        canvas.drawString(53, height - 35, "ukuş")
        canvas.setFillColor(MUTED)
        canvas.setFont("Body", 8)
        canvas.drawString(91, height - 34, "AI inference as a service / MySQL iş planı")
        canvas.setStrokeColor(colors.HexColor("#DDE2EC"))
        canvas.setLineWidth(0.6)
        canvas.line(53, height - 47, width - 53, height - 47)
        canvas.setFont("Body", 8)
        canvas.setFillColor(MUTED)
        canvas.drawString(53, 31, "25 Ekim 2026 - BİL 372")
        canvas.drawRightString(width - 53, 31, f"{document.page} / {len(pages)}")
        canvas.restoreState()

    doc.build(story, onFirstPage=chrome, onLaterPages=chrome)
    assert doc.page == len(pages), f"Page overflow: expected {len(pages)}, got {doc.page}"
    print(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    build(args.output)
