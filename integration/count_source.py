#!/usr/bin/env python3
"""Count reviewable source lines for an allowlisted project snapshot.

Nonblank/non-comment physical lines only. Call with explicit include paths when
auditing another repository; never compare totals if scopes differ.
"""
from collections import defaultdict
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import tokenize

KINDS={".c":"c",".h":"c",".cpp":"c",".cc":"c",".hpp":"c",".js":"c",".mjs":"c",
       ".ts":"c",".css":"c",".py":"py",".html":"html",".sh":"shell"}
SKIP={"vendor","vendors","third_party","node_modules","build","bin","dist","__pycache__",".git","generated","coverage","evidence"}
TOKEN=re.compile(r'/\*[\s\S]*?(?:\*/|$)|//[^\n]*|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|\x60(?:\\.|[^\x60\\])*\x60')

def remove(text,pattern):
    return pattern.sub(lambda x: ''.join('\n' if c=='\n' else ' ' for c in x.group()) if x.group().startswith(('/', '<!--')) else x.group(),text)

def lines(text,lang):
    if lang=="py":
        ignore={tokenize.COMMENT,tokenize.NL,tokenize.NEWLINE,tokenize.INDENT,tokenize.DEDENT,tokenize.ENDMARKER}
        rows=set()
        physical=text.splitlines()
        for tok in tokenize.generate_tokens(io.StringIO(text).readline):
            if tok.type not in ignore:
                rows.update(i for i in range(tok.start[0],tok.end[0]+1) if i<=len(physical) and physical[i-1].strip())
        return len(rows)
    if lang in ("c","html"):
        if lang=="html":
            text=remove(text,re.compile(r'<!--[\s\S]*?(?:-->|$)'))
        else:
            text=remove(text,TOKEN)
    if lang=="shell":
        return sum(bool(l.strip()) and not l.lstrip().startswith('#') for l in text.splitlines())
    return sum(bool(l.strip()) for l in text.splitlines())

def group(p):
    if p.parts[0]=="integration" or any(x in ("test","tests") for x in p.parts) or p.name.startswith("test_"):
        return "verification"
    return "native directory" if p.parts[0]=="native" else "other project source"

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root",type=Path,default=Path("."))
    ap.add_argument("include",nargs="*",default=["native","sim","verify","demo","integration","target"])
    a=ap.parse_args()
    root=a.root.resolve()
    candidates=set()
    for part in a.include:
        base=(root/part).resolve()
        if not base.is_relative_to(root):
            ap.error("include must be inside root")
        candidates.update([base] if base.is_file() else (p for p in base.rglob("*") if p.is_file() and not p.is_symlink()))
    seen=set(); totals=defaultdict(int); rows=[]
    for p in sorted(candidates):
        rel=p.relative_to(root)
        kind="shell" if p.name=="Makefile" else KINDS.get(p.suffix.lower())
        if not kind or any(x in SKIP for x in rel.parts):
            continue
        blob=p.read_bytes()
        digest=hashlib.sha256(blob).hexdigest()
        if digest in seen:
            continue
        seen.add(digest)
        n=lines(blob.decode("utf-8"),kind)
        lane=group(rel)
        totals[lane]+=n
        rows.append({"file":str(rel),"lines":n,"group":lane})
    print(json.dumps({"method":"source by explicit include; physical code lines; content-hash dedupe; excludes configured artifact/dependency paths",
        "limitations":"HTML literal markup counts as source; shell inline comments are not split; document any non-equivalent upstream scopes",
        "counted":dict(totals),"total":sum(totals.values()),"files":rows},indent=2))
if __name__=="__main__":
    main()
