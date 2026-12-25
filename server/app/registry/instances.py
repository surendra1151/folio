"""Bind model-supplied primitive values to repeated, self-closing library JSX."""
import json
import math
import re


def props_for(name, code):
    """Expose a bounded public prop signature without sending implementation source."""
    if not isinstance(code, str):
        return {}
    declaration = re.search(r"\b(?:interface|type)\s+(?:" + re.escape(name) +
                            r")?Props\s*(?:=\s*)?\{([^{}]*)\}", code)
    if not declaration:
        declaration = re.search(r"\}\s*:\s*\{([^{}]*)\}\s*\)", code)
    if not declaration:
        return {}
    props = {}
    for field in re.split(r"[;,\n]", declaration[1]):
        match = re.fullmatch(r"\s*(\w+)\s*(\??)\s*:\s*(string|number|boolean)\s*", field)
        if match and not match[1].startswith("on") and match[1] not in {
            "key", "ref", "className", "style", "children", "dangerouslySetInnerHTML",
            "src", "href", "action", "formAction", "srcDoc", "__proto__",
        }:
            props[match[1]] = match[3] + match[2]
    return props


def repeated(code, name, props):
    if not props or not re.fullmatch(r"[A-Z]\w*", name):
        return []
    tags = list(re.finditer(r"<" + re.escape(name) + r"(?=[\s/])([^<>]*?)/>", code))
    if len(tags) < 2:
        return []
    # Leave dynamic expressions, spreads and mapped data to the author.
    signatures = []
    for tag in tags:
        rest = tag[1]
        values = {}
        for attr in re.finditer(r"""(\w+)\s*=\s*("[^"]*"|'[^']*'|\{(?:true|false|-?[\d.]+)\})""", tag[1]):
            rest = rest.replace(attr[0], "", 1)
            if attr[1] in props:
                values[attr[1]] = attr[2][1:-1]
        if rest.strip():
            return []
        signatures.append(tuple(sorted(values.items())))
    return tags if len(set(signatures)) < len(tags) else []


def valid(value, kind):
    return {"string": isinstance(value,str) and bool(value.strip()) and len(value)<=500,
            "boolean": type(value) is bool,
            "number": type(value) in (int,float) and abs(value)<2**53 and math.isfinite(value)
            }[kind.rstrip("?")]


def bind(code, schemas, plans, requested_plans=None):
    for name, props in schemas.items():
        tags = repeated(code, name, props)
        if not tags:
            continue
        rows = plans.get(name) if isinstance(plans,dict) else None
        plan = (requested_plans or {}).get(name)
        if plan and len(plan["labels"]) == len(tags) and all(not tag[1].strip() for tag in tags):
            field = plan["field"]
            # A label-only schema can be filled directly. Never invent missing amounts.
            if rows is None and set(props) == {field}:
                rows = [{field:label} for label in plan["labels"]]
            elif isinstance(rows,list) and all(isinstance(row,dict) and field not in row for row in rows) and len(rows)==len(tags):
                rows = [{**row, field:label} for row,label in zip(rows,plan["labels"])]
        message = f"Each {name} needs distinct data props. Provide a value for each instance."
        if not isinstance(rows,list) or len(rows)!=len(tags):
            raise ValueError(message)
        required = {k for k,v in props.items() if not v.endswith("?")}
        seen = set()
        for tag, row in reversed(list(zip(tags,rows))):
            if not isinstance(row,dict) or not row or not required.issubset(row):
                raise ValueError(message)
            if any(k not in props or not valid(v,props[k]) for k,v in row.items()):
                raise ValueError(message)
            signature = json.dumps(row,sort_keys=True)
            if signature in seen:
                raise ValueError(message)
            seen.add(signature)
            attrs = tag[1]
            for key, value in row.items():
                attrs = re.sub(r"""(?<!\S)""" + re.escape(key) +
                               r"""\s*=\s*("[^"]*"|'[^']*'|\{[^{}]*\})""","",attrs)
                literal = json.dumps(value).replace("<",r"\u003c").replace(">",r"\u003e")
                attrs += f" {key}={{{literal}}}"
            code = code[:tag.start()] + f"<{name} {attrs.strip()} />" + code[tag.end():]
        if len(code)>40000:
            raise ValueError("The composed page exceeds the code size limit.")
    return code


def requested(brief, schemas):
    """Recognize explicit lists such as 'Reuse Metric for Sales, Costs and Profit'."""
    plans = {}
    for name, schema in schemas.items():
        field = next((k for k in ("label", "title", "heading", "name")
                      if schema.get(k, "").rstrip("?") == "string"), None)
        if not field or not re.fullmatch(r"[A-Z]\w*", name):
            continue
        match = re.search(r"\b" + re.escape(name) +
                          r"\b(?: component)?(?: once each)?(?: for| to show| to display| showing| with labels|:)[ ]+([^.!?;\n]{1,240})(?=[.!?;\n]|$)",
                          brief, re.I)
        if not match:
            continue
        sequence = re.split(r"\s+(?:with|using|alongside|followed by)\s+",match[1],1,flags=re.I)[0]
        labels = [s.strip(" '\"") for s in re.split(r",\s*(?:and\s+)?|\s+and\s+", sequence, flags=re.I)]
        if (2 <= len(labels) <= 12 and len({s.casefold() for s in labels}) == len(labels)
                and all(re.fullmatch(r"[\w &%-]{1,40}", s) and len(s.split()) <= 4 for s in labels)
                and not re.search(r"\b(with|using|include|add|show|make|use|a|the|in)\b", sequence, re.I)):
            plans[name] = dict(field=field, labels=labels, schema=schema)
    return plans


def verify(contract, plans):
    if not plans:
        return
    import subprocess
    from pathlib import Path
    script = Path(__file__).resolve().parents[3] / "scripts/check-instances.mjs"
    for name in plans:
        if not any(r.get("component") == name for r in contract.get("regions", [])):
            raise ValueError(f"Include {name} in the page regions.")
    try:
        result = subprocess.run(["node", "--max-old-space-size=128", str(script)],
                                input=json.dumps(dict(code=contract.get("code", ""), plans=plans)),
                                capture_output=True, text=True, timeout=5, check=True)
        issues = json.loads(result.stdout)
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError):
        raise ValueError("Page verification unavailable. Check Node and TypeScript.") from None
    if issues:
        raise ValueError(" ".join(issues))
