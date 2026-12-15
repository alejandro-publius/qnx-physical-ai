"""Provide XML structure to Hub's existing JS JUnit reader. No result policy here."""
import json
import sys
from xml.parsers import expat


def reject(*_):
    raise ValueError()


def parse(data):
    # Always parse as UTF-8. In particular, never autodetect NUL-padded UTF-16.
    if len(data) > 2 * 1024 * 1024 or b"\0" in data:
        reject()

    def declaration(version, encoding, standalone):
        if version != "1.0" or (encoding and encoding.lower() != "utf-8"):
            reject()

    document = []
    stack = [document]

    def start(name, attrs):
        # Leave room for the deepest supported suite, case, properties and property.
        if len(stack) > 67:
            reject()
        children = []
        stack[-1].append([name, attrs, children])
        stack.append(children)

    def end(name):
        if not stack.pop():
            # Omit empty children and attributes for compact leaf nodes.
            element = stack[-1][-1]
            del element[2 if element[1] else 1:]

    def mark_text():
        # A single marker suffices to reject text in containers. Never copy logs.
        if len(stack) > 1 and (not stack[-1] or stack[-1][-1] is not None):
            stack[-1].append(None)

    parser = expat.ParserCreate("UTF-8", namespace_separator=" ")
    parser.XmlDeclHandler = declaration
    parser.StartDoctypeDeclHandler = reject
    parser.EntityDeclHandler = reject
    parser.ExternalEntityRefHandler = reject
    parser.ProcessingInstructionHandler = reject
    parser.StartNamespaceDeclHandler = reject
    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.StartCdataSectionHandler = mark_text
    parser.CharacterDataHandler = lambda text: mark_text() if text.strip(" \t\r\n") else None
    parser.Parse(data, True)
    return document[0]


if __name__ == "__main__":
    try:
        root = parse(sys.stdin.buffer.read(2 * 1024 * 1024 + 1))
        sys.stdout.buffer.write(json.dumps(root, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    except (ValueError, expat.ExpatError):
        sys.exit(2)
