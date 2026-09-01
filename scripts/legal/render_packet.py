#!/usr/bin/env python3
"""Render the structured Posture AI legal candidate model to counsel-editable DOCX files.

This renderer makes no approval decision. It preserves candidate status and visible
unresolved fields. The TypeScript release tooling remains the canonical hash authority.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any, Iterable

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


INK = "1F2937"
BLUE = "2E74B5"
DARK_BLUE = "1F4D78"
MUTED = "5B6472"
LIGHT = "F2F4F7"
WARNING = "FFF4CE"
RED = "9B1C1C"
CONTENT_WIDTH_DXA = 9360
TABLE_INDENT_DXA = 120


def set_cell_shading(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top: int = 80, start: int = 120, bottom: int = 80, end: int = 120) -> None:
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for edge, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{edge}"))
        if node is None:
            node = OxmlElement(f"w:{edge}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_table_geometry(table, widths: list[int]) -> None:
    table.autofit = False
    tbl_pr = table._tbl.tblPr
    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(sum(widths)))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_ind = tbl_pr.find(qn("w:tblInd"))
    if tbl_ind is None:
        tbl_ind = OxmlElement("w:tblInd")
        tbl_pr.append(tbl_ind)
    tbl_ind.set(qn("w:w"), str(TABLE_INDENT_DXA))
    tbl_ind.set(qn("w:type"), "dxa")
    grid = table._tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for width in widths:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(width))
        grid.append(col)
    for row in table.rows:
        for cell, width in zip(row.cells, widths):
            cell.width = Inches(width / 1440)
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_w = tc_pr.find(qn("w:tcW"))
            if tc_w is None:
                tc_w = OxmlElement("w:tcW")
                tc_pr.append(tc_w)
            tc_w.set(qn("w:w"), str(width))
            tc_w.set(qn("w:type"), "dxa")
            set_cell_margins(cell)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER


def font(run, name: str = "Calibri", size: float = 11, color: str = INK, bold: bool = False, italic: bool = False) -> None:
    run.font.name = name
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:hAnsi"), name)
    run.font.size = Pt(size)
    run.font.color.rgb = RGBColor.from_string(color)
    run.bold = bold
    run.italic = italic


def configure_styles(doc: Document) -> None:
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    normal.font.color.rgb = RGBColor.from_string(INK)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.10
    for name, size, color, before, after in (
        ("Title", 24, "000000", 0, 6),
        ("Subtitle", 12, MUTED, 0, 14),
        ("Heading 1", 16, BLUE, 16, 8),
        ("Heading 2", 13, BLUE, 12, 6),
        ("Heading 3", 12, DARK_BLUE, 8, 4),
    ):
        style = doc.styles[name]
        style.font.name = "Calibri"
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor.from_string(color)
        style.font.bold = name != "Subtitle"
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True


def add_numbering(doc: Document) -> int:
    numbering = doc.part.numbering_part.element
    abstract_ids = [int(node.get(qn("w:abstractNumId"))) for node in numbering.findall(qn("w:abstractNum"))]
    num_ids = [int(node.get(qn("w:numId"))) for node in numbering.findall(qn("w:num"))]
    abstract_id = max(abstract_ids, default=0) + 1
    num_id = max(num_ids, default=0) + 1
    abstract = OxmlElement("w:abstractNum")
    abstract.set(qn("w:abstractNumId"), str(abstract_id))
    multi = OxmlElement("w:multiLevelType")
    multi.set(qn("w:val"), "singleLevel")
    abstract.append(multi)
    level = OxmlElement("w:lvl")
    level.set(qn("w:ilvl"), "0")
    start = OxmlElement("w:start")
    start.set(qn("w:val"), "1")
    level.append(start)
    fmt = OxmlElement("w:numFmt")
    fmt.set(qn("w:val"), "bullet")
    level.append(fmt)
    text = OxmlElement("w:lvlText")
    text.set(qn("w:val"), "•")
    level.append(text)
    p_pr = OxmlElement("w:pPr")
    tabs = OxmlElement("w:tabs")
    tab = OxmlElement("w:tab")
    tab.set(qn("w:val"), "num")
    tab.set(qn("w:pos"), "720")
    tabs.append(tab)
    p_pr.append(tabs)
    ind = OxmlElement("w:ind")
    ind.set(qn("w:left"), "720")
    ind.set(qn("w:hanging"), "360")
    p_pr.append(ind)
    spacing = OxmlElement("w:spacing")
    spacing.set(qn("w:after"), "160")
    spacing.set(qn("w:line"), "280")
    spacing.set(qn("w:lineRule"), "auto")
    p_pr.append(spacing)
    level.append(p_pr)
    abstract.append(level)
    numbering.append(abstract)
    num = OxmlElement("w:num")
    num.set(qn("w:numId"), str(num_id))
    abstract_ref = OxmlElement("w:abstractNumId")
    abstract_ref.set(qn("w:val"), str(abstract_id))
    num.append(abstract_ref)
    numbering.append(num)
    return num_id


def add_bullet(doc: Document, text: str, num_id: int) -> None:
    paragraph = doc.add_paragraph()
    p_pr = paragraph._p.get_or_add_pPr()
    num_pr = OxmlElement("w:numPr")
    ilvl = OxmlElement("w:ilvl")
    ilvl.set(qn("w:val"), "0")
    num = OxmlElement("w:numId")
    num.set(qn("w:val"), str(num_id))
    num_pr.append(ilvl)
    num_pr.append(num)
    p_pr.append(num_pr)
    run = paragraph.add_run(text)
    font(run)


def add_page_number(paragraph) -> None:
    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = paragraph.add_run("Page ")
    font(run, size=9, color=MUTED)
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.extend([begin, instr, separate, end])


def new_document(running_label: str) -> tuple[Document, int]:
    doc = Document()
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1)
    section.right_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)
    configure_styles(doc)
    header = section.header.paragraphs[0]
    header.alignment = WD_ALIGN_PARAGRAPH.LEFT
    run = header.add_run(running_label)
    font(run, size=9, color=MUTED, bold=True)
    add_page_number(section.footer.paragraphs[0])
    return doc, add_numbering(doc)


def add_candidate_masthead(doc: Document, title: str, subtitle: str, metadata: Iterable[tuple[str, str]]) -> None:
    title_p = doc.add_paragraph(style="Title")
    title_p.add_run(title)
    subtitle_p = doc.add_paragraph(style="Subtitle")
    subtitle_p.add_run(subtitle)
    warning = doc.add_table(rows=1, cols=1)
    set_table_geometry(warning, [CONTENT_WIDTH_DXA])
    set_cell_shading(warning.cell(0, 0), WARNING)
    p = warning.cell(0, 0).paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    run = p.add_run("PRODUCTION CANDIDATE - NOT EFFECTIVE UNTIL OWNER FACTS, COUNSEL APPROVAL, HUMAN VERIFICATION, AND RELEASE ACTIVATION ARE COMPLETE.")
    font(run, size=9, color=RED, bold=True)
    doc.add_paragraph()
    for label, value in metadata:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(2)
        font(p.add_run(f"{label}: "), size=9.5, bold=True)
        font(p.add_run(value), size=9.5, color=MUTED)


def render_legal_document(document: dict[str, Any], output: Path) -> None:
    doc, bullet_num = new_document(f"Posture AI | {document['title']} | Counsel Review")
    add_candidate_masthead(doc, document["title"], "Counsel-editable production candidate", [
        ("Document ID", document["id"]),
        ("Version", document["version"]),
        ("Context", f"US / en-US / {document['context']['productScope']}"),
        ("Canonical body SHA-256", document["bodySha256"]),
        ("Counsel approval reference", "{{COUNSEL_APPROVAL_REFERENCE}}"),
        ("Intended effective date", document.get("effectiveAt") or "{{LEGAL_EFFECTIVE_AT}}"),
    ])
    for section in document["sections"]:
        if section.get("heading"):
            doc.add_paragraph(section["heading"], style="Heading 1")
        for paragraph_text in section["paragraphs"]:
            paragraph = doc.add_paragraph()
            paragraph.add_run(paragraph_text)
        for bullet in section.get("bullets", []):
            add_bullet(doc, bullet, bullet_num)
    if document["kind"] == "subject_consent":
        signature_heading = doc.add_paragraph("Signature", style="Heading 1")
        signature_heading.paragraph_format.page_break_before = True
        p = doc.add_paragraph("Use this page only after counsel approves the exact final document and the document identity and hash above remain unchanged.")
        font(p.runs[0], color=RED, bold=True)
        table = doc.add_table(rows=6, cols=2)
        rows = [
            ("Person being screened", "Date of birth"),
            ("{{SCREENED_PERSON_NAME}}", "{{DATE_OF_BIRTH}}"),
            ("Signer relationship", "Signer full legal name"),
            ("{{SIGNER_RELATIONSHIP}}", "{{SIGNER_FULL_NAME}}"),
            ("Signature", "Date and time"),
            ("{{SIGNATURE}}", "{{SIGNED_AT}}"),
        ]
        for row, values in zip(table.rows, rows):
            for cell, value in zip(row.cells, values):
                cell.text = value
        set_table_geometry(table, [4680, 4680])
        for row_index in (0, 2, 4):
            for cell in table.rows[row_index].cells:
                set_cell_shading(cell, LIGHT)
                for run in cell.paragraphs[0].runs:
                    font(run, size=9.5, bold=True)
    doc.save(output)


FACT_LABELS = [
    ("legal_effective_at", "Intended legal effective date and time (UTC ISO-8601)"),
    ("legal_operator_name", "Legal operator full name"),
    ("legal_operator_entity_type", "Entity type"),
    ("legal_operator_registration_state", "Registration state"),
    ("legal_operator_address", "Principal and notices address"),
    ("privacy_contact", "Privacy request contact"),
    ("legal_notice_contact", "Legal notices contact"),
    ("support_contact", "Support contact"),
    ("states_served", "States served"),
    ("eligible_practitioner_scope", "Eligible practitioner scope"),
    ("minor_policy", "Minor policy"),
    ("hipaa_covered_entity_policy", "HIPAA / covered-entity boundary"),
    ("retention_schedule", "Retention schedule by data store"),
    ("risk_allocation_terms", "Warranty, liability, indemnity, and claim terms"),
    ("governing_law_and_disputes", "Governing law and dispute process"),
    ("provider_and_subprocessor_schedule", "Providers, subprocessors, regions, and contract posture"),
    ("incident_response_commitments", "Incident response and notification commitments"),
]


def render_facts(model: dict[str, Any], output: Path) -> None:
    doc, _ = new_document("Posture AI | Business and Legal Facts Schedule")
    add_candidate_masthead(doc, "Business and Legal Facts Schedule", "Required owner inputs for qualified counsel", [
        ("Release ID", model["releaseId"]),
        ("Launch boundary", model["launchBoundary"]),
        ("Facts SHA-256", model["factsSha256"]),
    ])
    doc.add_paragraph("Completion instructions", style="Heading 1")
    doc.add_paragraph("Complete every field, attach or cite evidence where appropriate, and write NOT APPLICABLE only when that is an intentional decision. A blank field keeps the release in candidate status. Do not use this schedule to activate production.")
    for key, label in FACT_LABELS:
        table = doc.add_table(rows=2, cols=1)
        set_table_geometry(table, [CONTENT_WIDTH_DXA])
        set_cell_shading(table.cell(0, 0), LIGHT)
        label_run = table.cell(0, 0).paragraphs[0].add_run(label)
        font(label_run, size=10, bold=True)
        value = model["facts"]["facts"].get(key) or "{{" + key.upper() + "}}"
        table.cell(1, 0).text = value + "\nEvidence/source: {{" + key.upper() + "_EVIDENCE}}"
        doc.add_paragraph()
    doc.add_paragraph("Product owner attestation", style="Heading 1")
    doc.add_paragraph("I confirm that the completed operational facts and launch boundary are accurate to the best of my knowledge and are the facts qualified counsel may rely on for the attached legal documents. My signature is not legal approval and does not activate production.")
    table = doc.add_table(rows=4, cols=2)
    rows = [
        ("Product owner name", "Title / authority"),
        ("{{PRODUCT_OWNER_NAME}}", "{{PRODUCT_OWNER_TITLE}}"),
        ("Signature", "Date and time"),
        ("{{PRODUCT_OWNER_SIGNATURE}}", "{{PRODUCT_OWNER_SIGNED_AT}}"),
    ]
    for row, values in zip(table.rows, rows):
        for cell, value in zip(row.cells, values):
            cell.text = value
    set_table_geometry(table, [4680, 4680])
    for row_index in (0, 2):
        for cell in table.rows[row_index].cells:
            set_cell_shading(cell, LIGHT)
    doc.save(output)


def render_certificate(model: dict[str, Any], output: Path, manifest: dict[str, Any] | None) -> None:
    doc, _ = new_document("Posture AI | Legal Approval Certificate")
    add_candidate_masthead(doc, "Legal Approval Certificate", "Exact-document approval and human-verification record", [
        ("Release ID", model["releaseId"]),
        ("Certificate ID", f"pai-legal-approval-{model['releaseId']}"),
        ("Facts SHA-256", model["factsSha256"]),
        ("Artifact manifest SHA-256", (manifest or {}).get("artifactManifestSha256", "{{ARTIFACT_MANIFEST_SHA256}}")),
        ("Approval status", "AWAITING SIGNATURE"),
    ])
    doc.add_paragraph("Scope of approval", style="Heading 1")
    doc.add_paragraph("Qualified counsel approves only the exact four rows below and the attached canonical text identified by document ID, version, intended effective date, audience, and canonical body SHA-256. Counsel does not attest deployment, provider configuration, clinical efficacy, or production activation. Any change to a listed field or hash voids this certificate.")
    table = doc.add_table(rows=1, cols=4)
    headers = ("Document", "Identity / version", "Canonical body SHA-256", "Artifact SHA-256")
    for cell, text in zip(table.rows[0].cells, headers):
        cell.text = text
        set_cell_shading(cell, LIGHT)
    manifest_rows = {row["kind"]: row for row in (manifest or {}).get("documents", [])}
    for document in model["documents"]:
        cells = table.add_row().cells
        artifact = manifest_rows.get(document["kind"])
        artifact_text = (
            f"DOCX {artifact['cleanDocxSha256']}\nPDF {artifact['cleanPdfSha256']}"
            if artifact else "DOCX {{DOCX_SHA256}}\nPDF {{PDF_SHA256}}"
        )
        values = (
            document["title"],
            f"{document['id']}\n{document['version']}\n{document.get('effectiveAt') or '{{LEGAL_EFFECTIVE_AT}}'}\n{document['context']['audience']}",
            document["bodySha256"],
            artifact_text,
        )
        for cell, value in zip(cells, values):
            cell.text = value
    set_table_geometry(table, [1500, 2400, 2730, 2730])
    for row in table.rows:
        for cell in row.cells:
            for paragraph in cell.paragraphs:
                paragraph.paragraph_format.space_after = Pt(2)
                for run in paragraph.runs:
                    font(run, size=7.5)
    doc.add_paragraph("Qualified counsel approval", style="Heading 1")
    doc.add_paragraph("I reviewed the completed owner facts, the clean final text, and the exact document and artifact hashes above. Subject to any written qualifications attached to this certificate, I approve only those exact documents for the stated US fitness and wellness beta scope.")
    signature = doc.add_table(rows=6, cols=2)
    rows = [
        ("Counsel name and credentials", "Organization"),
        ("{{COUNSEL_NAME_AND_CREDENTIALS}}", "{{COUNSEL_ORGANIZATION}}"),
        ("Approval reference", "Approval date and time"),
        ("{{COUNSEL_APPROVAL_REFERENCE}}", "{{COUNSEL_APPROVED_AT}}"),
        ("Signature", "Signature method"),
        ("{{COUNSEL_SIGNATURE}}", "{{SIGNATURE_METHOD}}"),
    ]
    for row, values in zip(signature.rows, rows):
        for cell, value in zip(row.cells, values):
            cell.text = value
    set_table_geometry(signature, [4680, 4680])
    for row_index in (0, 2, 4):
        for cell in signature.rows[row_index].cells:
            set_cell_shading(cell, LIGHT)
    doc.add_paragraph("Independent human verification", style="Heading 1")
    doc.add_paragraph("A named human must verify counsel's identity, authority, signature, and the returned signed-certificate file hash. Automation may not complete this section.")
    verify = doc.add_table(rows=4, cols=2)
    rows = [
        ("Verified by", "Verification date and time"),
        ("{{VERIFIED_BY}}", "{{VERIFIED_AT}}"),
        ("Signed certificate PDF SHA-256", "Custody locator"),
        ("{{SIGNED_CERTIFICATE_PDF_SHA256}}", "{{SIGNED_ARTIFACT_LOCATOR}}"),
    ]
    for row, values in zip(verify.rows, rows):
        for cell, value in zip(row.cells, values):
            cell.text = value
    set_table_geometry(verify, [4680, 4680])
    for row_index in (0, 2):
        for cell in verify.rows[row_index].cells:
            set_cell_shading(cell, LIGHT)
    doc.save(output)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--manifest")
    parser.add_argument("--certificate-only", action="store_true")
    parser.add_argument("--kind", choices=("privacy", "terms", "subject_consent", "screening_notice"))
    args = parser.parse_args()
    model = json.loads(Path(args.model).read_text(encoding="utf-8"))
    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8")) if args.manifest else None
    output = Path(args.output_dir)
    output.mkdir(parents=True, exist_ok=True)
    if not args.certificate_only:
        selected = [document for document in model["documents"] if not args.kind or document["kind"] == args.kind]
        for document in selected:
            render_legal_document(document, output / f"{document['kind']}.docx")
        if not args.kind:
            render_facts(model, output / "business-and-legal-facts-schedule.docx")
    if args.certificate_only or not args.kind:
        render_certificate(model, output / "legal-approval-certificate.docx", manifest)


if __name__ == "__main__":
    main()
