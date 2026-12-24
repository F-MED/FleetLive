"""Report dotnet coverage and check the thresholds used in CI."""
from pathlib import Path
import xml.etree.ElementTree as ET

latest = max(Path("TestResults").rglob("coverage.cobertura.xml"), key=lambda p: p.stat().st_mtime)
report = ET.parse(latest).getroot()
failed = False
for kind, threshold in (("lines", 99), ("branches", 97)):
    hit = int(report.attrib[kind + "-covered"])
    total = int(report.attrib[kind + "-valid"])
    percent = 100 * hit / total
    print(f"Backend {kind} {hit}/{total} ({percent:.2f}%)")
    failed |= percent < threshold
raise SystemExit(int(failed))

