"""Reads .xlsx worksheets with nothing but Python's standard library. Shared by the build scripts."""
import re
import xml.etree.ElementTree as ET
import zipfile

MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
LINKS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
# "Strict" workbooks use other names for the same things.
STRICT = ((b'http://purl.oclc.org/ooxml/spreadsheetml/main', MAIN.encode()),
          (b'http://purl.oclc.org/ooxml/officeDocument/relationships', LINKS.encode()))
M = f'{{{MAIN}}}'


def column(reference):
    """B7 -> 1"""
    number = 0
    for letter in re.match('[A-Z]+', reference)[0]:
        number = number * 26 + ord(letter) - 64
    return number - 1


def sheets(path):
    """{worksheet name: [row, ...]}, each row a list of text with '' for empty cells."""
    book = zipfile.ZipFile(path)

    def read(name):
        text = book.read(name)
        for old, new in STRICT:
            text = text.replace(old, new)
        return ET.fromstring(text)

    words = lambda item: ''.join(part.text or '' for part in item.iter(f'{M}t'))
    shared = [words(item) for item in read('xl/sharedStrings.xml').iter(f'{M}si')] if 'xl/sharedStrings.xml' in book.namelist() else []
    targets = {link.get('Id'): link.get('Target') for link in read('xl/_rels/workbook.xml.rels')}
    found = {}
    for sheet in read('xl/workbook.xml').iter(f'{M}sheet'):
        target = targets[sheet.get(f'{{{LINKS}}}id')].lstrip('/')
        rows = []
        for row in read(target if target.startswith('xl/') else f'xl/{target}').iter(f'{M}row'):
            cells = {}
            for cell in row.iter(f'{M}c'):
                value = cell.find(f'{M}v')
                text = words(cell) if cell.get('t') == 'inlineStr' else (value.text or '' if value is not None else '')
                cells[column(cell.get('r'))] = shared[int(text)] if cell.get('t') == 's' and text else text
            rows.append([cells.get(index, '').strip() for index in range(max(cells, default=-1) + 1)])
        found[sheet.get('name')] = rows
    return found
