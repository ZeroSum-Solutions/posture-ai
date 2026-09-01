import tempfile
import unittest
from pathlib import Path

from docx import Document

from render_packet import render_certificate, render_legal_document


class RenderPacketTest(unittest.TestCase):
    @staticmethod
    def fixture_document() -> dict:
        return {
            "id": "privacy-test",
            "kind": "privacy",
            "version": "test.1",
            "status": "draft",
            "title": "Privacy Policy",
            "context": {"productScope": "test", "audience": "public"},
            "effectiveAt": "2026-09-15T17:00:00Z",
            "bodySha256": "a" * 64,
            "sections": [],
        }

    def test_document_masthead_uses_the_fact_bound_effective_date(self) -> None:
        document = self.fixture_document()
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "privacy.docx"
            render_legal_document(document, output)
            rendered = Document(output)
            text = "\n".join(
                [paragraph.text for paragraph in rendered.paragraphs]
                + [cell.text for table in rendered.tables for row in table.rows for cell in row.cells]
            )

        self.assertIn("Intended effective date: 2026-09-15T17:00:00Z", text)
        self.assertNotIn("{{EFFECTIVE_AT_UTC}}", text)

    def test_certificate_row_uses_the_same_fact_bound_effective_date(self) -> None:
        document = self.fixture_document()
        model = {
            "releaseId": "test-release",
            "factsSha256": "b" * 64,
            "documents": [document],
        }
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "certificate.docx"
            render_certificate(model, output, None)
            rendered = Document(output)
            text = "\n".join(cell.text for table in rendered.tables for row in table.rows for cell in row.cells)

        self.assertIn("2026-09-15T17:00:00Z", text)
        self.assertNotIn("{{EFFECTIVE_AT_UTC}}", text)


if __name__ == "__main__":
    unittest.main()
