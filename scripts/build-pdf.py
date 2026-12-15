"""Génère les 3 PDF de docs/pdf/ à partir des .md (Python `markdown` + Chrome headless)."""
import base64, pathlib, subprocess, sys, tempfile, markdown

ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
CHROME = next((p for p in [r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"] if pathlib.Path(p).exists()), None)
if not CHROME:
    sys.exit("Chrome/Edge introuvable")

CSS = """
@page { size: A4; margin: 18mm 15mm; }
body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; color: #1e293b; line-height: 1.45; }
h1 { color: #0f3d6e; font-size: 20pt; border-bottom: 3px solid #1d8348; padding-bottom: 6px; }
h2 { color: #0f3d6e; font-size: 14pt; margin-top: 20px; }
h3 { color: #1d6fa5; font-size: 11.5pt; }
table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 9pt; page-break-inside: auto; }
th { background: #0f3d6e; color: #fff; text-align: left; padding: 5px 7px; }
td { border: 1px solid #cbd5e1; padding: 4px 7px; vertical-align: top; }
tr:nth-child(even) td { background: #f1f5f9; }
tr { page-break-inside: avoid; }
code { background: #eef2f7; padding: 0 3px; border-radius: 3px; font-family: Consolas, monospace; font-size: 9pt; }
pre { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px; font-size: 8pt; line-height: 1.3; white-space: pre-wrap; page-break-inside: avoid; }
pre code { background: none; padding: 0; }
img { max-width: 100%; }
blockquote { border-left: 4px solid #1d8348; margin: 8px 0; padding: 2px 12px; background: #f0fdf4; }
.cover { margin: 0 0 18px; padding: 14px 16px; background: #0f3d6e; color: #fff; border-radius: 8px; }
.cover b { font-size: 15pt; } .cover span { font-size: 9.5pt; opacity: .9; }
.pb { page-break-before: always; }
"""

def md(name, drop_title=False):
    text = (DOCS / name).read_text(encoding="utf-8")
    html = markdown.markdown(text, extensions=["tables", "fenced_code"])
    return html.replace('src="payment-state-machine.png"', f'src="file:///{(DOCS / "payment-state-machine.png").as_posix()}"')

def build(out, title, subtitle, parts):
    body = f'<div class="cover"><b>{title}</b><br><span>{subtitle}</span></div>' + '<div class="pb"></div>'.join(parts)
    html = f"<!doctype html><html lang='fr'><meta charset='utf-8'><title>{title}</title><style>{CSS}</style><body>{body}</body></html>"
    tmp = pathlib.Path(tempfile.mkdtemp()) / "doc.html"
    tmp.write_text(html, encoding="utf-8")
    target = DOCS / "pdf" / out
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
                    f"--print-to-pdf={target}", tmp.as_uri()], check=True, capture_output=True, timeout=120)
    print("OK", target.name, target.stat().st_size, "octets")

SUB = "DV04 — Régie des Eaux de Ndayane (REN) · 15/12/2026 · paiements simulés, données fictives"
(DOCS / "pdf").mkdir(exist_ok=True)
build("1-arbre-ussd-et-retour-de-tests.pdf", "Arbre des menus USSD et retour de tests", SUB,
      [md("ussd-menu-tree.md"), md("test-report.md"), md("payment-state-machine.md")])
build("2-rapport-pannes-et-charge.pdf", "Rapport des tests de panne et de charge", SUB, [md("load-and-failure-report.md")])
build("3-rapport-de-mission.pdf", "Rapport de mission", SUB, [md("mission-report.md"), md("architecture.md")])
