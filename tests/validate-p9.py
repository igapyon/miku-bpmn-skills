from pathlib import Path
import re
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parent / "bpmn"
ns = "{http://www.omg.org/spec/BPMN/20100524/MODEL}"
files = sorted(root.glob("P9*/*.md"))
assert len(files) == 12
for file in files:
    source = file.read_text()
    xml = source.split("```xml\n", 1)[1].split("```", 1)[0]
    definition = ET.fromstring(xml)
    process = definition.find(ns + "process")
    assert process.attrib["id"] == file.stem
    nodes = {node.attrib["id"]: node for node in process}
    flows = process.findall(ns + "sequenceFlow")
    for flow in flows:
        assert flow.attrib["sourceRef"] in nodes
        assert flow.attrib["targetRef"] in nodes
    for link in re.findall(r"\]\(([^)]+\.md)\)", source):
        assert (file.parent / link).is_file(), link
    for call in process.findall(ns + "callActivity"):
        target = call.attrib["calledElement"].split(":")[1]
        assert (root / target.split("-")[0] / (target + ".md")).is_file()
print(f"{len(files)} BPMN definitions validated")
